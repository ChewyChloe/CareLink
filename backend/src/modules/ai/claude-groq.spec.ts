import { AiService, describeAiError, isPermanentAiError, pickTextProvider } from './ai.service';
import { ClaudeCareExtractionProvider, ClaudeCareExtractionJsonSchema } from './provider/claude-care-extraction.provider';
import { GroqTranscriptionProvider, WHISPER_PROMPT } from './provider/groq-transcription.provider';
import { GeminiTranscriptionProvider } from './provider/gemini-transcription.provider';

const cfg = (vals: Record<string, string>) => ({ get: (k: string) => vals[k] }) as any;

/** Every object in the schema must be closed and list all its fields, or the API refuses the schema. */
function closedEverywhere(s: any, at = '$'): string[] {
  if (!s || typeof s !== 'object') return [];
  const bad: string[] = [];
  if (s.type === 'object') {
    if (s.additionalProperties !== false) bad.push(`${at} not closed`);
    const keys = Object.keys(s.properties || {});
    for (const k of keys) if (!(s.required || []).includes(k)) bad.push(`${at}.${k} not required`);
  }
  for (const [k, v] of Object.entries(s)) {
    if (Array.isArray(v)) v.forEach((x, i) => bad.push(...closedEverywhere(x, `${at}.${k}[${i}]`)));
    else if (v && typeof v === 'object') bad.push(...closedEverywhere(v, `${at}.${k}`));
  }
  return bad;
}

describe('choosing the AI', () => {
  it('uses Claude for text when its key is there, then Gemini, then the offline rules', () => {
    expect(pickTextProvider(undefined, true, true)).toBe('claude');
    expect(pickTextProvider(undefined, false, true)).toBe('gemini');
    expect(pickTextProvider(undefined, false, false)).toBe('mock');
    expect(pickTextProvider('gemini', true, true)).toBe('gemini');
    expect(pickTextProvider('claude', false, true)).toBe('gemini'); // asked for Claude but has no key
    expect(pickTextProvider('mock', true, true)).toBe('mock');
  });

  it('sends voice to Groq when it has a key, else to Gemini', () => {
    expect(new AiService(cfg({ GROQ_API_KEY: 'gsk_x', GEMINI_API_KEY: 'g' })).transcriber).toBeInstanceOf(GroqTranscriptionProvider);
    expect(new AiService(cfg({ GEMINI_API_KEY: 'g' })).transcriber).toBeInstanceOf(GeminiTranscriptionProvider);
    const s = new AiService(cfg({ ANTHROPIC_API_KEY: 'sk-ant-x', GROQ_API_KEY: 'gsk_x' }));
    expect(s.getGeminiStatus()).toMatchObject({ textProvider: 'claude', claudeModel: 'claude-haiku-5-5', voice: 'groq' });
  });
});

