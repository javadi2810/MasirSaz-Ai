'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, ImagePlus, Loader2, FolderOpen, Sparkles, X } from 'lucide-react';
import type { AISettings } from '@/types';
import { generateImageApi } from '@/lib/api';

type Ratio = '16:9' | '1:1' | '4:3' | '3:4' | '9:16' | '3:2' | '2:3';

const RATIOS: Array<{ id: Ratio; label: string }> = [
  { id: '16:9', label: '16:9 (بنر/Hero)' },
  { id: '4:3', label: '4:3 (کارت/سایت)' },
  { id: '1:1', label: '1:1 (مربع/محصول)' },
  { id: '3:2', label: '3:2 (افقی)' },
  { id: '3:4', label: '3:4 (عمودی)' },
  { id: '9:16', label: '9:16 (موبایل/استوری)' },
];

interface GeneratedResultItem {
  dataUrl: string;
  path: string;
  rawUrl: string;
}

interface ImageGeneratorModalProps {
  open: boolean;
  repoId: string;
  settings: AISettings;
  defaultFolder?: string;
  onClose: () => void;
  onSaved: (savedPath: string, rawUrl: string) => void;
}

function buildIndexedSavePath(basePath: string, index: number, total: number): string {
  const clean = basePath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (total <= 1) return clean;
  const lastSlash = clean.lastIndexOf('/');
  const dir = lastSlash >= 0 ? clean.slice(0, lastSlash + 1) : '';
  const fileName = lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean;
  const dotIdx = fileName.lastIndexOf('.');
  const stem = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  const ext = dotIdx > 0 ? fileName.slice(dotIdx) : '.png';
  return `${dir}${stem}-${index + 1}${ext}`;
}

