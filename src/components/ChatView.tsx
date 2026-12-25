'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  FileText,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import type {
  AISettings,
  ChatAttachment,
  ChatMessage,
  GeneratedChatImage,
  ProjectData,
} from '@/types';
import { chatWithProjectApi, generateImageApi } from '@/lib/api';
import { extractFilesFromClipboard, readFilesAsAttachments } from '@/lib/attachments';
import { makeId } from '@/lib/storage';
import { SafeMessageText } from '@/components/SafeMessageText';
import { SectionHelpButton } from '@/components/SectionHelpButton';
import { CopyButton } from '@/components/CopyButton';
import {
  AttachmentButton,
  AttachmentPreviewStrip,
  MessageAttachments,
} from '@/components/ChatAttachmentBar';
import { ChatArtifactCard } from '@/components/chat/ChatArtifactCard';
import { ChatImageCard } from '@/components/chat/ChatImageCard';

interface ChatViewProps {
  project: ProjectData;
  settings: AISettings;
  onUpdateChatHistory: (messages: ChatMessage[]) => void;
  onGoToIdeas: () => void;
}

type AspectRatio = '16:9' | '1:1' | '4:3' | '3:4' | '9:16';

export function ChatView({
  project,
  settings,
  onUpdateChatHistory,
  onGoToIdeas,
}: ChatViewProps) {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [loading, setLoading] = useState(false);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageMode, setImageMode] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [error, setError] = useState('');
  const [expandedRefs, setExpandedRefs] = useState<Record<string, boolean>>({});
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [project.chatHistory.length, loading, imageLoading]);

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

  const handleGenerateImage = async (promptText: string, ratio: AspectRatio = aspectRatio) => {
    const prompt = promptText.trim();
    if (!prompt || loading || imageLoading) return;
    setError('');
    setInput('');
    setImageMode(false);

    const userMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'user',
      content: `تولید تصویر (${ratio}): ${prompt}`,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...project.chatHistory, userMsg];
    onUpdateChatHistory(nextHistory);
    setImageLoading(true);
    try {
      const imgRes = await generateImageApi({
        settings,
        prompt,
        aspectRatio: ratio,
      });
      const generated: GeneratedChatImage = {
        id: makeId('img'),
        prompt: imgRes.prompt,
        dataUrl: imgRes.dataUrl,
        mimeType: imgRes.mimeType,
        aspectRatio: imgRes.aspectRatio,
      };
      const assistantMsg: ChatMessage = {
        id: makeId('msg'),
        role: 'assistant',
        content: 'تصویر درخواستی ساخته شد و آماده دانلود است.',
        createdAt: new Date().toISOString(),
        generatedImages: [generated],
        modelsUsed: ['gemini-3.1-flash-lite-image'],
      };
      onUpdateChatHistory([...nextHistory, assistantMsg]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تولید تصویر.');
    } finally {
      setImageLoading(false);
    }
  };

  const sendMessage = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (imageMode && !customText) {
      await handleGenerateImage(text, aspectRatio);
      return;
    }

    const currentAttachments = customText ? [] : attachments;
    if ((!text && currentAttachments.length === 0) || loading || imageLoading) return;
    setError('');
    setInput('');
    if (!customText) setAttachments([]);

    const userMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'user',
      content: text || 'فایل‌های پیوست‌شده را بررسی کن.',
      createdAt: new Date().toISOString(),
      attachments: currentAttachments.length > 0 ? currentAttachments : undefined,
    };
    const nextHistory = [...project.chatHistory, userMsg];
    onUpdateChatHistory(nextHistory);
    setLoading(true);

    try {
      const res = await chatWithProjectApi({
        settings,
        projectName: project.name,
        mainGoal: project.mainGoal || '',
        ideas: project.ideas,
        goals: project.goals || [],
        ideaItems: project.ideaItems,
        review: project.review,
        repoMeta: project.repoMeta,
        lastSyncReport: project.lastSyncReport,
        repoId: project.repoId,
        roadmap: project.roadmap,
        history: nextHistory,
      });

      const assistantMsg: ChatMessage = {
        id: makeId('msg'),
        role: 'assistant',
        content: res.reply,
        createdAt: new Date().toISOString(),
        referencedFiles: res.referencedFiles,
        artifacts: res.artifacts && res.artifacts.length > 0 ? res.artifacts : undefined,
        modelsUsed: res.modelsUsed,
      };
      const updatedWithReply = [...nextHistory, assistantMsg];
      onUpdateChatHistory(updatedWithReply);

      // If AI requested an image generation block, trigger it automatically
      if (res.imageRequest?.prompt) {
        setLoading(false);
        setImageLoading(true);
        try {
          const validRatios: AspectRatio[] = ['16:9', '1:1', '4:3', '3:4', '9:16'];
          const ratio = validRatios.includes(res.imageRequest.aspectRatio as AspectRatio)
            ? (res.imageRequest.aspectRatio as AspectRatio)
            : '16:9';
          const imgRes = await generateImageApi({
            settings,
            prompt: res.imageRequest.prompt,
            aspectRatio: ratio,
          });
          const generated: GeneratedChatImage = {
            id: makeId('img'),
            prompt: imgRes.prompt,
            dataUrl: imgRes.dataUrl,
            mimeType: imgRes.mimeType,
            aspectRatio: imgRes.aspectRatio,
          };
          const patched = updatedWithReply.map((m) =>
            m.id === assistantMsg.id
              ? { ...m, generatedImages: [...(m.generatedImages || []), generated] }
              : m
          );
          onUpdateChatHistory(patched);
        } catch (imgErr) {
          setError(
            imgErr instanceof Error
              ? `پاسخ متنی آماده شد، اما تولید تصویر خطا داد: ${imgErr.message}`
              : 'تولید تصویر با خطا مواجه شد.'
          );
        } finally {
          setImageLoading(false);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت پاسخ از هوش مصنوعی.');
    } finally {
      setLoading(false);
    }
  };

  const quickPrompts = [
    {
      label: 'الان کجای کاریم و مهم‌ترین کار امروز چیه؟',
      icon: Sparkles,
      text: 'بر اساس هدف اصلی و نقشه راه، دقیق بگو الان کجای کاریم و مهم‌ترین قدم امروز چیه؟',
    },
    {
      label: 'ساخت فایل PDF گزارش کامل پیشرفت پروژه',
      icon: FileText,
      text: 'یک فایل PDF شیک و فارسی (با kind: "pdf_html") از خلاصه پروژه، درصد پیشرفت، فازها و قدم‌های بعدی بساز که بتونم دانلود کنم.',
    },
    {
      label: 'ساخت فایل JSON نقشه راه و ایده‌ها',
      icon: FileText,
      text: 'یک فایل JSON استاندارد و قابل دانلود از هدف اصلی، وضعیت نقشه راه و ایده‌های فعلی پروژه بساز.',
    },
    {
      label: 'طراحی SVG لوگو یا دیاگرام معماری پروژه',
      icon: Sparkles,
      text: 'یک فایل SVG تمیز و حرفه‌ای از دیاگرام معماری این پروژه بساز تا دانلود و پیش‌نمایش کنم.',
    },
    {
      label: 'تحلیل ریسک‌ها و نقاط ضعف واقعی کد',
      icon: Sparkles,
      text: 'ساختار کدها و نقشه راه را بررسی کن و ۳ ریسک یا نقطه ضعف اصلی را با راه‌حل و پیام کامیت بنویس.',
    },
    {
      label: 'تولید تصویر بنر / موکاپ صفحه اصلی سایت',
      icon: ImageIcon,
      text: 'یک تصویر مدرن و حرفه‌ای به عنوان بنر صفحه اصلی این وب‌سایت تولید کن.',
    },
  ];

  const activeKeyCount = (settings.keyPool || []).filter((k) => k.enabled !== false && k.apiKey).length;

  return (
    <div className="flex-1 min-h-0 flex flex-col w-full max-w-6xl mx-auto">
      {/* Header */}
      <div className="rounded-t-2xl border border-b-0 border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] px-4 py-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <Bot className="w-4.5 h-4.5 text-emerald-600 dark:text-[#00d294]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-[#f4f4f5] truncate">
                دستیار هوشمند پروژه {project.name}
              </h1>
              <SectionHelpButton sectionId="chat" size="xs" />
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-[#a1a1aa] truncate">
              ساخت فایل (PDF · JSON · Markdown · CSV · SVG · کد) و تولید تصویر
              {activeKeyCount > 0 ? ` · ${activeKeyCount} کلید فعال` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onGoToIdeas}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] text-xs text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.06] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">بخش ایده‌ها</span>
          </button>
          <button
            type="button"
            onClick={() => onUpdateChatHistory([])}
            aria-label="پاک کردن گفتگو"
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">پاک کردن</span>
          </button>
        </div>
      </div>

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto border-x border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#09090b]/80 px-3 sm:px-5 py-4 space-y-5">
        {project.chatHistory.length === 0 && (
          <div className="py-4 sm:py-8 space-y-4 max-w-3xl mx-auto">
            <div className="text-center space-y-1.5">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 mx-auto">
                <Sparkles className="w-6 h-6 text-emerald-600 dark:text-[#00d294]" />
              </div>
              <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-[#f4f4f5]">
                آماده کمک به کل پروژه هستم
              </h2>
              <p className="text-xs text-zinc-500 dark:text-[#a1a1aa] leading-6">
                بپرس، فایل قابل دانلود (PDF، JSON، CSV، SVG، کد) بساز یا تصویر تولید کن:
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {quickPrompts.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => void sendMessage(item.text)}
                    className="text-right p-3.5 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] hover:border-[#00d294]/60 transition-colors cursor-pointer flex items-center gap-2.5 text-xs text-zinc-700 dark:text-zinc-200"
                  >
                    <Icon className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0" />
                    <span className="leading-5">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {project.chatHistory.map((msg) => {
          const isUser = msg.role === 'user';
          const refsOpen = Boolean(expandedRefs[msg.id]);
          return (
            <div
              key={msg.id}
              className={`flex items-start gap-2.5 ${isUser ? 'flex-row' : 'flex-row-reverse'}`}
            >
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                  isUser
                    ? 'bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b]'
                    : 'bg-white dark:bg-[#18181b] border border-zinc-200 dark:border-white/[0.1] text-emerald-600 dark:text-[#00d294]'
                }`}
              >
                {isUser ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
              </div>

              <div
                className={`min-w-0 max-w-[calc(100%-2.75rem)] sm:max-w-[82%] flex flex-col gap-1 ${
                  isUser ? 'items-start' : 'items-end'
                }`}
              >
                <div
                  className={`w-fit max-w-full rounded-2xl px-3.5 sm:px-4 py-3 shadow-sm overflow-hidden ${
                    isUser
                      ? 'bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] rounded-tr-sm'
                      : 'bg-white dark:bg-[#18181b] border border-zinc-200 dark:border-white/[0.08] text-zinc-800 dark:text-zinc-100 rounded-tl-sm'
                  }`}
                >
                  {isUser ? (
                    <>
                      <MessageAttachments attachments={msg.attachments} onDarkBubble />
                      <p className="text-[13px] sm:text-sm leading-7 whitespace-pre-wrap font-medium">
                        {msg.content}
                      </p>
                    </>
                  ) : (
                    <>
                      <SafeMessageText text={msg.content} />
                      {msg.artifacts && msg.artifacts.map((art) => (
                        <ChatArtifactCard key={art.id} artifact={art} />
                      ))}
                      {msg.generatedImages && msg.generatedImages.map((img) => (
                        <ChatImageCard key={img.id} image={img} />
                      ))}
                    </>
                  )}
                </div>

                {/* Metadata footer */}
                <div
                  className={`flex flex-wrap items-center gap-2 px-1 text-[10.5px] text-zinc-400 ${
                    isUser ? 'justify-start' : 'justify-end'
                  }`}
                >
                  <span className="tabular-nums">
                    {new Date(msg.createdAt).toLocaleTimeString('fa-IR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  {!isUser && (
                    <CopyButton text={msg.content} label="کپی" className="py-0.5 px-2 text-[10px]" />
                  )}
                  {!isUser && msg.modelsUsed && msg.modelsUsed.length > 0 && (
                    <span
                      dir={/[\u0600-\u06FF]/.test(msg.modelsUsed.join(' ')) ? 'rtl' : 'ltr'}
                      className="font-mono text-[10px] text-emerald-700/80 dark:text-[#00d294]/80"
                    >
                      {msg.modelsUsed.join(' + ')}
                    </span>
                  )}
                  {!isUser && msg.referencedFiles && msg.referencedFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedRefs((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                      }
                      className="text-zinc-500 hover:text-emerald-600 dark:hover:text-[#00d294] cursor-pointer"
                    >
                      {refsOpen ? 'مخفی‌سازی فایل‌ها' : `${msg.referencedFiles.length} فایل بررسی‌شده`}
                    </button>
                  )}
                </div>
                {!isUser && refsOpen && msg.referencedFiles && (
                  <div
                    dir="ltr"
                    className="rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] px-2.5 py-1.5 text-[10.5px] font-mono text-zinc-500 dark:text-zinc-400"
                  >
                    {msg.referencedFiles.join(' · ')}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {(loading || imageLoading) && (
          <div className="flex items-center gap-2.5 px-2 text-xs text-zinc-500 dark:text-[#a1a1aa]">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-[#00d294]" />
            <span>
              {imageLoading
                ? 'در حال تولید تصویر با هوش مصنوعی...'
                : 'در حال بررسی کد، هدف، نقشه راه و ساخت پاسخ...'}
            </span>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="rounded-b-2xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] p-3 space-y-2 shrink-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setImageMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                imageMode
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-[#00d294]'
                  : 'border-zinc-200 dark:border-white/[0.1] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.06]'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>{imageMode ? 'حالت تولید تصویر فعال است' : 'تولید تصویر'}</span>
            </button>
            {imageMode && (
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                aria-label="نسبت تصویر"
                className="rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-2 py-1 text-[11px] font-mono text-zinc-700 dark:text-zinc-200"
              >
                <option value="16:9">16:9</option>
                <option value="1:1">1:1</option>
                <option value="4:3">4:3</option>
                <option value="3:4">3:4</option>
                <option value="9:16">9:16</option>
              </select>
            )}
          </div>
          <span className="text-[10.5px] text-zinc-400 hidden sm:inline">
            می‌توانی بگویی «یه فایل PDF / JSON / CSV / SVG بساز» یا «عکس تولید کن»
          </span>
        </div>

        <AttachmentPreviewStrip
          attachments={attachments}
          onRemove={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
        />

        <div className="flex items-end gap-2">
          {!imageMode && (
            <AttachmentButton
              existingCount={attachments.length}
              disabled={loading || imageLoading}
              onAdd={(next) => setAttachments((prev) => [...prev, ...next])}
              onError={(msg) => setError(msg)}
              className="sm:h-[48px] sm:w-[48px]"
            />
          )}
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={(e) => void handlePaste(e)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            rows={1}
            placeholder={
              imageMode
                ? 'تصویر موردنظر را توصیف کن...'
                : 'پیام، درخواست فایل یا تصویر...'
            }
            className="flex-1 min-w-0 min-h-[46px] sm:min-h-[48px] max-h-32 resize-none rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-3.5 py-3 sm:py-2.5 text-[13px] sm:text-sm leading-5 sm:leading-6 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
          />
          <button
            type="submit"
            disabled={loading || imageLoading || (!input.trim() && attachments.length === 0)}
            aria-label={imageMode ? 'تولید تصویر' : 'ارسال پیام'}
            className="h-[46px] sm:h-[48px] px-4 rounded-xl bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 disabled:opacity-45 text-white dark:text-[#09090b] font-semibold inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
          >
            {imageMode ? <ImageIcon className="w-4 h-4" /> : <Send className="w-4 h-4" />}
            <span className="hidden sm:inline">{imageMode ? 'ساخت تصویر' : 'ارسال'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
