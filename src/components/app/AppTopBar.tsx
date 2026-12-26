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
    <header className="sticky top-0 z-30 safe-top bg-white/90 dark:bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-200 dark:border-white/[0.08]">
      <div className="h-[58px] sm:h-[70px] px-3.5 sm:px-8 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="باز کردن منو"
            className="lg:hidden p-2 -mr-1.5 rounded-xl text-zinc-600 dark:text-[#a1a1aa] hover:bg-zinc-100 dark:hover:bg-white/5 cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="sm:hidden flex flex-col min-w-0 leading-tight">
            <span className="text-[15px] font-bold text-zinc-900 dark:text-[#f4f4f5] truncate">
              {activeNavLabel}
            </span>
            <span className="text-[11px] text-zinc-500 dark:text-[#a1a1aa] truncate max-w-[190px]">
              {activeProject.name}
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-2 text-sm min-w-0">
            <span className="text-zinc-400 dark:text-[#a1a1aa] whitespace-nowrap shrink-0">
              پروژه‌ها
            </span>
            <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
              /
            </span>
            <span className="font-semibold text-zinc-900 dark:text-[#f4f4f5] truncate max-w-none">
              {activeProject.name}
            </span>
            <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
              /
            </span>
            <span className="text-zinc-500 dark:text-[#a1a1aa] whitespace-nowrap shrink-0">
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
                className={`hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-mono whitespace-nowrap shrink-0 ${
                  isOutOfSync
                    ? 'border-amber-500/45 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : isVerifiedSynced
                    ? 'border-[#10b981]/30 bg-[#10b981]/10 text-emerald-700 dark:text-[#10b981]'
                    : 'border-zinc-200 dark:border-white/[0.08] bg-zinc-100 dark:bg-[#18181b] text-zinc-600 dark:text-[#a1a1aa]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isOutOfSync
                      ? 'bg-amber-400 animate-pulse'
                      : isVerifiedSynced
                      ? 'bg-[#10b981]'
                      : 'bg-zinc-500'
                  }`}
                />
                <span>
                  {activeProject.repoMeta.owner}/{activeProject.repoMeta.repo}
                </span>
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <div className="hidden sm:flex items-center gap-2">
            <PWAInstallButton variant="header" />

            <button
              type="button"
              onClick={onOpenSiteGuide}
              aria-label="راهنمای کامل سایت"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-transparent hover:bg-zinc-50 dark:hover:bg-white/[0.05] text-zinc-700 dark:text-[#f4f4f5] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294]" />
              <span className="hidden md:inline">راهنمای سایت</span>
            </button>

            {authUser ? (
              <button
                type="button"
                onClick={onLogout}
                title={`خروج از حساب ${authUser.name}`}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/30 dark:border-[#00d294]/30 bg-emerald-50/60 dark:bg-[#00d294]/10 text-emerald-700 dark:text-[#00d294] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <UserCircle2 className="w-3.5 h-3.5" />
                <span className="hidden md:inline max-w-[110px] truncate">{authUser.name}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenLogin}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-transparent hover:bg-zinc-50 dark:hover:bg-white/[0.05] text-zinc-700 dark:text-[#f4f4f5] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <UserCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294]" />
                <span>ورود / عضویت</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onQuickPull}
            disabled={quickPulling}
            className={`inline-flex items-center gap-1.5 px-3.5 sm:px-5 py-2 rounded-xl hover:opacity-90 text-xs font-semibold transition-opacity cursor-pointer whitespace-nowrap shrink-0 ${
              isOutOfSync
                ? 'bg-amber-500 text-zinc-950'
                : 'bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b]'
            }`}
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
