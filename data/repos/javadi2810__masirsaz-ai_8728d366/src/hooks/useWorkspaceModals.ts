'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CommitChangedFile,
  ProjectData,
  RoadmapPhase,
  StageItem,
} from '@/types';

export interface RefineTarget {
  phaseId: string;
  stageId: string;
}

export interface EditStageTarget {
  phase: RoadmapPhase;
  stage: StageItem | null;
}

export interface PendingEditorPrompt {
  title: string;
  prompt: string;
  phaseId?: string;
  stageId?: string;
  issueId?: string;
  designIssueId?: string;
  backendSectionId?: string;
}

export interface PendingPullRisk {
  project: ProjectData;
  repoId: string;
  modifiedFiles: CommitChangedFile[];
  source: 'quick' | 'sidebar';
  opts?: { silent?: boolean; skipAutoSync?: boolean };
}

/**
 * Centralizes workspace modal, drawer, overlay, filter, and editor visibility state
 * so MasirSazApp stays focused on orchestration rather than dozens of loose useState hooks.
 */
export function useWorkspaceModals() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [siteGuideOpen, setSiteGuideOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('register');
  const [showSyncReport, setShowSyncReport] = useState(false);

  const [refineTarget, setRefineTarget] = useState<RefineTarget | null>(null);
  const [refineIssueId, setRefineIssueId] = useState<string | null>(null);
  const [refineIdeaId, setRefineIdeaId] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<EditStageTarget | null>(null);

  const [focusIdeaId, setFocusIdeaId] = useState<string | null>(null);
  const [roadmapIdeaFilter, setRoadmapIdeaFilter] = useState<number | null>(null);

  const [sidebarRepoSearch, setSidebarRepoSearch] = useState('');
  const [projectSwitcherOpen, setProjectSwitcherOpen] = useState(false);
  const [openSidebarMenuId, setOpenSidebarMenuId] = useState<string | null>(null);
  const [repoBarExpanded, setRepoBarExpanded] = useState(false);

  const [codeEditorOpen, setCodeEditorOpen] = useState(false);
  const codeEditorOpenRef = useRef(false);
  useEffect(() => {
    codeEditorOpenRef.current = codeEditorOpen;
  }, [codeEditorOpen]);

  const [pendingEditorPrompt, setPendingEditorPrompt] = useState<PendingEditorPrompt | null>(null);
  const [pendingPullRisk, setPendingPullRisk] = useState<PendingPullRisk | null>(null);
  const [confirmingPullRisk, setConfirmingPullRisk] = useState(false);

  const handleClearFocusIdea = useCallback(() => setFocusIdeaId(null), []);
  const handleClearRoadmapIdeaFilter = useCallback(() => setRoadmapIdeaFilter(null), []);

  const openAuthModal = useCallback((mode: 'login' | 'register') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
    setMobileMenuOpen(false);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const toggleCodeEditor = useCallback(() => {
    setCodeEditorOpen((v) => !v);
    setMobileMenuOpen(false);
  }, []);

  const openProjectSwitcher = useCallback(() => {
    setSidebarRepoSearch('');
    setProjectSwitcherOpen(true);
  }, []);

  const openNewProjectModal = useCallback(() => {
    setNewProjectOpen(true);
    setProjectSwitcherOpen(false);
    setMobileMenuOpen(false);
  }, []);

  const openSiteGuideModal = useCallback(() => {
    setSiteGuideOpen(true);
    setMobileMenuOpen(false);
  }, []);

  const resetProjectOverlays = useCallback(() => {
    setProjectSwitcherOpen(false);
    setMobileMenuOpen(false);
    setRefineTarget(null);
    setRefineIssueId(null);
    setRefineIdeaId(null);
    setEditTarget(null);
    setFocusIdeaId(null);
    setRoadmapIdeaFilter(null);
    setShowSyncReport(false);
  }, []);

  return {
    mobileMenuOpen,
    setMobileMenuOpen,
    newProjectOpen,
    setNewProjectOpen,
    siteGuideOpen,
    setSiteGuideOpen,
    authModalOpen,
    setAuthModalOpen,
    authModalMode,
    setAuthModalMode,
    showSyncReport,
    setShowSyncReport,
    refineTarget,
    setRefineTarget,
    refineIssueId,
    setRefineIssueId,
    refineIdeaId,
    setRefineIdeaId,
    editTarget,
    setEditTarget,
    focusIdeaId,
    setFocusIdeaId,
    roadmapIdeaFilter,
    setRoadmapIdeaFilter,
    sidebarRepoSearch,
    setSidebarRepoSearch,
    projectSwitcherOpen,
    setProjectSwitcherOpen,
    openSidebarMenuId,
    setOpenSidebarMenuId,
    repoBarExpanded,
    setRepoBarExpanded,
    codeEditorOpen,
    setCodeEditorOpen,
    codeEditorOpenRef,
    pendingEditorPrompt,
    setPendingEditorPrompt,
    pendingPullRisk,
    setPendingPullRisk,
    confirmingPullRisk,
    setConfirmingPullRisk,
    handleClearFocusIdea,
    handleClearRoadmapIdeaFilter,
    openAuthModal,
    closeAuthModal,
    toggleCodeEditor,
    openProjectSwitcher,
    openNewProjectModal,
    openSiteGuideModal,
    resetProjectOverlays,
  };
}
