import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import {
  isKeyEnabledForProfile,
  isKeyImageOnly,
  sanitizeApiKey,
} from '@/lib/aiKeyConfig';
import { validateSafePublicUrl } from './browserProbe';

export type AIProvider = 'server_gemini' | 'gemini' | 'openai' | 'anthropic' | 'custom';

export type MultiModelMode = 'failover' | 'synthesize';

export type AITaskProfile =
  | 'simple'
  | 'coding'
  | 'review'
  | 'chat'
  | 'roadmap'
  | 'image';

export interface AIKeyPoolItem {
  id?: string;
  label?: string;
  provider: Exclude<AIProvider, 'server_gemini'>;
  apiKey: string;
  model?: string;
  baseUrl?: string;
  useForSimple?: boolean;
  useForCoding?: boolean;
  useForReview?: boolean;
  useForChat?: boolean;
  useForRoadmap?: boolean;
  useForImage?: boolean;
}

export interface AIConfigInput {
  provider: AIProvider;
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  keyPool?: AIKeyPoolItem[];
  imageKeyPool?: AIKeyPoolItem[];
  hasExplicitImageKeys?: boolean;
  multiModelMode?: MultiModelMode;
  taskProfile?: AITaskProfile;
}

export interface ChatAttachmentInput {
  name?: string;
  mimeType?: string;
  kind?: 'image' | 'pdf' | 'text';
  data?: string;
  textContent?: string;
}

export interface ChatMessageInput {
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachmentInput[];
}

interface SanitizedAttachment {
  name: string;
  mimeType: string;
  kind: 'image' | 'pdf' | 'text';
  data?: string;
  textContent?: string;
}

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

function sanitizeAttachments(raw?: ChatAttachmentInput[]): SanitizedAttachment[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const out: SanitizedAttachment[] = [];
  for (const item of raw.slice(0, 30)) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || 'attachment').slice(0, 120);
    const mime = String(item.mimeType || '').trim().toLowerCase();

    if (item.kind === 'image' && ALLOWED_IMAGE_MIMES.has(mime) && typeof item.data === 'string') {
      const clean = item.data.includes(',') ? item.data.split(',').pop() || '' : item.data;
      const b64 = clean.replace(/\s+/g, '');
      if (b64.length > 0 && b64.length <= 20_000_000) {
        out.push({ name, mimeType: mime, kind: 'image', data: b64 });
      }
      continue;
    }

    if (item.kind === 'pdf' && mime === 'application/pdf' && typeof item.data === 'string') {
      const clean = item.data.includes(',') ? item.data.split(',').pop() || '' : item.data;
      const b64 = clean.replace(/\s+/g, '');
      if (b64.length > 0 && b64.length <= 14_000_000) {
        out.push({ name, mimeType: 'application/pdf', kind: 'pdf', data: b64 });
      }
      continue;
    }

    if (item.kind === 'text' && typeof item.textContent === 'string' && item.textContent.length > 0) {
      out.push({
        name,
        mimeType: mime || 'text/plain',
        kind: 'text',
        textContent: item.textContent.slice(0, 80_000),
      });
    }
  }
  return out;
}

function buildTextWithTextAttachments(
  content: string,
  attachments: SanitizedAttachment[]
): string {
  const parts: string[] = [];
  if (content.trim()) parts.push(content.trim());
  for (const att of attachments) {
    if (att.kind === 'text' && att.textContent) {
      parts.push(`\n[فایل پیوست‌شده: ${att.name}]\n\`\`\`\n${att.textContent}\n\`\`\``);
    }
  }
  return parts.join('\n') || 'فایل‌های پیوست‌شده را بررسی کن.';
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::' || h === '::1' || h === '0.0.0.0') return true;
  const mappedMatch = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h);
  const ipCandidate = mappedMatch ? mappedMatch[1] : h;
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ipCandidate);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }
  if (
    ipCandidate.startsWith('fc') ||
    ipCandidate.startsWith('fd') ||
    ipCandidate.startsWith('fe8') ||
    ipCandidate.startsWith('fe9') ||
    ipCandidate.startsWith('fea') ||
    ipCandidate.startsWith('feb') ||
    ipCandidate.startsWith('ff')
  ) {
    return true;
  }
  return false;
}

export function normalizeCustomBaseUrl(rawUrl: string): string {
  const cleaned = String(rawUrl || '').trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new Error('آدرس Base URL نامعتبر است.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('برای امنیت، آدرس Base URL باید با https:// شروع شود.');
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('اتصال به آدرس‌های داخلی یا لوکال مجاز نیست.');
  }

  const host = parsed.hostname.toLowerCase();
  let pathname = parsed.pathname.replace(/\/+$/, '');
  const isFullEndpoint = pathname.endsWith('/chat/completions');

  if (!isFullEndpoint) {
    if (host === 'cloud.sambanova.ai') {
      parsed.hostname = 'api.sambanova.ai';
      parsed.search = '';
      parsed.hash = '';
      pathname = '/v1';
    } else if (
      (host === 'freemodel.in' || host === 'www.freemodel.in') &&
      (!pathname || pathname === '/' || pathname.startsWith('/dashboard'))
    ) {
      parsed.hostname = 'freemodel.in';
      parsed.search = '';
      parsed.hash = '';
      pathname = '/v1';
    } else if (host === 'api.groq.com' && (!pathname || pathname === '/')) {
      pathname = '/openai/v1';
    } else if (host === 'api.groq.com' && pathname === '/openai') {
      pathname = '/openai/v1';
    } else if (host === 'openrouter.ai' && (!pathname || pathname === '/')) {
      pathname = '/api/v1';
    } else if (host === 'openrouter.ai' && pathname === '/api') {
      pathname = '/api/v1';
    } else if (
      (host === 'api.deepseek.com' ||
        host === 'ai-gateway.vercel.sh' ||
        host === 'api.cerebras.ai' ||
        host === 'api.sambanova.ai' ||
        host === 'api.openai.com') &&
      (!pathname || pathname === '/')
    ) {
      pathname = '/v1';
    }
  }

  parsed.pathname = pathname;
  return parsed.toString().replace(/\/+$/, '');
}

function validateCustomBaseUrl(rawUrl?: string): string {
  const cleaned = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) {
    throw new Error('لطفاً آدرس Base URL سرویس هوش مصنوعی دلخواه را وارد کنید.');
  }
  return normalizeCustomBaseUrl(cleaned);
}

function sanitizeKeyPoolArray(rawPool: unknown, maxItems = 500): AIKeyPoolItem[] {
  if (!Array.isArray(rawPool)) return [];
  const allowed: Array<Exclude<AIProvider, 'server_gemini'>> = [
    'gemini',
    'openai',
    'anthropic',
    'custom',
  ];
  const out: AIKeyPoolItem[] = [];
  for (const item of rawPool.slice(0, maxItems)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const provider = String(obj.provider || '').trim() as Exclude<AIProvider, 'server_gemini'>;
    if (!allowed.includes(provider)) continue;
    const apiKey = sanitizeApiKey(String(obj.apiKey || ''));
    if (!apiKey) continue;
    out.push({
      id: typeof obj.id === 'string' ? obj.id.slice(0, 60) : undefined,
      label: typeof obj.label === 'string' ? obj.label.slice(0, 80) : undefined,
      provider,
      apiKey,
      model: typeof obj.model === 'string' ? obj.model.trim().slice(0, 120) : undefined,
      baseUrl: typeof obj.baseUrl === 'string' ? obj.baseUrl.trim().slice(0, 240) : undefined,
      useForSimple: obj.useForSimple !== false,
      useForCoding: obj.useForCoding !== false,
      ...(obj.useForReview !== undefined ? { useForReview: Boolean(obj.useForReview) } : {}),
      ...(obj.useForChat !== undefined ? { useForChat: Boolean(obj.useForChat) } : {}),
      ...(obj.useForRoadmap !== undefined ? { useForRoadmap: Boolean(obj.useForRoadmap) } : {}),
      ...(obj.useForImage !== undefined ? { useForImage: Boolean(obj.useForImage) } : {}),
    });
  }
  return out;
}

