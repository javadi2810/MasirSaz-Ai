'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileDiff,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GripVertical,
  ImagePlus,
  Keyboard,
  Loader2,
  Map as MapIcon,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  SquareSplitHorizontal,
  Trash2,
  Undo2,
  Upload,
  WrapText,
  X,
} from 'lucide-react';
import type { AISettings, CommitChangedFile, ProjectData, RepoSummary, TreeEntry } from '@/types';
import {
  copyRepoEntryApi,
  createRepoFolderApi,
  deleteRepoEntryApi,
  downloadRepoZipApi,
  fetchRepoChangesApi,
  fetchRepoDiffApi,
  fetchRepoFileUniversalApi,
  fetchRepoTreeApi,
  renameRepoEntryApi,
  revertRepoFileApi,
  saveRepoFileApi,
  searchRepoFilesApi,
  uploadRepoBinaryFileApi,
  type CodeEditorProposedDelete,
  type CodeEditorProposedEdit,
  type EditorFileKind,
  type RepoSearchMatch,
} from '@/lib/api';
import {
  loadEditorPanelWidthAsync,
  loadRepoFileTreeAsync,
  saveEditorPanelWidthAsync,
  saveRepoFileTreeAsync,
} from '@/lib/storage';
import {
  INTERNAL_DRAG_MIME,
  NestedFileTree,
  type ExplorerClipboardItem,
} from '@/components/NestedFileTree';
import { PullRiskModal } from '@/components/repo/PullRiskModal';
import { ScratchToGitHubCard } from '@/components/repo/ScratchToGitHubCard';
import { CodeMirrorEditor, getLanguageLabel, type CursorPosition } from './CodeMirrorEditor';
import { SafeMarkdownPreview, UniversalFileViewer } from './UniversalFileViewer';
import { QuickOpenModal } from './QuickOpenModal';
import { EditorRoadmapPanel, findNextUndoneStage } from './EditorRoadmapPanel';
import { EditorReviewPanel, findNextOpenIssue } from './EditorReviewPanel';
import { ProjectPreviewModal } from './ProjectPreviewModal';
import { InlineSplitPreviewPane } from './InlineSplitPreviewPane';
import { DiffViewer } from './DiffViewer';
import { ImageGeneratorModal } from './ImageGeneratorModal';
import { MoveCopyEntryModal } from './MoveCopyEntryModal';
import { ExplorerShortcutsModal } from './ExplorerShortcutsModal';
import {
  CodeEditorChatPanel,
  type ActiveIssueMeta,
  type ActiveStageMeta,
  type EditorChatMessage,
} from './CodeEditorChatPanel';
import {
  computeLineHighlights,
  getFirstHighlightedLine,
  type LineHighlightDiff,
} from './inlineDiff';

interface OpenTab {
  path: string;
  content: string;
  savedContent: string;
  kind: EditorFileKind;
  mimeType?: string;
  size?: number;
  rawUrl?: string;
  downloadUrl?: string;
  hexPreview?: string;
  truncated?: boolean;
  previewMode?: boolean;
  highlightedLines?: LineHighlightDiff;
  scrollToLine?: number;
  scrollRequestId?: number;
}

interface ActiveDiffState {
  title: string;
  subtitle?: string;
  originalLabel: string;
  modifiedLabel: string;
  original: string;
  modified: string;
  proposedEdit?: { messageId?: string; edit: CodeEditorProposedEdit };
}

type SideTab = 'files' | 'roadmap' | 'review';

interface AICodeEditorWorkspaceProps {
  project: ProjectData;
  settings: AISettings;
  pulling: boolean;
  syncing?: boolean;
  reviewing?: boolean;
  onPull: () => void;
  onForcePull: () => void;
  onExitEditor: () => void;
  onGoToRepo: () => void;
  onGoToRoadmap?: () => void;
  onOpenSkills?: () => void;
  onAttachLocalWorkspace?: (template: 'blank' | 'static-html') => Promise<void>;
  onAttachGitHubRepo?: (repo: RepoSummary, url: string) => void;
  onChangeSettings?: (next: AISettings) => void;
  onToggleStageDone: (phaseId: string, stageId: string) => void;
  onMarkStageDone?: (phaseId: string, stageId: string, note?: string) => void;
  onToggleIssueResolved: (issueId: string) => void;
  onMarkIssueResolved?: (issueId: string, note?: string) => void;
  onMarkDesignIssueDone?: (issueId: string) => void;
  onMarkBackendSectionDone?: (sectionId: string) => void;
  onSyncAfterPull?: () => void;
  onRunReview?: () => void;
  onNotify: (text: string, tone?: 'ok' | 'err') => void;
  onLocalFilesChanged?: (
    repoId: string,
    modifiedCount: number,
    modifiedFiles: CommitChangedFile[]
  ) => void;
  pendingPrompt?: {
    title: string;
    prompt: string;
    phaseId?: string;
    stageId?: string;
    issueId?: string;
    designIssueId?: string;
    backendSectionId?: string;
  } | null;
  onPendingPromptConsumed?: () => void;
}

const MIN_PANEL_WIDTH = 280;
const MAX_PANEL_WIDTH = 680;
const DEFAULT_PANEL_WIDTH = 360;

function triggerDownloadText(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.split('/').pop() || 'file.txt';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('خواندن فایل ناموفق بود.'));
    reader.readAsDataURL(file);
  });
}

function remapPathPrefix(target: string, fromPath: string, toPath: string): string {
  if (target === fromPath) return toPath;
  if (target.startsWith(`${fromPath}/`)) {
    return `${toPath}${target.slice(fromPath.length)}`;
  }
  return target;
}

