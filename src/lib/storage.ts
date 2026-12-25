import type { AISettings, IdeaItem, ProjectData, ProjectRoadmap, StageItem, TreeEntry } from '../types';
import { normalizeAISettings } from './aiKeyConfig';
import {
  getAllProjects as idbGetAllProjects,
  getFileTreeRecord as idbGetFileTreeRecord,
  getMeta as idbGetMeta,
  getStorageBackend,
  putProjects as idbPutProjects,
  saveFileTreeRecord as idbSaveFileTreeRecord,
  setMeta as idbSetMeta,
} from './idb';

const PROJECTS_KEY = 'masirsaz_projects_v1';
const ACTIVE_PROJECT_KEY = 'masirsaz_active_project_v1';
const AI_SETTINGS_KEY = 'masirsaz_ai_settings_v1';
const THEME_KEY = 'masirsaz_theme_v1';
const AUTO_PULL_KEY = 'masirsaz_auto_pull_v1';
const EDITOR_WIDTH_KEY = 'masirsaz_ai_editor_panel_width';
const MIGRATION_META_KEY = 'migrated_from_localstorage_v1';

const META_ACTIVE_PROJECT = 'activeProjectId';
const META_AI_SETTINGS = 'aiSettings';
const META_THEME = 'theme';
const META_AUTO_PULL = 'autoPullEnabled';
const META_EDITOR_WIDTH = 'editorPanelWidth';

let migrationPromise: Promise<void> | null = null;

export const DEFAULT_AI_SETTINGS: AISettings = {
  provider: 'server_gemini',
  model: '',
  baseUrl: '',
  apiKey: '',
  githubToken: '',
  providerConfigs: {},
  keyPool: [],
  multiModelMode: 'failover',
};

