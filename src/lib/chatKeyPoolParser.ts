import type { AIKeyEntry, AISettings } from '../types';
import {
  findKnownGatewayByHost,
  findKnownGatewayByKeyPrefix,
  isUnsupportedWorkspaceHost,
  resolveKnownGatewayUrl,
  sanitizeApiKey,
  type PersonalAIProvider,
} from './aiKeyConfig';

export interface ParsedPoolKeyRequest {
  kind: 'add_key';
  apiKey: string;
  provider: PersonalAIProvider;
  baseUrl: string;
  model: string;
  label: string;
  useForImage: boolean;
  imageOnly: boolean;
  /** True when the user explicitly asked to add/test or provided both key and URL */
  hasExplicitIntent: boolean;
}

export interface ParsedPoolKeyError {
  kind: 'error';
  message: string;
}

export type ChatPoolKeyParseResult = ParsedPoolKeyRequest | ParsedPoolKeyError | null;

const POOL_INTENT_RE =
  /(استخر|pool|اضافه\s*کن|اد\s*کن|ادد\s*کن|افزودن|ثبت\s*کن|بذار\s*(?:تو|داخل)|بگذار\s*(?:تو|داخل)|تست\s*کن|متصل\s*کن|اتصال|add\s+(?:this|it|key|to\s+pool)|save\s+(?:this|key)|test\s+(?:this|key)|ای[\s‌]?پی[\s‌]?ای|api[\s_-]?key|base[\s_-]?url|لینک|آدرس)/i;

const IMAGE_INTENT_RE = /(تولید\s*عکس|تولید\s*تصویر|تصویرساز|عکس|تصویر|image[\s_-]?gen|for\s+image)/i;
const IMAGE_ONLY_RE = /(فقط\s*(?:برای\s*)?(?:عکس|تصویر)|image[\s_-]?only|only\s+(?:for\s+)?images?)/i;

const KNOWN_KEY_PATTERNS: RegExp[] = [
  /\bAIza[0-9A-Za-z\-_]{20,}\b/,
  /\bthk_(?:live_|test_)?[0-9A-Za-z\-_]{16,}\b/,
  /\bsk-or-(?:v1-)?[0-9A-Za-z\-_]{20,}\b/,
  /\bsk-ant-[0-9A-Za-z\-_]{20,}\b/,
  /\bgsk_[0-9A-Za-z\-_]{20,}\b/,
  /\bvck_[0-9A-Za-z\-_]{20,}\b/,
  /\boc_[0-9A-Za-z\-_]{16,}\b/,
  /\bsk-(?:proj-|svcacct-)?[0-9A-Za-z\-_]{18,}\b/,
  /\bghp_[0-9A-Za-z]{20,}\b/,
  /\bgithub_pat_[0-9A-Za-z_]{20,}\b/,
  /\bxai-[0-9A-Za-z\-_]{20,}\b/,
  /\bcsk-[0-9A-Za-z\-_]{20,}\b/,
  /\bfw_[0-9A-Za-z\-_]{20,}\b/,
  /\bnvapi-[0-9A-Za-z\-_]{20,}\b/,
  /\bhf_[0-9A-Za-z]{20,}\b/,
];

const LABELED_KEY_RE =
  /(?:api[\s_-]?key|کلید(?:\s*api)?|ای[\s‌]?پی[\s‌]?ای(?:\s*کی)?|key|token|توکن|secret)\s*[:=]\s*["'`]?([A-Za-z0-9\-_.:+=/]{12,260})["'`]?/i;

const LABELED_MODEL_RE =
  /(?:model|مدل)\s*[:=]\s*["'`]?([A-Za-z0-9._:/\-]{2,120})["'`]?/i;

const LABELED_LABEL_RE =
  /(?:label|name|نام|برچسب)\s*[:=]\s*["'`]?([^\n\r"'`,]{2,60})["'`]?/i;

const URL_RE = /https?:\/\/[^\s"'<>`)\]]+/gi;

const CODE_BLOCK_RE = /```[\s\S]*?```/;

