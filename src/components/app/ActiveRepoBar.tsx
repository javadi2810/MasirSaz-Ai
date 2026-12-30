'use client';

import { memo } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ProjectData } from '@/types';
import type { RepoSyncMap } from './AppSidebar';

interface ActiveRepoBarProps {
  projects: ProjectData[];
  activeProject: ProjectData;
  repoSyncStatuses: RepoSyncMap;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSelectProject: (project: ProjectData) => void;
  onCollapse: () => void;
}

export const ActiveRepoBar = memo(function ActiveRepoBar({
  projects,
  activeProject,
  repoSyncStatuses,
  expanded,
  onToggleExpanded,
  onSelectProject,
  onCollapse,
}: ActiveRepoBarProps) {
  if (projects.length <= 1) return null;

  const activeSync = activeProject.repoId ? repoSyncStatuses[activeProject.repoId] : undefined;
  const activeOutOfSync = Boolean(
    activeProject.repoId &&
      (activeSync?.state === 'needs_pull' ||
        activeSync?.state === 'error' ||
        activeSync?.status?.hasUpdates ||
        (activeSync?.status?.localModifiedCount ?? 0) > 0)
  );
  const activeVerifiedSynced = Boolean(
    activeProject.repoId &&
      activeSync?.state === 'synced' &&
      !activeSync?.status?.hasUpdates &&
      !(activeSync?.status?.localModifiedCount)
  );

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={onToggleExpanded}
        className="sm:hidden w-full min-h-[44px] flex items-center justify-between gap-2 px-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101012] text-xs cursor-pointer transition-colors duration-200"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-zinc-500 dark:text-zinc-400 shrink-0">مخزن فعال:</span>
          <span
            dir="ltr"
            className={`font-mono font-medium truncate ${
              activeVerifiedSynced
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-zinc-900 dark:text-zinc-100'
            }`}
          >
            {activeProject.repoMeta ? activeProject.repoMeta.repo : activeProject.name}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 text-zinc-500 dark:text-zinc-400">
          <span className="text-[11px] font-mono tabular-nums">{projects.length}</span>
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      <div className={`${expanded ? 'block' : 'hidden'} sm:block`}>
        <div className="flex items-center gap-1.5 overflow-x-auto snap-x pb-1 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <span className="hidden sm:inline text-[11px] font-medium text-zinc-500 dark:text-zinc-400 whitespace-nowrap shrink-0 ml-1">
            ریپازیتوری فعال:
          </span>
          {projects.map((p) => {
            const isCurrent = p.id === activeProject.id;
            const syncInfo = p.repoId ? repoSyncStatuses[p.repoId] : undefined;
            const isOutOfSync = Boolean(
              p.repoId &&
                (syncInfo?.state === 'needs_pull' ||
                  syncInfo?.state === 'error' ||
                  syncInfo?.status?.hasUpdates ||
                  (syncInfo?.status?.localModifiedCount ?? 0) > 0)
            );
            const isVerifiedSynced = Boolean(
              p.repoId &&
                syncInfo?.state === 'synced' &&
                !syncInfo?.status?.hasUpdates &&
                !(syncInfo?.status?.localModifiedCount)
            );
            const label = p.repoMeta ? p.repoMeta.repo : p.name;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  onSelectProject(p);
                  onCollapse();
                }}
                className={`snap-start inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[30px] px-2.5 rounded-lg border text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors duration-200 cursor-pointer ${
                  isCurrent
                    ? 'bg-zinc-100 dark:bg-white/[0.07] border-zinc-300 dark:border-white/[0.14] text-zinc-950 dark:text-zinc-100'
                    : 'bg-white dark:bg-[#101012] border-zinc-200 dark:border-white/[0.07] text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.03]'
                }`}
              >
                <span
                  dir="ltr"
                  className={`font-mono max-w-[140px] truncate ${
                    isVerifiedSynced
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : isOutOfSync
                      ? 'text-amber-700 dark:text-amber-300'
                      : ''
                  }`}
                >
                  {label}
                </span>
                {p.repoMeta?.fileCount ? (
                  <span className="text-[10.5px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                    {p.repoMeta.fileCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
