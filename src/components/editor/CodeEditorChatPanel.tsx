'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Blocks,
  Check,
  CheckCheck,
  ChevronDown,
  Copy,
  FileCode2,
  FileDiff,
  Folder,
  Loader2,
  Map as MapIcon,
  RotateCcw,
  Sparkles,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import type { AISettings, ProjectData } from '@/types';
import { getEnabledEditorSkills } from '@/lib/editorSkills';
import {
  runCodeEditorApi,
  type AIAttemptTrace,
  type CodeEditorPipelineMode,
  type CodeEditorProposedEdit,
  type CodeEditorSpeedMode,
} from '@/lib/api';
import { computeLineDiff } from '@/lib/lineDiff';
import {
  UnifiedAIComposer,
  type ComposerModeOption,
} from '@/components/UnifiedAIComposer';

export interface EditorChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  edits?: CodeEditorProposedEdit[];
  referencedFiles?: string[];
  activeSkills?: string[];
  modelsUsed?: string[];
  attempts?: AIAttemptTrace[];
  pipelineMode?: CodeEditorPipelineMode;
  draftCount?: number;
  appliedPaths?: string[];
}

interface CodeEditorChatPanelProps {
  project: ProjectData;
  settings: AISettings;
  onChangeSettings?: (next: AISettings) => void;
  activeFilePath: string;
  activeFileContent: string;
  activeFolderPath?: string;
  activeFolderFiles?: string[];
  onClearFolder?: () => void;
  openFiles: string[];
  originalContents?: Record<string, string>;
  existingPaths?: string[];
  messages: EditorChatMessage[];
  onChangeMessages: (messages: EditorChatMessage[]) => void;
  onPreviewEdit: (edit: CodeEditorProposedEdit) => void;
  onApplyEdit: (messageId: string, edit: CodeEditorProposedEdit) => Promise<void>;
  onApplyAllEdits: (messageId: string, edits: CodeEditorProposedEdit[]) => Promise<void>;
  onOpenSkills?: () => void;
  pendingPrompt?: { title: string; prompt: string } | null;
  onPendingPromptConsumed?: () => void;
}

const EDITOR_MODE_OPTIONS: ComposerModeOption[] = [
  {
    id: 'fast',
    shortLabel: 'پیش‌فرض',
    title: 'تک AI (سریع)',
    desc: 'پاسخ فوری طبق اولویت تنظیمات، با جایگزینی خودکار',
    icon: 'fast',
  },
  {
    id: 'deep',
    shortLabel: 'دقیق',
    title: 'تک AI (دقیق و بازبینی‌شده)',
    desc: 'نگارش کد + بازبینی خودکار Clean Code و حذف تکرار',
    icon: 'deep',
  },
  {
    id: 'council',
    shortLabel: 'چند AI',
    title: 'چند AI همزمان',
    desc: 'مشارکت همزمان مدل‌های تیک‌خورده و ادغام بهترین نسخه',
    icon: 'multi',
  },
];

function makeMsgId(): string {
  return `ed_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function CodeBlockSnippet({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch (err) {
      console.warn('[CodeEditorChatPanel] clipboard copy failed:', err);
    }
  };

  return (
    <div
      dir="ltr"
      className="my-2 rounded-lg border border-white/[0.08] bg-[#0a0b0e] overflow-hidden"
    >
      <div className="flex items-center justify-between px-2.5 py-1 bg-[#111318] border-b border-white/[0.06] text-[10px] font-mono text-zinc-400">
        <span>{lang || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#00d294]" />
              <span className="text-[#00d294]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-2.5 overflow-x-auto text-[11px] leading-[1.55] font-mono text-zinc-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInlineCode(text: string, keyPrefix: string) {
  const parts = text.split(/(`[^`\n]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={`${keyPrefix}_${idx}`}
          dir="ltr"
          className="mx-0.5 px-1.5 py-0.5 rounded bg-white/[0.07] font-mono text-[10.5px] text-emerald-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={`${keyPrefix}_${idx}`}>{part}</span>;
  });
}

function FormattedMessageText({ content }: { content: string }) {
  const segments = useMemo(() => {
    const out: Array<{ type: 'text' | 'code'; content: string; lang?: string }> = [];
    const fenceRe = /```([A-Za-z0-9_+-]*)\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = fenceRe.exec(content)) !== null) {
      if (match.index > lastIndex) {
        out.push({ type: 'text', content: content.slice(lastIndex, match.index) });
      }
      out.push({ type: 'code', lang: match[1] || '', content: match[2].replace(/\n$/, '') });
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < content.length) {
      out.push({ type: 'text', content: content.slice(lastIndex) });
    }
    return out;
  }, [content]);

  return (
    <div className="space-y-1.5 break-words">
      {segments.map((seg, idx) =>
        seg.type === 'code' ? (
          <CodeBlockSnippet key={`c_${idx}`} lang={seg.lang || ''} code={seg.content} />
        ) : (
          <div key={`t_${idx}`} className="whitespace-pre-wrap">
            {renderInlineCode(seg.content, `i_${idx}`)}
          </div>
        )
      )}
    </div>
  );
}

