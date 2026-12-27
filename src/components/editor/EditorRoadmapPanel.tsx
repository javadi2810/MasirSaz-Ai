'use client';

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  FileCode2,
  Loader2,
  Play,
  RefreshCw,
  ChevronDown,
  ChevronLeft,
} from 'lucide-react';
import type { ProjectRoadmap, StageItem } from '@/types';

export interface RoadmapStageRef {
  phaseId: string;
  phaseTitle: string;
  stage: StageItem;
  stepNumber: number;
  totalSteps: number;
}

interface EditorRoadmapPanelProps {
  roadmap: ProjectRoadmap;
  syncing?: boolean;
  modifiedCount?: number;
  activeStageId?: string | null;
  onToggleStageDone: (phaseId: string, stageId: string) => void;
  onOpenFile: (path: string) => void;
  onRunStageInAI: (
    title: string,
    prompt: string,
    stageMeta?: { phaseId: string; stageId: string }
  ) => void;
  onSyncProgress?: () => void;
  onGoToRoadmapTab?: () => void;
}

export function buildStagePrompt(stage: StageItem): string {
  const parts: string[] = [];
  if (stage.prompt?.trim()) {
    parts.push(stage.prompt.trim());
  } else {
    parts.push(`مرحله «${stage.title}» را کامل روی فایل‌های واقعی همین پروژه پیاده‌سازی کن.`);
  }
  if (stage.description?.trim() && !parts[0].includes(stage.description.trim())) {
    parts.push(`توضیح مرحله: ${stage.description.trim()}`);
  }
  if (Array.isArray(stage.acceptanceCriteria) && stage.acceptanceCriteria.length > 0) {
    parts.push(
      `معیارهای تکمیل:\n${stage.acceptanceCriteria.map((c) => `- ${c}`).join('\n')}`
    );
  }
  if (Array.isArray(stage.targetFiles) && stage.targetFiles.length > 0) {
    parts.push(`فایل‌های هدف: ${stage.targetFiles.join(', ')}`);
  }
  return parts.join('\n\n');
}

export function findNextUndoneStage(
  roadmap: ProjectRoadmap,
  excludeStageId?: string
): RoadmapStageRef | null {
  let totalSteps = 0;
  for (const ph of roadmap?.phases || []) {
    totalSteps += (ph.stages || []).length;
  }
  let idx = 0;
  for (const ph of roadmap?.phases || []) {
    for (const st of ph.stages || []) {
      idx += 1;
      if (!st.done && st.id !== excludeStageId) {
        return {
          phaseId: ph.id,
          phaseTitle: ph.title,
          stage: st,
          stepNumber: idx,
          totalSteps,
        };
      }
    }
  }
  return null;
}

