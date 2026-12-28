import type { AIKeyEntry, AIProvider, AISettings, AITaskProfile, CustomPresetSlot, MultiModelMode, ProviderKeyConfig } from '../types';

export type PersonalAIProvider = Exclude<AIProvider, 'server_gemini'>;
export type SettingsCardId =
  | 'server_gemini'
  | 'gemini'
  | 'openrouter'
  | 'openai'
  | 'anthropic'
  | 'deepseek'
  | 'groq'
  | 'vercel'
  | 'cerebras'
  | 'sambanova'
  | 'freemodel'
  | 'custom';

export const PERSONAL_PROVIDERS: PersonalAIProvider[] = [
  'gemini',
  'openai',
  'anthropic',
  'custom',
];

export interface CustomProviderPreset {
  id: 'openrouter' | 'deepseek' | 'groq' | 'vercel' | 'cerebras' | 'sambanova' | 'freemodel';
  label: string;
  baseUrl: string;
  defaultModel: string;
  keyPrefix: string;
}

export const CUSTOM_PROVIDER_PRESETS: CustomProviderPreset[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/free',
    keyPrefix: 'sk-or-',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-flash',
    keyPrefix: 'sk-',
  },
  {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-120b',
    keyPrefix: 'gsk_',
  },
  {
    id: 'vercel',
    label: 'Vercel AI Gateway',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    defaultModel: 'openai/gpt-oss-120b',
    keyPrefix: 'vck_',
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    defaultModel: 'gpt-oss-120b',
    keyPrefix: '',
  },
  {
    id: 'sambanova',
    label: 'SambaNova',
    baseUrl: 'https://api.sambanova.ai/v1',
    defaultModel: 'gpt-oss-120b',
    keyPrefix: '',
  },
  {
    id: 'freemodel',
    label: 'FreeModel',
    baseUrl: 'https://freemodel.in/v1',
    defaultModel: 'gpt-6-luna',
    keyPrefix: '',
  },
];

export interface KnownGatewayRule {
  id: string;
  label: string;
  hosts: string[];
  baseUrl: string;
  /** When false, preserves the exact incoming hostname (e.g. .cn vs .com mirror). Defaults to true. */
  rewriteHost?: boolean;
  keyPrefixes?: string[];
  defaultModel?: string;
}

export const KNOWN_GATEWAY_RULES: KnownGatewayRule[] = [
  {
    id: 'tokenharbor',
    label: 'Token Harbor',
    hosts: ['tokenharbor.ai', 'www.tokenharbor.ai', 'api.tokenharbor.ai'],
    baseUrl: 'https://tokenharbor.ai/v1',
    keyPrefixes: ['thk_'],
  },
  {
    id: 'numes',
    label: 'Numes AI',
    hosts: ['numes.ai', 'www.numes.ai', 'api.numes.ai'],
    baseUrl: 'https://api.numes.ai/api/v1',
  },
  {
    id: 'coarena',
    label: 'Coarena',
    hosts: ['coarena.ai', 'www.coarena.ai', 'api.coarena.ai'],
    baseUrl: 'https://coarena.ai/api/v1',
  },
  {
    id: 'dahl',
    label: 'Dahl Inference',
    hosts: ['inference.dahl.global', 'dahl.global', 'www.dahl.global'],
    baseUrl: 'https://inference.dahl.global/v1',
  },
  {
    id: 'xingchi',
    label: 'Xingchi API',
    hosts: ['xingchiapi.com', 'www.xingchiapi.com', 'api.xingchiapi.com'],
    baseUrl: 'https://api.xingchiapi.com/v1',
  },
  {
    id: 'opencode',
    label: 'OpenCode Zen',
    hosts: ['opencode.ai', 'www.opencode.ai'],
    baseUrl: 'https://opencode.ai/zen/v1',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    hosts: ['openrouter.ai', 'www.openrouter.ai'],
    baseUrl: 'https://openrouter.ai/api/v1',
    keyPrefixes: ['sk-or-'],
    defaultModel: 'openrouter/free',
  },
  {
    id: 'groq',
    label: 'Groq',
    hosts: ['api.groq.com', 'console.groq.com'],
    baseUrl: 'https://api.groq.com/openai/v1',
    keyPrefixes: ['gsk_'],
    defaultModel: 'openai/gpt-oss-120b',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    hosts: ['api.deepseek.com', 'platform.deepseek.com'],
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-flash',
  },
  {
    id: 'vercel',
    label: 'Vercel AI Gateway',
    hosts: ['ai-gateway.vercel.sh'],
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    keyPrefixes: ['vck_'],
    defaultModel: 'openai/gpt-oss-120b',
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    hosts: ['api.cerebras.ai', 'cloud.cerebras.ai'],
    baseUrl: 'https://api.cerebras.ai/v1',
    keyPrefixes: ['csk-'],
    defaultModel: 'gpt-oss-120b',
  },
  {
    id: 'sambanova',
    label: 'SambaNova',
    hosts: ['api.sambanova.ai', 'cloud.sambanova.ai'],
    baseUrl: 'https://api.sambanova.ai/v1',
    defaultModel: 'gpt-oss-120b',
  },
  {
    id: 'freemodel',
    label: 'FreeModel',
    hosts: ['freemodel.in', 'www.freemodel.in'],
    baseUrl: 'https://freemodel.in/v1',
    defaultModel: 'gpt-6-luna',
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    hosts: ['api.x.ai'],
    baseUrl: 'https://api.x.ai/v1',
    keyPrefixes: ['xai-'],
  },
  {
    id: 'fireworks',
    label: 'Fireworks AI',
    hosts: ['api.fireworks.ai'],
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    keyPrefixes: ['fw_'],
  },
  {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    hosts: ['integrate.api.nvidia.com'],
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    keyPrefixes: ['nvapi-'],
  },
  {
    id: 'together',
    label: 'Together AI',
    hosts: ['api.together.xyz'],
    baseUrl: 'https://api.together.xyz/v1',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    hosts: ['api.mistral.ai'],
    baseUrl: 'https://api.mistral.ai/v1',
  },
  {
    id: 'siliconflow',
    label: 'SiliconFlow',
    hosts: ['api.siliconflow.cn', 'api.siliconflow.com'],
    baseUrl: 'https://api.siliconflow.com/v1',
    rewriteHost: false,
  },
];

