const dns = require('node:dns');
const mongoose = require('mongoose');

let connectionPromise;

function configureMongoDns() {
  const configuredServers = process.env.MONGODB_DNS_SERVERS?.trim();
  if (!configuredServers) {
    return;
  }

  const servers = configuredServers
    .split(',')
    .map((server) => server.trim())
    .filter(Boolean);

  if (servers.length === 0) {
    throw new Error('MONGODB_DNS_SERVERS must contain at least one DNS server.');
  }

  dns.setServers(servers);
}

function getSafeErrorMessage(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi, '<MongoDB URI redacted>');
}

async function connectMongo() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  const uri = process.env.MONGODB_URI?.trim();

  if (!uri) {
    throw new Error('MONGODB_URI must be configured.');
  }

  if (!connectionPromise) {
    configureMongoDns();
    connectionPromise = mongoose
      .connect(uri, {
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS: 45000,
        maxPoolSize: 10,
        minPoolSize: 1,
        retryWrites: true,
      })
      .then(() => {
        console.log('MongoDB Atlas connected successfully');
        console.log('Database:', mongoose.connection.name);
        return mongoose.connection;
      })
      .catch((error) => {
        connectionPromise = undefined;
        console.error('MongoDB connection error:', getSafeErrorMessage(error));
        throw error;
      });
  }

  return connectionPromise;
}

function isMongoConnected() {
  return mongoose.connection.readyState === 1;
}

function getCollectionModel(collectionName) {
  if (!collectionName || typeof collectionName !== 'string') {
    throw new Error('Valid collection name is required.');
  }

  const modelName = `Console_${collectionName}`;

  if (mongoose.models[modelName]) {
    return mongoose.models[modelName];
  }

  const schema = new mongoose.Schema(
    {
      id: {
        type: String,
        required: true,
        unique: true,
      },
    },
    {
      collection: collectionName,
      strict: false,
      versionKey: false,
      minimize: false,
    },
  );

  return mongoose.model(modelName, schema, collectionName);
}

mongoose.connection.on('disconnected', () => {
  if (mongoose.connection.readyState !== 2) {
    connectionPromise = undefined;
  }
  console.warn('MongoDB disconnected');
});

mongoose.connection.on('error', (error) => {
  console.error('MongoDB error:', getSafeErrorMessage(error));
});

module.exports = {
  connectMongo,
  getCollectionModel,
  getSafeErrorMessage,
  isMongoConnected,
};
