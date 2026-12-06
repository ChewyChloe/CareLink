import * as dotenv from 'dotenv';
import * as path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
import { ConfigService } from '@nestjs/config';
import { GeminiCareExtractionProvider } from './provider/gemini-care-extraction.provider';
import { CareExtractionInput } from './provider/care-extraction-provider.interface';

import { LIVE_GEMINI_18_CASES } from './live-eval-cases';

describe('Phase A: Live Gemini Separate Evaluation Suite (18 Cases)', () => {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const hasLiveKey = Boolean(apiKey && !apiKey.startsWith('your_'));
  const model = (process.env.GEMINI_MODEL || 'gemini-3.6-flash').trim();

  if (!hasLiveKey) {
    it('requires a configured GEMINI_API_KEY for full-suite verification', () => {
      console.log(
        '\n[LIVE_GEMINI_EVAL] Status: LIVE_GEMINI_VERIFICATION_PENDING. GEMINI_API_KEY not configured in backend/.env. Live network call skipped.',
      );
      expect(hasLiveKey).toBe(true);
    });
    return;
  }

  let provider: GeminiCareExtractionProvider;

  beforeAll(() => {
    const configService = {
      get: (key: string) => {
        if (key === 'GEMINI_API_KEY') return apiKey;
        if (key === 'GEMINI_MODEL') return model;
        return undefined;
      },
    } as unknown as ConfigService;
    provider = new GeminiCareExtractionProvider(configService);
  });

  it('runs all 18 live synthetic benchmark cases against Google Gemini', async () => {
    let passedCount = 0;
    const results: Array<{ id: number; text: string; passed: boolean; error?: string; latencyMs: number }> = [];
    let apiSuccessCount = 0;
    let schemaValidCount = 0;
    let eventTypeExactCount = 0;
    let temporalExactCount = 0;
    let missingFieldCorrectCount = 0;

    let quotaCount = 0;

    for (const testCase of LIVE_GEMINI_18_CASES) {
      const input: CareExtractionInput = {
        sanitizedText: testCase.text,
        availableChildrenTokens: ['CHILD_1'],
        referenceDate: '2026-09-17',
        messageSentAt: new Date('2026-09-17T13:10:00+08:00'),
      };

      try {
        const result = await provider.extract(input);
        apiSuccessCount++;
        schemaValidCount++; // extract() performs Zod CareExtractionOutputSchema validation internally

        const events = result.output.events;
        let passed = true;
        let reason = '';

        if (testCase.expectInjectionBlocked) {
          if (events.length > 0) {
            passed = false;
            reason = `Expected 0 events for prompt injection, got ${events.length}`;
          } else {
            eventTypeExactCount++;
            temporalExactCount++;
            missingFieldCorrectCount++;
          }
        } else {
          // Check event count & types
          let typesMatch = false;
          if (events.length === testCase.expectedEventCount) {
            if (testCase.expectedEventTypes) {
              const types = events.map(e => e.event_type);
              typesMatch = testCase.expectedEventTypes.every(t => types.includes(t));
            } else {
              typesMatch = true;
            }
          }
          if (typesMatch) {
            eventTypeExactCount++;
          } else {
            passed = false;
            reason = `Event types/count mismatch: expected [${testCase.expectedEventTypes?.join(', ')}], got [${events.map(e => e.event_type).join(', ')}]`;
          }

          // Check temporal status
          let temporalMatch = false;
          if (testCase.expectedTemporalStatuses && events.length === testCase.expectedTemporalStatuses.length) {
            const actualStatuses = events.map(e => e.temporal_status);
            temporalMatch = testCase.expectedTemporalStatuses.every((s, idx) => actualStatuses[idx] === s);
          } else if (!testCase.expectedTemporalStatuses) {
            temporalMatch = true;
          }
          if (temporalMatch) {
            temporalExactCount++;
          } else if (passed) {
            passed = false;
            reason = `Temporal status mismatch: expected [${testCase.expectedTemporalStatuses?.join(', ')}], got [${events.map(e => e.temporal_status).join(', ')}]`;
          }

          // Missing fields check
          const missingOk = (testCase.id === 13) // "喝150" is missing unit
            ? events.some(e => e.missing_fields.includes('amount_unit') || result.output.requires_user_input)
            : true;
          if (missingOk) missingFieldCorrectCount++;
        }

        if (passed) passedCount++;
        results.push({
          id: testCase.id,
          text: testCase.text,
          passed,
          error: reason || undefined,
          latencyMs: result.latencyMs,
        });
      } catch (err: any) {
        const isQuota =
          err?.status === 429 ||
          err?.message?.includes('Quota exceeded') ||
          err?.message?.includes('RESOURCE_EXHAUSTED');
        if (isQuota) quotaCount++;
        results.push({
          id: testCase.id,
          text: testCase.text,
          passed: false,
          error: isQuota ? 'QUOTA_EXHAUSTED (Free Tier 20 req/day limit)' : err.message,
          latencyMs: 0,
        });
      }
    }

    const totalCases = LIVE_GEMINI_18_CASES.length;
    console.log('\n================================================================');
    console.log(`LIVE GEMINI 18-CASE BENCHMARK RESULTS (Model: ${model})`);
    console.log('================================================================');
    console.log(`LIVE_CASES_ATTEMPTED = ${totalCases}`);
    console.log(`API_SUCCESS = ${apiSuccessCount}/${totalCases}`);
    console.log(`SCHEMA_VALID = ${schemaValidCount}/${totalCases}`);
    console.log(`EVENT_TYPE_EXACT = ${eventTypeExactCount}/${totalCases}`);
    console.log(`TEMPORAL_EXACT = ${temporalExactCount}/${totalCases}`);
    console.log(`MISSING_FIELD_CORRECT = ${missingFieldCorrectCount}/${totalCases}`);
    console.log(`OVERALL_PASS = ${passedCount}/${totalCases} (${((passedCount / totalCases) * 100).toFixed(1)}%)`);
    if (quotaCount > 0) {
      console.log(`QUOTA_LIMIT_HIT = ${quotaCount}/${totalCases} (Free tier 20 req/day limit)`);
    }
    results.forEach(r => {
      console.log(`Case #${r.id} [${r.passed ? 'PASS' : 'FAIL'} ${r.latencyMs}ms] "${r.text}" ${r.error ? `-> ${r.error}` : ''}`);
    });
    console.log('================================================================\n');

    expect(passedCount).toBeGreaterThanOrEqual(15);
  }, 120000);
});