export function EditorRoadmapPanel({
  roadmap,
  syncing = false,
  modifiedCount = 0,
  activeStageId = null,
  onToggleStageDone,
  onOpenFile,
  onRunStageInAI,
  onSyncProgress,
  onGoToRoadmapTab,
}: EditorRoadmapPanelProps) {
  const [collapsedPhases, setCollapsedPhases] = useState<Record<string, boolean>>({});

  const stats = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const ph of roadmap?.phases || []) {
      for (const st of ph.stages || []) {
        total += 1;
        if (st.done) done += 1;
      }
    }
    const nextStage = findNextUndoneStage(roadmap);
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;
    return { total, done, percent, nextStage };
  }, [roadmap]);

  const togglePhase = (phaseId: string) => {
    setCollapsedPhases((prev) => ({ ...prev, [phaseId]: !prev[phaseId] }));
  };

  if (!roadmap?.phases || roadmap.phases.length === 0) {
    return (
      <div className="p-4 text-center space-y-3">
        <p className="text-xs text-zinc-400 leading-6">
          هنوز نقشه راهی برای این پروژه ساخته نشده است.
        </p>
        {onGoToRoadmapTab && (
          <button
            type="button"
            onClick={onGoToRoadmapTab}
            className="px-3 py-1.5 rounded-lg bg-[#00d294] text-[#09090b] text-xs font-bold cursor-pointer"
          >
            رفتن به تب نقشه راه
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col min-h-0 bg-[#18181b]">
      {/* Progress & Sync Header */}
      <div className="p-2.5 border-b border-white/[0.08] space-y-2 shrink-0 bg-[#121215]">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-zinc-200">پیشرفت نقشه راه</span>
          <span className="font-mono text-[#00d294] tabular-nums">
            {stats.done}/{stats.total} ({stats.percent}%)
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
          <div
            className="h-full bg-[#00d294] transition-all"
            style={{ width: `${stats.percent}%` }}
          />
        </div>
        {onSyncProgress && (
          <button
            type="button"
            disabled={syncing}
            onClick={onSyncProgress}
            className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#00d294]/40 bg-[#00d294]/10 hover:bg-[#00d294]/20 disabled:opacity-50 text-[10.5px] font-semibold text-[#00d294] cursor-pointer"
          >
            {syncing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>
              {syncing
                ? 'در حال بررسی کد فعلی...'
                : modifiedCount > 0
                ? `تطبیق با ${modifiedCount} تغییر محلی`
                : 'بررسی پیشرفت روی کد فعلی'}
            </span>
          </button>
        )}
      </div>

      {/* Scrollable Phases & Stages */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2">
        {stats.nextStage ? (
          <div className="rounded-lg border border-[#00d294]/40 bg-[#00d294]/[0.07] p-2.5 space-y-2 transition-colors">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold text-[#00d294] shrink-0">
                مرحله بعدی پیشنهادی ({stats.nextStage.stepNumber}/{stats.nextStage.totalSteps})
              </span>
              <span className="text-[10px] text-zinc-400 truncate">
                {stats.nextStage.phaseTitle}
              </span>
            </div>
            <p className="text-[11.5px] font-semibold text-zinc-100 leading-5">
              {stats.nextStage.stage.title}
            </p>
            {activeStageId === stats.nextStage.stage.id && (
              <p className="text-[10px] text-emerald-300 leading-4">
                متصل به AI — پس از ایجاد فایل‌ها خودکار تیک می‌خورد.
              </p>
            )}
            <button
              type="button"
              onClick={() =>
                onRunStageInAI(
                  stats.nextStage!.stage.title,
                  buildStagePrompt(stats.nextStage!.stage),
                  {
                    phaseId: stats.nextStage!.phaseId,
                    stageId: stats.nextStage!.stage.id,
                  }
                )
              }
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#00d294] hover:opacity-90 text-[#09090b] text-[10.5px] font-bold cursor-pointer"
            >
              <Play className="w-3 h-3" />
              <span>ارسال به AI Code Editor</span>
            </button>
          </div>
        ) : stats.total > 0 ? (
          <div className="rounded-lg border border-[#00d294]/45 bg-[#00d294]/[0.1] p-3 text-center space-y-2">
            <CheckCircle2 className="w-5 h-5 text-[#00d294] mx-auto" />
            <p className="text-[11.5px] font-bold text-[#00d294]">
              تمام مراحل نقشه راه کامل شد!
            </p>
            <p className="text-[10px] text-zinc-300 leading-4">
              همه {stats.total} مرحله انجام و تیک زده شده‌اند.
            </p>
            {onGoToRoadmapTab && (
              <button
                type="button"
                onClick={onGoToRoadmapTab}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#00d294] hover:opacity-90 text-[#09090b] text-[10.5px] font-bold cursor-pointer"
              >
                <span>راهنمای اجرا، گیت‌هاب، دپلوی و بک‌اند</span>
              </button>
            )}
          </div>
        ) : null}

        {roadmap.phases.map((phase) => {
          const isCollapsed = Boolean(collapsedPhases[phase.id]);
          const phaseDone = phase.stages.filter((s) => s.done).length;
          return (
            <div
              key={phase.id}
              className="rounded-lg border border-white/[0.08] bg-[#09090b]/60 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => togglePhase(phase.id)}
                className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-right hover:bg-white/[0.04] cursor-pointer"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  {isCollapsed ? (
                    <ChevronLeft className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  )}
                  <span className="text-[11px] font-semibold text-zinc-200 truncate">
                    {phase.title}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-zinc-400 shrink-0 tabular-nums">
                  {phaseDone}/{phase.stages.length}
                </span>
              </button>

              {!isCollapsed && (
                <div className="divide-y divide-white/[0.05] border-t border-white/[0.06]">
                  {phase.stages.map((stage) => {
                    const targetFiles = Array.isArray(stage.targetFiles) ? stage.targetFiles : [];
                    return (
                      <div key={stage.id} className="p-2.5 space-y-1.5">
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            onClick={() => onToggleStageDone(phase.id, stage.id)}
                            aria-label={stage.done ? 'برداشتن تیک' : 'تیک زدن مرحله'}
                            className="mt-0.5 shrink-0 cursor-pointer"
                          >
                            {stage.done ? (
                              <CheckCircle2 className="w-4 h-4 text-[#00d294]" />
                            ) : (
                              <Circle className="w-4 h-4 text-zinc-600 hover:text-zinc-300" />
                            )}
                          </button>
                          <div className="min-w-0 flex-1 space-y-1">
                            <p
                              className={`text-[11px] font-medium leading-5 ${
                                stage.done ? 'text-zinc-500 line-through' : 'text-zinc-200'
                              }`}
                            >
                              {stage.title}
                            </p>
                            {stage.autoChecked && stage.autoNote && (
                              <p className="text-[10px] text-emerald-300/90 leading-4">
                                تأیید شده: {stage.autoNote}
                              </p>
                            )}
                          </div>
                        </div>

                        {targetFiles.length > 0 && (
                          <div className="flex flex-wrap gap-1 pr-6">
                            {targetFiles.slice(0, 4).map((fp) => (
                              <button
                                key={fp}
                                type="button"
                                onClick={() => onOpenFile(fp)}
                                title={`باز کردن ${fp}`}
                                className="inline-flex items-center gap-1 max-w-full px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-[#00d294]/15 hover:text-[#00d294] text-[9.5px] font-mono text-zinc-400 cursor-pointer truncate"
                              >
                                <FileCode2 className="w-2.5 h-2.5 shrink-0" />
                                <span dir="ltr" className="truncate">
                                  {fp.split('/').pop() || fp}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                        {!stage.done && (
                          <div className="pr-6 pt-0.5 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onRunStageInAI(stage.title, buildStagePrompt(stage), {
                                  phaseId: phase.id,
                                  stageId: stage.id,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#00d294]/35 bg-[#00d294]/10 hover:bg-[#00d294]/20 text-[10px] font-semibold text-[#00d294] cursor-pointer"
                            >
                              <Play className="w-2.5 h-2.5" />
                              <span>اجرا در AI</span>
                            </button>
                            {activeStageId === stage.id && (
                              <span className="text-[9.5px] text-emerald-300">
                                متصل به AI
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
