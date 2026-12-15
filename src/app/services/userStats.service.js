const { connectMongo, getCollectionModel } = require('../../database/mongo.database');

async function getUserStats(userId) {
  await connectMongo();
  const count = async (collection, conditions = {}) =>
    getCollectionModel(collection).countDocuments(conditions).exec();
  const countUniquePhones = async () => {
    const distinct = await getCollectionModel('messages')
      .distinct('to_phone', { user_id: userId }).exec();
    return distinct.length;
  };

  const [
    campaigns_count,
    chatbot_count,
    contacts_count,
    contact_lists_count,
    sent_count,
    failed_count,
    delivered_count,
    total_count,
    received_count,
    message_template_count,
    templates_count,
    unique_contacts_count,
  ] = await Promise.all([
    count('campaigns', { user_id: userId }),
    count('chat_bot', { user_id: userId }),
    count('contacts', { user_id: userId }),
    count('contact_lists', { user_id: userId }),
    count('messages', { user_id: userId, status: 'sent' }),
    count('messages', { user_id: userId, status: 'failed' }),
    count('messages', { user_id: userId, status: 'delivered' }),
    count('messages', { user_id: userId }),
    count('messages', { user_id: userId, status: 'received' }),
    count('messages', { user_id: userId, type: 'template' }),
    count('templates', { user_id: userId }),
    countUniquePhones(),
  ]);

  return {
    campaigns_count,
    chatbot_count,
    contacts_count,
    contact_lists_count,
    sent_count,
    failed_count,
    delivered_count,
    total_count,
    received_count,
    message_template_count,
    templates_count,
    unique_contacts_count,
    total_messages: sent_count + failed_count + delivered_count,
  };
}

module.exports = { getUserStats };
