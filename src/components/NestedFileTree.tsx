'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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
  FolderOpen,
  FolderPlus,
  Palette,
  Pencil,
  Scissors,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

import type { CommitFileChangeStatus } from '@/types';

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
  /** Enables VS Code-style file/folder CRUD, copy/cut/paste, rename, delete, and context menu. */
  enableExplorerActions?: boolean;
  clipboard?: ExplorerClipboardItem | null;
  onClipboardChange?: (item: ExplorerClipboardItem | null) => void;
  onCreateFile?: (relPath: string) => Promise<void> | void;
  onCreateFolder?: (relPath: string) => Promise<void> | void;
  onRenameEntry?: (fromPath: string, toPath: string) => Promise<void> | void;
  onRequestDelete?: (path: string, type: 'file' | 'dir') => void;
  onPasteEntry?: (targetDir: string) => Promise<void> | void;
  onDuplicateEntry?: (path: string, type: 'file' | 'dir') => Promise<void> | void;
  onCopyPath?: (path: string) => void;
  onDownloadFile?: (path: string) => void;
  onSendToAI?: (path: string, type: 'file' | 'dir') => void;
  externalInlineCreate?: { mode: 'new-file' | 'new-folder'; parentDir: string; nonce: number } | null;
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
  onRequestDelete,
  onPasteEntry,
  onDuplicateEntry,
  onCopyPath,
  onDownloadFile,
  onSendToAI,
  externalInlineCreate = null,
}: NestedFileTreeProps) {
  const { roots, allFolderPaths } = useMemo(
    () => buildTree(files, emptyDirs),
    [files, emptyDirs]
  );

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [initializedFor, setInitializedFor] = useState<string>('');
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [inlineDraft, setInlineDraft] = useState<InlineDraftState | null>(null);
  const [submittingDraft, setSubmittingDraft] = useState(false);
  const inlineInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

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

  // Close context menu on outside click / Escape
  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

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

  const openContextMenu = (
    e: React.MouseEvent,
    targetPath: string,
    targetType: 'file' | 'dir' | 'root'
  ) => {
    if (!enableExplorerActions) return;
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 196;
    const menuHeight = 290;
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuWidth - 8));
    const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuHeight - 8));
    setContextMenu({ x, y, targetPath, targetType });
  };

  const startRename = (targetPath: string) => {
    setContextMenu(null);
    setInlineDraft({
      mode: 'rename',
      parentDir: getParentDir(targetPath),
      targetPath,
      value: getBaseName(targetPath),
    });
  };

  const startCreate = (mode: 'new-file' | 'new-folder', parentDir: string) => {
    setContextMenu(null);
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

  const handleTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!enableExplorerActions || inlineDraft) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === 'F2' && activeTarget) {
      e.preventDefault();
      startRename(activeTarget.path);
    } else if (e.key === 'Delete' && activeTarget) {
      e.preventDefault();
      onRequestDelete?.(activeTarget.path, activeTarget.type);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && activeTarget) {
      e.preventDefault();
      onClipboardChange?.({ mode: 'copy', path: activeTarget.path, type: activeTarget.type });
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x' && activeTarget) {
      e.preventDefault();
      onClipboardChange?.({ mode: 'cut', path: activeTarget.path, type: activeTarget.type });
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && clipboard) {
      e.preventDefault();
      const targetDir = selectedFolderPath || (selectedPath ? getParentDir(selectedPath) : '');
      void onPasteEntry?.(targetDir);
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
          className="flex-1 min-w-[120px] rounded border border-[#00d294] bg-[#09090b] px-1.5 py-0.5 text-[11px] font-mono text-zinc-100 focus:outline-none"
        />
      </div>
    );
  };

  const renderNode = (node: TreeNode, depth: number): React.ReactNode => {
    const isCut = clipboard?.mode === 'cut' && clipboard.path === node.path;
    const isRenaming =
      inlineDraft?.mode === 'rename' && inlineDraft.targetPath === node.path;

    if (node.kind === 'folder') {
      const isOpen = forceExpandAll || Boolean(expanded[node.path]);
      const isFolderSelected = selectedFolderPath === node.path;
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
                className="flex-1 min-w-[110px] rounded border border-[#00d294] bg-[#09090b] px-1.5 py-0.5 text-[11px] font-mono text-zinc-100 focus:outline-none"
              />
            </div>
          ) : (
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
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
                  ? `${node.path} — کلیک راست برای مدیریت پوشه`
                  : node.path
              }
              className={`w-full min-w-full flex items-center gap-1.5 pr-1.5 py-1.5 rounded-md text-left text-[11px] font-mono transition-colors cursor-pointer group ${
                isCut ? 'opacity-45' : ''
              } ${
                isFolderSelected
                  ? 'bg-[#00d294]/14 text-slate-900 dark:text-zinc-100 ring-1 ring-inset ring-[#00d294]/40'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06]/80'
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
                <span className={`${isFolderSelected ? 'flex' : 'hidden group-hover:flex'} items-center gap-0.5 shrink-0 bg-[#14151b]/95 rounded px-0.5`}>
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
              )}

              {node.changedCount > 0 && (
                <span
                  title={`${node.changedCount} فایل تغییریافته در آخرین کامیت`}
                  className={`inline-flex items-center gap-1 rounded px-1 py-px text-[9px] font-bold bg-amber-500/15 text-emerald-700 dark:text-[#00d294] tabular-nums shrink-0 ${
                    enableExplorerActions ? (isFolderSelected ? 'hidden' : 'group-hover:hidden') : ''
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  {node.changedCount}
                </span>
              )}
              <span className={`ml-auto text-[10px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0 pl-1 ${enableExplorerActions ? (isFolderSelected ? 'hidden' : 'group-hover:hidden') : ''}`}>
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
            className="flex-1 min-w-[110px] rounded border border-[#00d294] bg-[#09090b] px-1.5 py-0.5 text-[11px] font-mono text-zinc-100 focus:outline-none"
          />
        </div>
      );
    }

    return (
      <div
        key={`file:${node.path}`}
        role="button"
        tabIndex={0}
        onClick={() => onSelectFile(node.path)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectFile(node.path);
          }
        }}
        onContextMenu={(e) => openContextMenu(e, node.path, 'file')}
        style={{ paddingLeft: `${depth * 14 + 22}px` }}
        title={enableExplorerActions ? `${node.path} — کلیک راست برای مدیریت فایل` : node.path}
        className={`w-full min-w-full flex items-center gap-1.5 pr-1.5 py-1.5 rounded-md text-left text-[11px] font-mono transition-colors cursor-pointer group ${
          isCut ? 'opacity-45' : ''
        } ${
          isSelected
            ? 'bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] font-semibold shadow-xs'
            : statusRowClass
        }`}
      >
        <FileIcon name={node.name} active={isSelected} />
        <span className="truncate flex-1">{node.name}</span>

        {enableExplorerActions && (
          <span
            className={`${isSelected ? 'flex' : 'hidden group-hover:flex'} items-center gap-0.5 shrink-0 rounded px-0.5 ${
              isSelected ? 'bg-[#09090b]/20 text-[#09090b]' : 'bg-[#14151b]/95 text-zinc-400'
            }`}
          >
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
        )}

        {statusBadge && (
          <span
            title={statusBadge.title}
            className={`inline-flex items-center justify-center rounded px-1 py-px text-[9px] font-bold leading-none shrink-0 ${statusBadge.cls} ${enableExplorerActions ? (isSelected ? 'hidden' : 'group-hover:hidden') : ''}`}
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

  const fillParent = maxHeightClass === 'h-full';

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

      {/* Active clipboard bar for copy/cut/paste */}
      {enableExplorerActions && clipboard && (
        <div
          dir="rtl"
          className="mx-1.5 mt-1.5 px-2 py-1.5 rounded-lg bg-[#00d294]/10 border border-[#00d294]/30 flex items-center justify-between gap-1.5 text-[10.5px] shrink-0"
        >
          <span className="truncate text-zinc-200 flex items-center gap-1 min-w-0">
            {clipboard.mode === 'cut' ? (
              <Scissors className="w-3 h-3 text-amber-400 shrink-0" />
            ) : (
              <Copy className="w-3 h-3 text-[#00d294] shrink-0" />
            )}
            <span className="truncate font-mono" dir="ltr">
              {getBaseName(clipboard.path)}
            </span>
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                const targetDir = selectedFolderPath || (selectedPath ? getParentDir(selectedPath) : '');
                void onPasteEntry?.(targetDir);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#00d294] text-[#09090b] font-bold cursor-pointer"
            >
              <ClipboardPaste className="w-3 h-3" />
              <span>Paste</span>
            </button>
            <button
              type="button"
              onClick={() => onClipboardChange?.(null)}
              title="لغو"
              className="p-0.5 rounded text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      <div
        onContextMenu={(e) => {
          if (e.target === e.currentTarget) {
            openContextMenu(e, '', 'root');
          }
        }}
        className={`flex-1 min-h-0 overflow-y-auto overflow-x-auto overscroll-contain p-1.5 pb-10 space-y-0.5 ${
          fillParent ? '' : maxHeightClass
        }`}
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

      {/* Right-click Context Menu */}
      {contextMenu && enableExplorerActions && (
        <div
          ref={menuRef}
          dir="rtl"
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className="fixed z-[80] w-[196px] rounded-xl border border-white/[0.12] bg-[#16181f] shadow-2xl p-1 text-[11.5px] text-zinc-200 select-none"
        >
          {(contextMenu.targetType === 'dir' || contextMenu.targetType === 'root') && (
            <>
              <button
                type="button"
                onClick={() => startCreate('new-file', contextMenu.targetPath)}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer text-right"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-[#00d294]" />
                <span>فایل جدید</span>
              </button>
              <button
                type="button"
                onClick={() => startCreate('new-folder', contextMenu.targetPath)}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer text-right"
              >
                <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
                <span>پوشه جدید</span>
              </button>
              {clipboard && (
                <button
                  type="button"
                  onClick={() => {
                    const dest = contextMenu.targetPath;
                    setContextMenu(null);
                    void onPasteEntry?.(dest);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#00d294]/15 text-[#00d294] cursor-pointer text-right font-semibold"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>چسباندن اینجا (Paste)</span>
                </button>
              )}
              {contextMenu.targetType === 'dir' && <div className="my-1 border-t border-white/[0.08]" />}
            </>
          )}

          {contextMenu.targetType !== 'root' && (
            <>
              <button
                type="button"
                onClick={() => {
                  const { targetPath, targetType } = contextMenu;
                  setContextMenu(null);
                  onClipboardChange?.({
                    mode: 'copy',
                    path: targetPath,
                    type: targetType === 'dir' ? 'dir' : 'file',
                  });
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer text-right"
              >
                <Copy className="w-3.5 h-3.5 text-zinc-400" />
                <span className="flex-1">کپی</span>
                <kbd className="text-[9.5px] font-mono text-zinc-500">Ctrl+C</kbd>
              </button>
              <button
                type="button"
                onClick={() => {
                  const { targetPath, targetType } = contextMenu;
                  setContextMenu(null);
                  onClipboardChange?.({
                    mode: 'cut',
                    path: targetPath,
                    type: targetType === 'dir' ? 'dir' : 'file',
                  });
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer text-right"
              >
                <Scissors className="w-3.5 h-3.5 text-amber-400" />
                <span className="flex-1">برش / جابه‌جایی</span>
                <kbd className="text-[9.5px] font-mono text-zinc-500">Ctrl+X</kbd>
              </button>
              {contextMenu.targetType === 'file' && clipboard && (
                <button
                  type="button"
                  onClick={() => {
                    const dest = getParentDir(contextMenu.targetPath);
                    setContextMenu(null);
                    void onPasteEntry?.(dest);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#00d294]/15 text-[#00d294] cursor-pointer text-right"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span className="flex-1">چسباندن در همین پوشه</span>
                  <kbd className="text-[9.5px] font-mono opacity-75">Ctrl+V</kbd>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const { targetPath, targetType } = contextMenu;
                  setContextMenu(null);
                  void onDuplicateEntry?.(targetPath, targetType === 'dir' ? 'dir' : 'file');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer text-right"
              >
                <Copy className="w-3.5 h-3.5 text-sky-400" />
                <span>تکثیر (Duplicate)</span>
              </button>
              <div className="my-1 border-t border-white/[0.08]" />
              <button
                type="button"
                onClick={() => startRename(contextMenu.targetPath)}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer text-right"
              >
                <Pencil className="w-3.5 h-3.5 text-zinc-300" />
                <span className="flex-1">تغییر نام</span>
                <kbd className="text-[9.5px] font-mono text-zinc-500">F2</kbd>
              </button>
              <button
                type="button"
                onClick={() => {
                  const p = contextMenu.targetPath;
                  setContextMenu(null);
                  onCopyPath?.(p);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer text-right"
              >
                <Copy className="w-3.5 h-3.5 text-zinc-400" />
                <span>کپی مسیر فایل</span>
              </button>
              {contextMenu.targetType === 'file' && onDownloadFile && (
                <button
                  type="button"
                  onClick={() => {
                    const p = contextMenu.targetPath;
                    setContextMenu(null);
                    onDownloadFile(p);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer text-right"
                >
                  <Download className="w-3.5 h-3.5 text-[#00d294]" />
                  <span>دانلود فایل</span>
                </button>
              )}
              {onSendToAI && (
                <button
                  type="button"
                  onClick={() => {
                    const { targetPath, targetType } = contextMenu;
                    setContextMenu(null);
                    onSendToAI(targetPath, targetType === 'dir' ? 'dir' : 'file');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#00d294]/15 text-[#00d294] cursor-pointer text-right"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>ارسال به دستیار AI</span>
                </button>
              )}
              <div className="my-1 border-t border-white/[0.08]" />
              <button
                type="button"
                onClick={() => {
                  const { targetPath, targetType } = contextMenu;
                  setContextMenu(null);
                  onRequestDelete?.(targetPath, targetType === 'dir' ? 'dir' : 'file');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-rose-500/20 text-rose-300 cursor-pointer text-right"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="flex-1">حذف</span>
                <kbd className="text-[9.5px] font-mono text-rose-400/80">Del</kbd>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