const NON_API_SEGMENTS_RE =
  /^(docs?|documentation|dashboard|settings?|api-keys?|keys?|tokens?|console|login|signin|sign-in|signup|sign-up|register|pricing|models|overview|account|profile|billing|usage|playground|chat|apis?|home|welcome|app|en|fa|zh|ja|ko|reference|guides?|quickstart|start|intro)$/i;

export function findKnownGatewayByHost(hostname: string): KnownGatewayRule | undefined {
  const h = String(hostname || '').trim().toLowerCase();
  if (!h) return undefined;
  return KNOWN_GATEWAY_RULES.find((rule) => rule.hosts.includes(h));
}

export function findKnownGatewayByKeyPrefix(rawKey: string): KnownGatewayRule | undefined {
  const clean = sanitizeApiKey(rawKey);
  if (!clean) return undefined;
  return KNOWN_GATEWAY_RULES.find((rule) =>
    rule.keyPrefixes?.some((prefix) => clean.startsWith(prefix))
  );
}

/**
 * Returns a clear Persian explanation when a pasted host is a web-only AI workspace
 * rather than an OpenAI-compatible Bearer API gateway.
 */
export function isUnsupportedWorkspaceHost(hostname: string): string | null {
  const h = String(hostname || '').trim().toLowerCase();
  if (h === 'quick.aws.com' || h.endsWith('.quick.aws.com')) {
    return 'آدرس quick.aws.com یک محیط وب کاری AWS Quick است و API مستقیم سازگار با OpenAI ندارد. برای اتصال مدل‌های AWS از آدرس منطقه‌ای Amazon Bedrock یا SageMaker مانند https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1 همراه با توکن Bearer استفاده کنید.';
  }
  return null;
}

/**
 * Strips common documentation/dashboard trailing path segments so pasting a site's
 * `/docs` or `/dashboard/api-keys` URL still resolves cleanly to its API root.
 */
export function stripNonApiPathSegments(rawPathname: string): string {
  const cleaned = String(rawPathname || '').replace(/\/+$/, '');
  if (!cleaned || cleaned === '/') return '';
  if (/(\/v\d|\/openai|\/zen|\/chat\/completions)/i.test(cleaned)) {
    return cleaned;
  }
  const parts = cleaned.split('/').filter(Boolean);
  while (parts.length > 0 && NON_API_SEGMENTS_RE.test(parts[parts.length - 1])) {
    parts.pop();
  }
  return parts.length > 0 ? `/${parts.join('/')}` : '';
}

/**
 * Normalizes a known gateway URL (or strips doc/dashboard suffixes on unknown sites).
 * Preserves explicit `/chat/completions` and versioned paths like `/v1`, `/api/v1`, `/zen/v1`.
 */
