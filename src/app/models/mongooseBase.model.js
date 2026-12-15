const { randomUUID } = require('node:crypto');
const { connectMongo } = require('../../database/mongo.database');

function toPlain(doc) {
  if (!doc) return doc;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  delete obj._id;
  delete obj.__v;
  return obj;
}

class MongooseBaseModel {
  constructor(model) {
    this.model = model;
  }

  async findById(id) {
    await connectMongo();
    return toPlain(await this.model.findOne({ id }).lean().exec());
  }

  async findOne(conditions) {
    await connectMongo();
    return toPlain(await this.model.findOne(conditions).lean().exec());
  }

  async findAll(conditions = {}) {
    await connectMongo();
    return (await this.model.find(conditions).lean().exec()).map(toPlain);
  }

  async create(data) {
    await connectMongo();
    const record = { ...data, id: data.id || randomUUID() };
    return toPlain(await this.model.create(record));
  }

  async update(id, data) {
    await connectMongo();
    const update = { ...data, updated_at: new Date() };
    delete update.id;
    return toPlain(await this.model.findOneAndUpdate(
      { id },
      { $set: update },
      { new: true, runValidators: true },
    ).lean().exec());
  }

  async delete(id) {
    await connectMongo();
    const result = await this.model.deleteOne({ id }).exec();
    return result.deletedCount;
  }

  async count(conditions = {}) {
    await connectMongo();
    return this.model.countDocuments(conditions).exec();
  }
}

module.exports = MongooseBaseModel;