function decodeKeyPoolHeader(rawHeader: string | string[] | undefined): AIKeyPoolItem[] {
  const str = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (!str || typeof str !== 'string' || str.length > 128_000) return [];
  try {
    const json = Buffer.from(str.trim(), 'base64').toString('utf-8');
    const parsed = JSON.parse(json) as unknown;
    return sanitizeKeyPoolArray(parsed, 500);
  } catch {
    return [];
  }
}

export function extractAIConfigFromRequest(
  headers: Record<string, string | string[] | undefined>,
  bodyConfig?: Partial<AIConfigInput>
): AIConfigInput {
  const rawProvider = String(
    bodyConfig?.provider || headers['x-ai-provider'] || 'server_gemini'
  ).trim() as AIConfigInput['provider'];

  const allowedProviders: AIProvider[] = [
    'server_gemini',
    'gemini',
    'openai',
    'anthropic',
    'custom',
  ];
  const provider: AIProvider = allowedProviders.includes(rawProvider)
    ? rawProvider
    : 'server_gemini';

  const apiKeyHeader = headers['x-ai-api-key'];
  const rawApiKey = Array.isArray(apiKeyHeader)
    ? apiKeyHeader[0]
    : typeof apiKeyHeader === 'string'
    ? apiKeyHeader
    : undefined;
  const bodyApiKey =
    typeof bodyConfig?.apiKey === 'string' ? bodyConfig.apiKey : undefined;
  const cleanedApiKey = sanitizeApiKey(rawApiKey || bodyApiKey || '');
  const apiKey = cleanedApiKey || undefined;

  const model = typeof bodyConfig?.model === 'string' ? bodyConfig.model.trim() : undefined;
  const baseUrl = typeof bodyConfig?.baseUrl === 'string' ? bodyConfig.baseUrl.trim() : undefined;

  // Prefer unlimited JSON body keyPool so HTTP header size limits never drop keys.
  const bodyPool = sanitizeKeyPoolArray(bodyConfig?.keyPool, 500);
  const keyPool = bodyPool.length > 0 ? bodyPool : decodeKeyPoolHeader(headers['x-ai-key-pool']);

  const imageKeyPool = sanitizeKeyPoolArray(bodyConfig?.imageKeyPool, 500);
  const hasExplicitImageKeys =
    bodyConfig?.hasExplicitImageKeys === true ||
    keyPool.some((item) => item.useForImage === true) ||
    imageKeyPool.some((item) => item.useForImage === true);

  const modeHeader = Array.isArray(headers['x-ai-multi-mode'])
    ? headers['x-ai-multi-mode'][0]
    : headers['x-ai-multi-mode'];
  const rawMode = String(bodyConfig?.multiModelMode || modeHeader || 'failover').trim();
  const multiModelMode: MultiModelMode = rawMode === 'synthesize' ? 'synthesize' : 'failover';

  const rawProfile = String(bodyConfig?.taskProfile || headers['x-ai-task-profile'] || '').trim();
  const taskProfile: AITaskProfile | undefined =
    rawProfile === 'simple' ||
    rawProfile === 'coding' ||
    rawProfile === 'review' ||
    rawProfile === 'chat' ||
    rawProfile === 'roadmap' ||
    rawProfile === 'image'
      ? rawProfile
      : undefined;

  return {
    provider,
    model,
    baseUrl,
    apiKey,
    keyPool,
    ...(imageKeyPool.length > 0 ? { imageKeyPool } : {}),
    hasExplicitImageKeys,
    multiModelMode,
    taskProfile,
  };
}

const SERVER_GEMINI_PRIMARY = 'gemini-3.5-flash-lite';
const SERVER_GEMINI_FALLBACK = 'gemini-helium';
const PERSONAL_GEMINI_DEFAULT = 'gemini-3.5-flash-lite';
const PERSONAL_GEMINI_FALLBACK = 'gemini-helium';
const ANTHROPIC_DEFAULT_MODEL = 'claude-sonnet-5-6';
const OPENAI_DEFAULT_MODEL = 'gpt-6-luna';

// Cache cooldown when default server_gemini primary model hits 429/503/timeout
let serverPrimaryCooldownUntil = 0;

// In-memory per-key cooldown cache (keyed by SHA-256 fingerprint, never storing raw secrets)
const providerKeyCooldowns = new Map<string, { until: number; reason: string }>();

export function getCandidateCooldownKey(cfg: AIConfigInput): string {
  if (cfg.provider === 'server_gemini') {
    return `server_gemini::${cfg.model || 'default'}`;
  }
  const keyHash = crypto
    .createHash('sha256')
    .update(String(cfg.apiKey || ''))
    .digest('hex')
    .slice(0, 16);
  return `${cfg.provider}::${cfg.baseUrl || ''}::${cfg.model || ''}::${keyHash}`;
}

export function isFreeTierZeroQuotaError(err: unknown): boolean {
  const { combinedLower } = extractSdkErrorDetails(err);
  return (
    combinedLower.includes('limit: 0') ||
    combinedLower.includes('limit:0') ||
    combinedLower.includes('0 requests per day') ||
    (combinedLower.includes('free tier') &&
      (combinedLower.includes('rate limit') ||
        combinedLower.includes('quota') ||
        combinedLower.includes('limit') ||
        combinedLower.includes('exceeded') ||
        combinedLower.includes('upgrade your tier')))
  );
}

export function isHardQuotaOrBillingError(err: unknown): boolean {
  if (isFreeTierZeroQuotaError(err)) return true;
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  return (
    statusCode === 402 ||
    combinedLower.includes('insufficient_quota') ||
    combinedLower.includes('credit balance') ||
    combinedLower.includes('billing') ||
    combinedLower.includes('payment required') ||
    combinedLower.includes('prepayment') ||
    combinedLower.includes('exceeded your current quota')
  );
}

export function isBurstRateLimitError(err: unknown): boolean {
  if (isHardQuotaOrBillingError(err)) return false;
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  return (
    statusCode === 429 ||
    combinedLower.includes('rate limit') ||
    combinedLower.includes('resource_exhausted') ||
    combinedLower.includes('too many requests') ||
    combinedLower.includes('quota')
  );
}

export function isTransientServerError(err: unknown): boolean {
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  if (statusCode === 502 || statusCode === 503 || statusCode === 504 || statusCode === 529) {
    return true;
  }
  return (
    combinedLower.includes('high demand') ||
    combinedLower.includes('overloaded') ||
    combinedLower.includes('temporarily unavailable') ||
    combinedLower.includes('try again') ||
    combinedLower.includes('econnreset') ||
    combinedLower.includes('etimedout') ||
    combinedLower.includes('fetch failed')
  );
}

export function isParseOrEmptyResponseError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('ساختار json') ||
    msg.includes('پاسخ خالی') ||
    msg.includes('ناقص قطع شد') ||
    msg.includes('تصویری از سرویس دریافت نشد')
  );
}

export function classifyCooldownMs(err: unknown): number {
  if (isParseOrEmptyResponseError(err)) {
    return 0;
  }
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  if (
    statusCode === 401 ||
    statusCode === 403 ||
    combinedLower.includes('api_key_invalid') ||
    combinedLower.includes('api key not valid') ||
    combinedLower.includes('location is not supported') ||
    combinedLower.includes('permission_denied')
  ) {
    return 2 * 60 * 1000;
  }
  if (isHardQuotaOrBillingError(err)) {
    return 2 * 60 * 1000;
  }
  if (isBurstRateLimitError(err)) {
    return 10 * 1000;
  }
  return 8 * 1000;
}

export function markCandidateCooldown(cfg: AIConfigInput, err: unknown, durationMs?: number): void {
  const ttl = durationMs ?? classifyCooldownMs(err);
  if (ttl <= 0) return;
  const id = getCandidateCooldownKey(cfg);
  const msg = err instanceof Error ? err.message : String(err || 'خطا');
  providerKeyCooldowns.set(id, { until: Date.now() + ttl, reason: msg.slice(0, 120) });
}

export function clearCandidateCooldown(cfg: AIConfigInput): void {
  providerKeyCooldowns.delete(getCandidateCooldownKey(cfg));
}

