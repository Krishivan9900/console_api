const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const { getPhoneNumberVariants } = require('../../phone.utils');
const { connectMongo } = require('../../database/mongo.database');

/**
 * @typedef {Object} UserModel
 * @property {(id: string) => Promise<any>} findById
 * @property {(conditions: Object) => Promise<any>} findOneByConditions
 * @property {(conditions?: Object) => Promise<any[]>} findAll
 * @property {(data: Object) => Promise<any>} create
 * @property {(id: string, data: Object) => Promise<any>} update
 * @property {(id: string) => Promise<number>} delete
 * @property {(conditions?: Object) => Promise<number>} count
 * @property {(email: string | undefined) => Promise<any>} findByEmail
 * @property {(phone: string) => Promise<any>} findByPhone
 * @property {(identifier: string) => Promise<any>} findByEmailOrPhone
 * @property {(role: string, filters?: Object) => Promise<any[]>} findByRole
 * @property {(companyId: string, role: string, filterRole?: string) => Promise<any[]>} findAllUserByCompanyId
 * @property {(userId: string, ipAddress: string) => Promise<any>} updateLastLogin
 * @property {(userId: string, hashedPassword: string) => Promise<any>} changePassword
 * @property {(userId: string) => Promise<any>} softDelete
 * @property {(data: Object) => Promise<any>} createUser
 * @property {(userId: string, data: Object) => Promise<any>} updateUser
 * @property {(userId: string) => Promise<any>} findByUserId
 */

const userRoles = [
  'superadmin',
  'admin',
  'manager',
  'user',
  'company',
  'USER',
  'fpo',
  'farmer',
  'trader',
  'agricultural_transport_service',
  'micro_entrepreneur',
  'vle',
  'agricultural_machinery_service_provider',
  'agricultural_input_supplier',
  'livestock_farmer',
];

const userSchema = new mongoose.Schema({
  id: {
    type: String,
    default: randomUUID,
    required: true,
    immutable: true,
  },
  company_id: { type: String, default: null },
  name: { type: String, required: true, maxlength: 255 },
  email: { type: String, default: null },
  phone: { type: String, default: null, maxlength: 50 },
  password: { type: String, required: true, maxlength: 255 },
  role: { type: String, enum: userRoles, default: 'company', required: true },
  status: {
    type: String,
    enum: ['active', 'inactive', 'suspended'],
    default: 'active',
  },
  parent_user_id: { type: String, default: null },
  user_id: { type: String, default: null },
  role_id: { type: String, default: null },
  role_type: { type: String, default: null },
  user_role: { type: String, default: null },
  native_language: { type: String, default: null },
  avatar: { type: String, maxlength: 500 },
  image_url: { type: String, default: null },
  location: { type: mongoose.Schema.Types.Mixed, default: {} },
  state: { type: String, default: null },
  state_info: { type: mongoose.Schema.Types.Mixed, default: null },
  permissions: { type: mongoose.Schema.Types.Mixed, default: null },
  settings: { type: mongoose.Schema.Types.Mixed, default: null },
  assigned_plan: { type: String, default: null },
  last_login_at: { type: Date, default: null },
  last_login_ip: { type: String, maxlength: 50 },
  deleted_at: { type: Date, default: null },
}, {
  collection: 'users',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  minimize: false,
  strict: false,
});

userSchema.index({ id: 1 }, { unique: true });
userSchema.index({ email: 1 }, {
  unique: true,
  partialFilterExpression: { email: { $type: 'string' } },
});
userSchema.index({ phone: 1 }, {
  unique: true,
  partialFilterExpression: { phone: { $type: 'string' } },
});
userSchema.index({ company_id: 1 });
userSchema.index({ role: 1 });
userSchema.index({ status: 1 });

function toUserRecord(user) {
  if (!user) return null;
  const record = user.toObject ? user.toObject() : { ...user };
  delete record._id;
  delete record.__v;
  return record;
}

async function findOneRecord(query) {
  await connectMongo();
  return this.findOne(query).select('-_id -__v').lean().exec();
}

userSchema.statics.findById = function (id) {
  return findOneRecord.call(this, { id });
};

userSchema.statics.findOneByConditions = function (conditions) {
  return findOneRecord.call(this, conditions);
};

userSchema.statics.findAll = async function (conditions = {}) {
  await connectMongo();
  return this.find(conditions).select('-_id -__v').lean().exec();
};

userSchema.statics.create = async function (data) {
  await connectMongo();
  const user = new this({ ...data, id: data.id || randomUUID() });
  await user.save();
  return toUserRecord(user);
};

userSchema.statics.update = async function (id, data) {
  await connectMongo();
  const updates = { ...data, updated_at: new Date() };
  delete updates.id;
  return this.findOneAndUpdate(
    { id },
    { $set: updates },
    { new: true, runValidators: true },
  ).select('-_id -__v').lean().exec();
};

userSchema.statics.delete = async function (id) {
  await connectMongo();
  const result = await this.deleteOne({ id }).exec();
  return result.deletedCount;
};

userSchema.statics.count = async function (conditions = {}) {
  await connectMongo();
  return this.countDocuments(conditions).exec();
};

userSchema.statics.findByEmail = function (email) {
  return findOneRecord.call(this, { email, deleted_at: null });
};

userSchema.statics.findByPhone = function (phone) {
  return findOneRecord.call(this, { phone: { $in: getPhoneNumberVariants(phone) } });
};

userSchema.statics.findByEmailOrPhone = function (identifier) {
  return findOneRecord.call(this, {
    deleted_at: null,
    $or: [
      { email: identifier },
      { phone: { $in: getPhoneNumberVariants(identifier) } },
    ],
  });
};

userSchema.statics.findByRole = async function (role, filters = {}) {
  await connectMongo();
  return this.find({
    role,
    deleted_at: null,
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.company_id ? { company_id: filters.company_id } : {}),
  }).sort({ created_at: -1 }).select('-_id -__v').lean().exec();
};

userSchema.statics.findAllUserByCompanyId = async function (companyId, role, filterRole) {
  await connectMongo();
  const conditions = { deleted_at: null };
  if (role !== 'superadmin') conditions.company_id = companyId;
  if (filterRole) conditions.role = filterRole;
  return this.find(conditions).select('-_id -__v').lean().exec();
};

userSchema.statics.updateLastLogin = function (userId, ipAddress) {
  return this.update(userId, { last_login_at: new Date(), last_login_ip: ipAddress });
};

userSchema.statics.changePassword = function (userId, hashedPassword) {
  return this.update(userId, { password: hashedPassword });
};

userSchema.statics.softDelete = function (userId) {
  return this.update(userId, { deleted_at: new Date(), status: 'inactive' });
};

userSchema.statics.createUser = function (data) {
  const { name, email, phone, password, role, company_id } = data;
  return this.create({ name, email, phone, password, role, company_id });
};

userSchema.statics.updateUser = function (userId, data) {
  const updates = {};
  for (const field of ['name', 'email', 'phone', 'role']) {
    if (data[field]) updates[field] = data[field];
  }
  return this.update(userId, updates);
};

/** @type {UserModel} */
module.exports = mongoose.models.User || mongoose.model('User', userSchema);
