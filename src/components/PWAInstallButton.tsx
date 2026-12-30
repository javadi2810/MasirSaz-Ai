'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { useAnimatedModal } from '@/hooks/useAnimatedModal';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar' | 'card';
}

export function PWAInstallButton({ variant = 'header' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (variant === 'card') {
    if (isInstalled) {
      return (
        <div className="inline-flex items-center gap-1.5 px-3 py-2 text-emerald-700 dark:text-emerald-400 text-xs font-medium whitespace-nowrap shrink-0">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>اپلیکیشن نصب شده</span>
        </div>
      );
    }

    return (
      <>
        <button
          type="button"
          onClick={() => {
            if (isInstallable) {
              void install();
            } else {
              setShowGuide(true);
            }
          }}
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors duration-200 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>{isInstallable ? 'نصب اپلیکیشن MasirSaz' : 'راهنمای نصب روی دستگاه'}</span>
        </button>
        <InstallGuideModal open={showGuide} isIOS={isIOS} onClose={() => setShowGuide(false)} />
      </>
    );
  }

  // Hide compact header/sidebar prompts when already running in standalone mode
  if (isInstalled) return null;
  if (!isInstallable && !isIOS) return null;

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowGuide(true);
    }
  };

  if (variant === 'sidebar') {
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          className="w-full min-h-[44px] sm:min-h-[36px] flex items-center justify-center gap-2 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white transition-colors duration-200 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>نصب اپلیکیشن</span>
        </button>
        <InstallGuideModal open={showGuide} isIOS={isIOS} onClose={() => setShowGuide(false)} />
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="نصب اپلیکیشن MasirSaz"
        title="نصب MasirSaz روی گوشی یا دسکتاپ"
        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.09] bg-transparent hover:bg-zinc-100 dark:hover:bg-white/[0.06] text-zinc-700 dark:text-zinc-200 text-xs font-medium transition-colors duration-200 cursor-pointer whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
        <span className="hidden md:inline">نصب اپ</span>
      </button>
      <InstallGuideModal open={showGuide} isIOS={isIOS} onClose={() => setShowGuide(false)} />
    </>
  );
}

function InstallGuideModal({
  open,
  isIOS,
  onClose,
}: {
  open: boolean;
  isIOS: boolean;
  onClose: () => void;
}) {
  const { rendered, backdropClass, dialogClass } = useAnimatedModal(open, 150);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!rendered) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-x-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="راهنمای نصب MasirSaz"
    >
      <div
        className={`fixed inset-0 bg-black/60 backdrop-blur-[2px] ${backdropClass}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`relative z-10 w-full max-w-sm rounded-t-2xl sm:rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#101012] p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:pb-6 shadow-2xl space-y-4 ${dialogClass}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Smartphone className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                نصب MasirSaz به‌صورت اپلیکیشن
              </h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                اجرای تمام‌صفحه و سریع روی صفحه اصلی
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="inline-flex items-center justify-center w-11 h-11 sm:w-8 sm:h-8 -ml-2 sm:ml-0 rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <ol className="space-y-2.5 text-xs text-zinc-700 dark:text-zinc-300 leading-6 list-decimal pr-5">
            <li>
              در نوار پایین یا بالای مرورگر Safari روی دکمه{' '}
              <strong className="inline-flex items-center gap-1 font-semibold text-zinc-950 dark:text-zinc-50">
                <Share className="w-3.5 h-3.5 inline" /> Share
              </strong>{' '}
              بزن.
            </li>
            <li>
              به پایین اسکرول کن و گزینه{' '}
              <strong className="font-semibold text-zinc-950 dark:text-zinc-50">
                Add to Home Screen
              </strong>{' '}
              را انتخاب کن.
            </li>
            <li>
              در بالا روی{' '}
              <strong className="font-semibold text-zinc-950 dark:text-zinc-50">Add</strong>{' '}
              بزن تا آیکون MasirSaz کنار اپ‌های گوشیت قرار بگیرد.
            </li>
          </ol>
        ) : (
          <ol className="space-y-2.5 text-xs text-zinc-700 dark:text-zinc-300 leading-6 list-decimal pr-5">
            <li>
              برای نصب واقعی بین اپ‌ها، سایت را مستقیماً در مرورگر{' '}
              <strong className="font-semibold text-zinc-950 dark:text-zinc-50">Chrome</strong>{' '}
              یا{' '}
              <strong className="font-semibold text-zinc-950 dark:text-zinc-50">Edge</strong>{' '}
              باز کن.
            </li>
            <li>
              روی منوی سه‌نقطه مرورگر یا آیکون نصب در نوار آدرس بزن و گزینه{' '}
              <strong className="font-semibold text-zinc-950 dark:text-zinc-50">
                Install app / نصب برنامه
              </strong>{' '}
              را انتخاب کن.
            </li>
            <li>
              اگر فقط «Add to Home screen» نمایش داده شد، معمولاً باید چند ثانیه صبر کنی یا از آدرس مستقل نصب کنی.
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer transition-colors duration-200"
        >
          متوجه شدم
        </button>
      </div>
    </div>
  );
}
