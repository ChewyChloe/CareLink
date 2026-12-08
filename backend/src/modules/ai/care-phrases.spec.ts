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
    ['3點換尿布', 'DIAPER'], ['3點換尿布有便便', 'DIAPER'], ['3點尿布濕了', 'DIAPER'],
    ['4點讀繪本', 'ACTIVITY'], ['4點去公園散步', 'ACTIVITY'], ['4點玩沙', 'ACTIVITY'],
    ['叮嚀：今天比較想睡', 'NOTE'], ['備註 明天會晚到', 'NOTE'],
    ['1點午睡', 'SLEEP_START'], ['1點睡午覺', 'SLEEP_START'], ['3點睡醒', 'SLEEP_END'],
  ])('%s → %s', async (text, type) => {
    expect(await kind(text)).toEqual([type]);
  });

  it('a bowel movement keeps only what was said', async () => {
    const r = await new MockCareExtractionProvider().extract({ sanitizedText: '2點大便，軟便黃綠色，3點便便', availableChildrenTokens: ['[CHILD_1]'], referenceDate: '2026-12-08', messageSentAt: new Date('2026-12-08T08:00:00Z') });
    const bm = r.output.events.filter((e) => e.event_type === 'BOWEL_MOVEMENT');
    expect(bm.map((e) => e.payload)).toEqual([{ consistency: '軟便', color: '黃綠色' }, {}]);
  });

  it('a diaper keeps only the condition said', async () => {
    const r = await new MockCareExtractionProvider().extract({ sanitizedText: '3點換尿布，4點換尿布有便便', availableChildrenTokens: ['[CHILD_1]'], referenceDate: '2026-12-08', messageSentAt: new Date('2026-12-08T08:00:00Z') });
    expect(r.output.events.map((e) => [e.payload, e.missing_fields])).toEqual([[{}, ['condition']], [{ condition: 'SOILED' }, []]]);
  });

  it('a supply ask is not a diaper change', async () => {
    expect(await kind('明天記得補尿布一包')).toEqual([]);
    expect(await kind('濕紙巾快沒了')).toEqual([]);
  });

  it('an activity keeps what was done and a note keeps the words', async () => {
    const r = await new MockCareExtractionProvider().extract({ sanitizedText: '4點讀繪本20分鐘，叮嚀：今天比較想睡', availableChildrenTokens: ['[CHILD_1]'], referenceDate: '2026-12-08', messageSentAt: new Date('2026-12-08T08:00:00Z') });
    expect(r.output.events.map((e) => e.payload)).toEqual([
      { activity_type: '認知共讀', title: '讀繪本20分鐘', duration_minutes: 20 },
      { content: '今天比較想睡' },
    ]);
  });

  const payloads = async (text: string) => (await new MockCareExtractionProvider().extract({ sanitizedText: text, availableChildrenTokens: ['[CHILD_1]'], referenceDate: '2026-12-08', messageSentAt: new Date('2026-12-08T08:00:00Z') })).output.events.map((e) => [e.event_type, e.payload, e.missing_fields]);

  it('temperature, medicine, growth and health keep only what was said', async () => {
    expect(await payloads('10點耳溫37.5')).toEqual([['TEMPERATURE', { value_celsius: 37.5, measurement_site: '耳溫' }, []]]);
    expect(await payloads('10點量體溫')).toEqual([['TEMPERATURE', {}, ['value_celsius']]]);
    expect(await payloads('10點耳溫38.6發燒')).toEqual([
      ['TEMPERATURE', { value_celsius: 38.6, measurement_site: '耳溫' }, []],
      ['HEALTH', { condition: 'FEVER', description: '10點耳溫38.6發燒' }, []],
    ]);
    expect(await payloads('12點吃退燒藥5ml')).toEqual([['MEDICATION', { medication_name: '退燒藥', dosage_text: '5ml' }, []]]);
    expect(await payloads('12點餵藥')).toEqual([['MEDICATION', {}, ['medication_name', 'dosage_text']]]);
    expect(await payloads('身高75.5體重9.2')).toEqual([['GROWTH_MEASUREMENT', { height_cm: 75.5, weight_kg: 9.2 }, []]]);
    expect(await payloads('下午跌倒膝蓋擦傷')).toEqual([['HEALTH', { condition: 'INJURY', description: '下午跌倒膝蓋擦傷' }, []]]);
    expect(await payloads('有點咳嗽')).toEqual([['HEALTH', { condition: 'COLD', description: '有點咳嗽' }, []]]);
  });

  it('medicine is never milk', async () => {
    expect(await kind('12點喝藥水')).toEqual(['MEDICATION']);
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
