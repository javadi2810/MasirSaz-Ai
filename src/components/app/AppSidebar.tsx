'use client';

import { memo } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Code2,
  GitBranch,
  Loader2,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
  UserCircle2,
  X,
} from 'lucide-react';
import type { ActiveTab, AuthUser, ProjectData } from '@/types';
import type { RemoteUpdateStatus } from '@/lib/api';
import { SectionHelpButton } from '@/components/SectionHelpButton';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import { NAV_ITEMS } from './navItems';

export type RepoSyncMap = Record<
  string,
  {
    state: 'idle' | 'checking' | 'synced' | 'needs_pull' | 'error';
    status?: RemoteUpdateStatus;
    error?: string;
  }
>;

interface AppSidebarProps {
  projects: ProjectData[];
  activeProjectId: string;
  activeTab: ActiveTab;
  repoSyncStatuses: RepoSyncMap;
  pullingProjectIds: Record<string, boolean>;
  checkingAllRepos: boolean;
  anyRepoNeedsPull: boolean;
  codeEditorOpen: boolean;
  stats: { total: number; done: number; percent: number };
  authUser: AuthUser | null;
  accountSyncState: 'idle' | 'saving' | 'saved' | 'error';
  theme: 'dark' | 'light';
  onToggleCodeEditor: () => void;
  onCloseMobileMenu: () => void;
  onCheckAllRepos: () => void;
  onOpenProjectSwitcher: () => void;
  onOpenNewProject: () => void;
  onSelectProject: (project: ProjectData) => void;
  onPullProject: (project: ProjectData) => void;
  onDeleteProject: (id: string) => void;
  onSelectTab: (tab: ActiveTab) => void;
  onLogout: () => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenSiteGuide: () => void;
  onToggleTheme: () => void;
}

