import type { ChatMessage, ProjectData, TreeEntry } from '../types';

const DB_NAME = 'masirsaz_db';
const DB_VERSION = 1;

export const STORE_PROJECTS = 'projects';
export const STORE_FILES = 'files';
export const STORE_CHATS = 'chats';
export const STORE_META = 'meta';

export type StorageBackend = 'indexeddb' | 'fallback';

export interface StoredMetaRecord<T = unknown> {
  key: string;
  value: T;
  updatedAt: string;
}

export interface StoredFileTreeRecord {
  key: string; // `tree:${repoId}`
  kind: 'tree';
  repoId: string;
  projectId?: string;
  tree: TreeEntry[];
  updatedAt: string;
}

export interface StoredFileContentRecord {
  key: string; // `file:${repoId}:${path}`
  kind: 'file';
  repoId: string;
  projectId?: string;
  path: string;
  content: string;
  mimeType?: string;
  size?: number;
  updatedAt: string;
}

export type StoredFileRecord = StoredFileTreeRecord | StoredFileContentRecord;

export interface StoredChatRecord {
  key: string; // `${projectId}::${scope}`
  projectId: string;
  scope: string;
  messages: ChatMessage[];
  updatedAt: string;
}

interface FallbackState {
  projects: Map<string, ProjectData>;
  files: Map<string, StoredFileRecord>;
  chats: Map<string, StoredChatRecord>;
  meta: Map<string, StoredMetaRecord>;
}

const FALLBACK_PREFIX = 'masirsaz_idb_fallback_v1_';

let dbPromise: Promise<IDBDatabase | null> | null = null;
let activeBackend: StorageBackend | null = null;
let forceFallbackForTests = false;

const fallbackMemory: FallbackState = {
  projects: new Map(),
  files: new Map(),
  chats: new Map(),
  meta: new Map(),
};

function nowIso(): string {
  return new Date().toISOString();
}

export function isIndexedDBAvailable(): boolean {
  if (forceFallbackForTests) return false;
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch (err) {
    console.warn('[idb] indexedDB access check failed:', err);
    return false;
  }
}

export function getStorageBackend(): StorageBackend {
  if (activeBackend) return activeBackend;
  return isIndexedDBAvailable() ? 'indexeddb' : 'fallback';
}

function readFallbackLocalStorage<T>(key: string): T | undefined {
  try {
    if (typeof localStorage === 'undefined') return undefined;
    const raw = localStorage.getItem(`${FALLBACK_PREFIX}${key}`);
    if (!raw) return undefined;
    return JSON.parse(raw) as T;
  } catch (err) {
    console.warn('[idb:fallback] localStorage read failed:', key, err);
    return undefined;
  }
}

function writeFallbackLocalStorage(key: string, value: unknown): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    localStorage.setItem(`${FALLBACK_PREFIX}${key}`, JSON.stringify(value));
    return true;
  } catch (err) {
    console.warn('[idb:fallback] localStorage write failed (using memory only):', key, err);
    return false;
  }
}

function removeFallbackLocalStorage(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(`${FALLBACK_PREFIX}${key}`);
  } catch (err) {
    console.warn('[idb:fallback] localStorage remove failed:', key, err);
  }
}

function hydrateFallbackMetaFromLS(key: string): StoredMetaRecord | undefined {
  const cached = fallbackMemory.meta.get(key);
  if (cached) return cached;
  const fromLS = readFallbackLocalStorage<StoredMetaRecord>(`meta_${key}`);
  if (fromLS) {
    fallbackMemory.meta.set(key, fromLS);
    return fromLS;
  }
  return undefined;
}

