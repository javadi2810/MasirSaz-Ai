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
  GitBranch,
  GripVertical,
  Loader2,
  Map as MapIcon,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Undo2,
  WrapText,
  X,
} from 'lucide-react';
import type { AISettings, CommitChangedFile, ProjectData, TreeEntry } from '@/types';
import {
  fetchRepoChangesApi,
  fetchRepoDiffApi,
  fetchRepoFileUniversalApi,
  fetchRepoTreeApi,
  getRepoDownloadZipUrl,
  revertRepoFileApi,
  saveRepoFileApi,
  type CodeEditorProposedEdit,
  type EditorFileKind,
} from '@/lib/api';
import { NestedFileTree } from '@/components/NestedFileTree';
import { PullRiskModal } from '@/components/repo/PullRiskModal';
import { CodeMirrorEditor, getLanguageLabel, type CursorPosition } from './CodeMirrorEditor';
import { SafeMarkdownPreview, UniversalFileViewer } from './UniversalFileViewer';
import { QuickOpenModal } from './QuickOpenModal';
import { EditorRoadmapPanel } from './EditorRoadmapPanel';
import { EditorReviewPanel } from './EditorReviewPanel';
import { ProjectPreviewModal } from './ProjectPreviewModal';
import { DiffViewer } from './DiffViewer';
import { CodeEditorChatPanel, type EditorChatMessage } from './CodeEditorChatPanel';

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
  onToggleStageDone: (phaseId: string, stageId: string) => void;
  onToggleIssueResolved: (issueId: string) => void;
  onSyncAfterPull?: () => void;
  onRunReview?: () => void;
  onNotify: (text: string, tone?: 'ok' | 'err') => void;
  pendingPrompt?: { title: string; prompt: string } | null;
  onPendingPromptConsumed?: () => void;
}

