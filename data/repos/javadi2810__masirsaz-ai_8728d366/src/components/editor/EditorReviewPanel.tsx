'use client';

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  FileCode2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { IssueItem, ProjectReview } from '@/types';

interface EditorReviewPanelProps {
  review?: ProjectReview;
  syncing?: boolean;
  reviewing?: boolean;
  modifiedCount?: number;
  onToggleIssueResolved: (issueId: string) => void;
  onOpenFile: (path: string) => void;
  onFixIssueInAI: (title: string, prompt: string) => void;
  onSyncProgress?: () => void;
  onRunReview?: () => void;
}

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const SEVERITY_STYLE: Record<string, string> = {
  critical: 'bg-rose-500/20 text-rose-300 border-rose-500/35',
  high: 'bg-amber-500/20 text-amber-300 border-amber-500/35',
  medium: 'bg-sky-500/20 text-sky-300 border-sky-500/35',
  low: 'bg-zinc-500/20 text-zinc-300 border-zinc-500/35',
};

const SEVERITY_LABEL: Record<string, string> = {
  critical: 'بحرانی',
  high: 'مهم',
  medium: 'متوسط',
  low: 'جزئی',
};

function buildIssuePrompt(issue: IssueItem): string {
  const parts = [
    `این ایراد گزارش‌شده در نقد و بررسی کد را دقیق و تمیز برطرف کن:\nعنوان: ${issue.title}`,
  ];
  if (issue.whyProblem) parts.push(`علت مشکل: ${issue.whyProblem}`);
  if (issue.solution) parts.push(`راه‌حل پیشنهادی: ${issue.solution}`);
  if (Array.isArray(issue.targetFiles) && issue.targetFiles.length > 0) {
    parts.push(`فایل‌های مرتبط: ${issue.targetFiles.join(', ')}`);
  }
  if (issue.prompt?.trim()) parts.push(`جزئیات تکمیلی:\n${issue.prompt.trim()}`);
  return parts.join('\n\n');
}

