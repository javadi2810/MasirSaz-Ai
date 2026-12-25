import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatMessage, ProjectData, TreeEntry } from '../types';
import {
  __setIdbFallbackForTests,
  clearAllStorage,
  deleteProject,
  deleteRepoFiles,
  extractProjectChatRecords,
  getAllChatHistoriesForProject,
  getAllProjects,
  getChatHistoryRecord,
  getFileRecord,
  getFileTreeRecord,
  getMeta,
  getProject,
  getStorageBackend,
  mergeProjectChatRecords,
  putProject,
  putProjects,
  saveChatHistoryRecord,
  saveFileRecord,
  saveFileTreeRecord,
  setMeta,
} from './idb';
import {
  __resetStorageMigrationForTests,
  createDefaultProject,
  loadActiveProjectIdAsync,
  loadAISettingsAsync,
  loadAutoPullEnabledAsync,
  loadProjectsAsync,
  loadRepoFileTreeAsync,
  loadThemeAsync,
  saveActiveProjectIdAsync,
  saveAISettingsAsync,
  saveAutoPullEnabledAsync,
  saveProjectsAsync,
  saveRepoFileTreeAsync,
  saveThemeAsync,
} from './storage';

function makeRichProject(id: string, name: string): ProjectData {
  const base = createDefaultProject();
  const largeAttachmentData = 'data:image/png;base64,' + 'A'.repeat(300_000);
  const largeArtifact = 'X'.repeat(150_000);
  const msg: ChatMessage = {
    id: `msg_${id}`,
    role: 'assistant',
    content: 'پیام با فایل و تصویر سنگین',
    createdAt: '2026-01-01T00:00:00.000Z',
    attachments: [
      {
        id: 'att_1',
        name: 'mockup.png',
        mimeType: 'image/png',
        size: largeAttachmentData.length,
        kind: 'image',
        data: largeAttachmentData,
      },
    ],
    artifacts: [
      {
        id: 'art_1',
        filename: 'report.md',
        mimeType: 'text/markdown',
        kind: 'markdown',
        content: largeArtifact,
      },
    ],
  };

  return {
    ...base,
    id,
    name,
    repoId: `repo_${id}`,
    chatHistory: [msg],
    goalChatHistory: [msg],
    ideasChatHistory: [msg],
    ideaItems: [
      {
        id: `idea_${id}`,
        number: 1,
        title: 'ایده تستی',
        description: 'توضیح',
        priority: 'high',
        status: 'idea',
        chatHistory: [msg],
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    roadmap: {
      summary: 'خلاصه',
      visionNotes: '',
      updatedAt: '2026-01-01T00:00:00.000Z',
      phases: [
        {
          id: 'ph1',
          title: 'فاز ۱',
          description: '',
          stages: [
            {
              id: 'st1',
              title: 'مرحله ۱',
              description: '',
              targetFiles: ['src/App.tsx'],
              prompt: 'تست',
              commitMessage: 'feat: test',
              done: false,
              chatHistory: [msg],
            },
          ],
        },
      ],
    },
    review: {
      critique: null,
      chatHistory: [msg],
      monetizationChatHistory: [msg],
      issues: [
        {
          id: 'iss1',
          title: 'ایراد تستی',
          severity: 'medium',
          category: 'ui',
          whyProblem: 'توضیح',
          solution: 'راه‌حل',
          targetFiles: [],
          prompt: '',
          commitMessage: '',
          status: 'open',
          chatHistory: [msg],
        },
      ],
    },
  };
}

test('extractProjectChatRecords and mergeProjectChatRecords preserve full heavy attachments without truncation', () => {
  const project = makeRichProject('p_heavy', 'پروژه سنگین');
  const records = extractProjectChatRecords(project);
  assert.equal(records.length, 8);

  const stripped: ProjectData = {
    ...project,
    chatHistory: [],
    goalChatHistory: [],
    ideasChatHistory: [],
    ideaItems: (project.ideaItems || []).map((i) => ({ ...i, chatHistory: undefined })),
    roadmap: {
      ...project.roadmap,
      phases: project.roadmap.phases.map((ph) => ({
        ...ph,
        stages: ph.stages.map((st) => ({ ...st, chatHistory: undefined })),
      })),
    },
    review: {
      ...project.review!,
      chatHistory: [],
      monetizationChatHistory: [],
      issues: project.review!.issues.map((iss) => ({ ...iss, chatHistory: undefined })),
    },
  };

  const merged = mergeProjectChatRecords(stripped, records);
  assert.equal(merged.chatHistory[0].attachments?.[0].data?.length, 300_022);
  assert.equal(merged.chatHistory[0].artifacts?.[0].content.length, 150_000);
  assert.equal(merged.roadmap.phases[0].stages[0].chatHistory?.length, 1);
  assert.equal(merged.review?.issues[0].chatHistory?.length, 1);
  assert.equal(merged.ideaItems?.[0].chatHistory?.length, 1);
});

test('idb fallback layer handles projects, chats, files, meta, and cascading deletes cleanly', async () => {
  __setIdbFallbackForTests(true);
  __resetStorageMigrationForTests();
  assert.equal(getStorageBackend(), 'fallback');

  const p1 = makeRichProject('p1', 'پروژه اول');
  const p2 = makeRichProject('p2', 'پروژه دوم');

  assert.equal(await putProject(p1), true);
  assert.equal(await putProject(p2), true);
  assert.equal((await getAllProjects()).length, 2);
  assert.equal((await getProject('p1'))?.name, 'پروژه اول');

  const tree: TreeEntry[] = [
    { path: 'src', name: 'src', type: 'dir' },
    { path: 'src/index.ts', name: 'index.ts', type: 'file', size: 120 },
  ];
  assert.equal(await saveFileTreeRecord('repo_p1', tree, 'p1'), true);
  assert.deepEqual((await getFileTreeRecord('repo_p1'))?.tree, tree);

  assert.equal(await saveFileRecord('repo_p1', 'src/index.ts', 'console.log(1);', { projectId: 'p1' }), true);
  assert.equal((await getFileRecord('repo_p1', 'src/index.ts'))?.content, 'console.log(1);');

  assert.equal(await saveChatHistoryRecord('p1', 'main', p1.chatHistory), true);
  assert.equal((await getChatHistoryRecord('p1', 'main'))?.length, 1);
  assert.equal((await getAllChatHistoriesForProject('p1')).length, 1);

  assert.equal(await setMeta('theme', 'light'), true);
  assert.equal(await getMeta('theme'), 'light');

  // Deleting p1 cascades to p1 files & chats while keeping p2 intact
  await deleteProject('p1');
  assert.equal(await getProject('p1'), undefined);
  assert.equal(await getFileTreeRecord('repo_p1'), undefined);
  assert.equal((await getAllChatHistoriesForProject('p1')).length, 0);
  assert.equal((await getProject('p2'))?.id, 'p2');

  await saveFileRecord('repo_p2', 'README.md', '# hi', { projectId: 'p2' });
  await deleteRepoFiles('repo_p2');
  assert.equal(await getFileRecord('repo_p2', 'README.md'), undefined);

  await putProjects([p2]);
  assert.equal((await getAllProjects()).length, 1);

  await clearAllStorage();
  assert.equal((await getAllProjects()).length, 0);
  assert.equal(await getMeta('theme'), undefined);
});

test('storage async APIs persist and load projects, settings, and file trees through fallback cleanly', async () => {
  __setIdbFallbackForTests(true);
  __resetStorageMigrationForTests();

  const p = makeRichProject('async_1', 'پروژه Async');
  assert.equal(await saveProjectsAsync([p]), true);
  const loaded = await loadProjectsAsync();
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].id, 'async_1');
  assert.equal(loaded[0].chatHistory[0].attachments?.[0].data?.length, 300_022);

  await saveActiveProjectIdAsync('async_1');
  assert.equal(await loadActiveProjectIdAsync(loaded), 'async_1');

  await saveAISettingsAsync({
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    baseUrl: '',
    apiKey: '',
    githubToken: '',
    providerConfigs: {},
    keyPool: [],
    multiModelMode: 'failover',
  });
  const settings = await loadAISettingsAsync();
  assert.equal(settings.provider, 'gemini');
  assert.equal(settings.model, 'gemini-2.5-flash');

  await saveThemeAsync('light');
  assert.equal(await loadThemeAsync(), 'light');

  await saveAutoPullEnabledAsync(false);
  assert.equal(await loadAutoPullEnabledAsync(), false);

  const tree: TreeEntry[] = [{ path: 'package.json', name: 'package.json', type: 'file', size: 42 }];
  assert.equal(await saveRepoFileTreeAsync('repo_async_1', tree, 'async_1'), true);
  assert.deepEqual(await loadRepoFileTreeAsync('repo_async_1'), tree);

  await clearAllStorage();
  __setIdbFallbackForTests(false);
  __resetStorageMigrationForTests();
});
