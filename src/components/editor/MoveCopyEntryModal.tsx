'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Folder,
  FolderInput,
  FolderPlus,
  Loader2,
  Search,
  X,
} from 'lucide-react';

interface MoveCopyEntryModalProps {
  open: boolean;
  entryPath: string;
  entryType: 'file' | 'dir';
  initialMode: 'move' | 'copy';
  allFolders: string[];
  busy?: boolean;
  onConfirm: (fromPath: string, targetDir: string, mode: 'move' | 'copy') => Promise<void> | void;
  onClose: () => void;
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

function normalizeDir(input: string): string {
  return input
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter((s) => s && s !== '.')
    .join('/');
}

export function MoveCopyEntryModal({
  open,
  entryPath,
  entryType,
  initialMode,
  allFolders,
  busy = false,
  onConfirm,
  onClose,
}: MoveCopyEntryModalProps) {
  const [mode, setMode] = useState<'move' | 'copy'>(initialMode);
  const [search, setSearch] = useState('');
  const [customDir, setCustomDir] = useState('');
  const [selectedDir, setSelectedDir] = useState<string>('');
  const [useCustomDir, setUseCustomDir] = useState(false);

  const sourceParent = useMemo(() => getParentDir(entryPath), [entryPath]);
  const baseName = useMemo(() => getBaseName(entryPath), [entryPath]);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setSearch('');
    setCustomDir('');
    setUseCustomDir(false);
    setSelectedDir(sourceParent);
  }, [open, entryPath, initialMode, sourceParent]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  const sortedFolders = useMemo(() => {
    const unique = new Set<string>(['']);
    for (const f of allFolders) {
      const clean = normalizeDir(f);
      if (clean) unique.add(clean);
    }
    const q = search.trim().toLowerCase();
    return [...unique]
      .filter((dir) => {
        if (!q) return true;
        if (dir === '') return 'root ریشه'.includes(q);
        return dir.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        if (a === '') return -1;
        if (b === '') return 1;
        return a.localeCompare(b, undefined, { sensitivity: 'base' });
      });
  }, [allFolders, search]);

  if (!open) return null;

  const isInvalidTarget = (dir: string): string | null => {
    if (dir.split('/').some((seg) => seg === '..' || seg.toLowerCase() === '.git' || seg === '.masirsaz-meta.json')) {
      return 'این مسیر مقصد مجاز نیست.';
    }
    if (entryType === 'dir' && (dir === entryPath || dir.startsWith(`${entryPath}/`))) {
      return 'نمی‌توان یک پوشه را به داخل خودش منتقل یا کپی کرد.';
    }
    if (mode === 'move' && dir === sourceParent) {
      return 'مورد هم‌اکنون در همین پوشه قرار دارد.';
    }
    return null;
  };

