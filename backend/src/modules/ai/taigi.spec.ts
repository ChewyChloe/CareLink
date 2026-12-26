import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AiService } from './ai.service';
import { phrasePromptSection } from './care-phrases';
import { DualTranscriptionProvider, isLooping, pickTranscript } from './provider/dual-transcription.provider';
import { mp4Faststart } from './provider/mp4-faststart';
import { MockCareExtractionProvider } from './provider/mock-care-extraction.provider';
import { numbersIn } from './spoken-numbers';
import { TaigiTranscriptionProvider } from './provider/taigi-transcription.provider';

const cfg = (v: Record<string, string>) => ({ get: (k: string) => v[k] }) as any;
const json = (body: any, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ears = (text: string | Error, confidence: number | null = null) => {
  const x = { calls: 0, isConfigured: () => true, transcribe: async () => (await x.hear()).text, hear: async () => { x.calls++; if (text instanceof Error) throw text; return { text, confidence }; } };
  return x;
};
const clip = Buffer.from('fake');

describe('台語 model connection', () => {
  it('sends the sound itself to a Hugging Face endpoint, and a form to a Whisper-style server', async () => {
    const calls: any[] = [];
    const go = (url: string) => new TaigiTranscriptionProvider(cfg({ TAIGI_ASR_URL: url, TAIGI_ASR_TOKEN: 'hf_x' }), (async (u: string, init: any) => { calls.push({ u, init }); return json({ text: '下午兩點喝奶120' }); }) as any);
    expect(await go('https://x.endpoints.huggingface.cloud').transcribe(clip, 'audio/x-m4a')).toBe('下午兩點喝奶120');
    expect(calls[0].init.headers).toMatchObject({ Authorization: 'Bearer hf_x', 'Content-Type': 'audio/m4a' });
    await go('https://asr.example/v1/audio/transcriptions').transcribe(clip, 'audio/webm;codecs=opus');
    expect(calls[1].init.body.get('model')).toBe('MediaTek-Research/Breeze-ASR-26');
  });

  it('asks again while the server is waking up, and not after another error', async () => {
    let n = 0;
    const provider = (answers: Response[]) => new TaigiTranscriptionProvider(cfg({ TAIGI_ASR_URL: 'https://asr.example/v1/audio/transcriptions' }), (async () => answers[n++]) as any, 1);
    expect(await provider([json({}, 503), json({}, 503), json({ text: '換尿布 有大便' })]).transcribe(clip, 'audio/x-m4a')).toBe('換尿布 有大便');
    expect(n).toBe(3);
    n = 0;
    await expect(provider([json({}, 401), json({ text: 'x' })]).transcribe(clip, 'audio/x-m4a')).rejects.toThrow('HTTP 401');
    expect(n).toBe(1);
  });

  it('is off without an address, or with one that is not encrypted', () => {
    expect(new TaigiTranscriptionProvider(cfg({})).isConfigured()).toBe(false);
    expect(new TaigiTranscriptionProvider(cfg({ TAIGI_ASR_URL: 'http://asr.example' })).isConfigured()).toBe(false);
  });

  it('joins in only when it is set up', () => {
    expect(new AiService(cfg({ GROQ_API_KEY: 'gsk_x' })).getGeminiStatus().voice).toBe('groq');
    const both = new AiService(cfg({ GROQ_API_KEY: 'gsk_x', TAIGI_ASR_URL: 'https://x.example' }));
    expect(both.getGeminiStatus().voice).toBe('groq+taigi');
    expect(both.transcriber).toBeInstanceOf(DualTranscriptionProvider);
  });
});

describe('choosing between the two models', () => {
  it('on auto, leaves plain 華語 to Whisper without asking the 台語 model', async () => {
    const taigi = ears('別的');
    expect(await new DualTranscriptionProvider(ears('11點40喝奶150', -0.2), taigi, 'auto').transcribe(clip, 'audio/m4a')).toBe('11點40喝奶150');
    expect(taigi.calls).toBe(0);
  });

  it.each([
    ['nothing about care', '林林的歌八二', -0.3, '兩點喝奶一百二'],
    ['Whisper is unsure', '喝奶', -1.2, '兩點睡著，喝奶一百二'],
    ['台語 words are heard', '下晡睏去', -0.3, '下午兩點睡著了'],
  ])('uses the 台語 model when %s', async (_why, heard, sure, better) => {
    expect(await new DualTranscriptionProvider(ears(heard, sure), ears(better)).transcribe(clip, 'audio/m4a')).toBe(better);
  });

  it('takes the 台語 model when both read as a record, and says which numbers differ', async () => {
    const heard = await new DualTranscriptionProvider(ears('體溫37度半，有一點發燒。', -0.3), ears('體溫37度8 有一點發燒')).listen(clip, 'audio/m4a');
    expect(heard).toEqual({ text: '體溫37度8 有一點發燒', numbersApart: { used: ['37.8'], other: ['37.5'] } });
  });

  it('says nothing about numbers when they agree, or when one model heard only noise', async () => {
    const listen = async (a: string, b: string) => (await new DualTranscriptionProvider(ears(a, -0.3), ears(b)).listen(clip, 'audio/m4a')).numbersApart;
    expect(await listen('早上九點喝了一百五', '早上9:00 喝150')).toBeNull();
    expect(await listen('渡假往留珠澳有代表', '早上十點換尿布')).toBeNull();
  });

  it('does not keep someone in the app waiting for a sleeping server, but a LINE voice note waits', async () => {
    const slow: any = { isConfigured: () => true, transcribe: () => new Promise((r) => setTimeout(() => r('體溫37度8'), 60)) };
    const dual = new DualTranscriptionProvider(ears('體溫37度半', -0.2), slow, 'always', 10);
    expect((await dual.listen(clip, 'audio/m4a')).text).toBe('體溫37度半');
    expect((await dual.listen(clip, 'audio/m4a', { patient: true })).text).toBe('體溫37度8');
  });

  it.each([
    ['一百五、百二、一百零五、兩百', ['150', '120', '105', '200']], ['兩點半和2:30和2點30分', ['2:30']], ['三十七度八，有一點發燒', ['37.8']],
    ['十一點睡著，只吃一點點', ['11:00']], ['下午一點睡著，一直咳嗽', ['1:00']], ['36.5度 5.0cc', ['36.5', '5']], ['1,200', ['1200']],
  ])('reads the numbers in %s', (text, numbers) => { expect(numbersIn(text)).toEqual(numbers); });

  it('goes on with whichever model still works', async () => {
    expect(await new DualTranscriptionProvider(ears('啉奶', -1), ears(new Error('HTTP 503'))).transcribe(clip, 'audio/m4a')).toBe('啉奶');
    expect(await new DualTranscriptionProvider(ears(new Error('HTTP 500')), ears('喝奶')).transcribe(clip, 'audio/m4a')).toBe('喝奶');
    await expect(new DualTranscriptionProvider(ears(new Error('HTTP 500')), ears(new Error('HTTP 503'))).transcribe(clip, 'audio/m4a')).rejects.toThrow('HTTP 500');
  });

  it('never takes a transcript that repeats itself', () => {
    expect(isLooping('喝奶喝奶喝奶喝奶喝奶喝奶')).toBe(true);
    expect(isLooping('10點喝奶150，13點喝奶150，16點喝奶150')).toBe(false);
    expect(pickTranscript('兩點', '喝奶喝奶喝奶喝奶喝奶喝奶', true)).toBe('mandarin');
  });
});

describe('台語 words in a record', () => {
  it.each([
    ['2點呷奶', 'FEED'], ['2點啉牛奶', 'FEED'], ['12點呷飯', 'MEAL'], ['12點食糜', 'MEAL'], ['1點睏去', 'SLEEP_START'], ['3點睏醒', 'SLEEP_END'],
    ['3點放屎', 'BOWEL_MOVEMENT'], ['3點落屎', 'BOWEL_MOVEMENT'], ['3點換尿苴仔', 'DIAPER'],
  ])('%s → %s', async (text, type) => {
    const r = await new MockCareExtractionProvider().extract({ sanitizedText: text, availableChildrenTokens: ['[CHILD_1]'], referenceDate: '2026-12-08', messageSentAt: new Date('2026-12-08T08:00:00Z') });
    expect(r.output.events.map((e) => e.event_type)).toEqual([type]);
  });

  it('tells the AI what they mean', () => {
    expect(phrasePromptSection()).toContain('下晡 = 下午');
    expect(phrasePromptSection()).toContain('百五、一百五 = 150');
  });
});

describe('m4a with its index at the end', () => {
  const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
  (hasFfmpeg ? it : it.skip)('can be read as a stream, with the same sound', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'm4a-'));
    const f = path.join(dir, 'a.m4a');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:a', 'aac', f]);
    const raw = fs.readFileSync(f);
    const fixed = mp4Faststart(raw);
    expect(raw.indexOf('moov')).toBeGreaterThan(raw.indexOf('mdat'));
    expect(fixed.indexOf('moov')).toBeLessThan(fixed.indexOf('mdat'));
    const pcm = (input: string[], stdin?: Buffer) => execFileSync('ffmpeg', ['-v', 'error', ...input, '-f', 's16le', '-'], { input: stdin });
    expect(pcm(['-i', 'pipe:0'], fixed).equals(pcm(['-i', f]))).toBe(true);
    fs.rmSync(dir, { recursive: true });
  });

  it('leaves anything else alone', () => {
    expect(mp4Faststart(clip)).toBe(clip);
  });
});
