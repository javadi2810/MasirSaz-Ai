'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  FileText,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  RotateCcw,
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
import { chatWithProjectApi, generateImageApi, isAbortError } from '@/lib/api';
import {
  findLatestImageAttachments,
  inferAspectRatioFromText,
  looksLikeImagePromise,
} from '@/lib/chatImageHelper';
import { extractFilesFromClipboard, readFilesAsAttachments } from '@/lib/attachments';
import { makeId } from '@/lib/storage';
import { SafeMessageText } from '@/components/SafeMessageText';
import { SectionHelpButton } from '@/components/SectionHelpButton';
import { CopyButton } from '@/components/CopyButton';
import {
  AttachmentPreviewStrip,
  MessageAttachments,
} from '@/components/ChatAttachmentBar';
import { ChatArtifactCard } from '@/components/chat/ChatArtifactCard';
import { ChatImageCard } from '@/components/chat/ChatImageCard';
import { UnifiedAIComposer } from '@/components/UnifiedAIComposer';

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
  const [imageLoadingMsgId, setImageLoadingMsgId] = useState<string | null>(null);
  const [imageLoadingRatio, setImageLoadingRatio] = useState<AspectRatio>('16:9');
  const [imageElapsedSec, setImageElapsedSec] = useState(0);
  const [imageMode, setImageMode] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [error, setError] = useState('');
  const [stoppedNote, setStoppedNote] = useState('');
  const [expandedRefs, setExpandedRefs] = useState<Record<string, boolean>>({});
  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const latestHistoryRef = useRef<ChatMessage[]>(project.chatHistory);

  useEffect(() => {
    latestHistoryRef.current = project.chatHistory;
  }, [project.chatHistory]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [project.chatHistory.length, loading, imageLoading]);

  useEffect(() => {
    if (!imageLoading) {
      setImageElapsedSec(0);
      return;
    }
    setImageElapsedSec(0);
    const timer = window.setInterval(() => {
      setImageElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [imageLoading]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [project.id]);

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setLoading(false);
    setImageLoading(false);
    setImageLoadingMsgId(null);
    setError('');
    setStoppedNote('ارسال متوقف شد. هر زمان خواستید می‌توانید با یک کلیک دوباره ارسال کنید.');
  };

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

  const insertReplyAfter = (
    baseHistory: ChatMessage[],
    assistantMsg: ChatMessage,
    afterIndex?: number
  ): ChatMessage[] => {
    if (afterIndex === undefined || afterIndex >= baseHistory.length - 1) {
      return [...baseHistory, assistantMsg];
    }
    return [
      ...baseHistory.slice(0, afterIndex + 1),
      assistantMsg,
      ...baseHistory.slice(afterIndex + 1),
    ];
  };

  const executeImageGeneration = async (params: {
    baseHistory: ChatMessage[];
    afterIndex?: number;
    prompt: string;
    ratio: AspectRatio;
    referenceImages: Array<{ mimeType: string; data: string }>;
  }) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setImageLoadingMsgId(null);
    setImageLoadingRatio(params.ratio);
    setImageLoading(true);
    try {
      const imgRes = await generateImageApi({
        settings,
        prompt: params.prompt,
        aspectRatio: params.ratio,
        signal: controller.signal,
        ...(params.referenceImages.length > 0 ? { referenceImages: params.referenceImages } : {}),
      });
      if (controller.signal.aborted) return;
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
        modelsUsed: [imgRes.modelUsed || imgRes.providerUsed || 'image-generation'],
      };
      onUpdateChatHistory(insertReplyAfter(params.baseHistory, assistantMsg, params.afterIndex));
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) {
        setStoppedNote('تولید تصویر متوقف شد. هر زمان خواستید می‌توانید با یک کلیک دوباره ارسال کنید.');
      } else {
        setError(err instanceof Error ? err.message : 'خطا در تولید تصویر.');
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setImageLoading(false);
      setImageLoadingMsgId(null);
    }
  };

  const executeChatRequest = async (params: {
    baseHistory: ChatMessage[];
    apiHistory: ChatMessage[];
    afterIndex?: number;
    currentAttachments: ChatAttachment[];
  }) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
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
        history: params.apiHistory,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      const assistantMsg: ChatMessage = {
        id: makeId('msg'),
        role: 'assistant',
        content: res.reply,
        createdAt: new Date().toISOString(),
        referencedFiles: res.referencedFiles,
        artifacts: res.artifacts && res.artifacts.length > 0 ? res.artifacts : undefined,
        modelsUsed: res.modelsUsed,
      };
      const updatedWithReply = insertReplyAfter(params.baseHistory, assistantMsg, params.afterIndex);
      onUpdateChatHistory(updatedWithReply);

      // If AI requested an image generation block, trigger it automatically
      if (res.imageRequest?.prompt) {
        const validRatios: AspectRatio[] = ['16:9', '1:1', '4:3', '3:4', '9:16'];
        const ratio = validRatios.includes(res.imageRequest.aspectRatio as AspectRatio)
          ? (res.imageRequest.aspectRatio as AspectRatio)
          : '16:9';
        setLoading(false);
        setImageLoadingMsgId(assistantMsg.id);
        setImageLoadingRatio(ratio);
        setImageLoading(true);
        try {
          const directRefs = params.currentAttachments
            .filter((a) => a.kind === 'image' && Boolean(a.data))
            .slice(0, 3)
            .map((a) => ({ mimeType: a.mimeType, data: a.data as string }));
          const referenceImages =
            directRefs.length > 0
              ? directRefs
              : findLatestImageAttachments(params.apiHistory, 6);
          const imgRes = await generateImageApi({
            settings,
            prompt: res.imageRequest.prompt,
            aspectRatio: ratio,
            signal: controller.signal,
            ...(referenceImages.length > 0 ? { referenceImages } : {}),
          });
          if (controller.signal.aborted) return;
          const generated: GeneratedChatImage = {
            id: makeId('img'),
            prompt: imgRes.prompt,
            dataUrl: imgRes.dataUrl,
            mimeType: imgRes.mimeType,
            aspectRatio: imgRes.aspectRatio,
          };
          const imgModelLabel = imgRes.modelUsed || imgRes.providerUsed;
          const patched = updatedWithReply.map((m) =>
            m.id === assistantMsg.id
              ? {
                  ...m,
                  generatedImages: [...(m.generatedImages || []), generated],
                  ...(imgModelLabel
                    ? { modelsUsed: [...(m.modelsUsed || []), imgModelLabel] }
                    : {}),
                }
              : m
          );
          onUpdateChatHistory(patched);
        } catch (imgErr) {
          if (isAbortError(imgErr) || controller.signal.aborted) {
            setStoppedNote('پاسخ متنی آماده شد، اما تولید تصویر متوقف شد.');
          } else {
            setError(
              imgErr instanceof Error
                ? `پاسخ متنی آماده شد، اما تولید تصویر خطا داد: ${imgErr.message}`
                : 'تولید تصویر با خطا مواجه شد.'
            );
          }
        } finally {
          setImageLoading(false);
          setImageLoadingMsgId(null);
        }
      }
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) {
        setStoppedNote('ارسال متوقف شد. هر زمان خواستید می‌توانید با یک کلیک دوباره ارسال کنید.');
      } else {
        setError(err instanceof Error ? err.message : 'خطا در دریافت پاسخ از هوش مصنوعی.');
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
    }
  };

  const handleTriggerImageFromAssistant = async (msgIndex: number) => {
    if (loading || imageLoading) return;
    const target = project.chatHistory[msgIndex];
    if (!target || target.role !== 'assistant') return;
    setError('');
    setStoppedNote('');

    const historySlice = project.chatHistory.slice(0, msgIndex);
    const referenceImages = findLatestImageAttachments(historySlice, 8);
    const recentUserText = historySlice
      .filter((m) => m.role === 'user')
      .slice(-2)
      .map((m) => m.content.trim())
      .filter(Boolean)
      .join(' | ')
      .slice(0, 320);
    const ratio = inferAspectRatioFromText(
      `${recentUserText}\n${target.content}`,
      referenceImages.length > 0
    );
    const prompt =
      referenceImages.length > 0
        ? `Professionally edit and transform the attached photo into a polished, high-resolution, print-ready portrait. Strictly preserve the exact face, identity, expression, glasses/hair, outfit, and natural pose of the subject. Apply refined studio-grade editorial lighting, balanced natural skin tones, crisp detail, and tasteful color grading with no artificial distortion.${
            recentUserText ? ` Context: ${recentUserText}` : ''
          }`
        : `Create a high-resolution, polished image matching this request: ${
            recentUserText || target.content.slice(0, 300)
          }`;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setImageLoadingMsgId(target.id);
    setImageLoadingRatio(ratio);
    setImageLoading(true);
    try {
      const imgRes = await generateImageApi({
        settings,
        prompt,
        aspectRatio: ratio,
        signal: controller.signal,
        ...(referenceImages.length > 0 ? { referenceImages } : {}),
      });
      if (controller.signal.aborted) return;
      const generated: GeneratedChatImage = {
        id: makeId('img'),
        prompt: imgRes.prompt,
        dataUrl: imgRes.dataUrl,
        mimeType: imgRes.mimeType,
        aspectRatio: imgRes.aspectRatio,
      };
      const imgModelLabel = imgRes.modelUsed || imgRes.providerUsed;
      const patched = latestHistoryRef.current.map((m) =>
        m.id === target.id
          ? {
              ...m,
              generatedImages: [...(m.generatedImages || []), generated],
              ...(imgModelLabel
                ? { modelsUsed: [...(m.modelsUsed || []), imgModelLabel] }
                : {}),
            }
          : m
      );
      onUpdateChatHistory(patched);
    } catch (imgErr) {
      if (isAbortError(imgErr) || controller.signal.aborted) {
        setStoppedNote('تولید تصویر متوقف شد.');
      } else {
        setError(
          imgErr instanceof Error ? imgErr.message : 'خطا در تولید/ویرایش تصویر.'
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setImageLoading(false);
      setImageLoadingMsgId(null);
    }
  };

  const renderImageLoadingCard = (ratio: AspectRatio = imageLoadingRatio) => {
    const aspectClass =
      ratio === '3:4' || ratio === '9:16'
        ? 'aspect-[3/4] max-w-[260px]'
        : ratio === '1:1'
        ? 'aspect-square max-w-[260px]'
        : 'aspect-[16/9] max-w-[360px]';
    return (
      <div className="mt-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.06] dark:bg-[#0f1714] p-3.5 space-y-2.5 w-full min-w-[230px]">
        <div
          className={`relative w-full ${aspectClass} rounded-xl overflow-hidden border border-emerald-500/25 bg-gradient-to-br from-emerald-500/10 via-zinc-200/40 to-emerald-500/5 dark:from-emerald-500/15 dark:via-white/[0.04] dark:to-emerald-950/30 flex flex-col items-center justify-center gap-2.5 animate-pulse`}
        >
          <div className="relative flex items-center justify-center">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center">
              <ImageIcon className="w-5 h-5 text-emerald-600 dark:text-[#00d294]" />
            </div>
            <Loader2 className="w-14 h-14 text-emerald-600/60 dark:text-[#00d294]/70 animate-spin absolute" />
          </div>
          <div className="text-center px-3 space-y-0.5">
            <p className="text-xs font-bold text-emerald-800 dark:text-[#00d294]">
              در حال تولید / ویرایش تصویر...
            </p>
            <p className="text-[10.5px] text-zinc-600 dark:text-zinc-300 tabular-nums">
              {imageElapsedSec > 0
                ? `${imageElapsedSec.toLocaleString('fa-IR')} ثانیه گذشته · لطفاً صبر کنید`
                : 'اتصال به کلید تصویرساز...'}
            </p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-zinc-500 dark:text-zinc-400">
          <span>معمولاً ۱۰ تا ۴۵ ثانیه طول می‌کشد</span>
          <button
            type="button"
            onClick={handleStop}
            className="rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-0.5 text-[10.5px] font-medium text-rose-600 dark:text-rose-300 cursor-pointer shrink-0"
          >
            توقف
          </button>
        </div>
      </div>
    );
  };

  const handleGenerateImage = async (promptText: string, ratio: AspectRatio = aspectRatio) => {
    const prompt = promptText.trim();
    const currentAttachments = attachments;
    const referenceImages = currentAttachments
      .filter((a) => a.kind === 'image' && Boolean(a.data))
      .slice(0, 3)
      .map((a) => ({ mimeType: a.mimeType, data: a.data as string }));
    if ((!prompt && referenceImages.length === 0) || loading || imageLoading) return;
    const effectivePrompt =
      prompt ||
      'Professionally enhance, retouch, and elevate this photo with crisp editorial lighting, natural skin tones, refined contrast, and print-ready high resolution while strictly preserving the subject identity and pose.';
    setError('');
    setStoppedNote('');
    setInput('');
    setAttachments([]);
    setImageMode(false);

    const userMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'user',
      content:
        referenceImages.length > 0
          ? `ویرایش/تولید تصویر (${ratio}): ${effectivePrompt}`
          : `تولید تصویر (${ratio}): ${effectivePrompt}`,
      createdAt: new Date().toISOString(),
      attachments: currentAttachments.length > 0 ? currentAttachments : undefined,
    };
    const nextHistory = [...project.chatHistory, userMsg];
    onUpdateChatHistory(nextHistory);
    await executeImageGeneration({
      baseHistory: nextHistory,
      prompt: effectivePrompt,
      ratio,
      referenceImages,
    });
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
    setStoppedNote('');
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
    await executeChatRequest({
      baseHistory: nextHistory,
      apiHistory: nextHistory,
      currentAttachments,
    });
  };

  const handleRetryMessage = async (msgIndex: number) => {
    if (loading || imageLoading) return;
    const targetMsg = project.chatHistory[msgIndex];
    if (!targetMsg || targetMsg.role !== 'user') return;
    setError('');
    setStoppedNote('');

    const targetAttachments = targetMsg.attachments || [];
    const imageMatch = targetMsg.content.match(
      /^(?:ویرایش\/)?تولید تصویر \((16:9|1:1|4:3|3:4|9:16)\):\s*([\s\S]+)$/
    );
    if (imageMatch) {
      const ratio = imageMatch[1] as AspectRatio;
      const prompt = imageMatch[2].trim();
      const referenceImages = targetAttachments
        .filter((a) => a.kind === 'image' && Boolean(a.data))
        .slice(0, 3)
        .map((a) => ({ mimeType: a.mimeType, data: a.data as string }));
      await executeImageGeneration({
        baseHistory: project.chatHistory,
        afterIndex: msgIndex,
        prompt,
        ratio,
        referenceImages,
      });
      return;
    }

    const apiHistory = project.chatHistory.slice(0, msgIndex + 1);
    await executeChatRequest({
      baseHistory: project.chatHistory,
      apiHistory,
      afterIndex: msgIndex,
      currentAttachments: targetAttachments,
    });
  };

  const lastUnansweredUserIndex = (() => {
    for (let i = project.chatHistory.length - 1; i >= 0; i -= 1) {
      const m = project.chatHistory[i];
      if (m.role === 'user' && (i === project.chatHistory.length - 1 || project.chatHistory[i + 1]?.role === 'user')) {
        return i;
      }
      if (m.role === 'assistant') break;
    }
    return -1;
  })();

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

        {project.chatHistory.map((msg, idx) => {
          const isUser = msg.role === 'user';
          const refsOpen = Boolean(expandedRefs[msg.id]);
          const isUnanswered =
            isUser &&
            !loading &&
            !imageLoading &&
            (idx === project.chatHistory.length - 1 ||
              project.chatHistory[idx + 1]?.role === 'user');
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
                      {imageLoading && imageLoadingMsgId === msg.id && renderImageLoadingCard(imageLoadingRatio)}
                      {(!msg.generatedImages || msg.generatedImages.length === 0) &&
                        !(imageLoading && imageLoadingMsgId === msg.id) &&
                        looksLikeImagePromise(msg.content) && (
                          <div className="mt-3 rounded-xl border border-amber-400/50 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-950/30 px-3 py-2.5 text-[11.5px] text-amber-900 dark:text-amber-100 space-y-2">
                            <p className="leading-5">
                              این پاسخ فقط توضیح متنی بود و هنوز <strong>تولید یا ویرایش واقعی تصویر شروع نشده</strong> است.
                            </p>
                            <button
                              type="button"
                              disabled={loading || imageLoading}
                              onClick={() => void handleTriggerImageFromAssistant(idx)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 disabled:opacity-50 px-3 py-1.5 text-[11px] font-bold text-white dark:text-[#09090b] transition-opacity cursor-pointer"
                            >
                              <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                              <span>شروع تولید / ویرایش تصویر</span>
                            </button>
                          </div>
                        )}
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
                  <CopyButton
                    text={msg.content}
                    label="کپی"
                    className="py-0.5 px-2 text-[10px] min-h-[26px]"
                  />
                  {isUnanswered && (
                    <button
                      type="button"
                      onClick={() => void handleRetryMessage(idx)}
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-2 py-0.5 min-h-[26px] text-[10px] font-medium text-emerald-700 dark:text-[#00d294] transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3 shrink-0" />
                      <span>ارسال مجدد</span>
                    </button>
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

        {imageLoading && !imageLoadingMsgId && (
          <div className="flex items-start gap-2.5 flex-row-reverse">
            <div className="w-8 h-8 rounded-xl bg-white dark:bg-[#18181b] border border-zinc-200 dark:border-white/[0.1] text-emerald-600 dark:text-[#00d294] flex items-center justify-center shrink-0 mt-0.5">
              <Bot className="w-4 h-4" />
            </div>
            <div className="min-w-0 max-w-[calc(100%-2.75rem)] sm:max-w-[82%]">
              {renderImageLoadingCard(imageLoadingRatio)}
            </div>
          </div>
        )}

        {loading && !imageLoading && (
          <div className="flex items-center justify-between gap-2.5 px-2 text-xs text-zinc-500 dark:text-[#a1a1aa]">
            <div className="flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-[#00d294]" />
              <span>در حال بررسی کد، هدف، نقشه راه و ساخت پاسخ...</span>
            </div>
            <button
              type="button"
              onClick={handleStop}
              className="rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1 text-[11px] font-medium text-rose-600 dark:text-rose-300 cursor-pointer shrink-0"
            >
              توقف
            </button>
          </div>
        )}

        {stoppedNote && !loading && !imageLoading && (
          <div className="rounded-xl border border-amber-300/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-950/25 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-3 flex-wrap">
            <span>{stoppedNote}</span>
            {lastUnansweredUserIndex !== -1 && (
              <button
                type="button"
                onClick={() => void handleRetryMessage(lastUnansweredUserIndex)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600/15 hover:bg-amber-600/25 border border-amber-500/40 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-100 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>ارسال مجدد</span>
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3 flex-wrap">
            <span>{error}</span>
            {!loading && !imageLoading && lastUnansweredUserIndex !== -1 && (
              <button
                type="button"
                onClick={() => void handleRetryMessage(lastUnansweredUserIndex)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600/15 hover:bg-red-600/25 border border-red-500/40 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-200 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>ارسال مجدد</span>
              </button>
            )}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Unified Composer */}
      <div className="rounded-b-2xl border border-t-0 border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#141416] p-3 shrink-0">
        <UnifiedAIComposer
          value={input}
          onChange={setInput}
          onSubmit={() => void sendMessage()}
          onStop={handleStop}
          stopLabel="توقف ارسال"
          onPaste={(e) => void handlePaste(e)}
          loading={loading || imageLoading}
          allowEmptySubmit={attachments.length > 0}
          submitLabel={imageMode ? 'ساخت تصویر' : 'ارسال پیام'}
          placeholder={
            imageMode
              ? 'توضیح بده چه تصویری بسازم یا چه ادیتی روی عکس پیوست‌شده انجام بدم...'
              : 'تغییری بده، فایل/تصویر بخواه یا هر چیزی بپرس...'
          }
          attachmentCount={attachments.length}
          onAddAttachments={(next) => setAttachments((prev) => [...prev, ...next])}
          onAttachmentError={(msg) => setError(msg)}
          topSlot={
            (imageMode || attachments.length > 0) ? (
              <div className="space-y-2">
                {imageMode && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#00d294]">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>حالت تولید تصویر فعال است</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={aspectRatio}
                        onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                        aria-label="نسبت تصویر"
                        className="rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#141416] px-2 py-0.5 text-[10.5px] font-mono text-zinc-700 dark:text-zinc-200"
                      >
                        <option value="16:9">16:9</option>
                        <option value="1:1">1:1</option>
                        <option value="4:3">4:3</option>
                        <option value="3:4">3:4</option>
                        <option value="9:16">9:16</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setImageMode(false)}
                        className="text-zinc-400 hover:text-zinc-100 cursor-pointer px-1"
                      >
                        بستن
                      </button>
                    </div>
                  </div>
                )}
                <AttachmentPreviewStrip
                  attachments={attachments}
                  onRemove={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
                />
              </div>
            ) : undefined
          }
          plusMenuContent={(closeMenu) => (
            <button
              type="button"
              onClick={() => {
                setImageMode((v) => !v);
                closeMenu();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-[11.5px] hover:bg-zinc-100 dark:hover:bg-white/[0.06] text-zinc-700 dark:text-zinc-200 cursor-pointer"
            >
              <ImageIcon className="w-3.5 h-3.5 text-[#00d294] shrink-0" />
              <span>{imageMode ? 'بازگشت به گفتگوی متنی' : 'تولید تصویر با هوش مصنوعی'}</span>
            </button>
          )}
        />
      </div>
    </div>
  );
}
