const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const importJobSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  company_id: { type: String, default: null, index: true },
  status: { type: String, default: null, index: true },
  job_type: { type: String, default: null },
  import_options: { type: mongoose.Schema.Types.Mixed, default: null },
  processed_rows: { type: Number, default: 0 },
  total_rows: { type: Number, default: 0 },
  successful_rows: { type: Number, default: 0 },
  failed_rows: { type: Number, default: 0 },
  skipped_rows: { type: Number, default: 0 },
  progress_percentage: { type: Number, default: 0 },
  started_at: { type: Date, default: null },
  completed_at: { type: Date, default: null },
  failed_at: { type: Date, default: null },
  result: { type: mongoose.Schema.Types.Mixed, default: null },
  error_message: { type: String, default: null },
  error_stack: { type: String, default: null },
  deleted_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ImportJob = mongoose.model('ImportJob', importJobSchema, 'import_jobs');

class ImportJobModel extends MongooseBaseModel {
  constructor() {
    super(ImportJob);
  }

  /** A redelivered WhatsApp upload must resolve to the same database job. */
  async createFpoImport(data) {
    const importOptions = typeof data.import_options === 'string'
      ? data.import_options
      : JSON.stringify(data.import_options ?? {});
    try {
      const doc = await this.model.create({ ...data, import_options: importOptions });
      return { job: doc.toObject(), created: true };
    } catch (error) {
      if (error.code === 11000) {
        return { job: await this.findById(data.id), created: false };
      }
      throw error;
    }
  }

  async confirmWhatsAppUpload(id) {
    return this.model.updateOne(
      { id, status: 'awaiting_confirmation', 'whatsapp.expiresAt': { $gt: Date.now() } },
      { $set: { status: 'queued' } },
    ).exec();
  }

  _parseImportOptions(value) {
    if (!value) return {};
    if (typeof value === 'object') return value;
    try { return JSON.parse(value); } catch { return {}; }
  }

  /** Claim before sending: retries and multiple nodes cannot repeat a notification. */
  async claimFpoNotification(jobId, phase) {
    const key = `${phase}_claimed`;
    const job = await this.findById(jobId);
    if (!job) return false;
    const options = this._parseImportOptions(job.import_options);
    if (options[key] === true || options[key] === 'true') return false;
    options[key] = true;
    const updated = await this.model.updateOne(
      { id: jobId },
      { $set: { import_options: JSON.stringify(options), updated_at: new Date() } },
    ).exec();
    return updated.modifiedCount > 0 || updated.matchedCount > 0;
  }

  async findByCompany(companyId, filters = {}) {
    const filter = { company_id: companyId, deleted_at: null };
    if (filters.status) filter.status = filters.status;
    if (filters.job_type) filter.job_type = filters.job_type;
    return this.model.find(filter).sort({ created_at: -1 }).lean().exec();
  }

  async findByStatus(status) {
    return this.model.find({ status, deleted_at: null })
      .sort({ created_at: 1 }).lean().exec();
  }

  async updateStatus(jobId, status, data = {}) {
    const updateData = { status, ...data };
    if (status === 'processing' && !data.started_at) {
      updateData.started_at = new Date();
    } else if (status === 'completed' && !data.completed_at) {
      updateData.completed_at = new Date();
    } else if (status === 'failed' && !data.failed_at) {
      updateData.failed_at = new Date();
    }
    return this.update(jobId, updateData);
  }

  async updateProgress(jobId, progressData) {
    const job = await this.findById(jobId);
    if (!job) {
      throw new Error('Job not found');
    }
    const processed = progressData.processed_rows || job.processed_rows || 0;
    const total = job.total_rows || 1;
    const progress_percentage = Math.round((processed / total) * 100);
    const updateData = {
      ...progressData,
      progress_percentage,
    };
    return this.update(jobId, updateData);
  }

  async markAsCompleted(jobId, result) {
    return this.updateStatus(jobId, 'completed', {
      result,
      completed_at: new Date(),
      progress_percentage: 100,
    });
  }

  async markAsFailed(jobId, error) {
    return this.updateStatus(jobId, 'failed', {
      error_message: error.message,
      error_stack: error.stack,
      failed_at: new Date(),
    });
  }

  async incrementProcessed(jobId, type = 'successful') {
    const job = await this.findById(jobId);
    if (!job) {
      throw new Error('Job not found');
    }
    const processed_rows = (job.processed_rows || 0) + 1;
    const successful_rows = type === 'successful' ? (job.successful_rows || 0) + 1 : job.successful_rows;
    const failed_rows = type === 'failed' ? (job.failed_rows || 0) + 1 : job.failed_rows;
    const skipped_rows = type === 'skipped' ? (job.skipped_rows || 0) + 1 : job.skipped_rows;
    return this.updateProgress(jobId, {
      processed_rows,
      successful_rows,
      failed_rows,
      skipped_rows,
    });
  }

  async getActiveJobs(companyId) {
    return this.model.find({
      company_id: companyId,
      status: { $in: ['queued', 'processing'] },
      deleted_at: null,
    }).sort({ created_at: -1 }).lean().exec();
  }

  async getRecentJobs(companyId, limit = 10) {
    return this.model.find({ company_id: companyId, deleted_at: null })
      .sort({ created_at: -1 }).limit(limit).lean().exec();
  }
}

module.exports = new ImportJobModel();
module.exports.default = module.exports;