/** Masks a secret API key for safe display in UI and logs. */
export function maskApiKey(rawKey: string): string {
  const clean = sanitizeApiKey(rawKey);
  if (!clean) return '—';
  if (clean.length <= 10) return `${clean.slice(0, 3)}•••`;
  return `${clean.slice(0, 6)}••••${clean.slice(-4)}`;
}

/** Normalizes a pasted URL string (strips trailing punctuation/slashes and resolves known API gateway paths). */
export function normalizeDetectedBaseUrl(rawUrl: string): string {
  const stripped = String(rawUrl || '')
    .trim()
    .replace(/[.,;،؛!?]+$/, '')
    .replace(/\/+$/, '');
  if (!stripped) return '';
  let parsed: URL;
  try {
    parsed = new URL(stripped);
  } catch {
    return stripped;
  }
  return resolveKnownGatewayUrl(parsed);
}

function buildAutoLabel(provider: PersonalAIProvider, baseUrl: string, apiKey: string): string {
  if (provider === 'gemini') return `Gemini (${apiKey.slice(-4)})`;
  if (provider === 'openai') return `OpenAI (${apiKey.slice(-4)})`;
  if (provider === 'anthropic') return `Claude (${apiKey.slice(-4)})`;
  if (baseUrl) {
    try {
      const host = new URL(baseUrl).hostname.replace(/^www\./i, '');
      const rule = findKnownGatewayByHost(host);
      if (rule) return `${rule.label} (${apiKey.slice(-4)})`;
      return `${host} (${apiKey.slice(-4)})`;
    } catch {
      // Fallback below
    }
  }
  return `Custom AI (${apiKey.slice(-4)})`;
}

function inferProviderAndUrl(
  apiKey: string,
  detectedUrl: string
): { provider: PersonalAIProvider; baseUrl: string; defaultModel: string } {
  const normUrl = normalizeDetectedBaseUrl(detectedUrl);

  if (normUrl) {
    try {
      const host = new URL(normUrl).hostname.toLowerCase();
      if (host === 'generativelanguage.googleapis.com' && !normUrl.includes('/openai')) {
        return { provider: 'gemini', baseUrl: '', defaultModel: '' };
      }
      if (host === 'api.anthropic.com' && !normUrl.includes('/openai')) {
        return { provider: 'anthropic', baseUrl: '', defaultModel: '' };
      }
      if (host === 'api.openai.com' && (normUrl === 'https://api.openai.com/v1' || normUrl === 'https://api.openai.com')) {
        return { provider: 'openai', baseUrl: '', defaultModel: '' };
      }
      const rule = findKnownGatewayByHost(host);
      return {
        provider: 'custom',
        baseUrl: normUrl,
        defaultModel: rule?.defaultModel || '',
      };
    } catch {
      return { provider: 'custom', baseUrl: normUrl, defaultModel: '' };
    }
  }

  // No URL supplied — infer directly from key prefix
  if (apiKey.startsWith('AIza')) {
    return { provider: 'gemini', baseUrl: '', defaultModel: '' };
  }
  if (apiKey.startsWith('sk-ant-')) {
    return { provider: 'anthropic', baseUrl: '', defaultModel: '' };
  }
  const prefixRule = findKnownGatewayByKeyPrefix(apiKey);
  if (prefixRule) {
    return {
      provider: 'custom',
      baseUrl: prefixRule.baseUrl,
      defaultModel: prefixRule.defaultModel || '',
    };
  }
  if (apiKey.startsWith('sk-')) {
    return { provider: 'openai', baseUrl: '', defaultModel: '' };
  }

  return { provider: 'custom', baseUrl: '', defaultModel: '' };
}

const IGNORED_LINK_HOSTS = new Set([
  'github.com',
  'www.github.com',
  't.me',
  'telegram.me',
  'discord.gg',
  'discord.com',
  'www.discord.com',
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
  'x.com',
  'www.x.com',
  'twitter.com',
  'www.twitter.com',
]);

