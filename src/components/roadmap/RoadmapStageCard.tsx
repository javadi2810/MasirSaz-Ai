'use client';

import {
  Blocks,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  GitCommitHorizontal,
  Lightbulb,
  MessageSquare,
  Pencil,
  Trash2,
  User,
} from 'lucide-react';
import type { IdeaItem, PriorityLevel, RoadmapPhase, StageItem } from '@/types';
import { resolveStageIdeas } from '@/lib/storage';
import { CopyButton } from '@/components/CopyButton';

const PRIORITY_LABELS: Record<PriorityLevel, string> = {
  critical: 'بحرانی',
  high: 'بالا',
  medium: 'متوسط',
  low: 'کم',
};

interface RoadmapStageCardProps {
  phase: RoadmapPhase;
  stage: StageItem;
  ideaItems: IdeaItem[];
  isExpanded: boolean;
  onToggleExpand: () => void;
  onToggleDone: () => void;
  onOpenRefine: () => void;
  onOpenEdit: () => void;
  onDelete: () => void;
  onJumpToIdea?: (ideaId: string) => void;
  onRunInCodeEditor?: (stage: StageItem) => void;
}

export function RoadmapStageCard({
  phase,
  stage,
  ideaItems,
  isExpanded,
  onToggleExpand,
  onToggleDone,
  onOpenRefine,
  onOpenEdit,
  onDelete,
  onJumpToIdea,
  onRunInCodeEditor,
}: RoadmapStageCardProps) {
  const linkedIdeas = resolveStageIdeas(stage, ideaItems);

  return (
    <article
      id={`roadmap-stage-${stage.id}`}
      className={`rounded-xl border transition-colors duration-200 ${
        stage.done
          ? 'border-zinc-200/60 dark:border-white/[0.05] bg-zinc-50/70 dark:bg-white/[0.02]'
          : 'border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101012]'
      }`}
    >
      <div className="flex items-start gap-3 p-4">
        <button
          type="button"
          onClick={onToggleDone}
          aria-label={stage.done ? 'لغو تیک انجام‌شده' : 'تیک انجام‌شده'}
          className={`mt-0.5 w-6 h-6 rounded-md flex items-center justify-center border transition-colors duration-200 cursor-pointer shrink-0 ${
            stage.done
              ? 'bg-emerald-700 dark:bg-emerald-500 border-emerald-700 dark:border-emerald-500 text-white dark:text-[#09090b]'
              : 'border-zinc-300 dark:border-zinc-600 hover:border-emerald-500 text-transparent'
          }`}
        >
          <Check className="w-3.5 h-3.5" />
        </button>

        <div className="flex-1 min-w-0 cursor-pointer" onClick={onToggleExpand}>
          {(stage.priority || stage.autoChecked || (stage.chatHistory?.length || 0) > 0) && (
            <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-zinc-500 dark:text-[#a1a1aa] mb-0.5">
              {stage.priority && <span>اولویت {PRIORITY_LABELS[stage.priority]}</span>}
              {stage.autoChecked && (
                <span className="text-emerald-700 dark:text-[#10b981] font-medium">
                  · تأیید خودکار از گیت‌هاب
                </span>
              )}
              {(stage.chatHistory?.length || 0) > 0 && (
                <span className="text-emerald-700 dark:text-[#00d294] tabular-nums">
                  · {stage.chatHistory?.length} پیام با AI
                </span>
              )}
            </div>
          )}
          <h3
            className={`text-sm font-semibold leading-6 ${
              stage.done
                ? 'line-through text-zinc-500 dark:text-[#a1a1aa]'
                : 'text-zinc-900 dark:text-[#f4f4f5]'
            }`}
          >
            {stage.title}
          </h3>
          <p className="text-xs text-zinc-600 dark:text-[#a1a1aa] leading-6 mt-1">
            {stage.description}
          </p>

          {linkedIdeas.length > 0 && (
            <div
              className="mt-2 flex flex-wrap items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-[#a1a1aa]">
                <Lightbulb className="w-3 h-3 text-emerald-600 dark:text-[#00d294]" />
                <span>مربوط به:</span>
              </span>
              {linkedIdeas.map((li) => (
                <button
                  key={`${stage.id}-idea-${li.number}`}
                  type="button"
                  onClick={() => {
                    if (li.id && onJumpToIdea) onJumpToIdea(li.id);
                  }}
                  title={li.title || `ایده #${li.number}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-500/30 dark:border-[#00d294]/30 bg-emerald-500/[0.08] text-[11px] text-emerald-700 dark:text-[#00d294] hover:bg-emerald-500/15 transition-colors cursor-pointer max-w-[240px]"
                >
                  <span dir="ltr" className="font-mono font-semibold shrink-0">
                    #{li.number}
                  </span>
                  {li.title && <span className="truncate">{li.title}</span>}
                </button>
              ))}
            </div>
          )}

          {stage.autoNote && (
            <p className="text-xs text-emerald-700 dark:text-[#10b981] mt-1.5 leading-6">
              شواهد کد: {stage.autoNote}
            </p>
          )}

          {Array.isArray(stage.targetFiles) && stage.targetFiles.length > 0 && (
            <div
              dir="ltr"
              className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono text-zinc-500 dark:text-[#a1a1aa]"
            >
              {stage.targetFiles.slice(0, 4).map((f, idx) => (
                <span key={f} className="inline-flex items-center gap-2">
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span>{f}</span>
                </span>
              ))}
              {stage.targetFiles.length > 4 && <span>+{stage.targetFiles.length - 4}</span>}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <CopyButton
            text={stage.prompt}
            label="پرامپت"
            variant="primary"
            className="hidden sm:inline-flex"
          />
          <button
            type="button"
            onClick={onOpenRefine}
            title={`گفتگو درباره این مرحله از ${phase.title}`}
            className="inline-flex items-center justify-center gap-1 min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-[32px] px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] text-xs text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.05] transition-colors duration-200 cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageSquare className="w-3.5 h-3.5 text-zinc-400" />
            <span className="hidden md:inline">چت با AI</span>
          </button>
          <button
            type="button"
            onClick={onToggleExpand}
            aria-label={isExpanded ? 'بستن جزئیات' : 'باز کردن جزئیات'}
            className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 p-2 rounded-lg text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.05] transition-colors duration-200 cursor-pointer"
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="px-4 pb-4 pt-3 border-t border-zinc-200/80 dark:border-white/[0.08] space-y-4">
          {((stage.stackTags && stage.stackTags.length > 0) ||
            (stage.skillsUsed && stage.skillsUsed.length > 0)) && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {(stage.stackTags || []).map((t) => (
                <span
                  key={t}
                  dir="ltr"
                  className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-white/[0.06] border border-zinc-200 dark:border-white/[0.08] font-mono text-zinc-700 dark:text-zinc-300"
                >
                  {t}
                </span>
              ))}
              {(stage.skillsUsed || []).map((sk) => (
                <span
                  key={sk}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/25 text-sky-700 dark:text-sky-300"
                >
                  <Blocks className="w-3 h-3" />
                  <span>{sk}</span>
                </span>
              ))}
            </div>
          )}

          {(stage.aiTask || stage.userTask) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {stage.aiTask && (
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-50/50 dark:bg-[#00d294]/[0.05] p-3 space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-[#00d294]">
                    <Bot className="w-3.5 h-3.5 shrink-0" />
                    <span>هوش مصنوعی چیکار می‌کنه</span>
                  </div>
                  <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-6">
                    {stage.aiTask}
                  </p>
                </div>
              )}
              {stage.userTask && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-50/50 dark:bg-amber-950/15 p-3 space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    <User className="w-3.5 h-3.5 shrink-0" />
                    <span>تو باید چیکار کنی</span>
                  </div>
                  <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-6">
                    {stage.userTask}
                  </p>
                </div>
              )}
            </div>
          )}

          {stage.acceptanceCriteria && stage.acceptanceCriteria.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-[#f4f4f5]">
                معیارهای تمام شدن این بخش
              </span>
              <ul className="space-y-1 text-xs text-zinc-600 dark:text-[#a1a1aa] leading-6">
                {stage.acceptanceCriteria.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-zinc-400 shrink-0 mt-1" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-700 dark:text-[#f4f4f5]">
                بهترین پرامپت آماده برای این قسمت
              </span>
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                {onRunInCodeEditor && stage.prompt && (
                  <button
                    type="button"
                    onClick={() => onRunInCodeEditor(stage)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/10 dark:bg-[#00d294]/15 border border-emerald-500/35 dark:border-[#00d294]/35 hover:bg-emerald-600/20 text-[11px] font-semibold text-emerald-700 dark:text-[#00d294] cursor-pointer whitespace-nowrap"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>اجرا در کد ادیتور</span>
                  </button>
                )}
                <CopyButton text={stage.prompt} label="کپی پرامپت" variant="primary" />
              </div>
            </div>
            <pre className="p-3.5 rounded-lg bg-[#09090b] text-[#f4f4f5] text-xs leading-6 overflow-x-auto whitespace-pre-wrap font-sans border border-[rgba(244,244,245,0.08)]">
              {stage.prompt || 'هنوز پرامپتی برای این مرحله ثبت نشده است.'}
            </pre>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-zinc-200/70 dark:border-white/[0.06]">
            <div className="flex items-center gap-2 min-w-0">
              <GitCommitHorizontal className="w-4 h-4 text-zinc-400 shrink-0" />
              <code dir="ltr" className="text-xs font-mono text-zinc-700 dark:text-[#f4f4f5] truncate">
                {stage.commitMessage}
              </code>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <CopyButton text={stage.commitMessage} label="کپی متن کامیت" />
              <CopyButton
                text={`git add . && git commit -m "${stage.commitMessage.replace(/"/g, '\\"')}"`}
                label="کپی دستور git"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenEdit}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-zinc-600 dark:text-[#a1a1aa] hover:bg-zinc-100 dark:hover:bg-white/[0.04] hover:dark:text-[#f4f4f5] cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>ویرایش دستی</span>
              </button>
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>حذف</span>
              </button>
            </div>
            <button
              type="button"
              onClick={onOpenRefine}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-emerald-600 dark:text-[#00d294] hover:bg-emerald-500/10 font-medium cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>چت و ویرایش این بخش با AI</span>
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
