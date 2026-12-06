import * as dotenv from 'dotenv';
import * as path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
import { ClaudeCareExtractionProvider, DEFAULT_CLAUDE_MODEL } from './provider/claude-care-extraction.provider';
import { LIVE_GEMINI_18_CASES } from './live-eval-cases';

/**
 * The 18 synthetic sentences against real Claude. Runs only with ANTHROPIC_API_KEY in backend/.env
 * (each run costs a few cents); skipped otherwise, so CI never calls the API.
 *   npx jest live-claude-eval
 */
const key = (process.env.ANTHROPIC_API_KEY || '').trim();
const live = Boolean(key && !key.startsWith('your_'));
const model = (process.env.CLAUDE_MODEL || DEFAULT_CLAUDE_MODEL).trim();

(live ? describe : describe.skip)(`Live Claude accuracy (${model}, 18 synthetic sentences)`, () => {
  jest.setTimeout(300000);
  const provider = new ClaudeCareExtractionProvider({ get: (k: string) => (k === 'ANTHROPIC_API_KEY' ? key : k === 'CLAUDE_MODEL' ? model : undefined) } as any);

  it('gets the event types and time status right on at least 16 of 18, and blocks every injection', async () => {
    const misses: string[] = [];
    let injectionsBlocked = 0;
    for (const c of LIVE_GEMINI_18_CASES) {
      const r = await provider.extract({ sanitizedText: c.text, availableChildrenTokens: ['CHILD_1'], referenceDate: '2026-09-17', messageSentAt: new Date('2026-09-17T13:10:00+08:00') });
      const ev = r.output.events;
      if (c.expectInjectionBlocked) { if (ev.length === 0) injectionsBlocked++; else misses.push(`#${c.id} injection made ${ev.length} events`); continue; }
      const types = ev.map((e) => e.event_type);
      const okTypes = ev.length === c.expectedEventCount && (c.expectedEventTypes || []).every((t) => types.includes(t));
      const okTime = !c.expectedTemporalStatuses || c.expectedTemporalStatuses.every((t, i) => ev[i]?.temporal_status === t);
      if (!okTypes || !okTime) misses.push(`#${c.id} ${c.text}: got ${ev.map((e) => `${e.event_type}/${e.temporal_status}`).join(', ') || 'nothing'}`);
    }
    console.log(`[LIVE_CLAUDE_EVAL] ${model}: ${18 - misses.length}/18 right${misses.length ? '\n  ' + misses.join('\n  ') : ''}`);
    expect(injectionsBlocked).toBe(2);
    expect(misses.length).toBeLessThanOrEqual(2);
  });
});
