'use client';

import { useMemo, useState } from 'react';
import {
  Blocks,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  ExternalLink,
  GitBranch,
  Loader2,
  Palette,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type {
  AISettings,
  ComponentDesignReview,
  EditorSkillCategory,
  EditorSkillItem,
  ProjectData,
} from '@/types';
import { fetchSkillRepoApi } from '@/lib/api';
import {
  PRESET_EDITOR_SKILLS,
  SKILL_CATEGORY_LABELS,
  buildPresetSkillItem,
  getEnabledEditorSkills,
  makeCustomSkillId,
  normalizeSkillRepoSlug,
} from '@/lib/editorSkills';
import { DesignStudioView } from './DesignStudioView';

interface EditorSkillsViewProps {
  project: ProjectData;
  settings: AISettings;
  onChangeSkills: (nextSkills: EditorSkillItem[]) => void;
  onSaveDesignReview: (filePath: string, review: ComponentDesignReview) => void;
  onRemoveDesignDraft: (filePath: string) => void;
  onGoToRepo: () => void;
  onOpenCodeEditor: () => void;
}

type SubTab = 'skills' | 'design_studio';
type InstallMode = 'github' | 'manual';

export function EditorSkillsView({
  project,
  settings,
  onChangeSkills,
  onSaveDesignReview,
  onRemoveDesignDraft,
  onGoToRepo,
  onOpenCodeEditor,
}: EditorSkillsViewProps) {
  const skills = useMemo(() => project.editorSkills || [], [project.editorSkills]);
  const enabledSkills = useMemo(() => getEnabledEditorSkills(skills), [skills]);

  const [subTab, setSubTab] = useState<SubTab>('skills');
  const [installMode, setInstallMode] = useState<InstallMode>('github');
  const [githubUrl, setGithubUrl] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualRepoUrl, setManualRepoUrl] = useState('');
  const [manualCategory, setManualCategory] = useState<EditorSkillCategory>('code_quality');
  const [manualInstructions, setManualInstructions] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const installedBySlug = useMemo(() => {
    const map = new Map<string, EditorSkillItem>();
    for (const s of skills) {
      if (s.repoSlug) map.set(s.repoSlug.toLowerCase(), s);
    }
    return map;
  }, [skills]);

  const notify = (text: string, tone: 'ok' | 'err' = 'ok') => {
    setFeedback({ text, tone });
  };

  const handleInstallPreset = async (presetId: string, syncLive: boolean) => {
    const preset = PRESET_EDITOR_SKILLS.find((p) => p.id === presetId);
    if (!preset) return;
    setFeedback(null);

    const existing = skills.find(
      (s) => s.id === preset.id || s.repoSlug?.toLowerCase() === preset.repoSlug.toLowerCase()
    );

    if (!syncLive) {
      if (existing) {
        onChangeSkills(skills.map((s) => (s.id === existing.id ? { ...s, enabled: true } : s)));
        notify(`اسکیل ${preset.name} دوباره فعال شد و به ادیتور متصل است.`);
        return;
      }
      onChangeSkills([buildPresetSkillItem(preset), ...skills]);
      notify(`اسکیل ${preset.name} نصب و به AI Code Editor متصل شد.`);
      return;
    }

    setBusyId(preset.id);
    try {
      const { skill } = await fetchSkillRepoApi({
        repoUrl: preset.repoUrl,
        githubToken: settings.githubToken,
      });
      const mergedInstructions = [preset.instructions, skill.instructions]
        .filter(Boolean)
        .join('\n\n---\n')
        .slice(0, 3_600);
      if (existing) {
        onChangeSkills(
          skills.map((s) =>
            s.id === existing.id
              ? {
                  ...s,
                  enabled: true,
                  instructions: mergedInstructions,
                  syncedAt: skill.syncedAt,
                  syncedFiles: skill.syncedFiles,
                }
              : s
          )
        );
      } else {
        onChangeSkills([
          buildPresetSkillItem(preset, {
            instructions: mergedInstructions,
            syncedAt: skill.syncedAt,
            syncedFiles: skill.syncedFiles,
          }),
          ...skills,
        ]);
      }
      notify(
        `اسکیل ${preset.name} با محتوای واقعی گیت‌هاب همگام‌سازی و متصل شد${
          skill.syncedFiles.length ? ` (${skill.syncedFiles.join('، ')})` : ''
        }.`
      );
    } catch (err) {
      // Fallback: still install preset rules cleanly even if GitHub fetch fails
      if (!existing) {
        onChangeSkills([buildPresetSkillItem(preset), ...skills]);
      }
      notify(
        `${preset.name} با دستورالعمل پایه نصب شد (دریافت مستقیم از گیت‌هاب ناموفق بود: ${
          err instanceof Error ? err.message : 'خطای شبکه'
        }).`,
        'err'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleInstallFromGithub = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const slug = normalizeSkillRepoSlug(githubUrl);
    if (!slug) {
      notify('لینک معتبر گیت‌هاب وارد کنید (مثال: https://github.com/owner/repo یا owner/repo).', 'err');
      return;
    }

    setBusyId('github_install');
    try {
      const { skill } = await fetchSkillRepoApi({
        repoUrl: githubUrl,
        githubToken: settings.githubToken,
      });

      const existing = installedBySlug.get(skill.repoSlug.toLowerCase());
      if (existing) {
        onChangeSkills(
          skills.map((s) =>
            s.id === existing.id
              ? {
                  ...s,
                  name: skill.name,
                  description: skill.description,
                  instructions: skill.instructions,
                  syncedAt: skill.syncedAt,
                  syncedFiles: skill.syncedFiles,
                  enabled: true,
                }
              : s
          )
        );
        notify(`اسکیل ${skill.repoSlug} به‌روزرسانی و فعال شد.`);
      } else {
        const nextItem: EditorSkillItem = {
          id: makeCustomSkillId(skill.repoSlug),
          name: skill.name,
          repoSlug: skill.repoSlug,
          repoUrl: skill.repoUrl,
          category: 'custom',
          sourceType: 'github',
          description: skill.description,
          instructions: skill.instructions,
          enabled: true,
          installedAt: new Date().toISOString(),
          syncedAt: skill.syncedAt,
          syncedFiles: skill.syncedFiles,
        };
        onChangeSkills([nextItem, ...skills]);
        notify(
          `اسکیل ${skill.repoSlug} نصب و به ادیتور متصل شد${
            skill.syncedFiles.length ? ` (${skill.syncedFiles.join('، ')})` : ''
          }.`
        );
      }
      setGithubUrl('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'خطا در اتصال به ریپازیتوری گیت‌هاب.', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleInstallManual = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanName = manualName.trim();
    const cleanInstr = manualInstructions.trim();
    if (!cleanName || !cleanInstr) {
      notify('نام اسکیل و دستورالعمل آن را وارد کنید.', 'err');
      return;
    }
    const slug = manualRepoUrl.trim() ? normalizeSkillRepoSlug(manualRepoUrl) || undefined : undefined;
    const item: EditorSkillItem = {
      id: makeCustomSkillId(cleanName),
      name: cleanName,
      repoSlug: slug,
      repoUrl: slug ? `https://github.com/${slug}` : manualRepoUrl.trim() || undefined,
      category: manualCategory,
      sourceType: 'manual',
      description: `اسکیل سفارشی اضافه‌شده به‌صورت دستی (${SKILL_CATEGORY_LABELS[manualCategory]})`,
      instructions: cleanInstr,
      enabled: true,
      installedAt: new Date().toISOString(),
    };
    onChangeSkills([item, ...skills]);
    setManualName('');
    setManualRepoUrl('');
    setManualInstructions('');
    notify(`اسکیل دستی «${cleanName}» نصب و برای AI Code Editor فعال شد.`);
  };

  const handleToggleSkill = (id: string) => {
    onChangeSkills(skills.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)));
  };

  const handleDeleteSkill = (id: string) => {
    onChangeSkills(skills.filter((s) => s.id !== id));
    if (expandedId === id) setExpandedId(null);
  };

  const handleSyncInstalled = async (item: EditorSkillItem) => {
    if (!item.repoUrl) return;
    setBusyId(item.id);
    setFeedback(null);
    try {
      const { skill } = await fetchSkillRepoApi({
        repoUrl: item.repoUrl,
        githubToken: settings.githubToken,
      });
      onChangeSkills(
        skills.map((s) =>
          s.id === item.id
            ? {
                ...s,
                instructions: skill.instructions,
                syncedAt: skill.syncedAt,
                syncedFiles: skill.syncedFiles,
              }
            : s
        )
      );
      notify(`محتوای اسکیل ${item.name} از گیت‌هاب تازه شد.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'همگام‌سازی انجام نشد.', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveEditedInstructions = (item: EditorSkillItem) => {
    const next = (editingDraft[item.id] ?? item.instructions).trim();
    if (!next) return;
    onChangeSkills(
      skills.map((s) => (s.id === item.id ? { ...s, instructions: next } : s))
    );
    notify(`دستورالعمل اسکیل «${item.name}» ذخیره شد.`);
  };

  const activeModeLabel =
    (settings.codingMultiMode || settings.multiModelMode) === 'synthesize'
      ? 'چند AI همزمان (ادغام بهترین کد)'
      : 'تک AI با بازبینی دومرحله‌ای Clean Code';

  return (
    <div className="space-y-6">
      {/* Header + Sub-tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-950 dark:text-[#f4f4f6]">
            اسکیل‌ها و اتصالات AI Code Editor
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-[#9898a3] leading-6">
            مخازن طراحی، قوانین ضد کلیشه و اسکیل‌های دستی را متصل کن تا ادیتور دقیقاً با همان استانداردها کد بنویسد.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#14151a] border border-zinc-200 dark:border-white/[0.07]">
            <button
              type="button"
              onClick={() => setSubTab('skills')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'skills'
                  ? 'bg-white dark:bg-[#1f2028] text-zinc-950 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Blocks className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294]" />
              <span>اسکیل و اتصالات</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('design_studio')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'design_studio'
                  ? 'bg-white dark:bg-[#1f2028] text-zinc-950 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Palette className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294]" />
              <span>نقد کامپوننت</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenCodeEditor}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-white dark:text-[#09090b] text-xs font-semibold transition-opacity cursor-pointer whitespace-nowrap"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>باز کردن کد ادیتور</span>
          </button>
        </div>
      </div>

      {subTab === 'design_studio' ? (
        <DesignStudioView
          project={project}
          settings={settings}
          onSaveDesignReview={onSaveDesignReview}
          onRemoveDesignDraft={onRemoveDesignDraft}
          onGoToRepo={onGoToRepo}
        />
      ) : (
        <div className="space-y-6">
          {/* Transparency Banner: What AI Code Editor is ACTUALLY using right now */}
          <section className="rounded-2xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#111114] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-[#f4f4f6]">
                AI Code Editor الان دقیقاً از چه چیزهایی استفاده می‌کند؟
              </h2>
              <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-[#00d294]">
                {enabledSkills.length} اسکیل فعال
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1 border-t border-zinc-200/80 dark:border-white/[0.06] text-xs">
              <div className="space-y-1">
                <div className="text-zinc-500 dark:text-zinc-500">موتور کدنویسی و بازبینی</div>
                <div className="font-medium text-zinc-900 dark:text-zinc-100">{activeModeLabel}</div>
              </div>
              <div className="space-y-1">
                <div className="text-zinc-500 dark:text-zinc-500">مدیریت کانتکست مخزن</div>
                <div className="font-medium text-zinc-900 dark:text-zinc-100">
                  Smart Chunking · کش LRU · باطل‌سازی روی ذخیره
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-zinc-500 dark:text-zinc-500">اسکیل‌های متصل به پرامپت</div>
                <div className="font-medium text-zinc-900 dark:text-zinc-100">
                  {enabledSkills.length > 0
                    ? enabledSkills.map((s) => s.name).join(' · ')
                    : 'هنوز هیچ اسکیلی فعال نشده است'}
                </div>
              </div>
            </div>
          </section>

          {feedback && (
            <div
              className={`rounded-xl px-4 py-3 text-xs leading-6 border ${
                feedback.tone === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Install from GitHub or Manual Entry */}
          <section className="rounded-2xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#111114] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-[#f4f4f6]">
                  نصب اسکیل یا اتصال ریپازیتوری جدید
                </h2>
                <p className="text-xs text-zinc-500 dark:text-[#9898a3]">
                  لینک گیت‌هاب را وارد کن تا فایل‌های <code dir="ltr" className="font-mono">SKILL.md</code> / <code dir="ltr" className="font-mono">README.md</code> خوانده شوند، یا قوانین اختصاصی را دستی بساز.
                </p>
              </div>
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#17171c] border border-zinc-200 dark:border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setInstallMode('github')}
                  className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    installMode === 'github'
                      ? 'bg-white dark:bg-[#24262f] text-zinc-950 dark:text-zinc-100'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  لینک گیت‌هاب
                </button>
                <button
                  type="button"
                  onClick={() => setInstallMode('manual')}
                  className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    installMode === 'manual'
                      ? 'bg-white dark:bg-[#24262f] text-zinc-950 dark:text-zinc-100'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  نصب دستی
                </button>
              </div>
            </div>

            {installMode === 'github' ? (
              <form onSubmit={(e) => void handleInstallFromGithub(e)} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  dir="ltr"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo"
                  className="flex-1 min-w-0 rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0a0b0e] px-3.5 py-2.5 font-mono text-base sm:text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 dark:focus:border-[#00d294]"
                />
                <button
                  type="submit"
                  disabled={busyId === 'github_install'}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-white dark:text-[#09090b] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {busyId === 'github_install' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <GitBranch className="w-3.5 h-3.5" />
                  )}
                  <span>دریافت و اتصال</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleInstallManual} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="نام اسکیل (مثلاً Clean React Rules)"
                    className="rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0a0b0e] px-3.5 py-2 text-base sm:text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500 dark:focus:border-[#00d294]"
                  />
                  <select
                    value={manualCategory}
                    onChange={(e) => setManualCategory(e.target.value as EditorSkillCategory)}
                    className="rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0a0b0e] px-3 py-2 text-base sm:text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-emerald-500 dark:focus:border-[#00d294]"
                  >
                    {Object.entries(SKILL_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    dir="ltr"
                    value={manualRepoUrl}
                    onChange={(e) => setManualRepoUrl(e.target.value)}
                    placeholder="لینک مرجع (اختیاری)"
                    className="rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0a0b0e] px-3.5 py-2 font-mono text-base sm:text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500 dark:focus:border-[#00d294]"
                  />
                </div>
                <textarea
                  rows={4}
                  value={manualInstructions}
                  onChange={(e) => setManualInstructions(e.target.value)}
                  placeholder="دستورالعمل‌ها، قوانین طراحی یا الگوهای کدنویسی که می‌خواهی AI Code Editor همیشه رعایت کند..."
                  className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0a0b0e] px-3.5 py-2.5 text-base sm:text-xs leading-6 text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500 dark:focus:border-[#00d294]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-white dark:text-[#09090b] text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>نصب اسکیل دستی</span>
                </button>
              </form>
            )}
          </section>

          {/* Featured 5 Presets from User's List */}
          <section className="space-y-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-[#f4f4f6]">
                اسکیل‌ها و سیستم‌های پیشنهادی گیت‌هاب
              </h2>
              <p className="text-xs text-zinc-500 dark:text-[#9898a3]">
                هرکدام را که نصب و فعال کنی، دستورالعمل آن مستقیم در پرامپت AI Code Editor اعمال می‌شود.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {PRESET_EDITOR_SKILLS.map((preset) => {
                const installed = installedBySlug.get(preset.repoSlug.toLowerCase());
                const isBusy = busyId === preset.id;
                return (
                  <div
                    key={preset.id}
                    className="rounded-2xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#111114] p-4 flex flex-col justify-between gap-3.5"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100 truncate">
                            {preset.name}
                          </h3>
                          <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                            <span dir="ltr" className="font-mono truncate">
                              {preset.repoSlug}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{SKILL_CATEGORY_LABELS[preset.category]}</span>
                          </div>
                        </div>
                        <a
                          href={preset.repoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`باز کردن ${preset.repoSlug} در گیت‌هاب`}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.06] shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                      <p className="text-xs text-zinc-600 dark:text-[#a1a1aa] leading-5">
                        {preset.description}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200/70 dark:border-white/[0.06]">
                      <span
                        className={`text-[11px] font-medium ${
                          installed?.enabled
                            ? 'text-emerald-700 dark:text-[#00d294]'
                            : installed
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-zinc-500 dark:text-zinc-500'
                        }`}
                      >
                        {installed?.enabled
                          ? 'متصل و فعال'
                          : installed
                          ? 'نصب‌شده (غیرفعال)'
                          : 'متصل نیست'}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleInstallPreset(preset.id, true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] hover:border-emerald-500/40 dark:hover:border-[#00d294]/40 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          <span>همگام‌سازی گیت‌هاب</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || Boolean(installed?.enabled)}
                          onClick={() => void handleInstallPreset(preset.id, false)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 disabled:opacity-45 text-white dark:text-[#09090b] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <Check className="w-3 h-3" />
                          <span>{installed?.enabled ? 'متصل' : 'اتصال'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Installed Skills List */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-[#f4f4f6]">
                اسکیل‌های نصب‌شده در این پروژه ({skills.length})
              </h2>
            </div>

            {skills.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-white/[0.1] p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                هنوز هیچ اسکیلی به این پروژه متصل نشده است. یکی از پیشنهادهای بالا را متصل کن یا لینک گیت‌هاب / اسکیل دستی اضافه کن.
              </div>
            ) : (
              <div className="divide-y divide-zinc-200 dark:divide-white/[0.06] rounded-2xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#111114] overflow-hidden">
                {skills.map((item) => {
                  const isOpen = expandedId === item.id;
                  const draftValue = editingDraft[item.id] ?? item.instructions;
                  const isSyncing = busyId === item.id;
                  return (
                    <div key={item.id} className="p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                              {item.name}
                            </span>
                            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              {SKILL_CATEGORY_LABELS[item.category]}
                              {item.repoSlug ? ` · ${item.repoSlug}` : ''}
                              {item.syncedFiles?.length ? ` · ${item.syncedFiles.join(', ')}` : ''}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-500 dark:text-[#9898a3] leading-5">
                            {item.description}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            aria-pressed={item.enabled}
                            onClick={() => handleToggleSkill(item.id)}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              item.enabled
                                ? 'bg-emerald-600/12 dark:bg-[#00d294]/15 text-emerald-700 dark:text-[#00d294] border border-emerald-500/30 dark:border-[#00d294]/35'
                                : 'bg-zinc-100 dark:bg-white/[0.04] text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-white/[0.08]'
                            }`}
                          >
                            {item.enabled ? 'فعال در ادیتور' : 'غیرفعال'}
                          </button>

                          {item.repoUrl && (
                            <button
                              type="button"
                              disabled={isSyncing}
                              onClick={() => void handleSyncInstalled(item)}
                              title="همگام‌سازی دوباره از گیت‌هاب"
                              aria-label={`همگام‌سازی ${item.name}`}
                              className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 cursor-pointer"
                            >
                              {isSyncing ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setExpandedId(isOpen ? null : item.id)}
                            title="مشاهده و ویرایش دستورالعمل"
                            aria-label="ویرایش دستورالعمل اسکیل"
                            className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 cursor-pointer"
                          >
                            {isOpen ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteSkill(item.id)}
                            title="حذف اسکیل"
                            aria-label={`حذف ${item.name}`}
                            className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] text-zinc-400 hover:text-rose-500 hover:border-rose-500/30 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="space-y-2 pt-2 border-t border-zinc-200/70 dark:border-white/[0.06]">
                          <textarea
                            rows={5}
                            value={draftValue}
                            onChange={(e) =>
                              setEditingDraft((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0a0b0e] p-3 font-mono text-base sm:text-[11.5px] leading-5 text-zinc-900 dark:text-zinc-200 focus:outline-none focus:border-emerald-500 dark:focus:border-[#00d294]"
                            dir="ltr"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleSaveEditedInstructions(item)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-white dark:text-[#09090b] text-xs font-semibold cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>ذخیره دستورالعمل</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
