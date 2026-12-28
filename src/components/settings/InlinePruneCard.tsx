'use client';

import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';

export interface PruneKeyReport {
  entryId: string;
  label: string;
  testedCount: number;
  keptModels: string[];
  rateLimitedCount: number;
  removedModelsCount: number;
  keyRemoved?: boolean;
  error?: string;
}

export interface InlinePruneCardState {
  status: 'running' | 'done' | 'empty';
  progressText: string;
  reports: PruneKeyReport[];
  canUndo: boolean;
}

export interface InlinePruneCardProps {
  item: InlinePruneCardState;
  darkSurface?: boolean;
  onUndo: () => void;
  onRemoveKey: (entryId: string) => void;
  onDismiss: () => void;
}

export function InlinePruneCard({
  item,
  darkSurface = false,
  onUndo,
  onRemoveKey,
  onDismiss,
}: InlinePruneCardProps) {
  const isRunning = item.status === 'running';
  const isEmpty = item.status === 'empty';
  const hasOnlyErrors =
    !isRunning &&
    !isEmpty &&
    item.reports.length > 0 &&
    item.reports.every((r) => Boolean(r.error) && !r.keyRemoved);

  const cardCls = darkSurface
    ? 'bg-[#14161d] border-white/[0.1] text-zinc-100'
    : 'bg-white border-zinc-200 text-zinc-900 dark:bg-[#14161d] dark:border-white/[0.1] dark:text-zinc-100';

  const mutedCls = darkSurface
    ? 'text-zinc-400'
    : 'text-zinc-500 dark:text-zinc-400';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mb-2 rounded-2xl border p-3 shadow-sm space-y-2.5 text-xs ${cardCls}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          {isRunning ? (
            <Loader2 className="w-4 h-4 text-emerald-500 animate-spin shrink-0 mt-0.5" />
          ) : isEmpty || hasOnlyErrors ? (
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold">
              {isRunning
                ? 'در حال تست مدل‌ها و حذف موارد خراب...'
                : isEmpty
                ? 'کلید فعالی برای بررسی در استخر پیدا نشد'
                : hasOnlyErrors
                ? 'پاکسازی انجام نشد (خطا در اتصال کلید)'
                : 'نتیجه پاکسازی مدل‌ها و کلیدها'}
            </p>
            <p className={`text-[11px] leading-5 ${mutedCls}`}>{item.progressText}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="بستن گزارش پاکسازی"
          className="p-1 rounded-lg opacity-65 hover:opacity-100 cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {item.reports.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-current/10 max-h-[200px] overflow-y-auto">
          {item.reports.map((r) => (
            <div
              key={r.entryId}
              className={`rounded-xl border px-2.5 py-2 space-y-1 ${
                r.error
                  ? 'border-rose-500/30 bg-rose-500/5'
                  : 'border-emerald-500/25 bg-emerald-500/5'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[11.5px]">{r.label}</span>
                {r.keyRemoved ? (
                  <span className="text-[10.5px] text-rose-600 dark:text-rose-300 font-medium">
                    کلید خراب از استخر حذف شد
                  </span>
                ) : r.error ? (
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[10.5px] text-rose-600 dark:text-rose-300 break-words min-w-0">
                      {r.error}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveKey(r.entryId)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-rose-500/35 text-rose-600 dark:text-rose-300 text-[10px] hover:bg-rose-500/10 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                      <span>حذف کلید</span>
                    </button>
                  </div>
                ) : (
                  <span className="text-[10.5px] text-emerald-700 dark:text-emerald-300 font-medium">
                    {r.keptModels.length.toLocaleString('fa-IR')} مدل سالم نگه داشته شد
                    {r.removedModelsCount > 0
                      ? ` · ${r.removedModelsCount.toLocaleString('fa-IR')} حذف شد`
                      : ''}
                    {r.rateLimitedCount > 0
                      ? ` · ${r.rateLimitedCount.toLocaleString('fa-IR')} محدودیت موقت`
                      : ''}
                  </span>
                )}
              </div>

              {!r.keyRemoved && !r.error && r.keptModels.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {r.keptModels.slice(0, 12).map((m) => (
                    <span
                      key={m}
                      dir="ltr"
                      className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono text-[10px]"
                    >
                      {m}
                    </span>
                  ))}
                  {r.keptModels.length > 12 && (
                    <span className={`text-[10px] self-center ${mutedCls}`}>
                      +{(r.keptModels.length - 12).toLocaleString('fa-IR')} دیگر
                    </span>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {!isRunning && item.canUndo && (
        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={onUndo}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-current/15 text-[11px] font-medium hover:bg-current/5 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>بازگردانی تغییرات قبلی</span>
          </button>
        </div>
      )}
    </div>
  );
}
