import { Request, Response } from 'express';
import { successResponse, tryCatchAsync } from '@surefy/utils/Controller';
import { HttpStatusCode } from '@surefy/utils/HttpStatusCode';
import MessageService from '@surefy/console/services/message.service';
import { AuthRequest } from '@surefy/middleware/auth.middleware';
import HTTP400Error from '@surefy/exceptions/HTTP400Error';
import { v4 as uuidv4, validate as uuidValidate } from "uuid";
import { handleIncomingMessageChatBot } from  "@surefy/console/app/services/chatbot/chatbot.service"
import MetaService from '@surefy/console/services/meta.service';
import { submitFpoLeadImport } from '../../services/fpoLeadImport.service';
import { stringify } from 'querystring';
import { enqueueMetaWebhook } from '../../services/metaWebhookQueue.service';

class MessageController {
  /**
   * POST /v1/messages/send
   * Send a message
   */
  sendMessage = tryCatchAsync(async (req: AuthRequest, res: Response) => {
    const { phone_number_id, to, type,profile_name, text, template, image, video, document, audio, interactive, location, contacts, sticker, reaction, context, campaign_id } = req.body;

    if (!phone_number_id || !to || !type) {
      throw new HTTP400Error({ message: 'Phone number ID, recipient, and message type are required' });
    }

    const message = await MessageService.sendMessage({
      messageUUID: uuidv4(),
      user_id: req.userId!,
      company_id: req.companyId!,
      campaign_id: campaign_id || undefined,
      phone_number_id,
      profile_name,
      to,
      type,
      text,
      template,
      image,
      video,
      document,
      audio,
      interactive,
      location,
      contacts,
      sticker,
      reaction,
      context,
    });

    return successResponse(req, res, 'Message sent successfully', message, HttpStatusCode.CREATED);
  });

  /**
   * POST /v1/messages/send
   * Send a message
   */
  sendPublicMessage = tryCatchAsync(async (req: AuthRequest, res: Response) => {
    const { user_id,company_id, phone_number_id, to, type,profile_name, text, template, image, video, document, audio, interactive, location, contacts, sticker, reaction, context, campaign_id } = req.body;
    if (!phone_number_id || !to || !type || !user_id) {
      throw new HTTP400Error({ message: 'Phone number ID, recipient, and message type are required' });
    }

    const message = await MessageService.sendMessage({
      messageUUID: uuidv4(),
      user_id: user_id,
      company_id,
      phone_number_id,
      profile_name,
      to,
      type,
      text,
      template,
      image,
      video,
      document,
      audio,
      interactive,
      location,
      contacts,
      sticker,
      reaction,
      context,
    });

    return successResponse(req, res, 'Message sent successfully', message, HttpStatusCode.CREATED);
  });


  /**
   * POST /v1/messages/mark-read
   * Mark message as read
   */
  markAsRead = tryCatchAsync(async (req: AuthRequest, res: Response) => {
    const { phone_number_id, message_id } = req.body;

    if (!phone_number_id || !message_id) {
      throw new HTTP400Error({ message: 'Phone number ID and message ID are required' });
    }

    const result = await MessageService.markAsRead({
      company_id: req.companyId!,
      phone_number_id,
      message_id,
    });

    return successResponse(req, res, 'Message marked as read', result);
  });

  /**
   * GET /v1/messages
   * Get messages for company with pagination, filtering, and search
   */
  getMessages = tryCatchAsync(async (req: AuthRequest, res: Response) => {
    const {
      status,
      direction,
      type,
      phone_number_id,
      from_date,
      to_date,
      search,
      page,
      limit,
      sort_by,
      sort_order
    } = req.query;

    const result = await MessageService.getMessages(req.companyId!,req.userId!, {
      status,
      direction,
      type,
      phone_number_id,
      from_date: from_date ? new Date(from_date as string) : undefined,
      to_date: to_date ? new Date(to_date as string) : undefined,
      search,
      page,
      limit,
      sort_by,
      sort_order,
    });

    return successResponse(req, res, 'Messages retrieved successfully', result);
  });

