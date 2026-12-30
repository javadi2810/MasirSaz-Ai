import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProviderCandidates,
  buildQueuedModelsForCandidate,
  clearCandidateCooldown,
  computeModelRetryBudget,
  extractSdkErrorDetails,
  formatProviderError,
  isFreeDiscoveredModel,
  markCandidateCooldown,
  normalizeCustomBaseUrl,
  orderCandidatesByHealth,
  parseJsonFromAI,
  pruneWorkingModels,
  rankDiscoveredModels,
  resetAllCandidateCooldowns,
} from './aiService';
import { stripReviewForMonetizationContext } from '../api';
import { normalizeAISettings } from '../aiKeyConfig';

function makeGeminiSdkError(statusCode: number, bodyObj: unknown) {
  const err = new Error('400 API error occurred: {"httpMeta":{"response":{},"request":{}}}') as Error & {
    statusCode: number;
    body: string;
  };
  err.statusCode = statusCode;
  err.body = JSON.stringify(bodyObj);
  return err;
}

test('extractSdkErrorDetails parses array-wrapped @google/genai error body', () => {
  const err = makeGeminiSdkError(400, [
    {
      error: {
        code: 400,
        message: 'User location is not supported for the API use.',
        status: 'FAILED_PRECONDITION',
      },
    },
  ]);

  const details = extractSdkErrorDetails(err);
  assert.equal(details.statusCode, 400);
  assert.equal(details.statusText, 'FAILED_PRECONDITION');
  assert.equal(details.message, 'User location is not supported for the API use.');
});

test('formatProviderError reports location block instead of blaming API key', () => {
  const err = makeGeminiSdkError(400, [
    {
      error: {
        code: 400,
        message: 'User location is not supported for the API use.',
        status: 'FAILED_PRECONDITION',
      },
    },
  ]);

  const formatted = formatProviderError('gemini', 'gemini-3.5-flash-lite', err);
  assert.match(formatted.message, /موقعیت جغرافیایی/);
  assert.match(formatted.message, /User location is not supported/);
  assert.doesNotMatch(formatted.message, /منقضی/);
});

test('formatProviderError reports API_KEY_INVALID clearly', () => {
  const err = makeGeminiSdkError(400, [
    {
      error: {
        code: 400,
        message: 'API key not valid. Please pass a valid API key.',
        status: 'INVALID_ARGUMENT',
        details: [{ reason: 'API_KEY_INVALID' }],
      },
    },
  ]);

  const formatted = formatProviderError('gemini', 'gemini-3.5-flash-lite', err);
  assert.match(formatted.message, /توسط سرویس رد شد/);
  assert.match(formatted.message, /۱ دقیقه/);
});

test('formatProviderError reports key restrictions (403) distinctly from invalid key', () => {
  const err = makeGeminiSdkError(403, {
    error: {
      code: 403,
      message: 'Requests from referer <empty> are blocked.',
      status: 'PERMISSION_DENIED',
      details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }],
    },
  });

  const formatted = formatProviderError('gemini', 'gemini-3.5-flash-lite', err);
  assert.match(formatted.message, /محدودیت‌های دسترسی/);
  assert.match(formatted.message, /Generative Language API/);
});

test('formatProviderError reports billing/credit errors distinctly', () => {
  const err = new Error('429 You exceeded your current quota, please check your plan and billing details.');
  const formatted = formatProviderError('openai', 'gpt-4o-mini', err);
  assert.match(formatted.message, /اعتبار\/Billing/);
});

test('formatProviderError reports Free Tier zero-quota on image models accurately', () => {
  const err = new Error(
    '429 Rate limit exceeded for model gemini-3.1-flash-lite-image (limit: 0 requests per day on Free Tier). Please upgrade your tier.'
  );
  const formatted = formatProviderError('gemini', 'gemini-3.1-flash-lite-image', err);
  assert.match(formatted.message, /پلن رایگان/);
  assert.match(formatted.message, /Billing/);
  assert.doesNotMatch(formatted.message, /gemini-3\.5-flash-lite/);
});

test('formatProviderError surfaces unknown HTTP 400 message instead of lying about key', () => {
  const err = makeGeminiSdkError(400, [
    {
      error: {
        code: 400,
        message: 'Unsupported parameter store in request',
        status: 'INVALID_ARGUMENT',
      },
    },
  ]);

  const formatted = formatProviderError('gemini', 'gemini-3.5-flash-lite', err);
  assert.match(formatted.message, /Unsupported parameter store in request/);
  assert.doesNotMatch(formatted.message, /توسط سرویس رد شد/);
});

