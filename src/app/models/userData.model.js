const mongoose = require('mongoose');
const { getPhoneNumberVariants } = require('../../phone.utils');
const { connectMongo } = require('../../database/mongo.database');

const userDataSchema = new mongoose.Schema({
  id: { type: String, default: null, index: true },
  user_id: { type: String, default: null, index: true },
  mobile_number: { type: String, default: null, index: true },
  role: { type: String, default: null, index: true },
  userType: { type: String, default: null },
  first_name: { type: String, default: null },
  last_name: { type: String, default: null },
  email: { type: String, default: null },
  state: { type: String, default: null },
  district: { type: String, default: null },
  village: { type: String, default: null },
  status: { type: String, default: null },
  isActive: { type: Boolean, default: null },
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
  deletedBy: { type: String, default: null },
  partnerRole: { type: String, default: null },
  partner_mode: { type: String, default: null },
  passwordHash: { type: String, default: null },
  creationSource: { type: String, default: null },
}, {
  collection: 'user_data',
  timestamps: { createdAt: 'created_at', updatedAt: 'updatedAt' },
  versionKey: false,
  strict: false,
});

userDataSchema.statics.findByMobileNumber = async function (mobileNumber) {
  await connectMongo();
  const variants = getPhoneNumberVariants(mobileNumber);
  return this.find({
    mobile_number: { $in: variants },
  }).lean().exec();
};

userDataSchema.statics.findActiveByMobileNumber = async function (mobileNumber) {
  const records = await this.findByMobileNumber(mobileNumber);
  return records.filter(record =>
    record.isDeleted !== true &&
    record.deletedAt == null &&
    record.deleted_at == null &&
    record.isActive !== false &&
    (!record.status || String(record.status).trim().toLowerCase() === 'active')
  );
};

const UserData = mongoose.models.UserData || mongoose.model('UserData', userDataSchema);

module.exports = UserData;
module.exports.default = module.exports;