  const effectiveTargetDir = useCustomDir ? normalizeDir(customDir) : selectedDir;
  const validationError = isInvalidTarget(effectiveTargetDir);
  const previewPath = effectiveTargetDir ? `${effectiveTargetDir}/${baseName}` : baseName;

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || validationError) return;
    await onConfirm(entryPath, effectiveTargetDir, mode);
  };

  return (
    <div
      className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'move' ? 'انتقال فایل یا پوشه' : 'کپی فایل یا پوشه'}
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
        onClick={() => !busy && onClose()}
        aria-hidden="true"
      />

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="relative z-10 w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-white/[0.12] bg-[#12141a] text-zinc-100 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#00d294]/12 border border-[#00d294]/30 flex items-center justify-center shrink-0">
              {mode === 'move' ? (
                <FolderInput className="w-4 h-4 text-[#00d294]" />
              ) : (
                <Copy className="w-4 h-4 text-[#00d294]" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-zinc-100">
                {mode === 'move' ? 'انتقال به پوشه دیگر' : 'کپی به پوشه دیگر'}
              </h3>
              <p
                dir="ltr"
                className="text-[11px] font-mono text-zinc-400 truncate mt-0.5 text-right"
              >
                {entryPath}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="بستن"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode toggle */}
        <div className="px-4 sm:px-5 pt-3 shrink-0">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#09090b] border border-white/[0.08] text-xs">
            <button
              type="button"
              onClick={() => setMode('move')}
              className={`inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                mode === 'move'
                  ? 'bg-[#00d294] text-[#09090b]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <FolderInput className="w-3.5 h-3.5" />
              <span>انتقال (Move)</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('copy')}
              className={`inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                mode === 'copy'
                  ? 'bg-[#00d294] text-[#09090b]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Copy className="w-3.5 h-3.5" />
              <span>کپی (Copy)</span>
            </button>
          </div>
        </div>

        {/* Search & custom folder path */}
        <div className="px-4 sm:px-5 pt-3 space-y-2 shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setUseCustomDir(false);
              }}
              placeholder="جست‌وجوی پوشه مقصد..."
              className="w-full rounded-xl border border-white/[0.1] bg-[#09090b] pr-9 pl-3 py-2.5 text-sm sm:text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#00d294]"
            />
          </div>
        </div>

        {/* Folder list */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-2.5 space-y-1">
          {sortedFolders.map((dir) => {
            const disabledReason =
              entryType === 'dir' && (dir === entryPath || dir.startsWith(`${entryPath}/`))
                ? 'زیرپوشه خودش'
                : mode === 'move' && dir === sourceParent
                ? 'پوشه فعلی'
                : null;
            const isSelected = !useCustomDir && selectedDir === dir;
            const label = dir === '' ? '/  (ریشه پروژه)' : dir;

            return (
              <button
                key={dir || '__root__'}
                type="button"
                disabled={Boolean(disabledReason)}
                onClick={() => {
                  setUseCustomDir(false);
                  setSelectedDir(dir);
                }}
                dir="ltr"
                className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left font-mono text-xs transition-colors ${
                  disabledReason
                    ? 'opacity-40 cursor-not-allowed text-zinc-500'
                    : isSelected
                    ? 'bg-[#00d294]/16 text-[#00d294] ring-1 ring-inset ring-[#00d294]/50 cursor-pointer'
                    : 'text-zinc-200 hover:bg-white/[0.06] cursor-pointer'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Folder className="w-4 h-4 shrink-0 text-amber-400/90" />
                  <span className="truncate">{label}</span>
                </span>
                {disabledReason ? (
                  <span className="font-sans text-[10px] text-zinc-400 shrink-0" dir="rtl">
                    {disabledReason}
                  </span>
                ) : isSelected ? (
                  <Check className="w-4 h-4 shrink-0 text-[#00d294]" />
                ) : null}
              </button>
            );
          })}

          {sortedFolders.length === 0 && (
            <div className="py-5 text-center text-xs text-zinc-500">
              پوشه‌ای با این نام پیدا نشد. می‌توانید مسیر جدید را پایین تایپ کنید.
            </div>
          )}
        </div>

        {/* Custom destination path input */}
        <div className="px-4 sm:px-5 py-3 border-t border-white/[0.08] bg-[#0e1015] space-y-2.5 shrink-0">
          <label className="block space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
              <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
              <span>یا مسیر پوشه جدید تایپ کنید (در صورت نبودن ساخته می‌شود):</span>
            </span>
            <input
              dir="ltr"
              value={customDir}
              onChange={(e) => {
                setCustomDir(e.target.value);
                setUseCustomDir(e.target.value.trim().length > 0);
              }}
              placeholder="e.g. src/components/shared"
              className="w-full rounded-xl border border-white/[0.1] bg-[#09090b] px-3 py-2 font-mono text-sm sm:text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#00d294]"
            />
          </label>

          <div className="rounded-lg bg-[#09090b] border border-white/[0.08] px-3 py-2 text-[11px] flex items-center justify-between gap-2">
            <span className="text-zinc-400 shrink-0">مسیر نهایی:</span>
            <code
              dir="ltr"
              className={`font-mono truncate ${
                validationError ? 'text-rose-400' : 'text-[#00d294]'
              }`}
            >
              {previewPath}
            </code>
          </div>

          {validationError && (
            <p className="text-[11px] text-rose-400">{validationError}</p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1 pb-[env(safe-area-inset-bottom)]">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-white/[0.1] hover:bg-white/[0.06] text-xs font-medium text-zinc-300 cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={busy || Boolean(validationError)}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-[#00d294] hover:opacity-90 disabled:opacity-40 text-[#09090b] text-xs font-bold cursor-pointer"
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>در حال انجام...</span>
                </>
              ) : mode === 'move' ? (
                <>
                  <FolderInput className="w-4 h-4" />
                  <span>انتقال به اینجا</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>کپی در اینجا</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
