'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { FileCode2, Search, X } from 'lucide-react';
import type { CommitChangedFile } from '@/types';

interface QuickOpenModalProps {
  open: boolean;
  files: Array<{ path: string; name: string; changeStatus?: CommitChangedFile['status'] }>;
  onSelect: (path: string) => void;
  onClose: () => void;
}

export function QuickOpenModal({ open, files, onSelect, onClose }: QuickOpenModalProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return files.slice(0, 40);
    return files
      .filter((f) => f.path.toLowerCase().includes(q) || f.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const aName = a.name.toLowerCase().startsWith(q) ? 0 : a.name.toLowerCase().includes(q) ? 1 : 2;
        const bName = b.name.toLowerCase().startsWith(q) ? 0 : b.name.toLowerCase().includes(q) ? 1 : 2;
        return aName - bName || a.path.length - b.path.length;
      })
      .slice(0, 40);
  }, [files, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center pt-[10vh] px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-white/[0.12] bg-[#161b22] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-white/[0.08]">
          <Search className="w-4 h-4 text-[#00d294] shrink-0" />
          <input
            ref={inputRef}
            dir="ltr"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => Math.min(i + 1, Math.max(0, matches.length - 1)));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && matches[activeIndex]) {
                e.preventDefault();
                onSelect(matches[activeIndex].path);
                onClose();
              }
            }}
            placeholder="نام فایل یا مسیر را تایپ کنید... (Ctrl+P)"
            className="flex-1 bg-transparent text-sm font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="max-h-[55vh] overflow-y-auto divide-y divide-white/[0.04]" dir="ltr">
          {matches.length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-500">
              فایلی با این نام پیدا نشد.
            </div>
          ) : (
            matches.map((f, idx) => (
              <button
                key={f.path}
                type="button"
                onClick={() => {
                  onSelect(f.path);
                  onClose();
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`w-full px-3 py-2 flex items-center justify-between gap-3 text-left cursor-pointer ${
                  idx === activeIndex ? 'bg-[#00d294]/15 text-white' : 'text-zinc-300 hover:bg-white/[0.04]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <FileCode2 className="w-3.5 h-3.5 text-[#00d294] shrink-0" />
                  <span className="font-mono text-xs font-medium truncate">{f.name}</span>
                  <span className="font-mono text-[10.5px] text-zinc-500 truncate">{f.path}</span>
                </div>
                {f.changeStatus && (
                  <span className="text-[10px] font-mono text-amber-300 uppercase shrink-0">
                    {f.changeStatus[0]}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