const WIDTH_STORAGE_KEY = 'masirsaz_ai_editor_panel_width';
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
  onToggleStageDone,
  onToggleIssueResolved,
  onSyncAfterPull,
  onRunReview,
  onNotify,
  pendingPrompt,
  onPendingPromptConsumed,
}: AICodeEditorWorkspaceProps) {
  const repoId = project.repoId;
  const [tree, setTree] = useState<TreeEntry[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeFilter, setTreeFilter] = useState('');
  const [creatingFile, setCreatingFile] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [modifiedFiles, setModifiedFiles] = useState<CommitChangedFile[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sideTab, setSideTab] = useState<SideTab>('files');
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activePath, setActivePath] = useState('');
  const [fileLoading, setFileLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reverting, setReverting] = useState(false);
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
  const [localPendingPrompt, setLocalPendingPrompt] = useState<{ title: string; prompt: string } | null>(null);

  const [panelWidth, setPanelWidth] = useState<number>(() => {
    if (typeof window === 'undefined') return DEFAULT_PANEL_WIDTH;
    const saved = Number(window.localStorage.getItem(WIDTH_STORAGE_KEY));
    if (Number.isFinite(saved) && saved >= MIN_PANEL_WIDTH && saved <= MAX_PANEL_WIDTH) {
      return saved;
    }
    return DEFAULT_PANEL_WIDTH;
  });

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

  const refreshRepoState = useCallback(async () => {
    if (!repoId) {
      setTree([]);
      setModifiedFiles([]);
      return;
    }
    setTreeLoading(true);
    try {
      const [treeRes, changesRes] = await Promise.all([
        fetchRepoTreeApi(repoId),
        fetchRepoChangesApi(repoId).catch(() => ({ modifiedFiles: [] as CommitChangedFile[] })),
      ]);
      setTree(treeRes.tree || []);
      setModifiedFiles(changesRes.modifiedFiles || []);
    } catch (err) {
      onNotifyRef.current(
        err instanceof Error ? err.message : 'خطا در خواندن ساختار فایل‌ها.',
        'err'
      );
    } finally {
      setTreeLoading(false);
    }
  }, [repoId]);

  useEffect(() => {
    setOpenTabs([]);
    setActivePath('');
    setDiffView(null);
    setChatMessages([]);
    setPreviewOpen(false);
  }, [repoId]);

  useEffect(() => {
    void refreshRepoState();
  }, [repoId, project.repoMeta?.lastSyncedAt, refreshRepoState]);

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
    try {
      window.localStorage.setItem(WIDTH_STORAGE_KEY, String(panelWidth));
    } catch {
      // ignore storage errors
    }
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

  const handleOpenFile = async (relPath: string) => {
    if (!repoId) return;
    setDiffView(null);
    const existing = openTabs.find((t) => t.path === relPath);
    if (existing) {
      setActivePath(relPath);
      setMobilePane('code');
      return;
    }
    setFileLoading(true);
    try {
      const res = await fetchRepoFileUniversalApi(repoId, relPath);
      const kind: EditorFileKind = res.file.kind || 'text';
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
          previewMode: kind === 'svg',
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

  const handleCreateNewFile = async () => {
    if (!repoId) return;
    const cleaned = newFilePath
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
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
      await refreshRepoState();
      onNotifyRef.current(`فایل جدید ${cleaned} ساخته شد.`);
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در ساخت فایل جدید.', 'err');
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
      await refreshRepoState();
      onNotifyRef.current(`فایل ${activeTab.path} ذخیره شد.`);
    } catch (err) {
      onNotifyRef.current(err instanceof Error ? err.message : 'خطا در ذخیره فایل.', 'err');
    } finally {
      setSaving(false);
    }
  }, [repoId, activeTab, isTextEditable, saving, refreshRepoState]);

  // Global IDE shortcuts: Ctrl+P Quick Open, Ctrl+S Save
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setQuickOpenVisible((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveActive();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSaveActive]);

  const handleRevertActive = async () => {
    if (!repoId || !activeTab || !isTextEditable || reverting) return;
    setReverting(true);
    try {
      const res = await revertRepoFileApi(repoId, activeTab.path);
      setOpenTabs((prev) =>
        prev.map((t) =>
          t.path === activeTab.path
            ? { ...t, content: res.content, savedContent: res.content }
            : t
        )
      );
      setDiffView(null);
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
    if (!repoId) throw new Error('ابتدا یک ریپازیتوری را کلون کنید.');
    await saveRepoFileApi(repoId, edit.path, edit.content);
    setOpenTabs((prev) => {
      const exists = prev.some((t) => t.path === edit.path);
      if (exists) {
        return prev.map((t) =>
          t.path === edit.path
            ? { ...t, content: edit.content, savedContent: edit.content, kind: t.kind === 'binary' ? 'text' : t.kind }
            : t
        );
      }
      return [...prev, { path: edit.path, content: edit.content, savedContent: edit.content, kind: 'text' }];
    });
    setActivePath(edit.path);
    setDiffView(null);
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
    onNotifyRef.current(`تغییر فایل ${edit.path} اعمال و ذخیره شد.`);
  };

  const handleApplyAllEdits = async (messageId: string, edits: CodeEditorProposedEdit[]) => {
    if (!repoId) return;
    for (const edit of edits) {
      await applyEditToDisk(edit, messageId);
    }
    onNotifyRef.current(`${edits.length} فایل با موفقیت به‌روزرسانی شدند.`);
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

  const sendPromptToAI = useCallback((title: string, prompt: string) => {
    setLocalPendingPrompt({ title, prompt });
    setMobilePane('ai');
  }, []);

  const effectivePendingPrompt = localPendingPrompt || pendingPrompt || null;
  const consumePendingPrompt = useCallback(() => {
    if (localPendingPrompt) {
      setLocalPendingPrompt(null);
    } else {
      onPendingPromptConsumed?.();
    }
  }, [localPendingPrompt, onPendingPromptConsumed]);

  const canPreviewActive = activeTab ? isPreviewableTextFile(activeTab.path, activeTab.kind) : false;

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#09090b] text-zinc-100">
      {/* Top IDE Bar */}
      <header className="h-12 px-3 bg-[#18181b] border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span dir="ltr" className="font-mono text-sm font-bold text-zinc-100 shrink-0">
            masirSaz
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#00d294]/10 border border-[#00d294]/30 text-[10px] font-medium text-[#00d294] shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#00d294]" />
            فعال
          </span>
          <button
            type="button"
            onClick={onExitEditor}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00d294] hover:opacity-90 text-[#09090b] text-[11px] font-bold cursor-pointer shrink-0 whitespace-nowrap"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">بازگشت به سایت</span>
          </button>

          {project.repoMeta && (
            <span
              dir="ltr"
              className="hidden xl:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-white/[0.08] bg-[#09090b] text-[11px] font-mono text-zinc-300 truncate"
            >
              <GitBranch className="w-3 h-3 text-[#00d294] shrink-0" />
              <span className="truncate">
                {project.repoMeta.owner}/{project.repoMeta.repo}
              </span>
            </span>
          )}
          {modifiedFiles.length > 0 && (
            <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-[10.5px] font-semibold text-amber-300 tabular-nums shrink-0">
              {modifiedFiles.length} تغییر محلی
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {repoId && (
            <>
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                title="بالا آوردن پروژه و تست زنده داخل سایت"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00d294]/15 border border-[#00d294]/45 hover:bg-[#00d294]/25 text-[11px] font-bold text-[#00d294] cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">پیش‌نمایش و تست</span>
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

              <a
                href={getRepoDownloadZipUrl(repoId)}
                download
                title="دانلود کل ریپازیتوری ویرایش‌شده به صورت ZIP برای جایگزینی محلی و git push"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.1] hover:border-[#00d294]/50 text-[11px] font-medium text-zinc-200 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#00d294]" />
                <span className="hidden xl:inline">دانلود ZIP</span>
              </a>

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
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
          <Code2 className="w-10 h-10 text-[#00d294]" />
          <h2 className="text-base font-bold text-zinc-100">هنوز ریپازیتوری کلون نشده است</h2>
          <p className="text-xs text-zinc-400 max-w-md leading-6">
            برای باز کردن هر نوع فایل، پیش‌نمایش زنده، پیروی مرحله‌به‌مرحله از نقشه راه و ویرایش مستقیم با AI Code Editor، ابتدا از تب ریپازیتوری مخزن گیت‌هاب خود را کلون کنید.
          </p>
          <button
            type="button"
            onClick={onGoToRepo}
            className="px-4 py-2 rounded-xl bg-[#00d294] text-[#09090b] text-xs font-bold cursor-pointer"
          >
            رفتن به بخش ریپازیتوری
          </button>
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
              activeFilePath={activeTab?.path || ''}
              activeFileContent={isTextEditable ? activeTab?.content || '' : ''}
              openFiles={openTabs.map((t) => t.path)}
              existingPaths={allFileItems.map((f) => f.path)}
              messages={chatMessages}
              onChangeMessages={setChatMessages}
              onPreviewEdit={(edit) => void handlePreviewProposedEdit(edit)}
              onApplyEdit={async (msgId, edit) => applyEditToDisk(edit, msgId)}
              onApplyAllEdits={handleApplyAllEdits}
              pendingPrompt={effectivePendingPrompt}
              onPendingPromptConsumed={consumePendingPrompt}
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
              } lg:flex flex-1 min-w-0 flex-col bg-[#0d1117] h-full overflow-hidden`}
            >
              {/* Tabs Bar */}
              <div className="h-9 bg-[#161b22] border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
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
                          className={`group flex items-center gap-1.5 h-full px-3 border-r border-white/[0.06] text-[11.5px] font-mono shrink-0 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#0d1117] text-zinc-100 border-t-2 border-t-[#00d294]'
                              : 'bg-[#161b22] text-zinc-400 hover:text-zinc-200 hover:bg-[#1c2128]'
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
                  <div className="h-full p-2">
                    <DiffViewer
                      title={diffView.title}
                      subtitle={diffView.subtitle}
                      originalLabel={diffView.originalLabel}
                      modifiedLabel={diffView.modifiedLabel}
                      original={diffView.original}
                      modified={diffView.modified}
                      onApply={
                        diffView.proposedEdit
                          ? () =>
                              void applyEditToDisk(
                                diffView.proposedEdit!.edit,
                                diffView.proposedEdit!.messageId
                              )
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
                    <UniversalFileViewer
                      path={activeTab.path}
                      kind="text"
                      htmlContent={activeTab.content}
                    />
                  ) : (
                    <CodeMirrorEditor
                      filePath={activeTab.path}
                      value={activeTab.content}
                      wordWrap={wordWrap}
                      fontSize={fontSize}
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
                className="h-6 px-3 bg-[#161b22] border-t border-white/[0.08] flex items-center justify-between text-[10.5px] font-mono text-zinc-400 shrink-0"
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

            {/* Tabbed Side Pane: Files | Roadmap | Review */}
            <aside
              className={`${
                mobilePane === 'side'
                  ? 'flex w-full'
                  : sidebarOpen
                  ? 'hidden lg:flex w-[272px]'
                  : 'hidden'
              } flex-col shrink-0 bg-[#18181b] border-r border-white/[0.08] h-full min-h-0`}
            >
              {/* Side Pane Switcher */}
              <div className="grid grid-cols-3 border-b border-white/[0.08] bg-[#121215] text-[10.5px] shrink-0">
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
                  <div className="p-2.5 border-b border-white/[0.08] space-y-2 shrink-0">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-semibold text-zinc-300 truncate">
                        فایل‌های ریپازیتوری ({allFileItems.length})
                      </span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setCreatingFile((v) => !v)}
                          title="ساخت فایل جدید"
                          aria-label="ساخت فایل جدید"
                          className={`p-1 rounded cursor-pointer ${
                            creatingFile
                              ? 'text-[#00d294] bg-[#00d294]/10'
                              : 'text-zinc-400 hover:text-[#00d294]'
                          }`}
                        >
                          <FilePlus2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void refreshRepoState()}
                          title="به‌روزرسانی لیست فایل‌ها"
                          className="p-1 rounded text-zinc-400 hover:text-[#00d294] cursor-pointer"
                        >
                          <RotateCcw className={`w-3.5 h-3.5 ${treeLoading ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    </div>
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
                        placeholder="جست‌وجوی فایل..."
                        className="w-full rounded-lg border border-white/[0.1] bg-[#09090b] pr-8 pl-2.5 py-1.5 text-base sm:text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#00d294]"
                      />
                    </div>
                  </div>
                  <div className="flex-1 min-h-0 overflow-hidden">
                    {treeLoading && tree.length === 0 ? (
                      <div className="flex items-center justify-center py-8 gap-2 text-xs text-zinc-400">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00d294]" />
                        <span>بارگذاری...</span>
                      </div>
                    ) : (
                      <NestedFileTree
                        key={repoId}
                        files={treeFiles}
                        selectedPath={activePath}
                        onSelectFile={(p) => void handleOpenFile(p)}
                        forceExpandAll={Boolean(treeFilter.trim())}
                        maxHeightClass="h-full"
                        darkSurface
                        showBadges
                        showToolbar={false}
                      />
                    )}
                  </div>
                </>
              )}

              {sideTab === 'roadmap' && (
                <div className="flex-1 min-h-0 overflow-hidden">
                  <EditorRoadmapPanel
                    roadmap={project.roadmap}
                    syncing={syncing}
                    modifiedCount={modifiedFiles.length}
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
                    onToggleIssueResolved={onToggleIssueResolved}
                    onOpenFile={(p) => void handleOpenFile(p)}
                    onFixIssueInAI={sendPromptToAI}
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
    </div>
  );
}
