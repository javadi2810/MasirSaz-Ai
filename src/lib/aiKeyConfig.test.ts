import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGuidePreset,
  detectKeyMismatch,
  getPoolEntriesForProfile,
  hasSavedKeyForCard,
  hasSavedKeyForProvider,
  isActiveKeyImageOnly,
  maskApiKey,
  normalizeAISettings,
  resolveEffectiveMultiMode,
  sanitizeApiKey,
  switchProviderSettings,
  switchToSettingsCard,
  updateActiveProviderFields,
  validateHeaderSafeToken,
} from './aiKeyConfig';

test('sanitizeApiKey trims whitespace, quotes, newlines, zero-width chars, Bearer and env prefixes', () => {
  assert.equal(sanitizeApiKey('  "AIzaSyTest123\u200c\n"  '), 'AIzaSyTest123');
  assert.equal(sanitizeApiKey(" 'sk-proj-abc' "), 'sk-proj-abc');
  assert.equal(sanitizeApiKey('\ufeffgsk_xyz\r\n'), 'gsk_xyz');
  assert.equal(sanitizeApiKey('Bearer sk-or-v1-abc123'), 'sk-or-v1-abc123');
  assert.equal(sanitizeApiKey('Authorization: Bearer sk-proj-999'), 'sk-proj-999');
  assert.equal(sanitizeApiKey('GEMINI_API_KEY="AIzaSyEnvKey123"'), 'AIzaSyEnvKey123');
});

test('validateHeaderSafeToken catches spaces and non-ASCII characters', () => {
  assert.equal(validateHeaderSafeToken('AIzaSyValidKey123', 'کلید API'), null);
  assert.ok(validateHeaderSafeToken('AIza کلید', 'کلید API'));
  assert.ok(validateHeaderSafeToken('AIzaSyKey with space', 'کلید API'));
});

test('detectKeyMismatch identifies cross-provider keys and suggests the right provider', () => {
  const openRouterInGemini = detectKeyMismatch('gemini', 'sk-or-v1-12345');
  assert.equal(openRouterInGemini?.suggestedProvider, 'custom');
  assert.equal(openRouterInGemini?.suggestedBaseUrl, 'https://openrouter.ai/api/v1');

  const geminiInOpenAI = detectKeyMismatch('openai', 'AIzaSyTestKey');
  assert.equal(geminiInOpenAI?.suggestedProvider, 'gemini');

  const claudeInOpenAI = detectKeyMismatch('openai', 'sk-ant-api03-xyz');
  assert.equal(claudeInOpenAI?.suggestedProvider, 'anthropic');

  const githubInGemini = detectKeyMismatch('gemini', 'ghp_123456');
  assert.ok(githubInGemini?.message.includes('گیت‌هاب'));

  assert.equal(detectKeyMismatch('gemini', 'AIzaSyCorrectKey'), null);
  assert.equal(detectKeyMismatch('anthropic', 'sk-ant-api03-correct'), null);
});

test('switchProviderSettings keeps separate API keys per provider without leaking', () => {
  let settings = normalizeAISettings({ provider: 'server_gemini' });

  // Switch to Gemini and save a Gemini key
  settings = switchProviderSettings(settings, 'gemini');
  settings = updateActiveProviderFields(settings, {
    apiKey: 'AIzaGeminiKey1',
    model: 'gemini-3.5-flash-lite',
  });
  assert.equal(hasSavedKeyForProvider(settings, 'gemini'), true);
  assert.equal(hasSavedKeyForProvider(settings, 'openai'), false);

  // Switch to OpenAI — Gemini key must NOT appear in OpenAI input
  settings = switchProviderSettings(settings, 'openai');
  assert.equal(settings.apiKey, '');
  assert.equal(settings.model, '');
  settings = updateActiveProviderFields(settings, {
    apiKey: 'sk-proj-OpenAIKey2',
    model: 'gpt-4o-mini',
  });

  // Switch to server_gemini — personal keys remain saved in providerConfigs
  settings = switchProviderSettings(settings, 'server_gemini');
  assert.equal(settings.apiKey, '');
  assert.equal(hasSavedKeyForProvider(settings, 'gemini'), true);
  assert.equal(hasSavedKeyForProvider(settings, 'openai'), true);

  // Switch back to Gemini — original Gemini key and model are restored
  settings = switchProviderSettings(settings, 'gemini');
  assert.equal(settings.apiKey, 'AIzaGeminiKey1');
  assert.equal(settings.model, 'gemini-3.5-flash-lite');

  // Switch back to OpenAI — original OpenAI key and model are restored
  settings = switchProviderSettings(settings, 'openai');
  assert.equal(settings.apiKey, 'sk-proj-OpenAIKey2');
  assert.equal(settings.model, 'gpt-4o-mini');
});