function encodePreviewStaticPath(relPath: string): string {
  return relPath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function isPreviewableTextFile(filePath: string, kind: EditorFileKind): boolean {
  if (kind === 'svg') return true;
  const lower = filePath.toLowerCase();
  return (
    lower.endsWith('.md') ||
    lower.endsWith('.mdx') ||
    lower.endsWith('.html') ||
    lower.endsWith('.htm')
  );
}

export function AICodeEditorWorkspace({
  project,
  settings,
  pulling,
  syncing = false,
  reviewing = false,
  onPull,
  onForcePull,
  onExitEditor,
  onGoToRepo,
  onGoToRoadmap,
  onOpenSkills,
  onAttachLocalWorkspace,
  onAttachGitHubRepo,
  onChangeSettings,
  onToggleStageDone,
  onMarkStageDone,
  onToggleIssueResolved,
  onMarkIssueResolved,
  onMarkDesignIssueDone,
  onMarkBackendSectionDone,
  onSyncAfterPull,
  onRunReview,
  onNotify,
  onLocalFilesChanged,
  pendingPrompt,
  onPendingPromptConsumed,
}: AICodeEditorWorkspaceProps) {
  const repoId = project.repoId;
  const isLocalScratch = Boolean(project.repoMeta?.isLocalScratch);
  const [tree, setTree] = useState<TreeEntry[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeFilter, setTreeFilter] = useState('');
  const [creatingFile, setCreatingFile] = useState(false);
  const [creatingWorkspace, setCreatingWorkspace] = useState<null | 'blank' | 'static-html'>(null);
  const [newFilePath, setNewFilePath] = useState('');
  const [modifiedFiles, setModifiedFiles] = useState<CommitChangedFile[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sideTab, setSideTab] = useState<SideTab>('files');
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activePath, setActivePath] = useState('');
  const [selectedFolderPath, setSelectedFolderPath] = useState('');
  const [fileLoading, setFileLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [applyingDiff, setApplyingDiff] = useState(false);
  const [copied, setCopied] = useState(false);
  const [wordWrap, setWordWrap] = useState(false);
  const [fontSize, setFontSize] = useState(13);
  const [cursorPos, setCursorPos] = useState<CursorPosition>({ line: 1, col: 1, totalLines: 1 });
  const [diffView, setDiffView] = useState<ActiveDiffState | null>(null);
  const [chatMessages, setChatMessages] = useState<EditorChatMessage[]>([]);
  const [mobilePane, setMobilePane] = useState<'side' | 'code' | 'ai'>('ai');
  const [unsavedPullWarningOpen, setUnsavedPullWarningOpen] = useState(false);
  const [quickOpenVisible, setQuickOpenVisible] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [splitPreviewOpen, setSplitPreviewOpen] = useState(false);
  const [githubBridgeOpen, setGithubBridgeOpen] = useState(false);
  const [imageGenOpen, setImageGenOpen] = useState(false);
  const [clipboard, setClipboard] = useState<ExplorerClipboardItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ path: string; type: 'file' | 'dir' } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [externalInlineCreate, setExternalInlineCreate] = useState<{
    mode: 'new-file' | 'new-folder';
    parentDir: string;
    nonce: number;
  } | null>(null);
  const [externalRenameRequest, setExternalRenameRequest] = useState<{
    path: string;
    nonce: number;
  } | null>(null);
  const [moveModalState, setMoveModalState] = useState<{
    path: string;
    type: 'file' | 'dir';
    mode: 'move' | 'copy';
  } | null>(null);
  const [movingEntry, setMovingEntry] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [filesSubTab, setFilesSubTab] = useState<'tree' | 'search'>('tree');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchResults, setSearchResults] = useState<RepoSearchMatch[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchTruncated, setSearchTruncated] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [isDragOverTree, setIsDragOverTree] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const [previewRefreshNonce, setPreviewRefreshNonce] = useState(0);
  const [localPendingPrompt, setLocalPendingPrompt] = useState<{
    title: string;
    prompt: string;
    phaseId?: string;
    stageId?: string;
    issueId?: string;
    designIssueId?: string;
    backendSectionId?: string;
  } | null>(null);
  const [activeStageMeta, setActiveStageMeta] = useState<ActiveStageMeta | null>(null);
  const [activeIssueMeta, setActiveIssueMeta] = useState<ActiveIssueMeta | null>(null);

  const [panelWidth, setPanelWidth] = useState<number>(DEFAULT_PANEL_WIDTH);
  const panelWidthLoadedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void loadEditorPanelWidthAsync().then((saved) => {
      if (cancelled) return;
      panelWidthLoadedRef.current = true;
      if (
        typeof saved === 'number' &&
        Number.isFinite(saved) &&
        saved >= MIN_PANEL_WIDTH &&
        saved <= MAX_PANEL_WIDTH
      ) {
        setPanelWidth(saved);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const draggingRef = useRef(false);

  const activeTab = useMemo(
    () => openTabs.find((t) => t.path === activePath) || null,
    [openTabs, activePath]
  );

  const isTextEditable = Boolean(
    activeTab && (activeTab.kind === 'text' || activeTab.kind === 'svg')
  );
  const isDirty = Boolean(
    activeTab && isTextEditable && activeTab.content !== activeTab.savedContent
  );

  const onNotifyRef = useRef(onNotify);
  useEffect(() => {
    onNotifyRef.current = onNotify;
  }, [onNotify]);

  const onLocalFilesChangedRef = useRef(onLocalFilesChanged);
  useEffect(() => {
    onLocalFilesChangedRef.current = onLocalFilesChanged;
  }, [onLocalFilesChanged]);

  const loadedChangesRepoIdRef = useRef<string | null>(null);

  const refreshRepoState = useCallback(async () => {
    if (!repoId) {
      setTree([]);
      setModifiedFiles([]);
      loadedChangesRepoIdRef.current = null;
      return;
    }
    setTreeLoading(true);
    try {
      // Hydrate cached tree structure only on initial load for this repo
      // so deleting files never flashes stale cached entries back.
      if (loadedChangesRepoIdRef.current !== repoId) {
        const cachedTree = await loadRepoFileTreeAsync(repoId);
        if (cachedTree && cachedTree.length > 0) {
          setTree((curr) => (curr.length === 0 ? cachedTree : curr));
        }
      }

      const [treeRes, changesRes] = await Promise.all([
        fetchRepoTreeApi(repoId),
        fetchRepoChangesApi(repoId).catch((err) => {
          console.warn('[AICodeEditorWorkspace] fetchRepoChangesApi failed:', err);
          return { modifiedFiles: [] as CommitChangedFile[] };
        }),
      ]);
      const nextTree = treeRes.tree || [];
      setTree(nextTree);
      setModifiedFiles(changesRes.modifiedFiles || []);
      loadedChangesRepoIdRef.current = repoId;
      void saveRepoFileTreeAsync(repoId, nextTree, project.id);
    } catch (err) {
      onNotifyRef.current(
        err instanceof Error ? err.message : 'خطا در خواندن ساختار فایل‌ها.',
        'err'
      );
    } finally {
      setTreeLoading(false);
    }
  }, [repoId, project.id]);

  useEffect(() => {
    setOpenTabs([]);
    setActivePath('');
    setSelectedFolderPath('');
    setDiffView(null);
    setChatMessages([]);
    setPreviewOpen(false);
    setSplitPreviewOpen(false);
    setClipboard(null);
    setDeleteTarget(null);
    setMoveModalState(null);
    setSearchResults([]);
    setSearchQuery('');
    setPreviewRefreshNonce(0);
    loadedChangesRepoIdRef.current = null;
  }, [repoId]);

  useEffect(() => {
    void refreshRepoState();
  }, [repoId, project.repoMeta?.lastSyncedAt, refreshRepoState]);

  const mergedModifiedFiles = useMemo<CommitChangedFile[]>(() => {
    const unsavedTabs = openTabs
      .filter((t) => (t.kind === 'text' || t.kind === 'svg') && t.content !== t.savedContent)
      .map((t) => ({ path: t.path, status: 'modified' as const }));
    const unsavedSet = new Set(unsavedTabs.map((t) => t.path));
    return [
      ...unsavedTabs,
      ...modifiedFiles.filter((m) => !unsavedSet.has(m.path)),
    ];
  }, [openTabs, modifiedFiles]);

  useEffect(() => {
    if (!repoId || loadedChangesRepoIdRef.current !== repoId) return;
    onLocalFilesChangedRef.current?.(repoId, mergedModifiedFiles.length, mergedModifiedFiles);
  }, [repoId, mergedModifiedFiles]);

  // Smooth drag resizing on RTL right-side AI Code Editor panel
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      const next = Math.round(window.innerWidth - e.clientX);
      const maxAllowed = Math.min(MAX_PANEL_WIDTH, Math.floor(window.innerWidth * 0.56));
      const clamped = Math.max(MIN_PANEL_WIDTH, Math.min(next, maxAllowed));
      setPanelWidth(clamped);
    };
    const onUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  useEffect(() => {
    if (!panelWidthLoadedRef.current) return;
    void saveEditorPanelWidthAsync(panelWidth);
  }, [panelWidth]);

  useEffect(() => {
    if (pendingPrompt) {
      setMobilePane('ai');
    }
  }, [pendingPrompt]);

  const modifiedStatusMap = useMemo(() => {
    const map = new Map<string, CommitChangedFile['status']>();
    for (const m of modifiedFiles) map.set(m.path, m.status);
    return map;
  }, [modifiedFiles]);

  const allFileItems = useMemo(
    () =>
      tree
        .filter((t) => t.type === 'file')
        .map((t) => ({
          path: t.path,
          name: t.name,
          changeStatus: modifiedStatusMap.get(t.path),
        })),
    [tree, modifiedStatusMap]
  );

  const emptyDirPaths = useMemo(
    () => tree.filter((t) => t.type === 'dir').map((t) => t.path),
    [tree]
  );

  const allFolderPaths = useMemo(() => {
    const set = new Set<string>();
    for (const item of tree) {
      const clean = item.path.replace(/^\/+|\/+$/g, '');
      if (!clean) continue;
      const parts = clean.split('/');
      if (item.type === 'dir') {
        let acc = '';
        for (const seg of parts) {
          acc = acc ? `${acc}/${seg}` : seg;
          set.add(acc);
        }
      } else {
        let acc = '';
        for (let i = 0; i < parts.length - 1; i += 1) {
          acc = acc ? `${acc}/${parts[i]}` : parts[i];
          set.add(acc);
        }
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [tree]);

  const treeFiles = useMemo(() => {
    const q = treeFilter.trim().toLowerCase();
    return allFileItems
      .filter((t) => !q || t.path.toLowerCase().includes(q))
      .map((t) => {
        const openTab = openTabs.find((o) => o.path === t.path);
        const dirty = Boolean(
          openTab &&
            (openTab.kind === 'text' || openTab.kind === 'svg') &&
            openTab.content !== openTab.savedContent
        );
        return {
          ...t,
          hasDraft: dirty,
        };
      });
  }, [allFileItems, treeFilter, openTabs]);

  const openIssueCount = useMemo(
    () => (project.review?.issues || []).filter((i) => i.status !== 'resolved').length,
    [project.review]
  );

  const roadmapProgress = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const ph of project.roadmap?.phases || []) {
      for (const st of ph.stages || []) {
        total += 1;
        if (st.done) done += 1;
      }
    }
    return { total, done };
  }, [project.roadmap]);

  const handleOpenFile = async (relPath: string, targetLine?: number) => {
    if (!repoId) return;
    setDiffView(null);
    const existing = openTabs.find((t) => t.path === relPath);
    if (existing) {
      if (typeof targetLine === 'number' && targetLine > 0) {
        const scrollRequestId = Date.now();
        setOpenTabs((prev) =>
          prev.map((t) =>
            t.path === relPath
              ? { ...t, previewMode: false, scrollToLine: targetLine, scrollRequestId }
              : t
          )
        );
      }
      setActivePath(relPath);
      setMobilePane('code');
      return;
    }
    setFileLoading(true);
    try {
      const res = await fetchRepoFileUniversalApi(repoId, relPath);
      const kind: EditorFileKind = res.file.kind || 'text';
      const jump = typeof targetLine === 'number' && targetLine > 0;
      setOpenTabs((prev) => [
        ...prev,
        {
          path: res.file.path,
          content: res.file.content || '',
          savedContent: res.file.content || '',
          kind,
          mimeType: res.file.mimeType,
          size: res.file.size,
          rawUrl: res.file.rawUrl,
          downloadUrl: res.file.downloadUrl,
          hexPreview: res.file.hexPreview,
          truncated: res.file.truncated,
          previewMode: jump ? false : kind === 'svg',
          scrollToLine: jump ? targetLine : undefined,
          scrollRequestId: jump ? Date.now() : undefined,
        },
      ]);
      setActivePath(res.file.path);
      setMobilePane('code');
    } catch (err) {
      onNotifyRef.current(
        err instanceof Error ? err.message : 'امکان باز کردن این فایل وجود ندارد.',
        'err'
      );
    } finally {
      setFileLoading(false);
    }
  };

  const handleCreateFileInline = async (rawPath: string) => {
    if (!repoId) return;
    const cleaned = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleaned) return;
    if (cleaned.split('/').some((s) => s === '..' || s === '.git' || s === '.masirsaz-meta.json')) {
      onNotifyRef.current('مسیر فایل نامعتبر است.', 'err');
      return;
    }
    try {
      await saveRepoFileApi(repoId, cleaned, '');
      setOpenTabs((prev) =>
        prev.some((t) => t.path === cleaned)
          ? prev
          : [...prev, { path: cleaned, content: '', savedContent: '', kind: 'text' }]
      );
      setActivePath(cleaned);
      setDiffView(null);
      setNewFilePath('');
      setCreatingFile(false);
      setMobilePane('code');
      setPreviewRefreshNonce((n) => n + 1);
      await refreshRepoState();
      onNotifyRef.current(`فایل جدید ${cleaned} ساخته شد.`);
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در ساخت فایل جدید.', 'err');
    }
  };

  const handleCreateNewFile = async () => {
    await handleCreateFileInline(newFilePath);
  };

  const handleCreateFolderInline = async (rawPath: string) => {
    if (!repoId) return;
    const cleaned = rawPath.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!cleaned) return;
    try {
      const res = await createRepoFolderApi(repoId, cleaned);
      setSelectedFolderPath(res.entry.path);
      await refreshRepoState();
      onNotifyRef.current(`پوشه ${res.entry.path} ساخته شد.`);
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در ساخت پوشه.', 'err');
    }
  };

  const handleRenameEntry = useCallback(async (fromPath: string, toPath: string) => {
    if (!repoId || fromPath === toPath) return;
    try {
      const res = await renameRepoEntryApi(repoId, fromPath, toPath);
      const src = res.moved.fromPath;
      const dst = res.moved.toPath;
      setOpenTabs((prev) =>
        prev.map((t) => {
          const nextPath = remapPathPrefix(t.path, src, dst);
          if (nextPath === t.path) return t;
          return { ...t, path: nextPath };
        })
      );
      setActivePath((curr) => remapPathPrefix(curr, src, dst));
      setSelectedFolderPath((curr) => remapPathPrefix(curr, src, dst));
      setClipboard((curr) =>
        curr ? { ...curr, path: remapPathPrefix(curr.path, src, dst) } : null
      );
      setDiffView((curr) =>
        curr ? { ...curr, title: remapPathPrefix(curr.title, src, dst) } : null
      );
      setPreviewRefreshNonce((n) => n + 1);
      await refreshRepoState();
      onNotifyRef.current(`انتقال / تغییر نام انجام شد: ${dst}`);
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در انتقال یا تغییر نام.', 'err');
      throw err;
    }
  }, [repoId, refreshRepoState]);

  const handleMoveEntry = useCallback(
    async (fromPath: string, targetDir: string) => {
      const baseName = fromPath.split('/').pop() || fromPath;
      const cleanDir = targetDir.replace(/^\/+|\/+$/g, '');
      const toPath = cleanDir ? `${cleanDir}/${baseName}` : baseName;
      if (toPath === fromPath) return;
      await handleRenameEntry(fromPath, toPath);
    },
    [handleRenameEntry]
  );

  const handleMoveOrCopyConfirm = useCallback(
    async (fromPath: string, targetDir: string, mode: 'move' | 'copy') => {
      if (!repoId || movingEntry) return;
      setMovingEntry(true);
      const baseName = fromPath.split('/').pop() || fromPath;
      const cleanDir = targetDir.replace(/^\/+|\/+$/g, '');
      const toPath = cleanDir ? `${cleanDir}/${baseName}` : baseName;
      try {
        if (mode === 'move') {
          await handleRenameEntry(fromPath, toPath);
          setClipboard((curr) => (curr && curr.path === fromPath && curr.mode === 'cut' ? null : curr));
        } else {
          const res = await copyRepoEntryApi(repoId, fromPath, toPath, true);
          setPreviewRefreshNonce((n) => n + 1);
          await refreshRepoState();
          onNotifyRef.current(`کپی انجام شد: ${res.copied.toPath}`);
        }
        setMoveModalState(null);
      } catch (err) {
        if (mode !== 'move') {
          onNotifyRef.current(err instanceof Error ? err.message : 'خطا در کپی فایل یا پوشه.', 'err');
        }
      } finally {
        setMovingEntry(false);
      }
    },
    [repoId, movingEntry, handleRenameEntry, refreshRepoState]
  );

  const handleConfirmDelete = async () => {
    if (!repoId || !deleteTarget || deleting) return;
    setDeleting(true);
    const target = deleteTarget;
    try {
      await deleteRepoEntryApi(repoId, target.path);
      const matchesDeleted = (p: string) =>
        p === target.path || p.startsWith(`${target.path}/`);
      setOpenTabs((prev) => {
        const next = prev.filter((t) => !matchesDeleted(t.path));
        setActivePath((curr) =>
          matchesDeleted(curr) ? (next.length > 0 ? next[next.length - 1].path : '') : curr
        );
        return next;
      });
      setSelectedFolderPath((curr) => (matchesDeleted(curr) ? '' : curr));
      setDiffView((curr) => (curr && matchesDeleted(curr.title) ? null : curr));
      setClipboard((curr) => (curr && matchesDeleted(curr.path) ? null : curr));
      setTree((prev) => {
        const nextTree = prev.filter((item) => !matchesDeleted(item.path));
        void saveRepoFileTreeAsync(repoId, nextTree, project.id);
        return nextTree;
      });
      setDeleteTarget(null);
      setPreviewRefreshNonce((n) => n + 1);
      await refreshRepoState();
      onNotifyRef.current(
        `${target.type === 'dir' ? 'پوشه' : 'فایل'} ${target.path} حذف شد.`
      );
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در حذف مورد.', 'err');
    } finally {
      setDeleting(false);
    }
  };

  const handlePasteEntry = useCallback(async (targetDir: string) => {
    if (!repoId || !clipboard) return;
    const baseName = clipboard.path.split('/').pop() || clipboard.path;
    const cleanDir = targetDir.replace(/^\/+|\/+$/g, '');
    const toPath = cleanDir ? `${cleanDir}/${baseName}` : baseName;
    try {
      if (clipboard.mode === 'copy') {
        const res = await copyRepoEntryApi(repoId, clipboard.path, toPath, true);
        setPreviewRefreshNonce((n) => n + 1);
        await refreshRepoState();
        onNotifyRef.current(`کپی انجام شد: ${res.copied.toPath}`);
      } else {
        if (toPath === clipboard.path) {
          setClipboard(null);
          return;
        }
        await handleRenameEntry(clipboard.path, toPath);
        setClipboard(null);
      }
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در Paste.', 'err');
    }
  }, [repoId, clipboard, handleRenameEntry, refreshRepoState]);

  const handleDuplicateEntry = useCallback(async (relPath: string) => {
    if (!repoId) return;
    try {
      const res = await copyRepoEntryApi(repoId, relPath, relPath, true);
      setPreviewRefreshNonce((n) => n + 1);
      await refreshRepoState();
      onNotifyRef.current(`نسخه کپی ساخته شد: ${res.copied.toPath}`);
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در تکثیر مورد.', 'err');
    }
  }, [repoId, refreshRepoState]);

  const handleCopyPath = async (relPath: string) => {
    try {
      await navigator.clipboard.writeText(relPath);
      onNotifyRef.current(`مسیر کپی شد: ${relPath}`);
    } catch {
      onNotifyRef.current('کپی مسیر در کلیپ‌بورد انجام نشد.', 'err');
    }
  };

  const handleDownloadRepoFile = (relPath: string) => {
    if (!repoId) return;
    const url = `/api/repos/${encodeURIComponent(repoId)}/raw?path=${encodeURIComponent(relPath)}&download=1`;
    const a = document.createElement('a');
    a.href = url;
    a.download = relPath.split('/').pop() || 'file';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    if (!repoId || uploadingFiles) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setUploadingFiles(true);
    let okCount = 0;
    try {
      const targetDir = selectedFolderPath.replace(/^\/+|\/+$/g, '');
      for (const file of files) {
        if (file.size > 8 * 1024 * 1024) {
          onNotifyRef.current(`حجم فایل ${file.name} بیش از ۸ مگابایت است.`, 'err');
          continue;
        }
        const safeName = file.name.replace(/[\\/]+/g, '_').trim();
        if (!safeName) continue;
        const relPath = targetDir ? `${targetDir}/${safeName}` : safeName;
        const base64 = await readFileAsBase64(file);
        await uploadRepoBinaryFileApi(repoId, relPath, base64);
        okCount += 1;
      }
      if (okCount > 0) {
        setPreviewRefreshNonce((n) => n + 1);
        await refreshRepoState();
        onNotifyRef.current(`${okCount} فایل با موفقیت آپلود شد.`);
      }
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در آپلود فایل.', 'err');
    } finally {
      setUploadingFiles(false);
    }
  };

  const handleRunProjectSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!repoId) return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearchTruncated(false);
      return;
    }
    setSearchLoading(true);
    try {
      const res = await searchRepoFilesApi(repoId, q, searchCaseSensitive);
      setSearchResults(res.matches || []);
      setSearchTruncated(Boolean(res.truncated));
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در جست‌وجوی پروژه.', 'err');
    } finally {
      setSearchLoading(false);
    }
  };

  const handleCloseTab = (relPath: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.path !== relPath);
      if (activePath === relPath) {
        setActivePath(next.length > 0 ? next[next.length - 1].path : '');
      }
      return next;
    });
    if (diffView?.title === relPath) setDiffView(null);
  };

  const handleSaveActive = useCallback(async () => {
    if (!repoId || !activeTab || !isTextEditable || saving) return;
    setSaving(true);
    try {
      await saveRepoFileApi(repoId, activeTab.path, activeTab.content);
      setOpenTabs((prev) =>
        prev.map((t) =>
          t.path === activeTab.path ? { ...t, savedContent: t.content } : t
        )
      );
      setPreviewRefreshNonce((n) => n + 1);
      await refreshRepoState();
      onNotifyRef.current(`فایل ${activeTab.path} ذخیره شد.`);
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در ذخیره فایل.', 'err');
    } finally {
      setSaving(false);
    }
  }, [repoId, activeTab, isTextEditable, saving, refreshRepoState]);

  // Global IDE & file-explorer shortcuts:
  // Ctrl+P Quick Open, Ctrl+S Save, plus Copy/Cut/Paste/Duplicate/Move/Rename/Delete
  // when focus is not inside a text input or CodeMirror editor.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const lower = e.key.toLowerCase();

      if (mod && lower === 'p') {
        e.preventDefault();
        setQuickOpenVisible((v) => !v);
        return;
      }
      if (mod && lower === 's') {
        e.preventDefault();
        void handleSaveActive();
        return;
      }

      if (!repoId || quickOpenVisible || moveModalState || deleteTarget || shortcutsOpen) {
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable ||
        Boolean(target?.closest?.('.cm-editor'))
      ) {
        return;
      }

      const activeEntry = selectedFolderPath
        ? { path: selectedFolderPath, type: 'dir' as const }
        : activePath
        ? { path: activePath, type: 'file' as const }
        : null;

      // Avoid hijacking normal browser text selection copy
      const hasTextSelection = Boolean(window.getSelection?.()?.toString().trim());

      if (mod && lower === 'c' && activeEntry && !hasTextSelection) {
        e.preventDefault();
        setClipboard({ mode: 'copy', path: activeEntry.path, type: activeEntry.type });
        onNotifyRef.current(`کپی شد: ${activeEntry.path}`);
      } else if (mod && lower === 'x' && activeEntry && !hasTextSelection) {
        e.preventDefault();
        setClipboard({ mode: 'cut', path: activeEntry.path, type: activeEntry.type });
        onNotifyRef.current(`آماده انتقال: ${activeEntry.path}`);
      } else if (mod && lower === 'v' && clipboard) {
        e.preventDefault();
        const destDir =
          selectedFolderPath ||
          (activePath && activePath.includes('/')
            ? activePath.slice(0, activePath.lastIndexOf('/'))
            : '');
        void handlePasteEntry(destDir);
      } else if (mod && lower === 'd' && activeEntry) {
        e.preventDefault();
        void handleDuplicateEntry(activeEntry.path);
      } else if (e.altKey && lower === 'm' && activeEntry) {
        e.preventDefault();
        setMoveModalState({ path: activeEntry.path, type: activeEntry.type, mode: 'move' });
      } else if (e.key === 'F2' && activeEntry) {
        e.preventDefault();
        setSideTab('files');
        setFilesSubTab('tree');
        setMobilePane('side');
        setSidebarOpen(true);
        setExternalRenameRequest({ path: activeEntry.path, nonce: Date.now() });
      } else if (e.key === 'Delete' && activeEntry) {
        e.preventDefault();
        setDeleteTarget(activeEntry);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    repoId,
    activePath,
    selectedFolderPath,
    clipboard,
    quickOpenVisible,
    moveModalState,
    deleteTarget,
    shortcutsOpen,
    handleSaveActive,
    handlePasteEntry,
    handleDuplicateEntry,
  ]);

  const handleRevertActive = async () => {
    if (!repoId || !activeTab || !isTextEditable || reverting) return;
    setReverting(true);
    try {
      const res = await revertRepoFileApi(repoId, activeTab.path);
      setOpenTabs((prev) =>
        prev.map((t) =>
          t.path === activeTab.path
            ? {
                ...t,
                content: res.content,
                savedContent: res.content,
                highlightedLines: undefined,
                scrollToLine: undefined,
              }
            : t
        )
      );
      setDiffView(null);
      setPreviewRefreshNonce((n) => n + 1);
      await refreshRepoState();
      onNotifyRef.current(`فایل ${activeTab.path} به آخرین کامیت بازگردانده شد.`);
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در بازگردانی فایل.', 'err');
    } finally {
      setReverting(false);
    }
  };

  const handleViewActiveDiff = async () => {
    if (!repoId || !activeTab || !isTextEditable) return;
    if (diffView && !diffView.proposedEdit && diffView.title === activeTab.path) {
      setDiffView(null);
      return;
    }
    try {
      const res = await fetchRepoDiffApi(repoId, activeTab.path);
      setDiffView({
        title: activeTab.path,
        subtitle: res.diff.isNew ? 'فایل جدید' : 'مقایسه آخرین کامیت (HEAD) با نسخه فعلی ادیتور',
        originalLabel: 'آخرین کامیت (HEAD)',
        modifiedLabel: isDirty ? 'ادیتور (ذخیره‌نشده)' : 'نسخه ذخیره‌شده روی سرور',
        original: res.diff.original,
        modified: activeTab.content,
      });
      setMobilePane('code');
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در محاسبه تغییرات فایل.', 'err');
    }
  };

  const handlePreviewProposedEdit = async (edit: CodeEditorProposedEdit, messageId?: string) => {
    let current = '';
    const existing = openTabs.find((t) => t.path === edit.path);
    if (existing && (existing.kind === 'text' || existing.kind === 'svg')) {
      current = existing.content;
    } else if (repoId) {
      try {
        const res = await fetchRepoFileUniversalApi(repoId, edit.path);
        current = res.file.content || '';
      } catch {
        current = '';
      }
    }
    setDiffView({
      title: edit.path,
      subtitle: edit.summary,
      originalLabel: current ? 'نسخه فعلی فایل' : 'فایل جدید',
      modifiedLabel: 'پیشنهاد AI Code Editor',
      original: current,
      modified: edit.content,
      proposedEdit: { messageId, edit },
    });
    setMobilePane('code');
  };

  const applyEditToDisk = async (edit: CodeEditorProposedEdit, messageId?: string) => {
    if (!repoId) throw new Error('ابتدا فضای کاری محلی بسازید یا ریپازیتوری را کلون کنید.');

    let previousContent = '';
    const existingOpen = openTabs.find((t) => t.path === edit.path);
    if (existingOpen && (existingOpen.kind === 'text' || existingOpen.kind === 'svg')) {
      previousContent = existingOpen.content;
    } else {
      try {
        const res = await fetchRepoFileUniversalApi(repoId, edit.path);
        previousContent = res.file.content || '';
      } catch {
        previousContent = '';
      }
    }

    const highlightedLines = computeLineHighlights(previousContent, edit.content);
    const scrollToLine = getFirstHighlightedLine(highlightedLines);
    const scrollRequestId = Date.now();

    await saveRepoFileApi(repoId, edit.path, edit.content);
    setOpenTabs((prev) => {
      const exists = prev.some((t) => t.path === edit.path);
      if (exists) {
        return prev.map((t) =>
          t.path === edit.path
            ? {
                ...t,
                content: edit.content,
                savedContent: edit.content,
                kind: t.kind === 'binary' ? 'text' : t.kind,
                previewMode: false,
                highlightedLines,
                scrollToLine,
                scrollRequestId,
              }
            : t
        );
      }
      return [
        ...prev,
        {
          path: edit.path,
          content: edit.content,
          savedContent: edit.content,
          kind: 'text',
          previewMode: false,
          highlightedLines,
          scrollToLine,
          scrollRequestId,
        },
      ];
    });
    setActivePath(edit.path);
    setDiffView(null);
    setMobilePane('code');
    if (/\.html?$/i.test(edit.path)) {
      setSplitPreviewOpen(true);
    }
    setPreviewRefreshNonce((n) => n + 1);
    if (messageId) {
      setChatMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, appliedPaths: [...new Set([...(m.appliedPaths || []), edit.path])] }
            : m
        )
      );
    }
    await refreshRepoState();
    const addedCount = highlightedLines.added.length;
    const modCount = highlightedLines.modified.length;
    onNotifyRef.current(
      addedCount || modCount
        ? `فایل ${edit.path} باز شد و ذخیره گردید (+${addedCount} / ~${modCount} خط هایلایت شد).`
        : `تغییر فایل ${edit.path} اعمال و ذخیره شد.`
    );
  };

  const handleApplyAllEdits = async (messageId: string, edits: CodeEditorProposedEdit[]) => {
    if (!repoId) return;
    for (const edit of edits) {
      await applyEditToDisk(edit, messageId);
    }
    onNotifyRef.current(`${edits.length} فایل با موفقیت به‌روزرسانی شدند.`);
  };

  const deleteEntryFromDisk = async (item: CodeEditorProposedDelete, messageId?: string) => {
    if (!repoId) return;
    await deleteRepoEntryApi(repoId, item.path);
    const matchesDeleted = (p: string) => p === item.path || p.startsWith(`${item.path}/`);
    setOpenTabs((prev) => {
      const next = prev.filter((t) => !matchesDeleted(t.path));
      setActivePath((curr) =>
        matchesDeleted(curr) ? (next.length > 0 ? next[next.length - 1].path : '') : curr
      );
      return next;
    });
    setSelectedFolderPath((curr) => (matchesDeleted(curr) ? '' : curr));
    setDiffView((curr) => (curr && matchesDeleted(curr.title) ? null : curr));
    setClipboard((curr) => (curr && matchesDeleted(curr.path) ? null : curr));
    setTree((prev) => {
      const nextTree = prev.filter((entry) => !matchesDeleted(entry.path));
      void saveRepoFileTreeAsync(repoId, nextTree, project.id);
      return nextTree;
    });
    if (messageId) {
      setChatMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, deletedPaths: [...new Set([...(m.deletedPaths || []), item.path])] }
            : m
        )
      );
    }
    setPreviewRefreshNonce((n) => n + 1);
    await refreshRepoState();
    onNotifyRef.current(`فایل یا پوشه ${item.path} به‌طور کامل حذف شد.`);
  };

  const handleDeleteAllEntries = async (
    messageId: string,
    items: CodeEditorProposedDelete[]
  ) => {
    if (!repoId) return;
    for (const item of items) {
      await deleteEntryFromDisk(item, messageId);
    }
    onNotifyRef.current(`${items.length} مورد با موفقیت حذف شدند.`);
  };

  const handleCopyActive = async () => {
    if (!activeTab || !isTextEditable) return;
    try {
      await navigator.clipboard.writeText(activeTab.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      onNotifyRef.current('کپی در کلیپ‌بورد انجام نشد.', 'err');
    }
  };

  const sendPromptToAI = useCallback(
    (
      title: string,
      prompt: string,
      stageMeta?: { phaseId: string; stageId: string }
    ) => {
      setLocalPendingPrompt({
        title,
        prompt,
        phaseId: stageMeta?.phaseId,
        stageId: stageMeta?.stageId,
      });
      setMobilePane('ai');
    },
    []
  );

  const sendIssueToAI = useCallback(
    (title: string, prompt: string, issueMeta?: { issueId: string }) => {
      setLocalPendingPrompt({
        title,
        prompt,
        issueId: issueMeta?.issueId,
      });
      setMobilePane('ai');
    },
    []
  );

  const handleStageCompleted = useCallback(
    (messageId: string, stage: ActiveStageMeta, note: string) => {
      if (onMarkStageDone) {
        onMarkStageDone(stage.phaseId, stage.stageId, note);
      } else {
        const alreadyDone = (project.roadmap?.phases || []).some(
          (ph) =>
            ph.id === stage.phaseId &&
            ph.stages.some((st) => st.id === stage.stageId && st.done)
        );
        if (!alreadyDone) {
          onToggleStageDone(stage.phaseId, stage.stageId);
        }
      }
      setChatMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, stageCompleted: true } : m))
      );
      const nextStage = findNextUndoneStage(project.roadmap, stage.stageId);
      if (nextStage) {
        onNotifyRef.current(
          `مرحله «${stage.title}» تیک خورد. مرحله بعدی: «${nextStage.stage.title}»`
        );
      } else {
        onNotifyRef.current(
          `مرحله «${stage.title}» تیک خورد. تبریک، همه مراحل نقشه راه کامل شد!`
        );
      }
    },
    [onMarkStageDone, onToggleStageDone, project.roadmap]
  );

  const handleIssueResolved = useCallback(
    (messageId: string, issue: ActiveIssueMeta, note: string) => {
      if (issue.kind === 'review_issue') {
        if (onMarkIssueResolved) {
          onMarkIssueResolved(issue.id, note);
        } else {
          const alreadyResolved = (project.review?.issues || []).some(
            (i) => i.id === issue.id && i.status === 'resolved'
          );
          if (!alreadyResolved) {
            onToggleIssueResolved(issue.id);
          }
        }
      } else if (issue.kind === 'design_issue') {
        onMarkDesignIssueDone?.(issue.id);
      } else if (issue.kind === 'backend_section') {
        onMarkBackendSectionDone?.(issue.id);
      }

      setChatMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, issueResolved: true } : m))
      );

      if (issue.kind === 'review_issue') {
        const nextIssue = findNextOpenIssue(project.review, issue.id);
        if (nextIssue) {
          onNotifyRef.current(
            `ایراد «${issue.title}» تیک خورد. مورد بعدی: «${nextIssue.issue.title}»`
          );
        } else {
          onNotifyRef.current(
            `ایراد «${issue.title}» تیک خورد. همه ایرادات نقد و بررسی رفع شدند!`
          );
        }
      } else {
        onNotifyRef.current(`مورد «${issue.title}» انجام شد و تیک خورد.`);
      }
    },
    [
      onMarkBackendSectionDone,
      onMarkDesignIssueDone,
      onMarkIssueResolved,
      onToggleIssueResolved,
      project.review,
    ]
  );

  const effectivePendingPrompt = localPendingPrompt || pendingPrompt || null;
  const consumePendingPrompt = useCallback(() => {
    if (localPendingPrompt) {
      setLocalPendingPrompt(null);
    } else {
      onPendingPromptConsumed?.();
    }
  }, [localPendingPrompt, onPendingPromptConsumed]);

  const openContentsMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const tab of openTabs) {
      if (tab.kind === 'text' || tab.kind === 'svg') {
        map[tab.path] = tab.content;
      }
    }
    return map;
  }, [openTabs]);

  const canPreviewActive = activeTab ? isPreviewableTextFile(activeTab.path, activeTab.kind) : false;

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#09090b] text-zinc-100">
      {/* Top IDE Bar */}
      <header className="h-12 px-3 bg-[#0f1014] border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span dir="ltr" className="font-mono text-sm font-semibold tracking-tight text-zinc-100 shrink-0">
            masirSaz
          </span>
          <button
            type="button"
            onClick={onExitEditor}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00d294] hover:opacity-90 text-[#09090b] text-[11px] font-semibold transition-opacity cursor-pointer shrink-0 whitespace-nowrap"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">بازگشت به سایت</span>
          </button>

          {project.repoMeta && (
            <span
              dir="ltr"
              className="hidden xl:inline-flex items-center gap-1.5 text-[11px] font-mono text-zinc-400 truncate"
            >
              <GitBranch className="w-3 h-3 text-[#00d294] shrink-0" />
              <span className="truncate">
                {project.repoMeta.owner}/{project.repoMeta.repo}
              </span>
            </span>
          )}
          {modifiedFiles.length > 0 && (
            <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] text-amber-300/90 tabular-nums shrink-0">
              <span className="text-zinc-700" aria-hidden="true">·</span>
              <span>{modifiedFiles.length} تغییر محلی</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {repoId && (
            <>
              <button
                type="button"
                onClick={() => {
                  setSplitPreviewOpen((v) => !v);
                  setMobilePane('code');
                }}
                title="نمایش یا بستن پیش‌نمایش زنده کنار کد"
                className={`hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                  splitPreviewOpen
                    ? 'bg-[#00d294] border-[#00d294] text-[#09090b]'
                    : 'bg-[#00d294]/12 border-[#00d294]/40 hover:bg-[#00d294]/22 text-[#00d294]'
                }`}
              >
                <SquareSplitHorizontal className="w-3.5 h-3.5" />
                <span>پیش‌نمایش دوتکه</span>
              </button>

              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                title="بالا آوردن پروژه و تست زنده تمام‌صفحه"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00d294]/15 border border-[#00d294]/45 hover:bg-[#00d294]/25 text-[11px] font-bold text-[#00d294] cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">اجرا و تست</span>
              </button>

              <button
                type="button"
                onClick={() => setQuickOpenVisible(true)}
                title="باز کردن سریع فایل (Ctrl+P)"
                className="hidden md:inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-white/[0.1] hover:border-[#00d294]/50 text-[11px] font-mono text-zinc-300 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-[#00d294]" />
                <span>Ctrl+P</span>
              </button>

              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                className={`hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                  sidebarOpen
                    ? 'border-[#00d294]/40 bg-[#00d294]/10 text-[#00d294]'
                    : 'border-white/[0.08] text-zinc-300 hover:bg-white/[0.05]'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>پنل جانبی</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void downloadRepoZipApi(repoId, isLocalScratch ? { flat: true } : undefined).catch(
                    (err) => {
                      onNotifyRef.current(
                        err instanceof Error ? err.message : 'خطا در ساخت و دانلود فایل ZIP پروژه.',
                        'err'
                      );
                    }
                  );
                }}
                title={
                  isLocalScratch
                    ? 'دانلود پروژه به‌صورت ZIP آماده آپلود مستقیم در ریشه ریپازیتوری گیت‌هاب'
                    : 'دانلود کل ریپازیتوری ویرایش‌شده به صورت ZIP برای جایگزینی محلی و git push'
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.1] hover:border-[#00d294]/50 text-[11px] font-medium text-zinc-200 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#00d294]" />
                <span className="hidden xl:inline">دانلود ZIP</span>
              </button>

              {isLocalScratch ? (
                <button
                  type="button"
                  onClick={() => setGithubBridgeOpen(true)}
                  title="دانلود ZIP، آپلود در گیت‌هاب و کلون دوباره روی همین پروژه"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#00d294]/40 bg-[#00d294]/10 hover:bg-[#00d294]/20 text-[11px] font-semibold text-[#00d294] cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">انتقال به گیت‌هاب</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={pulling}
                  onClick={() => {
                    const hasUnsaved = openTabs.some(
                      (t) => (t.kind === 'text' || t.kind === 'svg') && t.content !== t.savedContent
                    );
                    if (hasUnsaved || modifiedFiles.length > 0) {
                      setUnsavedPullWarningOpen(true);
                    } else {
                      onPull();
                    }
                  }}
                  title="دریافت آخرین تغییرات از گیت‌هاب (git pull)"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.1] hover:border-[#00d294]/50 disabled:opacity-50 text-[11px] font-medium text-zinc-200 cursor-pointer whitespace-nowrap"
                >
                  {pulling ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00d294]" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-[#00d294]" />
                  )}
                  <span className="hidden sm:inline">Pull</span>
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {/* Mobile Pane Switcher */}
      <div className="lg:hidden grid grid-cols-3 bg-[#121215] border-b border-white/[0.08] shrink-0 text-xs">
        {[
          { id: 'ai' as const, label: 'دستیار AI', icon: Sparkles },
          { id: 'code' as const, label: 'کد ادیتور', icon: Code2 },
          { id: 'side' as const, label: 'فایل / نقشه', icon: MapIcon },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = mobilePane === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobilePane(tab.id)}
              className={`flex items-center justify-center gap-1.5 py-2.5 font-semibold border-b-2 transition-colors ${
                active
                  ? 'border-[#00d294] text-[#00d294] bg-[#00d294]/[0.06]'
                  : 'border-transparent text-zinc-400'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Split Workspace */}
      {!repoId ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#00d294]/12 border border-[#00d294]/30 flex items-center justify-center">
            <Code2 className="w-6 h-6 text-[#00d294]" />
          </div>
          <div className="space-y-1.5 max-w-lg">
            <h2 className="text-base font-bold text-zinc-100">
              شروع کدنویسی از صفر یا اتصال به گیت‌هاب
            </h2>
            <p className="text-xs text-zinc-400 leading-6">
              اگر ریپازیتوری گیت‌هاب متصل کنید فقط فایل‌های واقعی همان ریپازیتوری نمایش داده می‌شود؛ و اگر از صفر شروع کنید محیط کد ادیتور کاملاً خالی و بدون هیچ فایل اضافه‌ای باز می‌شود.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {onAttachLocalWorkspace && (
              <button
                type="button"
                disabled={creatingWorkspace !== null}
                onClick={async () => {
                  setCreatingWorkspace('blank');
                  try {
                    await onAttachLocalWorkspace('blank');
                  } finally {
                    setCreatingWorkspace(null);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-[#09090b] text-xs font-bold cursor-pointer"
              >
                {creatingWorkspace === 'blank' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FilePlus2 className="w-4 h-4" />
                )}
                <span>ساخت فضای کاری کاملاً خالی</span>
              </button>
            )}
            <button
              type="button"
              onClick={onGoToRepo}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-white/[0.1] hover:bg-white/[0.06] text-zinc-300 text-xs font-medium cursor-pointer"
            >
              <GitBranch className="w-4 h-4" />
              <span>اتصال به گیت‌هاب</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Right (RTL Start): Resizable AI Code Editor Chat Panel */}
          <aside
            style={{ width: `${panelWidth}px` }}
            className={`${
              mobilePane === 'ai' ? 'flex w-full' : 'hidden'
            } lg:flex flex-col shrink-0 h-full min-h-0 border-l border-white/[0.08] max-lg:!w-full`}
          >
            <CodeEditorChatPanel
              project={project}
              settings={settings}
              onChangeSettings={onChangeSettings}
              activeFilePath={activeTab?.path || ''}
              activeFileContent={isTextEditable ? activeTab?.content || '' : ''}
              activeFolderPath={selectedFolderPath}
              activeFolderFiles={
                selectedFolderPath
                  ? allFileItems
                      .map((f) => f.path)
                      .filter((p) => p.startsWith(`${selectedFolderPath}/`))
                  : []
              }
              onClearFolder={() => setSelectedFolderPath('')}
              openFiles={openTabs.map((t) => t.path)}
              originalContents={openContentsMap}
              existingPaths={allFileItems.map((f) => f.path)}
              messages={chatMessages}
              onChangeMessages={setChatMessages}
              onPreviewEdit={(edit) => void handlePreviewProposedEdit(edit)}
              onApplyEdit={async (msgId, edit) => applyEditToDisk(edit, msgId)}
              onApplyAllEdits={handleApplyAllEdits}
              onDeleteEntry={async (msgId, item) => deleteEntryFromDisk(item, msgId)}
              onDeleteAllEntries={handleDeleteAllEntries}
              onOpenSkills={onOpenSkills}
              onOpenImageGenerator={() => setImageGenOpen(true)}
              onOpenGeneratedFile={(p) => void handleOpenFile(p)}
              onOpenPreview={() => {
                setSplitPreviewOpen(true);
                setMobilePane('code');
                setPreviewRefreshNonce((n) => n + 1);
              }}
              onFilesMutated={() => {
                setPreviewRefreshNonce((n) => n + 1);
                void refreshRepoState();
              }}
              pendingPrompt={effectivePendingPrompt}
              onPendingPromptConsumed={consumePendingPrompt}
              onActiveStageChange={setActiveStageMeta}
              onStageCompleted={handleStageCompleted}
              onActiveIssueChange={setActiveIssueMeta}
              onIssueResolved={handleIssueResolved}
            />
          </aside>

          {/* Drag Resize Handle (Desktop) */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="تغییر اندازه پنل AI Code Editor"
            title="بکشید تا عرض پنل تنظیم شود (دوبار کلیک = بازنشانی)"
            onPointerDown={(e) => {
              e.preventDefault();
              draggingRef.current = true;
              document.body.style.cursor = 'col-resize';
              document.body.style.userSelect = 'none';
            }}
            onDoubleClick={() => setPanelWidth(DEFAULT_PANEL_WIDTH)}
            className="hidden lg:flex items-center justify-center w-2 shrink-0 cursor-col-resize bg-[#09090b] hover:bg-[#00d294]/30 active:bg-[#00d294]/50 transition-colors group"
          >
            <GripVertical className="w-3 h-3 text-zinc-600 group-hover:text-[#00d294]" />
          </div>

          {/* Middle / VS Code Area */}
          <div className="flex-1 min-w-0 flex h-full overflow-hidden">
            {/* Code Canvas */}
            <section
              className={`${
                mobilePane === 'code' ? 'flex' : 'hidden'
              } lg:flex flex-1 min-w-0 flex-col bg-[#0a0b0e] h-full overflow-hidden`}
            >
              {/* Tabs Bar */}
              <div className="h-9 bg-[#0f1014] border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center overflow-x-auto h-full [scrollbar-width:none]" dir="ltr">
                  {openTabs.length === 0 ? (
                    <span className="px-3 text-[11px] font-mono text-zinc-500">
                      No file open · Ctrl+P to search
                    </span>
                  ) : (
                    openTabs.map((tab) => {
                      const active = tab.path === activePath && !diffView;
                      const dirty =
                        (tab.kind === 'text' || tab.kind === 'svg') &&
                        tab.content !== tab.savedContent;
                      const fileName = tab.path.split('/').pop() || tab.path;
                      return (
                        <div
                          key={tab.path}
                          className={`group flex items-center gap-1.5 h-full px-3 border-r border-white/[0.05] text-[11.5px] font-mono shrink-0 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#0a0b0e] text-zinc-100 border-t-2 border-t-[#00d294]'
                              : 'bg-[#0f1014] text-zinc-400 hover:text-zinc-200 hover:bg-[#15171e]'
                          }`}
                          onClick={() => {
                            setDiffView(null);
                            setActivePath(tab.path);
                          }}
                        >
                          <span className="max-w-[160px] truncate">{fileName}</span>
                          {dirty && (
                            <span
                              title="ذخیره‌نشده"
                              className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                            />
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCloseTab(tab.path);
                            }}
                            aria-label={`بستن ${fileName}`}
                            className="p-0.5 rounded hover:bg-white/[0.1] text-zinc-500 hover:text-zinc-100 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                {activeTab && (
                  <div className="flex items-center gap-1 px-2 shrink-0">
                    {canPreviewActive && (
                      <button
                        type="button"
                        onClick={() =>
                          setOpenTabs((prev) =>
                            prev.map((t) =>
                              t.path === activeTab.path
                                ? { ...t, previewMode: !t.previewMode }
                                : t
                            )
                          )
                        }
                        title="تغییر بین نمایش کد و پیش‌نمایش"
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-medium cursor-pointer ${
                          activeTab.previewMode
                            ? 'bg-[#00d294]/20 text-[#00d294]'
                            : 'text-zinc-300 hover:bg-white/[0.08]'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span className="hidden xl:inline">
                          {activeTab.previewMode ? 'کد' : 'پیش‌نمایش'}
                        </span>
                      </button>
                    )}

                    {isTextEditable && !activeTab.previewMode && (
                      <>
                        {activeTab.highlightedLines &&
                          (activeTab.highlightedLines.added.length > 0 ||
                            activeTab.highlightedLines.modified.length > 0) && (
                            <button
                              type="button"
                              onClick={() =>
                                setOpenTabs((prev) =>
                                  prev.map((t) =>
                                    t.path === activeTab.path
                                      ? { ...t, highlightedLines: undefined, scrollToLine: undefined }
                                      : t
                                  )
                                )
                              }
                              title="پاک کردن رنگ‌بندی خطوط ویرایش‌شده توسط AI"
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-[#00d294]/35 bg-[#00d294]/10 hover:bg-[#00d294]/20 text-[10px] font-mono text-[#00d294] cursor-pointer whitespace-nowrap"
                            >
                              <span className="tabular-nums">
                                +{activeTab.highlightedLines.added.length} · ~{activeTab.highlightedLines.modified.length}
                              </span>
                              <span className="font-sans hidden xl:inline">پاک کردن هایلایت</span>
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => setWordWrap((w) => !w)}
                          title="شکستن خطوط بلند (Word Wrap)"
                          className={`hidden sm:inline-flex p-1.5 rounded cursor-pointer ${
                            wordWrap
                              ? 'bg-[#00d294]/20 text-[#00d294]'
                              : 'text-zinc-400 hover:bg-white/[0.08]'
                          }`}
                        >
                          <WrapText className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleViewActiveDiff()}
                          title="مشاهده تغییرات فایل نسبت به آخرین کامیت"
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-medium cursor-pointer ${
                            diffView && !diffView.proposedEdit
                              ? 'bg-[#00d294]/20 text-[#00d294]'
                              : 'text-zinc-300 hover:bg-white/[0.08]'
                          }`}
                        >
                          <FileDiff className="w-3.5 h-3.5" />
                          <span className="hidden xl:inline">تغییرات</span>
                        </button>
                        <button
                          type="button"
                          disabled={saving || !isDirty}
                          onClick={() => void handleSaveActive()}
                          title="ذخیره (Ctrl+S)"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#00d294] hover:opacity-90 disabled:opacity-35 text-[#09090b] text-[10.5px] font-bold cursor-pointer"
                        >
                          {saving ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Save className="w-3 h-3" />
                          )}
                          <span className="hidden sm:inline">ذخیره</span>
                        </button>
                        <button
                          type="button"
                          disabled={reverting}
                          onClick={() => void handleRevertActive()}
                          title="بازگردانی فایل به آخرین کامیت (HEAD)"
                          className="p-1.5 rounded text-zinc-400 hover:text-amber-300 hover:bg-white/[0.08] cursor-pointer"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerDownloadText(activeTab.path, activeTab.content)}
                          title="دانلود همین فایل ویرایش‌شده"
                          className="p-1.5 rounded text-zinc-400 hover:text-[#00d294] hover:bg-white/[0.08] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopyActive()}
                          title="کپی محتوای فایل"
                          className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
                        >
                          {copied ? (
                            <Check className="w-3.5 h-3.5 text-[#00d294]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Editor Body / DiffViewer / Universal File Viewer */}
              <div className="flex-1 min-h-0 relative overflow-hidden">
                {fileLoading ? (
                  <div className="h-full flex items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="w-4 h-4 animate-spin text-[#00d294]" />
                    <span>در حال باز کردن فایل...</span>
                  </div>
                ) : diffView ? (
                  <div className="h-full p-2 animate-diff-in">
                    <DiffViewer
                      title={diffView.title}
                      subtitle={diffView.subtitle}
                      originalLabel={diffView.originalLabel}
                      modifiedLabel={diffView.modifiedLabel}
                      original={diffView.original}
                      modified={diffView.modified}
                      applying={applyingDiff}
                      onApply={
                        diffView.proposedEdit
                          ? async () => {
                              setApplyingDiff(true);
                              try {
                                await applyEditToDisk(
                                  diffView.proposedEdit!.edit,
                                  diffView.proposedEdit!.messageId
                                );
                              } finally {
                                setApplyingDiff(false);
                              }
                            }
                          : undefined
                      }
                      applyLabel="اعمال و ذخیره در فایل"
                      onClose={() => setDiffView(null)}
                    />
                  </div>
                ) : activeTab ? (
                  activeTab.kind === 'image' ||
                  activeTab.kind === 'pdf' ||
                  activeTab.kind === 'audio' ||
                  activeTab.kind === 'video' ||
                  activeTab.kind === 'binary' ? (
                    <UniversalFileViewer
                      path={activeTab.path}
                      kind={activeTab.kind}
                      mimeType={activeTab.mimeType}
                      size={activeTab.size}
                      rawUrl={activeTab.rawUrl}
                      downloadUrl={activeTab.downloadUrl}
                      hexPreview={activeTab.hexPreview}
                    />
                  ) : activeTab.previewMode && activeTab.kind === 'svg' ? (
                    <UniversalFileViewer
                      path={activeTab.path}
                      kind="svg"
                      mimeType={activeTab.mimeType}
                      size={activeTab.size}
                      rawUrl={activeTab.rawUrl}
                      downloadUrl={activeTab.downloadUrl}
                    />
                  ) : activeTab.previewMode &&
                    (activeTab.path.toLowerCase().endsWith('.md') ||
                      activeTab.path.toLowerCase().endsWith('.mdx')) ? (
                    <SafeMarkdownPreview content={activeTab.content} />
                  ) : activeTab.previewMode &&
                    (activeTab.path.toLowerCase().endsWith('.html') ||
                      activeTab.path.toLowerCase().endsWith('.htm')) ? (
                    <div className="h-full w-full flex flex-col bg-white">
                      {isDirty && (
                        <div className="px-3 py-1.5 bg-amber-950 text-amber-100 border-b border-amber-500/30 flex items-center justify-between gap-2 text-[11px] shrink-0">
                          <span>این فایل HTML تغییرات ذخیره‌نشده دارد و پیش‌نمایش آخرین نسخه ذخیره‌شده را نشان می‌دهد.</span>
                          <button
                            type="button"
                            onClick={() => void handleSaveActive()}
                            className="px-2.5 py-0.5 rounded bg-amber-400 text-zinc-950 font-bold cursor-pointer shrink-0"
                          >
                            ذخیره و تازه‌سازی
                          </button>
                        </div>
                      )}
                      <iframe
                        key={`${repoId}:${activeTab.path}:${previewRefreshNonce}`}
                        src={`/api/repos/${encodeURIComponent(repoId)}/preview-static/${encodePreviewStaticPath(activeTab.path)}?t=${previewRefreshNonce}`}
                        sandbox="allow-scripts allow-forms allow-same-origin allow-modals allow-popups"
                        title={`پیش‌نمایش ${activeTab.path}`}
                        className="flex-1 w-full border-0 bg-white"
                      />
                    </div>
                  ) : (
                    <CodeMirrorEditor
                      filePath={activeTab.path}
                      value={activeTab.content}
                      wordWrap={wordWrap}
                      fontSize={fontSize}
                      highlightedLines={activeTab.highlightedLines}
                      scrollToLine={activeTab.scrollToLine}
                      scrollRequestId={activeTab.scrollRequestId}
                      onSave={() => void handleSaveActive()}
                      onCursorChange={setCursorPos}
                      onChange={(val) => {
                        setOpenTabs((prev) =>
                          prev.map((t) =>
                            t.path === activeTab.path ? { ...t, content: val } : t
                          )
                        );
                      }}
                    />
                  )
                ) : (
                  <div className="h-full flex flex-col items-center justify-center p-6 text-center gap-3 text-zinc-500">
                    <Code2 className="w-9 h-9 opacity-35" />
                    <p className="text-xs text-zinc-400">
                      هر نوع فایلی (کد، JSON، Markdown، تصویر، SVG، PDF، ویدیو، صدا یا فایل باینری) را از پنل فایل‌ها یا با{' '}
                      <kbd className="px-1.5 py-0.5 rounded bg-white/[0.08] font-mono text-[10px] text-zinc-200">
                        Ctrl+P
                      </kbd>{' '}
                      باز کنید.
                    </p>
                    <button
                      type="button"
                      onClick={() => setPreviewOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#00d294]/40 bg-[#00d294]/10 hover:bg-[#00d294]/20 text-xs font-semibold text-[#00d294] cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>بالا آوردن و تست زنده پروژه</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Status Bar */}
              <footer
                className="h-6 px-3 bg-[#0f1014] border-t border-white/[0.06] flex items-center justify-between text-[10.5px] font-mono text-zinc-400 shrink-0"
                dir="ltr"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="truncate">{activeTab?.path || 'Ready'}</span>
                  {isDirty && <span className="text-amber-300">Modified</span>}
                  {activeTab?.truncated && <span className="text-amber-300">Truncated</span>}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {activeTab && isTextEditable && !activeTab.previewMode && (
                    <>
                      <span>
                        Ln {cursorPos.line}, Col {cursorPos.col}
                      </span>
                      <div className="hidden sm:flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setFontSize((s) => Math.max(10, s - 1))}
                          className="px-1 hover:text-white cursor-pointer"
                          title="کوچک کردن فونت"
                        >
                          −
                        </button>
                        <span>{fontSize}px</span>
                        <button
                          type="button"
                          onClick={() => setFontSize((s) => Math.min(20, s + 1))}
                          className="px-1 hover:text-white cursor-pointer"
                          title="بزرگ کردن فونت"
                        >
                          +
                        </button>
                      </div>
                    </>
                  )}
                  {activeTab && (
                    <span className="text-[#00d294]">
                      {activeTab.kind === 'text' || activeTab.kind === 'svg'
                        ? getLanguageLabel(activeTab.path)
                        : activeTab.kind.toUpperCase()}
                    </span>
                  )}
                  <span>UTF-8</span>
                </div>
              </footer>
            </section>

            {/* Optional Inline Live Split Preview Pane beside Code Editor */}
            {splitPreviewOpen && repoId && (
              <div className="hidden md:flex w-[38%] min-w-[300px] max-w-[540px] shrink-0 h-full min-h-0 overflow-hidden">
                <InlineSplitPreviewPane
                  repoId={repoId}
                  projectName={project.name}
                  refreshNonce={previewRefreshNonce}
                  onClose={() => setSplitPreviewOpen(false)}
                  onExpandModal={() => setPreviewOpen(true)}
                  onSendErrorsToAI={(report) =>
                    sendPromptToAI('رفع خطاهای اجرای زنده', report)
                  }
                />
              </div>
            )}

            {/* Tabbed Side Pane: Files | Roadmap | Review */}
            <aside
              className={`${
                mobilePane === 'side'
                  ? 'flex w-full'
                  : sidebarOpen
                  ? 'hidden lg:flex w-[272px]'
                  : 'hidden'
              } flex-col shrink-0 bg-[#0f1014] border-r border-white/[0.06] h-full min-h-0 overflow-hidden`}
            >
              {/* Side Pane Switcher */}
              <div className="grid grid-cols-3 border-b border-white/[0.06] bg-[#0b0c10] text-[10.5px] shrink-0">
                {[
                  { id: 'files' as const, label: 'فایل‌ها', icon: FolderOpen, badge: modifiedFiles.length || 0 },
                  {
                    id: 'roadmap' as const,
                    label: 'نقشه راه',
                    icon: MapIcon,
                    badge: roadmapProgress.total > 0 ? `${roadmapProgress.done}/${roadmapProgress.total}` : 0,
                  },
                  { id: 'review' as const, label: 'نقد', icon: ShieldAlert, badge: openIssueCount },
                ].map((t) => {
                  const Icon = t.icon;
                  const active = sideTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSideTab(t.id)}
                      className={`flex flex-col items-center justify-center gap-0.5 py-2 border-b-2 font-semibold cursor-pointer ${
                        active
                          ? 'border-[#00d294] text-[#00d294] bg-[#00d294]/[0.06]'
                          : 'border-transparent text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="inline-flex items-center gap-1">
                        <span>{t.label}</span>
                        {Boolean(t.badge) && (
                          <span className="px-1 rounded bg-white/[0.08] text-[9px] font-mono tabular-nums">
                            {t.badge}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {sideTab === 'files' && (
                <>
                  <input
                    ref={uploadInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) {
                        void handleUploadFiles(e.target.files);
                      }
                      e.target.value = '';
                    }}
                  />
                  <div className="p-2.5 border-b border-white/[0.08] space-y-2 shrink-0">
                    <div className="flex items-center justify-between gap-1">
                      <div className="inline-flex rounded-lg bg-[#09090b] p-0.5 border border-white/[0.08] text-[10.5px]">
                        <button
                          type="button"
                          onClick={() => setFilesSubTab('tree')}
                          className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                            filesSubTab === 'tree'
                              ? 'bg-[#00d294]/18 text-[#00d294]'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          فایل‌ها ({allFileItems.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setFilesSubTab('search')}
                          className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                            filesSubTab === 'search'
                              ? 'bg-[#00d294]/18 text-[#00d294]'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          جست‌وجو
                        </button>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setFilesSubTab('tree');
                            setExternalInlineCreate({
                              mode: 'new-file',
                              parentDir: selectedFolderPath,
                              nonce: Date.now(),
                            });
                          }}
                          title="ساخت فایل جدید"
                          aria-label="ساخت فایل جدید"
                          className="p-1 rounded text-zinc-400 hover:text-[#00d294] hover:bg-white/[0.05] cursor-pointer"
                        >
                          <FilePlus2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFilesSubTab('tree');
                            setExternalInlineCreate({
                              mode: 'new-folder',
                              parentDir: selectedFolderPath,
                              nonce: Date.now(),
                            });
                          }}
                          title="ساخت پوشه جدید"
                          aria-label="ساخت پوشه جدید"
                          className="p-1 rounded text-zinc-400 hover:text-[#00d294] hover:bg-white/[0.05] cursor-pointer"
                        >
                          <FolderPlus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={uploadingFiles}
                          onClick={() => uploadInputRef.current?.click()}
                          title="آپلود فایل یا تصویر از سیستم"
                          aria-label="آپلود فایل"
                          className="p-1 rounded text-zinc-400 hover:text-[#00d294] hover:bg-white/[0.05] disabled:opacity-40 cursor-pointer"
                        >
                          {uploadingFiles ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00d294]" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setImageGenOpen(true)}
                          title="تولید تصویر با AI در پروژه"
                          aria-label="تولید تصویر با AI"
                          className="p-1 rounded text-zinc-400 hover:text-[#00d294] hover:bg-white/[0.05] cursor-pointer"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setShortcutsOpen(true)}
                          title="کلیدهای میانبر مدیریت فایل‌ها"
                          aria-label="کلیدهای میانبر مدیریت فایل‌ها"
                          className="p-1 rounded text-zinc-400 hover:text-[#00d294] hover:bg-white/[0.05] cursor-pointer"
                        >
                          <Keyboard className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void refreshRepoState()}
                          title="به‌روزرسانی لیست فایل‌ها"
                          aria-label="به‌روزرسانی لیست فایل‌ها"
                          className="p-1 rounded text-zinc-400 hover:text-[#00d294] hover:bg-white/[0.05] cursor-pointer"
                        >
                          <RotateCcw className={`w-3.5 h-3.5 ${treeLoading ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    </div>

                    {filesSubTab === 'tree' ? (
                      <>
                        {creatingFile && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleCreateNewFile();
                            }}
                            className="flex items-center gap-1"
                          >
                            <input
                              dir="ltr"
                              autoFocus
                              value={newFilePath}
                              onChange={(e) => setNewFilePath(e.target.value)}
                              placeholder="src/newFile.ts"
                              className="flex-1 min-w-0 rounded-md border border-[#00d294]/50 bg-[#09090b] px-2 py-1 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                            />
                            <button
                              type="submit"
                              className="px-2 py-1 rounded-md bg-[#00d294] text-[#09090b] text-[10.5px] font-bold cursor-pointer shrink-0"
                            >
                              بساز
                            </button>
                          </form>
                        )}
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-zinc-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            value={treeFilter}
                            onChange={(e) => setTreeFilter(e.target.value)}
                            placeholder="فیلتر نام فایل..."
                            className="w-full rounded-lg border border-white/[0.1] bg-[#09090b] pr-8 pl-2.5 py-1.5 text-base sm:text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#00d294]"
                          />
                        </div>
                      </>
                    ) : (
                      <form onSubmit={(e) => void handleRunProjectSearch(e)} className="space-y-1.5">
                        <div className="flex items-center gap-1">
                          <input
                            dir="auto"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="جست‌وجو در متن همه فایل‌ها..."
                            className="flex-1 min-w-0 rounded-lg border border-white/[0.1] bg-[#09090b] px-2.5 py-1.5 text-base sm:text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#00d294]"
                          />
                          <button
                            type="submit"
                            disabled={searchLoading}
                            className="px-2.5 py-1.5 rounded-lg bg-[#00d294] text-[#09090b] text-[10.5px] font-bold cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            {searchLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'بگرد'}
                          </button>
                        </div>
                        <label className="inline-flex items-center gap-1.5 text-[10.5px] text-zinc-400 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={searchCaseSensitive}
                            onChange={(e) => setSearchCaseSensitive(e.target.checked)}
                            className="w-3 h-3 accent-[#00d294]"
                          />
                          <span>حساس به حروف بزرگ/کوچک</span>
                        </label>
                      </form>
                    )}
                  </div>

                  {filesSubTab === 'tree' ? (
                    <div
                      onDragOver={(e) => {
                        if (
                          e.dataTransfer.types.includes('Files') &&
                          !e.dataTransfer.types.includes(INTERNAL_DRAG_MIME)
                        ) {
                          e.preventDefault();
                          setIsDragOverTree(true);
                        }
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                          setIsDragOverTree(false);
                        }
                      }}
                      onDrop={(e) => {
                        setIsDragOverTree(false);
                        if (e.dataTransfer.types.includes(INTERNAL_DRAG_MIME)) {
                          return;
                        }
                        if (e.dataTransfer.files?.length) {
                          e.preventDefault();
                          void handleUploadFiles(e.dataTransfer.files);
                        }
                      }}
                      className={`flex-1 min-h-0 overflow-hidden relative ${
                        isDragOverTree ? 'ring-2 ring-inset ring-[#00d294]/60 bg-[#00d294]/[0.05]' : ''
                      }`}
                    >
                      {treeLoading && tree.length === 0 ? (
                        <div className="flex items-center justify-center py-8 gap-2 text-xs text-zinc-400">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00d294]" />
                          <span>بارگذاری...</span>
                        </div>
                      ) : (
                        <NestedFileTree
                          key={repoId}
                          files={treeFiles}
                          emptyDirs={emptyDirPaths}
                          selectedPath={activePath}
                          selectedFolderPath={selectedFolderPath}
                          onSelectFile={(p) => {
                            setSelectedFolderPath('');
                            void handleOpenFile(p);
                          }}
                          onSelectFolder={(folder) => {
                            setSelectedFolderPath(folder);
                          }}
                          forceExpandAll={Boolean(treeFilter.trim())}
                          maxHeightClass="h-full"
                          darkSurface
                          showBadges
                          showToolbar={false}
                          enableExplorerActions
                          clipboard={clipboard}
                          onClipboardChange={(item) => {
                            setClipboard(item);
                            if (item) {
                              onNotifyRef.current(
                                item.mode === 'cut'
                                  ? `آماده انتقال: ${item.path}`
                                  : `کپی شد: ${item.path}`
                              );
                            }
                          }}
                          onCreateFile={handleCreateFileInline}
                          onCreateFolder={handleCreateFolderInline}
                          onRenameEntry={handleRenameEntry}
                          onMoveEntry={handleMoveEntry}
                          onOpenMoveModal={(p, type, mode) =>
                            setMoveModalState({ path: p, type, mode })
                          }
                          onRequestDelete={(p, type) => setDeleteTarget({ path: p, type })}
                          onPasteEntry={handlePasteEntry}
                          onDuplicateEntry={(p) => handleDuplicateEntry(p)}
                          onCopyPath={(p) => void handleCopyPath(p)}
                          onDownloadFile={handleDownloadRepoFile}
                          onSendToAI={(p, type) => {
                            if (type === 'dir') {
                              setSelectedFolderPath(p);
                              sendPromptToAI(
                                `بررسی پوشه ${p}`,
                                `پوشه ${p} و فایل‌هایش را بررسی و تحلیل کن.`
                              );
                            } else {
                              void handleOpenFile(p);
                              sendPromptToAI(
                                `بررسی فایل ${p}`,
                                `فایل ${p} را بررسی کن و اگر ایراد یا بهبود مهمی دارد پیشنهاد بده.`
                              );
                            }
                          }}
                          externalInlineCreate={externalInlineCreate}
                          externalRenameRequest={externalRenameRequest}
                          emptyLabel={
                            treeFilter.trim()
                              ? 'فایلی با این نام پیدا نشد.'
                              : 'این فضای کاری خالی است. می‌توانید با دکمه‌های بالا فایل یا پوشه بسازید، آپلود کنید یا از هوش مصنوعی بخواهید پروژه را بسازد.'
                          }
                        />
                      )}
                      {isDragOverTree && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#09090b]/75 text-xs font-semibold text-[#00d294]">
                          رها کنید تا فایل‌ها در پروژه آپلود شوند
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
                      {searchLoading ? (
                        <div className="flex items-center justify-center py-8 gap-2 text-xs text-zinc-400">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00d294]" />
                          <span>در حال جست‌وجو...</span>
                        </div>
                      ) : searchResults.length === 0 ? (
                        <div className="py-8 px-3 text-center text-[11px] text-zinc-500">
                          {searchQuery.trim()
                            ? 'نتیجه‌ای پیدا نشد.'
                            : 'عبارتی وارد کنید تا در تمام فایل‌های پروژه جست‌وجو شود.'}
                        </div>
                      ) : (
                        <>
                          <div className="px-1.5 pb-1 text-[10px] text-zinc-500 tabular-nums">
                            {searchResults.length} نتیجه{searchTruncated ? ' (نمایش محدودشده)' : ''}
                          </div>
                          {searchResults.map((match, idx) => (
                            <button
                              key={`${match.path}:${match.line}:${match.column}:${idx}`}
                              type="button"
                              onClick={() => void handleOpenFile(match.path, match.line)}
                              className="w-full text-right rounded-lg border border-white/[0.06] bg-[#14151a] hover:border-[#00d294]/40 px-2.5 py-2 space-y-1 cursor-pointer transition-colors"
                            >
                              <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono" dir="ltr">
                                <span className="text-[#00d294] truncate">{match.path}</span>
                                <span className="text-zinc-500 shrink-0 tabular-nums">:{match.line}</span>
                              </div>
                              <div
                                dir="ltr"
                                className="text-[10.5px] font-mono text-zinc-300 truncate"
                              >
                                {match.preview}
                              </div>
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </>
              )}

              {sideTab === 'roadmap' && (
                <div className="flex-1 min-h-0 overflow-hidden">
                  <EditorRoadmapPanel
                    roadmap={project.roadmap}
                    syncing={syncing}
                    modifiedCount={modifiedFiles.length}
                    activeStageId={activeStageMeta?.stageId || null}
                    onToggleStageDone={onToggleStageDone}
                    onOpenFile={(p) => void handleOpenFile(p)}
                    onRunStageInAI={sendPromptToAI}
                    onSyncProgress={onSyncAfterPull}
                    onGoToRoadmapTab={onGoToRoadmap}
                  />
                </div>
              )}

              {sideTab === 'review' && (
                <div className="flex-1 min-h-0 overflow-hidden">
                  <EditorReviewPanel
                    review={project.review}
                    syncing={syncing}
                    reviewing={reviewing}
                    modifiedCount={modifiedFiles.length}
                    activeIssueId={
                      activeIssueMeta?.kind === 'review_issue' ? activeIssueMeta.id : null
                    }
                    onToggleIssueResolved={onToggleIssueResolved}
                    onOpenFile={(p) => void handleOpenFile(p)}
                    onFixIssueInAI={sendIssueToAI}
                    onSyncProgress={onSyncAfterPull}
                    onRunReview={onRunReview}
                  />
                </div>
              )}
            </aside>
          </div>
        </div>
      )}

      {/* Ctrl+P Quick Open Modal */}
      <QuickOpenModal
        open={quickOpenVisible}
        files={allFileItems}
        onSelect={(p) => void handleOpenFile(p)}
        onClose={() => setQuickOpenVisible(false)}
      />

      {/* Live Project Preview & Test Lab Modal */}
      {repoId && (
        <ProjectPreviewModal
          open={previewOpen}
          repoId={repoId}
          projectName={project.name}
          onClose={() => setPreviewOpen(false)}
          onSendErrorsToAI={(report) => sendPromptToAI('رفع خطاهای پیش‌نمایش و تست', report)}
        />
      )}

      {repoId && (
        <PullRiskModal
          open={unsavedPullWarningOpen}
          repoId={repoId}
          repoName={project.name}
          modifiedFiles={[
            ...openTabs
              .filter(
                (t) => (t.kind === 'text' || t.kind === 'svg') && t.content !== t.savedContent
              )
              .map((t) => ({ path: t.path, status: 'modified' as const })),
            ...modifiedFiles.filter(
              (m) =>
                !openTabs.some(
                  (t) =>
                    t.path === m.path &&
                    (t.kind === 'text' || t.kind === 'svg') &&
                    t.content !== t.savedContent
                )
            ),
          ]}
          busy={pulling}
          onCancel={() => {
            if (!pulling) setUnsavedPullWarningOpen(false);
          }}
          onConfirmOverwrite={() => {
            setUnsavedPullWarningOpen(false);
            onForcePull();
          }}
        />
      )}
      {/* Guided Scratch → GitHub Bridge Modal */}
      {githubBridgeOpen && repoId && isLocalScratch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
            onClick={() => setGithubBridgeOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-4xl max-h-[92vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setGithubBridgeOpen(false)}
              aria-label="بستن پنجره انتقال به گیت‌هاب"
              className="absolute left-3 top-3 z-20 p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-zinc-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <ScratchToGitHubCard
              repoId={repoId}
              projectName={project.name}
              settings={settings}
              darkSurface
              onConnected={(repo, url) => {
                setGithubBridgeOpen(false);
                if (onAttachGitHubRepo) {
                  onAttachGitHubRepo(repo, url);
                } else {
                  onGoToRepo();
                }
              }}
            />
          </div>
        </div>
      )}
      {/* AI Image Generator Modal */}
      {repoId && (
        <ImageGeneratorModal
          open={imageGenOpen}
          repoId={repoId}
          settings={settings}
          defaultFolder={selectedFolderPath || 'images'}
          onClose={() => setImageGenOpen(false)}
          onSaved={(savedPath) => {
            setPreviewRefreshNonce((n) => n + 1);
            void refreshRepoState();
            onNotifyRef.current(`تصویر ساخته و ذخیره شد: ${savedPath}`);
          }}
        />
      )}

      {/* Custom Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
            onClick={() => !deleting && setDeleteTarget(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-rose-500/35 bg-[#12141a] text-zinc-100 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4 text-rose-400" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3 className="text-sm font-bold text-zinc-100">
                  تأیید حذف {deleteTarget.type === 'dir' ? 'پوشه' : 'فایل'}
                </h3>
                <p className="text-xs text-zinc-400 leading-5">
                  {deleteTarget.type === 'dir'
                    ? 'تمام فایل‌ها و زیرپوشه‌های داخل این پوشه از فضای کاری پروژه حذف می‌شوند:'
                    : 'این فایل از فضای کاری پروژه حذف می‌شود:'}
                </p>
                <code
                  dir="ltr"
                  className="block mt-1.5 px-2.5 py-1.5 rounded-lg bg-[#09090b] border border-white/[0.08] font-mono text-[11px] text-rose-200 break-all"
                >
                  {deleteTarget.path}
                </code>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-white/[0.1] hover:bg-white/[0.06] text-xs text-zinc-300 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {deleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>در حال حذف...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>بله، حذف کن</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Move / Copy Entry to Folder Modal */}
      {moveModalState && (
        <MoveCopyEntryModal
          open={Boolean(moveModalState)}
          entryPath={moveModalState.path}
          entryType={moveModalState.type}
          initialMode={moveModalState.mode}
          allFolders={allFolderPaths}
          busy={movingEntry}
          onConfirm={handleMoveOrCopyConfirm}
          onClose={() => !movingEntry && setMoveModalState(null)}
        />
      )}

      {/* Keyboard Shortcuts Cheat Sheet Modal */}
      <ExplorerShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
    </div>
  );
}
