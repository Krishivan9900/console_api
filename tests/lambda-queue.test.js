const assert = require('node:assert/strict');
const { test } = require('node:test');
const { moduleFrom } = require('./helpers/lambda-runtime');

function runtime() {
  const records = new Map(), objects = new Map(), messages = [];
  let failSend = false;
  const command = name => ({ [name]: class { constructor(input) { this.input = input; this.name = name; } } })[name];
  const clients = {
    '@aws-sdk/client-sqs': {
      SQSClient: class { async send(command) { if (failSend) throw new Error('SQS unavailable'); messages.push(command.input); return {}; } },
      SendMessageCommand: command('SendMessageCommand'),
    },
    '@aws-sdk/client-s3': {
      S3Client: class { async send({ name, input }) {
        if (name === 'PutObjectCommand') { objects.set(input.Key, input.Body); return {}; }
        return { Body: { transformToString: async () => objects.get(input.Key) } };
      } },
      PutObjectCommand: command('PutObjectCommand'), GetObjectCommand: command('GetObjectCommand'),
    },
    '@aws-sdk/client-dynamodb': { DynamoDBClient: class {} },
    '@aws-sdk/lib-dynamodb': {
      DynamoDBDocumentClient: { from: () => ({ send: async ({ name, input }) => {
        const conditional = () => { const error = new Error('conditional'); error.name = 'ConditionalCheckFailedException'; throw error; };
        if (name === 'GetCommand') return { Item: records.get(input.Key.pk) ? structuredClone(records.get(input.Key.pk)) : undefined };
        if (name === 'PutCommand') {
          if (records.has(input.Item.pk)) conditional();
          records.set(input.Item.pk, structuredClone(input.Item)); return {};
        }
        const record = records.get(input.Key.pk), values = input.ExpressionAttributeValues;
        if (input.ConditionExpression.includes(':pending') && (record.status !== values[':pending'] || record.token !== values[':token'])) conditional();
        for (const assignment of input.UpdateExpression.replace('SET ', '').split(', ')) {
          const [key, value] = assignment.split(' = ');
          record[input.ExpressionAttributeNames[key]] = structuredClone(values[value]);
        }
        return {};
      } }) },
      GetCommand: command('GetCommand'), PutCommand: command('PutCommand'), UpdateCommand: command('UpdateCommand'),
    },
  };
  const module = moduleFrom('src/queues/sqs.queue.ts', clients, { process: { env: {
    JOB_STATE_TABLE: 'table', JOB_PAYLOAD_BUCKET: 'bucket', CONTACT_IMPORT_QUEUE_URL: 'queue',
  } } });
  return { ...module, records, objects, messages, failSend: value => { failSend = value; } };
}

test('large spreadsheet payload goes to S3 and a failed SQS send is repaired with the same job ID', async () => {
  const rt = runtime(), queue = new rt.SqsJobQueue('contact-import');
  const data = { fileBase64: 'x'.repeat(2 * 1024 * 1024) };
  rt.failSend(true);
  await assert.rejects(queue.add('import', data, { jobId: 'import-id' }), /unavailable/);
  assert.equal(rt.records.get('contact-import:import-id').status, 'pending-send');
  rt.failSend(false);
  await queue.add('import', data, { jobId: 'import-id' });
  assert.equal(rt.objects.size, 1);
  assert.equal(rt.messages.length, 1);
  assert.ok(Buffer.byteLength(rt.messages[0].MessageBody) < 1000);
  assert.equal(rt.messages[0].MessageGroupId, 'contact-import');
  const state = rt.records.get('contact-import:import-id');
  assert.equal((await rt.loadJobData(state)).fileBase64.length, data.fileBase64.length);
  await rt.updateJob('contact-import', 'import-id', { status: 'completed' });
  await queue.add('import', data, { jobId: 'import-id' });
  assert.equal(rt.messages.length, 1);
});

test('failed continuation publication keeps a recoverable send intent and preserves checkpoint', async () => {
  const rt = runtime(), queue = new rt.SqsJobQueue('contact-import');
  await queue.add('import', {}, { jobId: 'import-id' });
  await rt.updateJob('contact-import', 'import-id', { checkpoint: { offset: 100 }, status: 'active' });
  const state = await rt.readJob('contact-import', 'import-id');
  rt.failSend(true);
  await assert.rejects(rt.continueJob(state));
  const continuation = await rt.readJob('contact-import', 'import-id');
  assert.notEqual(continuation.token, state.token);
  assert.equal(continuation.status, 'pending-send');
  assert.equal(continuation.checkpoint.offset, 100);
  rt.failSend(false);
  await rt.publishJob(continuation);
  assert.equal(rt.messages.length, 2);
  assert.notEqual(rt.messages[0].MessageDeduplicationId, rt.messages[1].MessageDeduplicationId);
});
