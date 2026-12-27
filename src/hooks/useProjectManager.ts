'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChatMessage,
  IssueItem,
  ProjectCritique,
  ProjectData,
  StageItem,
} from '@/types';
import { createDefaultProject, getRoadmapStats } from '@/lib/storage';

export type StagePatch = Partial<
  Pick<
    StageItem,
    | 'title'
    | 'description'
    | 'priority'
    | 'aiTask'
    | 'userTask'
    | 'stackTags'
    | 'skillsUsed'
    | 'acceptanceCriteria'
    | 'targetFiles'
    | 'prompt'
    | 'commitMessage'
    | 'relatedIdeaIds'
    | 'relatedIdeaNumbers'
  >
>;

export function toggleStageDoneInProject(
  project: ProjectData,
  phaseId: string,
  stageId: string
): ProjectData {
  return {
    ...project,
    roadmap: {
      ...project.roadmap,
      updatedAt: new Date().toISOString(),
      phases: project.roadmap.phases.map((ph) =>
        ph.id !== phaseId
          ? ph
          : {
              ...ph,
              stages: ph.stages.map((st) =>
                st.id === stageId ? { ...st, done: !st.done } : st
              ),
            }
      ),
    },
  };
}

export function markStageDoneInProject(
  project: ProjectData,
  phaseId: string,
  stageId: string,
  note?: string
): ProjectData {
  return {
    ...project,
    roadmap: {
      ...project.roadmap,
      updatedAt: new Date().toISOString(),
      phases: project.roadmap.phases.map((ph) =>
        ph.id !== phaseId
          ? ph
          : {
              ...ph,
              stages: ph.stages.map((st) =>
                st.id === stageId
                  ? {
                      ...st,
                      done: true,
                      autoChecked: true,
                      autoNote: note || st.autoNote,
                    }
                  : st
              ),
            }
      ),
    },
  };
}

export function markIssueResolvedInProject(
  project: ProjectData,
  issueId: string,
  note?: string
): ProjectData {
  const current = project.review || { critique: null, issues: [] };
  return {
    ...project,
    review: {
      ...current,
      issues: (current.issues || []).map((item) =>
        item.id === issueId
          ? {
              ...item,
              status: 'resolved' as const,
              resolvedNote: note || item.resolvedNote,
            }
          : item
      ),
    },
  };
}

export function saveStageHistoryInProject(
  project: ProjectData,
  stageId: string,
  nextHistory: ChatMessage[]
): ProjectData {
  return {
    ...project,
    roadmap: {
      ...project.roadmap,
      phases: project.roadmap.phases.map((ph) => ({
        ...ph,
        stages: ph.stages.map((st) =>
          st.id === stageId ? { ...st, chatHistory: nextHistory } : st
        ),
      })),
    },
  };
}

export function applyStageUpdateInProject(
  project: ProjectData,
  stageId: string,
  patch: StagePatch,
  nextHistory: ChatMessage[]
): ProjectData {
  return {
    ...project,
    roadmap: {
      ...project.roadmap,
      updatedAt: new Date().toISOString(),
      phases: project.roadmap.phases.map((ph) => ({
        ...ph,
        stages: ph.stages.map((st) =>
          st.id === stageId ? { ...st, ...patch, chatHistory: nextHistory } : st
        ),
      })),
    },
  };
}

export function applyReviewResultInProject(
  project: ProjectData,
  targetProjectId: string,
  repoId: string | undefined,
  critique: ProjectCritique,
  issues: IssueItem[],
  commitHash?: string
): ProjectData {
  if (project.id !== targetProjectId) return project;
  // Ignore stale response if user switched repository while review was running
  if (repoId && project.repoId && project.repoId !== repoId) return project;
  const normalizedCritique: ProjectCritique = {
    ...critique,
    commitHash: commitHash || critique.commitHash,
  };
  return {
    ...project,
    review: {
      ...(project.review || { critique: null, issues: [] }),
      critique: normalizedCritique,
      issues,
      audit: project.review?.audit || null,
      lastCheckedCommit: commitHash || project.review?.lastCheckedCommit,
      lastReviewedCommit: commitHash || project.review?.lastReviewedCommit,
      lastReviewedRepoId: repoId || project.review?.lastReviewedRepoId,
    },
    updatedAt: new Date().toISOString(),
  };
}

interface UseProjectManagerOptions {
  showToast: (text: string, tone?: 'ok' | 'err') => void;
}

export function useProjectManager({ showToast }: UseProjectManagerOptions) {
  const [projects, setProjects] = useState<ProjectData[]>(() => [createDefaultProject()]);
  const [activeProjectId, setActiveProjectId] = useState<string>('proj_default');
  const projectsRef = useRef(projects);

  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  const stats = useMemo(
    () => getRoadmapStats(activeProject.roadmap),
    [activeProject.roadmap]
  );

  const updateProjectById = useCallback(
    (targetId: string, updater: (prev: ProjectData) => ProjectData) => {
      setProjects((prev) =>
        prev.map((p) =>
          p.id === targetId
            ? { ...updater(p), updatedAt: new Date().toISOString() }
            : p
        )
      );
    },
    []
  );

  const updateActiveProject = useCallback(
    (updater: (prev: ProjectData) => ProjectData) => {
      updateProjectById(activeProject.id, updater);
    },
    [activeProject.id, updateProjectById]
  );

  const handleToggleStageDone = useCallback(
    (phaseId: string, stageId: string) => {
      updateActiveProject((p) => toggleStageDoneInProject(p, phaseId, stageId));
    },
    [updateActiveProject]
  );

  const handleMarkStageDone = useCallback(
    (phaseId: string, stageId: string, note?: string) => {
      updateActiveProject((p) => markStageDoneInProject(p, phaseId, stageId, note));
    },
    [updateActiveProject]
  );

  const handleMarkIssueResolved = useCallback(
    (issueId: string, note?: string) => {
      updateActiveProject((p) => markIssueResolvedInProject(p, issueId, note));
    },
    [updateActiveProject]
  );

  const handleSaveStageHistory = useCallback(
    (stageId: string, nextHistory: ChatMessage[]) => {
      updateActiveProject((p) => saveStageHistoryInProject(p, stageId, nextHistory));
    },
    [updateActiveProject]
  );

  const handleApplyStageUpdate = useCallback(
    (stageId: string, patch: StagePatch, nextHistory: ChatMessage[]) => {
      updateActiveProject((p) => applyStageUpdateInProject(p, stageId, patch, nextHistory));
      showToast('تغییرات هوش مصنوعی روی مرحله اعمال شد.');
    },
    [updateActiveProject, showToast]
  );

  const handleReviewCompleted = useCallback(
    (
      targetProjectId: string,
      repoId: string | undefined,
      critique: ProjectCritique,
      issues: IssueItem[],
      commitHash?: string
    ) => {
      setProjects((prev) =>
        prev.map((p) =>
          applyReviewResultInProject(p, targetProjectId, repoId, critique, issues, commitHash)
        )
      );
      showToast(repoId ? 'نقد و بررسی کامل پروژه انجام شد.' : 'نقد هدف، ایده‌ها و نقشه راه انجام شد.');
    },
    [showToast]
  );

  return {
    projects,
    setProjects,
    activeProjectId,
    setActiveProjectId,
    activeProject,
    projectsRef,
    stats,
    updateProjectById,
    updateActiveProject,
    handleToggleStageDone,
    handleMarkStageDone,
    handleMarkIssueResolved,
    handleSaveStageHistory,
    handleApplyStageUpdate,
    handleReviewCompleted,
  };
}
