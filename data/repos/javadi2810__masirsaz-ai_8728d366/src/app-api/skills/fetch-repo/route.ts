import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { normalizeSkillRepoSlug } from '@/lib/editorSkills';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

const SKILL_CANDIDATE_FILES = [
  'SKILL.md',
  'AGENTS.md',
  'CLAUDE.md',
  '.cursorrules',
  'README.md',
];

const MAX_SNIPPET_CHARS = 2_400;
const FETCH_TIMEOUT_MS = 8_000;

interface GitHubRepoInfo {
  name?: string;
  full_name?: string;
  description?: string;
  default_branch?: string;
  stargazers_count?: number;
}

async function fetchTextWithTimeout(
  url: string,
  headers: Record<string, string>
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return null;
    const text = await res.text();
    return text.trim() ? text : null;
  } catch (err) {
    console.warn(`[skills/fetch-repo] failed fetching ${url}:`, err instanceof Error ? err.message : err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function summarizeMarkdownForSkill(markdown: string, maxChars = MAX_SNIPPET_CHARS): string {
  const cleaned = markdown
    .replace(/\r\n/g, '\n')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars).trimEnd()}\n...`;
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));

  try {
    const rawUrl = String(body?.repoUrl || '').trim();
    const repoSlug = normalizeSkillRepoSlug(rawUrl);
    if (!repoSlug) {
      return NextResponse.json(
        { error: 'لینک یا شناسه ریپازیتوری گیت‌هاب معتبر نیست (مثال: https://github.com/owner/repo).' },
        { status: 400 }
      );
    }

    const githubToken =
      typeof body?.githubToken === 'string' && body.githubToken.trim()
        ? body.githubToken.trim()
        : String(req.headers.get('x-github-token') || '').trim();

    const apiHeaders: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'masirSaz-skill-fetcher',
    };
    const rawHeaders: Record<string, string> = {
      Accept: 'text/plain',
      'User-Agent': 'masirSaz-skill-fetcher',
    };
    if (githubToken) {
      apiHeaders.Authorization = `Bearer ${githubToken}`;
      rawHeaders.Authorization = `Bearer ${githubToken}`;
    }

    let repoMeta: GitHubRepoInfo | null = null;
    const metaController = new AbortController();
    const metaTimer = setTimeout(() => metaController.abort(), FETCH_TIMEOUT_MS);
    try {
      const metaRes = await fetch(`https://api.github.com/repos/${repoSlug}`, {
        headers: apiHeaders,
        signal: metaController.signal,
      });
      if (metaRes.ok) {
        repoMeta = (await metaRes.json()) as GitHubRepoInfo;
      }
    } catch (err) {
      console.warn(`[skills/fetch-repo] metadata fetch failed for ${repoSlug}:`, err instanceof Error ? err.message : err);
    } finally {
      clearTimeout(metaTimer);
    }

    const branchCandidates = repoMeta?.default_branch
      ? [repoMeta.default_branch]
      : ['main', 'master'];

    const foundDocs: Array<{ file: string; content: string }> = [];
    for (const branch of branchCandidates) {
      for (const file of SKILL_CANDIDATE_FILES) {
        // Stop early once we have a primary instruction file plus optional README
        if (foundDocs.length >= 2) break;
        const rawUrlCandidate = `https://raw.githubusercontent.com/${repoSlug}/${encodeURIComponent(branch)}/${file}`;
        const text = await fetchTextWithTimeout(rawUrlCandidate, rawHeaders);
        if (text) {
          foundDocs.push({ file, content: text });
        }
      }
      if (foundDocs.length > 0) break;
    }

    if (foundDocs.length === 0 && !repoMeta) {
      return NextResponse.json(
        {
          error:
            'دسترسی مستقیم به فایل‌های این ریپازیتوری از سرور برقرار نشد (احتمالاً محدودیت شبکه یا خصوصی بودن مخزن). می‌توانید دستورالعمل را دستی وارد کنید.',
        },
        { status: 502 }
      );
    }

    const primaryDoc = foundDocs[0];
    const instructions = primaryDoc
      ? summarizeMarkdownForSkill(primaryDoc.content, MAX_SNIPPET_CHARS)
      : `Follow architectural, visual, and code quality standards defined by ${repoSlug}${
          repoMeta?.description ? `: ${repoMeta.description}` : '.'
        }`;

    return NextResponse.json({
      skill: {
        name: repoMeta?.name || repoSlug.split('/')[1] || repoSlug,
        repoSlug: repoMeta?.full_name || repoSlug,
        repoUrl: `https://github.com/${repoMeta?.full_name || repoSlug}`,
        description:
          repoMeta?.description ||
          `اسکیل متصل‌شده از ریپازیتوری ${repoSlug}${foundDocs.length ? ` (${foundDocs.map((d) => d.file).join('، ')})` : ''}`,
        instructions,
        syncedFiles: foundDocs.map((d) => d.file),
        syncedAt: new Date().toISOString(),
        stars: typeof repoMeta?.stargazers_count === 'number' ? repoMeta.stargazers_count : undefined,
      },
    });
  } catch (err) {
    return jsonError(400, err);
  }
}
