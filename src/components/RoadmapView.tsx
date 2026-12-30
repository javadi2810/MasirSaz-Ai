'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Blocks,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Download,
  FileJson,
  Loader2,
  MoreHorizontal,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  Upload,
} from 'lucide-react';
import type {
  AISettings,
  ChatMessage,
  GoalItem,
  PriorityLevel,
  ProjectData,
  ProjectLaunchGuide,
  ProjectRoadmap,
  RoadmapPhase,
  StageItem,
} from '@/types';
import {
  exportProjectToMarkdown,
  getRoadmapStats,
  normalizeIdeaNumbers,
  resolveStageIdeas,
} from '@/lib/storage';
import {
  exportRoadmapJson,
  exportRoadmapPdf,
  parseImportedRoadmapJson,
} from '@/lib/exportUtils';
import { GoalsPanel } from './GoalsPanel';
import { SectionHelpButton } from './SectionHelpButton';
import { RoadmapGoalCard } from './roadmap/RoadmapGoalCard';
import { RoadmapProgressBanner } from './roadmap/RoadmapProgressBanner';
import { RoadmapStageCard } from './roadmap/RoadmapStageCard';
import { LaunchGuideSection } from './roadmap/LaunchGuideSection';

interface RoadmapViewProps {
  project: ProjectData;
  settings: AISettings;
  syncingAfterPull: boolean;
  onSyncAfterPull: () => void;
  onToggleStageDone: (phaseId: string, stageId: string) => void;
  onOpenRefine: (phase: RoadmapPhase, stage: StageItem) => void;
  onOpenEditStage: (phase: RoadmapPhase, stage: StageItem | null) => void;
  onDeleteStage: (phaseId: string, stageId: string) => void;
  onAddPhase: () => void;
  onUpdateMainGoal?: (goal: string) => void;
  onUpdateGoalChat?: (messages: ChatMessage[]) => void;
  onImportRoadmap?: (payload: {
    mainGoal?: string;
    goals?: GoalItem[];
    roadmap: ProjectRoadmap;
  }) => void;
  onUpdateGoals?: (goals: GoalItem[]) => void;
  onAddIdeaForGoal?: (
    goalId: string,
    title: string,
    description: string,
    priority: PriorityLevel
  ) => void;
  generatingRoadmap?: boolean;
  onGenerateRoadmapFromGoals?: (mode: 'create' | 'update') => void;
  initialIdeaFilter?: number | null;
  onClearInitialIdeaFilter?: () => void;
  onJumpToIdea?: (ideaId: string) => void;
  onGoToIdeas?: () => void;
  linkingIdeas?: boolean;
  onAutoLinkIdeas?: () => void;
  onRunInCodeEditor?: (stage: StageItem) => void;
  onSaveLaunchGuide?: (guide: ProjectLaunchGuide) => void;
}

type StatusFilter = 'all' | 'pending' | 'done';

