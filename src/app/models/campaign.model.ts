import { BaseModel } from '@surefy/models/base.model';

class CampaignModel extends BaseModel {
  constructor() {
    super('campaigns');
  }

  async createWithRecipients(data: Record<string, any>, recipients: Record<string, any>[]) {
    const encode = (row: Record<string, any>) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value && typeof value === 'object' && !(value instanceof Date) ? JSON.stringify(value) : value]));
    return this.db.transaction(async trx => {
      const [campaign] = await trx('campaigns').insert(encode(data)).returning('*');
      for (let offset = 0; offset < recipients.length; offset += 200) await trx('campaign_messages').insert(recipients.slice(offset, offset + 200).map(row => encode({ ...row, campaign_id: campaign.id })));
      return campaign;
    });
  }

  async findByCompany(userId:string, filters: any = {}) {
    let query = this.query()
      .whereNull('deleted_at')
      .where({ user_id: userId });

    if (filters.status) {
      query = query.where({ status: filters.status });
    }

    if (filters.phone_number_id) {
      query = query.where({ phone_number_id: filters.phone_number_id });
    }

    if (filters.search) {
      query = query.where((builder) => {
        builder
          .where('name', 'ilike', `%${filters.search}%`)
          .orWhere('description', 'ilike', `%${filters.search}%`);
      });
    }

    return query.orderBy('created_at', 'desc');
  }

  async getUserCampaigns(userId:string){
    const userCampaigns = await this.query().where({user_id:userId})
    return userCampaigns
  }


  async updateStatus(campaignId: string, status: string, additionalData: any = {}) {
    const updateData: any = { status, ...additionalData };

    if (status === 'running' && !additionalData.started_at) {
      updateData.started_at = new Date();
    }

    if ((status === 'completed' || status === 'failed') && !additionalData.completed_at) {
      updateData.completed_at = new Date();
    }

    return this.update(campaignId, updateData);
  }

  async updateCounts(campaignId: string, counts: {
    total_recipients?: number;
    sent_count?: number;
    delivered_count?: number;
    read_count?: number;
    failed_count?: number;
    invalid_numbers_count?: number;
    total_cost?: number;
  }) {
    return this.update(campaignId, counts);
  }

  async incrementCount(campaignId: string, field: string, amount: number = 1) {
    return this.query()
      .where({ id: campaignId })
      .increment(field, amount);
  }

  async getScheduledCampaigns() {
    return this.query()
      .where({ status: 'scheduled' })
      .where('scheduled_at', '<=', new Date())
      .whereNull('deleted_at');
  }

  async getRunningCampaigns() {
    return this.query()
      .where({ status: 'running' })
      .whereNull('deleted_at');
  }
}

export default new CampaignModel();