export function isCandidateCoolingDown(cfg: AIConfigInput, now = Date.now()): boolean {
  const id = getCandidateCooldownKey(cfg);
  const entry = providerKeyCooldowns.get(id);
  if (!entry) return false;
  if (entry.until <= now) {
    providerKeyCooldowns.delete(id);
    return false;
  }
  return true;
}

/**
 * Keeps the user's exact Settings priority order for healthy keys while
 * moving temporarily rate-limited or failing keys to the back for fast responses.
 */
export function orderCandidatesByHealth<T extends { cfg: AIConfigInput }>(
  candidates: T[],
  now = Date.now()
): T[] {
  if (candidates.length <= 1) return candidates;
  const healthy: T[] = [];
  const cooled: T[] = [];
  for (const item of candidates) {
    if (isCandidateCoolingDown(item.cfg, now)) {
      cooled.push(item);
    } else {
      healthy.push(item);
    }
  }
  return healthy.length > 0 ? [...healthy, ...cooled] : candidates;
}

export function resetAllCandidateCooldowns(): void {
  providerKeyCooldowns.clear();
}

export interface ExtractedSdkError {
  statusCode?: number;
  statusText?: string;
  reason?: string;
  message: string;
  combinedLower: string;
}

export function extractSdkErrorDetails(rawErr: unknown): ExtractedSdkError {
  const errObj =
    rawErr && typeof rawErr === 'object' ? (rawErr as Record<string, unknown>) : undefined;
  const fallbackMsg = rawErr instanceof Error ? rawErr.message : String(rawErr || '');
  let statusCode: number | undefined;
  let statusText: string | undefined;
  let reason: string | undefined;
  let detailedMessage: string | undefined;

  if (errObj) {
    if (typeof errObj.statusCode === 'number') statusCode = errObj.statusCode;
    else if (typeof errObj.status === 'number') statusCode = errObj.status;

    const candidates: unknown[] = [];
    if (errObj.body !== undefined) {
      if (typeof errObj.body === 'string') {
        try {
          candidates.push(JSON.parse(errObj.body));
        } catch {
          const bodyText = errObj.body.trim();
          if (bodyText && !bodyText.startsWith('<')) detailedMessage = bodyText;
        }
      } else {
        candidates.push(errObj.body);
      }
    }
    if (errObj.error !== undefined) candidates.push(errObj.error);

    for (const candidate of candidates) {
      const root = Array.isArray(candidate) ? candidate[0] : candidate;
      if (!root || typeof root !== 'object') continue;
      const rootObj = root as Record<string, unknown>;
      const nestedErr =
        rootObj.error && typeof rootObj.error === 'object'
          ? (rootObj.error as Record<string, unknown>)
          : rootObj;

      if (!statusCode && typeof nestedErr.code === 'number') statusCode = nestedErr.code;
      if (!statusText && typeof nestedErr.status === 'string') statusText = nestedErr.status;
      if (!detailedMessage && typeof nestedErr.message === 'string' && nestedErr.message.trim()) {
        detailedMessage = nestedErr.message.trim();
      }
      if (!reason && Array.isArray(nestedErr.details)) {
        for (const d of nestedErr.details) {
          if (d && typeof d === 'object') {
            const dReason = (d as Record<string, unknown>).reason;
            if (typeof dReason === 'string' && dReason.trim()) {
              reason = dReason.trim();
              break;
            }
          }
        }
      }
    }
  }

  const rawClean = fallbackMsg.trim();
  const isOpaqueSdkMsg =
    rawClean.toLowerCase().includes('api error occurred') &&
    rawClean.toLowerCase().includes('httpmeta');
  const message =
    detailedMessage ||
    (isOpaqueSdkMsg
      ? statusCode
        ? `HTTP ${statusCode}`
        : 'Unknown API error'
      : rawClean);

  const combinedLower = [statusCode, statusText, reason, message, rawClean]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return { statusCode, statusText, reason, message, combinedLower };
}

