'use client';

import { useState, type ReactNode } from 'react';
import {
  Download,
  ExternalLink,
  FileArchive,
  FileImage,
  FileText,
  Music2,
  Video,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import type { EditorFileKind } from '@/lib/api';

function formatBytes(size?: number): string {
  if (!size || size <= 0) return '0 B';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

function isSafeLinkUrl(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('#');
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[([^\]]+)\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let key = 0;
  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      parts.push(text.slice(lastIndex, idx));
    }
    const token = match[0];
    if (token.startsWith('`')) {
      parts.push(
        <code
          key={key++}
          dir="ltr"
          className="px-1.5 py-0.5 rounded bg-white/[0.08] font-mono text-[12px] text-[#00d294]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**')) {
      parts.push(
        <strong key={key++} className="font-bold text-zinc-100">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (match[2] && match[3]) {
      if (isSafeLinkUrl(match[3])) {
        parts.push(
          <a
            key={key++}
            href={match[3]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#00d294] underline underline-offset-2 hover:opacity-80"
          >
            {match[2]}
          </a>
        );
      } else {
        parts.push(match[2]);
      }
    }
    lastIndex = idx + token.length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function SafeMarkdownPreview({ content }: { content: string }) {
  const lines = content.replace(/\r/g, '').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre
          key={key++}
          dir="ltr"
          className="rounded-lg border border-white/[0.08] bg-[#09090b] p-3 overflow-x-auto text-[12px] font-mono text-zinc-200 leading-5"
        >
          {lang && <div className="text-[10px] text-zinc-500 mb-1.5 uppercase">{lang}</div>}
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const cls =
        level === 1
          ? 'text-xl font-bold text-white border-b border-white/[0.08] pb-2'
          : level === 2
          ? 'text-lg font-bold text-zinc-100 pt-2'
          : level === 3
          ? 'text-base font-semibold text-zinc-100 pt-1'
          : 'text-sm font-semibold text-zinc-200';
      blocks.push(
        <div key={key++} className={cls}>
          {renderInlineMarkdown(heading[2])}
        </div>
      );
      i += 1;
      continue;
    }

    if (line.trim().startsWith('>')) {
      blocks.push(
        <blockquote
          key={key++}
          className="border-r-2 border-[#00d294] pr-3 text-zinc-300 text-sm italic bg-white/[0.02] py-1"
        >
          {renderInlineMarkdown(line.trim().slice(1).trim())}
        </blockquote>
      );
      i += 1;
      continue;
    }

    if (/^[-*]\s+/.test(line.trim())) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={key++} className="list-disc pr-5 space-y-1 text-sm text-zinc-300 leading-6">
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineMarkdown(it)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (line.trim() === '') {
      i += 1;
      continue;
    }

    blocks.push(
      <p key={key++} className="text-sm text-zinc-300 leading-7">
        {renderInlineMarkdown(line)}
      </p>
    );
    i += 1;
  }

  return (
    <div className="h-full overflow-y-auto bg-[#0d1117] p-6 space-y-3">
      {blocks.length > 0 ? blocks : <p className="text-xs text-zinc-500">فایل خالی است.</p>}
    </div>
  );
}

interface UniversalFileViewerProps {
  path: string;
  kind: EditorFileKind;
  mimeType?: string;
  size?: number;
  rawUrl?: string;
  downloadUrl?: string;
  hexPreview?: string;
  htmlContent?: string;
}

export function UniversalFileViewer({
  path,
  kind,
  mimeType,
  size,
  rawUrl,
  downloadUrl,
  hexPreview,
  htmlContent,
}: UniversalFileViewerProps) {
  const [zoom, setZoom] = useState(1);
  const [dimensions, setDimensions] = useState<{ w: number; h: number } | null>(null);
  const fileName = path.split('/').pop() || path;

  if (kind === 'image' || kind === 'svg') {
    return (
      <div className="h-full flex flex-col bg-[#0d1117] overflow-hidden">
        <div className="px-3 py-2 bg-[#161b22] border-b border-white/[0.08] flex items-center justify-between gap-2 text-[11px] text-zinc-300 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileImage className="w-3.5 h-3.5 text-[#00d294] shrink-0" />
            <span className="truncate font-mono" dir="ltr">{fileName}</span>
            {dimensions && (
              <span className="text-zinc-500 font-mono shrink-0" dir="ltr">
                {dimensions.w}×{dimensions.h}
              </span>
            )}
            <span className="text-zinc-500 shrink-0" dir="ltr">{formatBytes(size)}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}
              title="کوچک‌نمایی"
              className="p-1 rounded hover:bg-white/[0.08] cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="w-11 text-center font-mono text-[10.5px] tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}
              title="بزرگ‌نمایی"
              className="p-1 rounded hover:bg-white/[0.08] cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              title="بازنشانی زوم"
              className="p-1 rounded hover:bg-white/[0.08] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            {downloadUrl && (
              <a
                href={downloadUrl}
                download
                title="دانلود فایل"
                className="p-1 rounded hover:bg-white/[0.08] text-[#00d294]"
              >
                <Download className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
        <div
          className="flex-1 overflow-auto flex items-center justify-center p-6"
          style={{
            backgroundImage:
              'linear-gradient(45deg, #161b22 25%, transparent 25%), linear-gradient(-45deg, #161b22 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #161b22 75%), linear-gradient(-45deg, transparent 75%, #161b22 75%)',
            backgroundSize: '20px 20px',
            backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
          }}
        >
          {rawUrl && (
            <img
              src={rawUrl}
              alt={fileName}
              onLoad={(e) =>
                setDimensions({
                  w: e.currentTarget.naturalWidth,
                  h: e.currentTarget.naturalHeight,
                })
              }
              style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
              className="max-w-full max-h-full object-contain transition-transform shadow-2xl rounded"
            />
          )}
        </div>
      </div>
    );
  }

  if (kind === 'pdf' && rawUrl) {
    return (
      <div className="h-full flex flex-col bg-[#0d1117]">
        <div className="px-3 py-2 bg-[#161b22] border-b border-white/[0.08] flex items-center justify-between text-[11px] text-zinc-300 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-3.5 h-3.5 text-[#00d294] shrink-0" />
            <span className="truncate font-mono" dir="ltr">{fileName}</span>
            <span className="text-zinc-500" dir="ltr">{formatBytes(size)}</span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={rawUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/[0.1] hover:border-[#00d294]/50 text-[10.5px]"
            >
              <ExternalLink className="w-3 h-3" />
              <span>باز کردن</span>
            </a>
            {downloadUrl && (
              <a
                href={downloadUrl}
                download
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#00d294] text-[#09090b] font-bold text-[10.5px]"
              >
                <Download className="w-3 h-3" />
                <span>دانلود</span>
              </a>
            )}
          </div>
        </div>
        <iframe
          title={fileName}
          src={rawUrl}
          sandbox="allow-scripts"
          className="flex-1 w-full bg-zinc-900 border-0"
        />
      </div>
    );
  }

  if (kind === 'audio' && rawUrl) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-[#0d1117] p-6 gap-4 text-center">
        <div className="w-16 h-16 rounded-2xl bg-[#00d294]/10 border border-[#00d294]/30 flex items-center justify-center">
          <Music2 className="w-8 h-8 text-[#00d294]" />
        </div>
        <div className="space-y-1">
          <p className="font-mono text-sm text-zinc-100" dir="ltr">{fileName}</p>
          <p className="text-[11px] text-zinc-400" dir="ltr">{mimeType} · {formatBytes(size)}</p>
        </div>
        <audio controls src={rawUrl} className="w-full max-w-md" />
        {downloadUrl && (
          <a
            href={downloadUrl}
            download
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] hover:border-[#00d294]/50 text-xs text-zinc-200"
          >
            <Download className="w-3.5 h-3.5 text-[#00d294]" />
            <span>دانلود فایل صوتی</span>
          </a>
        )}
      </div>
    );
  }

  if (kind === 'video' && rawUrl) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-[#0d1117] p-6 gap-4">
        <div className="flex items-center gap-2 text-xs text-zinc-300" dir="ltr">
          <Video className="w-4 h-4 text-[#00d294]" />
          <span className="font-mono">{fileName}</span>
          <span className="text-zinc-500">({formatBytes(size)})</span>
        </div>
        <video controls src={rawUrl} className="max-w-full max-h-[70vh] rounded-xl border border-white/[0.1] bg-black" />
        {downloadUrl && (
          <a
            href={downloadUrl}
            download
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] hover:border-[#00d294]/50 text-xs text-zinc-200"
          >
            <Download className="w-3.5 h-3.5 text-[#00d294]" />
            <span>دانلود ویدیو</span>
          </a>
        )}
      </div>
    );
  }

  if (typeof htmlContent === 'string') {
    return (
      <iframe
        title={`پیش‌نمایش ${fileName}`}
        srcDoc={htmlContent}
        sandbox="allow-scripts allow-forms allow-modals"
        className="w-full h-full bg-white border-0"
      />
    );
  }

  // Fallback binary / font / archive / hex preview (just like VS Code Hex Editor!)
  return (
    <div className="h-full flex flex-col bg-[#0d1117] overflow-hidden">
      <div className="px-4 py-3 bg-[#161b22] border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <FileArchive className="w-4 h-4 text-[#00d294] shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-mono text-zinc-100 truncate" dir="ltr">{path}</p>
            <p className="text-[10.5px] text-zinc-400" dir="ltr">
              Binary file · {mimeType || 'application/octet-stream'} · {formatBytes(size)}
            </p>
          </div>
        </div>
        {downloadUrl && (
          <a
            href={downloadUrl}
            download
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00d294] text-[#09090b] text-xs font-bold shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>دانلود</span>
          </a>
        )}
      </div>
      <div className="flex-1 overflow-auto p-4 space-y-2" dir="ltr">
        <div className="text-[10.5px] font-mono text-zinc-500">
          Hex Inspector (first 2 KB read-only preview)
        </div>
        <pre className="rounded-lg border border-white/[0.08] bg-[#09090b] p-3 text-[11.5px] font-mono text-zinc-300 leading-5 overflow-x-auto whitespace-pre">
          {hexPreview || 'No binary preview bytes available.'}
        </pre>
      </div>
    </div>
  );
}
