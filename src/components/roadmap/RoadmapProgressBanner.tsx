'use client';

import { ArrowLeft, CheckCircle2, Compass, MessageSquare } from 'lucide-react';
import type { ProjectData, RoadmapPhase, StageItem } from '@/types';
import { CopyButton } from '@/components/CopyButton';

interface RoadmapProgressBannerProps {
  project: ProjectData;
  doneCount: number;
  totalCount: number;
  percent: number;
  phaseCount: number;
  onOpenRefine: (phase: RoadmapPhase, stage: StageItem) => void;
  onScrollToStage?: (stageId: string) => void;
}

export function RoadmapProgressBanner({
  project,
  doneCount,
  totalCount,
  percent,
  phaseCount,
  onOpenRefine,
  onScrollToStage,
}: RoadmapProgressBannerProps) {
  const remaining = Math.max(0, totalCount - doneCount);
  const nextEntry = (project.roadmap.phases || [])
    .flatMap((phase) =>
      (phase.stages || []).map((stage) => ({
        phase,
        stage,
      }))
    )
    .find((item) => !item.stage.done);

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101012] p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-zinc-500 dark:text-zinc-400">
            <Compass className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>الان کجای کاریم؟</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold text-zinc-950 dark:text-zinc-100 tracking-tight leading-snug">
            نقشه راه {project.name}
          </h1>
          <p className="text-[13px] text-zinc-500 dark:text-zinc-400 leading-6 max-w-2xl">
            {totalCount === 0
              ? 'هدف اصلی وب‌سایتت را پایین بنویس یا با هوش مصنوعی تکمیل کن تا کل مسیر گام‌به‌گام ساخته شود.'
              : remaining === 0
              ? 'تمام مراحل نقشه راه انجام شده است! می‌توانی ایده‌های جدید اضافه کنی یا بازنگری نهایی بگیری.'
              : `${doneCount} مرحله از ${totalCount} مرحله در ${phaseCount} فاز انجام شده و ${remaining} مرحله باقی مانده است.`}
          </p>
        </div>

        <div className="flex items-baseline sm:flex-col sm:items-end justify-between gap-1.5 shrink-0">
          <div className="text-3xl sm:text-4xl font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-100 leading-none tracking-tight">
            {percent}%
          </div>
          <span className="text-[11.5px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            پیشرفت کلی پروژه
          </span>
        </div>
      </div>

      {/* Hairline progress bar & single-elevation stat strip */}
      <div className="space-y-4">
        <div className="h-1.5 w-full rounded-full bg-zinc-200/80 dark:bg-white/[0.07] overflow-hidden">
          <div
            className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500 transition-[width] duration-300"
            style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
          />
        </div>
        <div className="grid grid-cols-3 divide-x divide-x-reverse divide-zinc-200/80 dark:divide-white/[0.07] pt-3 border-t border-zinc-200/70 dark:border-white/[0.06] text-center">
          <div className="px-2">
            <div className="text-base sm:text-lg font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {doneCount}
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">انجام‌شده</div>
          </div>
          <div className="px-2">
            <div className="text-base sm:text-lg font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
              {remaining}
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">باقی‌مانده</div>
          </div>
          <div className="px-2">
            <div className="text-base sm:text-lg font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
              {phaseCount}
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">فاز مسیر</div>
          </div>
        </div>
      </div>

      {/* Exact next step */}
      {nextEntry ? (
        <div className="pt-4 border-t border-zinc-200/80 dark:border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="text-[11.5px] font-medium text-emerald-700 dark:text-emerald-400">
              قدم بعدی · {nextEntry.phase.title}
            </div>
            <div className="text-[13.5px] font-medium text-zinc-900 dark:text-zinc-100 leading-6 truncate">
              {nextEntry.stage.title}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {nextEntry.stage.prompt && (
              <CopyButton text={nextEntry.stage.prompt} label="کپی پرامپت" variant="primary" />
            )}
            <button
              type="button"
              onClick={() => onOpenRefine(nextEntry.phase, nextEntry.stage)}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[32px] px-3 rounded-lg border border-zinc-200 dark:border-white/[0.09] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.05] transition-colors duration-200 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5 text-zinc-400" />
              <span>گفتگو</span>
            </button>
            {onScrollToStage && (
              <button
                type="button"
                onClick={() => onScrollToStage(nextEntry.stage.id)}
                className="inline-flex items-center justify-center gap-1 min-h-[40px] sm:min-h-[32px] px-2.5 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.05] transition-colors duration-200 cursor-pointer"
              >
                <span>رفتن</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      ) : totalCount > 0 ? (
        <div className="pt-4 border-t border-zinc-200/80 dark:border-white/[0.07] flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>تمام مراحل این نقشه راه تکمیل شده‌اند.</span>
        </div>
      ) : null}
    </div>
  );
}
