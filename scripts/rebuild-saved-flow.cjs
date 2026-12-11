// Run with ts-node/register/transpile-only. All writes share one transaction;
// default mode validates against PostgreSQL then rolls the transaction back.
// Config is a protected JSON file, never a command-line credential.
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const knex = require('knex');
const migrationName = '20261211000000_repair_saved_flow_schema.ts';
const { up } = require('../src/database/migrations/' + migrationName);
const { getConditionBranch } = require('../src/app/services/chatbot/engine/condition.logic.ts');

async function main() {
  const config = JSON.parse(fs.readFileSync(process.env.REBUILD_CONFIG_FILE, 'utf8'));
  const runtime = JSON.parse(fs.readFileSync(config.runtimeConfigFile, 'utf8'));
  const waba = JSON.parse(fs.readFileSync(config.verifiedWabaFile, 'utf8'));
  const flow = JSON.parse(fs.readFileSync(config.flowFile, 'utf8'));
  const phone = waba.phone_numbers?.data?.find(p => p.id === config.phoneNumberId);
  if (!phone || !waba.id || !flow.phoneNumberIds.includes(phone.id)) {
    throw new Error('Verified Meta account, phone and flow do not match');
  }
  const base = new URL(config.apiBaseUrl);
  if (base.protocol !== 'https:') throw new Error('An HTTPS API base URL is required');
  let replacedUrls = 0;
  for (const node of flow.nodes) {
    const attributes = node.data?.attributes;
    if (node.data?.key !== '@http/http-request' || !attributes) continue;
    for (const [key, value] of Object.entries(attributes)) {
      if (typeof value !== 'string' || !value.startsWith(config.previousApiBaseUrl + '/')) continue;
      attributes[key] = base.origin + value.slice(config.previousApiBaseUrl.length);
      replacedUrls++;
    }
  }
  const ids = new Set(flow.nodes.map(n => n.id));
  if (ids.size !== flow.nodes.length || flow.edges.some(e => !ids.has(e.source) || !ids.has(e.target))) {
    throw new Error('Flow has duplicate node IDs or dangling edges');
  }
  const triggers = [...new Set(flow.nodes.find(n => n.type === 'trigger')?.data?.attributes?.keywords
    ?.map(k => k.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean))];
  if (!triggers.length) throw new Error('Flow requires trigger keywords');
  const db = knex({client: 'pg', connection: {
    connectionString: runtime.DATABASE_URL,
    ssl: runtime.DATABASE_SSL === 'false' ? false : {rejectUnauthorized: true},
    connectionTimeoutMillis: 5000,
  }, pool: {min: 0, max: 1}});
  const dryRun = !process.argv.includes('--apply');
  let result;
  try {
    await db.transaction(async trx => {
      await trx.raw("SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '30s'");
      const owner = await trx('users').where({id: config.ownerUserId, company_id: config.companyId}).first();
      if (!owner || owner.deleted_at) throw new Error('Owner does not belong to the selected company');
      await up(trx);
      const existing = await trx('chat_bot').where({user_id: owner.id, name: flow.name, phoneNumberId: phone.id}).first();
      if (existing) throw new Error('This saved flow already exists; refusing to duplicate or replace it');
      const conflicts = await trx('chatbot_triggers').where({phone_number_id: phone.id, active: true}).whereIn('trigger_word', triggers);
      if (conflicts.length) throw new Error('Published trigger conflict');
      let account = await trx('waba_accounts').where({waba_id: waba.id}).first();
      if (account && (account.user_id !== owner.id || account.company_id !== config.companyId)) throw new Error('WABA belongs to another owner');
      if (!account) [account] = await trx('waba_accounts').insert({
        id: randomUUID(), user_id: owner.id, company_id: config.companyId,
        waba_id: waba.id, name: waba.name, currency: waba.currency, status: 'active',
      }).returning('*');
      let number = await trx('phone_numbers').where({phone_number_id: phone.id}).first();
      if (number && (number.user_id !== owner.id || number.waba_id !== account.id)) throw new Error('Phone belongs to another owner or WABA');
      if (!number) [number] = await trx('phone_numbers').insert({
        id: randomUUID(), user_id: owner.id, company_id: config.companyId, waba_id: account.id,
        phone_number_id: phone.id, display_phone_number: phone.display_phone_number,
        verified_name: phone.verified_name, quality_rating: phone.quality_rating,
        code_verification_status: phone.code_verification_status, status: 'active',
      }).returning('*');
      const botId = randomUUID();
      await trx('chat_bot').insert({id: botId, user_id: owner.id, name: flow.name,
        phoneNumberId: phone.id, flow_type: flow.nodes.filter(n => n.type === 'message').length >= 3 ? 'form' : 'menu',
        published: true, status: 'published'});
      // Preserve saved node IDs so button IDs and branch handles stay aligned.
      await trx('chat_bot_node').insert(flow.nodes.map(n => ({id: n.id, user_id: owner.id, chatBotId: botId,
        type: n.type, data: JSON.stringify(n.data), position: JSON.stringify(n.position || {x: 0, y: 0})})));
      await trx('chat_bot_edge').insert(flow.edges.map(e => {
        const data = {...(typeof e.data === 'string' ? JSON.parse(e.data) : e.data || {})};
        if (e.sourceHandle != null) data.sourceHandle = e.sourceHandle;
        if (e.targetHandle != null) data.targetHandle = e.targetHandle;
        const branch = getConditionBranch({...e, data});
        if (branch !== undefined) data.condition = branch;
        return {id: randomUUID(), user_id: owner.id, chatBotId: botId, published: true,
          source: e.source, target: e.target, label: e.label || null, data: JSON.stringify(data)};
      }));
      await trx('chatbot_triggers').insert(triggers.map(word => ({chatbot_id: botId, phone_number_id: phone.id, trigger_word: word, active: true})));
      if (!await trx('knex_migrations').where({name: migrationName}).first()) {
        const {batch} = await trx('knex_migrations').max('batch as batch').first();
        await trx('knex_migrations').insert({name: migrationName, batch: Number(batch || 0) + 1, migration_time: new Date()});
      }
      result = {mode: dryRun ? 'validated-and-rolled-back' : 'committed', botId, owner: owner.name,
        nodes: flow.nodes.length, edges: flow.edges.length, triggers: triggers.length, replacedUrls};
      if (dryRun) throw Object.assign(new Error('dry-run'), {dryRun: true});
    }).catch(error => {if (!error.dryRun) throw error;});
    console.log(JSON.stringify(result));
    if (!dryRun && config.resultFile) fs.writeFileSync(config.resultFile, JSON.stringify(result, null, 2), {mode: 0o600});
  } finally {await db.destroy();}
}

main().catch(error => {
  // PostgreSQL/Knex error messages can include customer data or SQL bindings.
  console.error('Flow rebuild failed:', error.code || error.name);
  process.exitCode = 1;
});