export const AppSidebar = memo(function AppSidebar({
  projects,
  activeProjectId,
  activeTab,
  repoSyncStatuses,
  pullingProjectIds,
  checkingAllRepos,
  anyRepoNeedsPull,
  codeEditorOpen,
  stats,
  authUser,
  accountSyncState,
  theme,
  onToggleCodeEditor,
  onCloseMobileMenu,
  onCheckAllRepos,
  onOpenProjectSwitcher,
  onOpenNewProject,
  onSelectProject,
  onPullProject,
  onDeleteProject,
  onSelectTab,
  onLogout,
  onOpenAuth,
  onOpenSiteGuide,
  onToggleTheme,
}: AppSidebarProps) {
  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#0d0d10] border-l border-zinc-200/80 dark:border-white/[0.07]">
      {/* Brand */}
      <div className="h-[60px] sm:h-[64px] px-4 sm:px-5 flex items-center justify-between border-b border-zinc-200/80 dark:border-white/[0.07] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            dir="ltr"
            className="font-mono text-[15px] font-semibold tracking-tight text-zinc-950 dark:text-zinc-100 whitespace-nowrap shrink-0"
          >
            masirSaz
          </span>
          <button
            type="button"
            onClick={onToggleCodeEditor}
            title="تبدیل نوار پیمایش به AI Code Editor (شبیه VS Code با قابلیت تغییر اندازه)"
            className={`inline-flex items-center gap-1.5 h-11 sm:h-7 px-2.5 rounded-md border text-[11px] font-medium shrink-0 cursor-pointer transition-colors duration-200 whitespace-nowrap ${
              codeEditorOpen
                ? 'bg-zinc-900 dark:bg-zinc-100 border-zinc-900 dark:border-zinc-100 text-white dark:text-[#09090b]'
                : 'bg-zinc-50 dark:bg-white/[0.04] border-zinc-200 dark:border-white/[0.1] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.08] hover:text-zinc-950 dark:hover:text-zinc-50'
            }`}
          >
            <Code2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>کد ادیتور</span>
          </button>
        </div>
        <button
          type="button"
          onClick={onCloseMobileMenu}
          aria-label="بستن منو"
          className="lg:hidden inline-flex items-center justify-center w-11 h-11 -ml-1.5 rounded-lg text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-50 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors duration-200 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* My Projects */}
      <div className="px-4 py-3.5 border-b border-zinc-200/80 dark:border-white/[0.07] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
              پروژه‌های من
            </span>
            <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              · {projects.length}
            </span>
            {projects.some((p) => Boolean(p.repoId)) && (
              <button
                type="button"
                onClick={onCheckAllRepos}
                disabled={checkingAllRepos}
                title="بررسی تغییرات جدید در گیت‌هاب برای همه پروژه‌ها"
                aria-label="بررسی تغییرات جدید گیت‌هاب"
                className="inline-flex items-center justify-center w-11 h-11 sm:w-6 sm:h-6 -my-3 sm:my-0 rounded-md text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 disabled:opacity-50 transition-colors duration-200 cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 sm:w-3 sm:h-3 ${checkingAllRepos ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onOpenProjectSwitcher}
              title="مشاهده و جست‌وجوی همه ریپازیتوری‌ها"
              className="relative inline-flex items-center justify-center gap-1 h-11 sm:h-7 px-3 sm:px-2 rounded-md border border-zinc-200 dark:border-white/[0.09] text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-50 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer whitespace-nowrap shrink-0 transition-colors duration-200"
            >
              <span>همه</span>
              {anyRepoNeedsPull && (
                <span
                  title="تغییر جدید در گیت‌هاب"
                  className="w-1.5 h-1.5 rounded-full bg-amber-500/80"
                />
              )}
            </button>
            <button
              type="button"
              onClick={onOpenNewProject}
              className="inline-flex items-center justify-center gap-1 h-11 sm:h-7 px-3 sm:px-2 rounded-md border border-zinc-200 dark:border-white/[0.09] text-[11px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer whitespace-nowrap shrink-0 transition-colors duration-200"
            >
              <Plus className="w-3 h-3" />
              <span>جدید</span>
            </button>
          </div>
        </div>

        <div
          data-sidebar-projects-list="true"
          className="space-y-1.5 max-h-[128px] overflow-y-auto pt-0.5 pb-2.5 px-0.5 scroll-py-2"
        >
          {projects.map((p) => {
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
            const outOfSyncTitle = hasLocalEdits
              ? `${localModifiedCount} فایل محلی با گیت‌هاب تفاوت دارد — قبل از Pull فایل‌ها را دانلود کنید`
              : hasRemoteUpdates || syncInfo?.state === 'needs_pull'
              ? 'فایل‌های این پروژه با آخرین کامیت گیت‌هاب یکی نیست — حتماً Pull کنید'
              : syncInfo?.error
              ? `وضعیت همگام‌سازی نامشخص (${syncInfo.error}) — برای اطمینان Pull کنید`
              : 'نیاز به بررسی و Pull از گیت‌هاب';
            return (
              <div
                key={p.id}
                data-active-project={isActive ? 'true' : undefined}
                className={`flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 text-xs transition-colors duration-200 border ${
                  isActive
                    ? 'bg-zinc-100 dark:bg-white/[0.06] text-zinc-950 dark:text-zinc-100 border-zinc-200/80 dark:border-white/[0.08] font-medium'
                    : 'text-zinc-600 dark:text-zinc-400 border-transparent hover:bg-zinc-50 dark:hover:bg-white/[0.03] hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectProject(p)}
                  className="flex-1 min-w-0 flex items-start gap-2 text-right cursor-pointer"
                >
                  <span className="mt-1 shrink-0">
                    {p.repoId ? (
                      syncInfo?.state === 'checking' || isPullingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                      ) : isVerifiedSynced ? (
                        <CheckCircle2
                          className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400"
                          aria-label="کلون کامل و همگام با آخرین کامیت گیت‌هاب"
                        />
                      ) : (
                        <span
                          title={isOutOfSync ? outOfSyncTitle : 'آماده کار محلی'}
                          className="block w-1.5 h-1.5 mt-0.5 rounded-full bg-zinc-400 dark:bg-zinc-500"
                        />
                      )
                    ) : p.repoUrl ? (
                      <GitBranch className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500" />
                    ) : (
                      <span className="block w-1.5 h-1.5 mt-0.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block text-xs truncate">{p.name}</span>
                    {repoLabel && (
                      <span
                        dir="ltr"
                        className="block text-[10.5px] font-mono text-zinc-500 dark:text-zinc-400 truncate text-right"
                      >
                        {repoLabel}
                      </span>
                    )}
                    {isOutOfSync && !isPullingThis && syncInfo?.state !== 'checking' && (
                      <span className="block text-[10px] text-amber-600 dark:text-amber-400/90 truncate">
                        {hasLocalEdits
                          ? `${localModifiedCount} فایل ویرایش‌شده`
                          : hasRemoteUpdates || syncInfo?.state === 'needs_pull'
                          ? 'نسخه جدید در گیت‌هاب'
                          : 'نیاز به بررسی'}
                      </span>
                    )}
                  </span>
                </button>

                <div className="flex items-center gap-0.5 shrink-0">
                  {hasGitSource && (
                    <button
                      type="button"
                      disabled={isPullingThis}
                      onClick={(e) => {
                        e.stopPropagation();
                        onPullProject(p);
                      }}
                      title={
                        isOutOfSync
                          ? outOfSyncTitle
                          : p.repoId
                          ? 'Pull دستی از گیت‌هاب'
                          : 'کلون مخزن'
                      }
                      aria-label={`Pull ${p.name}`}
                      className="inline-flex items-center justify-center w-11 h-11 sm:w-7 sm:h-7 rounded-md disabled:opacity-45 cursor-pointer transition-colors duration-200 text-zinc-500 hover:text-emerald-700 dark:text-zinc-400 dark:hover:text-emerald-400 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06]"
                    >
                      {isPullingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteProject(p.id);
                    }}
                    title="حذف سریع پروژه"
                    aria-label={`حذف ${p.name}`}
                    className="inline-flex items-center justify-center w-11 h-11 sm:w-7 sm:h-7 rounded-md text-zinc-500 dark:text-zinc-400 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-500/10 cursor-pointer transition-colors duration-200"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 min-h-0 px-3 sm:px-3.5 py-3 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <div
              key={item.id}
              className={`w-full flex items-center gap-1 pr-1.5 pl-1.5 rounded-lg transition-colors duration-200 min-h-[44px] sm:min-h-[38px] ${
                active
                  ? 'bg-zinc-100 dark:bg-white/[0.07] text-zinc-950 dark:text-zinc-100 font-medium'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-white/[0.035] hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobileMenu();
                }}
                className="flex-1 min-w-0 flex items-center gap-2.5 px-2 py-2.5 sm:py-1.5 text-[13.5px] cursor-pointer whitespace-nowrap text-right"
              >
                <Icon
                  className={`w-[17px] h-[17px] shrink-0 transition-colors duration-200 ${
                    active ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
              <span className="hidden lg:inline-flex">
                <SectionHelpButton sectionId={item.id} onDarkActive={false} />
              </span>
            </div>
          );
        })}
      </nav>

      {/* Bottom progress & theme */}
      <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t border-zinc-200/80 dark:border-white/[0.07] space-y-3 shrink-0">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-500 dark:text-zinc-400">پیشرفت نقشه راه</span>
            <span className="font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
              {stats.percent}%
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-zinc-200/80 dark:bg-white/[0.07] overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500 transition-[width] duration-300"
              style={{ width: `${stats.percent}%` }}
            />
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            {stats.done} از {stats.total} مرحله تکمیل شده
          </div>
        </div>

        <PWAInstallButton variant="sidebar" />

        {authUser ? (
          <div className="rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-white/[0.03] p-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-8 h-8 rounded-md bg-zinc-900 dark:bg-zinc-100 text-white dark:text-[#09090b] font-semibold text-xs flex items-center justify-center shrink-0">
                {authUser.name.trim().slice(0, 1).toUpperCase() || 'U'}
              </span>
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-zinc-900 dark:text-zinc-100 truncate">
                  {authUser.name}
                </div>
                <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400 truncate">
                  {accountSyncState === 'saving'
                    ? 'در حال ذخیره...'
                    : accountSyncState === 'error'
                    ? 'خطا در همگام‌سازی'
                    : 'همگام با حساب'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="خروج از حساب"
              aria-label="خروج از حساب"
              className="p-2 rounded-md text-zinc-500 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06] transition-colors duration-200 cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onOpenAuth('register')}
            className="w-full min-h-[44px] sm:min-h-[36px] flex items-center justify-center gap-1.5 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.09] bg-zinc-50 dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-[12px] font-medium text-zinc-800 dark:text-zinc-200 transition-colors duration-200 cursor-pointer"
          >
            <UserCircle2 className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
            <span>ورود / ساخت حساب کاربری</span>
          </button>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onOpenSiteGuide}
            title="راهنمای کامل سایت"
            className="min-h-[44px] sm:min-h-[34px] flex items-center justify-center gap-1.5 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-transparent text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.05] hover:text-zinc-950 dark:hover:text-zinc-100 transition-colors duration-200 cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500 shrink-0" />
            <span>راهنما</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
            className="min-h-[44px] sm:min-h-[34px] flex items-center justify-center gap-1.5 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.05] hover:text-zinc-950 dark:hover:text-zinc-100 transition-colors duration-200 cursor-pointer whitespace-nowrap"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span>حالت روشن</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span>حالت تاریک</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
});