export function createDefaultProject(): ProjectData {
  const now = new Date().toISOString();
  return {
    id: 'proj_default',
    name: 'پروژه جدید من',
    repoUrl: '',
    mainGoal: '',
    goalChatHistory: [],
    ideas: '',
    goals: [],
    ideaItems: [],
    aiSuggestedIdeas: [],
    ideasChatHistory: [],
    roadmap: {
      summary: '',
      visionNotes: '',
      phases: [],
      updatedAt: now,
    },
    review: {
      critique: null,
      issues: [],
    },
    lastSyncReport: null,
    chatHistory: [
      {
        id: 'welcome_msg_default',
        role: 'assistant',
        content:
          'سلام! من دستیار کامل پروژه تو هستم. می‌توانی ریپازیتوری گیت‌هاب را کلون کنی یا حتی **یک پروژه کاملاً مستقل از صفر** بسازی، هدف اصلی‌ات را بنویسی، نقشه راه کامل و پرامپت‌ها را تولید کنی، و همین‌جا فایل‌های قابل دانلود (JSON، PDF، Markdown، کد و حتی تصویر) بسازی.',
        createdAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeProjectData(p: ProjectData): ProjectData {
  return {
    ...p,
    mainGoal: typeof p.mainGoal === 'string' ? p.mainGoal : '',
    goalChatHistory: Array.isArray(p.goalChatHistory) ? p.goalChatHistory : [],
    goals: Array.isArray(p.goals) ? p.goals : [],
    ideaItems: normalizeIdeaNumbers(Array.isArray(p.ideaItems) ? p.ideaItems : []),
    aiSuggestedIdeas: Array.isArray(p.aiSuggestedIdeas) ? p.aiSuggestedIdeas : [],
    ideasChatHistory: Array.isArray(p.ideasChatHistory) ? p.ideasChatHistory : [],
    review:
      p.review && typeof p.review === 'object'
        ? {
            critique: p.review.critique || null,
            issues: Array.isArray(p.review.issues) ? p.review.issues : [],
            audit: p.review.audit || null,
            monetization: p.review.monetization
              ? {
                  ...p.review.monetization,
                  actionPlan: Array.isArray(p.review.monetization.actionPlan)
                    ? p.review.monetization.actionPlan.map((step, idx) => ({
                        ...step,
                        id: step.id || `mstep_legacy_${idx}`,
                        targetFiles: Array.isArray(step.targetFiles) ? step.targetFiles : [],
                        prompt: typeof step.prompt === 'string' ? step.prompt : '',
                        commitMessage:
                          typeof step.commitMessage === 'string' ? step.commitMessage : '',
                        done: Boolean(step.done),
                      }))
                    : [],
                }
              : null,
            chatHistory: Array.isArray(p.review.chatHistory) ? p.review.chatHistory : [],
            monetizationChatHistory: Array.isArray(p.review.monetizationChatHistory)
              ? p.review.monetizationChatHistory
              : [],
            lastCheckedCommit: p.review.lastCheckedCommit,
            lastReviewedCommit:
              p.review.lastReviewedCommit || p.review.critique?.commitHash,
            lastReviewedRepoId: p.review.lastReviewedRepoId,
          }
        : { critique: null, issues: [], chatHistory: [] },
    designReviews:
      p.designReviews && typeof p.designReviews === 'object' ? p.designReviews : {},
    lastSyncReport: p.lastSyncReport || null,
  };
}

export function loadProjects(): ProjectData[] {
  try {
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (!raw) return [createDefaultProject()];
    const parsed = JSON.parse(raw) as ProjectData[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createDefaultProject()];
    }
    return parsed.map(normalizeProjectData);
  } catch (err) {
    console.warn('[storage] loadProjects failed:', err);
    return [createDefaultProject()];
  }
}

function stripHeavyAttachmentsForStorage(messages: ProjectData['chatHistory']) {
  return (messages || []).map((m) => {
    const nextAttachments =
      m.attachments && m.attachments.length > 0
        ? m.attachments.map((att) => ({
            id: att.id,
            name: att.name,
            mimeType: att.mimeType,
            size: att.size,
            kind: att.kind,
            data: att.kind === 'image' && att.data && att.data.length < 180_000 ? att.data : undefined,
          }))
        : undefined;
    const nextImages =
      m.generatedImages && m.generatedImages.length > 0
        ? m.generatedImages.filter((img) => img.dataUrl && img.dataUrl.length < 260_000)
        : undefined;
    const nextArtifacts =
      m.artifacts && m.artifacts.length > 0
        ? m.artifacts.map((art) =>
            art.content.length > 100_000
              ? { ...art, content: art.content.slice(0, 100_000) }
              : art
          )
        : undefined;
    return {
      ...m,
      attachments: nextAttachments,
      generatedImages: nextImages && nextImages.length > 0 ? nextImages : undefined,
      artifacts: nextArtifacts,
    };
  });
}

export function saveProjects(projects: ProjectData[]): boolean {
  try {
    const slim = projects.map((p) => ({
      ...p,
      chatHistory: stripHeavyAttachmentsForStorage(p.chatHistory),
      goalChatHistory: p.goalChatHistory
        ? stripHeavyAttachmentsForStorage(p.goalChatHistory)
        : undefined,
      ideasChatHistory: p.ideasChatHistory
        ? stripHeavyAttachmentsForStorage(p.ideasChatHistory)
        : undefined,
      ideaItems: (p.ideaItems || []).map((idea) => ({
        ...idea,
        chatHistory: idea.chatHistory
          ? stripHeavyAttachmentsForStorage(idea.chatHistory)
          : undefined,
      })),
      roadmap: {
        ...p.roadmap,
        phases: (p.roadmap.phases || []).map((ph) => ({
          ...ph,
          stages: (ph.stages || []).map((st) => ({
            ...st,
            chatHistory: st.chatHistory
              ? stripHeavyAttachmentsForStorage(st.chatHistory)
              : undefined,
          })),
        })),
      },
      review: p.review
        ? {
            ...p.review,
            chatHistory: p.review.chatHistory
              ? stripHeavyAttachmentsForStorage(p.review.chatHistory)
              : undefined,
            monetizationChatHistory: p.review.monetizationChatHistory
              ? stripHeavyAttachmentsForStorage(p.review.monetizationChatHistory)
              : undefined,
            issues: (p.review.issues || []).map((iss) => ({
              ...iss,
              chatHistory: iss.chatHistory
                ? stripHeavyAttachmentsForStorage(iss.chatHistory)
                : undefined,
            })),
          }
        : undefined,
      designReviews: p.designReviews
        ? Object.fromEntries(
            Object.entries(p.designReviews).map(([key, item]) => [
              key,
              item.updatedCode && item.updatedCode.length > 90_000
                ? { ...item, updatedCode: undefined }
                : item,
            ])
          )
        : undefined,
    }));
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(slim));
    return true;
  } catch (err) {
    console.warn('saveProjects failed (storage quota or access error):', err);
    return false;
  }
}

export function loadActiveProjectId(projects: ProjectData[]): string {
  try {
    if (typeof localStorage === 'undefined') return projects[0]?.id || '';
    const saved = localStorage.getItem(ACTIVE_PROJECT_KEY);
    if (saved && projects.some((p) => p.id === saved)) return saved;
  } catch (err) {
    console.warn('[storage] loadActiveProjectId failed:', err);
  }
  return projects[0]?.id || '';
}

export function saveActiveProjectId(id: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(ACTIVE_PROJECT_KEY, id);
  } catch (err) {
    console.warn('[storage] saveActiveProjectId failed:', err);
  }
}

export function loadAISettings(): AISettings {
  try {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_AI_SETTINGS, providerConfigs: {} };
    }
    const raw = localStorage.getItem(AI_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_AI_SETTINGS, providerConfigs: {} };
    const parsed = JSON.parse(raw) as Partial<AISettings>;
    return normalizeAISettings(parsed);
  } catch (err) {
    console.warn('[storage] loadAISettings failed:', err);
    return { ...DEFAULT_AI_SETTINGS, providerConfigs: {} };
  }
}

