'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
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

  const surfaceCls = darkSurface
    ? 'bg-[#101012] border-white/[0.08] text-zinc-100'
    : 'bg-white border-zinc-200 text-zinc-900 dark:bg-[#101012] dark:border-white/[0.08] dark:text-zinc-100';

  const headingCls = darkSurface
    ? 'text-zinc-100'
    : 'text-zinc-950 dark:text-zinc-100';

  const mutedTextCls = darkSurface
    ? 'text-zinc-400'
    : 'text-zinc-500 dark:text-zinc-400';

  const dividerCls = darkSurface
    ? 'border-white/[0.08]'
    : 'border-zinc-200 dark:border-white/[0.08]';

  const inputCls = darkSurface
    ? 'bg-[#09090b] border-white/[0.08] text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60'
    : 'bg-zinc-50 border-zinc-200 text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 dark:bg-[#09090b] dark:border-white/[0.08] dark:text-zinc-100 dark:placeholder:text-zinc-600 dark:focus:border-emerald-500/60';

  const dismissBtnCls = darkSurface
    ? 'text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.06]'
    : 'text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06]';

  if (item.kind === 'error') {
    return (
      <div
        role="alert"
        className={`mb-2.5 rounded-xl border px-4 py-3 ${surfaceCls}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 text-[12.5px] leading-6 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-1" />
            <p className={headingCls}>{item.message}</p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="بستن اعلان"
            className={`w-9 h-9 sm:w-7 sm:h-7 inline-flex items-center justify-center rounded-lg transition-colors duration-200 cursor-pointer shrink-0 ${dismissBtnCls}`}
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
      className={`mb-2.5 rounded-xl border ${surfaceCls} text-xs overflow-hidden`}
    >
      {/* Status Header */}
      <div className="p-4 flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          {isTesting ? (
            <Loader2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 animate-spin shrink-0 mt-0.5" />
          ) : isConnected ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          )}

          <div className="min-w-0 flex-1 space-y-1.5">
            <h3 className={`text-[13px] font-semibold leading-5 ${headingCls}`}>
              {isTesting
                ? 'در حال افزودن به استخر و تست اتصال...'
                : isConnected
                ? item.isDuplicate
                  ? 'کلید در استخر به‌روزرسانی شد و متصل است'
                  : 'به استخر اضافه شد و متصل است'
                : 'در استخر ثبت شد ولی اتصال برقرار نشد'}
            </h3>

            {/* Unboxed metadata row with typographic separators */}
            <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] leading-5 ${mutedTextCls}`}>
              <span className="font-medium">{PROVIDER_LABELS[item.provider]}</span>
              <span aria-hidden="true" className="opacity-40">·</span>
              <span dir="ltr" className="font-mono tabular-nums">
                {maskApiKey(item.apiKey)}
              </span>
              {displayUrl && (
                <>
                  <span aria-hidden="true" className="opacity-40">·</span>
                  <span dir="ltr" className="font-mono break-all">
                    {displayUrl}
                  </span>
                </>
              )}
              {displayModel && (
                <>
                  <span aria-hidden="true" className="opacity-40">·</span>
                  <span dir="ltr" className="font-mono">
                    {displayModel}
                  </span>
                </>
              )}
              {!isTesting && catalogTotal > 0 && (
                <>
                  <span aria-hidden="true" className="opacity-40">·</span>
                  <span className="tabular-nums">
                    {catalogTotal.toLocaleString('fa-IR')} مدل
                    {item.freeModels && item.freeModels.length > 0
                      ? ` (${item.freeModels.length.toLocaleString('fa-IR')} رایگان)`
                      : ''}
                  </span>
                </>
              )}
            </div>

            {isConnected && item.reply && (
              <p className="text-[12px] text-emerald-700 dark:text-emerald-400 leading-6 pt-0.5">
                پاسخ تست: {item.reply}
              </p>
            )}

            {isFailed && item.errorMessage && (
              <p className="text-[12px] text-rose-700 dark:text-rose-400 leading-6 pt-0.5 break-words">
                {item.errorMessage}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="بستن کارت وضعیت کلید"
          className={`w-10 h-10 sm:w-7 sm:h-7 -mt-1 -ml-1 inline-flex items-center justify-center rounded-lg transition-colors duration-200 cursor-pointer shrink-0 ${dismissBtnCls}`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Edit & Retry Section (separated by hairline border, zero nested cards) */}
      {isFailed && (
        <div className={`px-4 py-3.5 border-t ${dividerCls} space-y-3`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className={`block text-[11.5px] font-medium ${mutedTextCls}`}>
                سرویس‌دهنده
              </span>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as PersonalAIProvider)}
                aria-label="سرویس‌دهنده کلید"
                className={`w-full min-h-[44px] sm:min-h-[38px] rounded-lg border px-3 py-2 text-xs transition-colors duration-200 focus:outline-none ${inputCls}`}
              >
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic Claude</option>
                <option value="custom">سرویس سفارشی (HTTPS)</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className={`block text-[11.5px] font-medium ${mutedTextCls}`}>
                نام دلخواه (اختیاری)
              </span>
              <input
                type="text"
                dir="auto"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="مثال: OpenRouter اصلی"
                aria-label="نام کلید در استخر"
                className={`w-full min-h-[44px] sm:min-h-[38px] rounded-lg border px-3 py-2 text-xs text-right transition-colors duration-200 focus:outline-none ${inputCls}`}
              />
            </label>

            {provider === 'custom' && (
              <label className="block space-y-1.5 sm:col-span-2">
                <span className={`block text-[11.5px] font-medium ${mutedTextCls}`}>
                  آدرس Base URL (الزامی برای سرویس سفارشی، با https://)
                </span>
                <input
                  type="url"
                  dir="ltr"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://openrouter.ai/api/v1"
                  aria-label="آدرس Base URL سرویس"
                  className={`w-full min-h-[44px] sm:min-h-[38px] rounded-lg border px-3 py-2 text-xs font-mono text-left transition-colors duration-200 focus:outline-none ${inputCls}`}
                />
              </label>
            )}

            <label className="block space-y-1.5 sm:col-span-2">
              <span className={`block text-[11.5px] font-medium ${mutedTextCls}`}>
                نام مدل (اختیاری — در صورت خالی بودن خودکار کشف می‌شود، مثل gpt-4o-mini یا openrouter/free)
              </span>
              <input
                type="text"
                dir="ltr"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="gpt-4o-mini"
                aria-label="نام مدل"
                className={`w-full min-h-[44px] sm:min-h-[38px] rounded-lg border px-3 py-2 text-xs font-mono text-left transition-colors duration-200 focus:outline-none ${inputCls}`}
              />
            </label>

            {catalogModels.length > 0 && (
              <div className={`sm:col-span-2 pt-3 border-t ${dividerCls}`}>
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

          <div className={`flex flex-wrap items-center justify-end gap-2 pt-3 border-t ${dividerCls}`}>
            <button
              type="button"
              onClick={onDelete}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors duration-200 ${
                darkSurface
                  ? 'border-white/[0.08] text-zinc-400 hover:text-rose-400 hover:border-rose-500/30'
                  : 'border-zinc-200 text-zinc-600 hover:text-rose-700 hover:border-rose-200 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:text-rose-400 dark:hover:border-rose-500/30'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف از استخر</span>
            </button>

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
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-4 rounded-lg bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer transition-colors duration-200"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تست مجدد و ذخیره</span>
            </button>
          </div>
        </div>
      )}

      {/* Connected Actions */}
      {isConnected && (
        <div className={`px-4 py-2.5 border-t ${dividerCls} space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {catalogModels.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowConnectedModels((v) => !v)}
                  className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px] px-3 rounded-lg border text-[11.5px] font-medium cursor-pointer transition-colors duration-200 ${
                    darkSurface
                      ? 'border-white/[0.08] text-zinc-200 hover:bg-white/[0.05]'
                      : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-white/[0.08] dark:text-zinc-200 dark:hover:bg-white/[0.05]'
                  }`}
                >
                  <span>
                    {showConnectedModels
                      ? 'بستن فهرست مدل‌ها'
                      : `انتخاب از بین ${catalogTotal.toLocaleString('fa-IR')} مدل`}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 ${
                      showConnectedModels ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onDelete}
              className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px] px-2.5 rounded-lg text-[11.5px] cursor-pointer transition-colors duration-200 ${
                darkSurface
                  ? 'text-zinc-400 hover:text-rose-400'
                  : 'text-zinc-500 hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف از استخر</span>
            </button>
          </div>
          {showConnectedModels && catalogModels.length > 0 && (
            <div className={`pt-3 border-t ${dividerCls}`}>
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
