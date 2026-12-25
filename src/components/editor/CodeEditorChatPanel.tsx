'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  FileCode2,
  FileDiff,
  Loader2,
  Map as MapIcon,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import type { AISettings, ProjectData } from '@/types';
import { runCodeEditorApi, type CodeEditorProposedEdit } from '@/lib/api';

export interface EditorChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  edits?: CodeEditorProposedEdit[];
  referencedFiles?: string[];
  modelsUsed?: string[];
  appliedPaths?: string[];
}

interface CodeEditorChatPanelProps {
  project: ProjectData;
  settings: AISettings;
  activeFilePath: string;
  activeFileContent: string;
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

function makeMsgId(): string {
  return `ed_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function CodeEditorChatPanel({
  project,
  settings,
  activeFilePath,
  activeFileContent,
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
  const [selectedRoadmapPrompt, setSelectedRoadmapPrompt] = useState('');
  const [roadmapPickerOpen, setRoadmapPickerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const enabledKeysCount = useMemo(() => {
    const poolCount = (settings.keyPool || []).filter(
      (k) => k.enabled !== false && k.apiKey.trim()
    ).length;
    return poolCount > 0 ? poolCount : settings.provider === 'server_gemini' ? 1 : settings.apiKey.trim() ? 1 : 0;
  }, [settings]);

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

  // Automatically re-tick active file context whenever a new file is opened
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
      `این پرامپت از نقشه راه («${pendingPrompt.title}») را با کدنویسی کاملاً تمیز و طبیعی روی پروژه اجرا کن:\n\n${pendingPrompt.prompt}`
    );
    onPendingPromptConsumed?.();
  }, [pendingPrompt, onPendingPromptConsumed]);

  const handleSend = async (customText?: string, roadmapPromptOverride?: string) => {
    const promptText = (customText ?? input).trim();
    if (!promptText || sending) return;

    setError('');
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
        includeActiveFile,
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

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#18181b] text-zinc-100">
      {/* Header */}
      <div className="px-3 py-2.5 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#00d294]/15 border border-[#00d294]/30 flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-[#00d294]" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-zinc-100 truncate">
              AI Code Editor
              {project.repoMeta && (
                <span dir="ltr" className="mr-1.5 font-mono text-[10px] font-medium text-[#00d294]">
                  {project.repoMeta.owner}/{project.repoMeta.repo}
                </span>
              )}
            </div>
            <div className="text-[10px] text-zinc-400 truncate">
              ویرایش مستقیم فایل‌ها · {enabledKeysCount} کلید فعال (فیل‌اور خودکار)
            </div>
          </div>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => onChangeMessages([])}
            title="پاک کردن گفتگو"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Active File Context Checkbox + Quick Prompts */}
      <div className="px-3 py-2 border-b border-white/[0.06] space-y-2 shrink-0 bg-[#121215]">
        {activeFilePath ? (
          <label className="flex items-center gap-2 text-[11px] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeActiveFile}
              onChange={(e) => setIncludeActiveFile(e.target.checked)}
              className="w-3.5 h-3.5 accent-[#00d294] rounded cursor-pointer shrink-0"
            />
            <FileCode2 className="w-3.5 h-3.5 text-[#00d294] shrink-0" />
            <span className="text-zinc-400 shrink-0">فایل فعال:</span>
            <code dir="ltr" className="font-mono text-zinc-200 truncate">
              {activeFilePath}
            </code>
          </label>
        ) : (
          <p className="text-[11px] text-zinc-500">
            یک فایل را از درخت فایل‌ها باز کن تا خودکار تیک بخورد و در گفتگو استفاده شود.
          </p>
        )}

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
          {activeFilePath && (
            <>
              <button
                type="button"
                disabled={sending}
                onClick={() =>
                  void handleSend(`دقیق و خلاصه توضیح بده فایل ${activeFilePath} چیکار می‌کنه و چه بخش‌های مهمی داره؟`)
                }
                className="px-2 py-1 rounded-md border border-white/[0.08] bg-white/[0.03] hover:border-[#00d294]/40 hover:text-[#00d294] text-[10.5px] text-zinc-300 whitespace-nowrap cursor-pointer shrink-0"
              >
                این فایل چیکار می‌کنه؟
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() =>
                  void handleSend(
                    `فایل ${activeFilePath} را از نظر Clean Code، خوانایی، امنیت و حذف کدهای اضافی یا مصنوعی بررسی و در صورت نیاز تمیزتر بازنویسی کن.`
                  )
                }
                className="px-2 py-1 rounded-md border border-white/[0.08] bg-white/[0.03] hover:border-[#00d294]/40 hover:text-[#00d294] text-[10.5px] text-zinc-300 whitespace-nowrap cursor-pointer shrink-0"
              >
                تمیزسازی Clean Code
              </button>
            </>
          )}
          <button
            type="button"
            disabled={sending}
            onClick={() =>
              void handleSend(
                'فایل‌های واقعی همین ریپازیتوری را بررسی کن و ۳ تغییر یا بهبود فنی مشخص (با نام دقیق فایل‌ها) برای توسعه همین پروژه پیشنهاد بده.'
              )
            }
            className="px-2 py-1 rounded-md border border-white/[0.08] bg-white/[0.03] hover:border-[#00d294]/40 hover:text-[#00d294] text-[10.5px] text-zinc-300 whitespace-nowrap cursor-pointer shrink-0"
          >
            پیشنهاد توسعه کد
          </button>
          {roadmapStages.length > 0 && (
            <button
              type="button"
              onClick={() => setRoadmapPickerOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#00d294]/30 bg-[#00d294]/10 hover:bg-[#00d294]/20 text-[10.5px] text-[#00d294] whitespace-nowrap cursor-pointer shrink-0"
            >
              <MapIcon className="w-3 h-3" />
              <span>پرامپت نقشه راه</span>
            </button>
          )}
        </div>

        {roadmapPickerOpen && roadmapStages.length > 0 && (
          <div className="max-h-44 overflow-y-auto rounded-lg border border-white/[0.08] bg-[#09090b] divide-y divide-white/[0.06]">
            {roadmapStages.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  setRoadmapPickerOpen(false);
                  setSelectedRoadmapPrompt(st.prompt);
                  setInput(
                    `این پرامپت از نقشه راه («${st.title}») را با کدنویسی کاملاً تمیز و طبیعی پیاده‌سازی کن:\n\n${st.prompt}`
                  );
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

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {messages.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#09090b]/50 p-4 text-center space-y-2">
            <Sparkles className="w-5 h-5 text-[#00d294] mx-auto" />
            <p className="text-xs font-medium text-zinc-200">آماده بررسی و ویرایش کل پروژه</p>
            <p className="text-[11px] text-zinc-400 leading-5">
              درباره فایل باز سوال بپرس، بخواه با Clean Code انسانی ویرایشش کند، یا یکی از پرامپت‌های نقشه راه را همین‌جا اجرا کن.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl px-3 py-2.5 text-xs leading-6 ${
                msg.role === 'user'
                  ? 'bg-[#00d294]/12 border border-[#00d294]/25 text-zinc-100 mr-2'
                  : 'bg-[#09090b] border border-white/[0.08] text-zinc-200 ml-1 space-y-2.5'
              }`}
            >
              <div className="whitespace-pre-wrap break-words">{msg.content}</div>