function ensureObjectStores(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
    const projectStore = db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
    projectStore.createIndex('updatedAt', 'updatedAt', { unique: false });
  }

  if (!db.objectStoreNames.contains(STORE_FILES)) {
    const fileStore = db.createObjectStore(STORE_FILES, { keyPath: 'key' });
    fileStore.createIndex('repoId', 'repoId', { unique: false });
    fileStore.createIndex('projectId', 'projectId', { unique: false });
    fileStore.createIndex('updatedAt', 'updatedAt', { unique: false });
  }

  if (!db.objectStoreNames.contains(STORE_CHATS)) {
    const chatStore = db.createObjectStore(STORE_CHATS, { keyPath: 'key' });
    chatStore.createIndex('projectId', 'projectId', { unique: false });
    chatStore.createIndex('scope', 'scope', { unique: false });
    chatStore.createIndex('updatedAt', 'updatedAt', { unique: false });
  }

  if (!db.objectStoreNames.contains(STORE_META)) {
    db.createObjectStore(STORE_META, { keyPath: 'key' });
  }
}

export function openDatabase(): Promise<IDBDatabase | null> {
  if (!isIndexedDBAvailable()) {
    activeBackend = 'fallback';
    return Promise.resolve(null);
  }

  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null, backend: StorageBackend) => {
      if (settled) return;
      settled = true;
      activeBackend = backend;
      if (!db) {
        dbPromise = null;
      }
      resolve(db);
    };

    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        try {
          ensureObjectStores(request.result);
        } catch (err) {
          console.warn('[idb] schema upgrade failed:', err);
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        finish(db, 'indexeddb');
      };

      request.onerror = () => {
        console.warn('[idb] open failed, switching to fallback storage:', request.error);
        finish(null, 'fallback');
      };

      request.onblocked = () => {
        console.warn('[idb] open blocked by another tab, switching to fallback storage');
        finish(null, 'fallback');
      };
    } catch (err) {
      console.warn('[idb] unexpected open error, switching to fallback storage:', err);
      finish(null, 'fallback');
    }
  });

  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function waitForTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

async function deleteByIndexKey(
  store: IDBObjectStore,
  indexName: string,
  value: string
): Promise<void> {
  const index = store.index(indexName);
  const keys = await requestToPromise(index.getAllKeys(value));
  for (const key of keys) {
    store.delete(key);
  }
}

/* -------------------------------------------------------------------------- */
/*                                 Meta Store                                 */
/* -------------------------------------------------------------------------- */

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const db = await openDatabase();
  if (!db) {
    return hydrateFallbackMetaFromLS(key)?.value as T | undefined;
  }

  try {
    const tx = db.transaction(STORE_META, 'readonly');
    const store = tx.objectStore(STORE_META);
    const record = await requestToPromise<StoredMetaRecord<T> | undefined>(store.get(key));
    await waitForTransaction(tx);
    return record?.value;
  } catch (err) {
    console.warn('[idb] getMeta failed, trying fallback:', key, err);
    return hydrateFallbackMetaFromLS(key)?.value as T | undefined;
  }
}

export async function setMeta<T>(key: string, value: T): Promise<boolean> {
  const record: StoredMetaRecord<T> = {
    key,
    value,
    updatedAt: nowIso(),
  };

  const db = await openDatabase();
  if (!db) {
    fallbackMemory.meta.set(key, record);
    writeFallbackLocalStorage(`meta_${key}`, record);
    return true;
  }

  try {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put(record);
    await waitForTransaction(tx);
    return true;
  } catch (err) {
    console.warn('[idb] setMeta failed, using fallback:', key, err);
    fallbackMemory.meta.set(key, record);
    writeFallbackLocalStorage(`meta_${key}`, record);
    return false;
  }
}

export async function deleteMeta(key: string): Promise<void> {
  fallbackMemory.meta.delete(key);
  removeFallbackLocalStorage(`meta_${key}`);

  const db = await openDatabase();
  if (!db) return;

  try {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).delete(key);
    await waitForTransaction(tx);
  } catch (err) {
    console.warn('[idb] deleteMeta failed:', key, err);
  }
}

