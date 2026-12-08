import { MockCareExtractionProvider } from './provider/mock-care-extraction.provider';
import { buildCareEventExtractionSystemPrompt } from './prompts/care-extraction.prompt';

const kind = async (text: string) => {
  const r = await new MockCareExtractionProvider().extract({ sanitizedText: text, availableChildrenTokens: ['[CHILD_1]'], referenceDate: '2026-12-08', messageSentAt: new Date('2026-12-08T08:00:00Z') });
  return r.output.events.map((e) => e.event_type);
};

describe('everyday phrases', () => {
  it.each([
    ['10點吃東西', 'MEAL'], ['10點吃飯', 'MEAL'], ['10點吃', 'MEAL'], ['10點點心', 'MEAL'], ['十點吃副食品', 'MEAL'],
    ['10點喝東西', 'FEED'], ['10點喝', 'FEED'], ['10點吃奶', 'FEED'], ['10點喝ㄋㄟㄋㄟ', 'FEED'],
    ['2點大便', 'BOWEL_MOVEMENT'], ['2點臭臭', 'BOWEL_MOVEMENT'], ['2點拉肚子', 'BOWEL_MOVEMENT'], ['2點拉屎', 'BOWEL_MOVEMENT'],
    ['1點午睡', 'SLEEP_START'], ['1點睡午覺', 'SLEEP_START'], ['3點睡醒', 'SLEEP_END'],
  ])('%s → %s', async (text, type) => {
    expect(await kind(text)).toEqual([type]);
  });

  it('a bowel movement keeps only what was said', async () => {
    const r = await new MockCareExtractionProvider().extract({ sanitizedText: '2點大便，軟便黃綠色，3點便便', availableChildrenTokens: ['[CHILD_1]'], referenceDate: '2026-12-08', messageSentAt: new Date('2026-12-08T08:00:00Z') });
    const bm = r.output.events.filter((e) => e.event_type === 'BOWEL_MOVEMENT');
    expect(bm.map((e) => e.payload)).toEqual([{ consistency: '軟便', color: '黃綠色' }, {}]);
  });

  it('medicine is never a meal', async () => {
    expect(await kind('10點吃藥')).not.toContain('MEAL');
  });
});

it('the AI prompt carries the same phrases', () => {
  const p = buildCareEventExtractionSystemPrompt(['[CHILD_1]'], '2026-12-08');
  expect(p).toContain('吃東西');
  expect(p).toContain('喝東西');
});