export function resolveKnownGatewayUrl(parsed: URL): string {
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.replace(/\/+$/, '');
  if (pathname.endsWith('/chat/completions')) {
    parsed.pathname = pathname;
    return parsed.toString().replace(/\/+$/, '');
  }

  const rule = findKnownGatewayByHost(host);
  if (rule) {
    // Keep explicit custom versioned paths (e.g. /api/v1 vs /v1) if user provided one
    if (/(^|\/)(v\d|openai\/v\d|zen\/v\d|inference\/v\d)/i.test(pathname)) {
      parsed.pathname = pathname;
      return parsed.toString().replace(/\/+$/, '');
    }
    const target = new URL(rule.baseUrl);
    if (rule.rewriteHost === false) {
      target.hostname = host;
    }
    return target.toString().replace(/\/+$/, '');
  }

  if (host === 'api.openai.com' && (!pathname || pathname === '/' || stripNonApiPathSegments(pathname) === '')) {
    parsed.pathname = '/v1';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString().replace(/\/+$/, '');
  }

  const stripped = stripNonApiPathSegments(pathname);
  parsed.pathname = stripped;
  if (stripped !== pathname) {
    parsed.search = '';
    parsed.hash = '';
  }
  return parsed.toString().replace(/\/+$/, '');
}

/** Clamps parallelKeyCount to an integer in [1, 5]. */
export function normalizeParallelKeyCount(raw: unknown, fallback = 1): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.min(5, Math.round(num)));
}

const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

/**
 * Cleans whitespace, newlines, invisible bidi/zero-width chars, and matching surrounding quotes
 * that often sneak in when users copy API keys from messengers or notes.
 */
export function sanitizeApiKey(raw: string): string {
  let cleaned = String(raw || '')
    .replace(ZERO_WIDTH_RE, '')
    .replace(/\r?\n/g, '')
    .trim();

  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'")) ||
    (cleaned.startsWith('`') && cleaned.endsWith('`'))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  // Strip common pasted prefixes like "Authorization: Bearer ..." or "Bearer ..."
  cleaned = cleaned.replace(/^authorization\s*:\s*/i, '').trim();
  cleaned = cleaned.replace(/^bearer\s+/i, '').trim();

  // Strip accidental KEY=value copy-paste from .env files
  const envMatch = /^[A-Z][A-Z0-9_]{2,40}\s*=\s*(.+)$/.exec(cleaned);
  if (envMatch && envMatch[1]?.trim()) {
    cleaned = envMatch[1].trim();
    if (
      (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'"))
    ) {
      cleaned = cleaned.slice(1, -1).trim();
    }
  }

  return cleaned;
}

/**
 * Checks whether a header value contains only printable ISO-8859-1 characters
 * allowed by the browser Fetch API so we show a friendly Persian error instead of a TypeError.
 */
export function validateHeaderSafeToken(raw: string, label: string): string | null {
  const cleaned = sanitizeApiKey(raw);
  if (!cleaned) return null;
  if (/[^\x21-\x7E]/.test(cleaned)) {
    return `${label} شامل کاراکتر غیرمجاز (مثل فاصله، حروف فارسی یا نیم‌فاصله) است. لطفاً آن را دوباره و دقیقاً به صورت انگلیسی کپی و وارد کنید.`;
  }
  return null;
}

export interface KeyMismatchHint {
  tone: 'warn';
  message: string;
  suggestedProvider?: PersonalAIProvider;
  suggestedBaseUrl?: string;
}

export function detectKeyMismatch(
  provider: AIProvider,
  rawKey: string
): KeyMismatchHint | null {
  const key = sanitizeApiKey(rawKey);
  if (!key || provider === 'server_gemini') return null;

  const nonAscii = validateHeaderSafeToken(key, 'کلید API');
  if (nonAscii) {
    return { tone: 'warn', message: nonAscii };
  }

  if (key.startsWith('ghp_') || key.startsWith('github_pat_')) {
    return {
      tone: 'warn',
      message: 'این یک توکن گیت‌هاب است، نه کلید هوش مصنوعی. آن را در کادر «توکن گیت‌هاب» پایین‌تر قرار دهید.',
    };
  }

  if (provider === 'gemini') {
    if (key.startsWith('sk-or-')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به OpenRouter است. گزینه «سرویس دلخواه (OpenAI-Compatible)» با آدرس OpenRouter را انتخاب کنید.',
        suggestedProvider: 'custom',
        suggestedBaseUrl: 'https://openrouter.ai/api/v1',
      };
    }
    if (key.startsWith('sk-ant-')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به Anthropic (Claude) است، نه Gemini.',
        suggestedProvider: 'anthropic',
      };
    }
    if (key.startsWith('gsk_')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به Groq است. گزینه «سرویس دلخواه (OpenAI-Compatible)» را انتخاب کنید.',
        suggestedProvider: 'custom',
        suggestedBaseUrl: 'https://api.groq.com/openai/v1',
      };
    }
    if (key.startsWith('vck_')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به Vercel AI Gateway است. گزینه «سرویس دلخواه» با آدرس https://ai-gateway.vercel.sh/v1 را انتخاب کنید.',
        suggestedProvider: 'custom',
        suggestedBaseUrl: 'https://ai-gateway.vercel.sh/v1',
      };
    }
    if (key.startsWith('sk-')) {
      return {
        tone: 'warn',
        message: 'کلید Gemini باید معمولاً با AIza شروع شود. کلیدی که وارد کردید با sk- شروع می‌شود (احتمالاً OpenAI یا DeepSeek).',
        suggestedProvider: 'openai',
      };
    }
  }

  if (provider === 'openai') {
    if (key.startsWith('AIza')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به Google Gemini است (با AIza شروع می‌شود).',
        suggestedProvider: 'gemini',
      };
    }
    if (key.startsWith('sk-ant-')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به Anthropic (Claude) است (با sk-ant- شروع می‌شود).',
        suggestedProvider: 'anthropic',
      };
    }
    if (key.startsWith('sk-or-')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به OpenRouter است. برای استفاده، گزینه «سرویس دلخواه» را انتخاب کنید.',
        suggestedProvider: 'custom',
        suggestedBaseUrl: 'https://openrouter.ai/api/v1',
      };
    }
    if (key.startsWith('gsk_')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به Groq است. برای استفاده، گزینه «سرویس دلخواه» را انتخاب کنید.',
        suggestedProvider: 'custom',
        suggestedBaseUrl: 'https://api.groq.com/openai/v1',
      };
    }
    if (key.startsWith('vck_')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به Vercel AI Gateway است. برای استفاده، گزینه «سرویس دلخواه» را انتخاب کنید.',
        suggestedProvider: 'custom',
        suggestedBaseUrl: 'https://ai-gateway.vercel.sh/v1',
      };
    }
  }

  if (provider === 'anthropic') {
    if (key.startsWith('AIza')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به Google Gemini است (با AIza شروع می‌شود).',
        suggestedProvider: 'gemini',
      };
    }
    if (key.startsWith('sk-or-')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به OpenRouter است. گزینه «سرویس دلخواه» را انتخاب کنید.',
        suggestedProvider: 'custom',
        suggestedBaseUrl: 'https://openrouter.ai/api/v1',
      };
    }
    if (key.startsWith('gsk_')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به Groq است. گزینه «سرویس دلخواه» را انتخاب کنید.',
        suggestedProvider: 'custom',
        suggestedBaseUrl: 'https://api.groq.com/openai/v1',
      };
    }
    if (key.startsWith('vck_')) {
      return {
        tone: 'warn',
        message: 'این کلید متعلق به Vercel AI Gateway است. گزینه «سرویس دلخواه» را انتخاب کنید.',
        suggestedProvider: 'custom',
        suggestedBaseUrl: 'https://ai-gateway.vercel.sh/v1',
      };
    }
    if (key.startsWith('sk-') && !key.startsWith('sk-ant-')) {
      return {
        tone: 'warn',
        message: 'کلیدهای Anthropic (Claude) معمولاً با sk-ant- شروع می‌شوند. مطمئن شوید کلید سرویس درست را انتخاب کرده‌اید.',
      };
    }
  }

  return null;
}

