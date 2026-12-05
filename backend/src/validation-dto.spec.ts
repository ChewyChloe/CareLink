import { ArgumentMetadata, BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateManualEventDto, RecordDailyLogViewDto } from './modules/care/manual-entry.dto';
import { CreateEventCorrectionDto } from './modules/care/timeline.dto';
import { CreateChildDto } from './modules/relationships/children.controller';
import { ConfirmDraftRequestBody } from './modules/care/draft.controller';
import { ConfirmSupplyDraftBody, CreateSupplyReminderBody } from './modules/handoff/supply-reminder.controller';

/**
 * main.ts uses whitelist + forbidNonWhitelisted: a body class without decorators
 * rejects every property. These are the bodies the web app actually sends.
 */
const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
const run = (metatype: any, value: unknown) => pipe.transform(value, { type: 'body', metatype } as ArgumentMetadata);

describe('request body DTOs accept what the app sends', () => {
  it.each<[string, any, Record<string, unknown>]>([
    ['manual event', CreateManualEventDto, { event_type: 'FEED', occurred_at: '2026-12-05T10:30:00+08:00', payload: { amount: 150, unit: 'ml' } }],
    ['daily log view', RecordDailyLogViewDto, { care_date: '2026-12-05' }],
    ['correction', CreateEventCorrectionDto, { action: 'VOID', reason: '記錯孩子', expected_revision_no: 1 }],
    ['child', CreateChildDto, { displayAlias: '湯圓', birthDate: '2025-08-01' }],
    ['draft confirm', ConfirmDraftRequestBody, { expected_version: 2, items: [{ event_type: 'FEED', occurred_at: '2026-12-05T10:30:00+08:00', payload: {} }] }],
    ['supply reminder', CreateSupplyReminderBody, { child_id: 'c1', item_name: '尿布', quantity: '1 包', due_at: '2026-12-05T10:30:00.000Z' }],
    ['supply draft confirm', ConfirmSupplyDraftBody, { due_at: '2026-12-05T10:30:00.000Z' }],
  ])('%s', async (_name, dto, body) => {
    await expect(run(dto, body)).resolves.toBeInstanceOf(dto);
  });

  it('still rejects unknown and malformed fields', async () => {
    await expect(run(RecordDailyLogViewDto, { care_date: '12/05' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(run(CreateManualEventDto, { event_type: 'FEED', occurred_at: 'x', payload: {} })).rejects.toBeInstanceOf(BadRequestException);
    await expect(run(CreateChildDto, { displayAlias: 'a', isAdmin: true })).rejects.toBeInstanceOf(BadRequestException);
  });
});
