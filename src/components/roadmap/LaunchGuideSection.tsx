'use client';

import { useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Film,
  Globe,
  GitBranch,
  KeyRound,
  Loader2,
  Rocket,
  RefreshCw,
  Server,
  Terminal,
  AlertCircle,
} from 'lucide-react';
import type {
  AISettings,
  LaunchGuideSectionId,
  ProjectData,
  ProjectLaunchGuide,
} from '@/types';
import { generateLaunchGuideApi } from '@/lib/api';

interface LaunchGuideSectionProps {
  project: ProjectData;
  settings: AISettings;
  doneCount: number;
  totalCount: number;
  percent: number;
  onSaveLaunchGuide: (guide: ProjectLaunchGuide) => void;
}

const TAB_META: Record<
  LaunchGuideSectionId,
  { label: string; icon: typeof Terminal }
> = {
  localRun: { label: 'اجرا روی کامپیوتر', icon: Terminal },
  github: { label: 'اتصال به گیت‌هاب', icon: GitBranch },
  deploy: { label: 'دپلوی (Vercel و...)', icon: Rocket },
  goLive: { label: 'جهانی‌سازی و دامنه', icon: Globe },
  backend: { label: 'اتصال به بک‌اند', icon: Database },
  media: { label: 'ذخیره عکس و فیلم', icon: Film },
};

function CommandBlock({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked in restricted iframe
    }
  };

  return (
    <div
      dir="ltr"
      className="mt-2 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-950 text-zinc-100 px-3 py-2 flex items-center justify-between gap-2 font-mono text-[11px] sm:text-xs"
    >
      <code className="overflow-x-auto whitespace-nowrap">{command}</code>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label="کپی دستور"
        className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 text-zinc-200 text-[10.5px] cursor-pointer"
      >
        {copied ? <Check className="w-3 h-3 text-[#00d294]" /> : <Copy className="w-3 h-3" />}
        <span>{copied ? 'کپی شد' : 'کپی'}</span>
      </button>
    </div>
  );
}

