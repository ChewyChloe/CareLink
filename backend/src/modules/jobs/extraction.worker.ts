import { SettingsCommandService, SettingsReply } from '../settings-commands/settings-command.service';
import { kindsText, parseSameAsYesterday, yesterdaysRecords } from '../care/same-as-yesterday';
import { ArrangementsService } from '../arrangements/arrangements.service';
import { afterEnd, parseArrangementAsk } from '../arrangements/arrangement-ask';
import { describeArrangement } from '../arrangements/arrangement-text';
import { answerCareQuestion, childrenAsked, parseCareQuestion } from '../care/care-question';
import { alreadyRecordedText, findRecorded } from '../care/duplicate-check';
import { activityTypeOf } from '../ai/care-phrases';
import { liffIdFromEnv } from '../../common/liff';
import { DraftService } from '../care/draft.service';
import { SupplyReminderService } from '../handoff/supply-reminder.service';
import { Injectable, Logger, Optional, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { AiService, describeAiError } from '../ai/ai.service';
import { MessageEncryptionService } from '../line/crypto/message-encryption.service';
import { CareExtractionOutput } from '../ai/schemas/care-extraction.schema';
import { LineMessagingService } from '../line/line-messaging.service';
import { FlexMessageBuilder, FlexDraftBatchData } from '../line/flex/flex-message.builder';

export interface JobProcessingResult {
  jobId: string;
  status: 'SUCCEEDED' | 'DEAD' | 'RETRY' | 'SKIPPED';
  draftBatchId?: string;
  errorCode?: string;
  reason?: string;
}


/** The answer to a message from someone with no child in CareLink yet. */
/** Sent when a message could not be turned into records even after retrying. */
/**
 * "今天 7 點半才到" sent in the afternoon means 19:30: a pickup said as 1–11 o'clock that would
 * already be over when the message came is the evening. Morning pickups said ahead stay as they are.
 */
export function eveningPickup(iso: string | null | undefined, sentAt: Date): any {
  if (!iso) return iso;
  const at = new Date(iso);
  if (isNaN(at.getTime())) return iso;
  const hour = new Date(at.getTime() + 8 * 3600_000).getUTCHours();
  if (hour >= 1 && hour <= 11 && at.getTime() < sentAt.getTime()) {
    const later = new Date(at.getTime() + 12 * 3600_000);
    if (later.getTime() > sentAt.getTime()) return later.toISOString();
  }
  return iso;
}

export const NOTHING_FOUND_TEXT = '這則訊息沒有看到要記錄的照護內容。要記錄的話，可以像這樣寫：「11:40 喝奶 150」';
export const NOT_RECORDED_TEXT = '這則訊息這次沒有整理成紀錄。可以過幾分鐘再傳一次，或從選單「快速記錄」自己記';
export const NO_CHILDREN_TEXT = '還沒有可以記錄的寶寶。請先從選單打開 CareLink：保母先新增寶寶，家長先接受保母的邀請。之後傳來的訊息就會整理成紀錄';
@Injectable()
export class ExtractionWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExtractionWorker.name);
  private pollingTimer: NodeJS.Timeout | null = null;
  private isPolling = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiService: AiService,
    private readonly encryptionService: MessageEncryptionService,
    @Optional() private readonly lineMessagingService?: LineMessagingService,
    @Optional() private readonly configService?: ConfigService,
    @Optional() private readonly draftService?: DraftService,
    @Optional() private readonly supplyReminderService?: SupplyReminderService,
    @Optional() private readonly arrangementsService?: ArrangementsService,
    @Optional() private readonly settingsCommands?: SettingsCommandService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV !== 'test') {
      this.logger.log('Starting continuous background worker polling loop for READY jobs...');
      this.startPollingLoop();
    }
  }

  onModuleDestroy() {
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = null;
    }
  }

  private startPollingLoop() {
    this.pollingTimer = setInterval(async () => {
      if (this.isPolling) return;
      this.isPolling = true;
      try {
        await this.pollAndProcessJobs();
      } catch (err: any) {
        this.logger.error(`Error in worker polling loop: ${err.message}`);
      } finally {
        this.isPolling = false;
      }
    }, 2000);
    this.pollingTimer.unref?.();
  }

  async pollAndProcessJobs(): Promise<void> {
    if (!this.prisma || typeof this.prisma.job?.findMany !== 'function') return;

    const now = new Date();
    const eligibleJobs = await this.prisma.job.findMany({
      where: {
        kind: 'EXTRACT',
        OR: [
          { status: 'READY', next_run_at: { lte: now } },
          { status: 'RETRY', next_run_at: { lte: now } },
          { status: 'RUNNING', lease_until: { lt: now } },
        ],
      },
      take: 5,
      orderBy: { created_at: 'asc' },
    });

    for (const job of eligibleJobs) {
      try {
        await this.processExtractJob(job.id);
      } catch (err: any) {
        this.logger.error(`Worker failed to process job ${job.id}: ${err.message}`);
      }
    }
  }

  /**
   * Processes a single EXTRACT job by ID according to state machine and security boundaries.
   */
  async processExtractJob(jobId: string, forceProvider?: 'claude' | 'gemini' | 'mock'): Promise<JobProcessingResult> {
    // 1. Claim job lease
    let job: any;
    let payloadRefs: { source_message_id?: string } = {};
    try {
      job = await this.prisma.job.findUnique({ where: { id: jobId } });
      if (!job || job.kind !== 'EXTRACT') {
        return { jobId, status: 'SKIPPED', reason: 'Job not found or invalid kind' };
      }

      payloadRefs = (job.payload_refs || {}) as { source_message_id?: string };

      // Check if job is in workable state
      const now = new Date();
      if (job.status === 'SUCCEEDED' || job.status === 'DEAD') {
        return { jobId, status: 'SKIPPED', reason: `Job already in final state: ${job.status}` };
      }

      if (job.status === 'RUNNING' && job.lease_until && job.lease_until > now) {
        return { jobId, status: 'SKIPPED', reason: 'Job currently leased by another worker' };
      }

      // Lease job
      const updated = await this.prisma.job.update({
        where: { id: jobId },
        data: {
          status: 'RUNNING',
          attempts: { increment: 1 },
          lease_until: new Date(now.getTime() + 60 * 1000), // 60s lease
        },
      });
      job = { ...job, ...updated };
    } catch (dbErr) {
      // Degraded/Mock DB mode fallback for offline verification
      this.logger.warn(`Job query fallback (PostgreSQL offline): ${dbErr}`);
      return { jobId, status: 'SKIPPED', reason: 'Database unavailable' };
    }

    const sourceMessageId =
      (payloadRefs as any)?.sourceMessageId || (payloadRefs as any)?.source_message_id;

    if (!sourceMessageId) {
      await this.markJobDead(job.id, 'MISSING_SOURCE_MESSAGE_ID');
      return { jobId, status: 'DEAD', errorCode: 'MISSING_SOURCE_MESSAGE_ID' };
    }

    // 2. Load SourceMessage
    const sourceMessage = await this.prisma.sourceMessage.findUnique({
      where: { id: sourceMessageId },
    });

    if (!sourceMessage) {
      await this.markJobDead(job.id, 'SOURCE_MESSAGE_NOT_FOUND');
      return { jobId, status: 'DEAD', errorCode: 'SOURCE_MESSAGE_NOT_FOUND' };
    }

    // 3. Unsend Security Check: withdrawn_at MUST cancel extraction before calling AI
    if (sourceMessage.withdrawn_at !== null) {
      this.logger.log({
        msg: 'SourceMessage was withdrawn/unsend before extraction. Cancelling job with ZERO AI calls.',
        jobId: job.id,
        sourceMessageId: sourceMessage.id,
      });

      await this.markJobDead(job.id, 'MESSAGE_WITHDRAWN_BEFORE_EXTRACTION');
      return {
        jobId,
        status: 'DEAD',
        errorCode: 'MESSAGE_WITHDRAWN_BEFORE_EXTRACTION',
        reason: 'Message was unsend by author before AI extraction',
      };
    }

    // 4. Idempotency Check: Do not create duplicate active DraftBatch for same source message
    const existingDraft = await this.prisma.draftBatch.findFirst({
      where: {
        source_message_id: sourceMessage.id,
        status: { in: ['NEEDS_INPUT', 'PENDING_CONFIRMATION'] },
      },
    });

    if (existingDraft) {
      this.logger.log(`Active DraftBatch already exists (${existingDraft.id}) for source_message_id. Skipping.`);
      await this.prisma.job.update({
        where: { id: job.id },
        data: { status: 'SUCCEEDED', lease_until: null },
      });
      return { jobId, status: 'SUCCEEDED', draftBatchId: existingDraft.id };
    }

    // 5. Decrypt message body
    if (!sourceMessage.body_ciphertext) {
      await this.markJobDead(job.id, 'EMPTY_MESSAGE_CIPHERTEXT');
      return { jobId, status: 'DEAD', errorCode: 'EMPTY_MESSAGE_CIPHERTEXT' };
    }

    let plaintext = '';
    try {
      plaintext = this.encryptionService.decrypt(sourceMessage.body_ciphertext);
    } catch (decryptErr: any) {
      await this.markJobDead(job.id, 'DECRYPTION_FAILED');
      return { jobId, status: 'DEAD', errorCode: 'DECRYPTION_FAILED' };
    }

    // 6. Resolve authorization scope for author
    let authorizedChildren: Array<{ id: string; displayAlias: string }> = [];
    let relationshipId: string | null = null;

    if (sourceMessage.author_user_id) {
      let grants = await this.prisma.accessGrant.findMany({
        where: {
          user_id: sourceMessage.author_user_id,
          revoked_at: null,
          starts_at: { lte: new Date() },
          OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
        },
        include: { child: true },
      });

      // A message in a LINE group is about the children linked to that group only.
      const groupId = (payloadRefs as any)?.groupId as string | undefined;
      const groupChildren = groupId
        ? new Set((await this.prisma.lineGroupChild.findMany({ where: { group_id: groupId }, select: { child_id: true } })).map((c) => c.child_id))
        : null;
      authorizedChildren = grants
        .filter((g) => g.child && !g.child.archived_at && (!groupChildren || groupChildren.has(g.child.id)))
        .map((g) => ({ id: g.child.id, displayAlias: g.child.display_alias }));

      // Resolve care relationship if present
      if (grants.length > 0 && grants[0].relationship_id) {
        relationshipId = grants[0].relationship_id;
      }
    }

    // 6.3 A setting said in a message (新增寶寶, 邀請家長, 休假日, 通知項目, 收費方式): done through
    // the same services as the app and answered here. 新增寶寶 works before there is any child.
    if (this.settingsCommands && sourceMessage.author_user_id && this.lineMessagingService) {
      const refs = payloadRefs as any;
      const settings = await this.settingsCommands.handle({
        text: plaintext, userId: sourceMessage.author_user_id, children: authorizedChildren, inGroup: Boolean(refs?.groupId), now: sourceMessage.received_at,
      }).catch((e: any) => {
        this.logger.warn(`setting from LINE failed: ${e?.message}`);
        return { text: '這個設定沒有做好，請打開 CareLink 再試一次' } as SettingsReply;
      });
      if (settings) {
        const to = refs?.groupId || refs?.lineUserId;
        const line = this.lineMessagingService;
        if (settings.flex) {
          const sent = refs?.replyToken ? await line.replyFlexMessage(refs.replyToken, settings.flex.alt, settings.flex.contents).catch(() => false) : false;
          if (!sent && to) await line.pushFlexMessage(to, settings.flex.alt, settings.flex.contents).catch(() => false);
        } else if (settings.text) {
          const sent = refs?.replyToken ? await line.replyTextMessage(refs.replyToken, settings.text).catch(() => false) : false;
          if (!sent && to) await line.pushTextMessage(to, settings.text, job.id).catch(() => false);
        }
        // Someone else to tell, e.g. the caregiver when a parent says the child stays home.
        for (const p of settings.push || []) {
          if (p.flex) await line.pushFlexMessage(p.to, p.alt || '', p.flex).catch(() => false);
          else if (p.text) await line.pushTextMessage(p.to, p.text).catch(() => false);
        }
        await this.prisma.job.update({ where: { id: job.id }, data: { status: 'SUCCEEDED', lease_until: null } });
        return { jobId, status: 'SUCCEEDED' };
      }
    }

    if (!authorizedChildren.length) {
      await this.markJobDead(job.id, 'NO_AUTHORIZED_CHILDREN');
      // Say why nothing happened, rather than leaving the message read and unanswered. Not in groups.
      const refs = payloadRefs as any;
      this.logger.warn(`message from a LINE user with no children in CareLink (signed in: ${Boolean(sourceMessage.author_user_id)})`);
      if (this.lineMessagingService && !refs?.groupId) {
        const sent = refs?.replyToken ? await this.lineMessagingService.replyTextMessage(refs.replyToken, NO_CHILDREN_TEXT).catch(() => false) : false;
        if (!sent && refs?.lineUserId) await this.lineMessagingService.pushTextMessage(refs.lineUserId, NO_CHILDREN_TEXT, job.id).catch(() => false);
      }
      return { jobId, status: 'DEAD', errorCode: 'NO_AUTHORIZED_CHILDREN' };
    }
    // 6.4 A question about today ("今天最後一次喝奶什麼時候？"): answered from the saved records,
    // without the AI, to whoever asked (in the group when asked there). Nothing is recorded.
    const question = parseCareQuestion(plaintext);
    if (question && this.lineMessagingService) {
      const refs = payloadRefs as any;
      const answers = await Promise.all(childrenAsked(plaintext, authorizedChildren).map((c) => answerCareQuestion(this.prisma, c, question)));
      const answer = answers.join('\n\n');
      const sent = refs?.replyToken ? await this.lineMessagingService.replyTextMessage(refs.replyToken, answer).catch(() => false) : false;
      const to = refs?.groupId || refs?.lineUserId;
      if (!sent && to) await this.lineMessagingService.pushTextMessage(to, answer, job.id).catch(() => false);
      await this.prisma.job.update({ where: { id: job.id }, data: { status: 'SUCCEEDED', lease_until: null } });
      return { jobId, status: 'SUCCEEDED' };
    }

    // 6.45 延托 / 臨托 / 夜托 asked for ("今天延托 30 分鐘"): made into the same request as in the app;
    // the other side is asked on LINE by the usual arrangement notice.
    const ask = parseArrangementAsk(plaintext, sourceMessage.received_at);
    if (ask && this.arrangementsService && this.lineMessagingService && sourceMessage.author_user_id) {
      const refs = payloadRefs as any;
      const reply = async (text: string) => {
        const sent = refs?.replyToken ? await this.lineMessagingService!.replyTextMessage(refs.replyToken, text).catch(() => false) : false;
        const to = refs?.groupId || refs?.lineUserId;
        if (!sent && to) await this.lineMessagingService!.pushTextMessage(to, text, job.id).catch(() => false);
      };
      const named = authorizedChildren.filter((c) => c.displayAlias && plaintext.includes(c.displayAlias));
      const kids = named.length ? named : authorizedChildren;
      const label = ask.kind === 'OVERTIME' ? '延托' : ask.kind === 'NIGHT' ? '夜托' : '臨托';
      if (kids.length > 1) {
        await reply(`要幫哪個寶寶安排${label}？請在訊息裡寫名字，例如「${kids[0].displayAlias} ${plaintext.trim()}」`);
      } else {
        const child = kids[0];
        let input: any = { care_date: ask.care_date, kind: ask.kind, start_time: ask.start_time, end_time: ask.end_time };
        if (ask.kind === 'OVERTIME' && !ask.end_time && ask.extra_minutes) {
          const plan = (await this.prisma.childRatePlan.findUnique({ where: { child_id: child.id } }))?.plan as any;
          const end = plan?.monthly?.end ? afterEnd(plan.monthly.end, ask.extra_minutes) : null;
          if (end) input.end_time = end;
        }
        if (ask.kind === 'OVERTIME' && !input.end_time) {
          // With a contract end time this is worked out above; without one, say where to set it.
          const hasEnd = Boolean(((await this.prisma.childRatePlan.findUnique({ where: { child_id: child.id } }))?.plan as any)?.monthly?.end);
          await reply(hasEnd || !ask.extra_minutes
            ? `${child.displayAlias}延托到幾點接？例如「今天延托到 18:30」`
            : `${child.displayAlias}的收費方式還沒填寫日托時間，無法計算延托。請回覆幾點接，例如「今天延托到 18:30」\n填寫日托時間後（例如傳「${child.displayAlias}日托 8:00-18:00」），之後說「延托 30 分鐘」就會自動計算`);
        } else {
          try {
            const a = await this.arrangementsService.create(sourceMessage.author_user_id, child.id, input);
            const other = a.requested_role === 'CAREGIVER' ? '家長' : '保母';
            await reply(`已幫${child.displayAlias}提出${describeArrangement(a)}\n等${other}回覆，回覆了會再通知你`);
          } catch (e: any) {
            await reply(`${label}沒有送出：${e.message}`);
          }
        }
      }
      await this.prisma.job.update({ where: { id: job.id }, data: { status: 'SUCCEEDED', lease_until: null } });
      return { jobId, status: 'SUCCEEDED' };
    }

    // 6.46 「跟昨天一樣」: yesterday's milk and meals at the same times today, as a card to confirm.
    const sameKinds = parseSameAsYesterday(plaintext);
    if (sameKinds && this.lineMessagingService && sourceMessage.author_user_id) {
      const refs = payloadRefs as any;
      const inGroupChat = Boolean(refs?.groupId);
      const reply = async (text: string) => {
        const sent = refs?.replyToken ? await this.lineMessagingService!.replyTextMessage(refs.replyToken, text).catch(() => false) : false;
        const to = refs?.groupId || refs?.lineUserId;
        if (!sent && to) await this.lineMessagingService!.pushTextMessage(to, text, job.id).catch(() => false);
      };
      const named = authorizedChildren.filter((c) => c.displayAlias && plaintext.includes(c.displayAlias));
      const kids = named.length ? named : authorizedChildren;
      if (kids.length > 1) {
        await reply(`要照抄哪個寶寶的昨天？請在訊息裡寫名字，例如「${kids[0].displayAlias} 跟昨天一樣」`);
      } else {
        const child = kids[0];
        const now = sourceMessage.received_at;
        let items = await yesterdaysRecords(this.prisma, child.id, sameKinds, now);
        const recorded = await findRecorded(this.prisma, child.id, items.map((it) => ({ event_type: it.event_type, occurred_at: new Date(it.occurred_at), payload: it.payload })));
        const already = items.flatMap((it, i) => (recorded[i] ? [{ event_type: it.event_type, at: recorded[i] as Date }] : []));
        items = items.filter((_, i) => !recorded[i]).map((it, i) => ({ ...it, item_index: i }));
        if (!items.length) {
          await reply(already.length ? alreadyRecordedText(already) : `${child.displayAlias}昨天到這個時間沒有${kindsText(sameKinds)}的紀錄，沒辦法照抄`);
        } else {
          const grant = await this.prisma.accessGrant.findFirst({ where: { child_id: child.id, user_id: sourceMessage.author_user_id, revoked_at: null } });
          const draft = await this.prisma.draftBatch.create({
            data: {
              source_message_id: sourceMessage.id, child_id: child.id, relationship_id: grant?.relationship_id || null, created_by: sourceMessage.author_user_id,
              items: items as any, status: 'PENDING_CONFIRMATION', lock_version: 1, expires_at: new Date(Date.now() + 24 * 3600_000), model_id: 'same-as-yesterday',
            },
          });
          if (inGroupChat && this.draftService) {
            // In the group, as with any complete message there: saved at once, then said in one line.
            try {
              const res = await this.draftService.confirmDraft({ draftId: draft.id, userId: sourceMessage.author_user_id, expectedVersion: draft.lock_version });
              await reply(`已照昨天幫${child.displayAlias}記錄好 ${res.eventCount} 筆${kindsText(items.map((i) => i.event_type))}`);
            } catch (e: any) {
              this.logger.warn(`same-as-yesterday draft ${draft.id} left for the app: ${e.message}`);
            }
          } else {
            const flex = FlexMessageBuilder.buildDraftConfirmationFlex({ id: draft.id, child_id: child.id, child_alias: child.displayAlias, status: draft.status, lock_version: draft.lock_version, items: items as any, created_at: draft.created_at, expires_at: draft.expires_at }, liffIdFromEnv() || '');
            await this.lineMessagingService.pushFlexMessage(refs?.lineUserId, `${child.displayAlias}照昨天的紀錄，請確認`, flex).catch(() => false);
            if (already.length) await reply(alreadyRecordedText(already));
          }
        }
      }
      await this.prisma.job.update({ where: { id: job.id }, data: { status: 'SUCCEEDED', lease_until: null } });
      return { jobId, status: 'SUCCEEDED' };
    }

    // 6.5 A reply to a card that asked for something ("是哪個寶寶？" → "湯圓"): read it together with
    // the earlier message and replace that card. Only in one-to-one chats, only soon after, and only
    // when nothing from the earlier message was saved or is waiting as a complete card.
    const answered = await this.findDraftToComplete(sourceMessage, payloadRefs);
    if (answered) plaintext = `${answered.text}\n${plaintext}`;

    // 7. Execute AI Extraction with Sanitization
    try {
      const referenceDate = sourceMessage.received_at.toISOString().split('T')[0];
      const extraction = await this.aiService.extractCareEvents({
        text: plaintext,
        authorizedChildren,
        referenceDate,
        messageSentAt: sourceMessage.received_at,
        forceProvider,
      });

      // A drink with a number but no unit is ml; never ask the caregiver for it.
      let unitOnly = false;
      for (const ev of extraction.output.events) {
        const amount = ev.payload?.amount ?? ev.payload?.amount_ml;
        if (ev.event_type === 'FEED' && amount !== undefined && !ev.payload.amount_unit) ev.payload.amount_unit = 'ml';
        if (ev.missing_fields.includes('amount_unit')) { ev.missing_fields = ev.missing_fields.filter((f) => f !== 'amount_unit'); unitOnly = true; }
      }
      if (unitOnly && !extraction.output.events.some((e) => e.missing_fields.length) && !(extraction.output.unsupported || []).length) {
        extraction.output.requires_user_input = false;
      }

      // 8. Map Pseudonymized child_ref tokens back to real Child IDs
      let targetChildId: string | null = null;
      if (authorizedChildren.length === 1) {
        targetChildId = authorizedChildren[0].id;
      }

      // Check events and resolve tokens
      for (const event of extraction.output.events) {
        if (event.child_ref) {
          const resolvedRealId = extraction.tokenToChildIdMap[event.child_ref];
          if (resolvedRealId) {
            targetChildId = resolvedRealId;
          } else {
            // Model returned a token that is NOT in authorized scope -> REJECT / ISOLATE
            this.logger.warn({
              msg: 'Model returned unauthorized child token. Enforcing isolation.',
              token: event.child_ref,
            });
            event.child_ref = null;
            event.missing_fields.push('child');
            extraction.output.requires_user_input = true;
          }
        }
      }

      // A caregiver often writes about several babies in one message ("大寶 11:40 喝奶，小寶 12:00 睡了"):
      // each baby gets their own draft and card. Events that name no baby go with the only baby
      // named (or the only baby there is); otherwise they wait for the caregiver to pick one.
      const childOf = (ev: any): string | null => (ev.child_ref ? extraction.tokenToChildIdMap[ev.child_ref] || null : null);
      const named = [...new Set(extraction.output.events.map(childOf).filter(Boolean))] as string[];
      const fallbackChildId = authorizedChildren.length === 1 ? authorizedChildren[0].id : named.length === 1 ? named[0] : null;
      targetChildId = named.length <= 1 ? fallbackChildId : null;
      const groups = new Map<string | null, any[]>();
      for (const ev of extraction.output.events) {
        const key = childOf(ev) || fallbackChildId;
        if (!key && !ev.missing_fields.includes('child')) ev.missing_fields.push('child');
        groups.set(key, [...(groups.get(key) || []), ev]);
      }
      if (!groups.size) groups.set(fallbackChildId, []);

      const drafts: any[] = [];
      const alreadyRecorded: Array<{ event_type: string; at: Date }> = [];
      let unsupportedPlaced = false;
      for (const [groupChildId, groupEvents] of groups) {
        // Resolve the relationship for this child, not the first grant.
        relationshipId = null;
        let authorRole: string | null = null;
        if (groupChildId) {
          const grant = await this.prisma.accessGrant.findFirst({ where: { child_id: groupChildId, user_id: sourceMessage.author_user_id!, revoked_at: null, starts_at: { lte: new Date() }, OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }] } });
          relationshipId = grant?.relationship_id || null;
          authorRole = grant?.role || null;
        }
        // 9. Determine DraftBatch Status
        // "Nothing I could read" is said in words below, not as a card with an empty row.
        const unsupportedHere = unsupportedPlaced ? [] : (extraction.output.unsupported || []).filter((u) => u.event_type !== 'UNRECOGNIZED');
        unsupportedPlaced = true;
        const hasUnresolvedItems =
          !groupChildId ||
          (extraction.output.requires_user_input && (groups.size === 1 || groupEvents.some((e) => e.missing_fields.length > 0))) ||
          unsupportedHere.length > 0 ||
          groupEvents.some((e) => e.missing_fields.length > 0 || e.temporal_status === 'UNCERTAIN');

        const draftStatus = hasUnresolvedItems ? 'NEEDS_INPUT' : 'PENDING_CONFIRMATION';

        // 10. Normalize candidate items to standard ISO 8601 UTC timestamps & consistent amount payloads
        const normalizedItems = groupEvents.map((ev, index) => {
          let itemOccurredAt = this.resolveOccurredAtToIso(ev.occurred_at, sourceMessage.received_at) || ev.occurred_at;
          if (ev.event_type === 'PLANNED_PICKUP') itemOccurredAt = eveningPickup(itemOccurredAt, sourceMessage.received_at);
          const payload = { ...(ev.payload || {}) };
          const amountVal = payload.amount !== undefined ? payload.amount : payload.amount_ml;
          if (ev.event_type === 'FEED' && amountVal !== undefined && ['ml', 'cc'].includes(String(payload.amount_unit).toLowerCase())) {
            payload.amount = amountVal;
            payload.amount_ml = amountVal;
          }
          // A note is the caregiver's 叮嚀 or the parent's 留言, by who wrote it.
          if (ev.event_type === 'NOTE') {
            payload.note_type = authorRole === 'CAREGIVER' ? 'TEACHER_REMARK' : 'PARENT_COMMENT';
          }
          // A note, a health report or a measurement is about the message itself: when it was sent.
          if (!itemOccurredAt && ['NOTE', 'HEALTH', 'GROWTH_MEASUREMENT'].includes(ev.event_type)) itemOccurredAt = sourceMessage.received_at.toISOString();
          // The medicine was given at the time of the record.
          if (ev.event_type === 'MEDICATION' && itemOccurredAt && !payload.administered_at) payload.administered_at = itemOccurredAt;
          if (ev.event_type === 'ACTIVITY' && payload.title && !payload.activity_type) payload.activity_type = activityTypeOf(String(payload.title));
          return {
            ...ev,
            item_index: index,
            occurred_at: itemOccurredAt,
            payload,
          };
        });

        // Already saved (the same message sent again): no card for those, just say so below.
        if (groupChildId && normalizedItems.length) {
          const recorded = await findRecorded(this.prisma, groupChildId, normalizedItems.map((it: any) => ({ event_type: it.event_type, occurred_at: it.occurred_at ? new Date(it.occurred_at) : new Date(NaN), payload: it.payload })));
          recorded.forEach((at, i) => { if (at) alreadyRecorded.push({ event_type: normalizedItems[i].event_type, at }); });
          for (let i = normalizedItems.length - 1; i >= 0; i--) if (recorded[i]) normalizedItems.splice(i, 1);
          normalizedItems.forEach((it: any, i: number) => { it.item_index = i; });
        }
        for (const unsupported of unsupportedHere) normalizedItems.push({
          item_index: normalizedItems.length, event_type: unsupported.event_type as any, temporal_status: 'UNCERTAIN', occurred_at: null,
          payload: {}, child_ref: null, confidence: 0, missing_fields: ['requires_manual_entry'],
        } as any);
        // 10. Persist DraftBatch (NEVER CONFIRMED in Stage 4)
        const draft = await this.prisma.draftBatch.create({
          data: {
            source_message_id: sourceMessage.id,
            child_id: groupChildId,
            relationship_id: relationshipId,
            created_by: sourceMessage.author_user_id,
            items: normalizedItems as any,
            status: draftStatus,
            lock_version: 1,
            expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
            prompt_version: extraction.promptVersion,
            schema_version: extraction.schemaVersion,
            model_id: extraction.modelId,
          },
        });
        drafts.push(draft);
      }
      if (answered) {
        await this.prisma.draftBatch.updateMany({ where: { id: { in: answered.draftIds }, status: 'NEEDS_INPUT' }, data: { status: 'CANCELLED' } });
      }
      // The relationship for supply needs below: only when the message is about one baby.
      relationshipId = drafts.find((d) => d.child_id === targetChildId)?.relationship_id ?? null;

      // 10.5 Deliver Flex Confirmation Card to LINE user, one per baby
      // In a group nothing is posted back ("不用再發一次"): a complete record is saved as it is,
      // anything unclear waits in the app. One-to-one chats get the usual confirmation card.
      const inGroup = Boolean((payloadRefs as any)?.groupId);
      // Two models heard different numbers in a voice note: it is not saved unseen, so also from a
      // group the card goes to the person who spoke, privately.
      const checkNumbers = Boolean((payloadRefs as any)?.checkNumbers);
      const targetLineUser = inGroup ? undefined : (payloadRefs as any)?.lineUserId;
      // A message with nothing to record (only a supply need, or small talk) gets no record card.
      let nothingToRecord = true;
      for (const draft of drafts) {
        if (!(draft.items as any[]).length) {
          await this.prisma.draftBatch.update({ where: { id: draft.id }, data: { status: 'CANCELLED' } });
          continue;
        }
        nothingToRecord = false;
        const cardFor = targetLineUser || (checkNumbers ? (payloadRefs as any)?.lineUserId : undefined);
        if (inGroup && !checkNumbers && draft.status === 'PENDING_CONFIRMATION' && draft.child_id && this.draftService && sourceMessage.author_user_id) {
          try {
            await this.draftService.confirmDraft({ draftId: draft.id, userId: sourceMessage.author_user_id, expectedVersion: draft.lock_version });
          } catch (confirmErr: any) {
            this.logger.warn(`Group message draft ${draft.id} left for the app: ${confirmErr.message}`);
          }
        }
        if (this.lineMessagingService && cardFor) {
          try {
            const miniAppChannelId = liffIdFromEnv() || '';
            const childAlias = authorizedChildren.find((c) => c.id === draft.child_id)?.displayAlias || '受托幼兒';
            const flexData: FlexDraftBatchData = {
              id: draft.id,
              child_id: draft.child_id,
              child_alias: childAlias,
              status: draft.status,
              lock_version: draft.lock_version,
              items: draft.items as any,
              created_at: draft.created_at,
              expires_at: draft.expires_at,
              check_numbers: checkNumbers,
            };
            const flexBubble = FlexMessageBuilder.buildDraftConfirmationFlex(flexData, miniAppChannelId);
            await this.lineMessagingService.pushFlexMessage(
              cardFor,
              `CareLink 照護紀錄確認卡 (${childAlias})`,
              flexBubble,
            );
          } catch (flexErr: any) {
            this.logger.warn(`Failed to deliver Flex confirmation to LINE: ${flexErr.message}`);
          }
        }
      }
      const draft = drafts[0];
      if (alreadyRecorded.length && this.lineMessagingService) {
        const to = targetLineUser || (payloadRefs as any)?.groupId;
        if (to) await this.lineMessagingService.pushTextMessage(to, alreadyRecordedText(alreadyRecorded), job.id).catch(() => false);
      }
      if (nothingToRecord && !alreadyRecorded.length && !(extraction.output.supply_needs || []).some((sn) => sn.temporal_status !== 'NEGATED') && this.lineMessagingService && targetLineUser) {
        await this.lineMessagingService.pushTextMessage(targetLineUser, NOTHING_FOUND_TEXT, job.id).catch(() => false);
      }

      // 10.6 Handle Extracted Supply Needs (AI candidate -> SupplyDraft -> User confirmation -> SupplyTask)
      if (extraction.output.supply_needs && extraction.output.supply_needs.length > 0) {
        // "湯圓 要帶尿布來": the baby named in the message, when the records did not say.
        const namedInText = authorizedChildren.filter((c) => c.displayAlias && plaintext.includes(c.displayAlias));
        const supplyChildId = targetChildId || (namedInText.length === 1 ? namedInText[0].id : null);
        for (const sn of extraction.output.supply_needs) {
          if (sn.temporal_status === 'NEGATED') {
            this.logger.log(`Supply need for "${sn.item_name}" is NEGATED. Skipping draft creation.`);
            continue;
          }

          let supplyDraft: any = null;
          if (this.prisma.supplyDraft?.create) {
            try {
              supplyDraft = await this.prisma.supplyDraft.create({
                data: {
                  source_message_id: sourceMessage.id,
                  child_id: supplyChildId,
                  relationship_id: relationshipId,
                  created_by: sourceMessage.author_user_id || 'system',
                  item_name: sn.item_name,
                  size: sn.size || null,
                  quantity: sn.quantity || null,
                  remaining_quantity: sn.remaining_quantity || null,
                  due_at: sn.due_at ? new Date(sn.due_at) : null,
                  urgency: sn.urgency || 'NORMAL',
                  confidence: sn.confidence || 0.9,
                  missing_fields: sn.missing_fields || [],
                  temporal_status: sn.temporal_status || 'ACTUAL',
                  source_span: sn.source_span || null,
                  status: 'PENDING_CONFIRMATION',
                  lock_version: 1,
                  expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
                },
              });
            } catch (dbErr: any) {
              this.logger.warn(`Failed to persist SupplyDraft: ${dbErr.message}`);
            }
          }

          // In a group the caregiver's own ask ("明天記得帶尿布") becomes a 交班 item at once when it
          // says what and by when; anything vaguer, or said by someone else, waits in the app.
          if (inGroup && supplyDraft && supplyDraft.child_id && supplyDraft.due_at && this.supplyReminderService && sourceMessage.author_user_id
            && !(sn.missing_fields || []).length && ['ACTUAL', 'PLANNED'].includes(supplyDraft.temporal_status)) {
            const isCaregiver = await this.prisma.accessGrant.findFirst({
              where: { user_id: sourceMessage.author_user_id, child_id: supplyDraft.child_id, role: 'CAREGIVER', revoked_at: null },
              select: { id: true },
            });
            if (isCaregiver) {
              try {
                await this.supplyReminderService.confirmDraft(sourceMessage.author_user_id, supplyDraft.id);
              } catch (confirmErr: any) {
                this.logger.warn(`Group supply draft ${supplyDraft.id} left for the app: ${confirmErr.message}`);
              }
            }
          }

          if (this.lineMessagingService && targetLineUser && supplyDraft) {
            try {
              const miniAppChannelId = liffIdFromEnv() || '';
              const childAlias = authorizedChildren.find((c) => c.id === (supplyDraft.child_id || targetChildId))?.displayAlias || '寶寶';
              const flexBubble = FlexMessageBuilder.buildSupplyDraftConfirmationFlex({
                draftId: supplyDraft.id,
                childAlias,
                itemName: sn.item_name,
                size: sn.size,
                quantity: sn.quantity,
                remainingQuantity: sn.remaining_quantity,
                dueAt: sn.due_at,
                miniAppChannelId,
              });
              await this.lineMessagingService.pushFlexMessage(
                targetLineUser,
                `CareLink 用品提醒草稿 (${childAlias} · ${sn.item_name})`,
                flexBubble,
              );
            } catch (flexErr: any) {
              this.logger.warn(`Failed to deliver SupplyDraft Flex to LINE: ${flexErr.message}`);
            }
          }
        }
      }

      // 11. Mark Job SUCCEEDED
      await this.prisma.job.update({
        where: { id: job.id },
        data: {
          status: 'SUCCEEDED',
          lease_until: null,
          last_error_code: null,
        },
      });

      return {
        jobId,
        status: 'SUCCEEDED',
        draftBatchId: draft?.id,
      };
    } catch (aiErr: any) {
      // 12. Retry or Dead Transition
      const attempts = job.attempts;
      const maxRetries = 2;
      this.logger.warn(`message could not be turned into records (attempt ${attempts} of ${maxRetries}): ${describeAiError(aiErr)}`);

      if (attempts < maxRetries) {
        const backoffMs = attempts * 5000;
        await this.prisma.job.update({
          where: { id: job.id },
          data: {
            status: 'RETRY',
            lease_until: null,
            next_run_at: new Date(Date.now() + backoffMs),
            last_error_code: aiErr?.code || 'AI_EXTRACTION_TRANSIENT_ERROR',
          },
        });
        return { jobId, status: 'RETRY', errorCode: aiErr?.code || 'RETRYABLE' };
      } else {
        await this.markJobDead(job.id, 'MAX_RETRIES_EXCEEDED');
        // Rather than leave the message read and unanswered, say so in a one-to-one chat.
        const refs = payloadRefs as any;
        if (this.lineMessagingService && refs?.lineUserId && !refs?.groupId) {
          await this.lineMessagingService.pushTextMessage(refs.lineUserId, NOT_RECORDED_TEXT, job.id).catch(() => false);
        }
        return { jobId, status: 'DEAD', errorCode: 'MAX_RETRIES_EXCEEDED' };
      }
    }
  }

  public resolveOccurredAtToIso(occurredAtRaw: string | undefined | null, referenceDate?: Date): string | undefined {
    if (!occurredAtRaw || typeof occurredAtRaw !== 'string') return undefined;
    const trimmed = occurredAtRaw.trim();
    if (!trimmed) return undefined;

    // Pattern: HH:mm (e.g., "11:40" or "9:30")
    if (/^\d{1,2}:\d{2}$/.test(trimmed)) {
      const ref = referenceDate || new Date();
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Taipei',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      const [year, month, day] = formatter.format(ref).split('-');
      const [hh, mm] = trimmed.split(':');
      const isoDate = new Date(`${year}-${month}-${day}T${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:00+08:00`);
      return isNaN(isoDate.getTime()) ? trimmed : isoDate.toISOString();
    }

    const d = new Date(trimmed);
    return isNaN(d.getTime()) ? trimmed : d.toISOString();
  }

  /** How long after a card asking for something a reply still counts as the answer. */
  static readonly ANSWER_WINDOW_MS = 30 * 60 * 1000;

  /** The earlier message whose card this one answers, if any. */
  private async findDraftToComplete(sourceMessage: any, payloadRefs: any): Promise<{ text: string; draftIds: string[] } | null> {
    if (!sourceMessage.author_user_id || payloadRefs?.groupId) return null;
    const last = await this.prisma.draftBatch.findFirst({
      where: {
        created_by: sourceMessage.author_user_id,
        status: 'NEEDS_INPUT',
        created_at: { gt: new Date(Date.now() - ExtractionWorker.ANSWER_WINDOW_MS) },
        AND: [{ source_message_id: { not: null } }, { source_message_id: { not: sourceMessage.id } }],
      },
      orderBy: { created_at: 'desc' },
    });
    if (!last?.source_message_id) return null;
    // Only something a reply can fill in: not "please enter this in the app".
    const items = (last.items as any[]) || [];
    const askable = !last.child_id || items.some((it) => (it.missing_fields || []).some((f: string) => f !== 'requires_manual_entry'));
    if (!askable) return null;
    const siblings = await this.prisma.draftBatch.findMany({ where: { source_message_id: last.source_message_id }, select: { id: true, status: true } });
    if (siblings.some((d) => d.status !== 'NEEDS_INPUT' && d.status !== 'CANCELLED')) return null;
    const earlier = await this.prisma.sourceMessage.findUnique({ where: { id: last.source_message_id } });
    if (!earlier?.body_ciphertext || earlier.withdrawn_at) return null;
    // A card from a LINE group is answered in the app, not by a private message.
    const earlierJob = await this.prisma.job.findFirst({ where: { dedupe_key: `extract:${earlier.channel_id}:${earlier.line_message_id}` } });
    if (!earlierJob || (earlierJob.payload_refs as any)?.groupId) return null;
    try {
      return { text: this.encryptionService.decrypt(earlier.body_ciphertext), draftIds: siblings.filter((d) => d.status === 'NEEDS_INPUT').map((d) => d.id) };
    } catch {
      return null;
    }
  }

  private async markJobDead(jobId: string, errorCode: string) {
    try {
      await this.prisma.job.update({
        where: { id: jobId },
        data: {
          status: 'DEAD',
          lease_until: null,
          last_error_code: errorCode,
        },
      });
    } catch {
      // Ignored in offline mock
    }
  }
}