export function isPersonalProvider(provider: AIProvider): provider is PersonalAIProvider {
  return provider !== 'server_gemini';
}

export function emptyProviderConfig(): ProviderKeyConfig {
  return { apiKey: '', model: '', baseUrl: '' };
}

export function detectCustomSlot(baseUrl?: string): CustomPresetSlot {
  const base = String(baseUrl || '').trim().toLowerCase();
  if (base.includes('openrouter.ai')) return 'openrouter';
  if (base.includes('api.deepseek.com')) return 'deepseek';
  if (base.includes('api.groq.com')) return 'groq';
  if (base.includes('ai-gateway.vercel.sh')) return 'vercel';
  if (base.includes('api.cerebras.ai')) return 'cerebras';
  if (base.includes('api.sambanova.ai') || base.includes('cloud.sambanova.ai')) return 'sambanova';
  if (base.includes('freemodel.in')) return 'freemodel';
  return 'custom';
}

export function resolveSettingsCardId(settings: Pick<AISettings, 'provider' | 'baseUrl'>): SettingsCardId {
  if (settings.provider !== 'custom') return settings.provider;
  return detectCustomSlot(settings.baseUrl);
}

export function ensureProviderConfigs(
  settings: Partial<AISettings>
): Partial<Record<PersonalAIProvider, ProviderKeyConfig>> {
  const existing = settings.providerConfigs && typeof settings.providerConfigs === 'object'
    ? { ...settings.providerConfigs }
    : {};

  const provider = settings.provider || 'server_gemini';
  if (isPersonalProvider(provider)) {
    const hasLegacyValues =
      Boolean(settings.apiKey) || Boolean(settings.model) || Boolean(settings.baseUrl);
    if (!existing[provider] && hasLegacyValues) {
      existing[provider] = {
        apiKey: String(settings.apiKey || ''),
        model: String(settings.model || ''),
        baseUrl: String(settings.baseUrl || ''),
      };
    }
  }
  return existing;
}

