import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapAspectRatioToSize,
  parseImageDataUrl,
  resolveImageCandidates,
} from './imageGenService';

test('mapAspectRatioToSize maps aspect ratios correctly for gpt-image and dall-e-3', () => {
  assert.equal(mapAspectRatioToSize('16:9', 'gpt-image'), '1536x1024');
  assert.equal(mapAspectRatioToSize('9:16', 'gpt-image'), '1024x1536');
  assert.equal(mapAspectRatioToSize('1:1', 'gpt-image'), '1024x1024');
  assert.equal(mapAspectRatioToSize('16:9', 'dalle3'), '1792x1024');
  assert.equal(mapAspectRatioToSize('3:4', 'dalle3'), '1024x1792');
});

test('parseImageDataUrl extracts mime type and decoded buffer', () => {
  const sample = 'data:image/png;base64,iVBORw0KGgo=';
  const parsed = parseImageDataUrl(sample);
  assert.ok(parsed);
  assert.equal(parsed.mimeType, 'image/png');
  assert.equal(parsed.base64, 'iVBORw0KGgo=');
  assert.equal(parsed.buffer.length, 8);
  assert.equal(parseImageDataUrl('https://example.com/a.png'), null);
});

test('resolveImageCandidates includes Gemini, OpenAI, OpenRouter, and custom gateways while skipping Anthropic and text-only defaults', () => {
  const prevServerKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const candidates = resolveImageCandidates({
      provider: 'openai',
      apiKey: 'sk-openai-test',
      keyPool: [
        { provider: 'anthropic', apiKey: 'sk-ant-test', label: 'Claude' },
        {
          provider: 'custom',
          apiKey: 'sk-or-test',
          baseUrl: 'https://openrouter.ai/api/v1',
          label: 'OpenRouter',
        },
        {
          provider: 'custom',
          apiKey: 'gsk-test',
          baseUrl: 'https://api.groq.com/openai/v1',
          label: 'Groq',
        },
        {
          provider: 'custom',
          apiKey: 'sk-fw-test',
          baseUrl: 'https://api.fireworks.ai/inference/v1',
          label: 'Fireworks',
        },
        {
          provider: 'custom',
          apiKey: 'sk-bad-local',
          baseUrl: 'http://127.0.0.1:8080/v1',
          label: 'LocalBlocked',
        },
        { provider: 'gemini', apiKey: 'AIza-test', label: 'Gemini' },
      ],
    });

    const labels = candidates.map((c) => c.label);
    assert.deepEqual(labels, [
      'OpenAI (فعال)',
      'OpenRouter',
      'Fireworks',
      'Gemini',
    ]);
  } finally {
    if (prevServerKey !== undefined) {
      process.env.GEMINI_API_KEY = prevServerKey;
    }
  }
});