test('formatProviderError identifies HTML 403 edge/IP blocks instead of blaming key permissions', () => {
  const err = new Error(
    '403 Unexpected Status or Content-Type: Status 403 Content-Type "text/html; charset=UTF-8" Body: <!DOCTYPE html> <html lang=en> <meta charset=utf-8>'
  ) as Error & { statusCode: number };
  err.statusCode = 403;

  const formatted = formatProviderError('gemini', 'gemini-3.5-flash-lite', err);
  assert.match(formatted.message, /HTML 403/);
  assert.match(formatted.message, /لوکال‌هاست/);
  assert.match(formatted.message, /VPN/);
  assert.doesNotMatch(formatted.message, /Generative Language API/);
});

test('formatProviderError reports Vercel AI Gateway credit-card 403 accurately without Google hints', () => {
  const err = new Error(
    '403 To use free AI Gateway credit, add a credit card in the Vercel dashboard at https://vercel.com/javadi2810/~/ai-gateway?modal=add-credit-card.'
  ) as Error & { statusCode: number };
  err.statusCode = 403;

  const formatted = formatProviderError('custom', 'openai/gpt-oss-120b', err);
  assert.match(formatted.message, /Vercel/);
  assert.match(formatted.message, /Credit Card|کارت بانکی/);
  assert.doesNotMatch(formatted.message, /Generative Language API/);
  assert.doesNotMatch(formatted.message, /Google AI Studio/);
});

test('formatProviderError omits Google AI Studio hint for non-Gemini generic 403 errors', () => {
  const err = new Error('403 Forbidden by gateway policy') as Error & { statusCode: number };
  err.statusCode = 403;

  const formatted = formatProviderError('custom', 'some-model', err);
  assert.match(formatted.message, /محدودیت‌های دسترسی/);
  assert.doesNotMatch(formatted.message, /Generative Language API/);
  assert.doesNotMatch(formatted.message, /Google AI Studio/);
});

test('parseJsonFromAI handles BOM, fenced blocks, prose wrapping, and trailing commas', () => {
  const bomAndFence = '\uFEFFتوضیح اولیه:\n```json\n{"score": 4, "items": ["a", "b",],}\n```\nپایان.';
  const parsed = parseJsonFromAI<{ score: number; items: string[] }>(bomAndFence);
  assert.equal(parsed.score, 4);
  assert.deepEqual(parsed.items, ['a', 'b']);

  const proseWrapped = 'نتیجه تحلیل: {"verdict":"high","summary":"عالی",} موفق باشید.';
  const parsed2 = parseJsonFromAI<{ verdict: string; summary: string }>(proseWrapped);
  assert.equal(parsed2.verdict, 'high');
  assert.equal(parsed2.summary, 'عالی');
});

test('parseJsonFromAI throws clear Persian error on truncated or invalid output', () => {
  assert.throws(
    () => parseJsonFromAI('{"verdict": "high", "summary": "ناقص قطع شده'),
    /ساختار JSON معتبری نداشت یا ناقص قطع شد/
  );
});

test('stripReviewForMonetizationContext drops chat histories, attachments, and duplicate monetization', () => {
  const cleaned = stripReviewForMonetizationContext({
    critique: {
      overview: 'خلاصه',
      strengths: ['قوت'],
      weaknesses: ['ضعف'],
      architectureNotes: 'معماری',
      nextPriority: 'اولویت',
      reviewedAt: '2026-01-01',
    },
    issues: [
      {
        id: 'iss_1',
        title: 'نبود درگاه',
        severity: 'high',
        category: 'درآمدزایی',
        whyProblem: 'کاربر نمی‌تواند بپردازد',
        solution: 'اتصال درگاه',
        targetFiles: ['src/app/page.tsx'],
        prompt: 'پرامپت طولانی',
        commitMessage: 'feat: payment',
        status: 'open',
        chatHistory: [
          {
            id: 'm1',
            role: 'user',
            content: 'بزرگ',
            createdAt: '2026-01-01',
            attachments: [
              { id: 'a1', name: 'img.png', mimeType: 'image/png', kind: 'image', size: 1000, data: 'BASE64DATA' },
            ],
          },
        ],
      },
    ],
    monetization: {
      isMonetizable: true,
      verdict: 'high',
      verdictLabel: 'عالی',
      score: 4,
      summary: 'قدیمی',
      targetCustomers: [],
      revenueModels: [],
      blockers: [],
      actionPlan: [],
      practicalIdeas: [],
      analyzedAt: '2026-01-01',
      referencedFiles: [],
    },
    chatHistory: [{ id: 'c1', role: 'user', content: 'سوال', createdAt: '2026-01-01' }],
    monetizationChatHistory: [{ id: 'mc1', role: 'user', content: 'سوال ۲', createdAt: '2026-01-01' }],
  });

  assert.ok(cleaned);
  assert.equal(cleaned.critique?.overview, 'خلاصه');
  assert.equal(cleaned.issues.length, 1);
  assert.equal('chatHistory' in cleaned, false);
  assert.equal('monetizationChatHistory' in cleaned, false);
  assert.equal('monetization' in cleaned, false);
  assert.equal('chatHistory' in cleaned.issues[0], false);
  assert.equal('prompt' in cleaned.issues[0], false);
});

