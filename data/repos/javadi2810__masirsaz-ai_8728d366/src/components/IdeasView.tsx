'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileJson,
  Loader2,
  MessageSquare,
  Plus,
  Printer,
  RefreshCw,
  Sparkles,
  Target,
  Upload,
} from 'lucide-react';
import type {
  AISettings,
  AISuggestedIdea,
  ChatMessage,
  GoalItem,
  IdeaCategory,
  IdeaItem,
  PriorityLevel,
  ProjectData,
  ProjectRoadmap,
} from '@/types';
import { generateRoadmapApi, ideasChatApi } from '@/lib/api';
import {
  getNextIdeaNumber,
  makeId,
  normalizeIdeaNumbers,
  resolveStageIdeas,
} from '@/lib/storage';
import {
  exportIdeasJson,
  exportIdeasPdf,
  IDEA_CATEGORY_LABELS,
  parseImportedIdeasJson,
} from '@/lib/exportUtils';
import { IdeaBrainstormDrawer } from './IdeaBrainstormDrawer';
import { GoalsPanel } from './GoalsPanel';
import { SectionHelpButton } from './SectionHelpButton';
import { AiSuggestionsInbox } from './ideas/AiSuggestionsInbox';
import { IdeasChatPanel } from './ideas/IdeasChatPanel';
import { IdeaCardRow } from './ideas/IdeaCardRow';
import { IdeaEditModal } from './ideas/IdeaEditModal';

interface IdeasViewProps {
  project: ProjectData;
  settings: AISettings;
  syncingAfterPull: boolean;
  onSyncAfterPull: () => void;
  onIdeasChange: (ideas: string) => void;
  onUpdateGoals: (goals: GoalItem[]) => void;
  onUpdateIdeaItems: (items: IdeaItem[]) => void;
  onUpdateAiSuggestedIdeas?: (items: AISuggestedIdea[]) => void;
  onUpdateIdeasChat?: (messages: ChatMessage[]) => void;
  onRoadmapGenerated: (roadmap: ProjectRoadmap, referencedFiles: string[]) => void;
  onGoToRoadmap: () => void;
  focusIdeaId?: string | null;
  onClearFocusIdea?: () => void;
  onJumpToRoadmapByIdea?: (ideaNumber: number) => void;
  linkingIdeas?: boolean;
  onAutoLinkIdeas?: () => void;
  onOpenIdeaChat?: (idea: IdeaItem) => void;
  onAddIdeaToRoadmap?: (idea: IdeaItem) => void;
}