interface ProposedEditCardProps {
  edit: CodeEditorProposedEdit;
  isNew: boolean;
  isApplied: boolean;
  isBusy: boolean;
  originalContent?: string;
  onPreview: () => void;
  onApply: () => void;
}

function ProposedEditCard({
  edit,
  isNew,
  isApplied,
  isBusy,
  originalContent,
  onPreview,
  onApply,
}: ProposedEditCardProps) {
  const stats = useMemo(() => {
    if (isNew) {
      const lines = edit.content ? edit.content.split('\n').length : 0;
      return { added: lines, removed: 0 };
    }
    if (typeof originalContent !== 'string') return null;
    if (originalContent.length + edit.content.length > 160_000) return null;
    const d = computeLineDiff(originalContent, edit.content);
    return { added: d.added, removed: d.removed };
  }, [edit.content, isNew, originalContent]);

  return (
    <div className="animate-panel-in rounded-xl border border-white/[0.07] bg-[#14151a] hover:border-white/[0.14] transition-colors p-2.5 space-y-2">
      <div className="space-y-1 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <FileCode2 className="w-3.5 h-3.5 text-[#00d294] shrink-0" />
            <code
              dir="ltr"
              className="font-mono text-[11px] font-medium text-zinc-100 truncate"
            >
              {edit.path}
            </code>
          </div>
          <div className="flex items-center gap-1.5 text-[10.5px] font-mono tabular-nums shrink-0">
            {isNew && <span className="font-sans text-[10px] text-[#00d294]">جدید</span>}
            {stats && (
              <>
                <span className="text-emerald-400">+{stats.added}</span>
                {stats.removed > 0 && <span className="text-rose-400">-{stats.removed}</span>}
              </>
            )}
          </div>
        </div>
        <p className="text-[10.5px] text-zinc-400 leading-5">{edit.summary}</p>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={onPreview}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/[0.09] hover:border-white/[0.2] bg-white/[0.02] hover:bg-white/[0.05] text-[10.5px] text-zinc-200 transition-colors cursor-pointer"
        >
          <FileDiff className="w-3 h-3 text-[#00d294]" />
          <span>مقایسه</span>
        </button>
        <button
          type="button"
          disabled={isApplied || isBusy}
          onClick={onApply}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-semibold transition-all cursor-pointer ${
            isApplied
              ? 'bg-emerald-500/12 text-emerald-300 border border-emerald-500/25'
              : 'bg-[#00d294] hover:opacity-90 text-[#09090b] disabled:opacity-50'
          }`}
        >
          {isBusy ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Check className="w-3 h-3" />
          )}
          <span>{isApplied ? 'اعمال شد' : isBusy ? 'در حال ذخیره...' : 'اعمال'}</span>
        </button>
      </div>
    </div>
  );
}

export function CodeEditorChatPanel({
  project,
  settings,
  onChangeSettings,
  activeFilePath,
  activeFileContent,
  activeFolderPath = '',
  activeFolderFiles = [],
  onClearFolder,
  openFiles,
  originalContents = {},
  existingPaths = [],
  messages,
  onChangeMessages,
  onPreviewEdit,
  onApplyEdit,
  onApplyAllEdits,
  onOpenSkills,
  pendingPrompt,
  onPendingPromptConsumed,
}: CodeEditorChatPanelProps) {
  const existingPathSet = useMemo(() => new Set(existingPaths), [existingPaths]);
  const enabledSkills = useMemo(
    () => getEnabledEditorSkills(project.editorSkills),
    [project.editorSkills]
  );
  const [input, setInput] = useState('');
  const [includeActiveFile, setIncludeActiveFile] = useState(true);
  const [autoApply, setAutoApply] = useState(false);
  const [speedMode, setSpeedMode] = useState<CodeEditorSpeedMode>(() => {
    const mode = settings.codingMultiMode || settings.multiModelMode;
    return mode === 'synthesize' ? 'council' : 'deep';
  });
  const [roadmapPickerOpen, setRoadmapPickerOpen] = useState(false);
  const [selectedRoadmapPrompt, setSelectedRoadmapPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [error, setError] = useState('');

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const roadmapStages = useMemo(() => {
    const list: Array<{ id: string; phaseTitle: string; title: string; prompt: string; done: boolean }> = [];
    for (const phase of project.roadmap?.phases || []) {
      for (const stage of phase.stages || []) {
        if (stage.prompt && stage.prompt.trim()) {
          list.push({
            id: stage.id,
            phaseTitle: phase.title,
            title: stage.title,
            prompt: stage.prompt,
            done: Boolean(stage.done),
          });
        }
      }
    }
    return list;
  }, [project.roadmap]);

  const sendingLabel =
    speedMode === 'council'
      ? 'در حال بررسی همزمان مدل‌ها و ادغام بهترین کد...'
      : speedMode === 'deep'
      ? 'در حال نگارش و بازبینی Clean Code...'
      : activeFolderPath
      ? `در حال تحلیل پوشه ${activeFolderPath}...`
      : 'در حال آماده‌سازی پاسخ و تغییرات...';

  useEffect(() => {
    if (activeFilePath) {
      setIncludeActiveFile(true);
    }
  }, [activeFilePath]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages.length, sending]);

  useEffect(() => {
    if (!pendingPrompt) return;
    setSelectedRoadmapPrompt(pendingPrompt.prompt);
    setInput(
      `این پرامپت از نقشه راه («${pendingPrompt.title}») را تمیز، بدون تکرار و آماده تولید روی پروژه اجرا کن:\n\n${pendingPrompt.prompt}`
    );
    onPendingPromptConsumed?.();
    textareaRef.current?.focus();
  }, [pendingPrompt, onPendingPromptConsumed]);

  const handleSelectMode = (nextId: string) => {
    const nextMode: CodeEditorSpeedMode =
      nextId === 'council' ? 'council' : nextId === 'deep' ? 'deep' : 'fast';
    setSpeedMode(nextMode);
    if (onChangeSettings) {
      const nextMulti = nextMode === 'council' ? 'synthesize' : 'failover';
      onChangeSettings({
        ...settings,
        codingMultiMode: nextMulti,
        multiModelMode: nextMulti,
      });
    }
  };

  const handleSend = async (customText?: string, roadmapPromptOverride?: string) => {
    const promptText = (customText ?? input).trim();
    if (!promptText || sending) return;

    setError('');
    setRoadmapPickerOpen(false);

    const userMsg: EditorChatMessage = {
      id: makeMsgId(),
      role: 'user',
      content: promptText,
    };
    const nextHistory = [...messages, userMsg];
    onChangeMessages(nextHistory);
    if (!customText) setInput('');
    setSending(true);

    try {
      const res = await runCodeEditorApi({
        settings,
        projectName: project.name,
        mainGoal: project.mainGoal,
        repoId: project.repoId,
        activeFilePath,
        activeFileContent,
        activeFolderPath: activeFolderPath || undefined,
        activeFolderFiles: activeFolderPath ? activeFolderFiles : undefined,
        includeActiveFile: activeFolderPath ? false : includeActiveFile,
        speedMode,
        deepReview: speedMode !== 'fast',
        openFiles,
        roadmap: project.roadmap,
        ideaItems: project.ideaItems,
        review: project.review,
        editorSkills: project.editorSkills,
        roadmapPrompt: roadmapPromptOverride || selectedRoadmapPrompt || undefined,
        history: nextHistory.map((m) => ({ role: m.role, content: m.content })),
      });

      const returnedEdits = res.edits || [];
      const assistantId = makeMsgId();
      const assistantMsg: EditorChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: res.reply,
        edits: returnedEdits,
        referencedFiles: res.referencedFiles || [],
        activeSkills: res.activeSkills || [],
        modelsUsed: res.modelsUsed || [],
        attempts: res.attempts || [],
        pipelineMode: res.pipelineMode,
        draftCount: res.draftCount,
        appliedPaths: [],
      };
      onChangeMessages([...nextHistory, assistantMsg]);
      setSelectedRoadmapPrompt('');

      if (autoApply && returnedEdits.length > 0) {
        setApplyingKey(`${assistantId}:__all__`);
        try {
          await onApplyAllEdits(assistantId, returnedEdits);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'اعمال خودکار تغییرات ناموفق بود.');
        } finally {
          setApplyingKey(null);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ارتباط با هوش مصنوعی کد ادیتور.');
    } finally {
      setSending(false);
    }
  };

  const handleApplyOne = async (msgId: string, edit: CodeEditorProposedEdit) => {
    const key = `${msgId}:${edit.path}`;
    setApplyingKey(key);
    try {
      await onApplyEdit(msgId, edit);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در اعمال تغییر روی فایل.');
    } finally {
      setApplyingKey(null);
    }
  };

  const handleApplyAll = async (msgId: string, edits: CodeEditorProposedEdit[]) => {
    setApplyingKey(`${msgId}:__all__`);
    try {
      await onApplyAllEdits(msgId, edits);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در اعمال تغییرات.');
    } finally {
      setApplyingKey(null);
    }
  };

  const placeholderText = activeFolderPath
    ? `سوال یا تغییر درباره پوشه «${activeFolderPath}»...`
    : activeFilePath && includeActiveFile
    ? `سوال یا تغییر درباره «${activeFilePath.split('/').pop()}»...`
    : 'تغییری بده، کد تمیزتر بساز یا هر چیزی بپرس...';

  const quickActions = [
    activeFilePath
      ? {
          label: 'تمیزسازی و حذف کدهای تکراری فایل فعال',
          prompt: `فایل ${activeFilePath} را طبق اصول Clean & DRY Code بدون تغییر رفتار، کوتاه‌تر، خواناتر و ایمن‌تر بازنویسی کن.`,
        }
      : {
          label: 'پیشنهاد ۳ بهبود فنی مهم پروژه',
          prompt: 'فایل‌های پروژه را بررسی کن و ۳ بهبود فنی مشخص با نام فایل‌ها پیشنهاد بده.',
        },
    {
      label: 'بررسی باگ‌ها، امنیت و حالت‌های مرزی',
      prompt: activeFilePath
        ? `فایل ${activeFilePath} را از نظر باگ، امنیت، تایپ‌های TypeScript و حالت‌های خطا بررسی و اصلاح کن.`
        : 'مهم‌ترین فایل‌های پروژه را از نظر باگ، امنیت و حالت‌های مرزی بررسی کن و اصلاحات لازم را اعمال کن.',
    },
    activeFolderPath
      ? {
          label: `تحلیل معماری پوشه ${activeFolderPath}`,
          prompt: `پوشه ${activeFolderPath} و ارتباط فایل‌هایش را دقیق توضیح بده و ایرادات ساختاری آن را مشخص کن.`,
        }
      : {
          label: 'بهبود خوانایی و ساختار ماژولار',
          prompt: 'ساختار ماژول‌ها و کامپوننت‌های اصلی پروژه را بررسی کن و برای تمیزتر شدن معماری یک تغییر عملی اعمال کن.',
        },
  ];

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0e0f13] text-zinc-100">
      {/* Minimal Header */}
      <div className="px-3.5 py-2.5 border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0 bg-[#101116]">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-[#00d294] shrink-0" />
          <span className="text-xs font-semibold text-zinc-100 whitespace-nowrap">
            AI Code Editor
          </span>
          {project.repoMeta && (
            <span dir="ltr" className="font-mono text-[10px] text-zinc-500 truncate">
              {project.repoMeta.owner}/{project.repoMeta.repo}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-pressed={autoApply}
            onClick={() => setAutoApply((v) => !v)}
            title="اعمال خودکار کدهای پیشنهادی روی ادیتور همراه با هایلایت و اسکرول نرم"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              autoApply
                ? 'bg-[#00d294]/15 text-[#00d294] border border-[#00d294]/35'
                : 'text-zinc-400 hover:text-zinc-200 border border-white/[0.07] hover:bg-white/[0.04]'
            }`}
          >
            <Zap className="w-3 h-3" />
            <span>اعمال خودکار</span>
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => onChangeMessages([])}
              title="شروع گفتگوی جدید"
              aria-label="شروع گفتگوی جدید"
              className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer shrink-0 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Live transparency strip: what AI Code Editor is currently using */}
      <div className="px-3.5 py-1.5 border-b border-white/[0.05] bg-[#0c0d11] flex items-center justify-between gap-2 text-[10.5px] shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 text-zinc-400">
          <Blocks className="w-3 h-3 text-[#00d294] shrink-0" />
          <span className="truncate">
            {enabledSkills.length > 0
              ? `فعال: ${enabledSkills.map((s) => s.name).join(' · ')}`
              : 'اسکیلی متصل نیست · Smart Chunking و کش LRU فعال'}
          </span>
        </div>
        {onOpenSkills && (
          <button
            type="button"
            onClick={onOpenSkills}
            className="text-[10.5px] font-medium text-[#00d294] hover:underline cursor-pointer whitespace-nowrap shrink-0"
          >
            مدیریت اسکیل‌ها
          </button>
        )}
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-3 py-3.5 space-y-3.5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col justify-center px-2 py-6 space-y-5">
            <div className="space-y-1.5 text-center">
              <div className="w-9 h-9 mx-auto rounded-xl bg-[#00d294]/10 border border-[#00d294]/25 flex items-center justify-center">
                <Wand2 className="w-4 h-4 text-[#00d294]" />
              </div>
              <p className="text-[13px] font-semibold text-zinc-100">
                آماده تولید و اصلاح مستقیم کد
              </p>
              <p className="text-[11px] text-zinc-500 leading-5 max-w-[270px] mx-auto">
                فایل یا پوشه را از پنل فایل‌ها انتخاب کن تا تغییرات دقیق، بدون تکرار و با دیف‌ویور روان روی ادیتور اعمال شوند.
              </p>
            </div>

            <div className="space-y-1.5">
              {quickActions.map((act) => (
                <button
                  key={act.label}
                  type="button"
                  disabled={sending}
                  onClick={() => void handleSend(act.prompt)}
                  className="w-full text-right px-3 py-2.5 rounded-xl border border-white/[0.06] bg-[#14151a] hover:bg-[#191b22] hover:border-white/[0.12] text-[11.5px] text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer"
                >
                  {act.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const metaParts: string[] = [];
            if (msg.role === 'assistant') {
              if (msg.pipelineMode === 'multi_ai_council') {
                metaParts.push(`ادغام‌شده از ${msg.draftCount || msg.modelsUsed?.length || 2} AI`);
              } else if (msg.pipelineMode === 'single_ai_refined') {
                metaParts.push('بازبینی‌شده در ۲ مرحله');
              }
              if (msg.attempts && msg.attempts.some((a) => !a.ok)) {
                metaParts.push('جایگزینی خودکار انجام شد');
              }
              if (msg.referencedFiles && msg.referencedFiles.length > 0) {
                metaParts.push(`${msg.referencedFiles.length} فایل بررسی شد`);
              }
              if (msg.activeSkills && msg.activeSkills.length > 0) {
                metaParts.push(`اسکیل: ${msg.activeSkills.join('، ')}`);
              }
            }

            return (
              <div
                key={msg.id}
                className={`animate-panel-in text-xs leading-6 ${
                  msg.role === 'user'
                    ? 'rounded-2xl bg-[#1c1d24] border border-white/[0.07] text-zinc-100 px-3.5 py-2.5 mr-4'
                    : 'text-zinc-200 px-1 space-y-2.5'
                }`}
              >
                {msg.role === 'assistant' ? (
                  <FormattedMessageText content={msg.content} />
                ) : (
                  <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                )}

                {metaParts.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-zinc-500 tabular-nums">
                    {metaParts.map((part, idx) => (
                      <span key={part} className="inline-flex items-center gap-1.5">
                        {idx > 0 && <span aria-hidden="true">·</span>}
                        <span>{part}</span>
                      </span>
                    ))}
                  </div>
                )}

                {msg.edits && msg.edits.length > 0 && (
                  <div className="space-y-2 pt-2.5 border-t border-white/[0.06]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#00d294] tabular-nums">
                        {msg.edits.length} تغییر آماده اعمال
                      </span>
                      {msg.edits.length > 1 && (
                        <button
                          type="button"
                          disabled={applyingKey !== null}
                          onClick={() => void handleApplyAll(msg.id, msg.edits || [])}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-[#09090b] text-[10.5px] font-semibold transition-opacity cursor-pointer"
                        >
                          <CheckCheck className="w-3 h-3" />
                          <span>اعمال همه</span>
                        </button>
                      )}
                    </div>

                    {msg.edits.map((edit) => {
                      const isApplied = (msg.appliedPaths || []).includes(edit.path);
                      const isBusy =
                        applyingKey === `${msg.id}:${edit.path}` ||
                        applyingKey === `${msg.id}:__all__`;
                      const isNew = existingPaths.length > 0 && !existingPathSet.has(edit.path);
                      return (
                        <ProposedEditCard
                          key={edit.path}
                          edit={edit}
                          isNew={isNew}
                          isApplied={isApplied}
                          isBusy={isBusy}
                          originalContent={originalContents[edit.path]}
                          onPreview={() => onPreviewEdit(edit)}
                          onApply={() => void handleApplyOne(msg.id, edit)}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}

        {sending && (
          <div className="animate-panel-in flex items-center gap-2 px-2 py-1.5 text-xs text-zinc-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00d294] shrink-0" />
            <span>{sendingLabel}</span>
          </div>
        )}
      </div>

      {error && (
        <div className="mx-3 mb-2 px-3 py-2 rounded-xl border border-rose-500/30 bg-rose-950/35 text-[11px] text-rose-200 leading-5">
          {error}
        </div>
      )}

      {/* Shared Unified Composer */}
      <div className="px-3 pb-3 pt-1 shrink-0">
        <UnifiedAIComposer
          darkSurface
          value={input}
          onChange={setInput}
          onSubmit={() => void handleSend()}
          placeholder={placeholderText}
          loading={sending}
          modeOptions={EDITOR_MODE_OPTIONS}
          selectedMode={speedMode}
          onSelectMode={handleSelectMode}
          settings={settings}
          onChangeSettings={onChangeSettings}
          textareaRef={textareaRef}
          topSlot={
            activeFolderPath ? (
              <div className="flex items-center gap-1.5 text-[11px] text-[#00d294]">
                <Folder className="w-3.5 h-3.5 shrink-0" />
                <code dir="ltr" className="font-mono truncate">
                  {activeFolderPath}
                </code>
                <span className="text-zinc-500 tabular-nums shrink-0">
                  ({activeFolderFiles.length} فایل)
                </span>
                {onClearFolder && (
                  <button
                    type="button"
                    onClick={onClearFolder}
                    aria-label="لغو انتخاب پوشه"
                    className="p-0.5 rounded hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-100 cursor-pointer shrink-0 mr-auto"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ) : undefined
          }
          plusMenuContent={(closeMenu) => (
            <div className="space-y-1">
              {activeFilePath && (
                <label className="flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-white/[0.05] cursor-pointer text-[11px] select-none">
                  <input
                    type="checkbox"
                    checked={includeActiveFile}
                    onChange={(e) => setIncludeActiveFile(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#00d294] rounded cursor-pointer shrink-0"
                  />
                  <FileCode2 className="w-3.5 h-3.5 text-[#00d294] shrink-0" />
                  <span className="text-zinc-300 shrink-0">فایل فعال:</span>
                  <code dir="ltr" className="font-mono text-zinc-100 truncate">
                    {activeFilePath}
                  </code>
                </label>
              )}

              <div className={`${activeFilePath ? 'border-t border-white/[0.06] pt-1' : ''} space-y-0.5`}>
                {activeFolderPath && (
                  <>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => {
                        closeMenu();
                        void handleSend(
                          `پوشه ${activeFolderPath} و فایل‌هایش دقیقاً چیکار می‌کنند؟`
                        );
                      }}
                      className="w-full text-right px-2.5 py-1.5 rounded-xl hover:bg-white/[0.06] text-[11px] text-[#00d294] cursor-pointer"
                    >
                      توضیح پوشه انتخاب‌شده
                    </button>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => {
                        closeMenu();
                        void handleSend(
                          `فایل‌های داخل پوشه ${activeFolderPath} را از نظر Clean Code، باگ و امنیت بررسی و در صورت نیاز تمیزتر کن.`
                        );
                      }}
                      className="w-full text-right px-2.5 py-1.5 rounded-xl hover:bg-white/[0.06] text-[11px] text-zinc-200 cursor-pointer"
                    >
                      بهبود و تمیزسازی این پوشه
                    </button>
                  </>
                )}

                {activeFilePath && !activeFolderPath && (
                  <>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => {
                        closeMenu();
                        void handleSend(
                          `دقیق و خلاصه توضیح بده فایل ${activeFilePath} چیکار می‌کنه؟`
                        );
                      }}
                      className="w-full text-right px-2.5 py-1.5 rounded-xl hover:bg-white/[0.06] text-[11px] text-zinc-200 cursor-pointer"
                    >
                      این فایل چیکار می‌کنه؟
                    </button>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => {
                        closeMenu();
                        void handleSend(
                          `فایل ${activeFilePath} را تمیزسازی (Clean & DRY Code)، ایمن و خواناتر بازنویسی کن.`
                        );
                      }}
                      className="w-full text-right px-2.5 py-1.5 rounded-xl hover:bg-white/[0.06] text-[11px] text-zinc-200 cursor-pointer"
                    >
                      تمیزسازی و بهبود کد فایل فعال
                    </button>
                  </>
                )}

                <button
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    closeMenu();
                    void handleSend(
                      'فایل‌های پروژه را بررسی کن و ۳ بهبود فنی مشخص با نام فایل‌ها پیشنهاد بده.'
                    );
                  }}
                  className="w-full text-right px-2.5 py-1.5 rounded-xl hover:bg-white/[0.06] text-[11px] text-zinc-200 cursor-pointer"
                >
                  پیشنهاد توسعه پروژه
                </button>

                {roadmapStages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setRoadmapPickerOpen((v) => !v)}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.06] text-[11px] text-[#00d294] cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <MapIcon className="w-3.5 h-3.5" />
                      <span>انتخاب پرامپت از نقشه راه</span>
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        roadmapPickerOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                )}
              </div>

              {roadmapPickerOpen && roadmapStages.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#0e0f13] divide-y divide-white/[0.06]">
                  {roadmapStages.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        closeMenu();
                        setRoadmapPickerOpen(false);
                        setSelectedRoadmapPrompt(st.prompt);
                        setInput(
                          `این پرامپت از نقشه راه («${st.title}») را پیاده‌سازی کن:\n\n${st.prompt}`
                        );
                        textareaRef.current?.focus();
                      }}
                      className="w-full px-2.5 py-2 text-right hover:bg-white/[0.05] cursor-pointer space-y-0.5"
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-200">
                        {st.done && <Check className="w-3 h-3 text-[#00d294] shrink-0" />}
                        <span className="truncate">{st.title}</span>
                      </div>
                      <div className="text-[10px] text-zinc-500 truncate">{st.phaseTitle}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        />
      </div>
    </div>
  );
}
