'use client';

import {
  Check,
  ChevronDown,
  ChevronUp,
  ListPlus,
  MessageSquare,
  Pencil,
  Save,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import type { GoalItem, IdeaItem, PriorityLevel } from '@/types';
import { IDEA_CATEGORY_LABELS } from '@/lib/exportUtils';
import { CopyButton } from '@/components/CopyButton';

const PRIORITY_LABELS: Record<PriorityLevel, string> = {
  critical: 'بحرانی',
  high: 'بالا',
  medium: 'متوسط',
  low: 'بعداً',
};

const STATUS_LABELS: Record<IdeaItem['status'], string> = {
  idea: 'ایده باز',
  planned: 'در نقشه راه',
  done: 'انجام‌شده',
};

interface IdeaCardRowProps {
  item: IdeaItem;
  ideaNum: number;
  linkedStages: Array<{ title: string; done: boolean }>;
  goal?: GoalItem;
  hasRoadmapStages: boolean;
  isHighlighted: boolean;
  isPromptExpanded: boolean;
  inlinePromptDraft: string;
  onToggleDone: () => void;
  onFilterByGoal: (goalId: string) => void;
  onJumpToRoadmap?: (ideaNumber: number) => void;
  onOpenChat?: () => void;
  onOpenEdit: () => void;
  onTogglePromptEditor: () => void;
  onPromptDraftChange: (val: string) => void;
  onSavePrompt: () => void;
  onCancelPrompt: () => void;
  onAddToRoadmap?: () => void;
  onDelete: () => void;
}

export function IdeaCardRow({
  item,
  ideaNum,
  linkedStages,
  goal,
  hasRoadmapStages,
  isHighlighted,
  isPromptExpanded,
  inlinePromptDraft,
  onToggleDone,
  onFilterByGoal,
  onJumpToRoadmap,
  onOpenChat,
  onOpenEdit,
  onTogglePromptEditor,
  onPromptDraftChange,
  onSavePrompt,
  onCancelPrompt,
  onAddToRoadmap,
  onDelete,
}: IdeaCardRowProps) {
  const isDone = item.status === 'done';

  return (
    <div
      id={`idea-row-${item.id}`}
      className={`flex items-start gap-3 py-3.5 px-2.5 -mx-2.5 rounded-xl transition-colors ${
        isHighlighted ? 'bg-emerald-50 dark:bg-[#00d294]/10 ring-1 ring-[#00d294]/50' : ''
      }`}
    >
      <button
        type="button"
        onClick={onToggleDone}
        aria-label={isDone ? 'باز کردن ایده' : 'تیک زدن ایده'}
        className={`mt-0.5 w-5 h-5 rounded-md flex items-center justify-center border transition-colors cursor-pointer shrink-0 ${
          isDone
            ? 'bg-emerald-600 border-emerald-600 text-white'
            : 'border-slate-300 dark:border-slate-600 hover:border-[#00d294] text-transparent'
        }`}
      >
        <Check className="w-3.5 h-3.5" />
      </button>

      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
          <span dir="ltr" className="font-mono font-semibold text-emerald-700 dark:text-[#00d294] tabular-nums">
            #{ideaNum}
          </span>
          {item.category && (
            <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-white/[0.06] text-[10.5px] text-zinc-700 dark:text-zinc-300">
              {IDEA_CATEGORY_LABELS[item.category]}
            </span>
          )}
          {item.targetSection && (
            <span className="text-[10.5px] text-emerald-700 dark:text-[#00d294]">
              {item.targetSection}
            </span>
          )}
          <span aria-hidden="true">·</span>
          <span>اولویت {PRIORITY_LABELS[item.priority]}</span>
          <span aria-hidden="true">·</span>
          <span className={isDone ? 'text-emerald-700 dark:text-emerald-400 font-medium' : ''}>
            {STATUS_LABELS[item.status]}
          </span>
          {item.autoChecked && (
            <span className="text-emerald-700 dark:text-emerald-400">· تیک خودکار از گیت‌هاب</span>
          )}
          {goal && (
            <button
              type="button"
              onClick={() => onFilterByGoal(goal.id)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/10 dark:bg-[#00d294]/10 border border-emerald-500/25 text-[10.5px] font-medium text-emerald-700 dark:text-[#00d294] cursor-pointer max-w-[200px] truncate"
            >
              <Target className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">{goal.title}</span>
            </button>
          )}
        </div>

        <h3
          className={`text-sm font-medium ${
            isDone ? 'line-through text-slate-500 dark:text-slate-400' : 'text-slate-900 dark:text-slate-100'
          }`}
        >
          {item.title}
        </h3>

        {item.description && (
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-6 mt-0.5">
            {item.description}
          </p>
        )}

        {linkedStages.length > 0 ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span>مراحل نقشه راه:</span>
            {onJumpToRoadmap ? (
              <button
                type="button"
                onClick={() => onJumpToRoadmap(ideaNum)}
                className="text-emerald-600 dark:text-[#00d294] hover:underline font-medium cursor-pointer tabular-nums"
              >
                مشاهده {linkedStages.length} مرحله ({linkedStages.filter((s) => s.done).length}/{linkedStages.length} انجام‌شده)
              </button>
            ) : (
              <span className="tabular-nums">
                {linkedStages.length} مرحله ({linkedStages.filter((s) => s.done).length} انجام‌شده)
              </span>
            )}
          </div>
        ) : hasRoadmapStages ? (
          <div className="mt-1.5 text-[11px] text-emerald-700 dark:text-[#00d294]">
            هنوز به مرحله‌ای در نقشه راه متصل نشده
          </div>
        ) : null}

        {item.autoNote && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">
            شواهد کد: {item.autoNote}
          </p>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {onOpenChat && (
            <button
              type="button"
              onClick={onOpenChat}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-[#00d294]/10 border border-emerald-200 dark:border-[#00d294]/25 text-[11px] font-medium text-emerald-700 dark:text-[#00d294] hover:bg-emerald-100 dark:hover:bg-[#00d294]/15 transition-colors cursor-pointer whitespace-nowrap"
            >
              <MessageSquare className="w-3 h-3" />
              <span>گفتگو و پرامپت</span>
              {(item.chatHistory?.length || 0) > 0 && (
                <span className="tabular-nums px-1.5 rounded bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] font-semibold text-[10px]">
                  {item.chatHistory?.length}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenEdit}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06] cursor-pointer whitespace-nowrap"
          >
            <Pencil className="w-3 h-3" />
            <span>ویرایش</span>
          </button>
          <button
            type="button"
            onClick={onTogglePromptEditor}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              item.prompt?.trim()
                ? 'border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] text-slate-600 dark:text-slate-300'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>{item.prompt?.trim() ? 'پرامپت' : 'تنظیم پرامپت'}</span>
            {isPromptExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
          {item.prompt?.trim() && !isPromptExpanded && <CopyButton text={item.prompt} label="کپی" />}
          {onAddToRoadmap && linkedStages.length === 0 && !isDone && (
            <button
              type="button"
              onClick={onAddToRoadmap}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-[#00d294]/50 hover:text-emerald-600 dark:hover:text-[#00d294] cursor-pointer whitespace-nowrap"
            >
              <ListPlus className="w-3 h-3" />
              <span>افزودن به نقشه</span>
            </button>
          )}
        </div>

        {isPromptExpanded && (
          <div className="mt-2.5 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.03] p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                پرامپت اختصاصی این ایده
              </span>
              {inlinePromptDraft.trim() && <CopyButton text={inlinePromptDraft} label="کپی پرامپت" />}
            </div>
            <textarea
              value={inlinePromptDraft}
              onChange={(e) => onPromptDraftChange(e.target.value)}
              rows={4}
              dir="auto"
              placeholder="پرامپت دقیق اجرای این ایده..."
              className="w-full rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] px-3 py-2 text-xs leading-6 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onCancelPrompt}
                className="px-2.5 py-1 rounded-lg text-[11px] text-slate-500 hover:bg-slate-200/60 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={onSavePrompt}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-white dark:text-[#09090b] text-[11px] font-semibold cursor-pointer"
              >
                <Save className="w-3 h-3" />
                <span>ذخیره پرامپت</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onDelete}
        aria-label={`حذف ${item.title}`}
        className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer shrink-0"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