/* -------------------------------------------------------------------------- */
/*                                 Chat Store                                 */
/* -------------------------------------------------------------------------- */

export function makeChatKey(projectId: string, scope: string): string {
  return `${projectId}::${scope}`;
}

export function extractProjectChatRecords(project: ProjectData): StoredChatRecord[] {
  const updatedAt = project.updatedAt || nowIso();
  const records: StoredChatRecord[] = [];
  const pushIfPresent = (scope: string, messages?: ChatMessage[]) => {
    if (!Array.isArray(messages) || messages.length === 0) return;
    records.push({
      key: makeChatKey(project.id, scope),
      projectId: project.id,
      scope,
      messages,
      updatedAt,
    });
  };

  pushIfPresent('main', project.chatHistory);
  pushIfPresent('goal', project.goalChatHistory);
  pushIfPresent('ideas', project.ideasChatHistory);
  pushIfPresent('review', project.review?.chatHistory);
  pushIfPresent('monetization', project.review?.monetizationChatHistory);

  for (const idea of project.ideaItems || []) {
    pushIfPresent(`idea:${idea.id}`, idea.chatHistory);
  }
  for (const phase of project.roadmap?.phases || []) {
    for (const stage of phase.stages || []) {
      pushIfPresent(`stage:${phase.id}:${stage.id}`, stage.chatHistory);
    }
  }
  for (const issue of project.review?.issues || []) {
    pushIfPresent(`issue:${issue.id}`, issue.chatHistory);
  }

  return records;
}

export function mergeProjectChatRecords(
  project: ProjectData,
  records: StoredChatRecord[]
): ProjectData {
  if (!records || records.length === 0) return project;
  const byScope = new Map<string, ChatMessage[]>();
  for (const rec of records) {
    if (rec.projectId === project.id && Array.isArray(rec.messages)) {
      byScope.set(rec.scope, rec.messages);
    }
  }
  if (byScope.size === 0) return project;

  return {
    ...project,
    chatHistory: byScope.get('main') ?? project.chatHistory,
    goalChatHistory: byScope.get('goal') ?? project.goalChatHistory,
    ideasChatHistory: byScope.get('ideas') ?? project.ideasChatHistory,
    ideaItems: (project.ideaItems || []).map((idea) => {
      const chat = byScope.get(`idea:${idea.id}`);
      return chat ? { ...idea, chatHistory: chat } : idea;
    }),
    roadmap: {
      ...project.roadmap,
      phases: (project.roadmap?.phases || []).map((phase) => ({
        ...phase,
        stages: (phase.stages || []).map((stage) => {
          const chat = byScope.get(`stage:${phase.id}:${stage.id}`);
          return chat ? { ...stage, chatHistory: chat } : stage;
        }),
      })),
    },
    review: project.review
      ? {
          ...project.review,
          chatHistory: byScope.get('review') ?? project.review.chatHistory,
          monetizationChatHistory:
            byScope.get('monetization') ?? project.review.monetizationChatHistory,
          issues: (project.review.issues || []).map((issue) => {
            const chat = byScope.get(`issue:${issue.id}`);
            return chat ? { ...issue, chatHistory: chat } : issue;
          }),
        }
      : project.review,
  };
}

export async function saveChatHistoryRecord(
  projectId: string,
  scope: string,
  messages: ChatMessage[]
): Promise<boolean> {
  const record: StoredChatRecord = {
    key: makeChatKey(projectId, scope),
    projectId,
    scope,
    messages,
    updatedAt: nowIso(),
  };

  const db = await openDatabase();
  if (!db) {
    fallbackMemory.chats.set(record.key, record);
    return true;
  }

  try {
    const tx = db.transaction(STORE_CHATS, 'readwrite');
    tx.objectStore(STORE_CHATS).put(record);
    await waitForTransaction(tx);
    return true;
  } catch (err) {
    console.warn('[idb] saveChatHistoryRecord failed, keeping in memory:', record.key, err);
    fallbackMemory.chats.set(record.key, record);
    return false;
  }
}