  /**
   * GET /v1/messages/stats
   * Get message statistics
   */
  getStats = tryCatchAsync(async (req: AuthRequest, res: Response) => {
    const { from_date, to_date } = req.query;

    const stats = await MessageService.getMessageStats(
      req.companyId!,
      from_date ? new Date(from_date as string) : undefined,
      to_date ? new Date(to_date as string) : undefined,
    );

    return successResponse(req, res, 'Message statistics retrieved successfully', stats);
  });

  /**
   * POST /v1/webhook
   * Persist Meta callbacks to SQS before acknowledging them.
   */
  handleWebhook = async (req: Request, res: Response) => {
    try {
      const queued = await enqueueMetaWebhook(req.body);
      return res.status(200).json({ success: true, queued });
    } catch (error) {
      console.error(
        'Webhook durable enqueue failed:',
        error instanceof Error ? error.name : 'Unknown error'
      );
      return res.status(503).json({
        success: false,
        message: 'Webhook could not be durably queued.',
      });
    }
  };

  processWebhookPayload = async (payload: any) => {
    const entry = payload?.entry;
    console.log('STEP 1: ENTRY COUNT', Array.isArray(entry) ? entry.length : 0);

    const runStage = async <T>(stage: string, operation: () => T | Promise<T>): Promise<T> => {
      try {
        return await operation();
      } catch (error) {
        console.error(
          `Webhook stage failed: ${stage}`,
          error instanceof Error ? error.name : 'Unknown error'
        );
        throw error;
      }
    };

    const processClaimedEvent = async (
      eventKey: string,
      stage: string,
      operation: () => Promise<void>
    ): Promise<boolean> => {
      const claimed = await runStage(`${stage} claim`, () =>
        MessageService.claimInboundMessage(eventKey)
      );
      if (!claimed) {
        console.log('Duplicate webhook event skipped');
        return false;
      }

      try {
        await operation();
        await runStage(`${stage} completion`, () =>
          MessageService.completeInboundMessage(eventKey)
        );
        return true;
      } catch (error) {
        try {
          await MessageService.failInboundMessage(eventKey, error);
        } catch (failure) {
          console.error(
            `Webhook event failure checkpoint failed: ${stage}`,
            failure instanceof Error ? failure.name : 'Unknown error'
          );
        }
        throw error;
      }
    };

    for (const item of Array.isArray(entry) ? entry : []) {
      console.log('STEP 2: WABA ID', item.id ? 'present' : 'missing');

      for (const change of item.changes || []) {
        console.log('STEP 3: FIELD', change.field);
        if (change.field !== 'messages') continue;

        const value = change.value || {};
        const phoneNumberId = value.metadata?.phone_number_id;
        console.log('STEP 4: PHONE NUMBER ID', phoneNumberId ? 'present' : 'missing');

        for (const status of value.statuses || []) {
          const statusEventKey = [
            'status',
            phoneNumberId || 'unknown',
            status.id,
            status.status,
            status.timestamp,
          ].join(':');

          await processClaimedEvent(statusEventKey, 'delivery status update', async () => {
            await runStage('delivery status update', () =>
              MessageService.handleStatusUpdate({
                wamid: status.id,
                status: status.status,
                timestamp: status.timestamp,
                error: status.errors?.[0],
              })
            );
          });
        }

        const messages = value.messages || [];
        console.log('STEP 5: INCOMING MESSAGES', messages.length);

        for (const message of messages) {
          console.log('STEP 6: MESSAGE ID', message.id ? 'present' : 'missing');
          console.log('STEP 7: MESSAGE FROM', message.from ? 'present' : 'missing');
          console.log('STEP 8: MESSAGE TYPE', message.type);

          const isFirstDelivery = await processClaimedEvent(
            message.id,
            'incoming message processing',
            async () => {
            const senderQueueKey = `${phoneNumberId}:${message.from}`;
            await runStage('sender queue processing', () =>
              MessageService.runInSenderQueue(senderQueueKey, async () => {
                if (
                  message.type === 'order' &&
                  message.order &&
                  Array.isArray(message.order.product_items)
                ) {
                  message.productItems = message.order.product_items;
                  await runStage('incoming order processing', () =>
                    MessageService.processIncomingOrderMessage({
                      ...message,
                      phone_number_id: phoneNumberId,
                    })
                  );
                }

                await runStage('incoming message persistence', () =>
                  MessageService.saveIncomingMessage({
                    phone_number_id: phoneNumberId,
                    profile_name: value.contacts?.[0]?.profile?.name || '',
                    message_id: message.id,
                    from: message.from,
                    type: message.type,
                    content: message,
                    context: message?.context?.id,
                  })
                );

                const document = message.document;
                const filename = String(document?.filename || '').toLowerCase();
                const isSpreadsheet =
                  message.type === 'document' &&
                  Boolean(document?.id) &&
                  ([
                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    'application/vnd.ms-excel',
                    'text/csv',
                    'application/csv',
                  ].includes(document?.mime_type) ||
                    /\.(xlsx|xls|csv)$/.test(filename));

                if (isSpreadsheet) {
                  try {
                    const media = await runStage('spreadsheet download', () =>
                      MetaService.downloadMediaBuffer(document.id)
                    );
                    await runStage('FPO spreadsheet import submission', () =>
                      submitFpoLeadImport({
                        file: media.buffer,
                        phoneNumberId,
                        uploadingFpoPhone: message.from,
                        messageId: message.id,
                        document,
                      })
                    );
                  } catch (error: any) {
                    if (error?.code === 'FPO_IMPORT_QUEUE_UNAVAILABLE') {
                      throw error;
                    }

                    console.error(
                      error?.details?.code === 'FPO_IMPORT_FORMAT'
                        ? 'FPO spreadsheet rejected by format validation'
                        : 'FPO spreadsheet processing failed'
                    );
                    await runStage('spreadsheet error notification', () =>
                      MessageService.sendChatBotMessage(phoneNumberId, message.from, {
                        type: 'text',
                        text:
                          error?.details?.code === 'FPO_IMPORT_FORMAT'
                            ? error.message
                            : 'We could not process this Excel file. Please use the FPO lead template and try again.',
                      })
                    );
                    return;
                  }

                  return;
                }

                await runStage('chatbot message processing', () =>
                  handleIncomingMessageChatBot(
                    phoneNumberId,
                    message,
                    value.contacts?.[0]?.profile?.name
                  )
                );
              })
            );
            }
          );
          console.log('STEP 9: FIRST DELIVERY', isFirstDelivery);
        }
      }
    }
  };

  

  

