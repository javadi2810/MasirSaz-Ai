'use client';

import { useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  DownloadCloud,
  ExternalLink,
  FolderGit2,
  Loader2,
  Upload,
} from 'lucide-react';
import type { AISettings, RepoSummary } from '@/types';
import { cloneRepoApi, downloadRepoZipApi } from '@/lib/api';
import { normalizeGitHubRepoUrl, parseGitHubRepoUrl } from '@/lib/githubUrl';

interface ScratchToGitHubCardProps {
  repoId: string;
  projectName: string;
  settings: AISettings;
  darkSurface?: boolean;
  onConnected: (repo: RepoSummary, url: string) => void;
  onOpenSettings?: () => void;
}

export function ScratchToGitHubCard({
  repoId,
  projectName,
  settings,
  darkSurface = false,
  onConnected,
  onOpenSettings,
}: ScratchToGitHubCardProps) {
  const [repoUrl, setRepoUrl] = useState('');
  const [cloning, setCloning] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleCloneAndAttach = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeGitHubRepoUrl(repoUrl);
    if (!cleaned || cloning) return;
    if (!parseGitHubRepoUrl(cleaned)) {
      setError('لطفاً لینک معتبر مخزن گیت‌هاب مثل https://github.com/owner/repo وارد کنید.');
      return;
    }

    setError('');
    setNotice('');
    setCloning(true);
    try {
      const res = await cloneRepoApi(cleaned, settings);
      setNotice('مخزن گیت‌هاب با موفقیت کلون شد و به همین پروژه متصل گردید.');
      onConnected(res.repo, res.repo.url);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'خطا در کلون کردن ریپازیتوری. مطمئن شوید فایل‌ها Commit شده‌اند و لینک صحیح است.'
      );
    } finally {
      setCloning(false);
    }
  };

  const containerCls = darkSurface
    ? 'rounded-2xl border border-[#00d294]/30 bg-[#18181b] text-zinc-100 p-4 sm:p-5 space-y-4'
    : 'rounded-[20px] border border-emerald-500/35 dark:border-[#00d294]/35 bg-white dark:bg-[#18181b] text-slate-900 dark:text-zinc-100 p-4 sm:p-5 space-y-4';

  const stepBoxCls = darkSurface
    ? 'rounded-xl border border-white/[0.08] bg-[#09090b] p-3.5 space-y-2.5'
    : 'rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-[#09090b] p-3.5 space-y-2.5';

  const mutedCls = darkSurface ? 'text-zinc-400' : 'text-slate-600 dark:text-zinc-400';

  return (
    <section className={containerCls}>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <FolderGit2 className="w-4.5 h-4.5 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <h2 className="text-sm sm:text-base font-bold leading-snug">
              انتقال پروژه محلی «{projectName}» به گیت‌هاب و ادامه توسعه
            </h2>
          </div>
          <p className={`text-xs leading-6 ${mutedCls}`}>
            در ۳ مرحله فایل‌هایی را که از صفر ساخته‌اید روی گیت‌هاب آپلود کنید و دوباره کلون بگیرید؛ همه هدف‌ها، ایده‌ها، نقشه راه و نقدهای همین پروژه دست‌نخورده حفظ می‌شوند.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* Step 1: Download ZIP */}
        <div className={stepBoxCls}>
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
              1
            </span>
            <h3 className="text-xs font-bold">دانلود پروژه به‌صورت ZIP</h3>
          </div>
          <p className={`text-[11.5px] leading-5 ${mutedCls}`}>
            خروجی بدون پوشه اضافه ساخته می‌شود تا بعد از استخراج، همه فایل‌ها مستقیم آماده آپلود در ریشه مخزن باشند.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                setError('');
                void downloadRepoZipApi(repoId, { flat: true })
                  .then(() => setDownloaded(true))
                  .catch((err) => {
                    setError(err instanceof Error ? err.message : 'خطا در دانلود فایل ZIP.');
                  });
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-white dark:text-[#09090b] text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              {downloaded ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>دانلود ZIP آماده آپلود</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setError('');
                void downloadRepoZipApi(repoId, { flat: false }).catch((err) => {
                  setError(err instanceof Error ? err.message : 'خطا در دانلود فایل ZIP.');
                });
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                darkSurface
                  ? 'border-white/[0.12] text-zinc-300 hover:bg-white/[0.06]'
                  : 'border-slate-200 dark:border-white/[0.12] text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
              }`}
              title="دانلود فایل‌ها داخل یک پوشه به نام پروژه"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>با پوشه پروژه</span>
            </button>
          </div>
        </div>

        {/* Step 2: Upload to GitHub */}
        <div className={stepBoxCls}>
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
              2
            </span>
            <h3 className="text-xs font-bold">آپلود در ریپازیتوری گیت‌هاب</h3>
          </div>
          <p className={`text-[11.5px] leading-5 ${mutedCls}`}>
            یک ریپازیتوری جدید در گیت‌هاب بسازید، از منوی{' '}
            <strong dir="ltr" className="font-mono font-semibold text-current">
              Add file → Upload files
            </strong>{' '}
            فایل‌های استخراج‌شده را آپلود و{' '}
            <strong className="font-semibold text-current">Commit</strong> کنید.
          </p>
          <a
            href="https://github.com/new"
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold whitespace-nowrap ${
              darkSurface
                ? 'border-white/[0.14] bg-white/[0.04] text-zinc-100 hover:border-[#00d294]/50'
                : 'border-slate-300 dark:border-white/[0.14] bg-white dark:bg-white/[0.04] text-slate-800 dark:text-zinc-100 hover:border-emerald-500 dark:hover:border-[#00d294]/50'
            }`}
          >
            <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294]" />
            <span>ساخت ریپازیتوری جدید در GitHub</span>
            <ExternalLink className="w-3 h-3 opacity-70" />
          </a>
        </div>

        {/* Step 3: Clone & Continue */}
        <form onSubmit={handleCloneAndAttach} className={stepBoxCls}>
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
              3
            </span>
            <h3 className="text-xs font-bold">کلون و ادامه توسعه</h3>
          </div>
          <input
            dir="ltr"
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            onBlur={(e) => {
              const normalized = normalizeGitHubRepoUrl(e.target.value);
              if (normalized !== e.target.value) setRepoUrl(normalized);
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text');
              const parsed = parseGitHubRepoUrl(pasted);
              if (parsed && parsed.url !== pasted) {
                e.preventDefault();
                setRepoUrl(parsed.url);
              }
            }}
            placeholder="https://github.com/owner/repo"
            className={`w-full rounded-lg border px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#00d294] ${
              darkSurface
                ? 'border-white/[0.12] bg-[#18181b] text-zinc-100 placeholder:text-zinc-500'
                : 'border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#18181b] text-slate-900 dark:text-zinc-100 placeholder:text-slate-400'
            }`}
          />
          <button
            type="submit"
            disabled={cloning || !repoUrl.trim()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-white dark:text-[#09090b] text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            {cloning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <DownloadCloud className="w-3.5 h-3.5" />
            )}
            <span>کلون و انتقال همین پروژه به گیت‌هاب</span>
          </button>
        </form>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/20 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2 leading-5">
          <span>{error}</span>
          {onOpenSettings && (error.includes('توکن') || error.includes('خصوصی')) && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="px-2.5 py-1 rounded border border-rose-400/50 text-[11px] font-medium cursor-pointer"
            >
              تنظیمات توکن گیت‌هاب
            </button>
          )}
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-[#00d294] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
    </section>
  );
}
