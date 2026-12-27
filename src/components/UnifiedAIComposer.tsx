'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Sparkles,
  Square,
  Zap,
} from 'lucide-react';
import type { AISettings, ChatAttachment, MultiModelMode } from '@/types';
import {
  FILE_INPUT_ACCEPT,
  MAX_ATTACHMENTS_PER_MESSAGE,
  readFilesAsAttachments,
} from '@/lib/attachments';
import { useAIMode } from '@/components/settings/AIModeContext';

export interface ComposerModeOption {
  id: string;
  shortLabel: string;
  title: string;
  desc: string;
  icon?: 'fast' | 'deep' | 'multi';
}

const DEFAULT_MODE_OPTIONS: ComposerModeOption[] = [
  {
    id: 'failover',
    shortLabel: 'تک AI',
    title: 'یک هوش مصنوعی (سریع)',
    desc: 'پاسخ سریع طبق اولویت تنظیمات، با جایگزینی خودکار در صورت خطا',
    icon: 'fast',
  },
  {
    id: 'synthesize',
    shortLabel: 'چند AI',
    title: 'چند هوش مصنوعی همزمان',
    desc: 'مشارکت همزمان مدل‌های تیک‌خورده و ادغام بهترین پاسخ',
    icon: 'multi',
  },
];

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult:
    | ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void)
    | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export interface UnifiedAIComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  loading?: boolean;
  disabled?: boolean;
  /** Optional cancel handler; when provided and loading is true, renders a Stop button */
  onStop?: () => void;
  stopLabel?: string;
  /** Allows submitting even when input is empty (e.g. attachments present) */
  allowEmptySubmit?: boolean;
  submitLabel?: string;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  /** Optional file attachment wiring (renders inside the + button or popover) */
  attachmentCount?: number;
  onAddAttachments?: (attachments: ChatAttachment[]) => void;
  onAttachmentError?: (message: string) => void;
  /** Optional preview strip rendered inside top of composer (e.g. attachments / folder chip) */
  topSlot?: React.ReactNode;
  /** Optional extra items rendered inside the + popover menu */
  plusMenuContent?: (closeMenu: () => void) => React.ReactNode;
  /** Optional override for mode options (e.g. Code Editor adds fast / deep / council) */
  modeOptions?: ComposerModeOption[];
  selectedMode?: string;
  onSelectMode?: (modeId: string) => void;
  /** Optional explicit settings override */
  settings?: AISettings;
  onChangeSettings?: (next: AISettings) => void;
  /** Force dark IDE surface inside dark panels like the AI Code Editor */
  darkSurface?: boolean;
  /** Auto-focus textarea when mounted or key changes */
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  className?: string;
}

