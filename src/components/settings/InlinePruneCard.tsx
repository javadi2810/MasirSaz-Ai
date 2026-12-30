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

  const surfaceCls = darkSurface
    ? 'bg-[#101012] border-white/[0.08] text-zinc-100'
    : 'bg-white border-zinc-200 text-zinc-900 dark:bg-[#101012] dark:border-white/[0.08] dark:text-zinc-100';

  const headingCls = darkSurface
    ? 'text-zinc-100'
    : 'text-zinc-950 dark:text-zinc-100';

  const mutedCls = darkSurface
    ? 'text-zinc-400'
    : 'text-zinc-500 dark:text-zinc-400';

  const dividerCls = darkSurface
    ? 'border-white/[0.08] divide-white/[0.08]'
    : 'border-zinc-200 divide-zinc-200 dark:border-white/[0.08] dark:divide-white/[0.08]';

  const dismissBtnCls = darkSurface
    ? 'text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.06]'
    : 'text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06]';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mb-2.5 rounded-xl border text-xs overflow-hidden ${surfaceCls}`}
    >
      <div className="p-4 flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          {isRunning ? (
            <Loader2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 animate-spin shrink-0 mt-0.5" />
          ) : isEmpty || hasOnlyErrors ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 space-y-1">
            <h3 className={`text-[13px] font-semibold leading-5 ${headingCls}`}>
              {isRunning
                ? 'در حال تست مدل‌ها و حذف موارد خراب...'
                : isEmpty
                ? 'کلید فعالی برای بررسی در استخر پیدا نشد'
                : hasOnlyErrors
                ? 'پاکسازی انجام نشد (خطا در اتصال کلید)'
                : 'نتیجه پاکسازی مدل‌ها و کلیدها'}
            </h3>
            <p className={`text-[12px] leading-5 tabular-nums ${mutedCls}`}>
              {item.progressText}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="بستن گزارش پاکسازی"
          className={`w-10 h-10 sm:w-7 sm:h-7 -mt-1 -ml-1 inline-flex items-center justify-center rounded-lg transition-colors duration-200 cursor-pointer shrink-0 ${dismissBtnCls}`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Hairline-divided report list instead of nested translucent cards */}
      {item.reports.length > 0 && (
        <div className={`border-t divide-y max-h-[220px] overflow-y-auto ${dividerCls}`}>
          {item.reports.map((r) => (
            <div key={r.entryId} className="px-4 py-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`font-medium text-[12px] ${headingCls}`}>{r.label}</span>
                {r.keyRemoved ? (
                  <span className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                    کلید خراب از استخر حذف شد
                  </span>
                ) : r.error ? (
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-[11px] text-rose-600 dark:text-rose-400 break-words min-w-0">
                      {r.error}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveKey(r.entryId)}
                      className={`inline-flex items-center gap-1 min-h-[36px] sm:min-h-[28px] px-2.5 rounded-md border text-[11px] font-medium cursor-pointer shrink-0 whitespace-nowrap transition-colors duration-200 ${
                        darkSurface
                          ? 'border-white/[0.08] text-rose-400 hover:border-rose-500/30'
                          : 'border-zinc-200 text-rose-600 hover:border-rose-300 dark:border-white/[0.08] dark:text-rose-400 dark:hover:border-rose-500/30'
                      }`}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>حذف کلید</span>
                    </button>
                  </div>
                ) : (
                  <span className={`text-[11px] tabular-nums ${mutedCls}`}>
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                      {r.keptModels.length.toLocaleString('fa-IR')} مدل سالم
                    </span>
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
                <p dir="ltr" className={`font-mono text-[11px] leading-5 ${mutedCls}`}>
                  {r.keptModels.slice(0, 12).join(' · ')}
                  {r.keptModels.length > 12 && (
                    <span dir="rtl" className="font-sans">
                      {' '}
                      (+{(r.keptModels.length - 12).toLocaleString('fa-IR')} دیگر)
                    </span>
                  )}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {!isRunning && item.canUndo && (
        <div className={`px-4 py-2.5 border-t ${dividerCls}`}>
          <button
            type="button"
            onClick={onUndo}
            className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px] px-3 rounded-lg border text-[11.5px] font-medium cursor-pointer transition-colors duration-200 ${
              darkSurface
                ? 'border-white/[0.08] text-zinc-200 hover:bg-white/[0.05]'
                : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-white/[0.08] dark:text-zinc-200 dark:hover:bg-white/[0.05]'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
            <span>بازگردانی تغییرات قبلی</span>
          </button>
        </div>
      )}
    </div>
  );
}