export function ensureCustomPresetConfigs(
  settings: Partial<AISettings>,
  providerConfigs?: Partial<Record<PersonalAIProvider, ProviderKeyConfig>>
): Partial<Record<CustomPresetSlot, ProviderKeyConfig>> {
  const existing: Partial<Record<CustomPresetSlot, ProviderKeyConfig>> =
    settings.customPresetConfigs && typeof settings.customPresetConfigs === 'object'
      ? { ...settings.customPresetConfigs }
      : {};

  // Migrate legacy single `providerConfigs.custom` entry into its matching preset slot
  const legacyCustom = providerConfigs?.custom || (settings.provider === 'custom'
    ? {
        apiKey: String(settings.apiKey || ''),
        model: String(settings.model || ''),
        baseUrl: String(settings.baseUrl || ''),
      }
    : undefined);

  if (legacyCustom && (legacyCustom.apiKey || legacyCustom.model || legacyCustom.baseUrl)) {
    const slot = detectCustomSlot(legacyCustom.baseUrl);
    if (!existing[slot]) {
      existing[slot] = {
        apiKey: String(legacyCustom.apiKey || ''),
        model: String(legacyCustom.model || ''),
        baseUrl: String(legacyCustom.baseUrl || ''),
      };
    }
  }

  return existing;
}

export function normalizeAISettings(raw: Partial<AISettings> | null | undefined): AISettings {
  const provider: AIProvider =
    raw?.provider === 'gemini' ||
    raw?.provider === 'openai' ||
    raw?.provider === 'anthropic' ||
    raw?.provider === 'custom' ||
    raw?.provider === 'server_gemini'
      ? raw.provider
      : 'server_gemini';

  const providerConfigs = ensureProviderConfigs({
    provider,
    model: raw?.model,
    baseUrl: raw?.baseUrl,
    apiKey: raw?.apiKey,
    providerConfigs: raw?.providerConfigs,
  });

  const customPresetConfigs = ensureCustomPresetConfigs(
    {
      provider,
      model: raw?.model,
      baseUrl: raw?.baseUrl,
      apiKey: raw?.apiKey,
      customPresetConfigs: raw?.customPresetConfigs,
    },
    providerConfigs
  );

  let activeConfig = emptyProviderConfig();
  if (provider === 'custom') {
    const activeSlot = detectCustomSlot(raw?.baseUrl || providerConfigs.custom?.baseUrl);
    activeConfig = customPresetConfigs[activeSlot] || providerConfigs.custom || emptyProviderConfig();
  } else if (isPersonalProvider(provider)) {
    activeConfig = providerConfigs[provider] || emptyProviderConfig();
  }

  const keyPool: AIKeyEntry[] = Array.isArray(raw?.keyPool)
    ? raw.keyPool
        .filter((e): e is NonNullable<AISettings['keyPool']>[number] => Boolean(e && typeof e === 'object'))
        .map((e, idx) => ({
          id: String(e.id || `key_${idx + 1}`),
          label: String(e.label || `کلید ${idx + 1}`).slice(0, 80),
          provider: (e.provider === 'gemini' ||
          e.provider === 'openai' ||
          e.provider === 'anthropic' ||
          e.provider === 'custom'
            ? e.provider
            : 'gemini') as Exclude<AIProvider, 'server_gemini'>,
          apiKey: String(e.apiKey || ''),
          model: String(e.model || '').slice(0, 120),
          baseUrl: String(e.baseUrl || '').slice(0, 240),
          enabled: e.enabled !== false,
          useForSimple: e.useForSimple !== false,
          useForCoding: e.useForCoding !== false,
          ...(e.useForReview !== undefined ? { useForReview: Boolean(e.useForReview) } : {}),
          ...(e.useForChat !== undefined ? { useForChat: Boolean(e.useForChat) } : {}),
          ...(e.useForRoadmap !== undefined ? { useForRoadmap: Boolean(e.useForRoadmap) } : {}),
          ...(e.useForImage !== undefined ? { useForImage: Boolean(e.useForImage) } : {}),
          ...(Array.isArray(e.discoveredModels)
            ? {
                discoveredModels: e.discoveredModels
                  .filter((m): m is string => typeof m === 'string' && Boolean(m.trim()))
                  .map((m) => m.trim().slice(0, 140))
                  .slice(0, 500),
              }
            : {}),
          ...(Array.isArray(e.freeModels)
            ? {
                freeModels: e.freeModels
                  .filter((m): m is string => typeof m === 'string' && Boolean(m.trim()))
                  .map((m) => m.trim().slice(0, 140))
                  .slice(0, 200),
              }
            : {}),
          ...(typeof e.totalModelsCount === 'number' && Number.isFinite(e.totalModelsCount)
            ? { totalModelsCount: Math.max(0, Math.round(e.totalModelsCount)) }
            : {}),
          ...(typeof e.modelsSyncedAt === 'string' && e.modelsSyncedAt.trim()
            ? { modelsSyncedAt: e.modelsSyncedAt.trim() }
            : {}),
        }))
    : [];

  const multiModelMode: MultiModelMode = raw?.multiModelMode === 'synthesize' ? 'synthesize' : 'failover';
  const simpleMultiMode: MultiModelMode = raw?.simpleMultiMode === 'synthesize' ? 'synthesize' : 'failover';
  const codingMultiMode: MultiModelMode =
    raw?.codingMultiMode === 'synthesize'
      ? 'synthesize'
      : raw?.codingMultiMode === 'failover'
      ? 'failover'
      : multiModelMode;
  const activeTaskProfile: AITaskProfile | undefined =
    raw?.activeTaskProfile === 'simple' ||
    raw?.activeTaskProfile === 'coding' ||
    raw?.activeTaskProfile === 'review' ||
    raw?.activeTaskProfile === 'chat' ||
    raw?.activeTaskProfile === 'roadmap' ||
    raw?.activeTaskProfile === 'image'
      ? raw.activeTaskProfile
      : undefined;

  return {
    provider,
    model: isPersonalProvider(provider)
      ? activeConfig.model !== undefined && activeConfig.model !== ''
        ? activeConfig.model
        : String(raw?.model || '')
      : String(raw?.model || ''),
    baseUrl:
      provider === 'custom'
        ? activeConfig.baseUrl !== undefined && activeConfig.baseUrl !== ''
          ? activeConfig.baseUrl
          : String(raw?.baseUrl || '')
        : '',
    apiKey: isPersonalProvider(provider)
      ? activeConfig.apiKey !== undefined && activeConfig.apiKey !== ''
        ? activeConfig.apiKey
        : String(raw?.apiKey || '')
      : '',
    githubToken: String(raw?.githubToken || ''),
    providerConfigs,
    customPresetConfigs,
    keyPool,
    multiModelMode,
    activeTaskProfile,
    simpleMultiMode,
    codingMultiMode,
    parallelKeyCount: normalizeParallelKeyCount(
      raw?.parallelKeyCount,
      codingMultiMode === 'synthesize' ? 2 : 1
    ),
  };
}

