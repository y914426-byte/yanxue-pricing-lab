import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolveTsTarget(specifier, parentURL) {
  if (specifier.startsWith('@/')) {
    return pathToFileURL(path.join(rootDir, specifier.slice(2) + '.ts')).href;
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && parentURL?.endsWith('.ts')) {
    const base = path.dirname(fileURLToPath(parentURL));
    const candidates = [
      path.resolve(base, specifier + '.ts'),
      path.resolve(base, specifier, 'route.ts'),
      path.resolve(base, specifier, 'index.ts'),
    ];
    for (const candidate of candidates) {
      try {
        readFileSync(candidate);
        return pathToFileURL(candidate).href;
      } catch {
        // continue
      }
    }
  }
  return null;
}

const mockEnv = {
  GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
  OPENAI_API_KEY: 'test-openai-key',
  OPENAI_API_BASE: 'https://api.openai.com/v1',
};

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers' || specifier === '@/db') {
      return {
        shortCircuit: true,
        url: `virtual:${specifier}`,
      };
    }
    const mapped = resolveTsTarget(specifier, context.parentURL);
    if (mapped) {
      return { shortCircuit: true, url: mapped };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === 'virtual:cloudflare:workers') {
      return {
        shortCircuit: true,
        format: 'module',
        source: 'export const env = globalThis.__TEST_ENV__;',
      };
    }
    if (url === 'virtual:@/db') {
      return {
        shortCircuit: true,
        format: 'module',
        source: 'export function getDb() { return globalThis.__TEST_DB__; }',
      };
    }
    return next(url, context);
  },
});

const sqlite = new DatabaseSync(':memory:');
for (const file of readdirSync(path.join(rootDir, 'drizzle')).filter((f) => f.endsWith('.sql')).sort()) {
  sqlite.exec(readFileSync(path.join(rootDir, 'drizzle', file), 'utf8'));
}

function createStatement(sql, boundArgs = []) {
  const s = sqlite.prepare(sql);
  return {
    bind(...args) {
      return createStatement(sql, args);
    },
    async run() {
      return s.run(...boundArgs);
    },
    async first() {
      return s.get(...boundArgs) ?? null;
    },
    async all() {
      return { results: s.all(...boundArgs) };
    },
  };
}

globalThis.__TEST_DB__ = {
  prepare(sql) {
    return createStatement(sql);
  },
};
globalThis.__TEST_ENV__ = mockEnv;

const {
  AudioTranscribeError,
  DEFAULT_WORKERS_AI_TRANSCRIBE_MODEL,
  MAX_AUDIO_UPLOAD_BYTES,
  transcribeAudioWithOpenAI,
  transcribeAudioWithWorkersAI,
  validateAudioFile,
} = await import('../lib/audio-transcribe.ts');
const { hashToken, randomToken } = await import('../lib/google-auth.ts');
const transcribeRoute = await import('../app/api/ai-planner/transcribe/route.ts');

// 1. validateAudioFile 校验
assert.equal(validateAudioFile({ name: 'wechat.mp3', type: 'audio/mpeg', size: 2048 }).extension, '.mp3');
assert.equal(validateAudioFile({ name: 'voice.webm', type: 'audio/webm;codecs=opus', size: 1024 }).extension, '.webm');
assert.throws(
  () => validateAudioFile({ name: 'empty.mp3', type: 'audio/mpeg', size: 0 }),
  (err) => err instanceof AudioTranscribeError && err.kind === 'validation'
);
assert.throws(
  () => validateAudioFile({ name: 'huge.mp3', type: 'audio/mpeg', size: MAX_AUDIO_UPLOAD_BYTES + 1 }),
  (err) => err instanceof AudioTranscribeError && err.kind === 'validation'
);
assert.throws(
  () => validateAudioFile({ name: 'doc.pdf', type: 'application/pdf', size: 2048 }),
  (err) => err instanceof AudioTranscribeError && err.kind === 'validation'
);

