import type { AuthUser, ProjectData } from '@/types';

// Keep the session token strictly in JS memory (never localStorage or sessionStorage).
let memoryToken: string | null = null;

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

function buildAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  return headers;
}

async function parseAuthResponse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `خطای سرور (${res.status})`);
  }
  return data;
}

export async function registerAccountApi(params: {
  name: string;
  email: string;
  password: string;
  initialProjects?: ProjectData[];
}): Promise<{ user: AuthUser; token: string; projects: ProjectData[] }> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseAuthResponse<{ user: AuthUser; token: string; projects: ProjectData[] }>(res);
  setAuthToken(data.token);
  return data;
}

export async function loginAccountApi(params: {
  email: string;
  password: string;
}): Promise<{ user: AuthUser; token: string; projects: ProjectData[] }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseAuthResponse<{ user: AuthUser; token: string; projects: ProjectData[] }>(res);
  setAuthToken(data.token);
  return data;
}

export async function logoutAccountApi(): Promise<void> {
  try {
    if (memoryToken) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: buildAuthHeaders(),
      });
    }
  } finally {
    setAuthToken(null);
  }
}

export async function saveUserProjectsApi(projects: ProjectData[]): Promise<void> {
  if (!memoryToken) return;
  const res = await fetch('/api/user/projects', {
    method: 'PUT',
    headers: buildAuthHeaders(),
    body: JSON.stringify({ projects }),
  });
  await parseAuthResponse<{ ok: boolean; count: number }>(res);
}