export function isKeyEnabledForProfile(
  entry: Pick<
    AIKeyEntry,
    'useForSimple' | 'useForCoding' | 'useForReview' | 'useForChat' | 'useForRoadmap' | 'useForImage'
  >,
  profile: AITaskProfile
): boolean {
  if (profile === 'image') return entry.useForImage === true;
  if (profile === 'coding') return entry.useForCoding !== false;
  if (profile === 'review') {
    return entry.useForReview !== undefined ? entry.useForReview : entry.useForCoding !== false;
  }
  if (profile === 'roadmap') {
    return entry.useForRoadmap !== undefined ? entry.useForRoadmap : entry.useForCoding !== false;
  }
  if (profile === 'chat') {
    return entry.useForChat !== undefined ? entry.useForChat : entry.useForSimple !== false;
  }
  return entry.useForSimple !== false;
}

export function isKeyImageOnly(
  entry: Pick<
    AIKeyEntry,
    'useForSimple' | 'useForCoding' | 'useForReview' | 'useForChat' | 'useForRoadmap' | 'useForImage'
  >
): boolean {
  if (entry.useForImage !== true) return false;
  return (
    !isKeyEnabledForProfile(entry, 'coding') &&
    !isKeyEnabledForProfile(entry, 'review') &&
    !isKeyEnabledForProfile(entry, 'chat') &&
    !isKeyEnabledForProfile(entry, 'roadmap')
  );
}

export function hasExplicitImageKeysInPool(settings: AISettings): boolean {
  return (settings.keyPool || []).some(
    (entry) => entry.enabled !== false && sanitizeApiKey(entry.apiKey) && entry.useForImage === true
  );
}

/**
 * Returns true when the active single-slot API key matches an enabled image-only key
 * in the pool, so text/chat/coding/review/roadmap requests never consume its quota.
 */
export function isActiveKeyImageOnly(settings: AISettings): boolean {
  if (settings.provider === 'server_gemini') return false;
  const cleanedActive = sanitizeApiKey(settings.apiKey);
  if (!cleanedActive) return false;
  return (settings.keyPool || []).some(
    (entry) =>
      entry.enabled !== false &&
      isKeyImageOnly(entry) &&
      sanitizeApiKey(entry.apiKey) === cleanedActive
  );
}

export function getImagePoolEntries(settings: AISettings): AIKeyEntry[] {
  const enabled = (settings.keyPool || []).filter(
    (entry) => entry.enabled !== false && sanitizeApiKey(entry.apiKey)
  );
  const explicit = enabled.filter((entry) => entry.useForImage === true);
  return explicit.length > 0 ? explicit : enabled;
}

