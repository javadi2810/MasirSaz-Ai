import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AuthUser, ProjectData } from '@/types';

function resolveDataRoot(): string {
  const custom = process.env.MASIRSAZ_DATA_DIR?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    return path.join(os.tmpdir(), 'masirsaz-data');
  }
  const defaultDir = path.resolve(process.cwd(), '.masirsaz-data');
  try {
    fs.mkdirSync(defaultDir, { recursive: true });
    fs.accessSync(defaultDir, fs.constants.W_OK);
    return defaultDir;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EROFS' || code === 'EACCES' || code === 'EPERM') {
      return path.join(os.tmpdir(), 'masirsaz-data');
    }
    return defaultDir;
  }
}

let DATA_ROOT = resolveDataRoot();
const getUsersFile = () => path.join(DATA_ROOT, 'users.json');
const getSessionsFile = () => path.join(DATA_ROOT, 'sessions.json');
const getWorkspacesDir = () => path.join(DATA_ROOT, 'workspaces');

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_PROJECTS_PER_USER = 50;
const MAX_WORKSPACE_BYTES = 5 * 1024 * 1024;
const USER_ID_RE = /^[a-z0-9_-]{8,40}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

interface StoredSession {
  tokenHash: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

// Simple in-memory sliding-window rate limiter per key
const authAttempts = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 20;

const RATE_LIMIT_MAX_KEYS = 5000;

export function checkAuthRateLimit(key: string): void {
  const now = Date.now();
  if (authAttempts.size > 2000) {
    for (const [k, v] of authAttempts) {
      if (v.resetAt <= now) {
        authAttempts.delete(k);
      }
    }
    if (authAttempts.size >= RATE_LIMIT_MAX_KEYS) {
      const oldestKey = authAttempts.keys().next().value;
      if (oldestKey !== undefined) authAttempts.delete(oldestKey);
    }
  }
  const entry = authAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    authAttempts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return;
  }
  entry.count += 1;
  if (entry.count > RATE_LIMIT_MAX_ATTEMPTS) {
    throw new AuthError('تعداد تلاش‌های ورود یا ثبت‌نام بیش از حد مجاز است. چند دقیقه دیگر دوباره امتحان کنید.', 429);
  }
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
  }
}

