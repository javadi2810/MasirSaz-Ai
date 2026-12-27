import { GoogleGenAI } from '@google/genai';
import {
  clearCandidateCooldown,
  extractSdkErrorDetails,
  formatProviderError,
  isBurstRateLimitError,
  isHardQuotaOrBillingError,
  isTransientServerError,
  markCandidateCooldown,
  normalizeCustomBaseUrl,
  orderCandidatesByHealth,
  type AIConfigInput,
  type AIProvider,
} from '@/lib/server/aiService';
import { validateSafePublicUrl } from '@/lib/server/browserProbe';

export type AllowedImageAspectRatio =
  | '1:1'
  | '16:9'
  | '9:16'
  | '4:3'
  | '3:4'
  | '3:2'
  | '2:3';

export interface ReferenceImageInput {
  mimeType: string;
  data: string;
}

const VALID_REF_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export function sanitizeReferenceImages(raw: unknown): ReferenceImageInput[] {
  if (!Array.isArray(raw)) return [];
  const out: ReferenceImageInput[] = [];
  for (const item of raw) {
    if (out.length >= 3) break;
    if (!item || typeof item !== 'object') continue;
    const obj = item as { mimeType?: unknown; mime_type?: unknown; data?: unknown };
    const rawData = typeof obj.data === 'string' ? obj.data.trim() : '';
    const cleanedData = rawData.includes(',') && rawData.startsWith('data:')
      ? rawData.slice(rawData.indexOf(',') + 1).trim()
      : rawData;
    if (!cleanedData || cleanedData.length < 32) continue;
    const rawMime = String(obj.mimeType || obj.mime_type || 'image/jpeg').trim().toLowerCase();
    const mimeType = VALID_REF_MIMES.has(rawMime) ? rawMime : 'image/jpeg';
    out.push({ mimeType, data: cleanedData });
  }
  return out;
}

export const ALLOWED_ASPECT_RATIOS = new Set<string>([
  '1:1',
  '16:9',
  '9:16',
  '4:3',
  '3:4',
  '3:2',
  '2:3',
]);

const GEMINI_IMAGE_MODEL = 'gemini-3.1-flash-lite-image';
const OPENAI_IMAGE_MODELS = [
  'gpt-image-2.6-flare',
  'gpt-image-2.5-flare',
  'gpt-image-2.5-sunburst',
  'dall-e-3',
];
const OPENROUTER_FALLBACK_MODELS = [
  'black-forest-labs/flux.2-pro',
  'google/gemini-2.5-flash-image',
];

const IMAGE_MODEL_HINT_RE = /image|imagen|banana|flux|dall-e|dalle|seedream|recraft|sdxl|midjourney|ideogram|sunburst|flare|qwen-image/i;
const KNOWN_TEXT_ONLY_HOSTS = new Set([
  'api.deepseek.com',
  'api.groq.com',
  'api.cerebras.ai',
  'api.sambanova.ai',
]);
const MAX_REMOTE_IMAGE_BYTES = 25 * 1024 * 1024;
const OPENROUTER_MODELS_CACHE_TTL_MS = 10 * 60 * 1000;

let openRouterImageModelsCache: { models: string[]; expiresAt: number } | null = null;

export function normalizeAspectRatio(raw?: unknown): AllowedImageAspectRatio {
  const val = String(raw || '16:9').trim();
  return (ALLOWED_ASPECT_RATIOS.has(val) ? val : '16:9') as AllowedImageAspectRatio;
}

export function mapAspectRatioToSize(
  aspectRatio: AllowedImageAspectRatio,
  variant: 'gpt-image' | 'dalle3' = 'gpt-image'
): string {
  const isLandscape = aspectRatio === '16:9' || aspectRatio === '3:2' || aspectRatio === '4:3';
  const isPortrait = aspectRatio === '9:16' || aspectRatio === '2:3' || aspectRatio === '3:4';
  if (variant === 'dalle3') {
    if (isLandscape) return '1792x1024';
    if (isPortrait) return '1024x1792';
    return '1024x1024';
  }
  if (isLandscape) return '1536x1024';
  if (isPortrait) return '1024x1536';
  return '1024x1024';
}

