'use client';

import { useEffect, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode2,
  GitCommitHorizontal,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import {
  downloadCommitArchiveApi,
  downloadCommitFileApi,
  downloadRepoZipApi,
  fetchRepoCommitsWithFilesApi,
  type CommitWithFilesItem,
} from '@/lib/api';
import type { AISettings } from '@/types';

interface RecentCommitsDownloadCardProps {
  repoId: string;
  lastSyncedAt?: string;
  settings?: AISettings;
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  modified: { label: 'M', cls: 'bg-zinc-200 dark:bg-white/[0.12] text-zinc-800 dark:text-zinc-200' },
  added: { label: 'A', cls: 'bg-emerald-500/20 text-emerald-300' },
  renamed: { label: 'R', cls: 'bg-sky-500/20 text-sky-300' },
  deleted: { label: 'D', cls: 'bg-rose-500/20 text-rose-300' },
};

export function RecentCommitsDownloadCard({
  repoId,
  lastSyncedAt,
  settings,
}: RecentCommitsDownloadCardProps) {
  const [commits, setCommits] = useState<CommitWithFilesItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expandedHash, setExpandedHash] = useState<string>('');
  const [downloadingKey, setDownloadingKey] = useState<string>('');

  const loadCommits = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchRepoCommitsWithFilesApi(repoId, 3);
      setCommits(res.commits || []);
      if (res.commits && res.commits.length > 0 && !expandedHash) {
        // Default expand the previous commit (index 1) if present so 2 prior commits are immediately obvious
        setExpandedHash(res.commits[1]?.fullHash || res.commits[0].fullHash);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت تاریخچه کامیت‌ها.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setExpandedHash('');
    void loadCommits();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repoId, lastSyncedAt]);

  const handleDownloadWorkingTree = async () => {
    if (downloadingKey) return;
    setDownloadingKey('current');
    setError('');
    try {
      await downloadRepoZipApi(repoId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ساخت و دانلود فایل ZIP پروژه.');
    } finally {
      setDownloadingKey('');
    }
  };

  const handleDownloadCommitFullZip = async (hash: string) => {
    if (downloadingKey) return;
    setDownloadingKey(`commit:${hash}`);
    setError('');
    try {
      await downloadCommitArchiveApi(repoId, hash, settings);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'خطا در دانلود نسخه کامل پروژه در این کامیت.'
      );
    } finally {
      setDownloadingKey('');
    }
  };

  const handleDownloadCommitFile = async (hash: string, filePath: string) => {
    const key = `file:${hash}:${filePath}`;
    if (downloadingKey) return;
    setDownloadingKey(key);
    setError('');
    try {
      await downloadCommitFileApi(repoId, hash, filePath, settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دانلود این فایل.');
    } finally {
      setDownloadingKey('');
    }
  };

  return (
    <section className="rounded-[20px] border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] p-3.5 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Archive className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <h2 className="text-[13px] sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
              دانلود کامل پروژه (نسخه فعلی ویرایش‌شده و تا ۲ کامیت قبل)
            </h2>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
            دکمه ZIP کنار هر کامیت، کل فایل‌های کامل پروژه را در همان کامیت (نه فقط فایل‌های تغییریافته) دانلود می‌کند.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={downloadingKey !== ''}
            onClick={() => void handleDownloadWorkingTree()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 disabled:opacity-60 text-white dark:text-[#09090b] text-[11px] font-bold whitespace-nowrap cursor-pointer"
          >
            {downloadingKey === 'current' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>دانلود کامل نسخه فعلی / ویرایش‌شده (ZIP)</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadCommits()}
            title="به‌روزرسانی لیست کامیت‌ها"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] text-slate-500 hover:text-emerald-600 dark:hover:text-[#00d294] cursor-pointer"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-950/20 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && commits.length === 0 ? (
        <div className="flex items-center gap-2 py-4 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-[#00d294]" />
          <span>در حال بارگذاری ۳ کامیت اخیر...</span>
        </div>
      ) : commits.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
          تاریخچه کامیتی برای دانلود یافت نشد.
        </p>
      ) : (
        <div className="space-y-2">
          {commits.map((commit, idx) => {
            const isOpen = expandedHash === commit.fullHash;
            const isDownloadingCommit = downloadingKey === `commit:${commit.fullHash}`;
            const roleLabel =
              idx === 0 ? 'آخرین کامیت (HEAD)' : idx === 1 ? 'کامیت قبلی (۱ قبل)' : '۲ کامیت قبل';
            return (
              <div
                key={commit.fullHash}
                className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-[#09090b]/60 overflow-hidden"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => setExpandedHash(isOpen ? '' : commit.fullHash)}
                    className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0 flex-1 text-right cursor-pointer"
                  >
                    <GitCommitHorizontal
                      className={`w-4 h-4 shrink-0 ${
                        idx === 0 ? 'text-emerald-600 dark:text-[#00d294]' : 'text-zinc-400'
                      }`}
                    />
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-white dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-zinc-200 shrink-0">
                      {roleLabel}
                    </span>
                    <code dir="ltr" className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-[#00d294] shrink-0">
                      {commit.hash}
                    </code>
                    <span className="text-[11px] text-slate-700 dark:text-zinc-300 truncate min-w-0 max-w-full">
                      {commit.message}
                    </span>
                    <span className="hidden sm:inline text-[10px] font-mono text-slate-400 shrink-0">
                      {commit.date}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0 mr-auto" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0 mr-auto" />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={downloadingKey !== ''}
                    onClick={() => void handleDownloadCommitFullZip(commit.fullHash)}
                    className="inline-flex items-center justify-center gap-1 w-full sm:w-auto px-2.5 py-1.5 sm:py-1 rounded-lg border border-slate-200 dark:border-white/[0.1] hover:border-emerald-500/50 dark:hover:border-[#00d294]/50 disabled:opacity-60 bg-white dark:bg-[#18181b] text-[10.5px] font-medium text-slate-700 dark:text-zinc-200 shrink-0 cursor-pointer"
                  >
                    {isDownloadingCommit ? (
                      <Loader2 className="w-3 h-3 animate-spin text-emerald-600 dark:text-[#00d294]" />
                    ) : (
                      <Download className="w-3 h-3 text-emerald-600 dark:text-[#00d294]" />
                    )}
                    <span>دانلود کل پروژه این کامیت (ZIP)</span>
                  </button>
                </div>

                {isOpen && (
                  <div className="border-t border-slate-200/70 dark:border-white/[0.06] px-3 py-2.5 space-y-1.5">
                    {commit.files.length === 0 ? (
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                        فهرست فایل‌های تغییریافته این کامیت در دسترس نیست، اما از دکمه «دانلود کل پروژه این کامیت (ZIP)» می‌توانید کل فایل‌های کامل پروژه را دانلود کنید.
                      </p>
                    ) : (
                      <div className="max-h-52 overflow-y-auto space-y-1">
                        {commit.files.map((file) => {
                          const badge = STATUS_BADGE[file.status] || STATUS_BADGE.modified;
                          const isDeleted = file.status === 'deleted';
                          const isDownloadingFile =
                            downloadingKey === `file:${commit.fullHash}:${file.path}`;
                          return (
                            <div
                              key={`${commit.fullHash}:${file.path}`}
                              className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-white dark:bg-[#18181b] border border-slate-200/60 dark:border-white/[0.06]"
                              dir="ltr"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`px-1 py-px rounded text-[9.5px] font-mono font-bold shrink-0 ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                                <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="font-mono text-[11px] text-slate-800 dark:text-zinc-200 truncate">
                                  {file.path}
                                </span>
                              </div>
                              {isDeleted ? (
                                <span dir="rtl" className="text-[10px] text-rose-400 shrink-0">
                                  حذف‌شده در این کامیت
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={downloadingKey !== ''}
                                  onClick={() =>
                                    void handleDownloadCommitFile(commit.fullHash, file.path)
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-60 text-emerald-700 dark:text-[#00d294] text-[10px] font-sans font-semibold shrink-0 cursor-pointer"
                                >
                                  {isDownloadingFile ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Download className="w-3 h-3" />
                                  )}
                                  <span>دانلود فایل</span>
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
