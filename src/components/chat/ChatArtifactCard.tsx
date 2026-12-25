'use client';

import { useState } from 'react';
import {
  Code2,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  FileText,
  Printer,
} from 'lucide-react';
import type { ChatArtifact } from '@/types';
import { downloadChatArtifact } from '@/lib/exportUtils';
import { CopyButton } from '@/components/CopyButton';

interface ChatArtifactCardProps {
  artifact: ChatArtifact;
}

const KIND_LABELS: Record<ChatArtifact['kind'], string> = {
  pdf_html: 'گزارش PDF',
  json: 'فایل JSON',
  markdown: 'فایل Markdown',
  html: 'صفحه HTML',
  csv: 'جدول CSV',
  svg: 'تصویر برداری SVG',
  text: 'فایل متنی',
  code: 'کد آماده',
};

function ArtifactIcon({ kind }: { kind: ChatArtifact['kind'] }) {
  if (kind === 'pdf_html') return <Printer className="w-4 h-4 text-emerald-600 dark:text-[#00d294]" />;
  if (kind === 'json') return <FileJson className="w-4 h-4 text-amber-500" />;
  if (kind === 'csv') return <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-[#00d294]" />;
  if (kind === 'code' || kind === 'html' || kind === 'svg') {
    return <Code2 className="w-4 h-4 text-emerald-600 dark:text-[#00d294]" />;
  }
  return <FileText className="w-4 h-4 text-emerald-600 dark:text-[#00d294]" />;
}

export function ChatArtifactCard({ artifact }: ChatArtifactCardProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const isPdf = artifact.kind === 'pdf_html';
  const sizeLabel =
    artifact.content.length >= 1024
      ? `${(artifact.content.length / 1024).toFixed(1)} KB`
      : `${artifact.content.length} B`;

  return (
    <div className="mt-2.5 rounded-xl border border-emerald-500/30 dark:border-[#00d294]/30 bg-emerald-50/50 dark:bg-[#09090b]/80 overflow-hidden">
      <div className="p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white dark:bg-[#18181b] border border-zinc-200 dark:border-white/[0.08] flex items-center justify-center shrink-0">
            <ArtifactIcon kind={artifact.kind} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-zinc-900 dark:text-[#f4f4f5] truncate">
              {artifact.title || artifact.filename}
            </div>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-zinc-500 dark:text-[#a1a1aa]">
              <span className="shrink-0">{KIND_LABELS[artifact.kind] || 'فایل'}</span>
              <span aria-hidden="true">·</span>
              <span dir="ltr" className="font-mono truncate max-w-[140px] sm:max-w-[180px]">
                {artifact.filename}
              </span>
              <span aria-hidden="true">·</span>
              <span dir="ltr" className="font-mono tabular-nums shrink-0">
                {sizeLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap w-full sm:w-auto sm:shrink-0">
          <button
            type="button"
            onClick={() => setPreviewOpen((v) => !v)}
            className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#18181b] text-[11px] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.06] cursor-pointer whitespace-nowrap"
          >
            {previewOpen ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{previewOpen ? 'بستن' : 'پیش‌نمایش'}</span>
          </button>
          <CopyButton text={artifact.content} label="کپی" className="whitespace-nowrap" />
          <button
            type="button"
            onClick={() => downloadChatArtifact(artifact)}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-[11px] font-semibold text-white dark:text-[#09090b] cursor-pointer whitespace-nowrap"
          >
            {isPdf ? <Printer className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
            <span>{isPdf ? 'دانلود PDF' : 'دانلود فایل'}</span>
          </button>
        </div>
      </div>

      {previewOpen && (
        <div className="border-t border-emerald-500/20 dark:border-white/[0.08] bg-zinc-950 p-3">
          <pre
            dir="ltr"
            className="max-h-60 overflow-auto text-[11px] leading-5 font-mono text-zinc-200 whitespace-pre-wrap"
          >
            {artifact.content.slice(0, 8000)}
            {artifact.content.length > 8000 ? '\n... (برای مشاهده کامل دانلود کنید)' : ''}
          </pre>
        </div>
      )}
    </div>
  );
}