export function parseImageDataUrl(rawUrl: string): { base64: string; mimeType: string; buffer: Buffer } | null {
  const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(rawUrl.trim());
  if (!m) return null;
  const mimeType = m[1].toLowerCase();
  const base64 = m[2].replace(/\s+/g, '');
  if (!base64) return null;
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.byteLength === 0) return null;
  return { base64, mimeType, buffer };
}

export interface ImageKeyCandidate {
  label: string;
  provider: AIProvider;
  apiKey: string;
  model?: string;
  baseUrl?: string;
  cfg: AIConfigInput;
}

export interface GeminiImageKeyCandidate {
  label: string;
  apiKey: string;
  cfg: AIConfigInput;
}

/**
 * Returns every available image-capable API key across all configured providers
 * (Gemini, OpenAI, OpenRouter, custom OpenAI-compatible gateways, and server Gemini backup),
 * deduplicated and ordered with healthy keys first.
 */
export function resolveImageCandidates(config?: AIConfigInput): ImageKeyCandidate[] {
  const list: ImageKeyCandidate[] = [];
  const seen = new Set<string>();

  const pushCandidate = (item: {
    label: string;
    provider: AIProvider;
    apiKey?: string;
    model?: string;
    baseUrl?: string;
  }) => {
    // Anthropic has no native image generation API.
    if (item.provider === 'anthropic') return;

    const apiKey = String(item.apiKey || '').trim();
    if (!apiKey) return;

    let normalizedBaseUrl = '';
    if (item.provider === 'custom') {
      try {
        normalizedBaseUrl = normalizeCustomBaseUrl(item.baseUrl || '');
      } catch {
        return;
      }
      try {
        const host = new URL(normalizedBaseUrl).hostname.toLowerCase();
        const hasExplicitImageModel = Boolean(item.model && IMAGE_MODEL_HINT_RE.test(item.model));
        if (KNOWN_TEXT_ONLY_HOSTS.has(host) && !hasExplicitImageModel) {
          return;
        }
      } catch {
        return;
      }
    }

    const dedupeKey = `${item.provider}::${normalizedBaseUrl}::${apiKey}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);

    const cfg: AIConfigInput =
      item.provider === 'server_gemini'
        ? { provider: 'server_gemini', model: item.model }
        : {
            provider: item.provider,
            apiKey,
            model: item.model,
            ...(normalizedBaseUrl ? { baseUrl: normalizedBaseUrl } : {}),
          };

    list.push({
      label: item.label,
      provider: item.provider,
      apiKey,
      model: item.model?.trim() || undefined,
      baseUrl: normalizedBaseUrl || undefined,
      cfg,
    });
  };

  const explicitFromImagePool = Array.isArray(config?.imageKeyPool)
    ? config.imageKeyPool.filter((entry) => entry?.apiKey?.trim() && entry.useForImage === true)
    : [];
  const explicitFromKeyPool = Array.isArray(config?.keyPool)
    ? config.keyPool.filter((entry) => entry?.apiKey?.trim() && entry.useForImage === true)
    : [];
  const hasExplicitImageSelection =
    config?.hasExplicitImageKeys === true ||
    explicitFromImagePool.length > 0 ||
    explicitFromKeyPool.length > 0;

  if (hasExplicitImageSelection) {
    const dedicatedList =
      explicitFromImagePool.length > 0
        ? explicitFromImagePool
        : explicitFromKeyPool.length > 0
        ? explicitFromKeyPool
        : (config?.imageKeyPool || []).filter((entry) => entry?.apiKey?.trim());

    for (let i = 0; i < dedicatedList.length; i += 1) {
      const entry = dedicatedList[i];
      pushCandidate({
        label: entry.label || `${entry.provider} #${i + 1}`,
        provider: entry.provider,
        apiKey: entry.apiKey,
        model: entry.model,
        baseUrl: entry.baseUrl,
      });
    }

    return orderCandidatesByHealth(list);
  }

  if (config && config.provider !== 'server_gemini' && config.apiKey?.trim()) {
    const activeLabel =
      config.provider === 'gemini'
        ? 'Gemini (فعال)'
        : config.provider === 'openai'
        ? 'OpenAI (فعال)'
        : isOpenRouterBaseUrl(config.baseUrl)
        ? 'OpenRouter (فعال)'
        : 'سرویس دلخواه (فعال)';
    pushCandidate({
      label: activeLabel,
      provider: config.provider,
      apiKey: config.apiKey,
      model: config.model,
      baseUrl: config.baseUrl,
    });
  }

  if (Array.isArray(config?.keyPool)) {
    for (let i = 0; i < config.keyPool.length; i += 1) {
      const entry = config.keyPool[i];
      if (!entry?.apiKey?.trim()) continue;
      pushCandidate({
        label: entry.label || `${entry.provider} #${i + 1}`,
        provider: entry.provider,
        apiKey: entry.apiKey,
        model: entry.model,
        baseUrl: entry.baseUrl,
      });
    }
  }

  const serverKey = process.env.GEMINI_API_KEY?.trim();
  if (serverKey) {
    pushCandidate({
      label: 'Gemini (سرور)',
      provider: 'server_gemini',
      apiKey: serverKey,
    });
  }

  return orderCandidatesByHealth(list);
}

