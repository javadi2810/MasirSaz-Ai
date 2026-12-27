import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapAspectRatioToSize,
  parseImageDataUrl,
  resolveImageCandidates,
  sanitizeReferenceImages,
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

test('resolveImageCandidates strictly restricts to designated image keys when explicitly configured', () => {
  const prevServerKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'AIza-server-backup';
  try {
    const candidates = resolveImageCandidates({
      provider: 'custom',
      apiKey: 'gsk-coding-key',
      baseUrl: 'https://api.groq.com/openai/v1',
      hasExplicitImageKeys: true,
      keyPool: [
        {
          provider: 'gemini',
          apiKey: 'AIza-text-only-gemini',
          label: 'Text Gemini',
          useForCoding: true,
          useForImage: false,
        },
      ],
      imageKeyPool: [
        {
          provider: 'gemini',
          apiKey: 'AIza-dedicated-image',
          label: 'Image Only Gemini',
          useForCoding: false,
          useForImage: true,
        },
        {
          provider: 'openai',
          apiKey: 'sk-dedicated-image',
          label: 'Image Only OpenAI',
          useForCoding: false,
          useForImage: true,
        },
      ],
    });

    assert.deepEqual(
      candidates.map((c) => c.label),
      ['Image Only Gemini', 'Image Only OpenAI']
    );
  } finally {
    if (prevServerKey !== undefined) {
      process.env.GEMINI_API_KEY = prevServerKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
  }
});

test('sanitizeReferenceImages validates mime types, strips data URL prefixes, and caps at 3', () => {
  const validB64 = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');
  const out = sanitizeReferenceImages([
    { mimeType: 'image/png', data: `data:image/png;base64,${validB64}` },
    { mimeType: 'application/pdf', data: validB64 },
    { mimeType: 'image/webp', data: 'short' },
    { mime_type: 'image/jpeg', data: validB64 },
    { mimeType: 'image/gif', data: validB64 },
    { mimeType: 'image/png', data: validB64 },
  ]);

  assert.equal(out.length, 3);
  assert.equal(out[0].mimeType, 'image/png');
  assert.equal(out[0].data, validB64);
  assert.equal(out[1].mimeType, 'image/jpeg');
  assert.equal(out[2].mimeType, 'image/jpeg');
});