export function formatProviderError(
  provider: AIProvider,
  model: string,
  rawErr: unknown
): Error {
  const details = extractSdkErrorDetails(rawErr);
  const { statusCode, message, combinedLower } = details;
  const shortDetail = message && message.length <= 220 ? message : `${message.slice(0, 220)}...`;

  if (
    combinedLower.includes('location is not supported') ||
    combinedLower.includes('user_location_not_supported') ||
    combinedLower.includes('unsupported_country_region_territory') ||
    combinedLower.includes('region is not supported')
  ) {
    return new Error(
      `این سرویس هوش مصنوعی درخواست را به دلیل موقعیت جغرافیایی/IP مسدود کرد (مشکل از کلید API شما نیست). برای استفاده روی سرور یا سیستم محلی باید از VPN یا پراکسی روی کشور مجاز استفاده کنید. (${shortDetail})`
    );
  }

  if (
    statusCode === 403 &&
    (combinedLower.includes('text/html') ||
      combinedLower.includes('<!doctype html') ||
      combinedLower.includes('<html'))
  ) {
    return new Error(
      `درخواست توسط فایروال گوگل/سرویس با صفحه HTML 403 مسدود شد (این خطا مربوط به لوکال‌هاست یا نامعتبر بودن کلید API نیست). معمولاً زمانی رخ می‌دهد که IP سیستم/سرور Node.js در کشور تحریم‌شده باشد یا IP فعلی VPN شما توسط سرویس محدود شده باشد؛ یک VPN روی حالت TUN (یا سرور خارج از ایران) با IP تمیز امتحان کنید.`
    );
  }

  if (
    combinedLower.includes('add a credit card') ||
    combinedLower.includes('free ai gateway credit') ||
    combinedLower.includes('ai-gateway?modal=add-credit-card')
  ) {
    return new Error(
      `اتصال به Vercel برقرار شد و کلید شما شناسایی شد، اما Vercel برای فعال‌سازی اعتبار رایگان AI Gateway ثبت کارت بانکی (Credit Card) در داشبورد خودش را الزامی کرده است. اگر کارت ندارید، می‌توانید از سرویس‌های رایگان بدون کارت مثل Gemini، Groq، OpenRouter (مدل‌های رایگان) یا Cerebras استفاده کنید. (${shortDetail})`
    );
  }

  if (
    combinedLower.includes('api_key_service_blocked') ||
    combinedLower.includes('api_key_ip_address_blocked') ||
    combinedLower.includes('api_key_http_referrer_blocked') ||
    combinedLower.includes('api has not been used') ||
    combinedLower.includes('service_disabled') ||
    combinedLower.includes('permission_denied') ||
    statusCode === 403
  ) {
    const googleHint =
      provider === 'gemini' || provider === 'server_gemini'
        ? ' اگر از Google AI Studio استفاده می‌کنید، یک کلید جدید بدون محدودیت بسازید و مطمئن شوید Generative Language API فعال است.'
        : '';
    return new Error(
      `کلید API شما به دلیل محدودیت‌های دسترسی (IP، دامنه، غیرفعال بودن API یا محدودیت سطح حساب) اجازه استفاده ندارد.${googleHint} (${shortDetail})`
    );
  }

  if (
    combinedLower.includes('insufficient_quota') ||
    combinedLower.includes('credit balance') ||
    combinedLower.includes('billing') ||
    combinedLower.includes('payment required') ||
    combinedLower.includes('prepayment') ||
    statusCode === 402
  ) {
    return new Error(
      `اعتبار/Billing حساب برای این کلید یا مدل فعال نیست یا تمام شده است. تنظیمات صورت‌حساب سرویس را بررسی کنید یا از مدل رایگان‌تر استفاده کنید. (${shortDetail})`
    );
  }

  if (
    (statusCode === 404 ||
      combinedLower.includes('not found') ||
      combinedLower.includes('no longer available') ||
      combinedLower.includes('model_not_found') ||
      combinedLower.includes('does not exist') ||
      combinedLower.includes('invalid model') ||
      combinedLower.includes('unknown model') ||
      combinedLower.includes('not supported for')) &&
    (combinedLower.includes('model') || statusCode === 404)
  ) {
    const hint =
      provider === 'gemini' || provider === 'server_gemini'
        ? ' نام مدل را خالی بگذارید یا از gemini-3.5-flash-lite / gemini-helium استفاده کنید.'
        : provider === 'anthropic'
        ? ' نام مدل را خالی بگذارید یا از claude-sonnet-5-6 / claude-haiku-5-5 استفاده کنید.'
        : provider === 'openai'
        ? ' نام مدل را خالی بگذارید یا از gpt-6-luna / gpt-5.4-mini / gpt-6.1-sol استفاده کنید.'
        : ' نام مدل را بررسی کنید یا خالی بگذارید تا مدل فعال پیش‌فرض انتخاب شود.';
    return new Error(`مدل «${model}» در دسترس نیست یا برای این کلید پشتیبانی نمی‌شود.${hint} (${shortDetail})`);
  }

  if (
    combinedLower.includes('api_key_invalid') ||
    combinedLower.includes('api key not valid') ||
    combinedLower.includes('invalid api key') ||
    combinedLower.includes('incorrect api key') ||
    combinedLower.includes('wrong api key') ||
    combinedLower.includes('invalid x-api-key') ||
    combinedLower.includes('authentication_error') ||
    combinedLower.includes('authentication fail') ||
    combinedLower.includes('unauthorized') ||
    statusCode === 401
  ) {
    return new Error(
      provider === 'server_gemini'
        ? 'کلید GEMINI_API_KEY روی سرور نامعتبر است. می‌توانید در بخش تنظیمات کلید شخصی Gemini خود را وارد کنید.'
        : `کلید API توسط سرویس رد شد (نامعتبر یا منقضی است). مطمئن شوید سرویس درستی انتخاب شده، کلید را کامل و بدون فاصله/گیومه کپی کرده‌اید، و اگر کلید را همین الان ساخته‌اید حدود ۱ دقیقه صبر کنید و دوباره تست بگیرید. (${shortDetail})`
    );
  }

  if (isFreeTierZeroQuotaError(rawErr)) {
    const isImageModel = /image|imagen|banana/i.test(model);
    return new Error(
      isImageModel
        ? `مدل تولید تصویر «${model}» در پلن رایگان (Free Tier) سهمیه صفر دارد. برای فعال شدن تولید تصویر، یک کلید Gemini دارای اعتبار/Billing فعال انتخاب کنید.`
        : `مدل «${model}» در پلن رایگان (Free Tier) سهمیه ندارد. یک کلید دارای اعتبار/Billing فعال انتخاب کنید یا از مدل رایگان مثل gemini-3.5-flash-lite استفاده کنید.`
    );
  }

  if (
    statusCode === 429 ||
    combinedLower.includes('429') ||
    combinedLower.includes('rate limit') ||
    combinedLower.includes('resource_exhausted') ||
    combinedLower.includes('quota')
  ) {
    const isImageModel = /image|imagen|banana/i.test(model);
    return new Error(
      isImageModel
        ? `سقف درخواست (Rate Limit / Quota) برای مدل تصویرساز «${model}» پر شده است. کمی بعد دوباره تلاش کنید یا کلید Gemini دارای اعتبار (Billing) دیگری اضافه کنید.`
        : `سقف درخواست (Rate Limit / Quota) برای مدل «${model}» پر شده است. کمی بعد دوباره تلاش کنید یا از کلید/مدل دیگری (مثل gemini-3.5-flash-lite) استفاده کنید.`
    );
  }

  if (
    statusCode === 503 ||
    combinedLower.includes('503') ||
    combinedLower.includes('high demand') ||
    combinedLower.includes('overloaded') ||
    combinedLower.includes('unavailable')
  ) {
    return new Error(
      `سرویس برای مدل «${model}» موقتاً شلوغ است (503). چند لحظه بعد دوباره تلاش کنید یا مدل را تغییر دهید.`
    );
  }

  if (
    combinedLower.includes('timed out') ||
    combinedLower.includes('timeout') ||
    combinedLower.includes('abort')
  ) {
    return new Error(
      `پاسخ مدل «${model}» بیش از حد طول کشید (Timeout). لطفاً دوباره امتحان کنید یا در تنظیمات مدل سریع‌تر (مثل gemini-3.5-flash-lite) انتخاب کنید.`
    );
  }

  return new Error(
    `خطا در ارتباط با سرویس هوش مصنوعی${statusCode ? ` (${statusCode})` : ''}: ${shortDetail}`
  );
}

function isRetryableGeminiError(err: unknown): boolean {
  if (isFreeTierZeroQuotaError(err)) return false;
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  if (statusCode === 429 || statusCode === 503 || statusCode === 404) return true;
  if (
    combinedLower.includes('api_key_invalid') ||
    combinedLower.includes('api key not valid') ||
    combinedLower.includes('location is not supported') ||
    combinedLower.includes('permission_denied')
  ) {
    return false;
  }
  return (
    combinedLower.includes('rate limit') ||
    combinedLower.includes('quota') ||
    combinedLower.includes('resource_exhausted') ||
    combinedLower.includes('high demand') ||
    combinedLower.includes('overloaded') ||
    combinedLower.includes('timed out') ||
    combinedLower.includes('timeout') ||
    combinedLower.includes('abort') ||
    combinedLower.includes('not found') ||
    combinedLower.includes('no longer available') ||
    combinedLower.includes('invalid model') ||
    combinedLower.includes('unknown model')
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerVal: string | null): number {
  if (!headerVal) return 0;
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs > 0) {
    return Math.min(secs * 1000, 4500);
  }
  return 0;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function validateApiKeyMatchesProvider(provider: AIProvider, apiKey: string): void {
  const trimmed = apiKey.trim();
  if (trimmed.startsWith('ghp_') || trimmed.startsWith('github_pat_')) {
    throw new Error(
      'کلیدی که وارد کرده‌اید یک توکن گیت‌هاب است، نه کلید هوش مصنوعی. آن را در کادر «توکن گیت‌هاب» وارد کنید.'
    );
  }
  if (provider === 'gemini' && trimmed.startsWith('sk-or-')) {
    throw new Error(
      'کلید واردشده متعلق به OpenRouter است. گزینه «سرویس دلخواه (OpenAI-Compatible)» با آدرس https://openrouter.ai/api/v1 را انتخاب کنید.'
    );
  }
  if (provider === 'gemini' && trimmed.startsWith('gsk_')) {
    throw new Error(
      'کلید واردشده متعلق به Groq است. گزینه «سرویس دلخواه (OpenAI-Compatible)» با آدرس https://api.groq.com/openai/v1 را انتخاب کنید.'
    );
  }
  if (provider === 'gemini' && trimmed.startsWith('vck_')) {
    throw new Error(
      'کلید واردشده متعلق به Vercel AI Gateway است. گزینه «سرویس دلخواه» با آدرس https://ai-gateway.vercel.sh/v1 را انتخاب کنید.'
    );
  }
  if (provider === 'gemini' && trimmed.startsWith('sk-')) {
    throw new Error(
      'کلیدی که وارد کرده‌اید با sk- شروع می‌شود (احتمالاً کلید OpenAI/Anthropic/DeepSeek است، نه Gemini). کلید Google AI Studio باید با AIza شروع شود یا سرویس درست را انتخاب کنید.'
    );
  }
  if ((provider === 'openai' || provider === 'anthropic') && trimmed.startsWith('AIza')) {
    throw new Error(
      'کلیدی که وارد کرده‌اید متعلق به Google Gemini است (با AIza شروع می‌شود). لطفاً گزینه «Gemini (کلید API شخصی)» را انتخاب کنید.'
    );
  }
  if (provider === 'openai' && trimmed.startsWith('sk-ant-')) {
    throw new Error(
      'کلیدی که وارد کرده‌اید متعلق به Anthropic (Claude) است. لطفاً گزینه «Anthropic (Claude)» را انتخاب کنید.'
    );
  }
  if ((provider === 'openai' || provider === 'anthropic') && trimmed.startsWith('sk-or-')) {
    throw new Error(
      'کلید واردشده متعلق به OpenRouter است. لطفاً گزینه «سرویس دلخواه» با آدرس https://openrouter.ai/api/v1 را انتخاب کنید.'
    );
  }
  if ((provider === 'openai' || provider === 'anthropic') && trimmed.startsWith('gsk_')) {
    throw new Error(
      'کلید واردشده متعلق به Groq است. لطفاً گزینه «سرویس دلخواه» با آدرس https://api.groq.com/openai/v1 را انتخاب کنید.'
    );
  }
  if ((provider === 'openai' || provider === 'anthropic') && trimmed.startsWith('vck_')) {
    throw new Error(
      'کلید واردشده متعلق به Vercel AI Gateway است. لطفاً گزینه «سرویس دلخواه» با آدرس https://ai-gateway.vercel.sh/v1 را انتخاب کنید.'
    );
  }
}

function extractGeminiOutputText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as {
    output_text?: string;
    outputs?: Array<{ type?: string; text?: string }>;
  };
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj.outputs)) {
    const joined = obj.outputs
      .filter((o) => o && typeof o.text === 'string')
      .map((o) => o.text)
      .join('')
      .trim();
    if (joined) return joined;
  }
  return '';
}