/**
 * Legacy helper returning only Gemini image keys.
 */
export function resolveGeminiImageKeys(config?: AIConfigInput): GeminiImageKeyCandidate[] {
  return resolveImageCandidates(config)
    .filter((c) => c.provider === 'gemini' || c.provider === 'server_gemini')
    .map((c) => ({ label: c.label, apiKey: c.apiKey, cfg: c.cfg }));
}

export function resolveGeminiImageKey(config?: AIConfigInput): string {
  return resolveGeminiImageKeys(config)[0]?.apiKey || '';
}

export function extensionForImageMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('jpeg') || lower.includes('jpg')) return '.jpg';
  if (lower.includes('webp')) return '.webp';
  return '.png';
}

function isOpenRouterBaseUrl(baseUrl?: string): boolean {
  if (!baseUrl) return false;
  try {
    return new URL(baseUrl).hostname.toLowerCase().includes('openrouter.ai');
  } catch {
    return false;
  }
}

function stripChatCompletionsSuffix(baseUrl: string): string {
  return baseUrl.replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isNonRetryableKeyError(err: unknown): boolean {
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  if (isHardQuotaOrBillingError(err)) return true;
  return (
    statusCode === 401 ||
    statusCode === 403 ||
    combinedLower.includes('api_key_invalid') ||
    combinedLower.includes('api key not valid') ||
    combinedLower.includes('incorrect api key') ||
    combinedLower.includes('invalid api key') ||
    combinedLower.includes('location is not supported') ||
    combinedLower.includes('permission_denied')
  );
}

function isModelUnavailableError(err: unknown): boolean {
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  return (
    statusCode === 404 ||
    statusCode === 405 ||
    combinedLower.includes('model_not_found') ||
    combinedLower.includes('does not exist') ||
    combinedLower.includes('not found') ||
    combinedLower.includes('unknown model') ||
    combinedLower.includes('invalid model') ||
    combinedLower.includes('no longer available') ||
    combinedLower.includes('not supported') ||
    combinedLower.includes('no endpoints found')
  );
}

function makeHttpError(status: number, bodyText: string): Error & { status: number; statusCode: number } {
  let message = bodyText.trim().slice(0, 400);
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed?.error === 'string') {
      message = parsed.error;
    } else if (parsed?.error && typeof parsed.error.message === 'string') {
      message = parsed.error.message;
    } else if (typeof parsed?.message === 'string') {
      message = parsed.message;
    }
  } catch {
    // Keep truncated raw text
  }
  const err = new Error(message || `HTTP ${status}`) as Error & { status: number; statusCode: number };
  err.status = status;
  err.statusCode = status;
  return err;
}