export async function getChatHistoryRecord(
  projectId: string,
  scope: string
): Promise<ChatMessage[] | undefined> {
  const key = makeChatKey(projectId, scope);
  const db = await openDatabase();
  if (!db) {
    return fallbackMemory.chats.get(key)?.messages;
  }

  try {
    const tx = db.transaction(STORE_CHATS, 'readonly');
    const record = await requestToPromise<StoredChatRecord | undefined>(
      tx.objectStore(STORE_CHATS).get(key)
    );
    await waitForTransaction(tx);
    return record?.messages;
  } catch (err) {
    console.warn('[idb] getChatHistoryRecord failed, trying fallback:', key, err);
    return fallbackMemory.chats.get(key)?.messages;
  }
}

export async function getAllChatHistoriesForProject(
  projectId: string
): Promise<StoredChatRecord[]> {
  const db = await openDatabase();
  if (!db) {
    return Array.from(fallbackMemory.chats.values()).filter((r) => r.projectId === projectId);
  }

  try {
    const tx = db.transaction(STORE_CHATS, 'readonly');
    const records = await requestToPromise<StoredChatRecord[]>(
      tx.objectStore(STORE_CHATS).index('projectId').getAll(projectId)
    );
    await waitForTransaction(tx);
    return records || [];
  } catch (err) {
    console.warn('[idb] getAllChatHistoriesForProject failed:', projectId, err);
    return Array.from(fallbackMemory.chats.values()).filter((r) => r.projectId === projectId);
  }
}

export async function deleteProjectChats(projectId: string): Promise<void> {
  for (const [k, v] of fallbackMemory.chats.entries()) {
    if (v.projectId === projectId) fallbackMemory.chats.delete(k);
  }

  const db = await openDatabase();
  if (!db) return;

  try {
    const tx = db.transaction(STORE_CHATS, 'readwrite');
    await deleteByIndexKey(tx.objectStore(STORE_CHATS), 'projectId', projectId);
    await waitForTransaction(tx);
  } catch (err) {
    console.warn('[idb] deleteProjectChats failed:', projectId, err);
  }
}

/* -------------------------------------------------------------------------- */
/*                               Projects Store                               */
/* -------------------------------------------------------------------------- */

function stripInlineChatsForProjectRecord(project: ProjectData): ProjectData {
  return {
    ...project,
    chatHistory: [],
    goalChatHistory: [],
    ideasChatHistory: [],
    ideaItems: (project.ideaItems || []).map((idea) => ({ ...idea, chatHistory: undefined })),
    roadmap: {
      ...project.roadmap,
      phases: (project.roadmap?.phases || []).map((phase) => ({
        ...phase,
        stages: (phase.stages || []).map((stage) => ({ ...stage, chatHistory: undefined })),
      })),
    },
    review: project.review
      ? {
          ...project.review,
          chatHistory: [],
          monetizationChatHistory: [],
          issues: (project.review.issues || []).map((issue) => ({
            ...issue,
            chatHistory: undefined,
          })),
        }
      : project.review,
  };
}