function ensureDataDirs(): void {
  try {
    fs.mkdirSync(getWorkspacesDir(), { recursive: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EROFS' || code === 'EACCES' || code === 'EPERM') {
      DATA_ROOT = path.join(os.tmpdir(), 'masirsaz-data');
      fs.mkdirSync(getWorkspacesDir(), { recursive: true });
      return;
    }
    throw err;
  }
}

function atomicWriteJson(filePath: string, value: unknown): void {
  ensureDataDirs();
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(value, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function toPublicUser(user: StoredUser): AuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
  };
}

function getWorkspacePath(userId: string): string {
  if (!USER_ID_RE.test(userId)) {
    throw new AuthError('شناسه کاربر نامعتبر است.', 400);
  }
  const workspacesDir = getWorkspacesDir();
  const resolved = path.resolve(workspacesDir, `${userId}.json`);
  if (!resolved.startsWith(workspacesDir + path.sep)) {
    throw new AuthError('مسیر ذخیره‌سازی نامعتبر است.', 400);
  }
  return resolved;
}

function loadUsers(): StoredUser[] {
  const data = readJsonFile<unknown>(getUsersFile(), []);
  return Array.isArray(data) ? (data as StoredUser[]) : [];
}

function loadActiveSessions(): StoredSession[] {
  const now = Date.now();
  const data = readJsonFile<unknown>(getSessionsFile(), []);
  if (!Array.isArray(data)) return [];
  return (data as StoredSession[]).filter(
    (s) => s && typeof s.tokenHash === 'string' && typeof s.userId === 'string' && s.expiresAt > now
  );
}

function createSession(userId: string): string {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const sessions = loadActiveSessions();
  sessions.push({
    tokenHash: hashSessionToken(token),
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  // Keep file bounded
  const trimmed = sessions.slice(-500);
  atomicWriteJson(getSessionsFile(), trimmed);
  return token;
}

export function sanitizeEmail(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

export function sanitizeName(raw: unknown): string {
  return String(raw || '').trim().replace(/\s+/g, ' ');
}

export function validateProjectsPayload(raw: unknown): ProjectData[] {
  if (!Array.isArray(raw)) {
    throw new AuthError('ساختار لیست پروژه‌ها معتبر نیست.', 400);
  }
  if (raw.length > MAX_PROJECTS_PER_USER) {
    throw new AuthError(`حداکثر ${MAX_PROJECTS_PER_USER} پروژه برای هر حساب قابل ذخیره است.`, 400);
  }
  const sanitized = raw.filter(
    (item): item is ProjectData =>
      Boolean(item && typeof item === 'object' && typeof (item as ProjectData).id === 'string' && typeof (item as ProjectData).name === 'string')
  );
  const serialized = JSON.stringify(sanitized);
  if (Buffer.byteLength(serialized, 'utf-8') > MAX_WORKSPACE_BYTES) {
    throw new AuthError('حجم اطلاعات پروژه‌ها از سقف مجاز (۵ مگابایت) بیشتر است.', 413);
  }
  return sanitized;
}

export function registerUser(params: {
  name: unknown;
  email: unknown;
  password: unknown;
  initialProjects?: unknown;
}): { user: AuthUser; token: string; projects: ProjectData[] } {
  const name = sanitizeName(params.name);
  const email = sanitizeEmail(params.email);
  const password = String(params.password || '');

  if (name.length < 2 || name.length > 60) {
    throw new AuthError('نام نمایشی باید بین ۲ تا ۶۰ کاراکتر باشد.', 400);
  }
  if (!EMAIL_RE.test(email) || email.length > 120) {
    throw new AuthError('لطفاً یک ایمیل معتبر وارد کنید.', 400);
  }
  if (password.length < 8 || password.length > 128) {
    throw new AuthError('رمز عبور باید حداقل ۸ کاراکتر باشد.', 400);
  }

  const users = loadUsers();
  if (users.some((u) => u.email === email)) {
    throw new AuthError('این ایمیل قبلاً ثبت شده است. لطفاً وارد شوید.', 409);
  }

  const user: StoredUser = {
    id: `u_${crypto.randomBytes(10).toString('hex')}`,
    name,
    email,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  };

  users.push(user);
  atomicWriteJson(getUsersFile(), users);

  let projects: ProjectData[] = [];
  if (Array.isArray(params.initialProjects) && params.initialProjects.length > 0) {
    projects = validateProjectsPayload(params.initialProjects);
    saveUserProjects(user.id, projects);
  } else {
    saveUserProjects(user.id, []);
  }

  const token = createSession(user.id);
  return { user: toPublicUser(user), token, projects };
}

export function loginUser(params: {
  email: unknown;
  password: unknown;
}): { user: AuthUser; token: string; projects: ProjectData[] } {
  const email = sanitizeEmail(params.email);
  const password = String(params.password || '');

  if (!EMAIL_RE.test(email) || !password) {
    throw new AuthError('ایمیل و رمز عبور را کامل وارد کنید.', 400);
  }

  const users = loadUsers();
  const user = users.find((u) => u.email === email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    throw new AuthError('ایمیل یا رمز عبور اشتباه است.', 401);
  }

  const token = createSession(user.id);
  const projects = loadUserProjects(user.id);
  return { user: toPublicUser(user), token, projects };
}

export function extractBearerToken(authorizationHeader: string | null | undefined): string | null {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') return null;
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(authorizationHeader.trim());
  return match ? match[1] : null;
}

export function getUserByToken(token: string | null | undefined): AuthUser | null {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const sessions = loadActiveSessions();
  const session = sessions.find((s) => {
    const a = Buffer.from(s.tokenHash, 'hex');
    const b = Buffer.from(tokenHash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
  if (!session) return null;
  const users = loadUsers();
  const user = users.find((u) => u.id === session.userId);
  return user ? toPublicUser(user) : null;
}

export function requireAuthUser(authorizationHeader: string | null | undefined): AuthUser {
  const token = extractBearerToken(authorizationHeader);
  const user = getUserByToken(token);
  if (!user) {
    throw new AuthError('برای انجام این کار ابتدا وارد حساب کاربری خود شوید.', 401);
  }
  return user;
}

export function revokeSessionToken(token: string | null | undefined): void {
  if (!token) return;
  const tokenHash = hashSessionToken(token);
  const sessions = loadActiveSessions();
  const next = sessions.filter((s) => s.tokenHash !== tokenHash);
  atomicWriteJson(getSessionsFile(), next);
}

export function loadUserProjects(userId: string): ProjectData[] {
  const filePath = getWorkspacePath(userId);
  const data = readJsonFile<unknown>(filePath, []);
  return Array.isArray(data) ? (data as ProjectData[]) : [];
}

export function saveUserProjects(userId: string, projects: ProjectData[]): ProjectData[] {
  const validated = validateProjectsPayload(projects);
  const filePath = getWorkspacePath(userId);
  atomicWriteJson(filePath, validated);
  return validated;
}
