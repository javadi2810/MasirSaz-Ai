import test from 'node:test';
import assert from 'node:assert/strict';
import {
  maskApiKey,
  normalizeDetectedBaseUrl,
  parsePoolKeyFromChatMessage,
  parsePrunePoolCommand,
  removeKeyFromPool,
  upsertKeyInPool,
} from './chatKeyPoolParser';
import type { AISettings } from '../types';

const BASE_SETTINGS: AISettings = {
  provider: 'server_gemini',
  model: '',
  baseUrl: '',
  apiKey: '',
  githubToken: '',
  keyPool: [],
  multiModelMode: 'failover',
};

test('parsePoolKeyFromChatMessage detects Gemini key with Persian pool intent', () => {
  const parsed = parsePoolKeyFromChatMessage(
    'این کلید جمینای رو به استخر ای پی ای هام اضافه کن و تست کن: AIzaSyDummyTestKey1234567890abcdef'
  );
  assert.ok(parsed && parsed.kind === 'add_key');
  assert.equal(parsed.provider, 'gemini');
  assert.equal(parsed.apiKey, 'AIzaSyDummyTestKey1234567890abcdef');
  assert.equal(parsed.baseUrl, '');
  assert.equal(parsed.hasExplicitIntent, true);
});

test('parsePoolKeyFromChatMessage detects custom URL + opaque API key + model + label', () => {
  const parsed = parsePoolKeyFromChatMessage(
    'add to pool https://api.mygateway.example/v1 key: my_secret_token_9876543210abcdef model: llama-4-turbo label: MyGateway'
  );
  assert.ok(parsed && parsed.kind === 'add_key');
  assert.equal(parsed.provider, 'custom');
  assert.equal(parsed.baseUrl, 'https://api.mygateway.example/v1');
  assert.equal(parsed.apiKey, 'my_secret_token_9876543210abcdef');
  assert.equal(parsed.model, 'llama-4-turbo');
  assert.equal(parsed.label, 'MyGateway');
});

test('parsePoolKeyFromChatMessage normalizes OpenRouter, Groq, and DeepSeek URLs', () => {
  assert.equal(normalizeDetectedBaseUrl('https://openrouter.ai'), 'https://openrouter.ai/api/v1');
  assert.equal(normalizeDetectedBaseUrl('https://api.groq.com/openai'), 'https://api.groq.com/openai/v1');
  assert.equal(normalizeDetectedBaseUrl('https://api.deepseek.com/'), 'https://api.deepseek.com/v1');

  const orParsed = parsePoolKeyFromChatMessage(
    'sk-or-v1-1234567890abcdef1234567890abcdef اضافه کن'
  );
  assert.ok(orParsed && orParsed.kind === 'add_key');
  assert.equal(orParsed.provider, 'custom');
  assert.equal(orParsed.baseUrl, 'https://openrouter.ai/api/v1');
  assert.equal(orParsed.model, 'openrouter/free');
});

test('parsePoolKeyFromChatMessage detects Anthropic and OpenAI prefixes', () => {
  const claude = parsePoolKeyFromChatMessage('sk-ant-api03-1234567890abcdef12345678');
  assert.ok(claude && claude.kind === 'add_key');
  assert.equal(claude.provider, 'anthropic');

  const openai = parsePoolKeyFromChatMessage('sk-proj-1234567890abcdef12345678');
  assert.ok(openai && openai.kind === 'add_key');
  assert.equal(openai.provider, 'openai');
});