export function saveAISettings(settings: AISettings): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify(normalizeAISettings(settings)));
    return true;
  } catch (err) {
    console.warn('[storage] saveAISettings failed:', err);
    return false;
  }
}

export function loadTheme(): 'dark' | 'light' {
  try {
    if (typeof localStorage === 'undefined') return 'dark';
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'light' ? 'light' : 'dark';
  } catch (err) {
    console.warn('[storage] loadTheme failed:', err);
    return 'dark';
  }
}

export function saveTheme(theme: 'dark' | 'light'): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(THEME_KEY, theme);
  } catch (err) {
    console.warn('[storage] saveTheme failed:', err);
  }
}

export function loadAutoPullEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    const saved = localStorage.getItem(AUTO_PULL_KEY);
    if (saved === 'false') return false;
    return true;
  } catch (err) {
    console.warn('[storage] loadAutoPullEnabled failed:', err);
    return true;
  }
}

export function saveAutoPullEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(AUTO_PULL_KEY, enabled ? 'true' : 'false');
  } catch (err) {
    console.warn('[storage] saveAutoPullEnabled failed:', err);
  }
}

/* -------------------------------------------------------------------------- */
/*                     Async IndexedDB-backed Storage API                     */
/* -------------------------------------------------------------------------- */

export async function migrateLegacyLocalStorageToIDB(): Promise<void> {
  if (migrationPromise) return migrationPromise;

  migrationPromise = (async () => {
    try {
      const alreadyMigrated = await idbGetMeta<boolean>(MIGRATION_META_KEY);
      if (alreadyMigrated) return;

      if (typeof localStorage === 'undefined') {
        await idbSetMeta(MIGRATION_META_KEY, true);
        return;
      }

      // 1. Migrate legacy projects only if IndexedDB doesn't already hold projects
      const existingIdbProjects = await idbGetAllProjects();
      const rawProjects = localStorage.getItem(PROJECTS_KEY);
      if (existingIdbProjects.length === 0 && rawProjects) {
        try {
          const parsed = JSON.parse(rawProjects) as ProjectData[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            const normalized = parsed.map(normalizeProjectData);
            const saved = await idbPutProjects(normalized);
            if (saved && getStorageBackend() === 'indexeddb') {
              // Remove heavy legacy projects blob from localStorage only after durable IDB write
              localStorage.removeItem(PROJECTS_KEY);
            }
          }
        } catch (err) {
          console.warn('[storage] legacy projects migration failed:', err);
        }
      }

      // 2. Migrate lightweight settings/preferences
      const legacyActive = localStorage.getItem(ACTIVE_PROJECT_KEY);
      if (legacyActive && (await idbGetMeta<string>(META_ACTIVE_PROJECT)) === undefined) {
        await idbSetMeta(META_ACTIVE_PROJECT, legacyActive);
      }

      const legacyAISettings = localStorage.getItem(AI_SETTINGS_KEY);
      if (legacyAISettings && (await idbGetMeta<AISettings>(META_AI_SETTINGS)) === undefined) {
        try {
          await idbSetMeta(META_AI_SETTINGS, normalizeAISettings(JSON.parse(legacyAISettings)));
        } catch (err) {
          console.warn('[storage] legacy AI settings migration failed:', err);
        }
      }

      const legacyTheme = localStorage.getItem(THEME_KEY);
      if (
        (legacyTheme === 'light' || legacyTheme === 'dark') &&
        (await idbGetMeta<'dark' | 'light'>(META_THEME)) === undefined
      ) {
        await idbSetMeta(META_THEME, legacyTheme);
      }

      const legacyAutoPull = localStorage.getItem(AUTO_PULL_KEY);
      if (legacyAutoPull !== null && (await idbGetMeta<boolean>(META_AUTO_PULL)) === undefined) {
        await idbSetMeta(META_AUTO_PULL, legacyAutoPull !== 'false');
      }

      const legacyEditorWidth = localStorage.getItem(EDITOR_WIDTH_KEY);
      if (
        legacyEditorWidth !== null &&
        (await idbGetMeta<number>(META_EDITOR_WIDTH)) === undefined
      ) {
        const parsedWidth = Number(legacyEditorWidth);
        if (Number.isFinite(parsedWidth) && parsedWidth > 0) {
          await idbSetMeta(META_EDITOR_WIDTH, parsedWidth);
        }
      }

      await idbSetMeta(MIGRATION_META_KEY, true);
    } catch (err) {
      console.warn('[storage] migrateLegacyLocalStorageToIDB failed:', err);
    }
  })();

  return migrationPromise;
}

