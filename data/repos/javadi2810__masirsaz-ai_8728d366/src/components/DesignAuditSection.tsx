'use client';

import { useMemo, useState } from 'react';
import {
  Blocks,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Compass,
  Loader2,
  Palette,
  RefreshCw,
  Smartphone,
  Sparkles,
  Type,
  Wand2,
} from 'lucide-react';
import type {
  AISettings,
  DesignAuditCategory,
  DesignResponsiveAudit,
  PriorityLevel,
  ProjectData,
} from '@/types';
import { runDesignAuditApi } from '@/lib/api';
import { CopyButton } from '@/components/CopyButton';

interface DesignAuditSectionProps {
  project: ProjectData;
  settings: AISettings;
  onSaveDesignAudit: (audit: DesignResponsiveAudit) => void;
  onToggleIssueDone: (issueId: string) => void;
  onRunInCodeEditor?: (payload: {
    title: string;
    prompt: string;
    designIssueId?: string;
    backendSectionId?: string;
  }) => void;
  onGoToRepo: () => void;
}

const CATEGORY_META: Record<
  DesignAuditCategory,
  { label: string; icon: typeof Palette; tone: string }
> = {
  anti_slop: {
    label: 'ضد کلیشه AI',
    icon: Wand2,
    tone: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
  },
  responsive: {
    label: 'رسپانسیو و موبایل',
    icon: Smartphone,
    tone: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25',
  },
  typography_color: {
    label: 'تایپوگرافی و رنگ',
    icon: Type,
    tone: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25',
  },
  motion: {
    label: 'انیمیشن و ظرافت',
    icon: Sparkles,
    tone: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/25',
  },
  discoverability: {
    label: 'کشف‌پذیری ابزارها',
    icon: Compass,
    tone: 'bg-emerald-500/10 text-emerald-700 dark:text-[#00d294] border-emerald-500/25',
  },
};

const SEVERITY_META: Record<PriorityLevel, { label: string; className: string }> = {
  critical: { label: 'بحرانی', className: 'text-red-600 dark:text-red-400' },
  high: { label: 'بالا', className: 'text-emerald-700 dark:text-[#00d294]' },
  medium: { label: 'متوسط', className: 'text-amber-700 dark:text-amber-300' },
  low: { label: 'کم', className: 'text-slate-500 dark:text-slate-400' },
};

