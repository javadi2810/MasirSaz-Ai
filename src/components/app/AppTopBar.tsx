'use client';

import { memo } from 'react';
import { BookOpen, FolderGit2, Loader2, Menu, RefreshCw, UserCircle2 } from 'lucide-react';
import type { ActiveTab, AuthUser, ProjectData } from '@/types';
import { SectionHelpButton } from '@/components/SectionHelpButton';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import type { RepoSyncMap } from './AppSidebar';

interface AppTopBarProps {
  activeProject: ProjectData;
  activeTab: ActiveTab;
  activeNavLabel: string;
  repoSyncStatuses: RepoSyncMap;
  authUser: AuthUser | null;
  quickPulling: boolean;
  onOpenMobileMenu: () => void;
  onOpenSiteGuide: () => void;
  onLogout: () => void;
  onOpenLogin: () => void;
  onQuickPull: () => void;
}

export const AppTopBar = memo(function AppTopBar({
  activeProject,
  activeTab,
  activeNavLabel,
  repoSyncStatuses,
  authUser,
  quickPulling,
  onOpenMobileMenu,
  onOpenSiteGuide,
  onLogout,
  onOpenLogin,
  onQuickPull,
}: AppTopBarProps) {
  const syncInfo = activeProject.repoId
    ? repoSyncStatuses[activeProject.repoId]
    : undefined;
  const localModifiedCount = syncInfo?.status?.localModifiedCount ?? 0;
  const isOutOfSync = Boolean(
    activeProject.repoId &&
      (syncInfo?.state === 'needs_pull' ||
        syncInfo?.state === 'error' ||
        syncInfo?.status?.hasUpdates ||
        localModifiedCount > 0)
  );
  const isVerifiedSynced = Boolean(
    activeProject.repoId &&
      syncInfo?.state === 'synced' &&
      !syncInfo?.status?.hasUpdates &&
      localModifiedCount === 0
  );

  return (
    <header className="sticky top-0 z-30 safe-top bg-white/85 dark:bg-[#09090b]/85 backdrop-blur-md border-b border-zinc-200/80 dark:border-white/[0.07]">
      <div className="h-[60px] sm:h-[64px] px-3 sm:px-8 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="باز کردن منو"
            className="lg:hidden inline-flex items-center justify-center w-11 h-11 -mr-1.5 rounded-lg text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.05] transition-colors duration-200 cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="sm:hidden flex flex-col min-w-0 leading-tight">
            <span className="text-[15px] font-semibold text-zinc-950 dark:text-zinc-100 truncate">
              {activeNavLabel}
            </span>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[180px]">
              {activeProject.name}
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-2 text-[13px] min-w-0">
            <span className="text-zinc-400 dark:text-zinc-500 whitespace-nowrap shrink-0">
              پروژه‌ها
            </span>
            <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
              /
            </span>
            <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate max-w-[220px]">
              {activeProject.name}
            </span>
            <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
              /
            </span>
            <span className="text-zinc-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
              {activeNavLabel}
            </span>
            <span className="inline-flex shrink-0">
              <SectionHelpButton sectionId={activeTab} size="xs" />
            </span>
            {activeProject.repoMeta && (
              <span
                dir="ltr"
                title={
                  localModifiedCount > 0
                    ? `${localModifiedCount} فایل محلی با گیت‌هاب تفاوت دارد — قبل از Pull دانلود کنید`
                    : isOutOfSync
                    ? 'با آخرین کامیت گیت‌هاب همگام نیست — حتماً Pull کنید'
                    : isVerifiedSynced
                    ? 'کلون کامل و همگام با آخرین کامیت گیت‌هاب'
                    : 'ریپازیتوری فعال که هوش مصنوعی و همه ابزارها روی آن تنظیم هستند'
                }
                className={`hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${
                  isVerifiedSynced
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                  ·
                </span>
                <span>
                  {activeProject.repoMeta.owner}/{activeProject.repoMeta.repo}
                </span>
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1.5">
            <PWAInstallButton variant="header" />

            <button
              type="button"
              onClick={onOpenSiteGuide}
              aria-label="راهنمای کامل سایت"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-transparent hover:bg-zinc-100 dark:hover:bg-white/[0.05] text-zinc-700 dark:text-zinc-200 text-xs font-medium transition-colors duration-200 cursor-pointer whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
              <span className="hidden md:inline">راهنمای سایت</span>
            </button>

            {authUser ? (
              <button
                type="button"
                onClick={onLogout}
                title={`خروج از حساب ${authUser.name}`}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-white/[0.04] hover:bg-zinc-100 dark:hover:bg-white/[0.08] text-zinc-800 dark:text-zinc-100 text-xs font-medium transition-colors duration-200 cursor-pointer whitespace-nowrap shrink-0"
              >
                <UserCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="hidden md:inline max-w-[110px] truncate">{authUser.name}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenLogin}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-transparent hover:bg-zinc-100 dark:hover:bg-white/[0.05] text-zinc-700 dark:text-zinc-200 text-xs font-medium transition-colors duration-200 cursor-pointer whitespace-nowrap shrink-0"
              >
                <UserCircle2 className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                <span>ورود / عضویت</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onQuickPull}
            disabled={quickPulling}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-4 rounded-lg bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold transition-[opacity,background-color] duration-200 cursor-pointer whitespace-nowrap shrink-0 text-white"
          >
            {quickPulling ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : activeProject.repoId ? (
              <RefreshCw className="w-3.5 h-3.5" />
            ) : (
              <FolderGit2 className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {activeProject.repoId ? 'Pull از گیت‌هاب' : 'کلون ریپازیتوری'}
            </span>
            <span className="sm:hidden">{activeProject.repoId ? 'Pull' : 'کلون'}</span>
          </button>
        </div>
      </div>
    </header>
  );
});