export async function loadProjectsAsync(): Promise<ProjectData[]> {
  try {
    await migrateLegacyLocalStorageToIDB();
    const stored = await idbGetAllProjects();
    if (!Array.isArray(stored) || stored.length === 0) {
      return [createDefaultProject()];
    }
    return stored.map(normalizeProjectData);
  } catch (err) {
    console.warn('[storage] loadProjectsAsync failed, falling back to sync loadProjects:', err);
    return loadProjects();
  }
}

export async function saveProjectsAsync(projects: ProjectData[]): Promise<boolean> {
  try {
    // Store full un-stripped projects, attachments, images, artifacts, and chats in IndexedDB
    const normalized = projects.map(normalizeProjectData);
    const saved = await idbPutProjects(normalized);
    if (!saved && getStorageBackend() === 'fallback') {
      return saveProjects(normalized);
    }
    return saved;
  } catch (err) {
    console.warn('[storage] saveProjectsAsync failed, trying localStorage fallback:', err);
    return saveProjects(projects);
  }
}

export async function loadActiveProjectIdAsync(projects: ProjectData[]): Promise<string> {
  try {
    await migrateLegacyLocalStorageToIDB();
    const saved = await idbGetMeta<string>(META_ACTIVE_PROJECT);
    if (saved && projects.some((p) => p.id === saved)) return saved;
  } catch (err) {
    console.warn('[storage] loadActiveProjectIdAsync failed:', err);
  }
  return loadActiveProjectId(projects);
}

export async function saveActiveProjectIdAsync(id: string): Promise<void> {
  const ok = await idbSetMeta(META_ACTIVE_PROJECT, id);
  if (!ok) {
    saveActiveProjectId(id);
  }
}

export async function loadAISettingsAsync(): Promise<AISettings> {
  try {
    await migrateLegacyLocalStorageToIDB();
    const saved = await idbGetMeta<Partial<AISettings>>(META_AI_SETTINGS);
    if (saved && typeof saved === 'object') {
      return normalizeAISettings(saved);
    }
  } catch (err) {
    console.warn('[storage] loadAISettingsAsync failed:', err);
  }
  return loadAISettings();
}

export async function saveAISettingsAsync(settings: AISettings): Promise<boolean> {
  const normalized = normalizeAISettings(settings);
  const ok = await idbSetMeta(META_AI_SETTINGS, normalized);
  if (!ok) {
    return saveAISettings(normalized);
  }
  return ok;
}