export async function getAllProjects(): Promise<ProjectData[]> {
  const db = await openDatabase();
  if (!db) {
    if (fallbackMemory.projects.size === 0) {
      const fromLS = readFallbackLocalStorage<ProjectData[]>('projects');
      if (Array.isArray(fromLS)) {
        for (const p of fromLS) {
          if (p?.id) fallbackMemory.projects.set(p.id, p);
        }
      }
    }
    return Array.from(fallbackMemory.projects.values());
  }

  try {
    const tx = db.transaction([STORE_PROJECTS, STORE_CHATS], 'readonly');
    const [projects, allChats] = await Promise.all([
      requestToPromise<ProjectData[]>(tx.objectStore(STORE_PROJECTS).getAll()),
      requestToPromise<StoredChatRecord[]>(tx.objectStore(STORE_CHATS).getAll()),
    ]);
    await waitForTransaction(tx);

    const chatsByProject = new Map<string, StoredChatRecord[]>();
    for (const chat of allChats || []) {
      const list = chatsByProject.get(chat.projectId);
      if (list) list.push(chat);
      else chatsByProject.set(chat.projectId, [chat]);
    }

    return (projects || []).map((project) =>
      mergeProjectChatRecords(project, chatsByProject.get(project.id) || [])
    );
  } catch (err) {
    console.warn('[idb] getAllProjects failed, trying fallback:', err);
    return Array.from(fallbackMemory.projects.values());
  }
}

export async function getProject(id: string): Promise<ProjectData | undefined> {
  const db = await openDatabase();
  if (!db) {
    return fallbackMemory.projects.get(id);
  }

  try {
    const tx = db.transaction([STORE_PROJECTS, STORE_CHATS], 'readonly');
    const project = await requestToPromise<ProjectData | undefined>(
      tx.objectStore(STORE_PROJECTS).get(id)
    );
    if (!project) {
      await waitForTransaction(tx);
      return undefined;
    }
    const chats = await requestToPromise<StoredChatRecord[]>(
      tx.objectStore(STORE_CHATS).index('projectId').getAll(id)
    );
    await waitForTransaction(tx);
    return mergeProjectChatRecords(project, chats || []);
  } catch (err) {
    console.warn('[idb] getProject failed:', id, err);
    return fallbackMemory.projects.get(id);
  }
}

export async function putProject(project: ProjectData): Promise<boolean> {
  const db = await openDatabase();
  if (!db) {
    fallbackMemory.projects.set(project.id, project);
    writeFallbackLocalStorage('projects', Array.from(fallbackMemory.projects.values()));
    return true;
  }

  try {
    const chatRecords = extractProjectChatRecords(project);
    const projectWithoutDupChats = stripInlineChatsForProjectRecord(project);
    const tx = db.transaction([STORE_PROJECTS, STORE_CHATS], 'readwrite');
    const projectStore = tx.objectStore(STORE_PROJECTS);
    const chatStore = tx.objectStore(STORE_CHATS);

    projectStore.put(projectWithoutDupChats);
    await deleteByIndexKey(chatStore, 'projectId', project.id);
    for (const chat of chatRecords) {
      chatStore.put(chat);
    }

    await waitForTransaction(tx);
    return true;
  } catch (err) {
    console.warn('[idb] putProject failed, storing in fallback memory:', project.id, err);
    fallbackMemory.projects.set(project.id, project);
    return false;
  }
}

export async function putProjects(projects: ProjectData[]): Promise<boolean> {
  const keepIds = new Set(projects.map((p) => p.id));
  const db = await openDatabase();
  if (!db) {
    fallbackMemory.projects.clear();
    fallbackMemory.chats.clear();
    for (const p of projects) {
      fallbackMemory.projects.set(p.id, p);
      for (const chat of extractProjectChatRecords(p)) {
        fallbackMemory.chats.set(chat.key, chat);
      }
    }
    writeFallbackLocalStorage('projects', projects);
    return true;
  }

  try {
    const tx = db.transaction([STORE_PROJECTS, STORE_CHATS, STORE_FILES], 'readwrite');
    const projectStore = tx.objectStore(STORE_PROJECTS);
    const chatStore = tx.objectStore(STORE_CHATS);
    const fileStore = tx.objectStore(STORE_FILES);

    const existingKeys = await requestToPromise<IDBValidKey[]>(projectStore.getAllKeys());
    for (const existingKey of existingKeys) {
      const id = String(existingKey);
      if (!keepIds.has(id)) {
        projectStore.delete(id);
        await deleteByIndexKey(chatStore, 'projectId', id);
        await deleteByIndexKey(fileStore, 'projectId', id);
      }
    }

    for (const project of projects) {
      const chatRecords = extractProjectChatRecords(project);
      projectStore.put(stripInlineChatsForProjectRecord(project));
      await deleteByIndexKey(chatStore, 'projectId', project.id);
      for (const chat of chatRecords) {
        chatStore.put(chat);
      }
    }

    await waitForTransaction(tx);
    return true;
  } catch (err) {
    console.warn('[idb] putProjects failed, keeping in fallback memory:', err);
    fallbackMemory.projects.clear();
    for (const p of projects) {
      fallbackMemory.projects.set(p.id, p);
    }
    return false;
  }
}

