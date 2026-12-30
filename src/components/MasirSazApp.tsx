'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveTab,
  AISettings,
  AuditSuggestedIdea,
  AuthUser,
  ChatMessage,
  CommitChangedFile,
  GoalItem,
  IdeaItem,
  IssueItem,
  PriorityLevel,
  ProjectCritique,
  ProjectData,
  ProjectRoadmap,
  RepoSummary,
  RoadmapPhase,
  StageItem,
  SyncReport,
} from '@/types';
import { useProjectManager } from '@/hooks/useProjectManager';
import { useWorkspaceModals } from '@/hooks/useWorkspaceModals';
import {
  checkRepoUpdatesApi,
  cloneRepoApi,
  createScratchWorkspaceApi,
  deleteRepoApi,
  fetchClonedRepos,
  fetchHealth,
  generateRoadmapApi,
  linkIdeasToRoadmapApi,
  PullBlockedByLocalChangesError,
  pullRepoApi,
  reviewProjectApi,
  runFinalAuditApi,
  syncAfterPullApi,
  type RemoteUpdateStatus,
} from '@/lib/api';
import {
  createDefaultProject,
  DEFAULT_AI_SETTINGS,
  getNextIdeaNumber,
  loadActiveProjectIdAsync,
  loadAISettingsAsync,
  loadProjectsAsync,
  loadThemeAsync,
  makeId,
  normalizeIdeaNumbers,
  saveActiveProjectIdAsync,
  saveAISettingsAsync,
  saveAutoPullEnabledAsync,
  saveProjectsAsync,
  saveThemeAsync,
} from '@/lib/storage';
import { RoadmapView } from '@/components/RoadmapView';
import { ReviewView } from '@/components/ReviewView';
import { EditorSkillsView } from '@/components/EditorSkillsView';
import { IdeasView } from '@/components/IdeasView';
import { ChatView } from '@/components/ChatView';
import { RepoView } from '@/components/RepoView';
import { SettingsView } from '@/components/SettingsView';
import { StageRefineDrawer } from '@/components/StageRefineDrawer';
import { IssueRefineDrawer } from '@/components/IssueRefineDrawer';
import { IdeaRefineDrawer } from '@/components/IdeaRefineDrawer';
import { StageEditModal } from '@/components/StageEditModal';
import { NewProjectModal } from '@/components/NewProjectModal';
import { SiteGuideModal } from '@/components/SiteGuideModal';
import { AuthModal } from '@/components/AuthModal';
import { AICodeEditorWorkspace } from '@/components/editor/AICodeEditorWorkspace';
import { PullRiskModal } from '@/components/repo/PullRiskModal';
import { AIModeProvider } from '@/components/settings/AIModeContext';
import { NAV_ITEMS } from '@/components/app/navItems';
import { AppSidebar, type RepoSyncMap } from '@/components/app/AppSidebar';
import { AppTopBar } from '@/components/app/AppTopBar';
import { ActiveRepoBar } from '@/components/app/ActiveRepoBar';
import { SyncReportBanner } from '@/components/app/SyncReportBanner';
import { ProjectsSwitcherModal } from '@/components/app/ProjectsSwitcherModal';
import { MobileBottomNav } from '@/components/app/MobileBottomNav';
import { logoutAccountApi, saveUserProjectsApi } from '@/lib/authApi';