/**
 * Returns enabled pool keys ordered for the requested task profile.
 * - Image-only keys are strictly excluded from text/code/review/roadmap/chat profiles.
 * - For 'image': returns only keys marked for image generation when any are explicitly marked.
 * - For text profiles: puts keys assigned to that role first in user priority order,
 *   followed by remaining non-image-only keys as failover backups so coding never hits a limit.
 */
export function getPoolEntriesForProfile(
  settings: AISettings,
  profile: AITaskProfile
): AIKeyEntry[] {
  const enabled = (settings.keyPool || []).filter(
    (entry) => entry.enabled !== false && sanitizeApiKey(entry.apiKey)
  );
  if (enabled.length === 0) return [];

  if (profile === 'image') {
    const explicit = enabled.filter((e) => e.useForImage === true);
    return explicit.length > 0 ? explicit : enabled;
  }

  const textEligible = enabled.filter((e) => !isKeyImageOnly(e));
  if (textEligible.length === 0) return [];

  const matched = textEligible.filter((e) => isKeyEnabledForProfile(e, profile));
  const backups = textEligible.filter((e) => !isKeyEnabledForProfile(e, profile));
  return [...matched, ...backups];
}

export function resolveEffectiveMultiMode(
  settings: AISettings,
  profile: AITaskProfile
): MultiModelMode {
  if (profile === 'simple' || profile === 'chat') {
    return settings.simpleMultiMode === 'synthesize' ? 'synthesize' : 'failover';
  }
  if (settings.codingMultiMode === 'synthesize') return 'synthesize';
  if (settings.codingMultiMode === 'failover') return 'failover';
  return settings.multiModelMode === 'synthesize' ? 'synthesize' : 'failover';
}

/**
 * Updates the active provider's fields and mirrors them into `providerConfigs`
 * (and `customPresetConfigs` for OpenRouter/DeepSeek/Groq/Custom)
 * so switching providers never loses or leaks keys across services.
 */
export function updateActiveProviderFields(
  current: AISettings,
  patch: Partial<Pick<AISettings, 'apiKey' | 'model' | 'baseUrl'>>
): AISettings {
  const configs = ensureProviderConfigs(current);
  const customConfigs = ensureCustomPresetConfigs(current, configs);
  const nextModel = patch.model !== undefined ? patch.model : current.model;
  const nextBaseUrl = patch.baseUrl !== undefined ? patch.baseUrl : current.baseUrl;
  const nextApiKey = patch.apiKey !== undefined ? patch.apiKey : current.apiKey;

  if (isPersonalProvider(current.provider)) {
    configs[current.provider] = {
      apiKey: nextApiKey,
      model: nextModel,
      baseUrl: nextBaseUrl,
    };
  }

  if (current.provider === 'custom') {
    const slot = detectCustomSlot(nextBaseUrl);
    customConfigs[slot] = {
      apiKey: nextApiKey,
      model: nextModel,
      baseUrl: nextBaseUrl,
    };
  }

  return {
    ...current,
    model: nextModel,
    baseUrl: nextBaseUrl,
    apiKey: nextApiKey,
    providerConfigs: configs,
    customPresetConfigs: customConfigs,
  };
}

/**
 * Switches the active AI provider while saving the previous provider's
 * personal key/model/baseUrl and loading the target provider's saved values.
 */
export function switchProviderSettings(
  current: AISettings,
  nextProvider: AIProvider
): AISettings {
  if (current.provider === nextProvider) return current;

  const configs = ensureProviderConfigs(current);
  const customConfigs = ensureCustomPresetConfigs(current, configs);
  if (isPersonalProvider(current.provider)) {
    configs[current.provider] = {
      apiKey: current.apiKey,
      model: current.model,
      baseUrl: current.baseUrl,
    };
  }
  if (current.provider === 'custom') {
    const slot = detectCustomSlot(current.baseUrl);
    customConfigs[slot] = {
      apiKey: current.apiKey,
      model: current.model,
      baseUrl: current.baseUrl,
    };
  }

  if (!isPersonalProvider(nextProvider)) {
    return {
      ...current,
      provider: nextProvider,
      model: '',
      baseUrl: '',
      apiKey: '',
      providerConfigs: configs,
      customPresetConfigs: customConfigs,
    };
  }

  const target = configs[nextProvider] || emptyProviderConfig();
  return {
    ...current,
    provider: nextProvider,
    model: target.model || '',
    baseUrl: target.baseUrl || '',
    apiKey: target.apiKey || '',
    providerConfigs: configs,
    customPresetConfigs: customConfigs,
  };
}

/**
 * Switches cleanly between all 8 Settings cards (including independent slots
 * for OpenRouter, DeepSeek, Groq, and Custom) without wiping or leaking any key.
 */