async function fetchRemoteImageBuffer(
  rawUrl: string,
  timeoutMs: number
): Promise<{ buffer: Buffer; base64: string; mimeType: string }> {
  const parsedData = parseImageDataUrl(rawUrl);
  if (parsedData) return parsedData;

  const safeUrl = await validateSafePublicUrl(rawUrl);
  if (safeUrl.protocol !== 'https:') {
    throw new Error('آدرس تصویر برگشتی از سرویس باید HTTPS باشد.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 45_000));
  try {
    const res = await fetch(safeUrl.toString(), { signal: controller.signal });
    if (!res.ok) {
      throw makeHttpError(res.status, await res.text().catch(() => ''));
    }
    const contentType = (res.headers.get('content-type') || 'image/png').split(';')[0].trim().toLowerCase();
    const mimeType = contentType.startsWith('image/') ? contentType : 'image/png';
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0) {
      throw new Error('تصویر دانلودشده خالی بود.');
    }
    if (arr.byteLength > MAX_REMOTE_IMAGE_BYTES) {
      throw new Error('حجم تصویر برگشتی از حد مجاز بیشتر است.');
    }
    const buffer = Buffer.from(arr);
    return { buffer, base64: buffer.toString('base64'), mimeType };
  } finally {
    clearTimeout(timer);
  }
}

async function extractImageFromOpenAIResponse(
  json: unknown,
  timeoutMs: number
): Promise<{ buffer: Buffer; base64: string; mimeType: string } | null> {
  if (!json || typeof json !== 'object') return null;
  const obj = json as {
    data?: Array<{ b64_json?: string; url?: string }>;
    choices?: Array<{
      message?: {
        images?: Array<{ image_url?: { url?: string } | string; url?: string }>;
      };
    }>;
  };

  const first = obj.data?.[0];
  if (first?.b64_json && typeof first.b64_json === 'string') {
    const clean = first.b64_json.replace(/\s+/g, '');
    if (clean.length > 0) {
      const buffer = Buffer.from(clean, 'base64');
      return { buffer, base64: clean, mimeType: 'image/png' };
    }
  }
  if (first?.url && typeof first.url === 'string') {
    return fetchRemoteImageBuffer(first.url, timeoutMs);
  }

  const chatImages = obj.choices?.[0]?.message?.images;
  if (Array.isArray(chatImages) && chatImages.length > 0) {
    const imgItem = chatImages[0];
    const urlCandidate =
      typeof imgItem?.image_url === 'string'
        ? imgItem.image_url
        : imgItem?.image_url?.url || imgItem?.url;
    if (urlCandidate && typeof urlCandidate === 'string') {
      return fetchRemoteImageBuffer(urlCandidate, timeoutMs);
    }
  }

  return null;
}

async function discoverOpenRouterImageModels(apiRoot: string, apiKey: string): Promise<string[]> {
  const now = Date.now();
  if (openRouterImageModelsCache && openRouterImageModelsCache.expiresAt > now) {
    return openRouterImageModelsCache.models;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(`${apiRoot}/images/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    if (!res.ok) return OPENROUTER_FALLBACK_MODELS;
    const payload = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
    const ids = (payload?.data || [])
      .map((item) => (typeof item?.id === 'string' ? item.id.trim() : ''))
      .filter(Boolean);
    if (ids.length === 0) return OPENROUTER_FALLBACK_MODELS;

    const preferredRank = (id: string): number => {
      const lower = id.toLowerCase();
      if (lower.includes('flux.2-pro') || lower.includes('flux-pro')) return 1;
      if (lower.includes('gemini') && lower.includes('flash') && lower.includes('image')) return 2;
      if (lower.includes('gpt-image')) return 3;
      if (lower.includes('flux')) return 4;
      if (lower.includes('seedream')) return 5;
      if (lower.includes('recraft')) return 6;
      return 10;
    };
    const sorted = [...ids].sort((a, b) => preferredRank(a) - preferredRank(b)).slice(0, 4);
    openRouterImageModelsCache = {
      models: sorted,
      expiresAt: now + OPENROUTER_MODELS_CACHE_TTL_MS,
    };
    return sorted;
  } catch {
    return OPENROUTER_FALLBACK_MODELS;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      throw makeHttpError(res.status, text);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error('پاسخ سرویس تصویرساز ساختار JSON معتبر نداشت.');
    }
  } finally {
    clearTimeout(timer);
  }
}

async function runGeminiImageCandidate(params: {
  candidate: ImageKeyCandidate;
  prompt: string;
  aspectRatio: AllowedImageAspectRatio;
  referenceImages: ReferenceImageInput[];
  timeoutMs: number;
}): Promise<{ buffer: Buffer; base64: string; mimeType: string; modelUsed: string }> {
  const models: string[] = [];
  if (params.candidate.model && IMAGE_MODEL_HINT_RE.test(params.candidate.model)) {
    models.push(params.candidate.model);
  }
  if (!models.includes(GEMINI_IMAGE_MODEL)) {
    models.push(GEMINI_IMAGE_MODEL);
  }

  const ai = new GoogleGenAI({
    apiKey: params.candidate.apiKey,
    httpOptions: {
      timeout: params.timeoutMs,
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });

  const geminiInput =
    params.referenceImages.length > 0
      ? [
          ...params.referenceImages.map((img) => ({
            type: 'image' as const,
            mime_type: img.mimeType,
            data: img.data,
          })),
          { type: 'text' as const, text: params.prompt },
        ]
      : params.prompt;

  let lastErr: unknown = null;
  for (const modelName of models) {
    const maxTries = 3;
    for (let attempt = 0; attempt < maxTries; attempt += 1) {
      try {
        const interaction = await ai.interactions.create(
          {
            model: modelName,
            input: geminiInput,
            response_format: {
              type: 'image',
              aspect_ratio: params.aspectRatio,
            },
            store: false,
          },
          { maxRetries: 0, timeout: params.timeoutMs }
        );

        const outputImage = interaction.output_image;
        if (!outputImage?.data) {
          throw new Error('تصویری از سرویس دریافت نشد. لطفاً توضیح دیگری امتحان کنید.');
        }

        const mimeType = outputImage.mime_type || 'image/png';
        const buffer = Buffer.from(outputImage.data, 'base64');
        return { buffer, base64: outputImage.data, mimeType, modelUsed: modelName };
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err || '');
        if (msg.includes('تصویری از سرویس دریافت نشد')) throw err;
        if (isModelUnavailableError(err)) break;
        const canRetry =
          attempt < maxTries - 1 &&
          !isNonRetryableKeyError(err) &&
          (isBurstRateLimitError(err) || isTransientServerError(err));
        if (canRetry) {
          await sleep(1200 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
  }

  throw lastErr || new Error(`مدل تصویرساز «${GEMINI_IMAGE_MODEL}» در دسترس نبود.`);
}

async function runOpenAIImageCandidate(params: {
  candidate: ImageKeyCandidate;
  prompt: string;
  aspectRatio: AllowedImageAspectRatio;
  referenceImages: ReferenceImageInput[];
  timeoutMs: number;
}): Promise<{ buffer: Buffer; base64: string; mimeType: string; modelUsed: string }> {
  const models: string[] = [];
  if (params.candidate.model && IMAGE_MODEL_HINT_RE.test(params.candidate.model)) {
    models.push(params.candidate.model);
  }
  for (const m of OPENAI_IMAGE_MODELS) {
    if (!models.includes(m)) models.push(m);
  }

  let lastErr: unknown = null;
  for (const modelName of models) {
    const isDalle3 = modelName.toLowerCase().includes('dall-e');
    const size = mapAspectRatioToSize(params.aspectRatio, isDalle3 ? 'dalle3' : 'gpt-image');

    try {
      let json: unknown;
      if (params.referenceImages.length > 0 && !isDalle3) {
        const form = new FormData();
        form.append('model', modelName);
        form.append('prompt', params.prompt);
        form.append('n', '1');
        form.append('size', size);
        const firstRef = params.referenceImages[0];
        const ext = firstRef.mimeType.includes('png')
          ? 'png'
          : firstRef.mimeType.includes('webp')
          ? 'webp'
          : 'jpg';
        const refBytes = Buffer.from(firstRef.data, 'base64');
        form.append(
          'image',
          new Blob([refBytes], { type: firstRef.mimeType }),
          `reference.${ext}`
        );
        json = await fetchJsonWithTimeout(
          'https://api.openai.com/v1/images/edits',
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${params.candidate.apiKey}` },
            body: form,
          },
          params.timeoutMs
        );
      } else {
        const body: Record<string, unknown> = {
          model: modelName,
          prompt: params.prompt,
          n: 1,
          size,
          ...(isDalle3 ? { response_format: 'b64_json' } : {}),
        };
        json = await fetchJsonWithTimeout(
          'https://api.openai.com/v1/images/generations',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${params.candidate.apiKey}`,
            },
            body: JSON.stringify(body),
          },
          params.timeoutMs
        );
      }
      const extracted = await extractImageFromOpenAIResponse(json, params.timeoutMs);
      if (!extracted) {
        throw new Error('تصویری از سرویس دریافت نشد. لطفاً توضیح دیگری امتحان کنید.');
      }
      return { ...extracted, modelUsed: modelName };
    } catch (err) {
      lastErr = err;
      if (isNonRetryableKeyError(err)) throw err;
      if (isModelUnavailableError(err)) continue;
      throw err;
    }
  }

  throw lastErr || new Error('هیچ مدل تصویرساز فعالی برای کلید OpenAI یافت نشد.');
}

async function runCustomImageCandidate(params: {
  candidate: ImageKeyCandidate;
  prompt: string;
  aspectRatio: AllowedImageAspectRatio;
  referenceImages: ReferenceImageInput[];
  timeoutMs: number;
}): Promise<{ buffer: Buffer; base64: string; mimeType: string; modelUsed: string }> {
  const apiRoot = stripChatCompletionsSuffix(params.candidate.baseUrl || '');
  const isOpenRouter = isOpenRouterBaseUrl(apiRoot);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${params.candidate.apiKey}`,
  };
  if (isOpenRouter) {
    headers['HTTP-Referer'] = process.env.APP_URL || 'https://masirsaz.local';
    headers['X-Title'] = 'MasirSaz-Ai';
  }

  if (isOpenRouter) {
    const models: string[] = [];
    if (params.candidate.model && IMAGE_MODEL_HINT_RE.test(params.candidate.model)) {
      models.push(params.candidate.model);
    }
    const discovered = await discoverOpenRouterImageModels(apiRoot, params.candidate.apiKey);
    for (const m of discovered) {
      if (!models.includes(m)) models.push(m);
    }

    let lastErr: unknown = null;
    for (const modelName of models) {
      const chatContent =
        params.referenceImages.length > 0
          ? [
              ...params.referenceImages.map((img) => ({
                type: 'image_url',
                image_url: { url: `data:${img.mimeType};base64,${img.data}` },
              })),
              { type: 'text', text: params.prompt },
            ]
          : params.prompt;

      const chatEp = {
        url: `${apiRoot}/chat/completions`,
        body: {
          model: modelName,
          messages: [{ role: 'user', content: chatContent }],
          modalities: ['image', 'text'],
        },
      };

      const endpoints: Array<{ url: string; body: Record<string, unknown> }> =
        params.referenceImages.length > 0
          ? [chatEp]
          : [
              {
                url: `${apiRoot}/images`,
                body: {
                  model: modelName,
                  prompt: params.prompt,
                  aspect_ratio: params.aspectRatio,
                },
              },
              {
                url: `${apiRoot}/images/generations`,
                body: {
                  model: modelName,
                  prompt: params.prompt,
                  n: 1,
                  size: mapAspectRatioToSize(params.aspectRatio, 'gpt-image'),
                },
              },
              chatEp,
            ];

      for (const ep of endpoints) {
        try {
          const json = await fetchJsonWithTimeout(
            ep.url,
            { method: 'POST', headers, body: JSON.stringify(ep.body) },
            params.timeoutMs
          );
          const extracted = await extractImageFromOpenAIResponse(json, params.timeoutMs);
          if (extracted) {
            return { ...extracted, modelUsed: modelName };
          }
        } catch (err) {
          lastErr = err;
          if (isNonRetryableKeyError(err)) throw err;
          if (isModelUnavailableError(err)) continue;
          break;
        }
      }
    }
    throw lastErr || new Error('تولید تصویر با OpenRouter ناموفق بود.');
  }

  // Generic OpenAI-compatible custom endpoint (Together, Fireworks, SiliconFlow, Vercel Gateway, etc.)
  const modelName =
    params.candidate.model && IMAGE_MODEL_HINT_RE.test(params.candidate.model)
      ? params.candidate.model
      : undefined;
  const size = mapAspectRatioToSize(params.aspectRatio, 'gpt-image');
  const attemptBodies: Array<Record<string, unknown>> = [
    { ...(modelName ? { model: modelName } : {}), prompt: params.prompt, n: 1, size },
    { ...(modelName ? { model: modelName } : {}), prompt: params.prompt, n: 1 },
  ];

  let lastErr: unknown = null;
  for (let i = 0; i < attemptBodies.length; i += 1) {
    try {
      const json = await fetchJsonWithTimeout(
        `${apiRoot}/images/generations`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(attemptBodies[i]),
        },
        params.timeoutMs
      );
      const extracted = await extractImageFromOpenAIResponse(json, params.timeoutMs);
      if (!extracted) {
        throw new Error('تصویری از سرویس دریافت نشد. لطفاً توضیح دیگری امتحان کنید.');
      }
      return { ...extracted, modelUsed: modelName || 'default' };
    } catch (err) {
      lastErr = err;
      const { statusCode, combinedLower } = extractSdkErrorDetails(err);
      if (i === 0 && statusCode === 400 && combinedLower.includes('size')) {
        continue;
      }
      throw err;
    }
  }

  throw lastErr || new Error('تولید تصویر با سرویس دلخواه ناموفق بود.');
}

