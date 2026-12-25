'use client';

import { useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileDiff,
  Loader2,
  X,
} from 'lucide-react';
import { computeLineDiff, type DiffLine } from '@/lib/lineDiff';

interface DiffViewerProps {
  title: string;
  subtitle?: string;
  originalLabel?: string;
  modifiedLabel?: string;
  original: string;
  modified: string;
  onApply?: () => void;
  applyLabel?: string;
  applying?: boolean;
  onClose?: () => void;
}

type DisplayRow =
  | { kind: 'line'; line: DiffLine; index: number }
  | { kind: 'fold'; hiddenCount: number; key: string };

const CONTEXT_RADIUS = 3;

function buildFoldedRows(lines: DiffLine[]): DisplayRow[] {
  const keep = new Uint8Array(lines.length);
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].kind !== 'same') {
      const start = Math.max(0, i - CONTEXT_RADIUS);
      const end = Math.min(lines.length - 1, i + CONTEXT_RADIUS);
      for (let j = start; j <= end; j += 1) keep[j] = 1;
    }
  }

  const rows: DisplayRow[] = [];
  let hidden = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (keep[i]) {
      if (hidden > 0) {
        rows.push({ kind: 'fold', hiddenCount: hidden, key: `fold_${i}` });
        hidden = 0;
      }
      rows.push({ kind: 'line', line: lines[i], index: i });
    } else {
      hidden += 1;
    }
  }
  if (hidden > 0) {
    rows.push({ kind: 'fold', hiddenCount: hidden, key: `fold_end_${lines.length}` });
  }
  return rows;
}