export function EditorReviewPanel({
  review,
  syncing = false,
  reviewing = false,
  modifiedCount = 0,
  onToggleIssueResolved,
  onOpenFile,
  onFixIssueInAI,
  onSyncProgress,
  onRunReview,
}: EditorReviewPanelProps) {
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('open');

  const issues = useMemo(() => {
    const raw = Array.isArray(review?.issues) ? review!.issues : [];
    return [...raw].sort(
      (a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9)
    );
  }, [review]);

  const openCount = issues.filter((i) => i.status !== 'resolved').length;
  const resolvedCount = issues.filter((i) => i.status === 'resolved').length;

  const visible = useMemo(() => {
    if (filter === 'open') return issues.filter((i) => i.status !== 'resolved');
    if (filter === 'resolved') return issues.filter((i) => i.status === 'resolved');
    return issues;
  }, [issues, filter]);

  return (
    <div className="h-full flex flex-col min-h-0 bg-[#18181b]">
      {/* Actions Header */}
      <div className="p-2.5 border-b border-white/[0.08] space-y-2 shrink-0 bg-[#121215]">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-zinc-200">نقد و ایرادات کد</span>
          <span className="text-[10px] font-mono text-zinc-400 tabular-nums">
            {openCount} باز · {resolvedCount} حله
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {onSyncProgress && (
            <button
              type="button"
              disabled={syncing || reviewing}
              onClick={onSyncProgress}
              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-[#00d294]/40 bg-[#00d294]/10 hover:bg-[#00d294]/20 disabled:opacity-50 text-[10px] font-semibold text-[#00d294] cursor-pointer"
            >
              {syncing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
              <span>بررسی رفع‌ها</span>
            </button>
          )}
          {onRunReview && (
            <button
              type="button"
              disabled={reviewing || syncing}
              onClick={onRunReview}
              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] hover:border-[#00d294]/50 disabled:opacity-50 text-[10px] font-semibold text-zinc-200 cursor-pointer"
            >
              {reviewing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3 text-[#00d294]" />}
              <span>نقد مجدد کد</span>
            </button>
          )}
        </div>

        {modifiedCount > 0 && (
          <p className="text-[10px] text-amber-300 leading-4">
            {modifiedCount} فایل تغییر محلی دارد؛ برای اطمینان از رفع شدن ایرادات، «بررسی رفع‌ها» را بزنید.
          </p>
        )}

        <div className="grid grid-cols-3 gap-1 bg-[#09090b] p-0.5 rounded-lg border border-white/[0.06] text-[10px]">
          {[
            { id: 'open' as const, label: `باز (${openCount})` },
            { id: 'resolved' as const, label: `حله (${resolvedCount})` },
            { id: 'all' as const, label: 'همه' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`py-1 rounded-md font-medium cursor-pointer ${
                filter === tab.id ? 'bg-[#00d294]/15 text-[#00d294]' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Issues List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2">
        {review?.critique?.nextPriority && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-2.5 text-[10.5px] text-amber-200 leading-5">
            <span className="font-bold block mb-0.5">اولویت فعلی:</span>
            {review.critique.nextPriority}
          </div>
        )}

        {visible.length === 0 ? (
          <div className="p-4 text-center space-y-2">
            <ShieldAlert className="w-6 h-6 text-zinc-600 mx-auto" />
            <p className="text-[11px] text-zinc-400 leading-5">
              {issues.length === 0
                ? 'هنوز نقد و بررسی انجام نشده است. روی «نقد مجدد کد» بزنید.'
                : filter === 'open'
                ? 'هیچ ایراد بازی باقی نمانده است!'
                : 'موردی در این فیلتر وجود ندارد.'}
            </p>
          </div>
        ) : (
          visible.map((issue) => {
            const resolved = issue.status === 'resolved';
            const files = Array.isArray(issue.targetFiles) ? issue.targetFiles : [];
            return (
              <div
                key={issue.id}
                className="rounded-lg border border-white/[0.08] bg-[#09090b]/70 p-2.5 space-y-1.5"
              >
                <div className="flex items-start gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleIssueResolved(issue.id)}
                    aria-label={resolved ? 'باز کردن دوباره ایراد' : 'علامت رفع شده'}
                    className="mt-0.5 shrink-0 cursor-pointer"
                  >
                    {resolved ? (
                      <CheckCircle2 className="w-4 h-4 text-[#00d294]" />
                    ) : (
                      <Circle className="w-4 h-4 text-zinc-600 hover:text-zinc-300" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`px-1.5 py-px rounded border text-[9px] font-bold ${
                          SEVERITY_STYLE[issue.severity] || SEVERITY_STYLE.medium
                        }`}
                      >
                        {SEVERITY_LABEL[issue.severity] || issue.severity}
                      </span>
                      {issue.category && (
                        <span className="text-[9.5px] text-zinc-500">{issue.category}</span>
                      )}
                    </div>
                    <p
                      className={`text-[11px] font-semibold leading-5 ${
                        resolved ? 'text-zinc-500 line-through' : 'text-zinc-100'
                      }`}
                    >
                      {issue.title}
                    </p>
                    {resolved && issue.resolvedNote && (
                      <p className="text-[10px] text-emerald-300 leading-4">{issue.resolvedNote}</p>
                    )}
                    {!resolved && issue.whyProblem && (
                      <p className="text-[10px] text-zinc-400 leading-4 line-clamp-3">
                        {issue.whyProblem}
                      </p>
                    )}
                  </div>
                </div>

                {files.length > 0 && (
                  <div className="flex flex-wrap gap-1 pr-6">
                    {files.slice(0, 4).map((fp) => (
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

                {!resolved && (
                  <div className="pr-6 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onFixIssueInAI(issue.title, buildIssuePrompt(issue))}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#00d294]/35 bg-[#00d294]/10 hover:bg-[#00d294]/20 text-[10px] font-semibold text-[#00d294] cursor-pointer"
                    >
                      <Wrench className="w-2.5 h-2.5" />
                      <span>رفع با AI</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
