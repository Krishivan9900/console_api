const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const passwordResetSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  user_id: { type: String, default: null, index: true },
  email: { type: String, default: null, index: true },
  otp_hash: { type: String, default: null },
  expires_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const PasswordReset = mongoose.model('PasswordReset', passwordResetSchema, 'password_resets');

class PasswordResetModel extends MongooseBaseModel {
  constructor() {
    super(PasswordReset);
  }

  async findByOtp(otp, email) {
    return this.model.findOne({
      otp_hash: otp,
      email,
      expires_at: { $gt: new Date() },
    }).lean().exec();
  }

  async findLatestByEmail(email) {
    return this.model.findOne({ email }).sort({ created_at: -1 }).lean().exec();
  }

  async deleteByUserId(userId) {
    const result = await this.model.deleteMany({ user_id: userId }).exec();
    return result.deletedCount;
  }
}

module.exports = new PasswordResetModel();
module.exports.default = module.exports;
