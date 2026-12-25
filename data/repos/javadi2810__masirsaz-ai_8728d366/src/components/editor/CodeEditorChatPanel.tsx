'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronDown,
  FileCode2,
  FileDiff,
  Folder,
  Loader2,
  Map as MapIcon,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { AISettings, ProjectData } from '@/types';
import {
  runCodeEditorApi,
  type AIAttemptTrace,
  type CodeEditorPipelineMode,
  type CodeEditorProposedEdit,
  type CodeEditorSpeedMode,
} from '@/lib/api';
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
  existingPaths?: string[];
  messages: EditorChatMessage[];
  onChangeMessages: (messages: EditorChatMessage[]) => void;
  onPreviewEdit: (edit: CodeEditorProposedEdit) => void;
  onApplyEdit: (messageId: string, edit: CodeEditorProposedEdit) => Promise<void>;
  onApplyAllEdits: (messageId: string, edits: CodeEditorProposedEdit[]) => Promise<void>;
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
    desc: 'نگارش کد + بازبینی و بهبود خودکار کیفیت',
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
  existingPaths = [],
  messages,
  onChangeMessages,
  onPreviewEdit,
  onApplyEdit,
  onApplyAllEdits,
  pendingPrompt,
  onPendingPromptConsumed,
}: CodeEditorChatPanelProps) {
  const existingPathSet = useMemo(() => new Set(existingPaths), [existingPaths]);
  const [input, setInput] = useState('');
  const [includeActiveFile, setIncludeActiveFile] = useState(true);
  const [speedMode, setSpeedMode] = useState<CodeEditorSpeedMode>(() => {
    const mode = settings.codingMultiMode || settings.multiModelMode;
    return mode === 'synthesize' ? 'council' : 'fast';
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
      ? 'در حال دریافت همزمان از مدل‌های اولویت‌دار...'
      : speedMode === 'deep'
      ? 'در حال نگارش و بازبینی خودکار کد...'
      : activeFolderPath
      ? `در حال بررسی پوشه ${activeFolderPath}...`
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
      `این پرامپت از نقشه راه («${pendingPrompt.title}») را تمیز و کامل روی پروژه اجرا کن:\n\n${pendingPrompt.prompt}`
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
        roadmapPrompt: roadmapPromptOverride || selectedRoadmapPrompt || undefined,
        history: nextHistory.map((m) => ({ role: m.role, content: m.content })),
      });

      const assistantMsg: EditorChatMessage = {
        id: makeMsgId(),
        role: 'assistant',
        content: res.reply,
        edits: res.edits || [],
        referencedFiles: res.referencedFiles || [],
        modelsUsed: res.modelsUsed || [],
        attempts: res.attempts || [],
        pipelineMode: res.pipelineMode,
        draftCount: res.draftCount,
        appliedPaths: [],
      };
      onChangeMessages([...nextHistory, assistantMsg]);
      setSelectedRoadmapPrompt('');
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
    : 'تغییری بده، قابلیت جدید اضافه کن یا هر چیزی بپرس...';

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#141416] text-zinc-100">
      {/* Minimal Header */}
      <div className="px-3.5 py-2.5 border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-[#00d294] shrink-0" />
          <span className="text-xs font-semibold text-zinc-100 truncate">AI Code Editor</span>
          {project.repoMeta && (
            <span dir="ltr" className="font-mono text-[10px] text-zinc-500 truncate">
              {project.repoMeta.owner}/{project.repoMeta.repo}
            </span>
          )}
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => onChangeMessages([])}
            title="شروع گفتگوی جدید"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer shrink-0 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-3 py-3.5 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 space-y-2">
            <div className="w-9 h-9 rounded-full bg-white/[0.04] border border-white/[0.08] flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-[#00d294]" />
            </div>
            <p className="text-xs font-medium text-zinc-200">آماده گفتگو و ویرایش مستقیم کد</p>
            <p className="text-[11px] text-zinc-500 leading-5 max-w-[260px]">
              روی هر پوشه یا فایل کلیک کن تا درباره همان قسمت صحبت کنیم، یا از منوی پایین تک/چند AI را انتخاب کن.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-2xl px-3.5 py-2.5 text-xs leading-6 ${
                msg.role === 'user'
                  ? 'bg-[#252529] border border-white/[0.06] text-zinc-100 mr-4'
                  : 'bg-transparent border border-white/[0.07] text-zinc-200 ml-1 space-y-2.5'
              }`}
            >
              <div className="whitespace-pre-wrap break-words">{msg.content}</div>

              {msg.role === 'assistant' &&
                (msg.pipelineMode === 'multi_ai_council' ||
                  msg.pipelineMode === 'single_ai_refined' ||
                  (msg.attempts && msg.attempts.some((a) => !a.ok))) && (
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-zinc-500 pt-0.5">
                    {msg.pipelineMode === 'multi_ai_council' && (
                      <span className="text-[#00d294] font-medium tabular-nums">
                        ادغام‌شده از {msg.draftCount || msg.modelsUsed?.length || 2} AI
                      </span>
                    )}
                    {msg.pipelineMode === 'single_ai_refined' && (
                      <span className="text-sky-400 font-medium">بازبینی‌شده در ۲ مرحله</span>
                    )}
                    {msg.attempts && msg.attempts.some((a) => !a.ok) && (
                      <span className="text-amber-300/85">جایگزینی خودکار انجام شد</span>
                    )}
                  </div>
                )}

              {msg.edits && msg.edits.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-white/[0.07]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold text-[#00d294]">
                      {msg.edits.length} تغییر آماده اعمال
                    </span>
                    {msg.edits.length > 1 && (
                      <button
                        type="button"
                        disabled={applyingKey !== null}
                        onClick={() => void handleApplyAll(msg.id, msg.edits || [])}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-[#09090b] text-[10px] font-bold cursor-pointer"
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
                    return (
                      <div
                        key={edit.path}
                        className="rounded-xl border border-white/[0.08] bg-[#1c1c20] p-2.5 space-y-2"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <code
                              dir="ltr"
                              className="font-mono text-[11px] font-semibold text-zinc-100 truncate"
                            >
                              {edit.path}
                            </code>
                            {existingPaths.length > 0 && !existingPathSet.has(edit.path) && (
                              <span className="text-[9.5px] font-semibold text-[#00d294] shrink-0">
                                جدید
                              </span>
                            )}
                          </div>
                          <p className="text-[10.5px] text-zinc-400 leading-5">{edit.summary}</p>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => onPreviewEdit(edit)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-white/[0.1] hover:border-[#00d294]/50 text-[10.5px] text-zinc-200 cursor-pointer"
                          >
                            <FileDiff className="w-3 h-3 text-[#00d294]" />
                            <span>مشاهده تغییرات</span>
                          </button>
                          <button
                            type="button"
                            disabled={isApplied || isBusy}
                            onClick={() => void handleApplyOne(msg.id, edit)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                              isApplied
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-[#00d294] hover:opacity-90 text-[#09090b] disabled:opacity-50'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                            <span>
                              {isApplied ? 'اعمال شد' : isBusy ? 'در حال ذخیره...' : 'اعمال'}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))
        )}

        {sending && (
          <div className="flex items-center gap-2 px-3 py-2 text-xs text-zinc-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00d294] shrink-0" />
            <span>{sendingLabel}</span>
          </div>
        )}
      </div>

      {error && (
        <div className="mx-3 mb-2 px-3 py-2 rounded-xl border border-rose-500/35 bg-rose-950/35 text-[11px] text-rose-200 leading-5">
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
                          `فایل ${activeFilePath} را تمیزسازی (Clean Code)، ایمن و خواناتر بازنویسی کن.`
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
                <div className="max-h-40 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#141416] divide-y divide-white/[0.06]">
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