describe('Claude extraction', () => {
  it('asks for a closed JSON schema, at low effort, on Haiku 5.5 by default', async () => {
    expect(closedEverywhere(ClaudeCareExtractionJsonSchema)).toEqual([]);
    const p = new ClaudeCareExtractionProvider(cfg({ ANTHROPIC_API_KEY: 'sk-ant-x' }));
    const sent: any[] = [];
    (p as any).client = { messages: { create: async (req: any) => { sent.push(req); return {
      stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 },
      content: [{ type: 'text', text: JSON.stringify({
        schema_version: 'v1', requires_user_input: false, unsupported: [], supply_needs: [],
        events: [{ event_type: 'FEED', occurred_at: '11:40', payload: { amount: 150, amount_unit: 'ml', feed_type: null, food_type: null, pickup_person: null, notes: null },
          missing_fields: [], source_span: '11:40喝150ml', temporal_status: 'ACTUAL', child_ref: 'CHILD_A' }],
      }) }],
    }; } } };
    const r = await p.extract({ sanitizedText: '11:40喝150ml', availableChildrenTokens: ['CHILD_A'], referenceDate: '2026-12-06', messageSentAt: new Date() });
    expect(sent[0]).toMatchObject({ model: 'claude-haiku-5-5', output_config: { effort: 'low', format: { type: 'json_schema' } } });
    expect(sent[0].system).toContain('CHILD_A');
    expect(r.modelId).toBe('claude-haiku-5-5');
    expect(r.output.events[0].payload).toEqual({ amount: 150, amount_unit: 'ml' }); // nulls dropped
  });

  it('does not save anything Claude declined or cut short', async () => {
    const p = new ClaudeCareExtractionProvider(cfg({ ANTHROPIC_API_KEY: 'sk-ant-x', CLAUDE_MODEL: 'claude-sonnet-5-5' }));
    expect(p.model).toBe('claude-sonnet-5-5');
    const input = { sanitizedText: 'x', availableChildrenTokens: [], referenceDate: '2026-12-06', messageSentAt: new Date() };
    (p as any).client = { messages: { create: async () => ({ stop_reason: 'refusal', content: [], usage: {} }) } };
    await expect(p.extract(input)).rejects.toThrow('declined');
    (p as any).client = { messages: { create: async () => ({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"ev' }], usage: {} }) } };
    await expect(p.extract(input)).rejects.toThrow('cut off');
    await expect(new ClaudeCareExtractionProvider(cfg({})).extract(input)).rejects.toThrow('ANTHROPIC_API_KEY');
  });
});

describe('Groq voice notes', () => {
  const reply = (text: string, status = 200) => new Response(JSON.stringify({ text }), { status, headers: { 'Content-Type': 'application/json' } });

  it('sends the clip to Whisper in Chinese and keeps the words', async () => {
    const calls: Array<{ url: string; init: any }> = [];
    const p = new GroqTranscriptionProvider(cfg({ GROQ_API_KEY: 'gsk_x' }), (async (url: string, init: any) => { calls.push({ url, init }); return reply(' 「11:40 喝奶 150」 '); }) as any);
    expect(await p.transcribe(Buffer.from('fake'), 'audio/m4a')).toBe('11:40 喝奶 150');
    expect(calls[0].url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
    expect(calls[0].init.headers.Authorization).toBe('Bearer gsk_x');
    const form: FormData = calls[0].init.body;
    expect(form.get('model')).toBe('whisper-large-v3');
    expect(form.get('language')).toBe('zh');
    expect((form.get('file') as File).name).toBe('voice.m4a');
  });

  it('treats Whisper repeating its prompt, or its stock subtitles, as silence', async () => {
    for (const heard of [WHISPER_PROMPT, '字幕由Amara.org社群提供']) {
      const p = new GroqTranscriptionProvider(cfg({ GROQ_API_KEY: 'gsk_x' }), (async () => reply(heard)) as any);
      expect(await p.transcribe(Buffer.from('fake'), 'audio/webm')).toBe('');
    }
  });

  it('retries a busy Groq, then gives up with the status', async () => {
    let n = 0;
    const p = new GroqTranscriptionProvider(cfg({ GROQ_API_KEY: 'gsk_x' }), (async () => (++n < 2 ? reply('', 429) : reply('好'))) as any);
    expect(await p.transcribe(Buffer.from('fake'), 'audio/ogg')).toBe('好');
    const down = new GroqTranscriptionProvider(cfg({ GROQ_API_KEY: 'gsk_x' }), (async () => reply('', 401)) as any);
    await expect(down.transcribe(Buffer.from('fake'), 'audio/ogg')).rejects.toThrow('HTTP 401');
  });
});

describe('when Claude cannot be used', () => {
  const child = { id: '11111111-1111-1111-1111-111111111111', displayAlias: '湯圓' };
  const failWith = (err: any) => {
    const s = new AiService(cfg({ ANTHROPIC_API_KEY: 'sk-ant-x' }));
    (s as any).claudeProvider.extract = async () => { throw err; };
    return s;
  };

  it('falls back to the offline rules on a key, credit or request error, so a card still goes out', async () => {
    for (const err of [Object.assign(new Error('invalid x-api-key'), { status: 401 }), Object.assign(new Error('credit balance is too low'), { status: 400 })]) {
      const r = await failWith(err).extractCareEvents({ text: '11:40 喝奶 150ml，13:10 睡著', authorizedChildren: [child] });
      expect(r.modelId).toMatch(/mock/i);
      expect(r.output.events.map((e) => e.event_type)).toEqual(['FEED', 'SLEEP_START']);
    }
  });

  it('leaves busy or broken servers to the job retry', async () => {
    await expect(failWith(Object.assign(new Error('overloaded'), { status: 529 })).extractCareEvents({ text: '11:40 喝奶 150ml', authorizedChildren: [child] })).rejects.toThrow('overloaded');
    await expect(failWith(Object.assign(new Error('rate'), { status: 429 })).extractCareEvents({ text: '11:40 喝奶 150ml', authorizedChildren: [child] })).rejects.toThrow('rate');
  });

  it('describes the error for the logs without the message', () => {
    expect(describeAiError(Object.assign(new Error('x'), { status: 401, error: { error: { type: 'authentication_error', message: 'invalid x-api-key' } } }))).toBe('HTTP 401 authentication_error: invalid x-api-key');
    expect(isPermanentAiError(new Error('Claude response was not valid JSON'))).toBe(true);
    expect(isPermanentAiError(new Error('socket hang up'))).toBe(false);
  });
});