export function DiffViewer({
  title,
  subtitle,
  originalLabel = 'نسخه قبلی (HEAD)',
  modifiedLabel = 'نسخه جدید',
  original,
  modified,
  onApply,
  applyLabel = 'اعمال تغییر',
  applying = false,
  onClose,
}: DiffViewerProps) {
  const diff = useMemo(() => computeLineDiff(original, modified), [original, modified]);
  const [compactMode, setCompactMode] = useState(true);
  const [copied, setCopied] = useState(false);
  const [hunkCursor, setHunkCursor] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const changeStarts = useMemo(() => {
    const starts: number[] = [];
    for (let i = 0; i < diff.lines.length; i += 1) {
      if (diff.lines[i].kind !== 'same' && (i === 0 || diff.lines[i - 1].kind === 'same')) {
        starts.push(i);
      }
    }
    return starts;
  }, [diff.lines]);

  const rows = useMemo<DisplayRow[]>(() => {
    if (!diff.hasChanges) return [];
    if (compactMode && diff.lines.length > 48) {
      return buildFoldedRows(diff.lines);
    }
    return diff.lines.map((line, index) => ({ kind: 'line', line, index }));
  }, [diff, compactMode]);

  const canFold = diff.hasChanges && diff.lines.length > 48;

  const jumpToHunk = (direction: 1 | -1) => {
    if (changeStarts.length === 0) return;
    const nextIdx = (hunkCursor + direction + changeStarts.length) % changeStarts.length;
    setHunkCursor(nextIdx);
    const targetLineIdx = changeStarts[nextIdx];
    const rowEl = scrollContainerRef.current?.querySelector<HTMLElement>(
      `[data-diff-line="${targetLineIdx}"]`
    );
    rowEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleCopyModified = async () => {
    try {
      await navigator.clipboard.writeText(modified);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.warn('[DiffViewer] clipboard copy failed:', err);
    }
  };

  return (
    <div className="animate-diff-in flex flex-col h-full min-h-0 bg-[#0a0b0e] text-zinc-200 border border-white/[0.07] rounded-xl overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#101217] border-b border-white/[0.07] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <FileDiff className="w-4 h-4 text-[#00d294] shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span dir="ltr" className="font-mono text-xs font-semibold text-zinc-100 truncate">
                {title}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums">
                <span className="text-emerald-400">+{diff.added}</span>
                <span className="text-zinc-600" aria-hidden="true">·</span>
                <span className="text-rose-400">-{diff.removed}</span>
              </span>
            </div>
            {subtitle && (
              <p className="text-[11px] text-zinc-400 truncate mt-0.5">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {changeStarts.length > 1 && (
            <div className="inline-flex items-center rounded-lg border border-white/[0.08] bg-white/[0.03] overflow-hidden">
              <button
                type="button"
                onClick={() => jumpToHunk(-1)}
                title="تغییر قبلی"
                aria-label="پرش به تغییر قبلی"
                className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <span className="px-1.5 text-[10.5px] font-mono tabular-nums text-zinc-400 select-none">
                {hunkCursor + 1}/{changeStarts.length}
              </span>
              <button
                type="button"
                onClick={() => jumpToHunk(1)}
                title="تغییر بعدی"
                aria-label="پرش به تغییر بعدی"
                className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {canFold && (
            <button
              type="button"
              onClick={() => setCompactMode((v) => !v)}
              className="px-2.5 py-1.5 rounded-lg border border-white/[0.08] hover:border-white/[0.16] text-[10.5px] font-medium text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              {compactMode ? 'نمایش کامل' : 'فقط تغییرات'}
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopyModified()}
            title="کپی نسخه جدید"
            aria-label="کپی نسخه جدید"
            className="p-1.5 rounded-lg border border-white/[0.08] hover:border-white/[0.16] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#00d294]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>

          {onApply && (
            <button
              type="button"
              disabled={applying || !diff.hasChanges}
              onClick={onApply}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00d294] hover:opacity-90 disabled:opacity-45 text-[#09090b] text-[11px] font-semibold transition-opacity cursor-pointer whitespace-nowrap"
            >
              {applying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>{applying ? 'در حال اعمال...' : applyLabel}</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن مقایسه تغییرات"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Sub-header labels */}
      <div className="flex items-center justify-between px-3.5 py-1.5 bg-[#0c0e13] border-b border-white/[0.05] text-[10.5px] text-zinc-500 shrink-0">
        <span>{originalLabel}</span>
        <span>{modifiedLabel}</span>
      </div>

      {/* Diff Table */}
      {!diff.hasChanges ? (
        <div className="flex-1 flex items-center justify-center p-6 text-xs text-zinc-500">
          هیچ تفاوتی بین این دو نسخه وجود ندارد.
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-auto font-mono text-[12px] leading-[1.6]"
          dir="ltr"
        >
          <table className="w-full border-collapse table-fixed min-w-[560px]">
            <tbody>
              {rows.map((row) => {
                if (row.kind === 'fold') {
                  return (
                    <tr key={row.key} className="bg-[#0e1016] border-y border-white/[0.04]">
                      <td
                        colSpan={4}
                        className="px-3 py-1 text-[10.5px] text-zinc-500 select-none text-center"
                      >
                        <button
                          type="button"
                          onClick={() => setCompactMode(false)}
                          className="hover:text-zinc-300 transition-colors cursor-pointer tabular-nums"
                        >
                          ⋯ {row.hiddenCount} خط بدون تغییر (کلیک برای نمایش کامل)
                        </button>
                      </td>
                    </tr>
                  );
                }

                const { line, index } = row;
                const rowClass =
                  line.kind === 'add'
                    ? 'bg-emerald-500/[0.11] text-emerald-100'
                    : line.kind === 'remove'
                    ? 'bg-rose-500/[0.11] text-rose-100'
                    : 'text-zinc-300/90 hover:bg-white/[0.02]';
                const gutterClass =
                  line.kind === 'add'
                    ? 'bg-emerald-500/[0.16] text-emerald-300'
                    : line.kind === 'remove'
                    ? 'bg-rose-500/[0.16] text-rose-300'
                    : 'text-zinc-600';
                const railClass =
                  line.kind === 'add'
                    ? 'shadow-[inset_2px_0_0_#00d294]'
                    : line.kind === 'remove'
                    ? 'shadow-[inset_2px_0_0_#f43f5e]'
                    : '';
                const sign = line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' ';

                return (
                  <tr key={index} data-diff-line={index} className={`transition-colors ${rowClass}`}>
                    <td
                      className={`w-10 px-1.5 text-right select-none text-[10.5px] tabular-nums border-r border-white/[0.04] ${gutterClass} ${railClass}`}
                    >
                      {line.oldLine ?? ''}
                    </td>
                    <td
                      className={`w-10 px-1.5 text-right select-none text-[10.5px] tabular-nums border-r border-white/[0.04] ${gutterClass}`}
                    >
                      {line.newLine ?? ''}
                    </td>
                    <td className="w-5 px-1 text-center select-none font-semibold opacity-75">
                      {sign}
                    </td>
                    <td className="px-2 whitespace-pre overflow-hidden">{line.text || ' '}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