test('switchToSettingsCard preserves independent keys for OpenRouter, DeepSeek, Groq, and Gemini', () => {
  let settings = normalizeAISettings({ provider: 'server_gemini' });

  settings = switchToSettingsCard(settings, 'openrouter', {
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.0-flash-exp:free',
  });
  settings = updateActiveProviderFields(settings, { apiKey: 'sk-or-v1-key1' });

  settings = switchToSettingsCard(settings, 'deepseek', {
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  });
  assert.equal(settings.apiKey, '');
  settings = updateActiveProviderFields(settings, { apiKey: 'sk-deepseek-key2' });

  settings = switchToSettingsCard(settings, 'groq', {
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
  });
  assert.equal(settings.apiKey, '');
  settings = updateActiveProviderFields(settings, { apiKey: 'gsk_groq_key3' });

  settings = switchToSettingsCard(settings, 'gemini', {
    model: 'gemini-3.5-flash-lite',
  });
  settings = updateActiveProviderFields(settings, { apiKey: 'AIzaGeminiKey4' });

  assert.equal(hasSavedKeyForCard(settings, 'openrouter'), true);
  assert.equal(hasSavedKeyForCard(settings, 'deepseek'), true);
  assert.equal(hasSavedKeyForCard(settings, 'groq'), true);
  assert.equal(hasSavedKeyForCard(settings, 'gemini'), true);

  settings = switchToSettingsCard(settings, 'openrouter', {
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.0-flash-exp:free',
  });
  assert.equal(settings.apiKey, 'sk-or-v1-key1');
  assert.equal(settings.baseUrl, 'https://openrouter.ai/api/v1');

  settings = switchToSettingsCard(settings, 'deepseek', {
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  });
  assert.equal(settings.apiKey, 'sk-deepseek-key2');

  settings = switchToSettingsCard(settings, 'groq', {
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
  });
  assert.equal(settings.apiKey, 'gsk_groq_key3');
});

test('normalizeAISettings migrates legacy flat settings into providerConfigs', () => {
  const migrated = normalizeAISettings({
    provider: 'openai',
    apiKey: 'sk-legacy-123',
    model: 'gpt-4o',
    baseUrl: '',
    githubToken: 'ghp_abc',
  });
  assert.equal(migrated.provider, 'openai');
  assert.equal(migrated.apiKey, 'sk-legacy-123');
  assert.equal(migrated.providerConfigs?.openai?.apiKey, 'sk-legacy-123');
  assert.equal(migrated.githubToken, 'ghp_abc');
});

