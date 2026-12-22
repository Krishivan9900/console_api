'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { MongoClient } = require('mongoose').mongo;
const { createChatflowService } = require('../src/app/services/chatflow/service');
const { validateGraph } = require('../src/app/services/chatflow/graph');
let repl, client, db, service;
const graph = () => ({
  name: 'Kannada registration',
  phoneNumberIds: ['phone-1'],
  nodes: [
    {
      id: 'trigger',
      type: 'trigger',
      position: { x: 0, y: 0 },
      data: { key: '@whatsapp/on-message', attributes: { keywords: ['Hi', ' hi '] } },
    },
    {
      id: 'message',
      type: 'action',
      position: { x: 100, y: 0 },
      data: {
        key: '@whatsapp/send-text-message',
        title: 'Welcome',
        attributes: { message: { type: 'text', text: { body: 'ನಮಸ್ಕಾರ' } } },
      },
    },
  ],
  edges: [
    {
      id: 'edge',
      source: 'trigger',
      target: 'message',
      sourceHandle: 'default',
      targetHandle: 'in',
      data: { sourceHandle: 'default', targetHandle: 'in' },
    },
  ],
});
before(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  client = new MongoClient(repl.getUri());
  await client.connect();
  db = client.db('chatflow-tests');
  service = createChatflowService(db, () => client.startSession(), 'phone-1');
});
after(async () => {
  await client?.close();
  await repl?.stop();
});
beforeEach(async () => {
  await db.dropDatabase();
  await db.collection('phone_numbers').insertMany([
    { id: 'phone-record', phone_number_id: 'phone-1', user_id: 'owner', company_id: 'company' },
    { id: 'other-phone', phone_number_id: 'phone-2', user_id: 'other', company_id: 'other-company' },
  ]);
});
test('drafts preserve runtime until publication, retain stable IDs and reject stale writes', async () => {
  const created = await service.create(graph(), 'admin');
  assert.equal(created.published, false);
  assert.equal(created.hasDraft, true);
  assert.equal(await db.collection('chat_bot_node').countDocuments({}), 0);
  const published = await service.publish(created.id, { revision: created.revision }, 'admin');
  assert.equal(published.published, true);
  assert.equal(published.hasDraft, false);
  assert.equal(published.flow.nodes.find((n) => n.id === 'message').data.attributes.message.text.body, 'ನಮಸ್ಕಾರ');
  assert.equal(await db.collection('chatbot_triggers').countDocuments({ active: true }), 1);
  await db
    .collection('chat_sessions')
    .insertOne({ id: 'session', chatbot_id: created.id, active: true, current_node_id: 'message' });
  const edited = structuredClone(published.flow);
  edited.name = 'Updated title';
  edited.nodes.find((n) => n.id === 'message').data.attributes.message.text.body = 'ಸ್ವಾಗತ';
  const saved = await service.save(created.id, { revision: published.revision, flow: edited }, 'admin');
  assert.equal(saved.hasDraft, true);
  assert.equal(saved.published, true);
  const runtime = await db.collection('chat_bot_node').findOne({ id: 'message' });
  assert.equal(JSON.parse(runtime.data).attributes.message.text.body, 'ನಮಸ್ಕಾರ');
  await assert.rejects(
    service.save(created.id, { revision: published.revision, flow: edited }, 'admin'),
    (e) => e.status === 409,
  );
  const next = await service.publish(created.id, { revision: saved.revision }, 'admin');
  assert.deepEqual(next.flow.nodes.map((n) => n.id).sort(), ['message', 'trigger']);
  assert.equal((await db.collection('chat_sessions').findOne({ id: 'session' })).active, true);
  assert.equal(next.name, 'Updated title');
});
test('workspace uses existing owner for legacy bots and denies other tenants/numbers', async () => {
  const created = await service.create(graph(), 'admin');
  await db.collection('chat_bot').updateOne({ id: created.id }, { $set: { company_id: 'legacy-company' } });
  assert.equal((await service.get(created.id)).id, created.id);
  await db.collection('chat_bot').insertOne({ id: 'other', user_id: 'other', company_id: 'company', name: 'Private' });
  await assert.rejects(service.get('other'), (e) => e.status === 404);
  await assert.rejects(service.remove('other', { revision: 'arbitrary' }), (e) => e.status === 404);
  await assert.rejects(service.create({ ...graph(), phoneNumberIds: ['phone-2'] }, 'admin'), (e) => e.status === 400);
  assert.equal((await service.list()).length, 1);
  const config = await service.config();
  assert.deepEqual(
    config.phones.map((p) => p.phone_number_id),
    ['phone-1'],
  );
});
test('a failed publication transaction restores the previous running graph', async () => {
  const created = await service.create(graph(), 'admin');
  const pub = await service.publish(created.id, { revision: created.revision }, 'admin');
  const next = structuredClone(pub.flow);
  next.nodes.push({
    id: 'new',
    type: 'action',
    position: { x: 2, y: 2 },
    data: { key: '@whatsapp/send-text-message', attributes: { message: { text: { body: 'Next' } } } },
  });
  next.edges.push({ id: 'new-edge', source: 'message', target: 'new' });
  const saved = await service.save(pub.id, { revision: pub.revision, flow: next }, 'admin');
  await db.collection('chat_bot_edge').insertOne({ id: 'new-edge', chatBotId: 'unrelated', source: 'x', target: 'y' });
  await assert.rejects(service.publish(saved.id, { revision: saved.revision }, 'admin'), /already used/);
  assert.equal(await db.collection('chat_bot_node').countDocuments({ chatBotId: pub.id }), 2);
  assert.equal(await db.collection('chat_bot_node').countDocuments({ id: 'new' }), 0);
  assert.equal((await service.get(pub.id)).hasDraft, true);
  assert.equal(await db.collection('chatbot_triggers').countDocuments({ active: true }), 1);
});
test('concurrent saves have one winner', async () => {
  const created = await service.create(graph(), 'admin');
  const results = await Promise.allSettled(
    ['A', 'B'].map((name) =>
      service.save(created.id, { revision: created.revision, flow: { ...graph(), name } }, 'admin'),
    ),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.find((r) => r.status === 'rejected').reason.status, 409);
});
test('published keyword conflicts block activation; unpublish ends sessions and permits deletion', async () => {
  const a = await service.create(graph(), 'admin');
  const live = await service.publish(a.id, { revision: a.revision }, 'admin');
  const flow = graph();
  flow.nodes.forEach((n) => (n.id += '-b'));
  flow.edges = [{ id: 'edge-b', source: 'trigger-b', target: 'message-b' }];
  const b = await service.create(flow, 'admin');
  await assert.rejects(service.publish(b.id, { revision: b.revision }, 'admin'), /keyword/);
  await assert.rejects(service.remove(live.id, { revision: live.revision }), /Unpublish/);
  await db
    .collection('chat_sessions')
    .insertOne({ id: 's', chatbot_id: live.id, active: true, current_node_id: 'message' });
  const off = await service.unpublish(live.id, { revision: live.revision });
  assert.equal((await db.collection('chat_sessions').findOne({ id: 's' })).active, false);
  await service.remove(off.id, { revision: off.revision });
  await assert.rejects(service.get(off.id), (e) => e.status === 404);
  assert.equal((await service.publish(b.id, { revision: b.revision }, 'admin')).published, true);
});
test('graph validation catches dangling edges, duplicate outputs and automatic loops', () => {
  const bad = graph();
  bad.edges[0].target = 'missing';
  assert.throws(() => validateGraph(bad, ['phone-1']), /missing step/);
  const duplicate = graph();
  duplicate.edges.push({ ...duplicate.edges[0], id: 'duplicate' });
  assert.throws(() => validateGraph(duplicate, ['phone-1'], true), /more than one destination/);
  const cycle = graph();
  cycle.edges.push({ id: 'loop', source: 'message', target: 'message' });
  assert.throws(() => validateGraph(cycle, ['phone-1'], true), /loop/);
  const malformed = graph();
  malformed.nodes[0].data.attributes.keywords = {};
  assert.throws(() => validateGraph(malformed, ['phone-1']), /must be a list/);
});
test('contact update steps require runtime-ready tag IDs or custom field updates', () => {
  const tags = graph();
  tags.nodes.push({
    id: 'tags',
    type: 'action',
    position: { x: 200, y: 0 },
    data: { key: '@whatsapp/update-tag', attributes: { tags: [] } },
  });
  tags.edges.push({ id: 'edge-tags', source: 'message', target: 'tags' });
  assert.throws(() => validateGraph(tags, ['phone-1'], true), /contact tag ID/);
  tags.nodes[2].data.attributes.tags = ['tag-id'];
  assert.doesNotThrow(() => validateGraph(tags, ['phone-1'], true));

  const fields = graph();
  fields.nodes.push({
    id: 'fields',
    type: 'action',
    position: { x: 200, y: 0 },
    data: {
      key: '@whatsapp/update-column',
      attributes: { columnUpdates: [{ column: '', value: '' }] },
    },
  });
  fields.edges.push({ id: 'edge-fields', source: 'message', target: 'fields' });
  assert.throws(() => validateGraph(fields, ['phone-1'], true), /custom field name and value/);
  fields.nodes[2].data.attributes.columnUpdates = [
    { column: 'region', value: 'North' },
  ];
  assert.doesNotThrow(() => validateGraph(fields, ['phone-1'], true));
});