export function switchToSettingsCard(
  current: AISettings,
  targetCard: SettingsCardId,
  defaults?: { baseUrl?: string; model?: string }
): AISettings {
  const configs = ensureProviderConfigs(current);
  const customConfigs = ensureCustomPresetConfigs(current, configs);

  // Save current active card into its own slot first
  if (current.provider === 'custom') {
    const currentSlot = detectCustomSlot(current.baseUrl);
    customConfigs[currentSlot] = {
      apiKey: current.apiKey,
      model: current.model,
      baseUrl: current.baseUrl,
    };
    configs.custom = customConfigs[currentSlot];
  } else if (isPersonalProvider(current.provider)) {
    configs[current.provider] = {
      apiKey: current.apiKey,
      model: current.model,
      baseUrl: current.baseUrl,
    };
  }

  if (targetCard === 'server_gemini') {
    return {
      ...current,
      provider: 'server_gemini',
      model: '',
      baseUrl: '',
      apiKey: '',
      providerConfigs: configs,
      customPresetConfigs: customConfigs,
    };
  }

  if (
    targetCard === 'openrouter' ||
    targetCard === 'deepseek' ||
    targetCard === 'groq' ||
    targetCard === 'vercel' ||
    targetCard === 'cerebras' ||
    targetCard === 'sambanova' ||
    targetCard === 'freemodel' ||
    targetCard === 'custom'
  ) {
    const saved = customConfigs[targetCard] || emptyProviderConfig();
    const resolvedBaseUrl = saved.baseUrl || defaults?.baseUrl || '';
    const resolvedModel = saved.model || defaults?.model || '';
    const nextSlotConfig: ProviderKeyConfig = {
      apiKey: saved.apiKey || '',
      model: resolvedModel,
      baseUrl: resolvedBaseUrl,
    };
    customConfigs[targetCard] = nextSlotConfig;
    configs.custom = nextSlotConfig;
    return {
      ...current,
      provider: 'custom',
      apiKey: nextSlotConfig.apiKey,
      model: nextSlotConfig.model,
      baseUrl: nextSlotConfig.baseUrl,
      providerConfigs: configs,
      customPresetConfigs: customConfigs,
    };
  }

  const target = configs[targetCard] || emptyProviderConfig();
  return {
    ...current,
    provider: targetCard,
    apiKey: target.apiKey || '',
    model: target.model || '',
    baseUrl: '',
    providerConfigs: configs,
    customPresetConfigs: customConfigs,
  };
}

export function applyGuidePreset(
  current: AISettings,
  preset: {
    provider: PersonalAIProvider;
    model?: string;
    baseUrl?: string;
  }
): AISettings {
  const targetCard: SettingsCardId =
    preset.provider === 'custom'
      ? detectCustomSlot(preset.baseUrl)
      : preset.provider;

  const switched = switchToSettingsCard(current, targetCard, {
    baseUrl: preset.baseUrl,
    model: preset.model,
  });

  return updateActiveProviderFields(switched, {
    model: preset.model !== undefined ? preset.model : switched.model,
    baseUrl: preset.baseUrl !== undefined ? preset.baseUrl : switched.baseUrl,
  });
}

export function hasSavedKeyForProvider(
  settings: AISettings,
  provider: AIProvider
): boolean {
  if (!isPersonalProvider(provider)) return false;
  if (settings.provider === provider) {
    return Boolean(sanitizeApiKey(settings.apiKey));
  }
  const saved = settings.providerConfigs?.[provider]?.apiKey || '';
  return Boolean(sanitizeApiKey(saved));
}

export function hasSavedKeyForCard(
  settings: AISettings,
  cardId: SettingsCardId
): boolean {
  if (cardId === 'server_gemini') return false;
  const activeCard = resolveSettingsCardId(settings);
  if (activeCard === cardId) {
    return Boolean(sanitizeApiKey(settings.apiKey));
  }
  if (
    cardId === 'openrouter' ||
    cardId === 'deepseek' ||
    cardId === 'groq' ||
    cardId === 'vercel' ||
    cardId === 'cerebras' ||
    cardId === 'sambanova' ||
    cardId === 'freemodel' ||
    cardId === 'custom'
  ) {
    const saved = settings.customPresetConfigs?.[cardId]?.apiKey || '';
    if (saved) return Boolean(sanitizeApiKey(saved));
    // Fallback for legacy single `providerConfigs.custom`
    const legacy = settings.providerConfigs?.custom;
    if (legacy?.apiKey && detectCustomSlot(legacy.baseUrl) === cardId) {
      return Boolean(sanitizeApiKey(legacy.apiKey));
    }
    return false;
  }
  const saved = settings.providerConfigs?.[cardId]?.apiKey || '';
  return Boolean(sanitizeApiKey(saved));
}

export function maskApiKey(raw: string): string {
  const clean = sanitizeApiKey(raw);
  if (!clean) return '';
  if (clean.length <= 10) return '••••••';
  return `${clean.slice(0, 6)}••••${clean.slice(-4)}`;
}
