'use client';

import { useEffect, useRef, useState } from 'react';
import { Code2, Loader2, MessageSquare, Trash2 } from 'lucide-react';
import type {
  AISettings,
  ChatAttachment,
  ChatMessage,
  ProjectData,
} from '@/types';
import { chatWithBackendApi } from '@/lib/api';
import { extractFilesFromClipboard, readFilesAsAttachments } from '@/lib/attachments';
import { makeId } from '@/lib/storage';
import { SafeMessageText } from '@/components/SafeMessageText';
import { CopyButton } from '@/components/CopyButton';
import {
  AttachmentPreviewStrip,
  MessageAttachments,
} from '@/components/ChatAttachmentBar';
import { UnifiedAIComposer } from '@/components/UnifiedAIComposer';

interface BackendChatSectionProps {
  project: ProjectData;
  settings: AISettings;
  onUpdateChat: (messages: ChatMessage[]) => void;
  onRunInCodeEditor?: (payload: { title: string; prompt: string }) => void;
}

const QUICK_PROMPTS = [
  'من اصلاً بک‌اند بلد نیستم؛ الان دقیقاً قدم‌به‌قدم چیکار کنم؟',
  'چه چیزهایی از بک‌اند پروژه‌ام الان درست شده و اوکیه؟',
  'کدام بخش‌ها هنوز واقعی نیستند و به دیتابیس یا سرور نیاز دارند؟',
  'اگر بخواهم دیتابیس و کلید API وصل کنم، دقیقاً چه کاری با منه و چه کاری با AI؟',
];

