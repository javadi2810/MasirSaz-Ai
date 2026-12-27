'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardPaste,
  Copy,
  Download,
  FileCode2,
  FileImage,
  FileJson,
  FilePlus2,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  MoreVertical,
  Palette,
  Pencil,
  Scissors,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

import type { CommitFileChangeStatus } from '@/types';

export const INTERNAL_DRAG_MIME = 'application/x-masirsaz-entry';

export interface NestedFileItem {
  path: string;
  name?: string;
  reviewed?: boolean;
  hasDraft?: boolean;
  changeStatus?: CommitFileChangeStatus;
}

export interface ExplorerClipboardItem {
  mode: 'copy' | 'cut';
  path: string;
  type: 'file' | 'dir';
}

interface TreeFolderNode {
  kind: 'folder';
  name: string;
  path: string;
  children: TreeNode[];
  fileCount: number;
  changedCount: number;
}

interface TreeFileNode {
  kind: 'file';
  name: string;
  path: string;
  reviewed?: boolean;
  hasDraft?: boolean;
  changeStatus?: CommitFileChangeStatus;
}

type TreeNode = TreeFolderNode | TreeFileNode;

interface ContextMenuState {
  x: number;
  y: number;
  targetPath: string;
  targetType: 'file' | 'dir' | 'root';
}

interface MobileSheetState {
  targetPath: string;
  targetType: 'file' | 'dir' | 'root';
}

interface InlineDraftState {
  mode: 'new-file' | 'new-folder' | 'rename';
  parentDir: string;
  targetPath?: string;
  value: string;
}

interface NestedFileTreeProps {
  files: NestedFileItem[];
  emptyDirs?: string[];
  selectedPath?: string;
  selectedFolderPath?: string;
  onSelectFile: (path: string) => void;
  onSelectFolder?: (folderPath: string) => void;
  forceExpandAll?: boolean;
  defaultExpandTopLevel?: boolean;
  maxHeightClass?: string;
  darkSurface?: boolean;
  showBadges?: boolean;
  emptyLabel?: string;
  showToolbar?: boolean;
  /** Enables VS Code-style file/folder CRUD, drag-and-drop move, copy/cut/paste, rename, delete, mobile action sheet, and context menu. */
  enableExplorerActions?: boolean;
  clipboard?: ExplorerClipboardItem | null;
  onClipboardChange?: (item: ExplorerClipboardItem | null) => void;
  onCreateFile?: (relPath: string) => Promise<void> | void;
  onCreateFolder?: (relPath: string) => Promise<void> | void;
  onRenameEntry?: (fromPath: string, toPath: string) => Promise<void> | void;
  onMoveEntry?: (fromPath: string, targetDir: string) => Promise<void> | void;
  onOpenMoveModal?: (path: string, type: 'file' | 'dir', mode: 'move' | 'copy') => void;
  onRequestDelete?: (path: string, type: 'file' | 'dir') => void;
  onPasteEntry?: (targetDir: string) => Promise<void> | void;
  onDuplicateEntry?: (path: string, type: 'file' | 'dir') => Promise<void> | void;
  onCopyPath?: (path: string) => void;
  onDownloadFile?: (path: string) => void;
  onSendToAI?: (path: string, type: 'file' | 'dir') => void;
  externalInlineCreate?: { mode: 'new-file' | 'new-folder'; parentDir: string; nonce: number } | null;
  externalRenameRequest?: { path: string; nonce: number } | null;
}

function buildTree(files: NestedFileItem[], emptyDirs: string[] = []): {
  roots: TreeNode[];
  allFolderPaths: string[];
} {
  type MutableFolder = {
    name: string;
    path: string;
    folders: Map<string, MutableFolder>;
    files: TreeFileNode[];
  };

  const root: MutableFolder = {
    name: '',
    path: '',
    folders: new Map(),
    files: [],
  };

  const allFolderPathsSet = new Set<string>();

  const ensureFolder = (segments: string[]): MutableFolder => {
    let curr = root;
    let running = '';
    for (const seg of segments) {
      running = running ? `${running}/${seg}` : seg;
      let next = curr.folders.get(seg);
      if (!next) {
        next = {
          name: seg,
          path: running,
          folders: new Map(),
          files: [],
        };
        curr.folders.set(seg, next);
        allFolderPathsSet.add(running);
      }
      curr = next;
    }
    return curr;
  };

  for (const dirPath of emptyDirs) {
    const clean = dirPath.replace(/^\/+|\/+$/g, '');
    if (!clean) continue;
    ensureFolder(clean.split('/'));
  }

  for (const item of files) {
    const clean = item.path.replace(/^\/+|\/+$/g, '');
    if (!clean) continue;
    const parts = clean.split('/');
    const fileName = item.name || parts[parts.length - 1];
    const dirSegments = parts.slice(0, -1);
    const parent = dirSegments.length > 0 ? ensureFolder(dirSegments) : root;
    parent.files.push({
      kind: 'file',
      name: fileName,
      path: clean,
      reviewed: item.reviewed,
      hasDraft: item.hasDraft,
      changeStatus: item.changeStatus,
    });
  }

  const finalize = (
    folder: MutableFolder
  ): { nodes: TreeNode[]; count: number; changedCount: number } => {
    const folderNodes: TreeFolderNode[] = [];
    let totalCount = folder.files.length;
    let totalChanged = folder.files.filter((f) => Boolean(f.changeStatus)).length;

    const sortedSubfolders = [...folder.folders.values()].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    );

    for (const sub of sortedSubfolders) {
      const result = finalize(sub);
      totalCount += result.count;
      totalChanged += result.changedCount;
      folderNodes.push({
        kind: 'folder',
        name: sub.name,
        path: sub.path,
        children: result.nodes,
        fileCount: result.count,
        changedCount: result.changedCount,
      });
    }

    const sortedFiles = [...folder.files].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    );

    return {
      nodes: [...folderNodes, ...sortedFiles],
      count: totalCount,
      changedCount: totalChanged,
    };
  };

  return {
    roots: finalize(root).nodes,
    allFolderPaths: [...allFolderPathsSet],
  };
}

function getAncestorFolders(filePath?: string): string[] {
  if (!filePath) return [];
  const parts = filePath.replace(/^\/+|\/+$/g, '').split('/').slice(0, -1);
  const out: string[] = [];
  let running = '';
  for (const seg of parts) {
    running = running ? `${running}/${seg}` : seg;
    out.push(running);
  }
  return out;
}

function getParentDir(relPath: string): string {
  const clean = relPath.replace(/^\/+|\/+$/g, '');
  const idx = clean.lastIndexOf('/');
  return idx === -1 ? '' : clean.slice(0, idx);
}