test('applyGuidePreset fills provider, baseUrl, and model while preserving existing slot key and isolating other slots', () => {
  let settings = normalizeAISettings({ provider: 'server_gemini' });
  settings = switchToSettingsCard(settings, 'openrouter', {
    baseUrl: 'https://openrouter.ai/api/v1',
  });
  settings = updateActiveProviderFields(settings, { apiKey: 'sk-or-v1-existing' });
  settings = switchToSettingsCard(settings, 'gemini');

  const appliedOpenRouter = applyGuidePreset(settings, {
    provider: 'custom',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.0-flash-exp:free',
  });
  assert.equal(appliedOpenRouter.provider, 'custom');
  assert.equal(appliedOpenRouter.baseUrl, 'https://openrouter.ai/api/v1');
  assert.equal(appliedOpenRouter.model, 'google/gemini-2.0-flash-exp:free');
  assert.equal(appliedOpenRouter.apiKey, 'sk-or-v1-existing');

  const appliedDeepSeek = applyGuidePreset(appliedOpenRouter, {
    provider: 'custom',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  });
  assert.equal(appliedDeepSeek.baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(appliedDeepSeek.apiKey, '');
  assert.equal(hasSavedKeyForCard(appliedDeepSeek, 'openrouter'), true);
});

test('maskApiKey obscures middle characters safely', () => {
  assert.equal(maskApiKey(''), '');
  assert.equal(maskApiKey('short'), '••••••');
  assert.equal(maskApiKey('AIzaSyABCDEFGHIJKLMN1234'), 'AIzaSy••••1234');
});

test('detectKeyMismatch detects Vercel AI Gateway and Groq keys across providers', () => {
  const vercelInGemini = detectKeyMismatch('gemini', 'vck_123456789');
  assert.equal(vercelInGemini?.suggestedProvider, 'custom');
  assert.equal(vercelInGemini?.suggestedBaseUrl, 'https://ai-gateway.vercel.sh/v1');

  const vercelInOpenAI = detectKeyMismatch('openai', 'vck_123456789');
  assert.equal(vercelInOpenAI?.suggestedBaseUrl, 'https://ai-gateway.vercel.sh/v1');

  const groqInClaude = detectKeyMismatch('anthropic', 'gsk_123456789');
  assert.equal(groqInClaude?.suggestedBaseUrl, 'https://api.groq.com/openai/v1');
});

test('switchToSettingsCard isolates Vercel, Cerebras, and SambaNova slots', () => {
  let settings = normalizeAISettings({ provider: 'server_gemini' });

  settings = switchToSettingsCard(settings, 'vercel', {
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    model: 'openai/gpt-oss-120b',
  });
  settings = updateActiveProviderFields(settings, { apiKey: 'vck_vercel_key' });

  settings = switchToSettingsCard(settings, 'cerebras', {
    baseUrl: 'https://api.cerebras.ai/v1',
    model: 'gpt-oss-120b',
  });
  assert.equal(settings.apiKey, '');
  settings = updateActiveProviderFields(settings, { apiKey: 'cerebras_key' });

  settings = switchToSettingsCard(settings, 'sambanova', {
    baseUrl: 'https://api.sambanova.ai/v1',
    model: 'gpt-oss-120b',
  });
  assert.equal(settings.apiKey, '');
  settings = updateActiveProviderFields(settings, { apiKey: 'sambanova_key' });

  assert.equal(hasSavedKeyForCard(settings, 'vercel'), true);
  assert.equal(hasSavedKeyForCard(settings, 'cerebras'), true);
  assert.equal(hasSavedKeyForCard(settings, 'sambanova'), true);

  settings = switchToSettingsCard(settings, 'vercel', {
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    model: 'openai/gpt-oss-120b',
  });
  assert.equal(settings.apiKey, 'vck_vercel_key');
});

test('normalizeAISettings keeps more than 12 API keys without truncating', () => {
  const keys = Array.from({ length: 18 }, (_, i) => ({
    id: `k_${i}`,
    label: `Key ${i + 1}`,
    provider: 'gemini' as const,
    apiKey: `AIzaTestKey_${i + 1}`,
    model: 'gemini-3.5-flash-lite',
    baseUrl: '',
    enabled: true,
    useForSimple: i < 5,
    useForCoding: i >= 5,
  }));

  const normalized = normalizeAISettings({
    provider: 'server_gemini',
    keyPool: keys,
    simpleMultiMode: 'failover',
    codingMultiMode: 'synthesize',
  });

  assert.equal(normalized.keyPool?.length, 18);
  const simple = getPoolEntriesForProfile(normalized, 'simple');
  const coding = getPoolEntriesForProfile(normalized, 'coding');
  assert.equal(simple.length, 18);
  assert.equal(simple[0].id, 'k_0');
  assert.equal(simple[4].id, 'k_4');
  assert.equal(coding[0].id, 'k_5');
  assert.equal(resolveEffectiveMultiMode(normalized, 'simple'), 'failover');
  assert.equal(resolveEffectiveMultiMode(normalized, 'coding'), 'synthesize');
});

test('per-feature routing isolates image-only keys and orders review, chat, roadmap, and coding roles', () => {
  const settings = normalizeAISettings({
    provider: 'server_gemini',
    keyPool: [
      {
        id: 'img_only',
        label: 'Image Only Gemini',
        provider: 'gemini',
        apiKey: 'AIzaImageOnly111',
        model: 'gemini-3.1-flash-lite-image',
        baseUrl: '',
        enabled: true,
        useForSimple: false,
        useForCoding: false,
        useForReview: false,
        useForChat: false,
        useForRoadmap: false,
        useForImage: true,
      },
      {
        id: 'review_key',
        label: 'Review Key',
        provider: 'openai',
        apiKey: 'sk-review-222',
        model: 'gpt-6-luna',
        baseUrl: '',
        enabled: true,
        useForSimple: false,
        useForCoding: false,
        useForReview: true,
        useForChat: false,
        useForRoadmap: false,
        useForImage: false,
      },
      {
        id: 'roadmap_key',
        label: 'Roadmap Key',
        provider: 'custom',
        apiKey: 'gsk_roadmap_333',
        model: 'openai/gpt-oss-120b',
        baseUrl: 'https://api.groq.com/openai/v1',
        enabled: true,
        useForSimple: false,
        useForCoding: false,
        useForReview: false,
        useForChat: false,
        useForRoadmap: true,
        useForImage: false,
      },
      {
        id: 'coding_key',
        label: 'Coding Key',
        provider: 'custom',
        apiKey: 'gsk_coding_444',
        model: 'openai/gpt-oss-120b',
        baseUrl: 'https://api.groq.com/openai/v1',
        enabled: true,
        useForSimple: false,
        useForCoding: true,
        useForReview: false,
        useForChat: true,
        useForRoadmap: false,
        useForImage: false,
      },
    ],
  });

  const coding = getPoolEntriesForProfile(settings, 'coding').map((k) => k.id);
  const review = getPoolEntriesForProfile(settings, 'review').map((k) => k.id);
  const chat = getPoolEntriesForProfile(settings, 'chat').map((k) => k.id);
  const roadmap = getPoolEntriesForProfile(settings, 'roadmap').map((k) => k.id);
  const image = getPoolEntriesForProfile(settings, 'image').map((k) => k.id);

  assert.equal(coding.includes('img_only'), false);
  assert.equal(review.includes('img_only'), false);
  assert.equal(chat.includes('img_only'), false);
  assert.equal(roadmap.includes('img_only'), false);

  assert.equal(coding[0], 'coding_key');
  assert.equal(review[0], 'review_key');
  assert.equal(chat[0], 'coding_key');
  assert.equal(roadmap[0], 'roadmap_key');
  assert.deepEqual(image, ['img_only']);
});

test('isActiveKeyImageOnly detects active single-slot key matching an image-only pool entry', () => {
  const settings = normalizeAISettings({
    provider: 'gemini',
    apiKey: 'AIzaImageOnly111',
    keyPool: [
      {
        id: 'img_only',
        label: 'Image Only',
        provider: 'gemini',
        apiKey: 'AIzaImageOnly111',
        model: 'gemini-3.1-flash-lite-image',
        baseUrl: '',
        enabled: true,
        useForSimple: false,
        useForCoding: false,
        useForReview: false,
        useForChat: false,
        useForRoadmap: false,
        useForImage: true,
      },
      {
        id: 'dual_key',
        label: 'Dual',
        provider: 'openai',
        apiKey: 'sk-dual-key-999',
        model: 'gpt-6-luna',
        baseUrl: '',
        enabled: true,
        useForSimple: true,
        useForCoding: true,
        useForReview: true,
        useForChat: true,
        useForRoadmap: true,
        useForImage: true,
      },
    ],
  });

  assert.equal(isActiveKeyImageOnly(settings), true);
  assert.equal(
    isActiveKeyImageOnly({ ...settings, provider: 'openai', apiKey: 'sk-dual-key-999' }),
    false
  );
  assert.equal(
    isActiveKeyImageOnly({ ...settings, provider: 'server_gemini', apiKey: '' }),
    false
  );
});