export function ImageGeneratorModal({
  open,
  repoId,
  settings,
  defaultFolder = 'images',
  onClose,
  onSaved,
}: ImageGeneratorModalProps) {
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<Ratio>('16:9');
  const [count, setCount] = useState<number>(1);
  const [savePath, setSavePath] = useState(
    `${defaultFolder.replace(/^\/+|\/+$/g, '') || 'images'}/hero.png`
  );
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const [results, setResults] = useState<GeneratedResultItem[]>([]);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const cleanFolder = defaultFolder.replace(/^\/+|\/+$/g, '') || 'images';
    setSavePath((prev) => {
      const cleanedPrev = prev.trim().replace(/\\/g, '/').replace(/^\/+/, '');
      const lastSlash = cleanedPrev.lastIndexOf('/');
      const fileName = lastSlash >= 0 ? cleanedPrev.slice(lastSlash + 1) : cleanedPrev || 'hero.png';
      return `${cleanFolder}/${fileName || 'hero.png'}`;
    });
    setError('');
  }, [open, defaultFolder]);

  if (!open) return null;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPrompt = prompt.trim();
    const cleanPath = savePath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
    const safeTotal = Math.min(10, Math.max(1, Math.floor(Number(count) || 1)));
    if (!cleanPrompt || !cleanPath || generating) return;

    setGenerating(true);
    setError('');
    setProgress({ done: 0, total: safeTotal });
    const batchErrors: string[] = [];

    try {
      for (let i = 0; i < safeTotal; i += 1) {
        const targetPath = buildIndexedSavePath(cleanPath, i, safeTotal);
        try {
          const res = await generateImageApi({
            settings,
            prompt: cleanPrompt,
            aspectRatio,
            repoId,
            savePath: targetPath,
          });
          const finalPath = res.savedFile?.path || targetPath;
          const finalRawUrl = res.savedFile?.rawUrl || res.dataUrl;
          const item: GeneratedResultItem = {
            dataUrl: res.dataUrl,
            path: finalPath,
            rawUrl: finalRawUrl,
          };
          setResults((prev) => [item, ...prev]);
          onSaved(finalPath, finalRawUrl);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'خطا در تولید تصویر.';
          batchErrors.push(`${targetPath}: ${msg}`);
          // Stop batch only when error indicates exhausted key/billing/auth so we don't spam failed calls.
          if (
            msg.includes('Billing') ||
            msg.includes('نامعتبر') ||
            msg.includes('اعتبار') ||
            msg.includes('وارد نشده') ||
            msg.includes('هیچ کلید API دارای قابلیت') ||
            msg.includes('با هیچ‌کدام از کلیدهای فعال')
          ) {
            break;
          }
        } finally {
          setProgress({ done: i + 1, total: safeTotal });
        }
      }
      if (batchErrors.length > 0) {
        setError(batchErrors.join('\n'));
      }
    } finally {
      setGenerating(false);
      setProgress(null);
    }
  };

  const handleCopyImgTag = async (item: GeneratedResultItem) => {
    const safeAlt = prompt.trim().replace(/"/g, '&quot;').slice(0, 80) || item.path;
    const tag = `<img src="${item.path}" alt="${safeAlt}" class="w-full rounded-xl object-cover" />`;
    try {
      await navigator.clipboard.writeText(tag);
      setCopiedPath(item.path);
      window.setTimeout(() => setCopiedPath(null), 1600);
    } catch {
      setError('کپی در کلیپ‌بورد انجام نشد.');
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-5">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
        onClick={() => !generating && onClose()}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-xl max-h-[90vh] flex flex-col rounded-2xl border border-white/[0.12] bg-[#12141a] text-zinc-100 shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2 bg-[#0e1015] shrink-0">
          <div className="flex items-center gap-2">
            <ImagePlus className="w-4 h-4 text-[#00d294]" />
            <h3 className="text-sm font-bold">تولید تصویر با AI و ذخیره مستقیم در پروژه</h3>
          </div>
          <button
            type="button"
            disabled={generating}
            onClick={onClose}
            aria-label="بستن"
            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleGenerate(e)} className="p-4 space-y-3.5 overflow-y-auto">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-200 block">
              توضیح تصویر (فارسی یا انگلیسی — انگلیسی دقیق‌تر است)
            </label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              placeholder="مثال: Minimal modern architectural coffee shop interior, warm sunlight, editorial photography, soft shadows"
              className="w-full rounded-xl border border-white/[0.12] bg-[#09090b] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#00d294] resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5 sm:col-span-1">
              <label className="text-xs font-semibold text-zinc-200 block">مسیر ذخیره</label>
              <input
                dir="ltr"
                value={savePath}
                onChange={(e) => setSavePath(e.target.value)}
                placeholder="images/hero.png"
                className="w-full rounded-xl border border-white/[0.12] bg-[#09090b] px-3 py-2 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#00d294]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-200 block">نسبت تصویر</label>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as Ratio)}
                className="w-full rounded-xl border border-white/[0.12] bg-[#09090b] px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-[#00d294]"
              >
                {RATIOS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-200 block">تعداد تصویر</label>
              <input
                type="number"
                min={1}
                max={10}
                value={count}
                onChange={(e) => setCount(Math.min(10, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
                className="w-full rounded-xl border border-white/[0.12] bg-[#09090b] px-3 py-2 text-xs font-mono text-zinc-100 focus:outline-none focus:border-[#00d294]"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 px-3 py-2 text-[11.5px] text-rose-200 leading-5 whitespace-pre-wrap">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            {results.length > 0 ? (
              <button
                type="button"
                disabled={generating}
                onClick={() => setResults([])}
                className="text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                پاک کردن پیش‌نمایش‌ها ({results.length})
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={generating}
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl border border-white/[0.1] hover:bg-white/[0.06] text-xs text-zinc-300 cursor-pointer"
              >
                بستن
              </button>
              <button
                type="submit"
                disabled={generating || !prompt.trim() || !savePath.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-[#09090b] text-xs font-bold cursor-pointer"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>
                      در حال تولید
                      {progress && progress.total > 1
                        ? ` (${progress.done}/${progress.total})`
                        : ''}
                      ...
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {count > 1
                        ? `تولید ${count} تصویر و ذخیره`
                        : 'تولید و ذخیره در فایل‌ها'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          {results.length > 0 && (
            <div className="pt-3 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 gap-3">
              {results.map((item, idx) => (
                <div
                  key={`${item.path}_${idx}`}
                  className="rounded-xl border border-white/[0.1] bg-[#09090b] overflow-hidden"
                >
                  <div className="h-36 flex items-center justify-center bg-[#060608]">
                    <img
                      src={item.dataUrl}
                      alt={item.path}
                      className="max-h-36 w-full object-cover"
                    />
                  </div>
                  <div className="p-2 flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="inline-flex items-center gap-1 text-[#00d294] font-mono truncate" dir="ltr">
                      <FolderOpen className="w-3 h-3 shrink-0" />
                      <span className="truncate">{item.path}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyImgTag(item)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-white/[0.12] hover:border-[#00d294]/50 text-zinc-200 cursor-pointer shrink-0"
                    >
                      {copiedPath === item.path ? (
                        <>
                          <Check className="w-3 h-3 text-[#00d294]" />
                          <span className="text-[#00d294]">کپی شد</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>&lt;img&gt;</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