test('normalizeCustomBaseUrl appends required API path suffixes for known providers', () => {
  assert.equal(normalizeCustomBaseUrl('https://api.groq.com'), 'https://api.groq.com/openai/v1');
  assert.equal(normalizeCustomBaseUrl('https://api.groq.com/openai/'), 'https://api.groq.com/openai/v1');
  assert.equal(normalizeCustomBaseUrl('https://openrouter.ai'), 'https://openrouter.ai/api/v1');
  assert.equal(normalizeCustomBaseUrl('https://openrouter.ai/api'), 'https://openrouter.ai/api/v1');
  assert.equal(normalizeCustomBaseUrl('https://api.deepseek.com'), 'https://api.deepseek.com/v1');
  assert.equal(normalizeCustomBaseUrl('https://ai-gateway.vercel.sh'), 'https://ai-gateway.vercel.sh/v1');
  assert.equal(normalizeCustomBaseUrl('https://api.cerebras.ai'), 'https://api.cerebras.ai/v1');
  assert.equal(normalizeCustomBaseUrl('https://api.sambanova.ai'), 'https://api.sambanova.ai/v1');
  assert.equal(normalizeCustomBaseUrl('https://cloud.sambanova.ai/apis'), 'https://api.sambanova.ai/v1');
  assert.equal(normalizeCustomBaseUrl('https://cloud.sambanova.ai/apis?tab=keys'), 'https://api.sambanova.ai/v1');
  assert.equal(normalizeCustomBaseUrl('https://freemodel.in'), 'https://freemodel.in/v1');
  assert.equal(normalizeCustomBaseUrl('https://freemodel.in/dashboard/api-keys'), 'https://freemodel.in/v1');
  assert.equal(normalizeCustomBaseUrl('https://www.freemodel.in/dashboard/api-keys?x=1'), 'https://freemodel.in/v1');
  assert.equal(normalizeCustomBaseUrl('https://api.openai.com'), 'https://api.openai.com/v1');
  assert.equal(
    normalizeCustomBaseUrl('https://api.groq.com/openai/v1/chat/completions'),
    'https://api.groq.com/openai/v1/chat/completions'
  );
  assert.equal(normalizeCustomBaseUrl('https://tokenharbor.ai/docs'), 'https://tokenharbor.ai/v1');
  assert.equal(normalizeCustomBaseUrl('https://numes.ai'), 'https://api.numes.ai/api/v1');
  assert.equal(normalizeCustomBaseUrl('https://coarena.ai/docs'), 'https://coarena.ai/api/v1');
  assert.equal(normalizeCustomBaseUrl('https://inference.dahl.global'), 'https://inference.dahl.global/v1');
  assert.equal(normalizeCustomBaseUrl('https://xingchiapi.com'), 'https://api.xingchiapi.com/v1');
  assert.equal(normalizeCustomBaseUrl('https://opencode.ai'), 'https://opencode.ai/zen/v1');
  assert.equal(normalizeCustomBaseUrl('https://api.siliconflow.cn'), 'https://api.siliconflow.cn/v1');
  assert.throws(() => normalizeCustomBaseUrl('https://quick.aws.com'), /AWS Quick/);
  assert.throws(() => normalizeCustomBaseUrl('http://api.groq.com/openai/v1'), /https:\/\//);
  assert.throws(() => normalizeCustomBaseUrl('https://localhost:3000/v1'), /لوکال/);
});

test('orderCandidatesByHealth skips cooled-down keys while preserving priority order', () => {
  resetAllCandidateCooldowns();
  const c1 = { label: 'Key 1', cfg: { provider: 'gemini' as const, apiKey: 'AIza_key_one_111111' } };
  const c2 = { label: 'Key 2', cfg: { provider: 'gemini' as const, apiKey: 'AIza_key_two_222222' } };
  const c3 = { label: 'Key 3', cfg: { provider: 'gemini' as const, apiKey: 'AIza_key_three_333333' } };

  assert.deepEqual(
    orderCandidatesByHealth([c1, c2, c3]).map((x) => x.label),
    ['Key 1', 'Key 2', 'Key 3']
  );

  // Mark Key 1 as rate-limited (429) — Key 2 and Key 3 move ahead in exact priority order
  markCandidateCooldown(c1.cfg, Object.assign(new Error('429 rate limit'), { statusCode: 429 }), 60_000);
  assert.deepEqual(
    orderCandidatesByHealth([c1, c2, c3]).map((x) => x.label),
    ['Key 2', 'Key 3', 'Key 1']
  );

  // When all keys are cooled down, preserve original priority order as last resort
  markCandidateCooldown(c2.cfg, new Error('timeout'), 60_000);
  markCandidateCooldown(c3.cfg, new Error('timeout'), 60_000);
  assert.deepEqual(
    orderCandidatesByHealth([c1, c2, c3]).map((x) => x.label),
    ['Key 1', 'Key 2', 'Key 3']
  );

  // Clearing Key 1 restores it immediately to #1
  clearCandidateCooldown(c1.cfg);
  assert.deepEqual(
    orderCandidatesByHealth([c1, c2, c3]).map((x) => x.label),
    ['Key 1', 'Key 2', 'Key 3']
  );
  resetAllCandidateCooldowns();
});

test('buildProviderCandidates strictly excludes image-only keys even across provider aliases', () => {
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const candidates = buildProviderCandidates({
      provider: 'openai',
      apiKey: 'AIza_secret_image_only_123456',
      taskProfile: 'chat',
      keyPool: [
        {
          id: 'text_1',
          label: 'Groq Text',
          provider: 'custom',
          apiKey: 'gsk_text_key_999999',
          baseUrl: 'https://api.groq.com/openai/v1',
          useForChat: true,
          useForCoding: true,
          useForImage: false,
        },
      ],
      imageKeyPool: [
        {
          id: 'img_1',
          label: 'Dedicated Image Key',
          provider: 'gemini',
          apiKey: 'AIza_secret_image_only_123456',
          useForSimple: false,
          useForCoding: false,
          useForReview: false,
          useForChat: false,
          useForRoadmap: false,
          useForImage: true,
        },
      ],
      hasExplicitImageKeys: true,
    });

    assert.deepEqual(
      candidates.map((c) => c.label),
      ['Groq Text']
    );

    const noTextCandidates = buildProviderCandidates({
      provider: 'gemini',
      apiKey: 'AIza_secret_image_only_123456',
      taskProfile: 'chat',
      keyPool: [],
      imageKeyPool: [
        {
          id: 'img_1',
          label: 'Dedicated Image Key',
          provider: 'gemini',
          apiKey: 'AIza_secret_image_only_123456',
          useForSimple: false,
          useForCoding: false,
          useForReview: false,
          useForChat: false,
          useForRoadmap: false,
          useForImage: true,
        },
      ],
      hasExplicitImageKeys: true,
    });

    assert.deepEqual(noTextCandidates, []);
  } finally {
    if (prevGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = prevGeminiKey;
    }
  }
});

