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
    console.log("Req body",req.body)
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
   * Handle Meta webhook callbacks
   */
  handleWebhook = async (req: Request, res: Response) => {
    // Acknowledge immediately. Meta redelivers the same event if we don't answer
    // in time, and slow work (media download, FPO lead import, chatbot HTTP nodes)
    // was making the whole flow run again for every redelivery.
    res.status(200).json({ success: true });

    try {
      await this.processWebhookPayload(req.body);
    } catch (error) {
      console.error('❌ Webhook processing error:', error);
    }
  };

  private processWebhookPayload = async ({ entry }: any) => {

  console.log("STEP 1: ENTRY COUNT", entry?.length);

  for (const item of entry || []) {
    console.log("STEP 2: WABA ID", item.id);

    for (const change of item.changes || []) {

      console.log("STEP 3: FIELD", change.field);

      if (change.field === "messages") {
        const value = change.value;

        console.log(
          "STEP 4: PHONE NUMBER ID",
          value.metadata?.phone_number_id
        );

        console.log(
          "STEP 5: INCOMING MESSAGES",
          value.messages?.length
        );

        for (const message of value.messages || []) {

          console.log("STEP 6: MESSAGE ID", message.id);
          console.log("STEP 7: MESSAGE FROM", message.from);
          console.log("STEP 8: MESSAGE TEXT", message.text?.body);

          const isFirstDelivery =
            await MessageService.claimInboundMessage(message.id);

          console.log("STEP 9: FIRST DELIVERY", isFirstDelivery);

          // Continue with your existing processing logic.
        }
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

    console.log("Bulk send messages request received", messages);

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