export async function loadThemeAsync(): Promise<'dark' | 'light'> {
  try {
    await migrateLegacyLocalStorageToIDB();
    const saved = await idbGetMeta<'dark' | 'light'>(META_THEME);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch (err) {
    console.warn('[storage] loadThemeAsync failed:', err);
  }
  return loadTheme();
}

export async function saveThemeAsync(theme: 'dark' | 'light'): Promise<void> {
  const ok = await idbSetMeta(META_THEME, theme);
  if (!ok) {
    saveTheme(theme);
  }
}

export async function loadAutoPullEnabledAsync(): Promise<boolean> {
  try {
    await migrateLegacyLocalStorageToIDB();
    const saved = await idbGetMeta<boolean>(META_AUTO_PULL);
    if (typeof saved === 'boolean') return saved;
  } catch (err) {
    console.warn('[storage] loadAutoPullEnabledAsync failed:', err);
  }
  return loadAutoPullEnabled();
}

export async function saveAutoPullEnabledAsync(enabled: boolean): Promise<void> {
  const ok = await idbSetMeta(META_AUTO_PULL, enabled);
  if (!ok) {
    saveAutoPullEnabled(enabled);
  }
}

export async function saveRepoFileTreeAsync(
  repoId: string,
  tree: TreeEntry[],
  projectId?: string
): Promise<boolean> {
  return idbSaveFileTreeRecord(repoId, tree, projectId);
}

export async function loadRepoFileTreeAsync(repoId: string): Promise<TreeEntry[] | null> {
  const rec = await idbGetFileTreeRecord(repoId);
  return rec?.tree ?? null;
}

export async function saveEditorPanelWidthAsync(width: number): Promise<void> {
  await idbSetMeta(META_EDITOR_WIDTH, width);
}

export async function loadEditorPanelWidthAsync(): Promise<number | null> {
  await migrateLegacyLocalStorageToIDB();
  const saved = await idbGetMeta<number>(META_EDITOR_WIDTH);
  if (typeof saved === 'number' && Number.isFinite(saved) && saved > 0) {
    return saved;
  }
  return null;
}

export function __resetStorageMigrationForTests(): void {
  migrationPromise = null;
}

export function getRoadmapStats(roadmap: ProjectRoadmap): {
  total: number;
  done: number;
  percent: number;
} {
  let total = 0;
  let done = 0;
  for (const phase of roadmap.phases || []) {
    for (const stage of phase.stages || []) {
      total += 1;
      if (stage.done) done += 1;
    }
  }
  return {
    total,
    done,
    percent: total === 0 ? 0 : Math.round((done / total) * 100),
  };
}

export function normalizeIdeaNumbers(items: IdeaItem[]): IdeaItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const used = new Set<number>();
  let maxNum = 0;
  for (const item of items) {
    if (typeof item.number === 'number' && Number.isInteger(item.number) && item.number > 0) {
      if (!used.has(item.number)) {
        used.add(item.number);
        if (item.number > maxNum) maxNum = item.number;
      }
    }
  }
  const missingSorted = items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => {
      if (typeof item.number !== 'number' || !Number.isInteger(item.number) || item.number <= 0) {
        return true;
      }
      return false;
    })
    .sort((a, b) => {
      const ta = Date.parse(a.item.createdAt || '') || 0;
      const tb = Date.parse(b.item.createdAt || '') || 0;
      if (ta !== tb) return ta - tb;
      return b.idx - a.idx;
    });

  const assignedById = new Map<string, number>();
  const duplicateTracker = new Set<number>();
  let nextNum = maxNum + 1;
  for (const { item } of missingSorted) {
    assignedById.set(item.id, nextNum++);
  }

  return items.map((item) => {
    const rawNum = item.number;
    if (typeof rawNum === 'number' && Number.isInteger(rawNum) && rawNum > 0) {
      if (!duplicateTracker.has(rawNum)) {
        duplicateTracker.add(rawNum);
        return item;
      }
      return { ...item, number: nextNum++ };
    }
    return { ...item, number: assignedById.get(item.id) ?? nextNum++ };
  });
}

export function getNextIdeaNumber(items: IdeaItem[]): number {
  let maxNum = 0;
  for (const item of items) {
    if (typeof item.number === 'number' && Number.isInteger(item.number) && item.number > maxNum) {
      maxNum = item.number;
    }
  }
  return maxNum + 1;
}

