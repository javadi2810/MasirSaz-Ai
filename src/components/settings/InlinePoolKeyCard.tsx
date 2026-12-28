'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  KeyRound,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { maskApiKey, normalizeDetectedBaseUrl } from '@/lib/chatKeyPoolParser';
import type { PersonalAIProvider } from '@/lib/aiKeyConfig';
import { DiscoveredModelPicker } from '@/components/settings/DiscoveredModelPicker';

export type InlinePoolCardState =
  | {
      kind: 'error';
      message: string;
    }
  | {
      kind: 'entry';
      entryId: string;
      provider: PersonalAIProvider;
      apiKey: string;
      baseUrl: string;
      model: string;
      label: string;
      isDuplicate: boolean;
      status: 'testing' | 'connected' | 'failed';
      reply?: string;
      errorMessage?: string;
      modelUsed?: string;
      baseUrlUsed?: string;
      suggestedModels?: string[];
      discoveredModels?: string[];
      freeModels?: string[];
      totalModelsCount?: number;
    };

export interface InlinePoolKeyCardProps {
  item: InlinePoolCardState;
  darkSurface?: boolean;
  onRetry: (updated: {
    provider: PersonalAIProvider;
    baseUrl: string;
    model: string;
    label: string;
  }) => void;
  onDelete: () => void;
  onDismiss: () => void;
}

const PROVIDER_LABELS: Record<PersonalAIProvider, string> = {
  gemini: 'Gemini',
  openai: 'OpenAI',
  anthropic: 'Claude',
  custom: 'Custom',
};

