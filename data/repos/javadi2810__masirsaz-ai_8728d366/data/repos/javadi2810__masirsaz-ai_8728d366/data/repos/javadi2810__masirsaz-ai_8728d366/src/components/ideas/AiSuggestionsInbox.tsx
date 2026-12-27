'use client';

import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AISuggestedIdea, PriorityLevel } from '@/types';
import { IDEA_CATEGORY_LABELS } from '@/lib/exportUtils';
import { CopyButton } from '@/components/CopyButton';

const PRIORITY_LABELS: Record<PriorityLevel, string> = {
  critical: 'بحرانی',
  high: 'بالا',
  medium: 'متوسط',
  low: 'بعداً',
};

interface AiSuggestionsInboxProps {
  suggestions: AISuggestedIdea[];
  loading: boolean;
  focusSection: string;
  onGenerateMore: () => void;
  onAccept: (suggestion: AISuggestedIdea) => void;
  onAcceptAll: () => void;
  onDismiss: (id: string) => void;
  onClearAll: () => void;
}

export function AiSuggestionsInbox({
  suggestions,
  loading,
  focusSection,
  onGenerateMore,
  onAccept,
  onAcceptAll,
  onDismiss,
  onClearAll,
}: AiSuggestionsInboxProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <section className="rounded-[20px] border border-emerald-500/25 dark:border-[#00d294]/25 bg-emerald-50/40 dark:bg-[#00d294]/[0.04] p-4 flex flex-col overflow-hidden min-h-[360px] max-h-[520px]">
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-emerald-500/20 dark:border-white/[0.08] shrink-0">
        <div className="min-w-0 space-y-0.5">
          <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-zinc-900 dark:text-[#f4f4f5]">
            <Lightbulb className="w-4 h-4 text-amber-500 shrink-0" />
            <span>صندوق ایده‌های پیشنهادی هوش مصنوعی</span>
            {suggestions.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] text-[10px] font-bold font-mono tabular-nums">
                {suggestions.length}
              </span>
            )}
          </div>
          <p className="text-[11px] text-zinc-600 dark:text-[#a1a1aa] leading-5">
            پیشنهادهایی که هنوز به ایده‌های اصلیت اضافه نشده‌اند. بررسی کن و با یک کلیک اضافه یا حذفشان کن.
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={onGenerateMore}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-[11px] font-semibold text-white dark:text-[#09090b] cursor-pointer whitespace-nowrap"
          >
            {loading ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Sparkles className="w-3 h-3" />
            )}
            <span>پیشنهاد جدید</span>
          </button>
        </div>
      </div>

      {suggestions.length > 0 && (
        <div className="flex items-center justify-between gap-2 py-2 text-[11px] shrink-0">
          <button
            type="button"
            onClick={onAcceptAll}
            className="text-emerald-700 dark:text-[#00d294] font-semibold hover:underline cursor-pointer"
          >
            افزودن همه به ایده‌های اصلی ({suggestions.length})
          </button>
          <button
            type="button"
            onClick={onClearAll}
            className="text-zinc-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
          >
            پاک کردن صندوق
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto space-y-2.5 pt-1">
        {suggestions.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 gap-2.5">
            <div className="w-10 h-10 rounded-full bg-white dark:bg-[#18181b] border border-zinc-200 dark:border-white/[0.08] flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-emerald-600 dark:text-[#00d294]" />
            </div>
            <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
              صندوق ایده‌های پیشنهادی فعلاً خالی است.
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-[#a1a1aa] leading-5 max-w-[260px]">
              روی «پیشنهاد جدید» بزن یا در پنل گفتگو درباره{' '}
              {focusSection ? `بخش «${focusSection}»` : 'هر قسمت از سایتت'} چت کن تا ایده‌های تازه اینجا جمع شوند.
            </p>
          </div>
        ) : (
          suggestions.map((item) => {
            const isExpanded = expandedId === item.id;
            return (
              <div
                key={item.id}
                className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-500 dark:text-[#a1a1aa]">
                      {item.category && (
                        <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 font-medium">
                          {IDEA_CATEGORY_LABELS[item.category]}
                        </span>
                      )}
                      <span>اولویت {PRIORITY_LABELS[item.priority]}</span>
                      {item.targetSection && (
                        <span className="text-emerald-700 dark:text-[#00d294]">
                          · {item.targetSection}
                        </span>
                      )}
                    </div>
                    <h3 className="text-xs font-bold text-zinc-900 dark:text-[#f4f4f5] leading-5">
                      {item.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDismiss(item.id)}
                    aria-label={`حذف پیشنهاد ${item.title}`}
                    className="p-1 rounded-md text-zinc-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {item.description && (
                  <p className="text-[11.5px] text-zinc-600 dark:text-[#a1a1aa] leading-5">
                    {item.description}
                  </p>
                )}

                {item.reason && (
                  <p className="text-[11px] text-emerald-700 dark:text-[#00d294] leading-5 bg-emerald-50/70 dark:bg-[#00d294]/[0.07] rounded-lg px-2.5 py-1.5">
                    چرا ارزشمند است: {item.reason}
                  </p>
                )}

                {isExpanded && item.prompt && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] text-zinc-500">پرامپت آماده:</span>
                      <CopyButton text={item.prompt} label="کپی پرامپت" />
                    </div>
                    <pre className="p-2.5 rounded-lg bg-[#09090b] text-[10.5px] leading-5 text-zinc-100 whitespace-pre-wrap font-sans border border-white/[0.08] max-h-40 overflow-y-auto">
                      {item.prompt}
                    </pre>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  {item.prompt ? (
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : item.id)}
                      className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      <span>{isExpanded ? 'بستن پرامپت' : 'مشاهده پرامپت'}</span>
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={() => onAccept(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-[11px] font-semibold text-white dark:text-[#09090b] cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>افزودن به ایده‌های اصلی</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
