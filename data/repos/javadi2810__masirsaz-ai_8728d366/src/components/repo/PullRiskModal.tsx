'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Download, FileCode2, RefreshCw, X } from 'lucide-react';
import type { CommitChangedFile } from '@/types';
import { downloadRepoZipApi } from '@/lib/api';

interface PullRiskModalProps {
  open: boolean;
  repoId: string;
  repoName?: string;
  modifiedFiles: CommitChangedFile[];
  busy?: boolean;
  actionLabel?: string;
  triggerLabel?: string;
  onCancel: () => void;
  onConfirmOverwrite: () => void;
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  modified: { label: 'M', cls: 'bg-zinc-700/60 text-zinc-200' },
  added: { label: 'A', cls: 'bg-emerald-500/20 text-emerald-300' },
  renamed: { label: 'R', cls: 'bg-sky-500/20 text-sky-300' },
  deleted: { label: 'D', cls: 'bg-rose-500/20 text-rose-300' },
};

export function PullRiskModal({
  open,
  repoId,
  repoName,
  modifiedFiles,
  busy = false,
  actionLabel = 'بپذیر و Pull کن',
  triggerLabel = 'Pull',
  onCancel,
  onConfirmOverwrite,
}: PullRiskModalProps) {
  const [acceptedRisk, setAcceptedRisk] = useState(false);

  useEffect(() => {
    if (open) setAcceptedRisk(false);
  }, [open, repoId]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" dir="rtl">
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
        onClick={busy ? undefined : onCancel}
        aria-hidden="true"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="pull-risk-title"
        className="relative z-10 w-full max-w-lg rounded-2xl border border-rose-500/35 bg-[#18181b] text-zinc-100 shadow-2xl overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 bg-rose-500/[0.08] border-b border-rose-500/20">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-rose-400" />
            </div>
            <div className="min-w-0">
              <h2 id="pull-risk-title" className="text-sm font-bold text-rose-100">
                هشدار: همه تغییرات ویرایش‌شده این‌جا پاک می‌شوند!
              </h2>
              {repoName && (
                <p className="text-[11px] text-zinc-400 mt-0.5 truncate">{repoName}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="بستن"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs leading-6">
          <p className="text-zinc-200">
            دستور <strong>{triggerLabel}</strong> همیشه ریپازیتوری را دقیقاً با نسخه موجود در{' '}
            <strong>گیت‌هاب</strong> جایگزین می‌کند. تغییراتی که اینجا ادیت کرده‌اید هنوز روی گیت‌هاب
            نیستند؛ پس اگر الان {triggerLabel} بزنید <strong>کاملاً از بین می‌روند</strong>.
          </p>

          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.08] p-3 text-emerald-200 text-[11.5px] leading-6">
            <strong>روش امن:</strong> ابتدا نسخه ویرایش‌شده را دانلود کنید، فایل‌های جدید را در
            پروژه محلی خود جایگزین و روی گیت‌هابتان <strong>Push</strong> کنید، بعد دوباره{' '}
            <strong>{triggerLabel}</strong> بزنید.
          </div>

          {modifiedFiles.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-zinc-400">
                فایل‌هایی که با {triggerLabel} از بین می‌روند ({modifiedFiles.length}):
              </div>
              <div className="max-h-36 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#09090b] divide-y divide-white/[0.06]">
                {modifiedFiles.map((file) => {
                  const badge = STATUS_BADGE[file.status] || STATUS_BADGE.modified;
                  return (
                    <div
                      key={`${file.status}:${file.path}`}
                      dir="ltr"
                      className="flex items-center gap-2 px-3 py-1.5 font-mono text-[11px] text-zinc-200"
                    >
                      <span
                        className={`px-1 py-px rounded text-[9.5px] font-bold shrink-0 ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      <FileCode2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <span className="truncate">{file.path}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-rose-500/30 bg-rose-500/[0.07] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={acceptedRisk}
              onChange={(e) => setAcceptedRisk(e.target.checked)}
              className="mt-1 w-4 h-4 accent-rose-500 cursor-pointer shrink-0"
            />
            <span className="text-[11.5px] text-rose-200 leading-5">
              متوجهم که با این {triggerLabel}، همه تغییرات ویرایش‌شده محلی حذف می‌شوند و ریسک از بین رفتن
              آن‌ها را می‌پذیرم.
            </span>
          </label>
        </div>

        <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#121215] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              void downloadRepoZipApi(repoId);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#00d294] hover:opacity-90 text-[#09090b] text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>دانلود نسخه ویرایش‌شده (ZIP)</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="px-3.5 py-2 rounded-xl border border-white/[0.1] hover:bg-white/[0.06] text-xs text-zinc-200 cursor-pointer disabled:opacity-50"
            >
              انصراف
            </button>
            <button
              type="button"
              disabled={!acceptedRisk || busy}
              onClick={onConfirmOverwrite}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>{actionLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