function extractErrorMessageFromJson(data: unknown, fallback: string): string {
  if (!data || typeof data !== 'object') return fallback;
  const obj = data as { error?: unknown; message?: unknown };
  if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim();
  if (obj.error && typeof obj.error === 'object') {
    const inner = obj.error as { message?: unknown };
    if (typeof inner.message === 'string' && inner.message.trim()) return inner.message.trim();
  }
  if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
  return fallback;
}

export async function runSingleAIText(params: {
  config: AIConfigInput;
  systemInstruction: string;
  messages: ChatMessageInput[];
  jsonMode?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const { config, systemInstruction, messages, jsonMode, timeoutMs = 90_000 } = params;

  if (config.provider === 'server_gemini' || config.provider === 'gemini') {
    const apiKey =
      config.provider === 'gemini'
        ? config.apiKey?.trim()
        : process.env.GEMINI_API_KEY?.trim();

    if (!apiKey) {
      throw new Error(
        config.provider === 'gemini'
          ? 'کلید Gemini API شخصی وارد نشده است. آن را در بخش تنظیمات هوش مصنوعی وارد کنید.'
          : 'کلید پیش‌فرض GEMINI_API_KEY روی سرور تنظیم نشده است. می‌توانید در بخش تنظیمات کلید شخصی خود را وارد کنید.'
      );
    }

    if (config.provider === 'gemini') {
      validateApiKeyMatchesProvider('gemini', apiKey);
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: Math.max(10_000, timeoutMs),
        ...(config.provider === 'server_gemini'
          ? { headers: { 'User-Agent': 'aistudio-build' } }
          : {}),
      },
    });

    const explicitModel = config.model?.trim() || '';
    let candidateModels: string[];
    if (explicitModel) {
      candidateModels = [explicitModel];
    } else if (config.provider === 'server_gemini') {
      candidateModels =
        Date.now() < serverPrimaryCooldownUntil
          ? [SERVER_GEMINI_FALLBACK, SERVER_GEMINI_PRIMARY]
          : [SERVER_GEMINI_PRIMARY, SERVER_GEMINI_FALLBACK];
    } else {
      candidateModels = [PERSONAL_GEMINI_DEFAULT, PERSONAL_GEMINI_FALLBACK];
    }

    const normalizedMessages = messages.map((m) => ({
      role: m.role,
      content: String(m.content || ''),
      attachments: sanitizeAttachments(m.attachments),
    }));

    const hasMediaAttachment = normalizedMessages.some((m) =>
      m.attachments.some((a) => a.kind === 'image' || a.kind === 'pdf')
    );

    const conversationText = normalizedMessages
      .map((m) => {
        const text = buildTextWithTextAttachments(m.content, m.attachments);
        const mediaNote = m.attachments
          .filter((a) => a.kind === 'image' || a.kind === 'pdf')
          .map((a) => `[پیوست ${a.kind === 'image' ? 'تصویر' : 'PDF'}: ${a.name}]`)
          .join(' ');
        return `${m.role === 'user' ? 'کاربر' : 'دستیار'}:\n${[text, mediaNote].filter(Boolean).join('\n')}`;
      })
      .join('\n\n---\n\n');

    let geminiInput:
      | string
      | Array<
          | { type: 'text'; text: string }
          | { type: 'image'; mime_type: string; data: string }
          | { type: 'document'; mime_type: string; data: string }
        > = conversationText;

    if (hasMediaAttachment) {
      const blocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
      > = [{ type: 'text', text: conversationText }];

      // Attach binary image/PDF parts (prioritize recent messages up to 30 total media items)
      const mediaItems: SanitizedAttachment[] = [];
      for (let i = normalizedMessages.length - 1; i >= 0 && mediaItems.length < 30; i--) {
        const m = normalizedMessages[i];
        for (let j = m.attachments.length - 1; j >= 0 && mediaItems.length < 30; j--) {
          const att = m.attachments[j];
          if ((att.kind === 'image' || att.kind === 'pdf') && att.data) {
            mediaItems.unshift(att);
          }
        }
      }

      mediaItems.forEach((att, idx) => {
        if (!att.data) return;
        const label = `[${att.kind === 'image' ? 'تصویر' : 'PDF'} شماره ${idx + 1}: ${att.name}]`;
        blocks.push({ type: 'text', text: label });
        if (att.kind === 'image') {
          blocks.push({ type: 'image', mime_type: att.mimeType, data: att.data });
        } else if (att.kind === 'pdf') {
          blocks.push({ type: 'document', mime_type: 'application/pdf', data: att.data });
        }
      });
      geminiInput = blocks;
    }

    let lastError: unknown = null;
    for (let i = 0; i < candidateModels.length; i++) {
      const modelName = candidateModels[i];
      for (let transientAttempt = 0; transientAttempt < 3; transientAttempt++) {
        try {
          const interaction = await withTimeout(
            ai.interactions.create({
              model: modelName,
              system_instruction: systemInstruction,
              input: geminiInput,
              store: false,
              ...(jsonMode
                ? {
                    response_format: {
                      type: 'text' as const,
                      mime_type: 'application/json',
                    },
                  }
                : {}),
            }),
            timeoutMs,
            modelName
          );

          const text = extractGeminiOutputText(interaction);
          if (!text) {
            throw new Error('پاسخ خالی از هوش مصنوعی دریافت شد.');
          }
          return text;
        } catch (err) {
          lastError = err;
          if (
            transientAttempt < 2 &&
            (isBurstRateLimitError(err) || isTransientServerError(err))
          ) {
            await sleepMs(1000 * (transientAttempt + 1));
            continue;
          }
          const canRetry = i < candidateModels.length - 1 && isRetryableGeminiError(err);
          if (canRetry) {
            if (config.provider === 'server_gemini' && modelName === SERVER_GEMINI_PRIMARY) {
              serverPrimaryCooldownUntil = Date.now() + 15 * 1000;
            }
            break;
          }
          throw formatProviderError(config.provider, modelName, err);
        }
      }
    }
    throw formatProviderError(
      config.provider,
      candidateModels[candidateModels.length - 1],
      lastError
    );
  }

  const normalizedMessages = messages.map((m) => ({
    role: m.role,
    content: String(m.content || ''),
    attachments: sanitizeAttachments(m.attachments),
  }));

  if (config.provider === 'anthropic') {
    const apiKey = config.apiKey?.trim();
    if (!apiKey) {
      throw new Error('کلید API آنتروپیک (Claude) وارد نشده است.');
    }
    validateApiKeyMatchesProvider('anthropic', apiKey);
    const model = config.model?.trim() || ANTHROPIC_DEFAULT_MODEL;
    const anthropicMessages = normalizedMessages.map((m) => {
      const hasBinary = m.attachments.some((a) => (a.kind === 'image' || a.kind === 'pdf') && a.data);
      const text = buildTextWithTextAttachments(m.content, m.attachments);
      if (!hasBinary || m.role !== 'user') {
        return { role: m.role, content: text };
      }
      const contentBlocks: Array<Record<string, unknown>> = [];
      let mediaIdx = 0;
      for (const att of m.attachments) {
        if (att.kind === 'image' && att.data) {
          mediaIdx += 1;
          contentBlocks.push({ type: 'text', text: `[تصویر شماره ${mediaIdx}: ${att.name}]` });
          contentBlocks.push({
            type: 'image',
            source: { type: 'base64', media_type: att.mimeType, data: att.data },
          });
        } else if (att.kind === 'pdf' && att.data) {
          mediaIdx += 1;
          contentBlocks.push({ type: 'text', text: `[PDF شماره ${mediaIdx}: ${att.name}]` });
          contentBlocks.push({
            type: 'document',
            source: { type: 'base64', media_type: 'application/pdf', data: att.data },
          });
        }
      }
      contentBlocks.push({ type: 'text', text });
      return { role: m.role, content: contentBlocks };
    });

    const callAnthropic = async (maxTokens: number) => {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          system: systemInstruction,
          messages: anthropicMessages,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        content?: Array<{ type: string; text?: string }>;
        error?: unknown;
      };
      return { res, data };
    };

    let maxTokens = 16_384;
    let lastAnthropicErr: Error | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { res, data } = await callAnthropic(maxTokens);
      if (res.ok) {
        const text = (data.content || [])
          .filter((c) => c.type === 'text' && c.text)
          .map((c) => c.text)
          .join('')
          .trim();
        if (!text) throw new Error('پاسخ خالی از Claude دریافت شد.');
        return text;
      }
      const rawMsg = extractErrorMessageFromJson(data, `خطا در ارتباط با Claude (${res.status})`);
      if (
        res.status === 400 &&
        maxTokens > 8192 &&
        rawMsg.toLowerCase().includes('max_tokens')
      ) {
        maxTokens = 8192;
        continue;
      }
      const wrapped = Object.assign(new Error(`${res.status} ${rawMsg}`), { statusCode: res.status });
      lastAnthropicErr = formatProviderError('anthropic', model, wrapped);
      if (
        attempt < 2 &&
        (res.status === 429 || res.status === 529 || res.status === 503 || res.status === 502) &&
        !isHardQuotaOrBillingError(wrapped)
      ) {
        const waitMs = parseRetryAfterMs(res.headers.get('retry-after')) || 1200 * (attempt + 1);
        await sleepMs(waitMs);
        continue;
      }
      throw lastAnthropicErr;
    }
    throw lastAnthropicErr || new Error('خطا در ارتباط با Claude.');
  }

  // OpenAI or OpenAI-compatible custom HTTPS endpoint
  const apiKey = config.apiKey?.trim();
  if (!apiKey) {
    throw new Error('کلید API سرویس هوش مصنوعی انتخاب‌شده وارد نشده است.');
  }
  if (config.provider === 'openai') {
    validateApiKeyMatchesProvider('openai', apiKey);
  }
  const base =
    config.provider === 'openai'
      ? 'https://api.openai.com/v1'
      : validateCustomBaseUrl(config.baseUrl);
  if (config.provider === 'custom') {
    await validateSafePublicUrl(base);
  }
  const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  const model = config.model?.trim() || (
    base.includes('api.groq.com')
      ? 'openai/gpt-oss-120b'
      : base.includes('openrouter.ai')
      ? 'openrouter/free'
      : base.includes('api.deepseek.com')
      ? 'deepseek-flash'
      : base.includes('ai-gateway.vercel.sh')
      ? 'openai/gpt-oss-120b'
      : base.includes('api.cerebras.ai')
      ? 'gpt-oss-120b'
      : base.includes('api.sambanova.ai')
      ? 'gpt-oss-120b'
      : base.includes('freemodel.in')
      ? 'gpt-6-luna'
      : OPENAI_DEFAULT_MODEL
  );

  // Auto-upgrade retired/deprecated default models & provide safe per-provider fallbacks
  const modelCandidates: string[] = (() => {
    const out: string[] = [];
    const add = (m: string) => {
      if (m && !out.includes(m)) out.push(m);
    };
    const lower = model.toLowerCase();
    if (base.includes('api.groq.com')) {
      if (lower === 'llama-3.3-70b-versatile' || lower === 'llama-3.1-8b-instant') {
        add('openai/gpt-oss-120b');
        add('openai/gpt-oss-20b');
        add('qwen/qwen3.8-27b');
      } else {
        add(model);
        add('openai/gpt-oss-120b');
        add('openai/gpt-oss-20b');
        add('qwen/qwen3.8-27b');
      }
      return out;
    }
    if (base.includes('openrouter.ai')) {
      if (lower === 'google/gemini-2.0-flash-exp:free') {
        add('openrouter/free');
      } else {
        add(model);
        add('openrouter/free');
      }
      return out;
    }
    if (base.includes('api.deepseek.com')) {
      if (lower === 'deepseek-chat' || lower === 'deepseek-reasoner') {
        add('deepseek-flash');
        add('deepseek-v4-pro');
        add(model);
      } else {
        add(model);
        add('deepseek-flash');
        add('deepseek-v4-pro');
      }
      return out;
    }
    if (base.includes('ai-gateway.vercel.sh')) {
      add(model);
      add('openai/gpt-oss-120b');
      add('google/gemini-3.5-flash-lite');
      return out;
    }
    if (base.includes('api.cerebras.ai')) {
      add(model);
      add('gpt-oss-120b');
      add('qwen-3.8-27b');
      add('inkling-2-small');
      return out;
    }
    if (base.includes('api.sambanova.ai')) {
      add(model);
      add('gpt-oss-120b');
      add('gemma-4-31B-it');
      add('GLM-5.3');
      return out;
    }
    if (base.includes('freemodel.in')) {
      add(model);
      add('gpt-6-luna');
      add('deepseek-v4-flash');
      add('glm-5.3-flash');
      return out;
    }
    if (base.includes('api.openai.com')) {
      add(model);
      add('gpt-6-luna');
      add('gpt-5.4-mini');
      add('gpt-6.1-sol');
      return out;
    }
    add(model);
    return out;
  })();

  const openAIMessages = normalizedMessages.map((m) => {
    const images = m.attachments.filter((a) => a.kind === 'image' && a.data);
    const pdfNotes = m.attachments
      .filter((a) => a.kind === 'pdf')
      .map((a) => `[فایل PDF پیوست‌شده: ${a.name} — برای خواندن مستقیم PDF از Gemini یا Claude استفاده کنید.]`)
      .join('\n');
    const text = [buildTextWithTextAttachments(m.content, m.attachments), pdfNotes]
      .filter(Boolean)
      .join('\n');

    if (images.length === 0 || m.role !== 'user') {
      return { role: m.role, content: text };
    }
    return {
      role: m.role,
      content: [
        { type: 'text', text },
        ...images.flatMap((img, idx) => [
          { type: 'text', text: `[تصویر شماره ${idx + 1}: ${img.name}]` },
          {
            type: 'image_url',
            image_url: { url: `data:${img.mimeType};base64,${img.data}`, detail: 'high' },
          },
        ]),
      ],
    };
  });

  const openAITextOnlyMessages = normalizedMessages.map((m) => {
    const imgNotes = m.attachments
      .filter((a) => a.kind === 'image')
      .map((a) => `[تصویر پیوست‌شده توسط کاربر: ${a.name}]`)
      .join('\n');
    const pdfNotes = m.attachments
      .filter((a) => a.kind === 'pdf')
      .map((a) => `[فایل PDF پیوست‌شده: ${a.name}]`)
      .join('\n');
    const text = [buildTextWithTextAttachments(m.content, m.attachments), imgNotes, pdfNotes]
      .filter(Boolean)
      .join('\n');
    return { role: m.role, content: text };
  });

  const hasAnyImageBlock = normalizedMessages.some(
    (m) => m.role === 'user' && m.attachments.some((a) => a.kind === 'image' && a.data)
  );

  const callOpenAICompatible = async (
    candidateModel: string,
    useJsonFormat: boolean,
    forceTextOnly = false
  ) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model: candidateModel,
        messages: [
          { role: 'system', content: systemInstruction },
          ...(forceTextOnly ? openAITextOnlyMessages : openAIMessages),
        ],
        ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: unknown;
    };
    return { res, data };
  };

  let lastModelErr: unknown = null;
  for (let i = 0; i < modelCandidates.length; i++) {
    const candidateModel = modelCandidates[i];
    for (let attempt = 0; attempt < 3; attempt++) {
      let useTextOnlyFallback = false;
      let { res, data } = await callOpenAICompatible(candidateModel, Boolean(jsonMode), false);
      if (!res.ok && hasAnyImageBlock && (res.status === 400 || res.status === 422)) {
        const msg = extractErrorMessageFromJson(data, '').toLowerCase();
        if (
          msg.includes('image') ||
          msg.includes('vision') ||
          msg.includes('multimodal') ||
          msg.includes('content must be a string') ||
          msg.includes('must be string') ||
          msg.includes('image_url') ||
          msg.includes('array')
        ) {
          useTextOnlyFallback = true;
          ({ res, data } = await callOpenAICompatible(candidateModel, Boolean(jsonMode), true));
        }
      }
      if (!res.ok && jsonMode && (res.status === 400 || res.status === 422)) {
        const msg = extractErrorMessageFromJson(data, '').toLowerCase();
        if (
          msg.includes('response_format') ||
          msg.includes('json_object') ||
          msg.includes('json mode') ||
          msg.includes('structured') ||
          msg.includes('not supported')
        ) {
          ({ res, data } = await callOpenAICompatible(candidateModel, false, useTextOnlyFallback));
        }
      }

      if (res.ok) {
        const text = data.choices?.[0]?.message?.content?.trim();
        if (!text) throw new Error('پاسخ خالی از سرویس هوش مصنوعی دریافت شد.');
        return text;
      }

      const rawMsg = extractErrorMessageFromJson(data, `خطا در ارتباط با سرویس هوش مصنوعی (${res.status})`);
      const lowerErr = rawMsg.toLowerCase();
      const wrapped = Object.assign(new Error(`${res.status} ${rawMsg}`), { statusCode: res.status });
      lastModelErr = formatProviderError(config.provider, candidateModel, wrapped);

      if (
        attempt < 2 &&
        (res.status === 429 || res.status === 503 || res.status === 502 || res.status === 504) &&
        !isHardQuotaOrBillingError(wrapped)
      ) {
        const waitMs = parseRetryAfterMs(res.headers.get('retry-after')) || 1200 * (attempt + 1);
        await sleepMs(waitMs);
        continue;
      }

      const isModelError =
        res.status === 404 ||
        lowerErr.includes('decommission') ||
        lowerErr.includes('deprecated') ||
        lowerErr.includes('model_not_found') ||
        lowerErr.includes('no endpoints found') ||
        lowerErr.includes('does not exist') ||
        lowerErr.includes('invalid model') ||
        (res.status === 400 && lowerErr.includes('model'));

      if (isModelError && i < modelCandidates.length - 1) {
        break;
      }
      throw lastModelErr;
    }
  }

  throw lastModelErr instanceof Error
    ? lastModelErr
    : new Error('پاسخ معتبری از سرویس هوش مصنوعی دریافت نشد.');
}

