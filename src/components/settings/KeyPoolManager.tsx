'use client';

import { useState } from 'react';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AIKeyEntry, AISettings, MultiModelMode } from '@/types';
import { testAIConnectionApi } from '@/lib/api';
import { maskApiKey, sanitizeApiKey, validateHeaderSafeToken } from '@/lib/aiKeyConfig';
import { makeId } from '@/lib/storage';
import { MultiKeyGuideCard } from '@/components/settings/MultiKeyGuideCard';

interface KeyPoolManagerProps {
  settings: AISettings;
  onChangeSettings: (next: AISettings) => boolean | void;
  onOpenProviderGuide?: () => void;
}

type PoolOptionId =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'vercel'
  | 'cerebras'
  | 'sambanova'
  | 'deepseek'
  | 'openai'
  | 'anthropic'
  | 'custom';

interface PoolProviderOption {
  id: PoolOptionId;
  provider: AIKeyEntry['provider'];
  label: string;
  defaultModel: string;
  defaultBaseUrl: string;
  placeholder: string;
  showBaseUrl?: boolean;
}

const POOL_PROVIDERS: PoolProviderOption[] = [
  {
    id: 'gemini',
    provider: 'gemini',
    label: 'Gemini (Google AI Studio)',
    defaultModel: 'gemini-3.5-flash-lite',
    defaultBaseUrl: '',
    placeholder: 'AIzaSy...',
  },
  {
    id: 'groq',
    provider: 'custom',
    label: 'Groq (سریع و رایگان)',
    defaultModel: 'openai/gpt-oss-120b',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    placeholder: 'gsk_...',
  },
  {
    id: 'openrouter',
    provider: 'custom',
    label: 'OpenRouter (چندمدلی)',
    defaultModel: 'openrouter/free',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    placeholder: 'sk-or-v1-...',
  },
  {
    id: 'vercel',
    provider: 'custom',
    label: 'Vercel AI Gateway (چندمدلی)',
    defaultModel: 'openai/gpt-oss-120b',
    defaultBaseUrl: 'https://ai-gateway.vercel.sh/v1',
    placeholder: 'vck_...',
  },
  {
    id: 'cerebras',
    provider: 'custom',
    label: 'Cerebras (فوق‌سریع)',
    defaultModel: 'gpt-oss-120b',
    defaultBaseUrl: 'https://api.cerebras.ai/v1',
    placeholder: 'Cerebras API key...',
  },
  {
    id: 'sambanova',
    provider: 'custom',
    label: 'SambaNova Cloud',
    defaultModel: 'gpt-oss-120b',
    defaultBaseUrl: 'https://api.sambanova.ai/v1',
    placeholder: 'SambaNova API key...',
  },
  {
    id: 'deepseek',
    provider: 'custom',
    label: 'DeepSeek',
    defaultModel: 'deepseek-flash',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    placeholder: 'sk-...',
  },
  {
    id: 'openai',
    provider: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-6-luna',
    defaultBaseUrl: '',
    placeholder: 'sk-proj-...',
  },
  {
    id: 'anthropic',
    provider: 'anthropic',
    label: 'Anthropic Claude',
    defaultModel: 'claude-sonnet-5-6',
    defaultBaseUrl: '',
    placeholder: 'sk-ant-...',
  },
  {
    id: 'custom',
    provider: 'custom',
    label: 'سرویس دلخواه (HTTPS)',
    defaultModel: 'gpt-6-luna',
    defaultBaseUrl: '',
    placeholder: 'API key...',
    showBaseUrl: true,
  },
];

function detectOptionFromKey(key: string): PoolOptionId | null {
  if (key.startsWith('AIza')) return 'gemini';
  if (key.startsWith('gsk_')) return 'groq';
  if (key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('vck_')) return 'vercel';
  if (key.startsWith('sk-ant-')) return 'anthropic';
  return null;
}

function getPoolBadgeLabel(entry: AIKeyEntry): string {
  const b = (entry.baseUrl || '').toLowerCase();
  if (b.includes('groq.com')) return 'groq';
  if (b.includes('openrouter.ai')) return 'openrouter';
  if (b.includes('ai-gateway.vercel.sh')) return 'vercel';
  if (b.includes('api.cerebras.ai')) return 'cerebras';
  if (b.includes('api.sambanova.ai')) return 'sambanova';
  if (b.includes('deepseek.com')) return 'deepseek';
  return entry.provider;
}