export function resolveStageIdeas(
  stage: StageItem,
  ideaItems: IdeaItem[]
): Array<{ id?: string; number: number; title?: string; status?: IdeaItem['status'] }> {
  const byId = new Map<string, IdeaItem>();
  const byNumber = new Map<number, IdeaItem>();
  for (const item of ideaItems) {
    byId.set(item.id, item);
    if (typeof item.number === 'number' && item.number > 0) {
      byNumber.set(item.number, item);
    }
  }

  const seenNumbers = new Set<number>();
  const resolved: Array<{ id?: string; number: number; title?: string; status?: IdeaItem['status'] }> = [];

  for (const id of stage.relatedIdeaIds || []) {
    const found = byId.get(id);
    if (found && typeof found.number === 'number' && !seenNumbers.has(found.number)) {
      seenNumbers.add(found.number);
      resolved.push({
        id: found.id,
        number: found.number,
        title: found.title,
        status: found.status,
      });
    }
  }

  for (const num of stage.relatedIdeaNumbers || []) {
    if (typeof num !== 'number' || num <= 0 || seenNumbers.has(num)) continue;
    seenNumbers.add(num);
    const found = byNumber.get(num);
    resolved.push({
      id: found?.id,
      number: num,
      title: found?.title,
      status: found?.status,
    });
  }

  return resolved.sort((a, b) => a.number - b.number);
}

export function exportProjectToMarkdown(project: ProjectData): string {
  const ideaItems = normalizeIdeaNumbers(project.ideaItems || []);
  const lines: string[] = [];
  lines.push(`# ${project.name}`);
  if (project.repoUrl) {
    lines.push(`> ریپازیتوری: \`${project.repoUrl}\``);
  }
  lines.push('');
  if (project.roadmap.summary) {
    lines.push('## خلاصه پروژه');
    lines.push(project.roadmap.summary);
    lines.push('');
  }
  const goals = Array.isArray(project.goals) ? project.goals : [];
  if (goals.length > 0) {
    lines.push('## اهداف پروژه');
    goals.forEach((goal, idx) => {
      lines.push(
        `- [${goal.done ? 'x' : ' '}] **هدف ${idx + 1}: ${goal.title}** (${goal.priority})${goal.description ? ` — ${goal.description}` : ''}`
      );
    });
    lines.push('');
  }
  if (ideaItems.length > 0) {
    lines.push('## لیست ایده‌ها');
    const sortedIdeas = [...ideaItems].sort((a, b) => (a.number || 0) - (b.number || 0));
    for (const idea of sortedIdeas) {
      const check = idea.status === 'done' ? 'x' : ' ';
      lines.push(`- [${check}] **ایده #${idea.number}:** ${idea.title}${idea.description ? ` — ${idea.description}` : ''}`);
      if (idea.targetFiles?.length) {
        lines.push(`  - **فایل‌های مرتبط:** ${idea.targetFiles.map((f) => `\`${f}\``).join('، ')}`);
      }
      if (idea.commitMessage) {
        lines.push(`  - **پیام کامیت:** \`${idea.commitMessage}\``);
      }
      if (idea.prompt?.trim()) {
        lines.push('  ```text');
        lines.push(idea.prompt.trim());
        lines.push('  ```');
      }
    }
    lines.push('');
  }
  if (project.ideas) {
    lines.push('## ایده‌ها و اهداف');
    lines.push(project.ideas);
    lines.push('');
  }
  lines.push('## نقشه راه و پرامپت‌ها');
  lines.push('');
  for (const phase of project.roadmap.phases) {
    lines.push(`### ${phase.title}`);
    if (phase.description) lines.push(phase.description);
    lines.push('');
    for (const stage of phase.stages) {
      lines.push(`#### [${stage.done ? 'x' : ' '}] ${stage.title}`);
      const linked = resolveStageIdeas(stage, ideaItems);
      if (linked.length > 0) {
        lines.push(
          `- **مربوط به ایده:** ${linked
            .map((l) => (l.title ? `#${l.number} (${l.title})` : `#${l.number}`))
            .join('، ')}`
        );
      }
      if (stage.description) lines.push(stage.description);
      if (stage.targetFiles?.length) {
        lines.push(`- **فایل‌های مرتبط:** ${stage.targetFiles.map((f) => `\`${f}\``).join('، ')}`);
      }
      if (stage.commitMessage) {
        lines.push(`- **پیام کامیت:** \`${stage.commitMessage}\``);
      }
      lines.push('');
      lines.push('```text');
      lines.push(stage.prompt);
      lines.push('```');
      lines.push('');
    }
  }
  return lines.join('\n');
}

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
