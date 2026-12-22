'use strict';
const { createHash } = require('node:crypto');
const { getConditionBranch } = require('../chatbot/engine/condition.logic');
const parse = (value) => {
  try {
    return typeof value === 'string' ? JSON.parse(value) : value || {};
  } catch {
    fail('A step or connection contains invalid JSON.');
  }
};
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const id = (value) => typeof value === 'string' && /^[\w/:.-]{1,200}$/.test(value);
const keywords = (flow) => [
  ...new Set(
    (flow.nodes.find((n) => n.type === 'trigger')?.data.attributes?.keywords || [])
      .filter((word) => typeof word === 'string')
      .map((word) => word.trim().toLowerCase().replace(/\s+/g, ' '))
      .filter(Boolean),
  ),
];
function readGraph(bot, nodes, edges, triggers) {
  return {
    name: bot.name || 'Untitled flow',
    phoneNumberIds: [...new Set(triggers.map((t) => t.phone_number_id))],
    nodes: nodes.map((n) => ({ id: n.id, type: n.type, position: parse(n.position), data: parse(n.data) })),
    edges: edges.map((e) => {
      const data = parse(e.data);
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.label ?? null,
        data,
        sourceHandle: data.sourceHandle ?? null,
        targetHandle: data.targetHandle ?? null,
      };
    }),
  };
}
function revision(bot, nodes, edges, triggers) {
  const sort = (rows) =>
    [...rows].sort((a, b) => String(a.id || a.trigger_word).localeCompare(String(b.id || b.trigger_word)));
  return createHash('sha256')
    .update(JSON.stringify([bot, sort(nodes), sort(edges), sort(triggers)]))
    .digest('hex');
}
function validateGraph(input, allowedPhones, publish = false) {
  if (!object(input) || typeof input.name !== 'string' || !input.name.trim() || input.name.length > 160)
    fail('Enter a flow name (up to 160 characters).');
  if (
    !Array.isArray(input.nodes) ||
    !Array.isArray(input.edges) ||
    input.nodes.length > 1000 ||
    input.edges.length > 4000
  )
    fail('A flow must contain valid nodes and connections (maximum 1,000 steps).');
  if (
    !Array.isArray(input.phoneNumberIds) ||
    !input.phoneNumberIds.length ||
    input.phoneNumberIds.some((p) => !allowedPhones.includes(p))
  )
    fail('Select a connected WhatsApp number for this workspace.');
  const nodes = input.nodes.map((n) => {
    if (
      !object(n) ||
      !id(n.id) ||
      !['trigger', 'action', 'message'].includes(n.type) ||
      !object(n.data) ||
      typeof n.data.key !== 'string' ||
      !object(n.data.attributes) ||
      !Number.isFinite(n.position?.x) ||
      !Number.isFinite(n.position?.y)
    )
      fail('A step has invalid data or position.');
    const a = n.data.attributes;
    for (const field of ['keywords', 'conditions'])
      if (a[field] != null && !Array.isArray(a[field])) fail(`${field} must be a list.`);
    if (a.conditions?.some((c) => !object(c))) fail('Each condition must be an object.');
    if (a.message != null && !object(a.message)) fail('Message settings must be an object.');
    const action = a.message?.interactive?.action;
    if (action?.buttons != null && (!Array.isArray(action.buttons) || action.buttons.some((b) => !object(b?.reply))))
      fail('Each button must contain a reply.');
    if (
      action?.sections != null &&
      (!Array.isArray(action.sections) ||
        action.sections.some((section) => !Array.isArray(section?.rows) || section.rows.some((row) => !object(row))))
    )
      fail('Each list section must contain rows.');
    return { id: n.id, type: n.type, position: n.position, data: n.data };
  });
  const ids = new Set(nodes.map((n) => n.id));
  if (ids.size !== nodes.length) fail('Step IDs must be unique.');
  const edges = input.edges.map((e) => {
    if (!object(e) || !id(e.id) || !ids.has(e.source) || !ids.has(e.target))
      fail('A connection points to a missing step.');
    if (!object(parse(e.data))) fail('Connection data must be an object.');
    const data = { ...parse(e.data) };
    for (const handle of ['sourceHandle', 'targetHandle']) if (e[handle] != null) data[handle] = e[handle];
    const source = nodes.find((n) => n.id === e.source);
    if (source.data.key === '@condition/condition-action') {
      const branch = getConditionBranch({ ...e, data });
      if (branch === undefined) fail('Connect conditions using their True or False output.');
      data.condition = branch;
    }
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.label ?? null,
      data,
      sourceHandle: data.sourceHandle ?? null,
      targetHandle: data.targetHandle ?? null,
    };
  });
  if (new Set(edges.map((e) => e.id)).size !== edges.length) fail('Connection IDs must be unique.');
  const flow = { name: input.name.trim(), phoneNumberIds: [...new Set(input.phoneNumberIds)], nodes, edges };
  if (publish) validatePublication(flow);
  return flow;
}
function validatePublication(flow) {
  const triggers = flow.nodes.filter((n) => n.type === 'trigger');
  if (triggers.length !== 1 || !Array.isArray(triggers[0].data.attributes.keywords) || !keywords(flow).length)
    fail('Add exactly one On Message trigger with at least one keyword.');
  if (!flow.edges.some((e) => e.source === triggers[0].id)) fail('Connect the On Message trigger to the first step.');
  const branches = new Set();
  for (const e of flow.edges) {
    const source = flow.nodes.find((n) => n.id === e.source);
    const branch =
      source.data.key === '@condition/condition-action' ? getConditionBranch(e) : e.sourceHandle || 'default';
    const key = `${e.source}:${branch}`;
    if (branches.has(key))
      fail(`Step "${source.data.title || source.id}" has more than one destination for the same output.`);
    branches.add(key);
  }
  const reachable = new Set([triggers[0].id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of flow.edges)
      if (reachable.has(e.source) && !reachable.has(e.target)) {
        reachable.add(e.target);
        changed = true;
      }
  }
  if (reachable.size !== flow.nodes.length) fail('Connect or remove steps that cannot be reached from the trigger.');
  const automatic = new Set(
    flow.nodes
      .filter((n) =>
        [
          '@whatsapp/on-message',
          '@whatsapp/send-text-message',
          '@whatsapp/send-media-message',
          '@http/http-request',
          '@condition/condition-action',
          '@whatsapp/update-tag',
          '@whatsapp/update-column',
        ].includes(n.data.key),
      )
      .map((n) => n.id),
  );
  const visiting = new Set(),
    visited = new Set();
  function visit(id) {
    if (visiting.has(id)) fail('This flow contains a loop without a step that waits for a reply.');
    if (visited.has(id) || !automatic.has(id)) return;
    visiting.add(id);
    for (const edge of flow.edges.filter((e) => e.source === id)) visit(edge.target);
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of automatic) visit(id);
  for (const n of flow.nodes) {
    const a = n.data.attributes,
      key = n.data.key,
      title = n.data.title || n.id;
    const error = (text) => fail(`${title}: ${text}`);
    if (key === '@whatsapp/send-media-message' && !/^https?:\/\//.test(a.message?.[a.message?.type]?.link || ''))
      error('enter a valid media URL.');
    if (key === '@http/http-request' && !/^https?:\/\//.test(a.url || '')) error('enter a valid HTTP URL.');
    if (key === '@condition/condition-action') {
      if (!Array.isArray(a.conditions) || !a.conditions.length || a.conditions.some((c) => !c.field || !c.comparator))
        error('add a field and comparison.');
      for (const branch of [true, false])
        if (!flow.edges.some((e) => e.source === n.id && getConditionBranch(e) === branch))
          error(`connect the ${branch ? 'True' : 'False'} output.`);
    }
    if (
      key === '@whatsapp/update-tag' &&
      (!Array.isArray(a.tags) ||
        !a.tags.length ||
        a.tags.some((tag) => typeof tag !== 'string' || !tag.trim()))
    )
      error('add at least one existing contact tag ID.');
    if (
      key === '@whatsapp/update-column' &&
      (!Array.isArray(a.columnUpdates) ||
        !a.columnUpdates.length ||
        a.columnUpdates.some(
          (update) =>
            !object(update) ||
            typeof update.column !== 'string' ||
            !update.column.trim() ||
            !Object.hasOwn(update, 'value'),
        ))
    )
      error('add at least one custom field name and value.');
    if (
      ['@whatsapp/send-text-message', '@whatsapp/ask-question', '@whatsapp/ask-location'].includes(key) &&
      !a.message?.text?.body?.trim()
    )
      error('enter a message.');
    if (['@whatsapp/ask-question', '@whatsapp/ask-location'].includes(key) && !a.variable?.trim())
      error('enter a variable to store the answer.');
    const interactive = a.message?.interactive;
    if (interactive && ['button', 'list'].includes(interactive.type)) {
      const choices =
        interactive.type === 'button'
          ? interactive.action?.buttons?.map((b) => b.reply)
          : interactive.action?.sections?.flatMap((s) => s.rows || []);
      const max = interactive.type === 'button' ? 3 : 10,
        length = interactive.type === 'button' ? 20 : 24;
      if (
        !interactive.body?.text?.trim() ||
        !choices?.length ||
        choices.length > max ||
        choices.some((c) => !c?.id || !c.title?.trim() || c.title.length > length) ||
        new Set(choices.map((c) => c.id)).size !== choices.length
      )
        error(`enter a message and 1–${max} unique choices with titles up to ${length} characters.`);
      if (interactive.type === 'list' && (!interactive.action.button?.trim() || interactive.action.button.length > 20))
        error('enter a list button label of up to 20 characters.');
      if (interactive.type === 'list' && interactive.action.sections.some((section) =>
        section.title != null && (typeof section.title !== 'string' || section.title.length > 24)))
        error('enter a list section title of up to 24 characters.');
      for (const choice of choices)
        if (
          !flow.edges.some(
            (e) => e.source === n.id && [e.sourceHandle, e.data.button_id, e.data.row_id].includes(choice.id),
          )
        )
          error(`connect the "${choice.title}" choice.`);
    }
  }
}
module.exports = { parse, fail, readGraph, revision, keywords, validateGraph };