export function buildProviderCandidates(config: AIConfigInput): Array<{ label: string; cfg: AIConfigInput }> {
  const candidates: Array<{ label: string; cfg: AIConfigInput }> = [];
  const seen = new Set<string>();

  const pushUnique = (label: string, cfg: AIConfigInput) => {
    const keySig =
      cfg.provider === 'server_gemini'
        ? `server_gemini::${cfg.model || 'default'}`
        : `${cfg.provider}::${cfg.baseUrl || ''}::${cfg.model || ''}::${(cfg.apiKey || '').slice(0, 12)}::${(cfg.apiKey || '').slice(-4)}`;
    if (seen.has(keySig)) return;
    seen.add(keySig);
    candidates.push({ label, cfg: { ...cfg, keyPool: undefined } });
  };

  const pool = config.keyPool || [];
  const profile: AITaskProfile = config.taskProfile || 'simple';

  // Detect image-only keys so text/code/review/roadmap/chat calls never burn their quota.
  const imageOnlyKeySigs = new Set<string>();
  const imageOnlyRawKeys = new Set<string>();
  const allKnownPool = [...pool, ...(config.imageKeyPool || [])];
  for (const item of allKnownPool) {
    const trimmedItemKey = item.apiKey?.trim() || '';
    if (trimmedItemKey && isKeyImageOnly(item)) {
      imageOnlyKeySigs.add(`${item.provider}::${trimmedItemKey}`);
      if (trimmedItemKey.length >= 12) {
        imageOnlyRawKeys.add(trimmedItemKey);
      }
    }
  }
  const trimmedActiveKey = config.apiKey?.trim() || '';
  const activeIsImageOnly =
    config.provider !== 'server_gemini' &&
    Boolean(trimmedActiveKey) &&
    (imageOnlyKeySigs.has(`${config.provider}::${trimmedActiveKey}`) ||
      imageOnlyRawKeys.has(trimmedActiveKey));

  const textPool = pool.filter((k) => {
    const tk = k.apiKey?.trim() || '';
    if (!tk) return false;
    if (isKeyImageOnly(k)) return false;
    if (imageOnlyKeySigs.has(`${k.provider}::${tk}`) || imageOnlyRawKeys.has(tk)) return false;
    return true;
  });
  const matchedPool = textPool.filter((k) => isKeyEnabledForProfile(k, profile));
  const fallbackPool = textPool.filter((k) => !isKeyEnabledForProfile(k, profile));

  const pushPoolItem = (item: AIKeyPoolItem) => {
    if (!item.apiKey) return;
    pushUnique(
      item.label || `${item.provider}${item.model ? ` / ${item.model}` : ''}`,
      {
        provider: item.provider,
        apiKey: item.apiKey,
        model: item.model,
        baseUrl: item.baseUrl,
      }
    );
  };

  const pushActiveIfAllowed = () => {
    if (activeIsImageOnly) return;
    if (config.provider !== 'server_gemini' && !trimmedActiveKey) return;
    pushUnique(
      config.provider === 'server_gemini'
        ? 'Gemini (پیش‌فرض)'
        : `${config.provider}${config.model ? ` / ${config.model}` : ''}`,
      config
    );
  };

  // For specialized profiles with assigned keys, honor exact user priority order first,
  // then active key, then remaining non-image-only pool keys as automatic failover backups.
  const isSpecializedProfile =
    profile === 'coding' || profile === 'review' || profile === 'roadmap' || profile === 'chat';

  if (isSpecializedProfile && matchedPool.length > 0) {
    for (const item of matchedPool) {
      pushPoolItem(item);
    }
    pushActiveIfAllowed();
    for (const item of fallbackPool) {
      pushPoolItem(item);
    }
  } else {
    pushActiveIfAllowed();
    for (const item of matchedPool) {
      pushPoolItem(item);
    }
    for (const item of fallbackPool) {
      pushPoolItem(item);
    }
  }

  // Always keep server_gemini as a last-resort backup when configured on the server
  if (config.provider !== 'server_gemini' && process.env.GEMINI_API_KEY?.trim()) {
    pushUnique('Gemini (پشتیبان سرور)', { provider: 'server_gemini' });
  }

  return orderCandidatesByHealth(candidates);
}

