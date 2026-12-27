'use client';

import { useEffect } from 'react';
import { Keyboard, Smartphone, X } from 'lucide-react';

interface ExplorerShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Ctrl', 'C'], label: 'کپی فایل یا پوشه انتخاب‌شده' },
  { keys: ['Ctrl', 'X'], label: 'برش (Cut) برای انتقال به پوشه دیگر' },
  { keys: ['Ctrl', 'V'], label: 'چسباندن (Paste) داخل پوشه انتخاب‌شده' },
  { keys: ['Ctrl', 'D'], label: 'تکثیر سریع (Duplicate)' },
  { keys: ['Alt', 'M'], label: 'باز کردن پنجره انتقال / کپی به پوشه' },
  { keys: ['F2'], label: 'تغییر نام فایل یا پوشه' },
  { keys: ['Delete'], label: 'حذف فایل یا پوشه انتخاب‌شده' },
  { keys: ['↑', '↓'], label: 'حرکت بین فایل‌ها و پوشه‌ها در درخت' },
  { keys: ['←', '→'], label: 'باز یا بستن پوشه در درخت' },
  { keys: ['Ctrl', 'P'], label: 'باز کردن سریع فایل (Quick Open)' },
  { keys: ['Ctrl', 'S'], label: 'ذخیره فایل فعال در ادیتور' },
];

export function ExplorerShortcutsModal({ open, onClose }: ExplorerShortcutsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="کلیدهای میانبر مدیریت فایل‌ها"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-white/[0.12] bg-[#12141a] text-zinc-100 shadow-2xl overflow-hidden max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-white/[0.08] shrink-0">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[#00d294]" />
            <h3 className="text-sm font-bold text-zinc-100">کلیدهای میانبر فایل‌ها و ادیتور</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3 divide-y divide-white/[0.06]">
          {SHORTCUTS.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between gap-3 py-2.5 text-xs"
            >
              <span className="text-zinc-200">{item.label}</span>
              <span dir="ltr" className="inline-flex items-center gap-1 shrink-0">
                {item.keys.map((k, idx) => (
                  <span key={`${k}-${idx}`} className="inline-flex items-center gap-1">
                    {idx > 0 && <span className="text-zinc-600 text-[10px]">+</span>}
                    <kbd className="px-1.5 py-0.5 rounded-md border border-white/[0.14] bg-[#09090b] font-mono text-[10.5px] text-[#00d294]">
                      {k}
                    </kbd>
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>

        <div className="px-5 py-3 border-t border-white/[0.08] bg-[#0e1015] text-[11px] text-zinc-400 leading-5 shrink-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <div className="flex items-start gap-2">
            <Smartphone className="w-4 h-4 text-[#00d294] shrink-0 mt-0.5" />
            <span>
              در موبایل روی دکمه <strong className="text-zinc-200">⋮</strong> کنار هر فایل یا پوشه بزنید (یا انگشت را نیم ثانیه روی آن نگه دارید) تا منوی کپی، برش، انتقال به پوشه و تغییر نام باز شود. روی دسکتاپ همچنین می‌توانید فایل‌ها و پوشه‌ها را با ماوس بکشید و داخل هر پوشه‌ای رها کنید.
            </span>
          </div>
          <p className="mt-1.5 text-zinc-500">
            در مک به جای Ctrl از ⌘ Command استفاده کنید.
          </p>
        </div>
      </div>
    </div>
  );
}
