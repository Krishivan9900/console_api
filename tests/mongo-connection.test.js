const assert = require('node:assert/strict');
const dns = require('node:dns');
const { test } = require('node:test');
const mongoose = require('mongoose');
const { connectMongo, getSafeErrorMessage } = require('../src/database/mongo.database');

test('redacts MongoDB URI credentials from error messages', () => {
  const message = getSafeErrorMessage(
    new Error('Failed to connect to mongodb+srv://app-user:secret@cluster.example/db'),
  );

  assert.equal(message, 'Failed to connect to <MongoDB URI redacted>');
  assert.equal(message.includes('secret'), false);
});

test('deduplicates connections and retries after failures and disconnections', async () => {
  const originalConnect = mongoose.connect;
  const originalReadyState = mongoose.connection.readyState;
  const originalMongoUri = process.env.MONGODB_URI;
  const originalDnsServers = process.env.MONGODB_DNS_SERVERS;
  const originalConfiguredDnsServers = dns.getServers();
  const originalConsole = {
    error: console.error,
    log: console.log,
    warn: console.warn,
  };
  let attempts = 0;

  console.error = () => {};
  console.log = () => {};
  console.warn = () => {};
  process.env.MONGODB_URI = 'mongodb://localhost/test';
  process.env.MONGODB_DNS_SERVERS = '127.0.0.1, 127.0.0.2';
  mongoose.connection.readyState = 0;
  mongoose.connect = async () => {
    attempts += 1;
    if (attempts === 1) {
      throw new Error('Temporary connection failure');
    }

    mongoose.connection.readyState = 1;
    return mongoose;
  };

  try {
    await assert.rejects(connectMongo(), /Temporary connection failure/);
    assert.deepEqual(dns.getServers(), ['127.0.0.1', '127.0.0.2']);

    const [firstConnection, secondConnection] = await Promise.all([connectMongo(), connectMongo()]);

    assert.equal(firstConnection, mongoose.connection);
    assert.equal(secondConnection, mongoose.connection);
    assert.equal(attempts, 2);

    mongoose.connection.readyState = 0;
    mongoose.connection.emit('disconnected');
    await connectMongo();
    assert.equal(attempts, 3);
  } finally {
    mongoose.connection.emit('disconnected');
    mongoose.connection.readyState = originalReadyState;
    mongoose.connect = originalConnect;
    dns.setServers(originalConfiguredDnsServers);
    console.error = originalConsole.error;
    console.log = originalConsole.log;
    console.warn = originalConsole.warn;

    if (originalMongoUri === undefined) {
      delete process.env.MONGODB_URI;
    } else {
      process.env.MONGODB_URI = originalMongoUri;
    }

    if (originalDnsServers === undefined) {
      delete process.env.MONGODB_DNS_SERVERS;
    } else {
      process.env.MONGODB_DNS_SERVERS = originalDnsServers;
    }
  }
});