test('isFreeDiscoveredModel detects zero pricing, OpenCode cost schema, flags, and free IDs', () => {
  assert.equal(isFreeDiscoveredModel({ id: 'openai/gpt-4o-mini' }), false);
  assert.equal(
    isFreeDiscoveredModel({ id: 'paid-model', pricing: { prompt: '0.0001', completion: '0.0002' } }),
    false
  );
  assert.equal(
    isFreeDiscoveredModel({ id: 'coarena/llama-free-tier', pricing: { prompt: '0', completion: '0' } }),
    true
  );
  assert.equal(
    isFreeDiscoveredModel({ id: 'alpha/model', pricing: { prompt: '0', completion: '0' } }),
    true
  );
  assert.equal(
    isFreeDiscoveredModel({
      id: 'mimo-v2.6-flash',
      cost: { text: { input: { price: 0 }, output: { price: 0 } } },
    }),
    true
  );
  assert.equal(isFreeDiscoveredModel({ id: 'mimo-v2.6-flash-free' }), true);
  assert.equal(isFreeDiscoveredModel({ id: 'deepseek/r1:free' }), true);
  assert.equal(isFreeDiscoveredModel({ id: 'openrouter/free' }), true);
  assert.equal(isFreeDiscoveredModel({ id: 'custom-chat', is_free: true }), true);
  assert.equal(isFreeDiscoveredModel({ id: 'custom-chat', tier: 'free' }), true);
});

