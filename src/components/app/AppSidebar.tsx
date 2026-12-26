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
    <div className="flex flex-col h-full bg-white dark:bg-[#18181b] border-l border-zinc-200 dark:border-white/[0.08]">
      {/* Brand */}
      <div className="h-12 sm:h-14 px-3.5 sm:px-5 flex items-center justify-between border-b border-zinc-200 dark:border-white/[0.08] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            dir="ltr"
            className="font-mono text-[15px] sm:text-[16px] font-bold tracking-tight text-zinc-950 dark:text-[#f4f4f5] whitespace-nowrap shrink-0"
          >
            masirSaz
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 dark:bg-[#00d294]/10 border border-emerald-500/30 dark:border-[#00d294]/30 text-[10px] font-medium text-emerald-700 dark:text-[#00d294] shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-[#00d294]" />
            فعال
          </span>
          <button
            type="button"
            onClick={onToggleCodeEditor}
            title="تبدیل نوار پیمایش به AI Code Editor (شبیه VS Code با قابلیت تغییر اندازه)"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold shrink-0 cursor-pointer transition-colors whitespace-nowrap ${
              codeEditorOpen
                ? 'bg-emerald-600 dark:bg-[#00d294] border-emerald-600 dark:border-[#00d294] text-white dark:text-[#09090b]'
                : 'bg-zinc-100 dark:bg-white/[0.06] border-zinc-200 dark:border-white/[0.12] text-zinc-700 dark:text-zinc-200 hover:border-emerald-500/50 dark:hover:border-[#00d294]/50 hover:text-emerald-700 dark:hover:text-[#00d294]'
            }`}
          >
            <Code2 className="w-3 h-3" />
            <span>کد ادیتور</span>
          </button>
        </div>
        <button
          type="button"
          onClick={onCloseMobileMenu}
          aria-label="بستن منو"
          className="lg:hidden p-1.5 rounded-xl text-zinc-500 dark:text-[#a1a1aa] hover:bg-zinc-100 dark:hover:bg-white/5 cursor-pointer"
        >
          <X className="w-4 h-4 sm:w-5 sm:h-5" />
        </button>
      </div>

      {/* My Projects */}
      <div className="p-3 sm:p-4 border-b border-zinc-200 dark:border-white/[0.08] space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-[#a1a1aa] whitespace-nowrap">
              پروژه‌های من
            </span>
            <span className="text-[10.5px] font-mono tabular-nums text-zinc-500 dark:text-[#a1a1aa] bg-zinc-100 dark:bg-white/[0.06] px-1.5 py-0.5 rounded-md">
              {projects.length}
            </span>
            {projects.some((p) => Boolean(p.repoId)) && (
              <button
                type="button"
                onClick={onCheckAllRepos}
                disabled={checkingAllRepos}
                title="بررسی تغییرات جدید در گیت‌هاب برای همه پروژه‌ها"
                aria-label="بررسی تغییرات جدید گیت‌هاب"
                className="p-0.5 rounded text-zinc-400 dark:text-[#a1a1aa] hover:text-emerald-600 dark:hover:text-[#00d294] disabled:opacity-50 cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-3 h-3 ${checkingAllRepos ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onOpenProjectSwitcher}
              title="مشاهده و جست‌وجوی همه ریپازیتوری‌ها"
              className="relative inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] text-[10.5px] font-semibold text-zinc-600 dark:text-[#a1a1aa] hover:text-zinc-900 dark:hover:text-[#f4f4f5] hover:bg-zinc-50 dark:hover:bg-white/[0.05] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <span>همه</span>
              {anyRepoNeedsPull && (
                <span
                  title="تغییر جدید در گیت‌هاب"
                  className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"
                />
              )}
            </button>
            <button
              type="button"
              onClick={onOpenNewProject}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] text-[10.5px] font-semibold text-zinc-700 dark:text-[#f4f4f5] hover:bg-zinc-50 dark:hover:bg-white/[0.05] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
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
                className={`flex items-center justify-between gap-1.5 rounded-xl px-2.5 py-2 text-xs transition-colors border ${
                  isActive
                    ? isOutOfSync
                      ? 'bg-amber-500/[0.08] dark:bg-amber-500/[0.08] text-zinc-900 dark:text-[#f4f4f5] border-amber-500/45 font-semibold'
                      : 'bg-emerald-500/[0.07] dark:bg-[#00d294]/[0.06] text-zinc-900 dark:text-[#f4f4f5] border-emerald-500/35 dark:border-[#00d294]/35 font-semibold'
                    : isOutOfSync
                    ? 'text-zinc-800 dark:text-amber-100 border-amber-500/25 bg-amber-500/[0.04] hover:bg-amber-500/[0.08]'
                    : 'text-zinc-700 dark:text-[#a1a1aa] border-transparent hover:bg-zinc-100 dark:hover:bg-white/[0.04] hover:dark:text-[#f4f4f5]'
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
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-[#00d294]" />
                      ) : isOutOfSync ? (
                        <span
                          title={outOfSyncTitle}
                          aria-label={outOfSyncTitle}
                          className="block w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-amber-500/30 animate-pulse"
                        />
                      ) : isVerifiedSynced ? (
                        <CheckCircle2
                          className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294]"
                          aria-label="کلون کامل و همگام با آخرین کامیت گیت‌هاب"
                        />
                      ) : (
                        <span
                          title="در حال انتظار برای بررسی همگام‌سازی با گیت‌هاب"
                          className="block w-2 h-2 rounded-full bg-amber-400/70"
                        />
                      )
                    ) : p.repoUrl ? (
                      <GitBranch className="w-3.5 h-3.5 text-amber-500" />
                    ) : (
                      <span className="block w-2 h-2 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block text-xs truncate">{p.name}</span>
                    {repoLabel && (
                      <span
                        dir="ltr"
                        className="block text-[10px] font-mono text-zinc-400 dark:text-[#a1a1aa] truncate text-right"
                      >
                        {repoLabel}
                      </span>
                    )}
                    {isOutOfSync && !isPullingThis && syncInfo?.state !== 'checking' && (
                      <span className="block text-[9.5px] font-semibold text-amber-700 dark:text-amber-300 truncate">
                        {hasLocalEdits
                          ? `${localModifiedCount} فایل ویرایش‌شده (نیاز به Pull)`
                          : hasRemoteUpdates || syncInfo?.state === 'needs_pull'
                          ? 'تفاوت با گیت‌هاب — Pull کنید'
                          : 'عدم اطمینان — Pull کنید'}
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
                          ? 'Pull سریع از گیت‌هاب'
                          : 'کلون مخزن'
                      }
                      aria-label={`Pull ${p.name}`}
                      className={`p-1.5 rounded-lg disabled:opacity-45 cursor-pointer transition-colors ${
                        isOutOfSync
                          ? 'text-amber-600 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20'
                          : 'text-emerald-600 dark:text-[#00d294] hover:bg-emerald-500/15'
                      }`}
                    >
                      {isPullingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                  {projects.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteProject(p.id);
                      }}
                      title="حذف سریع پروژه"
                      aria-label={`حذف ${p.name}`}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 hover:bg-red-500/10 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 min-h-0 px-3.5 sm:px-5 py-3 sm:py-4 space-y-1.5 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <div
              key={item.id}
              className={`w-full flex items-center gap-1 pr-1.5 pl-2 rounded-xl transition-all min-h-[42px] sm:min-h-[44px] border ${
                active
                  ? 'bg-emerald-500/10 dark:bg-[#00d294]/10 text-emerald-700 dark:text-[#00d294] border-emerald-500/30 dark:border-[#00d294]/30 font-semibold'
                  : 'border-transparent text-zinc-600 dark:text-[#a1a1aa] hover:bg-zinc-100 dark:hover:bg-white/[0.03] hover:dark:text-[#f4f4f5]'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobileMenu();
                }}
                className="flex-1 min-w-0 flex items-center gap-3 px-2.5 py-2 sm:py-2.5 text-[14px] cursor-pointer whitespace-nowrap text-right"
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
              <span className="hidden lg:inline-flex">
                <SectionHelpButton sectionId={item.id} onDarkActive={active} />
              </span>
            </div>
          );
        })}
      </nav>

      {/* Bottom progress & theme */}
      <div className="p-3.5 sm:p-5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t border-zinc-200 dark:border-white/[0.08] space-y-2.5 sm:space-y-3 shrink-0">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-500 dark:text-[#a1a1aa]">پیشرفت نقشه راه</span>
            <span className="font-mono font-bold tabular-nums text-emerald-600 dark:text-[#00d294]">
              {stats.percent}%
            </span>
          </div>
          <div className="h-2 rounded-full bg-zinc-200/80 dark:bg-white/[0.05] overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-600 dark:bg-[#00d294] transition-all duration-300"
              style={{ width: `${stats.percent}%` }}
            />
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-[#a1a1aa] tabular-nums">
            {stats.done} از {stats.total} مرحله تکمیل شده
          </div>
        </div>

        <PWAInstallButton variant="sidebar" />

        {authUser ? (
          <div className="rounded-xl border border-emerald-500/25 dark:border-[#00d294]/25 bg-emerald-50/50 dark:bg-[#00d294]/10 p-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-8 h-8 rounded-lg bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] font-bold text-xs flex items-center justify-center shrink-0">
                {authUser.name.trim().slice(0, 1).toUpperCase() || 'U'}
              </span>
              <div className="min-w-0">
                <div className="text-[11.5px] font-bold text-zinc-900 dark:text-[#f4f4f5] truncate">
                  {authUser.name}
                </div>
                <div className="text-[10px] text-emerald-700 dark:text-[#00d294] truncate">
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
              className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400 hover:bg-white/60 dark:hover:bg-white/[0.06] cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onOpenAuth('register')}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/35 dark:border-[#00d294]/35 bg-emerald-50/60 dark:bg-[#00d294]/10 hover:bg-emerald-100 dark:hover:bg-[#00d294]/15 text-[11.5px] font-semibold text-emerald-700 dark:text-[#00d294] transition-colors cursor-pointer"
          >
            <UserCircle2 className="w-4 h-4 shrink-0" />
            <span>ورود / ساخت حساب کاربری</span>
          </button>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onOpenSiteGuide}
            title="راهنمای کامل سایت"
            className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-transparent text-[11px] font-semibold text-zinc-700 dark:text-[#f4f4f5] hover:bg-zinc-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <span>راهنما</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] text-[11px] font-medium text-zinc-600 dark:text-[#a1a1aa] hover:bg-zinc-50 dark:hover:bg-white/[0.04] hover:dark:text-[#f4f4f5] transition-colors cursor-pointer whitespace-nowrap"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 shrink-0" />
                <span>حالت روشن</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 shrink-0" />
                <span>حالت تاریک</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
});