test('parsePoolKeyFromChatMessage rejects GitHub token and insecure http URL cleanly', () => {
  const gh = parsePoolKeyFromChatMessage(
    'ghp_1234567890abcdefghij1234567890 اضافه کن به استخر'
  );
  assert.ok(gh && gh.kind === 'error');
  assert.match(gh.message, /گیت‌هاب/);

  const httpErr = parsePoolKeyFromChatMessage(
    'http://insecure.example.com/v1 key: sk-proj-1234567890abcdef123456'
  );
  assert.ok(httpErr && httpErr.kind === 'error');
  assert.match(httpErr.message, /https:\/\//);
});

test('parsePoolKeyFromChatMessage detects image-only intent and ignores normal chat messages', () => {
  const imgOnly = parsePoolKeyFromChatMessage(
    'AIzaSyImageOnlyKey1234567890abcdef فقط برای تولید عکس اضافه کن'
  );
  assert.ok(imgOnly && imgOnly.kind === 'add_key');
  assert.equal(imgOnly.useForImage, true);
  assert.equal(imgOnly.imageOnly, true);

  assert.equal(parsePoolKeyFromChatMessage('سلام، چطور یک سایت فروشگاهی بسازم؟'), null);
  assert.equal(parsePoolKeyFromChatMessage('این سایت را بررسی کن https://example.com'), null);
  assert.equal(
    parsePoolKeyFromChatMessage('```\nconst k = "sk-proj-1234567890abcdef123456";\n```'),
    null
  );
});

test('upsertKeyInPool adds, deduplicates, updates, and removeKeyFromPool deletes cleanly', () => {
  const added = upsertKeyInPool(BASE_SETTINGS, {
    provider: 'custom',
    apiKey: 'my_key_1234567890abcdef',
    baseUrl: 'https://openrouter.ai',
    model: '',
    label: 'OR Test',
  });
  assert.equal(added.isDuplicate, false);
  assert.equal(added.nextSettings.keyPool?.length, 1);
  assert.equal(added.entry.baseUrl, 'https://openrouter.ai/api/v1');
  assert.equal(added.entry.useForChat, true);
  assert.equal(added.entry.useForCoding, true);

  const dup = upsertKeyInPool(added.nextSettings, {
    provider: 'custom',
    apiKey: 'my_key_1234567890abcdef',
    baseUrl: 'https://openrouter.ai/api/v1/',
    model: 'google/gemini-3.5-flash-lite',
    label: 'OR Updated',
  });
  assert.equal(dup.isDuplicate, true);
  assert.equal(dup.nextSettings.keyPool?.length, 1);
  assert.equal(dup.entry.model, 'google/gemini-3.5-flash-lite');
  assert.equal(dup.entry.label, 'OR Updated');

  const removed = removeKeyFromPool(dup.nextSettings, dup.entry.id);
  assert.equal(removed.keyPool?.length, 0);
  assert.equal(maskApiKey('AIzaSyDummyTestKey1234567890abcdef'), 'AIzaSy••••cdef');

  const imgAdded = upsertKeyInPool(BASE_SETTINGS, {
    provider: 'gemini',
    apiKey: 'AIzaSyImageOnlyKey1234567890abcdef',
    baseUrl: '',
    model: '',
    label: 'Image Key',
    useForImage: true,
    imageOnly: true,
  });
  assert.equal(imgAdded.entry.useForImage, true);
  assert.equal(imgAdded.entry.useForChat, false);
  assert.equal(imgAdded.entry.useForCoding, false);

  const imgUpdated = upsertKeyInPool(imgAdded.nextSettings, {
    id: imgAdded.entry.id,
    provider: 'gemini',
    apiKey: 'AIzaSyImageOnlyKey1234567890abcdef',
    baseUrl: '',
    model: 'gemini-3.5-flash',
    label: 'Image Key',
  });
  assert.equal(imgUpdated.entry.useForImage, true);
  assert.equal(imgUpdated.entry.useForChat, false);
  assert.equal(imgUpdated.entry.useForCoding, false);
});

test('parsePoolKeyFromChatMessage supports Token Harbor, Numes, Coarena, Dahl, Xingchi, OpenCode Zen, and ignores Telegram links', () => {
  const th = parsePoolKeyFromChatMessage('https://tokenharbor.ai/docs thk_live_abc123def456ghi789jklYjsG اضافه کن');
  assert.ok(th && th.kind === 'add_key');
  assert.equal(th.provider, 'custom');
  assert.equal(th.baseUrl, 'https://tokenharbor.ai/v1');
  assert.equal(th.label, 'Token Harbor (YjsG)');

  const thPrefixOnly = parsePoolKeyFromChatMessage('این کلید رو اضافه کن thk_live_abc123def456ghi789jklYjsG');
  assert.ok(thPrefixOnly && thPrefixOnly.kind === 'add_key');
  assert.equal(thPrefixOnly.baseUrl, 'https://tokenharbor.ai/v1');

  assert.equal(normalizeDetectedBaseUrl('https://numes.ai'), 'https://api.numes.ai/api/v1');
  assert.equal(normalizeDetectedBaseUrl('https://coarena.ai/docs'), 'https://coarena.ai/api/v1');
  assert.equal(normalizeDetectedBaseUrl('https://inference.dahl.global'), 'https://inference.dahl.global/v1');
  assert.equal(normalizeDetectedBaseUrl('https://dahl.global/models'), 'https://inference.dahl.global/v1');
  assert.equal(normalizeDetectedBaseUrl('https://xingchiapi.com'), 'https://api.xingchiapi.com/v1');
  assert.equal(normalizeDetectedBaseUrl('https://opencode.ai/docs'), 'https://opencode.ai/zen/v1');
  assert.equal(normalizeDetectedBaseUrl('https://my-gateway.example/dashboard/api-keys'), 'https://my-gateway.example');

  const xingchiWithTelegram = parsePoolKeyFromChatMessage(
    'https://t.me/xingchi66bot?start=inv_7 https://xingchiapi.com api_key: sk-xingchi1234567890abcdef'
  );
  assert.ok(xingchiWithTelegram && xingchiWithTelegram.kind === 'add_key');
  assert.equal(xingchiWithTelegram.baseUrl, 'https://api.xingchiapi.com/v1');

  const awsQuick = parsePoolKeyFromChatMessage('https://quick.aws.com key: sk-awsquick1234567890abcdef');
  assert.ok(awsQuick && awsQuick.kind === 'error');
  assert.match(awsQuick.message, /quick\.aws\.com/);
});

test('parsePrunePoolCommand detects Persian and English prune commands for models, keys, and both', () => {
  assert.deepEqual(
    parsePrunePoolCommand('مدل‌هایی که کار میکنه رو نگهدار بقیش رو حذف کن'),
    { kind: 'prune', target: 'models' }
  );
  assert.deepEqual(
    parsePrunePoolCommand('اون مدل هایی که کار میکنه رو نگه دار بقیش رو حذف کن'),
    { kind: 'prune', target: 'models' }
  );
  assert.deepEqual(
    parsePrunePoolCommand('فقط کلیدهای سالم رو نگه دار'),
    { kind: 'prune', target: 'keys' }
  );
  assert.deepEqual(
    parsePrunePoolCommand('مدل‌های خراب و کلیدهای خراب رو پاک کن'),
    { kind: 'prune', target: 'both' }
  );
  assert.deepEqual(parsePrunePoolCommand('keep only working models'), {
    kind: 'prune',
    target: 'models',
  });
  assert.deepEqual(parsePrunePoolCommand('remove broken keys'), {
    kind: 'prune',
    target: 'keys',
  });
});

test('parsePrunePoolCommand ignores non-pool messages, database terms, and code blocks', () => {
  assert.equal(parsePrunePoolCommand('این مدل دیتابیس رو حذف کن'), null);
  assert.equal(parsePrunePoolCommand('سلام چطوری'), null);
  assert.equal(parsePrunePoolCommand('```\nremove broken models\n```'), null);
  assert.equal(parsePrunePoolCommand('prisma schema models broken remove'), null);
});
