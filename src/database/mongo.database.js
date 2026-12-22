const mongoose = require('mongoose');

let connectionPromise;

async function connectMongo() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error('MONGODB_URI must be configured.');
  }

  if (!connectionPromise) {
    connectionPromise = mongoose
      .connect(uri, {
        serverSelectionTimeoutMS: 10000,
      })
      .then(() => mongoose.connection)
      .catch((error) => {
        connectionPromise = undefined;
        throw error;
      });
  }

  return connectionPromise;
}

function isMongoConnected() {
  return mongoose.connection.readyState === 1;
}

function getCollectionModel(collectionName) {
  const modelName = `Console_${collectionName}`;
  if (mongoose.models[modelName]) {
    return mongoose.models[modelName];
  }

  const schema = new mongoose.Schema(
    {
      id: { type: String, required: true, unique: true },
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

module.exports = { connectMongo, getCollectionModel, isMongoConnected };