function getBaseName(relPath: string): string {
  const clean = relPath.replace(/^\/+|\/+$/g, '');
  const idx = clean.lastIndexOf('/');
  return idx === -1 ? clean : clean.slice(idx + 1);
}

function canDropInto(dragged: { path: string; type: 'file' | 'dir' }, targetDir: string): boolean {
  const cleanTarget = targetDir.replace(/^\/+|\/+$/g, '');
  if (getParentDir(dragged.path) === cleanTarget) return false;
  if (dragged.type === 'dir') {
    if (cleanTarget === dragged.path || cleanTarget.startsWith(`${dragged.path}/`)) {
      return false;
    }
  }
  return true;
}

function FileIcon({ name, active }: { name: string; active: boolean }) {
  const lower = name.toLowerCase();
  const baseClass = active
    ? 'w-3.5 h-3.5 shrink-0 text-white dark:text-[#09090b]'
    : 'w-3.5 h-3.5 shrink-0 opacity-85';

  if (/\.(png|jpe?g|webp|gif|svg|ico|avif|bmp)$/.test(lower)) {
    return <FileImage className={`${baseClass} ${active ? '' : 'text-emerald-400'}`} />;
  }
  if (lower.endsWith('.json') || lower.endsWith('.toml') || lower.endsWith('.yml') || lower.endsWith('.yaml')) {
    return <FileJson className={`${baseClass} ${active ? '' : 'text-amber-500'}`} />;
  }
  if (lower.endsWith('.css') || lower.endsWith('.scss') || lower.endsWith('.sass') || lower.endsWith('.less')) {
    return <Palette className={`${baseClass} ${active ? '' : 'text-pink-500'}`} />;
  }
  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    return <FileCode2 className={`${baseClass} ${active ? '' : 'text-orange-400'}`} />;
  }
  if (lower.endsWith('.md') || lower.endsWith('.mdx') || lower.endsWith('.txt')) {
    return <FileText className={`${baseClass} ${active ? '' : 'text-slate-400'}`} />;
  }
  return (
    <FileCode2
      className={`${baseClass} ${
        active
          ? ''
          : lower.endsWith('.tsx') || lower.endsWith('.jsx')
          ? 'text-sky-500'
          : lower.endsWith('.ts') || lower.endsWith('.js') || lower.endsWith('.mjs')
          ? 'text-amber-500'
          : 'text-slate-400'
      }`}
    />
  );
}