export function KeyPoolManager({
  settings,
  onChangeSettings,
  onOpenProviderGuide,
}: KeyPoolManagerProps) {
  const pool = settings.keyPool || [];
  const mode: MultiModelMode = settings.multiModelMode === 'synthesize' ? 'synthesize' : 'failover';

  const [label, setLabel] = useState('');
  const [optionId, setOptionId] = useState<PoolOptionId>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [showNewKey, setShowNewKey] = useState(false);
  const [showGuide, setShowGuide] = useState(pool.length === 0);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testingAll, setTestingAll] = useState(false);
  const [testStatuses, setTestStatuses] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [error, setError] = useState('');

  const selectedMeta = POOL_PROVIDERS.find((p) => p.id === optionId) || POOL_PROVIDERS[0];

  const handleModeChange = (nextMode: MultiModelMode) => {
    onChangeSettings({ ...settings, multiModelMode: nextMode });
  };

  const handleKeyInput = (raw: string) => {
    setApiKey(raw);
    setError('');
    const cleaned = sanitizeApiKey(raw);
    const detected = detectOptionFromKey(cleaned);
    if (detected && detected !== optionId) {
      const meta = POOL_PROVIDERS.find((p) => p.id === detected);
      if (meta) {
        setOptionId(detected);
        setModel('');
        setBaseUrl(meta.defaultBaseUrl);
      }
    }
  };

  const handleAddKey = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanedKey = sanitizeApiKey(apiKey);
    if (!cleanedKey) {
      setError('کلید API را وارد کن.');
      return;
    }
    const keyErr = validateHeaderSafeToken(cleanedKey, 'کلید API');
    if (keyErr) {
      setError(keyErr);
      return;
    }

    const detected = detectOptionFromKey(cleanedKey);
    const effectiveMeta =
      POOL_PROVIDERS.find((p) => p.id === (detected && optionId === 'custom' ? detected : optionId)) ||
      selectedMeta;

    const cleanedBase =
      effectiveMeta.provider === 'custom'
        ? (effectiveMeta.id === 'custom' ? baseUrl.trim() : effectiveMeta.defaultBaseUrl || baseUrl.trim()).replace(/\/+$/, '')
        : '';

    if (effectiveMeta.provider === 'custom') {
      if (!cleanedBase) {
        setError('برای سرویس دلخواه، آدرس Base URL با https:// را وارد کن.');
        return;
      }
      if (!/^https:\/\//i.test(cleanedBase)) {
        setError('آدرس Base URL باید با https:// شروع شود.');
        return;
      }
    }
    if (pool.length >= 12) {
      setError('حداکثر ۱۲ کلید همزمان قابل ذخیره است.');
      return;
    }

    const entry: AIKeyEntry = {
      id: makeId('key'),
      label: label.trim() || `${effectiveMeta.label.split(' (')[0]} #${pool.length + 1}`,
      provider: effectiveMeta.provider,
      apiKey: cleanedKey,
      model: model.trim() || effectiveMeta.defaultModel,
      baseUrl: cleanedBase,
      enabled: true,
    };

    onChangeSettings({
      ...settings,
      keyPool: [...pool, entry],
    });
    setLabel('');
    setApiKey('');
    setModel('');
    setBaseUrl('');
  };

  const handleTestPoolKey = async (entry: AIKeyEntry) => {
    if (testingId || testingAll) return;
    setTestingId(entry.id);
    setTestStatuses((prev) => {
      const next = { ...prev };
      delete next[entry.id];
      return next;
    });
    try {
      const singleSettings: AISettings = {
        ...settings,
        provider: entry.provider,
        apiKey: sanitizeApiKey(entry.apiKey),
        model: entry.model || '',
        baseUrl: entry.baseUrl || '',
        keyPool: [],
        multiModelMode: 'failover',
      };
      const res = await testAIConnectionApi(singleSettings);
      setTestStatuses((prev) => ({
        ...prev,
        [entry.id]: { ok: true, text: res.reply || 'اتصال برقرار است.' },
      }));
    } catch (err) {
      setTestStatuses((prev) => ({
        ...prev,
        [entry.id]: {
          ok: false,
          text: err instanceof Error ? err.message : 'اتصال برقرار نشد.',
        },
      }));
    } finally {
      setTestingId(null);
    }
  };

  const handleTestAllKeys = async () => {
    const enabledEntries = pool.filter((k) => k.enabled !== false && sanitizeApiKey(k.apiKey));
    if (enabledEntries.length === 0 || testingAll || testingId) return;
    setTestingAll(true);
    setTestStatuses({});
    try {
      await Promise.allSettled(
        enabledEntries.map(async (entry) => {
          try {
            const singleSettings: AISettings = {
              ...settings,
              provider: entry.provider,
              apiKey: sanitizeApiKey(entry.apiKey),
              model: entry.model || '',
              baseUrl: entry.baseUrl || '',
              keyPool: [],
              multiModelMode: 'failover',
            };
            const res = await testAIConnectionApi(singleSettings);
            setTestStatuses((prev) => ({
              ...prev,
              [entry.id]: { ok: true, text: res.reply || 'اتصال برقرار است.' },
            }));
          } catch (err) {
            setTestStatuses((prev) => ({
              ...prev,
              [entry.id]: {
                ok: false,
                text: err instanceof Error ? err.message : 'اتصال برقرار نشد.',
              },
            }));
          }
        })
      );
    } finally {
      setTestingAll(false);
    }
  };

  const handleToggleEnabled = (id: string) => {
    onChangeSettings({
      ...settings,
      keyPool: pool.map((k) => (k.id === id ? { ...k, enabled: !k.enabled } : k)),
    });
  };

  const handleDelete = (id: string) => {
    onChangeSettings({
      ...settings,
      keyPool: pool.filter((k) => k.id !== id),
    });
  };

  const activeCount = pool.filter((k) => k.enabled !== false && sanitizeApiKey(k.apiKey)).length;

  return (
    <section className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] p-3.5 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-white/[0.08]">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <h2 className="text-[13px] sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
              استخر چندکلیدی و اجرای همزمان چند هوش مصنوعی
            </h2>
          </div>
          <p className="text-[11.5px] sm:text-xs text-slate-500 dark:text-slate-400 leading-5">
            چند کلید API اضافه کن تا کل سایت (نقشه راه، ایده‌ها، مشاور هدف و چت) بدون خطا و با کیفیت بالاتر کار کند.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] hover:border-[#00d294]/40 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <span>آموزش چند کلید</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform shrink-0 ${showGuide ? 'rotate-180' : ''}`}
            />
          </button>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-[#00d294]/10 border border-emerald-500/25 text-[11px] font-semibold text-emerald-700 dark:text-[#00d294] tabular-nums shrink-0">
            {activeCount} کلید فعال
          </span>
          {activeCount >= 2 && (
            <button
              type="button"
              disabled={testingAll || Boolean(testingId)}
              onClick={() => void handleTestAllKeys()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-500/35 dark:border-[#00d294]/35 bg-white dark:bg-[#09090b] hover:bg-emerald-50 dark:hover:bg-[#00d294]/10 text-[11px] font-semibold text-emerald-700 dark:text-[#00d294] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {testingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Activity className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>تست همه</span>
            </button>
          )}
        </div>
      </div>

      {showGuide && <MultiKeyGuideCard onOpenProviderGuide={onOpenProviderGuide} />}

      {/* Execution mode toggle */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => handleModeChange('failover')}
          className={`rounded-xl border p-3 text-right transition-colors cursor-pointer space-y-1 ${
            mode === 'failover'
              ? 'border-emerald-500 dark:border-[#00d294]/50 bg-emerald-50/70 dark:bg-[#00d294]/10'
              : 'border-slate-200 dark:border-white/[0.08] bg-slate-50/40 dark:bg-[#09090b]/40 hover:bg-slate-100/70 dark:hover:bg-white/[0.04]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              پشتیبان خودکار (Failover)
            </span>
            {mode === 'failover' && (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0" />
            )}
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-5">
            کم‌مصرف در توکن؛ اگر یک کلید خطا داد یا محدود شد، خودکار به کلید بعدی می‌رود.
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleModeChange('synthesize')}
          className={`rounded-xl border p-3 text-right transition-colors cursor-pointer space-y-1 ${
            mode === 'synthesize'
              ? 'border-emerald-500 dark:border-[#00d294]/50 bg-emerald-50/70 dark:bg-[#00d294]/10'
              : 'border-slate-200 dark:border-white/[0.08] bg-slate-50/40 dark:bg-[#09090b]/40 hover:bg-slate-100/70 dark:hover:bg-white/[0.04]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294]" />
              <span>مشاوره ترکیبی همزمان (چند مدل)</span>
            </span>
            {mode === 'synthesize' && (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0" />
            )}
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-5">
            در ساخت نقشه راه، هدف و ایده‌ها، همزمان از ۲–۳ کلید نظر می‌گیرد و بهترین خروجی ترکیبی را می‌سازد.
          </p>
        </button>
      </div>

      {/* Existing pool list */}
      {pool.length > 0 && (
        <div className="space-y-2">
          {pool.map((entry) => {
            const revealed = Boolean(revealedIds[entry.id]);
            const status = testStatuses[entry.id];
            const isTesting = testingId === entry.id;
            return (
              <div
                key={entry.id}
                className={`rounded-xl border px-3 py-2.5 space-y-2 transition-colors ${
                  entry.enabled !== false
                    ? 'border-slate-200 dark:border-white/[0.1] bg-slate-50/60 dark:bg-[#09090b]/60'
                    : 'border-dashed border-slate-200 dark:border-white/[0.08] opacity-60'
                }`}
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {entry.label}
                      </span>
                      <span className="text-[10.5px] font-mono text-emerald-700 dark:text-[#00d294]">
                        {getPoolBadgeLabel(entry)}
                      </span>
                      {entry.model && (
                        <span dir="ltr" className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                          {entry.model}
                        </span>
                      )}
                    </div>
                    <div dir="ltr" className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 truncate text-right">
                      {revealed ? entry.apiKey : maskApiKey(entry.apiKey)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={isTesting}
                      onClick={() => void handleTestPoolKey(entry)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-medium cursor-pointer border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#18181b] text-zinc-700 dark:text-zinc-200 hover:border-[#00d294]/50 disabled:opacity-50"
                    >
                      {isTesting ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Activity className="w-3 h-3 text-emerald-600 dark:text-[#00d294]" />
                      )}
                      <span>تست</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIds((prev) => ({ ...prev, [entry.id]: !prev[entry.id] }))
                      }
                      aria-label={revealed ? 'مخفی کردن کلید' : 'نمایش کلید'}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleEnabled(entry.id)}
                      className={`px-2 py-1 rounded-md text-[10.5px] font-medium cursor-pointer border transition-colors ${
                        entry.enabled !== false
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-[#00d294]'
                          : 'border-slate-200 dark:border-white/[0.1] text-slate-500'
                      }`}
                    >
                      {entry.enabled !== false ? 'فعال' : 'خاموش'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(entry.id)}
                      aria-label={`حذف ${entry.label}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {status && (
                  <p
                    className={`text-[11px] leading-5 px-2.5 py-1.5 rounded-lg border ${
                      status.ok
                        ? 'border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300'
                        : 'border-red-300 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {status.text}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add new key form */}
      <form
        onSubmit={handleAddKey}
        className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/50 dark:bg-[#09090b]/45 p-3 space-y-2.5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="نام نمایشی (مثلاً: Gemini حساب دوم یا Groq)"
            className="rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
          />
          <select
            value={optionId}
            onChange={(e) => {
              const nextId = e.target.value as PoolOptionId;
              setOptionId(nextId);
              const meta = POOL_PROVIDERS.find((p) => p.id === nextId);
              if (meta) {
                setModel('');
                setBaseUrl(meta.defaultBaseUrl);
              }
            }}
            aria-label="انتخاب سرویس"
            className="rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
          >
            {POOL_PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[1.3fr_0.9fr] gap-2">
          <div className="relative">
            <input
              dir="ltr"
              type={showNewKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              value={apiKey}
              onChange={(e) => handleKeyInput(e.target.value)}
              placeholder={selectedMeta.placeholder}
              className="w-full rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] pl-9 pr-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
            <button
              type="button"
              onClick={() => setShowNewKey((v) => !v)}
              aria-label={showNewKey ? 'مخفی کردن' : 'نمایش'}
              className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              {showNewKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
          <input
            dir="ltr"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={selectedMeta.defaultModel}
            aria-label="نام مدل (اختیاری)"
            className="rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
          />
        </div>

        {selectedMeta.showBaseUrl && (
          <input
            dir="ltr"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.example.com/v1"
            className="w-full rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
          />
        )}

        {error && <p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <span>سرویس از روی پیشوند کلید (AIza / gsk_ / sk-or- / vck_ / sk-ant-) خودکار تشخیص داده می‌شود.</span>
          </span>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-white dark:text-[#09090b] text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>افزودن به استخر</span>
          </button>
        </div>
      </form>
    </section>
  );
}