export function BackendChatSection({
  project,
  settings,
  onUpdateChat,
  onRunInCodeEditor,
}: BackendChatSectionProps) {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [suggestedPrompts, setSuggestedPrompts] = useState<
    Record<string, { title: string; prompt: string }>
  >({});
  const endRef = useRef<HTMLDivElement>(null);

  const messages = project.review?.backendChatHistory || [];

  useEffect(() => {
    if (messages.length > 0 || loading) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages.length, loading]);

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = extractFilesFromClipboard(e.clipboardData);
    if (pasted.length === 0) return;
    e.preventDefault();
    const { attachments: nextAtts, errors } = await readFilesAsAttachments(
      pasted,
      attachments.length
    );
    if (errors.length > 0) setError(errors[0]);
    if (nextAtts.length > 0) setAttachments((prev) => [...prev, ...nextAtts]);
  };

  const sendMessage = async (customText?: string) => {
    const text = (customText ?? input).trim();
    const currentAttachments = customText ? [] : attachments;
    if ((!text && currentAttachments.length === 0) || loading) return;

    setError('');
    setInput('');
    if (!customText) setAttachments([]);

    const userMsg: ChatMessage = {
      id: makeId('bmsg'),
      role: 'user',
      content: text || 'فایل‌های پیوست‌شده را درباره بک‌اند بررسی کن.',
      createdAt: new Date().toISOString(),
      attachments: currentAttachments.length > 0 ? currentAttachments : undefined,
    };

    const nextHistory = [...messages, userMsg];
    onUpdateChat(nextHistory);
    setLoading(true);

    try {
      const res = await chatWithBackendApi({
        settings,
        projectName: project.name,
        ideas: project.ideas,
        ideaItems: project.ideaItems || [],
        roadmap: project.roadmap,
        backendAnalysis: project.review?.backendAnalysis || null,
        editorSkills: project.editorSkills || [],
        repoId: project.repoId,
        history: nextHistory,
      });

      const assistantMsg: ChatMessage = {
        id: makeId('bmsg'),
        role: 'assistant',
        content: res.reply,
        createdAt: new Date().toISOString(),
        referencedFiles: res.referencedFiles,
      };
      onUpdateChat([...nextHistory, assistantMsg]);

      if (res.suggestedPrompt) {
        setSuggestedPrompts((prev) => ({
          ...prev,
          [assistantMsg.id]: res.suggestedPrompt!,
        }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ارتباط با دستیار بک‌اند.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      id="backend-chat-section"
      className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] overflow-hidden"
    >
      <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3 bg-slate-50/60 dark:bg-[#09090b]/40">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              راهنمای هوشمند بک‌اند (زبان ساده)
            </h3>
          </div>
          <p className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-5">
            حتی اگر اصلاً بک‌اند بلد نیستی، هر سؤالی داری بپرس تا دقیق بگه چه چیزایی اوکیه و الان دقیقاً باید چیکار کنی.
          </p>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => {
              onUpdateChat([]);
              setSuggestedPrompts({});
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>پاک کردن گفتگو</span>
          </button>
        )}
      </div>

      <div className="px-4 sm:px-5 py-4 max-h-[500px] min-h-[180px] overflow-y-auto space-y-3.5">
        {messages.length === 0 && (
          <div className="space-y-3 py-1">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              یکی از سؤال‌های آماده زیر را بزن یا هر چیزی که ذهنت را درگیر کرده خیلی راحت بنویس:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={loading}
                  onClick={() => void sendMessage(q)}
                  className="text-right p-3 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] text-xs text-slate-700 dark:text-slate-200 hover:border-sky-500/60 transition-colors cursor-pointer leading-6 disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          const suggested = !isUser ? suggestedPrompts[msg.id] : undefined;

          return (
            <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-7 space-y-2.5 ${
                  isUser
                    ? 'bg-sky-600 text-white rounded-br-sm'
                    : 'bg-slate-50 dark:bg-[#09090b]/80 border border-slate-200 dark:border-white/[0.08] text-slate-800 dark:text-slate-200 rounded-bl-sm'
                }`}
              >
                {msg.attachments && msg.attachments.length > 0 && (
                  <MessageAttachments attachments={msg.attachments} onDarkBubble={isUser} />
                )}

                {isUser ? (
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                ) : (
                  <SafeMessageText text={msg.content} />
                )}

                {!isUser && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.08]">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {msg.referencedFiles && msg.referencedFiles.length > 0
                        ? `بررسی‌شده روی ${msg.referencedFiles.length} فایل واقعی پروژه`
                        : 'راهنمای ساده بر اساس وضعیت فعلی پروژه'}
                    </span>
                    <CopyButton text={msg.content} label="کپی پاسخ" />
                  </div>
                )}

                {!isUser && suggested && (
                  <div className="rounded-xl border border-sky-500/30 bg-sky-50/70 dark:bg-sky-950/25 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-sky-900 dark:text-sky-200">
                        {suggested.title}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {onRunInCodeEditor && (
                          <button
                            type="button"
                            onClick={() => onRunInCodeEditor(suggested)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] text-[11px] font-semibold cursor-pointer hover:opacity-90"
                          >
                            <Code2 className="w-3.5 h-3.5" />
                            <span>اجرا در کد ادیتور</span>
                          </button>
                        )}
                        <CopyButton text={suggested.prompt} label="کپی پرامپت" variant="primary" />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {loading && (
          <div className="flex justify-start">
            <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm bg-slate-50 dark:bg-[#09090b]/80 border border-slate-200 dark:border-white/[0.08] px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
              <span>در حال بررسی فایل‌های بک‌اند و آماده کردن جواب ساده...</span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="px-3.5 sm:px-5 py-3 border-t border-slate-200 dark:border-white/[0.08] bg-slate-50/50 dark:bg-[#09090b]/40 space-y-2">
        {error && <div className="text-xs text-red-600 dark:text-red-400">{error}</div>}
        <UnifiedAIComposer
          value={input}
          onChange={setInput}
          onSubmit={() => void sendMessage()}
          loading={loading}
          allowEmptySubmit={attachments.length > 0}
          submitLabel="بپرس"
          placeholder="مثلاً: الان دقیقاً قدم بعدی من چیه؟ یا این خطا یعنی چی؟"
          onPaste={(e) => void handlePaste(e)}
          attachmentCount={attachments.length}
          onAddAttachments={(next) => setAttachments((prev) => [...prev, ...next])}
          onAttachmentError={setError}
          topSlot={
            attachments.length > 0 ? (
              <AttachmentPreviewStrip
                attachments={attachments}
                onRemove={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
              />
            ) : undefined
          }
        />
      </div>
    </section>
  );
}
