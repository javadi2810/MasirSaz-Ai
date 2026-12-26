'use client';

import { memo } from 'react';
import { CheckCircle2, GitBranch, Loader2, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import type { ProjectData } from '@/types';
import type { RepoSyncMap } from './AppSidebar';

interface ProjectsSwitcherModalProps {
  open: boolean;
  projects: ProjectData[];
  filteredProjects: ProjectData[];
  activeProjectId: string;
  repoSyncStatuses: RepoSyncMap;
  pullingProjectIds: Record<string, boolean>;
  pullingAllRepos: boolean;
  autoPullEnabled: boolean;
  searchQuery: string;
  openSidebarMenuId: string | null;
  onSearchChange: (q: string) => void;
  onClose: () => void;
  onPullAll: () => void;
  onOpenNewProject: () => void;
  onToggleAutoPull: () => void;
  onSelectProject: (project: ProjectData) => void;
  onPullProject: (project: ProjectData) => void;
  onDeleteProject: (id: string) => void;
  onCloseSidebarMenu: () => void;
}

export const ProjectsSwitcherModal = memo(function ProjectsSwitcherModal({
  open,
  projects,
  filteredProjects,
  activeProjectId,
  repoSyncStatuses,
  pullingProjectIds,
  pullingAllRepos,
  autoPullEnabled,
  searchQuery,
  openSidebarMenuId,
  onSearchChange,
  onClose,
  onPullAll,
  onOpenNewProject,
  onToggleAutoPull,
  onSelectProject,
  onPullProject,
  onDeleteProject,
  onCloseSidebarMenu,
}: ProjectsSwitcherModalProps) {
  const menuProject = openSidebarMenuId
    ? projects.find((item) => item.id === openSidebarMenuId) || null
    : null;

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
            onClick={onClose}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="انتخاب پروژه و ریپازیتوری"
            className="relative z-10 w-full sm:max-w-md max-h-[82dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#18181b] shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom,0px)]"
          >
            <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-zinc-200 dark:border-white/[0.08] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm font-bold text-zinc-900 dark:text-[#f4f4f5] truncate">
                  پروژه‌های من
                </h2>
                <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-[#a1a1aa] bg-zinc-100 dark:bg-white/[0.06] px-1.5 py-0.5 rounded-md">
                  {projects.length}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {projects.filter((p) => Boolean(p.repoId || p.repoUrl)).length > 1 && (
                  <button
                    type="button"
                    disabled={pullingAllRepos}
                    onClick={onPullAll}
                    title="دریافت آخرین تغییرات (Pull) برای همه پروژه‌های متصل"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-white/[0.03] hover:border-[#00d294]/40 hover:text-emerald-600 dark:hover:text-[#00d294] text-[11px] font-medium text-zinc-600 dark:text-[#a1a1aa] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {pullingAllRepos && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>Pull همه</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenNewProject}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 dark:bg-[#00d294] text-white dark:text-zinc-950 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>جدید</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="بستن"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="px-4 py-3 border-b border-zinc-100 dark:border-white/[0.06] space-y-2.5 shrink-0">
              {projects.some((p) => Boolean(p.repoId || p.repoUrl)) && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.08]">
                  <div className="min-w-0">
                    <span className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-200">
                      Pull خودکار گیت‌هاب
                    </span>
                    <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
                      حین باز بودن کد ادیتور یا وجود تغییر محلی متوقف می‌شود
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoPullEnabled}
                    onClick={onToggleAutoPull}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[10.5px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      autoPullEnabled
                        ? 'bg-[#10b981]/10 text-emerald-700 dark:text-[#10b981] border-[#10b981]/30'
                        : 'bg-zinc-100 dark:bg-white/5 text-zinc-500 dark:text-[#a1a1aa] border-zinc-200 dark:border-white/[0.08]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        autoPullEnabled ? 'bg-[#10b981]' : 'bg-zinc-500'
                      }`}
                    />
                    <span>{autoPullEnabled ? 'فعال' : 'خاموش'}</span>
                  </button>
                </div>
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="جست‌وجو بین پروژه‌ها و ریپازیتوری‌ها..."
                  className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#09090b] pr-9 pl-3 py-2 text-base text-zinc-900 dark:text-[#f4f4f5] placeholder:text-zinc-400 focus:outline-none focus:border-[#00d294]"
                />
              </div>
            </div>

            <div
              data-sidebar-projects-list="true"
              className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1.5"
            >
              {filteredProjects.length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-500 dark:text-[#a1a1aa]">
                  پروژه‌ای با این نام پیدا نشد.
                </div>
              ) : (
                filteredProjects.map((p) => {
                  const isActive = p.id === activeProjectId;
                  const syncInfo = p.repoId ? repoSyncStatuses[p.repoId] : undefined;
                  const isPullingThis = Boolean(pullingProjectIds[p.id]);
                  const hasGitSource = Boolean(p.repoId || p.repoUrl);
                  const repoLabel = p.repoMeta ? `${p.repoMeta.owner}/${p.repoMeta.repo}` : '';
                  const localModifiedCount = syncInfo?.status?.localModifiedCount ?? 0;
                  const hasRemoteUpdates = Boolean(syncInfo?.status?.hasUpdates);
                  const hasLocalEdits = localModifiedCount > 0;
                  const isError = syncInfo?.state === 'error';
                  const isOutOfSync =
                    syncInfo?.state === 'needs_pull' || hasRemoteUpdates || hasLocalEdits || isError;
                  const isVerifiedSynced =
                    syncInfo?.state === 'synced' && !hasRemoteUpdates && !hasLocalEdits;
                  const statusText = hasLocalEdits
                    ? `${localModifiedCount} تغییر محلی`
                    : hasRemoteUpdates || syncInfo?.state === 'needs_pull'
                    ? 'نیاز به Pull'
                    : isError
                    ? 'نیاز به بررسی'
                    : isVerifiedSynced
                    ? 'همگام'
                    : '';
                  return (
                    <div
                      key={p.id}
                      data-active-project={isActive ? 'true' : undefined}
                      className={`relative flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs transition-colors border ${
                        isActive
                          ? isOutOfSync
                            ? 'bg-amber-500/[0.08] dark:bg-amber-500/[0.08] text-zinc-900 dark:text-[#f4f4f5] border-amber-500/45 font-semibold'
                            : 'bg-emerald-500/[0.08] dark:bg-[#00d294]/[0.07] text-zinc-900 dark:text-[#f4f4f5] border-emerald-500/35 dark:border-[#00d294]/35 font-semibold'
                          : isOutOfSync
                          ? 'text-zinc-800 dark:text-amber-100 border-amber-500/25 bg-amber-500/[0.04] hover:bg-amber-500/[0.08]'
                          : 'text-zinc-700 dark:text-[#a1a1aa] border-transparent hover:bg-zinc-100 dark:hover:bg-white/[0.04] hover:dark:text-[#f4f4f5]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectProject(p)}
                        className="flex-1 min-w-0 flex items-start gap-2.5 text-right cursor-pointer"
                      >
                        <span className="mt-1 shrink-0">
                          {p.repoId ? (
                            syncInfo?.state === 'checking' || isPullingThis ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-[#00d294]" />
                            ) : isOutOfSync ? (
                              <span
                                title={
                                  hasLocalEdits
                                    ? 'فایل‌های محلی ویرایش شده‌اند — قبل از Pull دانلود کنید'
                                    : hasRemoteUpdates || syncInfo?.state === 'needs_pull'
                                    ? 'تغییر جدید روی گیت‌هاب ثبت شده — نیاز به Pull'
                                    : syncInfo?.error || 'وضعیت نامشخص — دوباره Pull کنید'
                                }
                                className="block w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-amber-500/30 animate-pulse"
                              />
                            ) : isVerifiedSynced ? (
                              <CheckCircle2
                                className="w-4 h-4 text-emerald-600 dark:text-[#00d294]"
                                aria-label="گیت‌هاب و فایل کلون‌شده کاملاً یکی و به‌روز هستند"
                              />
                            ) : (
                              <span
                                title="در انتظار بررسی با گیت‌هاب"
                                className="block w-2 h-2 rounded-full bg-amber-400/70"
                              />
                            )
                          ) : p.repoUrl ? (
                            <GitBranch
                              className="w-3.5 h-3.5 text-amber-500"
                              aria-label="دارای لینک گیت‌هاب — آماده Pull/کلون"
                            />
                          ) : (
                            <span
                              title="به گیت‌هاب متصل نیست"
                              className="block w-2 h-2 rounded-full bg-zinc-300 dark:bg-zinc-700"
                            />
                          )}
                        </span>
                        <span className="min-w-0 flex-1 space-y-0.5">
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span className="truncate">{p.name}</span>
                            {statusText && (
                              <span
                                className={`shrink-0 px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold ${
                                  isOutOfSync
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'bg-emerald-500/15 text-emerald-700 dark:text-[#00d294]'
                                }`}
                              >
                                {statusText}
                              </span>
                            )}
                          </span>
                          {repoLabel && (
                            <span
                              dir="ltr"
                              className="block text-[10.5px] font-mono text-zinc-400 dark:text-[#a1a1aa] truncate text-right"
                            >
                              {repoLabel}
                            </span>
                          )}
                        </span>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        {hasGitSource && (
                          <button
                            type="button"
                            disabled={isPullingThis}
                            onClick={(e) => {
                              e.stopPropagation();
                              onPullProject(p);
                            }}
                            title={p.repoId ? 'Pull سریع از گیت‌هاب' : 'کلون مخزن'}
                            aria-label={`Pull ${p.name}`}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border disabled:opacity-45 text-[11px] font-medium cursor-pointer transition-colors ${
                              isOutOfSync
                                ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
                                : 'border-emerald-500/30 dark:border-[#00d294]/30 bg-emerald-500/10 text-emerald-700 dark:text-[#00d294] hover:bg-emerald-500/20'
                            }`}
                          >
                            {isPullingThis ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" />
                            )}
                            <span>{p.repoId ? 'Pull' : 'کلون'}</span>
                          </button>
                        )}
                        {projects.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteProject(p.id);
                            }}
                            title="حذف پروژه"
                            aria-label={`حذف ${p.name}`}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 hover:bg-red-500/10 cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {menuProject && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-3 sm:p-4">
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
            onClick={onCloseSidebarMenu}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-xs rounded-2xl border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#18181b] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-zinc-100 dark:border-white/[0.08]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-900 dark:text-[#f4f4f5] truncate">
                  {menuProject.name}
                </div>
                {menuProject.repoMeta && (
                  <div
                    dir="ltr"
                    className="text-[10.5px] font-mono text-zinc-500 dark:text-[#a1a1aa] truncate text-right"
                  >
                    {menuProject.repoMeta.owner}/{menuProject.repoMeta.repo}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={onCloseSidebarMenu}
                aria-label="بستن"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="py-1.5">
              {Boolean(menuProject.repoId || menuProject.repoUrl) && (
                <button
                  type="button"
                  disabled={Boolean(pullingProjectIds[menuProject.id])}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseSidebarMenu();
                    onPullProject(menuProject);
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-3 text-xs font-medium text-emerald-700 dark:text-[#00d294] hover:bg-zinc-50 dark:hover:bg-white/[0.06] disabled:opacity-50 text-right cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{menuProject.repoId ? 'دریافت تغییرات (Pull)' : 'کلون مخزن'}</span>
                </button>
              )}
              {projects.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseSidebarMenu();
                    onDeleteProject(menuProject.id);
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-3 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 text-right cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>حذف پروژه</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
});
