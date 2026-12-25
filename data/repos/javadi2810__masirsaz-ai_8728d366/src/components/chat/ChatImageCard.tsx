'use client';

import { Download, Image as ImageIcon } from 'lucide-react';
import type { GeneratedChatImage } from '@/types';
import { sanitizeFilename } from '@/lib/exportUtils';

interface ChatImageCardProps {
  image: GeneratedChatImage;
}

export function ChatImageCard({ image }: ChatImageCardProps) {
  const handleDownload = () => {
    const ext = image.mimeType.includes('jpeg')
      ? 'jpg'
      : image.mimeType.includes('webp')
      ? 'webp'
      : 'png';
    const a = document.createElement('a');
    a.href = image.dataUrl;
    a.download = sanitizeFilename(`masirsaz-image-${image.id}.${ext}`, `image.${ext}`);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="mt-2.5 rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] overflow-hidden">
      <div className="relative bg-zinc-950">
        <img
          src={image.dataUrl}
          alt={image.prompt}
          className="w-full max-h-[360px] object-contain mx-auto block"
        />
      </div>
      <div className="p-2.5 flex items-center justify-between gap-2.5 border-t border-zinc-200 dark:border-white/[0.08]">
        <div className="min-w-0 flex items-center gap-2">
          <ImageIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294] shrink-0" />
          <p className="text-[11px] text-zinc-600 dark:text-[#a1a1aa] truncate" title={image.prompt}>
            {image.aspectRatio ? `[${image.aspectRatio}] ` : ''}
            {image.prompt}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownload}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 dark:bg-[#00d294] text-[11px] font-semibold text-white dark:text-[#09090b] hover:opacity-90 cursor-pointer shrink-0"
        >
          <Download className="w-3 h-3" />
          <span>دانلود</span>
        </button>
      </div>
    </div>
  );
}
