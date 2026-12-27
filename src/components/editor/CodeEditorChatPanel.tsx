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
  ImagePlus,
  Loader2,
  Map as MapIcon,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Wand2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type { AISettings, ChatAttachment, ProjectData } from '@/types';
import { getEnabledEditorSkills } from '@/lib/editorSkills';
import { extractFilesFromClipboard, readFilesAsAttachments } from '@/lib/attachments';
import {
  AttachmentPreviewStrip,
  MessageAttachments,
} from '@/components/ChatAttachmentBar';
import {
  isAbortError,
  runCodeEditorApi,
  type AIAttemptTrace,
  type CodeEditorGeneratedImage,
  type CodeEditorPipelineMode,
  type CodeEditorProposedDelete,
  type CodeEditorProposedEdit,
  type CodeEditorSpeedMode,
} from '@/lib/api';
import { computeLineDiff } from '@/lib/lineDiff';
import {
  UnifiedAIComposer,
  type ComposerModeOption,
} from '@/components/UnifiedAIComposer';
import { buildStagePrompt, findNextUndoneStage } from './EditorRoadmapPanel';
import { buildIssuePrompt, findNextOpenIssue } from './EditorReviewPanel';

export interface ActiveStageMeta {
  phaseId: string;
  stageId: string;
  title: string;
}

export interface ActiveIssueMeta {
  kind: 'review_issue' | 'design_issue' | 'backend_section';
  id: string;
  title: string;
}

export interface EditorChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachment[];
  edits?: CodeEditorProposedEdit[];
  deletes?: CodeEditorProposedDelete[];
  generatedImages?: CodeEditorGeneratedImage[];
  imageErrors?: Array<{ path: string; error: string }>;
  referencedFiles?: string[];
  activeSkills?: string[];
  modelsUsed?: string[];
  attempts?: AIAttemptTrace[];
  pipelineMode?: CodeEditorPipelineMode;
  draftCount?: number;
  appliedPaths?: string[];
  deletedPaths?: string[];
  stageMeta?: ActiveStageMeta;
  stageCompleted?: boolean;
  issueMeta?: ActiveIssueMeta;
  issueResolved?: boolean;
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
  onDeleteEntry?: (messageId: string, item: CodeEditorProposedDelete) => Promise<void>;
  onDeleteAllEntries?: (messageId: string, items: CodeEditorProposedDelete[]) => Promise<void>;
  onOpenSkills?: () => void;
  onOpenImageGenerator?: () => void;
  onOpenGeneratedFile?: (path: string) => void;
  onOpenPreview?: () => void;
  onFilesMutated?: () => void;
  pendingPrompt?: {
    title: string;
    prompt: string;
    phaseId?: string;
    stageId?: string;
    issueId?: string;
    designIssueId?: string;
    backendSectionId?: string;
  } | null;
  onPendingPromptConsumed?: () => void;
  onActiveStageChange?: (stage: ActiveStageMeta | null) => void;
  onStageCompleted?: (messageId: string, stage: ActiveStageMeta, note: string) => void;
  onActiveIssueChange?: (issue: ActiveIssueMeta | null) => void;
  onIssueResolved?: (messageId: string, issue: ActiveIssueMeta, note: string) => void;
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

