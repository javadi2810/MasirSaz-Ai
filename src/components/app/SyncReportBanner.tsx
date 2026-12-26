'use client';

import { memo } from 'react';
import { X } from 'lucide-react';
import type { SyncReport } from '@/types';

interface SyncReportBannerProps {
  report: SyncReport;
  onClose: () => void;
}

export const SyncReportBanner = memo(function SyncReportBanner({
  report,
  onClose,
}: SyncReportBannerProps) {
  return (
    <section className="rounded-xl border border-emerald-500/25 dark:border-white/[0.08] bg-emerald-50/60 dark:bg-[#18181b] p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-[#f4f4f5]">
            گزارش بررسی خودکار بعد از Pull
            {report.commitHash && (
              <span
                dir="ltr"
                className="mr-2 font-mono text-xs text-emerald-600 dark:text-[#00d294]"
              >
                ({report.commitHash})
              </span>
            )}
          </h2>
          <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-6">{report.summary}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="بستن گزارش"
          className="p-1.5 rounded-lg text-zinc-500 dark:text-[#a1a1aa] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-700 dark:text-[#a1a1aa] tabular-nums">
        <span>{report.completedStageIds.length} مرحله تیک خورد</span>
        <span aria-hidden="true">·</span>
        <span>{report.completedIdeaIds.length} ایده تیک خورد</span>
        <span aria-hidden="true">·</span>
        <span className="text-emerald-700 dark:text-[#10b981] font-medium">
          {report.resolvedIssueIds.length} ایراد «حله» شد
        </span>
        {(report.completedMonetizationStepIds?.length || 0) > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-700 dark:text-[#10b981] font-medium">
              {report.completedMonetizationStepIds?.length} گام درآمدزایی تیک خورد
            </span>
          </>
        )}
        {report.newIssues.length > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-700 dark:text-[#00d294] font-medium">
              {report.newIssues.length} ایراد جدید پیدا شد
            </span>
          </>
        )}
      </div>
      {report.flaggedNotes.length > 0 && (
        <ul className="space-y-1 pt-2 border-t border-emerald-500/15 dark:border-white/[0.08] text-xs text-zinc-700 dark:text-zinc-300 leading-6">
          {report.flaggedNotes.map((f, idx) => (
            <li key={idx}>
              <span className="font-medium text-emerald-700 dark:text-[#00d294]">{f.target}: </span>
              {f.note}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
});