export interface AIAttemptTrace {
  label: string;
  ok: boolean;
  reason?: string;
}

export interface MultiModelResult {
  text: string;
  modelsUsed: string[];
  attempts?: AIAttemptTrace[];
}

export async function runAITextWithMeta(params: {
  config: AIConfigInput;
  systemInstruction: string;
  messages: ChatMessageInput[];
  jsonMode?: boolean;
  timeoutMs?: number;
  allowCouncil?: boolean;
  disableFallback?: boolean;
}): Promise<MultiModelResult> {
  if (params.disableFallback) {
    const label =
      params.config.provider === 'server_gemini'
        ? 'Gemini (پیش‌فرض)'
        : `${params.config.provider}${params.config.model ? ` / ${params.config.model}` : ''}`;
    const text = await runSingleAIText({
      config: { ...params.config, keyPool: undefined },
      systemInstruction: params.systemInstruction,
      messages: params.messages,
      jsonMode: params.jsonMode,
      timeoutMs: params.timeoutMs,
    });
    clearCandidateCooldown(params.config);
    return { text, modelsUsed: [label], attempts: [{ label, ok: true }] };
  }

  const candidates = buildProviderCandidates(params.config);
  if (candidates.length === 0) {
    const hasOnlyImageKeys =
      (params.config.imageKeyPool || []).some((k) => k.apiKey?.trim() && isKeyImageOnly(k)) ||
      (params.config.keyPool || []).some((k) => k.apiKey?.trim() && isKeyImageOnly(k));
    if (hasOnlyImageKeys) {
      throw new Error(
        'کلید(های) فعلی فقط برای تولید تصویر تنظیم شده‌اند و در چت و کارهای متنی استفاده نمی‌شوند. یک کلید متنی دیگر برای چت/کدنویسی در استخر کلیدها اضافه یا فعال کنید.'
      );
    }
    throw new Error('هیچ کلید هوش مصنوعی فعالی برای پاسخ متنی تنظیم نشده است.');
  }
  const attempts: AIAttemptTrace[] = [];
  const useCouncil =
    params.allowCouncil === true &&
    params.config.multiModelMode === 'synthesize' &&
    candidates.length >= 2;

  if (useCouncil) {
    const targetSuccesses = Math.min(3, candidates.length);
    const successes: Array<{ label: string; cfg: AIConfigInput; text: string }> = [];
    let cursor = 0;
    const draftTimeout = Math.max(params.timeoutMs ?? 90_000, 90_000);

    // Pull replacement candidates automatically whenever an AI hits a rate limit or fails.
    while (successes.length < targetSuccesses && cursor < candidates.length) {
      const needed = targetSuccesses - successes.length;
      const batch = candidates.slice(cursor, cursor + needed);
      cursor += batch.length;

      const settled = await Promise.allSettled(
        batch.map((entry) =>
          runSingleAIText({
            config: entry.cfg,
            systemInstruction: params.systemInstruction,
            messages: params.messages,
            jsonMode: params.jsonMode,
            timeoutMs: draftTimeout,
          }).then((text) => ({ label: entry.label, cfg: entry.cfg, text }))
        )
      );

      for (let i = 0; i < settled.length; i += 1) {
        const res = settled[i];
        const entry = batch[i];
        if (res.status === 'fulfilled') {
          clearCandidateCooldown(entry.cfg);
          attempts.push({ label: entry.label, ok: true });
          successes.push(res.value);
        } else {
          markCandidateCooldown(entry.cfg, res.reason);
          const msg = res.reason instanceof Error ? res.reason.message : 'خطا';
          attempts.push({ label: entry.label, ok: false, reason: msg.slice(0, 120) });
        }
      }
    }

    if (successes.length >= 2) {
      const synthesisPrompt = [
        'پاسخ‌های زیر از چند کلید/مدل هوش مصنوعی مختلف به صورت همزمان تولید شده‌اند.',
        'وظیفه تو ترکیب بهترین نکات، دقیق‌ترین فایل‌ها، و حذف خطاها یا تناقض‌ها در **یک پاسخ نهایی یکپارچه و برتر** است.',
        params.jsonMode
          ? 'خروجی نهایی باید دقیقاً همان ساختار JSON خواسته‌شده و کاملاً معتبر باشد (بدون هیچ متن اضافه‌ای بیرون از JSON).'
          : 'خروجی نهایی را تمیز، دقیق و به فارسی روان بنویس و اشاره کن چند دیدگاه ترکیب شده‌اند.',
        ...successes.map((s, idx) => `\n=== دیدگاه ${idx + 1} (${s.label}) ===\n${s.text.slice(0, 32_000)}`),
      ].join('\n');

      try {
        const synthesized = await runSingleAIText({
          config: successes[0].cfg,
          systemInstruction: params.systemInstruction,
          messages: [{ role: 'user', content: synthesisPrompt }],
          jsonMode: params.jsonMode,
          timeoutMs: Math.max(params.timeoutMs ?? 90_000, 90_000),
        });
        return {
          text: synthesized,
          modelsUsed: successes.map((s) => s.label),
          attempts,
        };
      } catch {
        return {
          text: successes[0].text,
          modelsUsed: [successes[0].label],
          attempts,
        };
      }
    }

    if (successes.length === 1) {
      return {
        text: successes[0].text,
        modelsUsed: [successes[0].label],
        attempts,
      };
    }
  }

  let lastErr: unknown = null;
  for (const entry of candidates) {
    try {
      const text = await runSingleAIText({
        config: entry.cfg,
        systemInstruction: params.systemInstruction,
        messages: params.messages,
        jsonMode: params.jsonMode,
        timeoutMs: params.timeoutMs,
      });
      clearCandidateCooldown(entry.cfg);
      attempts.push({ label: entry.label, ok: true });
      return { text, modelsUsed: [entry.label], attempts };
    } catch (err) {
      lastErr = err;
      markCandidateCooldown(entry.cfg, err);
      const msg = err instanceof Error ? err.message : 'خطا';
      attempts.push({ label: entry.label, ok: false, reason: msg.slice(0, 120) });
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error('هیچ‌کدام از کلیدهای هوش مصنوعی فعال پاسخ ندادند.');
}

export async function runAIText(params: {
  config: AIConfigInput;
  systemInstruction: string;
  messages: ChatMessageInput[];
  jsonMode?: boolean;
  timeoutMs?: number;
  allowCouncil?: boolean;
  disableFallback?: boolean;
}): Promise<string> {
  const res = await runAITextWithMeta(params);
  return res.text;
}

function repairInvalidJsonEscapes(input: string): string {
  return input.replace(/\\(\\|["/bfnrt]|u[0-9a-fA-F]{4}|.)/g, (match, next: string) => {
    if (
      next === '\\' ||
      next === '"' ||
      next === '/' ||
      next === 'b' ||
      next === 'f' ||
      next === 'n' ||
      next === 'r' ||
      next === 't' ||
      (next.length === 5 && next[0] === 'u')
    ) {
      return match;
    }
    if (next === '`' || next === "'") {
      return next;
    }
    return `\\\\${next}`;
  });
}

function tryParseJsonCandidate<T>(candidate: string): { ok: true; value: T } | { ok: false } {
  const trimmed = candidate.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(trimmed) as T };
  } catch {
    // Strip trailing commas before } or ] (common LLM output quirk)
    const noTrailingCommas = trimmed.replace(/,\s*([}\]])/g, '$1');
    try {
      return { ok: true, value: JSON.parse(noTrailingCommas) as T };
    } catch {
      const repaired = repairInvalidJsonEscapes(noTrailingCommas);
      try {
        return { ok: true, value: JSON.parse(repaired) as T };
      } catch {
        return { ok: false };
      }
    }
  }
}

export function parseJsonFromAI<T>(rawText: string): T {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();

  const direct = tryParseJsonCandidate<T>(cleaned);
  if (direct.ok) return direct.value;

  const fencedMatches = [...cleaned.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (const match of fencedMatches) {
    if (!match[1]) continue;
    const attempt = tryParseJsonCandidate<T>(match[1]);
    if (attempt.ok) return attempt.value;
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const attempt = tryParseJsonCandidate<T>(cleaned.slice(firstBrace, lastBrace + 1));
    if (attempt.ok) return attempt.value;
  }

  const firstBracket = cleaned.indexOf('[');
  const lastBracket = cleaned.lastIndexOf(']');
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    const attempt = tryParseJsonCandidate<T>(cleaned.slice(firstBracket, lastBracket + 1));
    if (attempt.ok) return attempt.value;
  }

  throw new Error(
    'پاسخ هوش مصنوعی ساختار JSON معتبری نداشت یا ناقص قطع شد. لطفاً دوباره تلاش کنید یا مدل دیگری را در تنظیمات امتحان کنید.'
  );
}