test('rankDiscoveredModels prioritizes free models ahead of paid flash/mini models and drops non-chat models', () => {
  const ranked = rankDiscoveredModels([
    { id: 'text-embedding-3-small', pricing: { prompt: '0', completion: '0' } },
    { id: 'whisper-1' },
    { id: 'gpt-4o-mini', pricing: { prompt: '0.00015', completion: '0.0006' } },
    { id: 'gemini-3.5-flash', pricing: { prompt: '0.0001', completion: '0.0004' } },
    { id: 'mistral/mistral-7b-instruct:free' },
    {
      id: 'mimo-v2.6-flash-free',
      cost: { text: { input: { price: 0 }, output: { price: 0 } } },
    },
    { id: 'coarena/zero-cost-chat', pricing: { prompt: '0', completion: '0' } },
    { id: 'deepseek/deepseek-v4:free' },
  ]);

  assert.equal(ranked.includes('text-embedding-3-small'), false);
  assert.equal(ranked.includes('whisper-1'), false);

  const freeSlice = ranked.slice(0, 4);
  assert.equal(freeSlice[0], 'mimo-v2.6-flash-free');
  assert.equal(freeSlice.includes('deepseek/deepseek-v4:free'), true);
  assert.equal(freeSlice.includes('mistral/mistral-7b-instruct:free'), true);
  assert.equal(freeSlice.includes('coarena/zero-cost-chat'), true);

  // Paid flash/mini models must only come after all free models
  assert.equal(ranked.indexOf('gemini-3.5-flash'), 4);
  assert.equal(ranked.indexOf('gpt-4o-mini'), 5);
});

test('rankDiscoveredModels preserves all 94+ models when maxCount is high (OpenCode parity)', () => {
  const catalog = Array.from({ length: 94 }, (_, i) => ({
    id: i < 4 ? `vendor/free-model-${i + 1}:free` : `vendor/paid-model-${i + 1}`,
    pricing: i < 4 ? { prompt: '0', completion: '0' } : { prompt: '0.001', completion: '0.002' },
  }));

  const ranked = rankDiscoveredModels(catalog, 500);
  assert.equal(ranked.length, 94);
  for (let i = 0; i < 4; i += 1) {
    assert.equal(ranked[i].endsWith(':free'), true);
  }
});

test('normalizeAISettings preserves discoveredModels, freeModels, totalModelsCount, and modelsSyncedAt', () => {
  const normalized = normalizeAISettings({
    provider: 'server_gemini',
    keyPool: [
      {
        id: 'k1',
        label: 'Token Harbor',
        provider: 'custom',
        apiKey: 'thk_live_1234567890abcdef',
        baseUrl: 'https://tokenharbor.ai/v1',
        model: 'vendor/free-model-1:free',
        enabled: true,
        discoveredModels: ['vendor/free-model-1:free', 'qwen4-35b-a3b', 'minimax-m4', 'step-5'],
        freeModels: ['vendor/free-model-1:free'],
        totalModelsCount: 94,
        modelsSyncedAt: '2026-12-27T16:30:00.000Z',
      },
    ],
  });

  const entry = normalized.keyPool?.[0];
  assert.ok(entry);
  assert.equal(entry.totalModelsCount, 94);
  assert.equal(entry.discoveredModels?.length, 4);
  assert.deepEqual(entry.freeModels, ['vendor/free-model-1:free']);
  assert.equal(entry.modelsSyncedAt, '2026-12-27T16:30:00.000Z');
});