  /**
   * GET /v1/webhook
   * Verify Meta webhook
   */
  verifyWebhook = tryCatchAsync(async (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && token === process.env.META_WEBHOOK_VERIFY_TOKEN) {
      return res.status(200).send(challenge);
    } else {
      return res.status(403).send('Forbidden');
    }
  });

  /**
   * POST /v1/messages/bulk-send
   * Send multiple messages in bulk (max 1000 per request)
   */
  bulkSendMessages = tryCatchAsync(async (req: AuthRequest, res: Response) => {
    const { messages } = req.body;

    console.log('Bulk send messages request received', {
      count: Array.isArray(messages) ? messages.length : 0,
    });

    if (!messages || !Array.isArray(messages)) {
      throw new HTTP400Error({ message: 'Messages array is required' });
    }

    const result = await MessageService.bulkSendMessages(req.userId!, messages);

    return successResponse(req, res, 'Bulk messages queued for sending', result, HttpStatusCode.ACCEPTED);
  });

  getMessagesConversations = tryCatchAsync(async(req:AuthRequest,res:Response)=>{
    const {phone_number_id} = req.query
    const userMessages = await MessageService.getMessagesConversation(req.userId!,phone_number_id)
    return successResponse(req, res, 'Message Retrived succesfully', userMessages);
  })

  getLeadConversations = tryCatchAsync(async(req:AuthRequest,res:Response)=>{
    const {phone_number_id,leadNumber,time_frame} = req.query
    const userMessages = await MessageService.getLeadConversations(leadNumber,phone_number_id, req.userId!,time_frame)
    return successResponse(req,res,"Lead Message Retreived Succesfuly",userMessages)
  })

  getUserStats = tryCatchAsync(async(req:AuthRequest,res:Response)=>{
      console.log("User Id",req.userId!)
      const userStats = await MessageService.getUserStats(req.userId!)
      return successResponse(req,res, 'User Stats retrieved successfully', userStats)
  })

}

export default new MessageController();