// 2. transcribeAudioWithOpenAI JSON 与纯文本解析及 DeepSeek 提示
{
  let calledUrl = '';
  let capturedFormData = null;
  const mockFetch = async (url, init) => {
    calledUrl = String(url);
    capturedFormData = init.body;
    return new Response(JSON.stringify({ text: '  周六小学三年级60人亲子研学半天3.5小时不要游戏对抗  ' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const res = await transcribeAudioWithOpenAI({
    file: new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' }),
    fileName: 'client-msg.mp3',
    apiKey: 'sk-test',
    baseUrl: 'https://api.openai.com/v1/',
    signal: new AbortController().signal,
    fetchImpl: mockFetch,
  });
  assert.equal(calledUrl, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(res.text, '周六小学三年级60人亲子研学半天3.5小时不要游戏对抗');
  assert.equal(capturedFormData.get('model'), 'whisper-1');
  assert.equal(capturedFormData.get('language'), 'zh');
}

{
  const plainFetch = async () => new Response('明天上午50位幼儿园小朋友体验农耕3小时', { status: 200 });
  const res = await transcribeAudioWithOpenAI({
    file: new Blob([new Uint8Array([4, 5, 6])], { type: 'audio/wav' }),
    fileName: 'sample.wav',
    apiKey: 'sk-test',
    baseUrl: 'https://api.openai.com/v1',
    signal: new AbortController().signal,
    fetchImpl: plainFetch,
  });
  assert.equal(res.text, '明天上午50位幼儿园小朋友体验农耕3小时');
}

await assert.rejects(
  () =>
    transcribeAudioWithOpenAI({
      file: new Blob([new Uint8Array([1, 2])], { type: 'audio/mp3' }),
      fileName: 'a.mp3',
      apiKey: 'sk-test',
      baseUrl: 'https://api.deepseek.com/v1',
      signal: new AbortController().signal,
    }),
  (err) => err instanceof AudioTranscribeError && err.kind === 'unsupported'
);

// 3. POST /api/ai-planner/transcribe 鉴权与端到端联调
const ORIGIN = 'https://pricing.test';

async function createSessionCookie(userId, displayName, email) {
  const token = randomToken();
  const tokenHash = await hashToken(token);
  sqlite
    .prepare(
      'INSERT INTO google_sessions (token_hash, owner_id, display_name, email, expires_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(tokenHash, userId, displayName, email, Date.now() + 3600_000);
  return `__Host-pricing-session=${token}`;
}

{
  const fd = new FormData();
  fd.append('audio', new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mp3' }), 'test.mp3');
  const crossOriginRes = await transcribeRoute.POST(
    new Request(`${ORIGIN}/api/ai-planner/transcribe`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
      body: fd,
    })
  );
  assert.equal(crossOriginRes.status, 403);

  const unauthRes = await transcribeRoute.POST(
    new Request(`${ORIGIN}/api/ai-planner/transcribe`, {
      method: 'POST',
      headers: { Origin: ORIGIN },
      body: fd,
    })
  );
  assert.equal(unauthRes.status, 401);
}

{
  const cookie = await createSessionCookie('google:voice-user', '语音测试员', 'voice@example.test');
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(String(url), 'https://api.openai.com/v1/audio/transcriptions');
    return new Response(
      JSON.stringify({ text: '下周三上午小学四年级80人来参加3.5小时农耕亲子研学，不要竞技对抗游戏' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const fd = new FormData();
    fd.append('audio', new Blob([new Uint8Array([10, 20, 30, 40])], { type: 'audio/mpeg' }), 'wechat-voice.mp3');
    const okRes = await transcribeRoute.POST(
      new Request(`${ORIGIN}/api/ai-planner/transcribe`, {
        method: 'POST',
        headers: { Origin: ORIGIN, Cookie: cookie },
        body: fd,
      })
    );
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.equal(body.ok, true);
    assert.ok(body.text.includes('小学四年级'));
    assert.equal(body.extracted.peopleCount, 80);
    assert.equal(body.extracted.durationHours, 3.5);
    assert.equal(body.provider, 'openai-compatible');
  } finally {
    globalThis.fetch = origFetch;
  }
}

// 4. transcribeAudioWithWorkersAI 与模型自动降级
{
  let capturedModel = '';
  let capturedInput = null;
  const mockAi = {
    async run(model, input) {
      capturedModel = model;
      capturedInput = input;
      return { text: '  周六小学五年级90人全天研学6小时不要游戏对抗  ' };
    },
  };
  const bytes = new Uint8Array([72, 101, 108, 108, 111]);
  const res = await transcribeAudioWithWorkersAI({
    file: new Blob([bytes], { type: 'audio/webm' }),
    ai: mockAi,
  });
  assert.equal(capturedModel, DEFAULT_WORKERS_AI_TRANSCRIBE_MODEL);
  assert.equal(capturedInput.audio, Buffer.from(bytes).toString('base64'));
  assert.equal(capturedInput.task, 'transcribe');
  assert.equal(capturedInput.language, 'zh');
  assert.ok(typeof capturedInput.initial_prompt === 'string' && capturedInput.initial_prompt.length > 0);
  assert.equal(res.text, '周六小学五年级90人全天研学6小时不要游戏对抗');
  assert.equal(res.model, DEFAULT_WORKERS_AI_TRANSCRIBE_MODEL);
}

{
  const calledModels = [];
  const fallbackAi = {
    async run(model, input) {
      calledModels.push({ model, audioIsArray: Array.isArray(input.audio) });
      if (model === '@cf/openai/whisper-large-v3-turbo') {
        throw new Error('model temporarily unavailable');
      }
      return { text: '下周二100位幼儿园小朋友半天研学' };
    },
  };
  const res = await transcribeAudioWithWorkersAI({
    file: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' }),
    ai: fallbackAi,
  });
  assert.equal(calledModels.length, 2);
  assert.deepEqual(calledModels[0], { model: '@cf/openai/whisper-large-v3-turbo', audioIsArray: false });
  assert.deepEqual(calledModels[1], { model: '@cf/openai/whisper', audioIsArray: true });
  assert.equal(res.model, '@cf/openai/whisper');
  assert.equal(res.text, '下周二100位幼儿园小朋友半天研学');
}

// 5. DeepSeek 默认端点下自动走 Cloudflare Workers AI，显式外部转写端点优先级更高
{
  const cookie = await createSessionCookie('google:workers-ai-user', 'WorkersAI测试员', 'wai@example.test');
  const prevEnv = { ...globalThis.__TEST_ENV__ };
  try {
    Object.assign(globalThis.__TEST_ENV__, {
      OPENAI_API_KEY: 'sk-deepseek-test',
      OPENAI_API_BASE: 'https://api.deepseek.com/v1',
      AI: {
        async run() {
          return { text: '本周五小学三年级120人亲子室内研学3.5小时不要对抗游戏' };
        },
      },
    });
    const fd = new FormData();
    fd.append('audio', new Blob([new Uint8Array([5, 6, 7, 8])], { type: 'audio/webm' }), 'voice-record-1.webm');
    const res = await transcribeRoute.POST(
      new Request(`${ORIGIN}/api/ai-planner/transcribe`, {
        method: 'POST',
        headers: { Origin: ORIGIN, Cookie: cookie },
        body: fd,
      })
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.provider, 'workers-ai');
    assert.equal(body.model, '@cf/openai/whisper-large-v3-turbo');
    assert.equal(body.extracted.peopleCount, 120);
    assert.equal(body.extracted.durationHours, 3.5);
  } finally {
    for (const key of Object.keys(globalThis.__TEST_ENV__)) {
      delete globalThis.__TEST_ENV__[key];
    }
    Object.assign(globalThis.__TEST_ENV__, prevEnv);
  }
}

{
  const cookie = await createSessionCookie('google:priority-user', '优先级测试员', 'prio@example.test');
  const prevEnv = { ...globalThis.__TEST_ENV__ };
  const origFetch = globalThis.fetch;
  let aiCalled = false;
  globalThis.fetch = async (url) => {
    assert.equal(String(url), 'https://audio.custom.example/v1/audio/transcriptions');
    return new Response(
      JSON.stringify({ text: '明天下午小学二年级50人3小时手作研学' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };
  try {
    Object.assign(globalThis.__TEST_ENV__, {
      OPENAI_API_KEY: 'sk-deepseek-test',
      OPENAI_API_BASE: 'https://api.deepseek.com/v1',
      AUDIO_TRANSCRIBE_API_KEY: 'sk-audio-explicit',
      AUDIO_TRANSCRIBE_API_BASE: 'https://audio.custom.example/v1',
      AI: {
        async run() {
          aiCalled = true;
          return { text: 'should not be called' };
        },
      },
    });
    const fd = new FormData();
    fd.append('audio', new Blob([new Uint8Array([9, 10, 11])], { type: 'audio/mp3' }), 'explicit.mp3');
    const res = await transcribeRoute.POST(
      new Request(`${ORIGIN}/api/ai-planner/transcribe`, {
        method: 'POST',
        headers: { Origin: ORIGIN, Cookie: cookie },
        body: fd,
      })
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.provider, 'openai-compatible');
    assert.equal(aiCalled, false);
  } finally {
    for (const key of Object.keys(globalThis.__TEST_ENV__)) {
      delete globalThis.__TEST_ENV__[key];
    }
    Object.assign(globalThis.__TEST_ENV__, prevEnv);
    globalThis.fetch = origFetch;
  }
}

console.log('✅ audio-transcribe tests passed (validation, Whisper API, Workers AI fallback, auth 401/403, demand field extraction)');