export async function deleteProject(id: string): Promise<void> {
  fallbackMemory.projects.delete(id);
  for (const [k, v] of fallbackMemory.chats.entries()) {
    if (v.projectId === id) fallbackMemory.chats.delete(k);
  }
  for (const [k, v] of fallbackMemory.files.entries()) {
    if (v.projectId === id) fallbackMemory.files.delete(k);
  }

  const db = await openDatabase();
  if (!db) {
    writeFallbackLocalStorage('projects', Array.from(fallbackMemory.projects.values()));
    return;
  }

  try {
    const tx = db.transaction([STORE_PROJECTS, STORE_CHATS, STORE_FILES], 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(id);
    await deleteByIndexKey(tx.objectStore(STORE_CHATS), 'projectId', id);
    await deleteByIndexKey(tx.objectStore(STORE_FILES), 'projectId', id);
    await waitForTransaction(tx);
  } catch (err) {
    console.warn('[idb] deleteProject failed:', id, err);
  }
}

/* -------------------------------------------------------------------------- */
/*                                 Files Store                                */
/* -------------------------------------------------------------------------- */

export function makeFileTreeKey(repoId: string): string {
  return `tree:${repoId}`;
}

export function makeFileContentKey(repoId: string, path: string): string {
  return `file:${repoId}:${path}`;
}

export async function saveFileTreeRecord(
  repoId: string,
  tree: TreeEntry[],
  projectId?: string
): Promise<boolean> {
  const record: StoredFileTreeRecord = {
    key: makeFileTreeKey(repoId),
    kind: 'tree',
    repoId,
    projectId,
    tree,
    updatedAt: nowIso(),
  };

  const db = await openDatabase();
  if (!db) {
    fallbackMemory.files.set(record.key, record);
    return true;
  }

  try {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    tx.objectStore(STORE_FILES).put(record);
    await waitForTransaction(tx);
    return true;
  } catch (err) {
    console.warn('[idb] saveFileTreeRecord failed, keeping in memory:', repoId, err);
    fallbackMemory.files.set(record.key, record);
    return false;
  }
}

export async function getFileTreeRecord(repoId: string): Promise<StoredFileTreeRecord | undefined> {
  const key = makeFileTreeKey(repoId);
  const db = await openDatabase();
  if (!db) {
    const rec = fallbackMemory.files.get(key);
    return rec?.kind === 'tree' ? rec : undefined;
  }

  try {
    const tx = db.transaction(STORE_FILES, 'readonly');
    const rec = await requestToPromise<StoredFileRecord | undefined>(
      tx.objectStore(STORE_FILES).get(key)
    );
    await waitForTransaction(tx);
    return rec?.kind === 'tree' ? rec : undefined;
  } catch (err) {
    console.warn('[idb] getFileTreeRecord failed:', repoId, err);
    const rec = fallbackMemory.files.get(key);
    return rec?.kind === 'tree' ? rec : undefined;
  }
}

export async function saveFileRecord(
  repoId: string,
  path: string,
  content: string,
  opts?: { projectId?: string; mimeType?: string; size?: number }
): Promise<boolean> {
  const record: StoredFileContentRecord = {
    key: makeFileContentKey(repoId, path),
    kind: 'file',
    repoId,
    projectId: opts?.projectId,
    path,
    content,
    mimeType: opts?.mimeType,
    size: opts?.size ?? content.length,
    updatedAt: nowIso(),
  };

  const db = await openDatabase();
  if (!db) {
    fallbackMemory.files.set(record.key, record);
    return true;
  }

  try {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    tx.objectStore(STORE_FILES).put(record);
    await waitForTransaction(tx);
    return true;
  } catch (err) {
    console.warn('[idb] saveFileRecord failed, keeping in memory:', path, err);
    fallbackMemory.files.set(record.key, record);
    return false;
  }
}

export async function getFileRecord(
  repoId: string,
  path: string
): Promise<StoredFileContentRecord | undefined> {
  const key = makeFileContentKey(repoId, path);
  const db = await openDatabase();
  if (!db) {
    const rec = fallbackMemory.files.get(key);
    return rec?.kind === 'file' ? rec : undefined;
  }

  try {
    const tx = db.transaction(STORE_FILES, 'readonly');
    const rec = await requestToPromise<StoredFileRecord | undefined>(
      tx.objectStore(STORE_FILES).get(key)
    );
    await waitForTransaction(tx);
    return rec?.kind === 'file' ? rec : undefined;
  } catch (err) {
    console.warn('[idb] getFileRecord failed:', path, err);
    const rec = fallbackMemory.files.get(key);
    return rec?.kind === 'file' ? rec : undefined;
  }
}

export async function deleteRepoFiles(repoId: string): Promise<void> {
  for (const [k, v] of fallbackMemory.files.entries()) {
    if (v.repoId === repoId) fallbackMemory.files.delete(k);
  }

  const db = await openDatabase();
  if (!db) return;

  try {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    await deleteByIndexKey(tx.objectStore(STORE_FILES), 'repoId', repoId);
    await waitForTransaction(tx);
  } catch (err) {
    console.warn('[idb] deleteRepoFiles failed:', repoId, err);
  }
}

/* -------------------------------------------------------------------------- */
/*                                 Utilities                                  */
/* -------------------------------------------------------------------------- */

export async function estimateStorageUsage(): Promise<{
  usageBytes: number;
  quotaBytes: number;
} | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
      return null;
    }
    const est = await navigator.storage.estimate();
    return {
      usageBytes: typeof est.usage === 'number' ? est.usage : 0,
      quotaBytes: typeof est.quota === 'number' ? est.quota : 0,
    };
  } catch (err) {
    console.warn('[idb] estimateStorageUsage failed:', err);
    return null;
  }
}

