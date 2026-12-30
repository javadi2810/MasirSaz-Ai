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
import {
  InlinePoolKeyCard,
  type InlinePoolCardState,
} from '@/components/settings/InlinePoolKeyCard';
import {
  InlinePruneCard,
  type InlinePruneCardState,
  type PruneKeyReport,
} from '@/components/settings/InlinePruneCard';
import {
  pruneProviderModelsApi,
  syncProviderModelsApi,
  testAIConnectionApi,
} from '@/lib/api';
import {
  normalizeDetectedBaseUrl,
  parsePoolKeyFromChatMessage,
  parsePrunePoolCommand,
  removeKeyFromPool,
  upsertKeyInPool,
  type PoolPruneTarget,
} from '@/lib/chatKeyPoolParser';
import type { PersonalAIProvider } from '@/lib/aiKeyConfig';
import { runChunkedModelPrune } from '@/lib/modelPruneClient';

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
    title: '۱ کلید (جایگزینی خودکار)',
    desc: 'پاسخ سریع از یک کلید؛ با خوردن به لیمیت، کلید بعدی فوری جایگزین می‌شود',
    icon: 'fast',
  },
  {
    id: 'parallel-2',
    shortLabel: '۲ AI همزمان',
    title: '۲ کلید همزمان + جایگزینی',
    desc: 'اجرای همزمان ۲ کلید فعال، ادغام بهترین پاسخ و جایگزینی خودکار هنگام لیمیت',
    icon: 'multi',
  },
  {
    id: 'parallel-3',
    shortLabel: '۳ AI همزمان',
    title: '۳ کلید همزمان + جایگزینی',
    desc: 'اجرای همزمان تا ۳ کلید فعال، ادغام بهترین پاسخ و جایگزینی خودکار هنگام لیمیت',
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
  const applySettings = explicitOnChangeSettings || ctx.onChangeSettings;
  const options = modeOptions && modeOptions.length > 0 ? modeOptions : DEFAULT_MODE_OPTIONS;

  const activeModeId: string =
    selectedMode !== undefined
      ? selectedMode
      : effectiveSettings?.multiModelMode === 'synthesize'
      ? (effectiveSettings.parallelKeyCount || 2) >= 3
        ? 'parallel-3'
        : 'parallel-2'
      : 'failover';

  const activeModeMeta = options.find((o) => o.id === activeModeId) || options[0];

  const [plusOpen, setPlusOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [poolCard, setPoolCard] = useState<InlinePoolCardState | null>(null);
  const [pruneCard, setPruneCard] = useState<InlinePruneCardState | null>(null);

  const rootRef = useRef<HTMLFormElement | null>(null);
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const latestSettingsRef = useRef<AISettings | null>(effectiveSettings);
  const activePoolTestIdRef = useRef<number>(0);
  const pruneUndoSettingsRef = useRef<AISettings | null>(null);
  const textareaRef = externalRef || internalRef;

  useEffect(() => {
    latestSettingsRef.current = effectiveSettings;
  }, [effectiveSettings]);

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
    const isParallel = id === 'parallel-2' || id === 'parallel-3' || id === 'synthesize';
    const nextMulti: MultiModelMode = isParallel ? 'synthesize' : 'failover';
    const nextCount = id === 'parallel-3' ? 3 : id === 'parallel-2' ? 2 : isParallel ? Math.max(2, effectiveSettings?.parallelKeyCount || 2) : 1;
    if (applySettings && effectiveSettings) {
      applySettings({
        ...effectiveSettings,
        multiModelMode: nextMulti,
        simpleMultiMode: nextMulti,
        codingMultiMode: nextMulti,
        parallelKeyCount: nextCount,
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
    ? 'bg-[#141417] border-white/[0.08] focus-within:border-emerald-500/45 text-zinc-100'
    : 'bg-zinc-50 border-zinc-200/90 focus-within:border-emerald-600/50 text-zinc-900 dark:bg-[#09090b] dark:border-white/[0.08] dark:focus-within:border-emerald-500/45 dark:text-zinc-100';

  const iconBtnCls = darkSurface
    ? 'bg-white/[0.07] hover:bg-white/[0.12] text-zinc-200'
    : 'bg-zinc-200/80 hover:bg-zinc-300/80 text-zinc-700 dark:bg-white/[0.07] dark:hover:bg-white/[0.12] dark:text-zinc-200';

  const popoverCls = darkSurface
    ? 'bg-[#15161c] border-white/[0.09] text-zinc-100'
    : 'bg-white border-zinc-200 text-zinc-900 dark:bg-[#15161c] dark:border-white/[0.09] dark:text-zinc-100';

  const modeBtnCls = darkSurface
    ? 'text-zinc-300 hover:text-zinc-100 hover:bg-white/[0.06]'
    : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/60 dark:text-zinc-300 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06]';

  const hasPlusAction = Boolean(plusMenuContent || onAddAttachments);

  const runPoolKeyTest = async (entry: {
    id: string;
    provider: PersonalAIProvider;
    apiKey: string;
    baseUrl: string;
    model: string;
    label: string;
    isDuplicate: boolean;
  }) => {
    const testSeq = ++activePoolTestIdRef.current;
    setPoolCard({
      kind: 'entry',
      entryId: entry.id,
      provider: entry.provider,
      apiKey: entry.apiKey,
      baseUrl: entry.baseUrl,
      model: entry.model,
      label: entry.label,
      isDuplicate: entry.isDuplicate,
      status: 'testing',
    });

    const currentSettings = latestSettingsRef.current;
    if (!currentSettings) return;

    const syntheticConfig: AISettings = {
      ...currentSettings,
      provider: entry.provider,
      apiKey: entry.apiKey,
      baseUrl: entry.provider === 'custom' ? entry.baseUrl : '',
      model: entry.model,
      keyPool: [],
    };

    try {
      const res = await testAIConnectionApi(syntheticConfig);
      if (activePoolTestIdRef.current !== testSeq) return;

      const resolvedModel = (res.modelUsed || entry.model || '').trim();
      const resolvedUrl =
        entry.provider === 'custom' ? (res.baseUrlUsed || entry.baseUrl || '').trim() : '';
      const discoveredModels =
        Array.isArray(res.discoveredModels) && res.discoveredModels.length > 0
          ? res.discoveredModels
          : undefined;
      const freeModels =
        Array.isArray(res.freeModels) && res.freeModels.length > 0
          ? res.freeModels
          : undefined;
      const totalModelsCount =
        typeof res.totalModelsCount === 'number' && res.totalModelsCount > 0
          ? res.totalModelsCount
          : discoveredModels?.length;

      const latest = latestSettingsRef.current;
      if (
        latest &&
        applySettings &&
        (resolvedModel !== entry.model ||
          resolvedUrl !== entry.baseUrl ||
          Boolean(discoveredModels))
      ) {
        const { nextSettings } = upsertKeyInPool(latest, {
          id: entry.id,
          provider: entry.provider,
          apiKey: entry.apiKey,
          baseUrl: resolvedUrl,
          model: resolvedModel,
          label: entry.label,
          ...(discoveredModels
            ? {
                discoveredModels,
                freeModels: freeModels || [],
                totalModelsCount,
                modelsSyncedAt: new Date().toISOString(),
              }
            : {}),
        });
        latestSettingsRef.current = nextSettings;
        applySettings(nextSettings);
      }

      setPoolCard({
        kind: 'entry',
        entryId: entry.id,
        provider: entry.provider,
        apiKey: entry.apiKey,
        baseUrl: resolvedUrl || entry.baseUrl,
        model: resolvedModel || entry.model,
        label: entry.label,
        isDuplicate: entry.isDuplicate,
        status: 'connected',
        reply: res.reply,
        modelUsed: resolvedModel || undefined,
        baseUrlUsed: resolvedUrl || undefined,
        discoveredModels,
        freeModels,
        totalModelsCount,
      });
    } catch (err) {
      if (activePoolTestIdRef.current !== testSeq) return;
      const typedErr = err as {
        suggestedModels?: string[];
        discoveredModels?: string[];
        freeModels?: string[];
        totalModelsCount?: number;
        baseUrlUsed?: string;
      } | null;
      const errorMessage =
        err instanceof Error && err.message
          ? err.message
          : 'اتصال به این سرویس‌دهنده برقرار نشد. آدرس Base URL و مدل را بررسی کنید.';
      const suggestedModels = typedErr?.suggestedModels;
      const discoveredModels =
        Array.isArray(typedErr?.discoveredModels) && typedErr.discoveredModels.length > 0
          ? typedErr.discoveredModels
          : undefined;
      const freeModels =
        Array.isArray(typedErr?.freeModels) && typedErr.freeModels.length > 0
          ? typedErr.freeModels
          : undefined;
      const totalModelsCount =
        typeof typedErr?.totalModelsCount === 'number' && typedErr.totalModelsCount > 0
          ? typedErr.totalModelsCount
          : discoveredModels?.length;
      const resolvedUrl =
        entry.provider === 'custom'
          ? (typedErr?.baseUrlUsed || entry.baseUrl || '').trim()
          : '';

      const latest = latestSettingsRef.current;
      if (latest && applySettings && (discoveredModels || (resolvedUrl && resolvedUrl !== entry.baseUrl))) {
        const { nextSettings } = upsertKeyInPool(latest, {
          id: entry.id,
          provider: entry.provider,
          apiKey: entry.apiKey,
          baseUrl: resolvedUrl,
          model: entry.model,
          label: entry.label,
          ...(discoveredModels
            ? {
                discoveredModels,
                freeModels: freeModels || [],
                totalModelsCount,
                modelsSyncedAt: new Date().toISOString(),
              }
            : {}),
        });
        latestSettingsRef.current = nextSettings;
        applySettings(nextSettings);
      }

      setPoolCard({
        kind: 'entry',
        entryId: entry.id,
        provider: entry.provider,
        apiKey: entry.apiKey,
        baseUrl: resolvedUrl || entry.baseUrl,
        model: entry.model,
        label: entry.label,
        isDuplicate: entry.isDuplicate,
        status: 'failed',
        errorMessage,
        suggestedModels:
          Array.isArray(suggestedModels) && suggestedModels.length > 0
            ? suggestedModels
            : undefined,
        discoveredModels,
        freeModels,
        totalModelsCount,
      });
    }
  };

  const runPoolPrune = async (target: PoolPruneTarget) => {
    const startSettings = latestSettingsRef.current;
    if (!startSettings || !applySettings) return;
    const enabledPool = (startSettings.keyPool || []).filter(
      (k) => k.enabled !== false && Boolean(k.apiKey?.trim())
    );
    if (enabledPool.length === 0) {
      setPruneCard({
        status: 'empty',
        progressText: 'ابتدا حداقل یک کلید API به استخر اضافه کنید تا مدل‌ها یا کلیدها بررسی شوند.',
        reports: [],
        canUndo: false,
      });
      return;
    }

    pruneUndoSettingsRef.current = startSettings;
    setPoolCard(null);
    setPruneCard({
      status: 'running',
      progressText: `در حال بررسی ${enabledPool.length.toLocaleString('fa-IR')} کلید در استخر...`,
      reports: [],
      canUndo: false,
    });

    const reports: PruneKeyReport[] = [];
    let workingPool = [...(startSettings.keyPool || [])];
    let totalKept = 0;
    let totalRemovedModels = 0;
    let totalRemovedKeys = 0;

    for (let idx = 0; idx < enabledPool.length; idx += 1) {
      const entry = enabledPool[idx];
      setPruneCard({
        status: 'running',
        progressText: `بررسی «${entry.label}» (${(idx + 1).toLocaleString('fa-IR')} از ${enabledPool.length.toLocaleString('fa-IR')})...`,
        reports: [...reports],
        canUndo: false,
      });

      const syntheticConfig: AISettings = {
        ...startSettings,
        provider: entry.provider,
        apiKey: entry.apiKey,
        baseUrl: entry.provider === 'custom' ? entry.baseUrl : '',
        model: entry.model,
        keyPool: [],
      };

      try {
        const supportsCatalog = entry.provider === 'custom' || entry.provider === 'openai';
        if (target !== 'keys' && supportsCatalog) {
          let candidateModels = entry.discoveredModels || [];
          let candidateFreeModels = entry.freeModels || [];
          let resolvedBaseUrl = entry.baseUrl;
          if (candidateModels.length === 0) {
            const synced = await syncProviderModelsApi(syntheticConfig);
            candidateModels = synced.models;
            candidateFreeModels = synced.freeModels || [];
            resolvedBaseUrl = synced.baseUrlUsed || entry.baseUrl;
          }

          const pruneConfig: AISettings = {
            ...syntheticConfig,
            baseUrl: entry.provider === 'custom' ? resolvedBaseUrl : '',
          };
          const res = await runChunkedModelPrune({
            models: candidateModels,
            freeModels: candidateFreeModels,
            chunkSize: 12,
            probeChunk: (chunk) => pruneProviderModelsApi(pruneConfig, chunk),
            onProgress: (p) => {
              setPruneCard({
                status: 'running',
                progressText: `بررسی «${entry.label}» (${(idx + 1).toLocaleString('fa-IR')} از ${enabledPool.length.toLocaleString('fa-IR')}): ${p.tested.toLocaleString('fa-IR')} از ${p.total.toLocaleString('fa-IR')} مدل (${p.working.toLocaleString('fa-IR')} سالم · ${p.rateLimited.toLocaleString('fa-IR')} محدودیت موقت · ${p.removed.toLocaleString('fa-IR')} خراب)...`,
                reports: [...reports],
                canUndo: false,
              });
            },
          });

          if (res.allFailed) {
            if (target === 'both') {
              workingPool = workingPool.filter((k) => k.id !== entry.id);
              totalRemovedKeys += 1;
              reports.push({
                entryId: entry.id,
                label: entry.label,
                testedCount: res.testedCount,
                keptModels: [],
                rateLimitedCount: 0,
                removedModelsCount: res.removedModels.length,
                keyRemoved: true,
              });
            } else {
              reports.push({
                entryId: entry.id,
                label: entry.label,
                testedCount: res.testedCount,
                keptModels: [],
                rateLimitedCount: 0,
                removedModelsCount: res.removedModels.length,
                error: `هیچ‌کدام از ${res.testedCount.toLocaleString('fa-IR')} مدل کار نکرد (${res.primaryError || 'خطا'}). فهرست حفظ شد.`,
              });
            }
            continue;
          }

          const keptModels = res.keptModels;
          const keptSet = new Set(keptModels);
          const nextFreeModels = res.keptFreeModels;
          const nextActiveModel = keptSet.has(entry.model)
            ? entry.model
            : res.workingModels[0] || keptModels[0] || entry.model;

          workingPool = workingPool.map((k) =>
            k.id === entry.id
              ? {
                  ...k,
                  baseUrl: entry.provider === 'custom' ? res.baseUrlUsed || resolvedBaseUrl : '',
                  model: nextActiveModel,
                  discoveredModels: keptModels,
                  freeModels: nextFreeModels,
                  totalModelsCount: keptModels.length,
                  modelsSyncedAt: new Date().toISOString(),
                }
              : k
          );
          totalKept += keptModels.length;
          totalRemovedModels += res.removedModels.length;
          reports.push({
            entryId: entry.id,
            label: entry.label,
            testedCount: res.testedCount,
            keptModels,
            rateLimitedCount: res.rateLimitedModels.length,
            removedModelsCount: res.removedModels.length,
          });
        } else {
          // Test single key connectivity directly
          const testRes = await testAIConnectionApi(syntheticConfig);
          const activeModel = testRes.modelUsed || entry.model;
          workingPool = workingPool.map((k) =>
            k.id === entry.id
              ? {
                  ...k,
                  model: activeModel,
                  ...(entry.provider === 'custom' && testRes.baseUrlUsed
                    ? { baseUrl: testRes.baseUrlUsed }
                    : {}),
                }
              : k
          );
          totalKept += activeModel ? 1 : 0;
          reports.push({
            entryId: entry.id,
            label: entry.label,
            testedCount: 1,
            keptModels: activeModel ? [activeModel] : ['متصل'],
            rateLimitedCount: 0,
            removedModelsCount: 0,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'خطای ارتباط با سرویس';
        if (target === 'keys' || target === 'both') {
          workingPool = workingPool.filter((k) => k.id !== entry.id);
          totalRemovedKeys += 1;
          reports.push({
            entryId: entry.id,
            label: entry.label,
            testedCount: 1,
            keptModels: [],
            rateLimitedCount: 0,
            removedModelsCount: 0,
            keyRemoved: true,
          });
        } else {
          reports.push({
            entryId: entry.id,
            label: entry.label,
            testedCount: 0,
            keptModels: [],
            rateLimitedCount: 0,
            removedModelsCount: 0,
            error: msg,
          });
        }
      }
    }

    const nextSettings: AISettings = {
      ...startSettings,
      keyPool: workingPool,
    };
    latestSettingsRef.current = nextSettings;
    applySettings(nextSettings);

    const summaryParts: string[] = [];
    if (totalKept > 0) summaryParts.push(`${totalKept.toLocaleString('fa-IR')} مدل سالم نگه داشته شد`);
    if (totalRemovedModels > 0) summaryParts.push(`${totalRemovedModels.toLocaleString('fa-IR')} مدل خراب حذف شد`);
    if (totalRemovedKeys > 0) summaryParts.push(`${totalRemovedKeys.toLocaleString('fa-IR')} کلید خراب حذف شد`);
    const hasChanges = totalRemovedModels > 0 || totalRemovedKeys > 0;

    setPruneCard({
      status: 'done',
      progressText:
        summaryParts.length > 0
          ? summaryParts.join(' · ')
          : 'بررسی انجام شد؛ تغییری اعمال نشد.',
      reports,
      canUndo: hasChanges && Boolean(pruneUndoSettingsRef.current),
    });
  };

  const handleComposerSubmit = () => {
    setPlusOpen(false);
    setModeOpen(false);

    const parsed = parsePoolKeyFromChatMessage(value);
    const currentSettings = latestSettingsRef.current;

    if (parsed && currentSettings && applySettings) {
      if (parsed.kind === 'error') {
        setPoolCard({ kind: 'error', message: parsed.message });
        return;
      }

      const { nextSettings, entry, isDuplicate } = upsertKeyInPool(currentSettings, {
        provider: parsed.provider,
        apiKey: parsed.apiKey,
        baseUrl: parsed.baseUrl,
        model: parsed.model,
        label: parsed.label,
        useForImage: parsed.useForImage ? true : undefined,
        imageOnly: parsed.imageOnly,
      });
      latestSettingsRef.current = nextSettings;
      applySettings(nextSettings);
      onChange('');
      setPruneCard(null);

      void runPoolKeyTest({
        id: entry.id,
        provider: entry.provider as PersonalAIProvider,
        apiKey: entry.apiKey,
        baseUrl: entry.baseUrl || '',
        model: entry.model || '',
        label: entry.label,
        isDuplicate,
      });
      return;
    }

    const pruneCmd = parsePrunePoolCommand(value);
    if (pruneCmd && currentSettings && applySettings) {
      onChange('');
      void runPoolPrune(pruneCmd.target);
      return;
    }

    onSubmit();
  };

  const handleRetryPoolCard = (updated: {
    provider: PersonalAIProvider;
    baseUrl: string;
    model: string;
    label: string;
  }) => {
    if (!poolCard || poolCard.kind !== 'entry') return;
    const currentSettings = latestSettingsRef.current;
    if (!currentSettings || !applySettings) return;

    const rawUrl = updated.provider === 'custom' ? updated.baseUrl.trim() : '';
    if (rawUrl && /^http:\/\//i.test(rawUrl)) {
      setPoolCard({
        ...poolCard,
        provider: updated.provider,
        baseUrl: rawUrl,
        model: updated.model,
        label: updated.label,
        status: 'failed',
        errorMessage: 'برای امنیت، آدرس Base URL سرویس هوش مصنوعی باید با https:// شروع شود.',
      });
      return;
    }
    const cleanUrl = rawUrl ? normalizeDetectedBaseUrl(rawUrl) : '';

    const { nextSettings, entry } = upsertKeyInPool(currentSettings, {
      id: poolCard.entryId,
      provider: updated.provider,
      apiKey: poolCard.apiKey,
      baseUrl: cleanUrl,
      model: updated.model,
      label: updated.label || poolCard.label,
    });
    latestSettingsRef.current = nextSettings;
    applySettings(nextSettings);

    void runPoolKeyTest({
      id: entry.id,
      provider: entry.provider as PersonalAIProvider,
      apiKey: entry.apiKey,
      baseUrl: entry.baseUrl || '',
      model: entry.model || '',
      label: entry.label,
      isDuplicate: true,
    });
  };

  const handleDeletePoolCard = () => {
    if (!poolCard || poolCard.kind !== 'entry') return;
    activePoolTestIdRef.current += 1;
    const currentSettings = latestSettingsRef.current;
    if (currentSettings && applySettings) {
      const nextSettings = removeKeyFromPool(currentSettings, poolCard.entryId);
      latestSettingsRef.current = nextSettings;
      applySettings(nextSettings);
    }
    setPoolCard(null);
  };

  return (
    <form
      ref={rootRef}
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSubmit) return;
        handleComposerSubmit();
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
              <Paperclip className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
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
                    {opt.icon === 'fast' && <Zap className="w-3 h-3 text-emerald-500 shrink-0" />}
                    {opt.icon === 'multi' && (
                      <Sparkles className="w-3 h-3 text-emerald-500 shrink-0" />
                    )}
                    <span>{opt.title}</span>
                  </span>
                  {selected && <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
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

      {poolCard && (
        <InlinePoolKeyCard
          item={poolCard}
          darkSurface={darkSurface}
          onRetry={handleRetryPoolCard}
          onDelete={handleDeletePoolCard}
          onDismiss={() => setPoolCard(null)}
        />
      )}

      {pruneCard && (
        <InlinePruneCard
          item={pruneCard}
          darkSurface={darkSurface}
          onUndo={() => {
            if (pruneUndoSettingsRef.current && applySettings) {
              latestSettingsRef.current = pruneUndoSettingsRef.current;
              applySettings(pruneUndoSettingsRef.current);
              pruneUndoSettingsRef.current = null;
              setPruneCard(null);
            }
          }}
          onRemoveKey={(entryId) => {
            const current = latestSettingsRef.current;
            if (current && applySettings) {
              const nextSettings = removeKeyFromPool(current, entryId);
              latestSettingsRef.current = nextSettings;
              applySettings(nextSettings);
            }
            setPruneCard((prev) =>
              prev
                ? {
                    ...prev,
                    reports: prev.reports.map((r) =>
                      r.entryId === entryId ? { ...r, keyRemoved: true, error: undefined } : r
                    ),
                  }
                : null
            );
          }}
          onDismiss={() => setPruneCard(null)}
        />
      )}

      {voiceNote && (
        <div className="mb-1.5 px-2 text-[10.5px] text-amber-500">{voiceNote}</div>
      )}

      <div className={`rounded-xl border transition-colors duration-200 px-3.5 pt-3 pb-2.5 space-y-2 ${shellCls}`}>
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
                handleComposerSubmit();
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
                className={`w-11 h-11 sm:w-8 sm:h-8 rounded-full flex items-center justify-center transition-colors duration-200 cursor-pointer shrink-0 disabled:opacity-40 ${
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
              className={`inline-flex items-center gap-1 px-2.5 min-h-[44px] sm:min-h-0 sm:h-8 rounded-full text-xs font-medium transition-colors duration-200 cursor-pointer whitespace-nowrap disabled:opacity-45 ${modeBtnCls}`}
              title="انتخاب یک هوش مصنوعی یا همکاری چند هوش مصنوعی"
            >
              <span>{activeModeMeta.shortLabel}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 opacity-70 transition-transform duration-200 ${modeOpen ? 'rotate-180' : ''}`}
              />
            </button>

            <button
              type="button"
              disabled={disabled}
              onClick={toggleVoice}
              aria-label={listening ? 'توقف ضبط صدا' : 'ورودی صوتی'}
              title={listening ? 'در حال گوش دادن...' : 'ورودی صوتی فارسی'}
              className={`w-11 h-11 sm:w-8 sm:h-8 rounded-full flex items-center justify-center transition-colors duration-200 cursor-pointer shrink-0 disabled:opacity-40 ${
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
                className="w-11 h-11 sm:w-8 sm:h-8 rounded-full flex items-center justify-center transition-colors duration-200 shrink-0 cursor-pointer bg-rose-600 hover:bg-rose-500 text-white"
              >
                <Square className="w-3 h-3 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSubmit}
                aria-label={submitLabel}
                title={submitLabel}
                className={`w-11 h-11 sm:w-8 sm:h-8 rounded-full flex items-center justify-center transition-colors duration-200 shrink-0 ${
                  canSubmit
                    ? 'bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white cursor-pointer'
                    : darkSurface
                    ? 'bg-white/[0.08] text-zinc-500 cursor-not-allowed'
                    : 'bg-zinc-200 text-zinc-400 dark:bg-white/[0.08] dark:text-zinc-500 cursor-not-allowed'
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