export function MasirSazApp() {
  const [hydrated, setHydrated] = useState(false);
  const toastTimerRef = useRef<number | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const showToast = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({ text, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const {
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
  } = useProjectManager({ showToast });

  const [activeTab, setActiveTab] = useState<ActiveTab>('roadmap');
  const [requestedReviewSubTab, setRequestedReviewSubTab] = useState<{
    tab: 'architecture' | 'design' | 'browser' | 'backend' | 'monetization';
    nonce: number;
  } | null>(null);
  const [aiSettings, setAISettings] = useState<AISettings>(() => ({ ...DEFAULT_AI_SETTINGS }));
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  useEffect(() => {
    let cancelled = false;
    try {
      const requestedTab = new URLSearchParams(window.location.search).get('tab');
      if (
        requestedTab === 'roadmap' ||
        requestedTab === 'review' ||
        requestedTab === 'design' ||
        requestedTab === 'ideas' ||
        requestedTab === 'chat' ||
        requestedTab === 'repo' ||
        requestedTab === 'settings'
      ) {
        setActiveTab(requestedTab);
      }
    } catch (err) {
      console.warn('[MasirSazApp] invalid URL tab parameter:', err);
    }

    void (async () => {
      try {
        const [loadedProjects, loadedSettings, loadedTheme] =
          await Promise.all([
            loadProjectsAsync(),
            loadAISettingsAsync(),
            loadThemeAsync(),
          ]);
        if (cancelled) return;
        const loadedActiveId = await loadActiveProjectIdAsync(loadedProjects);
        if (cancelled) return;

        setProjects(loadedProjects);
        setActiveProjectId(loadedActiveId);
        setAISettings(loadedSettings);
        setTheme(loadedTheme);
      } catch (err) {
        console.warn('[MasirSazApp] async storage hydration failed:', err);
      } finally {
        if (!cancelled) {
          setHydrated(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [setActiveProjectId, setProjects]);
  const [hasServerGeminiKey, setHasServerGeminiKey] = useState(true);
  const {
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
  } = useWorkspaceModals();
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [accountSyncState, setAccountSyncState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const skipNextAccountSyncRef = useRef(false);
  const [quickPullingIds, setQuickPullingIds] = useState<Record<string, boolean>>({});
  const [syncingProjectIds, setSyncingProjectIds] = useState<Record<string, boolean>>({});
  const [reviewLoadingIds, setReviewLoadingIds] = useState<Record<string, boolean>>({});
  const [reviewErrorsById, setReviewErrorsById] = useState<Record<string, string>>({});
  const [auditLoadingIds, setAuditLoadingIds] = useState<Record<string, boolean>>({});
  const [auditErrorsById, setAuditErrorsById] = useState<Record<string, string>>({});
  const [repoSyncStatuses, setRepoSyncStatuses] = useState<RepoSyncMap>({});
  const [checkingAllRepos, setCheckingAllRepos] = useState(false);
  const [pullingProjectIds, setPullingProjectIds] = useState<Record<string, boolean>>({});
  const [pullingAllRepos, setPullingAllRepos] = useState(false);
  const aiSettingsRef = useRef(aiSettings);
  const checkingReposRef = useRef(false);
  const pullingIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    aiSettingsRef.current = aiSettings;
  }, [aiSettings]);
  useEffect(() => {
    if (hydrated) {
      void saveAutoPullEnabledAsync(false);
    }
  }, [hydrated]);
  const autoReviewAttemptSetRef = useRef<Set<string>>(new Set());
  const reviewInFlightSetRef = useRef<Set<string>>(new Set());
  const [linkingIdeaIds, setLinkingIdeaIds] = useState<Record<string, boolean>>({});
  const [generatingRoadmapIds, setGeneratingRoadmapIds] = useState<Record<string, boolean>>({});
  const [pendingAutoClone, setPendingAutoClone] = useState<{
    projectId: string;
    url: string;
  } | null>(null);

  const handleChangeAISettings = useCallback(
    (next: AISettings): boolean => {
      aiSettingsRef.current = next;
      setAISettings(next);
      void saveAISettingsAsync(next).then((ok) => {
        if (!ok) {
          showToast('ذخیره تنظیمات هوش مصنوعی با خطا مواجه شد؛ نسخه موقت در حافظه نگهداری شد.', 'err');
        }
      });
      return true;
    },
    [showToast]
  );

  // Persist guest projects asynchronously to IndexedDB (no size truncation)
  useEffect(() => {
    if (!hydrated) return;
    if (authUser) {
      if (skipNextAccountSyncRef.current) {
        skipNextAccountSyncRef.current = false;
        return;
      }
      setAccountSyncState('saving');
      const timer = window.setTimeout(() => {
        void saveUserProjectsApi(projects)
          .then(() => setAccountSyncState('saved'))
          .catch(() => setAccountSyncState('error'));
      }, 1200);
      return () => window.clearTimeout(timer);
    }

    const timer = window.setTimeout(() => {
      void saveProjectsAsync(projects).then((ok) => {
        if (!ok) {
          showToast(
            'ذخیره پایدار در مرورگر با خطا مواجه شد؛ تغییرات به‌صورت موقت در حافظه نگهداری می‌شوند.',
            'err'
          );
        }
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [projects, hydrated, authUser, showToast]);

  // Flush latest guest projects when the tab is hidden or closed
  useEffect(() => {
    if (!hydrated || authUser) return;
    const flushProjects = () => {
      void saveProjectsAsync(projectsRef.current);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushProjects();
    };
    window.addEventListener('pagehide', flushProjects);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushProjects);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hydrated, authUser, projectsRef]);

  const handleAuthenticated = useCallback(
    (payload: { user: AuthUser; projects: ProjectData[]; mode: 'login' | 'register' }) => {
      skipNextAccountSyncRef.current = true;
      setAuthUser(payload.user);
      setAccountSyncState('saved');
      const nextProjects =
        Array.isArray(payload.projects) && payload.projects.length > 0
          ? payload.projects
          : [createDefaultProject()];
      setProjects(nextProjects);
      setActiveProjectId(nextProjects[0].id);
      showToast(
        payload.mode === 'register'
          ? `خوش آمدی ${payload.user.name}! حساب کاربری تو ساخته شد.`
          : `خوش آمدی ${payload.user.name}! وارد حسابت شدی.`
      );
    },
    []
  );

  const handleLogout = useCallback(async () => {
    await logoutAccountApi();
    setAuthUser(null);
    setAccountSyncState('idle');
    const guestProjects = await loadProjectsAsync();
    setProjects(guestProjects);
    setActiveProjectId(await loadActiveProjectIdAsync(guestProjects));
    showToast('از حساب کاربری خارج شدی.');
  }, [setActiveProjectId, setProjects, showToast]);

  useEffect(() => {
    if (!hydrated) return;
    void saveActiveProjectIdAsync(activeProjectId);
  }, [activeProjectId, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    void saveAISettingsAsync(aiSettings);
  }, [aiSettings, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    void saveThemeAsync(theme);
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme, hydrated]);

  const lastStatusCheckAtRef = useRef<number>(0);

  const checkProjectsGitHubStatus = useCallback(
    async (list?: ProjectData[], opts?: { quiet?: boolean; force?: boolean }) => {
      if (checkingReposRef.current) return;
      if (opts?.quiet && !opts?.force) {
        if (Date.now() - lastStatusCheckAtRef.current < 30_000) return;
      }
      const targets = (list || projectsRef.current).filter((p) => Boolean(p.repoId));
      if (targets.length === 0) return;

      lastStatusCheckAtRef.current = Date.now();
      checkingReposRef.current = true;
      if (!opts?.quiet) {
        setCheckingAllRepos(true);
        setRepoSyncStatuses((prev) => {
          const next = { ...prev };
          for (const p of targets) {
            if (p.repoId) {
              next[p.repoId] = { ...next[p.repoId], state: 'checking' };
            }
          }
          return next;
        });
      }

      try {
        await Promise.all(
          targets.map(async (p) => {
            const rid = p.repoId!;
            if (pullingIdsRef.current.has(p.id)) return;
            try {
              const st = await checkRepoUpdatesApi(rid, aiSettingsRef.current, {
                force: Boolean(!opts?.quiet || opts?.force),
              });
              const hasLocalChanges = (st.localModifiedCount ?? 0) > 0;
              // Automatic pull is permanently disabled — pull runs only when the user explicitly requests it.
              const nextState = st.hasUpdates || hasLocalChanges ? 'needs_pull' : 'synced';
              setRepoSyncStatuses((prev) => {
                const curr = prev[rid];
                if (
                  curr &&
                  curr.state === nextState &&
                  !curr.error &&
                  curr.status?.localHash === st.localHash &&
                  curr.status?.remoteHash === st.remoteHash &&
                  curr.status?.hasUpdates === st.hasUpdates &&
                  (curr.status?.localModifiedCount ?? 0) === (st.localModifiedCount ?? 0)
                ) {
                  return prev;
                }
                return {
                  ...prev,
                  [rid]: {
                    state: nextState,
                    status: st,
                  },
                };
              });
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : 'خطا در بررسی گیت‌هاب';
              setRepoSyncStatuses((prev) => {
                const curr = prev[rid];
                if (curr && curr.state === 'error' && curr.error === errMsg) {
                  return prev;
                }
                return {
                  ...prev,
                  [rid]: {
                    state: 'error',
                    error: errMsg,
                  },
                };
              });
            }
          })
        );
      } finally {
        checkingReposRef.current = false;
        if (!opts?.quiet) {
          setCheckingAllRepos(false);
        }
      }
    },
    []
  );

  // Initial server health & already-cloned repos sync
  useEffect(() => {
    fetchHealth()
      .then((h) => setHasServerGeminiKey(h.hasServerGeminiKey))
      .catch(() => {});

    fetchClonedRepos()
      .then(({ repos }) => {
        if (!repos.length) return;
        const prev = projectsRef.current;
        const matchedRepoIds = new Set<string>();
        const updated = prev.map((p) => {
          const match = repos.find(
            (r) =>
              (p.repoId && r.id === p.repoId) ||
              (p.repoUrl && r.url.toLowerCase() === p.repoUrl.toLowerCase())
          );
          if (!match) return p;
          matchedRepoIds.add(match.id);
          return { ...p, repoId: match.id, repoUrl: match.url, repoMeta: match };
        });

        const unmatchedRepos = repos.filter((r) => !matchedRepoIds.has(r.id));
        let syncedList: ProjectData[] = updated;

        if (unmatchedRepos.length > 0) {
          const now = new Date().toISOString();
          const autoProjects: ProjectData[] = unmatchedRepos.map((r) => ({
            id: `proj_repo_${r.id}`,
            name: r.repo,
            repoUrl: r.url,
            repoId: r.id,
            repoMeta: r,
            ideas: '',
            ideaItems: [],
            roadmap: { summary: '', visionNotes: '', phases: [], updatedAt: now },
            review: {
              critique: null,
              issues: [],
              audit: null,
              monetization: null,
              chatHistory: [],
              monetizationChatHistory: [],
            },
            designReviews: {},
            lastSyncReport: null,
            chatHistory: [],
            createdAt: r.lastSyncedAt || now,
            updatedAt: r.lastSyncedAt || now,
          }));

          // Drop the untouched placeholder default project if real cloned repos exist
          const filtered = updated.filter((p) => {
            if (p.id !== 'proj_default') return true;
            const isEmpty =
              !p.repoId &&
              !p.repoUrl &&
              !p.mainGoal?.trim() &&
              !(p.goals?.length) &&
              !p.ideas.trim() &&
              (p.ideaItems?.length || 0) === 0 &&
              p.roadmap.phases.length === 0 &&
              !p.review?.critique;
            return !isEmpty;
          });

          syncedList = [...filtered, ...autoProjects];
        }

        projectsRef.current = syncedList;
        setProjects(syncedList);
        setActiveProjectId((curr) => {
          if (syncedList.length > 0 && !syncedList.some((p) => p.id === curr)) {
            return syncedList[0].id;
          }
          return curr;
        });

        window.setTimeout(() => {
          void checkProjectsGitHubStatus(syncedList);
        }, 400);
      })
      .catch(() => {});
  }, [checkProjectsGitHubStatus]);

  // Continuously check connected GitHub repos for new commits (every 90s + throttled tab focus)
  useEffect(() => {
    if (!hydrated) return;
    const runCheck = () => {
      if (document.hidden) return;
      void checkProjectsGitHubStatus(undefined, { quiet: true });
    };
    const id = window.setInterval(runCheck, 90_000);
    window.addEventListener('focus', runCheck);
    document.addEventListener('visibilitychange', runCheck);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', runCheck);
      document.removeEventListener('visibilitychange', runCheck);
    };
  }, [hydrated, checkProjectsGitHubStatus]);

  const quickPulling = Boolean(quickPullingIds[activeProject.id]);
  const linkingIdeas = Boolean(linkingIdeaIds[activeProject.id]);
  const generatingRoadmap = Boolean(generatingRoadmapIds[activeProject.id]);
  const syncingAfterPull = Boolean(syncingProjectIds[activeProject.id]);
  const reviewLoading = Boolean(reviewLoadingIds[activeProject.id]);
  const reviewError = reviewErrorsById[activeProject.id] || '';
  const auditLoading = Boolean(auditLoadingIds[activeProject.id]);
  const auditError = auditErrorsById[activeProject.id] || '';

  const handleSelectProject = useCallback(
    (project: ProjectData) => {
      setActiveProjectId(project.id);
      resetProjectOverlays();
      if (project.repoMeta) {
        showToast(`پروژه فعال: ${project.repoMeta.owner}/${project.repoMeta.repo}`);
      } else {
        showToast(`پروژه فعال: ${project.name}`);
      }
    },
    [resetProjectOverlays, setActiveProjectId, showToast]
  );

  // Keep the active/selected repository vertically centered (and first/last fully visible) inside My Projects scroll containers
  useEffect(() => {
    const centerActiveProject = () => {
      const lists = document.querySelectorAll<HTMLElement>('[data-sidebar-projects-list="true"]');
      lists.forEach((container) => {
        const activeRow = container.querySelector<HTMLElement>('[data-active-project="true"]');
        if (!activeRow || container.clientHeight === 0) return;

        if (activeRow === container.firstElementChild) {
          container.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        if (activeRow === container.lastElementChild) {
          container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
          return;
        }

        const containerRect = container.getBoundingClientRect();
        const rowRect = activeRow.getBoundingClientRect();
        const targetScrollTop =
          container.scrollTop +
          (rowRect.top - containerRect.top) -
          (container.clientHeight - rowRect.height) / 2;
        container.scrollTo({
          top: Math.max(0, targetScrollTop),
          behavior: 'smooth',
        });
      });
    };
    const raf = window.requestAnimationFrame(centerActiveProject);
    const timer = window.setTimeout(centerActiveProject, 90);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [activeProjectId, mobileMenuOpen, projectSwitcherOpen, projects.length, hydrated]);

  const runProjectReview = async (
    targetProject: ProjectData,
    opts: { silent?: boolean } = {}
  ) => {
    const repoId = targetProject.repoId;
    const inFlightKey = `${targetProject.id}:${repoId || 'plan'}`;
    if (reviewInFlightSetRef.current.has(inFlightKey)) return;

    const latestCommit = targetProject.repoMeta?.commits?.[0]?.hash || '';
    const lastEditedAt = targetProject.repoMeta?.lastEditedAt || '';
    if (repoId) {
      autoReviewAttemptSetRef.current.add(`${targetProject.id}:${repoId}:${latestCommit}:${lastEditedAt}`);
    }
    reviewInFlightSetRef.current.add(inFlightKey);
    setReviewLoadingIds((prev) => ({ ...prev, [targetProject.id]: true }));
    setReviewErrorsById((prev) => ({ ...prev, [targetProject.id]: '' }));

    try {
      const sameRepo =
        !repoId ||
        !targetProject.review?.lastReviewedRepoId ||
        targetProject.review.lastReviewedRepoId === repoId;
      const existingIssues = sameRepo ? targetProject.review?.issues || [] : [];

      const res = await reviewProjectApi({
        settings: aiSettingsRef.current,
        projectName: targetProject.name,
        mainGoal: targetProject.mainGoal || '',
        goals: targetProject.goals || [],
        ideas: targetProject.ideas,
        ideaItems: targetProject.ideaItems || [],
        roadmap: targetProject.roadmap,
        monetization: targetProject.review?.monetization || null,
        backendAnalysis: targetProject.review?.backendAnalysis || null,
        designReviews: targetProject.designReviews || {},
        lastSyncReport: targetProject.lastSyncReport || null,
        repoId,
        existingIssues,
      });

      const existingResolvedMap = new Map(
        existingIssues
          .filter((i) => i.status === 'resolved')
          .map((i) => [i.title.trim().toLowerCase(), i])
      );

      const normalized: IssueItem[] = (res.issues || []).map((raw) => {
        const key = String(raw.title || '').trim().toLowerCase();
        const prevResolved = existingResolvedMap.get(key);
        const sev: PriorityLevel =
          raw.severity === 'critical' ||
          raw.severity === 'high' ||
          raw.severity === 'medium' ||
          raw.severity === 'low'
            ? raw.severity
            : 'medium';
        return {
          id: raw.id || makeId('issue'),
          title: String(raw.title || 'ایراد بدون عنوان'),
          severity: sev,
          category: String(raw.category || 'عمومی'),
          whyProblem: String(raw.whyProblem || ''),
          solution: String(raw.solution || ''),
          targetFiles: Array.isArray(raw.targetFiles) ? raw.targetFiles : [],
          prompt: String(raw.prompt || ''),
          commitMessage: String(raw.commitMessage || 'fix: resolve reported issue'),
          status: prevResolved ? 'resolved' : raw.status === 'resolved' ? 'resolved' : 'open',
          resolvedNote: prevResolved?.resolvedNote,
          resolvedCommit: prevResolved?.resolvedCommit,
        };
      });

      const resolvedCommitHash = res.headCommitHash || latestCommit || undefined;
      if (repoId) {
        autoReviewAttemptSetRef.current.add(
          `${targetProject.id}:${repoId}:${resolvedCommitHash || latestCommit}:${lastEditedAt}`
        );
      }
      handleReviewCompleted(
        targetProject.id,
        repoId,
        res.critique,
        normalized,
        resolvedCommitHash
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در نقد و بررسی پروژه.';
      setReviewErrorsById((prev) => ({ ...prev, [targetProject.id]: msg }));
      if (!opts.silent) {
        showToast(msg, 'err');
      }
    } finally {
      reviewInFlightSetRef.current.delete(inFlightKey);
      setReviewLoadingIds((prev) => ({ ...prev, [targetProject.id]: false }));
    }
  };

  const handleRunFinalAudit = async () => {
    const repoId = activeProject.repoId;
    const targetProjectId = activeProject.id;
    if (!repoId || auditLoadingIds[targetProjectId]) return;
    setAuditLoadingIds((prev) => ({ ...prev, [targetProjectId]: true }));
    setAuditErrorsById((prev) => ({ ...prev, [targetProjectId]: '' }));
    try {
      const { audit } = await runFinalAuditApi({
        settings: aiSettingsRef.current,
        projectName: activeProject.name,
        ideas: activeProject.ideas,
        ideaItems: activeProject.ideaItems || [],
        roadmap: activeProject.roadmap,
        issues: activeProject.review?.issues || [],
        repoId,
      });
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== targetProjectId) return p;
          if (p.repoId && p.repoId !== repoId) return p;
          const current = p.review || { critique: null, issues: [] };
          return {
            ...p,
            review: { ...current, audit },
            updatedAt: new Date().toISOString(),
          };
        })
      );
      showToast('ممیزی نهایی پروژه و امتیازدهی ستاره‌ای آماده شد.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در بررسی نهایی پروژه.';
      setAuditErrorsById((prev) => ({ ...prev, [targetProjectId]: msg }));
      showToast(msg, 'err');
    } finally {
      setAuditLoadingIds((prev) => ({ ...prev, [targetProjectId]: false }));
    }
  };

  const handleAddSuggestedIdea = (idea: AuditSuggestedIdea) => {
    updateActiveProject((p) => {
      const existing = p.ideaItems || [];
      if (existing.some((i) => i.title.trim().toLowerCase() === idea.title.trim().toLowerCase())) {
        return p;
      }
      const nextItem: IdeaItem = {
        id: makeId('idea'),
        number: getNextIdeaNumber(existing),
        title: idea.title,
        description: idea.description,
        priority: idea.priority,
        status: 'idea',
        createdAt: new Date().toISOString(),
      };
      return { ...p, ideaItems: [nextItem, ...existing] };
    });
    showToast(`ایده «${idea.title}» به لیست ایده‌ها اضافه شد.`);
  };

  const handleAutoLinkIdeasToRoadmap = async () => {
    const targetProject = activeProject;
    const targetProjectId = targetProject.id;
    if (linkingIdeaIds[targetProjectId]) return;
    const ideaItems = normalizeIdeaNumbers(targetProject.ideaItems || []);
    if (ideaItems.length === 0) {
      showToast('ابتدا حداقل یک ایده ثبت کنید.', 'err');
      return;
    }
    const hasStages = (targetProject.roadmap.phases || []).some((ph) => ph.stages.length > 0);
    if (!hasStages) {
      showToast('هنوز مرحله‌ای در نقشه راه وجود ندارد.', 'err');
      return;
    }
    setLinkingIdeaIds((prev) => ({ ...prev, [targetProjectId]: true }));
    try {
      const res = await linkIdeasToRoadmapApi({
        settings: aiSettingsRef.current,
        projectName: targetProject.name,
        ideaItems,
        roadmap: targetProject.roadmap,
      });

      const linkedIdeaIds = new Set<string>();
      const linkedIdeaNums = new Set<number>();
      Object.values(res.links || {}).forEach((entry) => {
        entry.relatedIdeaIds.forEach((id) => linkedIdeaIds.add(id));
        entry.relatedIdeaNumbers.forEach((num) => linkedIdeaNums.add(num));
      });

      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== targetProjectId) return p;
          const nextPhases = (p.roadmap.phases || []).map((ph) => ({
            ...ph,
            stages: (ph.stages || []).map((st) => {
              const link = res.links?.[st.id];
              if (!link) return st;
              return {
                ...st,
                relatedIdeaIds: link.relatedIdeaIds,
                relatedIdeaNumbers: link.relatedIdeaNumbers,
              };
            }),
          }));
          const nextIdeas = normalizeIdeaNumbers(p.ideaItems || []).map((item) => {
            if (item.status === 'done') return item;
            const isLinked =
              linkedIdeaIds.has(item.id) ||
              (typeof item.number === 'number' && linkedIdeaNums.has(item.number));
            return isLinked ? { ...item, status: 'planned' as const } : item;
          });
          return {
            ...p,
            roadmap: {
              ...p.roadmap,
              phases: nextPhases,
              updatedAt: new Date().toISOString(),
            },
            ideaItems: nextIdeas,
            updatedAt: new Date().toISOString(),
          };
        })
      );

      if (res.missingIdeaNumbers.length > 0) {
        showToast(
          `${res.linkedStageCount} مرحله متصل شد. ایده${res.missingIdeaNumbers.length > 1 ? 'های' : ''} ${res.missingIdeaNumbers.map((n) => `#${n}`).join('، ')} هنوز مرحله‌ای ندارند.`
        );
      } else {
        showToast(`همه ایده‌ها به ${res.linkedStageCount} مرحله نقشه راه متصل شدند.`);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'خطا در اتصال خودکار مراحل به ایده‌ها.',
        'err'
      );
    } finally {
      setLinkingIdeaIds((prev) => ({ ...prev, [targetProjectId]: false }));
    }
  };

  const handleGenerateRoadmapFromGoals = async (mode: 'create' | 'update') => {
    const targetProject = activeProject;
    const targetProjectId = targetProject.id;
    if (generatingRoadmapIds[targetProjectId]) return;
    const goals = targetProject.goals || [];
    const ideaItems = normalizeIdeaNumbers(targetProject.ideaItems || []);
    const mainGoal = (targetProject.mainGoal || '').trim();
    const goalChatHistory = targetProject.goalChatHistory || [];
    const ideasChatHistory = targetProject.ideasChatHistory || [];
    if (
      !mainGoal &&
      goals.length === 0 &&
      ideaItems.length === 0 &&
      goalChatHistory.length === 0 &&
      ideasChatHistory.length === 0 &&
      !targetProject.ideas.trim() &&
      !targetProject.repoId
    ) {
      showToast('ابتدا هدف اصلی، یا حداقل یک ایده یا ریپازیتوری اضافه کنید.', 'err');
      return;
    }
    setGeneratingRoadmapIds((prev) => ({ ...prev, [targetProjectId]: true }));
    try {
      const res = await generateRoadmapApi({
        settings: aiSettingsRef.current,
        projectName: targetProject.name,
        mainGoal,
        ideas: targetProject.ideas,
        goals,
        ideaItems,
        goalChatHistory: goalChatHistory.map((m) => ({ role: m.role, content: m.content })),
        ideasChatHistory: ideasChatHistory.map((m) => ({ role: m.role, content: m.content })),
        repoId: targetProject.repoId,
        mode,
        currentRoadmap: mode === 'update' ? targetProject.roadmap : undefined,
        review: targetProject.review || null,
        designReviews: targetProject.designReviews || {},
        editorSkills: targetProject.editorSkills || [],
      });
      const nextRoadmap: ProjectRoadmap = {
        summary: res.roadmap.summary || targetProject.roadmap.summary,
        visionNotes: res.roadmap.visionNotes || targetProject.roadmap.visionNotes,
        targetStack: Array.isArray(res.roadmap.targetStack)
          ? res.roadmap.targetStack
          : targetProject.roadmap.targetStack,
        activeSkills: Array.isArray(res.roadmap.activeSkills)
          ? res.roadmap.activeSkills
          : targetProject.roadmap.activeSkills,
        goalRequirements: Array.isArray(res.roadmap.goalRequirements)
          ? res.roadmap.goalRequirements
          : undefined,
        phases: (res.roadmap.phases || []).map((p, pi) => ({
          id: p.id || `phase-${pi + 1}`,
          title: p.title || `فاز ${pi + 1}`,
          description: p.description || '',
          stages: (p.stages || []).map((s, si) => ({
            id: s.id || `stage-${pi + 1}-${si + 1}`,
            title: s.title || `مرحله ${si + 1}`,
            description: s.description || '',
            priority: s.priority,
            acceptanceCriteria: Array.isArray(s.acceptanceCriteria) ? s.acceptanceCriteria : [],
            targetFiles: Array.isArray(s.targetFiles) ? s.targetFiles : [],
            prompt: s.prompt || '',
            commitMessage: s.commitMessage || 'feat: update implementation',
            done: Boolean(s.done),
            aiTask: typeof s.aiTask === 'string' ? s.aiTask : undefined,
            userTask: typeof s.userTask === 'string' ? s.userTask : undefined,
            stackTags: Array.isArray(s.stackTags) ? s.stackTags : undefined,
            skillsUsed: Array.isArray(s.skillsUsed) ? s.skillsUsed : undefined,
            relatedGoalIds: Array.isArray(s.relatedGoalIds) ? s.relatedGoalIds : [],
            relatedIdeaIds: Array.isArray(s.relatedIdeaIds) ? s.relatedIdeaIds : [],
            relatedIdeaNumbers: Array.isArray(s.relatedIdeaNumbers) ? s.relatedIdeaNumbers : [],
          })),
        })),
        updatedAt: new Date().toISOString(),
      };
      updateProjectById(targetProject.id, (p) => {
        const plannedIds = new Set<string>();
        const plannedNums = new Set<number>();
        for (const ph of nextRoadmap.phases || []) {
          for (const st of ph.stages || []) {
            for (const id of st.relatedIdeaIds || []) plannedIds.add(id);
            for (const num of st.relatedIdeaNumbers || []) plannedNums.add(num);
          }
        }
        const nextIdeaItems = (p.ideaItems || []).map((item) => {
          if (item.status === 'done') return item;
          const isLinked =
            plannedIds.has(item.id) ||
            (typeof item.number === 'number' && plannedNums.has(item.number));
          return isLinked ? { ...item, status: 'planned' as const } : item;
        });
        return { ...p, roadmap: nextRoadmap, ideaItems: nextIdeaItems };
      });
      showToast(
        mode === 'update'
          ? 'نقشه راه بر اساس اهداف و ایده‌های جدید به‌روزرسانی شد.'
          : 'نقشه راه کامل پروژه از صفر ساخته شد!'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'خطا در ساخت نقشه راه.', 'err');
    } finally {
      setGeneratingRoadmapIds((prev) => ({ ...prev, [targetProjectId]: false }));
    }
  };

  const handleToggleIssueResolved = (issueId: string) => {
    updateActiveProject((p) => {
      const current = p.review || { critique: null, issues: [] };
      return {
        ...p,
        review: {
          ...current,
          issues: current.issues.map((item) =>
            item.id === issueId
              ? { ...item, status: item.status === 'resolved' ? 'open' : 'resolved' }
              : item
          ),
        },
      };
    });
  };

  const handleDeleteIssue = (issueId: string) => {
    updateActiveProject((p) => {
      const current = p.review || { critique: null, issues: [] };
      return {
        ...p,
        review: {
          ...current,
          issues: current.issues.filter((i) => i.id !== issueId),
        },
      };
    });
    showToast('ایراد حذف شد.');
  };

  const handleSaveIssueHistory = (issueId: string, nextHistory: ChatMessage[]) => {
    updateActiveProject((p) => {
      const current = p.review || { critique: null, issues: [] };
      return {
        ...p,
        review: {
          ...current,
          issues: current.issues.map((i) =>
            i.id === issueId ? { ...i, chatHistory: nextHistory } : i
          ),
        },
      };
    });
  };

  const handleApplyIssueUpdate = (
    issueId: string,
    patch: Partial<
      Pick<
        IssueItem,
        | 'title'
        | 'severity'
        | 'category'
        | 'whyProblem'
        | 'solution'
        | 'targetFiles'
        | 'prompt'
        | 'commitMessage'
      >
    >,
    nextHistory: ChatMessage[]
  ) => {
    updateActiveProject((p) => {
      const current = p.review || { critique: null, issues: [] };
      return {
        ...p,
        review: {
          ...current,
          issues: current.issues.map((i) =>
            i.id === issueId ? { ...i, ...patch, chatHistory: nextHistory } : i
          ),
        },
      };
    });
    showToast('پیشنهاد هوش مصنوعی روی ایراد اعمال شد.');
  };

  const handleSaveIdeaHistory = (ideaId: string, nextHistory: ChatMessage[]) => {
    updateActiveProject((p) => ({
      ...p,
      ideaItems: (p.ideaItems || []).map((item) =>
        item.id === ideaId ? { ...item, chatHistory: nextHistory } : item
      ),
    }));
  };

  const handleApplyIdeaUpdate = (
    ideaId: string,
    patch: Partial<
      Pick<
        IdeaItem,
        'title' | 'description' | 'priority' | 'prompt' | 'targetFiles' | 'commitMessage'
      >
    >,
    nextHistory?: ChatMessage[]
  ) => {
    updateActiveProject((p) => ({
      ...p,
      ideaItems: (p.ideaItems || []).map((item) =>
        item.id === ideaId
          ? {
              ...item,
              ...patch,
              ...(nextHistory ? { chatHistory: nextHistory } : {}),
            }
          : item
      ),
    }));
    showToast(nextHistory ? 'پیشنهاد هوش مصنوعی روی ایده اعمال شد.' : 'پرامپت ایده ذخیره شد.');
  };

  const handleAddIdeaToRoadmap = (idea: IdeaItem) => {
    const ideaNum = typeof idea.number === 'number' && idea.number > 0 ? idea.number : undefined;
    const defaultPrompt =
      idea.prompt?.trim() ||
      `این ایده را در پروژه «${activeProject.name}» پیاده‌سازی کن:\nعنوان: ${idea.title}\n${idea.description ? `توضیح: ${idea.description}\n` : ''}\nلطفاً ساختار فایل‌ها، فرانت‌اند، بک‌اند (در صورت نیاز)، نکات امنیتی و تست نهایی را کامل اجرا کن.`;

    updateActiveProject((p) => {
      const phases = p.roadmap.phases || [];
      const newStage: StageItem = {
        id: makeId('stage'),
        title: idea.title,
        description:
          idea.description ||
          `پیاده‌سازی ایده${ideaNum ? ` #${ideaNum}` : ''}: ${idea.title}`,
        priority: idea.priority,
        acceptanceCriteria: [
          `ایده «${idea.title}» کامل پیاده‌سازی و بدون خطا اجرا شود.`,
        ],
        targetFiles: Array.isArray(idea.targetFiles) ? idea.targetFiles : [],
        prompt: defaultPrompt,
        commitMessage: idea.commitMessage || 'feat: implement idea',
        done: false,
        relatedIdeaIds: [idea.id],
        relatedIdeaNumbers: ideaNum ? [ideaNum] : [],
      };

      const nextPhases: RoadmapPhase[] =
        phases.length > 0
          ? phases.map((ph, idx) =>
              idx === 0 ? { ...ph, stages: [...ph.stages, newStage] } : ph
            )
          : [
              {
                id: makeId('phase'),
                title: 'فاز ۱: اجرای ایده‌ها و ویژگی‌های اصلی',
                description: 'مراحلی که مستقیم از لیست ایده‌ها به نقشه راه اضافه شده‌اند.',
                stages: [newStage],
              },
            ];

      const nextIdeas: IdeaItem[] = (p.ideaItems || []).map((item) =>
        item.id === idea.id && item.status !== 'done'
          ? { ...item, status: 'planned' as const }
          : item
      );

      return {
        ...p,
        roadmap: {
          ...p.roadmap,
          phases: nextPhases,
          updatedAt: new Date().toISOString(),
        },
        ideaItems: nextIdeas,
      };
    });
    showToast(`ایده «${idea.title}» به نقشه راه اضافه شد.`);
  };

  const handleToggleMonetizationStepDone = (stepId: string) => {
    updateActiveProject((p) => {
      const currentReview = p.review || { critique: null, issues: [] };
      const mon = currentReview.monetization;
      if (!mon) return p;
      return {
        ...p,
        review: {
          ...currentReview,
          monetization: {
            ...mon,
            actionPlan: (mon.actionPlan || []).map((st) =>
              st.id === stepId ? { ...st, done: !st.done } : st
            ),
          },
        },
      };
    });
  };

  const handleSyncAfterPull = async (targetOverride?: ProjectData) => {
    const targetProject = targetOverride || activeProject;
    if (!targetProject.repoId || syncingProjectIds[targetProject.id]) {
      if (!targetProject.repoId) {
        setActiveTab('repo');
        showToast('ابتدا ریپازیتوری را کلون کن.', 'err');
      }
      return;
    }

    setSyncingProjectIds((prev) => ({ ...prev, [targetProject.id]: true }));
    try {
      const { report } = await syncAfterPullApi({
        settings: aiSettingsRef.current,
        projectName: targetProject.name,
        repoId: targetProject.repoId,
        roadmap: targetProject.roadmap,
        ideaItems: targetProject.ideaItems || [],
        issues: targetProject.review?.issues || [],
        monetizationSteps: targetProject.review?.monetization?.actionPlan || [],
      });

      const doneStageMap = new Map(report.completedStageIds.map((x) => [x.id, x.note]));
      const doneIdeaMap = new Map(report.completedIdeaIds.map((x) => [x.id, x.note]));
      const resolvedIssueMap = new Map(report.resolvedIssueIds.map((x) => [x.id, x]));
      const doneMonSteps = report.completedMonetizationStepIds || [];
      const doneMonStepMap = new Map(doneMonSteps.map((x) => [x.id, x]));

      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== targetProject.id) return p;

          const nextPhases = p.roadmap.phases.map((ph) => ({
            ...ph,
            stages: ph.stages.map((st) => {
              const note = doneStageMap.get(st.id);
              if (!note) return st;
              return { ...st, done: true, autoChecked: true, autoNote: note };
            }),
          }));

          const nextIdeas: IdeaItem[] = (p.ideaItems || []).map((idea) => {
            const note = doneIdeaMap.get(idea.id);
            if (!note) return idea;
            return { ...idea, status: 'done', autoChecked: true, autoNote: note };
          });

          const currentReview = p.review || { critique: null, issues: [] };
          const updatedIssues: IssueItem[] = currentReview.issues.map((issue) => {
            const found = resolvedIssueMap.get(issue.id);
            if (!found) return issue;
            return {
              ...issue,
              status: 'resolved',
              resolvedNote: found.note,
              resolvedCommit: found.commit || report.commitHash,
            };
          });

          const updatedMonetization = currentReview.monetization
            ? {
                ...currentReview.monetization,
                actionPlan: (currentReview.monetization.actionPlan || []).map((step) => {
                  const found = doneMonStepMap.get(step.id);
                  if (!found) return step;
                  return {
                    ...step,
                    done: true,
                    autoChecked: true,
                    autoNote: found.note,
                    resolvedCommit: found.commit || report.commitHash,
                  };
                }),
              }
            : currentReview.monetization;

          const existingTitles = new Set(updatedIssues.map((i) => i.title.trim().toLowerCase()));
          const appendedIssues: IssueItem[] = (report.newIssues || [])
            .filter((ni) => ni.title && !existingTitles.has(ni.title.trim().toLowerCase()))
            .map((ni) => {
              const sev: PriorityLevel =
                ni.severity === 'critical' ||
                ni.severity === 'high' ||
                ni.severity === 'medium' ||
                ni.severity === 'low'
                  ? ni.severity
                  : 'medium';
              return {
                id: makeId('issue'),
                title: ni.title,
                severity: sev,
                category: ni.category || 'باگ',
                whyProblem: ni.whyProblem || '',
                solution: ni.solution || '',
                targetFiles: Array.isArray(ni.targetFiles) ? ni.targetFiles : [],
                prompt: ni.prompt || '',
                commitMessage: ni.commitMessage || 'fix: resolve newly detected issue',
                status: 'open',
              };
            });

          return {
            ...p,
            roadmap: {
              ...p.roadmap,
              phases: nextPhases,
              updatedAt: new Date().toISOString(),
            },
            ideaItems: nextIdeas,
            review: {
              ...currentReview,
              issues: [...appendedIssues, ...updatedIssues],
              monetization: updatedMonetization,
              lastCheckedCommit: report.commitHash || currentReview.lastCheckedCommit,
              // Preserve lastReviewedCommit & lastReviewedRepoId so stale critiques still refresh
            },
            lastSyncReport: report as SyncReport,
            updatedAt: new Date().toISOString(),
          };
        })
      );

      setShowSyncReport(true);
      const totalUpdated =
        report.completedStageIds.length +
        report.completedIdeaIds.length +
        report.resolvedIssueIds.length +
        doneMonSteps.length;
      showToast(
        totalUpdated > 0
          ? `${totalUpdated} مورد به‌صورت خودکار تأیید و تیک خورد.`
          : 'بررسی خودکار انجام شد؛ گزارش آماده است.'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'خطا در بررسی پیشرفت ریپازیتوری.', 'err');
    } finally {
      setSyncingProjectIds((prev) => ({ ...prev, [targetProject.id]: false }));
    }
  };

  const handleSaveManualStage = (data: {
    title: string;
    description: string;
    targetFiles: string[];
    prompt: string;
    commitMessage: string;
    relatedIdeaIds: string[];
    relatedIdeaNumbers: number[];
  }) => {
    if (!editTarget) return;
    const { phase, stage } = editTarget;
    updateActiveProject((p) => ({
      ...p,
      roadmap: {
        ...p.roadmap,
        updatedAt: new Date().toISOString(),
        phases: p.roadmap.phases.map((ph) => {
          if (ph.id !== phase.id) return ph;
          if (stage) {
            return {
              ...ph,
              stages: ph.stages.map((st) =>
                st.id === stage.id ? { ...st, ...data } : st
              ),
            };
          }
          return {
            ...ph,
            stages: [
              ...ph.stages,
              {
                id: makeId('stage'),
                ...data,
                done: false,
              },
            ],
          };
        }),
      },
    }));
    showToast(stage ? 'مرحله ویرایش شد.' : 'مرحله جدید اضافه شد.');
  };

  const handleDeleteStage = (phaseId: string, stageId: string) => {
    updateActiveProject((p) => ({
      ...p,
      roadmap: {
        ...p.roadmap,
        updatedAt: new Date().toISOString(),
        phases: p.roadmap.phases.map((ph) =>
          ph.id !== phaseId
            ? ph
            : { ...ph, stages: ph.stages.filter((st) => st.id !== stageId) }
        ),
      },
    }));
    showToast('مرحله حذف شد.');
  };

  const handleAddPhase = () => {
    const nextIdx = activeProject.roadmap.phases.length + 1;
    updateActiveProject((p) => ({
      ...p,
      roadmap: {
        ...p.roadmap,
        updatedAt: new Date().toISOString(),
        phases: [
          ...p.roadmap.phases,
          {
            id: makeId('phase'),
            title: `فاز ${nextIdx}: مرحله جدید`,
            description: 'توضیح کوتاه درباره هدف این فاز',
            stages: [],
          },
        ],
      },
    }));
    showToast('فاز جدید اضافه شد.');
  };

  const handleCreateProject = (
    name: string,
    repoUrl: string,
    ideas: string,
    mainGoal?: string,
    scratchTemplate?: 'blank' | 'static-html'
  ) => {
    const now = new Date().toISOString();
    const next: ProjectData = {
      id: makeId('proj'),
      name,
      repoUrl,
      mainGoal: mainGoal || '',
      goalChatHistory: [],
      ideas,
      ideaItems: [],
      aiSuggestedIdeas: [],
      ideasChatHistory: [],
      roadmap: {
        summary: '',
        visionNotes: '',
        phases: [],
        updatedAt: now,
      },
      review: {
        critique: null,
        issues: [],
      },
      lastSyncReport: null,
      chatHistory: [],
      createdAt: now,
      updatedAt: now,
    };
    setProjects((prev) => [next, ...prev]);
    setActiveProjectId(next.id);
    if (repoUrl) {
      setPendingAutoClone({ projectId: next.id, url: repoUrl });
      setActiveTab('repo');
    } else if (scratchTemplate) {
      setActiveTab('roadmap');
      void createScratchWorkspaceApi({ name, template: scratchTemplate })
        .then(({ repo }) => {
          setProjects((prev) =>
            prev.map((p) =>
              p.id === next.id
                ? { ...p, repoId: repo.id, repoMeta: repo, updatedAt: new Date().toISOString() }
                : p
            )
          );
          showToast(`فضای کاری محلی «${name}» ساخته شد.`);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : 'خطا در ساخت فضای کاری محلی.', 'err');
        });
    } else {
      setActiveTab('roadmap');
    }
    showToast(`پروژه «${name}» ساخته شد.`);
  };

  const handleAttachLocalWorkspace = async (template: 'blank' | 'static-html') => {
    const target = activeProject;
    if (!target) return;
    const { repo } = await createScratchWorkspaceApi({ name: target.name, template });
    setProjects((prev) =>
      prev.map((p) =>
        p.id === target.id
          ? { ...p, repoId: repo.id, repoMeta: repo, updatedAt: new Date().toISOString() }
          : p
      )
    );
    showToast(
      template === 'static-html'
        ? 'پروژه محلی با فایل‌های اولیه ساخته شد.'
        : 'فضای کاری کاملاً خالی ساخته شد — هیچ فایل اولیه‌ای ایجاد نشد.'
    );
  };

  const handleDeleteProject = (id: string) => {
    const current = projectsRef.current;
    const target = current.find((p) => p.id === id);
    if (!target) return;
    const remaining = current.filter((p) => p.id !== id);
    if (remaining.length === 0) {
      const fresh = createDefaultProject();
      setProjects([fresh]);
      setActiveProjectId(fresh.id);
      if (target.repoId) {
        if (target.repoMeta?.isLocalScratch || target.repoId.startsWith('local_')) {
          void deleteRepoApi(target.repoId).catch(() => {});
        }
        setRepoSyncStatuses((prev) => {
          const next = { ...prev };
          delete next[target.repoId!];
          return next;
        });
      }
      showToast('پروژه حذف شد و یک فضای کار خالی جدید آماده شد.');
      return;
    }
    setProjects(remaining);
    setActiveProjectId((curr) => (curr === id ? remaining[0].id : curr));
    if (target.repoId && !remaining.some((p) => p.repoId === target.repoId)) {
      if (target.repoMeta?.isLocalScratch || target.repoId.startsWith('local_')) {
        void deleteRepoApi(target.repoId).catch(() => {});
      }
      setRepoSyncStatuses((prev) => {
        const next = { ...prev };
        delete next[target.repoId!];
        return next;
      });
    }
    showToast('پروژه حذف شد.');
  };

  const handleRepoSynced = (
    repo: RepoSummary,
    url: string,
    sourceProjectId?: string,
    options?: { allowAttachToOrigin?: boolean }
  ) => {
    const nextCommit = repo.commits?.[0]?.hash || '';
    const originProject =
      (sourceProjectId
        ? projectsRef.current.find((p) => p.id === sourceProjectId)
        : undefined) ||
      projectsRef.current.find((p) => p.id === activeProjectId) ||
      activeProject;

    const markSynced = () =>
      setRepoSyncStatuses((prev) => ({
        ...prev,
        [repo.id]: {
          state: 'synced',
          status: {
            repoId: repo.id,
            url: repo.url,
            branch: repo.branch,
            localHash: nextCommit,
            remoteHash: nextCommit || null,
            hasUpdates: false,
            localModifiedCount: 0,
            localModifiedFiles: [],
            checkedAt: new Date().toISOString(),
          },
        },
      }));

    // 1. If another project already owns this repository, switch to it instead of overwriting originProject
    const existingOwner = projectsRef.current.find(
      (p) =>
        p.id !== originProject.id &&
        ((p.repoId && p.repoId === repo.id) ||
          (p.repoUrl && p.repoUrl.toLowerCase() === url.toLowerCase()))
    );
    if (existingOwner) {
      const updatedExisting: ProjectData = {
        ...existingOwner,
        repoId: repo.id,
        repoUrl: url,
        repoMeta: repo,
        updatedAt: new Date().toISOString(),
      };
      setProjects((prev) =>
        prev.map((p) => (p.id === existingOwner.id ? updatedExisting : p))
      );
      setActiveProjectId(existingOwner.id);
      resetProjectOverlays();
      markSynced();
      showToast(`به پروژه «${existingOwner.name}» منتقل شدید.`);
      return;
    }

    // 2. If originProject belongs to a DIFFERENT repo, or is a standalone/empty project
    //    when cloning manually (not auto-clone/pull for this project), create a dedicated project.
    const samePendingUrl =
      Boolean(originProject.repoUrl) &&
      originProject.repoUrl.toLowerCase() === url.toLowerCase();
    const isUpgradingScratch =
      Boolean(originProject.repoMeta?.isLocalScratch) && Boolean(options?.allowAttachToOrigin);
    const shouldCreateSeparateProject =
      (!isUpgradingScratch && Boolean(originProject.repoId && originProject.repoId !== repo.id)) ||
      (!originProject.repoId && !options?.allowAttachToOrigin && !samePendingUrl);

    if (shouldCreateSeparateProject) {
      const now = new Date().toISOString();
      const newProject: ProjectData = {
        id: makeId('proj'),
        name: repo.repo,
        repoUrl: url,
        repoId: repo.id,
        repoMeta: repo,
        ideas: '',
        ideaItems: [],
        roadmap: { summary: '', visionNotes: '', phases: [], updatedAt: now },
        review: { critique: null, issues: [], audit: null, monetization: null, chatHistory: [] },
        designReviews: {},
        lastSyncReport: null,
        chatHistory: [],
        createdAt: now,
        updatedAt: now,
      };
      setProjects((prev) => [newProject, ...prev]);
      setActiveProjectId(newProject.id);
      setRefineTarget(null);
      setRefineIssueId(null);
      setRefineIdeaId(null);
      setEditTarget(null);
      setFocusIdeaId(null);
      setRoadmapIdeaFilter(null);
      setShowSyncReport(false);
      markSynced();
      showToast(`پروژه جداگانه «${repo.repo}» ساخته شد و همه بخش‌ها روی آن تنظیم شدند.`);
      void runProjectReview(newProject, { silent: true });
      return;
    }

    // 3. Otherwise update originProject (first repo attached or same repo pulled)
    const prevProject = originProject;
    const prevReviewedRepo = prevProject.review?.lastReviewedRepoId;
    const prevReviewedCommit =
      prevProject.review?.lastReviewedCommit ||
      prevProject.review?.critique?.commitHash ||
      '';
    const needsFreshReview =
      !prevProject.review?.critique ||
      (prevReviewedRepo && prevReviewedRepo !== repo.id) ||
      (nextCommit && prevReviewedCommit !== nextCommit);

    const updatedSnapshot: ProjectData = {
      ...prevProject,
      name:
        !prevProject.repoId && prevProject.name === 'پروژه جدید من'
          ? repo.repo
          : prevProject.name,
      repoId: repo.id,
      repoUrl: url,
      repoMeta: repo,
      review: prevProject.review,
      updatedAt: new Date().toISOString(),
    };

    setProjects((prev) =>
      prev.map((p) => (p.id === prevProject.id ? updatedSnapshot : p))
    );
    markSynced();

    if (isUpgradingScratch) {
      showToast(
        `«${prevProject.name}» به مخزن گیت‌هاب متصل شد؛ همه هدف‌ها، ایده‌ها و نقشه راه حفظ شدند.`
      );
      void runProjectReview(updatedSnapshot, { silent: true });
    } else if (needsFreshReview) {
      showToast('در حال همگام‌سازی نقد و بررسی با آخرین تغییرات کد...');
      void runProjectReview(updatedSnapshot, { silent: true });
    }
  };

  // Auto-sync review whenever the user opens Review tab or switches to a repo with an outdated/missing review
  useEffect(() => {
    if (activeTab !== 'review') return;
    const repoId = activeProject.repoId;
    if (!repoId) return;
    const latestCommit = activeProject.repoMeta?.commits?.[0]?.hash || '';
    const lastEditedAt = activeProject.repoMeta?.lastEditedAt || '';
    const reviewedRepo = activeProject.review?.lastReviewedRepoId;
    const reviewedAt = activeProject.review?.critique?.reviewedAt || '';
    const reviewedCommit =
      activeProject.review?.lastReviewedCommit ||
      activeProject.review?.critique?.commitHash ||
      '';
    const hasNewLocalEdits = Boolean(lastEditedAt && reviewedAt && lastEditedAt > reviewedAt);

    const isStale =
      !activeProject.review?.critique ||
      (reviewedRepo && reviewedRepo !== repoId) ||
      (latestCommit && reviewedCommit !== latestCommit) ||
      hasNewLocalEdits;

    if (!isStale) return;
    const attemptKey = `${activeProject.id}:${repoId}:${latestCommit}:${lastEditedAt}`;
    if (autoReviewAttemptSetRef.current.has(attemptKey)) return;
    if (reviewInFlightSetRef.current.has(`${activeProject.id}:${repoId}`)) return;

    autoReviewAttemptSetRef.current.add(attemptKey);
    void runProjectReview(activeProject, { silent: true });
  }, [
    activeTab,
    activeProject.id,
    activeProject.repoId,
    activeProject.repoMeta?.commits?.[0]?.hash,
    activeProject.repoMeta?.lastEditedAt,
    activeProject.review?.lastReviewedRepoId,
    activeProject.review?.lastReviewedCommit,
    activeProject.review?.critique?.reviewedAt,
  ]);

  const handleQuickPull = async (confirmOverwriteLocalChanges = false) => {
    const targetProject = activeProject;
    const targetProjectId = targetProject.id;
    if ((!targetProject.repoId && !targetProject.repoUrl) || quickPullingIds[targetProjectId]) {
      setActiveTab('repo');
      return;
    }
    setQuickPullingIds((prev) => ({ ...prev, [targetProjectId]: true }));
    try {
      let res: { repo: RepoSummary };
      if (targetProject.repoId) {
        try {
          res = await pullRepoApi(targetProject.repoId, aiSettingsRef.current, {
            confirmOverwriteLocalChanges,
          });
        } catch (pullErr) {
          if (pullErr instanceof PullBlockedByLocalChangesError) {
            setPendingPullRisk({
              project: targetProject,
              repoId: pullErr.repoId,
              modifiedFiles: pullErr.modifiedFiles,
              source: 'quick',
            });
            return;
          }
          if (targetProject.repoUrl) {
            try {
              res = await cloneRepoApi(targetProject.repoUrl, aiSettingsRef.current, {
                confirmOverwriteLocalChanges,
              });
            } catch (cloneErr) {
              if (cloneErr instanceof PullBlockedByLocalChangesError) {
                setPendingPullRisk({
                  project: targetProject,
                  repoId: cloneErr.repoId || targetProject.repoId || '',
                  modifiedFiles: cloneErr.modifiedFiles,
                  source: 'quick',
                });
                return;
              }
              throw cloneErr;
            }
          } else {
            throw pullErr;
          }
        }
      } else {
        try {
          res = await cloneRepoApi(targetProject.repoUrl, aiSettingsRef.current, {
            confirmOverwriteLocalChanges,
          });
        } catch (cloneErr) {
          if (cloneErr instanceof PullBlockedByLocalChangesError) {
            setPendingPullRisk({
              project: targetProject,
              repoId: cloneErr.repoId || '',
              modifiedFiles: cloneErr.modifiedFiles,
              source: 'quick',
            });
            return;
          }
          throw cloneErr;
        }
      }
      handleRepoSynced(res.repo, res.repo.url, targetProjectId, {
        allowAttachToOrigin: true,
      });
      setRepoSyncStatuses((prev) => ({
        ...prev,
        [res.repo.id]: {
          state: 'synced',
          status: {
            repoId: res.repo.id,
            url: res.repo.url,
            branch: res.repo.branch,
            localHash: res.repo.commits?.[0]?.hash || '',
            remoteHash: res.repo.commits?.[0]?.hash || null,
            hasUpdates: false,
            localModifiedCount: 0,
            localModifiedFiles: [],
            checkedAt: new Date().toISOString(),
          },
        },
      }));
      showToast('Pull انجام شد؛ در حال بررسی خودکار پیشرفت و نقد کد...');
      await handleSyncAfterPull({
        ...targetProject,
        repoId: res.repo.id,
        repoUrl: res.repo.url,
        repoMeta: res.repo,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'خطا در Pull ریپازیتوری.', 'err');
    } finally {
      setQuickPullingIds((prev) => ({ ...prev, [targetProjectId]: false }));
    }
  };

  const handlePullProjectFromSidebar = async (
    project: ProjectData,
    opts?: { silent?: boolean; skipAutoSync?: boolean; confirmOverwriteLocalChanges?: boolean }
  ): Promise<boolean> => {
    if ((!project.repoId && !project.repoUrl) || pullingIdsRef.current.has(project.id)) {
      return false;
    }
    pullingIdsRef.current.add(project.id);
    setPullingProjectIds((prev) => ({ ...prev, [project.id]: true }));
    try {
      let syncedRepo: RepoSummary;
      if (project.repoId) {
        try {
          const res = await pullRepoApi(project.repoId, aiSettingsRef.current, {
            confirmOverwriteLocalChanges: opts?.confirmOverwriteLocalChanges,
          });
          syncedRepo = res.repo;
        } catch (pullErr) {
          if (pullErr instanceof PullBlockedByLocalChangesError) {
            if (!opts?.silent) {
              setPendingPullRisk({
                project,
                repoId: pullErr.repoId,
                modifiedFiles: pullErr.modifiedFiles,
                source: 'sidebar',
                opts,
              });
            }
            return false;
          }
          if (project.repoUrl) {
            try {
              const cloned = await cloneRepoApi(project.repoUrl, aiSettingsRef.current, {
                confirmOverwriteLocalChanges: opts?.confirmOverwriteLocalChanges,
              });
              syncedRepo = cloned.repo;
            } catch (cloneErr) {
              if (cloneErr instanceof PullBlockedByLocalChangesError) {
                if (!opts?.silent) {
                  setPendingPullRisk({
                    project,
                    repoId: cloneErr.repoId || project.repoId || '',
                    modifiedFiles: cloneErr.modifiedFiles,
                    source: 'sidebar',
                    opts,
                  });
                }
                return false;
              }
              throw cloneErr;
            }
          } else {
            throw pullErr;
          }
        }
      } else {
        try {
          const cloned = await cloneRepoApi(project.repoUrl, aiSettingsRef.current, {
            confirmOverwriteLocalChanges: opts?.confirmOverwriteLocalChanges,
          });
          syncedRepo = cloned.repo;
        } catch (cloneErr) {
          if (cloneErr instanceof PullBlockedByLocalChangesError) {
            if (!opts?.silent) {
              setPendingPullRisk({
                project,
                repoId: cloneErr.repoId || '',
                modifiedFiles: cloneErr.modifiedFiles,
                source: 'sidebar',
                opts,
              });
            }
            return false;
          }
          throw cloneErr;
        }
      }

      const updatedProject: ProjectData = {
        ...project,
        repoId: syncedRepo.id,
        repoUrl: syncedRepo.url,
        repoMeta: syncedRepo,
        updatedAt: new Date().toISOString(),
      };
      setProjects((prev) =>
        prev.map((p) => (p.id === project.id ? updatedProject : p))
      );
      setRepoSyncStatuses((prev) => ({
        ...prev,
        [syncedRepo.id]: {
          state: 'synced',
          status: {
            repoId: syncedRepo.id,
            url: syncedRepo.url,
            branch: syncedRepo.branch,
            localHash: syncedRepo.commits?.[0]?.hash || '',
            remoteHash: syncedRepo.commits?.[0]?.hash || null,
            hasUpdates: false,
            localModifiedCount: 0,
            localModifiedFiles: [],
            checkedAt: new Date().toISOString(),
          },
        },
      }));
      if (!opts?.silent) {
        showToast(
          opts?.skipAutoSync
            ? `«${project.name}» با آخرین نسخه گیت‌هاب همگام شد.`
            : `«${project.name}» با آخرین نسخه گیت‌هاب همگام شد؛ در حال بررسی تیک‌ها...`
        );
      }
      if (!opts?.skipAutoSync) {
        await handleSyncAfterPull(updatedProject);
      }
      return true;
    } catch (err) {
      if (!opts?.silent) {
        showToast(
          err instanceof Error
            ? `خطا در Pull «${project.name}»: ${err.message}`
            : `خطا در Pull «${project.name}»`,
          'err'
        );
      }
      return false;
    } finally {
      pullingIdsRef.current.delete(project.id);
      setPullingProjectIds((prev) => {
        const next = { ...prev };
        delete next[project.id];
        return next;
      });
    }
  };

  const handlePullAllProjects = async () => {
    if (pullingAllRepos) return;
    const targets = projectsRef.current.filter((p) => Boolean(p.repoId || p.repoUrl));
    if (targets.length === 0) {
      showToast('هیچ پروژه متصل به گیت‌هابی وجود ندارد.', 'err');
      return;
    }
    setPullingAllRepos(true);
    try {
      const results = await Promise.all(
        targets.map((p) =>
          handlePullProjectFromSidebar(p, { silent: true, skipAutoSync: true })
        )
      );
      const okCount = results.filter(Boolean).length;
      if (okCount === targets.length) {
        showToast(`همه ${targets.length} پروژه با آخرین نسخه گیت‌هاب همگام شدند.`);
      } else {
        showToast(
          `${okCount} از ${targets.length} پروژه Pull شد؛ بقیه به‌دلیل تغییر محلی (محافظت‌شده) یا خطا رد شدند.`,
          okCount === 0 ? 'err' : 'ok'
        );
      }
    } finally {
      setPullingAllRepos(false);
    }
  };

  const activeRefinePhase = refineTarget
    ? activeProject.roadmap.phases.find((ph) => ph.id === refineTarget.phaseId) || null
    : null;
  const activeRefineStage = activeRefinePhase && refineTarget
    ? activeRefinePhase.stages.find((st) => st.id === refineTarget.stageId) || null
    : null;
  const activeRefineIssue = refineIssueId
    ? activeProject.review?.issues?.find((i) => i.id === refineIssueId) || null
    : null;
  const activeRefineIdea = refineIdeaId
    ? normalizeIdeaNumbers(activeProject.ideaItems || []).find((i) => i.id === refineIdeaId) || null
    : null;
  const isActiveRefineIdeaLinked = Boolean(
    activeRefineIdea &&
      (activeProject.roadmap.phases || []).some((ph) =>
        (ph.stages || []).some(
          (st) =>
            (st.relatedIdeaIds || []).includes(activeRefineIdea.id) ||
            (typeof activeRefineIdea.number === 'number' &&
              (st.relatedIdeaNumbers || []).includes(activeRefineIdea.number))
        )
      )
  );

  const activeNavLabel = useMemo(
    () => NAV_ITEMS.find((n) => n.id === activeTab)?.label || '',
    [activeTab]
  );

  const anyRepoNeedsPull = useMemo(
    () =>
      projects.some((p) => {
        if (!p.repoId) return false;
        const info = repoSyncStatuses[p.repoId];
        return Boolean(
          info?.state === 'needs_pull' ||
            info?.state === 'error' ||
            info?.status?.hasUpdates ||
            (info?.status?.localModifiedCount ?? 0) > 0
        );
      }),
    [projects, repoSyncStatuses]
  );

  const prevLocalFilesSigRef = useRef<Map<string, string>>(new Map());
  const handleLocalFilesChanged = useCallback(
    (repoId: string, modifiedCount: number, modifiedFiles: CommitChangedFile[]) => {
      const nextSig = modifiedFiles.map((f) => `${f.status}:${f.path}`).sort().join('|');
      const hadPrev = prevLocalFilesSigRef.current.has(repoId);
      const prevSig = prevLocalFilesSigRef.current.get(repoId) || '';
      prevLocalFilesSigRef.current.set(repoId, nextSig);

      if (hadPrev && prevSig !== nextSig) {
        const editedNow = new Date().toISOString();
        setProjects((prev) =>
          prev.map((p) =>
            p.repoId === repoId && p.repoMeta
              ? { ...p, repoMeta: { ...p.repoMeta, lastEditedAt: editedNow } }
              : p
          )
        );
      }

      setRepoSyncStatuses((prev) => {
        const curr = prev[repoId];
        const prevCount = curr?.status?.localModifiedCount ?? 0;
        const prevHasUpdates = Boolean(curr?.status?.hasUpdates);
        const nextState =
          modifiedCount > 0 || prevHasUpdates
            ? 'needs_pull'
            : curr?.state === 'error'
            ? 'error'
            : curr?.state === 'checking'
            ? 'checking'
            : curr?.state === 'synced' || (prevCount > 0 && Boolean(curr?.status?.remoteHash))
            ? 'synced'
            : curr?.state || 'idle';
        if (
          curr &&
          curr.state === nextState &&
          prevCount === modifiedCount &&
          (curr.status?.localModifiedFiles?.length ?? 0) === modifiedFiles.length &&
          (curr.status?.localModifiedFiles || []).every(
            (f, i) => f.path === modifiedFiles[i]?.path && f.status === modifiedFiles[i]?.status
          )
        ) {
          return prev;
        }
        return {
          ...prev,
          [repoId]: {
            ...curr,
            state: nextState,
            status: curr?.status
              ? {
                  ...curr.status,
                  localModifiedCount: modifiedCount,
                  localModifiedFiles: modifiedFiles,
                }
              : {
                  repoId,
                  url: '',
                  branch: '',
                  localHash: '',
                  remoteHash: null,
                  hasUpdates: false,
                  localModifiedCount: modifiedCount,
                  localModifiedFiles: modifiedFiles,
                  checkedAt: new Date().toISOString(),
                },
          },
        };
      });
    },
    [setProjects]
  );
  const activeProjectSyncInfo = activeProject.repoId
    ? repoSyncStatuses[activeProject.repoId]
    : undefined;
  const activeProjectRepoLabel = activeProject.repoMeta
    ? `${activeProject.repoMeta.owner}/${activeProject.repoMeta.repo}`
    : '';
  const filteredSidebarProjects = useMemo(() => {
    const q = sidebarRepoSearch.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => {
      const repoLabel = p.repoMeta ? `${p.repoMeta.owner}/${p.repoMeta.repo}` : '';
      return p.name.toLowerCase().includes(q) || repoLabel.toLowerCase().includes(q);
    });
  }, [projects, sidebarRepoSearch]);

  // Keep refs to async/state-reading handlers so React.memo shell components receive stable callbacks
  const pullProjectRef = useRef(handlePullProjectFromSidebar);
  const pullAllRef = useRef(handlePullAllProjects);
  const quickPullRef = useRef(handleQuickPull);
  const deleteProjectRef = useRef(handleDeleteProject);
  useEffect(() => {
    pullProjectRef.current = handlePullProjectFromSidebar;
    pullAllRef.current = handlePullAllProjects;
    quickPullRef.current = handleQuickPull;
    deleteProjectRef.current = handleDeleteProject;
  });

  const handleCloseMobileMenu = useCallback(() => setMobileMenuOpen(false), [setMobileMenuOpen]);
  const handleOpenMobileMenu = useCallback(() => setMobileMenuOpen(true), [setMobileMenuOpen]);
  const handleOpenLogin = useCallback(() => openAuthModal('login'), [openAuthModal]);
  const handleOpenCodeEditor = useCallback(
    () => setCodeEditorOpen(true),
    [setCodeEditorOpen]
  );
  const handleOpenBrowserTest = useCallback(() => {
    setRequestedReviewSubTab({ tab: 'browser', nonce: Date.now() });
    setActiveTab('review');
  }, []);
  const handleToggleTheme = useCallback(
    () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')),
    []
  );
  const handleToggleRepoBar = useCallback(
    () => setRepoBarExpanded((v) => !v),
    [setRepoBarExpanded]
  );
  const handleCollapseRepoBar = useCallback(() => setRepoBarExpanded(false), [setRepoBarExpanded]);
  const handleCloseSyncReport = useCallback(() => setShowSyncReport(false), [setShowSyncReport]);
  const handleCloseProjectSwitcher = useCallback(
    () => setProjectSwitcherOpen(false),
    [setProjectSwitcherOpen]
  );
  const handleCloseSidebarMenu = useCallback(
    () => setOpenSidebarMenuId(null),
    [setOpenSidebarMenuId]
  );
  const handleCheckAllRepos = useCallback(() => {
    void checkProjectsGitHubStatus(undefined, { quiet: false });
  }, [checkProjectsGitHubStatus]);
  const handlePullProjectStable = useCallback((project: ProjectData) => {
    void pullProjectRef.current(project);
  }, []);
  const handlePullAllStable = useCallback(() => {
    void pullAllRef.current();
  }, []);
  const handleQuickPullStable = useCallback(() => {
    void quickPullRef.current();
  }, []);
  const handleDeleteProjectStable = useCallback((id: string) => {
    deleteProjectRef.current(id);
  }, []);
  const handleLogoutStable = useCallback(() => {
    void handleLogout();
  }, [handleLogout]);

  const sidebarNode = (
    <AppSidebar
      projects={projects}
      activeProjectId={activeProject.id}
      activeTab={activeTab}
      repoSyncStatuses={repoSyncStatuses}
      pullingProjectIds={pullingProjectIds}
      checkingAllRepos={checkingAllRepos}
      anyRepoNeedsPull={anyRepoNeedsPull}
      codeEditorOpen={codeEditorOpen}
      stats={stats}
      authUser={authUser}
      accountSyncState={accountSyncState}
      theme={theme}
      onToggleCodeEditor={toggleCodeEditor}
      onCloseMobileMenu={handleCloseMobileMenu}
      onCheckAllRepos={handleCheckAllRepos}
      onOpenProjectSwitcher={openProjectSwitcher}
      onOpenNewProject={openNewProjectModal}
      onSelectProject={handleSelectProject}
      onPullProject={handlePullProjectStable}
      onDeleteProject={handleDeleteProjectStable}
      onSelectTab={setActiveTab}
      onLogout={handleLogoutStable}
      onOpenAuth={openAuthModal}
      onOpenSiteGuide={openSiteGuideModal}
      onToggleTheme={handleToggleTheme}
    />
  );

  return (
    <AIModeProvider settings={aiSettings} onChangeSettings={handleChangeAISettings}>
    <div className="min-h-[100dvh] flex bg-[#f8f8fa] dark:bg-[#09090b] text-zinc-950 dark:text-[#f4f4f6] overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[276px] shrink-0 h-[100dvh] sticky top-0">
        {sidebarNode}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-[2px] transition-opacity duration-200"
            onClick={handleCloseMobileMenu}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[290px] max-w-[85vw] h-[100dvh] shadow-2xl">
            {sidebarNode}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <AppTopBar
          activeProject={activeProject}
          activeTab={activeTab}
          activeNavLabel={activeNavLabel}
          repoSyncStatuses={repoSyncStatuses}
          authUser={authUser}
          quickPulling={quickPulling}
          codeEditorOpen={codeEditorOpen}
          onOpenMobileMenu={handleOpenMobileMenu}
          onOpenSiteGuide={openSiteGuideModal}
          onOpenCodeEditor={handleOpenCodeEditor}
          onOpenBrowserTest={handleOpenBrowserTest}
          onLogout={handleLogoutStable}
          onOpenLogin={handleOpenLogin}
          onQuickPull={handleQuickPullStable}
        />

        {/* Viewport */}
        <main
          className={`flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-8 ${
            activeTab === 'chat'
              ? 'flex flex-col gap-2 h-[calc(100dvh-60px)] sm:h-[calc(100dvh-64px)] pt-2 sm:pt-5 pb-[76px] lg:pb-5 overflow-hidden'
              : 'pt-5 sm:pt-8 pb-24 lg:pb-12 space-y-5 sm:space-y-6'
          }`}
        >
          <ActiveRepoBar
            projects={projects}
            activeProject={activeProject}
            repoSyncStatuses={repoSyncStatuses}
            expanded={repoBarExpanded}
            onToggleExpanded={handleToggleRepoBar}
            onSelectProject={handleSelectProject}
            onCollapse={handleCollapseRepoBar}
          />

          {showSyncReport && activeProject.lastSyncReport && (
            <SyncReportBanner
              report={activeProject.lastSyncReport}
              onClose={handleCloseSyncReport}
            />
          )}

          {activeTab === 'roadmap' && (() => {
            const boundId = activeProject.id;
            return (
              <RoadmapView
                key={boundId}
                project={activeProject}
                settings={aiSettings}
                syncingAfterPull={syncingAfterPull}
                onSyncAfterPull={() => void handleSyncAfterPull(activeProject)}
                onToggleStageDone={handleToggleStageDone}
                onOpenRefine={(phase, stage) =>
                  setRefineTarget({ phaseId: phase.id, stageId: stage.id })
                }
                onOpenEditStage={(phase, stage) => setEditTarget({ phase, stage })}
                onDeleteStage={handleDeleteStage}
                onAddPhase={handleAddPhase}
                onUpdateMainGoal={(mainGoal) =>
                  updateProjectById(boundId, (p) => ({ ...p, mainGoal }))
                }
                onUpdateGoalChat={(goalChatHistory) =>
                  updateProjectById(boundId, (p) => ({ ...p, goalChatHistory }))
                }
                onImportRoadmap={(payload) => {
                  updateProjectById(boundId, (p) => ({
                    ...p,
                    mainGoal: payload.mainGoal !== undefined ? payload.mainGoal : p.mainGoal,
                    goals: payload.goals !== undefined ? payload.goals : p.goals,
                    roadmap: payload.roadmap,
                  }));
                  showToast('نقشه راه از فایل JSON با موفقیت جایگزین شد.');
                }}
                onUpdateGoals={(goals: GoalItem[]) =>
                  updateProjectById(boundId, (p) => ({ ...p, goals }))
                }
                onAddIdeaForGoal={(goalId, title, description, priority) => {
                  updateProjectById(boundId, (p) => {
                    const current = normalizeIdeaNumbers(p.ideaItems || []);
                    const nextItem: IdeaItem = {
                      id: makeId('idea'),
                      number: getNextIdeaNumber(current),
                      title,
                      description,
                      priority,
                      goalId,
                      status: 'idea',
                      createdAt: new Date().toISOString(),
                    };
                    return { ...p, ideaItems: [nextItem, ...current] };
                  });
                  showToast(`ایده «${title}» به هدف اضافه شد.`);
                }}
                generatingRoadmap={generatingRoadmap}
                onGenerateRoadmapFromGoals={(mode) => void handleGenerateRoadmapFromGoals(mode)}
                initialIdeaFilter={roadmapIdeaFilter}
                onClearInitialIdeaFilter={handleClearRoadmapIdeaFilter}
                onJumpToIdea={(ideaId) => {
                  setFocusIdeaId(ideaId);
                  setActiveTab('ideas');
                }}
                onGoToIdeas={() => setActiveTab('ideas')}
                linkingIdeas={linkingIdeas}
                onAutoLinkIdeas={() => void handleAutoLinkIdeasToRoadmap()}
                onSaveLaunchGuide={(launchGuide) => {
                  updateProjectById(boundId, (p) => ({ ...p, launchGuide }));
                  showToast('راهنمای اجرا، گیت‌هاب، دپلوی، بک‌اند و ذخیره مدیا ذخیره شد.');
                }}
                onRunInCodeEditor={(stage) => {
                  const owningPhase = (activeProject.roadmap?.phases || []).find((ph) =>
                    ph.stages.some((st) => st.id === stage.id)
                  );
                  setPendingEditorPrompt({
                    title: stage.title,
                    prompt: stage.prompt,
                    phaseId: owningPhase?.id,
                    stageId: stage.id,
                  });
                  setCodeEditorOpen(true);
                }}
              />
            );
          })()}

          {activeTab === 'review' && (() => {
            const boundId = activeProject.id;
            return (
              <ReviewView
                key={boundId}
                project={activeProject}
                settings={aiSettings}
                requestedSubTab={requestedReviewSubTab}
                reviewLoading={reviewLoading}
                reviewError={reviewError}
                auditLoading={auditLoading}
                auditError={auditError}
                syncingAfterPull={syncingAfterPull}
                onSyncAfterPull={() => void handleSyncAfterPull(activeProject)}
                onRunReview={() => void runProjectReview(activeProject)}
                onRunFinalAudit={() => void handleRunFinalAudit()}
                onAddSuggestedIdea={handleAddSuggestedIdea}
                onSaveMonetization={(monetization) =>
                  updateProjectById(boundId, (p) => ({
                    ...p,
                    review: {
                      ...(p.review || { critique: null, issues: [] }),
                      monetization,
                    },
                  }))
                }
                onToggleMonetizationStepDone={(stepId) =>
                  updateProjectById(boundId, (p) => {
                    const currentReview = p.review || { critique: null, issues: [] };
                    const mon = currentReview.monetization;
                    if (!mon) return p;
                    return {
                      ...p,
                      review: {
                        ...currentReview,
                        monetization: {
                          ...mon,
                          actionPlan: (mon.actionPlan || []).map((st) =>
                            st.id === stepId ? { ...st, done: !st.done } : st
                          ),
                        },
                      },
                    };
                  })
                }
                onSaveBackendAnalysis={(backendAnalysis) =>
                  updateProjectById(boundId, (p) => ({
                    ...p,
                    review: {
                      ...(p.review || { critique: null, issues: [] }),
                      backendAnalysis,
                    },
                  }))
                }
                onSaveBrowserTest={(browserTest, liveUrl) =>
                  updateProjectById(boundId, (p) => ({
                    ...p,
                    review: {
                      ...(p.review || { critique: null, issues: [] }),
                      browserTest,
                      liveUrl,
                    },
                  }))
                }
                onToggleBackendSectionDone={(sectionId) =>
                  updateProjectById(boundId, (p) => {
                    const currentReview = p.review || { critique: null, issues: [] };
                    const ba = currentReview.backendAnalysis;
                    if (!ba) return p;
                    return {
                      ...p,
                      review: {
                        ...currentReview,
                        backendAnalysis: {
                          ...ba,
                          sections: (ba.sections || []).map((sec) =>
                            sec.id === sectionId ? { ...sec, done: !sec.done } : sec
                          ),
                        },
                      },
                    };
                  })
                }
                onSaveDesignAudit={(designAudit) =>
                  updateProjectById(boundId, (p) => ({
                    ...p,
                    review: {
                      ...(p.review || { critique: null, issues: [] }),
                      designAudit,
                    },
                  }))
                }
                onToggleDesignIssueDone={(issueId) =>
                  updateProjectById(boundId, (p) => {
                    const currentReview = p.review || { critique: null, issues: [] };
                    const da = currentReview.designAudit;
                    if (!da) return p;
                    return {
                      ...p,
                      review: {
                        ...currentReview,
                        designAudit: {
                          ...da,
                          issues: (da.issues || []).map((iss) =>
                            iss.id === issueId ? { ...iss, done: !iss.done } : iss
                          ),
                        },
                      },
                    };
                  })
                }
                onUpdateBackendChat={(messages) =>
                  updateProjectById(boundId, (p) => ({
                    ...p,
                    review: {
                      ...(p.review || { critique: null, issues: [] }),
                      backendChatHistory: messages,
                    },
                  }))
                }
                onUpdateMonetizationChat={(messages) =>
                  updateProjectById(boundId, (p) => ({
                    ...p,
                    review: {
                      ...(p.review || { critique: null, issues: [] }),
                      monetizationChatHistory: messages,
                    },
                  }))
                }
                onUpdateReviewChat={(messages) =>
                  updateProjectById(boundId, (p) => ({
                    ...p,
                    review: {
                      ...(p.review || { critique: null, issues: [] }),
                      chatHistory: messages,
                    },
                  }))
                }
                onAddReviewIssue={(issue) => {
                  updateProjectById(boundId, (p) => {
                    const currentReview = p.review || { critique: null, issues: [] };
                    const newIssue = {
                      ...issue,
                      id: makeId('issue'),
                      status: 'open' as const,
                      chatHistory: [],
                    };
                    return {
                      ...p,
                      review: {
                        ...currentReview,
                        issues: [newIssue, ...(currentReview.issues || [])],
                      },
                    };
                  });
                  showToast('ایراد جدید به لیست اضافه شد.');
                }}
                onToggleIssueResolved={handleToggleIssueResolved}
                onDeleteIssue={handleDeleteIssue}
                onOpenIssueChat={(issue) => setRefineIssueId(issue.id)}
                onRunInCodeEditor={(payload) => {
                  setPendingEditorPrompt(payload);
                  setCodeEditorOpen(true);
                }}
                onGoToRepo={() => setActiveTab('repo')}
              />
            );
          })()}

          {activeTab === 'design' && (() => {
            const boundId = activeProject.id;
            return (
              <EditorSkillsView
                key={boundId}
                project={activeProject}
                settings={aiSettings}
                onChangeSkills={(nextSkills) =>
                  updateProjectById(boundId, (p) => ({
                    ...p,
                    editorSkills: nextSkills,
                  }))
                }
                onSaveDesignReview={(filePath, review) =>
                  updateProjectById(boundId, (p) => ({
                    ...p,
                    designReviews: {
                      ...(p.designReviews || {}),
                      [filePath]: review,
                    },
                  }))
                }
                onRemoveDesignDraft={(filePath) =>
                  updateProjectById(boundId, (p) => {
                    const prev = p.designReviews?.[filePath];
                    if (!prev) return p;
                    return {
                      ...p,
                      designReviews: {
                        ...(p.designReviews || {}),
                        [filePath]: { ...prev, updatedCode: undefined, diffStats: undefined },
                      },
                    };
                  })
                }
                onGoToRepo={() => setActiveTab('repo')}
                onOpenCodeEditor={() => setCodeEditorOpen(true)}
              />
            );
          })()}

          {activeTab === 'ideas' && (() => {
            const boundId = activeProject.id;
            return (
              <IdeasView
                key={boundId}
                project={activeProject}
                settings={aiSettings}
                syncingAfterPull={syncingAfterPull}
                onSyncAfterPull={() => void handleSyncAfterPull(activeProject)}
                onIdeasChange={(ideas) =>
                  updateProjectById(boundId, (p) => ({ ...p, ideas }))
                }
                onUpdateGoals={(goals: GoalItem[]) =>
                  updateProjectById(boundId, (p) => ({ ...p, goals }))
                }
                onUpdateIdeaItems={(ideaItems) =>
                  updateProjectById(boundId, (p) => ({ ...p, ideaItems }))
                }
                onUpdateAiSuggestedIdeas={(aiSuggestedIdeas) =>
                  updateProjectById(boundId, (p) => ({ ...p, aiSuggestedIdeas }))
                }
                onUpdateIdeasChat={(ideasChatHistory) =>
                  updateProjectById(boundId, (p) => ({ ...p, ideasChatHistory }))
                }
                onRoadmapGenerated={(roadmap: ProjectRoadmap) =>
                  updateProjectById(boundId, (p) => {
                    const plannedIds = new Set<string>();
                    const plannedNums = new Set<number>();
                    for (const ph of roadmap.phases || []) {
                      for (const st of ph.stages || []) {
                        for (const id of st.relatedIdeaIds || []) plannedIds.add(id);
                        for (const num of st.relatedIdeaNumbers || []) plannedNums.add(num);
                      }
                    }
                    const nextIdeaItems = (p.ideaItems || []).map((item) => {
                      if (item.status === 'done') return item;
                      const isLinked =
                        plannedIds.has(item.id) ||
                        (typeof item.number === 'number' && plannedNums.has(item.number));
                      return isLinked ? { ...item, status: 'planned' as const } : item;
                    });
                    return { ...p, roadmap, ideaItems: nextIdeaItems };
                  })
                }
                onGoToRoadmap={() => setActiveTab('roadmap')}
                focusIdeaId={focusIdeaId}
                onClearFocusIdea={handleClearFocusIdea}
                onJumpToRoadmapByIdea={(ideaNumber) => {
                  setRoadmapIdeaFilter(ideaNumber);
                  setActiveTab('roadmap');
                }}
                linkingIdeas={linkingIdeas}
                onAutoLinkIdeas={() => void handleAutoLinkIdeasToRoadmap()}
                onOpenIdeaChat={(idea) => setRefineIdeaId(idea.id)}
                onAddIdeaToRoadmap={handleAddIdeaToRoadmap}
              />
            );
          })()}

          {activeTab === 'chat' && (() => {
            const boundId = activeProject.id;
            return (
              <ChatView
                key={boundId}
                project={activeProject}
                settings={aiSettings}
                onUpdateChatHistory={(chatHistory) =>
                  updateProjectById(boundId, (p) => ({ ...p, chatHistory }))
                }
                onGoToIdeas={() => setActiveTab('ideas')}
              />
            );
          })()}

          {activeTab === 'repo' && (
            <RepoView
              key={activeProject.id}
              project={activeProject}
              projects={projects}
              repoSyncStatuses={repoSyncStatuses}
              pullingProjectIds={pullingProjectIds}
              settings={aiSettings}
              syncingAfterPull={syncingAfterPull}
              onSyncAfterPull={() => void handleSyncAfterPull(activeProject)}
              onRepoSynced={handleRepoSynced}
              onSelectProject={handleSelectProject}
              onPullProject={(target) => void handlePullProjectFromSidebar(target)}
              onDeleteProject={handleDeleteProject}
              autoCloneUrl={
                pendingAutoClone?.projectId === activeProject.id ? pendingAutoClone.url : null
              }
              onAutoCloneConsumed={() => setPendingAutoClone(null)}
              onOpenSettings={() => setActiveTab('settings')}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={aiSettings}
              onChangeSettings={handleChangeAISettings}
              hasServerGeminiKey={hasServerGeminiKey}
              theme={theme}
              onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              projects={projects}
              onImportProjects={(imported) => {
                const normalized = imported.map((p) => ({
                  ...p,
                  ideaItems: normalizeIdeaNumbers(p.ideaItems || []),
                }));
                setProjects(normalized);
                setActiveProjectId(normalized[0].id);
              }}
            />
          )}
        </main>
      </div>

      {/* Resizable VS Code-style AI Code Editor Workspace */}
      {codeEditorOpen && (
        <AICodeEditorWorkspace
          project={activeProject}
          settings={aiSettings}
          pulling={quickPulling}
          syncing={syncingAfterPull}
          reviewing={reviewLoading}
          onPull={() => void handleQuickPull()}
          onForcePull={() => void handleQuickPull(true)}
          onExitEditor={() => setCodeEditorOpen(false)}
          onGoToRepo={() => {
            setCodeEditorOpen(false);
            setActiveTab('repo');
          }}
          onGoToRoadmap={() => {
            setCodeEditorOpen(false);
            setActiveTab('roadmap');
          }}
          onOpenSkills={() => {
            setCodeEditorOpen(false);
            setActiveTab('design');
          }}
          onToggleStageDone={handleToggleStageDone}
          onMarkStageDone={handleMarkStageDone}
          onToggleIssueResolved={handleToggleIssueResolved}
          onMarkIssueResolved={handleMarkIssueResolved}
          onMarkDesignIssueDone={(issueId) =>
            updateActiveProject((p) => {
              const current = p.review || { critique: null, issues: [] };
              const da = current.designAudit;
              if (!da) return p;
              return {
                ...p,
                review: {
                  ...current,
                  designAudit: {
                    ...da,
                    issues: (da.issues || []).map((iss) =>
                      iss.id === issueId ? { ...iss, done: true } : iss
                    ),
                  },
                },
              };
            })
          }
          onMarkBackendSectionDone={(sectionId) =>
            updateActiveProject((p) => {
              const current = p.review || { critique: null, issues: [] };
              const ba = current.backendAnalysis;
              if (!ba) return p;
              return {
                ...p,
                review: {
                  ...current,
                  backendAnalysis: {
                    ...ba,
                    sections: (ba.sections || []).map((sec) =>
                      sec.id === sectionId ? { ...sec, done: true } : sec
                    ),
                  },
                },
              };
            })
          }
          onSyncAfterPull={() => void handleSyncAfterPull(activeProject)}
          onRunReview={() => void runProjectReview(activeProject)}
          onAttachLocalWorkspace={handleAttachLocalWorkspace}
          onAttachGitHubRepo={(repo, url) => {
            handleRepoSynced(repo, url, activeProject.id, { allowAttachToOrigin: true });
          }}
          onChangeSettings={(next) => {
            setAISettings(next);
          }}
          onNotify={showToast}
          onLocalFilesChanged={handleLocalFilesChanged}
          pendingPrompt={pendingEditorPrompt}
          onPendingPromptConsumed={() => setPendingEditorPrompt(null)}
        />
      )}

      {/* Confirm Pull Risk Modal when local edits would be wiped */}
      <PullRiskModal
        open={Boolean(pendingPullRisk)}
        repoId={pendingPullRisk?.repoId || ''}
        repoName={pendingPullRisk?.project.name}
        modifiedFiles={pendingPullRisk?.modifiedFiles || []}
        busy={confirmingPullRisk}
        onCancel={() => {
          if (!confirmingPullRisk) setPendingPullRisk(null);
        }}
        onConfirmOverwrite={() => {
          const risk = pendingPullRisk;
          if (!risk || confirmingPullRisk) return;
          setPendingPullRisk(null);
          setConfirmingPullRisk(true);
          showToast('در حال دریافت آخرین تغییرات از گیت‌هاب (Pull)...');
          const task =
            risk.source === 'quick'
              ? handleQuickPull(true)
              : handlePullProjectFromSidebar(risk.project, {
                  ...(risk.opts || {}),
                  confirmOverwriteLocalChanges: true,
                });
          void task.finally(() => {
            setConfirmingPullRisk(false);
          });
        }}
      />

      {/* Per-stage AI refinement drawer */}
      <StageRefineDrawer
        key={`stage-${activeProject.id}`}
        open={Boolean(refineTarget)}
        onClose={() => setRefineTarget(null)}
        phaseTitle={activeRefinePhase?.title || ''}
        stage={activeRefineStage}
        repoId={activeProject.repoId}
        mainGoal={activeProject.mainGoal || ''}
        goals={activeProject.goals || []}
        ideas={activeProject.ideas}
        ideaItems={activeProject.ideaItems || []}
        editorSkills={activeProject.editorSkills || []}
        targetStack={activeProject.roadmap?.targetStack || []}
        settings={aiSettings}
        onApplyStageUpdate={handleApplyStageUpdate}
        onSaveStageHistory={handleSaveStageHistory}
      />

      {/* Per-issue AI refinement drawer */}
      <IssueRefineDrawer
        key={`issue-${activeProject.id}`}
        open={Boolean(refineIssueId)}
        onClose={() => setRefineIssueId(null)}
        issue={activeRefineIssue}
        repoId={activeProject.repoId}
        ideas={activeProject.ideas}
        settings={aiSettings}
        onApplyIssueUpdate={handleApplyIssueUpdate}
        onSaveIssueHistory={handleSaveIssueHistory}
      />

      {/* Per-idea AI chat & prompt drawer */}
      <IdeaRefineDrawer
        key={`idea-${activeProject.id}`}
        open={Boolean(refineIdeaId)}
        onClose={() => setRefineIdeaId(null)}
        idea={activeRefineIdea}
        project={activeProject}
        settings={aiSettings}
        isLinkedToRoadmap={isActiveRefineIdeaLinked}
        onSaveIdeaHistory={handleSaveIdeaHistory}
        onApplyIdeaUpdate={handleApplyIdeaUpdate}
        onAddIdeaToRoadmap={handleAddIdeaToRoadmap}
      />

      {/* Manual stage add/edit modal */}
      <StageEditModal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        phaseTitle={editTarget?.phase.title || ''}
        initialStage={editTarget?.stage || null}
        ideaItems={activeProject.ideaItems || []}
        onSave={handleSaveManualStage}
      />

      {/* New project modal */}
      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onCreate={handleCreateProject}
      />

      {/* Full site guide modal */}
      <SiteGuideModal
        open={siteGuideOpen}
        onClose={() => setSiteGuideOpen(false)}
        onNavigateTab={(tab) => setActiveTab(tab)}
        onOpenCodeEditor={handleOpenCodeEditor}
        onOpenBrowserTest={handleOpenBrowserTest}
      />

      {/* User account modal */}
      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        currentProjects={projects}
        onClose={closeAuthModal}
        onAuthenticated={handleAuthenticated}
      />

      <ProjectsSwitcherModal
        open={projectSwitcherOpen}
        projects={projects}
        filteredProjects={filteredSidebarProjects}
        activeProjectId={activeProject.id}
        repoSyncStatuses={repoSyncStatuses}
        pullingProjectIds={pullingProjectIds}
        pullingAllRepos={pullingAllRepos}
        searchQuery={sidebarRepoSearch}
        openSidebarMenuId={openSidebarMenuId}
        onSearchChange={setSidebarRepoSearch}
        onClose={handleCloseProjectSwitcher}
        onPullAll={handlePullAllStable}
        onOpenNewProject={openNewProjectModal}
        onSelectProject={handleSelectProject}
        onPullProject={handlePullProjectStable}
        onDeleteProject={handleDeleteProjectStable}
        onCloseSidebarMenu={handleCloseSidebarMenu}
      />

      <MobileBottomNav
        activeTab={activeTab}
        mobileMenuOpen={mobileMenuOpen}
        onSelectTab={setActiveTab}
        onOpenMobileMenu={handleOpenMobileMenu}
      />

      {/* Crisp ephemeral toast */}
      {toast && (
        <div
          className={`fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-5 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-lg text-[12px] font-medium shadow-xl border transition-[opacity,transform] duration-200 max-w-[calc(100vw-2rem)] text-center ${
            toast.tone === 'err'
              ? 'bg-red-600 text-white border-red-500/80'
              : 'bg-zinc-900 dark:bg-[#161619] text-white dark:text-zinc-100 border-zinc-800 dark:border-white/[0.1]'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
    </AIModeProvider>
  );
}