export async function clearAllStorage(): Promise<void> {
  fallbackMemory.projects.clear();
  fallbackMemory.files.clear();
  fallbackMemory.chats.clear();
  fallbackMemory.meta.clear();
  removeFallbackLocalStorage('projects');

  const db = await openDatabase();
  if (!db) return;

  try {
    const tx = db.transaction(
      [STORE_PROJECTS, STORE_FILES, STORE_CHATS, STORE_META],
      'readwrite'
    );
    tx.objectStore(STORE_PROJECTS).clear();
    tx.objectStore(STORE_FILES).clear();
    tx.objectStore(STORE_CHATS).clear();
    tx.objectStore(STORE_META).clear();
    await waitForTransaction(tx);
  } catch (err) {
    console.warn('[idb] clearAllStorage failed:', err);
  }
}

/**
 * Resets internal connection state and toggles forced fallback mode (intended for unit tests).
 */
export function __setIdbFallbackForTests(enabled: boolean): void {
  forceFallbackForTests = enabled;
  dbPromise = null;
  activeBackend = enabled ? 'fallback' : null;
  if (enabled) {
    fallbackMemory.projects.clear();
    fallbackMemory.files.clear();
    fallbackMemory.chats.clear();
    fallbackMemory.meta.clear();
  }
}