function GeneratedImageCard({
  img,
  onOpen,
}: {
  img: CodeEditorGeneratedImage;
  onOpen?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopyTag = async () => {
    const safeAlt = (img.alt || img.prompt || img.path).replace(/"/g, '&quot;').slice(0, 80);
    const tag = `<img src="${img.path}" alt="${safeAlt}" class="w-full rounded-xl object-cover" />`;
    try {
      await navigator.clipboard.writeText(tag);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#14151a] overflow-hidden">
      <button
        type="button"
        onClick={onOpen}
        className="w-full block bg-[#09090b] overflow-hidden cursor-pointer group"
        title="باز کردن فایل تصویر"
      >
        <img
          src={img.rawUrl}
          alt={img.alt || img.path}
          className="w-full h-32 object-cover group-hover:scale-[1.02] transition-transform"
        />
      </button>
      <div className="px-2.5 py-2 flex items-center justify-between gap-2 text-[10.5px]">
        <div className="min-w-0">
          <code dir="ltr" className="block font-mono text-zinc-200 truncate">
            {img.path}
          </code>
          <span className="text-[10px] text-zinc-500 tabular-nums">
            {img.aspectRatio} · {Math.max(1, Math.round(img.size / 1024))} KB
          </span>
        </div>
        <button
          type="button"
          onClick={() => void handleCopyTag()}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-white/[0.09] hover:border-[#00d294]/40 text-zinc-300 hover:text-white cursor-pointer shrink-0"
          title="کپی تگ <img>"
        >
          {copied ? (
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
  onDeleteEntry,
  onDeleteAllEntries,
  onOpenSkills,
  onOpenImageGenerator,
  onOpenGeneratedFile,
  onOpenPreview,
  onFilesMutated,
  pendingPrompt,
  onPendingPromptConsumed,
  onActiveStageChange,
  onStageCompleted,
  onActiveIssueChange,
  onIssueResolved,
}: CodeEditorChatPanelProps) {
  const existingPathSet = useMemo(() => new Set(existingPaths), [existingPaths]);
  const enabledSkills = useMemo(
    () => getEnabledEditorSkills(project.editorSkills),
    [project.editorSkills]
  );
  const [input, setInput] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [isDragOverChat, setIsDragOverChat] = useState(false);
  const [includeActiveFile, setIncludeActiveFile] = useState(true);
  const [autoApply, setAutoApply] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('masirsaz_editor_auto_apply');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('masirsaz_editor_auto_apply', String(autoApply));
    } catch {
      // Ignore storage quota errors
    }
  }, [autoApply]);
  const [speedMode, setSpeedMode] = useState<CodeEditorSpeedMode>(() => {
    const mode = settings.codingMultiMode || settings.multiModelMode;
    return mode === 'synthesize' ? 'council' : 'deep';
  });
  const [roadmapPickerOpen, setRoadmapPickerOpen] = useState(false);
  const [selectedRoadmapPrompt, setSelectedRoadmapPrompt] = useState('');
  const [activeStage, setActiveStage] = useState<ActiveStageMeta | null>(null);
  const [activeIssue, setActiveIssue] = useState<ActiveIssueMeta | null>(null);
  const [sending, setSending] = useState(false);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [stoppedNote, setStoppedNote] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setSending(false);
    setError('');
    setStoppedNote('ارسال متوقف شد. هر زمان خواستید می‌توانید با یک کلیک دوباره ارسال کنید.');
  };

  const handleCopyUserMessage = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedMsgId(msgId);
    window.setTimeout(() => {
      setCopiedMsgId((prev) => (prev === msgId ? null : prev));
    }, 1800);
  };
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    onActiveStageChange?.(activeStage);
  }, [activeStage, onActiveStageChange]);

  useEffect(() => {
    onActiveIssueChange?.(activeIssue);
  }, [activeIssue, onActiveIssueChange]);

  const roadmapStages = useMemo(() => {
    const list: Array<{
      id: string;
      phaseId: string;
      phaseTitle: string;
      title: string;
      prompt: string;
      done: boolean;
    }> = [];
    for (const phase of project.roadmap?.phases || []) {
      for (const stage of phase.stages || []) {
        if (stage.prompt && stage.prompt.trim()) {
          list.push({
            id: stage.id,
            phaseId: phase.id,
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
    if (pendingPrompt.phaseId && pendingPrompt.stageId) {
      setSelectedRoadmapPrompt(pendingPrompt.prompt);
      setActiveStage({
        phaseId: pendingPrompt.phaseId,
        stageId: pendingPrompt.stageId,
        title: pendingPrompt.title,
      });
      setActiveIssue(null);
      setInput(
        `این پرامپت از نقشه راه («${pendingPrompt.title}») را تمیز، بدون تکرار و آماده تولید روی پروژه اجرا کن:\n\n${pendingPrompt.prompt}`
      );
    } else if (pendingPrompt.issueId) {
      setSelectedRoadmapPrompt('');
      setActiveStage(null);
      setActiveIssue({
        kind: 'review_issue',
        id: pendingPrompt.issueId,
        title: pendingPrompt.title,
      });
      setInput(pendingPrompt.prompt);
    } else if (pendingPrompt.designIssueId) {
      setSelectedRoadmapPrompt('');
      setActiveStage(null);
      setActiveIssue({
        kind: 'design_issue',
        id: pendingPrompt.designIssueId,
        title: pendingPrompt.title,
      });
      setInput(
        `این اصلاح استایل و رسپانسیو («${pendingPrompt.title}») را تمیز و دقیق روی پروژه اعمال کن:\n\n${pendingPrompt.prompt}`
      );
    } else if (pendingPrompt.backendSectionId) {
      setSelectedRoadmapPrompt('');
      setActiveStage(null);
      setActiveIssue({
        kind: 'backend_section',
        id: pendingPrompt.backendSectionId,
        title: pendingPrompt.title,
      });
      setInput(
        `این بخش بک‌اند («${pendingPrompt.title}») را کامل پیاده‌سازی و متصل کن:\n\n${pendingPrompt.prompt}`
      );
    } else {
      setSelectedRoadmapPrompt(pendingPrompt.prompt);
      setActiveStage(null);
      setActiveIssue(null);
      setInput(
        `این پرامپت («${pendingPrompt.title}») را تمیز، بدون تکرار و آماده تولید روی پروژه اجرا کن:\n\n${pendingPrompt.prompt}`
      );
    }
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

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = extractFilesFromClipboard(e.clipboardData);
    if (pastedFiles.length === 0) return;
    e.preventDefault();
    const { attachments: nextAtts, errors } = await readFilesAsAttachments(
      pastedFiles,
      pendingAttachments.length
    );
    if (errors.length > 0) setError(errors[0]);
    if (nextAtts.length > 0) {
      setPendingAttachments((prev) => [...prev, ...nextAtts]);
    }
  };

  const handleDropFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    const { attachments: nextAtts, errors } = await readFilesAsAttachments(
      files,
      pendingAttachments.length
    );
    if (errors.length > 0) setError(errors[0]);
    if (nextAtts.length > 0) {
      setPendingAttachments((prev) => [...prev, ...nextAtts]);
    }
  };

  const executeEditorRequest = async (params: {
    baseHistory: EditorChatMessage[];
    apiHistory: EditorChatMessage[];
    afterIndex?: number;
    roadmapPromptOverride?: string;
    boundStage: ActiveStageMeta | null;
    boundIssue: ActiveIssueMeta | null;
    clearActiveBindings: boolean;
  }) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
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
        roadmapPrompt: params.roadmapPromptOverride || selectedRoadmapPrompt || undefined,
        signal: controller.signal,
        history: params.apiHistory.map((m) => ({
          role: m.role,
          content: m.content,
          attachments: m.attachments,
        })),
      });
      if (controller.signal.aborted) return;

      const returnedEdits = res.edits || [];
      const returnedDeletes = res.deletes || [];
      const returnedImages = res.generatedImages || [];
      const returnedImageErrors = res.imageErrors || [];
      const assistantId = makeMsgId();
      const assistantMsg: EditorChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: res.reply,
        edits: returnedEdits,
        deletes: returnedDeletes,
        generatedImages: returnedImages,
        imageErrors: returnedImageErrors,
        referencedFiles: res.referencedFiles || [],
        activeSkills: res.activeSkills || [],
        modelsUsed: res.modelsUsed || [],
        attempts: res.attempts || [],
        pipelineMode: res.pipelineMode,
        draftCount: res.draftCount,
        appliedPaths: [],
        deletedPaths: [],
        stageMeta: params.boundStage || undefined,
        issueMeta: params.boundIssue || undefined,
      };
      const updatedHistory =
        params.afterIndex === undefined || params.afterIndex >= params.baseHistory.length - 1
          ? [...params.baseHistory, assistantMsg]
          : [
              ...params.baseHistory.slice(0, params.afterIndex + 1),
              assistantMsg,
              ...params.baseHistory.slice(params.afterIndex + 1),
            ];
      onChangeMessages(updatedHistory);
      setSelectedRoadmapPrompt('');
      if (params.boundStage && params.clearActiveBindings) {
        setActiveStage(null);
      }
      if (params.boundIssue && params.clearActiveBindings) {
        setActiveIssue(null);
      }

      if (returnedImages.length > 0) {
        onFilesMutated?.();
      }

      if (autoApply && returnedEdits.length > 0) {
        setApplyingKey(`${assistantId}:__all__`);
        try {
          await onApplyAllEdits(assistantId, returnedEdits);
          if (params.boundStage && onStageCompleted) {
            onStageCompleted(
              assistantId,
              params.boundStage,
              `فایل‌ها ایجاد و ذخیره شدند (${returnedEdits.length} فایل)`
            );
          }
          if (params.boundIssue && onIssueResolved) {
            onIssueResolved(
              assistantId,
              params.boundIssue,
              `تغییرات اصلاحی اعمال و ذخیره شدند (${returnedEdits.length} فایل)`
            );
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'اعمال خودکار تغییرات ناموفق بود.');
        } finally {
          setApplyingKey(null);
        }
      } else if (returnedEdits.length === 0 && returnedImages.length > 0) {
        if (params.boundStage && onStageCompleted) {
          onStageCompleted(
            assistantId,
            params.boundStage,
            `تصاویر مورد نیاز تولید و ذخیره شدند (${returnedImages.length} فایل)`
          );
        }
        if (params.boundIssue && onIssueResolved) {
          onIssueResolved(
            assistantId,
            params.boundIssue,
            `تصاویر اصلاحی تولید و ذخیره شدند (${returnedImages.length} فایل)`
          );
        }
      }

      if (autoApply && returnedDeletes.length > 0 && onDeleteAllEntries) {
        setApplyingKey(`${assistantId}:__del_all__`);
        try {
          await onDeleteAllEntries(assistantId, returnedDeletes);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'حذف خودکار فایل‌ها ناموفق بود.');
        } finally {
          setApplyingKey(null);
        }
      }
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) {
        setStoppedNote('ارسال متوقف شد. هر زمان خواستید می‌توانید با یک کلیک دوباره ارسال کنید.');
      } else {
        setError(err instanceof Error ? err.message : 'خطا در ارتباط با هوش مصنوعی کد ادیتور.');
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setSending(false);
    }
  };

  const handleSend = async (
    customText?: string,
    roadmapPromptOverride?: string,
    stageOverride?: ActiveStageMeta | null,
    issueOverride?: ActiveIssueMeta | null
  ) => {
    const rawText = (customText ?? input).trim();
    const currentAttachments = customText ? [] : pendingAttachments;
    if ((!rawText && currentAttachments.length === 0) || sending) return;
    const promptText =
      rawText || 'تصویر یا فایل پیوست‌شده را دقیق بررسی کن و تغییرات یا کد لازم را اعمال کن.';
    const boundStage = stageOverride !== undefined ? stageOverride : customText ? null : activeStage;
    const boundIssue = issueOverride !== undefined ? issueOverride : customText ? null : activeIssue;

    setError('');
    setStoppedNote('');
    setRoadmapPickerOpen(false);

    const userMsg: EditorChatMessage = {
      id: makeMsgId(),
      role: 'user',
      content: promptText,
      attachments: currentAttachments.length > 0 ? currentAttachments : undefined,
    };
    const nextHistory = [...messages, userMsg];
    onChangeMessages(nextHistory);
    if (!customText) {
      setInput('');
      setPendingAttachments([]);
    }

    await executeEditorRequest({
      baseHistory: nextHistory,
      apiHistory: nextHistory,
      roadmapPromptOverride,
      boundStage,
      boundIssue,
      clearActiveBindings: !customText,
    });
  };

  const handleRetryMessage = async (msgIndex: number) => {
    if (sending) return;
    const target = messages[msgIndex];
    if (!target || target.role !== 'user') return;
    setError('');
    setStoppedNote('');

    await executeEditorRequest({
      baseHistory: messages,
      apiHistory: messages.slice(0, msgIndex + 1),
      afterIndex: msgIndex,
      boundStage: activeStage,
      boundIssue: activeIssue,
      clearActiveBindings: false,
    });
  };

  const lastUnansweredUserIndex = (() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.role === 'user' && (i === messages.length - 1 || messages[i + 1]?.role === 'user')) {
        return i;
      }
      if (m.role === 'assistant') break;
    }
    return -1;
  })();

  const handleApplyOne = async (msgId: string, edit: CodeEditorProposedEdit) => {
    const key = `${msgId}:${edit.path}`;
    setApplyingKey(key);
    try {
      await onApplyEdit(msgId, edit);
      const targetMsg = messages.find((m) => m.id === msgId);
      const applied = new Set(targetMsg?.appliedPaths || []);
      applied.add(edit.path);
      const totalEdits = targetMsg?.edits || [];
      const allApplied = totalEdits.length > 0 && totalEdits.every((e) => applied.has(e.path));
      if (allApplied) {
        if (targetMsg?.stageMeta && !targetMsg.stageCompleted && onStageCompleted) {
          onStageCompleted(
            msgId,
            targetMsg.stageMeta,
            `تمام فایل‌های این مرحله اعمال شدند (${totalEdits.length} فایل)`
          );
        }
        if (targetMsg?.issueMeta && !targetMsg.issueResolved && onIssueResolved) {
          onIssueResolved(
            msgId,
            targetMsg.issueMeta,
            `تمام تغییرات این مورد اعمال شدند (${totalEdits.length} فایل)`
          );
        }
      }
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
      const targetMsg = messages.find((m) => m.id === msgId);
      if (targetMsg?.stageMeta && !targetMsg.stageCompleted && onStageCompleted) {
        onStageCompleted(
          msgId,
          targetMsg.stageMeta,
          `تمام فایل‌های این مرحله اعمال شدند (${edits.length} فایل)`
        );
      }
      if (targetMsg?.issueMeta && !targetMsg.issueResolved && onIssueResolved) {
        onIssueResolved(
          msgId,
          targetMsg.issueMeta,
          `تمام تغییرات این مورد اعمال شدند (${edits.length} فایل)`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در اعمال تغییرات.');
    } finally {
      setApplyingKey(null);
    }
  };

  const handleDeleteOne = async (msgId: string, item: CodeEditorProposedDelete) => {
    if (!onDeleteEntry) return;
    setApplyingKey(`${msgId}:del:${item.path}`);
    try {
      await onDeleteEntry(msgId, item);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف فایل یا پوشه.');
    } finally {
      setApplyingKey(null);
    }
  };

  const handleDeleteAll = async (msgId: string, items: CodeEditorProposedDelete[]) => {
    if (!onDeleteAllEntries) return;
    setApplyingKey(`${msgId}:__del_all__`);
    try {
      await onDeleteAllEntries(msgId, items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف فایل‌ها.');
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
    {
      label: 'ساخت یک وبسایت کامل با تصاویر اختصاصی AI',
      prompt:
        'یک وبسایت مدرن، واکنش‌گرا، فارسی (RTL با فونت Vazirmatn) و کاملاً آماده تولید بساز که شامل index.html، styles.css، app.js و حداقل ۲ تصویر اختصاصی تولیدشده با AI در پوشه images/ باشد. از مسیرهای نسبی بدون اسلش ابتدایی استفاده کن.',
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
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsDragOverChat(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDragOverChat(false);
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          setIsDragOverChat(false);
          void handleDropFiles(e.dataTransfer.files);
        }
      }}
      className={`relative flex flex-col h-full min-h-0 bg-[#0e0f13] text-zinc-100 ${
        isDragOverChat ? 'ring-2 ring-inset ring-[#00d294]/60' : ''
      }`}
    >
      {isDragOverChat && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-[#09090b]/80 backdrop-blur-[1px] text-xs font-semibold text-[#00d294]">
          تصویر یا فایل را رها کنید تا پیوست پیام شود
        </div>
      )}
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
          messages.map((msg, msgIdx) => {
            const isUser = msg.role === 'user';
            const isUnanswered =
              isUser &&
              !sending &&
              (msgIdx === messages.length - 1 || messages[msgIdx + 1]?.role === 'user');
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
                  isUser
                    ? 'rounded-2xl bg-[#1c1d24] border border-white/[0.07] text-zinc-100 px-3.5 py-2.5 mr-4 space-y-2'
                    : 'text-zinc-200 px-1 space-y-2.5'
                }`}
              >
                {isUser && msg.attachments && msg.attachments.length > 0 && (
                  <MessageAttachments attachments={msg.attachments} onDarkBubble />
                )}
                {msg.role === 'assistant' ? (
                  <FormattedMessageText content={msg.content} />
                ) : (
                  <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                )}

                {isUser && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => void handleCopyUserMessage(msg.id, msg.content)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.08] text-[10px] text-zinc-300 hover:text-white transition-colors cursor-pointer"
                    >
                      {copiedMsgId === msg.id ? (
                        <>
                          <Check className="w-3 h-3 text-[#00d294]" />
                          <span className="text-[#00d294]">کپی شد</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>کپی</span>
                        </>
                      )}
                    </button>
                    {isUnanswered && (
                      <button
                        type="button"
                        onClick={() => void handleRetryMessage(msgIdx)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-[#00d294]/35 bg-[#00d294]/10 hover:bg-[#00d294]/20 text-[10px] font-medium text-[#00d294] transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>ارسال مجدد</span>
                      </button>
                    )}
                  </div>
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

                {msg.generatedImages && msg.generatedImages.length > 0 && (
                  <div className="space-y-2 pt-2.5 border-t border-white/[0.06]">
                    <div className="text-[11px] font-semibold text-[#00d294] tabular-nums">
                      {msg.generatedImages.length} تصویر تولید و در پروژه ذخیره شد
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {msg.generatedImages.map((img) => (
                        <GeneratedImageCard
                          key={`${msg.id}_${img.path}`}
                          img={img}
                          onOpen={() => onOpenGeneratedFile?.(img.path)}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {msg.imageErrors && msg.imageErrors.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-950/30 px-2.5 py-2 text-[10.5px] text-amber-200 space-y-1">
                    {msg.imageErrors.map((ie, idx) => (
                      <div key={`${msg.id}_ie_${idx}`}>
                        <code dir="ltr" className="font-mono text-amber-100">
                          {ie.path}
                        </code>
                        : {ie.error}
                      </div>
                    ))}
                  </div>
                )}

                {msg.edits && msg.edits.length > 0 && (
                  <div className="space-y-2 pt-2.5 border-t border-white/[0.06]">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-semibold text-[#00d294] tabular-nums">
                        {msg.edits.length} تغییر آماده اعمال
                      </span>
                      <div className="flex items-center gap-1.5">
                        {onOpenPreview &&
                          msg.edits.some((e) => /\.html?$/i.test(e.path)) && (
                            <button
                              type="button"
                              onClick={onOpenPreview}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#00d294]/40 bg-[#00d294]/10 hover:bg-[#00d294]/20 text-[#00d294] text-[10.5px] font-semibold transition-colors cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              <span>باز کردن پیش‌نمایش زنده</span>
                            </button>
                          )}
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

                {msg.role === 'assistant' && msg.deletes && msg.deletes.length > 0 && (
                  <div className="space-y-2 pt-2.5 border-t border-white/[0.06]">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-400 tabular-nums">
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{msg.deletes.length} مورد برای حذف کامل</span>
                      </span>
                      {msg.deletes.length > 1 && onDeleteAllEntries && (
                        <button
                          type="button"
                          disabled={applyingKey !== null}
                          onClick={() => void handleDeleteAll(msg.id, msg.deletes || [])}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-[10.5px] font-semibold transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>حذف همه</span>
                        </button>
                      )}
                    </div>

                    {msg.deletes.map((item) => {
                      const isDeleted = (msg.deletedPaths || []).includes(item.path);
                      const isBusy =
                        applyingKey === `${msg.id}:del:${item.path}` ||
                        applyingKey === `${msg.id}:__del_all__`;
                      return (
                        <div
                          key={item.path}
                          className="rounded-xl border border-rose-500/25 bg-rose-950/20 px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <code
                              dir="ltr"
                              className={`block font-mono text-[11px] truncate ${
                                isDeleted ? 'line-through text-zinc-500' : 'text-rose-200'
                              }`}
                            >
                              {item.path}
                            </code>
                            {item.reason && (
                              <p className="text-[10.5px] text-zinc-400 truncate">{item.reason}</p>
                            )}
                          </div>
                          {isDeleted ? (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800/80 text-zinc-300 text-[10px] font-medium shrink-0">
                              <Check className="w-3 h-3 text-[#00d294]" />
                              <span>حذف شد</span>
                            </span>
                          ) : (
                            onDeleteEntry && (
                              <button
                                type="button"
                                disabled={isBusy || applyingKey !== null}
                                onClick={() => void handleDeleteOne(msg.id, item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600/90 hover:bg-rose-500 disabled:opacity-50 text-white text-[10.5px] font-semibold cursor-pointer shrink-0"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3 h-3" />
                                )}
                                <span>حذف فایل</span>
                              </button>
                            )
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {msg.role === 'assistant' && msg.stageCompleted && msg.stageMeta && (() => {
                  const nextRef = findNextUndoneStage(project.roadmap, msg.stageMeta.stageId);
                  return (
                    <div className="rounded-xl border border-[#00d294]/40 bg-[#00d294]/[0.08] p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#00d294]">
                        <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>مرحله «{msg.stageMeta.title}» انجام شد و تیک خورد</span>
                      </div>
                      {nextRef ? (
                        <div className="space-y-2 pt-1.5 border-t border-[#00d294]/20">
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="font-semibold text-zinc-200">
                              مرحله بعدی ({nextRef.stepNumber}/{nextRef.totalSteps}):
                            </span>
                            <span className="text-zinc-400 truncate">{nextRef.phaseTitle}</span>
                          </div>
                          <p className="text-[11px] font-medium text-zinc-100 leading-5">
                            {nextRef.stage.title}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={sending}
                              onClick={() => {
                                const stagePrompt = buildStagePrompt(nextRef.stage);
                                void handleSend(
                                  `این پرامپت از نقشه راه («${nextRef.stage.title}») را تمیز، بدون تکرار و آماده تولید روی پروژه اجرا کن:\n\n${stagePrompt}`,
                                  stagePrompt,
                                  {
                                    phaseId: nextRef.phaseId,
                                    stageId: nextRef.stage.id,
                                    title: nextRef.stage.title,
                                  }
                                );
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-[#09090b] text-[10.5px] font-bold cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              <span>اجرای خودکار مرحله بعدی</span>
                            </button>
                            <button
                              type="button"
                              disabled={sending}
                              onClick={() => {
                                const stagePrompt = buildStagePrompt(nextRef.stage);
                                setSelectedRoadmapPrompt(stagePrompt);
                                setActiveStage({
                                  phaseId: nextRef.phaseId,
                                  stageId: nextRef.stage.id,
                                  title: nextRef.stage.title,
                                });
                                setInput(
                                  `این پرامپت از نقشه راه («${nextRef.stage.title}») را تمیز، بدون تکرار و آماده تولید روی پروژه اجرا کن:\n\n${stagePrompt}`
                                );
                                textareaRef.current?.focus();
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.15] bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-50 text-zinc-200 text-[10.5px] font-medium cursor-pointer"
                            >
                              <span>آماده‌سازی در کادر پیام</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[11px] text-emerald-200 leading-5">
                          تبریک! تمام مراحل نقشه راه وبسایت شما کامل شده است.
                        </p>
                      )}
                    </div>
                  );
                })()}

                {msg.role === 'assistant' && msg.issueResolved && msg.issueMeta && (() => {
                  const isReviewIssue = msg.issueMeta.kind === 'review_issue';
                  const nextRef = isReviewIssue
                    ? findNextOpenIssue(project.review, msg.issueMeta.id)
                    : null;
                  const kindLabel =
                    msg.issueMeta.kind === 'design_issue'
                      ? 'مورد استایل و رسپانسیو'
                      : msg.issueMeta.kind === 'backend_section'
                      ? 'بخش بک‌اند'
                      : 'ایراد نقد و بررسی';
                  return (
                    <div className="rounded-xl border border-[#00d294]/40 bg-[#00d294]/[0.08] p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#00d294]">
                        <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>{kindLabel} «{msg.issueMeta.title}» انجام شد و تیک خورد</span>
                      </div>
                      {isReviewIssue && (
                        nextRef ? (
                          <div className="space-y-2 pt-1.5 border-t border-[#00d294]/20">
                            <div className="flex items-center justify-between gap-2 text-[10px]">
                              <span className="font-semibold text-zinc-200">
                                ایراد بعدی ({nextRef.stepNumber}/{nextRef.totalCount}):
                              </span>
                            </div>
                            <p className="text-[11px] font-medium text-zinc-100 leading-5">
                              {nextRef.issue.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={sending}
                                onClick={() => {
                                  const issuePrompt = buildIssuePrompt(nextRef.issue);
                                  void handleSend(
                                    issuePrompt,
                                    undefined,
                                    null,
                                    {
                                      kind: 'review_issue',
                                      id: nextRef.issue.id,
                                      title: nextRef.issue.title,
                                    }
                                  );
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-[#09090b] text-[10.5px] font-bold cursor-pointer"
                              >
                                <Wrench className="w-3 h-3" />
                                <span>رفع خودکار ایراد بعدی</span>
                              </button>
                              <button
                                type="button"
                                disabled={sending}
                                onClick={() => {
                                  setActiveStage(null);
                                  setActiveIssue({
                                    kind: 'review_issue',
                                    id: nextRef.issue.id,
                                    title: nextRef.issue.title,
                                  });
                                  setInput(buildIssuePrompt(nextRef.issue));
                                  textareaRef.current?.focus();
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.15] bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-50 text-zinc-200 text-[10.5px] font-medium cursor-pointer"
                              >
                                <span>آماده‌سازی در کادر پیام</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="text-[11px] text-emerald-200 leading-5">
                            تبریک! همه ایرادات نقد و بررسی برطرف و تیک زده شده‌اند.
                          </p>
                        )
                      )}
                    </div>
                  );
                })()}
              </div>
            );
          })
        )}

        {sending && (
          <div className="animate-panel-in flex items-center justify-between gap-2 px-2 py-1.5 text-xs text-zinc-400">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00d294] shrink-0" />
              <span className="truncate">{sendingLabel}</span>
            </div>
            <button
              type="button"
              onClick={handleStop}
              className="rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2 py-0.5 text-[10.5px] font-medium text-rose-300 cursor-pointer shrink-0"
            >
              توقف
            </button>
          </div>
        )}
      </div>

      {stoppedNote && !sending && (
        <div className="mx-3 mb-2 px-3 py-2 rounded-xl border border-amber-500/30 bg-amber-950/30 text-[11px] text-amber-200 leading-5 flex items-center justify-between gap-2 flex-wrap">
          <span>{stoppedNote}</span>
          {lastUnansweredUserIndex !== -1 && (
            <button
              type="button"
              onClick={() => void handleRetryMessage(lastUnansweredUserIndex)}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 hover:bg-amber-500/25 px-2 py-0.5 text-[10.5px] font-semibold text-amber-100 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>ارسال مجدد</span>
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="mx-3 mb-2 px-3 py-2 rounded-xl border border-rose-500/30 bg-rose-950/35 text-[11px] text-rose-200 leading-5 flex items-center justify-between gap-2 flex-wrap">
          <span>{error}</span>
          {!sending && lastUnansweredUserIndex !== -1 && (
            <button
              type="button"
              onClick={() => void handleRetryMessage(lastUnansweredUserIndex)}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-400/40 bg-rose-500/15 hover:bg-rose-500/25 px-2 py-0.5 text-[10.5px] font-semibold text-rose-100 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>ارسال مجدد</span>
            </button>
          )}
        </div>
      )}

      {/* Shared Unified Composer */}
      <div className="px-3 pb-3 pt-1 shrink-0">
        <UnifiedAIComposer
          darkSurface
          value={input}
          onChange={setInput}
          onSubmit={() => void handleSend()}
          onStop={handleStop}
          stopLabel="توقف ارسال"
          placeholder={placeholderText}
          loading={sending}
          allowEmptySubmit={pendingAttachments.length > 0}
          onPaste={(e) => void handlePaste(e)}
          attachmentCount={pendingAttachments.length}
          onAddAttachments={(next) => setPendingAttachments((prev) => [...prev, ...next])}
          onAttachmentError={(msg) => setError(msg)}
          modeOptions={EDITOR_MODE_OPTIONS}
          selectedMode={speedMode}
          onSelectMode={handleSelectMode}
          settings={settings}
          onChangeSettings={onChangeSettings}
          textareaRef={textareaRef}
          topSlot={
            activeStage || activeIssue || activeFolderPath || pendingAttachments.length > 0 ? (
              <div className="space-y-1.5">
                {activeStage && (
                  <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#00d294]/10 border border-[#00d294]/30 text-[10.5px] text-[#00d294]">
                    <MapIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      متصل به مرحله: <strong className="font-semibold">{activeStage.title}</strong> (پس از ساخت فایل‌ها تیک می‌خورد)
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveStage(null)}
                      aria-label="لغو اتصال به مرحله"
                      className="p-0.5 rounded hover:bg-white/[0.08] text-zinc-300 hover:text-white cursor-pointer shrink-0 mr-auto"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}
                {activeIssue && (
                  <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#00d294]/10 border border-[#00d294]/30 text-[10.5px] text-[#00d294]">
                    <Wrench className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      متصل به {activeIssue.kind === 'design_issue' ? 'استایل و رسپانسیو' : activeIssue.kind === 'backend_section' ? 'بخش بک‌اند' : 'ایراد نقد'}: <strong className="font-semibold">{activeIssue.title}</strong> (پس از اعمال تغییرات تیک می‌خورد)
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveIssue(null)}
                      aria-label="لغو اتصال به مورد نقد"
                      className="p-0.5 rounded hover:bg-white/[0.08] text-zinc-300 hover:text-white cursor-pointer shrink-0 mr-auto"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}
                {pendingAttachments.length > 0 && (
                  <AttachmentPreviewStrip
                    attachments={pendingAttachments}
                    onRemove={(id) =>
                      setPendingAttachments((prev) => prev.filter((a) => a.id !== id))
                    }
                  />
                )}
                {activeFolderPath && (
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

                {onOpenImageGenerator && (
                  <button
                    type="button"
                    onClick={() => {
                      closeMenu();
                      onOpenImageGenerator();
                    }}
                    className="w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.06] text-[11px] text-[#00d294] cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>تولید تصویر با AI و ذخیره در پروژه</span>
                  </button>
                )}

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
                        setActiveStage({
                          phaseId: st.phaseId,
                          stageId: st.id,
                          title: st.title,
                        });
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
