'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, X } from 'lucide-react';
import { SECTION_HELP, type SectionHelpId } from '@/lib/sectionHelp';
import { useAnimatedModal } from '@/hooks/useAnimatedModal';

interface SectionHelpButtonProps {
  sectionId: SectionHelpId;
  label?: string;
  size?: 'xs' | 'sm';
  className?: string;
  onDarkActive?: boolean;
}

export function SectionHelpButton({
  sectionId,
  label,
  size = 'xs',
  className = '',
  onDarkActive = false,
}: SectionHelpButtonProps) {
  const [open, setOpen] = useState(false);
  const info = SECTION_HELP[sectionId];
  const { rendered, backdropClass, dialogClass } = useAnimatedModal(open, 150);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      closeRef.current?.focus({ preventScroll: true });
    }, 20);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      triggerRef.current?.focus({ preventScroll: true });
    };
  }, [open]);

  if (!info) return null;

  const iconClass = size === 'sm' ? 'w-4 h-4' : 'w-3.5 h-3.5';
  const btnPadding = label
    ? 'min-h-[44px] sm:min-h-[32px] px-3 py-1.5 gap-1.5 text-xs font-medium'
    : size === 'sm'
    ? 'min-w-[44px] min-h-[44px] -m-2 sm:m-0 sm:min-w-0 sm:min-h-0 sm:p-1.5'
    : 'min-w-[44px] min-h-[44px] -m-2.5 sm:m-0 sm:min-w-0 sm:min-h-0 sm:p-1';

  const toneClass = onDarkActive
    ? 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10'
    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.06]';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        title={`این قسمت چیکار می‌کند؟ (${info.title})`}
        aria-label={`راهنمای بخش ${info.title}`}
        className={`inline-flex items-center justify-center rounded-lg transition-colors duration-200 cursor-pointer shrink-0 whitespace-nowrap ${btnPadding} ${toneClass} ${className}`}
      >
        <HelpCircle className={iconClass} />
        {label && <span>{label}</span>}
      </button>

      {rendered &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-x-hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`help-title-${sectionId}`}
            dir="rtl"
          >
            <div
              className={`fixed inset-0 bg-black/60 backdrop-blur-[2px] ${backdropClass}`}
              onClick={() => setOpen(false)}
              aria-hidden="true"
            />
            <div
              className={`relative z-10 w-full max-w-md rounded-t-2xl sm:rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#101012] shadow-2xl overflow-hidden ${dialogClass}`}
            >
              <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-200 dark:border-white/[0.08]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <HelpCircle className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <h2
                    id={`help-title-${sectionId}`}
                    className="text-[15px] font-semibold text-zinc-950 dark:text-zinc-50 truncate"
                  >
                    {info.title}
                  </h2>
                </div>
                <button
                  ref={closeRef}
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="بستن راهنما"
                  className="inline-flex items-center justify-center w-11 h-11 sm:w-8 sm:h-8 -ml-2 sm:ml-0 rounded-lg text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-50 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors duration-200 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-5 py-4 space-y-4 text-sm max-h-[70dvh] overflow-y-auto overflow-x-hidden">
                <p className="text-zinc-700 dark:text-zinc-200 leading-7">
                  {info.summary}
                </p>

                {info.steps.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-zinc-200 dark:border-white/[0.08]">
                    <div className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      چطور از این قسمت استفاده کنم؟
                    </div>
                    <ul className="space-y-2 text-xs text-zinc-700 dark:text-zinc-300 leading-6">
                      {info.steps.map((step, i) => (
                        <li key={i} className="flex items-start gap-2.5">
                          <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0 tabular-nums mt-0.5">
                            {i + 1}.
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {info.tip && (
                  <div className="pt-3 border-t border-zinc-200 dark:border-white/[0.08] text-xs text-zinc-600 dark:text-zinc-300 leading-6">
                    <span className="font-semibold text-zinc-950 dark:text-zinc-50">
                      نکته:{' '}
                    </span>
                    {info.tip}
                  </div>
                )}
              </div>

              <div className="px-5 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:pb-3 border-t border-zinc-200 dark:border-white/[0.08] flex justify-end bg-white dark:bg-[#101012]">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="min-h-[44px] sm:min-h-[36px] px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer transition-colors duration-200"
                >
                  متوجه شدم
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