export async function generateImageBuffer(params: {
  prompt: string;
  aspectRatio?: string;
  referenceImages?: ReferenceImageInput[];
  config?: AIConfigInput;
  timeoutMs?: number;
}): Promise<{
  buffer: Buffer;
  base64: string;
  mimeType: string;
  aspectRatio: AllowedImageAspectRatio;
  prompt: string;
  providerUsed: string;
  modelUsed: string;
}> {
  const prompt = String(params.prompt || '').trim().slice(0, 4000);
  if (!prompt) {
    throw new Error('لطفاً توضیح تصویر را وارد کنید.');
  }
  const aspectRatio = normalizeAspectRatio(params.aspectRatio);
  const referenceImages = sanitizeReferenceImages(params.referenceImages);
  const candidates = resolveImageCandidates(params.config);

  if (candidates.length === 0) {
    throw new Error(
      params.config?.hasExplicitImageKeys
        ? 'کلیدهایی که در تنظیمات برای «تولید عکس» انتخاب کرده‌اید قابلیت تولید تصویر ندارند یا غیرفعال هستند. یک کلید Gemini دارای اعتبار (Billing)، OpenAI، OpenRouter یا سرویس دلخواه سازگار با /images/generations را برای «تولید عکس» فعال کنید.'
        : 'هیچ کلید API دارای قابلیت تولید تصویر فعال نیست. یک کلید Gemini دارای اعتبار (Billing)، OpenAI، OpenRouter یا سرویس دلخواه سازگار با /images/generations در تنظیمات اضافه کنید (سرویس‌های متنی مثل Anthropic/Groq/DeepSeek API تصویرساز ندارند).'
    );
  }

  const perAttemptTimeout = Math.max(30_000, params.timeoutMs ?? 90_000);
  const errors: string[] = [];
  let lastErr: unknown = null;
  let lastCandidate: ImageKeyCandidate | null = null;

  for (const candidate of candidates) {
    lastCandidate = candidate;
    try {
      const result =
        candidate.provider === 'gemini' || candidate.provider === 'server_gemini'
          ? await runGeminiImageCandidate({
              candidate,
              prompt,
              aspectRatio,
              referenceImages,
              timeoutMs: perAttemptTimeout,
            })
          : candidate.provider === 'openai'
          ? await runOpenAIImageCandidate({
              candidate,
              prompt,
              aspectRatio,
              referenceImages,
              timeoutMs: perAttemptTimeout,
            })
          : await runCustomImageCandidate({
              candidate,
              prompt,
              aspectRatio,
              referenceImages,
              timeoutMs: perAttemptTimeout,
            });

      clearCandidateCooldown(candidate.cfg);
      return {
        buffer: result.buffer,
        base64: result.base64,
        mimeType: result.mimeType,
        aspectRatio,
        prompt,
        providerUsed: candidate.label,
        modelUsed: result.modelUsed,
      };
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err || '');
      if (msg.includes('تصویری از سرویس دریافت نشد') && candidates.length === 1) {
        throw err;
      }
      markCandidateCooldown(candidate.cfg, err);
      const formatted = formatProviderError(
        candidate.provider,
        candidate.model || (candidate.provider === 'gemini' || candidate.provider === 'server_gemini' ? GEMINI_IMAGE_MODEL : 'image-generation'),
        err
      );
      errors.push(`${candidate.label}: ${formatted.message}`);
    }
  }

  if (candidates.length === 1 && lastCandidate && lastErr) {
    throw formatProviderError(
      lastCandidate.provider,
      lastCandidate.model ||
        (lastCandidate.provider === 'gemini' || lastCandidate.provider === 'server_gemini'
          ? GEMINI_IMAGE_MODEL
          : 'image-generation'),
      lastErr
    );
  }

  throw new Error(
    `تولید تصویر با هیچ‌کدام از کلیدهای فعال انجام نشد:\n${errors.slice(0, 4).join('\n')}`
  );
}
