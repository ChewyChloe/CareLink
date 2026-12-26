import { SettingsCommandService } from '../settings-commands/settings-command.service';
import { LINE_PHOTO_KIND, LineActionsService } from '../settings-commands/line-actions.service';
import { alreadyRecordedText } from '../care/duplicate-check';
import { liffIdFromEnv } from '../../common/liff';
import { ArrangementsService } from '../arrangements/arrangements.service';
import { PickupService } from '../pickup/pickup.service';
import { pickupDoneCard } from '../pickup/pickup-check';
import { appOrigin } from '../../common/liff';
import { Injectable, Logger, Optional, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { MessageEncryptionService } from './crypto/message-encryption.service';
import { LineWebhookPayload, LineWebhookEvent } from './dto/line-webhook.dto';
import { DraftService } from '../care/draft.service';
import { WellbeingPostback } from '../wellbeing/wellbeing.postback';
import { LineMessagingService } from './line-messaging.service';
import { ExtractionWorker } from '../jobs/extraction.worker';
import { FlexMessageBuilder } from './flex/flex-message.builder';
import { SupplyReminderService } from '../handoff/supply-reminder.service';
import { GROUP_TEXT, linkGroupByCode, linkedGroup, markGroupLeft, parseLinkText } from '../line-groups/line-groups.service';

export interface WebhookProcessResult {
  eventId: string;
  eventType: string;
  status:
    | 'created'
    | 'duplicate_acknowledged'
    | 'withdrawn'
    | 'tombstone_created'
    | 'ignored_due_to_prior_unsend'
    | 'postback_received'
    | 'confirmed'
    | 'already_confirmed'
    | 'cancelled'
    | 'postback_failed'
    | 'unsupported_event'
    | 'missing_source_user'
    | 'user_not_registered'
    | 'quick_record_prompt_sent'
    | 'group_joined'
    | 'group_left'
    | 'group_linked'
    | 'group_link_refused'
    | 'group_not_linked'
    | 'photo_held';
  receiptId?: string;
  sourceMessageId?: string;
  jobId?: string;
  eventCount?: number;
  error?: string;
  /** A short text to answer in the chat the event came from (sent after the event is saved). */
  replyText?: string;
}

@Injectable()
export class LineWebhookService {
  private readonly logger = new Logger(LineWebhookService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly encryptionService: MessageEncryptionService,
    private readonly configService: ConfigService,
    @Optional() private readonly draftService?: DraftService,
    @Optional() private readonly lineMessagingService?: LineMessagingService,
    @Optional() @Inject(forwardRef(() => ExtractionWorker)) private readonly extractionWorker?: ExtractionWorker,
    @Optional() private readonly supplyReminderService?: SupplyReminderService,
    @Optional() private readonly arrangements?: ArrangementsService,
    @Optional() private readonly pickups?: PickupService,
    @Optional() private readonly settingsCommands?: SettingsCommandService,
    @Optional() private readonly lineActions?: LineActionsService,
    @Optional() private readonly wellbeing?: WellbeingPostback,
  ) {}

  /**
   * Processes a verified LINE webhook payload within database transactions.
   * Ensures idempotency, durable persistence, raw message encryption, and unsend ordering.
   */
  async handleWebhook(payload: LineWebhookPayload, channelIdFromHeader?: string): Promise<WebhookProcessResult[]> {
    const channelId = channelIdFromHeader || payload.destination || 'default_channel';
    const results: WebhookProcessResult[] = [];

    for (const event of payload.events) {
      const result = await this.processSingleEvent(event, channelId);
      results.push(result);

      if (result.replyText && event.replyToken && this.lineMessagingService) {
        await this.lineMessagingService.replyTextMessage(event.replyToken, result.replyText).catch((err) => {
          this.logger.warn(`reply failed for ${event.webhookEventId}: ${err.message}`);
        });
      }

      if ((result as any).photoFor && result.jobId && event.replyToken && this.lineActions && this.lineMessagingService) {
        const card = await this.lineActions.photoCard((result as any).photoFor, result.jobId).catch(() => null);
        if (card?.flex) await this.lineMessagingService.replyFlexMessage(event.replyToken, card.flex.alt, card.flex.contents).catch(() => undefined);
        else if (card?.text) await this.lineMessagingService.replyTextMessage(event.replyToken, card.text).catch(() => undefined);
      }

      if (result.status === 'created' && result.jobId && this.extractionWorker) {
        this.extractionWorker.processExtractJob(result.jobId).catch((err) => {
          this.logger.error(`Extract job ${result.jobId} execution failed: ${err.message}`);
        });
      }
    }

    return results;
  }

  /**
   * Processes an individual event inside an isolated Prisma transaction.
   */
  async processSingleEvent(event: LineWebhookEvent, channelId: string): Promise<WebhookProcessResult> {
    return this.prisma.$transaction(async (tx) => {
      // 1. Idempotency check: Look up existing receipt
      const existingReceipt = await tx.webhookReceipt.findUnique({
        where: {
          channel_id_webhook_event_id: {
            channel_id: channelId,
            webhook_event_id: event.webhookEventId,
          },
        },
      });

      if (existingReceipt) {
        // Redelivered event: safe acknowledgment without side-effects
        return {
          eventId: event.webhookEventId,
          eventType: event.type,
          status: 'duplicate_acknowledged',
          receiptId: existingReceipt.id,
        };
      }

      // 2. Create WebhookReceipt
      const receipt = await tx.webhookReceipt.create({
        data: {
          channel_id: channelId,
          webhook_event_id: event.webhookEventId,
          event_type: event.type,
          event_timestamp: BigInt(event.timestamp),
          received_at: new Date(),
          status: 'PROCESSED',
        },
      });

      // 3. Handle by event type
      switch (event.type) {
        case 'message':
          return this.handleMessageEvent(tx, event, channelId, receipt.id);

        case 'unsend':
          return this.handleUnsendEvent(tx, event, channelId, receipt.id);

        case 'join':
          // Added to a group: say how to link it. Rooms are not used.
          if (event.source?.type !== 'group') return { eventId: event.webhookEventId, eventType: 'join', status: 'unsupported_event', receiptId: receipt.id };
          return { eventId: event.webhookEventId, eventType: 'join', status: 'group_joined', receiptId: receipt.id, replyText: GROUP_TEXT.joined };

        case 'leave':
          if (event.source?.groupId) await markGroupLeft(tx, channelId, event.source.groupId, new Date(event.timestamp));
          return { eventId: event.webhookEventId, eventType: 'leave', status: 'group_left', receiptId: receipt.id };

        case 'postback':
          return this.handlePostbackEvent(event, receipt.id);

        default:
          // Unsupported events (follow, image, etc.): minimal receipt saved, no job created, no crash
          return {
            eventId: event.webhookEventId,
            eventType: event.type,
            status: 'unsupported_event',
            receiptId: receipt.id,
          };
      }
    });
  }

  /**
   * Handles text and voice messages. A voice note is transcribed first (TRANSCRIBE job),
   * then goes through the same extraction as a typed message.
   */
  private async handleMessageEvent(
    tx: any,
    event: LineWebhookEvent,
    channelId: string,
    receiptId: string,
  ): Promise<WebhookProcessResult> {
    // A photo in a private chat: kept as a reference only, until the sender picks its record.
    if (event.message?.type === 'image' && event.message?.id && event.source?.type === 'user' && event.source.userId) {
      const author = await tx.user.findUnique({
        where: { line_provider_id_line_sub: { line_provider_id: this.configService.get<string>('LINE_PROVIDER_ID') || 'default_provider', line_sub: event.source.userId } },
        select: { id: true },
      });
      if (!author) return { eventId: event.webhookEventId, eventType: 'message', status: 'unsupported_event', receiptId };
      const set = (event.message as any).imageSet as { id?: string; index?: number; total?: number } | undefined;
      const job = await tx.job.upsert({
        where: { kind_dedupe_key: { kind: LINE_PHOTO_KIND, dedupe_key: `photo:${set?.id || event.message.id}:${event.message.id}` } },
        create: {
          kind: LINE_PHOTO_KIND, dedupe_key: `photo:${set?.id || event.message.id}:${event.message.id}`, status: 'HELD', attempts: 0,
          payload_refs: { userId: author.id, lineMessageId: event.message.id, ...(set?.id ? { setId: set.id } : {}) },
        },
        update: {},
      });
      // Several photos at once: one question, on the first.
      const ask = !set?.id || (set.index || 1) === 1;
      return { eventId: event.webhookEventId, eventType: 'message', status: 'photo_held', receiptId, jobId: job.id, ...(ask ? { photoFor: author.id } : {}) } as any;
    }
    const isAudio = event.message?.type === 'audio' && Boolean(event.message?.id);
    if (!isAudio && (event.message?.type !== 'text' || !event.message?.text)) {
      return {
        eventId: event.webhookEventId,
        eventType: 'message',
        status: 'unsupported_event',
        receiptId,
      };
    }

    const lineMessageId = event.message.id;

    // In a group: the link code, then only messages of groups linked to children.
    let groupId: string | null = null;
    if (event.source?.type === 'room') {
      return { eventId: event.webhookEventId, eventType: 'message', status: 'unsupported_event', receiptId };
    }
    if (event.source?.type === 'group' && event.source.groupId) {
      const code = isAudio ? null : parseLinkText(event.message.text);
      if (code) {
        const author = event.source.userId ? await tx.user.findUnique({
          where: { line_provider_id_line_sub: { line_provider_id: this.configService.get<string>('LINE_PROVIDER_ID') || 'default_provider', line_sub: event.source.userId } },
          select: { id: true },
        }) : null;
        const linked = await linkGroupByCode(tx, { channelId, lineGroupId: event.source.groupId, authorUserId: author?.id || null, code });
        return { eventId: event.webhookEventId, eventType: 'message', status: linked.ok ? 'group_linked' : 'group_link_refused', receiptId, replyText: linked.reply };
      }
      const group = await linkedGroup(tx, channelId, event.source.groupId);
      if (!group) return { eventId: event.webhookEventId, eventType: 'message', status: 'group_not_linked', receiptId };
      groupId = group.id;
    }

    // Check if an unsend tombstone or prior message already exists
    const existingMessage = await tx.sourceMessage.findUnique({
      where: {
        channel_id_line_message_id: {
          channel_id: channelId,
          line_message_id: lineMessageId,
        },
      },
    });

    if (existingMessage) {
      if (existingMessage.withdrawn_at) {
        // Unsend arrived before message: tombstone prevents message from becoming active
        return {
          eventId: event.webhookEventId,
          eventType: 'message',
          status: 'ignored_due_to_prior_unsend',
          receiptId,
          sourceMessageId: existingMessage.id,
        };
      }
      return {
        eventId: event.webhookEventId,
        eventType: 'message',
        status: 'duplicate_acknowledged',
        receiptId,
        sourceMessageId: existingMessage.id,
      };
    }

    // Encrypt raw message body using AES-256-GCM
    // A voice note has no text yet: the transcription job fills it in.
    const encryptedBody = isAudio ? null : this.encryptionService.encrypt(event.message.text!);

    // 24-hour retention window per System Architecture
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    // Resolve author_user_id if a CareLink user exists for this LINE userId in the same provider
    let authorUserId: string | null = null;
    if (event.source?.userId) {
      const providerId = this.configService.get<string>('LINE_PROVIDER_ID') || 'default_provider';
      let matchedUser = await tx.user.findUnique({
        where: {
          line_provider_id_line_sub: {
            line_provider_id: providerId,
            line_sub: event.source.userId,
          },
        },
        select: { id: true },
      });
      if (!matchedUser && typeof tx.user?.create === 'function') {
        matchedUser = await tx.user.create({
          data: {
            line_provider_id: providerId,
            line_sub: event.source.userId,
            status: 'ACTIVE',
          },
          select: { id: true },
        });
      }
      if (matchedUser) {
        authorUserId = matchedUser.id;
      }
    }

    // Persist SourceMessage (author_user_id linked if user identified, null otherwise)
    const sourceMessage = await tx.sourceMessage.create({
      data: {
        receipt_id: receiptId,
        channel_id: channelId,
        line_message_id: lineMessageId,
        author_user_id: authorUserId,
        body_ciphertext: encryptedBody,
        received_at: new Date(event.timestamp),
        withdrawn_at: null,
        expires_at: expiresAt,
      },
    });

    // Create EXTRACT Job in jobs table
    // payload_refs only contains internal references (NO message body in job payload!)
    const dedupeKey = `${isAudio ? 'transcribe' : 'extract'}:${channelId}:${lineMessageId}`;
    const job = await tx.job.create({
      data: {
        kind: isAudio ? 'TRANSCRIBE' : 'EXTRACT',
        dedupe_key: dedupeKey,
        payload_refs: {
          sourceMessageId: sourceMessage.id,
          channelId,
          lineMessageId,
          lineUserId: event.source?.userId,
          replyToken: event.replyToken,
          ...(groupId ? { groupId } : {}),
          ...(isAudio ? { audioDurationMs: event.message.duration ?? null } : {}),
        },
        status: 'READY',
        attempts: 0,
      },
    });

    this.logger.log(
      `[Stage 6.5 Checkpoint] LINE Webhook message ingested -> SourceMessage [${sourceMessage.id.slice(0, 8)}] & EXTRACT Job [${job.id.slice(0, 8)}] (Author=[MASKED])`,
    );

    return {
      eventId: event.webhookEventId,
      eventType: 'message',
      status: 'created',
      receiptId,
      sourceMessageId: sourceMessage.id,
      jobId: job.id,
    };
  }

  /**
   * Handles unsend events.
   */
  private async handleUnsendEvent(
    tx: any,
    event: LineWebhookEvent,
    channelId: string,
    receiptId: string,
  ): Promise<WebhookProcessResult> {
    const targetMessageId = event.unsend?.messageId;
    if (!targetMessageId) {
      return {
        eventId: event.webhookEventId,
        eventType: 'unsend',
        status: 'unsupported_event',
        receiptId,
      };
    }

    const existingMessage = await tx.sourceMessage.findUnique({
      where: {
        channel_id_line_message_id: {
          channel_id: channelId,
          line_message_id: targetMessageId,
        },
      },
    });

    if (existingMessage) {
      // Message was already persisted: mark as withdrawn and clear ciphertext immediately
      await tx.sourceMessage.update({
        where: { id: existingMessage.id },
        data: {
          withdrawn_at: new Date(event.timestamp),
          body_ciphertext: null,
        },
      });

      // Invalidate any pending EXTRACT jobs for this message
      const dedupeKey = `extract:${channelId}:${targetMessageId}`;
      await tx.job.updateMany({
        where: {
          kind: 'EXTRACT',
          dedupe_key: dedupeKey,
          status: 'READY',
        },
        data: {
          status: 'DEAD',
          last_error_code: 'MESSAGE_UNSENT',
        },
      });

      return {
        eventId: event.webhookEventId,
        eventType: 'unsend',
        status: 'withdrawn',
        receiptId,
        sourceMessageId: existingMessage.id,
      };
    } else {
      // Unsend arrived before the message: create a tombstone
      const tombstone = await tx.sourceMessage.create({
        data: {
          receipt_id: receiptId,
          channel_id: channelId,
          line_message_id: targetMessageId,
          author_user_id: null,
          body_ciphertext: null,
          received_at: new Date(event.timestamp),
          withdrawn_at: new Date(event.timestamp),
          expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });

      return {
        eventId: event.webhookEventId,
        eventType: 'unsend',
        status: 'tombstone_created',
        receiptId,
        sourceMessageId: tombstone.id,
      };
    }
  }

  /**
   * 可以 / 這次沒辦法 tapped on a 托育安排 card. The answer card that follows goes to the side that
   * asked (or the group), so a private chat only gets a short line back; problems are always said.
   */
  private async answerArrangement(event: LineWebhookEvent, receiptId: string, userId: string, params: URLSearchParams): Promise<WebhookProcessResult> {
    const id = params.get('id');
    const decision = params.get('decision');
    const version = Number(params.get('v')) || undefined;
    const done = (status: any, error?: string): WebhookProcessResult => ({ eventId: event.webhookEventId, eventType: 'postback', status, receiptId, ...(error ? { error } : {}) });
    if (!id || (decision !== 'ACCEPT' && decision !== 'DECLINE') || !this.arrangements) return done('postback_received');
    const say = async (text: string) => {
      if (this.lineMessagingService && event.replyToken) await this.lineMessagingService.replyTextMessage(event.replyToken, text).catch(() => undefined);
    };
    try {
      const a = await this.arrangements.respond(userId, id, decision, undefined, version);
      if (event.source?.type !== 'group') await say(decision === 'ACCEPT' ? `已回覆可以：${a.summary}` : `已回覆這次沒辦法：${a.summary}`);
      return done('confirmed');
    } catch (err: any) {
      const status = err?.status;
      const text = status === 403 ? (String(err.message).includes('另一方') ? '這是你提出的安排，要等對方回覆喔' : '你沒有這個孩子的照護權限')
        : status === 409 ? '這筆安排已經回覆過、取消，或剛被更新了，請打開 CareLink 查看最新狀態'
        : status === 404 ? '找不到這筆安排，可能已經取消了'
        : '現在沒辦法回覆，請打開 CareLink 再試一次';
      await say(text);
      return done('postback_failed', err?.message);
    }
  }

  /**
   * The caregiver's answers to "接走了嗎？": 已接走 records the 離開 and asks about cash; 還沒 asks
   * again later; 已收現金 marks the 延托 as paid on the bill.
   */
  private async answerPickup(event: LineWebhookEvent, receiptId: string, userId: string, action: string, params: URLSearchParams): Promise<WebhookProcessResult> {
    const done = (status: any, error?: string): WebhookProcessResult => ({ eventId: event.webhookEventId, eventType: 'postback', status, receiptId, ...(error ? { error } : {}) });
    const say = async (text: string) => {
      if (this.lineMessagingService && event.replyToken) await this.lineMessagingService.replyTextMessage(event.replyToken, text).catch(() => undefined);
    };
    if (!this.pickups) return done('postback_received');
    try {
      if (action === 'pickup_monthly') {
        await say('好，這筆延托月底帳單一起結算');
        return done('confirmed');
      }
      if (action === 'pickup_later') {
        const r = await this.pickups.askLater(userId, params.get('event') || '', Number(params.get('round')) || 1);
        await say(`好，${r.minutes} 分鐘後再問一次。${r.child}接走時也可以直接按「已接走」`);
        return done('confirmed');
      }
      if (action === 'pickup_cash') {
        const r = await this.pickups.paidInCash(userId, params.get('child') || '', params.get('period') || '', params.get('key') || '');
        await say(`已記下：${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))} 的延托已收現金，月底帳單不會重複計算`);
        return done('confirmed');
      }
      const r = await this.pickups.pickedUp(userId, params.get('event') || '');
      const liffId = liffIdFromEnv();
      const origin = appOrigin();
      const appUrl = liffId ? `https://liff.line.me/${liffId}/timeline?child_id=${r.childId}&date=${r.date}` : null;
      const { alt, flex } = pickupDoneCard({
        child: r.child, time: r.time, overtime: r.overtime, month: Number(r.date.slice(5, 7)), cash: r.cash, appUrl, assetBase: origin,
      });
      if (this.lineMessagingService && event.replyToken) await this.lineMessagingService.replyFlexMessage(event.replyToken, alt, flex).catch(() => undefined);
      return done('confirmed');
    } catch (err: any) {
      const status = err?.status;
      await say(status === 403 ? '只有保母可以回覆接送喔' : status === 404 ? String(err.message) : '現在沒辦法記下，請打開 CareLink 再試一次');
      return done('postback_failed', err?.message);
    }
  }

  /**
   * Handles postback events (e.g. from LINE Flex confirmation cards).
   * Validates user identity and delegates to DraftService for atomic confirmation/cancellation.
   */
  private async handlePostbackEvent(
    event: LineWebhookEvent,
    receiptId: string,
  ): Promise<WebhookProcessResult> {
    const postbackData = event.postback?.data || '';
    const params = new URLSearchParams(postbackData);
    const action = params.get('action');
    const draftId = params.get('draft_id');
    const expectedVersionStr = params.get('expected_version');
    const expectedVersion = expectedVersionStr ? parseInt(expectedVersionStr, 10) : undefined;

    const knownActions = [
      'confirm_draft',
      'cancel_draft',
      'supply_packed',
      'confirm_supply_draft',
      'cancel_supply_draft',
      'quick_record',
      'arrangement_reply',
      'pickup_done',
      'pickup_later',
      'pickup_cash',
      'pickup_monthly',
      'rate_plan',
      'rate_plan_cancel',
    ];
    // Settings (la_), medicine (med_) and development questions (dev_) name their own actions.
    if (!action || !(knownActions.includes(action) || /^(la|med|dev)_/.test(action))) {
      return {
        eventId: event.webhookEventId,
        eventType: 'postback',
        status: 'postback_received',
        receiptId,
      };
    }

    // Quick Record guidance postback: reply with instructions and exit without creating drafts
    if (action === 'quick_record') {
      const promptText = '請輸入實際照護內容，CareLink 會先整理成草稿，確認後才正式記錄';
      if (this.lineMessagingService && event.replyToken) {
        await this.lineMessagingService.replyTextMessage(event.replyToken, promptText);
      }
      return {
        eventId: event.webhookEventId,
        eventType: 'postback',
        status: 'quick_record_prompt_sent',
        receiptId,
      };
    }

    // Draft-related actions require draftId and draftService
    if ((action === 'confirm_draft' || action === 'cancel_draft') && (!draftId || !this.draftService)) {
      return {
        eventId: event.webhookEventId,
        eventType: 'postback',
        status: 'postback_received',
        receiptId,
      };
    }

    const lineUserId = event.source?.userId;
    if (!lineUserId) {
      return {
        eventId: event.webhookEventId,
        eventType: 'postback',
        status: 'missing_source_user',
        receiptId,
      };
    }

    const providerId = this.configService.get<string>('LINE_PROVIDER_ID') || 'provider_001';
    const user = await this.prisma.user?.findUnique({
      where: {
        line_provider_id_line_sub: {
          line_provider_id: providerId,
          line_sub: lineUserId,
        },
      },
    });

    if (!user) {
      return {
        eventId: event.webhookEventId,
        eventType: 'postback',
        status: 'user_not_registered',
        receiptId,
      };
    }

    if (action === 'arrangement_reply') return this.answerArrangement(event, receiptId, user.id, params);
    if (action.startsWith('la_')) {
      const reply = this.lineActions ? await this.lineActions.postback(user.id, params) : '現在沒辦法做，請打開 CareLink 再試一次';
      if (this.lineMessagingService && event.replyToken) await this.lineMessagingService.replyTextMessage(event.replyToken, reply).catch(() => undefined);
      return { eventId: event.webhookEventId, eventType: 'postback', status: 'confirmed', receiptId } as any;
    }
    if (action.startsWith('med_') || action.startsWith('dev_')) {
      const r = this.wellbeing ? await this.wellbeing.handle(user.id, params) : {};
      if (this.lineMessagingService && event.replyToken) {
        if (r.card) await this.lineMessagingService.replyFlexMessage(event.replyToken, r.card.alt, r.card.flex).catch(() => undefined);
        else if (r.text) await this.lineMessagingService.replyTextMessage(event.replyToken, r.text).catch(() => undefined);
      }
      return { eventId: event.webhookEventId, eventType: 'postback', status: 'confirmed', receiptId } as any;
    }
    if (action === 'rate_plan' || action === 'rate_plan_cancel') {
      const reply = action === 'rate_plan_cancel' ? '好，收費方式沒有修改'
        : this.settingsCommands ? await this.settingsCommands.confirmRatePlan(user.id, params.get('c') || '', params.get('k') || '') : '現在沒辦法修改，請打開 CareLink 再試一次';
      if (this.lineMessagingService && event.replyToken) await this.lineMessagingService.replyTextMessage(event.replyToken, reply).catch(() => undefined);
      return { eventId: event.webhookEventId, eventType: 'postback', status: action === 'rate_plan' && reply.startsWith('已改好') ? 'confirmed' : 'postback_received', receiptId } as any;
    }
    if (action.startsWith('pickup_')) return this.answerPickup(event, receiptId, user.id, action, params);

    if (action === 'confirm_supply_draft') {
      const supplyDraftId = params.get('id');
      if (!supplyDraftId || !this.supplyReminderService) {
        return {
          eventId: event.webhookEventId,
          eventType: 'postback',
          status: 'postback_received',
          receiptId,
        };
      }

      try {
        const result = await this.supplyReminderService.confirmDraft(user.id, supplyDraftId);
        this.logger.log(`Supply draft confirmed via postback: draft=${supplyDraftId.slice(0, 8)}`);

        if (this.lineMessagingService && lineUserId) {
          try {
            const liffId = liffIdFromEnv();
            const task = result.task as any;
            const due = task.due_at ? FlexMessageBuilder.formatFriendlyDate(task.due_at) : null;
            const doneBubble = FlexMessageBuilder.buildSupplyDoneFlex({
              title: `已提醒家長帶${task.item_name}`,
              detail: due ? `會在 ${due} 用 LINE 提醒家長，家長準備好會讓你知道` : '會用 LINE 提醒家長，家長準備好會讓你知道',
              appUrl: liffId ? `https://liff.line.me/${liffId}/handoff` : null,
            });
            await this.lineMessagingService.pushFlexMessage(lineUserId, `已提醒家長帶${task.item_name}`, doneBubble);
          } catch (flexErr: any) {
            this.logger.warn(`Failed to push supply draft confirmation: ${flexErr.message}`);
          }
        }

        return {
          eventId: event.webhookEventId,
          eventType: 'postback',
          status: 'confirmed',
          receiptId,
        };
      } catch (err: any) {
        this.logger.warn(`Supply draft confirmation postback failed: ${err.message}`);
        return {
          eventId: event.webhookEventId,
          eventType: 'postback',
          status: 'postback_failed',
          receiptId,
          error: err.message,
        };
      }
    } else if (action === 'cancel_supply_draft') {
      const supplyDraftId = params.get('id');
      if (supplyDraftId && this.supplyReminderService) {
        try {
          await this.supplyReminderService.cancelDraft(user.id, supplyDraftId);
          return {
            eventId: event.webhookEventId,
            eventType: 'postback',
            status: 'cancelled',
            receiptId,
          };
        } catch (err: any) {
          return {
            eventId: event.webhookEventId,
            eventType: 'postback',
            status: 'postback_failed',
            receiptId,
            error: err.message,
          };
        }
      }
    }

    if (action === 'confirm_draft') {
      try {
        const result = await this.draftService.confirmDraft({
          draftId,
          userId: user.id,
          expectedVersion,
        });

        if (result.alreadyRecorded?.length && this.lineMessagingService && lineUserId) {
          await this.lineMessagingService.pushTextMessage(lineUserId, alreadyRecordedText(result.alreadyRecorded)).catch(() => false);
        }
        if (this.lineMessagingService && lineUserId && result.eventCount > 0) {
          try {
            const miniAppChannelId = liffIdFromEnv() || '';
            const successBubble = FlexMessageBuilder.buildConfirmedSuccessFlex(
              '受托幼兒',
              result.eventCount || 1,
              miniAppChannelId,
            );
            await this.lineMessagingService.pushFlexMessage(
              lineUserId,
              'CareLink 照護紀錄已存入時間軸',
              successBubble,
            );
          } catch (flexErr: any) {
            this.logger.warn(`Failed to push success Flex card: ${flexErr.message}`);
          }
        }

        this.logger.log(
          `[Stage 6.5 Checkpoint] Flex confirmation postback processed -> Draft [${draftId.slice(0, 8)}] confirmed into ${result.eventCount} CareEvents (User=[MASKED])`,
        );

        return {
          eventId: event.webhookEventId,
          eventType: 'postback',
          status: result.status === 'ALREADY_CONFIRMED' ? 'already_confirmed' : 'confirmed',
          receiptId,
          eventCount: result.eventCount,
        };
      } catch (err: any) {
        this.logger.warn(`Postback draft confirmation failed for ${draftId}: ${err.message}`);
        return {
          eventId: event.webhookEventId,
          eventType: 'postback',
          status: 'postback_failed',
          receiptId,
          error: err.message,
        };
      }
    } else if (action === 'cancel_draft') {
      try {
        await this.draftService.cancelDraft(draftId, user.id);
        return {
          eventId: event.webhookEventId,
          eventType: 'postback',
          status: 'cancelled',
          receiptId,
        };
      } catch (err: any) {
        return {
          eventId: event.webhookEventId,
          eventType: 'postback',
          status: 'postback_failed',
          receiptId,
          error: err.message,
        };
      }
    } else if (action === 'supply_packed') {
      // Supply reminder: Guardian marks item as prepared
      const supplyTaskId = params.get('id');
      if (!supplyTaskId || !this.supplyReminderService) {
        return {
          eventId: event.webhookEventId,
          eventType: 'postback',
          status: 'postback_received',
          receiptId,
        };
      }

      // Resolve LINE source userId → internal User (already done above as `user`)
      try {
        const packed: any = await this.supplyReminderService.markPacked(user.id, supplyTaskId);

        this.logger.log(
          `Supply reminder packed via postback: task=${supplyTaskId.slice(0, 8)} (User=[MASKED])`,
        );

        // Push confirmation back to guardian
        if (this.lineMessagingService && lineUserId) {
          try {
            const liffId = liffIdFromEnv();
            const doneBubble = FlexMessageBuilder.buildSupplyDoneFlex({
              title: `${packed?.item_name || '用品'}準備好了`,
              detail: '已經跟保母說了，保母收到後會確認',
              appUrl: liffId ? `https://liff.line.me/${liffId}/handoff` : null,
            });
            await this.lineMessagingService.pushFlexMessage(lineUserId, `${packed?.item_name || '用品'}準備好了`, doneBubble);
          } catch (flexErr: any) {
            this.logger.warn(`Failed to push supply packed confirmation: ${flexErr.message}`);
          }
        }

        return {
          eventId: event.webhookEventId,
          eventType: 'postback',
          status: 'confirmed',
          receiptId,
        };
      } catch (err: any) {
        this.logger.warn(`Supply packed postback failed for ${supplyTaskId}: ${err.message}`);
        return {
          eventId: event.webhookEventId,
          eventType: 'postback',
          status: 'postback_failed',
          receiptId,
          error: err.message,
        };
      }
    }

    return {
      eventId: event.webhookEventId,
      eventType: 'postback',
      status: 'postback_received',
      receiptId,
    };
  }
}
