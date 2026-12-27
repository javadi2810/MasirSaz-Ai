'use client';

import { useMemo } from 'react';
import { Check, FileDiff, X } from 'lucide-react';
import { computeLineDiff } from '@/lib/lineDiff';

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

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0d1117] text-zinc-200 border border-white/[0.08] rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#161b22] border-b border-white/[0.08] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <FileDiff className="w-4 h-4 text-[#00d294] shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span dir="ltr" className="font-mono text-xs font-semibold text-zinc-100 truncate">
                {title}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[10.5px] font-mono tabular-nums">
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                  +{diff.added}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300">
                  -{diff.removed}
                </span>
              </span>
            </div>
            {subtitle && (
              <p className="text-[11px] text-zinc-400 truncate mt-0.5">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onApply && (
            <button
              type="button"
              disabled={applying || !diff.hasChanges}
              onClick={onApply}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00d294] hover:opacity-90 disabled:opacity-45 text-[#09090b] text-[11px] font-bold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{applying ? 'در حال اعمال...' : applyLabel}</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن مقایسه تغییرات"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between px-3.5 py-1.5 bg-[#0f141b] border-b border-white/[0.06] text-[10.5px] text-zinc-400 shrink-0">
        <span>{originalLabel}</span>
        <span>{modifiedLabel}</span>
      </div>

      {!diff.hasChanges ? (
        <div className="flex-1 flex items-center justify-center p-6 text-xs text-zinc-400">
          هیچ تفاوتی بین این دو نسخه وجود ندارد.
        </div>
      ) : (
        <div className="flex-1 overflow-auto font-mono text-[12px] leading-5" dir="ltr">
          <table className="w-full border-collapse table-fixed min-w-[560px]">
            <tbody>
              {diff.lines.map((line, idx) => {
                const rowClass =
                  line.kind === 'add'
                    ? 'bg-emerald-500/[0.12] text-emerald-100'
                    : line.kind === 'remove'
                    ? 'bg-rose-500/[0.12] text-rose-100'
                    : 'text-zinc-300';
                const gutterClass =
                  line.kind === 'add'
                    ? 'bg-emerald-500/[0.18] text-emerald-300'
                    : line.kind === 'remove'
                    ? 'bg-rose-500/[0.18] text-rose-300'
                    : 'text-zinc-500';
                const sign = line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' ';

                return (
                  <tr key={idx} className={rowClass}>
                    <td
                      className={`w-10 px-1.5 text-right select-none text-[10.5px] tabular-nums border-r border-white/[0.04] ${gutterClass}`}
                    >
                      {line.oldLine ?? ''}
                    </td>
                    <td
                      className={`w-10 px-1.5 text-right select-none text-[10.5px] tabular-nums border-r border-white/[0.04] ${gutterClass}`}
                    >
                      {line.newLine ?? ''}
                    </td>
                    <td className="w-5 px-1 text-center select-none font-bold opacity-80">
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