              {msg.modelsUsed && msg.modelsUsed.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-1 text-[10px] text-zinc-400" dir="ltr">
                  {msg.modelsUsed.map((m) => (
                    <span
                      key={m}
                      className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] font-mono"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              )}

              {msg.edits && msg.edits.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold text-[#00d294]">
                      {msg.edits.length} تغییر پیشنهادی آماده اعمال
                    </span>
                    {msg.edits.length > 1 && (
                      <button
                        type="button"
                        disabled={applyingKey !== null}
                        onClick={() => void handleApplyAll(msg.id, msg.edits || [])}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-[#09090b] text-[10px] font-bold cursor-pointer"
                      >
                        <CheckCheck className="w-3 h-3" />
                        <span>اعمال همه</span>
                      </button>
                    )}
                  </div>

                  {msg.edits.map((edit) => {
                    const isApplied = (msg.appliedPaths || []).includes(edit.path);
                    const isBusy = applyingKey === `${msg.id}:${edit.path}` || applyingKey === `${msg.id}:__all__`;
                    return (
                      <div
                        key={edit.path}
                        className="rounded-lg border border-white/[0.08] bg-[#18181b] p-2.5 space-y-2"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <code dir="ltr" className="font-mono text-[11px] font-semibold text-zinc-100 truncate">
                              {edit.path}
                            </code>
                            {existingPaths.length > 0 && !existingPathSet.has(edit.path) && (
                              <span className="px-1.5 py-px rounded text-[9px] font-bold bg-[#00d294]/15 text-[#00d294] border border-[#00d294]/30 shrink-0">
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
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-white/[0.1] hover:border-[#00d294]/50 text-[10.5px] text-zinc-200 cursor-pointer"
                          >
                            <FileDiff className="w-3 h-3 text-[#00d294]" />
                            <span>مشاهده تغییرات</span>
                          </button>
                          <button
                            type="button"
                            disabled={isApplied || isBusy}
                            onClick={() => void handleApplyOne(msg.id, edit)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-bold cursor-pointer ${
                              isApplied
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-[#00d294] hover:opacity-90 text-[#09090b] disabled:opacity-50'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                            <span>{isApplied ? 'اعمال شد' : isBusy ? 'در حال ذخیره...' : 'اعمال در فایل'}</span>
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
          <div className="rounded-xl border border-white/[0.08] bg-[#09090b] px-3 py-2.5 flex items-center gap-2 text-xs text-zinc-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00d294]" />
            <span>در حال بررسی کد و آماده‌سازی پاسخ...</span>
          </div>
        )}
      </div>

      {error && (
        <div className="mx-3 mb-2 px-3 py-2 rounded-lg border border-rose-500/40 bg-rose-950/40 text-[11px] text-rose-200 leading-5">
          {error}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend();
        }}
        className="p-2.5 border-t border-white/[0.08] bg-[#121215] shrink-0 space-y-2"
      >
        <textarea
          rows={3}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
          placeholder="سوال بپرس یا تغییر کد بخواه..."
          className="w-full resize-none rounded-xl border border-white/[0.1] bg-[#09090b] px-3 py-2 text-base sm:text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#00d294]"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-zinc-500">Enter ارسال · Shift+Enter خط جدید</span>
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00d294] hover:opacity-90 disabled:opacity-45 text-[#09090b] text-xs font-bold cursor-pointer"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>ارسال</span>
          </button>
        </div>
      </form>
    </div>
  );
}