export function DesignAuditSection({
  project,
  settings,
  onSaveDesignAudit,
  onToggleIssueDone,
  onRunInCodeEditor,
  onGoToRepo,
}: DesignAuditSectionProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DesignAuditCategory>('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    const first = project.review?.designAudit?.issues?.[0]?.id;
    return first ? { [first]: true } : {};
  });

  const audit = project.review?.designAudit || null;
  const enabledSkills = (project.editorSkills || []).filter((s) => s.enabled);

  const handleRun = async () => {
    if (!project.repoId) {
      onGoToRepo();
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await runDesignAuditApi({
        settings,
        projectName: project.name,
        mainGoal: project.mainGoal || '',
        ideas: project.ideas || '',
        editorSkills: project.editorSkills || [],
        repoId: project.repoId,
      });
      onSaveDesignAudit(res.audit);
      if (res.audit.issues?.[0]?.id) {
        setExpandedIds({ [res.audit.issues[0].id]: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تحلیل استایل و رسپانسیو.');
    } finally {
      setLoading(false);
    }
  };

  const filteredIssues = useMemo(() => {
    const list = audit?.issues || [];
    return list
      .filter((i) => (categoryFilter === 'all' ? true : i.category === categoryFilter))
      .sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done)));
  }, [audit, categoryFilter]);

  const countsByCategory = useMemo(() => {
    const list = audit?.issues || [];
    return {
      all: list.length,
      anti_slop: list.filter((i) => i.category === 'anti_slop').length,
      responsive: list.filter((i) => i.category === 'responsive').length,
      typography_color: list.filter((i) => i.category === 'typography_color').length,
      motion: list.filter((i) => i.category === 'motion').length,
      discoverability: list.filter((i) => i.category === 'discoverability').length,
    };
  }, [audit]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (!project.repoId) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/[0.1] py-10 px-5 text-center space-y-3">
        <Palette className="w-8 h-8 text-slate-400 mx-auto" />
        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
          برای بررسی واقعی ظاهر، استایل‌دهی و رسپانسیو سایت، ابتدا ریپازیتوری را کلون کن.
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-6">
          پس از کلون، کد CSS/Tailwind و کامپوننت‌ها با اسکیل‌های فعال بررسی می‌شوند تا حس لوکس، انیمیشن‌ها و رسپانسیو موبایل بدون شلوغی و بدون حذف قابلیت‌ها ارزیابی شوند.
        </p>
        <button
          type="button"
          onClick={onGoToRepo}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-white dark:text-[#09090b] text-xs font-semibold cursor-pointer"
        >
          <span>رفتن به تب ریپازیتوری</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <section className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] p-4 sm:p-5 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0" />
              <h2 className="text-[14px] sm:text-base font-bold text-slate-900 dark:text-slate-100">
                نقد استایل، ظاهر لوکس و رسپانسیو واقعی
              </h2>
            </div>
            <p className="text-[12px] sm:text-xs text-slate-600 dark:text-slate-400 leading-6">
              ظاهر سایت را از نظر ضد کلیشه هوش مصنوعی، تایپوگرافی و کنتراست، رسپانسیو موبایل/تبلت (بدون حذف قابلیت و بدون شلوغی)، انیمیشن‌های لوکس و کشف‌پذیری ابزارها بررسی می‌کند.
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleRun()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-xs font-semibold text-white dark:text-[#09090b] cursor-pointer whitespace-nowrap shrink-0"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : audit ? (
              <RefreshCw className="w-3.5 h-3.5" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {loading
                ? 'در حال بررسی استایل و رسپانسیو...'
                : audit
                ? 'بررسی مجدد ظاهر و رسپانسیو'
                : 'شروع ممیزی استایل و رسپانسیو'}
            </span>
          </button>
        </div>

        {enabledSkills.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
            <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 ml-1">
              <Blocks className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>اسکیل‌های متصل در این ممیزی:</span>
            </span>
            {enabledSkills.slice(0, 6).map((sk) => (
              <span
                key={sk.id}
                className="px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/25 text-sky-700 dark:text-sky-300"
              >
                {sk.name}
              </span>
            ))}
          </div>
        )}
      </section>

      {error && (
        <div className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-50/60 dark:bg-[#00d294]/[0.06] px-4 py-3 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>در حال خواندن فایل‌های UI، استایل، Tailwind و بررسی رفتار موبایل و انیمیشن‌ها...</span>
        </div>
      )}

      {audit ? (
        <>
          {/* Score strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              { label: 'امتیاز کل ظاهر', score: audit.overallScore },
              { label: 'لوکس و غیرکلیشه‌ای', score: audit.visualScore },
              { label: 'رسپانسیو و موبایل', score: audit.responsiveScore },
              { label: 'انیمیشن و ظرافت', score: audit.motionScore },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] px-3.5 py-3 space-y-1"
              >
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.label}</div>
                <div className="flex items-baseline gap-1">
                  <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
                    {item.score}
                  </span>
                  <span className="text-xs text-slate-400 tabular-nums">/ ۵</span>
                </div>
              </div>
            ))}
          </div>

          {/* Summary & strengths */}
          <section className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] p-4 sm:p-5 space-y-3">
            <p className="text-sm text-slate-700 dark:text-slate-200 leading-7">{audit.summary}</p>
            {audit.strengths.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-200/80 dark:border-white/[0.08]">
                <h3 className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  چیزهایی که الان در طراحی و استایل خوب کار می‌کنه:
                </h3>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 leading-6">
                  {audit.strengths.map((s, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-1" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Filter bar */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `همه (${countsByCategory.all})` },
                { id: 'anti_slop', label: `ضد کلیشه AI (${countsByCategory.anti_slop})` },
                { id: 'responsive', label: `رسپانسیو (${countsByCategory.responsive})` },
                { id: 'typography_color', label: `رنگ و فونت (${countsByCategory.typography_color})` },
                { id: 'motion', label: `انیمیشن (${countsByCategory.motion})` },
                { id: 'discoverability', label: `کشف‌پذیری (${countsByCategory.discoverability})` },
              ] as const
            )
              .filter((t) => t.id === 'all' || countsByCategory[t.id] > 0)
              .map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors border tabular-nums ${
                    categoryFilter === tab.id
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-transparent'
                      : 'bg-white dark:bg-[#18181b] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:border-emerald-500/50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
          </div>

          {/* Issues list */}
          <div className="space-y-3">
            {filteredIssues.map((issue) => {
              const cat = CATEGORY_META[issue.category] || CATEGORY_META.anti_slop;
              const CatIcon = cat.icon;
              const sev = SEVERITY_META[issue.severity] || SEVERITY_META.medium;
              const isExpanded = Boolean(expandedIds[issue.id]);

              return (
                <article
                  key={issue.id}
                  className={`rounded-xl border transition-colors ${
                    issue.done
                      ? 'border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/10'
                      : 'border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b]'
                  }`}
                >
                  <div className="flex items-start gap-3 p-4">
                    <button
                      type="button"
                      onClick={() => onToggleIssueDone(issue.id)}
                      aria-label={issue.done ? 'بازگشایی مورد' : 'علامت زدن به عنوان انجام‌شده'}
                      className={`mt-0.5 w-6 h-6 rounded-md flex items-center justify-center border transition-colors cursor-pointer shrink-0 ${
                        issue.done
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 hover:border-[#00d294] text-transparent'
                      }`}
                    >
                      <Check className="w-4 h-4" />
                    </button>

                    <div
                      className="flex-1 min-w-0 cursor-pointer space-y-1.5"
                      onClick={() => toggleExpand(issue.id)}
                    >
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-medium ${cat.tone}`}
                        >
                          <CatIcon className="w-3 h-3" />
                          {cat.label}
                        </span>
                        <span className={`font-semibold ${sev.className}`}>
                          اولویت {sev.label}
                        </span>
                      </div>
                      <h4
                        className={`text-sm font-semibold leading-6 ${
                          issue.done
                            ? 'line-through text-slate-500 dark:text-slate-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {issue.title}
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-6">
                        {issue.whyProblem}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleExpand(issue.id)}
                      aria-label={isExpanded ? 'بستن جزئیات' : 'باز کردن جزئیات'}
                      className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer shrink-0"
                    >
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="px-4 pb-4 pt-3 border-t border-slate-200/80 dark:border-white/[0.08] space-y-3">
                      <div className="space-y-1">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          راه‌حل پیشنهادی
                        </span>
                        <p className="text-xs text-slate-700 dark:text-slate-300 leading-6">
                          {issue.fixSummary}
                        </p>
                      </div>

                      {issue.targetFiles.length > 0 && (
                        <div dir="ltr" className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          Files: {issue.targetFiles.join(' · ')}
                        </div>
                      )}

                      {issue.prompt && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                              پرامپت آماده اصلاح طراحی و رسپانسیو
                            </span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {onRunInCodeEditor && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onRunInCodeEditor({
                                      title: issue.title,
                                      prompt: issue.prompt,
                                      designIssueId: issue.id,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/10 dark:bg-[#00d294]/15 border border-emerald-500/35 text-[11px] font-semibold text-emerald-700 dark:text-[#00d294] hover:bg-emerald-600/20 cursor-pointer"
                                >
                                  <Code2 className="w-3.5 h-3.5" />
                                  <span>اجرا در کد ادیتور</span>
                                </button>
                              )}
                              <CopyButton text={issue.prompt} label="کپی پرامپت" variant="primary" />
                            </div>
                          </div>
                          <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-100 text-xs leading-6 overflow-x-auto whitespace-pre-wrap font-sans border border-slate-800">
                            {issue.prompt}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      ) : (
        <div className="rounded-xl border border-dashed border-emerald-500/40 bg-emerald-50/40 dark:bg-[#00d294]/[0.04] py-9 px-5 text-center space-y-2.5">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            هنوز ممیزی استایل، ظاهر لوکس و رسپانسیو روی این پروژه اجرا نشده است.
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-6 max-w-xl mx-auto">
            با زدن دکمه بالا، هوش مصنوعی تمام کامپوننت‌ها و استایل‌های پروژه را بررسی می‌کند تا نشانه‌های طراحی کلیشه‌ای، ایرادات رسپانسیو موبایل، فونت و رنگ، انیمیشن و شلوغی را پیدا کند و پرامپت اصلاحی آماده بدهد.
          </p>
        </div>
      )}
    </div>
  );
}
