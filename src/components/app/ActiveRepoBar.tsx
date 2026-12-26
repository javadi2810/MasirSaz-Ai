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
        className="sm:hidden w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] text-xs cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              activeOutOfSync
                ? 'bg-amber-400 animate-pulse'
                : activeVerifiedSynced
                ? 'bg-emerald-500 dark:bg-[#00d294]'
                : 'bg-zinc-400 dark:bg-zinc-500'
            }`}
          />
          <span className="text-zinc-500 dark:text-[#a1a1aa] shrink-0">مخزن فعال:</span>
          <span
            dir="ltr"
            className="font-mono font-semibold text-zinc-900 dark:text-[#f4f4f5] truncate"
          >
            {activeProject.repoMeta ? activeProject.repoMeta.repo : activeProject.name}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 text-zinc-500 dark:text-[#a1a1aa]">
          <span className="text-[10.5px] tabular-nums">({projects.length})</span>
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      <div className={`${expanded ? 'block' : 'hidden'} sm:block`}>
        <div className="flex items-center gap-2 overflow-x-auto snap-x pb-1 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <span className="hidden sm:inline text-[11px] font-medium text-zinc-500 dark:text-[#a1a1aa] whitespace-nowrap shrink-0">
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
                className={`snap-start inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isCurrent
                    ? isOutOfSync
                      ? 'bg-amber-500/10 border-amber-500/45 text-amber-800 dark:text-amber-300'
                      : 'bg-emerald-50 dark:bg-[#00d294]/[0.12] border-emerald-500/40 dark:border-[#00d294]/40 text-emerald-800 dark:text-[#00d294]'
                    : isOutOfSync
                    ? 'bg-amber-500/[0.06] border-amber-500/30 text-amber-800 dark:text-amber-300'
                    : 'bg-white dark:bg-[#18181b] border-zinc-200 dark:border-white/[0.08] text-zinc-600 dark:text-[#a1a1aa] hover:text-zinc-900 dark:hover:text-[#f4f4f5]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isOutOfSync
                      ? 'bg-amber-400 animate-pulse'
                      : isVerifiedSynced
                      ? 'bg-emerald-500 dark:bg-[#00d294]'
                      : p.repoId
                      ? 'bg-amber-400/60'
                      : 'bg-zinc-300 dark:bg-zinc-600'
                  }`}
                />
                <span dir="ltr" className="font-mono max-w-[140px] truncate">
                  {label}
                </span>
                {p.repoMeta?.fileCount ? (
                  <span className="text-[10px] opacity-70 tabular-nums">
                    ({p.repoMeta.fileCount})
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
