'use strict';
const { randomUUID } = require('node:crypto');
const { fail, readGraph, revision, keywords, validateGraph } = require('./graph');
// Uses the existing engine collections. Drafts never replace the running graph until publication.
function createChatflowService(db, startSession, primaryPhone) {
  const col = (name) => db.collection(name);
  async function workspace(session) {
    const primary = await col('phone_numbers').findOne(
      { phone_number_id: primaryPhone, deleted_at: null },
      { session },
    );
    if (!primary?.user_id) fail('The WhatsApp workspace is not configured.', 503);
    // Legacy bots are owned by user_id; their company_id may predate the number's current company.
    const scope = { user_id: primary.user_id, deleted_at: null };
    const phones = await col('phone_numbers')
      .find(
        { ...scope, company_id: primary.company_id || null },
        { session, projection: { _id: 0, phone_number_id: 1, display_phone_number: 1, verified_name: 1 } },
      )
      .toArray();
    return { scope, phones };
  }
  async function snapshot(id, scope, session) {
    const bot = await col('chat_bot').findOne({ id, ...scope }, { session });
    if (!bot) fail('Chatflow not found.', 404);
    const nodes = await col('chat_bot_node').find({ chatBotId: id }, { session }).sort({ id: 1 }).toArray();
    const edges = await col('chat_bot_edge').find({ chatBotId: id }, { session }).sort({ id: 1 }).toArray();
    const triggers = await col('chatbot_triggers').find({ chatbot_id: id }, { session }).sort({ id: 1 }).toArray();
    return { bot, nodes, edges, triggers, revision: revision(bot, nodes, edges, triggers) };
  }
  const summary = (bot) => ({
    id: bot.id,
    name: bot.editor_draft?.name || bot.name,
    published: bot.published === true,
    hasDraft: !!bot.editor_draft,
    updatedAt: bot.updated_at || bot.created_at,
    createdAt: bot.created_at,
  });
  async function get(id) {
    const session = startSession();
    try {
      return await session.withTransaction(
        async () => {
          const { scope, phones } = await workspace(session);
          const s = await snapshot(id, scope, session);
          return {
            ...summary(s.bot),
            revision: s.revision,
            flow: s.bot.editor_draft || readGraph(s.bot, s.nodes, s.edges, s.triggers),
            phones,
          };
        },
        { readConcern: { level: 'snapshot' } },
      );
    } finally {
      await session.endSession();
    }
  }
  async function mutate(id, expected, operation) {
    if (typeof expected !== 'string' || !expected) fail('Reload the flow before making changes.', 409);
    const session = startSession();
    try {
      await session.withTransaction(async () => {
        const { scope, phones } = await workspace(session);
        const s = await snapshot(id, scope, session);
        if (s.revision !== expected) fail('This flow changed in another session. Reload it before saving.', 409);
        await operation(s, phones, session);
      });
    } finally {
      await session.endSession();
    }
  }
  return {
    async config() {
      const { phones } = await workspace();
      return { phones };
    },
    async list() {
      const { scope } = await workspace();
      return (await col('chat_bot').find(scope).sort({ updated_at: -1 }).toArray()).map(summary);
    },
    get,
    async create(input, actor) {
      const { scope, phones } = await workspace();
      const flow = validateGraph(
        { ...input, nodes: input.nodes || [], edges: input.edges || [] },
        phones.map((p) => p.phone_number_id),
      );
      const id = randomUUID(),
        now = new Date();
      await col('chat_bot').insertOne({
        id,
        ...scope,
        name: flow.name,
        phoneNumberId: flow.phoneNumberIds[0],
        published: false,
        status: 'draft',
        editor_draft: flow,
        editor_updated_by: actor,
        created_at: now,
        updated_at: now,
      });
      return get(id);
    },
    async save(id, input, actor) {
      await mutate(id, input.revision, async (s, phones, session) => {
        const flow = validateGraph(
          input.flow,
          phones.map((p) => p.phone_number_id),
        );
        await col('chat_bot').updateOne(
          { id },
          { $set: { editor_draft: flow, editor_updated_by: actor, updated_at: new Date() } },
          { session },
        );
      });
      return get(id);
    },
    async publish(id, input, actor) {
      await mutate(id, input.revision, async (s, phones, session) => {
        const flow = validateGraph(
          s.bot.editor_draft || readGraph(s.bot, s.nodes, s.edges, s.triggers),
          phones.map((p) => p.phone_number_id),
          true,
        );
        const words = keywords(flow),
          now = new Date();
        // Lock the shared number records to serialize concurrent keyword allocations.
        await col('phone_numbers').updateMany(
          { phone_number_id: { $in: flow.phoneNumberIds } },
          { $set: { chatflow_lock: randomUUID() } },
          { session },
        );
        const others = await col('chatbot_triggers')
          .find({ phone_number_id: { $in: flow.phoneNumberIds }, active: true, chatbot_id: { $ne: id } }, { session })
          .toArray();
        if (others.some((t) => words.includes(String(t.trigger_word).trim().toLowerCase().replace(/\s+/g, ' '))))
          fail('A trigger keyword is already used by another published flow on this number.', 409);
        for (const [collection, rows] of [
          ['chat_bot_node', flow.nodes],
          ['chat_bot_edge', flow.edges],
        ]) {
          const collision = await col(collection).findOne(
            { id: { $in: rows.map((r) => r.id) }, chatBotId: { $ne: id } },
            { session },
          );
          if (collision) fail('A step or connection ID is already used in another flow.');
          await col(collection).deleteMany({ chatBotId: id }, { session });
          if (rows.length)
            await col(collection).insertMany(
              rows.map((r) => ({
                id: r.id,
                chatBotId: id,
                user_id: s.bot.user_id,
                ...(collection === 'chat_bot_node'
                  ? { type: r.type, data: JSON.stringify(r.data), position: JSON.stringify(r.position) }
                  : { source: r.source, target: r.target, label: r.label, data: JSON.stringify(r.data) }),
                created_at: now,
                updated_at: now,
              })),
              { session },
            );
        }
        await col('chatbot_triggers').deleteMany({ chatbot_id: id }, { session });
        await col('chatbot_triggers').insertMany(
          flow.phoneNumberIds.flatMap((phone_number_id) =>
            words.map((trigger_word) => ({
              id: randomUUID(),
              chatbot_id: id,
              phone_number_id,
              trigger_word,
              active: true,
              created_at: now,
            })),
          ),
          { session },
        );
        await col('chat_sessions').updateMany(
          { chatbot_id: id, active: true, current_node_id: { $nin: flow.nodes.map((n) => n.id) } },
          { $set: { active: false, current_node_id: null, completed_at: now, updated_at: now } },
          { session },
        );
        await col('chat_bot').updateOne(
          { id },
          {
            $set: {
              name: flow.name,
              phoneNumberId: flow.phoneNumberIds[0],
              published: true,
              status: 'published',
              flow_type: s.bot.flow_type || 'menu',
              editor_updated_by: actor,
              updated_at: now,
            },
            $unset: { editor_draft: '' },
          },
          { session },
        );
      });
      return get(id);
    },
    async unpublish(id, input) {
      await mutate(id, input.revision, async (s, phones, session) => {
        const now = new Date();
        await col('chat_bot').updateOne(
          { id },
          { $set: { published: false, status: 'draft', updated_at: now } },
          { session },
        );
        await col('chatbot_triggers').updateMany({ chatbot_id: id }, { $set: { active: false } }, { session });
        await col('chat_sessions').updateMany(
          { chatbot_id: id, active: true },
          { $set: { active: false, current_node_id: null, completed_at: now, updated_at: now } },
          { session },
        );
      });
      return get(id);
    },
    async remove(id, input) {
      await mutate(id, input.revision, async (s, phones, session) => {
        if (s.bot.published) fail('Unpublish this flow before deleting it.', 409);
        await col('chat_bot').updateOne(
          { id },
          { $set: { deleted_at: new Date(), updated_at: new Date() } },
          { session },
        );
        await col('chatbot_triggers').updateMany({ chatbot_id: id }, { $set: { active: false } }, { session });
      });
      return { id };
    },
  };
}
module.exports = { createChatflowService };