export function LaunchGuideSection({
  project,
  settings,
  doneCount,
  totalCount,
  percent,
  onSaveLaunchGuide,
}: LaunchGuideSectionProps) {
  const guide = project.launchGuide;
  const [activeTab, setActiveTab] = useState<LaunchGuideSectionId>('localRun');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleGenerate = async () => {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await generateLaunchGuideApi({
        settings,
        projectName: project.name,
        repoId: project.repoId,
        repoUrl: project.repoUrl,
        mainGoal: project.mainGoal,
        targetStack: project.roadmap?.targetStack || [],
        codeReadyPercent: percent,
        doneStagesCount: doneCount,
        totalStagesCount: totalCount,
        backendAnalysis: project.review?.backendAnalysis || null,
      });
      onSaveLaunchGuide(res.launchGuide);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'ساخت راهنمای اجرا و انتشار با خطا مواجه شد.'
      );
    } finally {
      setLoading(false);
    }
  };

  const activeSection =
    guide?.sections.find((s) => s.id === activeTab) || guide?.sections[0] || null;
  const allCodeDone = totalCount > 0 && percent === 100;

  return (
    <section
      id="roadmap-launch-guide"
      className={`rounded-[20px] border p-4 sm:p-6 space-y-4 ${
        allCodeDone
          ? 'border-emerald-500/40 bg-emerald-50/40 dark:bg-[#00d294]/[0.05]'
          : 'border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b]'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Rocket className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <h2 className="text-sm sm:text-base font-bold text-zinc-950 dark:text-[#f4f4f5]">
              راهنمای نهایی: اجرا، گیت‌هاب، دپلوی، بک‌اند و ذخیره عکس و فیلم
            </h2>
            {guide && (
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-[#00d294] text-[11px] font-semibold">
                {guide.readyLabel}
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-500 dark:text-[#a1a1aa] leading-6">
            {allCodeDone
              ? 'تبریک! همه مراحل کدنویسی تمام شده؛ دکمه زیر کل کدهای پروژه را بررسی می‌کند و راهنمای قدم‌به‌قدم را می‌سازد.'
              : totalCount > 0
              ? `پیشرفت فعلی نقشه راه: ${doneCount}/${totalCount} (${percent}%). هر زمان کدهایت آماده شد (یا همین الان برای دیدن وضعیت فعلی)، راهنما را بساز.`
              : 'با زدن دکمه زیر، کل کدهای فعلی پروژه بررسی می‌شود و مراحل اجرا، اتصال به گیت‌هاب، دپلوی، دامنه، بک‌اند و ذخیره عکس و فیلم دقیقاً برای همین پروژه تولید می‌شود.'}
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleGenerate()}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-xs font-semibold text-white dark:text-[#09090b] cursor-pointer whitespace-nowrap shrink-0"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : guide ? (
            <RefreshCw className="w-3.5 h-3.5" />
          ) : (
            <Server className="w-3.5 h-3.5" />
          )}
          <span>
            {loading
              ? 'در حال بررسی کدها...'
              : guide
              ? 'بررسی دوباره کد و آپدیت راهنما'
              : 'بررسی کد و ساخت راهنمای انتشار'}
          </span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {guide && (
        <div className="space-y-4">
          {/* Summary & detected stack */}
          <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#09090b]/60 p-3.5 space-y-2.5">
            <p className="text-xs text-zinc-700 dark:text-zinc-200 leading-6">
              {guide.summary}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {guide.stack.map((tech) => (
                <span
                  key={tech}
                  dir="ltr"
                  className="px-2 py-0.5 rounded-md bg-white dark:bg-white/[0.06] border border-zinc-200 dark:border-white/[0.08] font-mono text-zinc-700 dark:text-zinc-200"
                >
                  {tech}
                </span>
              ))}
              <span
                className={`px-2 py-0.5 rounded-md font-medium ${
                  guide.hasBackend
                    ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                    : 'bg-zinc-200/70 dark:bg-white/[0.08] text-zinc-700 dark:text-zinc-300'
                }`}
              >
                {guide.hasBackend ? 'دارای بک‌اند / API' : 'کلاینت‌ساید (بدون بک‌اند اجباری)'}
              </span>
            </div>
          </div>

          {/* Detected Env Vars */}
          {guide.envVars.length > 0 && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-50/50 dark:bg-amber-500/[0.05] p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>متغیرهای محیطی شناسایی‌شده در کد ({guide.envVars.length})</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {guide.envVars.map((ev) => (
                  <div
                    key={ev.name}
                    className="rounded-lg border border-amber-500/20 bg-white/80 dark:bg-[#121215] px-3 py-2 space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <code dir="ltr" className="text-[11px] font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                        {ev.name}
                      </code>
                      <span className="text-[10px] text-amber-700 dark:text-amber-300">
                        {ev.required ? 'ضروری' : 'اختیاری'}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-5">
                      {ev.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 6 Section Tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 dark:border-white/[0.08] pb-2">
            {guide.sections.map((sec) => {
              const meta = TAB_META[sec.id] || TAB_META.localRun;
              const Icon = meta.icon;
              const isActive = activeSection?.id === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveTab(sec.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] font-semibold'
                      : 'bg-zinc-100 dark:bg-white/[0.04] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-white/[0.08]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{meta.label}</span>
                </button>
              );
            })}
          </div>

          {/* Active Section Steps */}
          {activeSection && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-[#f4f4f5]">
                    {activeSection.title}
                  </h3>
                  {activeSection.summary && (
                    <p className="text-xs text-zinc-500 dark:text-[#a1a1aa] leading-6">
                      {activeSection.summary}
                    </p>
                  )}
                </div>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                    activeSection.needed
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-[#00d294]'
                      : 'bg-zinc-200/70 dark:bg-white/[0.08] text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {activeSection.statusLabel}
                </span>
              </div>

              <ol className="space-y-2.5">
                {activeSection.steps.map((step, idx) => (
                  <li
                    key={`${activeSection.id}-${idx}`}
                    className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#09090b]/70 p-3.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-emerald-600/15 dark:bg-[#00d294]/15 text-emerald-700 dark:text-[#00d294] text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs sm:text-[13px] font-semibold text-zinc-900 dark:text-[#f4f4f5]">
                          {step.title}
                        </div>
                        {step.detail && (
                          <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300 leading-6 whitespace-pre-wrap">
                            {step.detail}
                          </p>
                        )}
                        {step.command && <CommandBlock command={step.command} />}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>

              {activeSection.tips && activeSection.tips.length > 0 && (
                <div className="rounded-xl border border-sky-500/20 bg-sky-50/50 dark:bg-sky-500/[0.05] px-3.5 py-2.5 space-y-1">
                  <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                    نکات مهم و رفع خطاهای رایج:
                  </div>
                  <ul className="space-y-1 text-xs text-zinc-700 dark:text-zinc-300 leading-5">
                    {activeSection.tips.map((tip, i) => (
                      <li key={i}>• {tip}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