export function UnifiedAIComposer({
  value,
  onChange,
  onSubmit,
  placeholder = 'تغییری بده، ایده بپرس یا هر چیزی بنویس...',
  loading = false,
  disabled = false,
  onStop,
  stopLabel = 'توقف ارسال',
  allowEmptySubmit = false,
  submitLabel = 'ارسال',
  onPaste,
  attachmentCount = 0,
  onAddAttachments,
  onAttachmentError,
  topSlot,
  plusMenuContent,
  modeOptions,
  selectedMode,
  onSelectMode,
  settings: explicitSettings,
  onChangeSettings: explicitOnChangeSettings,
  darkSurface = false,
  textareaRef: externalRef,
  className = '',
}: UnifiedAIComposerProps) {
  const ctx = useAIMode();
  const effectiveSettings = explicitSettings || ctx.settings;
  const options = modeOptions && modeOptions.length > 0 ? modeOptions : DEFAULT_MODE_OPTIONS;

  const activeModeId: string =
    selectedMode !== undefined
      ? selectedMode
      : effectiveSettings?.multiModelMode === 'synthesize'
      ? 'synthesize'
      : 'failover';

  const activeModeMeta = options.find((o) => o.id === activeModeId) || options[0];

  const [plusOpen, setPlusOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');

  const rootRef = useRef<HTMLFormElement | null>(null);
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const textareaRef = externalRef || internalRef;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 148)}px`;
  }, [value, textareaRef]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setPlusOpen(false);
        setModeOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  const handleModePick = (id: string) => {
    setModeOpen(false);
    if (onSelectMode) {
      onSelectMode(id);
      return;
    }
    const nextMulti: MultiModelMode = id === 'synthesize' ? 'synthesize' : 'failover';
    if (explicitOnChangeSettings && effectiveSettings) {
      explicitOnChangeSettings({
        ...effectiveSettings,
        multiModelMode: nextMulti,
        simpleMultiMode: nextMulti,
        codingMultiMode: nextMulti,
      });
    } else {
      ctx.onChangeMode(nextMulti);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!fileList.length || !onAddAttachments) return;
    const { attachments, errors } = await readFilesAsAttachments(fileList, attachmentCount);
    if (errors.length > 0) {
      onAttachmentError?.(errors[0]);
    }
    if (attachments.length > 0) {
      onAddAttachments(attachments);
    }
  };

  const handlePlusClick = () => {
    setModeOpen(false);
    if (plusMenuContent) {
      setPlusOpen((v) => !v);
    } else if (onAddAttachments) {
      if (attachmentCount < MAX_ATTACHMENTS_PER_MESSAGE) {
        fileInputRef.current?.click();
      }
    }
  };

  const toggleVoice = () => {
    setVoiceNote('');
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceNote('مرورگر فعلی از ورودی صوتی پشتیبانی نمی‌کند.');
      window.setTimeout(() => setVoiceNote(''), 3000);
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'fa-IR';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (event) => {
        const lastIdx = event.results.length - 1;
        const transcript = event.results[lastIdx]?.[0]?.transcript?.trim();
        if (transcript) {
          onChange(value.trim() ? `${value.trim()} ${transcript}` : transcript);
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const canSubmit = !loading && !disabled && (Boolean(value.trim()) || allowEmptySubmit);

  const shellCls = darkSurface
    ? 'bg-[#16171d] border-white/[0.08] focus-within:border-[#00d294]/40 text-zinc-100'
    : 'bg-zinc-50 border-zinc-200/90 focus-within:border-emerald-500/50 text-zinc-900 dark:bg-[#16171d] dark:border-white/[0.08] dark:focus-within:border-[#00d294]/40 dark:text-zinc-100';

  const iconBtnCls = darkSurface
    ? 'bg-[#24262f] hover:bg-[#2d303c] text-zinc-200'
    : 'bg-zinc-200/80 hover:bg-zinc-300/80 text-zinc-700 dark:bg-[#24262f] dark:hover:bg-[#2d303c] dark:text-zinc-200';

  const popoverCls = darkSurface
    ? 'bg-[#15161c] border-white/[0.09] text-zinc-100'
    : 'bg-white border-zinc-200 text-zinc-900 dark:bg-[#15161c] dark:border-white/[0.09] dark:text-zinc-100';

  const modeBtnCls = darkSurface
    ? 'text-zinc-300 hover:text-zinc-100 hover:bg-white/[0.06]'
    : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/60 dark:text-zinc-300 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06]';

  const hasPlusAction = Boolean(plusMenuContent || onAddAttachments);

  return (
    <form
      ref={rootRef}
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSubmit) return;
        setPlusOpen(false);
        setModeOpen(false);
        onSubmit();
      }}
      className={`relative ${className}`}
    >
      {onAddAttachments && (
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={FILE_INPUT_ACCEPT}
          className="hidden"
          onChange={(e) => void handleFileChange(e)}
        />
      )}

      {/* + Popover Menu */}
      {plusOpen && plusMenuContent && (
        <div
          className={`absolute bottom-[calc(100%+8px)] right-0 left-0 z-40 rounded-2xl border shadow-2xl p-2 space-y-1 ${popoverCls}`}
        >
          {onAddAttachments && (
            <button
              type="button"
              disabled={disabled || loading || attachmentCount >= MAX_ATTACHMENTS_PER_MESSAGE}
              onClick={() => {
                setPlusOpen(false);
                fileInputRef.current?.click();
              }}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-[11.5px] cursor-pointer disabled:opacity-45 ${
                darkSurface
                  ? 'hover:bg-white/[0.06] text-zinc-200'
                  : 'hover:bg-zinc-100 text-zinc-700 dark:hover:bg-white/[0.06] dark:text-zinc-200'
              }`}
            >
              <Paperclip className="w-3.5 h-3.5 text-[#00d294] shrink-0" />
              <span>پیوست تصویر، اسکرین‌شات، PDF یا فایل کد</span>
            </button>
          )}
          {plusMenuContent(() => setPlusOpen(false))}
        </div>
      )}

      {/* AI Mode Dropdown Popover */}
      {modeOpen && (
        <div
          className={`absolute bottom-[calc(100%+8px)] left-0 z-40 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border shadow-2xl p-1.5 space-y-0.5 ${popoverCls}`}
        >
          {options.map((opt) => {
            const selected = opt.id === activeModeId;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleModePick(opt.id)}
                className={`w-full text-right px-2.5 py-2 rounded-xl cursor-pointer transition-colors space-y-0.5 ${
                  selected
                    ? darkSurface
                      ? 'bg-white/[0.09]'
                      : 'bg-emerald-50 dark:bg-white/[0.09]'
                    : darkSurface
                    ? 'hover:bg-white/[0.04]'
                    : 'hover:bg-zinc-100 dark:hover:bg-white/[0.04]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11.5px] font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    {opt.icon === 'fast' && <Zap className="w-3 h-3 text-[#00d294] shrink-0" />}
                    {opt.icon === 'multi' && (
                      <Sparkles className="w-3 h-3 text-[#00d294] shrink-0" />
                    )}
                    <span>{opt.title}</span>
                  </span>
                  {selected && <Check className="w-3.5 h-3.5 text-[#00d294] shrink-0" />}
                </div>
                <p
                  className={`text-[10px] leading-4 ${
                    darkSurface ? 'text-zinc-400' : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {opt.desc}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {voiceNote && (
        <div className="mb-1.5 px-2 text-[10.5px] text-amber-500">{voiceNote}</div>
      )}

      <div className={`rounded-2xl border transition-colors px-3.5 pt-3 pb-2.5 space-y-2 ${shellCls}`}>
        {topSlot}

        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (canSubmit) {
                setPlusOpen(false);
                setModeOpen(false);
                onSubmit();
              }
            }
          }}
          placeholder={placeholder}
          className={`w-full resize-none bg-transparent text-base sm:text-[13px] leading-6 focus:outline-none max-h-[148px] disabled:opacity-50 ${
            darkSurface
              ? 'text-zinc-100 placeholder:text-zinc-500'
              : 'text-zinc-900 placeholder:text-zinc-400 dark:text-zinc-100 dark:placeholder:text-zinc-500'
          }`}
        />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {hasPlusAction && (
              <button
                type="button"
                disabled={disabled}
                onClick={handlePlusClick}
                aria-label="افزودن پیوست یا گزینه"
                title={plusMenuContent ? 'پیوست تصویر/فایل و گزینه‌های سریع' : 'پیوست تصویر یا فایل'}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-40 ${
                  plusOpen
                    ? darkSurface
                      ? 'bg-white/[0.18] text-zinc-100'
                      : 'bg-zinc-300 text-zinc-900 dark:bg-white/[0.18] dark:text-zinc-100'
                    : iconBtnCls
                }`}
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setPlusOpen(false);
                setModeOpen((v) => !v);
              }}
              className={`inline-flex items-center gap-1 px-2.5 h-8 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 ${modeBtnCls}`}
              title="انتخاب یک هوش مصنوعی یا همکاری چند هوش مصنوعی"
            >
              <span>{activeModeMeta.shortLabel}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 opacity-70 transition-transform ${modeOpen ? 'rotate-180' : ''}`}
              />
            </button>

            <button
              type="button"
              disabled={disabled}
              onClick={toggleVoice}
              aria-label={listening ? 'توقف ضبط صدا' : 'ورودی صوتی'}
              title={listening ? 'در حال گوش دادن...' : 'ورودی صوتی فارسی'}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-40 ${
                listening
                  ? 'bg-rose-500/25 text-rose-400 ring-1 ring-rose-400/50 animate-pulse'
                  : iconBtnCls
              }`}
            >
              {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            </button>

            {loading && onStop ? (
              <button
                type="button"
                onClick={onStop}
                aria-label={stopLabel}
                title={stopLabel}
                className="w-8 h-8 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer bg-rose-600 hover:bg-rose-500 text-white"
              >
                <Square className="w-3 h-3 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSubmit}
                aria-label={submitLabel}
                title={submitLabel}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                  canSubmit
                    ? 'bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-white dark:text-[#09090b] cursor-pointer'
                    : darkSurface
                    ? 'bg-[#343438] text-zinc-500 cursor-not-allowed'
                    : 'bg-zinc-200 text-zinc-400 dark:bg-[#343438] dark:text-zinc-500 cursor-not-allowed'
                }`}
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ArrowUp className="w-4 h-4" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