test('pruneWorkingModels keeps working and 429 models while removing 402/404 models on any custom HTTPS site', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    assert.ok(url.startsWith('https://coarena.ai/api/v1/chat/completions'), url);
    const body = JSON.parse(String(init?.body || '{}')) as { model?: string };
    if (body.model === 'model-ok') {
      return new Response(JSON.stringify({ choices: [{ message: { content: 'hi' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (body.model === 'model-429') {
      return new Response(JSON.stringify({ error: { message: 'rate limited' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (body.model === 'model-402') {
      return new Response(JSON.stringify({ error: { message: 'payment required' } }), {
        status: 402,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: { message: 'not found' } }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const res = await pruneWorkingModels(
      {
        provider: 'custom',
        apiKey: 'sk-test-universal-123456',
        baseUrl: 'https://coarena.ai/api/v1',
      },
      ['model-ok', 'model-429', 'model-402', 'model-404']
    );
    assert.equal(res.testedCount, 4);
    assert.equal(res.allFailed, false);
    assert.deepEqual(res.workingModels, ['model-ok']);
    assert.deepEqual(res.rateLimitedModels, ['model-429']);
    assert.deepEqual(
      res.removedModels.map((m) => [m.id, m.statusCode]),
      [
        ['model-402', 402],
        ['model-404', 404],
      ]
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('pruneWorkingModels aborts early on 401 across the first wave and flags allFailed cleanly when all 402/404', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response(JSON.stringify({ error: { message: 'invalid api key' } }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const manyModels = Array.from({ length: 18 }, (_, i) => `m-${i}`);
    await assert.rejects(
      () =>
        pruneWorkingModels(
          { provider: 'openai', apiKey: 'sk-bad-123456' },
          manyModels
        ),
      /401/
    );
    assert.equal(calls, 6);

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: { message: 'No active plan' } }), {
        status: 402,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const allFailRes = await pruneWorkingModels(
      { provider: 'custom', apiKey: 'sk-unfunded', baseUrl: 'https://coarena.ai/api/v1' },
      ['paid-1', 'paid-2']
    );
    assert.equal(allFailRes.allFailed, true);
    assert.equal(allFailRes.workingModels.length, 0);
    assert.equal(allFailRes.removedModels.length, 2);
    assert.match(allFailRes.primaryError || '', /402/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('buildQueuedModelsForCandidate orders active model, free models, then full 100+ catalog deduplicated', () => {
  const fullCatalog = Array.from({ length: 110 }, (_, i) => `vendor/model-${i + 1}`);
  const queue = buildQueuedModelsForCandidate({
    baseUrl: 'https://coarena.ai/api/v1',
    primaryModel: 'vendor/model-50',
    freeModels: ['vendor/free-a:free', 'vendor/free-b:free', 'vendor/model-50'],
    discoveredModels: [...fullCatalog, 'vendor/free-a:free'],
    liveDiscovered: ['vendor/live-extra', 'vendor/model-1'],
  });

  // Active model first, then free models, then full discovered catalog, then live extra
  assert.equal(queue[0], 'vendor/model-50');
  assert.equal(queue[1], 'vendor/free-a:free');
  assert.equal(queue[2], 'vendor/free-b:free');
  assert.equal(queue.length, 113);
  assert.equal(new Set(queue).size, queue.length);
  assert.equal(queue[queue.length - 1], 'vendor/live-extra');
});

test('buildQueuedModelsForCandidate auto-upgrades retired Groq/OpenRouter defaults and preserves free queue', () => {
  const groqQueue = buildQueuedModelsForCandidate({
    baseUrl: 'https://api.groq.com/openai/v1',
    primaryModel: 'llama-3.3-70b-versatile',
    freeModels: ['custom/free-groq'],
  });
  assert.equal(groqQueue[0], 'openai/gpt-oss-120b');
  assert.equal(groqQueue.includes('llama-3.3-70b-versatile'), false);
  assert.equal(groqQueue.includes('custom/free-groq'), true);

  const orQueue = buildQueuedModelsForCandidate({
    baseUrl: 'https://openrouter.ai/api/v1',
    primaryModel: 'google/gemini-2.0-flash-exp:free',
    freeModels: ['deepseek/r1:free'],
  });
  assert.equal(orQueue[0], 'openrouter/free');
  assert.equal(orQueue[1], 'deepseek/r1:free');
});

test('computeModelRetryBudget keeps single-model timeout and bounds large model queues', () => {
  assert.deepEqual(computeModelRetryBudget(1, 60_000), {
    maxModelHops: 1,
    perModelTimeoutMs: 60_000,
    keyBudgetMs: 60_000,
  });

  assert.deepEqual(computeModelRetryBudget(94, 60_000), {
    maxModelHops: 6,
    perModelTimeoutMs: 18_000,
    keyBudgetMs: 35_000,
  });

  assert.deepEqual(computeModelRetryBudget(10, 12_000), {
    maxModelHops: 6,
    perModelTimeoutMs: 12_000,
    keyBudgetMs: 12_000,
  });
});