export function NestedFileTree({
  files,
  emptyDirs,
  selectedPath,
  selectedFolderPath,
  onSelectFile,
  onSelectFolder,
  forceExpandAll = false,
  defaultExpandTopLevel = false,
  maxHeightClass = 'max-h-[560px]',
  showBadges = false,
  emptyLabel = 'فایلی یافت نشد.',
  showToolbar = true,
  enableExplorerActions = false,
  clipboard = null,
  onClipboardChange,
  onCreateFile,
  onCreateFolder,
  onRenameEntry,
  onMoveEntry,
  onOpenMoveModal,
  onRequestDelete,
  onPasteEntry,
  onDuplicateEntry,
  onCopyPath,
  onDownloadFile,
  onSendToAI,
  externalInlineCreate = null,
  externalRenameRequest = null,
}: NestedFileTreeProps) {
  const { roots, allFolderPaths } = useMemo(
    () => buildTree(files, emptyDirs),
    [files, emptyDirs]
  );

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [initializedFor, setInitializedFor] = useState<string>('');
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [mobileSheet, setMobileSheet] = useState<MobileSheetState | null>(null);
  const [inlineDraft, setInlineDraft] = useState<InlineDraftState | null>(null);
  const [submittingDraft, setSubmittingDraft] = useState(false);

  // Internal drag & drop state
  const [draggingEntry, setDraggingEntry] = useState<{ path: string; type: 'file' | 'dir' } | null>(null);
  const [dropTargetDir, setDropTargetDir] = useState<string | null>(null);
  const [dropTargetInvalid, setDropTargetInvalid] = useState(false);

  const inlineInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const autoExpandTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);

  const topSignature = useMemo(
    () =>
      roots
        .filter((n) => n.kind === 'folder')
        .map((n) => n.path)
        .join('|'),
    [roots]
  );

  useEffect(() => {
    if (!topSignature || initializedFor === topSignature) return;
    const next: Record<string, boolean> = {};
    if (defaultExpandTopLevel) {
      for (const n of roots) {
        if (n.kind === 'folder') {
          next[n.path] = true;
        }
      }
    }
    for (const anc of getAncestorFolders(selectedPath)) {
      next[anc] = true;
    }
    setExpanded((prev) => ({ ...next, ...prev }));
    setInitializedFor(topSignature);
  }, [topSignature, initializedFor, roots, selectedPath, defaultExpandTopLevel]);

  useEffect(() => {
    const ancestors = getAncestorFolders(selectedPath);
    if (ancestors.length === 0) return;
    setExpanded((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const anc of ancestors) {
        if (!next[anc]) {
          next[anc] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [selectedPath]);

  // Handle external inline create requests from sidebar header buttons
  useEffect(() => {
    if (!externalInlineCreate || !enableExplorerActions) return;
    const parent = externalInlineCreate.parentDir.replace(/^\/+|\/+$/g, '');
    if (parent) {
      setExpanded((prev) => ({ ...prev, [parent]: true }));
    }
    setInlineDraft({
      mode: externalInlineCreate.mode,
      parentDir: parent,
      value: '',
    });
  }, [externalInlineCreate, enableExplorerActions]);

  // Handle external rename requests (e.g., global F2 shortcut)
  useEffect(() => {
    if (!externalRenameRequest || !enableExplorerActions) return;
    const targetPath = externalRenameRequest.path;
    if (!targetPath) return;
    const ancestors = getAncestorFolders(targetPath);
    if (ancestors.length > 0) {
      setExpanded((prev) => {
        const next = { ...prev };
        for (const a of ancestors) next[a] = true;
        return next;
      });
    }
    setContextMenu(null);
    setMobileSheet(null);
    setInlineDraft({
      mode: 'rename',
      parentDir: getParentDir(targetPath),
      targetPath,
      value: getBaseName(targetPath),
    });
  }, [externalRenameRequest, enableExplorerActions]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (autoExpandTimerRef.current) window.clearTimeout(autoExpandTimerRef.current);
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);

  // Focus and smart-select input when inline rename/create opens
  useEffect(() => {
    if (!inlineDraft) return;
    const timer = window.setTimeout(() => {
      const el = inlineInputRef.current;
      if (!el) return;
      el.focus();
      if (inlineDraft.mode === 'rename') {
        const dotIdx = inlineDraft.value.lastIndexOf('.');
        if (dotIdx > 0) {
          el.setSelectionRange(0, dotIdx);
        } else {
          el.select();
        }
      }
    }, 10);
    return () => window.clearTimeout(timer);
  }, [inlineDraft?.mode, inlineDraft?.targetPath, inlineDraft?.parentDir]);

  // Close context menu / mobile sheet on outside click / Escape
  useEffect(() => {
    if (!contextMenu && !mobileSheet) return;
    const onPointerDown = (e: MouseEvent) => {
      if (contextMenu && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setMobileSheet(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu, mobileSheet]);

  const visibleNodes = useMemo(() => {
    const out: Array<{ path: string; type: 'file' | 'dir'; isOpen?: boolean }> = [];
    const walk = (nodes: TreeNode[]) => {
      for (const n of nodes) {
        if (n.kind === 'folder') {
          const isOpen = forceExpandAll || Boolean(expanded[n.path]);
          out.push({ path: n.path, type: 'dir', isOpen });
          if (isOpen) walk(n.children);
        } else {
          out.push({ path: n.path, type: 'file' });
        }
      }
    };
    walk(roots);
    return out;
  }, [roots, expanded, forceExpandAll]);

  const toggleFolder = (folderPath: string) => {
    setExpanded((prev) => ({ ...prev, [folderPath]: !prev[folderPath] }));
  };

  const expandAll = () => {
    const next: Record<string, boolean> = {};
    for (const p of allFolderPaths) next[p] = true;
    setExpanded(next);
  };

  const collapseAll = () => {
    setExpanded({});
  };

  const clearAutoExpandTimer = () => {
    if (autoExpandTimerRef.current) {
      window.clearTimeout(autoExpandTimerRef.current);
      autoExpandTimerRef.current = null;
    }
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    touchStartPosRef.current = null;
  };

  const handleTouchStartRow = (
    e: React.TouchEvent,
    targetPath: string,
    targetType: 'file' | 'dir'
  ) => {
    if (!enableExplorerActions) return;
    const touch = e.touches[0];
    if (!touch) return;
    longPressTriggeredRef.current = false;
    touchStartPosRef.current = { x: touch.clientX, y: touch.clientY };
    clearLongPressTimer();
    touchStartPosRef.current = { x: touch.clientX, y: touch.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setContextMenu(null);
      setMobileSheet({ targetPath, targetType });
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(18);
      }
    }, 460);
  };

  const handleTouchMoveRow = (e: React.TouchEvent) => {
    const start = touchStartPosRef.current;
    const touch = e.touches[0];
    if (!start || !touch) return;
    if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10) {
      clearLongPressTimer();
    }
  };

  const handleDragStartEntry = (
    e: React.DragEvent,
    path: string,
    type: 'file' | 'dir'
  ) => {
    if (!enableExplorerActions) return;
    e.stopPropagation();
    const payload = { path, type };
    setDraggingEntry(payload);
    setDropTargetDir(null);
    setDropTargetInvalid(false);
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData(INTERNAL_DRAG_MIME, JSON.stringify(payload));
      e.dataTransfer.setData('text/plain', path);
    } catch {
      // ignore restricted drag API
    }
  };

  const handleDragEndEntry = () => {
    clearAutoExpandTimer();
    setDraggingEntry(null);
    setDropTargetDir(null);
    setDropTargetInvalid(false);
  };

  const readDraggedEntry = useCallback(
    (e: React.DragEvent): { path: string; type: 'file' | 'dir' } | null => {
      if (draggingEntry) return draggingEntry;
      try {
        const raw = e.dataTransfer.getData(INTERNAL_DRAG_MIME);
        if (raw) {
          const parsed = JSON.parse(raw) as { path?: unknown; type?: unknown };
          if (typeof parsed.path === 'string' && (parsed.type === 'file' || parsed.type === 'dir')) {
            return { path: parsed.path, type: parsed.type };
          }
        }
      } catch {
        // ignore parse failure
      }
      return null;
    },
    [draggingEntry]
  );

  const isInternalDragEvent = (e: React.DragEvent) =>
    Boolean(draggingEntry) || e.dataTransfer.types.includes(INTERNAL_DRAG_MIME);

  const handleDragOverFolder = (e: React.DragEvent, folderPath: string) => {
    if (!enableExplorerActions || !isInternalDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const entry = draggingEntry;
    const valid = entry ? canDropInto(entry, folderPath) : true;
    e.dataTransfer.dropEffect = valid ? 'move' : 'none';
    if (dropTargetDir !== folderPath || dropTargetInvalid !== !valid) {
      setDropTargetDir(folderPath);
      setDropTargetInvalid(!valid);
      clearAutoExpandTimer();
      if (valid && folderPath && !expanded[folderPath]) {
        autoExpandTimerRef.current = window.setTimeout(() => {
          setExpanded((prev) => ({ ...prev, [folderPath]: true }));
        }, 500);
      }
    }
  };

  const handleDropOnFolder = (e: React.DragEvent, folderPath: string) => {
    if (!enableExplorerActions || !isInternalDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    clearAutoExpandTimer();
    const entry = readDraggedEntry(e);
    setDraggingEntry(null);
    setDropTargetDir(null);
    setDropTargetInvalid(false);
    if (!entry || !canDropInto(entry, folderPath)) return;
    if (folderPath) {
      setExpanded((prev) => ({ ...prev, [folderPath]: true }));
    }
    if (onMoveEntry) {
      void onMoveEntry(entry.path, folderPath);
    } else if (onRenameEntry) {
      const base = getBaseName(entry.path);
      const toPath = folderPath ? `${folderPath}/${base}` : base;
      void onRenameEntry(entry.path, toPath);
    }
  };

  const openContextMenu = (
    e: React.MouseEvent,
    targetPath: string,
    targetType: 'file' | 'dir' | 'root'
  ) => {
    if (!enableExplorerActions) return;
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 224;
    const menuHeight = 360;
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuWidth - 8));
    const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuHeight - 8));
    setContextMenu({ x, y, targetPath, targetType });
  };

  const startRename = (targetPath: string) => {
    setContextMenu(null);
    setMobileSheet(null);
    setInlineDraft({
      mode: 'rename',
      parentDir: getParentDir(targetPath),
      targetPath,
      value: getBaseName(targetPath),
    });
  };

  const startCreate = (mode: 'new-file' | 'new-folder', parentDir: string) => {
    setContextMenu(null);
    setMobileSheet(null);
    if (parentDir) {
      setExpanded((prev) => ({ ...prev, [parentDir]: true }));
    }
    setInlineDraft({ mode, parentDir, value: '' });
  };

  const commitInlineDraft = async () => {
    if (!inlineDraft || submittingDraft) return;
    const trimmed = inlineDraft.value.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!trimmed) {
      setInlineDraft(null);
      return;
    }
    const target = inlineDraft.parentDir ? `${inlineDraft.parentDir}/${trimmed}` : trimmed;
    setSubmittingDraft(true);
    try {
      if (inlineDraft.mode === 'new-file') {
        await onCreateFile?.(target);
      } else if (inlineDraft.mode === 'new-folder') {
        await onCreateFolder?.(target);
      } else if (inlineDraft.mode === 'rename' && inlineDraft.targetPath) {
        if (target !== inlineDraft.targetPath) {
          await onRenameEntry?.(inlineDraft.targetPath, target);
        }
      }
      setInlineDraft(null);
    } finally {
      setSubmittingDraft(false);
    }
  };

  const activeTarget = selectedPath
    ? { path: selectedPath, type: 'file' as const }
    : selectedFolderPath
    ? { path: selectedFolderPath, type: 'dir' as const }
    : null;

  const focusNodeElement = (nodePath: string) => {
    const wrap = scrollWrapRef.current;
    if (!wrap) return;
    const match = wrap.querySelector<HTMLElement>(
      `[data-tree-path="${CSS.escape ? CSS.escape(nodePath) : nodePath.replace(/"/g, '\\"')}"]`
    );
    match?.scrollIntoView({ block: 'nearest' });
  };

  const handleTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!enableExplorerActions || inlineDraft) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const lowerKey = e.key.toLowerCase();

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (visibleNodes.length === 0) return;
      e.preventDefault();
      const currIdx = activeTarget
        ? visibleNodes.findIndex((n) => n.path === activeTarget.path)
        : -1;
      const nextIdx =
        e.key === 'ArrowDown'
          ? Math.min(visibleNodes.length - 1, currIdx + 1)
          : Math.max(0, currIdx <= 0 ? 0 : currIdx - 1);
      const nextNode = visibleNodes[nextIdx];
      if (!nextNode) return;
      if (nextNode.type === 'dir') {
        onSelectFolder?.(nextNode.path);
      } else {
        onSelectFile(nextNode.path);
      }
      focusNodeElement(nextNode.path);
      return;
    }

    if (e.key === 'ArrowRight' && activeTarget?.type === 'dir') {
      e.preventDefault();
      if (!expanded[activeTarget.path]) {
        setExpanded((prev) => ({ ...prev, [activeTarget.path]: true }));
      }
      return;
    }

    if (e.key === 'ArrowLeft' && activeTarget) {
      e.preventDefault();
      if (activeTarget.type === 'dir' && expanded[activeTarget.path]) {
        setExpanded((prev) => ({ ...prev, [activeTarget.path]: false }));
      } else {
        const parent = getParentDir(activeTarget.path);
        if (parent) {
          onSelectFolder?.(parent);
          focusNodeElement(parent);
        }
      }
      return;
    }

    if (e.key === 'F2' && activeTarget) {
      e.preventDefault();
      e.stopPropagation();
      startRename(activeTarget.path);
    } else if (e.key === 'Delete' && activeTarget) {
      e.preventDefault();
      e.stopPropagation();
      onRequestDelete?.(activeTarget.path, activeTarget.type);
    } else if ((e.ctrlKey || e.metaKey) && lowerKey === 'c' && activeTarget) {
      e.preventDefault();
      e.stopPropagation();
      onClipboardChange?.({ mode: 'copy', path: activeTarget.path, type: activeTarget.type });
    } else if ((e.ctrlKey || e.metaKey) && lowerKey === 'x' && activeTarget) {
      e.preventDefault();
      e.stopPropagation();
      onClipboardChange?.({ mode: 'cut', path: activeTarget.path, type: activeTarget.type });
    } else if ((e.ctrlKey || e.metaKey) && lowerKey === 'v' && clipboard) {
      e.preventDefault();
      e.stopPropagation();
      const targetDir = selectedFolderPath || (selectedPath ? getParentDir(selectedPath) : '');
      void onPasteEntry?.(targetDir);
    } else if ((e.ctrlKey || e.metaKey) && lowerKey === 'd' && activeTarget) {
      e.preventDefault();
      e.stopPropagation();
      void onDuplicateEntry?.(activeTarget.path, activeTarget.type);
    } else if (e.altKey && lowerKey === 'm' && activeTarget) {
      e.preventDefault();
      e.stopPropagation();
      onOpenMoveModal?.(activeTarget.path, activeTarget.type, 'move');
    }
  };

  const renderInlineCreateInput = (parentDir: string, depth: number) => {
    if (
      !inlineDraft ||
      inlineDraft.mode === 'rename' ||
      inlineDraft.parentDir !== parentDir
    ) {
      return null;
    }
    return (
      <div
        style={{ paddingLeft: `${depth * 14 + 10}px` }}
        className="flex items-center gap-1.5 pr-2 py-1"
      >
        {inlineDraft.mode === 'new-folder' ? (
          <FolderPlus className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        ) : (
          <FilePlus2 className="w-3.5 h-3.5 text-[#00d294] shrink-0" />
        )}
        <input
          ref={inlineInputRef}
          dir="ltr"
          disabled={submittingDraft}
          value={inlineDraft.value}
          onChange={(e) => setInlineDraft((d) => (d ? { ...d, value: e.target.value } : null))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void commitInlineDraft();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setInlineDraft(null);
            }
          }}
          onBlur={() => {
            if (!submittingDraft) setInlineDraft(null);
          }}
          placeholder={inlineDraft.mode === 'new-folder' ? 'folder-name' : 'file.html'}
          className="flex-1 min-w-[120px] rounded border border-[#00d294] bg-[#09090b] px-1.5 py-1 text-base sm:text-[11px] font-mono text-zinc-100 focus:outline-none"
        />
      </div>
    );
  };

  const renderNode = (node: TreeNode, depth: number): React.ReactNode => {
    const isCut = clipboard?.mode === 'cut' && clipboard.path === node.path;
    const isCopied = clipboard?.mode === 'copy' && clipboard.path === node.path;
    const isBeingDragged = draggingEntry?.path === node.path;
    const isRenaming =
      inlineDraft?.mode === 'rename' && inlineDraft.targetPath === node.path;

    if (node.kind === 'folder') {
      const isOpen = forceExpandAll || Boolean(expanded[node.path]);
      const isFolderSelected = selectedFolderPath === node.path;
      const isDropHere = dropTargetDir === node.path;

      return (
        <div key={`dir:${node.path}`}>
          {isRenaming ? (
            <div
              style={{ paddingLeft: `${depth * 14 + 6}px` }}
              className="flex items-center gap-1.5 pr-2 py-1"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <input
                ref={inlineInputRef}
                dir="ltr"
                disabled={submittingDraft}
                value={inlineDraft.value}
                onChange={(e) =>
                  setInlineDraft((d) => (d ? { ...d, value: e.target.value } : null))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void commitInlineDraft();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setInlineDraft(null);
                  }
                }}
                onBlur={() => {
                  if (!submittingDraft) setInlineDraft(null);
                }}
                className="flex-1 min-w-[110px] rounded border border-[#00d294] bg-[#09090b] px-1.5 py-1 text-base sm:text-[11px] font-mono text-zinc-100 focus:outline-none"
              />
            </div>
          ) : (
            <div
              data-tree-path={node.path}
              role="button"
              tabIndex={0}
              draggable={enableExplorerActions}
              onDragStart={(e) => handleDragStartEntry(e, node.path, 'dir')}
              onDragEnd={handleDragEndEntry}
              onDragOver={(e) => handleDragOverFolder(e, node.path)}
              onDragLeave={(e) => {
                if (dropTargetDir === node.path && !e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDropTargetDir(null);
                  setDropTargetInvalid(false);
                  clearAutoExpandTimer();
                }
              }}
              onDrop={(e) => handleDropOnFolder(e, node.path)}
              onTouchStart={(e) => handleTouchStartRow(e, node.path, 'dir')}
              onTouchMove={handleTouchMoveRow}
              onTouchEnd={clearLongPressTimer}
              onTouchCancel={clearLongPressTimer}
              onClick={() => {
                if (longPressTriggeredRef.current) {
                  longPressTriggeredRef.current = false;
                  return;
                }
                toggleFolder(node.path);
                onSelectFolder?.(node.path);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleFolder(node.path);
                  onSelectFolder?.(node.path);
                }
              }}
              onContextMenu={(e) => openContextMenu(e, node.path, 'dir')}
              style={{ paddingLeft: `${depth * 14 + 6}px` }}
              title={
                enableExplorerActions
                  ? `${node.path} — بکشید برای جابه‌جایی، یا کلیک راست / ⋮ برای مدیریت`
                  : node.path
              }
              className={`w-full min-w-full flex items-center gap-1.5 pr-1 py-2 lg:py-1.5 rounded-md text-left text-xs lg:text-[11px] font-mono transition-colors cursor-pointer group select-none ${
                isCut || isBeingDragged ? 'opacity-45' : ''
              } ${
                isDropHere
                  ? dropTargetInvalid
                    ? 'bg-rose-500/18 text-rose-200 ring-2 ring-inset ring-rose-500/70'
                    : 'bg-[#00d294]/18 text-[#00d294] ring-2 ring-inset ring-[#00d294]'
                  : isFolderSelected
                  ? 'bg-[#00d294]/14 text-slate-900 dark:text-zinc-100 ring-1 ring-inset ring-[#00d294]/40'
                  : isCopied
                  ? 'ring-1 ring-inset ring-[#00d294]/35 bg-[#00d294]/[0.06] text-slate-700 dark:text-slate-100'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
              }`}
            >
              <span className="text-slate-400 shrink-0">
                {isOpen ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </span>
              {isOpen ? (
                <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              ) : (
                <Folder className="w-3.5 h-3.5 text-amber-500/85 shrink-0" />
              )}
              <span className="font-semibold truncate flex-1">{node.name}</span>

              {enableExplorerActions && (
                <>
                  {/* Desktop quick actions on hover/selected */}
                  <span
                    className={`${
                      isFolderSelected ? 'hidden lg:flex' : 'hidden lg:group-hover:flex'
                    } items-center gap-0.5 shrink-0 bg-[#14151b]/95 rounded px-0.5`}
                  >
                    <button
                      type="button"
                      title="انتقال / کپی به پوشه دیگر (Alt+M)"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenMoveModal?.(node.path, 'dir', 'move');
                      }}
                      className="p-0.5 rounded hover:bg-white/[0.12] text-zinc-400 hover:text-[#00d294] cursor-pointer"
                    >
                      <FolderInput className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="فایل جدید داخل پوشه"
                      onClick={(e) => {
                        e.stopPropagation();
                        startCreate('new-file', node.path);
                      }}
                      className="p-0.5 rounded hover:bg-white/[0.12] text-zinc-400 hover:text-[#00d294] cursor-pointer"
                    >
                      <FilePlus2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="پوشه جدید"
                      onClick={(e) => {
                        e.stopPropagation();
                        startCreate('new-folder', node.path);
                      }}
                      className="p-0.5 rounded hover:bg-white/[0.12] text-zinc-400 hover:text-amber-400 cursor-pointer"
                    >
                      <FolderPlus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="تغییر نام (F2)"
                      onClick={(e) => {
                        e.stopPropagation();
                        startRename(node.path);
                      }}
                      className="p-0.5 rounded hover:bg-white/[0.12] text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="حذف پوشه (Delete)"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRequestDelete?.(node.path, 'dir');
                      }}
                      className="p-0.5 rounded hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>

                  {/* Mobile always-visible action trigger */}
                  <button
                    type="button"
                    aria-label={`عملیات پوشه ${node.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMobileSheet({ targetPath: node.path, targetType: 'dir' });
                    }}
                    className="lg:hidden p-1.5 -my-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.1] shrink-0 cursor-pointer"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                </>
              )}

              {node.changedCount > 0 && (
                <span
                  title={`${node.changedCount} فایل تغییریافته در آخرین کامیت`}
                  className={`inline-flex items-center gap-1 rounded px-1 py-px text-[9px] font-bold bg-amber-500/15 text-emerald-700 dark:text-[#00d294] tabular-nums shrink-0 ${
                    enableExplorerActions ? (isFolderSelected ? 'lg:hidden' : 'lg:group-hover:hidden') : ''
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  {node.changedCount}
                </span>
              )}
              <span
                className={`ml-auto text-[10px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0 pl-1 ${
                  enableExplorerActions ? (isFolderSelected ? 'lg:hidden' : 'lg:group-hover:hidden') : ''
                }`}
              >
                {node.fileCount}
              </span>
            </div>
          )}

          {isOpen && (
            <div className="relative">
              <span
                aria-hidden="true"
                style={{ left: `${depth * 14 + 13}px` }}
                className="pointer-events-none absolute top-0 bottom-1 w-px bg-slate-200 dark:bg-white/[0.06]"
              />
              <div className="space-y-0.5">
                {renderInlineCreateInput(node.path, depth + 1)}
                {node.children.map((child) => renderNode(child, depth + 1))}
              </div>
            </div>
          )}
        </div>
      );
    }

    const isSelected = selectedPath === node.path;
    const status = node.changeStatus;
    const parentFolder = getParentDir(node.path);

    const statusRowClass =
      status === 'modified'
        ? 'bg-emerald-50/90 dark:bg-amber-950/35 text-amber-900 dark:text-amber-200 border-l-2 border-l-amber-500 hover:bg-emerald-100/80 dark:hover:bg-amber-950/55 font-medium'
        : status === 'added'
        ? 'bg-emerald-50/90 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200 border-l-2 border-l-emerald-500 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/55 font-medium'
        : status === 'renamed'
        ? 'bg-sky-50/90 dark:bg-sky-950/35 text-sky-900 dark:text-sky-200 border-l-2 border-l-sky-500 hover:bg-sky-100/80 dark:hover:bg-sky-950/55 font-medium'
        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.05]';

    const statusBadge =
      status === 'modified'
        ? { label: 'M', title: 'ویرایش‌شده در آخرین کامیت', cls: isSelected ? 'bg-amber-400/25 text-amber-100' : 'bg-amber-500/20 text-emerald-700 dark:text-[#00d294]' }
        : status === 'added'
        ? { label: 'A', title: 'اضافه‌شده در آخرین کامیت', cls: isSelected ? 'bg-emerald-400/25 text-emerald-100' : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300' }
        : status === 'renamed'
        ? { label: 'R', title: 'تغییر نام‌یافته در آخرین کامیت', cls: isSelected ? 'bg-sky-400/25 text-sky-100' : 'bg-sky-500/20 text-sky-700 dark:text-sky-300' }
        : null;

    if (isRenaming) {
      return (
        <div
          key={`file:${node.path}`}
          style={{ paddingLeft: `${depth * 14 + 22}px` }}
          className="flex items-center gap-1.5 pr-2 py-1"
        >
          <FileIcon name={node.name} active={false} />
          <input
            ref={inlineInputRef}
            dir="ltr"
            disabled={submittingDraft}
            value={inlineDraft.value}
            onChange={(e) =>
              setInlineDraft((d) => (d ? { ...d, value: e.target.value } : null))
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void commitInlineDraft();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setInlineDraft(null);
              }
            }}
            onBlur={() => {
              if (!submittingDraft) setInlineDraft(null);
            }}
            className="flex-1 min-w-[110px] rounded border border-[#00d294] bg-[#09090b] px-1.5 py-1 text-base sm:text-[11px] font-mono text-zinc-100 focus:outline-none"
          />
        </div>
      );
    }

    return (
      <div
        key={`file:${node.path}`}
        data-tree-path={node.path}
        role="button"
        tabIndex={0}
        draggable={enableExplorerActions}
        onDragStart={(e) => handleDragStartEntry(e, node.path, 'file')}
        onDragEnd={handleDragEndEntry}
        onDragOver={(e) => handleDragOverFolder(e, parentFolder)}
        onDrop={(e) => handleDropOnFolder(e, parentFolder)}
        onTouchStart={(e) => handleTouchStartRow(e, node.path, 'file')}
        onTouchMove={handleTouchMoveRow}
        onTouchEnd={clearLongPressTimer}
        onTouchCancel={clearLongPressTimer}
        onClick={() => {
          if (longPressTriggeredRef.current) {
            longPressTriggeredRef.current = false;
            return;
          }
          onSelectFile(node.path);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectFile(node.path);
          }
        }}
        onContextMenu={(e) => openContextMenu(e, node.path, 'file')}
        style={{ paddingLeft: `${depth * 14 + 22}px` }}
        title={
          enableExplorerActions
            ? `${node.path} — بکشید برای انتقال، یا کلیک راست / ⋮ برای مدیریت`
            : node.path
        }
        className={`w-full min-w-full flex items-center gap-1.5 pr-1 py-2 lg:py-1.5 rounded-md text-left text-xs lg:text-[11px] font-mono transition-colors cursor-pointer group select-none ${
          isCut || isBeingDragged ? 'opacity-45' : ''
        } ${
          isSelected
            ? 'bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] font-semibold shadow-xs'
            : isCopied
            ? 'ring-1 ring-inset ring-[#00d294]/40 bg-[#00d294]/[0.06] text-slate-700 dark:text-slate-100'
            : statusRowClass
        }`}
      >
        <FileIcon name={node.name} active={isSelected} />
        <span className="truncate flex-1">{node.name}</span>

        {enableExplorerActions && (
          <>
            {/* Desktop hover/selected actions */}
            <span
              className={`${
                isSelected ? 'hidden lg:flex' : 'hidden lg:group-hover:flex'
              } items-center gap-0.5 shrink-0 rounded px-0.5 ${
                isSelected ? 'bg-[#09090b]/20 text-[#09090b]' : 'bg-[#14151b]/95 text-zinc-400'
              }`}
            >
              <button
                type="button"
                title="انتقال / کپی به پوشه دیگر (Alt+M)"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenMoveModal?.(node.path, 'file', 'move');
                }}
                className="p-0.5 rounded hover:bg-black/15 cursor-pointer"
              >
                <FolderInput className="w-3 h-3" />
              </button>
              <button
                type="button"
                title="کپی فایل (Ctrl+C)"
                onClick={(e) => {
                  e.stopPropagation();
                  onClipboardChange?.({ mode: 'copy', path: node.path, type: 'file' });
                }}
                className="p-0.5 rounded hover:bg-black/15 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
              </button>
              <button
                type="button"
                title="تغییر نام (F2)"
                onClick={(e) => {
                  e.stopPropagation();
                  startRename(node.path);
                }}
                className="p-0.5 rounded hover:bg-black/15 cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                title="حذف فایل (Delete)"
                onClick={(e) => {
                  e.stopPropagation();
                  onRequestDelete?.(node.path, 'file');
                }}
                className={`p-0.5 rounded cursor-pointer ${
                  isSelected ? 'hover:bg-rose-600/30 hover:text-rose-950' : 'hover:bg-rose-500/20 hover:text-rose-400'
                }`}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </span>

            {/* Mobile always-visible action trigger */}
            <button
              type="button"
              aria-label={`عملیات فایل ${node.name}`}
              onClick={(e) => {
                e.stopPropagation();
                setMobileSheet({ targetPath: node.path, targetType: 'file' });
              }}
              className={`lg:hidden p-1.5 -my-1 rounded-md shrink-0 cursor-pointer ${
                isSelected
                  ? 'text-[#09090b]/80 hover:bg-black/15'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.1]'
              }`}
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </>
        )}

        {statusBadge && (
          <span
            title={statusBadge.title}
            className={`inline-flex items-center justify-center rounded px-1 py-px text-[9px] font-bold leading-none shrink-0 ${statusBadge.cls} ${
              enableExplorerActions ? (isSelected ? 'lg:hidden' : 'lg:group-hover:hidden') : ''
            }`}
          >
            {statusBadge.label}
          </span>
        )}
        {showBadges && node.hasDraft && (
          <span
            title="دارای پیش‌نویس ویرایش‌شده"
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isSelected ? 'bg-amber-300' : 'bg-amber-500'
            }`}
          />
        )}
        {showBadges && node.reviewed && !node.hasDraft && (
          <span
            title="بررسی‌شده"
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isSelected ? 'bg-emerald-300' : 'bg-emerald-500'
            }`}
          />
        )}
      </div>
    );
  };

  const renderActionItems = (
    targetPath: string,
    targetType: 'file' | 'dir' | 'root',
    isMobileLayout: boolean
  ) => {
    const closeAll = () => {
      setContextMenu(null);
      setMobileSheet(null);
    };
    const btnCls = isMobileLayout
      ? 'w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer text-right text-[13px]'
      : 'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer text-right text-[11.5px]';
    const iconCls = isMobileLayout ? 'w-4 h-4 shrink-0' : 'w-3.5 h-3.5 shrink-0';

    return (
      <>
        {(targetType === 'dir' || targetType === 'root') && (
          <>
            <button
              type="button"
              onClick={() => startCreate('new-file', targetPath)}
              className={btnCls}
            >
              <FilePlus2 className={`${iconCls} text-[#00d294]`} />
              <span className="flex-1">فایل جدید</span>
            </button>
            <button
              type="button"
              onClick={() => startCreate('new-folder', targetPath)}
              className={btnCls}
            >
              <FolderPlus className={`${iconCls} text-amber-400`} />
              <span className="flex-1">پوشه جدید</span>
            </button>
            {clipboard && (
              <button
                type="button"
                onClick={() => {
                  closeAll();
                  void onPasteEntry?.(targetPath);
                }}
                className={`${btnCls} bg-[#00d294]/10 hover:bg-[#00d294]/18 text-[#00d294] font-semibold`}
              >
                <ClipboardPaste className={iconCls} />
                <span className="flex-1">
                  {clipboard.mode === 'cut' ? 'انتقال اینجا (Paste)' : 'کپی اینجا (Paste)'}
                </span>
                {!isMobileLayout && <kbd className="text-[9.5px] font-mono opacity-80">Ctrl+V</kbd>}
              </button>
            )}
            {targetType === 'dir' && <div className="my-1 border-t border-white/[0.08]" />}
          </>
        )}

        {targetType !== 'root' && (
          <>
            <button
              type="button"
              onClick={() => {
                closeAll();
                onOpenMoveModal?.(targetPath, targetType === 'dir' ? 'dir' : 'file', 'move');
              }}
              className={`${btnCls} text-[#00d294] font-medium`}
            >
              <FolderInput className={iconCls} />
              <span className="flex-1">انتقال به پوشه…</span>
              {!isMobileLayout && <kbd className="text-[9.5px] font-mono opacity-75">Alt+M</kbd>}
            </button>
            <button
              type="button"
              onClick={() => {
                closeAll();
                onOpenMoveModal?.(targetPath, targetType === 'dir' ? 'dir' : 'file', 'copy');
              }}
              className={btnCls}
            >
              <Copy className={`${iconCls} text-[#00d294]/90`} />
              <span className="flex-1">کپی به پوشه…</span>
            </button>
            <button
              type="button"
              onClick={() => {
                closeAll();
                onClipboardChange?.({
                  mode: 'copy',
                  path: targetPath,
                  type: targetType === 'dir' ? 'dir' : 'file',
                });
              }}
              className={btnCls}
            >
              <Copy className={`${iconCls} text-zinc-400`} />
              <span className="flex-1">کپی</span>
              {!isMobileLayout && <kbd className="text-[9.5px] font-mono text-zinc-500">Ctrl+C</kbd>}
            </button>
            <button
              type="button"
              onClick={() => {
                closeAll();
                onClipboardChange?.({
                  mode: 'cut',
                  path: targetPath,
                  type: targetType === 'dir' ? 'dir' : 'file',
                });
              }}
              className={btnCls}
            >
              <Scissors className={`${iconCls} text-amber-400`} />
              <span className="flex-1">برش برای انتقال</span>
              {!isMobileLayout && <kbd className="text-[9.5px] font-mono text-zinc-500">Ctrl+X</kbd>}
            </button>
            {targetType === 'file' && clipboard && (
              <button
                type="button"
                onClick={() => {
                  const dest = getParentDir(targetPath);
                  closeAll();
                  void onPasteEntry?.(dest);
                }}
                className={`${btnCls} bg-[#00d294]/10 hover:bg-[#00d294]/18 text-[#00d294] font-semibold`}
              >
                <ClipboardPaste className={iconCls} />
                <span className="flex-1">چسباندن در همین پوشه</span>
                {!isMobileLayout && <kbd className="text-[9.5px] font-mono opacity-80">Ctrl+V</kbd>}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                closeAll();
                void onDuplicateEntry?.(targetPath, targetType === 'dir' ? 'dir' : 'file');
              }}
              className={btnCls}
            >
              <Copy className={`${iconCls} text-sky-400`} />
              <span className="flex-1">تکثیر (Duplicate)</span>
              {!isMobileLayout && <kbd className="text-[9.5px] font-mono text-zinc-500">Ctrl+D</kbd>}
            </button>
            <div className="my-1 border-t border-white/[0.08]" />
            <button
              type="button"
              onClick={() => startRename(targetPath)}
              className={btnCls}
            >
              <Pencil className={`${iconCls} text-zinc-300`} />
              <span className="flex-1">تغییر نام</span>
              {!isMobileLayout && <kbd className="text-[9.5px] font-mono text-zinc-500">F2</kbd>}
            </button>
            <button
              type="button"
              onClick={() => {
                closeAll();
                onCopyPath?.(targetPath);
              }}
              className={btnCls}
            >
              <Copy className={`${iconCls} text-zinc-400`} />
              <span className="flex-1">کپی مسیر فایل</span>
            </button>
            {targetType === 'file' && onDownloadFile && (
              <button
                type="button"
                onClick={() => {
                  closeAll();
                  onDownloadFile(targetPath);
                }}
                className={btnCls}
              >
                <Download className={`${iconCls} text-[#00d294]`} />
                <span className="flex-1">دانلود فایل</span>
              </button>
            )}
            {onSendToAI && (
              <button
                type="button"
                onClick={() => {
                  closeAll();
                  onSendToAI(targetPath, targetType === 'dir' ? 'dir' : 'file');
                }}
                className={`${btnCls} hover:bg-[#00d294]/15 text-[#00d294]`}
              >
                <Sparkles className={iconCls} />
                <span className="flex-1">ارسال به دستیار AI</span>
              </button>
            )}
            <div className="my-1 border-t border-white/[0.08]" />
            <button
              type="button"
              onClick={() => {
                closeAll();
                onRequestDelete?.(targetPath, targetType === 'dir' ? 'dir' : 'file');
              }}
              className={`${btnCls} hover:bg-rose-500/20 text-rose-300`}
            >
              <Trash2 className={iconCls} />
              <span className="flex-1">حذف</span>
              {!isMobileLayout && <kbd className="text-[9.5px] font-mono text-rose-400/80">Del</kbd>}
            </button>
          </>
        )}
      </>
    );
  };

  const fillParent = maxHeightClass === 'h-full';
  const currentPasteTargetDir =
    selectedFolderPath || (selectedPath ? getParentDir(selectedPath) : '');

  return (
    <div
      className={`flex flex-col min-h-0 outline-none ${fillParent ? 'h-full' : ''}`}
      dir="ltr"
      tabIndex={enableExplorerActions ? 0 : undefined}
      onKeyDown={handleTreeKeyDown}
    >
      {showToolbar && allFolderPaths.length > 0 && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-slate-100 dark:border-white/[0.08] text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
          <span className="tabular-nums">
            {allFolderPaths.length} folders · {files.length} files
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={expandAll}
              title="باز کردن همه پوشه‌ها"
              aria-label="باز کردن همه پوشه‌ها"
              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-white/[0.06] text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              <ChevronsUpDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={collapseAll}
              title="بستن همه پوشه‌ها"
              aria-label="بستن همه پوشه‌ها"
              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-white/[0.06] text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              <ChevronsDownUp className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Active clipboard bar for copy/cut/paste (desktop & mobile) */}
      {enableExplorerActions && clipboard && (
        <div
          dir="rtl"
          className="mx-1.5 mt-1.5 p-2 rounded-xl bg-[#00d294]/10 border border-[#00d294]/35 space-y-2 text-[11px] shrink-0"
        >
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <span className="truncate text-zinc-100 flex items-center gap-1.5 min-w-0">
              {clipboard.mode === 'cut' ? (
                <Scissors className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#00d294] shrink-0" />
              )}
              <span className="text-[10.5px] text-zinc-300 shrink-0">
                {clipboard.mode === 'cut' ? 'آماده انتقال:' : 'کپی شده:'}
              </span>
              <span className="truncate font-mono text-[#00d294]" dir="ltr">
                {getBaseName(clipboard.path)}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onClipboardChange?.(null)}
              title="لغو"
              aria-label="لغو کلیپ‌بورد"
              className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.1] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void onPasteEntry?.(currentPasteTargetDir)}
              className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg bg-[#00d294] hover:opacity-90 text-[#09090b] font-bold cursor-pointer"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span className="truncate">
                {currentPasteTargetDir
                  ? `اینجا (${getBaseName(currentPasteTargetDir)})`
                  : 'اینجا (ریشه)'}
              </span>
            </button>
            {onOpenMoveModal && (
              <button
                type="button"
                onClick={() =>
                  onOpenMoveModal(
                    clipboard.path,
                    clipboard.type,
                    clipboard.mode === 'cut' ? 'move' : 'copy'
                  )
                }
                className="min-h-[34px] inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg border border-[#00d294]/40 bg-[#09090b]/60 hover:bg-white/[0.08] text-zinc-100 font-medium cursor-pointer shrink-0"
              >
                <FolderInput className="w-3.5 h-3.5 text-[#00d294]" />
                <span>انتخاب پوشه</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Root drop indicator while dragging an internal entry */}
      {enableExplorerActions && draggingEntry && (
        <div
          dir="rtl"
          onDragOver={(e) => handleDragOverFolder(e, '')}
          onDrop={(e) => handleDropOnFolder(e, '')}
          className={`mx-1.5 mt-1.5 px-2.5 py-2 rounded-lg border border-dashed text-[11px] font-medium text-center transition-colors shrink-0 ${
            dropTargetDir === ''
              ? dropTargetInvalid
                ? 'border-rose-400 bg-rose-500/15 text-rose-200'
                : 'border-[#00d294] bg-[#00d294]/20 text-[#00d294]'
              : 'border-white/[0.16] bg-white/[0.03] text-zinc-400'
          }`}
        >
          رها کنید برای انتقال به ریشه پروژه (/)
        </div>
      )}

      <div
        ref={scrollWrapRef}
        onDragOver={(e) => {
          if (e.target === e.currentTarget) {
            handleDragOverFolder(e, '');
          }
        }}
        onDrop={(e) => {
          if (e.target === e.currentTarget) {
            handleDropOnFolder(e, '');
          }
        }}
        onContextMenu={(e) => {
          if (e.target === e.currentTarget) {
            openContextMenu(e, '', 'root');
          }
        }}
        className={`flex-1 min-h-0 overflow-y-auto overflow-x-auto overscroll-contain p-1.5 pb-14 space-y-0.5 transition-colors ${
          dropTargetDir === '' && !dropTargetInvalid && draggingEntry
            ? 'bg-[#00d294]/[0.06] ring-1 ring-inset ring-[#00d294]/40'
            : ''
        } ${fillParent ? '' : maxHeightClass}`}
      >
        {renderInlineCreateInput('', 0)}
        {roots.length === 0 && !inlineDraft ? (
          <div className="py-10 px-4 text-center text-xs text-slate-500 dark:text-slate-400" dir="rtl">
            {emptyLabel}
          </div>
        ) : (
          <div className="min-w-full space-y-0.5">
            {roots.map((node) => renderNode(node, 0))}
          </div>
        )}
      </div>

      {/* Desktop Right-click Context Menu */}
      {contextMenu && enableExplorerActions && (
        <div
          ref={menuRef}
          dir="rtl"
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className="fixed z-[80] w-[224px] rounded-xl border border-white/[0.12] bg-[#16181f] shadow-2xl p-1 text-zinc-200 select-none"
        >
          {renderActionItems(contextMenu.targetPath, contextMenu.targetType, false)}
        </div>
      )}

      {/* Mobile Bottom Action Sheet */}
      {mobileSheet && enableExplorerActions && (
        <div
          className="fixed inset-0 z-[82] flex items-end justify-center lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="منوی مدیریت فایل"
        >
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
            onClick={() => setMobileSheet(null)}
            aria-hidden="true"
          />
          <div
            dir="rtl"
            className="relative z-10 w-full max-h-[82vh] flex flex-col rounded-t-3xl border-t border-white/[0.12] bg-[#14161d] text-zinc-100 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5 border-b border-white/[0.08] shrink-0">
              <div className="min-w-0 flex items-center gap-2">
                {mobileSheet.targetType === 'dir' ? (
                  <Folder className="w-4 h-4 text-amber-400 shrink-0" />
                ) : (
                  <FileCode2 className="w-4 h-4 text-[#00d294] shrink-0" />
                )}
                <span dir="ltr" className="font-mono text-xs font-semibold truncate">
                  {mobileSheet.targetPath || '/ (ریشه پروژه)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileSheet(null)}
                aria-label="بستن منو"
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-0.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              {renderActionItems(mobileSheet.targetPath, mobileSheet.targetType, true)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