export function InlinePoolKeyCard({
  item,
  darkSurface = false,
  onRetry,
  onDelete,
  onDismiss,
}: InlinePoolKeyCardProps) {
  const [provider, setProvider] = useState<PersonalAIProvider>(
    item.kind === 'entry' ? item.provider : 'custom'
  );
  const [baseUrl, setBaseUrl] = useState(item.kind === 'entry' ? item.baseUrl : '');
  const [model, setModel] = useState(item.kind === 'entry' ? item.model : '');
  const [label, setLabel] = useState(item.kind === 'entry' ? item.label : '');
  const [showConnectedModels, setShowConnectedModels] = useState(false);

  useEffect(() => {
    if (item.kind === 'entry') {
      setProvider(item.provider);
      setBaseUrl(item.baseUrl);
      setModel(item.model);
      setLabel(item.label);
    }
  }, [
    item.kind,
    item.kind === 'entry' ? item.entryId : '',
    item.kind === 'entry' ? item.provider : '',
    item.kind === 'entry' ? item.baseUrl : '',
    item.kind === 'entry' ? item.model : '',
    item.kind === 'entry' ? item.label : '',
    item.kind === 'entry' ? item.status : '',
  ]);

  const cardBaseCls = darkSurface
    ? 'bg-[#14161d] border-white/[0.1] text-zinc-100'
    : 'bg-white border-zinc-200 text-zinc-900 dark:bg-[#14161d] dark:border-white/[0.1] dark:text-zinc-100';

  const mutedTextCls = darkSurface
    ? 'text-zinc-400'
    : 'text-zinc-500 dark:text-zinc-400';

  const inputCls = darkSurface
    ? 'bg-[#0e1015] border-white/[0.12] text-zinc-100 placeholder:text-zinc-500 focus:border-[#00d294]/60'
    : 'bg-zinc-50 border-zinc-300 text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 dark:bg-[#0e1015] dark:border-white/[0.12] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-[#00d294]/60';

  if (item.kind === 'error') {
    return (
      <div
        role="alert"
        className={`mb-2 rounded-2xl border p-3 shadow-sm ${
          darkSurface
            ? 'bg-amber-950/35 border-amber-500/35 text-amber-100'
            : 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/35 dark:border-amber-500/35 dark:text-amber-100'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 text-xs leading-5">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <p>{item.message}</p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="بستن اعلان"
            className="p-1 rounded-lg opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  const isTesting = item.status === 'testing';
  const isConnected = item.status === 'connected';
  const isFailed = item.status === 'failed';

  const statusBorderCls = isConnected
    ? darkSurface
      ? 'border-emerald-500/40 bg-emerald-950/20'
      : 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-500/40 dark:bg-emerald-950/20'
    : isFailed
    ? darkSurface
      ? 'border-rose-500/40 bg-rose-950/20'
      : 'border-rose-200 bg-rose-50/70 dark:border-rose-500/40 dark:bg-rose-950/20'
    : cardBaseCls;

  const badgeCls = darkSurface
    ? 'bg-white/[0.08] text-zinc-200'
    : 'bg-zinc-100 text-zinc-700 dark:bg-white/[0.08] dark:text-zinc-200';

  const displayModel = item.modelUsed || item.model;
  const displayUrl = item.baseUrlUsed || item.baseUrl;
  const catalogModels =
    item.discoveredModels && item.discoveredModels.length > 0
      ? item.discoveredModels
      : item.suggestedModels || [];
  const catalogTotal =
    item.totalModelsCount && item.totalModelsCount > catalogModels.length
      ? item.totalModelsCount
      : catalogModels.length;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mb-2 rounded-2xl border p-3 shadow-sm space-y-2.5 text-xs ${cardBaseCls} ${statusBorderCls}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          {isTesting ? (
            <Loader2 className="w-4 h-4 text-emerald-500 animate-spin shrink-0 mt-0.5" />
          ) : isConnected ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
          )}

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold">
                {isTesting
                  ? 'در حال افزودن به استخر و تست اتصال...'
                  : isConnected
                  ? item.isDuplicate
                    ? 'کلید در استخر به‌روزرسانی شد و متصل است'
                    : 'به استخر اضافه شد و متصل است'
                  : 'در استخر ثبت شد ولی اتصال برقرار نشد'}
              </span>
              <span
                dir="ltr"
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-mono text-[10.5px] ${badgeCls}`}
              >
                <KeyRound className="w-3 h-3 opacity-70" />
                {maskApiKey(item.apiKey)}
              </span>
              <span className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-medium ${badgeCls}`}>
                {PROVIDER_LABELS[item.provider]}
              </span>
              {!isTesting && catalogTotal > 0 && (
                <span className="px-1.5 py-0.5 rounded-md text-[10.5px] font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                  {catalogTotal.toLocaleString('fa-IR')} مدل
                  {item.freeModels && item.freeModels.length > 0
                    ? ` (${item.freeModels.length.toLocaleString('fa-IR')} رایگان)`
                    : ''}
                </span>
              )}
            </div>

            {(displayUrl || displayModel) && (
              <div className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] ${mutedTextCls}`}>
                {displayUrl && (
                  <span dir="ltr" className="font-mono break-all">
                    {displayUrl}
                  </span>
                )}
                {displayModel && (
                  <span dir="ltr" className="font-mono">
                    model: {displayModel}
                  </span>
                )}
              </div>
            )}

            {isConnected && item.reply && (
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300 leading-5">
                پاسخ تست: {item.reply}
              </p>
            )}

            {isFailed && item.errorMessage && (
              <p className="text-[11px] text-rose-700 dark:text-rose-300 leading-5 break-words">
                {item.errorMessage}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="بستن کارت وضعیت کلید"
          className="p-1 rounded-lg opacity-65 hover:opacity-100 cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {isFailed && (
        <div className="pt-2.5 border-t border-current/10 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className={`text-[10.5px] ${mutedTextCls}`}>سرویس‌دهنده</span>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as PersonalAIProvider)}
                aria-label="سرویس‌دهنده کلید"
                className={`w-full rounded-xl border px-3 py-2 text-xs focus:outline-none ${inputCls}`}
              >
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic Claude</option>
                <option value="custom">سرویس سفارشی (HTTPS)</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className={`text-[10.5px] ${mutedTextCls}`}>نام دلخواه (اختیاری)</span>
              <input
                type="text"
                dir="auto"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="مثال: OpenRouter اصلی"
                aria-label="نام کلید در استخر"
                className={`w-full rounded-xl border px-3 py-2 text-xs text-right focus:outline-none ${inputCls}`}
              />
            </label>

            {provider === 'custom' && (
              <label className="block space-y-1 sm:col-span-2">
                <span className={`text-[10.5px] ${mutedTextCls}`}>
                  آدرس Base URL (الزامی برای سرویس سفارشی، با https://)
                </span>
                <input
                  type="url"
                  dir="ltr"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://openrouter.ai/api/v1"
                  aria-label="آدرس Base URL سرویس"
                  className={`w-full rounded-xl border px-3 py-2 text-xs font-mono text-left focus:outline-none ${inputCls}`}
                />
              </label>
            )}

            <label className="block space-y-1 sm:col-span-2">
              <span className={`text-[10.5px] ${mutedTextCls}`}>
                نام مدل (اختیاری — در صورت خالی بودن خودکار کشف می‌شود، مثل gpt-4o-mini یا openrouter/free)
              </span>
              <input
                type="text"
                dir="ltr"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="gpt-4o-mini"
                aria-label="نام مدل"
                className={`w-full rounded-xl border px-3 py-2 text-xs font-mono text-left focus:outline-none ${inputCls}`}
              />
            </label>

            {catalogModels.length > 0 && (
              <div className="sm:col-span-2">
                <DiscoveredModelPicker
                  models={catalogModels}
                  freeModels={item.freeModels}
                  totalCount={catalogTotal}
                  selectedModel={model}
                  onSelect={(m) => setModel(m)}
                  darkSurface={darkSurface}
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                const rawUrl = provider === 'custom' ? baseUrl.trim() : '';
                const nextUrl =
                  rawUrl && !/^http:\/\//i.test(rawUrl)
                    ? normalizeDetectedBaseUrl(rawUrl)
                    : rawUrl;
                if (provider === 'custom' && nextUrl !== baseUrl) {
                  setBaseUrl(nextUrl);
                }
                onRetry({
                  provider,
                  baseUrl: nextUrl,
                  model: model.trim(),
                  label: label.trim(),
                });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تست مجدد و ذخیره</span>
            </button>

            <button
              type="button"
              onClick={onDelete}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                darkSurface
                  ? 'border-rose-500/35 text-rose-300 hover:bg-rose-500/15'
                  : 'border-rose-200 text-rose-700 hover:bg-rose-100/70 dark:border-rose-500/35 dark:text-rose-300 dark:hover:bg-rose-500/15'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف از استخر</span>
            </button>
          </div>
        </div>
      )}

      {isConnected && (
        <div className="space-y-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-2">
            {catalogModels.length > 0 && (
              <button
                type="button"
                onClick={() => setShowConnectedModels((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                  darkSurface
                    ? 'border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/10'
                    : 'border-emerald-300 text-emerald-700 hover:bg-emerald-100/70 dark:border-emerald-500/35 dark:text-emerald-300 dark:hover:bg-emerald-500/10'
                }`}
              >
                <span>
                  {showConnectedModels
                    ? 'بستن فهرست مدل‌ها'
                    : `انتخاب از بین ${catalogTotal.toLocaleString('fa-IR')} مدل`}
                </span>
                <ChevronDown
                  className={`w-3 h-3 transition-transform ${showConnectedModels ? 'rotate-180' : ''}`}
                />
              </button>
            )}
            <button
              type="button"
              onClick={onDelete}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] cursor-pointer transition-colors ${
                darkSurface
                  ? 'text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10'
                  : 'text-zinc-500 hover:text-rose-700 hover:bg-rose-100/70 dark:text-zinc-400 dark:hover:text-rose-300 dark:hover:bg-rose-500/10'
              }`}
            >
              <Trash2 className="w-3 h-3" />
              <span>حذف از استخر</span>
            </button>
          </div>
          {showConnectedModels && catalogModels.length > 0 && (
            <div className="pt-2 border-t border-current/10">
              <DiscoveredModelPicker
                models={catalogModels}
                freeModels={item.freeModels}
                totalCount={catalogTotal}
                selectedModel={model}
                onSelect={(m) => {
                  setModel(m);
                  onRetry({
                    provider,
                    baseUrl: provider === 'custom' ? normalizeDetectedBaseUrl(baseUrl.trim()) : '',
                    model: m,
                    label: label.trim(),
                  });
                }}
                darkSurface={darkSurface}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