function extractFirstUrl(text: string): string {
  const matches = text.match(URL_RE);
  if (!matches || matches.length === 0) return '';
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;،؛!?]+$/, '');
    try {
      const parsed = new URL(cleaned);
      const host = parsed.hostname.toLowerCase();
      // Ignore obvious non-API web/social links when looking for a Base URL
      if (IGNORED_LINK_HOSTS.has(host)) continue;
      return cleaned;
    } catch {
      continue;
    }
  }
  return '';
}

function extractRawKey(text: string, hasPoolIntent: boolean, hasUrl: boolean): string {
  // 1) Known provider prefixes always win
  for (const pattern of KNOWN_KEY_PATTERNS) {
    const m = pattern.exec(text);
    if (m?.[0]) return sanitizeApiKey(m[0]);
  }

  // 2) Explicitly labeled key: e.g. "api_key: xyz..." or "کلید: xyz..."
  const labeled = LABELED_KEY_RE.exec(text);
  if (labeled?.[1]) {
    const candidate = sanitizeApiKey(labeled[1]);
    if (candidate && !/^https?:\/\//i.test(candidate)) {
      return candidate;
    }
  }

  // 3) Bare high-entropy token only when accompanied by explicit pool intent or Base URL
  if (hasPoolIntent || hasUrl) {
    const withoutUrls = text.replace(URL_RE, ' ');
    const tokens = withoutUrls.split(/[\s"'`<>()[\]{},;،؛]+/);
    for (const token of tokens) {
      const cleaned = sanitizeApiKey(token);
      if (cleaned.length < 16 || cleaned.length > 260) continue;
      if (/[^\x21-\x7E]/.test(cleaned)) continue;
      if (/^https?:/i.test(cleaned)) continue;
      if (/^[\d.\-/:]+$/.test(cleaned)) continue;
      const hasLetter = /[A-Za-z]/.test(cleaned);
      const hasDigitOrSymbol = /[0-9\-_]/.test(cleaned);
      if (hasLetter && hasDigitOrSymbol) {
        return cleaned;
      }
    }
  }

  return '';
}

/**
 * Parses a natural-language chat message (Persian or English) for an API key + optional
 * Base URL / model / label to add directly into the API Key Pool and test immediately.
 */
export function parsePoolKeyFromChatMessage(rawMessage: string): ChatPoolKeyParseResult {
  const text = String(rawMessage || '').trim();
  if (!text || text.length < 14) return null;

  // Skip multiline code snippets unless the user explicitly asked to add a key to the pool
  const hasPoolIntent = POOL_INTENT_RE.test(text);
  if (CODE_BLOCK_RE.test(text) && !hasPoolIntent) {
    return null;
  }

  const detectedUrl = extractFirstUrl(text);
  const rawKey = extractRawKey(text, hasPoolIntent, Boolean(detectedUrl));
  if (!rawKey) return null;

  // Reject GitHub tokens cleanly
  if (rawKey.startsWith('ghp_') || rawKey.startsWith('github_pat_')) {
    if (!hasPoolIntent) return null;
    return {
      kind: 'error',
      message:
        'این یک توکن گیت‌هاب است، نه کلید هوش مصنوعی. برای ذخیره آن از بخش «تنظیمات ← توکن گیت‌هاب» استفاده کنید.',
    };
  }

  const isKnownPrefix = KNOWN_KEY_PATTERNS.some((re) => re.test(rawKey));
  // Trigger when: explicit pool intent, OR both key+URL given, OR a standalone known AI key pasted
  if (!hasPoolIntent && !detectedUrl && !isKnownPrefix) {
    return null;
  }

  // Avoid accidentally grabbing a known key embedded inside a huge essay with no pool intent
  if (!hasPoolIntent && !detectedUrl && text.length > 260) {
    return null;
  }

  if (/^http:\/\//i.test(detectedUrl)) {
    return {
      kind: 'error',
      message: 'برای امنیت، آدرس Base URL سرویس هوش مصنوعی باید با https:// شروع شود.',
    };
  }

  if (detectedUrl) {
    try {
      const hostHint = isUnsupportedWorkspaceHost(new URL(detectedUrl).hostname);
      if (hostHint) {
        return { kind: 'error', message: hostHint };
      }
    } catch {
      // Ignore malformed URL here; server validates cleanly
    }
  }

  const { provider, baseUrl, defaultModel } = inferProviderAndUrl(rawKey, detectedUrl);
  const modelMatch = LABELED_MODEL_RE.exec(text);
  const labelMatch = LABELED_LABEL_RE.exec(text);

  const model = (modelMatch?.[1] ? modelMatch[1].trim() : defaultModel).slice(0, 120);
  const label = (
    labelMatch?.[1] ? labelMatch[1].trim() : buildAutoLabel(provider, baseUrl, rawKey)
  ).slice(0, 80);

  const useForImage = IMAGE_INTENT_RE.test(text);
  const imageOnly = IMAGE_ONLY_RE.test(text);

  return {
    kind: 'add_key',
    apiKey: rawKey,
    provider,
    baseUrl,
    model,
    label,
    useForImage,
    imageOnly,
    hasExplicitIntent: hasPoolIntent || Boolean(detectedUrl),
  };
}

/**
 * Adds a new key entry to settings.keyPool or updates the matching duplicate (same provider + baseUrl + apiKey).
 */
export function upsertKeyInPool(
  settings: AISettings,
  draft: {
    id?: string;
    provider: PersonalAIProvider;
    apiKey: string;
    baseUrl: string;
    model: string;
    label: string;
    useForImage?: boolean;
    imageOnly?: boolean;
    discoveredModels?: string[];
    freeModels?: string[];
    totalModelsCount?: number;
    modelsSyncedAt?: string;
  }
): { nextSettings: AISettings; entry: AIKeyEntry; isDuplicate: boolean } {
  const existingPool = Array.isArray(settings.keyPool) ? settings.keyPool : [];
  const cleanKey = sanitizeApiKey(draft.apiKey);
  const cleanUrl = draft.provider === 'custom' ? normalizeDetectedBaseUrl(draft.baseUrl) : '';
  const cleanModel = draft.model.trim().slice(0, 120);
  const cleanLabel = (draft.label.trim() || buildAutoLabel(draft.provider, cleanUrl, cleanKey)).slice(0, 80);

  const matchIdx = existingPool.findIndex(
    (item) =>
      (draft.id && item.id === draft.id) ||
      (item.provider === draft.provider &&
        sanitizeApiKey(item.apiKey) === cleanKey &&
        normalizeDetectedBaseUrl(item.baseUrl || '').toLowerCase() === cleanUrl.toLowerCase())
  );

  const isDuplicate = matchIdx >= 0;
  const entryId =
    isDuplicate
      ? existingPool[matchIdx].id
      : draft.id || `key_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  const existingEntry = isDuplicate ? existingPool[matchIdx] : undefined;
  const hasExplicitImageOnly = draft.imageOnly !== undefined;
  const imageOnly = draft.imageOnly === true;
  const nextEntry: AIKeyEntry = {
    id: entryId,
    label: cleanLabel,
    provider: draft.provider,
    apiKey: cleanKey,
    model: cleanModel,
    baseUrl: cleanUrl,
    enabled: true,
    useForSimple: hasExplicitImageOnly ? !imageOnly : existingEntry?.useForSimple ?? true,
    useForCoding: hasExplicitImageOnly ? !imageOnly : existingEntry?.useForCoding ?? true,
    useForReview: hasExplicitImageOnly ? !imageOnly : existingEntry?.useForReview ?? true,
    useForChat: hasExplicitImageOnly ? !imageOnly : existingEntry?.useForChat ?? true,
    useForRoadmap: hasExplicitImageOnly ? !imageOnly : existingEntry?.useForRoadmap ?? true,
    ...(draft.useForImage !== undefined ? { useForImage: draft.useForImage } : {}),
    ...(draft.discoveredModels !== undefined
      ? { discoveredModels: draft.discoveredModels.slice(0, 500) }
      : {}),
    ...(draft.freeModels !== undefined ? { freeModels: draft.freeModels.slice(0, 200) } : {}),
    ...(draft.totalModelsCount !== undefined ? { totalModelsCount: draft.totalModelsCount } : {}),
    ...(draft.modelsSyncedAt !== undefined ? { modelsSyncedAt: draft.modelsSyncedAt } : {}),
  };

  const mergedEntry: AIKeyEntry = isDuplicate
    ? { ...existingPool[matchIdx], ...nextEntry }
    : nextEntry;

  const nextPool = isDuplicate
    ? existingPool.map((item, idx) => (idx === matchIdx ? mergedEntry : item))
    : [...existingPool, mergedEntry];

  return {
    nextSettings: {
      ...settings,
      keyPool: nextPool,
    },
    entry: mergedEntry,
    isDuplicate,
  };
}

/** Removes an entry from settings.keyPool by id. */
export function removeKeyFromPool(settings: AISettings, id: string): AISettings {
  const existingPool = Array.isArray(settings.keyPool) ? settings.keyPool : [];
  return {
    ...settings,
    keyPool: existingPool.filter((item) => item.id !== id),
  };
}

export type PoolPruneTarget = 'models' | 'keys' | 'both';

export interface ParsedPrunePoolCommand {
  kind: 'prune';
  target: PoolPruneTarget;
}

const PRUNE_MODEL_NOUN_RE = /(مدل[\s‌]?ها|مدل[\s‌]?هایی|مدل|models?)/i;
const PRUNE_KEY_NOUN_RE = /(کلید[\s‌]?ها|کلید[\s‌]?هایی|کلید|ای[\s‌]?پی[\s‌]?ای|api[\s_-]?keys?|keys?)/i;
const PRUNE_EXCLUDE_CODE_RE =
  /(دیتابیس|پایگاه\s*داده|prisma|schema|جدول|database|sql|typescript|interface|فایل\s*مدل|database\s*model)/i;

const PRUNE_KEEP_WORKING_RE =
  /((کار\s*م[یي]\s*کن|سالم|متصل|فعال|موفق|درست|ok|working|valid|live|active).{0,45}(نگه\s*دار|نگهدار|بمون|بذار|بگذار|حفظ|keep|retain)|(نگه\s*دار|نگهدار|keep\s+only).{0,35}(کار\s*م[یي]\s*کن|سالم|متصل|فعال|موفق|working|valid|live))/i;

const PRUNE_DELETE_BROKEN_RE =
  /((بق[یي]ش|بقیه‌?ش|بقیه|بقیه‌|خراب|ناموفق|خطادار|قطع|آفلاین|سوخته|غیرفعال|بد|broken|dead|failing|non[\s-]?working|invalid|unused|rest).{0,35}(حذف|پاک|بردار|دور\s*بنداز|ببر|remove|delete|prune|clean|drop)|(حذف|پاک|remove|delete|prune|clean).{0,35}(خراب|ناموفق|خطادار|قطع|آفلاین|بقیه|بقیش|broken|dead|failing|non[\s-]?working|invalid))/i;

/**
 * Detects natural-language Persian/English commands asking to test and keep only
 * working models (or keys) in the pool while deleting broken ones.
 */
export function parsePrunePoolCommand(rawMessage: string): ParsedPrunePoolCommand | null {
  const text = String(rawMessage || '').trim();
  if (!text || text.length > 260) return null;
  if (CODE_BLOCK_RE.test(text)) return null;
  if (PRUNE_EXCLUDE_CODE_RE.test(text)) return null;

  const hasModelNoun = PRUNE_MODEL_NOUN_RE.test(text);
  const hasKeyNoun = PRUNE_KEY_NOUN_RE.test(text);
  if (!hasModelNoun && !hasKeyNoun) return null;

  const hasIntent = PRUNE_KEEP_WORKING_RE.test(text) || PRUNE_DELETE_BROKEN_RE.test(text);
  if (!hasIntent) return null;

  const target: PoolPruneTarget =
    hasModelNoun && hasKeyNoun ? 'both' : hasKeyNoun ? 'keys' : 'models';
  return { kind: 'prune', target };
}