export function RoadmapView({
  project,
  settings,
  syncingAfterPull,
  onSyncAfterPull,
  onToggleStageDone,
  onOpenRefine,
  onOpenEditStage,
  onDeleteStage,
  onAddPhase,
  onUpdateMainGoal,
  onUpdateGoalChat,
  onImportRoadmap,
  onUpdateGoals,
  onAddIdeaForGoal,
  generatingRoadmap = false,
  onGenerateRoadmapFromGoals,
  initialIdeaFilter,
  onClearInitialIdeaFilter,
  onJumpToIdea,
  onGoToIdeas,
  linkingIdeas = false,
  onAutoLinkIdeas,
  onRunInCodeEditor,
  onSaveLaunchGuide,
}: RoadmapViewProps) {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [ideaFilter, setIdeaFilter] = useState<number | 'all' | 'unlinked'>('all');
  const [search, setSearch] = useState('');
  const [importFeedback, setImportFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    const first = project.roadmap.phases[0]?.stages[0]?.id;
    return first ? { [first]: true } : {};
  });
  const [requirementsOpen, setRequirementsOpen] = useState(true);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mobileToolsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!mobileToolsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (mobileToolsRef.current && !mobileToolsRef.current.contains(e.target as Node)) {
        setMobileToolsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileToolsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileToolsOpen]);

  const ideaItems = useMemo(() => {
    return normalizeIdeaNumbers(project.ideaItems || []).sort(
      (a, b) => (a.number || 0) - (b.number || 0)
    );
  }, [project.ideaItems]);

  const allStages = useMemo(
    () => (project.roadmap.phases || []).flatMap((ph) => ph.stages || []),
    [project.roadmap.phases]
  );

  const { stageCountsByIdea, linkedStageTotal, unlinkedStageTotal } = useMemo(() => {
    const counts = new Map<number, number>();
    let linkedCount = 0;
    let unlinkedCount = 0;
    for (const phase of project.roadmap.phases || []) {
      for (const stage of phase.stages || []) {
        const linked = resolveStageIdeas(stage, ideaItems);
        if (linked.length > 0) {
          linkedCount += 1;
          for (const l of linked) {
            counts.set(l.number, (counts.get(l.number) || 0) + 1);
          }
        } else {
          unlinkedCount += 1;
        }
      }
    }
    return {
      stageCountsByIdea: counts,
      linkedStageTotal: linkedCount,
      unlinkedStageTotal: unlinkedCount,
    };
  }, [project.roadmap.phases, ideaItems]);

  const selectedIdeaObj = useMemo(() => {
    if (typeof ideaFilter !== 'number') return null;
    return ideaItems.find((i) => i.number === ideaFilter) || null;
  }, [ideaFilter, ideaItems]);

  useEffect(() => {
    if (typeof initialIdeaFilter === 'number' && initialIdeaFilter > 0) {
      setIdeaFilter(initialIdeaFilter);
      setFilter('all');
      onClearInitialIdeaFilter?.();
    }
  }, [initialIdeaFilter, onClearInitialIdeaFilter]);

  const stats = useMemo(() => getRoadmapStats(project.roadmap), [project.roadmap]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleScrollToStage = (stageId: string) => {
    setFilter('all');
    setIdeaFilter('all');
    setSearch('');
    setExpandedIds((prev) => ({ ...prev, [stageId]: true }));
    window.setTimeout(() => {
      document.getElementById(`roadmap-stage-${stageId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 60);
  };

  const filteredPhases = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qNum = q.replace(/^#/, '').replace(/^ایده\s*/, '').trim();
    return project.roadmap.phases
      .map((phase) => {
        const stages = phase.stages.filter((s) => {
          if (filter === 'done' && !s.done) return false;
          if (filter === 'pending' && s.done) return false;
          const linked = resolveStageIdeas(s, ideaItems);
          if (ideaFilter === 'unlinked' && linked.length > 0) return false;
          if (typeof ideaFilter === 'number' && !linked.some((l) => l.number === ideaFilter)) {
            return false;
          }
          if (!q) return true;
          return (
            s.title.toLowerCase().includes(q) ||
            s.description.toLowerCase().includes(q) ||
            s.commitMessage.toLowerCase().includes(q) ||
            s.targetFiles.some((f) => f.toLowerCase().includes(q)) ||
            linked.some(
              (l) =>
                String(l.number) === qNum ||
                `#${l.number}`.includes(q) ||
                (l.title || '').toLowerCase().includes(q)
            )
          );
        });
        return { ...phase, stages };
      })
      .filter((p) => (filter === 'all' && ideaFilter === 'all' && !q ? true : p.stages.length > 0));
  }, [project.roadmap.phases, filter, ideaFilter, search, ideaItems]);

  const handleDownloadMarkdown = () => {
    const md = exportProjectToMarkdown(project);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'roadmap'}-roadmap.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportRoadmap) return;
    setImportFeedback(null);
    try {
      const text = await file.text();
      const parsed = parseImportedRoadmapJson(text);
      onImportRoadmap(parsed);
      setImportFeedback({
        type: 'ok',
        text: `نقشه راه با ${parsed.roadmap.phases.length} فاز با موفقیت بارگذاری شد.`,
      });
    } catch (err) {
      setImportFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در خواندن فایل JSON نقشه راه.',
      });
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => void handleImportFile(e)}
      />

      {/* Where are we now progress banner */}
      <RoadmapProgressBanner
        project={project}
        doneCount={stats.done}
        totalCount={stats.total}
        percent={stats.percent}
        phaseCount={project.roadmap.phases.length}
        onOpenRefine={onOpenRefine}
        onScrollToStage={handleScrollToStage}
      />

      {/* Action toolbar: single clean row on mobile + full inline row on desktop */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2">
        {/* Mobile: flush single-row toolbar (zero ragged wrapping) */}
        <div className="flex sm:hidden items-center gap-2 w-full">
          <button
            type="button"
            onClick={onAddPhase}
            className="flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 h-11 px-4 rounded-lg bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-white text-[13px] font-semibold text-white dark:text-[#09090b] transition-colors duration-200 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>فاز جدید</span>
          </button>

          {project.repoId ? (
            <button
              type="button"
              disabled={syncingAfterPull}
              onClick={onSyncAfterPull}
              className="h-11 px-3.5 shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#101012] text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.06] disabled:opacity-50 transition-colors duration-200 cursor-pointer whitespace-nowrap"
            >
              {syncingAfterPull ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
              )}
              <span>همگامی</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => exportRoadmapPdf(project)}
              className="h-11 px-3.5 shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#101012] text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.06] transition-colors duration-200 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
              <span>PDF</span>
            </button>
          )}

          <div ref={mobileToolsRef} className="relative shrink-0">
            <button
              type="button"
              aria-expanded={mobileToolsOpen}
              aria-haspopup="menu"
              aria-label="خروجی‌ها و ابزارهای نقشه راه"
              onClick={() => setMobileToolsOpen((v) => !v)}
              className={`h-11 w-11 inline-flex items-center justify-center rounded-lg border transition-colors duration-200 cursor-pointer ${
                mobileToolsOpen
                  ? 'border-zinc-400 dark:border-white/25 bg-zinc-100 dark:bg-white/[0.08] text-zinc-950 dark:text-zinc-50'
                  : 'border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#101012] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.06]'
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {mobileToolsOpen && (
              <div
                role="menu"
                className="animate-modal-in absolute left-0 top-[calc(100%+6px)] z-40 w-52 rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#141417] shadow-2xl py-1 overflow-hidden divide-y divide-zinc-100 dark:divide-white/[0.06]"
              >
                <div className="py-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileToolsOpen(false);
                      exportRoadmapPdf(project);
                    }}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer text-right"
                  >
                    <Printer className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                    <span>خروجی PDF کامل</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileToolsOpen(false);
                      handleDownloadMarkdown();
                    }}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer text-right"
                  >
                    <Download className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                    <span>دانلود Markdown</span>
                  </button>
                </div>
                <div className="py-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileToolsOpen(false);
                      exportRoadmapJson(project);
                    }}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer text-right"
                  >
                    <FileJson className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                    <span>دانلود JSON</span>
                  </button>
                  {onImportRoadmap && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMobileToolsOpen(false);
                        fileInputRef.current?.click();
                      }}
                      className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer text-right"
                    >
                      <Upload className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                      <span>آپلود JSON</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Desktop: full inline toolbar */}
        <div className="hidden sm:flex sm:flex-wrap items-center gap-2 w-auto">
          <button
            type="button"
            onClick={onAddPhase}
            className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-4 rounded-lg bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-white text-xs font-semibold text-white dark:text-[#09090b] transition-colors duration-200 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>فاز جدید</span>
          </button>
          <button
            type="button"
            onClick={() => exportRoadmapPdf(project)}
            className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.09] bg-white dark:bg-[#101012] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.05] transition-colors duration-200 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span>خروجی PDF کامل</span>
          </button>
          <button
            type="button"
            onClick={() => exportRoadmapJson(project)}
            className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.09] bg-white dark:bg-[#101012] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.05] transition-colors duration-200 cursor-pointer whitespace-nowrap"
          >
            <FileJson className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span>دانلود JSON</span>
          </button>
          {onImportRoadmap ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.09] bg-white dark:bg-[#101012] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.05] transition-colors duration-200 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span>آپلود JSON</span>
            </button>
          ) : null}
        </div>

        <div className="hidden sm:flex items-center gap-2 relative">
          {project.repoId && (
            <button
              type="button"
              disabled={syncingAfterPull}
              onClick={onSyncAfterPull}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.09] bg-white dark:bg-[#101012] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.05] disabled:opacity-50 transition-colors duration-200 cursor-pointer whitespace-nowrap"
            >
              {syncingAfterPull ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-zinc-400" />
              )}
              <span>تیک خودکار از گیت‌هاب</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.09] bg-white dark:bg-[#101012] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.05] transition-colors duration-200 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-zinc-400" />
            <span>Markdown</span>
          </button>
          <SectionHelpButton sectionId="roadmap" size="sm" />
        </div>
      </div>

      {importFeedback && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs ${
            importFeedback.type === 'ok'
              ? 'border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300'
              : 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
          }`}
        >
          {importFeedback.text}
        </div>
      )}

      {/* Main Website Goal Editor + Connected AI Goal Advisor */}
      {onUpdateMainGoal && onUpdateGoalChat && onGenerateRoadmapFromGoals && (
        <RoadmapGoalCard
          project={project}
          settings={settings}
          onUpdateMainGoal={onUpdateMainGoal}
          onUpdateGoalChat={onUpdateGoalChat}
          generatingRoadmap={generatingRoadmap}
          hasRoadmapStages={stats.total > 0}
          onGenerateRoadmap={onGenerateRoadmapFromGoals}
        />
      )}

      {project.roadmap.summary && (
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101012] px-4 py-3 text-[12.5px] text-zinc-600 dark:text-zinc-400 leading-6">
          <span className="font-medium text-zinc-900 dark:text-zinc-100 ml-1.5">
            خلاصه مسیر فعلی:
          </span>
          {project.roadmap.summary}
        </div>
      )}

      {(() => {
        const stack = project.roadmap.targetStack || [];
        const enabledSkills = (project.editorSkills || []).filter((s) => s.enabled);
        if (stack.length === 0 && enabledSkills.length === 0) return null;
        return (
          <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101012] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            {stack.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="inline-flex items-center gap-1 text-zinc-500 dark:text-zinc-400 ml-1">
                  <Cpu className="w-3.5 h-3.5 text-zinc-400" />
                  <span>استک:</span>
                </span>
                {stack.map((tech, idx) => (
                  <span
                    key={tech}
                    dir="ltr"
                    className="inline-flex items-center gap-2 font-mono text-[11.5px] text-zinc-700 dark:text-zinc-300"
                  >
                    {idx > 0 && <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">·</span>}
                    <span>{tech}</span>
                  </span>
                ))}
              </div>
            )}
            {enabledSkills.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="inline-flex items-center gap-1 text-zinc-500 dark:text-zinc-400 ml-1">
                  <Blocks className="w-3.5 h-3.5 text-zinc-400" />
                  <span>اسکیل‌ها ({enabledSkills.length}):</span>
                </span>
                {enabledSkills.slice(0, 5).map((sk, idx) => (
                  <span
                    key={sk.id}
                    className="inline-flex items-center gap-2 text-[11.5px] text-zinc-700 dark:text-zinc-300"
                  >
                    {idx > 0 && <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">·</span>}
                    <span>{sk.name}</span>
                  </span>
                ))}
                {enabledSkills.length > 5 && (
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                    +{enabledSkills.length - 5}
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {(() => {
        const reqs = project.roadmap.goalRequirements || [];
        if (reqs.length === 0) return null;
        const stageTitleMap = new Map(allStages.map((s) => [s.id, { title: s.title, done: s.done }]));
        const coveredCount = reqs.filter((r) => r.stageIds.some((id) => stageTitleMap.has(id))).length;
        return (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-50/40 dark:bg-[#00d294]/[0.05] overflow-hidden">
            <button
              type="button"
              onClick={() => setRequirementsOpen((v) => !v)}
              className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-zinc-900 dark:text-[#f4f4f5] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294]" />
                <span>
                  پوشش خواسته‌های هدف اصلی ({coveredCount}/{reqs.length})
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-zinc-400 transition-transform ${requirementsOpen ? 'rotate-180' : ''}`}
              />
            </button>
            {requirementsOpen && (
              <div className="px-4 pb-3 pt-1 border-t border-emerald-500/15 grid grid-cols-1 md:grid-cols-2 gap-2">
                {reqs.map((req, idx) => {
                  const linked = req.stageIds
                    .map((id) => ({ id, info: stageTitleMap.get(id) }))
                    .filter((x): x is { id: string; info: { title: string; done: boolean } } => Boolean(x.info));
                  const allDone = linked.length > 0 && linked.every((l) => l.info.done);
                  return (
                    <div
                      key={`${idx}-${req.requirement.slice(0, 24)}`}
                      className="rounded-lg border border-zinc-200/80 dark:border-white/[0.08] bg-white/80 dark:bg-[#121215] px-3 py-2 flex items-start justify-between gap-2"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <CheckCircle2
                          className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                            allDone
                              ? 'text-emerald-600 dark:text-[#00d294]'
                              : linked.length > 0
                              ? 'text-sky-600 dark:text-sky-400'
                              : 'text-amber-500'
                          }`}
                        />
                        <div className="min-w-0 space-y-1">
                          <p className="text-[11.5px] text-zinc-800 dark:text-zinc-100 leading-5">
                            {req.requirement}
                          </p>
                          {linked.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {linked.map((l) => (
                                <button
                                  key={l.id}
                                  type="button"
                                  onClick={() => handleScrollToStage(l.id)}
                                  className="text-[10.5px] px-1.5 py-0.5 rounded bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-[#00d294] cursor-pointer truncate max-w-[200px]"
                                >
                                  {l.info.title}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[10.5px] text-amber-600 dark:text-amber-400">
                              هنوز به مرحله‌ای متصل نشده
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {onUpdateGoals && (
        <GoalsPanel
          goals={project.goals || []}
          ideas={ideaItems}
          stages={allStages}
          onChangeGoals={onUpdateGoals}
          onAddIdeaForGoal={onAddIdeaForGoal}
          compact
          collapsible
          defaultOpen={false}
          hasRepo={Boolean(project.repoId)}
          hasRoadmap={stats.total > 0}
          generating={generatingRoadmap}
          onGenerateFromGoals={onGenerateRoadmapFromGoals}
        />
      )}

      {/* Filter & search toolbar */}
      {stats.total > 0 && (
        <section className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4">
          <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#101012] border border-zinc-200 dark:border-white/[0.08] w-full sm:w-auto sm:self-start max-w-full overflow-x-auto">
            {(
              [
                { id: 'all', label: `همه (${stats.total})` },
                { id: 'pending', label: `باقی‌مانده (${stats.total - stats.done})` },
                { id: 'done', label: `انجام‌شده (${stats.done})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`min-h-[40px] sm:min-h-[30px] px-3 rounded-md text-[11.5px] font-medium transition-colors duration-200 cursor-pointer whitespace-nowrap shrink-0 tabular-nums text-center ${
                  filter === item.id
                    ? 'bg-white dark:bg-white/[0.09] text-zinc-950 dark:text-zinc-100 font-semibold shadow-sm'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 sm:justify-end">
            {ideaItems.length > 0 && (
              <select
                value={
                  ideaFilter === 'all'
                    ? 'all'
                    : ideaFilter === 'unlinked'
                    ? 'unlinked'
                    : String(ideaFilter)
                }
                onChange={(e) => {
                  const v = e.target.value;
                  setIdeaFilter(
                    v === 'all' ? 'all' : v === 'unlinked' ? 'unlinked' : Number(v)
                  );
                }}
                aria-label="فیلتر بر اساس ایده"
                className="min-h-[44px] sm:min-h-[36px] rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101012] px-3 text-[13px] sm:text-xs text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-emerald-600/60 dark:focus:border-emerald-500/50 sm:max-w-[260px]"
              >
                <option value="all">همه ایده‌ها ({stats.total} مرحله)</option>
                {ideaItems.map((idea) => {
                  const cnt = stageCountsByIdea.get(idea.number || 0) || 0;
                  return (
                    <option key={idea.id} value={String(idea.number || 0)}>
                      ایده #{idea.number}: {idea.title} ({cnt > 0 ? `${cnt} مرحله` : 'بدون مرحله'})
                    </option>
                  );
                })}
                {unlinkedStageTotal > 0 && (
                  <option value="unlinked">
                    بدون ایده مرتبط ({unlinkedStageTotal} مرحله)
                  </option>
                )}
              </select>
            )}
            <div className="relative flex-1 sm:max-w-[280px]">
              <Search className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="جست‌وجو در مراحل، ایده (#2)، فایل..."
                className="w-full min-h-[44px] sm:min-h-[36px] rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101012] pr-9 pl-3.5 text-[14px] sm:text-[13px] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-600/60 dark:focus:border-emerald-500/50 transition-colors duration-200"
              />
            </div>
          </div>
        </section>
      )}

      {/* Auto-link banner */}
      {ideaItems.length > 0 && stats.total > 0 && linkedStageTotal === 0 && onAutoLinkIdeas && (
        <section className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101012] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-[12.5px] text-zinc-600 dark:text-zinc-300 leading-6">
            مراحل فعلی هنوز به شماره ایده‌ها متصل نیستند؛ با یک کلیک اتصال هوشمند برقرار می‌شود.
          </p>
          <button
            type="button"
            disabled={linkingIdeas}
            onClick={onAutoLinkIdeas}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-4 rounded-lg bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-white disabled:opacity-50 text-white dark:text-[#09090b] text-xs font-semibold transition-colors duration-200 cursor-pointer whitespace-nowrap shrink-0"
          >
            {linkingIdeas ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>اتصال خودکار مراحل به ایده‌ها</span>
          </button>
        </section>
      )}

      {/* Phases & stages */}
      {filteredPhases.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 dark:border-white/[0.1] bg-white dark:bg-[#101012] py-10 sm:py-14 px-5 sm:px-8 text-center flex flex-col items-center gap-3">
          <p className="text-[14.5px] sm:text-[15px] font-medium text-zinc-900 dark:text-zinc-100 leading-6">
            {stats.total === 0
              ? `هنوز نقشه راهی برای «${project.name}» ساخته نشده است.`
              : typeof ideaFilter === 'number'
              ? `هیچ مرحله‌ای به ایده #${ideaFilter}${selectedIdeaObj ? ` (${selectedIdeaObj.title})` : ''} متصل نشده است.`
              : 'هیچ مرحله‌ای با این فیلتر پیدا نشد.'}
          </p>
          <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-6 max-w-[460px] mx-auto">
            {stats.total === 0
              ? 'بالا در کادر «هدف اصلی وب‌سایت» بنویس از این سایت چی می‌خواهی (یا از مشاور AI کمک بگیر) و بعد دکمه ساخت نقشه راه را بزن.'
              : 'فیلتر را روی «همه» بگذار یا یک فاز و مرحله جدید اضافه کن.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {ideaFilter !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setIdeaFilter('all');
                  setFilter('all');
                  setSearch('');
                }}
                className="min-h-[44px] sm:min-h-[34px] px-4 rounded-lg border border-zinc-200 dark:border-white/[0.09] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.05] transition-colors duration-200 cursor-pointer"
              >
                نمایش همه مراحل
              </button>
            )}
            {onGoToIdeas && (
              <button
                type="button"
                onClick={onGoToIdeas}
                className="min-h-[44px] sm:min-h-[34px] px-4 rounded-lg border border-zinc-200 dark:border-white/[0.09] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.05] transition-colors duration-200 cursor-pointer"
              >
                رفتن به بخش ایده‌ها
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5 sm:space-y-8">
          {filteredPhases.map((phase) => {
            const phaseDone = phase.stages.filter((s) => s.done).length;
            return (
              <section key={phase.id} className="space-y-2.5 sm:space-y-3">
                <div className="flex items-start justify-between gap-3 pb-2 border-b border-zinc-200 dark:border-white/[0.08]">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[14px] sm:text-base font-semibold text-zinc-900 dark:text-[#f4f4f5]">
                        {phase.title}
                      </h2>
                      <SectionHelpButton sectionId="roadmap_phases" size="xs" />
                      <span className="text-[11px] sm:text-xs text-zinc-500 dark:text-[#a1a1aa] tabular-nums">
                        {phaseDone}/{phase.stages.length} انجام‌شده
                      </span>
                    </div>
                    {phase.description && (
                      <p className="text-xs text-zinc-500 dark:text-[#a1a1aa] leading-6">
                        {phase.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenEditStage(phase, null)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs text-zinc-600 dark:text-[#a1a1aa] hover:bg-zinc-100 dark:hover:bg-white/[0.04] hover:dark:text-[#f4f4f5] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>مرحله جدید</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {phase.stages.map((stage) => (
                    <RoadmapStageCard
                      key={stage.id}
                      phase={phase}
                      stage={stage}
                      ideaItems={ideaItems}
                      isExpanded={Boolean(expandedIds[stage.id])}
                      onToggleExpand={() => toggleExpand(stage.id)}
                      onToggleDone={() => onToggleStageDone(phase.id, stage.id)}
                      onOpenRefine={() => onOpenRefine(phase, stage)}
                      onOpenEdit={() => onOpenEditStage(phase, stage)}
                      onDelete={() => onDeleteStage(phase.id, stage.id)}
                      onJumpToIdea={onJumpToIdea}
                      onRunInCodeEditor={onRunInCodeEditor}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {onSaveLaunchGuide && (
        <LaunchGuideSection
          project={project}
          settings={settings}
          doneCount={stats.done}
          totalCount={stats.total}
          percent={stats.percent}
          onSaveLaunchGuide={onSaveLaunchGuide}
        />
      )}
    </div>
  );
}