export function IdeasView({
  project,
  settings,
  syncingAfterPull,
  onSyncAfterPull,
  onIdeasChange,
  onUpdateGoals,
  onUpdateIdeaItems,
  onUpdateAiSuggestedIdeas,
  onUpdateIdeasChat,
  onRoadmapGenerated,
  onGoToRoadmap,
  focusIdeaId,
  onClearFocusIdea,
  onJumpToRoadmapByIdea,
  linkingIdeas = false,
  onAutoLinkIdeas,
  onOpenIdeaChat,
  onAddIdeaToRoadmap,
}: IdeasViewProps) {
  const [loadingMode, setLoadingMode] = useState<'create' | 'update' | null>(null);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState('');
  const [lastModels, setLastModels] = useState<string[]>([]);
  const [focusSection, setFocusSection] = useState('کل وب‌سایت');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [refFiles, setRefFiles] = useState<string[]>([]);

  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPriority, setNewPriority] = useState<PriorityLevel>('medium');
  const [newCategory, setNewCategory] = useState<IdeaCategory>('feature');
  const [newSection, setNewSection] = useState('');
  const [newGoalId, setNewGoalId] = useState('');
  const [openChatAfterAdd, setOpenChatAfterAdd] = useState(false);

  const [ideaFilter, setIdeaFilter] = useState<'all' | 'open' | 'done'>('all');
  const [categoryFilter, setCategoryFilter] = useState<IdeaCategory | 'all'>('all');
  const [goalFilter, setGoalFilter] = useState<string>('all');
  const [brainstormOpen, setBrainstormOpen] = useState(false);
  const [editingIdea, setEditingIdea] = useState<IdeaItem | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [expandedPromptId, setExpandedPromptId] = useState<string | null>(null);
  const [inlinePromptDraft, setInlinePromptDraft] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const ideaItems = useMemo(
    () => normalizeIdeaNumbers(project.ideaItems || []),
    [project.ideaItems]
  );
  const aiSuggestions = project.aiSuggestedIdeas || [];
  const goals = useMemo(() => project.goals || [], [project.goals]);

  const hasRoadmapStages = useMemo(
    () => (project.roadmap.phases || []).some((ph) => (ph.stages || []).length > 0),
    [project.roadmap.phases]
  );

  useEffect(() => {
    if (!focusIdeaId) return;
    setIdeaFilter('all');
    setCategoryFilter('all');
    setGoalFilter('all');
    setHighlightedId(focusIdeaId);
    const tScroll = window.setTimeout(() => {
      document.getElementById(`idea-row-${focusIdeaId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 60);
    const tClear = window.setTimeout(() => {
      setHighlightedId(null);
      onClearFocusIdea?.();
    }, 2600);
    return () => {
      window.clearTimeout(tScroll);
      window.clearTimeout(tClear);
    };
  }, [focusIdeaId, onClearFocusIdea]);

  const stagesByIdeaNumber = useMemo(() => {
    const map = new Map<number, Array<{ title: string; done: boolean }>>();
    for (const phase of project.roadmap.phases || []) {
      for (const stage of phase.stages || []) {
        const linked = resolveStageIdeas(stage, ideaItems);
        for (const l of linked) {
          const arr = map.get(l.number) || [];
          arr.push({ title: stage.title, done: stage.done });
          map.set(l.number, arr);
        }
      }
    }
    return map;
  }, [project.roadmap.phases, ideaItems]);

  const goalMap = useMemo(() => {
    const map = new Map<string, GoalItem>();
    for (const g of goals) map.set(g.id, g);
    return map;
  }, [goals]);

  const allStages = useMemo(
    () => (project.roadmap.phases || []).flatMap((ph) => ph.stages || []),
    [project.roadmap.phases]
  );

  const counts = useMemo(() => {
    const done = ideaItems.filter((i) => i.status === 'done').length;
    return { total: ideaItems.length, done, open: ideaItems.length - done };
  }, [ideaItems]);

  const filteredItems = useMemo(() => {
    return ideaItems.filter((i) => {
      if (ideaFilter === 'done' && i.status !== 'done') return false;
      if (ideaFilter === 'open' && i.status === 'done') return false;
      if (categoryFilter !== 'all' && (i.category || 'feature') !== categoryFilter) return false;
      if (goalFilter === 'unlinked' && i.goalId && goalMap.has(i.goalId)) return false;
      if (goalFilter !== 'all' && goalFilter !== 'unlinked' && i.goalId !== goalFilter) {
        return false;
      }
      return true;
    });
  }, [ideaItems, ideaFilter, categoryFilter, goalFilter, goalMap]);

  const runIdeasAi = async (mode: 'chat' | 'propose_ideas', userText?: string) => {
    if (chatLoading) return;
    setChatError('');
    const currentHistory = project.ideasChatHistory || [];
    let nextHistory = currentHistory;
    if (mode === 'chat' && userText) {
      const userMsg: ChatMessage = {
        id: makeId('imsg'),
        role: 'user',
        content: userText,
        createdAt: new Date().toISOString(),
      };
      nextHistory = [...currentHistory, userMsg];
      onUpdateIdeasChat?.(nextHistory);
    }

    setChatLoading(true);
    try {
      const res = await ideasChatApi({
        settings,
        projectName: project.name,
        mainGoal: project.mainGoal || '',
        repoId: project.repoId,
        ideaItems,
        roadmap: project.roadmap,
        focusSection: focusSection === 'کل وب‌سایت' ? '' : focusSection,
        mode,
        history: nextHistory.map((m) => ({ role: m.role, content: m.content })),
      });

      setLastModels(res.modelsUsed || []);
      const assistantMsg: ChatMessage = {
        id: makeId('imsg'),
        role: 'assistant',
        content: res.reply,
        createdAt: new Date().toISOString(),
        referencedFiles: res.referencedFiles,
        modelsUsed: res.modelsUsed,
      };
      onUpdateIdeasChat?.([...nextHistory, assistantMsg]);

      if (res.suggestedIdeas && res.suggestedIdeas.length > 0 && onUpdateAiSuggestedIdeas) {
        const existingTitles = new Set([
          ...aiSuggestions.map((s) => s.title.toLowerCase()),
          ...ideaItems.map((i) => i.title.toLowerCase()),
        ]);
        const fresh = res.suggestedIdeas.filter((s) => !existingTitles.has(s.title.toLowerCase()));
        if (fresh.length > 0) {
          onUpdateAiSuggestedIdeas([...fresh, ...aiSuggestions]);
          setSuccessMsg(`${fresh.length} ایده جدید به «صندوق ایده‌های پیشنهادی AI» اضافه شد.`);
        }
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'خطا در ارتباط با دستیار ایده‌پردازی.');
    } finally {
      setChatLoading(false);
    }
  };

  const handleAcceptSuggestion = (suggestion: AISuggestedIdea) => {
    const item: IdeaItem = {
      id: makeId('idea'),
      number: getNextIdeaNumber(ideaItems),
      title: suggestion.title,
      description: suggestion.description,
      priority: suggestion.priority,
      category: suggestion.category || 'feature',
      targetSection: suggestion.targetSection,
      goalId: newGoalId || undefined,
      status: 'idea',
      prompt: suggestion.prompt,
      targetFiles: suggestion.targetFiles,
      commitMessage: suggestion.commitMessage,
      createdAt: new Date().toISOString(),
    };
    onUpdateIdeaItems([item, ...ideaItems]);
    onUpdateAiSuggestedIdeas?.(aiSuggestions.filter((s) => s.id !== suggestion.id));
    setSuccessMsg(`ایده «${suggestion.title}» به ایده‌های اصلی اضافه شد.`);
  };

  const handleAcceptAllSuggestions = () => {
    if (aiSuggestions.length === 0) return;
    let nextNum = getNextIdeaNumber(ideaItems);
    const added: IdeaItem[] = aiSuggestions.map((suggestion) => ({
      id: makeId('idea'),
      number: nextNum++,
      title: suggestion.title,
      description: suggestion.description,
      priority: suggestion.priority,
      category: suggestion.category || 'feature',
      targetSection: suggestion.targetSection,
      status: 'idea',
      prompt: suggestion.prompt,
      targetFiles: suggestion.targetFiles,
      commitMessage: suggestion.commitMessage,
      createdAt: new Date().toISOString(),
    }));
    onUpdateIdeaItems([...added, ...ideaItems]);
    onUpdateAiSuggestedIdeas?.([]);
    setSuccessMsg(`${added.length} ایده پیشنهادی به لیست اصلی منتقل شد.`);
  };

  const handleAddIdea = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const item: IdeaItem = {
      id: makeId('idea'),
      number: getNextIdeaNumber(ideaItems),
      title,
      description: newDesc.trim(),
      priority: newPriority,
      category: newCategory,
      targetSection: newSection.trim() || undefined,
      goalId: newGoalId || undefined,
      status: 'idea',
      createdAt: new Date().toISOString(),
    };
    onUpdateIdeaItems([item, ...ideaItems]);
    setNewTitle('');
    setNewDesc('');
    setNewPriority('medium');
    setNewSection('');
    setNewGoalId('');
    if (openChatAfterAdd && onOpenIdeaChat) onOpenIdeaChat(item);
  };

  const handleAddIdeaForGoal = (
    goalId: string,
    title: string,
    description: string,
    priority: PriorityLevel
  ) => {
    const item: IdeaItem = {
      id: makeId('idea'),
      number: getNextIdeaNumber(ideaItems),
      title,
      description,
      priority,
      category: 'feature',
      goalId,
      status: 'idea',
      createdAt: new Date().toISOString(),
    };
    onUpdateIdeaItems([item, ...ideaItems]);
    setSuccessMsg(`ایده «${title}» به هدف موردنظر اضافه شد.`);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setSuccessMsg('');
    try {
      const text = await file.text();
      const parsed = parseImportedIdeasJson(text);
      onUpdateIdeaItems(parsed.ideaItems);
      if (parsed.aiSuggestedIdeas && onUpdateAiSuggestedIdeas) {
        onUpdateAiSuggestedIdeas(parsed.aiSuggestedIdeas);
      }
      setSuccessMsg(`${parsed.ideaItems.length} ایده با موفقیت از فایل JSON بارگذاری شد.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در خواندن فایل JSON ایده‌ها.');
    }
  };

  const handleGenerate = async (mode: 'create' | 'update') => {
    if (loadingMode) return;
    setError('');
    setSuccessMsg('');
    setRefFiles([]);
    setLoadingMode(mode);

    try {
      const res = await generateRoadmapApi({
        settings,
        projectName: project.name,
        mainGoal: project.mainGoal || '',
        ideas: project.ideas,
        goals,
        ideaItems,
        goalChatHistory: (project.goalChatHistory || []).map((m) => ({
          role: m.role,
          content: m.content,
        })),
        ideasChatHistory: (project.ideasChatHistory || []).map((m) => ({
          role: m.role,
          content: m.content,
        })),
        repoId: project.repoId,
        mode,
        currentRoadmap: mode === 'update' ? project.roadmap : undefined,
        review: project.review || null,
        designReviews: project.designReviews || {},
        editorSkills: project.editorSkills || [],
      });

      const nextRoadmap: ProjectRoadmap = {
        summary: res.roadmap.summary || project.roadmap.summary,
        visionNotes: res.roadmap.visionNotes || project.roadmap.visionNotes,
        targetStack: Array.isArray(res.roadmap.targetStack)
          ? res.roadmap.targetStack
          : project.roadmap.targetStack,
        activeSkills: Array.isArray(res.roadmap.activeSkills)
          ? res.roadmap.activeSkills
          : project.roadmap.activeSkills,
        goalRequirements: Array.isArray(res.roadmap.goalRequirements)
          ? res.roadmap.goalRequirements
          : undefined,
        phases: (res.roadmap.phases || []).map((p, pi) => ({
          id: p.id || `phase-${pi + 1}`,
          title: p.title || `فاز ${pi + 1}`,
          description: p.description || '',
          stages: (p.stages || []).map((s, si) => ({
            id: s.id || `stage-${pi + 1}-${si + 1}`,
            title: s.title || `مرحله ${si + 1}`,
            description: s.description || '',
            priority: s.priority,
            acceptanceCriteria: Array.isArray(s.acceptanceCriteria) ? s.acceptanceCriteria : [],
            targetFiles: Array.isArray(s.targetFiles) ? s.targetFiles : [],
            prompt: s.prompt || '',
            commitMessage: s.commitMessage || 'feat: update implementation',
            done: Boolean(s.done),
            aiTask: typeof s.aiTask === 'string' ? s.aiTask : undefined,
            userTask: typeof s.userTask === 'string' ? s.userTask : undefined,
            stackTags: Array.isArray(s.stackTags) ? s.stackTags : undefined,
            skillsUsed: Array.isArray(s.skillsUsed) ? s.skillsUsed : undefined,
            relatedGoalIds: Array.isArray(s.relatedGoalIds) ? s.relatedGoalIds : [],
            relatedIdeaIds: Array.isArray(s.relatedIdeaIds) ? s.relatedIdeaIds : [],
            relatedIdeaNumbers: Array.isArray(s.relatedIdeaNumbers) ? s.relatedIdeaNumbers : [],
          })),
        })),
        updatedAt: new Date().toISOString(),
      };

      onRoadmapGenerated(nextRoadmap, res.referencedFiles);
      setRefFiles(res.referencedFiles);
      setSuccessMsg(
        mode === 'update'
          ? 'نقشه راه با حفظ مراحل انجام‌شده و پوشش ایده‌ها به‌روزرسانی شد.'
          : 'نقشه راه جدید بر اساس هدف اصلی و ایده‌ها ساخته شد.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تولید نقشه راه.');
    } finally {
      setLoadingMode(null);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => void handleImportFile(e)}
      />

      {/* Header & actions */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-slate-50 tracking-tight leading-snug">
                ایده‌ها و صندوق پیشنهادهای AI
              </h1>
              <SectionHelpButton sectionId="ideas" size="sm" />
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-6">
              برای هر بخش از سایت ایده ثبت کن، با هوش مصنوعی متصل به کل پروژه گپ بزن، پیشنهادهای جدید را در صندوق بررسی کن و خروجی PDF یا JSON بگیر.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setBrainstormOpen(true)}
            className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-xl bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-xs font-semibold text-white dark:text-[#09090b] cursor-pointer whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span>ارزیابی ایده با AI</span>
          </button>
          <button
            type="button"
            onClick={() => exportIdeasPdf(project)}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl border border-emerald-500/35 bg-emerald-50/70 dark:bg-[#00d294]/10 text-xs font-semibold text-emerald-700 dark:text-[#00d294] hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>خروجی PDF کامل</span>
          </button>
          <button
            type="button"
            disabled={
              loadingMode !== null ||
              (ideaItems.length === 0 &&
                goals.length === 0 &&
                !project.mainGoal?.trim() &&
                !project.ideas.trim() &&
                !project.repoId)
            }
            onClick={() => void handleGenerate(hasRoadmapStages ? 'update' : 'create')}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#18181b] hover:bg-zinc-50 dark:hover:bg-white/[0.06] disabled:opacity-50 text-xs font-semibold text-zinc-800 dark:text-[#f4f4f5] cursor-pointer transition-colors whitespace-nowrap"
          >
            {loadingMode !== null ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{hasRoadmapStages ? 'آپدیت نقشه از ایده‌ها' : 'ساخت نقشه از ایده‌ها'}</span>
          </button>
          <button
            type="button"
            onClick={() => exportIdeasJson(project)}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#18181b] text-xs font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap"
          >
            <FileJson className="w-3.5 h-3.5 shrink-0" />
            <span>دانلود JSON</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#18181b] text-xs font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            <span>آپلود JSON</span>
          </button>
          {project.repoId && (
            <button
              type="button"
              disabled={syncingAfterPull}
              onClick={onSyncAfterPull}
              className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#18181b] text-xs font-medium text-zinc-700 dark:text-zinc-200 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {syncingAfterPull ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>تیک خودکار بعد از Pull</span>
            </button>
          )}
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
              {successMsg}
            </p>
            {refFiles.length > 0 && (
              <p className="text-[11px] text-slate-600 dark:text-slate-400 font-mono" dir="ltr">
                Files analyzed: {refFiles.slice(0, 6).join(', ')}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onGoToRoadmap}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
          >
            مشاهده نقشه راه
          </button>
        </div>
      )}

      {/* AI Ideas Chat + AI Suggestions Inbox */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <IdeasChatPanel
          project={project}
          focusSection={focusSection}
          onChangeFocusSection={setFocusSection}
          loading={chatLoading}
          error={chatError}
          lastModels={lastModels}
          onSendMessage={(text) => void runIdeasAi('chat', text)}
          onClearHistory={() => onUpdateIdeasChat?.([])}
        />
        <AiSuggestionsInbox
          suggestions={aiSuggestions}
          loading={chatLoading}
          focusSection={focusSection === 'کل وب‌سایت' ? '' : focusSection}
          onGenerateMore={() => void runIdeasAi('propose_ideas')}
          onAccept={handleAcceptSuggestion}
          onAcceptAll={handleAcceptAllSuggestions}
          onDismiss={(id) =>
            onUpdateAiSuggestedIdeas?.(aiSuggestions.filter((s) => s.id !== id))
          }
          onClearAll={() => onUpdateAiSuggestedIdeas?.([])}
        />
      </section>

      {/* Main Ideas creator & list */}
      <section className="rounded-[20px] border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] p-4 sm:p-5 space-y-4">
        <form onSubmit={handleAddIdea} className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-white/[0.08]">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="عنوان ایده اصلی (مثلاً: صفحه مقایسه پلن‌ها یا بهبود هدر)..."
              className="flex-1 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#09090b] px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
            <input
              value={newSection}
              onChange={(e) => setNewSection(e.target.value)}
              placeholder="بخش سایت (اختیاری)"
              className="sm:w-44 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#09090b] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as IdeaCategory)}
              aria-label="دسته‌بندی ایده"
              className="rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#09090b] px-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            >
              {(Object.keys(IDEA_CATEGORY_LABELS) as IdeaCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {IDEA_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
            <select
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value as PriorityLevel)}
              aria-label="اولویت ایده"
              className="rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#09090b] px-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            >
              <option value="critical">اولویت بحرانی</option>
              <option value="high">اولویت بالا</option>
              <option value="medium">اولویت متوسط</option>
              <option value="low">برای بعداً</option>
            </select>
            {goals.length > 0 && (
              <select
                value={newGoalId}
                onChange={(e) => setNewGoalId(e.target.value)}
                aria-label="اتصال به هدف"
                className="col-span-2 sm:col-span-1 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#09090b] px-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
              >
                <option value="">بدون هدف خاص</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    هدف: {g.title}
                  </option>
                ))}
              </select>
            )}
          </div>

          <input
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="توضیح کوتاه درباره تغییری که این ایده ایجاد می‌کند..."
            className="w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#09090b] px-3.5 py-2 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            {onOpenIdeaChat ? (
              <label className="inline-flex items-center gap-2 text-[11.5px] text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={openChatAfterAdd}
                  onChange={(e) => setOpenChatAfterAdd(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-[#00d294]"
                />
                <span>بعد از افزودن، گفتگو و پرامپت با AI باز شود</span>
              </label>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBrainstormOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/35 text-emerald-700 dark:text-[#00d294] hover:bg-emerald-50 dark:hover:bg-[#00d294]/10 text-xs font-medium cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>چک کردن با AI</span>
              </button>
              <button
                type="submit"
                disabled={!newTitle.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 disabled:opacity-45 text-white dark:text-[#09090b] text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>افزودن به ایده‌های اصلی</span>
              </button>
            </div>
          </div>
        </form>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#09090b] border border-slate-200/70 dark:border-white/[0.08]">
            {(
              [
                { id: 'all', label: `همه (${counts.total})` },
                { id: 'open', label: `باز (${counts.open})` },
                { id: 'done', label: `انجام‌شده (${counts.done})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setIdeaFilter(tab.id)}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap tabular-nums ${
                  ideaFilter === tab.id
                    ? 'bg-white dark:bg-white/[0.08] text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as IdeaCategory | 'all')}
              aria-label="فیلتر بر اساس دسته"
              className="rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#09090b] px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="all">همه دسته‌ها</option>
              {(Object.keys(IDEA_CATEGORY_LABELS) as IdeaCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {IDEA_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
            {hasRoadmapStages &&
              ideaItems.some((i) => !stagesByIdeaNumber.has(i.number || 0)) &&
              onAutoLinkIdeas && (
                <button
                  type="button"
                  disabled={linkingIdeas}
                  onClick={onAutoLinkIdeas}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/35 text-emerald-700 dark:text-[#00d294] hover:bg-emerald-50 dark:hover:bg-[#00d294]/10 disabled:opacity-50 text-xs font-medium cursor-pointer"
                >
                  {linkingIdeas ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>اتصال خودکار به نقشه راه</span>
                </button>
              )}
          </div>
        </div>

        {goals.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 whitespace-nowrap shrink-0 ml-1">
              <Target className="w-3 h-3 text-emerald-600 dark:text-[#00d294]" />
              هدف:
            </span>
            <button
              type="button"
              onClick={() => setGoalFilter('all')}
              className={`px-2.5 py-1 rounded-full border text-[11px] whitespace-nowrap shrink-0 cursor-pointer ${
                goalFilter === 'all'
                  ? 'bg-emerald-600 dark:bg-[#00d294] border-transparent text-white dark:text-[#09090b] font-semibold'
                  : 'bg-slate-50 dark:bg-[#09090b] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
              }`}
            >
              همه هدف‌ها
            </button>
            {goals.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGoalFilter(g.id)}
                className={`px-2.5 py-1 rounded-full border text-[11px] whitespace-nowrap shrink-0 cursor-pointer max-w-[200px] truncate ${
                  goalFilter === g.id
                    ? 'bg-emerald-600 dark:bg-[#00d294] border-transparent text-white dark:text-[#09090b] font-semibold'
                    : 'bg-slate-50 dark:bg-[#09090b] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                }`}
              >
                {g.title} ({ideaItems.filter((i) => i.goalId === g.id).length})
              </button>
            ))}
          </div>
        )}

        {filteredItems.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            هنوز ایده‌ای در این فیلتر ثبت نشده است.
          </div>
        ) : (
          <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
            {filteredItems.map((item, idx) => {
              const ideaNum = typeof item.number === 'number' && item.number > 0 ? item.number : idx + 1;
              return (
                <IdeaCardRow
                  key={item.id}
                  item={item}
                  ideaNum={ideaNum}
                  linkedStages={stagesByIdeaNumber.get(ideaNum) || []}
                  goal={item.goalId ? goalMap.get(item.goalId) : undefined}
                  hasRoadmapStages={hasRoadmapStages}
                  isHighlighted={highlightedId === item.id}
                  isPromptExpanded={expandedPromptId === item.id}
                  inlinePromptDraft={inlinePromptDraft}
                  onToggleDone={() =>
                    onUpdateIdeaItems(
                      ideaItems.map((x) =>
                        x.id !== item.id
                          ? x
                          : { ...x, status: x.status === 'done' ? 'idea' : 'done' }
                      )
                    )
                  }
                  onFilterByGoal={(id) => setGoalFilter(id)}
                  onJumpToRoadmap={onJumpToRoadmapByIdea}
                  onOpenChat={onOpenIdeaChat ? () => onOpenIdeaChat(item) : undefined}
                  onOpenEdit={() => setEditingIdea(item)}
                  onTogglePromptEditor={() => {
                    if (expandedPromptId === item.id) {
                      setExpandedPromptId(null);
                      setInlinePromptDraft('');
                    } else {
                      setExpandedPromptId(item.id);
                      setInlinePromptDraft(item.prompt || '');
                    }
                  }}
                  onPromptDraftChange={setInlinePromptDraft}
                  onSavePrompt={() => {
                    onUpdateIdeaItems(
                      ideaItems.map((x) =>
                        x.id === item.id ? { ...x, prompt: inlinePromptDraft.trim() } : x
                      )
                    );
                    setExpandedPromptId(null);
                    setInlinePromptDraft('');
                  }}
                  onCancelPrompt={() => {
                    setExpandedPromptId(null);
                    setInlinePromptDraft('');
                  }}
                  onAddToRoadmap={onAddIdeaToRoadmap ? () => onAddIdeaToRoadmap(item) : undefined}
                  onDelete={() => onUpdateIdeaItems(ideaItems.filter((x) => x.id !== item.id))}
                />
              );
            })}
          </div>
        )}
      </section>

      {/* Collapsible Goals Panel */}
      <GoalsPanel
        goals={goals}
        ideas={ideaItems}
        stages={allStages}
        onChangeGoals={onUpdateGoals}
        onAddIdeaForGoal={handleAddIdeaForGoal}
        collapsible
        defaultOpen={false}
        hasRepo={Boolean(project.repoId)}
        hasRoadmap={hasRoadmapStages}
        generating={loadingMode !== null}
        onGenerateFromGoals={(mode) => void handleGenerate(mode)}
      />

      {/* Strategy notes */}
      <section className="rounded-[20px] border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
            <span>یادداشت‌ها و استراتژی کلی محصول</span>
            <SectionHelpButton sectionId="ideas_strategy" size="xs" />
          </span>
          <span>
            {project.repoMeta
              ? `${project.repoMeta.owner}/${project.repoMeta.repo} (${project.repoMeta.fileCount} فایل)`
              : 'پروژه مستقل از صفر'}
          </span>
        </div>
        <textarea
          value={project.ideas}
          onChange={(e) => onIdeasChange(e.target.value)}
          rows={4}
          placeholder="دیدگاه کلان، مدل درآمد، محدودیت‌ها و هر نکته‌ای که هوش مصنوعی باید در نظر بگیرد..."
          className="w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#09090b] p-3.5 text-xs sm:text-sm leading-7 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
        />
      </section>

      <IdeaEditModal
        idea={editingIdea}
        goals={goals}
        onClose={() => setEditingIdea(null)}
        onSave={(updated) => {
          onUpdateIdeaItems(ideaItems.map((i) => (i.id === updated.id ? updated : i)));
          setSuccessMsg(`ایده «${updated.title}» ذخیره شد.`);
        }}
      />

      <IdeaBrainstormDrawer
        open={brainstormOpen}
        initialDraft={[newTitle.trim(), newDesc.trim()].filter(Boolean).join(' — ')}
        onClose={() => setBrainstormOpen(false)}
        project={project}
        settings={settings}
        onAddIdea={(idea) => {
          const item: IdeaItem = {
            id: makeId('idea'),
            number: getNextIdeaNumber(ideaItems),
            title: idea.title,
            description: idea.description,
            priority: idea.priority,
            category: newCategory,
            targetSection: newSection.trim() || undefined,
            goalId:
              newGoalId ||
              (goalFilter !== 'all' && goalFilter !== 'unlinked' ? goalFilter : undefined),
            status: 'idea',
            prompt: idea.prompt,
            targetFiles: idea.targetFiles,
            commitMessage: idea.commitMessage,
            createdAt: new Date().toISOString(),
          };
          onUpdateIdeaItems([item, ...ideaItems]);
          setNewTitle('');
          setNewDesc('');
          setNewPriority('medium');
          setNewSection('');
          setNewGoalId('');
        }}
      />
    </div>
  );
}
