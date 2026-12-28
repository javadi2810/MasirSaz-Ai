// server.ts
import "dotenv/config";
import express3 from "express";

// src/lib/server/nextServerShim.ts
var NextRequest = class extends Request {
  constructor(input, init) {
    super(input, init);
    this.nextUrl = new URL(this.url);
  }
};
var NextResponse = class _NextResponse extends Response {
  constructor(body, init) {
    super(body ?? null, init);
  }
  static json(data, init) {
    const headers = new Headers(init?.headers);
    if (!headers.has("content-type")) {
      headers.set("content-type", "application/json; charset=utf-8");
    }
    return new _NextResponse(JSON.stringify(data), {
      ...init,
      headers
    });
  }
};

// src/lib/server/gitService.ts
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fsSync from "node:fs";
import fs2 from "node:fs/promises";
import os from "node:os";
import path3 from "node:path";
import { promisify } from "node:util";

// src/lib/githubUrl.ts
var ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
var UNICODE_SPACES_RE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]+/g;
var VALID_SEGMENT_RE = /^[A-Za-z0-9_.-]{1,100}$/;
function stripWrappingAndPunctuation(raw) {
  let s = raw.trim();
  const pairs = [
    ['"', '"'],
    ["'", "'"],
    ["`", "`"],
    ["\u201C", "\u201D"],
    ["\u2018", "\u2019"],
    ["\xAB", "\xBB"],
    ["<", ">"],
    ["(", ")"],
    ["[", "]"]
  ];
  let changed = true;
  while (changed && s.length >= 2) {
    changed = false;
    for (const [open, close] of pairs) {
      if (s.startsWith(open) && s.endsWith(close)) {
        s = s.slice(open.length, s.length - close.length).trim();
        changed = true;
      }
    }
  }
  s = s.replace(/^[<(\["'`“‘«]+/, "");
  s = s.replace(/[.,;:!?،؛؛>)\]"'`”’»]+$/, "");
  return s.trim();
}
function parseGitHubRepoUrl(rawInput) {
  let cleaned = String(rawInput || "").replace(ZERO_WIDTH_RE, "").replace(UNICODE_SPACES_RE, " ").replace(/[\r\n\t]+/g, " ").replace(/[／]/g, "/").replace(/[：]/g, ":").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").trim();
  if (!cleaned) return null;
  const markdownMatch = /\[[^\]]*\]\(\s*([^)]+?)\s*\)/.exec(cleaned);
  if (markdownMatch && markdownMatch[1]) {
    cleaned = markdownMatch[1].trim();
  }
  cleaned = stripWrappingAndPunctuation(cleaned);
  cleaned = cleaned.replace(/^git\s+clone\s+/i, "").trim();
  const tokens = cleaned.split(/\s+/).map((t) => stripWrappingAndPunctuation(t)).filter(Boolean);
  if (tokens.length > 1) {
    const candidate = tokens.find((t) => /github\.com/i.test(t)) || tokens.find((t) => /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(t));
    if (!candidate) return null;
    cleaned = candidate;
  } else if (tokens.length === 1) {
    cleaned = tokens[0];
  }
  const sshMatch = /^(?:ssh:\/\/)?git@github\.com[:/]([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?\/?$/i.exec(
    cleaned
  );
  if (sshMatch) {
    const owner2 = sshMatch[1];
    const repo2 = sshMatch[2].replace(/\.git$/i, "");
    if (!isValidOwnerAndRepo(owner2, repo2)) return null;
    return {
      owner: owner2,
      repo: repo2,
      url: `https://github.com/${owner2}/${repo2}.git`
    };
  }
  const shorthandMatch = /^([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?\/?$/.exec(
    cleaned
  );
  if (shorthandMatch && !/^(?:www\.|m\.|api\.)?github\.com\//i.test(cleaned)) {
    const owner2 = shorthandMatch[1];
    const repo2 = shorthandMatch[2].replace(/\.git$/i, "");
    if (!isValidOwnerAndRepo(owner2, repo2)) return null;
    return {
      owner: owner2,
      repo: repo2,
      url: `https://github.com/${owner2}/${repo2}.git`
    };
  }
  let withScheme = cleaned;
  if (/^git:\/\//i.test(withScheme)) {
    withScheme = withScheme.replace(/^git:\/\//i, "https://");
  } else if (/^(?:https?:\/\/)/i.test(withScheme)) {
    withScheme = withScheme.replace(/^http:\/\//i, "https://");
  } else if (/^(?:www\.|m\.|api\.)?github\.com\//i.test(withScheme)) {
    withScheme = `https://${withScheme}`;
  } else {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com" && host !== "m.github.com" && host !== "api.github.com") {
    return null;
  }
  if (parsed.protocol !== "https:") {
    return null;
  }
  const segments = parsed.pathname.split("/").map((s) => {
    try {
      return decodeURIComponent(s).trim();
    } catch {
      return s.trim();
    }
  }).filter(Boolean);
  let ownerIdx = 0;
  let repoIdx = 1;
  if (host === "api.github.com") {
    if (segments[0]?.toLowerCase() !== "repos" || segments.length < 3) return null;
    ownerIdx = 1;
    repoIdx = 2;
  } else if (segments.length < 2) {
    return null;
  }
  const owner = segments[ownerIdx];
  const repo = segments[repoIdx].replace(/\.git$/i, "").replace(/[.,;:!?]+$/, "");
  if (!isValidOwnerAndRepo(owner, repo)) return null;
  return {
    owner,
    repo,
    url: `https://github.com/${owner}/${repo}.git`
  };
}
function isValidOwnerAndRepo(owner, repo) {
  if (!owner || !repo) return false;
  if (owner === "." || owner === ".." || repo === "." || repo === "..") return false;
  if (!VALID_SEGMENT_RE.test(owner) || !VALID_SEGMENT_RE.test(repo)) return false;
  return true;
}

// src/lib/server/githubArchive.ts
import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
var MAX_FILE_BYTES = 2 * 1024 * 1024;
var MAX_TOTAL_BYTES = 45 * 1024 * 1024;
var GITHUB_API_BASE = "https://api.github.com";
var IGNORED_DIRS = /* @__PURE__ */ new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".output",
  ".cache",
  "coverage",
  ".turbo",
  "__pycache__",
  ".venv",
  "venv"
]);
function buildGitHubHeaders(githubToken, accept = "application/vnd.github+json") {
  const headers = {
    Accept: accept,
    "User-Agent": "MasirSaz-Server/1.0",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  if (githubToken && githubToken.trim()) {
    headers.Authorization = `Bearer ${githubToken.trim()}`;
  }
  return headers;
}
async function fetchGitHubWithTokenFallback(url, opts = {}) {
  const hadToken = Boolean(opts.githubToken && opts.githubToken.trim());
  const doFetch = async (token) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 25e3);
    try {
      return await fetch(url, {
        headers: buildGitHubHeaders(token, opts.accept),
        redirect: "follow",
        signal: controller.signal,
        cache: "no-store"
      });
    } finally {
      clearTimeout(timer);
    }
  };
  let res = await doFetch(opts.githubToken);
  if (hadToken && (res.status === 401 || res.status === 403 || res.status === 404)) {
    const anonRes = await doFetch(void 0);
    if (anonRes.ok) {
      return { res: anonRes, tokenIgnored: true };
    }
  }
  return { res, tokenIgnored: false };
}
function mapGitHubFileStatus(raw) {
  const lower = String(raw || "").toLowerCase();
  if (lower === "added") return "added";
  if (lower === "removed" || lower === "deleted") return "deleted";
  if (lower === "renamed" || lower === "copied") return "renamed";
  return "modified";
}
function formatGitHubApiError(status, hadToken, context) {
  if (status === 401 || status === 403 || status === 404) {
    return new Error(
      hadToken ? "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u062F \u0634\u062F \u06CC\u0627 \u0645\u062E\u0632\u0646 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F. \u062A\u0648\u06A9\u0646 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC/\u0628\u0647\u200C\u0631\u0648\u0632 \u06A9\u0646\u06CC\u062F (\u06CC\u0627 \u0627\u06AF\u0631 \u0645\u062E\u0632\u0646 \u0639\u0645\u0648\u0645\u06CC \u0627\u0633\u062A \u0622\u0646 \u0631\u0627 \u067E\u0627\u06A9 \u06A9\u0646\u06CC\u062F)." : "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u062F \u0634\u062F \u06CC\u0627 \u0645\u062E\u0632\u0646 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F. \u0627\u06AF\u0631 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u062E\u0635\u0648\u0635\u06CC (Private) \u0627\u0633\u062A\u060C \u06CC\u06A9 \u062A\u0648\u06A9\u0646 \u0641\u0642\u0637\u200C\u062E\u0648\u0627\u0646\u062F\u0646\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u062F\u0631 \u0628\u062E\u0634 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F. \u0627\u06AF\u0631 \u0639\u0645\u0648\u0645\u06CC \u0627\u0633\u062A\u060C \u0646\u0627\u0645 \u0645\u0627\u0644\u06A9 \u0648 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0627 \u0686\u06A9 \u06A9\u0646\u06CC\u062F."
    );
  }
  if (status === 429) {
    return new Error("\u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u0646\u0631\u062E \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 (Rate Limit) \u0641\u0639\u0627\u0644 \u0634\u062F. \u0686\u0646\u062F \u062F\u0642\u06CC\u0642\u0647 \u0628\u0639\u062F \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u06CC\u06A9 \u062A\u0648\u06A9\u0646 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
  }
  return new Error(
    context === "clone" ? `\u062E\u0637\u0627 \u062F\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0627\u0632 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 (\u06A9\u062F ${status}).` : context === "pull" ? `\u062E\u0637\u0627 \u062F\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u062C\u062F\u06CC\u062F \u0627\u0632 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 (\u06A9\u062F ${status}).` : `\u062E\u0637\u0627 \u062F\u0631 \u0628\u0631\u0631\u0633\u06CC \u0648\u0636\u0639\u06CC\u062A \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 (\u06A9\u062F ${status}).`
  );
}
function parseOctal(buf) {
  const str = buf.toString("ascii").replace(/\0.*$/, "").trim();
  if (!str) return 0;
  const parsed = Number.parseInt(str, 8);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}
function parsePaxPath(data) {
  const text = data.toString("utf-8");
  let i = 0;
  while (i < text.length) {
    const spaceIdx = text.indexOf(" ", i);
    if (spaceIdx === -1) break;
    const len = Number.parseInt(text.slice(i, spaceIdx), 10);
    if (!Number.isFinite(len) || len <= 0) break;
    const record = text.slice(spaceIdx + 1, i + len).replace(/\n$/, "");
    if (record.startsWith("path=")) {
      return record.slice("path=".length);
    }
    i += len;
  }
  return null;
}
async function extractTarGzSafe(gzBuffer, targetDir) {
  const tar = zlib.gunzipSync(gzBuffer, { maxOutputLength: MAX_TOTAL_BYTES * 2 });
  const resolvedRoot = path.resolve(targetDir);
  await fs.mkdir(resolvedRoot, { recursive: true });
  let offset = 0;
  let totalWritten = 0;
  let pendingLongName = null;
  let pendingPaxPath = null;
  const createdDirs = /* @__PURE__ */ new Set();
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    offset += 512;
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;
    const rawName = header.subarray(0, 100).toString("utf-8").replace(/\0.*$/, "");
    const size = parseOctal(header.subarray(124, 136));
    const typeFlag = header[156] === 0 ? "0" : String.fromCharCode(header[156]);
    const magic = header.subarray(257, 263).toString("ascii");
    const prefix = magic.startsWith("ustar") ? header.subarray(345, 500).toString("utf-8").replace(/\0.*$/, "") : "";
    const dataStart = offset;
    const dataEnd = Math.min(tar.length, dataStart + size);
    const paddedSize = Math.ceil(size / 512) * 512;
    offset = dataStart + paddedSize;
    if (typeFlag === "L") {
      pendingLongName = tar.subarray(dataStart, dataEnd).toString("utf-8").replace(/\0+$/, "");
      continue;
    }
    if (typeFlag === "x" || typeFlag === "g") {
      const paxPath = parsePaxPath(tar.subarray(dataStart, dataEnd));
      if (typeFlag === "x" && paxPath) {
        pendingPaxPath = paxPath;
      }
      continue;
    }
    const fullEntryName = pendingPaxPath || pendingLongName || (prefix ? `${prefix}/${rawName}` : rawName);
    pendingLongName = null;
    pendingPaxPath = null;
    if (typeFlag !== "0") continue;
    const normalized = fullEntryName.replace(/\\/g, "/").replace(/^\/+/, "");
    const slashIdx = normalized.indexOf("/");
    if (slashIdx === -1) continue;
    const relPath = normalized.slice(slashIdx + 1).trim();
    if (!relPath || relPath.includes("\0")) continue;
    const parts = relPath.split("/").filter(Boolean);
    if (parts.length === 0) continue;
    if (parts.some((p) => p === ".." || p === "." || p.toLowerCase() === ".git")) continue;
    if (parts.some((p) => IGNORED_DIRS.has(p))) continue;
    if (size > MAX_FILE_BYTES) continue;
    if (totalWritten + size > MAX_TOTAL_BYTES) break;
    const destPath = path.resolve(resolvedRoot, parts.join("/"));
    if (!destPath.startsWith(resolvedRoot + path.sep)) continue;
    const parentDir = path.dirname(destPath);
    if (!createdDirs.has(parentDir)) {
      await fs.mkdir(parentDir, { recursive: true });
      createdDirs.add(parentDir);
    }
    await fs.writeFile(destPath, tar.subarray(dataStart, dataEnd));
    totalWritten += size;
  }
}
async function downloadRepoViaGitHubApi(owner, repo, targetDir, githubToken, context = "clone") {
  const hadToken = Boolean(githubToken && githubToken.trim());
  let tokenIgnored = false;
  const metaCall = await fetchGitHubWithTokenFallback(
    `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    { githubToken, timeoutMs: 15e3 }
  );
  tokenIgnored = tokenIgnored || metaCall.tokenIgnored;
  if (!metaCall.res.ok) {
    throw formatGitHubApiError(metaCall.res.status, hadToken && !tokenIgnored, context);
  }
  const repoInfo = await metaCall.res.json().catch(() => ({}));
  const branch = String(repoInfo.default_branch || "main");
  const activeToken = tokenIgnored ? void 0 : githubToken;
  const [commitsCall, tarballCall] = await Promise.all([
    fetchGitHubWithTokenFallback(
      `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?sha=${encodeURIComponent(branch)}&per_page=15`,
      { githubToken: activeToken, timeoutMs: 15e3 }
    ).catch(() => null),
    fetchGitHubWithTokenFallback(
      `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tarball/${encodeURIComponent(branch)}`,
      { githubToken: activeToken, accept: "application/vnd.github+json", timeoutMs: 45e3 }
    )
  ]);
  tokenIgnored = tokenIgnored || tarballCall.tokenIgnored;
  if (!tarballCall.res.ok) {
    if (tarballCall.res.status === 404 && commitsCall && !commitsCall.res.ok && commitsCall.res.status === 409) {
      await fs.mkdir(targetDir, { recursive: true });
      return { branch, headSha: "", commits: [], latestCommitFiles: [], tokenIgnored };
    }
    throw formatGitHubApiError(tarballCall.res.status, hadToken && !tokenIgnored, context);
  }
  const tarGzBytes = Buffer.from(await tarballCall.res.arrayBuffer());
  await extractTarGzSafe(tarGzBytes, targetDir);
  let commits = [];
  let headSha = "";
  if (commitsCall && commitsCall.res.ok) {
    tokenIgnored = tokenIgnored || commitsCall.tokenIgnored;
    const rawCommits = await commitsCall.res.json().catch(() => []);
    if (Array.isArray(rawCommits)) {
      headSha = String(rawCommits[0]?.sha || "");
      commits = rawCommits.slice(0, 15).map((c) => {
        const fullDate = c.commit?.committer?.date || c.commit?.author?.date || "";
        const shortDate = fullDate ? fullDate.slice(0, 10) : "";
        const firstLine = String(c.commit?.message || "").split("\n")[0]?.trim() || "";
        return {
          hash: String(c.sha || "").slice(0, 7),
          fullHash: String(c.sha || "").trim() || void 0,
          date: shortDate,
          message: firstLine
        };
      });
    }
  }
  let latestCommitFiles = [];
  if (headSha) {
    try {
      const detailCall = await fetchGitHubWithTokenFallback(
        `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(headSha)}`,
        { githubToken: activeToken, timeoutMs: 12e3 }
      );
      if (detailCall.res.ok) {
        const detail = await detailCall.res.json().catch(() => ({}));
        if (Array.isArray(detail.files)) {
          latestCommitFiles = detail.files.filter((f) => f && f.filename).slice(0, 120).map((f) => ({
            path: String(f.filename).replace(/\\/g, "/").replace(/^\/+/, ""),
            status: mapGitHubFileStatus(f.status)
          }));
        }
      }
    } catch {
    }
  }
  return { branch, headSha, commits, latestCommitFiles, tokenIgnored };
}
async function fetchGitHubRemoteHeadSha(owner, repo, branch, githubToken) {
  const hadToken = Boolean(githubToken && githubToken.trim());
  const { res, tokenIgnored } = await fetchGitHubWithTokenFallback(
    `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(branch)}`,
    {
      githubToken,
      accept: "application/vnd.github.sha",
      timeoutMs: 12e3
    }
  );
  if (!res.ok) {
    throw formatGitHubApiError(res.status, hadToken && !tokenIgnored, "check");
  }
  const sha = (await res.text()).trim();
  return /^[0-9a-f]{7,40}$/i.test(sha) ? sha : null;
}
async function fetchCommitZipballViaGitHubApi(owner, repo, commitRef, githubToken) {
  const hadToken = Boolean(githubToken && githubToken.trim());
  const { res, tokenIgnored } = await fetchGitHubWithTokenFallback(
    `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zipball/${encodeURIComponent(commitRef)}`,
    {
      githubToken,
      accept: "application/vnd.github+json",
      timeoutMs: 45e3
    }
  );
  if (!res.ok) {
    throw formatGitHubApiError(res.status, hadToken && !tokenIgnored, "clone");
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_TOTAL_BYTES) {
    throw new Error("\u062D\u062C\u0645 \u0622\u0631\u0634\u06CC\u0648 \u0627\u06CC\u0646 \u06A9\u0627\u0645\u06CC\u062A \u0628\u06CC\u0634 \u0627\u0632 \u0633\u0642\u0641 \u0645\u062C\u0627\u0632 (\u06F4\u06F5 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A) \u0627\u0633\u062A.");
  }
  return { buffer, tokenIgnored };
}

// src/lib/server/fileTypes.ts
import path2 from "node:path";
var IMAGE_MIMES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff"
};
var AUDIO_MIMES = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac"
};
var VIDEO_MIMES = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".ogv": "video/ogg",
  ".m4v": "video/mp4"
};
var TEXT_MIMES = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".scss": "text/plain; charset=utf-8",
  ".sass": "text/plain; charset=utf-8",
  ".less": "text/plain; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".jsx": "text/javascript; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".tsx": "text/plain; charset=utf-8",
  ".mts": "text/plain; charset=utf-8",
  ".cts": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jsonc": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".mdx": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".yaml": "text/yaml; charset=utf-8",
  ".yml": "text/yaml; charset=utf-8",
  ".toml": "text/plain; charset=utf-8",
  ".sql": "text/plain; charset=utf-8",
  ".py": "text/plain; charset=utf-8",
  ".sh": "text/plain; charset=utf-8",
  ".php": "text/plain; charset=utf-8",
  ".rs": "text/plain; charset=utf-8",
  ".go": "text/plain; charset=utf-8",
  ".java": "text/plain; charset=utf-8",
  ".kt": "text/plain; charset=utf-8",
  ".c": "text/plain; charset=utf-8",
  ".h": "text/plain; charset=utf-8",
  ".cpp": "text/plain; charset=utf-8",
  ".hpp": "text/plain; charset=utf-8",
  ".cs": "text/plain; charset=utf-8",
  ".rb": "text/plain; charset=utf-8",
  ".swift": "text/plain; charset=utf-8",
  ".dart": "text/plain; charset=utf-8",
  ".vue": "text/plain; charset=utf-8",
  ".svelte": "text/plain; charset=utf-8",
  ".astro": "text/plain; charset=utf-8",
  ".prisma": "text/plain; charset=utf-8",
  ".graphql": "text/plain; charset=utf-8",
  ".gql": "text/plain; charset=utf-8",
  ".rules": "text/plain; charset=utf-8",
  ".env": "text/plain; charset=utf-8",
  ".ini": "text/plain; charset=utf-8",
  ".conf": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8"
};
var FONT_MIMES = {
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".eot": "application/vnd.ms-fontobject"
};
function classifyFile(relPath) {
  const ext = path2.extname(relPath).toLowerCase();
  if (ext === ".svg") {
    return { kind: "svg", mimeType: "image/svg+xml", ext };
  }
  if (ext === ".pdf") {
    return { kind: "pdf", mimeType: "application/pdf", ext };
  }
  if (IMAGE_MIMES[ext]) {
    return { kind: "image", mimeType: IMAGE_MIMES[ext], ext };
  }
  if (AUDIO_MIMES[ext]) {
    return { kind: "audio", mimeType: AUDIO_MIMES[ext], ext };
  }
  if (VIDEO_MIMES[ext]) {
    return { kind: "video", mimeType: VIDEO_MIMES[ext], ext };
  }
  if (FONT_MIMES[ext]) {
    return { kind: "binary", mimeType: FONT_MIMES[ext], ext };
  }
  if (TEXT_MIMES[ext]) {
    return { kind: "text", mimeType: TEXT_MIMES[ext], ext };
  }
  if (ext === ".wasm") {
    return { kind: "binary", mimeType: "application/wasm", ext };
  }
  if (ext === ".zip") {
    return { kind: "binary", mimeType: "application/zip", ext };
  }
  return { kind: "text", mimeType: "application/octet-stream", ext };
}
function buildHexPreview(buffer, maxBytes = 2048) {
  const slice = buffer.subarray(0, maxBytes);
  const lines = [];
  for (let offset = 0; offset < slice.length; offset += 16) {
    const chunk = slice.subarray(offset, offset + 16);
    const addr = offset.toString(16).padStart(8, "0");
    const hexParts = [];
    for (let i = 0; i < 16; i += 1) {
      if (i < chunk.length) {
        hexParts.push(chunk[i].toString(16).padStart(2, "0"));
      } else {
        hexParts.push("  ");
      }
    }
    const hex = `${hexParts.slice(0, 8).join(" ")}  ${hexParts.slice(8).join(" ")}`;
    let ascii = "";
    for (let i = 0; i < chunk.length; i += 1) {
      const byte = chunk[i];
      ascii += byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : ".";
    }
    lines.push(`${addr}  ${hex}  |${ascii}|`);
  }
  if (buffer.length > maxBytes) {
    lines.push(`... (${buffer.length.toLocaleString("en-US")} bytes total)`);
  }
  return lines.join("\n");
}
function isSensitiveRepoFile(relPath) {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const segments = normalized.split("/");
  if (segments.some((s) => {
    const lower = s.toLowerCase();
    return lower === ".git" || lower === ".masirsaz-meta.json" || s === "..";
  })) {
    return true;
  }
  const base = (segments[segments.length - 1] || "").toLowerCase();
  if (base.startsWith(".env") && base !== ".env.example" && base !== ".env.local.example") {
    return true;
  }
  if (base.endsWith(".pem") || base.endsWith(".key") || base === ".npmrc" || base === ".pypirc" || base.startsWith("id_rsa") || base.startsWith("id_ed25519")) {
    return true;
  }
  return false;
}

// src/lib/server/gitService.ts
var execFileAsync = promisify(execFile);
function resolveInitialReposBaseDir() {
  const custom = process.env.MASIRSAZ_REPOS_DIR?.trim();
  if (custom) {
    return path3.resolve(custom);
  }
  const isServerless = Boolean(
    process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT || process.env.NETLIFY
  );
  if (isServerless) {
    return path3.join(os.tmpdir(), "masirsaz-repos");
  }
  const defaultDir = path3.resolve(process.cwd(), "data", "repos");
  try {
    fsSync.mkdirSync(defaultDir, { recursive: true });
    fsSync.accessSync(defaultDir, fsSync.constants.W_OK);
    return defaultDir;
  } catch (err) {
    console.warn("[gitService] default repos dir not writable, falling back to tmpdir:", err instanceof Error ? err.message : err);
    return path3.join(os.tmpdir(), "masirsaz-repos");
  }
}
var REPOS_BASE_DIR = resolveInitialReposBaseDir();
var RepoNotFoundOnDiskError = class extends Error {
  constructor(repoId, detail) {
    super(
      detail || `\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \xAB${repoId}\xBB \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9 \u0645\u0648\u0642\u062A \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F (\u0627\u062D\u062A\u0645\u0627\u0644\u0627\u064B \u0633\u0631\u0648\u0631 \u0631\u06CC\u200C\u0627\u0633\u062A\u0627\u0631\u062A \u0634\u062F\u0647 \u06CC\u0627 \u067E\u0648\u0634\u0647 \u0645\u0648\u0642\u062A \u067E\u0627\u06A9 \u0634\u062F\u0647 \u0627\u0633\u062A). \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F.`
    );
    this.code = "REPO_MISSING_ON_DISK";
    this.needsReclone = true;
    this.name = "RepoNotFoundOnDiskError";
    this.repoId = repoId;
  }
};
function isEnoentError(err) {
  return err?.code === "ENOENT";
}
async function ensureWritableReposBaseDir() {
  try {
    await fs2.mkdir(REPOS_BASE_DIR, { recursive: true });
    await fs2.access(REPOS_BASE_DIR, fsSync.constants.W_OK);
    return REPOS_BASE_DIR;
  } catch (err) {
    const code = err?.code;
    if (code === "EROFS" || code === "EACCES" || code === "EPERM") {
      const tmpBase = path3.join(os.tmpdir(), "masirsaz-repos");
      await fs2.mkdir(tmpBase, { recursive: true });
      REPOS_BASE_DIR = tmpBase;
      console.warn(`[gitService] switched REPOS_BASE_DIR to ${tmpBase} (${code})`);
      return REPOS_BASE_DIR;
    }
    throw err;
  }
}
function isGitUnavailableError(err) {
  const e = err;
  const raw = String(e?.message || "").toLowerCase();
  return e?.code === "ENOENT" || raw.includes("spawn git enoent");
}
async function readStoredRepoMeta(repoDir) {
  try {
    const raw = await fs2.readFile(path3.join(repoDir, ".masirsaz-meta.json"), "utf-8");
    return JSON.parse(raw);
  } catch (err) {
    if (!isEnoentError(err)) {
      console.warn(`[gitService] failed to read metadata in ${repoDir}:`, err instanceof Error ? err.message : err);
    }
    return null;
  }
}
async function hasGitDirectory(repoDir) {
  try {
    const st = await fs2.stat(
      /*turbopackIgnore: true*/
      path3.join(repoDir, ".git")
    );
    return st.isDirectory();
  } catch (err) {
    if (!isEnoentError(err)) {
      console.warn(`[gitService] failed to inspect .git in ${repoDir}:`, err instanceof Error ? err.message : err);
    }
    return false;
  }
}
var cachedHasGitBinary = null;
async function isGitBinaryAvailable() {
  if (cachedHasGitBinary !== null) return cachedHasGitBinary;
  try {
    await execFileAsync("git", ["--version"], { timeout: 5e3, shell: false });
    cachedHasGitBinary = true;
  } catch (err) {
    console.warn("[gitService] git binary unavailable, will use GitHub API fallback:", err instanceof Error ? err.message : err);
    cachedHasGitBinary = false;
  }
  return cachedHasGitBinary;
}
var IGNORED_DIRS2 = /* @__PURE__ */ new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".output",
  ".cache",
  "coverage",
  ".turbo",
  "__pycache__",
  ".venv",
  "venv"
]);
var TEXT_EXTENSIONS = /* @__PURE__ */ new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".md",
  ".mdx",
  ".css",
  ".scss",
  ".sass",
  ".less",
  ".html",
  ".htm",
  ".xml",
  ".svg",
  ".yml",
  ".yaml",
  ".toml",
  ".sql",
  ".prisma",
  ".sh",
  ".txt",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".swift",
  ".php",
  ".rb",
  ".vue",
  ".svelte",
  ".astro",
  ".graphql",
  ".gql",
  ".proto"
]);
function parseAndValidateGitHubUrl(rawUrl) {
  const parsed = parseGitHubRepoUrl(rawUrl);
  if (!parsed) {
    throw new Error(
      "\u0622\u062F\u0631\u0633 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A. \u0645\u062B\u0644\u0627\u064B https://github.com/owner/repo \u06CC\u0627 owner/repo \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F."
    );
  }
  const { url: normalizedUrl, owner, repo } = parsed;
  const id = `${owner}__${repo}`.toLowerCase().replace(/[^a-z0-9_-]+/g, "_").slice(0, 80);
  const hash = crypto.createHash("sha256").update(normalizedUrl.toLowerCase()).digest("hex").slice(0, 8);
  return {
    url: normalizedUrl,
    owner,
    repo,
    id: `${id}_${hash}`
  };
}
function resolveSafeRepoDir(repoId) {
  const safeId = String(repoId || "").trim();
  if (!/^[a-z0-9_-]{3,100}$/.test(safeId)) {
    throw new Error("\u0634\u0646\u0627\u0633\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
  }
  const resolved = path3.resolve(REPOS_BASE_DIR, safeId);
  if (!resolved.startsWith(REPOS_BASE_DIR + path3.sep)) {
    throw new Error("\u0645\u0633\u06CC\u0631 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u063A\u06CC\u0631\u0645\u062C\u0627\u0632 \u0627\u0633\u062A.");
  }
  return resolved;
}
function resolveSafeFileInRepo(repoId, relPath) {
  const repoDir = resolveSafeRepoDir(repoId);
  const cleaned = String(relPath || "").replace(/\\/g, "/").replace(/^\/+/, "").trim();
  if (!cleaned || cleaned.includes("\0")) {
    throw new Error("\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
  }
  const parts = cleaned.split("/");
  if (parts.some((p) => p === ".." || p.toLowerCase() === ".git")) {
    throw new Error("\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u0645\u0633\u06CC\u0631 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  const filePath = path3.resolve(repoDir, cleaned);
  if (!filePath.startsWith(repoDir + path3.sep)) {
    throw new Error("\u062F\u0633\u062A\u0631\u0633\u06CC \u062E\u0627\u0631\u062C \u0627\u0632 \u0645\u062D\u062F\u0648\u062F\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  return { repoDir, filePath, normalizedRel: cleaned };
}
var repoLocks = /* @__PURE__ */ new Map();
async function withRepoLock(repoId, task) {
  const previous = repoLocks.get(repoId) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const chained = previous.catch(() => void 0).then(() => gate);
  repoLocks.set(repoId, chained);
  await previous.catch(() => void 0);
  try {
    return await task();
  } finally {
    release();
    if (repoLocks.get(repoId) === chained) {
      repoLocks.delete(repoId);
    }
  }
}
function buildGitEnv(githubToken) {
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "echo",
    LC_ALL: "C"
  };
  if (githubToken && githubToken.trim()) {
    const cleanToken = githubToken.trim();
    const basic = Buffer.from(`x-access-token:${cleanToken}`).toString("base64");
    env.GIT_CONFIG_COUNT = "1";
    env.GIT_CONFIG_KEY_0 = "http.https://github.com/.extraheader";
    env.GIT_CONFIG_VALUE_0 = `AUTHORIZATION: basic ${basic}`;
  }
  return env;
}
function getRawGitErrorText(err) {
  const e = err;
  return [e?.stderr, e?.stdout, e?.message].filter(Boolean).join("\n").toLowerCase();
}
function isAuthOrNotFoundGitError(err) {
  const raw = getRawGitErrorText(err);
  return raw.includes("repository not found") || raw.includes("could not read username") || raw.includes("authentication failed") || raw.includes("invalid username or password") || raw.includes("bad credentials") || raw.includes("returned error: 401") || raw.includes("returned error: 403") || raw.includes("permission denied");
}
function isHttp2OrTlsTransientError(err) {
  const raw = getRawGitErrorText(err);
  return raw.includes("http2 framing layer") || raw.includes("curl 92") || raw.includes("curl 56") || raw.includes("curl 16") || raw.includes("gnutls_handshake") || raw.includes("rpc failed") || raw.includes("early eof");
}
function sanitizeGitStderr(err, githubToken) {
  const e = err;
  let text = String(e?.stderr || e?.message || "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("Cloning into") && !l.startsWith("Command failed:")).slice(0, 2).join(" | ");
  if (githubToken && githubToken.trim()) {
    text = text.split(githubToken.trim()).join("[TOKEN]");
  }
  text = text.replace(/AUTHORIZATION:\s*basic\s+[A-Za-z0-9+/=]+/gi, "AUTHORIZATION: [REDACTED]");
  return text.slice(0, 180);
}
function formatGitError(err, context, opts) {
  const e = err;
  const raw = getRawGitErrorText(err);
  if (e?.killed || raw.includes("timed out") || raw.includes("etimedout")) {
    return new Error(
      context === "clone" ? "\u06A9\u0644\u0648\u0646 \u06A9\u0631\u062F\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0637\u0648\u0644 \u06A9\u0634\u06CC\u062F. \u0627\u06CC\u0646\u062A\u0631\u0646\u062A \u06CC\u0627 \u062D\u062C\u0645 \u0645\u062E\u0632\u0646 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F \u0648 \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F." : "\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0637\u0648\u0644 \u06A9\u0634\u06CC\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F."
    );
  }
  if (isAuthOrNotFoundGitError(err)) {
    return new Error(
      opts?.hadToken ? "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u062F \u0634\u062F \u06CC\u0627 \u0645\u062E\u0632\u0646 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F. \u062A\u0648\u06A9\u0646 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC/\u0628\u0647\u200C\u0631\u0648\u0632 \u06A9\u0646\u06CC\u062F (\u06CC\u0627 \u0627\u06AF\u0631 \u0645\u062E\u0632\u0646 \u0639\u0645\u0648\u0645\u06CC \u0627\u0633\u062A \u0622\u0646 \u0631\u0627 \u067E\u0627\u06A9 \u06A9\u0646\u06CC\u062F)." : "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u062F \u0634\u062F \u06CC\u0627 \u0645\u062E\u0632\u0646 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F. \u0627\u06AF\u0631 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u062E\u0635\u0648\u0635\u06CC (Private) \u0627\u0633\u062A\u060C \u06CC\u06A9 \u062A\u0648\u06A9\u0646 \u0641\u0642\u0637\u200C\u062E\u0648\u0627\u0646\u062F\u0646\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u062F\u0631 \u0628\u062E\u0634 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F. \u0627\u06AF\u0631 \u0639\u0645\u0648\u0645\u06CC \u0627\u0633\u062A\u060C \u0646\u0627\u0645 \u0645\u0627\u0644\u06A9 \u0648 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0627 \u0686\u06A9 \u06A9\u0646\u06CC\u062F."
    );
  }
  if (raw.includes("could not resolve host") || raw.includes("failed to connect") || raw.includes("network is unreachable") || raw.includes("connection reset") || raw.includes("unable to access")) {
    return new Error(
      "\u0627\u0645\u06A9\u0627\u0646 \u0627\u062A\u0635\u0627\u0644 \u0633\u0631\u0648\u0631 \u0628\u0647 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0634\u062A. \u0644\u0637\u0641\u0627\u064B \u0686\u0646\u062F \u0644\u062D\u0638\u0647 \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F."
    );
  }
  if (raw.includes("not found") && context === "check") {
    return new Error("\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
  }
  if (e?.code === "ENOENT" || raw.includes("spawn git enoent")) {
    return new Error("\u0627\u0628\u0632\u0627\u0631 git \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
  }
  const detail = sanitizeGitStderr(err, opts?.githubToken);
  const base = context === "clone" ? "\u062E\u0637\u0627 \u062F\u0631 \u06A9\u0644\u0648\u0646 \u06A9\u0631\u062F\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0627\u0632 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628. \u0622\u062F\u0631\u0633 \u0645\u062E\u0632\u0646 \u0648 \u062F\u0633\u062A\u0631\u0633\u06CC \u0622\u0646 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F." : context === "pull" ? "\u062E\u0637\u0627 \u062F\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u062C\u062F\u06CC\u062F \u0627\u0632 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628." : "\u062E\u0637\u0627 \u062F\u0631 \u0628\u0631\u0631\u0633\u06CC \u0648\u0636\u0639\u06CC\u062A \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628.";
  return new Error(detail ? `${base} (${detail})` : base);
}
async function runReadOnlyGit(args, opts = {}) {
  const execOpts = {
    cwd: opts.cwd,
    env: buildGitEnv(opts.githubToken),
    shell: false,
    timeout: opts.timeoutMs ?? 6e4,
    maxBuffer: 8 * 1024 * 1024
  };
  try {
    const { stdout } = await execFileAsync("git", args, execOpts);
    return String(stdout || "").trim();
  } catch (err) {
    if (isHttp2OrTlsTransientError(err) && !args.includes("http.version=HTTP/1.1")) {
      const { stdout } = await execFileAsync(
        "git",
        ["-c", "http.version=HTTP/1.1", ...args],
        execOpts
      );
      return String(stdout || "").trim();
    }
    throw err;
  }
}
async function cloneIntoDir(url, targetDir, githubToken) {
  try {
    await runReadOnlyGit(
      ["clone", "--depth", "20", "--single-branch", "--", url, targetDir],
      { githubToken, timeoutMs: 75e3 }
    );
    return { tokenIgnored: false };
  } catch (err) {
    if (githubToken && githubToken.trim() && isAuthOrNotFoundGitError(err)) {
      await fs2.rm(targetDir, { recursive: true, force: true }).catch((cleanupErr) => {
        console.warn("[gitService] caught error:", cleanupErr);
      });
      try {
        await runReadOnlyGit(
          ["clone", "--depth", "20", "--single-branch", "--", url, targetDir],
          { timeoutMs: 75e3 }
        );
        return { tokenIgnored: true };
      } catch (fallbackErr) {
        console.warn("[gitService] tokenless clone fallback failed:", fallbackErr instanceof Error ? fallbackErr.message : fallbackErr);
        throw err;
      }
    }
    throw err;
  }
}
var LocalChangesProtectedError = class extends Error {
  constructor(repoId, modifiedFiles) {
    super(
      "\u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u062F\u0627\u0631\u0627\u06CC \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u0648\u06CC\u0631\u0627\u06CC\u0634\u200C\u0634\u062F\u0647 \u0645\u062D\u0644\u06CC \u0627\u0633\u062A. \u0628\u0631\u0627\u06CC \u062C\u0644\u0648\u06AF\u06CC\u0631\u06CC \u0627\u0632 \u067E\u0627\u06A9\u200C\u0634\u062F\u0646 \u06A9\u062F\u0647\u0627\u06CC \u0634\u0645\u0627\u060C Pull \u06CC\u0627 \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0645\u062A\u0648\u0642\u0641 \u0634\u062F. \u0627\u0628\u062A\u062F\u0627 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u062A\u063A\u06CC\u06CC\u0631\u06CC\u0627\u0641\u062A\u0647 \u0631\u0627 \u062F\u0627\u0646\u0644\u0648\u062F \u06A9\u0646\u06CC\u062F."
    );
    this.code = "LOCAL_CHANGES_PRESENT";
    this.name = "LocalChangesProtectedError";
    this.repoId = repoId;
    this.modifiedFiles = modifiedFiles;
  }
};
async function listWorkingTreeModifiedFiles(repoDir) {
  const hasGit = await hasGitDirectory(repoDir);
  if (!hasGit) return [];
  const raw = await runReadOnlyGit(
    ["-c", "core.quotepath=false", "status", "--porcelain", "-uall"],
    { cwd: repoDir, timeoutMs: 1e4 }
  ).catch(() => "");
  const files = [];
  for (const line of raw.split("\n")) {
    if (line.length < 4) continue;
    const statusCode = line.slice(0, 2);
    let filePath = line.slice(3).trim();
    if (filePath.includes(" -> ")) {
      filePath = filePath.split(" -> ").pop()?.trim() || filePath;
    }
    const normalized = filePath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!normalized || normalized === ".masirsaz-meta.json" || normalized.endsWith("/.masirsaz-meta.json") || normalized.startsWith(".git/")) {
      continue;
    }
    let status = "modified";
    if (statusCode.includes("?") || statusCode.includes("A")) status = "added";
    else if (statusCode.includes("D")) status = "deleted";
    else if (statusCode.includes("R")) status = "renamed";
    files.push({ path: normalized, status });
  }
  return files;
}
async function pullOrResetReadOnlyClone(repoDir, githubToken, opts) {
  if (!opts?.forceReset) {
    const dirtyFiles = await listWorkingTreeModifiedFiles(repoDir);
    if (dirtyFiles.length > 0) {
      throw new LocalChangesProtectedError(opts?.repoId || path3.basename(repoDir), dirtyFiles);
    }
  }
  const forceSyncToRemote = async (token) => {
    const branch = await runReadOnlyGit(["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: repoDir,
      timeoutMs: 8e3
    }).catch(() => "HEAD");
    await runReadOnlyGit(
      ["fetch", "--depth", "20", "origin", branch === "HEAD" ? "HEAD" : branch],
      {
        cwd: repoDir,
        githubToken: token
      }
    );
    await runReadOnlyGit(["reset", "--hard", "FETCH_HEAD"], {
      cwd: repoDir,
      timeoutMs: 15e3
    });
    await runReadOnlyGit(["clean", "-fd", "-e", ".masirsaz-meta.json"], {
      cwd: repoDir,
      timeoutMs: 15e3
    }).catch((err) => {
      console.warn("[gitService] caught error:", err);
    });
  };
  const attempt = async (token) => {
    if (opts?.forceReset) {
      await forceSyncToRemote(token);
      return;
    }
    try {
      await runReadOnlyGit(["pull", "--ff-only", "--no-edit"], {
        cwd: repoDir,
        githubToken: token
      });
    } catch (err) {
      const raw = getRawGitErrorText(err);
      if (raw.includes("not possible to fast-forward") || raw.includes("divergent branches") || raw.includes("fatal: refusing to merge unrelated") || raw.includes("couldn't find remote ref")) {
        const dirtyFiles = await listWorkingTreeModifiedFiles(repoDir);
        if (dirtyFiles.length > 0) {
          throw new LocalChangesProtectedError(opts?.repoId || path3.basename(repoDir), dirtyFiles);
        }
        await forceSyncToRemote(token);
        return;
      }
      throw err;
    }
  };
  try {
    await attempt(githubToken);
    return { tokenIgnored: false };
  } catch (err) {
    if (githubToken && githubToken.trim() && isAuthOrNotFoundGitError(err)) {
      try {
        await attempt(void 0);
        return { tokenIgnored: true };
      } catch (fallbackErr) {
        console.warn("[gitService] tokenless pull/reset fallback failed:", fallbackErr instanceof Error ? fallbackErr.message : fallbackErr);
        throw err;
      }
    }
    throw err;
  }
}
async function writeRepoMeta(repoDir, summary, extra) {
  const metaPath = path3.join(repoDir, ".masirsaz-meta.json");
  const payload = {
    id: summary.id,
    url: summary.url,
    owner: summary.owner,
    repo: summary.repo,
    lastSyncedAt: summary.lastSyncedAt,
    ...extra || {}
  };
  await fs2.writeFile(metaPath, JSON.stringify(payload, null, 2), "utf-8");
}
async function recloneAtomically(url, repoDir, githubToken) {
  const baseDir = await ensureWritableReposBaseDir();
  const tmpDir = path3.join(
    baseDir,
    `.tmp_${path3.basename(repoDir)}_${crypto.randomBytes(4).toString("hex")}`
  );
  await fs2.rm(tmpDir, { recursive: true, force: true }).catch((err) => {
    console.warn("[gitService] caught error:", err);
  });
  try {
    const res = await cloneIntoDir(url, tmpDir, githubToken);
    await fs2.rm(repoDir, { recursive: true, force: true });
    await fs2.rename(tmpDir, repoDir);
    return res;
  } catch (err) {
    await fs2.rm(tmpDir, { recursive: true, force: true }).catch((cleanupErr) => {
      console.warn("[gitService] caught error:", cleanupErr);
    });
    throw err;
  }
}
async function syncViaGitHubArchiveAtomically(parsed, repoDir, githubToken, context = "clone") {
  const baseDir = await ensureWritableReposBaseDir();
  const tmpDir = path3.join(
    baseDir,
    `.tmp_${path3.basename(repoDir)}_${crypto.randomBytes(4).toString("hex")}`
  );
  await fs2.rm(tmpDir, { recursive: true, force: true }).catch((err) => {
    console.warn("[gitService] caught error:", err);
  });
  try {
    const archive = await downloadRepoViaGitHubApi(
      parsed.owner,
      parsed.repo,
      tmpDir,
      githubToken,
      context
    );
    await fs2.rm(repoDir, { recursive: true, force: true });
    await fs2.rename(tmpDir, repoDir);
    const tree = await getRepoTree(parsed.id, 5e3).catch((err) => {
      console.warn("[gitService] caught error:", err);
      return [];
    });
    const fileCount = tree.filter((t) => t.type === "file").length;
    const summary = {
      id: parsed.id,
      url: parsed.url,
      owner: parsed.owner,
      repo: parsed.repo,
      branch: archive.branch,
      lastSyncedAt: (/* @__PURE__ */ new Date()).toISOString(),
      fileCount,
      lastCommit: archive.commits[0] ? `${archive.commits[0].hash} \u2014 ${archive.commits[0].message}` : "\u0628\u062F\u0648\u0646 \u06A9\u0627\u0645\u06CC\u062A",
      commits: archive.commits,
      latestCommitFiles: archive.latestCommitFiles.slice(0, 120)
    };
    await writeRepoMeta(repoDir, summary, {
      mode: "github_api",
      branch: archive.branch,
      headSha: archive.headSha,
      commits: archive.commits,
      latestCommitFiles: archive.latestCommitFiles.slice(0, 120)
    });
    return { summary, tokenIgnored: archive.tokenIgnored };
  } catch (err) {
    await fs2.rm(tmpDir, { recursive: true, force: true }).catch((cleanupErr) => {
      console.warn("[gitService] caught error:", cleanupErr);
    });
    throw err;
  }
}
async function cloneOrPullRepo(rawUrl, githubToken, opts) {
  const parsed = parseAndValidateGitHubUrl(rawUrl);
  await ensureWritableReposBaseDir();
  const repoDir = resolveSafeRepoDir(parsed.id);
  const hadToken = Boolean(githubToken && githubToken.trim());
  return withRepoLock(parsed.id, async () => {
    const existingMeta = await readStoredRepoMeta(repoDir);
    const hasGitDir2 = await hasGitDirectory(repoDir);
    const gitAvailable = await isGitBinaryAvailable();
    if (!gitAvailable) {
      const action2 = existingMeta ? "pulled" : "cloned";
      const { summary: summary2, tokenIgnored: tokenIgnored2 } = await syncViaGitHubArchiveAtomically(
        parsed,
        repoDir,
        githubToken,
        action2 === "pulled" ? "pull" : "clone"
      );
      return { summary: summary2, action: action2, ...tokenIgnored2 ? { tokenIgnored: true } : {} };
    }
    let action = "cloned";
    let tokenIgnored = false;
    if (hasGitDir2) {
      action = "pulled";
      try {
        const pullRes = await pullOrResetReadOnlyClone(repoDir, githubToken, {
          forceReset: opts?.forceReset,
          repoId: parsed.id
        });
        tokenIgnored = pullRes.tokenIgnored;
      } catch (pullErr) {
        if (pullErr instanceof LocalChangesProtectedError) {
          throw pullErr;
        }
        if (isGitUnavailableError(pullErr)) {
          cachedHasGitBinary = false;
          const { summary: summary2, tokenIgnored: archIgnored } = await syncViaGitHubArchiveAtomically(
            parsed,
            repoDir,
            githubToken,
            "pull"
          );
          return { summary: summary2, action: "pulled", ...archIgnored ? { tokenIgnored: true } : {} };
        }
        if (!isAuthOrNotFoundGitError(pullErr)) {
          if (!opts?.forceReset) {
            const dirtyFiles = await listWorkingTreeModifiedFiles(repoDir);
            if (dirtyFiles.length > 0) {
              throw new LocalChangesProtectedError(parsed.id, dirtyFiles);
            }
          }
          try {
            const recloneRes = await recloneAtomically(parsed.url, repoDir, githubToken);
            action = "cloned";
            tokenIgnored = recloneRes.tokenIgnored;
          } catch (recloneErr) {
            throw formatGitError(recloneErr, "clone", { githubToken, hadToken });
          }
        } else {
          throw formatGitError(pullErr, "pull", { githubToken, hadToken });
        }
      }
    } else {
      try {
        const cloneRes = await recloneAtomically(parsed.url, repoDir, githubToken);
        tokenIgnored = cloneRes.tokenIgnored;
      } catch (err) {
        if (isGitUnavailableError(err)) {
          cachedHasGitBinary = false;
          const { summary: summary2, tokenIgnored: archIgnored } = await syncViaGitHubArchiveAtomically(
            parsed,
            repoDir,
            githubToken,
            "clone"
          );
          return { summary: summary2, action: "cloned", ...archIgnored ? { tokenIgnored: true } : {} };
        }
        await fs2.rm(repoDir, { recursive: true, force: true }).catch((cleanupErr) => {
          console.warn("[gitService] caught error:", cleanupErr);
        });
        throw formatGitError(err, "clone", { githubToken, hadToken });
      }
    }
    const summary = await buildRepoSummary(parsed.id, parsed.url, parsed.owner, parsed.repo);
    await writeRepoMeta(repoDir, summary, { mode: "git" });
    invalidateRepoContextCache(parsed.id);
    return { summary, action, ...tokenIgnored ? { tokenIgnored: true } : {} };
  });
}
async function pullExistingRepoDetailed(repoId, githubToken, opts) {
  await ensureWritableReposBaseDir();
  const repoDir = resolveSafeRepoDir(repoId);
  const hadToken = Boolean(githubToken && githubToken.trim());
  return withRepoLock(path3.basename(repoDir), async () => {
    const meta = await readStoredRepoMeta(repoDir);
    if (!meta) {
      throw new Error("\u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F.");
    }
    if (meta.mode === "local_scratch" || meta.isLocalScratch) {
      throw new Error("\u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u0645\u062D\u0644\u06CC \u0633\u0627\u062E\u062A\u0647 \u0634\u062F\u0647 \u0648 \u0647\u0646\u0648\u0632 \u0628\u0647 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A.");
    }
    const parsed = parseAndValidateGitHubUrl(meta.url);
    const hasGitDir2 = await hasGitDirectory(repoDir);
    const gitAvailable = await isGitBinaryAvailable();
    if (!gitAvailable || meta.mode === "github_api" || !hasGitDir2) {
      const { summary: summary2, tokenIgnored: tokenIgnored2 } = await syncViaGitHubArchiveAtomically(
        { id: meta.id, url: parsed.url, owner: meta.owner, repo: meta.repo },
        repoDir,
        githubToken,
        "pull"
      );
      return { summary: summary2, ...tokenIgnored2 ? { tokenIgnored: true } : {} };
    }
    let tokenIgnored = false;
    try {
      const pullRes = await pullOrResetReadOnlyClone(repoDir, githubToken, {
        forceReset: opts?.forceReset,
        repoId: meta.id
      });
      tokenIgnored = pullRes.tokenIgnored;
    } catch (err) {
      if (err instanceof LocalChangesProtectedError) {
        throw err;
      }
      if (isGitUnavailableError(err)) {
        cachedHasGitBinary = false;
        const { summary: summary2, tokenIgnored: archIgnored } = await syncViaGitHubArchiveAtomically(
          { id: meta.id, url: parsed.url, owner: meta.owner, repo: meta.repo },
          repoDir,
          githubToken,
          "pull"
        );
        return { summary: summary2, ...archIgnored ? { tokenIgnored: true } : {} };
      }
      throw formatGitError(err, "pull", { githubToken, hadToken });
    }
    const summary = await buildRepoSummary(meta.id, meta.url, meta.owner, meta.repo);
    await writeRepoMeta(repoDir, summary, { mode: "git" });
    invalidateRepoContextCache(meta.id);
    return { summary, ...tokenIgnored ? { tokenIgnored: true } : {} };
  });
}
async function pullExistingRepo(repoId, githubToken) {
  const { summary } = await pullExistingRepoDetailed(repoId, githubToken);
  return summary;
}
var REMOTE_UPDATE_CACHE_TTL_MS = 15e3;
var remoteUpdateCache = /* @__PURE__ */ new Map();
async function checkRepoRemoteUpdates(repoId, githubToken, opts) {
  await ensureWritableReposBaseDir();
  const repoDir = resolveSafeRepoDir(repoId);
  const hadToken = Boolean(githubToken && githubToken.trim());
  const cacheKey = `${repoId}:${hadToken ? "auth" : "anon"}`;
  if (!opts?.forceRefresh) {
    const cached = remoteUpdateCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }
  const meta = await readStoredRepoMeta(repoDir);
  if (!meta) {
    throw new Error("\u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F.");
  }
  if (meta.mode === "local_scratch" || meta.isLocalScratch) {
    return {
      repoId: meta.id,
      url: "",
      branch: "local",
      localHash: "",
      remoteHash: null,
      hasUpdates: false,
      checkedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  const parsed = parseAndValidateGitHubUrl(meta.url);
  const hasGitDir2 = await hasGitDirectory(repoDir);
  const gitAvailable = await isGitBinaryAvailable();
  if (!gitAvailable || meta.mode === "github_api" || !hasGitDir2) {
    const branch2 = meta.branch || "main";
    const localHash2 = String(meta.headSha || meta.commits?.[0]?.hash || "");
    const remoteHash2 = await fetchGitHubRemoteHeadSha(
      parsed.owner,
      parsed.repo,
      branch2,
      githubToken
    );
    const result2 = {
      repoId: meta.id,
      url: meta.url,
      branch: branch2,
      localHash: localHash2.slice(0, 7),
      remoteHash: remoteHash2 ? remoteHash2.slice(0, 7) : null,
      hasUpdates: Boolean(
        remoteHash2 && localHash2 && !remoteHash2.toLowerCase().startsWith(localHash2.toLowerCase().slice(0, 7))
      ),
      checkedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    remoteUpdateCache.set(cacheKey, {
      expiresAt: Date.now() + REMOTE_UPDATE_CACHE_TTL_MS,
      value: result2
    });
    return result2;
  }
  const [branch, localHash] = await Promise.all([
    runReadOnlyGit(["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: repoDir,
      timeoutMs: 8e3
    }).catch(() => "main"),
    runReadOnlyGit(["rev-parse", "HEAD"], {
      cwd: repoDir,
      timeoutMs: 8e3
    })
  ]);
  let remoteRaw;
  try {
    remoteRaw = await runReadOnlyGit(["ls-remote", "--heads", "origin", branch], {
      cwd: repoDir,
      githubToken,
      timeoutMs: 12e3
    });
  } catch (err) {
    if (hadToken && isAuthOrNotFoundGitError(err)) {
      try {
        remoteRaw = await runReadOnlyGit(["ls-remote", "--heads", "origin", branch], {
          cwd: repoDir,
          timeoutMs: 12e3
        });
      } catch (fallbackErr) {
        console.warn("[gitService] tokenless ls-remote fallback failed:", fallbackErr instanceof Error ? fallbackErr.message : fallbackErr);
        throw formatGitError(err, "check", { githubToken, hadToken });
      }
    } else {
      throw formatGitError(err, "check", { githubToken, hadToken });
    }
  }
  let remoteHash = null;
  const firstLine = remoteRaw.split("\n").map((l) => l.trim()).find(Boolean);
  if (firstLine) {
    const candidate = firstLine.split(/\s+/)[0]?.trim();
    if (candidate && /^[0-9a-f]{7,40}$/i.test(candidate)) {
      remoteHash = candidate;
    }
  }
  const result = {
    repoId: meta.id,
    url: meta.url,
    branch,
    localHash: localHash.slice(0, 7),
    remoteHash: remoteHash ? remoteHash.slice(0, 7) : null,
    hasUpdates: Boolean(remoteHash && localHash && remoteHash.toLowerCase() !== localHash.toLowerCase()),
    checkedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  remoteUpdateCache.set(cacheKey, {
    expiresAt: Date.now() + REMOTE_UPDATE_CACHE_TTL_MS,
    value: result
  });
  return result;
}
async function listClonedRepos() {
  let baseDir;
  try {
    baseDir = await ensureWritableReposBaseDir();
  } catch (err) {
    console.warn("[gitService] listClonedRepos failed to prepare base dir:", err instanceof Error ? err.message : err);
    return [];
  }
  const entries = await fs2.readdir(baseDir, { withFileTypes: true }).catch((err) => {
    console.warn("[gitService] listClonedRepos readdir failed:", err instanceof Error ? err.message : err);
    return [];
  });
  const results = [];
  const candidateEntries = entries.filter(
    (entry) => entry.isDirectory() && !entry.name.startsWith(".tmp_")
  );
  const settled = await Promise.all(
    candidateEntries.map(async (entry) => {
      try {
        const repoDir = resolveSafeRepoDir(entry.name);
        const meta = await readStoredRepoMeta(repoDir);
        if (!meta) return null;
        return await buildRepoSummary(
          meta.id,
          meta.url,
          meta.owner,
          meta.repo,
          meta.lastSyncedAt
        );
      } catch (err) {
        console.warn(`[gitService] skipped incomplete repo dir ${entry.name}:`, err instanceof Error ? err.message : err);
        return null;
      }
    })
  );
  for (const item of settled) {
    if (item) results.push(item);
  }
  return results.sort((a, b) => b.lastSyncedAt.localeCompare(a.lastSyncedAt));
}
async function getRepoTree(repoId, maxEntries = 1200) {
  const repoDir = resolveSafeRepoDir(repoId);
  const collected = [];
  async function walk(currentDir, depth) {
    if (depth > 12 || collected.length >= maxEntries) return;
    const entries = await fs2.readdir(currentDir, { withFileTypes: true });
    entries.sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1;
      if (!a.isDirectory() && b.isDirectory()) return 1;
      return a.name.localeCompare(b.name);
    });
    const fileBatch = [];
    for (const entry of entries) {
      if (collected.length + fileBatch.length >= maxEntries) break;
      if (entry.name === ".masirsaz-meta.json") continue;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS2.has(entry.name)) continue;
        if (fileBatch.length > 0) {
          const stats = await Promise.all(
            fileBatch.map((f) => fs2.stat(f.full).catch(() => null))
          );
          for (let i = 0; i < fileBatch.length; i++) {
            collected.push({
              path: fileBatch[i].rel,
              name: fileBatch[i].entryName,
              type: "file",
              size: stats[i]?.size
            });
          }
          fileBatch.length = 0;
        }
        const full = path3.join(currentDir, entry.name);
        const rel = path3.relative(repoDir, full).replace(/\\/g, "/");
        collected.push({ path: rel, name: entry.name, type: "dir" });
        await walk(full, depth + 1);
      } else if (entry.isFile()) {
        const full = path3.join(currentDir, entry.name);
        const rel = path3.relative(repoDir, full).replace(/\\/g, "/");
        fileBatch.push({ entryName: entry.name, full, rel });
      }
    }
    if (fileBatch.length > 0) {
      const stats = await Promise.all(
        fileBatch.map((f) => fs2.stat(f.full).catch(() => null))
      );
      for (let i = 0; i < fileBatch.length; i++) {
        if (collected.length >= maxEntries) break;
        collected.push({
          path: fileBatch[i].rel,
          name: fileBatch[i].entryName,
          type: "file",
          size: stats[i]?.size
        });
      }
    }
  }
  try {
    await walk(repoDir, 0);
  } catch (err) {
    if (isEnoentError(err)) {
      console.warn(`[gitService] repo directory missing during getRepoTree (${repoId}):`, repoDir);
      throw new RepoNotFoundOnDiskError(repoId);
    }
    throw err;
  }
  return collected;
}
async function readRepoFile(repoId, relPath, maxBytes = 9e4) {
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  if (isSensitiveRepoFile(normalizedRel)) {
    throw new Error("\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u062D\u0633\u0627\u0633 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  let realRepo;
  let realFile;
  try {
    realRepo = await fs2.realpath(
      /*turbopackIgnore: true*/
      repoDir
    );
    realFile = await fs2.realpath(
      /*turbopackIgnore: true*/
      filePath
    );
  } catch (err) {
    if (isEnoentError(err)) {
      const repoExists = await fs2.access(repoDir).then(() => true).catch(() => false);
      if (!repoExists) {
        console.warn(`[gitService] repo directory missing during readRepoFile (${repoId})`);
        throw new RepoNotFoundOnDiskError(repoId);
      }
      throw new Error(`\u0641\u0627\u06CC\u0644 \xAB${normalizedRel}\xBB \u062F\u0631 \u0645\u062E\u0632\u0646 \xAB${repoId}\xBB \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.`);
    }
    throw err;
  }
  if (!realFile.startsWith(realRepo + path3.sep)) {
    throw new Error("\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u062E\u0627\u0631\u062C \u0627\u0632 \u0645\u062D\u062F\u0648\u062F\u0647 \u0645\u062E\u0632\u0646 \u0627\u0633\u062A.");
  }
  const realRel = path3.relative(realRepo, realFile).replace(/\\/g, "/");
  if (isSensitiveRepoFile(realRel)) {
    throw new Error("\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u062D\u0633\u0627\u0633 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  const st = await fs2.stat(
    /*turbopackIgnore: true*/
    realFile
  );
  if (!st.isFile()) {
    throw new Error("\u0645\u0633\u06CC\u0631 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u06CC\u06A9 \u0641\u0627\u06CC\u0644 \u0646\u06CC\u0633\u062A.");
  }
  const readLen = Math.min(st.size, maxBytes);
  const handle = await fs2.open(
    /*turbopackIgnore: true*/
    realFile,
    "r"
  );
  try {
    const buffer = Buffer.alloc(readLen);
    await handle.read(buffer, 0, readLen, 0);
    if (buffer.includes(0)) {
      throw new Error("\u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u0628\u0627\u06CC\u0646\u0631\u06CC \u0627\u0633\u062A \u0648 \u0642\u0627\u0628\u0644 \u0646\u0645\u0627\u06CC\u0634 \u0645\u062A\u0646\u06CC \u0646\u06CC\u0633\u062A.");
    }
    return {
      path: normalizedRel,
      content: buffer.toString("utf-8"),
      truncated: st.size > maxBytes,
      size: st.size
    };
  } finally {
    await handle.close();
  }
}
async function getLatestCommitChanges(repoId) {
  const repoDir = resolveSafeRepoDir(repoId);
  const meta = await readStoredRepoMeta(repoDir);
  const hasGitDir2 = await hasGitDirectory(repoDir);
  if (meta?.mode === "github_api" || !hasGitDir2) {
    return {
      commitHash: meta?.headSha ? meta.headSha.slice(0, 7) : meta?.commits?.[0]?.hash,
      files: meta?.latestCommitFiles || []
    };
  }
  const commitHash = await runReadOnlyGit(["rev-parse", "--short", "HEAD"], {
    cwd: repoDir,
    timeoutMs: 8e3
  }).catch(() => void 0);
  if (!commitHash) {
    return { files: [] };
  }
  const hasParent = await runReadOnlyGit(["rev-parse", "--verify", "--quiet", "HEAD~1"], {
    cwd: repoDir,
    timeoutMs: 6e3
  }).then(() => true).catch(() => false);
  const args = hasParent ? ["-c", "core.quotepath=false", "diff-tree", "--no-commit-id", "--name-status", "-r", "-m", "--first-parent", "HEAD"] : ["-c", "core.quotepath=false", "diff-tree", "--no-commit-id", "--name-status", "-r", "--root", "HEAD"];
  const raw = await runReadOnlyGit(args, {
    cwd: repoDir,
    timeoutMs: 12e3
  }).catch(() => "");
  const seen = /* @__PURE__ */ new Map();
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split("	");
    const rawStatus = (parts[0] || "").trim().toUpperCase();
    let status;
    let filePath = "";
    if (rawStatus.startsWith("R") || rawStatus.startsWith("C")) {
      status = "renamed";
      filePath = (parts[2] || parts[1] || "").trim();
    } else if (rawStatus.startsWith("A")) {
      status = "added";
      filePath = (parts[1] || "").trim();
    } else if (rawStatus.startsWith("D")) {
      status = "deleted";
      filePath = (parts[1] || "").trim();
    } else {
      status = "modified";
      filePath = (parts[1] || "").trim();
    }
    const normalized = filePath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!normalized || normalized === ".masirsaz-meta.json" || normalized.endsWith("/.masirsaz-meta.json") || normalized.startsWith(".git/")) {
      continue;
    }
    seen.set(normalized, status);
  }
  const order = {
    modified: 0,
    added: 1,
    renamed: 2,
    deleted: 3
  };
  const files = [...seen.entries()].map(([filePath, status]) => ({ path: filePath, status })).sort((a, b) => order[a.status] - order[b.status] || a.path.localeCompare(b.path));
  return { commitHash, files };
}
async function buildRepoSummary(id, url, owner, repo, fallbackSyncedAt) {
  const repoDir = resolveSafeRepoDir(id);
  const meta = await readStoredRepoMeta(repoDir);
  const hasGitDir2 = await hasGitDirectory(repoDir);
  let branch = meta?.branch || "main";
  let commits = meta?.commits || [];
  let latestCommitFiles = meta?.latestCommitFiles || [];
  let fileCount = 0;
  if (hasGitDir2 && meta?.mode !== "github_api") {
    const [resolvedBranch, logRaw, latestChanges, tree] = await Promise.all([
      runReadOnlyGit(["rev-parse", "--abbrev-ref", "HEAD"], { cwd: repoDir }).catch(
        () => "main"
      ),
      runReadOnlyGit(["log", "-n", "10", "--pretty=format:%h||%cs||%s"], {
        cwd: repoDir
      }).catch(() => ""),
      getLatestCommitChanges(id).catch(() => ({
        files: []
      })),
      getRepoTree(id, 5e3).catch(() => [])
    ]);
    branch = resolvedBranch;
    commits = logRaw.split("\n").filter(Boolean).map((line) => {
      const [hash = "", date = "", ...msgParts] = line.split("||");
      return { hash, date, message: msgParts.join("||").trim() };
    });
    latestCommitFiles = latestChanges.files;
    fileCount = tree.filter((t) => t.type === "file").length;
  } else {
    const tree = await getRepoTree(id, 5e3).catch(() => []);
    fileCount = tree.filter((t) => t.type === "file").length;
  }
  return {
    id,
    url,
    owner,
    repo,
    branch,
    lastSyncedAt: fallbackSyncedAt || (/* @__PURE__ */ new Date()).toISOString(),
    lastEditedAt: meta?.lastEditedAt,
    fileCount,
    lastCommit: meta?.mode === "local_scratch" || meta?.isLocalScratch ? "\u0641\u0636\u0627\u06CC \u06A9\u0627\u0631\u06CC \u0645\u062D\u0644\u06CC (\u0634\u0631\u0648\u0639 \u0627\u0632 \u0635\u0641\u0631)" : commits[0] ? `${commits[0].hash} \u2014 ${commits[0].message}` : "\u0628\u062F\u0648\u0646 \u06A9\u0627\u0645\u06CC\u062A",
    commits,
    latestCommitFiles: latestCommitFiles.slice(0, 120),
    isLocalScratch: Boolean(meta?.mode === "local_scratch" || meta?.isLocalScratch)
  };
}
function isReadableTextFile(relPath) {
  const lower = relPath.toLowerCase();
  const base = path3.basename(lower);
  if (lower.endsWith("package-lock.json") || lower.endsWith("yarn.lock") || lower.endsWith("pnpm-lock.yaml") || base.endsWith(".pem") || base.endsWith(".key") || base.endsWith(".p12") || base.endsWith(".pfx")) {
    return false;
  }
  if (base.startsWith(".env") && base !== ".env.example" && base !== ".env.local.example") {
    return false;
  }
  if (base === "dockerfile" || base === "readme" || base === ".env.example" || base === ".env.local.example" || base === ".gitignore" || base === ".editorconfig") {
    return true;
  }
  const ext = path3.extname(lower);
  return TEXT_EXTENSIONS.has(ext);
}
var lastAutoSyncAt = /* @__PURE__ */ new Map();
var AUTO_SYNC_INTERVAL_MS = 9e4;
var CONTEXT_CACHE_TTL_MS = 6e4;
var CONTEXT_CACHE_MAX_ENTRIES = 40;
var repoContextCache = /* @__PURE__ */ new Map();
function invalidateRepoContextCache(repoId) {
  if (!repoId) {
    repoContextCache.clear();
    remoteUpdateCache.clear();
    return;
  }
  for (const [key, entry] of repoContextCache.entries()) {
    if (entry.repoId === repoId) {
      repoContextCache.delete(key);
    }
  }
  for (const key of remoteUpdateCache.keys()) {
    if (key.startsWith(`${repoId}:`)) {
      remoteUpdateCache.delete(key);
    }
  }
}
function getCachedRepoContext(cacheKey, versionKey) {
  const entry = repoContextCache.get(cacheKey);
  if (!entry) return null;
  if (entry.versionKey !== versionKey || Date.now() > entry.expiresAt) {
    repoContextCache.delete(cacheKey);
    return null;
  }
  repoContextCache.delete(cacheKey);
  repoContextCache.set(cacheKey, entry);
  return { ...entry.result, cacheHit: true };
}
function setCachedRepoContext(cacheKey, repoId, versionKey, result) {
  if (result.missing) return;
  if (repoContextCache.size >= CONTEXT_CACHE_MAX_ENTRIES) {
    const oldestKey = repoContextCache.keys().next().value;
    if (oldestKey !== void 0) {
      repoContextCache.delete(oldestKey);
    }
  }
  repoContextCache.set(cacheKey, {
    repoId,
    versionKey,
    expiresAt: Date.now() + CONTEXT_CACHE_TTL_MS,
    result: { ...result, cacheHit: false }
  });
}
function buildContextCacheKey(params) {
  const normTargets = [...params.targetFiles || []].map((f) => f.replace(/\\/g, "/").replace(/^\/+/, "").trim()).filter(Boolean).sort().join(",");
  const normQuery = String(params.queryText || "").trim().toLowerCase().slice(0, 400);
  const raw = [
    params.mode,
    params.repoId,
    String(params.provider || "server_gemini").toLowerCase(),
    String(params.deep !== false),
    normTargets,
    normQuery,
    String(params.maxSnippets ?? ""),
    String(params.maxCharsPerSnippet ?? ""),
    String(params.maxTotalChars ?? "")
  ].join("|");
  return crypto.createHash("sha1").update(raw).digest("hex");
}
function estimateTokensFromChars(charCount) {
  if (!charCount || charCount <= 0) return 0;
  return Math.ceil(charCount / 3.5);
}
function estimateTokens(text) {
  if (!text) return 0;
  return estimateTokensFromChars(text.length);
}
function getContextBudget(provider, deep = true) {
  const p = String(provider || "server_gemini").toLowerCase();
  if (p === "custom") {
    return {
      maxTotalChars: 7e5,
      maxFiles: deep ? 140 : 90,
      perFileLimit: 15e4,
      treeFetchLimit: 5e3,
      treeShowLimit: 2500,
      maxTokensBudget: 2e5
    };
  }
  if (p === "openai") {
    return {
      maxTotalChars: deep ? 75e4 : 7e5,
      maxFiles: deep ? 220 : 140,
      perFileLimit: 16e4,
      treeFetchLimit: 5e3,
      treeShowLimit: 3e3,
      maxTokensBudget: 215e3
    };
  }
  if (p === "anthropic") {
    return {
      maxTotalChars: deep ? 85e4 : 75e4,
      maxFiles: deep ? 300 : 200,
      perFileLimit: 18e4,
      treeFetchLimit: 5e3,
      treeShowLimit: 3500,
      maxTokensBudget: 245e3
    };
  }
  return {
    maxTotalChars: deep ? 9e5 : 8e5,
    maxFiles: deep ? 400 : 260,
    perFileLimit: 22e4,
    treeFetchLimit: 5e3,
    treeShowLimit: 4e3,
    maxTokensBudget: 26e4
  };
}
function extractSymbolSummary(text, lineOffset, limit = 35) {
  const symbolRe = /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function|const|class|interface|type|enum)\s+([A-Za-z_][A-Za-z0-9_]*)\b/gm;
  const found = [];
  const seen = /* @__PURE__ */ new Set();
  let match;
  while ((match = symbolRe.exec(text)) !== null && found.length < limit) {
    const name = match[1];
    if (seen.has(name)) continue;
    seen.add(name);
    const localLine = text.slice(0, match.index).split("\n").length;
    found.push(`L${lineOffset + localLine - 1}: ${name}`);
  }
  return found;
}
function splitIntoLogicalChunks(lines, startLineNumber, targetChunkChars = 2400) {
  const chunks = [];
  let buf = [];
  let bufChars = 0;
  let chunkStart = startLineNumber;
  const boundaryRe = /^\s*(?:export\s+(?:default\s+)?|async\s+function\s+|function\s+|class\s+|interface\s+|type\s+|router\.|app\.(?:get|post|put|patch|delete|use)\()/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineLen = line.length + 1;
    const isBoundary = bufChars >= targetChunkChars * 0.55 && boundaryRe.test(line);
    if (buf.length > 0 && (bufChars + lineLen > targetChunkChars || isBoundary)) {
      chunks.push({
        startLine: chunkStart,
        endLine: chunkStart + buf.length - 1,
        text: buf.join("\n")
      });
      buf = [];
      bufChars = 0;
      chunkStart = startLineNumber + i;
    }
    buf.push(line);
    bufChars += lineLen;
  }
  if (buf.length > 0) {
    chunks.push({
      startLine: chunkStart,
      endLine: chunkStart + buf.length - 1,
      text: buf.join("\n")
    });
  }
  return chunks;
}
function scoreCodeChunk(text, queryTokens) {
  const lower = text.toLowerCase();
  let score = 0;
  for (const tok of queryTokens) {
    if (lower.includes(tok)) score += 12;
  }
  const signals = [
    [/^\s*export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|interface|type)/gm, 4],
    [/\b(?:app|router)\.(?:get|post|put|patch|delete|use)\s*\(/g, 5],
    [/\b(?:throw\s+new|catch\s*\()/g, 2],
    [/\b(?:fetch|SELECT|INSERT|UPDATE|DELETE)\b/g, 2],
    [/\breturn\s*\(/g, 1]
  ];
  for (const [re, weight] of signals) {
    const matches = text.match(re);
    if (matches) {
      score += Math.min(matches.length, 4) * weight;
    }
  }
  return score;
}
function smartChunkCode(fullContent, maxChars, opts = {}) {
  const originalChars = fullContent.length;
  if (originalChars <= maxChars || maxChars <= 0) {
    return {
      content: fullContent,
      chunked: false,
      strategy: "verbatim",
      originalChars,
      keptChars: originalChars,
      omittedChunks: 0,
      symbolSummary: []
    };
  }
  const markerReserve = Math.min(500, Math.floor(maxChars * 0.14));
  const usableBudget = Math.max(200, maxChars - markerReserve);
  const lines = fullContent.split("\n");
  if (lines.length < 12) {
    const headLen = Math.floor(usableBudget * 0.55);
    const tailLen = Math.max(0, usableBudget - headLen);
    const head = fullContent.slice(0, headLen);
    const tail = tailLen > 0 ? fullContent.slice(originalChars - tailLen) : "";
    const omittedChars2 = Math.max(0, originalChars - head.length - tail.length);
    const content = `${head}
/* [... SMART-CHUNK: ${omittedChars2.toLocaleString("en-US")} chars omitted ...] */
${tail}`;
    return {
      content,
      chunked: true,
      strategy: "smart_chunk",
      originalChars,
      keptChars: content.length,
      omittedChunks: 1,
      symbolSummary: []
    };
  }
  const headBudget = Math.floor(usableBudget * 0.34);
  const tailBudget = Math.floor(usableBudget * 0.28);
  const middleBudget = Math.max(0, usableBudget - headBudget - tailBudget);
  let headEndIdx = 0;
  let headChars = 0;
  while (headEndIdx < lines.length && headChars + lines[headEndIdx].length + 1 <= headBudget) {
    headChars += lines[headEndIdx].length + 1;
    headEndIdx++;
  }
  if (headEndIdx === 0) headEndIdx = 1;
  let tailStartIdx = lines.length;
  let tailChars = 0;
  while (tailStartIdx > headEndIdx && tailChars + lines[tailStartIdx - 1].length + 1 <= tailBudget) {
    tailStartIdx--;
    tailChars += lines[tailStartIdx].length + 1;
  }
  const headText = lines.slice(0, headEndIdx).join("\n");
  const tailText = lines.slice(tailStartIdx).join("\n");
  const middleLines = lines.slice(headEndIdx, tailStartIdx);
  if (middleLines.length === 0) {
    return {
      content: fullContent,
      chunked: false,
      strategy: "verbatim",
      originalChars,
      keptChars: originalChars,
      omittedChunks: 0,
      symbolSummary: []
    };
  }
  const queryTokens = String(opts.queryText || "").toLowerCase().split(/[\s,،.:;()\[\]"'`/\\?!؟]+/).map((t) => t.trim()).filter((t) => t.length >= 3);
  const chunks = splitIntoLogicalChunks(
    middleLines,
    headEndIdx + 1,
    Math.max(400, Math.min(2600, Math.floor(middleBudget / 2) || 400))
  );
  const scored = chunks.map((chunk, idx) => ({
    idx,
    chunk,
    score: scoreCodeChunk(chunk.text, queryTokens)
  }));
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const selectedIndices = /* @__PURE__ */ new Set();
  let usedMiddle = 0;
  for (const item of scored) {
    if (usedMiddle + item.chunk.text.length <= middleBudget) {
      selectedIndices.add(item.idx);
      usedMiddle += item.chunk.text.length;
    }
  }
  const selectedChunks = chunks.filter((_, idx) => selectedIndices.has(idx));
  const omittedChunks = chunks.filter((_, idx) => !selectedIndices.has(idx));
  const omittedSymbols = [];
  let omittedChars = 0;
  for (const oc of omittedChunks) {
    omittedChars += oc.text.length;
    if (omittedSymbols.length < 30) {
      const syms = extractSymbolSummary(oc.text, oc.startLine, 30 - omittedSymbols.length);
      omittedSymbols.push(...syms);
    }
  }
  const parts = [headText];
  let prevEndLine = headEndIdx;
  for (const sc of selectedChunks) {
    if (sc.startLine > prevEndLine + 1) {
      parts.push(
        `
/* [... SMART-CHUNK: lines L${prevEndLine + 1}-L${sc.startLine - 1} summarized below ...] */
`
      );
    }
    parts.push(sc.text);
    prevEndLine = sc.endLine;
  }
  const summaryText = omittedSymbols.length > 0 ? ` | Symbols: ${omittedSymbols.join(", ")}` : "";
  let emittedSummary = false;
  if (tailStartIdx + 1 > prevEndLine + 1) {
    parts.push(
      `
/* [... SMART-CHUNK: ${omittedChunks.length} middle section(s) (~${Math.max(1, Math.round(omittedChars / 1024))} KB, lines L${prevEndLine + 1}-L${tailStartIdx}) omitted${summaryText} ...] */
`
    );
    emittedSummary = true;
  } else if (omittedChunks.length > 0) {
    parts.push(
      `
/* [... SMART-CHUNK SUMMARY: ${omittedChunks.length} middle section(s) (~${Math.max(1, Math.round(omittedChars / 1024))} KB) omitted${summaryText} ...] */
`
    );
    emittedSummary = true;
  }
  parts.push(tailText);
  let combined = parts.join("\n");
  if (combined.length > maxChars && !emittedSummary) {
    combined = combined.slice(0, maxChars);
  }
  return {
    content: combined,
    chunked: true,
    strategy: "smart_chunk",
    originalChars,
    keptChars: combined.length,
    omittedChunks: omittedChunks.length,
    symbolSummary: omittedSymbols
  };
}
function isUsefulSourceFile(relPath) {
  if (!isReadableTextFile(relPath)) return false;
  const lower = relPath.toLowerCase();
  if (lower.endsWith(".min.js") || lower.endsWith(".min.css") || lower.endsWith(".map") || lower.endsWith(".svg") || lower.endsWith("bun.lock") || lower.endsWith("bun.lockb") || lower.endsWith("next-env.d.ts")) {
    return false;
  }
  return true;
}
async function ensureRepoAvailableOrReclone(repoId, repoUrl, githubToken) {
  try {
    const repoDir = resolveSafeRepoDir(repoId);
    const hasDir = await hasGitDirectory(repoDir);
    const meta = await readStoredRepoMeta(repoDir);
    if (hasDir || meta) {
      return { exists: true, recloned: false };
    }
  } catch (err) {
    console.warn(`[gitService] invalid repoId in ensureRepoAvailableOrReclone (${repoId}):`, err instanceof Error ? err.message : err);
    return {
      exists: false,
      recloned: false,
      error: `\u0634\u0646\u0627\u0633\u0647 \u0645\u062E\u0632\u0646 (${repoId}) \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.`
    };
  }
  if (!repoUrl) {
    return {
      exists: false,
      recloned: false,
      error: `\u0645\u062E\u0632\u0646 \xAB${repoId}\xBB \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9 \u0645\u0648\u0642\u062A \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F.`
    };
  }
  try {
    const res = await cloneOrPullRepo(repoUrl, githubToken);
    return { exists: true, recloned: true, summary: res.summary };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u06A9\u0644\u0648\u0646 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0645\u062C\u062F\u062F \u0645\u062E\u0632\u0646.";
    console.warn(`[gitService] auto re-clone failed for ${repoId}:`, msg);
    return { exists: false, recloned: false, error: msg };
  }
}
async function buildRepoContext(repoId, opts = {}) {
  if (!repoId) {
    return {
      text: "\u0647\u0646\u0648\u0632 \u0647\u06CC\u0686 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628\u06CC \u06A9\u0644\u0648\u0646 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
      referencedFiles: [],
      missing: false,
      totalFiles: 0,
      truncatedFiles: [],
      omittedFiles: []
    };
  }
  let repoDir;
  let storedMeta = null;
  let hasGitDir2 = false;
  try {
    repoDir = resolveSafeRepoDir(repoId);
    hasGitDir2 = await hasGitDirectory(repoDir);
    storedMeta = await readStoredRepoMeta(repoDir);
    if (!hasGitDir2 && !storedMeta) {
      return {
        text: `\u062E\u0637\u0627: \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 (repoId: ${repoId}) \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9 \u0645\u0648\u0642\u062A \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0627\u062D\u062A\u0645\u0627\u0644\u0627\u064B \u0633\u0631\u0648\u0631 \u0631\u06CC\u200C\u0627\u0633\u062A\u0627\u0631\u062A \u0634\u062F\u0647 \u06CC\u0627 \u0647\u0646\u0648\u0632 \u06A9\u0644\u0648\u0646 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A\u061B \u0644\u0627\u0632\u0645 \u0627\u0633\u062A \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u0634\u0648\u062F.`,
        referencedFiles: [],
        missing: true,
        needsReclone: true,
        totalFiles: 0,
        truncatedFiles: [],
        omittedFiles: [],
        repoIdentity: { repoId }
      };
    }
  } catch (err) {
    console.warn(`[gitService] buildRepoContext failed to resolve ${repoId}:`, err instanceof Error ? err.message : err);
    return {
      text: `\u062E\u0637\u0627: \u0634\u0646\u0627\u0633\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 (${repoId}) \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A \u06CC\u0627 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0645\u0648\u062C\u0648\u062F \u0646\u06CC\u0633\u062A.`,
      referencedFiles: [],
      missing: true,
      needsReclone: true,
      totalFiles: 0,
      truncatedFiles: [],
      omittedFiles: [],
      repoIdentity: { repoId }
    };
  }
  let autoSyncNote = "\u062E\u0648\u0627\u0646\u062F\u0647\u200C\u0634\u062F\u0647 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0627\u0632 \u0622\u062E\u0631\u06CC\u0646 \u06A9\u062F \u0648 \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u0645\u062D\u0644\u06CC \u067E\u0631\u0648\u0698\u0647 \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9 (\u0628\u062F\u0648\u0646 Pull \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0632 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628).";
  if (opts.autoSync === true) {
    const prevSync = lastAutoSyncAt.get(repoId) || 0;
    if (Date.now() - prevSync > AUTO_SYNC_INTERVAL_MS) {
      lastAutoSyncAt.set(repoId, Date.now());
      try {
        const dirtyRaw = hasGitDir2 ? await runReadOnlyGit(["status", "--porcelain", "-uall"], {
          cwd: repoDir,
          timeoutMs: 8e3
        }).catch((err) => {
          console.warn(`[gitService] git status check failed for ${repoId}:`, err instanceof Error ? err.message : err);
          return "";
        }) : "";
        const hasLocalEdits = dirtyRaw.split("\n").map((l) => l.trim()).some((l) => l && !l.endsWith(".masirsaz-meta.json"));
        if (hasLocalEdits) {
          autoSyncNote = "\u0628\u0647 \u062F\u0644\u06CC\u0644 \u0648\u062C\u0648\u062F \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u0648\u06CC\u0631\u0627\u06CC\u0634\u200C\u0634\u062F\u0647 \u0645\u062D\u0644\u06CC\u060C \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0645\u062A\u0648\u0642\u0641 \u0634\u062F \u062A\u0627 \u06A9\u062F\u0647\u0627\u06CC \u0634\u0645\u0627 \u062D\u0641\u0638 \u0634\u0648\u0646\u062F.";
        } else {
          await pullExistingRepo(repoId, opts.githubToken);
          autoSyncNote = "\u0622\u062E\u0631\u06CC\u0646 \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u0627\u0632 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0628\u0631\u0631\u0633\u06CC \u0648 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0634\u062F.";
        }
      } catch (err) {
        console.warn(`[gitService] autoSync skipped for ${repoId}:`, err instanceof Error ? err.message : err);
      }
    }
  }
  const deep = opts.deep !== false;
  const budget = getContextBudget(opts.provider, deep);
  const useGitHistory = hasGitDir2 && storedMeta?.mode !== "github_api";
  const headCommitHash = useGitHistory ? await runReadOnlyGit(["rev-parse", "--short", "HEAD"], { cwd: repoDir }).catch(
    () => void 0
  ) : storedMeta?.headSha ? storedMeta.headSha.slice(0, 7) : storedMeta?.commits?.[0]?.hash;
  const localModifiedFiles = useGitHistory ? await listWorkingTreeModifiedFiles(repoDir).catch(() => []) : [];
  const localEditSig = localModifiedFiles.map((f) => `${f.status}:${f.path}`).join("|");
  const cacheVersionKey = `${headCommitHash || "nohead"}::${storedMeta?.lastSyncedAt || ""}::${storedMeta?.lastEditedAt || ""}::${localEditSig}`;
  const cacheKey = buildContextCacheKey({
    mode: "full",
    repoId,
    provider: opts.provider,
    deep,
    queryText: opts.queryText,
    targetFiles: opts.targetFiles
  });
  if (!opts.bypassCache && opts.autoSync !== true) {
    const cached = getCachedRepoContext(cacheKey, cacheVersionKey);
    if (cached) {
      return cached;
    }
  }
  const tree = await getRepoTree(repoId, budget.treeFetchLimit);
  const files = tree.filter((t) => t.type === "file").map((t) => t.path);
  const commitsRaw = useGitHistory ? await runReadOnlyGit(["log", "-n", deep ? "25" : "15", "--pretty=format:%h (%cs) %s"], {
    cwd: repoDir
  }).catch(() => "") : (storedMeta?.commits || []).map((c) => `${c.hash} (${c.date}) ${c.message}`).join("\n");
  const recentChangedRaw = useGitHistory ? await runReadOnlyGit(
    ["log", "-n", deep ? "10" : "6", "--name-only", "--pretty=format:---COMMIT %h %s---"],
    { cwd: repoDir }
  ).catch(() => "") : (storedMeta?.latestCommitFiles || []).map((f) => f.path).join("\n");
  const branch = useGitHistory ? await runReadOnlyGit(["rev-parse", "--abbrev-ref", "HEAD"], { cwd: repoDir }).catch(
    () => "main"
  ) : storedMeta?.branch || "main";
  const candidateSet = /* @__PURE__ */ new Set();
  const referencedFiles = [];
  const tryAdd = (rel) => {
    if (candidateSet.size >= budget.maxFiles) return;
    if (files.includes(rel) && isUsefulSourceFile(rel)) {
      candidateSet.add(rel);
    }
  };
  for (const tf of opts.targetFiles || []) {
    const clean = tf.replace(/\\/g, "/").replace(/^\/+/, "").trim();
    if (clean) tryAdd(clean);
  }
  for (const lf of localModifiedFiles) {
    if (lf.status !== "deleted") tryAdd(lf.path);
  }
  const query = String(opts.queryText || "").toLowerCase();
  if (query) {
    for (const f of files) {
      if (candidateSet.size >= budget.maxFiles) break;
      const lowerF = f.toLowerCase();
      const base = path3.basename(lowerF);
      if (query.includes(lowerF) || base.length >= 5 && query.includes(base)) {
        tryAdd(f);
      }
    }
  }
  const priorityFiles = [
    "package.json",
    "README.md",
    "next.config.ts",
    "next.config.js",
    "next.config.mjs",
    "postcss.config.mjs",
    "postcss.config.js",
    "vite.config.ts",
    "tsconfig.json",
    ".env.example",
    "firestore.rules",
    "src/db/schema.ts",
    "prisma/schema.prisma",
    "src/types.ts",
    "src/app/layout.tsx",
    "src/app/page.tsx",
    "src/app/globals.css",
    "src/App.tsx",
    "server.ts"
  ];
  for (const pf of priorityFiles) {
    tryAdd(pf);
  }
  if (recentChangedRaw) {
    const changedLines = recentChangedRaw.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("---COMMIT "));
    for (const rel of changedLines) {
      tryAdd(rel);
    }
  }
  if (query) {
    const tokens = query.split(/[\s,،.:;()\[\]"'`/\\?!؟]+/).map((t) => t.trim()).filter((t) => t.length >= 3);
    for (const f of files) {
      if (candidateSet.size >= budget.maxFiles) break;
      if (!isUsefulSourceFile(f)) continue;
      const lowerF = f.toLowerCase();
      if (tokens.some((tok) => lowerF.includes(tok))) {
        candidateSet.add(f);
      }
    }
  }
  for (const f of files) {
    if (candidateSet.size >= budget.maxFiles) break;
    const lower = f.toLowerCase();
    if (isUsefulSourceFile(f) && (lower.includes("/api/") || lower.includes("/server/") || lower.includes("auth") || lower.includes("middleware") || lower.includes("schema") || lower.includes("security") || lower.includes("rules") || lower.includes("sitemap") || lower.includes("robots") || lower.includes("/lib/"))) {
      candidateSet.add(f);
    }
  }
  for (const f of files) {
    if (candidateSet.size >= budget.maxFiles) break;
    if (isUsefulSourceFile(f) && (f.startsWith("src/") || f.startsWith("app/") || f.startsWith("pages/") || f.startsWith("components/") || f.startsWith("lib/") || f.startsWith("server/") || !f.includes("/"))) {
      candidateSet.add(f);
    }
  }
  for (const f of files) {
    if (candidateSet.size >= budget.maxFiles) break;
    if (isUsefulSourceFile(f)) {
      candidateSet.add(f);
    }
  }
  const snippets = [];
  const truncatedFiles = [];
  const smartChunkedFiles = [];
  const omittedFiles = [];
  let totalChars = 0;
  for (const rel of candidateSet) {
    if (!isUsefulSourceFile(rel)) continue;
    const remainingBudget = budget.maxTotalChars - totalChars;
    if (remainingBudget < 1e3) {
      omittedFiles.push(rel);
      continue;
    }
    try {
      const f = await readRepoFile(repoId, rel, Math.min(5e5, budget.perFileLimit + 28e4));
      const allowed = Math.min(budget.perFileLimit, remainingBudget);
      const chunkResult = smartChunkCode(f.content, allowed, {
        queryText: opts.queryText,
        filePath: rel
      });
      const isCut = f.truncated || chunkResult.chunked;
      const label = chunkResult.chunked ? " [SMART-CHUNKED]" : f.truncated ? " [TRUNCATED]" : " [FULL]";
      const diskTruncatedNote = f.truncated ? `
/* [... File exceeded 500 KB read cap on disk (${Math.round(f.size / 1024)} KB total) ...] */` : "";
      if (isCut) {
        truncatedFiles.push(rel);
      }
      if (chunkResult.chunked) {
        smartChunkedFiles.push(rel);
      }
      snippets.push(
        `--- FILE: ${rel}${label} (${f.size.toLocaleString("en-US")} bytes) ---
${chunkResult.content}${diskTruncatedNote}`
      );
      referencedFiles.push(rel);
      totalChars += chunkResult.content.length;
    } catch (err) {
      console.warn(`[gitService] skipped unreadable file ${rel} in buildRepoContext:`, err instanceof Error ? err.message : err);
    }
  }
  const loadedSet = new Set(referencedFiles);
  for (const f of files) {
    if (isUsefulSourceFile(f) && !loadedSet.has(f) && !omittedFiles.includes(f)) {
      omittedFiles.push(f);
    }
  }
  const repoIdentity = {
    repoId,
    owner: storedMeta?.owner,
    repo: storedMeta?.repo,
    url: storedMeta?.url,
    branch
  };
  const identityLabel = storedMeta?.owner && storedMeta?.repo ? `${storedMeta.owner}/${storedMeta.repo}` : repoId;
  const text = [
    `=== ACTIVE REPOSITORY IDENTITY (STRICTLY ISOLATED) ===`,
    `Repository: ${identityLabel}`,
    storedMeta?.url ? `URL: ${storedMeta.url}` : "",
    `Repo ID: ${repoId}`,
    `Branch: ${branch}`,
    headCommitHash ? `HEAD Commit: ${headCommitHash}` : "",
    `Source: ${autoSyncNote}`,
    `Rule: ONLY analyze, critique, and reference files from THIS repository (${identityLabel}). NEVER mix facts or filenames from any other repository.`,
    `Coverage: ${files.length} files discovered${tree.length >= budget.treeFetchLimit ? " (tree capped)" : ""} | ${referencedFiles.length} readable source files loaded (${totalChars.toLocaleString("en-US")} chars, ~${estimateTokensFromChars(totalChars).toLocaleString("en-US")} code tokens)${omittedFiles.length > 0 ? ` | ${omittedFiles.length} readable files NOT loaded in body` : " | 100% of readable source files loaded"}`,
    smartChunkedFiles.length > 0 ? `Smart-chunked large files (${smartChunkedFiles.length}): ${smartChunkedFiles.slice(0, 20).join(", ")} (head + relevant middle + tail + symbol outline preserved)` : truncatedFiles.length > 0 ? `Truncated large files (${truncatedFiles.length}): ${truncatedFiles.slice(0, 20).join(", ")}` : "Truncation: NONE \u2014 every loaded file is 100% verbatim.",
    omittedFiles.length > 0 ? `Omitted readable files (tree-only): ${omittedFiles.slice(0, 25).join(", ")}` : "",
    localModifiedFiles.length > 0 ? `Latest local working-tree edits on disk (PRIORITIZE these over old commit history):
${localModifiedFiles.map((f) => `- [${f.status}] ${f.path}`).join("\n")}` : "",
    `Recent commits:
${commitsRaw || "N/A"}`,
    recentChangedRaw ? `Recently modified files in latest commits:
${recentChangedRaw.slice(0, 6e3)}` : "",
    `Full file tree:
${files.slice(0, budget.treeShowLimit).join("\n")}`,
    snippets.length > 0 ? `
Actual source files:
${snippets.join("\n\n")}` : ""
  ].filter(Boolean).join("\n\n");
  const result = {
    text,
    referencedFiles,
    headCommitHash,
    missing: false,
    totalFiles: files.length,
    truncatedFiles,
    smartChunkedFiles,
    omittedFiles,
    estimatedTokens: estimateTokens(text),
    cacheHit: false,
    repoIdentity
  };
  setCachedRepoContext(cacheKey, repoId, cacheVersionKey, result);
  return result;
}
function resolveLocalImports(sourceFilePath, sourceContent, allFilePaths, maxImports = 25) {
  const importRegex = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  const specifiers = /* @__PURE__ */ new Set();
  let match;
  while ((match = importRegex.exec(sourceContent)) !== null) {
    const spec = (match[1] || match[2] || "").trim();
    if (spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("@/") || spec.startsWith("~/")) {
      specifiers.add(spec);
    }
  }
  const dir = path3.posix.dirname(sourceFilePath.replace(/\\/g, "/"));
  const candidateExts = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".css", ".scss", ".json"];
  const indexExts = ["/index.ts", "/index.tsx", "/index.js", "/index.jsx"];
  const resolved = [];
  const seen = /* @__PURE__ */ new Set();
  for (const spec of specifiers) {
    if (resolved.length >= maxImports) break;
    const baseCandidates = [];
    if (spec.startsWith("@/") || spec.startsWith("~/")) {
      const stripped = spec.slice(2);
      baseCandidates.push(`src/${stripped}`, stripped);
    } else {
      baseCandidates.push(path3.posix.normalize(path3.posix.join(dir, spec)));
    }
    let found = null;
    for (const base of baseCandidates) {
      for (const ext of candidateExts) {
        const cand = base + ext;
        if (allFilePaths.has(cand)) {
          found = cand;
          break;
        }
      }
      if (found) break;
      for (const idx of indexExts) {
        const cand = base + idx;
        if (allFilePaths.has(cand)) {
          found = cand;
          break;
        }
      }
      if (found) break;
    }
    if (found && found !== sourceFilePath && !seen.has(found)) {
      seen.add(found);
      resolved.push(found);
    }
  }
  return resolved;
}
async function deleteClonedRepo(repoId) {
  const repoDir = resolveSafeRepoDir(repoId);
  return withRepoLock(path3.basename(repoDir), async () => {
    try {
      await fs2.access(repoDir);
    } catch (err) {
      if (!isEnoentError(err)) {
        console.warn(`[gitService] access check failed before deleting ${repoId}:`, err instanceof Error ? err.message : err);
      }
      return { deleted: false };
    }
    await fs2.rm(repoDir, { recursive: true, force: true });
    invalidateRepoContextCache(repoId);
    return { deleted: true };
  });
}
async function buildCompactRepoContext(repoId, opts = {}) {
  if (!repoId) {
    return {
      text: "\u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0645\u0633\u062A\u0642\u0644 \u0627\u0633\u062A \u0648 \u0647\u0646\u0648\u0632 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628\u06CC \u0645\u062A\u0635\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A (\u062D\u0627\u0644\u062A \u0633\u0627\u062E\u062A \u0627\u0632 \u0635\u0641\u0631).",
      referencedFiles: [],
      missing: false,
      totalFiles: 0,
      truncatedFiles: [],
      omittedFiles: []
    };
  }
  let repoDir;
  let storedMeta = null;
  let hasGitDir2 = false;
  try {
    repoDir = resolveSafeRepoDir(repoId);
    hasGitDir2 = await hasGitDirectory(repoDir);
    storedMeta = await readStoredRepoMeta(repoDir);
    if (!hasGitDir2 && !storedMeta) {
      return {
        text: `\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC ${repoId} \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9 \u0645\u0648\u0642\u062A \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F.`,
        referencedFiles: [],
        missing: true,
        needsReclone: true,
        totalFiles: 0,
        truncatedFiles: [],
        omittedFiles: [],
        repoIdentity: { repoId }
      };
    }
  } catch (err) {
    console.warn(`[gitService] buildCompactRepoContext failed to resolve ${repoId}:`, err instanceof Error ? err.message : err);
    return {
      text: `\u0634\u0646\u0627\u0633\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC ${repoId} \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.`,
      referencedFiles: [],
      missing: true,
      needsReclone: true,
      totalFiles: 0,
      truncatedFiles: [],
      omittedFiles: [],
      repoIdentity: { repoId }
    };
  }
  const maxSnippets = opts.maxSnippets ?? 10;
  const maxCharsPerSnippet = opts.maxCharsPerSnippet ?? 3200;
  const maxTotalChars = opts.maxTotalChars ?? 28e3;
  const headCommitHash = storedMeta?.headSha?.slice(0, 7) || storedMeta?.commits?.[0]?.hash;
  const localModifiedFiles = await listWorkingTreeModifiedFiles(repoDir).catch(() => []);
  const localEditSig = localModifiedFiles.map((f) => `${f.status}:${f.path}`).join("|");
  const cacheVersionKey = `${headCommitHash || "nohead"}::${storedMeta?.lastSyncedAt || ""}::${storedMeta?.lastEditedAt || ""}::${localEditSig}`;
  const cacheKey = buildContextCacheKey({
    mode: "compact",
    repoId,
    queryText: opts.queryText,
    maxSnippets,
    maxCharsPerSnippet,
    maxTotalChars
  });
  const cached = getCachedRepoContext(cacheKey, cacheVersionKey);
  if (cached) {
    return cached;
  }
  const tree = await getRepoTree(repoId, 1500);
  const files = tree.filter((t) => t.type === "file").map((t) => t.path);
  const commits = (storedMeta?.commits || []).slice(0, 6).map((c) => `${c.hash}: ${c.message}`).join(" | ");
  const queryTokens = String(opts.queryText || "").toLowerCase().split(/[\s,،.:;()\[\]"'`/\\?!؟]+/).filter((t) => t.length >= 3);
  const picked = [];
  const tryPick = (rel) => {
    if (picked.length >= maxSnippets || picked.includes(rel)) return;
    if (files.includes(rel) && isUsefulSourceFile(rel)) picked.push(rel);
  };
  for (const lf of localModifiedFiles) {
    if (lf.status !== "deleted") tryPick(lf.path);
  }
  for (const core of [
    "package.json",
    "README.md",
    "src/types.ts",
    "src/app/layout.tsx",
    "src/app/page.tsx",
    "src/App.tsx",
    "server.ts"
  ]) {
    tryPick(core);
  }
  if (queryTokens.length > 0) {
    for (const f of files) {
      if (picked.length >= maxSnippets) break;
      const lower = f.toLowerCase();
      if (queryTokens.some((tok) => lower.includes(tok))) {
        tryPick(f);
      }
    }
  }
  for (const cf of storedMeta?.latestCommitFiles || []) {
    if (picked.length >= maxSnippets) break;
    tryPick(cf.path);
  }
  const snippets = [];
  const referencedFiles = [];
  const smartChunkedFiles = [];
  let usedChars = 0;
  for (const rel of picked) {
    const remaining = maxTotalChars - usedChars;
    if (remaining < 400) break;
    try {
      const f = await readRepoFile(repoId, rel, Math.min(18e4, maxCharsPerSnippet * 12));
      const allowance = Math.min(maxCharsPerSnippet, remaining);
      const chunkResult = smartChunkCode(f.content, allowance, {
        queryText: opts.queryText,
        filePath: rel
      });
      if (chunkResult.chunked) {
        smartChunkedFiles.push(rel);
      }
      const tag = chunkResult.chunked ? " [SMART-CHUNKED]" : "";
      snippets.push(`--- ${rel}${tag} ---
${chunkResult.content}`);
      referencedFiles.push(rel);
      usedChars += chunkResult.content.length;
    } catch (err) {
      console.warn(`[gitService] skipped unreadable file ${rel} in buildCompactRepoContext:`, err instanceof Error ? err.message : err);
    }
  }
  const identityLabel = storedMeta?.owner && storedMeta?.repo ? `${storedMeta.owner}/${storedMeta.repo}` : repoId;
  const text = [
    `\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0641\u0639\u0627\u0644 (\u062E\u0648\u0627\u0646\u062F\u0647\u200C\u0634\u062F\u0647 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0627\u0632 \u0622\u062E\u0631\u06CC\u0646 \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u06A9\u062F \u0645\u062D\u0644\u06CC): ${identityLabel} (${files.length} \u0641\u0627\u06CC\u0644)`,
    localModifiedFiles.length > 0 ? `\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0648\u06CC\u0631\u0627\u06CC\u0634\u200C\u0634\u062F\u0647 \u0645\u062D\u0644\u06CC (\u0622\u062E\u0631\u06CC\u0646 \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9): ${localModifiedFiles.map((f) => `[${f.status}] ${f.path}`).join(", ")}` : "",
    commits ? `\u0622\u062E\u0631\u06CC\u0646 \u06A9\u0627\u0645\u06CC\u062A\u200C\u0647\u0627: ${commits}` : "",
    `\u062F\u0631\u062E\u062A \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 (\u0633\u0627\u062E\u062A\u0627\u0631 \u06A9\u0627\u0645\u0644):
${files.slice(0, 600).join("\n")}`,
    snippets.length > 0 ? `\u0646\u0645\u0648\u0646\u0647 \u06A9\u062F\u0647\u0627\u06CC \u06A9\u0644\u06CC\u062F\u06CC \u0648 \u0645\u0631\u062A\u0628\u0637:
${snippets.join("\n\n")}` : ""
  ].filter(Boolean).join("\n\n");
  const result = {
    text,
    referencedFiles,
    headCommitHash,
    missing: false,
    totalFiles: files.length,
    truncatedFiles: smartChunkedFiles,
    smartChunkedFiles,
    omittedFiles: [],
    estimatedTokens: estimateTokens(text),
    cacheHit: false,
    repoIdentity: {
      repoId,
      owner: storedMeta?.owner,
      repo: storedMeta?.repo,
      url: storedMeta?.url,
      branch: storedMeta?.branch
    }
  };
  setCachedRepoContext(cacheKey, repoId, cacheVersionKey, result);
  return result;
}
async function createLocalScratchWorkspace(params) {
  const rawName = String(params.name || "my-site").trim().slice(0, 80);
  const slug = rawName.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "site";
  const suffix = crypto.randomBytes(4).toString("hex");
  const id = `local_${slug}_${suffix}`.replace(/[^a-z0-9_-]/g, "_");
  await ensureWritableReposBaseDir();
  const repoDir = resolveSafeRepoDir(id);
  await fs2.mkdir(repoDir, { recursive: true });
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const meta = {
    id,
    url: "",
    owner: "local",
    repo: slug,
    branch: "local",
    mode: "local_scratch",
    isLocalScratch: true,
    lastSyncedAt: now,
    commits: [],
    latestCommitFiles: []
  };
  await fs2.writeFile(
    path3.join(repoDir, ".masirsaz-meta.json"),
    JSON.stringify(meta, null, 2),
    "utf-8"
  );
  return buildRepoSummary(id, "", "local", slug, now);
}

// src/lib/server/backendScanner.ts
var CODE_EXTENSIONS = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|go|php|rb|sql|prisma|graphql|gql)$/i;
function isNextApiRoute(filePath) {
  return /(^|\/)(src\/)?app\/api\/.+\/route\.(ts|tsx|js|jsx|mjs)$/.test(filePath) || /(^|\/)(src\/)?pages\/api\/.+\.(ts|tsx|js|jsx|mjs)$/.test(filePath);
}
function nextRoutePathFromFile(filePath) {
  const appMatch = filePath.match(/(?:^|\/)(?:src\/)?app(\/api\/.+)\/route\.(?:ts|tsx|js|jsx|mjs)$/);
  if (appMatch) {
    return appMatch[1].replace(/\/+/g, "/");
  }
  const pagesMatch = filePath.match(/(?:^|\/)(?:src\/)?pages(\/api\/.+)\.(?:ts|tsx|js|jsx|mjs)$/);
  if (pagesMatch) {
    return pagesMatch[1].replace(/\/index$/, "").replace(/\/+/g, "/") || "/api";
  }
  return "/api";
}
function isDatabaseFile(filePath) {
  return /(^|\/)(schema|db|database|drizzle|prisma|models?|migrations?|seeds?|supabase|firestore)\b/i.test(filePath) || /\.(prisma|sql)$/i.test(filePath);
}
function isAuthFile(filePath) {
  return /(^|\/)(auth|oauth|session|jwt|login|clerk|nextauth|passport)\b/i.test(filePath);
}
function isMiddlewareFile(filePath) {
  return /(^|\/)(middleware|proxy)\.(ts|tsx|js|jsx|mjs)$/i.test(filePath);
}
function isBackendServiceFile(filePath) {
  if (/\.(test|spec)\./i.test(filePath)) return false;
  if (/(^|\/)(src\/)?lib\/server\//.test(filePath)) return true;
  if (/(^|\/)(server|backend|api|controllers?|services?|routes?|repositories?|workers?|cron|jobs?)\//.test(filePath)) {
    return !isFrontendUiFile(filePath);
  }
  if (/(^|\/)(server|app\.server|index\.server|main\.py|app\.py|manage\.py|main\.go|artisan)\b/i.test(filePath)) {
    return true;
  }
  return false;
}
function isFrontendUiFile(filePath) {
  if (isNextApiRoute(filePath)) return false;
  if (/\.(test|spec)\./i.test(filePath)) return false;
  if (/(^|\/)(src\/)?lib\/server\//.test(filePath)) return false;
  if (/(^|\/)(src\/)?(components|views|screens|pages)\//.test(filePath)) {
    return /\.(tsx|jsx|vue|svelte|astro)$/i.test(filePath);
  }
  if (/(^|\/)(src\/)?app\/.+\/(page|layout)\.(tsx|jsx|ts|js)$/i.test(filePath)) {
    return true;
  }
  if (/(^|\/)(src\/)?lib\/(api|client|storage|hooks?)\.(ts|tsx|js|jsx)$/i.test(filePath)) {
    return true;
  }
  if (/(^|\/)(src\/)?hooks\/.+\.(ts|tsx|js|jsx)$/i.test(filePath)) {
    return true;
  }
  return false;
}
function extractNextRouteMethods(content) {
  const methods = /* @__PURE__ */ new Set();
  const regex = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\b/g;
  const constRegex = /export\s+const\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s*=/g;
  let m;
  while (m = regex.exec(content)) methods.add(m[1]);
  while (m = constRegex.exec(content)) methods.add(m[1]);
  if (methods.size === 0 && /export\s+default\s+/.test(content)) {
    methods.add("HANDLER");
  }
  return Array.from(methods);
}
function extractExpressRoutes(content) {
  const found = [];
  const regex = /\b(?:app|router|server)\.(get|post|put|patch|delete|all)\s*\(\s*['"`]([^'"`]+)['"`]/gi;
  let m;
  while (m = regex.exec(content)) {
    const method = m[1].toUpperCase();
    const routePath = m[2].trim();
    if (routePath.startsWith("/")) {
      found.push({ method, path: routePath });
    }
  }
  return found;
}
function extractCalledApiPaths(content) {
  const found = /* @__PURE__ */ new Set();
  const regex = /['"`](\/api\/[a-zA-Z0-9_\-/${}[\]:.]*?)['"`]/g;
  let m;
  while (m = regex.exec(content)) {
    const raw = m[1].split("?")[0].replace(/\/+$/, "");
    if (raw.length > 4) {
      found.add(raw);
    }
  }
  return Array.from(found);
}
function normalizeEndpointForMatch(ep) {
  return ep.replace(/\$\{[^}]+\}/g, "*").replace(/\[[^\]]+\]/g, "*").replace(/:[a-zA-Z0-9_]+/g, "*").replace(/\/+$/, "").toLowerCase();
}
function endpointMatches(called, declared) {
  const c = normalizeEndpointForMatch(called);
  const d = normalizeEndpointForMatch(declared);
  if (c === d) return true;
  const cParts = c.split("/").filter(Boolean);
  const dParts = d.split("/").filter(Boolean);
  if (cParts.length !== dParts.length) return false;
  return cParts.every((part, i) => part === "*" || dParts[i] === "*" || part === dParts[i]);
}
function detectExternalBackendUsage(content) {
  return /\b(supabase|firebase|firestore|getDocs|setDoc|addDoc|onSnapshot|prisma|drizzle|mongoose|convex|appwrite|trpc|useQuery|useMutation)\b/.test(
    content
  );
}
function detectLocalStorageUsage(content) {
  return /\b(localStorage|sessionStorage|indexedDB)\b/.test(content);
}
function detectStackFromPackageJson(pkgContent, allFiles) {
  const stack = /* @__PURE__ */ new Set();
  let deps = {};
  try {
    const parsed = JSON.parse(pkgContent);
    deps = { ...parsed.dependencies || {}, ...parsed.devDependencies || {} };
  } catch (err) {
    console.warn("[backendScanner] failed to parse package.json:", err instanceof Error ? err.message : err);
  }
  if (deps.next) stack.add("Next.js");
  if (deps.react && !deps.next) stack.add("React");
  if (deps.vite) stack.add("Vite");
  if (deps.express) stack.add("Express");
  if (deps.fastify) stack.add("Fastify");
  if (deps.hono) stack.add("Hono");
  if (deps.koa) stack.add("Koa");
  if (deps["@nestjs/core"]) stack.add("NestJS");
  if (deps.prisma || deps["@prisma/client"]) stack.add("Prisma ORM");
  if (deps["drizzle-orm"]) stack.add("Drizzle ORM");
  if (deps.mongoose || deps.mongodb) stack.add("MongoDB");
  if (deps.pg || deps.postgres) stack.add("PostgreSQL");
  if (deps.mysql2 || deps.mysql) stack.add("MySQL");
  if (deps["better-sqlite3"] || deps.sqlite3) stack.add("SQLite");
  if (deps["@supabase/supabase-js"]) stack.add("Supabase");
  if (deps.firebase || deps["firebase-admin"]) stack.add("Firebase");
  if (deps["@trpc/server"] || deps["@trpc/client"]) stack.add("tRPC");
  if (deps.graphql) stack.add("GraphQL");
  if (deps["next-auth"] || deps["@auth/core"]) stack.add("NextAuth / Auth.js");
  if (deps["@clerk/nextjs"]) stack.add("Clerk Auth");
  if (deps["socket.io"] || deps.ws) stack.add("WebSocket");
  if (deps.zod) stack.add("Zod");
  if (deps["@google/genai"] || deps.openai || deps["@anthropic-ai/sdk"]) stack.add("AI SDK");
  if (allFiles.some((f) => /\.py$/i.test(f))) stack.add("Python");
  if (allFiles.some((f) => /\.go$/i.test(f))) stack.add("Go");
  if (allFiles.some((f) => /\.php$/i.test(f))) stack.add("PHP");
  if (allFiles.some((f) => /\.prisma$/i.test(f))) stack.add("Prisma Schema");
  if (allFiles.some((f) => /\.sql$/i.test(f))) stack.add("SQL");
  return Array.from(stack);
}
function summarizeBackendFile(kind, filePath, methods) {
  if (kind === "api_route") {
    const route = nextRoutePathFromFile(filePath);
    return methods && methods.length > 0 ? `Endpoint ${methods.join(", ")} \u0631\u0648\u06CC \u0645\u0633\u06CC\u0631 ${route}` : `\u0645\u0633\u06CC\u0631 API \u062F\u0631 ${route}`;
  }
  if (kind === "database") return "\u062A\u0639\u0631\u06CC\u0641 \u0627\u0633\u06A9\u06CC\u0645\u0627\u060C \u0645\u062F\u0644 \u062F\u0627\u062F\u0647 \u06CC\u0627 \u0627\u062A\u0635\u0627\u0644 \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647";
  if (kind === "auth") return "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A\u060C \u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631 \u06CC\u0627 \u0645\u062F\u06CC\u0631\u06CC\u062A \u062F\u0633\u062A\u0631\u0633\u06CC";
  if (kind === "middleware") return "\u0645\u06CC\u0627\u0646\u200C\u0627\u0641\u0632\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u060C \u0645\u0633\u06CC\u0631\u0647\u0627 \u06CC\u0627 \u062F\u0633\u062A\u0631\u0633\u06CC\u200C\u0647\u0627";
  if (kind === "service") return "\u0645\u0646\u0637\u0642 \u0633\u0645\u062A \u0633\u0631\u0648\u0631\u060C \u0633\u0631\u0648\u06CC\u0633 \u06CC\u0627 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0627\u0628\u0632\u0627\u0631\u0647\u0627\u06CC \u062E\u0627\u0631\u062C\u06CC";
  if (kind === "storage") return "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0641\u0627\u06CC\u0644\u060C \u0622\u067E\u0644\u0648\u062F \u06CC\u0627 \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u062F\u0627\u062F\u0647";
  return "\u0641\u0627\u06CC\u0644 \u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC \u06CC\u0627 \u0627\u062A\u0635\u0627\u0644 \u0633\u0645\u062A \u0633\u0631\u0648\u0631";
}
async function scanRepoBackendConnections(repoId) {
  const tree = await getRepoTree(repoId, 5e3);
  const allFiles = tree.filter((entry) => entry.type === "file").map((entry) => entry.path);
  const allPaths = new Set(allFiles);
  let pkgContent = "";
  if (allPaths.has("package.json")) {
    try {
      pkgContent = (await readRepoFile(repoId, "package.json", 3e4)).content;
    } catch (err) {
      console.warn(`[backendScanner] failed to read package.json for ${repoId}:`, err instanceof Error ? err.message : err);
    }
  }
  const stack = detectStackFromPackageJson(pkgContent, allFiles);
  const endpoints = [];
  const backendParts = [];
  const backendPartMap = /* @__PURE__ */ new Map();
  const frontendRaw = [];
  const codeFiles = allFiles.filter((f) => CODE_EXTENSIONS.test(f));
  const candidateBackendFiles = codeFiles.filter(
    (f) => isNextApiRoute(f) || isDatabaseFile(f) || isAuthFile(f) || isMiddlewareFile(f) || isBackendServiceFile(f)
  );
  for (const filePath of candidateBackendFiles.slice(0, 120)) {
    let content = "";
    try {
      content = (await readRepoFile(repoId, filePath, 4e4)).content;
    } catch (err) {
      console.warn(`[backendScanner] skipped backend file ${filePath}:`, err instanceof Error ? err.message : err);
      continue;
    }
    let kind = "service";
    let methods;
    if (isNextApiRoute(filePath)) {
      kind = "api_route";
      methods = extractNextRouteMethods(content);
      const routePath = nextRoutePathFromFile(filePath);
      for (const method of methods) {
        endpoints.push({ method, path: routePath, filePath, calledBy: [] });
      }
    } else if (isDatabaseFile(filePath)) {
      kind = "database";
    } else if (isAuthFile(filePath)) {
      kind = "auth";
    } else if (isMiddlewareFile(filePath)) {
      kind = "middleware";
    } else {
      const expressRoutes = extractExpressRoutes(content);
      if (expressRoutes.length > 0) {
        kind = "api_route";
        methods = Array.from(new Set(expressRoutes.map((r) => r.method)));
        for (const r of expressRoutes) {
          endpoints.push({ method: r.method, path: r.path, filePath, calledBy: [] });
        }
      }
    }
    const label = filePath.split("/").pop() || filePath;
    const part = {
      id: `bp_${backendParts.length + 1}`,
      kind,
      label,
      filePath,
      summary: summarizeBackendFile(kind, filePath, methods),
      methods,
      connectedFrontends: []
    };
    backendParts.push(part);
    backendPartMap.set(filePath, part);
  }
  const candidateFrontendFiles = codeFiles.filter((f) => isFrontendUiFile(f)).slice(0, 140);
  const apiHelperCalls = /* @__PURE__ */ new Map();
  const frontendContents = /* @__PURE__ */ new Map();
  for (const filePath of candidateFrontendFiles) {
    try {
      const content = (await readRepoFile(repoId, filePath, 4e4)).content;
      frontendContents.set(filePath, content);
      const called = extractCalledApiPaths(content);
      if (/(^|\/)(src\/)?lib\/(api|client)\.(ts|tsx|js|jsx)$/.test(filePath) && called.length > 0) {
        apiHelperCalls.set(filePath, called);
      }
    } catch (err) {
      console.warn(`[backendScanner] skipped frontend file ${filePath}:`, err instanceof Error ? err.message : err);
    }
  }
  const helperFnToEndpoint = /* @__PURE__ */ new Map();
  for (const [helperPath, content] of frontendContents.entries()) {
    if (!apiHelperCalls.has(helperPath)) continue;
    const fnRegex = /export\s+(?:async\s+)?function\s+([a-zA-Z0-9_]+)\s*\([^)]*\)[\s\S]{0,600}?(['"`]\/api\/[^'"`?]+)/g;
    let m;
    while (m = fnRegex.exec(content)) {
      const fnName = m[1];
      const ep = m[2].replace(/^['"`]/, "").replace(/\/+$/, "");
      const existing = helperFnToEndpoint.get(fnName) || [];
      if (!existing.includes(ep)) existing.push(ep);
      helperFnToEndpoint.set(fnName, existing);
    }
  }
  for (const [filePath, content] of frontendContents.entries()) {
    const calledSet = new Set(extractCalledApiPaths(content));
    for (const [fnName, eps] of helperFnToEndpoint.entries()) {
      if (new RegExp(`\\b${fnName}\\s*\\(`).test(content)) {
        eps.forEach((ep) => calledSet.add(ep));
      }
    }
    const calledEndpoints = Array.from(calledSet);
    const usesLocalStorage = detectLocalStorageUsage(content);
    const usesExternalBackend = detectExternalBackendUsage(content);
    frontendRaw.push({
      filePath,
      calledEndpoints,
      usesLocalStorage,
      usesExternalBackend
    });
    for (const calledEp of calledEndpoints) {
      for (const ep of endpoints) {
        if (endpointMatches(calledEp, ep.path)) {
          if (!ep.calledBy.includes(filePath)) {
            ep.calledBy.push(filePath);
          }
          const bp = backendPartMap.get(ep.filePath);
          if (bp && !bp.connectedFrontends.includes(filePath)) {
            bp.connectedFrontends.push(filePath);
          }
        }
      }
    }
  }
  const frontendFiles = frontendRaw.map((f) => {
    const hasServerCall = f.calledEndpoints.length > 0 || f.usesExternalBackend;
    let status = "disconnected";
    if (hasServerCall && !f.usesLocalStorage) {
      status = "connected";
    } else if (hasServerCall && f.usesLocalStorage) {
      status = "partial";
    }
    return { ...f, status };
  });
  const hasDatabase = backendParts.some((p) => p.kind === "database");
  const hasAuth = backendParts.some((p) => p.kind === "auth");
  const hasApiRoutes = endpoints.length > 0;
  return {
    stack,
    hasDatabase,
    hasAuth,
    hasApiRoutes,
    endpoints: endpoints.slice(0, 120),
    backendParts: backendParts.slice(0, 120),
    frontendFiles: frontendFiles.slice(0, 120),
    stats: {
      endpointCount: endpoints.length,
      backendFileCount: backendParts.length,
      connectedFrontendCount: frontendFiles.filter((f) => f.status === "connected").length,
      partialFrontendCount: frontendFiles.filter((f) => f.status === "partial").length,
      disconnectedFrontendCount: frontendFiles.filter((f) => f.status === "disconnected").length
    },
    scannedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function formatBackendScanForAI(scan) {
  const lines = [];
  lines.push(`\u067E\u0634\u062A\u0647 \u0641\u0646\u06CC \u0634\u0646\u0627\u0633\u0627\u06CC\u06CC\u200C\u0634\u062F\u0647: ${scan.stack.length > 0 ? scan.stack.join(", ") : "\u0646\u0627\u0645\u0634\u062E\u0635"}`);
  lines.push(
    `\u0622\u0645\u0627\u0631 \u0648\u0627\u0642\u0639\u06CC \u0627\u0633\u06A9\u0646 \u06A9\u062F: ${scan.stats.backendFileCount} \u0641\u0627\u06CC\u0644 \u0628\u06A9\u200C\u0627\u0646\u062F | ${scan.stats.endpointCount} \u0627\u0646\u062F\u067E\u0648\u06CC\u0646\u062A API | \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633: ${scan.hasDatabase ? "\u062F\u0627\u0631\u062F" : "\u0646\u062F\u0627\u0631\u062F"} | \u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A: ${scan.hasAuth ? "\u062F\u0627\u0631\u062F" : "\u0646\u062F\u0627\u0631\u062F"}`
  );
  lines.push(
    `\u0648\u0636\u0639\u06CC\u062A \u0627\u062A\u0635\u0627\u0644 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0641\u0631\u0627\u0646\u062A\u200C\u0627\u0646\u062F: ${scan.stats.connectedFrontendCount} \u0645\u062A\u0635\u0644 | ${scan.stats.partialFrontendCount} \u0646\u0627\u0642\u0635/\u062A\u0631\u06A9\u06CC\u0628\u06CC \u0628\u0627 localStorage | ${scan.stats.disconnectedFrontendCount} \u0628\u062F\u0648\u0646 \u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0628\u06A9\u200C\u0627\u0646\u062F`
  );
  if (scan.endpoints.length > 0) {
    lines.push("\n--- \u0627\u0646\u062F\u067E\u0648\u06CC\u0646\u062A\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u0628\u06A9\u200C\u0627\u0646\u062F ---");
    for (const ep of scan.endpoints.slice(0, 60)) {
      const callers = ep.calledBy.length > 0 ? ` \u2190 \u0635\u062F\u0627 \u0632\u062F\u0647 \u0634\u062F\u0647 \u062A\u0648\u0633\u0637: ${ep.calledBy.slice(0, 5).join(", ")}` : " \u2190 \u0647\u0646\u0648\u0632 \u062A\u0648\u0633\u0637 \u0641\u0631\u0627\u0646\u062A\u200C\u0627\u0646\u062F \u0635\u062F\u0627 \u0632\u062F\u0647 \u0646\u0634\u062F\u0647";
      lines.push(`- ${ep.method} ${ep.path} (${ep.filePath})${callers}`);
    }
  }
  const nonRouteParts = scan.backendParts.filter((p) => p.kind !== "api_route");
  if (nonRouteParts.length > 0) {
    lines.push("\n--- \u0633\u0627\u06CC\u0631 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0628\u06A9\u200C\u0627\u0646\u062F (\u062F\u06CC\u062A\u0627\u0628\u06CC\u0633/\u0633\u0631\u0648\u06CC\u0633/\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A/\u0645\u06CC\u0627\u0646\u200C\u0627\u0641\u0632\u0627\u0631) ---");
    for (const p of nonRouteParts.slice(0, 50)) {
      lines.push(`- [${p.kind}] ${p.filePath} \u2014 ${p.summary}`);
    }
  }
  if (scan.frontendFiles.length > 0) {
    lines.push("\n--- \u0648\u0636\u0639\u06CC\u062A \u0627\u062A\u0635\u0627\u0644 \u0635\u0641\u062D\u0627\u062A \u0648 \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A\u200C\u0647\u0627\u06CC \u0641\u0631\u0627\u0646\u062A\u200C\u0627\u0646\u062F ---");
    for (const ff of scan.frontendFiles.slice(0, 60)) {
      const tags = [];
      if (ff.calledEndpoints.length > 0) tags.push(`API: ${ff.calledEndpoints.slice(0, 5).join(", ")}`);
      if (ff.usesExternalBackend) tags.push("SDK \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633/\u0628\u06A9\u200C\u0627\u0646\u062F \u062E\u0627\u0631\u062C\u06CC");
      if (ff.usesLocalStorage) tags.push("localStorage/\u0630\u062E\u06CC\u0631\u0647 \u0645\u062D\u0644\u06CC");
      lines.push(`- [${ff.status}] ${ff.filePath}${tags.length > 0 ? ` (${tags.join(" | ")})` : " (\u0628\u062F\u0648\u0646 \u0627\u062A\u0635\u0627\u0644 \u0633\u0631\u0648\u0631\u06CC)"}`);
    }
  }
  return lines.join("\n");
}

// src/lib/server/aiService.ts
import crypto2 from "node:crypto";
import { GoogleGenAI } from "@google/genai";

// src/lib/aiKeyConfig.ts
var KNOWN_GATEWAY_RULES = [
  {
    id: "tokenharbor",
    label: "Token Harbor",
    hosts: ["tokenharbor.ai", "www.tokenharbor.ai", "api.tokenharbor.ai"],
    baseUrl: "https://tokenharbor.ai/v1",
    keyPrefixes: ["thk_"]
  },
  {
    id: "numes",
    label: "Numes AI",
    hosts: ["numes.ai", "www.numes.ai", "api.numes.ai"],
    baseUrl: "https://api.numes.ai/api/v1"
  },
  {
    id: "coarena",
    label: "Coarena",
    hosts: ["coarena.ai", "www.coarena.ai", "api.coarena.ai"],
    baseUrl: "https://coarena.ai/api/v1"
  },
  {
    id: "dahl",
    label: "Dahl Inference",
    hosts: ["inference.dahl.global", "dahl.global", "www.dahl.global"],
    baseUrl: "https://inference.dahl.global/v1"
  },
  {
    id: "xingchi",
    label: "Xingchi API",
    hosts: ["xingchiapi.com", "www.xingchiapi.com", "api.xingchiapi.com"],
    baseUrl: "https://api.xingchiapi.com/v1"
  },
  {
    id: "opencode",
    label: "OpenCode Zen",
    hosts: ["opencode.ai", "www.opencode.ai"],
    baseUrl: "https://opencode.ai/zen/v1"
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    hosts: ["openrouter.ai", "www.openrouter.ai"],
    baseUrl: "https://openrouter.ai/api/v1",
    keyPrefixes: ["sk-or-"],
    defaultModel: "openrouter/free"
  },
  {
    id: "groq",
    label: "Groq",
    hosts: ["api.groq.com", "console.groq.com"],
    baseUrl: "https://api.groq.com/openai/v1",
    keyPrefixes: ["gsk_"],
    defaultModel: "openai/gpt-oss-120b"
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    hosts: ["api.deepseek.com", "platform.deepseek.com"],
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-flash"
  },
  {
    id: "vercel",
    label: "Vercel AI Gateway",
    hosts: ["ai-gateway.vercel.sh"],
    baseUrl: "https://ai-gateway.vercel.sh/v1",
    keyPrefixes: ["vck_"],
    defaultModel: "openai/gpt-oss-120b"
  },
  {
    id: "cerebras",
    label: "Cerebras",
    hosts: ["api.cerebras.ai", "cloud.cerebras.ai"],
    baseUrl: "https://api.cerebras.ai/v1",
    keyPrefixes: ["csk-"],
    defaultModel: "gpt-oss-120b"
  },
  {
    id: "sambanova",
    label: "SambaNova",
    hosts: ["api.sambanova.ai", "cloud.sambanova.ai"],
    baseUrl: "https://api.sambanova.ai/v1",
    defaultModel: "gpt-oss-120b"
  },
  {
    id: "freemodel",
    label: "FreeModel",
    hosts: ["freemodel.in", "www.freemodel.in"],
    baseUrl: "https://freemodel.in/v1",
    defaultModel: "gpt-6-luna"
  },
  {
    id: "xai",
    label: "xAI (Grok)",
    hosts: ["api.x.ai"],
    baseUrl: "https://api.x.ai/v1",
    keyPrefixes: ["xai-"]
  },
  {
    id: "fireworks",
    label: "Fireworks AI",
    hosts: ["api.fireworks.ai"],
    baseUrl: "https://api.fireworks.ai/inference/v1",
    keyPrefixes: ["fw_"]
  },
  {
    id: "nvidia",
    label: "NVIDIA NIM",
    hosts: ["integrate.api.nvidia.com"],
    baseUrl: "https://integrate.api.nvidia.com/v1",
    keyPrefixes: ["nvapi-"]
  },
  {
    id: "together",
    label: "Together AI",
    hosts: ["api.together.xyz"],
    baseUrl: "https://api.together.xyz/v1"
  },
  {
    id: "mistral",
    label: "Mistral",
    hosts: ["api.mistral.ai"],
    baseUrl: "https://api.mistral.ai/v1"
  },
  {
    id: "siliconflow",
    label: "SiliconFlow",
    hosts: ["api.siliconflow.cn", "api.siliconflow.com"],
    baseUrl: "https://api.siliconflow.com/v1",
    rewriteHost: false
  }
];
var NON_API_SEGMENTS_RE = /^(docs?|documentation|dashboard|settings?|api-keys?|keys?|tokens?|console|login|signin|sign-in|signup|sign-up|register|pricing|models|overview|account|profile|billing|usage|playground|chat|apis?|home|welcome|app|en|fa|zh|ja|ko|reference|guides?|quickstart|start|intro)$/i;
function findKnownGatewayByHost(hostname) {
  const h = String(hostname || "").trim().toLowerCase();
  if (!h) return void 0;
  return KNOWN_GATEWAY_RULES.find((rule) => rule.hosts.includes(h));
}
function isUnsupportedWorkspaceHost(hostname) {
  const h = String(hostname || "").trim().toLowerCase();
  if (h === "quick.aws.com" || h.endsWith(".quick.aws.com")) {
    return "\u0622\u062F\u0631\u0633 quick.aws.com \u06CC\u06A9 \u0645\u062D\u06CC\u0637 \u0648\u0628 \u06A9\u0627\u0631\u06CC AWS Quick \u0627\u0633\u062A \u0648 API \u0645\u0633\u062A\u0642\u06CC\u0645 \u0633\u0627\u0632\u06AF\u0627\u0631 \u0628\u0627 OpenAI \u0646\u062F\u0627\u0631\u062F. \u0628\u0631\u0627\u06CC \u0627\u062A\u0635\u0627\u0644 \u0645\u062F\u0644\u200C\u0647\u0627\u06CC AWS \u0627\u0632 \u0622\u062F\u0631\u0633 \u0645\u0646\u0637\u0642\u0647\u200C\u0627\u06CC Amazon Bedrock \u06CC\u0627 SageMaker \u0645\u0627\u0646\u0646\u062F https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1 \u0647\u0645\u0631\u0627\u0647 \u0628\u0627 \u062A\u0648\u06A9\u0646 Bearer \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F.";
  }
  return null;
}
function stripNonApiPathSegments(rawPathname) {
  const cleaned = String(rawPathname || "").replace(/\/+$/, "");
  if (!cleaned || cleaned === "/") return "";
  if (/(\/v\d|\/openai|\/zen|\/chat\/completions)/i.test(cleaned)) {
    return cleaned;
  }
  const parts = cleaned.split("/").filter(Boolean);
  while (parts.length > 0 && NON_API_SEGMENTS_RE.test(parts[parts.length - 1])) {
    parts.pop();
  }
  return parts.length > 0 ? `/${parts.join("/")}` : "";
}
function resolveKnownGatewayUrl(parsed) {
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.replace(/\/+$/, "");
  if (pathname.endsWith("/chat/completions")) {
    parsed.pathname = pathname;
    return parsed.toString().replace(/\/+$/, "");
  }
  const rule = findKnownGatewayByHost(host);
  if (rule) {
    if (/(^|\/)(v\d|openai\/v\d|zen\/v\d|inference\/v\d)/i.test(pathname)) {
      parsed.pathname = pathname;
      return parsed.toString().replace(/\/+$/, "");
    }
    const target = new URL(rule.baseUrl);
    if (rule.rewriteHost === false) {
      target.hostname = host;
    }
    return target.toString().replace(/\/+$/, "");
  }
  if (host === "api.openai.com" && (!pathname || pathname === "/" || stripNonApiPathSegments(pathname) === "")) {
    parsed.pathname = "/v1";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/+$/, "");
  }
  const stripped = stripNonApiPathSegments(pathname);
  parsed.pathname = stripped;
  if (stripped !== pathname) {
    parsed.search = "";
    parsed.hash = "";
  }
  return parsed.toString().replace(/\/+$/, "");
}
function normalizeParallelKeyCount(raw, fallback = 1) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.min(5, Math.round(num)));
}
var ZERO_WIDTH_RE2 = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
function sanitizeApiKey(raw) {
  let cleaned = String(raw || "").replace(ZERO_WIDTH_RE2, "").replace(/\r?\n/g, "").trim();
  if (cleaned.startsWith('"') && cleaned.endsWith('"') || cleaned.startsWith("'") && cleaned.endsWith("'") || cleaned.startsWith("`") && cleaned.endsWith("`")) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  cleaned = cleaned.replace(/^authorization\s*:\s*/i, "").trim();
  cleaned = cleaned.replace(/^bearer\s+/i, "").trim();
  const envMatch = /^[A-Z][A-Z0-9_]{2,40}\s*=\s*(.+)$/.exec(cleaned);
  if (envMatch && envMatch[1]?.trim()) {
    cleaned = envMatch[1].trim();
    if (cleaned.startsWith('"') && cleaned.endsWith('"') || cleaned.startsWith("'") && cleaned.endsWith("'")) {
      cleaned = cleaned.slice(1, -1).trim();
    }
  }
  return cleaned;
}
function isKeyEnabledForProfile(entry, profile) {
  if (profile === "image") return entry.useForImage === true;
  if (profile === "coding") return entry.useForCoding !== false;
  if (profile === "review") {
    return entry.useForReview !== void 0 ? entry.useForReview : entry.useForCoding !== false;
  }
  if (profile === "roadmap") {
    return entry.useForRoadmap !== void 0 ? entry.useForRoadmap : entry.useForCoding !== false;
  }
  if (profile === "chat") {
    return entry.useForChat !== void 0 ? entry.useForChat : entry.useForSimple !== false;
  }
  return entry.useForSimple !== false;
}
function isKeyImageOnly(entry) {
  if (entry.useForImage !== true) return false;
  return !isKeyEnabledForProfile(entry, "coding") && !isKeyEnabledForProfile(entry, "review") && !isKeyEnabledForProfile(entry, "chat") && !isKeyEnabledForProfile(entry, "roadmap");
}

// src/lib/server/browserProbe.ts
import dns from "node:dns/promises";
import net from "node:net";
var MAX_REDIRECTS = 4;
var MAX_HTML_BYTES = 15e5;
var FETCH_TIMEOUT_MS = 1e4;
var ASSET_TIMEOUT_MS = 5e3;
var MAX_ASSET_CHECKS = 6;
function isPrivateOrBlockedIp(ip) {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;
  const mappedMatch = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(normalized);
  if (mappedMatch) {
    return isPrivateOrBlockedIp(mappedMatch[1]);
  }
  const family = net.isIP(normalized);
  if (family === 4) {
    const parts = normalized.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (family === 6) {
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
    if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) {
      return true;
    }
    if (normalized.startsWith("ff")) return true;
    return false;
  }
  return true;
}
async function validateSafePublicUrl(rawUrl) {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("\u0644\u0637\u0641\u0627\u064B \u0622\u062F\u0631\u0633 \u0648\u0628\u200C\u0633\u0627\u06CC\u062A \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error("\u0622\u062F\u0631\u0633 \u0648\u0628\u200C\u0633\u0627\u06CC\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A. \u0645\u062B\u0627\u0644: https://example.com");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("\u0641\u0642\u0637 \u0622\u062F\u0631\u0633\u200C\u0647\u0627\u06CC http \u0648 https \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.");
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error(
      "\u062A\u0633\u062A \u0632\u0646\u062F\u0647 \u0633\u0631\u0648\u0631 \u0641\u0642\u0637 \u0631\u0648\u06CC \u0622\u062F\u0631\u0633\u200C\u0647\u0627\u06CC \u0639\u0645\u0648\u0645\u06CC \u0627\u06CC\u0646\u062A\u0631\u0646\u062A \u0645\u062C\u0627\u0632 \u0627\u0633\u062A (localhost \u06CC\u0627 \u0622\u062F\u0631\u0633\u200C\u0647\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC \u0645\u0633\u062F\u0648\u062F \u0647\u0633\u062A\u0646\u062F)."
    );
  }
  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error("\u0622\u062F\u0631\u0633 IP \u062E\u0635\u0648\u0635\u06CC \u06CC\u0627 \u0644\u0648\u06A9\u0627\u0644 \u0642\u0627\u0628\u0644 \u062A\u0633\u062A \u0627\u0632 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0646\u06CC\u0633\u062A.");
    }
    return parsed;
  }
  let addresses;
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error(`\u062F\u0627\u0645\u0646\u0647 \xAB${host}\xBB \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F. \u0622\u062F\u0631\u0633 \u0633\u0627\u06CC\u062A \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.`);
  }
  if (!addresses.length || addresses.some((a) => isPrivateOrBlockedIp(a.address))) {
    throw new Error("\u0622\u062F\u0631\u0633 \u0645\u0642\u0635\u062F \u0628\u0647 \u0634\u0628\u06A9\u0647 \u062F\u0627\u062E\u0644\u06CC \u06CC\u0627 \u0645\u062D\u062F\u0648\u062F\u0634\u062F\u0647 \u0627\u0634\u0627\u0631\u0647 \u0645\u06CC\u200C\u06A9\u0646\u062F \u0648 \u0642\u0627\u0628\u0644 \u0628\u0631\u0631\u0633\u06CC \u0646\u06CC\u0633\u062A.");
  }
  return parsed;
}
async function readTextLimited(res, maxBytes) {
  const reader = res.body?.getReader();
  if (!reader) {
    const fallback = await res.text();
    return fallback.slice(0, maxBytes);
  }
  const decoder = new TextDecoder("utf-8");
  let total = 0;
  let out = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        const remaining = Math.max(0, value.byteLength - (total - maxBytes));
        out += decoder.decode(value.subarray(0, remaining), { stream: false });
        await reader.cancel().catch((err) => {
          console.warn("[browserProbe] reader.cancel failed:", err);
        });
        break;
      }
      out += decoder.decode(value, { stream: true });
    }
    out += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  return out;
}
function getAttr(tag, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = re.exec(tag);
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? "").trim();
}
function stripTags(html) {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
function checkIframeAllowed(xfo, csp, targetOrigin) {
  const xfoLower = xfo.trim().toLowerCase();
  if (xfoLower.includes("deny") || xfoLower.includes("sameorigin")) {
    return false;
  }
  const faMatch = /frame-ancestors\s+([^;]+)/i.exec(csp);
  if (faMatch) {
    const directive = faMatch[1].trim().toLowerCase();
    if (directive.includes("'none'")) return false;
    const tokens = directive.split(/\s+/);
    if (!tokens.includes("*") && !tokens.includes("https:") && !tokens.includes(targetOrigin)) {
      return false;
    }
  }
  return true;
}
async function fetchWithValidatedRedirects(initialUrl) {
  let current = initialUrl;
  const redirectChain = [];
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(current.toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "MasirSazLiveQA/1.0 (+browser-health-check)",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "fa,en;q=0.8"
        }
      });
    } finally {
      clearTimeout(timer);
    }
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      if (hop === MAX_REDIRECTS) {
        throw new Error("\u062A\u0639\u062F\u0627\u062F \u0631\u06CC\u062F\u0627\u06CC\u0631\u06A9\u062A\u200C\u0647\u0627\u06CC \u0633\u0627\u06CC\u062A \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A.");
      }
      const nextRaw = new URL(location, current).toString();
      const nextUrl = await validateSafePublicUrl(nextRaw);
      redirectChain.push(`${res.status} \u2192 ${nextUrl.toString()}`);
      current = nextUrl;
      continue;
    }
    return { res, finalUrl: current, redirectChain };
  }
  throw new Error("\u062E\u0637\u0627 \u062F\u0631 \u062F\u0646\u0628\u0627\u0644 \u06A9\u0631\u062F\u0646 \u0645\u0633\u06CC\u0631 \u0631\u06CC\u062F\u0627\u06CC\u0631\u06A9\u062A \u0633\u0627\u06CC\u062A.");
}
async function checkLinkedAsset(urlStr, kind) {
  const start = Date.now();
  try {
    const safeUrl = await validateSafePublicUrl(urlStr);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ASSET_TIMEOUT_MS);
    try {
      let res = await fetch(safeUrl.toString(), {
        method: "HEAD",
        redirect: "manual",
        signal: controller.signal,
        headers: { "User-Agent": "MasirSazLiveQA/1.0" }
      });
      if (res.status === 405 || res.status === 403) {
        res = await fetch(safeUrl.toString(), {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: { "User-Agent": "MasirSazLiveQA/1.0" }
        });
      }
      return {
        url: safeUrl.pathname + safeUrl.search,
        kind,
        status: res.status,
        ok: res.status >= 200 && res.status < 400,
        latencyMs: Date.now() - start
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return {
      url: urlStr,
      kind,
      status: 0,
      ok: false,
      latencyMs: Date.now() - start
    };
  }
}
async function probeLiveUrl(rawUrl) {
  const initialUrl = await validateSafePublicUrl(rawUrl);
  const start = Date.now();
  const { res, finalUrl, redirectChain } = await fetchWithValidatedRedirects(initialUrl);
  const latencyMs = Date.now() - start;
  const contentType = res.headers.get("content-type") || "";
  const html = await readTextLimited(res, MAX_HTML_BYTES);
  const h = res.headers;
  const xFrameOptions = h.get("x-frame-options") || "";
  const csp = h.get("content-security-policy") || "";
  const canEmbedInIframe = checkIframeAllowed(xFrameOptions, csp, finalUrl.origin);
  const cleanHtml = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  const htmlTag = /<html\b[^>]*>/i.exec(html)?.[0] || "";
  const lang = getAttr(htmlTag, "lang");
  const dir = getAttr(htmlTag, "dir");
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? stripTags(titleMatch[1]).slice(0, 200) : "";
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  let description = "";
  let viewport = "";
  let hasOpenGraph = false;
  for (const tag of metaTags) {
    const name = getAttr(tag, "name").toLowerCase();
    const prop = getAttr(tag, "property").toLowerCase();
    const content = getAttr(tag, "content");
    if (name === "description" && content) description = content.slice(0, 300);
    if (name === "viewport" && content) viewport = content.slice(0, 200);
    if ((prop === "og:title" || prop === "og:description" || prop === "og:image") && content) {
      hasOpenGraph = true;
    }
  }
  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  let hasCanonical = false;
  let hasManifest = false;
  const assetCandidates = [];
  for (const tag of linkTags) {
    const rel = getAttr(tag, "rel").toLowerCase();
    const href = getAttr(tag, "href");
    if (!href || href.startsWith("data:")) continue;
    if (rel.includes("canonical")) hasCanonical = true;
    try {
      const resolved = new URL(href, finalUrl).toString();
      if (rel.includes("manifest")) {
        hasManifest = true;
        assetCandidates.push({ url: resolved, kind: "manifest" });
      } else if (rel.includes("stylesheet")) {
        assetCandidates.push({ url: resolved, kind: "stylesheet" });
      } else if (rel.includes("icon")) {
        assetCandidates.push({ url: resolved, kind: "icon" });
      }
    } catch {
      if (rel.includes("manifest")) hasManifest = true;
    }
  }
  const scriptTags = html.match(/<script\b[^>]*>/gi) || [];
  let externalScriptCount = 0;
  for (const tag of scriptTags) {
    const src = getAttr(tag, "src");
    if (src && !src.startsWith("data:")) {
      externalScriptCount += 1;
      try {
        const resolved = new URL(src, finalUrl);
        if (resolved.origin === finalUrl.origin) {
          assetCandidates.push({ url: resolved.toString(), kind: "script" });
        }
      } catch {
      }
    }
  }
  const h1Count = (cleanHtml.match(/<h1\b[^>]*>/gi) || []).length;
  const imgTags = cleanHtml.match(/<img\b[^>]*>/gi) || [];
  let imagesMissingAlt = 0;
  for (const tag of imgTags) {
    const hasAltAttr = /\balt\s*=/i.test(tag);
    if (!hasAltAttr) imagesMissingAlt += 1;
  }
  const buttonMatches = [...cleanHtml.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)];
  let emptyButtons = 0;
  for (const m of buttonMatches) {
    const attrs = m[1] || "";
    const inner = stripTags(m[2] || "");
    const aria = getAttr(`<button ${attrs}>`, "aria-label");
    const titleAttr = getAttr(`<button ${attrs}>`, "title");
    if (!inner && !aria && !titleAttr) emptyButtons += 1;
  }
  const anchorTags = cleanHtml.match(/<a\b[^>]*>/gi) || [];
  let deadLinks = 0;
  for (const tag of anchorTags) {
    const href = getAttr(tag, "href").toLowerCase();
    if (!href || href === "#" || href.startsWith("javascript:")) deadLinks += 1;
  }
  const formCount = (cleanHtml.match(/<form\b[^>]*>/gi) || []).length;
  const inputTags = cleanHtml.match(/<(input|textarea|select)\b[^>]*>/gi) || [];
  const idCounts = /* @__PURE__ */ new Map();
  for (const m of cleanHtml.matchAll(/\bid\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)) {
    const id = (m[1] || m[2] || "").trim();
    if (id) idCounts.set(id, (idCounts.get(id) || 0) + 1);
  }
  const duplicateIds = [...idCounts.entries()].filter(([, count]) => count > 1).map(([id]) => id).slice(0, 10);
  const seenAssets = /* @__PURE__ */ new Set();
  const uniqueSameOriginAssets = [];
  for (const cand of assetCandidates) {
    try {
      const parsed = new URL(cand.url);
      if (parsed.origin !== finalUrl.origin) continue;
      if (seenAssets.has(parsed.toString())) continue;
      seenAssets.add(parsed.toString());
      uniqueSameOriginAssets.push({ url: parsed.toString(), kind: cand.kind });
      if (uniqueSameOriginAssets.length >= MAX_ASSET_CHECKS) break;
    } catch {
    }
  }
  const assetChecks = await Promise.all(
    uniqueSameOriginAssets.map((a) => checkLinkedAsset(a.url, a.kind))
  );
  const brokenAssets = assetChecks.filter((a) => !a.ok);
  const hints = [];
  const lowerHtml = html.toLowerCase();
  const isLikelySPA = (lowerHtml.includes("__next_data__") || lowerHtml.includes("self.__next_f") || lowerHtml.includes('id="root"') || lowerHtml.includes('id="app"')) && stripTags(cleanHtml).length < 400;
  if (isLikelySPA) {
    hints.push("\u0628\u062E\u0634 \u0628\u0632\u0631\u06AF\u06CC \u0627\u0632 \u0631\u0627\u0628\u0637 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0628\u0627 \u062C\u0627\u0648\u0627\u0627\u0633\u06A9\u0631\u06CC\u067E\u062A \u0633\u0645\u062A \u0645\u0631\u0648\u0631\u06AF\u0631 \u0631\u0646\u062F\u0631 \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u0628\u0631\u0627\u06CC \u0628\u0631\u0631\u0633\u06CC \u062F\u0642\u06CC\u0642 \u0638\u0627\u0647\u0631 \u0648 \u062F\u06A9\u0645\u0647\u200C\u0647\u0627\u060C \u0627\u0633\u06A9\u0631\u06CC\u0646\u200C\u0634\u0627\u062A \u0635\u0641\u062D\u0647 \u0631\u0627 \u0647\u0645 \u067E\u06CC\u0648\u0633\u062A \u06A9\u0646\u06CC\u062F.");
  }
  if (finalUrl.protocol !== "https:") {
    hints.push("\u0633\u0627\u06CC\u062A \u0631\u0648\u06CC HTTP \u0646\u0627\u0627\u0645\u0646 \u0627\u062C\u0631\u0627 \u0634\u062F\u0647 \u0648 HTTPS \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.");
  }
  if (!viewport) {
    hints.push("\u062A\u06AF meta viewport \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F\u061B \u0627\u062D\u062A\u0645\u0627\u0644 \u0628\u0647\u200C\u0647\u0645\u200C\u0631\u06CC\u062E\u062A\u06AF\u06CC \u0646\u0645\u0627\u06CC\u0634 \u0645\u0648\u0628\u0627\u06CC\u0644 \u0632\u06CC\u0627\u062F \u0627\u0633\u062A.");
  }
  if (brokenAssets.length > 0) {
    hints.push(`${brokenAssets.length} \u0641\u0627\u06CC\u0644 \u0645\u062A\u0635\u0644\u200C\u0634\u062F\u0647 (JS/CSS/Manifest/\u0622\u06CC\u06A9\u0648\u0646) \u0628\u0627 \u062E\u0637\u0627 \u067E\u0627\u0633\u062E \u062F\u0627\u062F\u0646\u062F.`);
  }
  if (!canEmbedInIframe) {
    hints.push("\u0633\u0627\u06CC\u062A \u0628\u0627 \u0647\u062F\u0631 \u0627\u0645\u0646\u06CC\u062A\u06CC X-Frame-Options/CSP \u0627\u062C\u0627\u0632\u0647 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062E\u0644 iframe \u0631\u0627 \u0646\u0645\u06CC\u200C\u062F\u0647\u062F\u060C \u0627\u0645\u0627 \u0628\u0631\u0631\u0633\u06CC \u0632\u0646\u062F\u0647 \u0633\u0631\u0648\u0631 \u0648 \u062A\u062D\u0644\u06CC\u0644 \u06A9\u062F \u06A9\u0627\u0645\u0644 \u0627\u0646\u062C\u0627\u0645 \u0634\u062F.");
  }
  if (duplicateIds.length > 0) {
    hints.push(`\u0634\u0646\u0627\u0633\u0647 (id) \u062A\u06A9\u0631\u0627\u0631\u06CC \u062F\u0631 HTML \u062F\u06CC\u062F\u0647 \u0634\u062F: ${duplicateIds.slice(0, 5).join(", ")}`);
  }
  return {
    requestedUrl: initialUrl.toString(),
    finalUrl: finalUrl.toString(),
    status: res.status,
    ok: res.status >= 200 && res.status < 400,
    latencyMs,
    isHttps: finalUrl.protocol === "https:",
    contentType,
    redirectChain,
    canEmbedInIframe,
    securityHeaders: {
      hasCsp: Boolean(csp),
      hasHsts: Boolean(h.get("strict-transport-security")),
      hasXContentTypeOptions: Boolean(h.get("x-content-type-options")),
      hasReferrerPolicy: Boolean(h.get("referrer-policy")),
      xFrameOptions: xFrameOptions || void 0
    },
    dom: {
      lang,
      dir,
      title,
      description,
      viewport,
      hasCanonical,
      hasOpenGraph,
      hasManifest,
      h1Count,
      buttonCount: buttonMatches.length,
      emptyButtons,
      linkCount: anchorTags.length,
      deadLinks,
      formCount,
      inputCount: inputTags.length,
      imageCount: imgTags.length,
      imagesMissingAlt,
      externalScriptCount,
      duplicateIds,
      visibleTextChars: stripTags(cleanHtml).length
    },
    assetChecks,
    hints,
    probedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function formatBrowserProbeForAI(probe) {
  const lines = [
    "=== LIVE BROWSER / HTTP PROBE RESULT (REAL SERVER CHECK) ===",
    `URL: ${probe.requestedUrl} -> Final: ${probe.finalUrl}`,
    `HTTP Status: ${probe.status} (${probe.ok ? "OK" : "ERROR"}) | Latency: ${probe.latencyMs}ms | HTTPS: ${probe.isHttps ? "YES" : "NO"}`,
    `Content-Type: ${probe.contentType || "unknown"} | Iframe Embed Allowed: ${probe.canEmbedInIframe ? "YES" : "NO"}`,
    `Redirects: ${probe.redirectChain.length ? probe.redirectChain.join(" ; ") : "none"}`,
    `Security Headers: CSP=${probe.securityHeaders.hasCsp}, HSTS=${probe.securityHeaders.hasHsts}, X-Content-Type-Options=${probe.securityHeaders.hasXContentTypeOptions}, Referrer-Policy=${probe.securityHeaders.hasReferrerPolicy}, X-Frame-Options=${probe.securityHeaders.xFrameOptions || "unset"}`,
    `DOM: lang="${probe.dom.lang}" dir="${probe.dom.dir}" title="${probe.dom.title}" description="${probe.dom.description}" viewport="${probe.dom.viewport}"`,
    `SEO/PWA: canonical=${probe.dom.hasCanonical}, openGraph=${probe.dom.hasOpenGraph}, manifest=${probe.dom.hasManifest}, h1Count=${probe.dom.h1Count}`,
    `Interactive: buttons=${probe.dom.buttonCount} (empty/unlabeled=${probe.dom.emptyButtons}), links=${probe.dom.linkCount} (dead=#/js=${probe.dom.deadLinks}), forms=${probe.dom.formCount}, inputs=${probe.dom.inputCount}, images=${probe.dom.imageCount} (missingAlt=${probe.dom.imagesMissingAlt}), externalScripts=${probe.dom.externalScriptCount}, visibleTextChars=${probe.dom.visibleTextChars}`,
    `Duplicate IDs: ${probe.dom.duplicateIds.length ? probe.dom.duplicateIds.join(", ") : "none"}`,
    `Asset Checks: ${probe.assetChecks.length ? probe.assetChecks.map((a) => `${a.kind}:${a.url} -> ${a.status || "ERR"} (${a.latencyMs}ms)`).join(" | ") : "none checked"}`,
    `Automated Hints: ${probe.hints.length ? probe.hints.join(" | ") : "none"}`
  ];
  return lines.join("\n");
}

// src/lib/server/aiService.ts
var ALLOWED_IMAGE_MIMES = /* @__PURE__ */ new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif"
]);
function sanitizeAttachments(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const out = [];
  for (const item of raw.slice(0, 30)) {
    if (!item || typeof item !== "object") continue;
    const name = String(item.name || "attachment").slice(0, 120);
    const mime = String(item.mimeType || "").trim().toLowerCase();
    if (item.kind === "image" && ALLOWED_IMAGE_MIMES.has(mime) && typeof item.data === "string") {
      const clean = item.data.includes(",") ? item.data.split(",").pop() || "" : item.data;
      const b64 = clean.replace(/\s+/g, "");
      if (b64.length > 0 && b64.length <= 2e7) {
        out.push({ name, mimeType: mime, kind: "image", data: b64 });
      }
      continue;
    }
    if (item.kind === "pdf" && mime === "application/pdf" && typeof item.data === "string") {
      const clean = item.data.includes(",") ? item.data.split(",").pop() || "" : item.data;
      const b64 = clean.replace(/\s+/g, "");
      if (b64.length > 0 && b64.length <= 14e6) {
        out.push({ name, mimeType: "application/pdf", kind: "pdf", data: b64 });
      }
      continue;
    }
    if (item.kind === "text" && typeof item.textContent === "string" && item.textContent.length > 0) {
      out.push({
        name,
        mimeType: mime || "text/plain",
        kind: "text",
        textContent: item.textContent.slice(0, 8e4)
      });
    }
  }
  return out;
}
function buildTextWithTextAttachments(content, attachments) {
  const parts = [];
  if (content.trim()) parts.push(content.trim());
  for (const att of attachments) {
    if (att.kind === "text" && att.textContent) {
      parts.push(`
[\u0641\u0627\u06CC\u0644 \u067E\u06CC\u0648\u0633\u062A\u200C\u0634\u062F\u0647: ${att.name}]
\`\`\`
${att.textContent}
\`\`\``);
    }
  }
  return parts.join("\n") || "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u067E\u06CC\u0648\u0633\u062A\u200C\u0634\u062F\u0647 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.";
}
function isPrivateOrLocalHostname(hostname) {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h === "::" || h === "::1" || h === "0.0.0.0") return true;
  const mappedMatch = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h);
  const ipCandidate = mappedMatch ? mappedMatch[1] : h;
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ipCandidate);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }
  if (ipCandidate.startsWith("fc") || ipCandidate.startsWith("fd") || ipCandidate.startsWith("fe8") || ipCandidate.startsWith("fe9") || ipCandidate.startsWith("fea") || ipCandidate.startsWith("feb") || ipCandidate.startsWith("ff")) {
    return true;
  }
  return false;
}
function normalizeCustomBaseUrl(rawUrl) {
  const cleaned = String(rawUrl || "").trim().replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new Error("\u0622\u062F\u0631\u0633 Base URL \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("\u0628\u0631\u0627\u06CC \u0627\u0645\u0646\u06CC\u062A\u060C \u0622\u062F\u0631\u0633 Base URL \u0628\u0627\u06CC\u062F \u0628\u0627 https:// \u0634\u0631\u0648\u0639 \u0634\u0648\u062F.");
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error("\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0622\u062F\u0631\u0633\u200C\u0647\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC \u06CC\u0627 \u0644\u0648\u06A9\u0627\u0644 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  const workspaceError = isUnsupportedWorkspaceHost(parsed.hostname);
  if (workspaceError) {
    throw new Error(workspaceError);
  }
  return resolveKnownGatewayUrl(parsed);
}
function validateCustomBaseUrl(rawUrl) {
  const cleaned = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!cleaned) {
    throw new Error("\u0644\u0637\u0641\u0627\u064B \u0622\u062F\u0631\u0633 Base URL \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0644\u062E\u0648\u0627\u0647 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
  }
  return normalizeCustomBaseUrl(cleaned);
}
function sanitizeKeyPoolArray(rawPool, maxItems = 500) {
  if (!Array.isArray(rawPool)) return [];
  const allowed = [
    "gemini",
    "openai",
    "anthropic",
    "custom"
  ];
  const out = [];
  for (const item of rawPool.slice(0, maxItems)) {
    if (!item || typeof item !== "object") continue;
    const obj = item;
    const provider = String(obj.provider || "").trim();
    if (!allowed.includes(provider)) continue;
    const apiKey = sanitizeApiKey(String(obj.apiKey || ""));
    if (!apiKey) continue;
    out.push({
      id: typeof obj.id === "string" ? obj.id.slice(0, 60) : void 0,
      label: typeof obj.label === "string" ? obj.label.slice(0, 80) : void 0,
      provider,
      apiKey,
      model: typeof obj.model === "string" ? obj.model.trim().slice(0, 120) : void 0,
      baseUrl: typeof obj.baseUrl === "string" ? obj.baseUrl.trim().slice(0, 240) : void 0,
      useForSimple: obj.useForSimple !== false,
      useForCoding: obj.useForCoding !== false,
      ...obj.useForReview !== void 0 ? { useForReview: Boolean(obj.useForReview) } : {},
      ...obj.useForChat !== void 0 ? { useForChat: Boolean(obj.useForChat) } : {},
      ...obj.useForRoadmap !== void 0 ? { useForRoadmap: Boolean(obj.useForRoadmap) } : {},
      ...obj.useForImage !== void 0 ? { useForImage: Boolean(obj.useForImage) } : {}
    });
  }
  return out;
}
function decodeKeyPoolHeader(rawHeader) {
  const str = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (!str || typeof str !== "string" || str.length > 128e3) return [];
  try {
    const json = Buffer.from(str.trim(), "base64").toString("utf-8");
    const parsed = JSON.parse(json);
    return sanitizeKeyPoolArray(parsed, 500);
  } catch {
    return [];
  }
}
function extractAIConfigFromRequest(headers, bodyConfig) {
  const rawProvider = String(
    bodyConfig?.provider || headers["x-ai-provider"] || "server_gemini"
  ).trim();
  const allowedProviders = [
    "server_gemini",
    "gemini",
    "openai",
    "anthropic",
    "custom"
  ];
  const provider = allowedProviders.includes(rawProvider) ? rawProvider : "server_gemini";
  const apiKeyHeader = headers["x-ai-api-key"];
  const rawApiKey = Array.isArray(apiKeyHeader) ? apiKeyHeader[0] : typeof apiKeyHeader === "string" ? apiKeyHeader : void 0;
  const bodyApiKey = typeof bodyConfig?.apiKey === "string" ? bodyConfig.apiKey : void 0;
  const cleanedApiKey = sanitizeApiKey(rawApiKey || bodyApiKey || "");
  const apiKey = cleanedApiKey || void 0;
  const model = typeof bodyConfig?.model === "string" ? bodyConfig.model.trim() : void 0;
  const baseUrl = typeof bodyConfig?.baseUrl === "string" ? bodyConfig.baseUrl.trim() : void 0;
  const bodyPool = sanitizeKeyPoolArray(bodyConfig?.keyPool, 500);
  const keyPool = bodyPool.length > 0 ? bodyPool : decodeKeyPoolHeader(headers["x-ai-key-pool"]);
  const imageKeyPool = sanitizeKeyPoolArray(bodyConfig?.imageKeyPool, 500);
  const hasExplicitImageKeys = bodyConfig?.hasExplicitImageKeys === true || keyPool.some((item) => item.useForImage === true) || imageKeyPool.some((item) => item.useForImage === true);
  const modeHeader = Array.isArray(headers["x-ai-multi-mode"]) ? headers["x-ai-multi-mode"][0] : headers["x-ai-multi-mode"];
  const rawMode = String(bodyConfig?.multiModelMode || modeHeader || "failover").trim();
  const multiModelMode = rawMode === "synthesize" ? "synthesize" : "failover";
  const rawProfile = String(bodyConfig?.taskProfile || headers["x-ai-task-profile"] || "").trim();
  const taskProfile = rawProfile === "simple" || rawProfile === "coding" || rawProfile === "review" || rawProfile === "chat" || rawProfile === "roadmap" || rawProfile === "image" ? rawProfile : void 0;
  const parallelKeyCount = bodyConfig?.parallelKeyCount !== void 0 ? normalizeParallelKeyCount(bodyConfig.parallelKeyCount, multiModelMode === "synthesize" ? 2 : 1) : void 0;
  return {
    provider,
    model,
    baseUrl,
    apiKey,
    keyPool,
    ...imageKeyPool.length > 0 ? { imageKeyPool } : {},
    hasExplicitImageKeys,
    multiModelMode,
    taskProfile,
    ...parallelKeyCount !== void 0 ? { parallelKeyCount } : {}
  };
}
var SERVER_GEMINI_PRIMARY = "gemini-3.5-flash-lite";
var SERVER_GEMINI_FALLBACK = "gemini-helium";
var PERSONAL_GEMINI_DEFAULT = "gemini-3.5-flash-lite";
var PERSONAL_GEMINI_FALLBACK = "gemini-helium";
var ANTHROPIC_DEFAULT_MODEL = "claude-sonnet-5-6";
var OPENAI_DEFAULT_MODEL = "gpt-6-luna";
var serverPrimaryCooldownUntil = 0;
var providerKeyCooldowns = /* @__PURE__ */ new Map();
function getCandidateCooldownKey(cfg) {
  if (cfg.provider === "server_gemini") {
    return `server_gemini::${cfg.model || "default"}`;
  }
  const keyHash = crypto2.createHash("sha256").update(String(cfg.apiKey || "")).digest("hex").slice(0, 16);
  return `${cfg.provider}::${cfg.baseUrl || ""}::${cfg.model || ""}::${keyHash}`;
}
function isFreeTierZeroQuotaError(err) {
  const { combinedLower } = extractSdkErrorDetails(err);
  return combinedLower.includes("limit: 0") || combinedLower.includes("limit:0") || combinedLower.includes("0 requests per day") || combinedLower.includes("free tier") && (combinedLower.includes("rate limit") || combinedLower.includes("quota") || combinedLower.includes("limit") || combinedLower.includes("exceeded") || combinedLower.includes("upgrade your tier"));
}
function isHardQuotaOrBillingError(err) {
  if (isFreeTierZeroQuotaError(err)) return true;
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  return statusCode === 402 || combinedLower.includes("insufficient_quota") || combinedLower.includes("credit balance") || combinedLower.includes("billing") || combinedLower.includes("payment required") || combinedLower.includes("prepayment") || combinedLower.includes("exceeded your current quota");
}
function isBurstRateLimitError(err) {
  if (isHardQuotaOrBillingError(err)) return false;
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  return statusCode === 429 || combinedLower.includes("rate limit") || combinedLower.includes("resource_exhausted") || combinedLower.includes("too many requests") || combinedLower.includes("quota");
}
function isTransientServerError(err) {
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  if (statusCode === 502 || statusCode === 503 || statusCode === 504 || statusCode === 529) {
    return true;
  }
  return combinedLower.includes("high demand") || combinedLower.includes("overloaded") || combinedLower.includes("temporarily unavailable") || combinedLower.includes("try again") || combinedLower.includes("econnreset") || combinedLower.includes("etimedout") || combinedLower.includes("fetch failed");
}
function isParseOrEmptyResponseError(err) {
  const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
  return msg.includes("\u0633\u0627\u062E\u062A\u0627\u0631 json") || msg.includes("\u067E\u0627\u0633\u062E \u062E\u0627\u0644\u06CC") || msg.includes("\u0646\u0627\u0642\u0635 \u0642\u0637\u0639 \u0634\u062F") || msg.includes("\u062A\u0635\u0648\u06CC\u0631\u06CC \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F");
}
function classifyCooldownMs(err) {
  if (isParseOrEmptyResponseError(err)) {
    return 0;
  }
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  if (statusCode === 401 || statusCode === 403 || combinedLower.includes("api_key_invalid") || combinedLower.includes("api key not valid") || combinedLower.includes("location is not supported") || combinedLower.includes("permission_denied")) {
    return 2 * 60 * 1e3;
  }
  if (isHardQuotaOrBillingError(err)) {
    return 2 * 60 * 1e3;
  }
  if (isBurstRateLimitError(err)) {
    return 10 * 1e3;
  }
  return 8 * 1e3;
}
function markCandidateCooldown(cfg, err, durationMs) {
  const ttl = durationMs ?? classifyCooldownMs(err);
  if (ttl <= 0) return;
  const id = getCandidateCooldownKey(cfg);
  const msg = err instanceof Error ? err.message : String(err || "\u062E\u0637\u0627");
  providerKeyCooldowns.set(id, { until: Date.now() + ttl, reason: msg.slice(0, 120) });
}
function clearCandidateCooldown(cfg) {
  providerKeyCooldowns.delete(getCandidateCooldownKey(cfg));
}
function isCandidateCoolingDown(cfg, now = Date.now()) {
  const id = getCandidateCooldownKey(cfg);
  const entry = providerKeyCooldowns.get(id);
  if (!entry) return false;
  if (entry.until <= now) {
    providerKeyCooldowns.delete(id);
    return false;
  }
  return true;
}
function orderCandidatesByHealth(candidates, now = Date.now()) {
  if (candidates.length <= 1) return candidates;
  const healthy = [];
  const cooled = [];
  for (const item of candidates) {
    if (isCandidateCoolingDown(item.cfg, now)) {
      cooled.push(item);
    } else {
      healthy.push(item);
    }
  }
  return healthy.length > 0 ? [...healthy, ...cooled] : candidates;
}
function extractSdkErrorDetails(rawErr) {
  const errObj = rawErr && typeof rawErr === "object" ? rawErr : void 0;
  const fallbackMsg = rawErr instanceof Error ? rawErr.message : String(rawErr || "");
  let statusCode;
  let statusText;
  let reason;
  let detailedMessage;
  if (errObj) {
    if (typeof errObj.statusCode === "number") statusCode = errObj.statusCode;
    else if (typeof errObj.status === "number") statusCode = errObj.status;
    const candidates = [];
    if (errObj.body !== void 0) {
      if (typeof errObj.body === "string") {
        try {
          candidates.push(JSON.parse(errObj.body));
        } catch {
          const bodyText = errObj.body.trim();
          if (bodyText && !bodyText.startsWith("<")) detailedMessage = bodyText;
        }
      } else {
        candidates.push(errObj.body);
      }
    }
    if (errObj.error !== void 0) candidates.push(errObj.error);
    for (const candidate of candidates) {
      const root = Array.isArray(candidate) ? candidate[0] : candidate;
      if (!root || typeof root !== "object") continue;
      const rootObj = root;
      const nestedErr = rootObj.error && typeof rootObj.error === "object" ? rootObj.error : rootObj;
      if (!statusCode && typeof nestedErr.code === "number") statusCode = nestedErr.code;
      if (!statusText && typeof nestedErr.status === "string") statusText = nestedErr.status;
      if (!detailedMessage && typeof nestedErr.message === "string" && nestedErr.message.trim()) {
        detailedMessage = nestedErr.message.trim();
      }
      if (!reason && Array.isArray(nestedErr.details)) {
        for (const d of nestedErr.details) {
          if (d && typeof d === "object") {
            const dReason = d.reason;
            if (typeof dReason === "string" && dReason.trim()) {
              reason = dReason.trim();
              break;
            }
          }
        }
      }
    }
  }
  const rawClean = fallbackMsg.trim();
  const isOpaqueSdkMsg = rawClean.toLowerCase().includes("api error occurred") && rawClean.toLowerCase().includes("httpmeta");
  const message = detailedMessage || (isOpaqueSdkMsg ? statusCode ? `HTTP ${statusCode}` : "Unknown API error" : rawClean);
  const combinedLower = [statusCode, statusText, reason, message, rawClean].filter(Boolean).join(" ").toLowerCase();
  return { statusCode, statusText, reason, message, combinedLower };
}
function formatProviderError(provider, model, rawErr) {
  const details = extractSdkErrorDetails(rawErr);
  const { statusCode, message, combinedLower } = details;
  const shortDetail = message && message.length <= 220 ? message : `${message.slice(0, 220)}...`;
  if (combinedLower.includes("location is not supported") || combinedLower.includes("user_location_not_supported") || combinedLower.includes("unsupported_country_region_territory") || combinedLower.includes("region is not supported")) {
    return new Error(
      `\u0627\u06CC\u0646 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u0627 \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0645\u0648\u0642\u0639\u06CC\u062A \u062C\u063A\u0631\u0627\u0641\u06CC\u0627\u06CC\u06CC/IP \u0645\u0633\u062F\u0648\u062F \u06A9\u0631\u062F (\u0645\u0634\u06A9\u0644 \u0627\u0632 \u06A9\u0644\u06CC\u062F API \u0634\u0645\u0627 \u0646\u06CC\u0633\u062A). \u0628\u0631\u0627\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627 \u0633\u06CC\u0633\u062A\u0645 \u0645\u062D\u0644\u06CC \u0628\u0627\u06CC\u062F \u0627\u0632 VPN \u06CC\u0627 \u067E\u0631\u0627\u06A9\u0633\u06CC \u0631\u0648\u06CC \u06A9\u0634\u0648\u0631 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F. (${shortDetail})`
    );
  }
  if (statusCode === 403 && (combinedLower.includes("text/html") || combinedLower.includes("<!doctype html") || combinedLower.includes("<html"))) {
    return new Error(
      `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0648\u0633\u0637 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u06AF\u0648\u06AF\u0644/\u0633\u0631\u0648\u06CC\u0633 \u0628\u0627 \u0635\u0641\u062D\u0647 HTML 403 \u0645\u0633\u062F\u0648\u062F \u0634\u062F (\u0627\u06CC\u0646 \u062E\u0637\u0627 \u0645\u0631\u0628\u0648\u0637 \u0628\u0647 \u0644\u0648\u06A9\u0627\u0644\u200C\u0647\u0627\u0633\u062A \u06CC\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0628\u0648\u062F\u0646 \u06A9\u0644\u06CC\u062F API \u0646\u06CC\u0633\u062A). \u0645\u0639\u0645\u0648\u0644\u0627\u064B \u0632\u0645\u0627\u0646\u06CC \u0631\u062E \u0645\u06CC\u200C\u062F\u0647\u062F \u06A9\u0647 IP \u0633\u06CC\u0633\u062A\u0645/\u0633\u0631\u0648\u0631 Node.js \u062F\u0631 \u06A9\u0634\u0648\u0631 \u062A\u062D\u0631\u06CC\u0645\u200C\u0634\u062F\u0647 \u0628\u0627\u0634\u062F \u06CC\u0627 IP \u0641\u0639\u0644\u06CC VPN \u0634\u0645\u0627 \u062A\u0648\u0633\u0637 \u0633\u0631\u0648\u06CC\u0633 \u0645\u062D\u062F\u0648\u062F \u0634\u062F\u0647 \u0628\u0627\u0634\u062F\u061B \u06CC\u06A9 VPN \u0631\u0648\u06CC \u062D\u0627\u0644\u062A TUN (\u06CC\u0627 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u0627\u0632 \u0627\u06CC\u0631\u0627\u0646) \u0628\u0627 IP \u062A\u0645\u06CC\u0632 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F.`
    );
  }
  if (combinedLower.includes("add a credit card") || combinedLower.includes("free ai gateway credit") || combinedLower.includes("ai-gateway?modal=add-credit-card")) {
    return new Error(
      `\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 Vercel \u0628\u0631\u0642\u0631\u0627\u0631 \u0634\u062F \u0648 \u06A9\u0644\u06CC\u062F \u0634\u0645\u0627 \u0634\u0646\u0627\u0633\u0627\u06CC\u06CC \u0634\u062F\u060C \u0627\u0645\u0627 Vercel \u0628\u0631\u0627\u06CC \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u0627\u0639\u062A\u0628\u0627\u0631 \u0631\u0627\u06CC\u06AF\u0627\u0646 AI Gateway \u062B\u0628\u062A \u06A9\u0627\u0631\u062A \u0628\u0627\u0646\u06A9\u06CC (Credit Card) \u062F\u0631 \u062F\u0627\u0634\u0628\u0648\u0631\u062F \u062E\u0648\u062F\u0634 \u0631\u0627 \u0627\u0644\u0632\u0627\u0645\u06CC \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A. \u0627\u06AF\u0631 \u06A9\u0627\u0631\u062A \u0646\u062F\u0627\u0631\u06CC\u062F\u060C \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627\u06CC \u0631\u0627\u06CC\u06AF\u0627\u0646 \u0628\u062F\u0648\u0646 \u06A9\u0627\u0631\u062A \u0645\u062B\u0644 Gemini\u060C Groq\u060C OpenRouter (\u0645\u062F\u0644\u200C\u0647\u0627\u06CC \u0631\u0627\u06CC\u06AF\u0627\u0646) \u06CC\u0627 Cerebras \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F. (${shortDetail})`
    );
  }
  if (combinedLower.includes("api_key_service_blocked") || combinedLower.includes("api_key_ip_address_blocked") || combinedLower.includes("api_key_http_referrer_blocked") || combinedLower.includes("api has not been used") || combinedLower.includes("service_disabled") || combinedLower.includes("permission_denied") || statusCode === 403) {
    const googleHint = provider === "gemini" || provider === "server_gemini" ? " \u0627\u06AF\u0631 \u0627\u0632 Google AI Studio \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0645\u06CC\u200C\u06A9\u0646\u06CC\u062F\u060C \u06CC\u06A9 \u06A9\u0644\u06CC\u062F \u062C\u062F\u06CC\u062F \u0628\u062F\u0648\u0646 \u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u0628\u0633\u0627\u0632\u06CC\u062F \u0648 \u0645\u0637\u0645\u0626\u0646 \u0634\u0648\u06CC\u062F Generative Language API \u0641\u0639\u0627\u0644 \u0627\u0633\u062A." : "";
    return new Error(
      `\u06A9\u0644\u06CC\u062F API \u0634\u0645\u0627 \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0645\u062D\u062F\u0648\u062F\u06CC\u062A\u200C\u0647\u0627\u06CC \u062F\u0633\u062A\u0631\u0633\u06CC (IP\u060C \u062F\u0627\u0645\u0646\u0647\u060C \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0628\u0648\u062F\u0646 API \u06CC\u0627 \u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u0633\u0637\u062D \u062D\u0633\u0627\u0628) \u0627\u062C\u0627\u0632\u0647 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0646\u062F\u0627\u0631\u062F.${googleHint} (${shortDetail})`
    );
  }
  if (combinedLower.includes("insufficient_quota") || combinedLower.includes("credit balance") || combinedLower.includes("billing") || combinedLower.includes("payment required") || combinedLower.includes("prepayment") || statusCode === 402) {
    return new Error(
      `\u0627\u0639\u062A\u0628\u0627\u0631/Billing \u062D\u0633\u0627\u0628 \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u06A9\u0644\u06CC\u062F \u06CC\u0627 \u0645\u062F\u0644 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A \u06CC\u0627 \u062A\u0645\u0627\u0645 \u0634\u062F\u0647 \u0627\u0633\u062A. \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0635\u0648\u0631\u062A\u200C\u062D\u0633\u0627\u0628 \u0633\u0631\u0648\u06CC\u0633 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u0627\u0632 \u0645\u062F\u0644 \u0631\u0627\u06CC\u06AF\u0627\u0646\u200C\u062A\u0631 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F. (${shortDetail})`
    );
  }
  if ((statusCode === 404 || combinedLower.includes("not found") || combinedLower.includes("no longer available") || combinedLower.includes("model_not_found") || combinedLower.includes("does not exist") || combinedLower.includes("invalid model") || combinedLower.includes("unknown model") || combinedLower.includes("not supported for")) && (combinedLower.includes("model") || statusCode === 404)) {
    const hint = provider === "gemini" || provider === "server_gemini" ? " \u0646\u0627\u0645 \u0645\u062F\u0644 \u0631\u0627 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631\u06CC\u062F \u06CC\u0627 \u0627\u0632 gemini-3.5-flash-lite / gemini-helium \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F." : provider === "anthropic" ? " \u0646\u0627\u0645 \u0645\u062F\u0644 \u0631\u0627 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631\u06CC\u062F \u06CC\u0627 \u0627\u0632 claude-sonnet-5-6 / claude-haiku-5-5 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F." : provider === "openai" ? " \u0646\u0627\u0645 \u0645\u062F\u0644 \u0631\u0627 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631\u06CC\u062F \u06CC\u0627 \u0627\u0632 gpt-6-luna / gpt-5.4-mini / gpt-6.1-sol \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F." : " \u0646\u0627\u0645 \u0645\u062F\u0644 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631\u06CC\u062F \u062A\u0627 \u0645\u062F\u0644 \u0641\u0639\u0627\u0644 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u0648\u062F.";
    return new Error(`\u0645\u062F\u0644 \xAB${model}\xBB \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A \u06CC\u0627 \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u06A9\u0644\u06CC\u062F \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0646\u0645\u06CC\u200C\u0634\u0648\u062F.${hint} (${shortDetail})`);
  }
  if (combinedLower.includes("api_key_invalid") || combinedLower.includes("api key not valid") || combinedLower.includes("invalid api key") || combinedLower.includes("incorrect api key") || combinedLower.includes("wrong api key") || combinedLower.includes("invalid x-api-key") || combinedLower.includes("authentication_error") || combinedLower.includes("authentication fail") || combinedLower.includes("unauthorized") || statusCode === 401) {
    return new Error(
      provider === "server_gemini" ? "\u06A9\u0644\u06CC\u062F GEMINI_API_KEY \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A. \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u062F\u0631 \u0628\u062E\u0634 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u06A9\u0644\u06CC\u062F \u0634\u062E\u0635\u06CC Gemini \u062E\u0648\u062F \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." : `\u06A9\u0644\u06CC\u062F API \u062A\u0648\u0633\u0637 \u0633\u0631\u0648\u06CC\u0633 \u0631\u062F \u0634\u062F (\u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u06CC\u0627 \u0645\u0646\u0642\u0636\u06CC \u0627\u0633\u062A). \u0645\u0637\u0645\u0626\u0646 \u0634\u0648\u06CC\u062F \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631\u0633\u062A\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F\u0647\u060C \u06A9\u0644\u06CC\u062F \u0631\u0627 \u06A9\u0627\u0645\u0644 \u0648 \u0628\u062F\u0648\u0646 \u0641\u0627\u0635\u0644\u0647/\u06AF\u06CC\u0648\u0645\u0647 \u06A9\u067E\u06CC \u06A9\u0631\u062F\u0647\u200C\u0627\u06CC\u062F\u060C \u0648 \u0627\u06AF\u0631 \u06A9\u0644\u06CC\u062F \u0631\u0627 \u0647\u0645\u06CC\u0646 \u0627\u0644\u0627\u0646 \u0633\u0627\u062E\u062A\u0647\u200C\u0627\u06CC\u062F \u062D\u062F\u0648\u062F \u06F1 \u062F\u0642\u06CC\u0642\u0647 \u0635\u0628\u0631 \u06A9\u0646\u06CC\u062F \u0648 \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0633\u062A \u0628\u06AF\u06CC\u0631\u06CC\u062F. (${shortDetail})`
    );
  }
  if (isFreeTierZeroQuotaError(rawErr)) {
    const isImageModel = /image|imagen|banana/i.test(model);
    return new Error(
      isImageModel ? `\u0645\u062F\u0644 \u062A\u0648\u0644\u06CC\u062F \u062A\u0635\u0648\u06CC\u0631 \xAB${model}\xBB \u062F\u0631 \u067E\u0644\u0646 \u0631\u0627\u06CC\u06AF\u0627\u0646 (Free Tier) \u0633\u0647\u0645\u06CC\u0647 \u0635\u0641\u0631 \u062F\u0627\u0631\u062F. \u0628\u0631\u0627\u06CC \u0641\u0639\u0627\u0644 \u0634\u062F\u0646 \u062A\u0648\u0644\u06CC\u062F \u062A\u0635\u0648\u06CC\u0631\u060C \u06CC\u06A9 \u06A9\u0644\u06CC\u062F Gemini \u062F\u0627\u0631\u0627\u06CC \u0627\u0639\u062A\u0628\u0627\u0631/Billing \u0641\u0639\u0627\u0644 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.` : `\u0645\u062F\u0644 \xAB${model}\xBB \u062F\u0631 \u067E\u0644\u0646 \u0631\u0627\u06CC\u06AF\u0627\u0646 (Free Tier) \u0633\u0647\u0645\u06CC\u0647 \u0646\u062F\u0627\u0631\u062F. \u06CC\u06A9 \u06A9\u0644\u06CC\u062F \u062F\u0627\u0631\u0627\u06CC \u0627\u0639\u062A\u0628\u0627\u0631/Billing \u0641\u0639\u0627\u0644 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u0627\u0632 \u0645\u062F\u0644 \u0631\u0627\u06CC\u06AF\u0627\u0646 \u0645\u062B\u0644 gemini-3.5-flash-lite \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F.`
    );
  }
  if (statusCode === 429 || combinedLower.includes("429") || combinedLower.includes("rate limit") || combinedLower.includes("resource_exhausted") || combinedLower.includes("quota")) {
    const isImageModel = /image|imagen|banana/i.test(model);
    return new Error(
      isImageModel ? `\u0633\u0642\u0641 \u062F\u0631\u062E\u0648\u0627\u0633\u062A (Rate Limit / Quota) \u0628\u0631\u0627\u06CC \u0645\u062F\u0644 \u062A\u0635\u0648\u06CC\u0631\u0633\u0627\u0632 \xAB${model}\xBB \u067E\u0631 \u0634\u062F\u0647 \u0627\u0633\u062A. \u06A9\u0645\u06CC \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u06A9\u0644\u06CC\u062F Gemini \u062F\u0627\u0631\u0627\u06CC \u0627\u0639\u062A\u0628\u0627\u0631 (Billing) \u062F\u06CC\u06AF\u0631\u06CC \u0627\u0636\u0627\u0641\u0647 \u06A9\u0646\u06CC\u062F.` : `\u0633\u0642\u0641 \u062F\u0631\u062E\u0648\u0627\u0633\u062A (Rate Limit / Quota) \u0628\u0631\u0627\u06CC \u0645\u062F\u0644 \xAB${model}\xBB \u067E\u0631 \u0634\u062F\u0647 \u0627\u0633\u062A. \u06A9\u0645\u06CC \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u0627\u0632 \u06A9\u0644\u06CC\u062F/\u0645\u062F\u0644 \u062F\u06CC\u06AF\u0631\u06CC (\u0645\u062B\u0644 gemini-3.5-flash-lite) \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F.`
    );
  }
  if (statusCode === 503 || combinedLower.includes("503") || combinedLower.includes("high demand") || combinedLower.includes("overloaded") || combinedLower.includes("unavailable")) {
    return new Error(
      `\u0633\u0631\u0648\u06CC\u0633 \u0628\u0631\u0627\u06CC \u0645\u062F\u0644 \xAB${model}\xBB \u0645\u0648\u0642\u062A\u0627\u064B \u0634\u0644\u0648\u063A \u0627\u0633\u062A (503). \u0686\u0646\u062F \u0644\u062D\u0638\u0647 \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u0645\u062F\u0644 \u0631\u0627 \u062A\u063A\u06CC\u06CC\u0631 \u062F\u0647\u06CC\u062F.`
    );
  }
  if (combinedLower.includes("timed out") || combinedLower.includes("timeout") || combinedLower.includes("abort")) {
    return new Error(
      `\u067E\u0627\u0633\u062E \u0645\u062F\u0644 \xAB${model}\xBB \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0637\u0648\u0644 \u06A9\u0634\u06CC\u062F (Timeout). \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0645\u062F\u0644 \u0633\u0631\u06CC\u0639\u200C\u062A\u0631 (\u0645\u062B\u0644 gemini-3.5-flash-lite) \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.`
    );
  }
  return new Error(
    `\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC${statusCode ? ` (${statusCode})` : ""}: ${shortDetail}`
  );
}
function isRetryableGeminiError(err) {
  if (isFreeTierZeroQuotaError(err)) return false;
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  if (statusCode === 429 || statusCode === 503 || statusCode === 404) return true;
  if (combinedLower.includes("api_key_invalid") || combinedLower.includes("api key not valid") || combinedLower.includes("location is not supported") || combinedLower.includes("permission_denied")) {
    return false;
  }
  return combinedLower.includes("rate limit") || combinedLower.includes("quota") || combinedLower.includes("resource_exhausted") || combinedLower.includes("high demand") || combinedLower.includes("overloaded") || combinedLower.includes("timed out") || combinedLower.includes("timeout") || combinedLower.includes("abort") || combinedLower.includes("not found") || combinedLower.includes("no longer available") || combinedLower.includes("invalid model") || combinedLower.includes("unknown model");
}
function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function parseRetryAfterMs(headerVal) {
  if (!headerVal) return 0;
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs > 0) {
    return Math.min(secs * 1e3, 4500);
  }
  return 0;
}
async function withTimeout(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1e3)}s`)), ms);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function validateApiKeyMatchesProvider(provider, apiKey) {
  const trimmed = apiKey.trim();
  if (trimmed.startsWith("ghp_") || trimmed.startsWith("github_pat_")) {
    throw new Error(
      "\u06A9\u0644\u06CC\u062F\u06CC \u06A9\u0647 \u0648\u0627\u0631\u062F \u06A9\u0631\u062F\u0647\u200C\u0627\u06CC\u062F \u06CC\u06A9 \u062A\u0648\u06A9\u0646 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0627\u0633\u062A\u060C \u0646\u0647 \u06A9\u0644\u06CC\u062F \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC. \u0622\u0646 \u0631\u0627 \u062F\u0631 \u06A9\u0627\u062F\u0631 \xAB\u062A\u0648\u06A9\u0646 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628\xBB \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F."
    );
  }
  if (provider === "gemini" && trimmed.startsWith("sk-or-")) {
    throw new Error(
      "\u06A9\u0644\u06CC\u062F \u0648\u0627\u0631\u062F\u0634\u062F\u0647 \u0645\u062A\u0639\u0644\u0642 \u0628\u0647 OpenRouter \u0627\u0633\u062A. \u06AF\u0632\u06CC\u0646\u0647 \xAB\u0633\u0631\u0648\u06CC\u0633 \u062F\u0644\u062E\u0648\u0627\u0647 (OpenAI-Compatible)\xBB \u0628\u0627 \u0622\u062F\u0631\u0633 https://openrouter.ai/api/v1 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F."
    );
  }
  if (provider === "gemini" && trimmed.startsWith("gsk_")) {
    throw new Error(
      "\u06A9\u0644\u06CC\u062F \u0648\u0627\u0631\u062F\u0634\u062F\u0647 \u0645\u062A\u0639\u0644\u0642 \u0628\u0647 Groq \u0627\u0633\u062A. \u06AF\u0632\u06CC\u0646\u0647 \xAB\u0633\u0631\u0648\u06CC\u0633 \u062F\u0644\u062E\u0648\u0627\u0647 (OpenAI-Compatible)\xBB \u0628\u0627 \u0622\u062F\u0631\u0633 https://api.groq.com/openai/v1 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F."
    );
  }
  if (provider === "gemini" && trimmed.startsWith("vck_")) {
    throw new Error(
      "\u06A9\u0644\u06CC\u062F \u0648\u0627\u0631\u062F\u0634\u062F\u0647 \u0645\u062A\u0639\u0644\u0642 \u0628\u0647 Vercel AI Gateway \u0627\u0633\u062A. \u06AF\u0632\u06CC\u0646\u0647 \xAB\u0633\u0631\u0648\u06CC\u0633 \u062F\u0644\u062E\u0648\u0627\u0647\xBB \u0628\u0627 \u0622\u062F\u0631\u0633 https://ai-gateway.vercel.sh/v1 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F."
    );
  }
  if (provider === "gemini" && trimmed.startsWith("sk-")) {
    throw new Error(
      "\u06A9\u0644\u06CC\u062F\u06CC \u06A9\u0647 \u0648\u0627\u0631\u062F \u06A9\u0631\u062F\u0647\u200C\u0627\u06CC\u062F \u0628\u0627 sk- \u0634\u0631\u0648\u0639 \u0645\u06CC\u200C\u0634\u0648\u062F (\u0627\u062D\u062A\u0645\u0627\u0644\u0627\u064B \u06A9\u0644\u06CC\u062F OpenAI/Anthropic/DeepSeek \u0627\u0633\u062A\u060C \u0646\u0647 Gemini). \u06A9\u0644\u06CC\u062F Google AI Studio \u0628\u0627\u06CC\u062F \u0628\u0627 AIza \u0634\u0631\u0648\u0639 \u0634\u0648\u062F \u06CC\u0627 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631\u0633\u062A \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F."
    );
  }
  if ((provider === "openai" || provider === "anthropic") && trimmed.startsWith("AIza")) {
    throw new Error(
      "\u06A9\u0644\u06CC\u062F\u06CC \u06A9\u0647 \u0648\u0627\u0631\u062F \u06A9\u0631\u062F\u0647\u200C\u0627\u06CC\u062F \u0645\u062A\u0639\u0644\u0642 \u0628\u0647 Google Gemini \u0627\u0633\u062A (\u0628\u0627 AIza \u0634\u0631\u0648\u0639 \u0645\u06CC\u200C\u0634\u0648\u062F). \u0644\u0637\u0641\u0627\u064B \u06AF\u0632\u06CC\u0646\u0647 \xABGemini (\u06A9\u0644\u06CC\u062F API \u0634\u062E\u0635\u06CC)\xBB \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F."
    );
  }
  if (provider === "openai" && trimmed.startsWith("sk-ant-")) {
    throw new Error(
      "\u06A9\u0644\u06CC\u062F\u06CC \u06A9\u0647 \u0648\u0627\u0631\u062F \u06A9\u0631\u062F\u0647\u200C\u0627\u06CC\u062F \u0645\u062A\u0639\u0644\u0642 \u0628\u0647 Anthropic (Claude) \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u06AF\u0632\u06CC\u0646\u0647 \xABAnthropic (Claude)\xBB \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F."
    );
  }
  if ((provider === "openai" || provider === "anthropic") && trimmed.startsWith("sk-or-")) {
    throw new Error(
      "\u06A9\u0644\u06CC\u062F \u0648\u0627\u0631\u062F\u0634\u062F\u0647 \u0645\u062A\u0639\u0644\u0642 \u0628\u0647 OpenRouter \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u06AF\u0632\u06CC\u0646\u0647 \xAB\u0633\u0631\u0648\u06CC\u0633 \u062F\u0644\u062E\u0648\u0627\u0647\xBB \u0628\u0627 \u0622\u062F\u0631\u0633 https://openrouter.ai/api/v1 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F."
    );
  }
  if ((provider === "openai" || provider === "anthropic") && trimmed.startsWith("gsk_")) {
    throw new Error(
      "\u06A9\u0644\u06CC\u062F \u0648\u0627\u0631\u062F\u0634\u062F\u0647 \u0645\u062A\u0639\u0644\u0642 \u0628\u0647 Groq \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u06AF\u0632\u06CC\u0646\u0647 \xAB\u0633\u0631\u0648\u06CC\u0633 \u062F\u0644\u062E\u0648\u0627\u0647\xBB \u0628\u0627 \u0622\u062F\u0631\u0633 https://api.groq.com/openai/v1 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F."
    );
  }
  if ((provider === "openai" || provider === "anthropic") && trimmed.startsWith("vck_")) {
    throw new Error(
      "\u06A9\u0644\u06CC\u062F \u0648\u0627\u0631\u062F\u0634\u062F\u0647 \u0645\u062A\u0639\u0644\u0642 \u0628\u0647 Vercel AI Gateway \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u06AF\u0632\u06CC\u0646\u0647 \xAB\u0633\u0631\u0648\u06CC\u0633 \u062F\u0644\u062E\u0648\u0627\u0647\xBB \u0628\u0627 \u0622\u062F\u0631\u0633 https://ai-gateway.vercel.sh/v1 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F."
    );
  }
}
function extractGeminiOutputText(interaction) {
  if (!interaction || typeof interaction !== "object") return "";
  const obj = interaction;
  if (typeof obj.output_text === "string" && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj.outputs)) {
    const joined = obj.outputs.filter((o) => o && typeof o.text === "string").map((o) => o.text).join("").trim();
    if (joined) return joined;
  }
  return "";
}
function extractErrorMessageFromJson(data, fallback) {
  if (!data || typeof data !== "object") return fallback;
  const obj = data;
  if (typeof obj.error === "string" && obj.error.trim()) return obj.error.trim();
  if (obj.error && typeof obj.error === "object") {
    const inner = obj.error;
    if (typeof inner.message === "string" && inner.message.trim()) return inner.message.trim();
  }
  if (typeof obj.message === "string" && obj.message.trim()) return obj.message.trim();
  return fallback;
}
async function runSingleAIText(params) {
  const { config, systemInstruction, messages, jsonMode, timeoutMs = 9e4 } = params;
  if (config.provider === "server_gemini" || config.provider === "gemini") {
    const apiKey2 = config.provider === "gemini" ? config.apiKey?.trim() : process.env.GEMINI_API_KEY?.trim();
    if (!apiKey2) {
      throw new Error(
        config.provider === "gemini" ? "\u06A9\u0644\u06CC\u062F Gemini API \u0634\u062E\u0635\u06CC \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0622\u0646 \u0631\u0627 \u062F\u0631 \u0628\u062E\u0634 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." : "\u06A9\u0644\u06CC\u062F \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 GEMINI_API_KEY \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u062F\u0631 \u0628\u062E\u0634 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u06A9\u0644\u06CC\u062F \u0634\u062E\u0635\u06CC \u062E\u0648\u062F \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F."
      );
    }
    if (config.provider === "gemini") {
      validateApiKeyMatchesProvider("gemini", apiKey2);
    }
    const ai = new GoogleGenAI({
      apiKey: apiKey2,
      httpOptions: {
        timeout: Math.max(1e4, timeoutMs),
        ...config.provider === "server_gemini" ? { headers: { "User-Agent": "aistudio-build" } } : {}
      }
    });
    const explicitModel = config.model?.trim() || "";
    let candidateModels;
    if (explicitModel) {
      candidateModels = [explicitModel];
    } else if (config.provider === "server_gemini") {
      candidateModels = Date.now() < serverPrimaryCooldownUntil ? [SERVER_GEMINI_FALLBACK, SERVER_GEMINI_PRIMARY] : [SERVER_GEMINI_PRIMARY, SERVER_GEMINI_FALLBACK];
    } else {
      candidateModels = [PERSONAL_GEMINI_DEFAULT, PERSONAL_GEMINI_FALLBACK];
    }
    const normalizedMessages2 = messages.map((m) => ({
      role: m.role,
      content: String(m.content || ""),
      attachments: sanitizeAttachments(m.attachments)
    }));
    const hasMediaAttachment = normalizedMessages2.some(
      (m) => m.attachments.some((a) => a.kind === "image" || a.kind === "pdf")
    );
    const conversationText = normalizedMessages2.map((m) => {
      const text = buildTextWithTextAttachments(m.content, m.attachments);
      const mediaNote = m.attachments.filter((a) => a.kind === "image" || a.kind === "pdf").map((a) => `[\u067E\u06CC\u0648\u0633\u062A ${a.kind === "image" ? "\u062A\u0635\u0648\u06CC\u0631" : "PDF"}: ${a.name}]`).join(" ");
      return `${m.role === "user" ? "\u06A9\u0627\u0631\u0628\u0631" : "\u062F\u0633\u062A\u06CC\u0627\u0631"}:
${[text, mediaNote].filter(Boolean).join("\n")}`;
    }).join("\n\n---\n\n");
    let geminiInput = conversationText;
    if (hasMediaAttachment) {
      const blocks = [{ type: "text", text: conversationText }];
      const mediaItems = [];
      for (let i = normalizedMessages2.length - 1; i >= 0 && mediaItems.length < 30; i--) {
        const m = normalizedMessages2[i];
        for (let j = m.attachments.length - 1; j >= 0 && mediaItems.length < 30; j--) {
          const att = m.attachments[j];
          if ((att.kind === "image" || att.kind === "pdf") && att.data) {
            mediaItems.unshift(att);
          }
        }
      }
      mediaItems.forEach((att, idx) => {
        if (!att.data) return;
        const label = `[${att.kind === "image" ? "\u062A\u0635\u0648\u06CC\u0631" : "PDF"} \u0634\u0645\u0627\u0631\u0647 ${idx + 1}: ${att.name}]`;
        blocks.push({ type: "text", text: label });
        if (att.kind === "image") {
          blocks.push({ type: "image", mime_type: att.mimeType, data: att.data });
        } else if (att.kind === "pdf") {
          blocks.push({ type: "document", mime_type: "application/pdf", data: att.data });
        }
      });
      geminiInput = blocks;
    }
    let lastError = null;
    for (let i = 0; i < candidateModels.length; i++) {
      const modelName = candidateModels[i];
      for (let transientAttempt = 0; transientAttempt < 3; transientAttempt++) {
        try {
          const interaction = await withTimeout(
            ai.interactions.create({
              model: modelName,
              system_instruction: systemInstruction,
              input: geminiInput,
              store: false,
              ...jsonMode ? {
                response_format: {
                  type: "text",
                  mime_type: "application/json"
                }
              } : {}
            }),
            timeoutMs,
            modelName
          );
          const text = extractGeminiOutputText(interaction);
          if (!text) {
            throw new Error("\u067E\u0627\u0633\u062E \u062E\u0627\u0644\u06CC \u0627\u0632 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F.");
          }
          return text;
        } catch (err) {
          lastError = err;
          if (transientAttempt < 2 && (isBurstRateLimitError(err) || isTransientServerError(err))) {
            await sleepMs(1e3 * (transientAttempt + 1));
            continue;
          }
          const canRetry = i < candidateModels.length - 1 && isRetryableGeminiError(err);
          if (canRetry) {
            if (config.provider === "server_gemini" && modelName === SERVER_GEMINI_PRIMARY) {
              serverPrimaryCooldownUntil = Date.now() + 15 * 1e3;
            }
            break;
          }
          throw formatProviderError(config.provider, modelName, err);
        }
      }
    }
    throw formatProviderError(
      config.provider,
      candidateModels[candidateModels.length - 1],
      lastError
    );
  }
  const normalizedMessages = messages.map((m) => ({
    role: m.role,
    content: String(m.content || ""),
    attachments: sanitizeAttachments(m.attachments)
  }));
  if (config.provider === "anthropic") {
    const apiKey2 = config.apiKey?.trim();
    if (!apiKey2) {
      throw new Error("\u06A9\u0644\u06CC\u062F API \u0622\u0646\u062A\u0631\u0648\u067E\u06CC\u06A9 (Claude) \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
    }
    validateApiKeyMatchesProvider("anthropic", apiKey2);
    const model2 = config.model?.trim() || ANTHROPIC_DEFAULT_MODEL;
    const anthropicMessages = normalizedMessages.map((m) => {
      const hasBinary = m.attachments.some((a) => (a.kind === "image" || a.kind === "pdf") && a.data);
      const text = buildTextWithTextAttachments(m.content, m.attachments);
      if (!hasBinary || m.role !== "user") {
        return { role: m.role, content: text };
      }
      const contentBlocks = [];
      let mediaIdx = 0;
      for (const att of m.attachments) {
        if (att.kind === "image" && att.data) {
          mediaIdx += 1;
          contentBlocks.push({ type: "text", text: `[\u062A\u0635\u0648\u06CC\u0631 \u0634\u0645\u0627\u0631\u0647 ${mediaIdx}: ${att.name}]` });
          contentBlocks.push({
            type: "image",
            source: { type: "base64", media_type: att.mimeType, data: att.data }
          });
        } else if (att.kind === "pdf" && att.data) {
          mediaIdx += 1;
          contentBlocks.push({ type: "text", text: `[PDF \u0634\u0645\u0627\u0631\u0647 ${mediaIdx}: ${att.name}]` });
          contentBlocks.push({
            type: "document",
            source: { type: "base64", media_type: "application/pdf", data: att.data }
          });
        }
      }
      contentBlocks.push({ type: "text", text });
      return { role: m.role, content: contentBlocks };
    });
    const callAnthropic = async (maxTokens2) => {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey2,
          "anthropic-version": "2023-06-01"
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model: model2,
          max_tokens: maxTokens2,
          system: systemInstruction,
          messages: anthropicMessages
        })
      });
      const data = await res.json().catch(() => ({}));
      return { res, data };
    };
    let maxTokens = 16384;
    let lastAnthropicErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { res, data } = await callAnthropic(maxTokens);
      if (res.ok) {
        const text = (data.content || []).filter((c) => c.type === "text" && c.text).map((c) => c.text).join("").trim();
        if (!text) throw new Error("\u067E\u0627\u0633\u062E \u062E\u0627\u0644\u06CC \u0627\u0632 Claude \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F.");
        return text;
      }
      const rawMsg = extractErrorMessageFromJson(data, `\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 Claude (${res.status})`);
      if (res.status === 400 && maxTokens > 8192 && rawMsg.toLowerCase().includes("max_tokens")) {
        maxTokens = 8192;
        continue;
      }
      const wrapped = Object.assign(new Error(`${res.status} ${rawMsg}`), { statusCode: res.status });
      lastAnthropicErr = formatProviderError("anthropic", model2, wrapped);
      if (attempt < 2 && (res.status === 429 || res.status === 529 || res.status === 503 || res.status === 502) && !isHardQuotaOrBillingError(wrapped)) {
        const waitMs = parseRetryAfterMs(res.headers.get("retry-after")) || 1200 * (attempt + 1);
        await sleepMs(waitMs);
        continue;
      }
      throw lastAnthropicErr;
    }
    throw lastAnthropicErr || new Error("\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 Claude.");
  }
  const apiKey = config.apiKey?.trim();
  if (!apiKey) {
    throw new Error("\u06A9\u0644\u06CC\u062F API \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  if (config.provider === "openai") {
    validateApiKeyMatchesProvider("openai", apiKey);
  }
  const base = config.provider === "openai" ? "https://api.openai.com/v1" : validateCustomBaseUrl(config.baseUrl);
  if (config.provider === "custom") {
    await validateSafePublicUrl(base);
  }
  const endpoint = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
  const knownPresetModel = base.includes("api.groq.com") ? "openai/gpt-oss-120b" : base.includes("openrouter.ai") ? "openrouter/free" : base.includes("api.deepseek.com") ? "deepseek-flash" : base.includes("ai-gateway.vercel.sh") ? "openai/gpt-oss-120b" : base.includes("api.cerebras.ai") ? "gpt-oss-120b" : base.includes("api.sambanova.ai") ? "gpt-oss-120b" : base.includes("freemodel.in") ? "gpt-6-luna" : base.includes("api.openai.com") ? OPENAI_DEFAULT_MODEL : "";
  let discoveredCustomModels = [];
  if (!config.model?.trim() && !knownPresetModel && config.provider === "custom") {
    discoveredCustomModels = await discoverOpenAICompatibleModels(base, apiKey, 5e3);
  }
  const model = config.model?.trim() || knownPresetModel || discoveredCustomModels[0] || OPENAI_DEFAULT_MODEL;
  const modelCandidates = (() => {
    const out = [];
    const add = (m) => {
      if (m && !out.includes(m)) out.push(m);
    };
    const lower = model.toLowerCase();
    if (base.includes("api.groq.com")) {
      if (lower === "llama-3.3-70b-versatile" || lower === "llama-3.1-8b-instant") {
        add("openai/gpt-oss-120b");
        add("openai/gpt-oss-20b");
        add("qwen/qwen3.8-27b");
      } else {
        add(model);
        add("openai/gpt-oss-120b");
        add("openai/gpt-oss-20b");
        add("qwen/qwen3.8-27b");
      }
      return out;
    }
    if (base.includes("openrouter.ai")) {
      if (lower === "google/gemini-2.0-flash-exp:free") {
        add("openrouter/free");
      } else {
        add(model);
        add("openrouter/free");
      }
      return out;
    }
    if (base.includes("api.deepseek.com")) {
      if (lower === "deepseek-chat" || lower === "deepseek-reasoner") {
        add("deepseek-flash");
        add("deepseek-v4-pro");
        add(model);
      } else {
        add(model);
        add("deepseek-flash");
        add("deepseek-v4-pro");
      }
      return out;
    }
    if (base.includes("ai-gateway.vercel.sh")) {
      add(model);
      add("openai/gpt-oss-120b");
      add("google/gemini-3.5-flash-lite");
      return out;
    }
    if (base.includes("api.cerebras.ai")) {
      add(model);
      add("gpt-oss-120b");
      add("qwen-3.8-27b");
      add("inkling-2-small");
      return out;
    }
    if (base.includes("api.sambanova.ai")) {
      add(model);
      add("gpt-oss-120b");
      add("gemma-4-31B-it");
      add("GLM-5.3");
      return out;
    }
    if (base.includes("freemodel.in")) {
      add(model);
      add("gpt-6-luna");
      add("deepseek-v4-flash");
      add("glm-5.3-flash");
      return out;
    }
    if (base.includes("api.openai.com")) {
      add(model);
      add("gpt-6-luna");
      add("gpt-5.4-mini");
      add("gpt-6.1-sol");
      return out;
    }
    add(model);
    for (const dm of discoveredCustomModels) {
      add(dm);
    }
    return out;
  })();
  const openAIMessages = normalizedMessages.map((m) => {
    const images = m.attachments.filter((a) => a.kind === "image" && a.data);
    const pdfNotes = m.attachments.filter((a) => a.kind === "pdf").map((a) => `[\u0641\u0627\u06CC\u0644 PDF \u067E\u06CC\u0648\u0633\u062A\u200C\u0634\u062F\u0647: ${a.name} \u2014 \u0628\u0631\u0627\u06CC \u062E\u0648\u0627\u0646\u062F\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645 PDF \u0627\u0632 Gemini \u06CC\u0627 Claude \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F.]`).join("\n");
    const text = [buildTextWithTextAttachments(m.content, m.attachments), pdfNotes].filter(Boolean).join("\n");
    if (images.length === 0 || m.role !== "user") {
      return { role: m.role, content: text };
    }
    return {
      role: m.role,
      content: [
        { type: "text", text },
        ...images.flatMap((img, idx) => [
          { type: "text", text: `[\u062A\u0635\u0648\u06CC\u0631 \u0634\u0645\u0627\u0631\u0647 ${idx + 1}: ${img.name}]` },
          {
            type: "image_url",
            image_url: { url: `data:${img.mimeType};base64,${img.data}`, detail: "high" }
          }
        ])
      ]
    };
  });
  const openAITextOnlyMessages = normalizedMessages.map((m) => {
    const imgNotes = m.attachments.filter((a) => a.kind === "image").map((a) => `[\u062A\u0635\u0648\u06CC\u0631 \u067E\u06CC\u0648\u0633\u062A\u200C\u0634\u062F\u0647 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0628\u0631: ${a.name}]`).join("\n");
    const pdfNotes = m.attachments.filter((a) => a.kind === "pdf").map((a) => `[\u0641\u0627\u06CC\u0644 PDF \u067E\u06CC\u0648\u0633\u062A\u200C\u0634\u062F\u0647: ${a.name}]`).join("\n");
    const text = [buildTextWithTextAttachments(m.content, m.attachments), imgNotes, pdfNotes].filter(Boolean).join("\n");
    return { role: m.role, content: text };
  });
  const hasAnyImageBlock = normalizedMessages.some(
    (m) => m.role === "user" && m.attachments.some((a) => a.kind === "image" && a.data)
  );
  const callOpenAICompatible = async (candidateModel, useJsonFormat, forceTextOnly = false) => {
    const res = await fetch(endpoint, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model: candidateModel,
        messages: [
          { role: "system", content: systemInstruction },
          ...forceTextOnly ? openAITextOnlyMessages : openAIMessages
        ],
        ...useJsonFormat ? { response_format: { type: "json_object" } } : {}
      })
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  };
  let lastModelErr = null;
  for (let i = 0; i < modelCandidates.length; i++) {
    const candidateModel = modelCandidates[i];
    for (let attempt = 0; attempt < 3; attempt++) {
      let useTextOnlyFallback = false;
      let { res, data } = await callOpenAICompatible(candidateModel, Boolean(jsonMode), false);
      if (!res.ok && hasAnyImageBlock && (res.status === 400 || res.status === 422)) {
        const msg = extractErrorMessageFromJson(data, "").toLowerCase();
        if (msg.includes("image") || msg.includes("vision") || msg.includes("multimodal") || msg.includes("content must be a string") || msg.includes("must be string") || msg.includes("image_url") || msg.includes("array")) {
          useTextOnlyFallback = true;
          ({ res, data } = await callOpenAICompatible(candidateModel, Boolean(jsonMode), true));
        }
      }
      if (!res.ok && jsonMode && (res.status === 400 || res.status === 422)) {
        const msg = extractErrorMessageFromJson(data, "").toLowerCase();
        if (msg.includes("response_format") || msg.includes("json_object") || msg.includes("json mode") || msg.includes("structured") || msg.includes("not supported")) {
          ({ res, data } = await callOpenAICompatible(candidateModel, false, useTextOnlyFallback));
        }
      }
      if (res.ok) {
        const text = data.choices?.[0]?.message?.content?.trim();
        if (!text) throw new Error("\u067E\u0627\u0633\u062E \u062E\u0627\u0644\u06CC \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F.");
        return text;
      }
      const rawMsg = extractErrorMessageFromJson(data, `\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC (${res.status})`);
      const lowerErr = rawMsg.toLowerCase();
      const wrapped = Object.assign(new Error(`${res.status} ${rawMsg}`), { statusCode: res.status });
      lastModelErr = formatProviderError(config.provider, candidateModel, wrapped);
      if (attempt < 2 && (res.status === 429 || res.status === 503 || res.status === 502 || res.status === 504) && !isHardQuotaOrBillingError(wrapped)) {
        const waitMs = parseRetryAfterMs(res.headers.get("retry-after")) || 1200 * (attempt + 1);
        await sleepMs(waitMs);
        continue;
      }
      const isModelError = res.status === 404 || lowerErr.includes("decommission") || lowerErr.includes("deprecated") || lowerErr.includes("model_not_found") || lowerErr.includes("no endpoints found") || lowerErr.includes("does not exist") || lowerErr.includes("invalid model") || res.status === 400 && lowerErr.includes("model");
      if (isModelError && i < modelCandidates.length - 1) {
        break;
      }
      throw lastModelErr;
    }
  }
  throw lastModelErr instanceof Error ? lastModelErr : new Error("\u067E\u0627\u0633\u062E \u0645\u0639\u062A\u0628\u0631\u06CC \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
}
function buildProviderCandidates(config) {
  const candidates = [];
  const seen = /* @__PURE__ */ new Set();
  const pushUnique = (label, cfg) => {
    const keySig = cfg.provider === "server_gemini" ? `server_gemini::${cfg.model || "default"}` : `${cfg.provider}::${cfg.baseUrl || ""}::${cfg.model || ""}::${(cfg.apiKey || "").slice(0, 12)}::${(cfg.apiKey || "").slice(-4)}`;
    if (seen.has(keySig)) return;
    seen.add(keySig);
    candidates.push({ label, cfg: { ...cfg, keyPool: void 0 } });
  };
  const pool = config.keyPool || [];
  const profile = config.taskProfile || "simple";
  const imageOnlyKeySigs = /* @__PURE__ */ new Set();
  const imageOnlyRawKeys = /* @__PURE__ */ new Set();
  const allKnownPool = [...pool, ...config.imageKeyPool || []];
  for (const item of allKnownPool) {
    const trimmedItemKey = item.apiKey?.trim() || "";
    if (trimmedItemKey && isKeyImageOnly(item)) {
      imageOnlyKeySigs.add(`${item.provider}::${trimmedItemKey}`);
      if (trimmedItemKey.length >= 12) {
        imageOnlyRawKeys.add(trimmedItemKey);
      }
    }
  }
  const trimmedActiveKey = config.apiKey?.trim() || "";
  const activeIsImageOnly = config.provider !== "server_gemini" && Boolean(trimmedActiveKey) && (imageOnlyKeySigs.has(`${config.provider}::${trimmedActiveKey}`) || imageOnlyRawKeys.has(trimmedActiveKey));
  const textPool = pool.filter((k) => {
    const tk = k.apiKey?.trim() || "";
    if (!tk) return false;
    if (isKeyImageOnly(k)) return false;
    if (imageOnlyKeySigs.has(`${k.provider}::${tk}`) || imageOnlyRawKeys.has(tk)) return false;
    return true;
  });
  const matchedPool = textPool.filter((k) => isKeyEnabledForProfile(k, profile));
  const fallbackPool = textPool.filter((k) => !isKeyEnabledForProfile(k, profile));
  const pushPoolItem = (item) => {
    if (!item.apiKey) return;
    pushUnique(
      item.label || `${item.provider}${item.model ? ` / ${item.model}` : ""}`,
      {
        provider: item.provider,
        apiKey: item.apiKey,
        model: item.model,
        baseUrl: item.baseUrl
      }
    );
  };
  const pushActiveIfAllowed = () => {
    if (activeIsImageOnly) return;
    if (config.provider !== "server_gemini" && !trimmedActiveKey) return;
    pushUnique(
      config.provider === "server_gemini" ? "Gemini (\u067E\u06CC\u0634\u200C\u0641\u0631\u0636)" : `${config.provider}${config.model ? ` / ${config.model}` : ""}`,
      config
    );
  };
  const isSpecializedProfile = profile === "coding" || profile === "review" || profile === "roadmap" || profile === "chat";
  if (isSpecializedProfile && matchedPool.length > 0) {
    for (const item of matchedPool) {
      pushPoolItem(item);
    }
    pushActiveIfAllowed();
    for (const item of fallbackPool) {
      pushPoolItem(item);
    }
  } else {
    pushActiveIfAllowed();
    for (const item of matchedPool) {
      pushPoolItem(item);
    }
    for (const item of fallbackPool) {
      pushPoolItem(item);
    }
  }
  if (config.provider !== "server_gemini" && process.env.GEMINI_API_KEY?.trim()) {
    pushUnique("Gemini (\u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0633\u0631\u0648\u0631)", { provider: "server_gemini" });
  }
  return orderCandidatesByHealth(candidates);
}
async function runAITextWithMeta(params) {
  if (params.disableFallback) {
    const label = params.config.provider === "server_gemini" ? "Gemini (\u067E\u06CC\u0634\u200C\u0641\u0631\u0636)" : `${params.config.provider}${params.config.model ? ` / ${params.config.model}` : ""}`;
    const text = await runSingleAIText({
      config: { ...params.config, keyPool: void 0 },
      systemInstruction: params.systemInstruction,
      messages: params.messages,
      jsonMode: params.jsonMode,
      timeoutMs: params.timeoutMs
    });
    clearCandidateCooldown(params.config);
    return { text, modelsUsed: [label], attempts: [{ label, ok: true }] };
  }
  const candidates = buildProviderCandidates(params.config);
  if (candidates.length === 0) {
    const hasOnlyImageKeys = (params.config.imageKeyPool || []).some((k) => k.apiKey?.trim() && isKeyImageOnly(k)) || (params.config.keyPool || []).some((k) => k.apiKey?.trim() && isKeyImageOnly(k));
    if (hasOnlyImageKeys) {
      throw new Error(
        "\u06A9\u0644\u06CC\u062F(\u0647\u0627\u06CC) \u0641\u0639\u0644\u06CC \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u062A\u0648\u0644\u06CC\u062F \u062A\u0635\u0648\u06CC\u0631 \u062A\u0646\u0638\u06CC\u0645 \u0634\u062F\u0647\u200C\u0627\u0646\u062F \u0648 \u062F\u0631 \u0686\u062A \u0648 \u06A9\u0627\u0631\u0647\u0627\u06CC \u0645\u062A\u0646\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0646\u0645\u06CC\u200C\u0634\u0648\u0646\u062F. \u06CC\u06A9 \u06A9\u0644\u06CC\u062F \u0645\u062A\u0646\u06CC \u062F\u06CC\u06AF\u0631 \u0628\u0631\u0627\u06CC \u0686\u062A/\u06A9\u062F\u0646\u0648\u06CC\u0633\u06CC \u062F\u0631 \u0627\u0633\u062A\u062E\u0631 \u06A9\u0644\u06CC\u062F\u0647\u0627 \u0627\u0636\u0627\u0641\u0647 \u06CC\u0627 \u0641\u0639\u0627\u0644 \u06A9\u0646\u06CC\u062F."
      );
    }
    throw new Error("\u0647\u06CC\u0686 \u06A9\u0644\u06CC\u062F \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0641\u0639\u0627\u0644\u06CC \u0628\u0631\u0627\u06CC \u067E\u0627\u0633\u062E \u0645\u062A\u0646\u06CC \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  const attempts = [];
  const requestedParallel = params.config.parallelKeyCount !== void 0 ? normalizeParallelKeyCount(params.config.parallelKeyCount, 2) : 3;
  const useCouncil = params.allowCouncil === true && params.config.multiModelMode === "synthesize" && requestedParallel >= 2 && candidates.length >= 2;
  if (useCouncil) {
    const targetSuccesses = Math.min(requestedParallel, candidates.length);
    const successes = [];
    let cursor = 0;
    const draftTimeout = Math.max(params.timeoutMs ?? 9e4, 9e4);
    while (successes.length < targetSuccesses && cursor < candidates.length) {
      const needed = targetSuccesses - successes.length;
      const batch = candidates.slice(cursor, cursor + needed);
      cursor += batch.length;
      const settled = await Promise.allSettled(
        batch.map(
          (entry) => runSingleAIText({
            config: entry.cfg,
            systemInstruction: params.systemInstruction,
            messages: params.messages,
            jsonMode: params.jsonMode,
            timeoutMs: draftTimeout
          }).then((text) => ({ label: entry.label, cfg: entry.cfg, text }))
        )
      );
      for (let i = 0; i < settled.length; i += 1) {
        const res = settled[i];
        const entry = batch[i];
        if (res.status === "fulfilled") {
          clearCandidateCooldown(entry.cfg);
          attempts.push({ label: entry.label, ok: true });
          successes.push(res.value);
        } else {
          markCandidateCooldown(entry.cfg, res.reason);
          const msg = res.reason instanceof Error ? res.reason.message : "\u062E\u0637\u0627";
          attempts.push({ label: entry.label, ok: false, reason: msg.slice(0, 120) });
        }
      }
    }
    if (successes.length >= 2) {
      const synthesisPrompt = [
        "\u067E\u0627\u0633\u062E\u200C\u0647\u0627\u06CC \u0632\u06CC\u0631 \u0627\u0632 \u0686\u0646\u062F \u06A9\u0644\u06CC\u062F/\u0645\u062F\u0644 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0645\u062E\u062A\u0644\u0641 \u0628\u0647 \u0635\u0648\u0631\u062A \u0647\u0645\u0632\u0645\u0627\u0646 \u062A\u0648\u0644\u06CC\u062F \u0634\u062F\u0647\u200C\u0627\u0646\u062F.",
        "\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648 \u062A\u0631\u06A9\u06CC\u0628 \u0628\u0647\u062A\u0631\u06CC\u0646 \u0646\u06A9\u0627\u062A\u060C \u062F\u0642\u06CC\u0642\u200C\u062A\u0631\u06CC\u0646 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u060C \u0648 \u062D\u0630\u0641 \u062E\u0637\u0627\u0647\u0627 \u06CC\u0627 \u062A\u0646\u0627\u0642\u0636\u200C\u0647\u0627 \u062F\u0631 **\u06CC\u06A9 \u067E\u0627\u0633\u062E \u0646\u0647\u0627\u06CC\u06CC \u06CC\u06A9\u067E\u0627\u0631\u0686\u0647 \u0648 \u0628\u0631\u062A\u0631** \u0627\u0633\u062A.",
        params.jsonMode ? "\u062E\u0631\u0648\u062C\u06CC \u0646\u0647\u0627\u06CC\u06CC \u0628\u0627\u06CC\u062F \u062F\u0642\u06CC\u0642\u0627\u064B \u0647\u0645\u0627\u0646 \u0633\u0627\u062E\u062A\u0627\u0631 JSON \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0634\u062F\u0647 \u0648 \u06A9\u0627\u0645\u0644\u0627\u064B \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F (\u0628\u062F\u0648\u0646 \u0647\u06CC\u0686 \u0645\u062A\u0646 \u0627\u0636\u0627\u0641\u0647\u200C\u0627\u06CC \u0628\u06CC\u0631\u0648\u0646 \u0627\u0632 JSON)." : "\u062E\u0631\u0648\u062C\u06CC \u0646\u0647\u0627\u06CC\u06CC \u0631\u0627 \u062A\u0645\u06CC\u0632\u060C \u062F\u0642\u06CC\u0642 \u0648 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC \u0631\u0648\u0627\u0646 \u0628\u0646\u0648\u06CC\u0633 \u0648 \u0627\u0634\u0627\u0631\u0647 \u06A9\u0646 \u0686\u0646\u062F \u062F\u06CC\u062F\u06AF\u0627\u0647 \u062A\u0631\u06A9\u06CC\u0628 \u0634\u062F\u0647\u200C\u0627\u0646\u062F.",
        ...successes.map((s, idx) => `
=== \u062F\u06CC\u062F\u06AF\u0627\u0647 ${idx + 1} (${s.label}) ===
${s.text.slice(0, 32e3)}`)
      ].join("\n");
      try {
        const synthesized = await runSingleAIText({
          config: successes[0].cfg,
          systemInstruction: params.systemInstruction,
          messages: [{ role: "user", content: synthesisPrompt }],
          jsonMode: params.jsonMode,
          timeoutMs: Math.max(params.timeoutMs ?? 9e4, 9e4)
        });
        return {
          text: synthesized,
          modelsUsed: successes.map((s) => s.label),
          attempts
        };
      } catch {
        return {
          text: successes[0].text,
          modelsUsed: [successes[0].label],
          attempts
        };
      }
    }
    if (successes.length === 1) {
      return {
        text: successes[0].text,
        modelsUsed: [successes[0].label],
        attempts
      };
    }
  }
  let lastErr = null;
  for (const entry of candidates) {
    try {
      const text = await runSingleAIText({
        config: entry.cfg,
        systemInstruction: params.systemInstruction,
        messages: params.messages,
        jsonMode: params.jsonMode,
        timeoutMs: params.timeoutMs
      });
      clearCandidateCooldown(entry.cfg);
      attempts.push({ label: entry.label, ok: true });
      return { text, modelsUsed: [entry.label], attempts };
    } catch (err) {
      lastErr = err;
      markCandidateCooldown(entry.cfg, err);
      const msg = err instanceof Error ? err.message : "\u062E\u0637\u0627";
      attempts.push({ label: entry.label, ok: false, reason: msg.slice(0, 120) });
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("\u0647\u06CC\u0686\u200C\u06A9\u062F\u0627\u0645 \u0627\u0632 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0641\u0639\u0627\u0644 \u067E\u0627\u0633\u062E \u0646\u062F\u0627\u062F\u0646\u062F.");
}
async function runAIText(params) {
  const res = await runAITextWithMeta(params);
  return res.text;
}
var NON_CHAT_MODEL_RE = /(embed|rerank|whisper|transcribe|tts|speech|dall-e|imagen|flux|stable-diffusion|moderation|babbage|davinci|omni-moderation|audio-preview|realtime)/i;
var FREE_MODEL_ID_RE = /(:free$|-free$|\/free$|\bfree\b)/i;
function isZeroPrice(val) {
  if (val === 0) return true;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return false;
    const n = Number(trimmed);
    return Number.isFinite(n) && n === 0;
  }
  return false;
}
function isFreeDiscoveredModel(entry) {
  if (entry.isFree === true || entry.free === true || entry.is_free === true) return true;
  if (String(entry.tier || "").toLowerCase() === "free") return true;
  if (String(entry.access || "").toLowerCase() === "free") return true;
  if (FREE_MODEL_ID_RE.test(entry.id)) return true;
  if (entry.pricing && isZeroPrice(entry.pricing.prompt) && isZeroPrice(entry.pricing.completion)) {
    return true;
  }
  if (entry.cost?.text?.input && entry.cost?.text?.output && isZeroPrice(entry.cost.text.input.price) && isZeroPrice(entry.cost.text.output.price)) {
    return true;
  }
  if (entry.cost && isZeroPrice(entry.cost.input) && isZeroPrice(entry.cost.output)) {
    return true;
  }
  return false;
}
function rankDiscoveredModels(entries, maxCount = 12) {
  const deduped = /* @__PURE__ */ new Map();
  for (const raw of entries) {
    const id = String(raw.id || "").trim();
    if (!id) continue;
    if (!deduped.has(id)) deduped.set(id, { ...raw, id });
  }
  const all = [...deduped.values()];
  const chatOnly = all.filter((e) => !NON_CHAT_MODEL_RE.test(e.id));
  const pool = chatOnly.length > 0 ? chatOnly : all;
  const score = (e) => {
    const l = e.id.toLowerCase();
    const free = isFreeDiscoveredModel(e);
    const speedRank = l.includes("flash") && !l.includes("image") || l.includes("mini") || l.includes("lite") ? 0 : l.includes("deepseek") || l.includes("mimo") || l.includes("qwen") || l.includes("gemini") || l.includes("kimi") || l.includes("glm") ? 1 : l.includes("gpt-") || l.includes("claude") || l.includes("llama") || l.includes("mistral") ? 2 : 5;
    if (free) return [0, speedRank];
    if (l.includes("flash") && !l.includes("image")) return [1, speedRank];
    if (l.includes("mini") || l.includes("small") || l.includes("nano") || l.includes("lite")) return [2, speedRank];
    if (l.includes("gpt-") || l.includes("gemini") || l.includes("claude") || l.includes("deepseek")) return [3, speedRank];
    if (l.includes("llama") || l.includes("qwen") || l.includes("mistral") || l.includes("glm")) return [4, speedRank];
    return [10, speedRank];
  };
  return [...pool].sort((a, b) => {
    const [sa1, sa2] = score(a);
    const [sb1, sb2] = score(b);
    return sa1 !== sb1 ? sa1 - sb1 : sa2 - sb2;
  }).slice(0, maxCount).map((e) => e.id);
}
var MAX_DISCOVERED_MODELS = 500;
async function discoverOpenAICompatibleModelsWithMeta(baseUrl, apiKey, timeoutMs = 7e3) {
  const root = baseUrl.replace(/\/chat\/completions\/?$/i, "").replace(/\/+$/, "");
  try {
    const headers = {};
    if (apiKey.trim()) {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }
    const res = await fetch(`${root}/models`, {
      method: "GET",
      redirect: "manual",
      headers,
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) {
      return {
        models: [],
        freeModels: [],
        totalCount: 0,
        alternateBaseUrls: [],
        statusCode: res.status
      };
    }
    const json = await res.json().catch(() => null);
    const rawList = [];
    if (Array.isArray(json)) {
      for (const item of json) {
        if (item && typeof item === "object") rawList.push(item);
      }
    } else if (json && typeof json === "object") {
      const obj = json;
      const arr = Array.isArray(obj.data) ? obj.data : Array.isArray(obj.models) ? obj.models : [];
      for (const item of arr) {
        if (item && typeof item === "object") rawList.push(item);
      }
    }
    const entries = [];
    const altUrls = /* @__PURE__ */ new Set();
    const freeIds = /* @__PURE__ */ new Set();
    for (const item of rawList) {
      const id = typeof item.id === "string" ? item.id.trim() : typeof item.name === "string" ? item.name.trim() : "";
      if (!id) continue;
      const apiMeta = item.api;
      const chatBase = apiMeta?.["chat-completions"]?.base_url;
      if (typeof chatBase === "string" && /^https:\/\//i.test(chatBase)) {
        altUrls.add(chatBase.trim().replace(/\/+$/, ""));
      }
      const entry = {
        id,
        free: item.free === true || item.free_tier === true,
        is_free: item.is_free === true,
        isFree: item.isFree === true,
        tier: typeof item.tier === "string" ? item.tier : void 0,
        access: typeof item.access === "string" ? item.access : void 0,
        pricing: item.pricing && typeof item.pricing === "object" ? item.pricing : void 0,
        cost: item.cost && typeof item.cost === "object" ? item.cost : void 0
      };
      if (isFreeDiscoveredModel(entry)) {
        freeIds.add(id);
      }
      entries.push(entry);
    }
    const rankedAll = rankDiscoveredModels(entries, MAX_DISCOVERED_MODELS);
    const freeModels = rankedAll.filter((id) => freeIds.has(id));
    return {
      models: rankedAll,
      freeModels,
      totalCount: entries.length,
      alternateBaseUrls: [...altUrls],
      statusCode: res.status
    };
  } catch {
    return { models: [], freeModels: [], totalCount: 0, alternateBaseUrls: [] };
  }
}
async function discoverOpenAICompatibleModels(baseUrl, apiKey, timeoutMs = 6e3) {
  const res = await discoverOpenAICompatibleModelsWithMeta(baseUrl, apiKey, timeoutMs);
  return res.models.slice(0, 12);
}
async function syncCustomProviderModels(config) {
  if (config.provider !== "custom" && config.provider !== "openai") {
    throw new Error("\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0641\u0647\u0631\u0633\u062A \u0645\u062F\u0644\u200C\u0647\u0627 \u0628\u0631\u0627\u06CC \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627\u06CC \u0633\u0627\u0632\u06AF\u0627\u0631 \u0628\u0627 OpenAI \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0627\u0633\u062A.");
  }
  const apiKey = config.apiKey?.trim() || "";
  if (!apiKey) {
    throw new Error("\u06A9\u0644\u06CC\u062F API \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  const rawBaseUrl = config.provider === "openai" ? "https://api.openai.com/v1" : (config.baseUrl || "").trim();
  if (!rawBaseUrl) {
    throw new Error("\u0622\u062F\u0631\u0633 Base URL \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  const baseCandidates = config.provider === "openai" ? ["https://api.openai.com/v1"] : buildCustomBaseUrlCandidates(rawBaseUrl);
  let lastStatus;
  let lastCandidate = baseCandidates[0];
  for (let cIdx = 0; cIdx < baseCandidates.length; cIdx += 1) {
    const candidate = baseCandidates[cIdx];
    lastCandidate = candidate;
    try {
      await validateSafePublicUrl(candidate);
    } catch (ssrfErr) {
      if (cIdx === 0) throw ssrfErr;
      continue;
    }
    const discovery = await discoverOpenAICompatibleModelsWithMeta(candidate, apiKey, 9e3);
    if (discovery.models.length > 0) {
      return {
        ok: true,
        baseUrlUsed: candidate,
        models: discovery.models,
        freeModels: discovery.freeModels,
        totalCount: discovery.totalCount || discovery.models.length
      };
    }
    if (discovery.statusCode) {
      lastStatus = discovery.statusCode;
      if (discovery.statusCode === 401 || discovery.statusCode === 403) {
        if (/\/v1(\/|$)/i.test(candidate) || cIdx === baseCandidates.length - 1) {
          throw new Error(
            `\u06A9\u0644\u06CC\u062F API \u062A\u0648\u0633\u0637 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631 ${candidate} \u0631\u062F \u0634\u062F (\u06A9\u062F ${discovery.statusCode}). \u06A9\u0644\u06CC\u062F \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.`
          );
        }
      }
    }
  }
  if (lastStatus) {
    throw new Error(
      `\u0641\u0647\u0631\u0633\u062A \u0645\u062F\u0644\u200C\u0647\u0627 \u0627\u0632 ${lastCandidate}/models \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F (\u06A9\u062F ${lastStatus}). \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u0646\u0627\u0645 \u0645\u062F\u0644 \u0631\u0627 \u062F\u0633\u062A\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.`
    );
  }
  throw new Error(
    `\u0633\u0631\u0648\u06CC\u0633 ${lastCandidate} \u0641\u0647\u0631\u0633\u062A \u0645\u062F\u0644\u06CC \u062F\u0631 \u0645\u0633\u06CC\u0631 /models \u0628\u0631\u0646\u06AF\u0631\u062F\u0627\u0646\u062F. \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u0646\u0627\u0645 \u0645\u062F\u0644 \u0631\u0627 \u062F\u0633\u062A\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.`
  );
}
var MAX_PRUNE_MODELS_BATCH = 150;
var PRUNE_CONCURRENCY = 6;
async function probeOpenAICompatibleModel(baseUrl, apiKey, modelId, timeoutMs = 9e3) {
  const endpoint = baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const doPost = async (withMaxTokens) => {
    const body = {
      model: modelId,
      messages: [{ role: "user", content: "ok" }]
    };
    if (withMaxTokens) body.max_tokens = 4;
    return fetch(endpoint, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
  };
  try {
    let res = await doPost(true);
    if (res.status === 400) {
      const firstBody = await res.json().catch(() => null);
      const msg = extractErrorMessageFromJson(firstBody, "").toLowerCase();
      if (msg.includes("max_tokens") || msg.includes("max_completion_tokens")) {
        res = await doPost(false);
      } else {
        return {
          status: "failed",
          statusCode: 400,
          reason: extractErrorMessageFromJson(firstBody, "HTTP 400").slice(0, 120)
        };
      }
    }
    if (res.status === 429) {
      return { status: "rate_limited", statusCode: 429, reason: "HTTP 429 (\u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u0645\u0648\u0642\u062A)" };
    }
    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      const errText = extractErrorMessageFromJson(errBody, `HTTP ${res.status}`);
      return {
        status: "failed",
        statusCode: res.status,
        reason: `HTTP ${res.status}: ${errText}`.slice(0, 140)
      };
    }
    const data = await res.json().catch(() => null);
    if (data && Array.isArray(data.choices) && data.choices.length > 0) {
      return { status: "working", statusCode: res.status };
    }
    return { status: "failed", statusCode: res.status, reason: "\u067E\u0627\u0633\u062E \u062E\u0627\u0644\u06CC \u0627\u0632 \u0645\u062F\u0644" };
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      status: "failed",
      reason: isTimeout ? "\u0632\u0645\u0627\u0646 \u067E\u0627\u0633\u062E \u062A\u0645\u0627\u0645 \u0634\u062F (Timeout)" : err instanceof Error ? err.message.slice(0, 100) : "\u062E\u0637\u0627\u06CC \u0634\u0628\u06A9\u0647"
    };
  }
}
async function pruneWorkingModels(config, requestedModels) {
  if (config.provider !== "custom" && config.provider !== "openai") {
    const single = await testAIConnectionWithDetails(config);
    const activeModel = single.modelUsed || config.model?.trim() || "";
    return {
      ok: true,
      baseUrlUsed: single.baseUrlUsed || "",
      testedCount: 1,
      workingModels: activeModel ? [activeModel] : [],
      rateLimitedModels: [],
      removedModels: [],
      allFailed: false
    };
  }
  const apiKey = config.apiKey?.trim() || "";
  if (!apiKey) {
    throw new Error("\u06A9\u0644\u06CC\u062F API \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  const rawBaseUrl = config.provider === "openai" ? "https://api.openai.com/v1" : (config.baseUrl || "").trim();
  if (!rawBaseUrl) {
    throw new Error("\u0622\u062F\u0631\u0633 Base URL \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  let baseUrlUsed = config.provider === "openai" ? "https://api.openai.com/v1" : buildCustomBaseUrlCandidates(rawBaseUrl)[0];
  await validateSafePublicUrl(baseUrlUsed);
  let candidates = Array.isArray(requestedModels) ? [...new Set(requestedModels.map((m) => String(m || "").trim()).filter(Boolean))] : [];
  if (candidates.length === 0) {
    const synced = await syncCustomProviderModels(config);
    baseUrlUsed = synced.baseUrlUsed;
    candidates = synced.models;
  }
  if (candidates.length === 0) {
    throw new Error("\u0645\u062F\u0644\u06CC \u0628\u0631\u0627\u06CC \u062A\u0633\u062A \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
  }
  candidates = candidates.slice(0, MAX_PRUNE_MODELS_BATCH);
  const workingModels = [];
  const rateLimitedModels = [];
  const removedModels = [];
  let sawInvalidKeyAuth = false;
  let invalidKeyMsg = "";
  for (let start = 0; start < candidates.length; start += PRUNE_CONCURRENCY) {
    const wave = candidates.slice(start, start + PRUNE_CONCURRENCY);
    const results = await Promise.all(
      wave.map(async (modelId) => ({
        modelId,
        outcome: await probeOpenAICompatibleModel(baseUrlUsed, apiKey, modelId)
      }))
    );
    let waveAll401 = results.length > 0;
    for (const { modelId, outcome } of results) {
      if (outcome.status === "working") {
        workingModels.push(modelId);
        waveAll401 = false;
      } else if (outcome.status === "rate_limited") {
        rateLimitedModels.push(modelId);
        waveAll401 = false;
      } else {
        if (outcome.statusCode !== 401) waveAll401 = false;
        removedModels.push({
          id: modelId,
          ...outcome.statusCode ? { statusCode: outcome.statusCode } : {},
          reason: outcome.reason || "\u067E\u0627\u0633\u062E \u0646\u0627\u0645\u0648\u0641\u0642"
        });
        if (outcome.statusCode === 401 && !invalidKeyMsg) {
          invalidKeyMsg = outcome.reason || "\u06A9\u0644\u06CC\u062F API \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A (401).";
        }
      }
    }
    if (start === 0 && waveAll401) {
      sawInvalidKeyAuth = true;
      break;
    }
  }
  if (sawInvalidKeyAuth) {
    throw new Error(`\u06A9\u0644\u06CC\u062F API \u062A\u0648\u0633\u0637 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631 ${baseUrlUsed} \u0631\u062F \u0634\u062F (401). ${invalidKeyMsg}`);
  }
  const allFailed = workingModels.length === 0 && rateLimitedModels.length === 0;
  const primaryError = allFailed ? removedModels[0]?.reason || "\u0647\u06CC\u0686\u200C\u06A9\u062F\u0627\u0645 \u0627\u0632 \u0645\u062F\u0644\u200C\u0647\u0627 \u067E\u0627\u0633\u062E \u0645\u0639\u062A\u0628\u0631\u06CC \u0646\u062F\u0627\u062F\u0646\u062F." : void 0;
  return {
    ok: true,
    baseUrlUsed,
    testedCount: workingModels.length + rateLimitedModels.length + removedModels.length,
    workingModels,
    rateLimitedModels,
    removedModels,
    allFailed,
    ...primaryError ? { primaryError } : {}
  };
}
var AIConnectionTestError = class extends Error {
  constructor(message, suggestedModels, meta) {
    super(message);
    this.name = "AIConnectionTestError";
    if (suggestedModels && suggestedModels.length > 0) {
      this.suggestedModels = suggestedModels;
    }
    if (meta?.discoveredModels && meta.discoveredModels.length > 0) {
      this.discoveredModels = meta.discoveredModels;
    }
    if (meta?.freeModels && meta.freeModels.length > 0) {
      this.freeModels = meta.freeModels;
    }
    if (meta?.totalModelsCount && meta.totalModelsCount > 0) {
      this.totalModelsCount = meta.totalModelsCount;
    }
    if (meta?.baseUrlUsed) {
      this.baseUrlUsed = meta.baseUrlUsed;
    }
  }
};
function buildCustomBaseUrlCandidates(rawUrl) {
  const normalized = validateCustomBaseUrl(rawUrl);
  const out = [normalized];
  const push = (candidate) => {
    const clean = candidate.replace(/\/+$/, "");
    if (clean && !out.includes(clean)) out.push(clean);
  };
  try {
    const parsed = new URL(normalized);
    const pathname = parsed.pathname.replace(/\/+$/, "");
    const host = parsed.hostname.toLowerCase();
    const isKnown = Boolean(findKnownGatewayByHost(host));
    if (!pathname.endsWith("/chat/completions") && !pathname.endsWith("/v1") && !pathname.includes("/v1beta") && !pathname.includes("/v2") && !pathname.includes("/openai")) {
      push(`${parsed.origin}${pathname}/v1`);
      push(`${parsed.origin}${pathname}/api/v1`);
    }
    if (!isKnown && !pathname.endsWith("/chat/completions")) {
      push(`${parsed.origin}/v1`);
      push(`${parsed.origin}/api/v1`);
      if (!host.startsWith("api.") && !host.startsWith("inference.") && !host.startsWith("ai-gateway.") && !host.startsWith("integrate.")) {
        const bareHost = host.replace(/^www\./, "");
        push(`${parsed.protocol}//api.${bareHost}/v1`);
        push(`${parsed.protocol}//api.${bareHost}/api/v1`);
      }
    }
  } catch {
  }
  return out.slice(0, 5);
}
async function testAIConnectionWithDetails(config) {
  const systemInstruction = "\u062A\u0648 \u06CC\u06A9 \u062F\u0633\u062A\u06CC\u0627\u0631 \u0641\u0646\u06CC \u0647\u0633\u062A\u06CC. \u0641\u0642\u0637 \u06CC\u06A9 \u062C\u0645\u0644\u0647 \u06A9\u0648\u062A\u0627\u0647 \u0641\u0627\u0631\u0633\u06CC \u0628\u0646\u0648\u06CC\u0633 \u06A9\u0647 \u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u0642\u0631\u0627\u0631 \u0627\u0633\u062A.";
  const messages = [{ role: "user", content: "\u062A\u0633\u062A \u0627\u062A\u0635\u0627\u0644" }];
  if (config.provider !== "custom") {
    const reply = await runAIText({
      config,
      systemInstruction,
      messages,
      timeoutMs: 2e4,
      disableFallback: true
    });
    return {
      ok: true,
      reply,
      provider: config.provider,
      ...config.model?.trim() ? { modelUsed: config.model.trim() } : {}
    };
  }
  const apiKey = config.apiKey?.trim();
  if (!apiKey) {
    throw new Error("\u06A9\u0644\u06CC\u062F API \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0644\u062E\u0648\u0627\u0647 \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  const rawBaseUrl = (config.baseUrl || "").trim();
  if (!rawBaseUrl) {
    throw new Error("\u0622\u062F\u0631\u0633 Base URL \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0644\u062E\u0648\u0627\u0647 \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  const baseCandidates = buildCustomBaseUrlCandidates(rawBaseUrl);
  let lastErr = null;
  let lastDiscoveredModels = [];
  let lastFreeModels = [];
  let lastTotalModelsCount = 0;
  let lastBaseUrlUsed;
  let sawPaymentError = false;
  const rememberDiscovery = (discovery, candidateUrl) => {
    if (discovery.models.length > 0) {
      lastDiscoveredModels = discovery.models;
      lastFreeModels = discovery.freeModels;
      lastTotalModelsCount = discovery.totalCount || discovery.models.length;
      lastBaseUrlUsed = candidateUrl;
    }
  };
  for (let cIdx = 0; cIdx < baseCandidates.length; cIdx += 1) {
    const baseUrlCandidate = baseCandidates[cIdx];
    const isPrimaryCandidate = cIdx === 0;
    try {
      await validateSafePublicUrl(baseUrlCandidate);
    } catch (ssrfErr) {
      if (isPrimaryCandidate) throw ssrfErr;
      continue;
    }
    const modelsToTry = [];
    const addModel = (m) => {
      const clean = m.trim();
      if (clean && !modelsToTry.includes(clean)) modelsToTry.push(clean);
    };
    if (config.model?.trim()) {
      addModel(config.model);
    }
    const hasHardcodedDefault = baseUrlCandidate.includes("api.groq.com") || baseUrlCandidate.includes("openrouter.ai") || baseUrlCandidate.includes("api.deepseek.com") || baseUrlCandidate.includes("ai-gateway.vercel.sh") || baseUrlCandidate.includes("api.cerebras.ai") || baseUrlCandidate.includes("api.sambanova.ai") || baseUrlCandidate.includes("freemodel.in") || baseUrlCandidate.includes("api.openai.com");
    let fetchedDiscoveryForBase = false;
    if (!config.model?.trim() && !hasHardcodedDefault) {
      fetchedDiscoveryForBase = true;
      const discovery = await discoverOpenAICompatibleModelsWithMeta(baseUrlCandidate, apiKey);
      rememberDiscovery(discovery, baseUrlCandidate);
      for (const m of discovery.models) addModel(m);
      for (const altUrl of discovery.alternateBaseUrls) {
        if (!baseCandidates.includes(altUrl) && baseCandidates.length < 7) {
          baseCandidates.push(altUrl);
        }
      }
    }
    if (modelsToTry.length === 0) {
      modelsToTry.push("");
    }
    let shouldTryNextBaseUrl = false;
    const maxAttemptsForBase = Math.min(modelsToTry.length, 10);
    for (let i = 0; i < Math.min(modelsToTry.length, maxAttemptsForBase); i += 1) {
      const candidateModel = modelsToTry[i];
      try {
        const reply = await runSingleAIText({
          config: {
            provider: "custom",
            apiKey,
            baseUrl: baseUrlCandidate,
            ...candidateModel ? { model: candidateModel } : {}
          },
          systemInstruction,
          messages,
          timeoutMs: 18e3
        });
        if (!fetchedDiscoveryForBase) {
          fetchedDiscoveryForBase = true;
          const discovery = await discoverOpenAICompatibleModelsWithMeta(baseUrlCandidate, apiKey, 5e3);
          rememberDiscovery(discovery, baseUrlCandidate);
        }
        return {
          ok: true,
          reply,
          provider: "custom",
          ...candidateModel ? { modelUsed: candidateModel } : {},
          baseUrlUsed: baseUrlCandidate,
          ...lastDiscoveredModels.length > 0 ? {
            discoveredModels: lastDiscoveredModels,
            freeModels: lastFreeModels,
            totalModelsCount: lastTotalModelsCount
          } : {}
        };
      } catch (err) {
        lastErr = err;
        lastBaseUrlUsed = baseUrlCandidate;
        const details = extractSdkErrorDetails(err);
        if (details.statusCode === 402) {
          sawPaymentError = true;
        }
        if (details.statusCode === 401 || details.statusCode === 403 || details.combinedLower.includes("invalid api key") || details.combinedLower.includes("api_key_invalid") || details.combinedLower.includes("incorrect api key")) {
          if (hasHardcodedDefault || /\/v1(\/|$)/i.test(baseUrlCandidate) || cIdx === baseCandidates.length - 1) {
            if (lastDiscoveredModels.length > 0) {
              throw new AIConnectionTestError(
                err instanceof Error ? err.message : "\u06A9\u0644\u06CC\u062F API \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.",
                lastDiscoveredModels.slice(0, 12),
                {
                  discoveredModels: lastDiscoveredModels,
                  freeModels: lastFreeModels,
                  totalModelsCount: lastTotalModelsCount,
                  baseUrlUsed: baseUrlCandidate
                }
              );
            }
            throw err;
          }
          shouldTryNextBaseUrl = true;
          break;
        }
        if (!fetchedDiscoveryForBase && i === Math.min(modelsToTry.length, maxAttemptsForBase) - 1) {
          fetchedDiscoveryForBase = true;
          const discovery = await discoverOpenAICompatibleModelsWithMeta(baseUrlCandidate, apiKey);
          rememberDiscovery(discovery, baseUrlCandidate);
          for (const m of discovery.models) addModel(m);
        }
      }
    }
    if (shouldTryNextBaseUrl) continue;
  }
  let message = lastErr instanceof Error ? lastErr.message : "\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0644\u062E\u0648\u0627\u0647 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F.";
  if (sawPaymentError && rawBaseUrl.toLowerCase().includes("tokenharbor.ai")) {
    const countNote = lastTotalModelsCount > 0 ? ` (${lastTotalModelsCount} \u0645\u062F\u0644 \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u06A9\u0634\u0641 \u0648 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F)` : "";
    message = `${message} \u0631\u0627\u0647\u0646\u0645\u0627: \u06A9\u0644\u06CC\u062F Token Harbor \u0634\u0645\u0627 \u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A${countNote}\u060C \u0627\u0645\u0627 \u0645\u062F\u0644\u200C\u0647\u0627\u06CC \u0631\u0627\u06CC\u06AF\u0627\u0646 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u062E\u0627\u0645\u0648\u0634\u200C\u0627\u0646\u062F\u061B \u062F\u0631 \u062F\u0627\u0634\u0628\u0648\u0631\u062F tokenharbor.ai \u06AF\u0632\u06CC\u0646\u0647 Free tier \u0631\u0627 \u0641\u0639\u0627\u0644 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u06CC\u06A9\u06CC \u0627\u0632 \u0645\u062F\u0644\u200C\u0647\u0627\u06CC \u0644\u06CC\u0633\u062A \u0632\u06CC\u0631 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u0648 \u062A\u0633\u062A \u06A9\u0646\u06CC\u062F.`;
  } else if (sawPaymentError && lastDiscoveredModels.length > 0) {
    message = `${message} ${lastTotalModelsCount} \u0645\u062F\u0644 \u06A9\u0634\u0641 \u0634\u062F \u2014 \u06CC\u06A9\u06CC \u0627\u0632 \u0645\u062F\u0644\u200C\u0647\u0627\u06CC \u0632\u06CC\u0631 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0631\u062F\u0647 \u0648 \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0633\u062A \u0628\u06AF\u06CC\u0631\u06CC\u062F.`;
  }
  throw new AIConnectionTestError(message, lastDiscoveredModels.slice(0, 12), {
    discoveredModels: lastDiscoveredModels,
    freeModels: lastFreeModels,
    totalModelsCount: lastTotalModelsCount,
    baseUrlUsed: lastBaseUrlUsed
  });
}
function repairInvalidJsonEscapes(input) {
  return input.replace(/\\(\\|["/bfnrt]|u[0-9a-fA-F]{4}|.)/g, (match, next) => {
    if (next === "\\" || next === '"' || next === "/" || next === "b" || next === "f" || next === "n" || next === "r" || next === "t" || next.length === 5 && next[0] === "u") {
      return match;
    }
    if (next === "`" || next === "'") {
      return next;
    }
    return `\\\\${next}`;
  });
}
function tryParseJsonCandidate(candidate) {
  const trimmed = candidate.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    const noTrailingCommas = trimmed.replace(/,\s*([}\]])/g, "$1");
    try {
      return { ok: true, value: JSON.parse(noTrailingCommas) };
    } catch {
      const repaired = repairInvalidJsonEscapes(noTrailingCommas);
      try {
        return { ok: true, value: JSON.parse(repaired) };
      } catch {
        return { ok: false };
      }
    }
  }
}
function parseJsonFromAI(rawText) {
  const cleaned = String(rawText || "").replace(/^\uFEFF/, "").trim();
  const direct = tryParseJsonCandidate(cleaned);
  if (direct.ok) return direct.value;
  const fencedMatches = [...cleaned.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (const match of fencedMatches) {
    if (!match[1]) continue;
    const attempt = tryParseJsonCandidate(match[1]);
    if (attempt.ok) return attempt.value;
  }
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const attempt = tryParseJsonCandidate(cleaned.slice(firstBrace, lastBrace + 1));
    if (attempt.ok) return attempt.value;
  }
  const firstBracket = cleaned.indexOf("[");
  const lastBracket = cleaned.lastIndexOf("]");
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    const attempt = tryParseJsonCandidate(cleaned.slice(firstBracket, lastBracket + 1));
    if (attempt.ok) return attempt.value;
  }
  throw new Error(
    "\u067E\u0627\u0633\u062E \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0633\u0627\u062E\u062A\u0627\u0631 JSON \u0645\u0639\u062A\u0628\u0631\u06CC \u0646\u062F\u0627\u0634\u062A \u06CC\u0627 \u0646\u0627\u0642\u0635 \u0642\u0637\u0639 \u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u0645\u062F\u0644 \u062F\u06CC\u06AF\u0631\u06CC \u0631\u0627 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F."
  );
}

// src/lib/server/http.ts
function readGitHubToken(headers) {
  const raw = headers.get("x-github-token");
  const cleaned = raw ? sanitizeApiKey(raw) : "";
  return cleaned || void 0;
}
function headersToRecord(headers) {
  const out = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}
function jsonError(status, err) {
  const safeStatus = typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599 ? status : 400;
  const message = err instanceof Error ? err.message : "\u062E\u0637\u0627\u06CC \u063A\u06CC\u0631\u0645\u0646\u062A\u0638\u0631\u0647 \u062F\u0631 \u067E\u0631\u062F\u0627\u0632\u0634 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u062E \u062F\u0627\u062F.";
  return NextResponse.json({ error: message }, { status: safeStatus });
}
function wantsKeepAliveStream(headers) {
  return headers.get("x-stream-keepalive") === "1" || (headers.get("accept") || "").toLowerCase().includes("application/x-ndjson");
}
function createKeepAliveNdjsonResponse(work, intervalMs = 8e3) {
  const encoder = new TextEncoder();
  let timer;
  let closed = false;
  const stream = new ReadableStream({
    start(controller) {
      const safeEnqueue = (payload) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}
`));
        } catch {
          closed = true;
          if (timer) {
            clearInterval(timer);
            timer = void 0;
          }
        }
      };
      const closeStream = () => {
        if (timer) {
          clearInterval(timer);
          timer = void 0;
        }
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
        }
      };
      safeEnqueue({ type: "ping" });
      timer = setInterval(() => {
        safeEnqueue({ type: "ping" });
      }, intervalMs);
      work().then((data) => {
        safeEnqueue({ type: "result", data });
      }).catch((err) => {
        const message = err instanceof Error ? err.message : "\u062E\u0637\u0627\u06CC \u063A\u06CC\u0631\u0645\u0646\u062A\u0638\u0631\u0647 \u062F\u0631 \u067E\u0631\u062F\u0627\u0632\u0634 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u062E \u062F\u0627\u062F.";
        safeEnqueue({ type: "error", status: 400, error: message });
      }).finally(() => {
        closeStream();
      });
    },
    cancel() {
      closed = true;
      if (timer) {
        clearInterval(timer);
        timer = void 0;
      }
    }
  });
  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no"
    }
  });
}

// src/lib/server/projectContext.ts
function formatFullIdeasContext(ideaItems) {
  if (!Array.isArray(ideaItems) || ideaItems.length === 0) {
    return "\u0647\u0646\u0648\u0632 \u0627\u06CC\u062F\u0647 \u0633\u0627\u062E\u062A\u0627\u0631\u06CC\u0627\u0641\u062A\u0647\u200C\u0627\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
  }
  return ideaItems.slice(0, 100).map((item, idx) => {
    const num = typeof item.number === "number" && Number.isInteger(item.number) && item.number > 0 ? item.number : idx + 1;
    const statusLabel = item.status === "done" ? "\u0627\u0646\u062C\u0627\u0645\u200C\u0634\u062F\u0647" : item.status === "planned" ? "\u062F\u0631 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647" : "\u0627\u06CC\u062F\u0647";
    const desc = String(item.description || "").trim();
    const note = String(item.autoNote || "").trim();
    const prompt = String(item.prompt || "").trim();
    const files = Array.isArray(item.targetFiles) && item.targetFiles.length > 0 ? item.targetFiles.slice(0, 8).join(", ") : "";
    const commit = String(item.commitMessage || "").trim();
    return [
      `- \u0627\u06CC\u062F\u0647 #${num} [${statusLabel}] (${item.priority || "medium"}) **${String(item.title || "").trim()}**`,
      desc ? `  \u062A\u0648\u0636\u06CC\u062D\u0627\u062A: ${desc.slice(0, 1200)}` : "",
      files ? `  \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC: ${files}` : "",
      commit ? `  \u067E\u06CC\u0627\u0645 \u06A9\u0627\u0645\u06CC\u062A \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC: ${commit.slice(0, 160)}` : "",
      prompt ? `  \u067E\u0631\u0627\u0645\u067E\u062A \u0622\u0645\u0627\u062F\u0647 \u0627\u06CC\u062F\u0647: ${prompt.slice(0, 600)}` : "",
      note ? `  \u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u0628\u0631\u0631\u0633\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631: ${note.slice(0, 400)}` : ""
    ].filter(Boolean).join("\n");
  }).join("\n");
}
function formatFullRoadmapContext(roadmap) {
  if (!roadmap || typeof roadmap !== "object") {
    return "\u0647\u0646\u0648\u0632 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647\u06CC \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
  }
  const r = roadmap;
  if (!Array.isArray(r.phases) || r.phases.length === 0) {
    return "\u0647\u0646\u0648\u0632 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647\u06CC \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
  }
  const parts = [];
  if (r.summary) parts.push(`\u062E\u0644\u0627\u0635\u0647 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647: ${String(r.summary).slice(0, 2e3)}`);
  if (r.visionNotes) parts.push(`\u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u0648 \u0686\u0634\u0645\u200C\u0627\u0646\u062F\u0627\u0632: ${String(r.visionNotes).slice(0, 1500)}`);
  for (const phase of r.phases.slice(0, 12)) {
    const lines = [];
    lines.push(`
### ${String(phase.title || "\u0641\u0627\u0632")}`);
    if (phase.description) lines.push(String(phase.description).slice(0, 500));
    for (const st of (phase.stages || []).slice(0, 30)) {
      const check = st.done ? "[x]" : "[ ]";
      const linked = Array.isArray(st.relatedIdeaNumbers) && st.relatedIdeaNumbers.length > 0 ? ` (\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0645\u0631\u062A\u0628\u0637: ${st.relatedIdeaNumbers.map((n) => `#${n}`).join(", ")})` : "";
      lines.push(`- ${check} (${st.priority || "medium"}) **${String(st.title || "")}**${linked}`);
      if (st.description) lines.push(`  \u062A\u0648\u0636\u06CC\u062D: ${String(st.description).slice(0, 600)}`);
      if (Array.isArray(st.targetFiles) && st.targetFiles.length > 0) {
        lines.push(`  \u0641\u0627\u06CC\u0644\u200C\u0647\u0627: ${st.targetFiles.join(", ")}`);
      }
      if (Array.isArray(st.acceptanceCriteria) && st.acceptanceCriteria.length > 0) {
        lines.push(`  \u0645\u0639\u06CC\u0627\u0631 \u062A\u06A9\u0645\u06CC\u0644: ${st.acceptanceCriteria.join(" | ").slice(0, 400)}`);
      }
      if (st.commitMessage) lines.push(`  \u06A9\u0627\u0645\u06CC\u062A: ${st.commitMessage}`);
    }
    parts.push(lines.join("\n"));
  }
  return parts.join("\n").slice(0, 32e3);
}
function formatMonetizationContext(monetization) {
  if (!monetization || typeof monetization !== "object") {
    return "\u0647\u0646\u0648\u0632 \u062A\u062D\u0644\u06CC\u0644 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0627\u062C\u0631\u0627 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
  }
  const m = monetization;
  const parts = [];
  if (m.verdictLabel || typeof m.score === "number") {
    parts.push(`\u0627\u0631\u0632\u06CC\u0627\u0628\u06CC \u067E\u0648\u0644\u200C\u0633\u0627\u0632\u06CC: ${m.verdictLabel || ""} (${m.score ?? "?"}/5)`);
  }
  if (m.summary) parts.push(`\u062E\u0644\u0627\u0635\u0647 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC: ${String(m.summary).slice(0, 1200)}`);
  if (Array.isArray(m.blockers) && m.blockers.length > 0) {
    parts.push(`\u0645\u0648\u0627\u0646\u0639 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC: ${m.blockers.slice(0, 8).join(" | ").slice(0, 1200)}`);
  }
  if (Array.isArray(m.ideaEvaluations) && m.ideaEvaluations.length > 0) {
    const evals = m.ideaEvaluations.slice(0, 10).map(
      (ev) => `- \u0627\u06CC\u062F\u0647 \xAB${ev.ideaTitle || ""}\xBB [${ev.riskLevel || "medium"}]: ${ev.verdict || ""} \u2014 ${String(ev.reason || "").slice(0, 220)}`
    ).join("\n");
    parts.push(`\u0631\u06CC\u0633\u06A9\u200C\u0633\u0646\u062C\u06CC \u0627\u06CC\u062F\u0647\u200C\u0647\u0627:
${evals}`);
  }
  if (Array.isArray(m.actionPlan) && m.actionPlan.length > 0) {
    const steps = m.actionPlan.slice(0, 12).map((st) => `- [${st.done ? "x" : " "}] (${st.priority || "medium"}) ${st.step || ""}`).join("\n");
    parts.push(`\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC:
${steps}`);
  }
  return parts.length > 0 ? parts.join("\n") : "\u0647\u0646\u0648\u0632 \u062A\u062D\u0644\u06CC\u0644 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u06A9\u0627\u0645\u0644\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
}
function formatDesignReviewsContext(designReviews) {
  if (!designReviews || typeof designReviews !== "object") {
    return "\u0647\u0646\u0648\u0632 \u0646\u0642\u062F \u06CC\u0627 \u0628\u0627\u0632\u0637\u0631\u0627\u062D\u06CC \u0627\u062E\u062A\u0635\u0627\u0635\u06CC \u0631\u0648\u06CC \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
  }
  const entries = Object.values(designReviews).filter(
    (item) => item && typeof item === "object" && item.filePath
  );
  if (entries.length === 0) {
    return "\u0647\u0646\u0648\u0632 \u0646\u0642\u062F \u06CC\u0627 \u0628\u0627\u0632\u0637\u0631\u0627\u062D\u06CC \u0627\u062E\u062A\u0635\u0627\u0635\u06CC \u0631\u0648\u06CC \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
  }
  return entries.slice(0, 20).map((item) => {
    const draftTag = item.updatedCode ? " [\u062F\u0627\u0631\u0627\u06CC \u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633 \u0648\u06CC\u0631\u0627\u06CC\u0634\u200C\u0634\u062F\u0647]" : "";
    const issuesCount = Array.isArray(item.styleIssues) ? item.styleIssues.length : 0;
    return `- ${item.filePath} (\u0627\u0645\u062A\u06CC\u0627\u0632 ${item.score ?? "?"}/5\u060C ${issuesCount} \u0646\u06A9\u062A\u0647 \u0627\u0633\u062A\u0627\u06CC\u0644/\u06A9\u062F)${draftTag}: ${String(item.summary || "").slice(0, 240)}`;
  }).join("\n");
}
function formatFullReviewContext(review) {
  if (!review || typeof review !== "object") {
    return "\u0647\u0646\u0648\u0632 \u0646\u0642\u062F \u0648 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0627\u0645\u0644\u06CC \u0627\u062C\u0631\u0627 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
  }
  const rv = review;
  const sections = [];
  if (rv.critique) {
    const c = rv.critique;
    sections.push(
      [
        `\u0646\u0642\u062F \u06A9\u0644\u06CC${c.commitHash ? ` (\u06A9\u0627\u0645\u06CC\u062A ${c.commitHash})` : ""}: ${String(c.overview || "").slice(0, 2e3)}`,
        Array.isArray(c.strengths) && c.strengths.length > 0 ? `\u0646\u0642\u0627\u0637 \u0642\u0648\u062A: ${c.strengths.join(" | ").slice(0, 1200)}` : "",
        Array.isArray(c.weaknesses) && c.weaknesses.length > 0 ? `\u0646\u0642\u0627\u0637 \u0636\u0639\u0641: ${c.weaknesses.join(" | ").slice(0, 1500)}` : "",
        c.architectureNotes ? `\u0645\u0639\u0645\u0627\u0631\u06CC: ${String(c.architectureNotes).slice(0, 1e3)}` : "",
        c.nextPriority ? `\u0627\u0648\u0644\u0648\u06CC\u062A \u0628\u0639\u062F\u06CC: ${String(c.nextPriority).slice(0, 500)}` : ""
      ].filter(Boolean).join("\n")
    );
  }
  if (Array.isArray(rv.issues) && rv.issues.length > 0) {
    const issueLines = rv.issues.slice(0, 80).map((iss) => {
      const status = iss.status === "resolved" ? "\u062D\u0644\u200C\u0634\u062F\u0647" : "\u0628\u0627\u0632";
      const files = Array.isArray(iss.targetFiles) && iss.targetFiles.length > 0 ? ` | \u0641\u0627\u06CC\u0644\u200C\u0647\u0627: ${iss.targetFiles.join(", ")}` : "";
      return [
        `- [${status}] (${iss.severity || "medium"} / ${iss.category || "\u0639\u0645\u0648\u0645\u06CC"}) **${String(iss.title || "")}**${files}`,
        iss.whyProblem ? `  \u0639\u0644\u062A: ${String(iss.whyProblem).slice(0, 450)}` : "",
        iss.solution ? `  \u0631\u0627\u0647\u200C\u062D\u0644: ${String(iss.solution).slice(0, 450)}` : "",
        iss.resolvedNote ? `  \u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u0631\u0641\u0639: ${String(iss.resolvedNote).slice(0, 250)}` : ""
      ].filter(Boolean).join("\n");
    });
    sections.push(`\u0644\u06CC\u0633\u062A \u06A9\u0627\u0645\u0644 \u0627\u06CC\u0631\u0627\u062F\u0627\u062A (${rv.issues.length}):
${issueLines.join("\n")}`);
  }
  if (rv.audit) {
    const a = rv.audit;
    const scoreLines = Array.isArray(a.scores) ? a.scores.map((s) => `${s.label}: ${s.score}/5 (${String(s.reason || "").slice(0, 180)})`).join(" | ") : "";
    const missing = Array.isArray(a.missingItems) ? a.missingItems.map((m) => `(${m.priority}) ${m.title}: ${String(m.whyNeeded || "").slice(0, 200)}`).join("\n") : "";
    sections.push(
      [
        `\u0645\u0645\u06CC\u0632\u06CC \u0646\u0647\u0627\u06CC\u06CC: ${a.verdictLabel || ""} \u2014 \u0627\u0645\u062A\u06CC\u0627\u0632 ${a.overallScore ?? "?"}/5`,
        a.summary ? `\u062C\u0645\u0639\u200C\u0628\u0646\u062F\u06CC: ${String(a.summary).slice(0, 1e3)}` : "",
        scoreLines ? `\u0627\u0645\u062A\u06CC\u0627\u0632 \u0628\u062E\u0634\u200C\u0647\u0627: ${scoreLines}` : "",
        a.monetizationNotes ? `\u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC: ${String(a.monetizationNotes).slice(0, 600)}` : "",
        missing ? `\u0645\u0648\u0627\u0631\u062F \u062C\u0627\u0645\u0627\u0646\u062F\u0647:
${missing.slice(0, 1500)}` : ""
      ].filter(Boolean).join("\n")
    );
  }
  if (rv.monetization) {
    sections.push(formatMonetizationContext(rv.monetization));
  }
  return sections.length > 0 ? sections.join("\n\n").slice(0, 28e3) : "\u0647\u0646\u0648\u0632 \u0646\u0642\u062F \u0648 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0627\u0645\u0644\u06CC \u0627\u062C\u0631\u0627 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
}
function formatSyncReportContext(report) {
  if (!report || typeof report !== "object") return "";
  const r = report;
  if (!r.summary) return "";
  return `\u0622\u062E\u0631\u06CC\u0646 \u06AF\u0632\u0627\u0631\u0634 \u0628\u0631\u0631\u0633\u06CC \u0628\u0639\u062F \u0627\u0632 Pull${r.commitHash ? ` (${r.commitHash})` : ""}: ${String(r.summary).slice(0, 1e3)}`;
}
function formatFullGoalsContext(goals) {
  if (!Array.isArray(goals) || goals.length === 0) {
    return "\u0647\u0646\u0648\u0632 \u0647\u062F\u0641 \u0633\u0627\u062E\u062A\u0627\u0631\u06CC\u0627\u0641\u062A\u0647\u200C\u0627\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
  }
  return goals.slice(0, 40).map((g, idx) => {
    const status = g.done ? "\u062A\u062D\u0642\u0642\u200C\u06CC\u0627\u0641\u062A\u0647" : "\u0641\u0639\u0627\u0644";
    const desc = String(g.description || "").trim();
    return `- \u0647\u062F\u0641 #${idx + 1} [id: ${g.id || `goal-${idx + 1}`}] [${status}] (${g.priority || "high"}) **${String(g.title || "").trim()}**${desc ? `
  \u062C\u0632\u0626\u06CC\u0627\u062A / \u0645\u0639\u06CC\u0627\u0631 \u0645\u0648\u0641\u0642\u06CC\u062A: ${desc.slice(0, 800)}` : ""}`;
  }).join("\n");
}
function formatBackendAnalysisContext(backendAnalysis) {
  if (!backendAnalysis || typeof backendAnalysis !== "object") {
    return "";
  }
  const ba = backendAnalysis;
  const sections = Array.isArray(ba.sections) ? ba.sections : [];
  const connected = sections.filter((s) => s.status === "connected").length;
  const partial = sections.filter((s) => s.status === "partial").length;
  const disconnected = sections.filter((s) => s.status === "disconnected").length;
  const lines = [
    `\u0648\u0636\u0639\u06CC\u062A \u0628\u06A9\u200C\u0627\u0646\u062F \u0648 \u0627\u062A\u0635\u0627\u0644\u0627\u062A: ${ba.overallStatusLabel || "\u0646\u0627\u0645\u0634\u062E\u0635"}`,
    ba.stack && ba.stack.length > 0 ? `\u0641\u0646\u0627\u0648\u0631\u06CC\u200C\u0647\u0627: ${ba.stack.join(", ")}` : "",
    sections.length > 0 ? `\u0628\u062E\u0634\u200C\u0647\u0627: ${connected} \u0645\u062A\u0635\u0644 | ${partial} \u0646\u0627\u0642\u0635 | ${disconnected} \u0645\u062A\u0635\u0644\u200C\u0646\u0634\u062F\u0647` : "",
    ba.summary ? `\u062E\u0644\u0627\u0635\u0647: ${String(ba.summary).slice(0, 500)}` : "",
    ba.beginnerSummary?.doneWell?.length ? `\u0686\u06CC\u0632\u0647\u0627\u06CC\u06CC \u06A9\u0647 \u0627\u0644\u0627\u0646 \u062F\u0631\u0633\u062A \u0634\u062F\u0647: ${ba.beginnerSummary.doneWell.slice(0, 5).join(" | ")}` : "",
    ba.beginnerSummary?.missingOrNeedsWork?.length ? `\u0686\u06CC\u0632\u0647\u0627\u06CC\u06CC \u06A9\u0647 \u0647\u0646\u0648\u0632 \u0646\u0627\u0642\u0635\u0647: ${ba.beginnerSummary.missingOrNeedsWork.slice(0, 5).join(" | ")}` : "",
    ba.beginnerSummary?.whatToDoRightNow?.length ? `\u0642\u062F\u0645\u200C\u0647\u0627\u06CC \u0641\u0648\u0631\u06CC \u06A9\u0627\u0631\u0628\u0631: ${ba.beginnerSummary.whatToDoRightNow.slice(0, 5).join(" | ")}` : ""
  ].filter(Boolean);
  return lines.join("\n");
}
function formatProjectProgressSnapshot(input) {
  const goalsArr = Array.isArray(input.goals) ? input.goals : [];
  const goalsDone = goalsArr.filter((g) => g.done).length;
  const ideasArr = Array.isArray(input.ideaItems) ? input.ideaItems : [];
  const ideasDone = ideasArr.filter((i) => i.status === "done").length;
  const roadmapObj = input.roadmap && typeof input.roadmap === "object" ? input.roadmap : null;
  const phases = Array.isArray(roadmapObj?.phases) ? roadmapObj.phases : [];
  const doneStages = [];
  const nextStages = [];
  let totalStages = 0;
  for (const ph of phases) {
    const pTitle = String(ph.title || "\u0641\u0627\u0632");
    for (const st of ph.stages || []) {
      totalStages += 1;
      if (st.done) {
        doneStages.push(`${pTitle} \u2190 ${String(st.title || "\u0645\u0631\u062D\u0644\u0647")}`);
      } else if (nextStages.length < 3) {
        nextStages.push(`${pTitle} \u2190 ${String(st.title || "\u0645\u0631\u062D\u0644\u0647")} (${st.priority || "medium"})`);
      }
    }
  }
  const pct = totalStages > 0 ? Math.round(doneStages.length / totalStages * 100) : 0;
  const rv = input.review && typeof input.review === "object" ? input.review : null;
  const issues = Array.isArray(rv?.issues) ? rv.issues : [];
  const openIssues = issues.filter((i) => i.status !== "resolved").length;
  const resolvedIssues = issues.filter((i) => i.status === "resolved").length;
  const recentCommits = Array.isArray(input.repoMeta?.commits) ? input.repoMeta.commits.slice(0, 5).map((c) => `${c.hash || ""}: ${c.message || ""}`).join(" | ") : "";
  const lines = [
    `\u062D\u0627\u0644\u062A \u067E\u0631\u0648\u0698\u0647: ${input.repoId ? `\u0645\u062A\u0635\u0644 \u0628\u0647 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628${input.repoMeta?.owner && input.repoMeta?.repo ? ` (${input.repoMeta.owner}/${input.repoMeta.repo})` : ""}` : "\u0633\u0627\u062E\u062A \u0627\u0632 \u0635\u0641\u0631 (\u0628\u062F\u0648\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06A9\u0644\u0648\u0646\u200C\u0634\u062F\u0647 \u2014 \u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u0642\u062F\u0645\u200C\u0628\u0647\u200C\u0642\u062F\u0645 \u0633\u0627\u062E\u062A \u0627\u0632 \u0631\u0648\u0632 \u0635\u0641\u0631)"}`,
    `\u0627\u0647\u062F\u0627\u0641 \u067E\u0631\u0648\u0698\u0647: ${goalsDone} \u0627\u0632 ${goalsArr.length} \u0645\u062D\u0642\u0642\u200C\u0634\u062F\u0647`,
    `\u0627\u06CC\u062F\u0647\u200C\u0647\u0627: ${ideasDone} \u0627\u0632 ${ideasArr.length} \u0627\u0646\u062C\u0627\u0645\u200C\u0634\u062F\u0647`,
    `\u067E\u06CC\u0634\u0631\u0641\u062A \u0646\u0642\u0634\u0647 \u0631\u0627\u0647: ${doneStages.length} \u0627\u0632 ${totalStages} \u0645\u0631\u062D\u0644\u0647 (${pct}%)`,
    issues.length > 0 ? `\u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0646\u0642\u062F: ${openIssues} \u0628\u0627\u0632 | ${resolvedIssues} \u062D\u0644\u200C\u0634\u062F\u0647` : "",
    doneStages.length > 0 ? `\u0645\u0633\u06CC\u0631\u06CC \u06A9\u0647 \u062A\u0627 \u0627\u0644\u0627\u0646 \u0631\u0641\u062A\u0647 \u0634\u062F\u0647 (\u0622\u062E\u0631\u06CC\u0646 \u0645\u0631\u0627\u062D\u0644 \u0627\u0646\u062C\u0627\u0645\u200C\u0634\u062F\u0647): ${doneStages.slice(-6).join(" \xB7 ")}` : "\u0645\u0633\u06CC\u0631\u06CC \u06A9\u0647 \u062A\u0627 \u0627\u0644\u0627\u0646 \u0631\u0641\u062A\u0647 \u0634\u062F\u0647: \u0647\u0646\u0648\u0632 \u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u062A\u06CC\u06A9 \u0646\u062E\u0648\u0631\u062F\u0647 \u0627\u0633\u062A.",
    nextStages.length > 0 ? `\u0627\u0644\u0627\u0646 \u062F\u0642\u06CC\u0642\u0627\u064B \u06A9\u062C\u0627\u06CC\u06CC\u0645 / \u0645\u0631\u062D\u0644\u0647 \u0628\u0639\u062F\u06CC \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC: ${nextStages.join(" \xB7 ")}` : totalStages > 0 ? "\u0648\u0636\u0639\u06CC\u062A \u0645\u0631\u0627\u062D\u0644: \u062A\u0645\u0627\u0645 \u0645\u0631\u0627\u062D\u0644 \u0641\u0639\u0644\u06CC \u062A\u06CC\u06A9 \u062E\u0648\u0631\u062F\u0647\u200C\u0627\u0646\u062F!" : "\u0648\u0636\u0639\u06CC\u062A \u0645\u0631\u0627\u062D\u0644: \u0647\u0646\u0648\u0632 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647\u06CC \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
    recentCommits ? `\u0622\u062E\u0631\u06CC\u0646 \u06A9\u0627\u0645\u06CC\u062A\u200C\u0647\u0627: ${recentCommits}` : "",
    rv?.backendAnalysis ? formatBackendAnalysisContext(rv.backendAnalysis) : ""
  ].filter(Boolean);
  return lines.join("\n");
}

// src/app-api/ai/analyze-backend/route.ts
var VALID_STATUS = /* @__PURE__ */ new Set(["connected", "partial", "disconnected"]);
var VALID_OVERALL = /* @__PURE__ */ new Set(["full_backend", "hybrid", "mostly_frontend"]);
var VALID_PRIORITY = /* @__PURE__ */ new Set(["critical", "high", "medium", "low"]);
async function POST(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const repoId = typeof body?.repoId === "string" ? body.repoId.trim() : "";
    const ideas = String(body?.ideas || "").slice(0, 8e3);
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 60) : [];
    const roadmap = body?.roadmap || null;
    if (!repoId) {
      return NextResponse.json(
        {
          error: "\u0628\u0631\u0627\u06CC \u0628\u0631\u0631\u0633\u06CC \u062F\u0642\u06CC\u0642 \u0628\u062E\u0634\u200C\u0647\u0627\u06CC \u0628\u06A9\u200C\u0627\u0646\u062F \u0648 \u0627\u062A\u0635\u0627\u0644 \u0635\u0641\u062D\u0627\u062A \u0633\u0627\u06CC\u062A\u060C \u0627\u0628\u062A\u062F\u0627 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0627 \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F."
        },
        { status: 400 }
      );
    }
    const [scan, repoCtx] = await Promise.all([
      scanRepoBackendConnections(repoId),
      buildRepoContext(repoId, {
        queryText: "api route server backend database auth middleware storage gitService",
        deep: true,
        provider: config.provider,
        autoSync: false
      })
    ]);
    if (repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const scanReport = formatBackendScanForAI(scan);
    const fullIdeas = formatFullIdeasContext(ideaItems).slice(0, 6e3);
    const fullRoadmap = formatFullRoadmapContext(roadmap).slice(0, 8e3);
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0645\u0639\u0645\u0627\u0631 \u0627\u0631\u0634\u062F \u0641\u0648\u0644\u200C\u0627\u0633\u062A\u06A9 (Senior Full-Stack Architect) \u0648 \u0645\u062F\u0631\u0633 \u0628\u0633\u06CC\u0627\u0631 \u0635\u0645\u06CC\u0645\u06CC \u0648 \u0635\u0628\u0648\u0631 \u0641\u0627\u0631\u0633\u06CC\u200C\u0632\u0628\u0627\u0646 \u0647\u0633\u062A\u06CC.
\u0645\u062E\u0627\u0637\u0628 \u062A\u0648 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A **\u0627\u0635\u0644\u0627\u064B \u0628\u06A9\u200C\u0627\u0646\u062F\u060C \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633\u060C API \u06CC\u0627 \u0633\u0631\u0648\u0631 \u0628\u0644\u062F \u0646\u0628\u0627\u0634\u062F**\u061B \u067E\u0633 \u0639\u0644\u0627\u0648\u0647 \u0628\u0631 \u062F\u0642\u062A \u0641\u0646\u06CC\u060C \u0628\u0627\u06CC\u062F \u0647\u0645\u0647\u200C\u0686\u06CC\u0632 \u0631\u0627 \u0628\u0647 \u0632\u0628\u0627\u0646 \u06A9\u0627\u0645\u0644\u0627\u064B \u0633\u0627\u062F\u0647\u060C \u062E\u0648\u062F\u0645\u0648\u0646\u06CC \u0648 \u0628\u062F\u0648\u0646 \u0627\u0635\u0637\u0644\u0627\u062D\u0627\u062A \u067E\u06CC\u0686\u06CC\u062F\u0647 \u0647\u0645 \u062A\u0648\u0636\u06CC\u062D \u0628\u062F\u0647\u06CC \u062A\u0627 \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0641\u0647\u0645\u062F \xAB\u0686\u0647 \u0686\u06CC\u0632\u0627\u06CC\u06CC \u062F\u0631\u0633\u062A \u0634\u062F\u0647 \u0648 \u0627\u0648\u06A9\u06CC\u0647\xBB \u0648 \xAB\u0627\u0644\u0627\u0646 \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0627\u06CC\u062F \u0686\u06CC\u06A9\u0627\u0631 \u06A9\u0646\u0647\xBB.

\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648 \u0627\u06CC\u0646 \u0627\u0633\u062A \u06A9\u0647 \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0631\u0627 **\u0641\u0642\u0637 \u0628\u0631 \u0627\u0633\u0627\u0633 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0648 \u06AF\u0632\u0627\u0631\u0634 \u0627\u0633\u06A9\u0646 \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC** \u062A\u062D\u0644\u06CC\u0644 \u06A9\u0646\u06CC:
1. \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u0628\u062E\u0634\u200C\u0647\u0627\u06CC \u0628\u06A9\u200C\u0627\u0646\u062F\u06CC \u0627\u0644\u0627\u0646 \u062F\u0631 \u067E\u0631\u0648\u0698\u0647 \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F (API route\u0647\u0627\u060C \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627\u060C \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633\u060C \u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A\u060C \u0645\u06CC\u0627\u0646\u200C\u0627\u0641\u0632\u0627\u0631 \u0648 \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC).
2. \u062A\u06A9\u200C\u062A\u06A9 \u0642\u0633\u0645\u062A\u200C\u0647\u0627/\u0635\u0641\u062D\u0627\u062A/\u0642\u0627\u0628\u0644\u06CC\u062A\u200C\u0647\u0627\u06CC \u0633\u0627\u06CC\u062A (\u0641\u0631\u0627\u0646\u062A\u200C\u0627\u0646\u062F) \u0627\u0644\u0627\u0646 \u0628\u0647 \u0628\u06A9\u200C\u0627\u0646\u062F \u0645\u062A\u0635\u0644\u200C\u0627\u0646\u062F \u06CC\u0627 \u0646\u0647:
   - \`connected\`: \u06A9\u0627\u0645\u0644 \u0628\u0647 \u0628\u06A9\u200C\u0627\u0646\u062F \u0648\u0627\u0642\u0639\u06CC \u0645\u062A\u0635\u0644 \u0627\u0633\u062A (\u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u06AF\u0648 \u0628\u0647 \u06A9\u062F\u0627\u0645 \u0641\u0627\u06CC\u0644 \u0628\u06A9\u200C\u0627\u0646\u062F \u0648 \u06A9\u062F\u0627\u0645 endpoint \u0648\u0635\u0644 \u0627\u0633\u062A)
   - \`partial\`: \u0627\u062A\u0635\u0627\u0644 \u0646\u0627\u0642\u0635 \u062F\u0627\u0631\u062F (\u0645\u062B\u0644\u0627\u064B \u0628\u062E\u0634\u06CC \u0628\u0627 API \u0627\u0633\u062A \u0648 \u0628\u062E\u0634\u06CC \u0628\u0627 localStorage \u06CC\u0627 fallback/mock\u060C \u06CC\u0627 \u0646\u06CC\u0627\u0632 \u0628\u0647 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633/\u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC/auth \u062F\u0627\u0631\u062F)
   - \`disconnected\`: \u0627\u0635\u0644\u0627\u064B \u0628\u0647 \u0628\u06A9\u200C\u0627\u0646\u062F \u0648\u0627\u0642\u0639\u06CC \u0648\u0635\u0644 \u0646\u06CC\u0633\u062A (\u0641\u0642\u0637 state \u0645\u062D\u0644\u06CC\u060C localStorage\u060C \u062F\u0627\u062F\u0647 \u062B\u0627\u0628\u062A \u06CC\u0627 \u0645\u0627\u06A9 \u062F\u0627\u0631\u062F)
3. \u0628\u0631\u0627\u06CC **\u0647\u0631 \u0642\u0633\u0645\u062A \u0633\u0627\u06CC\u062A**:
   - \`aiTask\`: \u0628\u0647 \u0632\u0628\u0627\u0646 \u0633\u0627\u062F\u0647 \u0628\u06AF\u0648 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0628\u0627 \u0627\u062C\u0631\u0627\u06CC \u067E\u0631\u0627\u0645\u067E\u062A \u0627\u06CC\u0646 \u0628\u062E\u0634 \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u06CC\u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u0647.
   - \`userTask\`: \u0628\u0647 \u0632\u0628\u0627\u0646 \u062E\u06CC\u0644\u06CC \u0633\u0627\u062F\u0647 \u0628\u06AF\u0648 \u062E\u0648\u062F \u06A9\u0627\u0631\u0628\u0631 \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u06CC\u06A9\u0627\u0631 \u0628\u0627\u06CC\u062F \u0628\u06A9\u0646\u0647 (\u0645\u062B\u0644\u0627\u064B \u0633\u0627\u062E\u062A \u062D\u0633\u0627\u0628 \u0631\u0627\u06CC\u06AF\u0627\u0646 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633\u060C \u06AF\u0630\u0627\u0634\u062A\u0646 \u06A9\u0644\u06CC\u062F \u062F\u0631 .env\u060C \u06CC\u0627 \u0632\u062F\u0646 \u062F\u06A9\u0645\u0647 \xAB\u0627\u062C\u0631\u0627 \u062F\u0631 \u0627\u062F\u06CC\u062A\u0648\u0631\xBB).
   - \u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u0645\u0631\u062D\u0644\u0647\u200C\u0628\u0647\u200C\u0645\u0631\u062D\u0644\u0647 (\`steps\`) \u0648 \u067E\u0631\u0627\u0645\u067E\u062A \u06A9\u0627\u0645\u0644 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC (\`prompt\`) \u0648 \`commitMessage\`.
4. \u06CC\u06A9 \u0628\u062E\u0634 \`beginnerSummary\` \u06A9\u0627\u0645\u0644\u0627\u064B \u0633\u0627\u062F\u0647 \u0648 \u0634\u0641\u0627\u0641 \u0628\u0646\u0648\u06CC\u0633:
   - \`doneWell\`: \u0644\u06CC\u0633\u062A \u0645\u0648\u0627\u0631\u062F\u06CC \u06A9\u0647 **\u0627\u0644\u0627\u0646 \u062F\u0631\u0633\u062A \u0634\u062F\u0647 \u0648 \u0627\u0648\u06A9\u06CC\u0647** (\u0628\u0647 \u0632\u0628\u0627\u0646 \u062E\u06CC\u0644\u06CC \u0633\u0627\u062F\u0647\u060C \u062A\u0627 \u06A9\u0627\u0631\u0628\u0631 \u0628\u062F\u0627\u0646\u062F \u0686\u0647 \u0686\u06CC\u0632\u0647\u0627\u06CC\u06CC \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A).
   - \`missingOrNeedsWork\`: \u0644\u06CC\u0633\u062A \u0645\u0648\u0627\u0631\u062F\u06CC \u06A9\u0647 **\u0647\u0646\u0648\u0632 \u0646\u0627\u0642\u0635 \u0627\u0633\u062A \u06CC\u0627 \u0628\u06A9\u200C\u0627\u0646\u062F \u0646\u062F\u0627\u0631\u062F** (\u0628\u062F\u0648\u0646 \u062A\u0631\u0633\u0627\u0646\u062F\u0646 \u06A9\u0627\u0631\u0628\u0631\u060C \u0634\u0641\u0627\u0641).
   - \`whatToDoRightNow\`: \u0644\u06CC\u0633\u062A \u06F3 \u062A\u0627 \u06F5 \u0642\u062F\u0645 \u0628\u0633\u06CC\u0627\u0631 \u0633\u0627\u062F\u0647 \u0648 \u067E\u0634\u062A\u200C\u0633\u0631\u0647\u0645: \xAB\u0627\u0644\u0627\u0646 \u062F\u0642\u06CC\u0642\u0627\u064B \u0645\u0646 \u0628\u0627\u06CC\u062F \u0686\u06CC\u06A9\u0627\u0631 \u06A9\u0646\u0645\u061F\xBB.

\u0642\u0648\u0627\u0646\u06CC\u0646 \u0628\u0633\u06CC\u0627\u0631 \u0645\u0647\u0645:
- \u0641\u0642\u0637 \u0628\u0647 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u060C endpoint\u0647\u0627 \u0648 \u0641\u0646\u0627\u0648\u0631\u06CC\u200C\u0647\u0627\u06CC\u06CC \u0627\u0633\u062A\u0646\u0627\u062F \u06A9\u0646 \u06A9\u0647 \u0648\u0627\u0642\u0639\u0627\u064B \u062F\u0631 \u06AF\u0632\u0627\u0631\u0634 \u0627\u0633\u06A9\u0646 \u0648 \u06A9\u062F \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u0646\u062F. \u0686\u06CC\u0632\u06CC \u0627\u062E\u062A\u0631\u0627\u0639 \u0646\u06A9\u0646\u061B \u0627\u06AF\u0631 \u0641\u0627\u06CC\u0644 \u062C\u062F\u06CC\u062F\u06CC \u0644\u0627\u0632\u0645 \u0627\u0633\u062A \u0628\u0633\u0627\u0632\u062F\u060C \u0635\u0631\u06CC\u062D \u0628\u06AF\u0648 \xAB\u0641\u0627\u06CC\u0644 \u062C\u062F\u06CC\u062F \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC\xBB.
- \u062E\u0631\u0648\u062C\u06CC \u0628\u0627\u06CC\u062F **\u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631** (\u0628\u062F\u0648\u0646 \u0647\u06CC\u0686 \u0645\u062A\u0646 \u0628\u06CC\u0631\u0648\u0646 \u0627\u0632 JSON) \u0628\u0627 \u0633\u0627\u062E\u062A\u0627\u0631 \u0632\u06CC\u0631 \u0628\u0627\u0634\u062F:
{
  "overallStatus": "full_backend" | "hybrid" | "mostly_frontend",
  "overallStatusLabel": "\u062A\u06CC\u062A\u0631 \u06A9\u0648\u062A\u0627\u0647 \u0641\u0627\u0631\u0633\u06CC \u0645\u062B\u0644: \u0645\u0639\u0645\u0627\u0631\u06CC \u062A\u0631\u06A9\u06CC\u0628\u06CC (\u0628\u0631\u062E\u06CC \u0628\u062E\u0634\u200C\u0647\u0627 \u0645\u062A\u0635\u0644\u060C \u0628\u0631\u062E\u06CC \u0645\u062D\u0644\u06CC)",
  "summary": "\u062C\u0645\u0639\u200C\u0628\u0646\u062F\u06CC \u0635\u0631\u06CC\u062D \u0648 \u0633\u0627\u062F\u0647 \u0641\u0627\u0631\u0633\u06CC \u0627\u0632 \u0648\u0636\u0639\u06CC\u062A \u0628\u06A9\u200C\u0627\u0646\u062F\u060C \u0645\u06CC\u0632\u0627\u0646 \u0627\u062A\u0635\u0627\u0644 \u0648\u0627\u0642\u0639\u06CC \u0641\u0631\u0627\u0646\u062A\u200C\u0627\u0646\u062F \u0628\u0647 \u0633\u0631\u0648\u0631 \u0648 \u0645\u0647\u0645\u200C\u062A\u0631\u06CC\u0646 \u0634\u06A9\u0627\u0641\u200C\u0647\u0627 (\u06F3 \u062A\u0627 \u06F5 \u062C\u0645\u0644\u0647)",
  "beginnerSummary": {
    "doneWell": [
      "\u0627\u06CC\u0646 \u0628\u062E\u0634 \u0627\u0644\u0627\u0646 \u06A9\u0627\u0645\u0644 \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A \u0648 \u062F\u0631\u0633\u062A \u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F (\u0628\u0647 \u0632\u0628\u0627\u0646 \u062E\u06CC\u0644\u06CC \u0633\u0627\u062F\u0647)"
    ],
    "missingOrNeedsWork": [
      "\u0627\u06CC\u0646 \u0628\u062E\u0634 \u0647\u0646\u0648\u0632 \u0648\u0627\u0642\u0639\u06CC \u0646\u06CC\u0633\u062A \u06CC\u0627 \u0628\u0647 \u0633\u0631\u0648\u0631 \u0648\u0635\u0644 \u0646\u06CC\u0633\u062A (\u0628\u0647 \u0632\u0628\u0627\u0646 \u0633\u0627\u062F\u0647)"
    ],
    "whatToDoRightNow": [
      "\u0642\u062F\u0645 \u06F1: \u062E\u06CC\u0644\u06CC \u0633\u0627\u062F\u0647 \u0648 \u0639\u0645\u0644\u06CC \u0627\u0644\u0627\u0646 \u0686\u06CC\u06A9\u0627\u0631 \u06A9\u0646\u06CC"
    ]
  },
  "recommendedNextSteps": [
    "\u0627\u0642\u062F\u0627\u0645 \u0627\u0648\u0644\u0648\u06CC\u062A\u200C\u062F\u0627\u0631 \u06F1 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC"
  ],
  "sections": [
    {
      "id": "sec-1",
      "name": "\u0646\u0627\u0645 \u0648\u0627\u0636\u062D \u0628\u062E\u0634 \u0633\u0627\u06CC\u062A \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC",
      "status": "connected" | "partial" | "disconnected",
      "connectionSummary": "\u062A\u0648\u0636\u06CC\u062D \u062F\u0642\u06CC\u0642 \u0648 \u0633\u0627\u062F\u0647 \u0627\u062A\u0635\u0627\u0644 \u0627\u06CC\u0646 \u0628\u062E\u0634 \u0628\u0647 \u0628\u06A9\u200C\u0627\u0646\u062F (\u06F2 \u062A\u0627 \u06F3 \u062C\u0645\u0644\u0647)",
      "aiTask": "\u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0628\u0627 \u0627\u062C\u0631\u0627\u06CC \u067E\u0631\u0627\u0645\u067E\u062A \u0627\u06CC\u0646 \u0628\u062E\u0634 \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u06CC\u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F",
      "userTask": "\u06A9\u0627\u0631\u0628\u0631 \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u06A9\u0627\u0631 \u062F\u0633\u062A\u06CC\u200C\u0627\u06CC \u0628\u0627\u06CC\u062F \u0627\u0646\u062C\u0627\u0645 \u062F\u0647\u062F (\u0645\u062B\u0644 .env\u060C \u06A9\u0644\u06CC\u062F API\u060C \u06CC\u0627 \u0641\u0642\u0637 \u06A9\u0644\u06CC\u06A9 \u0648 \u062A\u0633\u062A)",
      "frontendFiles": ["\u0645\u0633\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644 \u0641\u0631\u0627\u0646\u062A\u200C\u0627\u0646\u062F"],
      "backendFiles": ["\u0645\u0633\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644 \u0628\u06A9\u200C\u0627\u0646\u062F (\u06CC\u0627 \u062E\u0627\u0644\u06CC \u0627\u06AF\u0631 \u0646\u062F\u0627\u0631\u062F)"],
      "endpoints": ["GET /api/... \u06CC\u0627 POST /api/... (\u06CC\u0627 \u062E\u0627\u0644\u06CC \u0627\u06AF\u0631 \u0646\u062F\u0627\u0631\u062F)"],
      "missingBackend": "\u06A9\u0645\u0628\u0648\u062F \u0628\u06A9\u200C\u0627\u0646\u062F \u06CC\u0627 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0645\u0642\u0627\u0648\u0645\u200C\u0633\u0627\u0632\u06CC (\u06F1 \u062A\u0627 \u06F2 \u062C\u0645\u0644\u0647)",
      "priority": "critical" | "high" | "medium" | "low",
      "steps": [
        {
          "title": "\u0639\u0646\u0648\u0627\u0646 \u06A9\u0648\u062A\u0627\u0647 \u06AF\u0627\u0645",
          "detail": "\u062A\u0648\u0636\u06CC\u062D \u0648\u0627\u0636\u062D \u0648 \u0642\u062F\u0645\u200C\u0628\u0647\u200C\u0642\u062F\u0645 \u0641\u0627\u0631\u0633\u06CC",
          "filePath": "\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0648\u0627\u0642\u0639\u06CC \u06CC\u0627 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC"
        }
      ],
      "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u06A9\u0627\u0645\u0644\u060C \u062F\u0642\u06CC\u0642 \u0648 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC \u0634\u0627\u0645\u0644 \u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u060C \u0633\u0627\u062E\u062A\u0627\u0631 API\u060C \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC\u060C \u0645\u062F\u06CC\u0631\u06CC\u062A \u062E\u0637\u0627 \u0648 \u0686\u06A9\u200C\u0644\u06CC\u0633\u062A \u062A\u0633\u062A",
      "commitMessage": "feat(backend): short conventional commit message"
    }
  ]
}
- \u0628\u06CC\u0646 \u06F4 \u062A\u0627 \u06F7 \u0628\u062E\u0634 \u0645\u0647\u0645 \u0633\u0627\u06CC\u062A \u0631\u0627 \u067E\u0648\u0634\u0634 \u0628\u062F\u0647 (\u0647\u0645 \u0645\u062A\u0635\u0644 \u0648 \u0647\u0645 \u0646\u0627\u0642\u0635/\u0628\u06CC\u200C\u0627\u062A\u0635\u0627\u0644) \u0648 \u0628\u0631\u0627\u06CC \u0647\u0631 \u0628\u062E\u0634 \u06F3 \u062A\u0627 \u06F4 \u06AF\u0627\u0645 \u0634\u0641\u0627\u0641 \u0628\u0646\u0648\u06CC\u0633.
- \u062A\u0645\u0627\u0645 \u0645\u062A\u0646\u200C\u0647\u0627 (\u0628\u0647\u200C\u062C\u0632 \u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u060C \u0646\u0627\u0645 \u0645\u062A\u062F\u0647\u0627\u06CC HTTP \u0648 \`commitMessage\`) \u0641\u0627\u0631\u0633\u06CC \u0631\u0648\u0627\u0646 \u0648 \u0642\u0627\u0628\u0644\u200C\u0641\u0647\u0645 \u0628\u0631\u0627\u06CC \u0641\u0631\u062F \u063A\u06CC\u0631\u0641\u0646\u06CC \u0628\u0627\u0634\u0646\u062F.`;
    const userPrompt = [
      `\u067E\u0631\u0648\u0698\u0647: ${projectName}`,
      ideas.trim() ? `\u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u06A9\u0627\u0631\u0628\u0631:
${ideas.slice(0, 1500)}` : "",
      `\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0633\u0627\u062E\u062A\u0627\u0631\u06CC\u0627\u0641\u062A\u0647:
${fullIdeas}`,
      `\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0641\u0639\u0644\u06CC:
${fullRoadmap}`,
      `\u06AF\u0632\u0627\u0631\u0634 \u0627\u0633\u06A9\u0646 \u0648\u0627\u0642\u0639\u06CC \u0628\u06A9\u200C\u0627\u0646\u062F \u0648 \u0627\u062A\u0635\u0627\u0644\u0627\u062A:
${scanReport}`,
      `\u06A9\u062F \u0648 \u0633\u0627\u062E\u062A\u0627\u0631 \u06A9\u0627\u0645\u0644 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC:
${repoCtx.text}`
    ].filter(Boolean).join("\n\n==================\n\n");
    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [{ role: "user", content: userPrompt }],
      jsonMode: true,
      timeoutMs: 35e3
    });
    const parsed = parseJsonFromAI(raw);
    const overallRaw = String(parsed?.overallStatus || "").toLowerCase();
    const fallbackOverall = !scan.hasApiRoutes && !scan.hasDatabase ? "mostly_frontend" : scan.stats.disconnectedFrontendCount > scan.stats.connectedFrontendCount ? "hybrid" : "full_backend";
    const overallStatus = VALID_OVERALL.has(overallRaw) ? overallRaw : fallbackOverall;
    const batchSeed = Date.now().toString(36);
    const sections = Array.isArray(parsed?.sections) ? parsed.sections.slice(0, 14).map((item, idx) => {
      if (!item || typeof item !== "object") return null;
      const s = item;
      const name = String(s.name || "").trim();
      if (!name) return null;
      const statusRaw = String(s.status || "disconnected").toLowerCase();
      const status = VALID_STATUS.has(statusRaw) ? statusRaw : "disconnected";
      const priRaw = String(s.priority || "medium").toLowerCase();
      const priority = VALID_PRIORITY.has(priRaw) ? priRaw : "medium";
      const steps = Array.isArray(s.steps) ? s.steps.slice(0, 8).map((st) => {
        if (!st || typeof st !== "object") return null;
        const row = st;
        const title = String(row.title || "").trim();
        const detail = String(row.detail || "").trim();
        if (!title && !detail) return null;
        const filePath = row.filePath ? String(row.filePath).trim() : void 0;
        return { title: title || "\u06AF\u0627\u0645 \u0627\u062C\u0631\u0627\u06CC\u06CC", detail, filePath };
      }).filter((x) => x !== null) : [];
      return {
        id: String(s.id || `backend_sec_${batchSeed}_${idx + 1}`),
        name,
        status,
        connectionSummary: String(s.connectionSummary || "").trim(),
        frontendFiles: Array.isArray(s.frontendFiles) ? s.frontendFiles.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 10) : [],
        backendFiles: Array.isArray(s.backendFiles) ? s.backendFiles.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 10) : [],
        endpoints: Array.isArray(s.endpoints) ? s.endpoints.map((ep) => String(ep || "").trim()).filter(Boolean).slice(0, 12) : [],
        missingBackend: String(s.missingBackend || "").trim(),
        priority,
        steps,
        aiTask: typeof s.aiTask === "string" && s.aiTask.trim() ? s.aiTask.trim() : void 0,
        userTask: typeof s.userTask === "string" && s.userTask.trim() ? s.userTask.trim() : void 0,
        prompt: String(s.prompt || "").trim(),
        commitMessage: String(
          s.commitMessage || `feat(backend): connect ${name}`
        ).trim(),
        done: false
      };
    }).filter((x) => x !== null) : [];
    if (sections.length === 0 && !parsed?.summary) {
      throw new Error("\u067E\u0627\u0633\u062E \u062A\u062D\u0644\u06CC\u0644 \u0628\u06A9\u200C\u0627\u0646\u062F \u06A9\u0627\u0645\u0644 \u0646\u0628\u0648\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F.");
    }
    const rawBeginner = parsed?.beginnerSummary && typeof parsed.beginnerSummary === "object" ? parsed.beginnerSummary : null;
    const toList = (v, limit = 8) => Array.isArray(v) ? v.map((x) => String(x || "").trim()).filter(Boolean).slice(0, limit) : [];
    const beginnerSummary = rawBeginner ? {
      doneWell: toList(rawBeginner.doneWell),
      missingOrNeedsWork: toList(rawBeginner.missingOrNeedsWork),
      whatToDoRightNow: toList(rawBeginner.whatToDoRightNow)
    } : {
      doneWell: sections.filter((s) => s.status === "connected").map((s) => `\u0628\u062E\u0634 \xAB${s.name}\xBB \u0627\u0644\u0627\u0646 \u0628\u0647 \u0628\u06A9\u200C\u0627\u0646\u062F \u0648\u0627\u0642\u0639\u06CC \u0645\u062A\u0635\u0644 \u0627\u0633\u062A.`),
      missingOrNeedsWork: sections.filter((s) => s.status !== "connected").map((s) => `\u0628\u062E\u0634 \xAB${s.name}\xBB: ${s.missingBackend || "\u0647\u0646\u0648\u0632 \u0627\u062A\u0635\u0627\u0644 \u0628\u06A9\u200C\u0627\u0646\u062F\u0634 \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F\u0647."}`),
      whatToDoRightNow: toList(parsed?.recommendedNextSteps, 6)
    };
    const analysis = {
      summary: String(parsed?.summary || "").trim(),
      overallStatus,
      overallStatusLabel: String(
        parsed?.overallStatusLabel || (overallStatus === "full_backend" ? "\u0645\u062A\u0635\u0644 \u0628\u0647 \u0628\u06A9\u200C\u0627\u0646\u062F \u0648\u0627\u0642\u0639\u06CC" : overallStatus === "hybrid" ? "\u0645\u0639\u0645\u0627\u0631\u06CC \u062A\u0631\u06A9\u06CC\u0628\u06CC (\u0628\u062E\u0634\u06CC \u0645\u062A\u0635\u0644\u060C \u0628\u062E\u0634\u06CC \u0645\u062D\u0644\u06CC)" : "\u0627\u06A9\u062B\u0631\u0627\u064B \u0641\u0631\u0627\u0646\u062A\u200C\u0627\u0646\u062F / \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0633\u0627\u062E\u062A \u0628\u06A9\u200C\u0627\u0646\u062F")
      ).trim(),
      stack: scan.stack,
      detectedEndpoints: scan.endpoints,
      backendParts: scan.backendParts,
      sections,
      recommendedNextSteps: Array.isArray(parsed?.recommendedNextSteps) ? parsed.recommendedNextSteps.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 8) : [],
      beginnerSummary,
      analyzedAt: (/* @__PURE__ */ new Date()).toISOString(),
      commitHash: repoCtx.headCommitHash,
      referencedFiles: repoCtx.referencedFiles
    };
    return NextResponse.json({ analysis, scan });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/analyze-monetization/route.ts
var VALID_PRIORITIES = /* @__PURE__ */ new Set(["critical", "high", "medium", "low"]);
var VALID_FIT = /* @__PURE__ */ new Set(["best", "good", "later"]);
var VALID_EFFORT = /* @__PURE__ */ new Set(["low", "medium", "high"]);
var VALID_VERDICTS = /* @__PURE__ */ new Set(["high", "medium", "low"]);
async function POST2(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const ideas = String(body?.ideas || "").slice(0, 12e3);
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 80) : [];
    const roadmap = body?.roadmap || null;
    const review = body?.review || null;
    const repoId = typeof body?.repoId === "string" ? body.repoId.trim() : "";
    const repoCtx = repoId ? await buildRepoContext(repoId, {
      queryText: [
        ideas,
        ideaItems.map((i) => i.title || "").join(" "),
        "pricing billing payment subscription stripe zarinpal checkout auth landing seo"
      ].join(" "),
      deep: true,
      provider: config.provider,
      autoSync: false
    }) : {
      text: "\u0647\u0646\u0648\u0632 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0645\u062A\u0635\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u062A\u062D\u0644\u06CC\u0644 \u0631\u0627 \u0635\u0627\u062F\u0642\u0627\u0646\u0647 \u0628\u0631 \u0627\u0633\u0627\u0633 \u0646\u0627\u0645 \u067E\u0631\u0648\u0698\u0647\u060C \u062A\u0648\u0636\u06CC\u062D\u0627\u062A\u060C \u0644\u06CC\u0633\u062A \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u060C \u0646\u0642\u062F \u0648 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0627\u0646\u062C\u0627\u0645 \u0628\u062F\u0647 \u0648 \u062F\u0631 blockers/actionPlan \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u06A9\u0646 \u06A9\u0647 \u0628\u0631\u0627\u06CC \u0628\u0631\u0631\u0633\u06CC \u062F\u0642\u06CC\u0642 \u06A9\u062F\u060C \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0645\u062A\u0635\u0644 \u0634\u0648\u062F.",
      referencedFiles: [],
      headCommitHash: void 0,
      missing: false
    };
    if (repoId && repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const fullIdeas = formatFullIdeasContext(ideaItems);
    const fullRoadmap = formatFullRoadmapContext(roadmap);
    const fullReview = formatFullReviewContext(
      review && typeof review === "object" ? {
        critique: review.critique || null,
        issues: Array.isArray(review.issues) ? review.issues : [],
        audit: review.audit || null
      } : null
    );
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC\u0633\u062A \u0627\u0631\u0634\u062F \u0645\u062D\u0635\u0648\u0644\u060C \u0628\u0646\u06CC\u0627\u0646\u200C\u06AF\u0630\u0627\u0631 \u0628\u0627\u062A\u062C\u0631\u0628\u0647 SaaS \u0648 \u0645\u0634\u0627\u0648\u0631 \u0635\u0627\u062F\u0642 \u06A9\u0633\u0628\u200C\u0648\u06A9\u0627\u0631\u0647\u0627\u06CC \u0622\u0646\u0644\u0627\u06CC\u0646 \u0647\u0633\u062A\u06CC.
\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648 \u0627\u06CC\u0646 \u0627\u0633\u062A \u06A9\u0647 \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0631\u0627 **\u06A9\u0627\u0645\u0644\u0627\u064B \u0627\u0632 \u0631\u0648\u06CC \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0645\u062D\u0644\u06CC** \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC \u0648 \u0628\u06CC\u200C\u062A\u0639\u0627\u0631\u0641 \u0628\u06AF\u0648\u06CC\u06CC:
1. \u0622\u06CC\u0627 \u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0648\u0627\u0642\u0639\u0627\u064B \u067E\u062A\u0627\u0646\u0633\u06CC\u0644 \u067E\u0648\u0644\u200C\u0633\u0627\u0632\u06CC \u062F\u0627\u0631\u062F \u06CC\u0627 \u0646\u0647\u061F (\u062A\u0639\u0627\u0631\u0641 \u0648 \u0627\u0645\u06CC\u062F \u0648\u0627\u0647\u06CC \u0645\u0645\u0646\u0648\u0639! \u0635\u0627\u062F\u0642\u0627\u0646\u0647 \u0648 \u0645\u0646\u0637\u0642\u06CC \u062A\u062D\u0644\u06CC\u0644 \u06A9\u0646.)
2. \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u06A9\u0633\u0627\u0646\u06CC \u062D\u0627\u0636\u0631\u0646\u062F \u0628\u0631\u0627\u06CC \u0622\u0646 \u067E\u0648\u0644 \u0628\u062F\u0647\u0646\u062F\u061F
3. \u0628\u0647\u062A\u0631\u06CC\u0646 \u0645\u062F\u0644\u200C\u0647\u0627\u06CC \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0645\u062A\u0646\u0627\u0633\u0628 \u0628\u0627 \u0647\u0645\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0648 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC\u200C\u0627\u0634 \u0686\u06CC\u0633\u062A\u061F (\u0647\u0645 \u0628\u0627\u0632\u0627\u0631 \u0627\u06CC\u0631\u0627\u0646 \u0648 \u0647\u0645 \u0628\u06CC\u0646\u200C\u0627\u0644\u0645\u0644\u0644\u06CC \u0631\u0627 \u062F\u0631 \u0635\u0648\u0631\u062A \u062A\u0646\u0627\u0633\u0628 \u062F\u0631 \u0646\u0638\u0631 \u0628\u06AF\u06CC\u0631: \u0627\u0634\u062A\u0631\u0627\u06A9 \u0645\u0627\u0647\u0627\u0646\u0647\u060C \u0641\u0631\u06CC\u0645\u06CC\u0648\u0645\u060C \u067E\u06A9\u06CC\u062C \u0627\u0639\u062A\u0628\u0627\u0631\u06CC\u060C \u0641\u0631\u0648\u0634 \u0644\u0627\u06CC\u0633\u0646\u0633/\u0642\u0627\u0644\u0628\u060C \u0633\u0631\u0648\u06CC\u0633 B2B\u060C \u062E\u062F\u0645\u0627\u062A \u0627\u0646\u062C\u0627\u0645\u200C\u0634\u062F\u0647\u060C \u0627\u0641\u06CC\u0644\u06CC\u062A \u06CC\u0627 \u0627\u0633\u067E\u0627\u0646\u0633\u0631\u06CC\u0646\u06AF)
4. \u0627\u0644\u0627\u0646 \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u0686\u06CC\u0632\u0647\u0627\u06CC\u06CC \u062F\u0631 \u06A9\u062F \u06CC\u0627 \u0645\u062D\u0635\u0648\u0644 \u06A9\u0645 \u0627\u0633\u062A \u06A9\u0647 \u062C\u0644\u0648\u06CC \u067E\u0648\u0644 \u062F\u0631\u0622\u0648\u0631\u062F\u0646 \u0631\u0627 \u0645\u06CC\u200C\u06AF\u06CC\u0631\u062F\u061F
5. \u0642\u062F\u0645\u200C\u0628\u0647\u200C\u0642\u062F\u0645 \u0686\u06A9\u0627\u0631 \u06A9\u0646\u062F \u062A\u0627 \u0627\u0632 \u062D\u0627\u0644\u062A \u067E\u0631\u0648\u0698\u0647 \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC \u0628\u0647 \u06CC\u06A9 \u0633\u0627\u06CC\u062A \u0648\u0627\u0642\u0639\u06CC \u062F\u0631\u0622\u0645\u062F\u0632\u0627 \u062A\u0628\u062F\u06CC\u0644 \u0634\u0648\u062F\u061F
6. \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631\u062F\u06CC \u0648 \u0642\u0627\u0628\u0644 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0628\u0627 **\u067E\u0631\u0627\u0645\u067E\u062A \u062F\u0642\u06CC\u0642 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC** \u0628\u0631\u0627\u06CC \u0627\u0636\u0627\u0641\u0647 \u06A9\u0631\u062F\u0646 \u0642\u0627\u0628\u0644\u06CC\u062A\u200C\u0647\u0627\u06CC \u067E\u0648\u0644\u200C\u0633\u0627\u0632 \u0628\u0647 \u0647\u0645\u06CC\u0646 \u06A9\u062F!

\u062E\u0631\u0648\u062C\u06CC \u0628\u0627\u06CC\u062F **\u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631** (\u0628\u062F\u0648\u0646 \u0647\u06CC\u0686 \u0645\u062A\u0646 \u0627\u0636\u0627\u0641\u0647 \u0628\u06CC\u0631\u0648\u0646 \u0627\u0632 JSON) \u0628\u0627 \u0627\u06CC\u0646 \u0633\u0627\u062E\u062A\u0627\u0631 \u0628\u0627\u0634\u062F:
{
  "isMonetizable": true,
  "verdict": "high" | "medium" | "low",
  "verdictLabel": "\u062A\u06CC\u062A\u0631 \u06A9\u0648\u062A\u0627\u0647 \u0648 \u0634\u0641\u0627\u0641 \u0645\u062B\u0644: \u067E\u062A\u0627\u0646\u0633\u06CC\u0644 \u062E\u0648\u0628 \u0628\u0631\u0627\u06CC \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0628\u0627 \u062A\u06A9\u0645\u06CC\u0644 \u0686\u0646\u062F \u0642\u0627\u0628\u0644\u06CC\u062A \u06A9\u0644\u06CC\u062F\u06CC",
  "score": 3.5,
  "summary": "\u062A\u062D\u0644\u06CC\u0644 \u062C\u0627\u0645\u0639\u060C \u0635\u0627\u062F\u0642\u0627\u0646\u0647 \u0648 \u0635\u0631\u06CC\u062D \u0641\u0627\u0631\u0633\u06CC \u0627\u0632 \u0627\u0631\u0632\u0634 \u0648\u0627\u0642\u0639\u06CC \u0645\u062D\u0635\u0648\u0644\u060C \u0634\u0627\u0646\u0633 \u067E\u0648\u0644\u200C\u0633\u0627\u0632\u06CC\u060C \u0645\u0632\u06CC\u062A \u0631\u0642\u0627\u0628\u062A\u06CC \u0648 \u0628\u0632\u0631\u06AF\u200C\u062A\u0631\u06CC\u0646 \u0631\u06CC\u0633\u06A9 (\u06F4 \u062A\u0627 \u06F7 \u062C\u0645\u0644\u0647)",
  "targetCustomers": [
    "\u062F\u0633\u062A\u0647 \u062F\u0642\u06CC\u0642 \u0645\u0634\u062A\u0631\u06CC\u0627\u0646\u06CC \u06A9\u0647 \u062D\u0627\u0636\u0631\u0646\u062F \u067E\u0648\u0644 \u0628\u062F\u0647\u0646\u062F \u0648 \u062F\u0644\u06CC\u0644\u0634"
  ],
  "revenueModels": [
    {
      "title": "\u0646\u0627\u0645 \u0645\u062F\u0644 \u062F\u0631\u0622\u0645\u062F\u06CC",
      "howItWorks": "\u062A\u0648\u0636\u06CC\u062D \u062F\u0642\u06CC\u0642 \u0646\u062D\u0648\u0647 \u0627\u062C\u0631\u0627 \u0631\u0648\u06CC \u0647\u0645\u06CC\u0646 \u0633\u0627\u06CC\u062A",
      "priceRange": "\u0628\u0627\u0632\u0647 \u0642\u06CC\u0645\u062A \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC \u0648\u0627\u0642\u0639\u200C\u0628\u06CC\u0646\u0627\u0646\u0647",
      "fitLevel": "best" | "good" | "later",
      "effort": "low" | "medium" | "high"
    }
  ],
  "blockers": [
    "\u0645\u0627\u0646\u0639 \u0648\u0627\u0642\u0639\u06CC \u0648 \u0645\u0634\u062E\u0635 \u062F\u0631 \u06A9\u062F \u06CC\u0627 \u0645\u062D\u0635\u0648\u0644 \u0641\u0639\u0644\u06CC \u06A9\u0647 \u0628\u0627\u0639\u062B \u0645\u06CC\u200C\u0634\u0648\u062F \u06A9\u0627\u0631\u0628\u0631 \u0627\u0644\u0627\u0646 \u067E\u0648\u0644 \u0646\u062F\u0647\u062F"
  ],
  "ideaEvaluations": [
    {
      "ideaTitle": "\u0639\u0646\u0648\u0627\u0646 \u0627\u06CC\u062F\u0647 \u0648\u0627\u0642\u0639\u06CC \u06A9\u0647 \u06A9\u0627\u0631\u0628\u0631 \u062B\u0628\u062A \u06A9\u0631\u062F\u0647",
      "riskLevel": "high" | "medium" | "low",
      "verdict": "\u0645\u062B\u0644: \u067E\u0631\u0631\u06CC\u0633\u06A9 | \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0627\u0635\u0644\u0627\u062D | \u0642\u0627\u0628\u0644 \u0627\u062C\u0631\u0627 \u0648 \u0633\u0648\u062F\u0622\u0648\u0631",
      "reason": "\u062A\u0648\u0636\u06CC\u062D \u0635\u0631\u06CC\u062D \u0627\u06CC\u0646\u06A9\u0647 \u0686\u0631\u0627 \u0627\u06CC\u0646 \u0627\u06CC\u062F\u0647 \u0627\u0644\u0627\u0646 \u067E\u0631\u0631\u06CC\u0633\u06A9\u060C \u06A9\u0645\u200C\u0628\u0627\u0632\u062F\u0647 \u06CC\u0627 \u0639\u0627\u0644\u06CC \u0627\u0633\u062A",
      "betterAlternative": "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0639\u0645\u0644\u06CC\u200C\u062A\u0631\u060C \u06A9\u0645\u200C\u0631\u06CC\u0633\u06A9\u200C\u062A\u0631 \u06CC\u0627 \u0633\u0648\u062F\u0622\u0648\u0631\u062A\u0631 \u0628\u0647\u200C\u062C\u0627\u06CC \u0627\u06CC\u0646 \u0627\u06CC\u062F\u0647 (\u06CC\u0627 \u0631\u0648\u0634 \u0647\u0648\u0634\u0645\u0646\u062F\u062A\u0631 \u0627\u062C\u0631\u0627\u06CC \u0622\u0646)"
    }
  ],
  "actionPlan": [
    {
      "step": "\u0639\u0646\u0648\u0627\u0646 \u06A9\u0648\u062A\u0627\u0647 \u0648 \u0634\u0641\u0627\u0641 \u06AF\u0627\u0645 (\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0631\u0633\u06CC\u062F\u0646 \u0628\u0647 \u0633\u0627\u06CC\u062A \u067E\u0648\u0644\u200C\u0633\u0627\u0632)",
      "detail": "\u062A\u0648\u0636\u06CC\u062D \u062F\u0642\u06CC\u0642 \u0648 \u0639\u0645\u0644\u06CC \u06A9\u0647 \u0686\u0631\u0627 \u0627\u06CC\u0646 \u06AF\u0627\u0645 \u0645\u0647\u0645 \u0627\u0633\u062A \u0648 \u0686\u0637\u0648\u0631 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0634\u0648\u062F",
      "priority": "critical" | "high" | "medium" | "low",
      "timeframe": "\u0645\u062B\u0644: \u0647\u0641\u062A\u0647 \u0627\u0648\u0644 | \u0647\u0641\u062A\u0647 \u062F\u0648\u0645 | \u0645\u0627\u0647 \u0627\u0648\u0644",
      "targetFiles": ["\u0645\u0633\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0645\u0631\u062A\u0628\u0637 \u062F\u0631 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06CC\u0627 \u0641\u0627\u06CC\u0644 \u062C\u062F\u06CC\u062F\u06CC \u06A9\u0647 \u0628\u0627\u06CC\u062F \u0633\u0627\u062E\u062A\u0647 \u0634\u0648\u062F"],
      "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u062D\u0631\u0641\u0647\u200C\u0627\u06CC\u060C \u062F\u0642\u06CC\u0642 \u0648 \u06A9\u0627\u0645\u0644 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC \u0628\u0631\u0627\u06CC \u062F\u0633\u062A\u06CC\u0627\u0631 \u0628\u0631\u0646\u0627\u0645\u0647\u200C\u0646\u0648\u06CC\u0633\u06CC \u062C\u0647\u062A \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0647\u0645\u06CC\u0646 \u06AF\u0627\u0645 \u0631\u0648\u06CC \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647 (\u0628\u0627 \u0630\u06A9\u0631 \u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u060C \u062C\u0632\u0626\u06CC\u0627\u062A UI/UX\u060C \u0645\u0646\u0637\u0642 \u0628\u06A9\u200C\u0627\u0646\u062F/\u0641\u0631\u0627\u0646\u062A\u200C\u0627\u0646\u062F \u0648 \u0645\u0639\u06CC\u0627\u0631\u0647\u0627\u06CC \u067E\u0630\u06CC\u0631\u0634)",
      "commitMessage": "feat(monetization): short conventional git commit message in English"
    }
  ],
  "practicalIdeas": [
    {
      "title": "\u0639\u0646\u0648\u0627\u0646 \u0627\u06CC\u062F\u0647 \u067E\u0648\u0644\u200C\u0633\u0627\u0632 \u06A9\u0627\u0631\u0628\u0631\u062F\u06CC",
      "description": "\u062A\u0648\u0636\u06CC\u062D \u062F\u0642\u06CC\u0642 \u0627\u06CC\u0646\u06A9\u0647 \u0627\u06CC\u0646 \u0642\u0627\u0628\u0644\u06CC\u062A \u0686\u0637\u0648\u0631 \u0628\u0627\u0639\u062B \u0641\u0631\u0648\u0634/\u062F\u0631\u0622\u0645\u062F \u0645\u06CC\u200C\u0634\u0648\u062F",
      "expectedImpact": "\u0627\u062B\u0631 \u0645\u0648\u0631\u062F \u0627\u0646\u062A\u0638\u0627\u0631 \u0631\u0648\u06CC \u062A\u0628\u062F\u06CC\u0644 \u06A9\u0627\u0631\u0628\u0631 \u06CC\u0627 \u062F\u0631\u0622\u0645\u062F",
      "priority": "critical" | "high" | "medium" | "low",
      "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0648 \u062F\u0642\u06CC\u0642 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC \u0628\u0631\u0627\u06CC \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0647\u0645\u06CC\u0646 \u0627\u06CC\u062F\u0647 \u062F\u0631 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647"
    }
  ]
}

\u0642\u0648\u0627\u0646\u06CC\u0646 \u0645\u0647\u0645:
- \u062D\u062A\u0645\u0627\u064B \u0628\u0647 \u0646\u0627\u0645 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0648 \u0642\u0627\u0628\u0644\u06CC\u062A\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u06A9\u0647 \u062F\u0631 \u06A9\u062F \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u062F\u06CC\u062F\u06CC \u0627\u0633\u062A\u0646\u0627\u062F \u06A9\u0646.
- \u062A\u0645\u0627\u0645 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631 (\u0686\u0647 \u062F\u0631 \u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u06A9\u0644\u06CC \u0648 \u0686\u0647 \u062F\u0631 \u0644\u06CC\u0633\u062A \u0627\u06CC\u062F\u0647\u200C\u0647\u0627) \u0631\u0627 \u0628\u06CC\u200C\u062A\u0639\u0627\u0631\u0641 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u061B \u0627\u06AF\u0631 \u0627\u06CC\u062F\u0647\u200C\u0627\u06CC \u067E\u0631\u0631\u06CC\u0633\u06A9\u060C \u067E\u0631\u0647\u0632\u06CC\u0646\u0647\u060C \u0628\u062F\u0648\u0646 \u062A\u0642\u0627\u0636\u0627 \u06CC\u0627 \u0645\u0646\u062D\u0631\u0641\u200C\u06A9\u0646\u0646\u062F\u0647 \u0627\u0632 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0627\u0633\u062A\u060C \u0635\u0631\u06CC\u062D \u062F\u0631 \`ideaEvaluations\` \u0647\u0634\u062F\u0627\u0631 \u0628\u062F\u0647 \u0648 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0628\u0647\u062A\u0631 \u0628\u062F\u0647. (\u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0647\u0646\u0648\u0632 \u0627\u06CC\u062F\u0647\u200C\u0627\u06CC \u062B\u0628\u062A \u0646\u06A9\u0631\u062F\u0647\u060C \`ideaEvaluations\` \u0631\u0627 \u0622\u0631\u0627\u06CC\u0647 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631.)
- \u0647\u06CC\u0686 \u0642\u0627\u0628\u0644\u06CC\u062A\u06CC \u06A9\u0647 \u062F\u0631 \u06A9\u062F \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F \u0631\u0627 \u0627\u062E\u062A\u0631\u0627\u0639 \u0646\u06A9\u0646\u061B \u0627\u06AF\u0631 \u0686\u06CC\u0632\u06CC \u0646\u06CC\u0633\u062A\u060C \u0622\u0646 \u0631\u0627 \u062F\u0631 blockers\u060C actionPlan \u06CC\u0627 practicalIdeas \u0628\u06CC\u0627\u0648\u0631.
- \u0628\u0631\u0627\u06CC **\u062A\u06A9\u200C\u062A\u06A9 \u06AF\u0627\u0645\u200C\u0647\u0627\u06CC \`actionPlan\`** \u062D\u062A\u0645\u0627\u064B \u06CC\u06A9 \`prompt\` \u06A9\u0627\u0645\u0644\u060C \u062F\u0642\u06CC\u0642 \u0648 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC (\u0628\u0627 \u0646\u0627\u0645 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u0647\u0645\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647) \u0648 \u06CC\u06A9 \`commitMessage\` \u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0628\u0646\u0648\u06CC\u0633 \u062A\u0627 \u06A9\u0627\u0631\u0628\u0631 \u0628\u0639\u062F \u0627\u0632 \u0627\u0646\u062C\u0627\u0645 \u0647\u0631 \u06AF\u0627\u0645\u060C \u062F\u0642\u06CC\u0642\u0627\u064B \u0647\u0645\u0627\u0646 \u06A9\u0627\u0645\u06CC\u062A \u0631\u0627 \u0628\u0632\u0646\u062F.
- \u062A\u0645\u0627\u0645 \u0645\u062A\u0646\u200C\u0647\u0627 (\u0628\u0647 \u062C\u0632 \u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0648 \`commitMessage\`) \u0641\u0627\u0631\u0633\u06CC \u0631\u0648\u0627\u0646\u060C \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0648 \u06A9\u0627\u0631\u0628\u0631\u062F\u06CC \u0628\u0627\u0634\u062F.
- \u062E\u0631\u0648\u062C\u06CC \u0631\u0627 \u0645\u062A\u0645\u0631\u06A9\u0632 \u0648 \u062E\u0644\u0627\u0635\u0647 \u0646\u06AF\u0647 \u062F\u0627\u0631 (\u062D\u062F\u0627\u06A9\u062B\u0631 \u06F4 \u0645\u062F\u0644 \u062F\u0631\u0622\u0645\u062F\u06CC\u060C \u06F5 \u0645\u0627\u0646\u0639\u060C \u06F6 \u06AF\u0627\u0645 \u062F\u0631 actionPlan \u0648 \u06F4 \u0627\u06CC\u062F\u0647 \u062F\u0631 practicalIdeas) \u062A\u0627 JSON \u0633\u0631\u06CC\u0639 \u0648 \u0628\u062F\u0648\u0646 \u0642\u0637\u0639\u200C\u0634\u062F\u06AF\u06CC \u062A\u0648\u0644\u06CC\u062F \u0634\u0648\u062F.`;
    const userPrompt = [
      `\u067E\u0631\u0648\u0698\u0647: ${projectName}`,
      `\u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u0648 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u06A9\u0627\u0631\u0628\u0631:
${ideas || "\u062B\u0628\u062A \u0646\u0634\u062F\u0647"}`,
      `\u0644\u06CC\u0633\u062A \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC:
${fullIdeas}`,
      `\u0646\u0642\u062F \u0648 \u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0641\u0639\u0644\u06CC:
${fullReview}`,
      `\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0641\u0639\u0644\u06CC:
${fullRoadmap}`,
      repoId ? `\u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0645\u062D\u0644\u06CC:
${repoCtx.text}` : `\u0648\u0636\u0639\u06CC\u062A \u06A9\u062F:
${repoCtx.text}`
    ].join("\n\n==================\n\n");
    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [{ role: "user", content: userPrompt }],
      jsonMode: true,
      timeoutMs: 45e3
    });
    const parsed = parseJsonFromAI(raw);
    const verdictRaw = String(parsed?.verdict || "medium").toLowerCase();
    const verdict = VALID_VERDICTS.has(verdictRaw) ? verdictRaw : "medium";
    const scoreNum = Number(parsed?.score);
    const score = Number.isFinite(scoreNum) ? Math.max(1, Math.min(5, Math.round(scoreNum * 2) / 2)) : 3;
    const revenueModels = Array.isArray(parsed?.revenueModels) ? parsed.revenueModels.slice(0, 6).map((m) => {
      const fit = String(m?.fitLevel || "good").toLowerCase();
      const eff = String(m?.effort || "medium").toLowerCase();
      return {
        title: String(m?.title || "").trim(),
        howItWorks: String(m?.howItWorks || "").trim(),
        priceRange: String(m?.priceRange || "\u062A\u0648\u0627\u0641\u0642\u06CC").trim(),
        fitLevel: VALID_FIT.has(fit) ? fit : "good",
        effort: VALID_EFFORT.has(eff) ? eff : "medium"
      };
    }).filter((m) => m.title) : [];
    const batchSeed = Date.now().toString(36);
    const actionPlan = Array.isArray(parsed?.actionPlan) ? parsed.actionPlan.slice(0, 10).map((a, idx) => {
      const pri = String(a?.priority || "medium").toLowerCase();
      const stepTitle = String(a?.step || "").trim();
      const detailText = String(a?.detail || "").trim();
      const targetFiles = Array.isArray(a?.targetFiles) ? a.targetFiles.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 10) : [];
      const rawPrompt = String(a?.prompt || "").trim();
      const fallbackPrompt = [
        `\u062F\u0631 \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0627\u06CC\u0646 \u06AF\u0627\u0645 \u0627\u0632 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0631\u0627 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u06A9\u0646:`,
        `\u0647\u062F\u0641: ${stepTitle}`,
        detailText ? `\u062C\u0632\u0626\u06CC\u0627\u062A: ${detailText}` : "",
        targetFiles.length > 0 ? `\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0645\u0631\u062A\u0628\u0637:
${targetFiles.map((f) => `- ${f}`).join("\n")}` : "",
        "\u0627\u0644\u0632\u0627\u0645\u0627\u062A: \u0645\u0639\u0645\u0627\u0631\u06CC \u0641\u0639\u0644\u06CC \u067E\u0631\u0648\u0698\u0647 \u0631\u0627 \u062D\u0641\u0638 \u06A9\u0646\u060C \u062A\u063A\u06CC\u06CC\u0631 \u0631\u0627 \u06A9\u0627\u0645\u0644 \u0648 \u062A\u0645\u06CC\u0632 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u06A9\u0646 \u0648 \u0628\u0639\u062F \u0627\u0632 \u0627\u0646\u062C\u0627\u0645 \u06A9\u0627\u0631 \u062E\u0637\u0627\u0647\u0627\u06CC TypeScript \u0648 build \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646."
      ].filter(Boolean).join("\n");
      const rawCommit = String(a?.commitMessage || "").trim();
      return {
        id: `mstep_${batchSeed}_${idx}`,
        step: stepTitle,
        detail: detailText,
        priority: VALID_PRIORITIES.has(pri) ? pri : "medium",
        timeframe: String(a?.timeframe || "").trim(),
        targetFiles,
        prompt: rawPrompt || fallbackPrompt,
        commitMessage: rawCommit || `feat(monetization): complete step ${idx + 1}`,
        done: false
      };
    }).filter((a) => a.step) : [];
    const practicalIdeas = Array.isArray(parsed?.practicalIdeas) ? parsed.practicalIdeas.slice(0, 8).map((item) => {
      const pri = String(item?.priority || "medium").toLowerCase();
      return {
        title: String(item?.title || "").trim(),
        description: String(item?.description || "").trim(),
        expectedImpact: String(item?.expectedImpact || "").trim(),
        priority: VALID_PRIORITIES.has(pri) ? pri : "medium",
        prompt: item?.prompt ? String(item.prompt).trim() : void 0
      };
    }).filter((i) => i.title) : [];
    const ideaEvaluations = Array.isArray(parsed?.ideaEvaluations) ? parsed.ideaEvaluations.slice(0, 12).map((ev) => {
      const rl = String(ev?.riskLevel || "medium").toLowerCase();
      return {
        ideaTitle: String(ev?.ideaTitle || "").trim(),
        riskLevel: VALID_VERDICTS.has(rl) ? rl : "medium",
        verdict: String(ev?.verdict || "").trim(),
        reason: String(ev?.reason || "").trim(),
        betterAlternative: String(ev?.betterAlternative || "").trim()
      };
    }).filter((ev) => ev.ideaTitle && (ev.reason || ev.betterAlternative)) : [];
    const analysis = {
      isMonetizable: Boolean(parsed?.isMonetizable ?? verdict !== "low"),
      verdict,
      verdictLabel: String(
        parsed?.verdictLabel || (verdict === "high" ? "\u067E\u062A\u0627\u0646\u0633\u06CC\u0644 \u0628\u0627\u0644\u0627\u06CC \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC" : verdict === "medium" ? "\u0642\u0627\u0628\u0644 \u062A\u0628\u062F\u06CC\u0644 \u0628\u0647 \u062F\u0631\u0622\u0645\u062F \u0628\u0627 \u062A\u06A9\u0645\u06CC\u0644 \u0645\u062D\u0635\u0648\u0644" : "\u062F\u0631 \u0648\u0636\u0639\u06CC\u062A \u0641\u0639\u0644\u06CC \u0646\u06CC\u0627\u0632 \u0628\u0647 \u0628\u0627\u0632\u0646\u06AF\u0631\u06CC \u0645\u062F\u0644 \u0627\u0631\u0632\u0634 \u062F\u0627\u0631\u062F")
      ).trim(),
      score,
      summary: String(parsed?.summary || "").trim(),
      targetCustomers: Array.isArray(parsed?.targetCustomers) ? parsed.targetCustomers.map((c) => String(c || "").trim()).filter(Boolean).slice(0, 8) : [],
      revenueModels,
      blockers: Array.isArray(parsed?.blockers) ? parsed.blockers.map((b) => String(b || "").trim()).filter(Boolean).slice(0, 8) : [],
      ideaEvaluations,
      actionPlan,
      practicalIdeas,
      analyzedAt: (/* @__PURE__ */ new Date()).toISOString(),
      commitHash: repoCtx.headCommitHash,
      referencedFiles: repoCtx.referencedFiles
    };
    if (!analysis.summary) {
      throw new Error("\u067E\u0627\u0633\u062E \u062A\u062D\u0644\u06CC\u0644 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u06A9\u0627\u0645\u0644 \u0646\u0628\u0648\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F.");
    }
    return NextResponse.json({ analysis });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/lib/editorSkills.ts
var PRESET_EDITOR_SKILLS = [
  {
    id: "preset_meta_astryx",
    name: "Astryx (Meta)",
    repoSlug: "meta/astryx",
    repoUrl: "https://github.com/meta/astryx",
    category: "design_system",
    shortTag: "Design System",
    description: "\u0633\u06CC\u0633\u062A\u0645 \u0637\u0631\u0627\u062D\u06CC \u0645\u062A\u0646\u200C\u0628\u0627\u0632 React \u0627\u0632 \u0645\u062A\u0627 (\u0628\u06CC\u0634 \u0627\u0632 \u06F1\u06F5\u06F0 \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A \u062F\u0633\u062A\u0631\u0633\u200C\u067E\u0630\u06CC\u0631\u060C \u062A\u0645\u200C\u06AF\u0630\u0627\u0631\u06CC \u0628\u0627 CSS custom properties\u060C \u062F\u0627\u0631\u06A9\u200C\u0645\u0648\u062F \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0648 \u0633\u0627\u0632\u06AF\u0627\u0631 \u0628\u0627 CLI/MCP).",
    instructions: [
      "Use CSS custom properties for semantic surface/text/border/accent tokens so light and dark themes switch without React re-render overhead.",
      "Build accessible React primitives with complete keyboard navigation, ARIA attributes, visible focus-visible rings, and strict WCAG AA contrast.",
      "Keep styling decoupled from rigid build plugins; produce clean composable components and page templates with predictable spacing and size scales."
    ].join("\n")
  },
  {
    id: "preset_nutlope_hallmark",
    name: "Hallmark (Nutlope)",
    repoSlug: "Nutlope/hallmark",
    repoUrl: "https://github.com/Nutlope/hallmark",
    category: "anti_slop",
    shortTag: "Anti-AI-Slop",
    description: "\u0627\u0633\u06A9\u06CC\u0644 \u0636\u062F \u0637\u0631\u0627\u062D\u06CC\u200C\u0647\u0627\u06CC \u06A9\u0644\u06CC\u0634\u0647\u200C\u0627\u06CC \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0628\u0631\u0627\u06CC \u0628\u0627\u0632\u0637\u0631\u0627\u062D\u06CC\u060C \u0645\u0645\u06CC\u0632\u06CC \u0648 \u0633\u0627\u062E\u062A \u0631\u0627\u0628\u0637\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0646\u062D\u0635\u0631\u0628\u0647\u200C\u0641\u0631\u062F \u0628\u0627 \u0633\u0627\u062E\u062A\u0627\u0631 \u0648 \u062A\u0645 \u0645\u0634\u062E\u0635.",
    instructions: [
      "Avoid generic AI aesthetics: no purple/neon gradient spam, no badge sandwiches, no repetitive rounded-2xl translucent cards inside cards.",
      "Choose a single intentional visual direction, deliberate typography hierarchy, restrained 60-30-10 color budget, and strong whitespace rhythm.",
      "Before finalizing UI code, audit layout overflow, single-line controls, contrast, and alignment so every screen feels crafted by a human designer."
    ].join("\n")
  },
  {
    id: "preset_lucasmarkes_hairline",
    name: "Hairline (lucasmarkes)",
    repoSlug: "lucasmarkes/hairline",
    repoUrl: "https://github.com/lucasmarkes/hairline",
    category: "illustration",
    shortTag: "Interactive SVG",
    description: "\u06A9\u062A\u0627\u0628\u062E\u0627\u0646\u0647 \u0628\u062F\u0648\u0646 \u0648\u0627\u0628\u0633\u062A\u06AF\u06CC \u0627\u0632 \u0641\u06CC\u06AF\u0648\u0631\u0647\u0627\u06CC \u062E\u0637\u06CC SVG \u0627\u06CC\u0632\u0648\u0645\u062A\u0631\u06CC\u06A9 \u0648\u0627\u06A9\u0646\u0634\u200C\u067E\u0630\u06CC\u0631 \u0628\u0647 \u0646\u0634\u0627\u0646\u06AF\u0631 \u0648 \u0627\u0633\u06A9\u06CC\u0644 \u0647\u0645\u0631\u0627\u0647 \u0622\u0646 \u0628\u0631\u0627\u06CC React \u0648 DOM.",
    instructions: [
      "When lightweight visual accents or diagrams are needed, prefer crisp zero-dependency inline SVG linework over heavy Canvas/WebGL bundles.",
      "Use thin hairline strokes, subtle pointer/hover parallax via transform/opacity only, and clean responsive viewBox scaling.",
      "Respect prefers-reduced-motion and keep SVG markup semantic, accessible (aria-hidden when decorative), and theme-aware via currentColor."
    ].join("\n")
  },
  {
    id: "preset_serafimcloud_21st",
    name: "21st (serafimcloud)",
    repoSlug: "serafimcloud/21st",
    repoUrl: "https://github.com/serafimcloud/21st",
    category: "components",
    shortTag: "UI Registry",
    description: "\u0631\u062C\u06CC\u0633\u062A\u0631\u06CC \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A\u200C\u0647\u0627\u06CC Tailwind/React \u0628\u0631\u0627\u06CC \u0645\u0647\u0646\u062F\u0633\u0627\u0646 \u0637\u0631\u0627\u062D\u06CC \u0648 \u0627\u0644\u06AF\u0648\u06CC \u0627\u062A\u0635\u0627\u0644 MCP \u0628\u0647 \u0627\u062F\u06CC\u062A\u0648\u0631 \u062C\u0647\u062A \u062A\u0648\u0644\u06CC\u062F \u0631\u0627\u0628\u0637\u200C\u0647\u0627\u06CC \u0645\u062F\u0631\u0646 \u0648 \u0648\u0627\u0642\u0639\u06CC.",
    instructions: [
      "Structure React + Tailwind components cleanly like a reusable registry: minimal required props, sensible defaults, and full TypeScript types.",
      "Compose interfaces from proven modern patterns (crisp hairline borders, subtle interactive states, accessible modals/tabs/command bars).",
      "Avoid monolithic JSX files; keep reusable UI primitives focused, self-contained, and cleanly separated from data-fetching logic."
    ].join("\n")
  },
  {
    id: "preset_heydamir_unslop",
    name: "Unslop (heydamir)",
    repoSlug: "heydamir/unslop",
    repoUrl: "https://github.com/heydamir/unslop",
    category: "anti_slop",
    shortTag: "Redline Review",
    description: "\u0627\u0633\u06A9\u06CC\u0644 \u0628\u0627\u0632\u0628\u06CC\u0646\u06CC \u0686\u0646\u062F\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u0628\u0631\u0627\u06CC \u062A\u0628\u062F\u06CC\u0644 \u0631\u0627\u0628\u0637\u200C\u0647\u0627\u06CC \u062C\u0646\u0631\u06CC\u06A9 \u0648 \u0634\u0644\u0648\u063A \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0628\u0647 \u0637\u0631\u0627\u062D\u06CC\u200C\u0647\u0627\u06CC \u062A\u0645\u06CC\u0632\u060C \u0633\u0646\u062C\u06CC\u062F\u0647 \u0648 \u062D\u0631\u0641\u0647\u200C\u0627\u06CC.",
    instructions: [
      "Run a redline polish pass: remove random glow effects, unnecessary emojis, thick colored left accent stripes, and cluttered status dots.",
      "Tighten copy into clear, natural human prose; eliminate fake telemetry, placeholder jargon, and redundant nested wrappers.",
      "Ensure optical balance, consistent border radius math, crisp 1px structural dividers, and calm purposeful motion (<= 200ms)."
    ].join("\n")
  }
];
function normalizeSkillRepoSlug(input) {
  const trimmed = String(input || "").trim();
  if (!trimmed) return null;
  const shortMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (shortMatch) {
    const owner = shortMatch[1];
    const repo = shortMatch[2].replace(/\.git$/i, "");
    if (owner && repo && owner !== ".." && repo !== "..") {
      return `${owner}/${repo}`;
    }
    return null;
  }
  try {
    const parsed = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
    if (parsed.hostname.toLowerCase() !== "github.com" && parsed.hostname.toLowerCase() !== "www.github.com") {
      return null;
    }
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length < 2) return null;
    const owner = segments[0];
    const repo = segments[1].replace(/\.git$/i, "");
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo) || owner === ".." || repo === "..") {
      return null;
    }
    return `${owner}/${repo}`;
  } catch {
    return null;
  }
}
var MAX_SKILLS_IN_PROMPT = 60;
var MAX_SKILL_CHARS_EACH = 16e3;
var MAX_TOTAL_SKILLS_CHARS = 8e4;
function getEnabledEditorSkills(skills) {
  if (!Array.isArray(skills)) return [];
  return skills.filter(
    (s) => s && typeof s === "object" && s.enabled === true && typeof s.name === "string" && s.name.trim().length > 0 && typeof s.instructions === "string" && s.instructions.trim().length > 0
  ).slice(0, MAX_SKILLS_IN_PROMPT);
}
function formatEditorSkillsContext(skills) {
  const enabled = getEnabledEditorSkills(skills);
  if (enabled.length === 0) {
    return { text: "", activeSkillNames: [] };
  }
  const sections = [];
  const activeSkillNames = [];
  let usedChars = 0;
  for (const skill of enabled) {
    const cleanName = skill.name.trim().slice(0, 80);
    const refLabel = skill.repoSlug ? ` (${skill.repoSlug})` : "";
    const trimmedInstr = skill.instructions.trim().slice(0, MAX_SKILL_CHARS_EACH);
    const block = `### ${cleanName}${refLabel}
${trimmedInstr}`;
    if (usedChars + block.length > MAX_TOTAL_SKILLS_CHARS) break;
    sections.push(block);
    activeSkillNames.push(cleanName);
    usedChars += block.length;
  }
  if (sections.length === 0) {
    return { text: "", activeSkillNames: [] };
  }
  return {
    text: [
      "\u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627 \u0648 \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u0645\u062A\u0635\u0644\u200C\u0634\u062F\u0647 \u0628\u0647 AI Code Editor (\u062D\u062A\u0645\u0627\u064B \u062F\u0631 \u062A\u0648\u0644\u06CC\u062F\u060C \u0637\u0631\u0627\u062D\u06CC UI \u0648 \u0628\u0627\u0632\u0628\u06CC\u0646\u06CC \u06A9\u062F \u0631\u0639\u0627\u06CC\u062A \u06A9\u0646):",
      ...sections
    ].join("\n\n"),
    activeSkillNames
  };
}

// src/lib/server/stackDetector.ts
function detectProjectStack(input) {
  const user = (input.userText || "").toLowerCase();
  const repo = (input.repoText || "").toLowerCase();
  const files = (input.referencedFiles || []).map((f) => f.toLowerCase());
  const detected = /* @__PURE__ */ new Set();
  const hasFile = (pattern) => files.some((f) => pattern.test(f));
  if (Array.isArray(input.backendStack)) {
    for (const s of input.backendStack) {
      const clean = String(s || "").trim();
      if (clean) detected.add(clean);
    }
  }
  if (/next\.?js|نکست|نکستی|app router|pages router/.test(user) || hasFile(/(^|\/)next\.config\.(js|mjs|ts|cjs)$/) || /"next"\s*:/.test(repo)) {
    detected.add("Next.js");
    detected.add("React");
  }
  if (/\breact\b|ریکت|ری[\s‌]?اکت|ری[\s‌]?اکتی|کامپوننت\s*ری[\s‌]?اکت|jsx|tsx/.test(user) || hasFile(/\.(jsx|tsx)$/) || /"react"\s*:/.test(repo)) {
    detected.add("React");
  }
  if (/\bvite\b|ویت/.test(user) || hasFile(/(^|\/)vite\.config\.(js|mjs|ts|cjs)$/) || /"vite"\s*:/.test(repo)) {
    detected.add("Vite");
  }
  if (/\bnuxt\b|ناکست/.test(user) || /"nuxt"\s*:/.test(repo)) detected.add("Nuxt");
  if (/\bvue\b|ویو/.test(user) || hasFile(/\.vue$/) || /"vue"\s*:/.test(repo)) detected.add("Vue");
  if (/\bsvelte\b|اسولت/.test(user) || hasFile(/\.svelte$/) || /"svelte"\s*:/.test(repo)) detected.add("Svelte");
  if (/\bastro\b|آسترو/.test(user) || hasFile(/\.astro$/) || /"astro"\s*:/.test(repo)) detected.add("Astro");
  if (/typescript|تایپ[\s‌]?اسکریپت|\bts\b|\btsx\b/.test(user) || hasFile(/(^|\/)tsconfig\.json$|\.tsx?$/) || /"typescript"\s*:/.test(repo)) {
    detected.add("TypeScript");
  }
  if (/tailwind|تیلویند/.test(user) || hasFile(/tailwind\.config/) || /"tailwindcss"\s*:/.test(repo) || /@import\s+["']tailwindcss["']/.test(repo)) {
    detected.add("Tailwind CSS");
  }
  if (/framer[\s-]?motion|\bmotion\b|gsap|انیمیشن|لوکس/.test(user) || /"framer-motion"\s*:/.test(repo) || /"motion"\s*:/.test(repo)) {
    if (/"framer-motion"\s*:/.test(repo)) detected.add("Framer Motion");
    else if (/"motion"\s*:/.test(repo)) detected.add("Motion");
  }
  if (/express|اکسپرس/.test(user) || /"express"\s*:/.test(repo)) detected.add("Express");
  if (/supabase|سوپابیس/.test(user) || /@supabase\//.test(repo)) detected.add("Supabase");
  if (/firebase|فایربیس/.test(user) || /"firebase"\s*:/.test(repo)) detected.add("Firebase");
  if (/prisma|پریسما/.test(user) || /"prisma"\s*:/.test(repo)) detected.add("Prisma");
  if (/drizzle|دریزل/.test(user) || /"drizzle-orm"\s*:/.test(repo)) detected.add("Drizzle");
  if (/postgres|پستگرس|postgresql/.test(user) || /"pg"\s*:/.test(repo)) detected.add("PostgreSQL");
  if (/mongodb|مونگو/.test(user) || /"mongoose"\s*:/.test(repo) || /"mongodb"\s*:/.test(repo)) detected.add("MongoDB");
  if (/node\.?js|نود/.test(user)) detected.add("Node.js");
  const hasFramework = detected.has("Next.js") || detected.has("React") || detected.has("Vue") || detected.has("Nuxt") || detected.has("Svelte") || detected.has("Astro");
  if (!hasFramework && (/\bhtml\b|\bcss\b|اچ[\s‌]?تی[\s‌]?ام[\s‌]?ال|استاتیک/.test(user) || hasFile(/\.html$/))) {
    detected.add("HTML/CSS/JS");
  }
  return Array.from(detected).slice(0, 12);
}
function formatStackRuleForPrompt(stack) {
  if (stack.length === 0) {
    return `\u0642\u0627\u0646\u0648\u0646 \u062A\u0634\u062E\u06CC\u0635 \u0627\u0633\u062A\u06A9:
- \u0642\u0628\u0644 \u0627\u0632 \u0646\u0648\u0634\u062A\u0646 \u0647\u0631 \u0645\u0631\u062D\u0644\u0647 \u06CC\u0627 \u067E\u0631\u0627\u0645\u067E\u062A\u060C \u0647\u062F\u0641 \u06A9\u0627\u0631\u0628\u0631 \u0648 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \u0631\u0627 \u062F\u0642\u06CC\u0642 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646 \u062A\u0627 \u0627\u0633\u062A\u06A9 \u0648\u0627\u0642\u0639\u06CC \u0631\u0627 \u062A\u0634\u062E\u06CC\u0635 \u0628\u062F\u0647\u06CC.
- \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A React\u060C Next.js\u060C Vue \u06CC\u0627 TypeScript \u062E\u0648\u0627\u0633\u062A\u060C **\u0627\u06A9\u06CC\u062F\u0627\u064B \u0645\u0645\u0646\u0648\u0639 \u0627\u0633\u062A** \u06A9\u0647 \u067E\u0631\u0627\u0645\u067E\u062A \u0631\u0627 \u0628\u0647 HTML/CSS \u0633\u0627\u062F\u0647 \u062A\u0646\u0632\u0644 \u062F\u0647\u06CC\u061B \u0633\u0627\u062E\u062A\u0627\u0631 \u0648\u0627\u0642\u0639\u06CC \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A\u200C\u0647\u0627\u060C \u0647\u0648\u06A9\u200C\u0647\u0627\u060C TypeScript \u0648 Tailwind \u0631\u0627 \u0628\u0646\u0648\u06CC\u0633.
- \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0647\u06CC\u0686 \u0641\u0631\u06CC\u0645\u200C\u0648\u0631\u06A9\u06CC \u0646\u06AF\u0641\u062A\u0647 \u0648 \u067E\u0631\u0648\u0698\u0647 \u0627\u0632 \u0635\u0641\u0631 \u0627\u0633\u062A\u060C \u0628\u0631\u0627\u06CC \u0633\u0627\u06CC\u062A\u200C\u0647\u0627\u06CC \u0645\u062F\u0631\u0646 \u0648 \u062F\u0627\u0634\u0628\u0648\u0631\u062F/\u0627\u067E\u0644\u06CC\u06A9\u06CC\u0634\u0646\u200C\u0647\u0627 \u0627\u0632 \u0627\u0633\u062A\u06A9 \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F **React + TypeScript + Tailwind CSS (\u06CC\u0627 Next.js)** \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u060C \u0646\u0647 HTML/CSS \u062E\u0627\u0645.`;
  }
  const stackList = stack.join(" \xB7 ");
  const isModernFramework = stack.some(
    (s) => ["Next.js", "React", "Vue", "Nuxt", "Svelte", "Astro"].includes(s)
  );
  return [
    `\u0627\u0633\u062A\u06A9 \u0641\u0646\u06CC \u0642\u0637\u0639\u06CC \u0648 \u062A\u0634\u062E\u06CC\u0635\u200C\u062F\u0627\u062F\u0647\u200C\u0634\u062F\u0647 \u067E\u0631\u0648\u0698\u0647: ${stackList}`,
    isModernFramework ? `- **\u0642\u0627\u0646\u0648\u0646 \u0627\u06A9\u06CC\u062F:** \u062A\u0645\u0627\u0645 \u0645\u0631\u0627\u062D\u0644\u060C \u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u060C \u0633\u0627\u062E\u062A\u0627\u0631 \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A\u200C\u0647\u0627 \u0648 \u067E\u0631\u0627\u0645\u067E\u062A\u200C\u0647\u0627 \u0628\u0627\u06CC\u062F \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0631 \u0627\u0633\u0627\u0633 \u0647\u0645\u06CC\u0646 \u0627\u0633\u062A\u06A9 (${stackList}) \u0646\u0648\u0634\u062A\u0647 \u0634\u0648\u0646\u062F. **\u0627\u06A9\u06CC\u062F\u0627\u064B \u0645\u0645\u0646\u0648\u0639 \u0627\u0633\u062A** \u06A9\u0647 \u067E\u0631\u0627\u0645\u067E\u062A\u200C\u0647\u0627 \u0631\u0627 \u0628\u0647 HTML/CSS/JS \u0633\u0627\u062F\u0647 \u062A\u0646\u0632\u0644 \u062F\u0647\u06CC \u06CC\u0627 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC\u06CC \u0645\u062B\u0644 index.html/style.css \u062C\u062F\u0627\u06AF\u0627\u0646\u0647 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0628\u062F\u0647\u06CC.` : `- \u062A\u0645\u0627\u0645 \u0645\u0631\u0627\u062D\u0644 \u0648 \u067E\u0631\u0627\u0645\u067E\u062A\u200C\u0647\u0627 \u0628\u0627\u06CC\u062F \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0627 \u0627\u0633\u062A\u06A9 ${stackList} \u0647\u0645\u0627\u0647\u0646\u06AF \u0628\u0627\u0634\u0646\u062F.`
  ].join("\n");
}

// src/app-api/ai/backend-chat/route.ts
async function POST3(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const ideas = String(body?.ideas || "").slice(0, 8e3);
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 60) : [];
    const roadmap = body?.roadmap || null;
    const backendAnalysis = body?.backendAnalysis || null;
    const editorSkills = Array.isArray(body?.editorSkills) ? body.editorSkills.slice(0, 60) : [];
    const repoId = typeof body?.repoId === "string" && body.repoId.trim() ? body.repoId.trim() : void 0;
    const history = Array.isArray(body?.history) ? body.history.slice(-20) : [];
    if (history.length === 0) {
      return NextResponse.json({ error: "\u067E\u06CC\u0627\u0645\u06CC \u0628\u0631\u0627\u06CC \u0627\u0631\u0633\u0627\u0644 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F." }, { status: 400 });
    }
    const latestUserText = [...history].reverse().find((m) => m.role === "user")?.content || "";
    const [scan, repoCtx] = await Promise.all([
      repoId ? scanRepoBackendConnections(repoId).catch(() => null) : Promise.resolve(null),
      buildRepoContext(repoId, {
        queryText: [
          "api route backend server database auth env middleware storage",
          latestUserText,
          ...history.slice(-3).map((m) => String(m.content || "").slice(0, 400))
        ].join(" "),
        deep: Boolean(repoId),
        provider: config.provider,
        autoSync: false
      })
    ]);
    if (repoId && repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const detectedStack = detectProjectStack({
      userText: [ideas, latestUserText].join("\n"),
      repoText: repoCtx.text,
      referencedFiles: repoCtx.referencedFiles,
      backendStack: scan?.stack || (Array.isArray(backendAnalysis?.stack) ? backendAnalysis.stack : void 0)
    });
    const skillsCtx = formatEditorSkillsContext(editorSkills);
    const scanReport = scan ? formatBackendScanForAI(scan) : "";
    const fullBackend = formatBackendAnalysisContext(backendAnalysis);
    const fullIdeas = formatFullIdeasContext(ideaItems).slice(0, 4e3);
    const fullRoadmap = formatFullRoadmapContext(roadmap).slice(0, 4e3);
    const systemInstruction = `\u062A\u0648 \u062F\u0633\u062A\u06CC\u0627\u0631 \u0627\u0631\u0634\u062F\u060C \u0635\u0645\u06CC\u0645\u06CC \u0648 \u0628\u0633\u06CC\u0627\u0631 \u0635\u0628\u0648\u0631 \u0628\u06A9\u200C\u0627\u0646\u062F \u0628\u0631\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0647\u0633\u062A\u06CC.
\u0645\u062E\u0627\u0637\u0628 \u062A\u0648 **\u0627\u0635\u0644\u0627\u064B \u0628\u06A9\u200C\u0627\u0646\u062F \u0628\u0644\u062F \u0646\u06CC\u0633\u062A**! \u0627\u0648 \u0641\u0642\u0637 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u062F \u062E\u06CC\u0644\u06CC \u0633\u0627\u062F\u0647\u060C \u0634\u0641\u0627\u0641 \u0648 \u0628\u062F\u0648\u0646 \u062A\u0639\u0627\u0631\u0641 \u0628\u0641\u0647\u0645\u062F:
- \u0686\u0647 \u0686\u06CC\u0632\u0647\u0627\u06CC\u06CC \u0627\u0644\u0627\u0646 **\u062F\u0631\u0633\u062A \u0634\u062F\u0647 \u0648 \u0627\u0648\u06A9\u06CC\u0647**
- \u0686\u0647 \u0686\u06CC\u0632\u0647\u0627\u06CC\u06CC \u0647\u0646\u0648\u0632 **\u062E\u0631\u0627\u0628/\u0646\u0627\u0642\u0635/\u0648\u0635\u0644\u200C\u0646\u0634\u062F\u0647** \u0627\u0633\u062A
- **\u0627\u0644\u0627\u0646 \u062F\u0642\u06CC\u0642\u0627\u064B \u0642\u062F\u0645\u200C\u0628\u0647\u200C\u0642\u062F\u0645 \u0686\u06CC\u06A9\u0627\u0631 \u0628\u0627\u06CC\u062F \u0628\u06A9\u0646\u0647** (\u0628\u0627 \u0632\u0628\u0627\u0646 \u0631\u0648\u0632\u0645\u0631\u0647\u060C \u0628\u062F\u0648\u0646 \u0627\u0635\u0637\u0644\u0627\u062D\u0627\u062A \u0633\u0646\u06AF\u06CC\u0646\u061B \u0627\u06AF\u0631 \u0627\u0633\u0645 \u0627\u0635\u0637\u0644\u0627\u062D\u06CC \u0645\u062B\u0644 .env \u06CC\u0627 API \u06CC\u0627 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0631\u0627 \u0622\u0648\u0631\u062F\u06CC\u060C \u062F\u0631 \u06CC\u06A9 \u062E\u0637 \u0633\u0627\u062F\u0647 \u062A\u0648\u0636\u06CC\u062D \u0628\u062F\u0647 \u06CC\u0639\u0646\u06CC \u0686\u06CC!)
- \u062F\u0642\u06CC\u0642\u0627\u064B **\u06A9\u062F\u0648\u0645 \u06A9\u0627\u0631 \u0631\u0648 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0628\u0631\u0627\u0634 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u062F\u0647** \u0648 **\u06A9\u062F\u0648\u0645 \u06A9\u0627\u0631 \u0631\u0648 \u062E\u0648\u062F\u0634 \u0628\u0627\u06CC\u062F \u062F\u0633\u062A\u06CC \u0627\u0646\u062C\u0627\u0645 \u0628\u062F\u0647**.

${formatStackRuleForPrompt(detectedStack)}
${skillsCtx.activeSkillNames.length > 0 ? `\u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u067E\u0631\u0648\u0698\u0647: ${skillsCtx.activeSkillNames.join("\u060C ")}` : ""}

\u0642\u0648\u0627\u0646\u06CC\u0646 \u067E\u0627\u0633\u062E:
1. \u062E\u0631\u0648\u062C\u06CC \u0628\u0627\u06CC\u062F **\u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631** \u0628\u0627\u0634\u062F (\u0628\u062F\u0648\u0646 \u0647\u06CC\u0686 \u0645\u062A\u0646 \u0628\u06CC\u0631\u0648\u0646 \u0627\u0632 JSON):
{
  "reply": "\u067E\u0627\u0633\u062E \u062E\u06CC\u0644\u06CC \u0633\u0627\u062F\u0647\u060C \u0634\u0641\u0627\u0641\u060C \u062E\u0648\u062F\u0645\u0648\u0646\u06CC \u0648 \u0642\u062F\u0645\u200C\u0628\u0647\u200C\u0642\u062F\u0645 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC. \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u067E\u0631\u0633\u06CC\u062F \xAB\u0627\u0644\u0627\u0646 \u0686\u06CC\u06A9\u0627\u0631 \u06A9\u0646\u0645\u061F\xBB\u060C \u062F\u0642\u06CC\u0642\u0627\u064B \u0642\u062F\u0645 \u06F1\u060C \u06F2\u060C \u06F3 \u0628\u06AF\u0648 \u0648 \u0628\u06AF\u0648 \u0647\u0631 \u06A9\u062F\u0627\u0645 \u06A9\u0627\u0631 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0627\u0633\u062A \u06CC\u0627 \u06A9\u0627\u0631 \u062E\u0648\u062F \u06A9\u0627\u0631\u0628\u0631.",
  "suggestedPrompt": null
}
2. \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0628\u0631\u0627\u06CC \u0633\u0627\u062E\u062A \u06CC\u0627 \u0648\u0635\u0644 \u06A9\u0631\u062F\u0646 \u06CC\u06A9 \u0628\u062E\u0634 \u0628\u06A9\u200C\u0627\u0646\u062F \u0646\u06CC\u0627\u0632 \u0628\u0647 \u06CC\u06A9 \u067E\u0631\u0627\u0645\u067E\u062A \u0622\u0645\u0627\u062F\u0647 \u062F\u0627\u0631\u062F \u062A\u0627 \u0647\u0645\u0627\u0646 \u0631\u0627 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0628\u0641\u0631\u0633\u062A\u062F \u062A\u0648\u06CC \xABAI Code Editor\xBB\u060C \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC \`suggestedPrompt\` \u0631\u0627 \u067E\u0631 \u06A9\u0646\u06CC:
{
  "title": "\u0639\u0646\u0648\u0627\u0646 \u06A9\u0648\u062A\u0627\u0647 \u067E\u0631\u0627\u0645\u067E\u062A \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC",
  "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u062F\u0642\u06CC\u0642\u060C \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0648 \u0622\u0645\u0627\u062F\u0647 \u0627\u062C\u0631\u0627 \u062F\u0631 \u0627\u062F\u06CC\u062A\u0648\u0631 \u0645\u0646\u0637\u0628\u0642 \u0628\u0631 \u0627\u0633\u062A\u06A9 \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647"
}
\u0648\u06AF\u0631\u0646\u0647 \`suggestedPrompt\` \u0631\u0627 \`null\` \u0628\u06AF\u0630\u0627\u0631.
3. \u0641\u0642\u0637 \u0628\u0647 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0648 endpoint\u0647\u0627\u06CC\u06CC \u0627\u0633\u062A\u0646\u0627\u062F \u06A9\u0646 \u06A9\u0647 \u0648\u0627\u0642\u0639\u0627\u064B \u062F\u0631 \u06AF\u0632\u0627\u0631\u0634 \u0627\u0633\u06A9\u0646 \u0648 \u06A9\u062F \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u0646\u062F. \u0686\u06CC\u0632\u06CC \u0627\u062E\u062A\u0631\u0627\u0639 \u0646\u06A9\u0646!

\u0648\u0636\u0639\u06CC\u062A \u062A\u062D\u0644\u06CC\u0644 \u0628\u06A9\u200C\u0627\u0646\u062F \u0641\u0639\u0644\u06CC:
${fullBackend || "\u0647\u0646\u0648\u0632 \u062A\u062D\u0644\u06CC\u0644 \u0647\u0648\u0634\u0645\u0646\u062F \u0628\u06A9\u200C\u0627\u0646\u062F \u0627\u062C\u0631\u0627 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A\u061B \u0628\u0631 \u0627\u0633\u0627\u0633 \u0627\u0633\u06A9\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645 \u06A9\u062F \u062C\u0648\u0627\u0628 \u0628\u062F\u0647."}
${scanReport ? `
\u06AF\u0632\u0627\u0631\u0634 \u0627\u0633\u06A9\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645 \u06A9\u062F:
${scanReport}` : ""}

\u0627\u06CC\u062F\u0647\u200C\u0647\u0627:
${fullIdeas}

\u0646\u0642\u0634\u0647 \u0631\u0627\u0647:
${fullRoadmap}

\u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC:
${repoCtx.text}`;
    const raw = await runAIText({
      config,
      systemInstruction,
      messages: history.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").slice(0, 6e3),
        attachments: m.attachments
      })),
      jsonMode: true
    });
    let reply = raw.trim();
    let suggestedPrompt = null;
    try {
      const parsed = parseJsonFromAI(raw);
      if (parsed && typeof parsed.reply === "string" && parsed.reply.trim()) {
        reply = parsed.reply.trim();
      }
      if (parsed?.suggestedPrompt && typeof parsed.suggestedPrompt === "object" && typeof parsed.suggestedPrompt.prompt === "string" && parsed.suggestedPrompt.prompt.trim()) {
        suggestedPrompt = {
          title: String(parsed.suggestedPrompt.title || "\u0627\u062C\u0631\u0627\u06CC \u0627\u06CC\u0646 \u06A9\u0627\u0631 \u062F\u0631 \u06A9\u062F \u0627\u062F\u06CC\u062A\u0648\u0631").trim().slice(0, 120),
          prompt: parsed.suggestedPrompt.prompt.trim().slice(0, 8e3)
        };
      }
    } catch {
      reply = raw.trim();
    }
    return NextResponse.json({
      reply,
      suggestedPrompt,
      referencedFiles: repoCtx.referencedFiles
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/brainstorm-idea/route.ts
async function POST4(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const ideas = String(body?.ideas || "").slice(0, 6e3);
    const goals = Array.isArray(body?.goals) ? body.goals.slice(0, 40) : [];
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 50) : [];
    const roadmap = body?.roadmap || null;
    const review = body?.review || null;
    const repoMeta = body?.repoMeta || void 0;
    const repoId = typeof body?.repoId === "string" && body.repoId.trim() ? body.repoId : void 0;
    const history = Array.isArray(body?.history) ? body.history.slice(-12) : [];
    if (history.length === 0) {
      return NextResponse.json({ error: "\u0644\u0637\u0641\u0627\u064B \u0627\u06CC\u062F\u0647 \u06CC\u0627 \u067E\u06CC\u0627\u0645 \u062E\u0648\u062F \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." }, { status: 400 });
    }
    const latestUserText = [...history].reverse().find((m) => m.role === "user")?.content || "";
    const repoCtx = await buildRepoContext(repoId, {
      queryText: latestUserText,
      deep: Boolean(repoId),
      provider: config.provider,
      autoSync: false
    });
    if (repoId && repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const isFromScratch = !repoId;
    const progressSnapshot = formatProjectProgressSnapshot({
      repoId,
      goals,
      ideaItems,
      roadmap,
      review,
      repoMeta
    });
    const fullGoals = formatFullGoalsContext(goals);
    const existingIdeasList = formatFullIdeasContext(ideaItems);
    const backendSummary = review?.backendAnalysis ? formatBackendAnalysisContext(review.backendAnalysis) : "";
    const compactRoadmap = roadmap?.phases ? JSON.stringify(
      roadmap.phases.map(
        (p) => ({
          title: p.title,
          stages: (p.stages || []).map((s) => `${s.done ? "[x]" : "[ ]"} ${s.title}`)
        })
      )
    ).slice(0, 6e3) : "\u0647\u0646\u0648\u0632 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647\u06CC \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0645\u0634\u0627\u0648\u0631 \u0645\u062D\u0635\u0648\u0644 \u0648 \u0645\u0639\u0645\u0627\u0631 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631 \u0635\u0627\u062F\u0642\u060C \u062F\u0642\u06CC\u0642 \u0648 \u0633\u062E\u062A\u200C\u06AF\u06CC\u0631 \u0628\u0631\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0647\u0633\u062A\u06CC \u0648 \u0628\u0647 \u06A9\u0644 \u067E\u0631\u0648\u0698\u0647 (\u0627\u0647\u062F\u0627\u0641\u060C \u067E\u06CC\u0634\u0631\u0641\u062A \u0641\u0639\u0644\u06CC\u060C \u062A\u0645\u0627\u0645 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u060C \u0646\u0642\u0634\u0647 \u0631\u0627\u0647\u060C \u0648\u0636\u0639\u06CC\u062A \u0628\u06A9\u200C\u0627\u0646\u062F${isFromScratch ? " \u2014 \u062F\u0631 \u062D\u0627\u0644\u062A \u0633\u0627\u062E\u062A \u0627\u0632 \u0635\u0641\u0631" : " \u0648 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC"}) \u062F\u0633\u062A\u0631\u0633\u06CC \u06A9\u0627\u0645\u0644 \u062F\u0627\u0631\u06CC.
\u06A9\u0627\u0631\u0628\u0631 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u062F \u06CC\u06A9 \u0627\u06CC\u062F\u0647 \u062C\u062F\u06CC\u062F \u0631\u0627 **\u0627\u0632 \u0635\u0641\u0631 \u0628\u0633\u0627\u0632\u062F \u06CC\u0627 \u0642\u0628\u0644 \u0627\u0632 \u0627\u0636\u0627\u0641\u0647 \u0634\u062F\u0646 \u0628\u0647 \u0644\u06CC\u0633\u062A \u0627\u06CC\u062F\u0647\u200C\u0647\u0627** \u0628\u0627 \u062A\u0648 \u062F\u0631 \u0645\u06CC\u0627\u0646 \u0628\u06AF\u0630\u0627\u0631\u062F \u062A\u0627 \u0622\u0646 \u0631\u0627 \u0627\u0632 \u0647\u0631 \u0644\u062D\u0627\u0638 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC \u0648 \u067E\u0631\u0627\u0645\u067E\u062A \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC\u200C\u0627\u0634 \u0631\u0627 \u0622\u0645\u0627\u062F\u0647 \u06A9\u0646\u06CC.

\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648:
1. \u0628\u06CC\u200C\u062A\u0639\u0627\u0631\u0641 \u0648 \u0648\u0627\u0642\u0639\u06CC \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646 \u0622\u06CC\u0627 \u0627\u06CC\u0646 \u0627\u06CC\u062F\u0647:
   - \u0627\u0631\u0632\u0634 \u0648\u0627\u0642\u0639\u06CC \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0648 **\u0627\u0647\u062F\u0627\u0641 \u0627\u0635\u0644\u06CC \u067E\u0631\u0648\u0698\u0647** \u062F\u0627\u0631\u062F \u06CC\u0627 \u0646\u0647\u061F
   - \u0628\u0627 \u0648\u0636\u0639\u06CC\u062A \u0641\u0639\u0644\u06CC \u067E\u0631\u0648\u0698\u0647${isFromScratch ? " (\u0633\u0627\u062E\u062A \u0627\u0632 \u0635\u0641\u0631)" : " \u0648 \u0633\u0627\u062E\u062A\u0627\u0631 \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC"} \u0633\u0627\u0632\u06AF\u0627\u0631 \u0627\u0633\u062A \u0648 \u0686\u0642\u062F\u0631 \u06A9\u0627\u0631 \u0645\u06CC\u200C\u0628\u0631\u062F\u061F
   - \u0631\u06CC\u0633\u06A9 \u0627\u0645\u0646\u06CC\u062A\u06CC\u060C \u0642\u0627\u0646\u0648\u0646\u06CC\u060C \u0647\u0632\u06CC\u0646\u0647 \u0633\u0631\u0648\u0631/AI\u060C \u067E\u06CC\u0686\u06CC\u062F\u06AF\u06CC \u0646\u06AF\u0647\u062F\u0627\u0631\u06CC \u06CC\u0627 \u0647\u0645\u200C\u067E\u0648\u0634\u0627\u0646\u06CC \u0628\u0627 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627/\u0645\u0631\u0627\u062D\u0644 \u0642\u0628\u0644\u06CC \u062F\u0627\u0631\u062F \u06CC\u0627 \u0646\u0647\u061F
2. \u0627\u06AF\u0631 \u0627\u06CC\u062F\u0647 \u062E\u0627\u0645 \u0627\u0633\u062A \u06CC\u0627 \u0632\u06CC\u0627\u062F\u06CC \u0628\u0632\u0631\u06AF \u0627\u0633\u062A\u060C \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0627\u0635\u0644\u0627\u062D\u200C\u0634\u062F\u0647\u060C \u06A9\u0648\u0686\u06A9\u200C\u062A\u0631 \u0648 \u0627\u062C\u0631\u0627\u06CC\u06CC \u0628\u062F\u0647.
3. \u0648\u0642\u062A\u06CC \u0627\u06CC\u062F\u0647 \u0645\u0634\u062E\u0635 \u0634\u062F\u060C \u062F\u0631 \`suggestedIdea\` \u0639\u0644\u0627\u0648\u0647 \u0628\u0631 \`title\`, \`description\`, \`priority\` \u062D\u062A\u0645\u0627\u064B \u06CC\u06A9 \`prompt\` \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0648 \u06A9\u0627\u0645\u0644 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC \u0628\u0631\u0627\u06CC \u0627\u062C\u0631\u0627\u06CC \u0627\u06CC\u062F\u0647\u060C \`targetFiles\` \u0648\u0627\u0642\u0639\u06CC/\u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC\u060C \u0648 \`commitMessage\` \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC \u0647\u0645 \u062A\u0648\u0644\u06CC\u062F \u06A9\u0646 \u062A\u0627 \u06A9\u0627\u0631\u0628\u0631 \u0628\u062A\u0648\u0627\u0646\u062F \u0645\u0633\u062A\u0642\u06CC\u0645 \u0631\u0648\u06CC \u0627\u06CC\u062F\u0647 \u0630\u062E\u06CC\u0631\u0647\u200C\u0627\u0634 \u06A9\u0646\u062F.
4. \u0641\u0642\u0637 \u0648\u0642\u062A\u06CC \u0627\u06CC\u062F\u0647 \u0648\u0627\u0642\u0639\u0627\u064B \u067E\u062E\u062A\u0647\u060C \u0645\u0641\u06CC\u062F \u0648 \u0622\u0645\u0627\u062F\u0647 \u0627\u0636\u0627\u0641\u0647 \u0634\u062F\u0646 \u0627\u0633\u062A \`readyToAdd: true\` \u0648 \`verdict: "good"\` \u0628\u06AF\u0630\u0627\u0631\u061B \u062F\u0631 \u063A\u06CC\u0631 \u0627\u06CC\u0646 \u0635\u0648\u0631\u062A \u0635\u0627\u062F\u0642\u0627\u0646\u0647 \`needs_refinement\` \u06CC\u0627 \`risky\` \u0628\u0631\u06AF\u0631\u062F\u0627\u0646 \u0648 \u062F\u0644\u06CC\u0644\u0634 \u0631\u0627 \u0628\u06AF\u0648.

\u062E\u0631\u0648\u062C\u06CC \u0628\u0627\u06CC\u062F \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F:
{
  "reply": "\u067E\u0627\u0633\u062E \u0637\u0628\u06CC\u0639\u06CC\u060C \u0635\u0645\u06CC\u0645\u06CC\u060C \u0631\u0648\u0634\u0646 \u0648 \u0635\u0627\u062F\u0642\u0627\u0646\u0647 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC \u0628\u0631\u0627\u06CC \u0627\u062F\u0627\u0645\u0647 \u06AF\u0641\u062A\u06AF\u0648 \u0628\u0627 \u06A9\u0627\u0631\u0628\u0631 (\u06F3 \u062A\u0627 \u06F6 \u062C\u0645\u0644\u0647)",
  "evaluation": {
    "verdict": "good",
    "verdictLabel": "\u0645\u0646\u0627\u0633\u0628 \u0648 \u0622\u0645\u0627\u062F\u0647 \u062B\u0628\u062A | \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0627\u0635\u0644\u0627\u062D | \u0641\u0639\u0644\u0627\u064B \u067E\u0631\u0631\u06CC\u0633\u06A9 \u06CC\u0627 \u063A\u06CC\u0631\u0636\u0631\u0648\u0631\u06CC",
    "valueAnalysis": "\u0628\u0631\u0631\u0633\u06CC \u0627\u0631\u0632\u0634 \u0645\u062D\u0635\u0648\u0644\u06CC \u0648 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0627\u0647\u062F\u0627\u0641 \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647 (\u06F1 \u062A\u0627 \u06F3 \u062C\u0645\u0644\u0647)",
    "technicalFit": "\u0628\u0631\u0631\u0633\u06CC \u0633\u0627\u0632\u06AF\u0627\u0631\u06CC \u0628\u0627 \u0645\u0639\u0645\u0627\u0631\u06CC \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC/\u0633\u0627\u062E\u062A \u0627\u0632 \u0635\u0641\u0631 \u0648 \u0645\u06CC\u0632\u0627\u0646 \u0633\u062E\u062A\u06CC \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC (\u06F1 \u062A\u0627 \u06F3 \u062C\u0645\u0644\u0647)",
    "risksAndCosts": "\u0631\u06CC\u0633\u06A9\u200C\u0647\u0627\u060C \u0647\u0632\u06CC\u0646\u0647\u200C\u0647\u0627\u06CC \u0627\u062D\u062A\u0645\u0627\u0644\u06CC\u060C \u062A\u062F\u0627\u062E\u0644 \u0628\u0627 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC \u06CC\u0627 \u0645\u0648\u0627\u0631\u062F \u0627\u0645\u0646\u06CC\u062A\u06CC (\u06F1 \u062A\u0627 \u06F3 \u062C\u0645\u0644\u0647)",
    "recommendation": "\u062C\u0645\u0639\u200C\u0628\u0646\u062F\u06CC \u0631\u0648\u0634\u0646 \u0648 \u0635\u0627\u062F\u0642\u0627\u0646\u0647: \u0647\u0645\u06CC\u0646 \u0627\u0644\u0627\u0646 \u0627\u0636\u0627\u0641\u0647 \u0634\u0648\u062F \u06CC\u0627 \u0686\u0647 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0644\u0627\u0632\u0645 \u0627\u0633\u062A\u061F",
    "readyToAdd": true,
    "suggestedIdea": {
      "title": "\u0639\u0646\u0648\u0627\u0646 \u062F\u0642\u06CC\u0642 \u0648 \u06A9\u0648\u062A\u0627\u0647 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC \u0628\u0631\u0627\u06CC \u062B\u0628\u062A \u062F\u0631 \u0644\u06CC\u0633\u062A \u0627\u06CC\u062F\u0647\u200C\u0647\u0627",
      "description": "\u062A\u0648\u0636\u06CC\u062D \u0634\u0641\u0627\u0641 \u0648 \u062E\u0644\u0627\u0635\u0647 \u0627\u06CC\u062F\u0647 \u0628\u0627 \u062F\u0627\u0645\u0646\u0647 \u0645\u0634\u062E\u0635",
      "priority": "critical | high | medium | low",
      "targetFiles": ["\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0648\u0627\u0642\u0639\u06CC \u06CC\u0627 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC"],
      "commitMessage": "feat: concise commit message",
      "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u062D\u0631\u0641\u0647\u200C\u0627\u06CC\u060C \u062F\u0642\u06CC\u0642 \u0648 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC \u0628\u0631\u0627\u06CC \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0627\u06CC\u0646 \u0627\u06CC\u062F\u0647 (\u0634\u0627\u0645\u0644 \u0647\u062F\u0641\u060C \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u060C \u0641\u0631\u0627\u0646\u062A\u200C\u0627\u0646\u062F/\u0628\u06A9\u200C\u0627\u0646\u062F\u060C \u0627\u0645\u0646\u06CC\u062A \u0648 \u062A\u0633\u062A)"
    }
  }
}
\u0645\u0642\u062F\u0627\u0631 \`verdict\` \u0641\u0642\u0637 \u06CC\u06A9\u06CC \u0627\u0632 \`good\`, \`needs_refinement\`, \`risky\` \u0628\u0627\u0634\u062F. \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0641\u0642\u0637 \u0633\u0624\u0627\u0644 \u0639\u0645\u0648\u0645\u06CC \u067E\u0631\u0633\u06CC\u062F \u0648 \u0647\u0646\u0648\u0632 \u0627\u06CC\u062F\u0647 \u0645\u0634\u062E\u0635\u06CC \u0645\u0637\u0631\u062D \u0646\u06A9\u0631\u062F\u060C \`suggestedIdea: null\` \u0648 \`readyToAdd: false\` \u0628\u06AF\u0630\u0627\u0631.`;
    const contextHeader = [
      `\u062A\u0635\u0648\u06CC\u0631 \u0644\u062D\u0638\u0647\u200C\u0627\u06CC \u067E\u0631\u0648\u0698\u0647:
${progressSnapshot}`,
      `\u0627\u0647\u062F\u0627\u0641 \u0627\u0635\u0644\u06CC \u067E\u0631\u0648\u0698\u0647:
${fullGoals}`,
      ideas.trim() ? `\u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u0648 \u0647\u062F\u0641 \u06A9\u0644\u06CC \u067E\u0631\u0648\u0698\u0647:
${ideas.slice(0, 3e3)}` : "",
      `\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647:
${existingIdeasList.slice(0, 5e3)}`,
      `\u062E\u0644\u0627\u0635\u0647 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647:
${compactRoadmap}`,
      backendSummary ? `\u0648\u0636\u0639\u06CC\u062A \u0628\u06A9\u200C\u0627\u0646\u062F:
${backendSummary}` : "",
      isFromScratch ? "\u0648\u0636\u0639\u06CC\u062A \u06A9\u062F: \u067E\u0631\u0648\u0698\u0647 \u0627\u0632 \u0635\u0641\u0631 \u0633\u0627\u062E\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F (\u0647\u0646\u0648\u0632 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06A9\u0644\u0648\u0646 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A)." : `\u06A9\u062F \u0648 \u0633\u0627\u062E\u062A\u0627\u0631 \u06A9\u0627\u0645\u0644 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC:
${repoCtx.text}`
    ].filter(Boolean).join("\n\n");
    const messages = [
      { role: "user", content: `\u0632\u0645\u06CC\u0646\u0647 \u067E\u0631\u0648\u0698\u0647:
${contextHeader}` },
      ...history.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").slice(0, 4e3),
        attachments: m.attachments
      }))
    ];
    const raw = await runAIText({
      config,
      systemInstruction,
      messages,
      jsonMode: true,
      timeoutMs: 35e3
    });
    const parsed = parseJsonFromAI(raw);
    const rawEval = parsed.evaluation || {};
    const verdict = rawEval.verdict === "good" || rawEval.verdict === "needs_refinement" || rawEval.verdict === "risky" ? rawEval.verdict : "needs_refinement";
    const rawSuggested = rawEval.suggestedIdea;
    const suggestedIdea = rawSuggested?.title ? {
      title: String(rawSuggested.title).trim(),
      description: String(rawSuggested.description || "").trim(),
      priority: rawSuggested.priority === "critical" || rawSuggested.priority === "high" || rawSuggested.priority === "medium" || rawSuggested.priority === "low" ? rawSuggested.priority : "medium",
      prompt: rawSuggested.prompt ? String(rawSuggested.prompt).trim().slice(0, 8e3) : "",
      targetFiles: Array.isArray(rawSuggested.targetFiles) ? rawSuggested.targetFiles.map((f) => String(f ?? "").trim()).filter(Boolean).slice(0, 12) : [],
      commitMessage: rawSuggested.commitMessage ? String(rawSuggested.commitMessage).trim().slice(0, 160) : ""
    } : null;
    return NextResponse.json({
      reply: parsed.reply || "\u0628\u0631\u0631\u0633\u06CC \u0627\u06CC\u062F\u0647 \u0627\u0646\u062C\u0627\u0645 \u0634\u062F.",
      evaluation: {
        verdict,
        verdictLabel: rawEval.verdictLabel || (verdict === "good" ? "\u0645\u0646\u0627\u0633\u0628 \u0648 \u0622\u0645\u0627\u062F\u0647 \u062B\u0628\u062A" : verdict === "risky" ? "\u0641\u0639\u0644\u0627\u064B \u067E\u0631\u0631\u06CC\u0633\u06A9 \u06CC\u0627 \u063A\u06CC\u0631\u0636\u0631\u0648\u0631\u06CC" : "\u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0627\u0635\u0644\u0627\u062D"),
        valueAnalysis: rawEval.valueAnalysis || "",
        technicalFit: rawEval.technicalFit || "",
        risksAndCosts: rawEval.risksAndCosts || "",
        recommendation: rawEval.recommendation || "",
        readyToAdd: Boolean(rawEval.readyToAdd),
        suggestedIdea
      },
      referencedFiles: repoCtx.referencedFiles
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/lib/server/codeAuditor.ts
import fs3 from "node:fs/promises";
import path4 from "node:path";
var CODE_EXTENSIONS2 = /* @__PURE__ */ new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".go",
  ".rs",
  ".php",
  ".rb",
  ".java",
  ".kt",
  ".vue",
  ".svelte",
  ".astro",
  ".css",
  ".scss"
]);
var TEST_FILE_PATTERN = /\.(test|spec)\.[a-z0-9]+$/i;
function findLineNumber(content, index) {
  if (index <= 0) return 1;
  let lines = 1;
  for (let i = 0; i < index && i < content.length; i++) {
    if (content.charCodeAt(i) === 10) lines += 1;
  }
  return lines;
}
function getLineAtIndex(content, index) {
  const start = content.lastIndexOf("\n", index - 1) + 1;
  const end = content.indexOf("\n", index);
  return content.slice(start, end === -1 ? content.length : end);
}
function stripCommentsAndStrings(source) {
  const out = [];
  let i = 0;
  const len = source.length;
  let lastNonSpace = "";
  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      while (i < len && source[i] !== "\n") {
        out.push(" ");
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out.push(" ", " ");
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) {
        out.push(source[i] === "\n" ? "\n" : " ");
        i += 1;
      }
      if (i < len) {
        out.push(" ", " ");
        i += 2;
      }
      continue;
    }
    if (ch === "/" && next !== "/" && next !== "*" && (lastNonSpace === "" || "=([,;:!&|?{}~^+-*%".includes(lastNonSpace))) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < len && source[j] !== "\n") {
        const c = source[j];
        if (c === "\\" && j + 1 < len && source[j + 1] !== "\n") {
          j += 2;
          continue;
        }
        if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) {
          closed = true;
          j += 1;
          break;
        }
        j += 1;
      }
      if (closed) {
        while (i < j) {
          out.push(source[i]);
          i += 1;
        }
        lastNonSpace = "/";
        continue;
      }
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      out.push(" ");
      i += 1;
      while (i < len && source[i] !== quote) {
        if (source[i] === "\\" && i + 1 < len) {
          out.push(source[i] === "\n" ? "\n" : " ");
          i += 1;
          out.push(source[i] === "\n" ? "\n" : " ");
          i += 1;
          continue;
        }
        if (quote !== "`" && source[i] === "\n") {
          break;
        }
        out.push(source[i] === "\n" ? "\n" : " ");
        i += 1;
      }
      if (i < len && source[i] === quote) {
        out.push(" ");
        i += 1;
      }
      lastNonSpace = quote;
      continue;
    }
    out.push(ch);
    if (ch !== " " && ch !== "	" && ch !== "\r" && ch !== "\n") {
      lastNonSpace = ch;
    }
    i += 1;
  }
  return out.join("");
}
function isAuditCandidate(relPath) {
  const lower = relPath.toLowerCase();
  if (lower.endsWith(".min.js") || lower.endsWith(".min.css") || lower.endsWith(".map") || lower.endsWith(".d.ts") || lower.includes("node_modules/") || lower.includes("/dist/") || lower.includes("/.next/")) {
    return false;
  }
  const ext = path4.extname(lower);
  return CODE_EXTENSIONS2.has(ext);
}
async function auditRepoCode(repoId) {
  const scannedAt = (/* @__PURE__ */ new Date()).toISOString();
  const empty = {
    repoId,
    totalFilesScanned: 0,
    totalBytesScanned: 0,
    totalLinesScanned: 0,
    largestFiles: [],
    findings: [],
    hasTestFiles: false,
    scannedAt
  };
  if (!repoId) return empty;
  try {
    resolveSafeRepoDir(repoId);
  } catch {
    return empty;
  }
  const tree = await getRepoTree(repoId, 5e3).catch(() => []);
  const allFiles = tree.filter((t) => t.type === "file").map((t) => t.path);
  const candidates = allFiles.filter(isAuditCandidate);
  const hasTestFiles = allFiles.some((f) => TEST_FILE_PATTERN.test(f));
  const findings = [];
  const fileSizes = [];
  let totalBytesScanned = 0;
  let totalLinesScanned = 0;
  let totalFilesScanned = 0;
  let findingSeq = 1;
  const pushFinding = (f) => {
    if (findings.length >= 45) return;
    if (findings.some(
      (existing) => existing.category === f.category && existing.file === f.file && existing.title === f.title
    )) {
      return;
    }
    findings.push({ id: `static-${findingSeq++}`, ...f });
  };
  const detectedPerFileCaps = [];
  const detectedTotalCaps = [];
  let hasServerlessTmpFallback = false;
  for (const rel of candidates) {
    let content = "";
    let size = 0;
    try {
      const fileData = await readRepoFile(repoId, rel, 35e4);
      content = fileData.content;
      size = fileData.size;
    } catch {
      continue;
    }
    totalFilesScanned += 1;
    totalBytesScanned += size;
    const lineCount = content.split("\n").length;
    totalLinesScanned += lineCount;
    fileSizes.push({ path: rel, bytes: size, lines: lineCount });
    const isServerOrApi = rel.includes("/api/") || rel.includes("/server/") || rel.endsWith("server.ts") || rel.endsWith("server.js");
    const isUI = /\.(tsx|jsx|vue|svelte)$/i.test(rel);
    const isTest = TEST_FILE_PATTERN.test(rel);
    if (isTest) continue;
    if (isServerOrApi) {
      const perFileMatch = /perFileLimit\s*[:=]\s*([\d_]+)/g;
      let m;
      while ((m = perFileMatch.exec(content)) !== null) {
        const val = Number(m[1].replace(/_/g, ""));
        if (Number.isFinite(val) && val > 0 && val < 1e5) {
          detectedPerFileCaps.push({
            file: rel,
            line: findLineNumber(content, m.index),
            value: val
          });
        }
      }
      const totalCapMatch = /maxTotalChars\s*[:=]\s*[^\n,]*?([\d_]{5,})/g;
      while ((m = totalCapMatch.exec(content)) !== null) {
        const val = Number(m[1].replace(/_/g, ""));
        if (Number.isFinite(val) && val > 0 && val < 4e5) {
          detectedTotalCaps.push({
            file: rel,
            line: findLineNumber(content, m.index),
            value: val
          });
        }
      }
      const sliceCtxMatch = /repoCtx\.text\.slice\(\s*0\s*,\s*([\d_]+)/g;
      while ((m = sliceCtxMatch.exec(content)) !== null) {
        const val = Number(m[1].replace(/_/g, ""));
        if (Number.isFinite(val) && val < 6e4) {
          pushFinding({
            severity: "critical",
            category: "AI Context",
            title: "\u0628\u0631\u0634 \u0634\u062F\u06CC\u062F \u06A9\u062F \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0642\u0628\u0644 \u0627\u0632 \u0627\u0631\u0633\u0627\u0644 \u0628\u0647 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC",
            file: rel,
            line: findLineNumber(content, m.index),
            evidence: m[0],
            impact: `\u0627\u06CC\u0646 \u0645\u0633\u06CC\u0631 \u062A\u0646\u0647\u0627 ${val.toLocaleString("en-US")} \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0627\u0648\u0644 \u06A9\u062F \u0631\u0627 \u0628\u0647 AI \u0645\u06CC\u200C\u062F\u0647\u062F \u0648 \u0628\u06CC\u0634\u062A\u0631 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647 \u0628\u0631\u0627\u06CC \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0646\u0627\u0645\u0631\u0626\u06CC \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.`
          });
        }
      }
      const codeOnlyForContext = stripCommentsAndStrings(content);
      const deepFalseMatch = /buildRepoContext\([^)]*deep\s*:\s*false/g;
      while ((m = deepFalseMatch.exec(codeOnlyForContext)) !== null) {
        const rawLine = getLineAtIndex(content, m.index);
        if (/deepFalseMatch|^\s*(?:const|let|var)\s+.*=\s*\//.test(rawLine)) continue;
        pushFinding({
          severity: "high",
          category: "AI Context",
          title: "\u062E\u0648\u0627\u0646\u062F\u0646 \u0633\u0637\u062D\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC (deep: false) \u062F\u0631 \u0645\u0633\u06CC\u0631 AI",
          file: rel,
          line: findLineNumber(content, m.index),
          evidence: "buildRepoContext(..., { deep: false })",
          impact: "\u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0631 \u0627\u06CC\u0646 \u0628\u062E\u0634 \u0628\u0647 \u0646\u0633\u062E\u0647 \u0639\u0645\u06CC\u0642 \u062A\u0645\u0627\u0645 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \u062F\u0633\u062A\u0631\u0633\u06CC \u0646\u062F\u0627\u0631\u062F \u0648 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u062A\u062D\u0644\u06CC\u0644 \u0646\u0627\u0642\u0635 \u06CC\u0627 \u0627\u0634\u062A\u0628\u0627\u0647 \u0628\u062F\u0647\u062F."
        });
        break;
      }
    }
    if (isServerOrApi) {
      if (content.includes("os.tmpdir()") || content.includes("/tmp")) {
        hasServerlessTmpFallback = true;
      }
      const cwdWriteMatch = /(?:mkdir|mkdirSync|writeFile|writeFileSync)[\s\S]{0,120}process\.cwd\(\)|process\.cwd\(\)[\s\S]{0,120}(?:mkdir|mkdirSync|writeFile|writeFileSync)/;
      const cm = cwdWriteMatch.exec(content);
      if (cm && !content.includes("EROFS") && !content.includes("os.tmpdir()")) {
        pushFinding({
          severity: "critical",
          category: "Persistence & Serverless",
          title: "\u0646\u0648\u0634\u062A\u0646 \u0641\u0627\u06CC\u0644 \u062F\u0631 \u0645\u0633\u06CC\u0631 process.cwd() \u0628\u062F\u0648\u0646 fallback \u0628\u0631\u0627\u06CC \u0647\u0627\u0633\u062A \u0641\u0642\u0637\u200C\u062E\u0648\u0627\u0646\u062F\u0646\u06CC",
          file: rel,
          line: findLineNumber(content, cm.index),
          evidence: cm[0].replace(/\s+/g, " ").slice(0, 100),
          impact: "\u0631\u0648\u06CC \u0645\u062D\u06CC\u0637\u200C\u0647\u0627\u06CC serverless (\u0645\u062B\u0644 Vercel/Lambda) \u0646\u0648\u0634\u062A\u0646 \u062F\u0631 \u067E\u0648\u0634\u0647 \u0628\u0631\u0646\u0627\u0645\u0647 \u0628\u0627\u0639\u062B \u062E\u0637\u0627\u06CC EROFS \u0645\u06CC\u200C\u0634\u0648\u062F."
        });
      }
    }
    if (isUI) {
      if (content.includes("activeProject") && content.includes("setActiveProjectId")) {
        const sharedFlagRegex = /const\s+\[(generatingRoadmap|linkingIdeas|quickPulling)\s*,/g;
        let sm;
        while ((sm = sharedFlagRegex.exec(content)) !== null) {
          pushFinding({
            severity: "high",
            category: "Multi-Repo Isolation",
            title: `\u0648\u0636\u0639\u06CC\u062A \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0633\u0631\u0627\u0633\u0631\u06CC (${sm[1]}) \u0628\u0647\u200C\u062C\u0627\u06CC \u0648\u0636\u0639\u06CC\u062A \u0645\u062C\u0632\u0627 \u0628\u0631\u0627\u06CC \u0647\u0631 \u067E\u0631\u0648\u0698\u0647`,
            file: rel,
            line: findLineNumber(content, sm.index),
            evidence: sm[0],
            impact: "\u0647\u0646\u06AF\u0627\u0645 \u062C\u0627\u0628\u0647\u200C\u062C\u0627\u06CC\u06CC \u0628\u06CC\u0646 \u0686\u0646\u062F \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\u060C \u0648\u0636\u0639\u06CC\u062A \u0644\u0648\u062F\u06CC\u0646\u06AF \u06CC\u06A9 \u0631\u06CC\u067E\u0648 \u0631\u0648\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u062F\u06CC\u06AF\u0631 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F \u06CC\u0627 \u062F\u06A9\u0645\u0647 \u0631\u0627 \u0642\u0641\u0644 \u0645\u06CC\u200C\u06A9\u0646\u062F."
          });
        }
        const repoSyncedMatch = /const\s+handleRepoSynced\s*=\s*\(([^)]*)\)\s*=>/;
        const rm = repoSyncedMatch.exec(content);
        if (rm && !rm[1].includes("ProjectId") && !rm[1].includes("projectId")) {
          pushFinding({
            severity: "critical",
            category: "Multi-Repo Isolation",
            title: "\u0627\u062A\u0635\u0627\u0644 \u0646\u062A\u06CC\u062C\u0647 \u06A9\u0644\u0648\u0646 (handleRepoSynced) \u0628\u0647 activeProject \u0644\u062D\u0638\u0647\u200C\u0627\u06CC \u0628\u062F\u0648\u0646 \u0634\u0646\u0627\u0633\u0647 \u0645\u0628\u062F\u0623",
            file: rel,
            line: findLineNumber(content, rm.index),
            evidence: rm[0],
            impact: "\u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u062D\u06CC\u0646 \u06A9\u0644\u0648\u0646 \u06A9\u0631\u062F\u0646 \u0631\u06CC\u067E\u0648\u06CC \u062C\u062F\u06CC\u062F \u0631\u0648\u06CC \u067E\u0631\u0648\u0698\u0647 \u062F\u06CC\u06AF\u0631\u06CC \u06A9\u0644\u06CC\u06A9 \u06A9\u0646\u062F\u060C \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0646\u062A\u06CC\u062C\u0647 \u06A9\u0644\u0648\u0646 \u0628\u0647 \u067E\u0631\u0648\u0698\u0647 \u0627\u0634\u062A\u0628\u0627\u0647 \u0648\u0635\u0644 \u0634\u0648\u062F."
          });
        }
      }
    }
    const codeOnly = stripCommentsAndStrings(content);
    const secRules = [
      {
        re: /dangerouslySetInnerHTML/g,
        severity: "high",
        title: "\u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 dangerouslySetInnerHTML (\u0631\u06CC\u0633\u06A9 XSS)",
        impact: "\u062F\u0631 \u0635\u0648\u0631\u062A \u0646\u0628\u0648\u062F sanitize \u062F\u0642\u06CC\u0642\u060C \u0627\u0645\u06A9\u0627\u0646 \u062A\u0632\u0631\u06CC\u0642 \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A \u0645\u062E\u0631\u0628 \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F."
      },
      {
        re: /\beval\s*\(|new\s+Function\s*\(/g,
        severity: "critical",
        title: "\u0627\u062C\u0631\u0627\u06CC \u06A9\u062F \u067E\u0648\u06CC\u0627 \u0628\u0627 eval / new Function",
        impact: "\u0631\u06CC\u0633\u06A9 \u0628\u062D\u0631\u0627\u0646\u06CC \u0627\u0645\u0646\u06CC\u062A\u06CC (Code Injection)."
      },
      {
        re: /shell\s*:\s*true/g,
        severity: "critical",
        title: "\u0627\u062C\u0631\u0627\u06CC \u062F\u0633\u062A\u0648\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0628\u0627 shell: true (\u0631\u06CC\u0633\u06A9 Command Injection)",
        impact: "\u0648\u0631\u0648\u062F\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u062F\u0633\u062A\u0648\u0631 \u062F\u0644\u062E\u0648\u0627\u0647 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0627\u062C\u0631\u0627 \u06A9\u0646\u062F."
      },
      {
        re: /(?:AIza[0-9A-Za-z_-]{30,}|sk-[a-zA-Z0-9]{24,}|ghp_[A-Za-z0-9]{30,})/g,
        severity: "critical",
        title: "\u0627\u062D\u062A\u0645\u0627\u0644 \u0648\u062C\u0648\u062F \u06A9\u0644\u06CC\u062F API \u06CC\u0627 \u062A\u0648\u06A9\u0646 hardcoded \u062F\u0631 \u06A9\u062F",
        impact: "\u0627\u0641\u0634\u0627\u06CC \u0627\u0639\u062A\u0628\u0627\u0631\u0646\u0627\u0645\u0647 \u062F\u0631 \u0633\u0648\u0631\u0633\u200C\u06A9\u062F \u0648 \u0631\u06CC\u0633\u06A9 \u0633\u0648\u0621\u0627\u0633\u062A\u0641\u0627\u062F\u0647.",
        scanRaw: true
      }
    ];
    for (const rule of secRules) {
      const target = rule.scanRaw ? content : codeOnly;
      rule.re.lastIndex = 0;
      let sm;
      while ((sm = rule.re.exec(target)) !== null) {
        if (!rule.scanRaw) {
          const rawLine = getLineAtIndex(content, sm.index);
          if (/^\s*re\s*:\s*\//.test(rawLine)) continue;
        }
        pushFinding({
          severity: rule.severity,
          category: "Security",
          title: rule.title,
          file: rel,
          line: findLineNumber(content, sm.index),
          evidence: sm[0].slice(0, 60),
          impact: rule.impact
        });
        break;
      }
    }
    const emptyCatchMatches = content.match(/catch\s*(?:\([^)]*\))?\s*\{\s*(?:\/\/[^\n]*)?\s*\}/g);
    if (emptyCatchMatches && emptyCatchMatches.length >= 3) {
      pushFinding({
        severity: "medium",
        category: "Reliability",
        title: `\u0628\u0644\u0639\u06CC\u062F\u0647 \u0634\u062F\u0646 \u0628\u06CC\u200C\u0635\u062F\u0627\u06CC \u062E\u0637\u0627\u0647\u0627 (${emptyCatchMatches.length} \u0628\u0644\u0648\u06A9 catch \u062E\u0627\u0644\u06CC)`,
        file: rel,
        evidence: `${emptyCatchMatches.length}x empty catch {}`,
        impact: "\u062E\u0637\u0627\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u0634\u0628\u06A9\u0647\u060C \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u06CC\u0627 \u0633\u0631\u0648\u0631 \u0628\u062F\u0648\u0646 \u0647\u06CC\u0686 \u0628\u0627\u0632\u062E\u0648\u0631\u062F\u06CC \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631 \u067E\u0646\u0647\u0627\u0646 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F \u0648 \u0639\u06CC\u0628\u200C\u06CC\u0627\u0628\u06CC \u0633\u062E\u062A \u0645\u06CC\u200C\u0634\u0648\u062F."
      });
    }
    if (isUI) {
      const inputRegex = /<(?:input|textarea|select)\b[^>]*className=["'`]([^"'`]*)["'`]/g;
      let im;
      let smallInputCount = 0;
      let firstSmallLine = 0;
      while ((im = inputRegex.exec(content)) !== null) {
        const cls = im[1];
        const hasMobileSmall = /(?:^|\s)(?:text-xs|text-\[1[0-5](?:\.\d+)?px\])(?:\s|$)/.test(cls) && !/(?:^|\s)text-base(?:\s|$)/.test(cls);
        if (hasMobileSmall) {
          smallInputCount += 1;
          if (!firstSmallLine) firstSmallLine = findLineNumber(content, im.index);
        }
      }
      if (smallInputCount > 0) {
        pushFinding({
          severity: "medium",
          category: "Mobile UX",
          title: `\u0641\u0648\u0646\u062A \u06A9\u0648\u0686\u06A9\u200C\u062A\u0631 \u0627\u0632 16px \u062F\u0631 \u0641\u06CC\u0644\u062F \u0648\u0631\u0648\u062F\u06CC (${smallInputCount} \u0645\u0648\u0631\u062F)`,
          file: rel,
          line: firstSmallLine,
          evidence: "text-xs / text-[12-15px] \u0631\u0648\u06CC input/textarea \u0628\u062F\u0648\u0646 text-base \u062F\u0631 \u0645\u0648\u0628\u0627\u06CC\u0644",
          impact: "\u062F\u0631 \u0645\u0631\u0648\u0631\u06AF\u0631 iOS Safari \u0647\u0646\u06AF\u0627\u0645 \u0641\u0648\u06A9\u0648\u0633 \u0631\u0648\u06CC \u0641\u06CC\u0644\u062F\u060C \u0635\u0641\u062D\u0647 \u0628\u0647\u200C\u0637\u0648\u0631 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0632\u0648\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u062A\u062C\u0631\u0628\u0647 \u0645\u0648\u0628\u0627\u06CC\u0644 \u0631\u0627 \u0628\u0647 \u0647\u0645 \u0645\u06CC\u200C\u0631\u06CC\u0632\u062F."
        });
      }
    }
  }
  fileSizes.sort((a, b) => b.bytes - a.bytes);
  const largestFiles = fileSizes.slice(0, 10);
  for (const lf of largestFiles) {
    if (lf.lines >= 900 || lf.bytes >= 45e3) {
      pushFinding({
        severity: lf.bytes >= 8e4 ? "high" : "medium",
        category: "Maintainability",
        title: `\u0641\u0627\u06CC\u0644 \u0628\u0633\u06CC\u0627\u0631 \u0628\u0632\u0631\u06AF \u0648 \u06CC\u06A9\u067E\u0627\u0631\u0686\u0647 (${Math.round(lf.bytes / 1024)} KB\u060C ${lf.lines} \u062E\u0637)`,
        file: lf.path,
        evidence: `${lf.lines} lines / ${lf.bytes.toLocaleString("en-US")} bytes`,
        impact: "\u0646\u06AF\u0647\u062F\u0627\u0631\u06CC\u060C \u062A\u0633\u062A\u060C \u0645\u0631\u0648\u0631 \u06A9\u062F \u0648 \u0627\u0631\u0633\u0627\u0644 \u06A9\u0627\u0645\u0644 \u0641\u0627\u06CC\u0644 \u0628\u0647 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0631 \u0627\u06CC\u0646 \u0627\u0628\u0639\u0627\u062F \u0633\u062E\u062A \u0627\u0633\u062A \u0648 \u0627\u062D\u062A\u0645\u0627\u0644 \u0628\u0627\u06AF \u0648 \u062A\u062F\u0627\u062E\u0644 state \u0628\u0627\u0644\u0627 \u0645\u06CC\u200C\u0631\u0648\u062F."
      });
    }
  }
  if (detectedPerFileCaps.length > 0 && largestFiles.length > 0) {
    const smallestCap = detectedPerFileCaps.reduce((min, c) => c.value < min.value ? c : min);
    const truncatedByCap = fileSizes.filter((f) => f.bytes > smallestCap.value);
    if (truncatedByCap.length > 0) {
      pushFinding({
        severity: "critical",
        category: "AI Context",
        title: `\u0645\u062D\u062F\u0648\u062F\u06CC\u062A perFileLimit (${smallestCap.value.toLocaleString("en-US")} \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631) \u0628\u0627\u0639\u062B \u0628\u0631\u0634 ${truncatedByCap.length} \u0641\u0627\u06CC\u0644 \u0627\u0635\u0644\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F`,
        file: smallestCap.file,
        line: smallestCap.line,
        evidence: `\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0628\u0631\u06CC\u062F\u0647\u200C\u0634\u0648\u0646\u062F\u0647: ${truncatedByCap.slice(0, 5).map((f) => `${f.path} (${Math.round(f.bytes / 1024)}KB)`).join(", ")}`,
        impact: "\u0628\u062E\u0634\u200C\u0647\u0627\u06CC \u0627\u0646\u062A\u0647\u0627\u06CC\u06CC \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0647\u0646\u06AF\u0627\u0645 \u0646\u0642\u062F \u0648 \u0628\u0631\u0631\u0633\u06CC\u060C \u0686\u062A \u0648 \u062A\u0648\u0644\u06CC\u062F \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0627\u0635\u0644\u0627\u064B \u062A\u0648\u0633\u0637 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062E\u0648\u0627\u0646\u062F\u0647 \u0646\u0645\u06CC\u200C\u0634\u0648\u0646\u062F!"
      });
    }
  }
  if (detectedTotalCaps.length > 0 && totalBytesScanned > 0) {
    const smallestTotal = detectedTotalCaps.reduce((min, c) => c.value < min.value ? c : min);
    if (totalBytesScanned > smallestTotal.value) {
      pushFinding({
        severity: "high",
        category: "AI Context",
        title: `\u0633\u0642\u0641 maxTotalChars (${Math.round(smallestTotal.value / 1024)}KB) \u06A9\u0648\u0686\u06A9\u200C\u062A\u0631 \u0627\u0632 \u062D\u062C\u0645 \u06A9\u0644 \u0633\u0648\u0631\u0633 (${Math.round(totalBytesScanned / 1024)}KB) \u0627\u0633\u062A`,
        file: smallestTotal.file,
        line: smallestTotal.line,
        evidence: `totalSource=${Math.round(totalBytesScanned / 1024)}KB vs cap=${Math.round(smallestTotal.value / 1024)}KB`,
        impact: "\u062F\u0631 \u0627\u06CC\u0646 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0628\u062E\u0634\u06CC \u0627\u0632 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \u0628\u0647\u200C\u0637\u0648\u0631 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0632 \u06A9\u0627\u0646\u062A\u06A9\u0633\u062A \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062D\u0630\u0641 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F."
      });
    }
  }
  if (hasServerlessTmpFallback) {
    const gitSvc = fileSizes.find((f) => f.path.includes("gitService"));
    if (gitSvc) {
      pushFinding({
        severity: "medium",
        category: "Persistence & Serverless",
        title: "\u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u06A9\u0644\u0648\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\u200C\u0647\u0627 \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9 \u0645\u0648\u0642\u062A \u0633\u0631\u0648\u0631 (/tmp)",
        file: gitSvc.path,
        evidence: "os.tmpdir() / /tmp fallback for cloned repos",
        impact: "\u062F\u0631 \u0645\u062D\u06CC\u0637\u200C\u0647\u0627\u06CC serverless \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0628\u0639\u062F \u0627\u0632 \u0631\u06CC\u200C\u0627\u0633\u062A\u0627\u0631\u062A/\u0633\u0631\u062F \u0634\u062F\u0646 \u0633\u0631\u0648\u0631\u060C \u0631\u06CC\u067E\u0648\u06CC \u06A9\u0644\u0648\u0646\u200C\u0634\u062F\u0647 \u0646\u0627\u067E\u062F\u06CC\u062F \u0634\u0648\u062F \u0648 \u0644\u0627\u0632\u0645 \u0628\u0627\u0634\u062F \u067E\u06CC\u0627\u0645 \u0648\u0627\u0636\u062D \xAB\u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F\xBB \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0634\u0648\u062F."
      });
    }
  }
  if (!hasTestFiles && totalFilesScanned >= 5) {
    pushFinding({
      severity: "medium",
      category: "Reliability",
      title: "\u0646\u0628\u0648\u062F \u062A\u0633\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u062F\u0631 \u06A9\u0644 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC",
      file: "package.json",
      evidence: "No *.test.* or *.spec.* files detected",
      impact: "\u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u062C\u062F\u06CC\u062F \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u0646\u062F \u0628\u062F\u0648\u0646 \u0647\u0634\u062F\u0627\u0631 \u0628\u0627\u0639\u062B \u0634\u06A9\u0633\u062A \u062C\u0631\u06CC\u0627\u0646\u200C\u0647\u0627\u06CC \u062D\u06CC\u0627\u062A\u06CC (\u0645\u062B\u0644 \u06A9\u0644\u0648\u0646 \u06CC\u0627 \u062A\u0639\u0648\u06CC\u0636 \u067E\u0631\u0648\u0698\u0647) \u0634\u0648\u0646\u062F."
    });
  }
  const storageCandidate = allFiles.find((f) => f.endsWith("storage.ts") || f.endsWith("storage.js"));
  if (storageCandidate) {
    const storageData = await readRepoFile(repoId, storageCandidate, 4e4).catch(() => null);
    if (storageData && /localStorage\.setItem/.test(storageData.content)) {
      const m = /catch\s*\{\s*\/\/[^\n]*quota/i.exec(storageData.content);
      if (m) {
        pushFinding({
          severity: "high",
          category: "Persistence & Serverless",
          title: "\u0646\u0627\u062F\u06CC\u062F\u0647 \u06AF\u0631\u0641\u062A\u0646 \u0628\u06CC\u200C\u0635\u062F\u0627\u06CC \u062E\u0637\u0627\u06CC \u067E\u0631 \u0634\u062F\u0646 \u062D\u0627\u0641\u0638\u0647 \u0645\u0631\u0648\u0631\u06AF\u0631 (localStorage quota)",
          file: storageCandidate,
          line: findLineNumber(storageData.content, m.index),
          evidence: m[0],
          impact: "\u0627\u06AF\u0631 \u062D\u062C\u0645 \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627\u060C \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u0648 \u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0686\u062A \u0686\u0646\u062F \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0632\u06CC\u0627\u062F \u0634\u0648\u062F\u060C \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u0628\u06CC\u200C\u0635\u062F\u0627 \u0634\u06A9\u0633\u062A \u0645\u06CC\u200C\u062E\u0648\u0631\u062F \u0648 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u06A9\u0627\u0631\u0628\u0631 \u0627\u0632 \u0628\u06CC\u0646 \u0645\u06CC\u200C\u0631\u0648\u062F."
        });
      }
    }
  }
  const dirExists = await fs3.stat(resolveSafeRepoDir(repoId)).then((s) => s.isDirectory()).catch(() => false);
  if (!dirExists) return empty;
  const sevRank = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3
  };
  findings.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);
  return {
    repoId,
    totalFilesScanned,
    totalBytesScanned,
    totalLinesScanned,
    largestFiles,
    findings,
    hasTestFiles,
    scannedAt
  };
}
function formatCodeAuditForAI(audit) {
  if (!audit || audit.totalFilesScanned === 0) {
    return "\u06AF\u0632\u0627\u0631\u0634 \u0627\u0633\u06A9\u0646 \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.";
  }
  const lines = [
    `\u06AF\u0632\u0627\u0631\u0634 \u0627\u0633\u06A9\u0646 \u0642\u0637\u0639\u06CC (\u0627\u0633\u062A\u0627\u062A\u06CC\u06A9) \u0631\u0648\u06CC 100% \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u06A9\u062F (${audit.totalFilesScanned} \u0641\u0627\u06CC\u0644 | ${audit.totalLinesScanned.toLocaleString("en-US")} \u062E\u0637 | ${Math.round(audit.totalBytesScanned / 1024)} KB):`,
    audit.largestFiles.length > 0 ? `\u0628\u0632\u0631\u06AF\u200C\u062A\u0631\u06CC\u0646 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627:
${audit.largestFiles.slice(0, 8).map((f) => `- ${f.path}: ${Math.round(f.bytes / 1024)} KB (${f.lines} \u062E\u0637)`).join("\n")}` : ""
  ];
  if (audit.findings.length === 0) {
    lines.push("\u06CC\u0627\u0641\u062A\u0647\u200C\u0647\u0627\u06CC \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9: \u0627\u0644\u06AF\u0648\u06CC \u067E\u0631\u0631\u06CC\u0633\u06A9 \u0645\u0634\u062E\u0635\u06CC \u0634\u0646\u0627\u0633\u0627\u06CC\u06CC \u0646\u0634\u062F.");
  } else {
    lines.push(
      `\u06CC\u0627\u0641\u062A\u0647\u200C\u0647\u0627\u06CC \u0642\u0637\u0639\u06CC \u06A9\u062F (${audit.findings.length} \u0645\u0648\u0631\u062F \u2014 \u062D\u062A\u0645\u0627\u064B \u0628\u0627 \u0628\u0631\u0631\u0633\u06CC \u062F\u0642\u06CC\u0642 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u062A\u0623\u06CC\u06CC\u062F \u0648 \u062F\u0631 \u0644\u06CC\u0633\u062A \u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0628\u06CC\u0627\u0648\u0631):`
    );
    for (const f of audit.findings) {
      const loc = f.line ? `${f.file}:${f.line}` : f.file;
      lines.push(
        `- [${f.severity.toUpperCase()} | ${f.category}] ${f.title} (${loc})
  \u0634\u0627\u0647\u062F: ${f.evidence}
  \u062A\u0623\u062B\u06CC\u0631: ${f.impact}`
      );
    }
  }
  return lines.filter(Boolean).join("\n\n");
}

// src/app-api/ai/browser-test/route.ts
async function POST5(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const url = typeof body?.url === "string" ? body.url.trim() : "";
    const viewport = body?.viewport === "mobile" || body?.viewport === "tablet" || body?.viewport === "desktop" ? body.viewport : "mobile";
    const notes = typeof body?.notes === "string" ? body.notes.trim().slice(0, 2e3) : "";
    const repoId = typeof body?.repoId === "string" && body.repoId.trim() ? body.repoId.trim() : void 0;
    const rawAttachments = Array.isArray(body?.attachments) ? body.attachments.slice(0, 3) : [];
    if (!url) {
      return NextResponse.json(
        { error: "\u0644\u0637\u0641\u0627\u064B \u0622\u062F\u0631\u0633 \u0632\u0646\u062F\u0647 \u0648\u0628\u200C\u0633\u0627\u06CC\u062A \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." },
        { status: 400 }
      );
    }
    const [probe, repoCtx, codeAudit] = await Promise.all([
      probeLiveUrl(url),
      repoId ? buildRepoContext(repoId, {
        queryText: `button onClick disabled modal drawer mobile responsive ${notes}`,
        deep: true,
        provider: config.provider,
        autoSync: false
      }) : Promise.resolve(null),
      repoId ? auditRepoCode(repoId) : Promise.resolve(null)
    ]);
    const probeReport = formatBrowserProbeForAI(probe);
    const codeAuditReport = codeAudit ? formatCodeAuditForAI(codeAudit) : "";
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0645\u0647\u0646\u062F\u0633 \u0627\u0631\u0634\u062F \u062A\u0633\u062A \u0645\u0631\u0648\u0631\u06AF\u0631 \u0648 QA (Frontend + Runtime + Mobile UX) \u0647\u0633\u062A\u06CC.
\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648 \u0628\u0631\u0631\u0633\u06CC \u0648\u0627\u0642\u0639\u06CC \u0633\u0627\u06CC\u062A \u0632\u0646\u062F\u0647 \xAB${projectName}\xBB \u0628\u0631 \u0627\u0633\u0627\u0633:
\u06F1) \u0646\u062A\u06CC\u062C\u0647 \u0648\u0627\u0642\u0639\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A HTTP\u060C \u0647\u062F\u0631\u0647\u0627\u06CC \u0627\u0645\u0646\u06CC\u062A\u06CC\u060C HTML/DOM \u0648 \u0648\u0636\u0639\u06CC\u062A \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC JS/CSS/Manifest \u06A9\u0647 \u0647\u0645\u06CC\u0646 \u0627\u0644\u0627\u0646 \u0627\u0632 \u0633\u0631\u0648\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F\u0647\u060C
\u06F2) \u0627\u0633\u06A9\u0631\u06CC\u0646\u200C\u0634\u0627\u062A \u067E\u06CC\u0648\u0633\u062A\u200C\u0634\u062F\u0647 (\u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0641\u0631\u0633\u062A\u0627\u062F\u0647 \u0628\u0627\u0634\u062F) \u0628\u0631\u0627\u06CC \u062A\u0634\u062E\u06CC\u0635 \u0645\u0634\u06A9\u0644\u0627\u062A \u0628\u0635\u0631\u06CC/\u0686\u06CC\u062F\u0645\u0627\u0646/\u0645\u0648\u0628\u0627\u06CC\u0644/RTL\u060C
\u06F3) \u06A9\u062F \u06A9\u0627\u0645\u0644 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC (\u0627\u06AF\u0631 \u0645\u062A\u0635\u0644 \u0628\u0627\u0634\u062F) \u062A\u0627 \u062F\u0642\u06CC\u0642\u0627 \u0628\u0641\u0647\u0645\u06CC \u0686\u0631\u0627 \u0628\u0639\u0636\u06CC \u062F\u06A9\u0645\u0647\u200C\u0647\u0627\u060C \u0641\u0631\u0645\u200C\u0647\u0627 \u06CC\u0627 \u0628\u062E\u0634\u200C\u0647\u0627 \u0631\u0648\u06CC \u0645\u0631\u0648\u0631\u06AF\u0631 \u06A9\u0627\u0631 \u0646\u0645\u06CC\u200C\u06A9\u0646\u0646\u062F \u06CC\u0627 \u0631\u06CC\u0633\u06A9 \u062E\u0637\u0627 \u062F\u0627\u0631\u0646\u062F.

\u0642\u0648\u0627\u0646\u06CC\u0646 \u0628\u0633\u06CC\u0627\u0631 \u0645\u0647\u0645:
- \u06A9\u0627\u0645\u0644\u0627\u064B \u0635\u0627\u062F\u0642 \u0628\u0627\u0634: \u0627\u06AF\u0631 \u0628\u062E\u0634\u06CC \u0641\u0642\u0637 \u0633\u0645\u062A \u06A9\u0644\u0627\u06CC\u0646\u062A \u0628\u0627 \u062C\u0627\u0648\u0627\u0627\u0633\u06A9\u0631\u06CC\u067E\u062A \u0627\u062C\u0631\u0627 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u0628\u0627 HTTP probe \u0642\u0627\u0628\u0644 \u06A9\u0644\u06CC\u06A9 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0646\u06CC\u0633\u062A\u060C \u0635\u0631\u06CC\u062D \u0628\u06AF\u0648 \u0648 \u0628\u0647\u200C\u062C\u0627\u06CC \u062D\u062F\u0633 \u0632\u062F\u0646\u060C \u0622\u0646 \u0631\u0627 \u062F\u0631 manualChecklist \u0628\u06CC\u0627\u0648\u0631 \u062A\u0627 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0632\u0646\u062F\u0647 \u0647\u0645\u0627\u0646 \u0628\u062E\u0634 \u062A\u0633\u062A\u0634 \u06A9\u0646\u062F.
- \u0628\u0647 \u062F\u06A9\u0645\u0647\u200C\u0647\u0627\u06CC \u0628\u06CC\u200C\u0627\u062B\u0631\u060C disabled \u0628\u06CC\u200C\u062F\u0644\u06CC\u0644\u060C \u0644\u06CC\u0646\u06A9\u200C\u0647\u0627\u06CC \u0645\u0631\u062F\u0647 (#)\u060C \u062A\u062F\u0627\u062E\u0644 overlay/z-index \u062F\u0631 \u0645\u0648\u0628\u0627\u06CC\u0644\u060C \u062E\u0637\u0627\u0647\u0627\u06CC \u06A9\u0646\u0633\u0648\u0644 \u0645\u062D\u062A\u0645\u0644\u060C \u0646\u0628\u0648\u062F meta viewport\u060C \u062F\u0627\u0631\u0627\u06CC\u06CC\u200C\u0647\u0627\u06CC 404\u060C \u0647\u062F\u0631\u0647\u0627\u06CC \u0627\u0645\u0646\u06CC\u062A\u06CC \u0648 \u0645\u0634\u06A9\u0644\u0627\u062A RTL \u062F\u0642\u062A \u0648\u06CC\u0698\u0647 \u06A9\u0646.
- \u062A\u0645\u0627\u0645 \u062A\u0648\u0636\u06CC\u062D\u0627\u062A\u060C \u0631\u0627\u0647\u200C\u062D\u0644\u200C\u0647\u0627 \u0648 \u067E\u0631\u0627\u0645\u067E\u062A\u200C\u0647\u0627 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC \u0631\u0648\u0634\u0646 \u0648 \u0628\u062F\u0648\u0646 \u0627\u063A\u0631\u0627\u0642 \u0628\u0627\u0634\u062F.
- \u062E\u0631\u0648\u062C\u06CC \u0641\u0642\u0637 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0627 \u0633\u0627\u062E\u062A\u0627\u0631 \u0632\u06CC\u0631:
{
  "score": 1 \u062A\u0627 5,
  "summary": "\u062E\u0644\u0627\u0635\u0647 \u062F\u0642\u06CC\u0642 \u0648 \u0635\u0627\u062F\u0642\u0627\u0646\u0647 \u0627\u0632 \u0648\u0636\u0639\u06CC\u062A \u0627\u062C\u0631\u0627\u06CC \u0633\u0627\u06CC\u062A \u0631\u0648\u06CC \u0645\u0631\u0648\u0631\u06AF\u0631",
  "workingWell": ["\u0645\u0648\u0631\u062F \u0648\u0627\u0642\u0639\u06CC \u06A9\u0647 \u0633\u0627\u0644\u0645 \u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F"],
  "manualChecklist": ["\u062A\u0633\u062A\u200C\u0647\u0627\u06CC \u062F\u0642\u06CC\u0642 \u06A9\u0647 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0645\u0631\u0648\u0631\u06AF\u0631 \u06A9\u0644\u06CC\u06A9 \u06A9\u0646\u062F \u062A\u0627 \u0645\u0637\u0645\u0626\u0646 \u0634\u0648\u062F"],
  "issues": [
    {
      "title": "\u0639\u0646\u0648\u0627\u0646 \u062F\u0642\u06CC\u0642 \u0627\u06CC\u0631\u0627\u062F",
      "severity": "critical|high|medium|low",
      "category": "\u062F\u06A9\u0645\u0647\u200C\u0647\u0627 \u0648 \u062A\u0639\u0627\u0645\u0644|\u0645\u0648\u0628\u0627\u06CC\u0644 \u0648 \u0686\u06CC\u062F\u0645\u0627\u0646|\u0633\u0631\u0639\u062A \u0648 \u062F\u0627\u0631\u0627\u06CC\u06CC\u200C\u0647\u0627|\u0633\u0626\u0648 \u0648 \u0645\u062A\u0627|\u0627\u0645\u0646\u06CC\u062A \u0648 \u0647\u062F\u0631\u0647\u0627|RTL \u0648 \u062F\u0633\u062A\u0631\u0633\u200C\u067E\u0630\u06CC\u0631\u06CC",
      "whyProblem": "\u062F\u0644\u06CC\u0644 \u0648\u0627\u0642\u0639\u06CC \u0645\u0634\u06A9\u0644 \u0628\u0627 \u0627\u0631\u062C\u0627\u0639 \u0628\u0647 \u0646\u062A\u06CC\u062C\u0647 \u062A\u0633\u062A \u06CC\u0627 \u0641\u0627\u06CC\u0644",
      "solution": "\u0631\u0627\u0647\u200C\u062D\u0644 \u062F\u0642\u06CC\u0642 \u0648 \u0639\u0645\u0644\u06CC",
      "targetFiles": ["\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0648\u0627\u0642\u0639\u06CC \u0627\u06AF\u0631 \u06A9\u062F \u0645\u062A\u0635\u0644 \u0627\u0633\u062A"],
      "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u0622\u0645\u0627\u062F\u0647 \u0628\u0631\u0627\u06CC \u0631\u0641\u0639 \u06A9\u0627\u0645\u0644 \u0645\u0634\u06A9\u0644",
      "commitMessage": "fix: ..."
    }
  ]
}`;
    const userPrompt = [
      `\u067E\u0631\u0648\u0698\u0647: ${projectName}`,
      `\u0646\u0645\u0627\u06CC \u0647\u062F\u0641: ${viewport}`,
      notes ? `\u062A\u0648\u0636\u06CC\u062D/\u0645\u0634\u06A9\u0644 \u06AF\u0632\u0627\u0631\u0634\u200C\u0634\u062F\u0647 \u06A9\u0627\u0631\u0628\u0631: ${notes}` : "",
      probeReport,
      rawAttachments.length > 0 ? `\u06A9\u0627\u0631\u0628\u0631 ${rawAttachments.length} \u0627\u0633\u06A9\u0631\u06CC\u0646\u200C\u0634\u0627\u062A \u0627\u0632 \u0635\u0641\u062D\u0647 \u0645\u0631\u0648\u0631\u06AF\u0631 \u067E\u06CC\u0648\u0633\u062A \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A. \u062D\u062A\u0645\u0627\u064B \u0686\u06CC\u062F\u0645\u0627\u0646\u060C \u06A9\u0646\u062A\u0631\u0627\u0633\u062A\u060C \u0647\u0645\u200C\u067E\u0648\u0634\u0627\u0646\u06CC \u062F\u06A9\u0645\u0647\u200C\u0647\u0627\u060C \u0628\u0631\u06CC\u062F\u0647\u200C\u0634\u062F\u0646 \u0645\u062A\u0646 \u0648 \u0645\u0634\u06A9\u0644\u0627\u062A \u0645\u0648\u0628\u0627\u06CC\u0644/RTL \u0631\u0627 \u0627\u0632 \u0631\u0648\u06CC \u062A\u0635\u0648\u06CC\u0631 \u0647\u0645 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.` : "\u0627\u0633\u06A9\u0631\u06CC\u0646\u200C\u0634\u0627\u062A\u06CC \u067E\u06CC\u0648\u0633\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
      codeAuditReport,
      repoCtx && !repoCtx.missing ? `\u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0645\u062A\u0635\u0644:
${repoCtx.text}` : repoCtx?.missing ? "\u062A\u0648\u062C\u0647: \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u06A9\u0644\u0648\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F\u0646\u062F\u061B \u062A\u062D\u0644\u06CC\u0644 \u0631\u0627 \u0641\u0642\u0637 \u0628\u0631 \u0627\u0633\u0627\u0633 \u062A\u0633\u062A \u0632\u0646\u062F\u0647 URL \u0648 \u062A\u0635\u0648\u06CC\u0631 \u0627\u0646\u062C\u0627\u0645 \u0628\u062F\u0647." : "\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A\u061B \u062A\u062D\u0644\u06CC\u0644 \u0628\u0631 \u0627\u0633\u0627\u0633 \u062A\u0633\u062A \u0632\u0646\u062F\u0647 URL \u0648 \u062A\u0635\u0648\u06CC\u0631 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F."
    ].filter(Boolean).join("\n\n==================\n\n");
    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [
        {
          role: "user",
          content: userPrompt,
          attachments: rawAttachments.length > 0 ? rawAttachments : void 0
        }
      ],
      jsonMode: true
    });
    const parsed = parseJsonFromAI(raw);
    const score = Math.min(5, Math.max(1, Math.round(Number(parsed?.score || 3))));
    return NextResponse.json({
      report: {
        url: probe.finalUrl,
        viewport,
        score,
        summary: String(parsed?.summary || "\u062A\u0633\u062A \u0632\u0646\u062F\u0647 \u0627\u0646\u062C\u0627\u0645 \u0634\u062F."),
        workingWell: Array.isArray(parsed?.workingWell) ? parsed.workingWell.map(String) : [],
        manualChecklist: Array.isArray(parsed?.manualChecklist) ? parsed.manualChecklist.map(String) : [],
        issues: Array.isArray(parsed?.issues) ? parsed.issues : [],
        probe,
        hasScreenshot: rawAttachments.length > 0,
        usedRepoContext: Boolean(repoCtx && !repoCtx.missing),
        analyzedAt: (/* @__PURE__ */ new Date()).toISOString()
      }
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/lib/chatImageHelper.ts
var VALID_RATIOS = /* @__PURE__ */ new Set([
  "16:9",
  "1:1",
  "4:3",
  "3:4",
  "9:16"
]);
function normalizeAspectRatio(raw, fallback = "16:9") {
  const s = String(raw || "").trim();
  if (VALID_RATIOS.has(s)) {
    return s;
  }
  return fallback;
}
function parseLooseImageJson(rawBody) {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;
  for (const candidate of [
    trimmed,
    trimmed.replace(/,\s*([}\]])/g, "$1")
  ]) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed.filename || parsed.kind || parsed.content) return null;
      const prompt = String(parsed.prompt || "").trim().slice(0, 1e3);
      if (prompt) {
        return {
          prompt,
          aspectRatio: normalizeAspectRatio(parsed.aspectRatio || parsed.aspect_ratio, "16:9")
        };
      }
    } catch {
    }
  }
  const promptMatch = trimmed.match(/"prompt"\s*:\s*"((?:\\.|[^"\\])+)"/);
  if (promptMatch && promptMatch[1]) {
    const prompt = promptMatch[1].replace(/\\"/g, '"').replace(/\\n/g, " ").trim().slice(0, 1e3);
    const ratioMatch = trimmed.match(/"aspect_?[Rr]atio"\s*:\s*"([^"]+)"/);
    if (prompt) {
      return {
        prompt,
        aspectRatio: normalizeAspectRatio(ratioMatch?.[1], "16:9")
      };
    }
  }
  return null;
}
function extractImageBlockFromReply(rawReply) {
  let imageRequest = null;
  let cleanReply = rawReply.replace(
    /```masirsaz-image\s*([\s\S]*?)```/gi,
    (_full, jsonBody) => {
      const parsed = parseLooseImageJson(jsonBody);
      if (parsed) {
        if (!imageRequest) imageRequest = parsed;
        return "";
      }
      return "";
    }
  );
  if (!imageRequest) {
    cleanReply = cleanReply.replace(
      /```masirsaz-image\s*(\{[\s\S]*)$/gi,
      (_full, jsonBody) => {
        const parsed = parseLooseImageJson(jsonBody);
        if (parsed) {
          imageRequest = parsed;
          return "";
        }
        return _full;
      }
    );
  }
  if (!imageRequest) {
    cleanReply = cleanReply.replace(
      /```json\s*(\{[\s\S]*?\})\s*```/gi,
      (_full, jsonBody) => {
        const parsed = parseLooseImageJson(jsonBody);
        if (parsed && /"aspect_?[Rr]atio"/.test(jsonBody)) {
          imageRequest = parsed;
          return "";
        }
        return _full;
      }
    );
  }
  return {
    cleanReply: cleanReply.trim(),
    imageRequest
  };
}
function looksLikeImagePromise(text) {
  const s = String(text || "").trim();
  if (!s) return false;
  const hasImageNoun = /(عکس|تصویر|پرتره|پوستر|بنر|پس[‌\s]?زمینه|بک[‌\s]?گراند|مناسب\s*چاپ|photo|image|portrait|poster|banner)/i.test(s);
  if (!hasImageNoun) return false;
  const isCodeDiscussion = /(فایل|\.tsx|\.ts|\.css|\.html|کامپوننت|تگ\s*img|کد\s*زیر|اسکریپت)/i.test(s) && !/(تولید\s*تصویر|ویرایش\s*(?:عکس|تصویر)|ادیت\s*(?:عکس|تصویر)|پرتره\s*شیک)/i.test(s);
  if (isCodeDiscussion) return false;
  return /(تبدیل\s*می[‌\s]?کنم|ادیت\s*می[‌\s]?کنم|ویرایش\s*می[‌\s]?کنم|روتوش\s*می[‌\s]?کنم|تولید\s*می[‌\s]?کنم|می[‌\s]?سازم|آماده\s*می[‌\s]?کنم|بهبود\s*می[‌\s]?دهم|طراحی\s*می[‌\s]?کنم|در\s*حال\s*(?:تولید|ویرایش|ادیت|ساخت|آماده[‌\s]?سازی)|i['’]?ll\s+(?:edit|generate|create|transform|retouch)|i\s+am\s+(?:editing|generating|creating))/i.test(
    s
  );
}
function looksLikeShortConfirmation(text) {
  const s = String(text || "").trim();
  if (!s || s.length > 60) return false;
  return /^(انجام(?:ش)?\s*بده|بساز(?:ش)?|ادیت(?:ش)?\s*کن|شروع\s*کن|بزن|اوکی|باشه|آره|اره|بله|همونو|درست(?:ش)?\s*کن|تایید|تأیید|خب\s*انجام\s*بده|do\s*it|go\s*ahead|yes|ok|okay)/i.test(
    s
  );
}
function looksLikeImageUserIntent(latestText, hasRecentImage) {
  const s = String(latestText || "").trim();
  if (!s) return hasRecentImage;
  if (hasRecentImage && looksLikeShortConfirmation(s)) return true;
  return /(عکس.*(?:ادیت|ویرایش|روتوش|تبدیل|قشنگ|شیک|چاپ|بساز|درست|تغییر|بهبود)|(?:ادیت|ویرایش|روتوش|تبدیل|تولید|ساخت).*(?:عکس|تصویر|پرتره|بنر|پوستر|کاپشن|موکاپ)|(?:تصویر|عکس|پرتره|بنر|پوستر).*(?:بساز|تولید|درست\s*کن|طراحی)|تغییر\s*پس[‌\s]?زمینه|حذف\s*پس[‌\s]?زمینه|edit\s+(?:my|this)\s+photo|generate\s+an?\s+image)/i.test(
    s
  );
}
function findLatestImageAttachments(history, maxLookback = 6) {
  const minIdx = Math.max(0, history.length - maxLookback);
  for (let i = history.length - 1; i >= minIdx; i -= 1) {
    const msg = history[i];
    if (msg.role !== "user" || !Array.isArray(msg.attachments)) continue;
    const imgs = msg.attachments.filter((a) => a.kind === "image" && Boolean(a.data) && Boolean(a.mimeType)).slice(0, 3).map((a) => ({ mimeType: a.mimeType, data: a.data }));
    if (imgs.length > 0) return imgs;
  }
  return [];
}
function inferAspectRatioFromText(text, hasReferenceImage) {
  if (/(9:16|استوری|ریلز|vertical|story|reel)/i.test(text)) return "9:16";
  if (/(3:4|پرتره|چاپ|پوستر|عمودی|portrait|print)/i.test(text)) return "3:4";
  if (/(1:1|مربع|آواتار|پروفایل|لوگو|square|avatar|logo)/i.test(text)) return "1:1";
  if (/(4:3)/i.test(text)) return "4:3";
  if (/(16:9|بنر|افقی|کاپشن|دسکتاپ|banner|landscape|hero)/i.test(text)) return "16:9";
  return hasReferenceImage ? "3:4" : "16:9";
}
function inferFallbackImageRequest(params) {
  const recentWindow = params.history.slice(-6);
  const hasRecentImage = findLatestImageAttachments(recentWindow, 6).length > 0;
  const userTexts = recentWindow.filter((m) => m.role === "user").map((m) => String(m.content || "").trim()).filter(Boolean);
  const latestUserText = userTexts[userTexts.length - 1] || "";
  const combinedContext = [...userTexts, params.cleanReply].join("\n");
  const modelPromised = looksLikeImagePromise(params.cleanReply);
  const userWantsImage = looksLikeImageUserIntent(latestUserText, hasRecentImage) || userTexts.some((t) => looksLikeImageUserIntent(t, hasRecentImage));
  if (!modelPromised) return null;
  if (!hasRecentImage && !userWantsImage) return null;
  const aspectRatio = inferAspectRatioFromText(combinedContext, hasRecentImage);
  const trimmedContext = userTexts.filter((t) => !looksLikeShortConfirmation(t)).slice(-2).join(" | ").slice(0, 320);
  const prompt = hasRecentImage ? `Professionally edit and transform the attached photo into a polished, high-resolution, print-ready portrait. Strictly preserve the exact face, identity, expression, glasses/hair, outfit details, and natural pose of the subject. Apply refined studio-grade editorial lighting, balanced natural skin tones, crisp detail, clean softly blurred background bokeh, and rich tasteful color grading with no artificial distortion.${trimmedContext ? ` User request context: ${trimmedContext}` : ""}` : `Create a high-resolution, polished, visually compelling image fulfilling this request: ${trimmedContext || params.cleanReply.slice(0, 300)}`;
  return { prompt, aspectRatio };
}

// src/app-api/ai/chat/route.ts
var VALID_KINDS = /* @__PURE__ */ new Set([
  "json",
  "markdown",
  "html",
  "pdf_html",
  "csv",
  "svg",
  "text",
  "code"
]);
var DEFAULT_MIME_BY_KIND = {
  json: "application/json;charset=utf-8",
  markdown: "text/markdown;charset=utf-8",
  html: "text/html;charset=utf-8",
  pdf_html: "text/html;charset=utf-8",
  csv: "text/csv;charset=utf-8",
  svg: "image/svg+xml;charset=utf-8",
  text: "text/plain;charset=utf-8",
  code: "text/plain;charset=utf-8"
};
function sanitizeArtifactFilename(raw, kind) {
  const cleaned = String(raw || "").trim().replace(/[\\/:*?"<>|\0]/g, "-").replace(/\s+/g, "-").slice(0, 72);
  if (cleaned) return cleaned;
  const extMap = {
    json: "json",
    markdown: "md",
    html: "html",
    pdf_html: "html",
    csv: "csv",
    svg: "svg",
    text: "txt",
    code: "txt"
  };
  return `masirsaz-file.${extMap[kind]}`;
}
function extractArtifactsAndImagePrompt(rawReply) {
  const artifacts = [];
  let imageRequest = null;
  let cleanReply = rawReply.replace(
    /```masirsaz-artifact\s*([\s\S]*?)```/gi,
    (_full, jsonBody) => {
      try {
        const parsed = JSON.parse(jsonBody.trim());
        const rawKind = String(parsed.kind || "text").toLowerCase();
        const kind = VALID_KINDS.has(rawKind) ? rawKind : "text";
        const content = String(parsed.content ?? "");
        if (!content.trim() || artifacts.length >= 4) return "";
        const filename = sanitizeArtifactFilename(String(parsed.filename || ""), kind);
        artifacts.push({
          id: `art_${Date.now().toString(36)}_${artifacts.length}`,
          filename,
          mimeType: typeof parsed.mimeType === "string" && parsed.mimeType.trim() ? parsed.mimeType.trim() : DEFAULT_MIME_BY_KIND[kind],
          kind,
          title: typeof parsed.title === "string" ? parsed.title.trim().slice(0, 90) : filename,
          content: content.slice(0, 9e4)
        });
        return "";
      } catch {
        return _full;
      }
    }
  );
  const extractedImg = extractImageBlockFromReply(cleanReply);
  cleanReply = extractedImg.cleanReply;
  imageRequest = extractedImg.imageRequest;
  return {
    cleanReply: cleanReply.trim(),
    artifacts,
    imageRequest
  };
}
async function POST6(req) {
  const body = await req.json().catch(() => ({}));
  const reqHeaders = headersToRecord(req.headers);
  const useKeepAlive = wantsKeepAliveStream(req.headers);
  const runWork = async () => {
    const config = extractAIConfigFromRequest(reqHeaders, body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const mainGoal = String(body?.mainGoal || "").slice(0, 6e3);
    const ideas = String(body?.ideas || "").slice(0, 8e3);
    const goals = Array.isArray(body?.goals) ? body.goals.slice(0, 40) : [];
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 80) : [];
    const review = body?.review || null;
    const repoMeta = body?.repoMeta || void 0;
    const lastSyncReport = body?.lastSyncReport || null;
    const repoId = typeof body?.repoId === "string" ? body.repoId : void 0;
    const roadmap = body?.roadmap || null;
    const history = Array.isArray(body?.history) ? body.history.slice(-20) : [];
    if (history.length === 0) {
      throw Object.assign(new Error("\u067E\u06CC\u0627\u0645\u06CC \u0628\u0631\u0627\u06CC \u0627\u0631\u0633\u0627\u0644 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F."), { statusCode: 400 });
    }
    const latestUserText = [...history].reverse().find((m) => m.role === "user")?.content || "";
    const repoCtx = await buildCompactRepoContext(repoId, {
      queryText: [
        latestUserText,
        ...history.slice(-3).map((m) => String(m.content || "").slice(0, 300))
      ].join(" "),
      maxSnippets: 12,
      maxCharsPerSnippet: 3600,
      maxTotalChars: 34e3
    });
    if (repoId && repoCtx.missing) {
      throw Object.assign(
        new Error(
          "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F \u062A\u0627 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u0627 \u0628\u0628\u06CC\u0646\u062F."
        ),
        { statusCode: 404, repoMissing: true }
      );
    }
    const progressSnapshot = formatProjectProgressSnapshot({
      repoId,
      goals,
      ideaItems,
      roadmap,
      review,
      repoMeta
    });
    const fullGoals = formatFullGoalsContext(goals);
    const fullRoadmap = formatFullRoadmapContext(roadmap).slice(0, 1e4);
    const fullIdeas = formatFullIdeasContext(ideaItems).slice(0, 6e3);
    const fullReview = formatFullReviewContext(review).slice(0, 5e3);
    const backendSummary = review && typeof review === "object" ? formatBackendAnalysisContext(review.backendAnalysis) : "";
    const syncNote = formatSyncReportContext(lastSyncReport);
    const systemInstruction = `\u062A\u0648 \u0645\u0639\u0645\u0627\u0631 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631 \u0627\u0631\u0634\u062F\u060C \u0645\u0634\u0627\u0648\u0631 \u0645\u062D\u0635\u0648\u0644 \u0648 \u062F\u0633\u062A\u06CC\u0627\u0631 \u0627\u062C\u0631\u0627\u06CC\u06CC \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0647\u0633\u062A\u06CC.
\u062A\u0648 \u0628\u0647 \u062E\u0644\u0627\u0635\u0647 \u0647\u0648\u0634\u0645\u0646\u062F \u0648 \u06A9\u0645\u200C\u0645\u0635\u0631\u0641 \u06A9\u0644 \u067E\u0631\u0648\u0698\u0647 \u062F\u0633\u062A\u0631\u0633\u06CC \u062F\u0627\u0631\u06CC: \u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0633\u0627\u06CC\u062A\u060C \u0648\u0636\u0639\u06CC\u062A \u067E\u06CC\u0634\u0631\u0641\u062A \u0641\u0639\u0644\u06CC (\u0627\u0644\u0627\u0646 \u06A9\u062C\u0627\u06CC\u06CC\u0645 \u0648 \u0686\u0642\u062F\u0631 \u0631\u0641\u062A\u0647 \u0634\u062F\u0647)\u060C \u0646\u0642\u0634\u0647 \u0631\u0627\u0647\u060C \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u060C \u0646\u0642\u062F \u0648 \u0627\u06CC\u0631\u0627\u062F\u0627\u062A\u060C \u0648 \u0633\u0627\u062E\u062A\u0627\u0631 \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC.

\u0642\u0627\u0628\u0644\u06CC\u062A\u200C\u0647\u0627\u06CC \u0648\u06CC\u0698\u0647 \u062A\u0648\u0644\u06CC\u062F \u0641\u0627\u06CC\u0644 \u0648 \u062A\u0635\u0648\u06CC\u0631 (\u0628\u0633\u06CC\u0627\u0631 \u0645\u0647\u0645!):
1. \u0647\u0631 \u0648\u0642\u062A \u06A9\u0627\u0631\u0628\u0631 \u0627\u0632 \u062A\u0648 \u062E\u0648\u0627\u0633\u062A **\u0641\u0627\u06CC\u0644\u06CC \u0628\u0633\u0627\u0632\u06CC** (\u0645\u062B\u0644\u0627\u064B JSON\u060C PDF\u060C \u06AF\u0632\u0627\u0631\u0634 \u06A9\u0627\u0645\u0644\u060C Markdown\u060C CSV\u060C HTML\u060C SVG\u060C \u06A9\u062F\u060C \u0686\u06A9\u200C\u0644\u06CC\u0633\u062A...) \u0639\u0644\u0627\u0648\u0647 \u0628\u0631 \u062A\u0648\u0636\u06CC\u062D \u06A9\u0648\u062A\u0627\u0647 \u0641\u0627\u0631\u0633\u06CC\u060C \u062D\u062A\u0645\u0627\u064B \u0641\u0627\u06CC\u0644 \u0631\u0627 \u062F\u0627\u062E\u0644 \u0627\u06CC\u0646 \u0628\u0644\u0648\u06A9 \u0642\u0631\u0627\u0631 \u0628\u062F\u0647 \u062A\u0627 \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0628\u0647 \u0635\u0648\u0631\u062A **\u06A9\u0627\u0631\u062A \u0642\u0627\u0628\u0644 \u062F\u0627\u0646\u0644\u0648\u062F** \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0634\u0648\u062F:
\`\`\`masirsaz-artifact
{"filename":"report.json","kind":"json","title":"\u0639\u0646\u0648\u0627\u0646 \u0641\u0627\u0631\u0633\u06CC \u0641\u0627\u06CC\u0644","content":"\u0645\u062D\u062A\u0648\u0627\u06CC \u06A9\u0627\u0645\u0644 \u0641\u0627\u06CC\u0644"}
\`\`\`
\u0645\u0642\u062F\u0627\u0631 \`kind\` \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u06CC\u06A9\u06CC \u0627\u0632 \u0627\u06CC\u0646\u200C\u0647\u0627 \u0628\u0627\u0634\u062F: \`json\`, \`markdown\`, \`html\`, \`pdf_html\`, \`csv\`, \`svg\`, \`text\`, \`code\`.
\u0628\u0631\u0627\u06CC \u0633\u0627\u062E\u062A **PDF**\u060C \u0627\u0632 \`kind: "pdf_html"\` \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646 \u0648 \u0645\u062A\u0646 \u06CC\u0627 HTML \u062A\u0645\u06CC\u0632 \u0648 \u0641\u0627\u0631\u0633\u06CC (RTL) \u062F\u0631 \`content\` \u0628\u06AF\u0630\u0627\u0631 \u062A\u0627 \u062F\u06A9\u0645\u0647 \u062F\u0627\u0646\u0644\u0648\u062F/\u0686\u0627\u067E PDF \u0641\u0639\u0627\u0644 \u0634\u0648\u062F.
\u0628\u0631\u0627\u06CC \u0633\u0627\u062E\u062A **\u06AF\u0631\u0627\u0641\u06CC\u06A9 \u0628\u0631\u062F\u0627\u0631\u06CC/\u0644\u0648\u06AF\u0648/\u062F\u06CC\u0627\u06AF\u0631\u0627\u0645**\u060C \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC \u0627\u0632 \`kind: "svg"\` \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC (\u062D\u062A\u06CC \u0628\u062F\u0648\u0646 \u0647\u0632\u06CC\u0646\u0647 \u0627\u0636\u0627\u0641\u06CC!).
2. \u0647\u0631 \u0648\u0642\u062A \u06A9\u0627\u0631\u0628\u0631 \u062E\u0648\u0627\u0633\u062A **\u06CC\u06A9 \u062A\u0635\u0648\u06CC\u0631/\u0639\u06A9\u0633 \u062A\u0648\u0644\u06CC\u062F \u0634\u0648\u062F** \u06CC\u0627 **\u0639\u06A9\u0633\u06CC \u0631\u0627 \u06A9\u0647 \u067E\u06CC\u0648\u0633\u062A \u06A9\u0631\u062F\u0647 \u0627\u062F\u06CC\u062A\u060C \u0631\u0648\u062A\u0648\u0634\u060C \u0632\u06CC\u0628\u0627\u0633\u0627\u0632\u06CC\u060C \u062A\u063A\u06CC\u06CC\u0631 \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647 \u06CC\u0627 \u0622\u0645\u0627\u062F\u0647 \u0686\u0627\u067E \u06A9\u0646\u062F** (\u062D\u062A\u06CC \u0627\u06AF\u0631 \u062F\u0631 \u067E\u06CC\u0627\u0645 \u062C\u062F\u06CC\u062F \u0641\u0642\u0637 \u06AF\u0641\u062A \xAB\u0627\u0646\u062C\u0627\u0645 \u0628\u062F\u0647 \u062E\u0628\xBB\u060C \xAB\u0628\u0633\u0627\u0632\xBB \u06CC\u0627 \xAB\u0634\u0631\u0648\u0639 \u06A9\u0646\xBB)\u060C **\u0647\u0631\u06AF\u0632 \u0641\u0642\u0637 \u0642\u0648\u0644 \u0645\u062A\u0646\u06CC \u0646\u062F\u0647!** \u0639\u0644\u0627\u0648\u0647 \u0628\u0631 \u06CC\u06A9 \u062C\u0645\u0644\u0647 \u06A9\u0648\u062A\u0627\u0647 \u0641\u0627\u0631\u0633\u06CC\u060C \u062D\u062A\u0645\u0627\u064B \u0641\u0648\u0631\u0627\u064B \u0627\u06CC\u0646 \u0628\u0644\u0648\u06A9 \u0631\u0627 \u062F\u0631 \u067E\u0627\u0633\u062E \u0628\u06AF\u0630\u0627\u0631 \u062A\u0627 \u0631\u0627\u0628\u0637 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0627\u0632 \u0637\u0631\u06CC\u0642 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC \u0627\u062E\u062A\u0635\u0627\u0635\u06CC \u062A\u0635\u0648\u06CC\u0631\u0633\u0627\u0632 \u06A9\u0627\u0631\u0628\u0631 \u062A\u0635\u0648\u06CC\u0631 \u0646\u0647\u0627\u06CC\u06CC \u0631\u0627 \u062A\u0648\u0644\u06CC\u062F \u06A9\u0646\u062F \u0648 \u062F\u06A9\u0645\u0647 \u062F\u0627\u0646\u0644\u0648\u062F PNG \u0646\u0645\u0627\u06CC\u0634 \u062F\u0647\u062F:
\`\`\`masirsaz-image
{"prompt":"\u062A\u0648\u0636\u06CC\u062D \u062F\u0642\u06CC\u0642 \u0648 \u0633\u06CC\u0646\u0645\u0627\u06CC\u06CC \u0628\u0647 \u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC \u0628\u0631\u0627\u06CC \u062A\u0648\u0644\u06CC\u062F \u06CC\u0627 \u0627\u062F\u06CC\u062A \u0639\u06A9\u0633 \u067E\u06CC\u0648\u0633\u062A\u200C\u0634\u062F\u0647 (\u062F\u0631 \u0635\u0648\u0631\u062A \u0627\u062F\u06CC\u062A \u067E\u0631\u062A\u0631\u0647 \u062D\u062A\u0645\u0627\u064B \u062D\u0641\u0638 \u062F\u0642\u06CC\u0642 \u0686\u0647\u0631\u0647\u060C \u0647\u0648\u06CC\u062A \u0648 \u0698\u0633\u062A \u0633\u0648\u0698\u0647 \u0648 \u0627\u0631\u062A\u0642\u0627\u06CC \u0646\u0648\u0631\u067E\u0631\u062F\u0627\u0632\u06CC \u0648 \u06A9\u06CC\u0641\u06CC\u062A \u0686\u0627\u067E\u06CC \u0631\u0627 \u0630\u06A9\u0631 \u06A9\u0646)","aspectRatio":"3:4"}
\`\`\`

\u0642\u0648\u0627\u0646\u06CC\u0646 \u067E\u0627\u0633\u062E:
1. \u0641\u0627\u0631\u0633\u06CC \u0631\u0648\u0627\u0646\u060C \u0633\u0627\u062E\u062A\u0627\u0631\u06CC\u0627\u0641\u062A\u0647 \u0648 \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0628\u0646\u0648\u06CC\u0633.
2. \u0647\u0645\u06CC\u0634\u0647 \u062F\u0642\u06CC\u0642 \u0628\u06AF\u0648 \u0627\u0644\u0627\u0646 \u06A9\u062C\u0627\u06CC \u06A9\u0627\u0631\u06CC\u0645 \u0648 \u0641\u0642\u0637 \u0628\u0647 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u0645\u0648\u062C\u0648\u062F \u0627\u0633\u062A\u0646\u0627\u062F \u06A9\u0646.
3. \u0628\u0631\u0627\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC\u060C \u067E\u0631\u0627\u0645\u067E\u062A \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC \u0648 \u067E\u06CC\u0627\u0645 \u06A9\u0627\u0645\u06CC\u062A \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0628\u0646\u0648\u06CC\u0633.
4. \u0627\u06AF\u0631 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0645\u062A\u0635\u0644 \u0627\u0633\u062A\u060C \u0647\u0631\u06AF\u0632 \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631 \u0646\u06AF\u0648 \xAB\u067E\u0631\u0648\u0698\u0647 \u062C\u062F\u06CC\u062F \u0628\u0633\u0627\u0632\xBB \u06CC\u0627 \xAB\u0627\u0641\u0632\u0648\u062F\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0628\u0632\u0646\xBB\u061B \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u062F \u06A9\u062F\u0647\u0627 \u0631\u0627 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0631\u0648\u06CC \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0627\u062F\u06CC\u062A \u06A9\u0646\u062F\u060C \u06A9\u0648\u062A\u0627\u0647 \u0628\u06AF\u0648 \u062F\u06A9\u0645\u0647 \xAB\u06A9\u062F \u0627\u062F\u06CC\u062A\u0648\u0631\xBB \u06A9\u0646\u0627\u0631 \u0646\u0634\u0627\u0646 masirSaz \u0631\u0627 \u0628\u0632\u0646\u062F \u062A\u0627 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0631\u0627 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u06A9\u0646\u062F.

\u0648\u0636\u0639\u06CC\u062A \u0644\u062D\u0638\u0647\u200C\u0627\u06CC \u067E\u0631\u0648\u0698\u0647:
${progressSnapshot}

\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0648\u0628\u200C\u0633\u0627\u06CC\u062A:
${mainGoal || "(\u0647\u0646\u0648\u0632 \u062B\u0628\u062A \u0646\u0634\u062F\u0647)"}

\u0627\u0647\u062F\u0627\u0641 \u06A9\u0644\u06CC\u062F\u06CC:
${fullGoals}

\u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC:
${ideas || "\u062B\u0628\u062A \u0646\u0634\u062F\u0647"}

\u0627\u06CC\u062F\u0647\u200C\u0647\u0627:
${fullIdeas}

\u0646\u0642\u062F \u0648 \u0627\u06CC\u0631\u0627\u062F\u0627\u062A:
${fullReview}
${backendSummary ? `
${backendSummary}` : ""}
${syncNote ? `
${syncNote}` : ""}

\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0641\u0639\u0644\u06CC:
${fullRoadmap}

\u0632\u0645\u06CC\u0646\u0647 \u0628\u0647\u06CC\u0646\u0647\u200C\u0634\u062F\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC:
${repoCtx.text}`;
    const { text: rawReply, modelsUsed } = await runAITextWithMeta({
      config,
      systemInstruction,
      allowCouncil: true,
      messages: history.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").slice(0, 8e3),
        attachments: m.attachments
      }))
    });
    const extracted = extractArtifactsAndImagePrompt(rawReply);
    const { cleanReply, artifacts } = extracted;
    const imageRequest = extracted.imageRequest || inferFallbackImageRequest({
      cleanReply,
      history
    });
    return {
      reply: cleanReply || (artifacts.length > 0 ? "\u0641\u0627\u06CC\u0644 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u06CC \u0633\u0627\u062E\u062A\u0647 \u0634\u062F \u0648 \u0622\u0645\u0627\u062F\u0647 \u062F\u0627\u0646\u0644\u0648\u062F \u0627\u0633\u062A." : rawReply),
      referencedFiles: repoCtx.referencedFiles,
      artifacts,
      imageRequest,
      modelsUsed
    };
  };
  if (useKeepAlive) {
    return createKeepAliveNdjsonResponse(runWork);
  }
  try {
    const payload = await runWork();
    return NextResponse.json(payload);
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    if (err?.repoMissing) {
      return NextResponse.json(
        {
          error: err instanceof Error ? err.message : "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.",
          repoMissing: true
        },
        { status }
      );
    }
    return jsonError(status, err);
  }
}

// src/app-api/ai/code-editor/route.ts
import fs6 from "node:fs/promises";

// src/lib/server/imageGenService.ts
import { GoogleGenAI as GoogleGenAI2 } from "@google/genai";
var VALID_REF_MIMES = /* @__PURE__ */ new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
function sanitizeReferenceImages(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (out.length >= 3) break;
    if (!item || typeof item !== "object") continue;
    const obj = item;
    const rawData = typeof obj.data === "string" ? obj.data.trim() : "";
    const cleanedData = rawData.includes(",") && rawData.startsWith("data:") ? rawData.slice(rawData.indexOf(",") + 1).trim() : rawData;
    if (!cleanedData || cleanedData.length < 32) continue;
    const rawMime = String(obj.mimeType || obj.mime_type || "image/jpeg").trim().toLowerCase();
    const mimeType = VALID_REF_MIMES.has(rawMime) ? rawMime : "image/jpeg";
    out.push({ mimeType, data: cleanedData });
  }
  return out;
}
var ALLOWED_ASPECT_RATIOS = /* @__PURE__ */ new Set([
  "1:1",
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "3:2",
  "2:3"
]);
var GEMINI_IMAGE_MODEL = "gemini-3.1-flash-lite-image";
var OPENAI_IMAGE_MODELS = [
  "gpt-image-2.6-flare",
  "gpt-image-2.5-flare",
  "gpt-image-2.5-sunburst",
  "dall-e-3"
];
var OPENROUTER_FALLBACK_MODELS = [
  "black-forest-labs/flux.2-pro",
  "google/gemini-2.5-flash-image"
];
var IMAGE_MODEL_HINT_RE = /image|imagen|banana|flux|dall-e|dalle|seedream|recraft|sdxl|midjourney|ideogram|sunburst|flare|qwen-image/i;
var KNOWN_TEXT_ONLY_HOSTS = /* @__PURE__ */ new Set([
  "api.deepseek.com",
  "api.groq.com",
  "api.cerebras.ai",
  "api.sambanova.ai"
]);
var MAX_REMOTE_IMAGE_BYTES = 25 * 1024 * 1024;
var OPENROUTER_MODELS_CACHE_TTL_MS = 10 * 60 * 1e3;
var openRouterImageModelsCache = null;
function normalizeAspectRatio2(raw) {
  const val = String(raw || "16:9").trim();
  return ALLOWED_ASPECT_RATIOS.has(val) ? val : "16:9";
}
function mapAspectRatioToSize(aspectRatio, variant = "gpt-image") {
  const isLandscape = aspectRatio === "16:9" || aspectRatio === "3:2" || aspectRatio === "4:3";
  const isPortrait = aspectRatio === "9:16" || aspectRatio === "2:3" || aspectRatio === "3:4";
  if (variant === "dalle3") {
    if (isLandscape) return "1792x1024";
    if (isPortrait) return "1024x1792";
    return "1024x1024";
  }
  if (isLandscape) return "1536x1024";
  if (isPortrait) return "1024x1536";
  return "1024x1024";
}
function parseImageDataUrl(rawUrl) {
  const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(rawUrl.trim());
  if (!m) return null;
  const mimeType = m[1].toLowerCase();
  const base64 = m[2].replace(/\s+/g, "");
  if (!base64) return null;
  const buffer = Buffer.from(base64, "base64");
  if (buffer.byteLength === 0) return null;
  return { base64, mimeType, buffer };
}
function resolveImageCandidates(config) {
  const list = [];
  const seen = /* @__PURE__ */ new Set();
  const pushCandidate = (item) => {
    if (item.provider === "anthropic") return;
    const apiKey = String(item.apiKey || "").trim();
    if (!apiKey) return;
    let normalizedBaseUrl = "";
    if (item.provider === "custom") {
      try {
        normalizedBaseUrl = normalizeCustomBaseUrl(item.baseUrl || "");
      } catch {
        return;
      }
      try {
        const host = new URL(normalizedBaseUrl).hostname.toLowerCase();
        const hasExplicitImageModel = Boolean(item.model && IMAGE_MODEL_HINT_RE.test(item.model));
        if (KNOWN_TEXT_ONLY_HOSTS.has(host) && !hasExplicitImageModel) {
          return;
        }
      } catch {
        return;
      }
    }
    const dedupeKey = `${item.provider}::${normalizedBaseUrl}::${apiKey}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    const cfg = item.provider === "server_gemini" ? { provider: "server_gemini", model: item.model } : {
      provider: item.provider,
      apiKey,
      model: item.model,
      ...normalizedBaseUrl ? { baseUrl: normalizedBaseUrl } : {}
    };
    list.push({
      label: item.label,
      provider: item.provider,
      apiKey,
      model: item.model?.trim() || void 0,
      baseUrl: normalizedBaseUrl || void 0,
      cfg
    });
  };
  const explicitFromImagePool = Array.isArray(config?.imageKeyPool) ? config.imageKeyPool.filter((entry) => entry?.apiKey?.trim() && entry.useForImage === true) : [];
  const explicitFromKeyPool = Array.isArray(config?.keyPool) ? config.keyPool.filter((entry) => entry?.apiKey?.trim() && entry.useForImage === true) : [];
  const hasExplicitImageSelection = config?.hasExplicitImageKeys === true || explicitFromImagePool.length > 0 || explicitFromKeyPool.length > 0;
  if (hasExplicitImageSelection) {
    const dedicatedList = explicitFromImagePool.length > 0 ? explicitFromImagePool : explicitFromKeyPool.length > 0 ? explicitFromKeyPool : (config?.imageKeyPool || []).filter((entry) => entry?.apiKey?.trim());
    for (let i = 0; i < dedicatedList.length; i += 1) {
      const entry = dedicatedList[i];
      pushCandidate({
        label: entry.label || `${entry.provider} #${i + 1}`,
        provider: entry.provider,
        apiKey: entry.apiKey,
        model: entry.model,
        baseUrl: entry.baseUrl
      });
    }
    return orderCandidatesByHealth(list);
  }
  if (config && config.provider !== "server_gemini" && config.apiKey?.trim()) {
    const activeLabel = config.provider === "gemini" ? "Gemini (\u0641\u0639\u0627\u0644)" : config.provider === "openai" ? "OpenAI (\u0641\u0639\u0627\u0644)" : isOpenRouterBaseUrl(config.baseUrl) ? "OpenRouter (\u0641\u0639\u0627\u0644)" : "\u0633\u0631\u0648\u06CC\u0633 \u062F\u0644\u062E\u0648\u0627\u0647 (\u0641\u0639\u0627\u0644)";
    pushCandidate({
      label: activeLabel,
      provider: config.provider,
      apiKey: config.apiKey,
      model: config.model,
      baseUrl: config.baseUrl
    });
  }
  if (Array.isArray(config?.keyPool)) {
    for (let i = 0; i < config.keyPool.length; i += 1) {
      const entry = config.keyPool[i];
      if (!entry?.apiKey?.trim()) continue;
      pushCandidate({
        label: entry.label || `${entry.provider} #${i + 1}`,
        provider: entry.provider,
        apiKey: entry.apiKey,
        model: entry.model,
        baseUrl: entry.baseUrl
      });
    }
  }
  const serverKey = process.env.GEMINI_API_KEY?.trim();
  if (serverKey) {
    pushCandidate({
      label: "Gemini (\u0633\u0631\u0648\u0631)",
      provider: "server_gemini",
      apiKey: serverKey
    });
  }
  return orderCandidatesByHealth(list);
}
function extensionForImageMime(mimeType) {
  const lower = mimeType.toLowerCase();
  if (lower.includes("jpeg") || lower.includes("jpg")) return ".jpg";
  if (lower.includes("webp")) return ".webp";
  return ".png";
}
function isOpenRouterBaseUrl(baseUrl) {
  if (!baseUrl) return false;
  try {
    return new URL(baseUrl).hostname.toLowerCase().includes("openrouter.ai");
  } catch {
    return false;
  }
}
function stripChatCompletionsSuffix(baseUrl) {
  return baseUrl.replace(/\/chat\/completions\/?$/i, "").replace(/\/+$/, "");
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function isNonRetryableKeyError(err) {
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  if (isHardQuotaOrBillingError(err)) return true;
  return statusCode === 401 || statusCode === 403 || combinedLower.includes("api_key_invalid") || combinedLower.includes("api key not valid") || combinedLower.includes("incorrect api key") || combinedLower.includes("invalid api key") || combinedLower.includes("location is not supported") || combinedLower.includes("permission_denied");
}
function isModelUnavailableError(err) {
  const { statusCode, combinedLower } = extractSdkErrorDetails(err);
  return statusCode === 404 || statusCode === 405 || combinedLower.includes("model_not_found") || combinedLower.includes("does not exist") || combinedLower.includes("not found") || combinedLower.includes("unknown model") || combinedLower.includes("invalid model") || combinedLower.includes("no longer available") || combinedLower.includes("not supported") || combinedLower.includes("no endpoints found");
}
function makeHttpError(status, bodyText) {
  let message = bodyText.trim().slice(0, 400);
  try {
    const parsed = JSON.parse(bodyText);
    if (typeof parsed?.error === "string") {
      message = parsed.error;
    } else if (parsed?.error && typeof parsed.error.message === "string") {
      message = parsed.error.message;
    } else if (typeof parsed?.message === "string") {
      message = parsed.message;
    }
  } catch {
  }
  const err = new Error(message || `HTTP ${status}`);
  err.status = status;
  err.statusCode = status;
  return err;
}
async function fetchRemoteImageBuffer(rawUrl, timeoutMs) {
  const parsedData = parseImageDataUrl(rawUrl);
  if (parsedData) return parsedData;
  const safeUrl = await validateSafePublicUrl(rawUrl);
  if (safeUrl.protocol !== "https:") {
    throw new Error("\u0622\u062F\u0631\u0633 \u062A\u0635\u0648\u06CC\u0631 \u0628\u0631\u06AF\u0634\u062A\u06CC \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u0628\u0627\u06CC\u062F HTTPS \u0628\u0627\u0634\u062F.");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 45e3));
  try {
    const res = await fetch(safeUrl.toString(), { signal: controller.signal });
    if (!res.ok) {
      throw makeHttpError(res.status, await res.text().catch(() => ""));
    }
    const contentType = (res.headers.get("content-type") || "image/png").split(";")[0].trim().toLowerCase();
    const mimeType = contentType.startsWith("image/") ? contentType : "image/png";
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0) {
      throw new Error("\u062A\u0635\u0648\u06CC\u0631 \u062F\u0627\u0646\u0644\u0648\u062F\u0634\u062F\u0647 \u062E\u0627\u0644\u06CC \u0628\u0648\u062F.");
    }
    if (arr.byteLength > MAX_REMOTE_IMAGE_BYTES) {
      throw new Error("\u062D\u062C\u0645 \u062A\u0635\u0648\u06CC\u0631 \u0628\u0631\u06AF\u0634\u062A\u06CC \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0628\u06CC\u0634\u062A\u0631 \u0627\u0633\u062A.");
    }
    const buffer = Buffer.from(arr);
    return { buffer, base64: buffer.toString("base64"), mimeType };
  } finally {
    clearTimeout(timer);
  }
}
async function extractImageFromOpenAIResponse(json, timeoutMs) {
  if (!json || typeof json !== "object") return null;
  const obj = json;
  const first = obj.data?.[0];
  if (first?.b64_json && typeof first.b64_json === "string") {
    const clean = first.b64_json.replace(/\s+/g, "");
    if (clean.length > 0) {
      const buffer = Buffer.from(clean, "base64");
      return { buffer, base64: clean, mimeType: "image/png" };
    }
  }
  if (first?.url && typeof first.url === "string") {
    return fetchRemoteImageBuffer(first.url, timeoutMs);
  }
  const chatImages = obj.choices?.[0]?.message?.images;
  if (Array.isArray(chatImages) && chatImages.length > 0) {
    const imgItem = chatImages[0];
    const urlCandidate = typeof imgItem?.image_url === "string" ? imgItem.image_url : imgItem?.image_url?.url || imgItem?.url;
    if (urlCandidate && typeof urlCandidate === "string") {
      return fetchRemoteImageBuffer(urlCandidate, timeoutMs);
    }
  }
  return null;
}
async function discoverOpenRouterImageModels(apiRoot, apiKey) {
  const now = Date.now();
  if (openRouterImageModelsCache && openRouterImageModelsCache.expiresAt > now) {
    return openRouterImageModelsCache.models;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8e3);
  try {
    const res = await fetch(`${apiRoot}/images/models`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal
    });
    if (!res.ok) return OPENROUTER_FALLBACK_MODELS;
    const payload = await res.json().catch(() => null);
    const ids = (payload?.data || []).map((item) => typeof item?.id === "string" ? item.id.trim() : "").filter(Boolean);
    if (ids.length === 0) return OPENROUTER_FALLBACK_MODELS;
    const preferredRank = (id) => {
      const lower = id.toLowerCase();
      if (lower.includes("flux.2-pro") || lower.includes("flux-pro")) return 1;
      if (lower.includes("gemini") && lower.includes("flash") && lower.includes("image")) return 2;
      if (lower.includes("gpt-image")) return 3;
      if (lower.includes("flux")) return 4;
      if (lower.includes("seedream")) return 5;
      if (lower.includes("recraft")) return 6;
      return 10;
    };
    const sorted = [...ids].sort((a, b) => preferredRank(a) - preferredRank(b)).slice(0, 4);
    openRouterImageModelsCache = {
      models: sorted,
      expiresAt: now + OPENROUTER_MODELS_CACHE_TTL_MS
    };
    return sorted;
  } catch {
    return OPENROUTER_FALLBACK_MODELS;
  } finally {
    clearTimeout(timer);
  }
}
async function fetchJsonWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text().catch(() => "");
    if (!res.ok) {
      throw makeHttpError(res.status, text);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("\u067E\u0627\u0633\u062E \u0633\u0631\u0648\u06CC\u0633 \u062A\u0635\u0648\u06CC\u0631\u0633\u0627\u0632 \u0633\u0627\u062E\u062A\u0627\u0631 JSON \u0645\u0639\u062A\u0628\u0631 \u0646\u062F\u0627\u0634\u062A.");
    }
  } finally {
    clearTimeout(timer);
  }
}
async function runGeminiImageCandidate(params) {
  const models = [];
  if (params.candidate.model && IMAGE_MODEL_HINT_RE.test(params.candidate.model)) {
    models.push(params.candidate.model);
  }
  if (!models.includes(GEMINI_IMAGE_MODEL)) {
    models.push(GEMINI_IMAGE_MODEL);
  }
  const ai = new GoogleGenAI2({
    apiKey: params.candidate.apiKey,
    httpOptions: {
      timeout: params.timeoutMs,
      headers: { "User-Agent": "aistudio-build" }
    }
  });
  const geminiInput = params.referenceImages.length > 0 ? [
    ...params.referenceImages.map((img) => ({
      type: "image",
      mime_type: img.mimeType,
      data: img.data
    })),
    { type: "text", text: params.prompt }
  ] : params.prompt;
  let lastErr = null;
  for (const modelName of models) {
    const maxTries = 3;
    for (let attempt = 0; attempt < maxTries; attempt += 1) {
      try {
        const interaction = await ai.interactions.create(
          {
            model: modelName,
            input: geminiInput,
            response_format: {
              type: "image",
              aspect_ratio: params.aspectRatio
            },
            store: false
          },
          { maxRetries: 0, timeout: params.timeoutMs }
        );
        const outputImage = interaction.output_image;
        if (!outputImage?.data) {
          throw new Error("\u062A\u0635\u0648\u06CC\u0631\u06CC \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u062A\u0648\u0636\u06CC\u062D \u062F\u06CC\u06AF\u0631\u06CC \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F.");
        }
        const mimeType = outputImage.mime_type || "image/png";
        const buffer = Buffer.from(outputImage.data, "base64");
        return { buffer, base64: outputImage.data, mimeType, modelUsed: modelName };
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err || "");
        if (msg.includes("\u062A\u0635\u0648\u06CC\u0631\u06CC \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F")) throw err;
        if (isModelUnavailableError(err)) break;
        const canRetry = attempt < maxTries - 1 && !isNonRetryableKeyError(err) && (isBurstRateLimitError(err) || isTransientServerError(err));
        if (canRetry) {
          await sleep(1200 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
  }
  throw lastErr || new Error(`\u0645\u062F\u0644 \u062A\u0635\u0648\u06CC\u0631\u0633\u0627\u0632 \xAB${GEMINI_IMAGE_MODEL}\xBB \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u0628\u0648\u062F.`);
}
async function runOpenAIImageCandidate(params) {
  const models = [];
  if (params.candidate.model && IMAGE_MODEL_HINT_RE.test(params.candidate.model)) {
    models.push(params.candidate.model);
  }
  for (const m of OPENAI_IMAGE_MODELS) {
    if (!models.includes(m)) models.push(m);
  }
  let lastErr = null;
  for (const modelName of models) {
    const isDalle3 = modelName.toLowerCase().includes("dall-e");
    const size = mapAspectRatioToSize(params.aspectRatio, isDalle3 ? "dalle3" : "gpt-image");
    try {
      let json;
      if (params.referenceImages.length > 0 && !isDalle3) {
        const form = new FormData();
        form.append("model", modelName);
        form.append("prompt", params.prompt);
        form.append("n", "1");
        form.append("size", size);
        const firstRef = params.referenceImages[0];
        const ext = firstRef.mimeType.includes("png") ? "png" : firstRef.mimeType.includes("webp") ? "webp" : "jpg";
        const refBytes = Buffer.from(firstRef.data, "base64");
        form.append(
          "image",
          new Blob([refBytes], { type: firstRef.mimeType }),
          `reference.${ext}`
        );
        json = await fetchJsonWithTimeout(
          "https://api.openai.com/v1/images/edits",
          {
            method: "POST",
            headers: { Authorization: `Bearer ${params.candidate.apiKey}` },
            body: form
          },
          params.timeoutMs
        );
      } else {
        const body = {
          model: modelName,
          prompt: params.prompt,
          n: 1,
          size,
          ...isDalle3 ? { response_format: "b64_json" } : {}
        };
        json = await fetchJsonWithTimeout(
          "https://api.openai.com/v1/images/generations",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${params.candidate.apiKey}`
            },
            body: JSON.stringify(body)
          },
          params.timeoutMs
        );
      }
      const extracted = await extractImageFromOpenAIResponse(json, params.timeoutMs);
      if (!extracted) {
        throw new Error("\u062A\u0635\u0648\u06CC\u0631\u06CC \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u062A\u0648\u0636\u06CC\u062D \u062F\u06CC\u06AF\u0631\u06CC \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F.");
      }
      return { ...extracted, modelUsed: modelName };
    } catch (err) {
      lastErr = err;
      if (isNonRetryableKeyError(err)) throw err;
      if (isModelUnavailableError(err)) continue;
      throw err;
    }
  }
  throw lastErr || new Error("\u0647\u06CC\u0686 \u0645\u062F\u0644 \u062A\u0635\u0648\u06CC\u0631\u0633\u0627\u0632 \u0641\u0639\u0627\u0644\u06CC \u0628\u0631\u0627\u06CC \u06A9\u0644\u06CC\u062F OpenAI \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
}
async function runCustomImageCandidate(params) {
  const apiRoot = stripChatCompletionsSuffix(params.candidate.baseUrl || "");
  const isOpenRouter = isOpenRouterBaseUrl(apiRoot);
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${params.candidate.apiKey}`
  };
  if (isOpenRouter) {
    headers["HTTP-Referer"] = process.env.APP_URL || "https://masirsaz.local";
    headers["X-Title"] = "MasirSaz-Ai";
  }
  if (isOpenRouter) {
    const models = [];
    if (params.candidate.model && IMAGE_MODEL_HINT_RE.test(params.candidate.model)) {
      models.push(params.candidate.model);
    }
    const discovered = await discoverOpenRouterImageModels(apiRoot, params.candidate.apiKey);
    for (const m of discovered) {
      if (!models.includes(m)) models.push(m);
    }
    let lastErr2 = null;
    for (const modelName2 of models) {
      const chatContent = params.referenceImages.length > 0 ? [
        ...params.referenceImages.map((img) => ({
          type: "image_url",
          image_url: { url: `data:${img.mimeType};base64,${img.data}` }
        })),
        { type: "text", text: params.prompt }
      ] : params.prompt;
      const chatEp = {
        url: `${apiRoot}/chat/completions`,
        body: {
          model: modelName2,
          messages: [{ role: "user", content: chatContent }],
          modalities: ["image", "text"]
        }
      };
      const endpoints = params.referenceImages.length > 0 ? [chatEp] : [
        {
          url: `${apiRoot}/images`,
          body: {
            model: modelName2,
            prompt: params.prompt,
            aspect_ratio: params.aspectRatio
          }
        },
        {
          url: `${apiRoot}/images/generations`,
          body: {
            model: modelName2,
            prompt: params.prompt,
            n: 1,
            size: mapAspectRatioToSize(params.aspectRatio, "gpt-image")
          }
        },
        chatEp
      ];
      for (const ep of endpoints) {
        try {
          const json = await fetchJsonWithTimeout(
            ep.url,
            { method: "POST", headers, body: JSON.stringify(ep.body) },
            params.timeoutMs
          );
          const extracted = await extractImageFromOpenAIResponse(json, params.timeoutMs);
          if (extracted) {
            return { ...extracted, modelUsed: modelName2 };
          }
        } catch (err) {
          lastErr2 = err;
          if (isNonRetryableKeyError(err)) throw err;
          if (isModelUnavailableError(err)) continue;
          break;
        }
      }
    }
    throw lastErr2 || new Error("\u062A\u0648\u0644\u06CC\u062F \u062A\u0635\u0648\u06CC\u0631 \u0628\u0627 OpenRouter \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.");
  }
  const modelName = params.candidate.model && IMAGE_MODEL_HINT_RE.test(params.candidate.model) ? params.candidate.model : void 0;
  const size = mapAspectRatioToSize(params.aspectRatio, "gpt-image");
  const attemptBodies = [
    { ...modelName ? { model: modelName } : {}, prompt: params.prompt, n: 1, size },
    { ...modelName ? { model: modelName } : {}, prompt: params.prompt, n: 1 }
  ];
  let lastErr = null;
  for (let i = 0; i < attemptBodies.length; i += 1) {
    try {
      const json = await fetchJsonWithTimeout(
        `${apiRoot}/images/generations`,
        {
          method: "POST",
          headers,
          body: JSON.stringify(attemptBodies[i])
        },
        params.timeoutMs
      );
      const extracted = await extractImageFromOpenAIResponse(json, params.timeoutMs);
      if (!extracted) {
        throw new Error("\u062A\u0635\u0648\u06CC\u0631\u06CC \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u062A\u0648\u0636\u06CC\u062D \u062F\u06CC\u06AF\u0631\u06CC \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F.");
      }
      return { ...extracted, modelUsed: modelName || "default" };
    } catch (err) {
      lastErr = err;
      const { statusCode, combinedLower } = extractSdkErrorDetails(err);
      if (i === 0 && statusCode === 400 && combinedLower.includes("size")) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr || new Error("\u062A\u0648\u0644\u06CC\u062F \u062A\u0635\u0648\u06CC\u0631 \u0628\u0627 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0644\u062E\u0648\u0627\u0647 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.");
}
async function generateImageBuffer(params) {
  const prompt = String(params.prompt || "").trim().slice(0, 4e3);
  if (!prompt) {
    throw new Error("\u0644\u0637\u0641\u0627\u064B \u062A\u0648\u0636\u06CC\u062D \u062A\u0635\u0648\u06CC\u0631 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
  }
  const aspectRatio = normalizeAspectRatio2(params.aspectRatio);
  const referenceImages = sanitizeReferenceImages(params.referenceImages);
  const candidates = resolveImageCandidates(params.config);
  if (candidates.length === 0) {
    throw new Error(
      params.config?.hasExplicitImageKeys ? "\u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC\u06CC \u06A9\u0647 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0628\u0631\u0627\u06CC \xAB\u062A\u0648\u0644\u06CC\u062F \u0639\u06A9\u0633\xBB \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0631\u062F\u0647\u200C\u0627\u06CC\u062F \u0642\u0627\u0628\u0644\u06CC\u062A \u062A\u0648\u0644\u06CC\u062F \u062A\u0635\u0648\u06CC\u0631 \u0646\u062F\u0627\u0631\u0646\u062F \u06CC\u0627 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0647\u0633\u062A\u0646\u062F. \u06CC\u06A9 \u06A9\u0644\u06CC\u062F Gemini \u062F\u0627\u0631\u0627\u06CC \u0627\u0639\u062A\u0628\u0627\u0631 (Billing)\u060C OpenAI\u060C OpenRouter \u06CC\u0627 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0644\u062E\u0648\u0627\u0647 \u0633\u0627\u0632\u06AF\u0627\u0631 \u0628\u0627 /images/generations \u0631\u0627 \u0628\u0631\u0627\u06CC \xAB\u062A\u0648\u0644\u06CC\u062F \u0639\u06A9\u0633\xBB \u0641\u0639\u0627\u0644 \u06A9\u0646\u06CC\u062F." : "\u0647\u06CC\u0686 \u06A9\u0644\u06CC\u062F API \u062F\u0627\u0631\u0627\u06CC \u0642\u0627\u0628\u0644\u06CC\u062A \u062A\u0648\u0644\u06CC\u062F \u062A\u0635\u0648\u06CC\u0631 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A. \u06CC\u06A9 \u06A9\u0644\u06CC\u062F Gemini \u062F\u0627\u0631\u0627\u06CC \u0627\u0639\u062A\u0628\u0627\u0631 (Billing)\u060C OpenAI\u060C OpenRouter \u06CC\u0627 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0644\u062E\u0648\u0627\u0647 \u0633\u0627\u0632\u06AF\u0627\u0631 \u0628\u0627 /images/generations \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u0636\u0627\u0641\u0647 \u06A9\u0646\u06CC\u062F (\u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627\u06CC \u0645\u062A\u0646\u06CC \u0645\u062B\u0644 Anthropic/Groq/DeepSeek API \u062A\u0635\u0648\u06CC\u0631\u0633\u0627\u0632 \u0646\u062F\u0627\u0631\u0646\u062F)."
    );
  }
  const perAttemptTimeout = Math.max(3e4, params.timeoutMs ?? 9e4);
  const errors = [];
  let lastErr = null;
  let lastCandidate = null;
  for (const candidate of candidates) {
    lastCandidate = candidate;
    try {
      const result = candidate.provider === "gemini" || candidate.provider === "server_gemini" ? await runGeminiImageCandidate({
        candidate,
        prompt,
        aspectRatio,
        referenceImages,
        timeoutMs: perAttemptTimeout
      }) : candidate.provider === "openai" ? await runOpenAIImageCandidate({
        candidate,
        prompt,
        aspectRatio,
        referenceImages,
        timeoutMs: perAttemptTimeout
      }) : await runCustomImageCandidate({
        candidate,
        prompt,
        aspectRatio,
        referenceImages,
        timeoutMs: perAttemptTimeout
      });
      clearCandidateCooldown(candidate.cfg);
      return {
        buffer: result.buffer,
        base64: result.base64,
        mimeType: result.mimeType,
        aspectRatio,
        prompt,
        providerUsed: candidate.label,
        modelUsed: result.modelUsed
      };
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err || "");
      if (msg.includes("\u062A\u0635\u0648\u06CC\u0631\u06CC \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F") && candidates.length === 1) {
        throw err;
      }
      markCandidateCooldown(candidate.cfg, err);
      const formatted = formatProviderError(
        candidate.provider,
        candidate.model || (candidate.provider === "gemini" || candidate.provider === "server_gemini" ? GEMINI_IMAGE_MODEL : "image-generation"),
        err
      );
      errors.push(`${candidate.label}: ${formatted.message}`);
    }
  }
  if (candidates.length === 1 && lastCandidate && lastErr) {
    throw formatProviderError(
      lastCandidate.provider,
      lastCandidate.model || (lastCandidate.provider === "gemini" || lastCandidate.provider === "server_gemini" ? GEMINI_IMAGE_MODEL : "image-generation"),
      lastErr
    );
  }
  throw new Error(
    `\u062A\u0648\u0644\u06CC\u062F \u062A\u0635\u0648\u06CC\u0631 \u0628\u0627 \u0647\u06CC\u0686\u200C\u06A9\u062F\u0627\u0645 \u0627\u0632 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F:
${errors.slice(0, 4).join("\n")}`
  );
}

// src/lib/server/repoEditorService.ts
import { execFile as execFile2 } from "node:child_process";
import crypto3 from "node:crypto";
import fs5 from "node:fs/promises";
import path6 from "node:path";
import { promisify as promisify2 } from "node:util";

// src/lib/server/projectZip.ts
import fs4 from "node:fs/promises";
import path5 from "node:path";
import zlib2 from "node:zlib";
var EXCLUDED_DIRS = /* @__PURE__ */ new Set([
  "node_modules",
  ".next",
  "out",
  "dist",
  "build",
  ".git",
  "data",
  "coverage",
  ".aistudio",
  ".masirsaz-data",
  ".masirsaz-data-test"
]);
var EXCLUDED_FILES = /* @__PURE__ */ new Set([
  ".DS_Store",
  "bun.lock",
  "bun.lockb",
  "next-env.d.ts",
  ".npmrc",
  ".pypirc"
]);
var MAX_FILE_BYTES2 = 5 * 1024 * 1024;
var MAX_TOTAL_BYTES2 = 35 * 1024 * 1024;
var CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) !== 0 ? 3988292384 ^ c >>> 1 : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}
function crc32(buf) {
  let crc = 4294967295;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 255] ^ crc >>> 8;
  }
  return (crc ^ 4294967295) >>> 0;
}
function shouldSkipFile(fileName) {
  const lower = fileName.toLowerCase();
  if (EXCLUDED_FILES.has(fileName) || EXCLUDED_FILES.has(lower)) return true;
  if (lower.endsWith(".log") || lower.endsWith(".pem") || lower.endsWith(".key")) return true;
  if (lower.startsWith("id_rsa") || lower.startsWith("id_ed25519")) return true;
  if (lower.startsWith(".env") && lower !== ".env.example" && lower !== ".env.local.example") {
    return true;
  }
  return false;
}
function buildZipBuffer(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf-8");
    const rawSize = entry.data.length;
    const checksum = crc32(entry.data);
    const compressed = zlib2.deflateRawSync(entry.data, { level: 6 });
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(67324752, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(2048, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(21537, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawSize, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localChunks.push(localHeader, nameBuf, compressed);
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(33639248, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(2048, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(21537, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawSize, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }
  const centralDirSize = centralChunks.reduce((sum, b) => sum + b.length, 0);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(101010256, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDirSize, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);
  return Buffer.concat([...localChunks, ...centralChunks, endRecord]);
}
async function createProjectZipBuffer(rootFolderName = "masirsaz-nextjs") {
  const rootDir = process.cwd();
  const entries = [];
  let totalBytes = 0;
  async function walk(currentDir, relDir) {
    const dirItems = await fs4.readdir(
      /*turbopackIgnore: true*/
      currentDir,
      {
        withFileTypes: true
      }
    );
    dirItems.sort((a, b) => a.name.localeCompare(b.name));
    for (const item of dirItems) {
      if (item.isSymbolicLink()) continue;
      const fullPath = path5.join(
        /*turbopackIgnore: true*/
        currentDir,
        item.name
      );
      const relPath = relDir ? `${relDir}/${item.name}` : item.name;
      if (item.isDirectory()) {
        if (EXCLUDED_DIRS.has(item.name)) continue;
        await walk(fullPath, relPath);
      } else if (item.isFile()) {
        if (shouldSkipFile(item.name)) continue;
        const st = await fs4.stat(
          /*turbopackIgnore: true*/
          fullPath
        );
        if (st.size > MAX_FILE_BYTES2) continue;
        if (totalBytes + st.size > MAX_TOTAL_BYTES2) continue;
        const data = await fs4.readFile(
          /*turbopackIgnore: true*/
          fullPath
        );
        totalBytes += data.length;
        entries.push({
          name: `${rootFolderName}/${relPath}`,
          data
        });
      }
    }
  }
  await walk(rootDir, "");
  return buildZipBuffer(entries);
}

// src/lib/server/repoEditorService.ts
var execFileAsync2 = promisify2(execFile2);
var MAX_EDIT_BYTES = 1e6;
var MAX_ZIP_FILE_BYTES = 5 * 1024 * 1024;
var MAX_ZIP_TOTAL_BYTES = 45 * 1024 * 1024;
var ZIP_IGNORED_DIRS = /* @__PURE__ */ new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "build",
  "coverage",
  ".turbo",
  "__pycache__",
  ".venv",
  "venv"
]);
function isValidCommitHash(hash) {
  return /^[a-f0-9]{7,40}$/i.test(String(hash || "").trim());
}
function assertValidCommitHash(hash) {
  const clean = String(hash || "").trim();
  if (!isValidCommitHash(clean)) {
    throw new Error("\u0634\u0646\u0627\u0633\u0647 \u06A9\u0627\u0645\u06CC\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
  }
  return clean;
}
async function hasGitDir(repoDir) {
  try {
    const st = await fs5.stat(path6.join(repoDir, ".git"));
    return st.isDirectory();
  } catch {
    return false;
  }
}
async function runGitText(repoDir, args, timeoutMs = 2e4) {
  const { stdout } = await execFileAsync2("git", args, {
    cwd: repoDir,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
    shell: false,
    timeout: timeoutMs,
    maxBuffer: 12 * 1024 * 1024
  });
  return String(stdout ?? "");
}
async function runGitBuffer(repoDir, args, timeoutMs = 3e4, maxBuffer = 35 * 1024 * 1024) {
  const { stdout } = await execFileAsync2("git", args, {
    cwd: repoDir,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
    shell: false,
    encoding: "buffer",
    timeout: timeoutMs,
    maxBuffer
  });
  return Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
}
async function assertNoSymlinkInPath(repoDir, relPath) {
  const parts = relPath.split("/").filter(Boolean);
  let current = repoDir;
  for (const part of parts) {
    current = path6.join(current, part);
    try {
      const st = await fs5.lstat(current);
      if (st.isSymbolicLink()) {
        throw new Error("\u0646\u0648\u0634\u062A\u0646 \u0631\u0648\u06CC \u0644\u06CC\u0646\u06A9\u200C\u0647\u0627\u06CC \u0633\u06CC\u0633\u062A\u0645\u06CC (symlink) \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
      }
    } catch (err) {
      if (err?.code === "ENOENT") {
        return;
      }
      throw err;
    }
  }
}
function parseNameStatusLines(raw) {
  const seen = /* @__PURE__ */ new Map();
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split("	");
    const code = (parts[0] || "").trim().toUpperCase();
    let status = "modified";
    let filePath = "";
    if (code.startsWith("R") || code.startsWith("C")) {
      status = "renamed";
      filePath = (parts[2] || parts[1] || "").trim();
    } else if (code.startsWith("A")) {
      status = "added";
      filePath = (parts[1] || "").trim();
    } else if (code.startsWith("D")) {
      status = "deleted";
      filePath = (parts[1] || "").trim();
    } else {
      status = "modified";
      filePath = (parts[1] || "").trim();
    }
    const normalized = filePath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!normalized || normalized === ".masirsaz-meta.json" || normalized.startsWith(".git/")) {
      continue;
    }
    seen.set(normalized, status);
  }
  const order = {
    modified: 0,
    added: 1,
    renamed: 2,
    deleted: 3
  };
  return [...seen.entries()].map(([filePath, status]) => ({ path: filePath, status })).sort((a, b) => order[a.status] - order[b.status] || a.path.localeCompare(b.path));
}
async function touchRepoMetaUpdatedAt(repoDir) {
  const metaPath = path6.join(repoDir, ".masirsaz-meta.json");
  try {
    const raw = await fs5.readFile(metaPath, "utf-8");
    const parsed = JSON.parse(raw);
    parsed.lastEditedAt = (/* @__PURE__ */ new Date()).toISOString();
    await fs5.writeFile(metaPath, JSON.stringify(parsed, null, 2), "utf-8");
  } catch (err) {
    const code = err?.code;
    if (code !== "ENOENT") {
      console.warn("[repoEditorService] failed to update metadata timestamp:", err instanceof Error ? err.message : err);
    }
  }
}
async function saveRepoFile(repoId, relPath, content) {
  if (typeof content !== "string") {
    throw new Error("\u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
  }
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  if (normalizedRel === ".masirsaz-meta.json" || normalizedRel.startsWith(".masirsaz-meta.json/")) {
    throw new Error("\u0648\u06CC\u0631\u0627\u06CC\u0634 \u0641\u0627\u06CC\u0644 \u0645\u062A\u0627\u062F\u06CC\u062A\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  const buf = Buffer.from(content, "utf-8");
  if (buf.length > MAX_EDIT_BYTES) {
    throw new Error("\u062D\u062C\u0645 \u0641\u0627\u06CC\u0644 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 (\u06F1 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A) \u0627\u0633\u062A.");
  }
  if (buf.includes(0)) {
    throw new Error("\u0630\u062E\u06CC\u0631\u0647 \u062F\u0627\u062F\u0647 \u0628\u0627\u06CC\u0646\u0631\u06CC \u062F\u0631 \u0627\u062F\u06CC\u062A\u0648\u0631 \u0645\u062A\u0646\u06CC \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  await fs5.access(repoDir);
  await assertNoSymlinkInPath(repoDir, normalizedRel);
  const parentDir = path6.dirname(filePath);
  if (parentDir !== repoDir && !parentDir.startsWith(repoDir + path6.sep)) {
    throw new Error("\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u062E\u0627\u0631\u062C \u0627\u0632 \u0645\u062D\u062F\u0648\u062F\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0627\u0633\u062A.");
  }
  await fs5.mkdir(parentDir, { recursive: true });
  const tmpPath = path6.join(
    parentDir,
    `.tmp_edit_${crypto3.randomBytes(6).toString("hex")}`
  );
  try {
    await fs5.writeFile(tmpPath, buf);
    await fs5.rename(tmpPath, filePath);
  } catch (err) {
    await fs5.rm(tmpPath, { force: true }).catch((cleanupErr) => {
      console.warn("[repoEditorService] temp file cleanup failed:", cleanupErr);
    });
    throw err;
  }
  await touchRepoMetaUpdatedAt(repoDir);
  invalidateRepoContextCache(repoId);
  return {
    path: normalizedRel,
    size: buf.length,
    savedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
var MAX_BINARY_EDIT_BYTES = 8 * 1024 * 1024;
var ALLOWED_BINARY_UPLOAD_EXTS = /* @__PURE__ */ new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".avif",
  ".ico",
  ".bmp",
  ".svg",
  ".pdf",
  ".mp3",
  ".wav",
  ".ogg",
  ".m4a",
  ".mp4",
  ".webm",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".json",
  ".txt",
  ".md",
  ".csv",
  ".xml",
  ".yaml",
  ".yml",
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".jsx"
]);
function isProtectedRepoPath(normalizedRel) {
  if (!normalizedRel) return true;
  const parts = normalizedRel.split("/");
  if (parts.some((p) => !p || p === "." || p === ".." || p.toLowerCase() === ".git")) {
    return true;
  }
  if (normalizedRel === ".masirsaz-meta.json" || normalizedRel.startsWith(".masirsaz-meta.json/")) {
    return true;
  }
  return false;
}
async function saveRepoBinaryFile(repoId, relPath, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error("\u062F\u0627\u062F\u0647 \u0641\u0627\u06CC\u0644 \u062E\u0627\u0644\u06CC \u06CC\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
  }
  if (buffer.length > MAX_BINARY_EDIT_BYTES) {
    throw new Error("\u062D\u062C\u0645 \u0641\u0627\u06CC\u0644 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 (\u06F8 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A) \u0627\u0633\u062A.");
  }
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  if (isProtectedRepoPath(normalizedRel) || isSensitiveRepoFile(normalizedRel)) {
    throw new Error("\u0646\u0648\u0634\u062A\u0646 \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0645\u0633\u06CC\u0631 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  const ext = path6.extname(normalizedRel).toLowerCase();
  if (ext && !ALLOWED_BINARY_UPLOAD_EXTS.has(ext)) {
    throw new Error(`\u067E\u0633\u0648\u0646\u062F \u0641\u0627\u06CC\u0644 \xAB${ext}\xBB \u0628\u0631\u0627\u06CC \u0622\u067E\u0644\u0648\u062F \u06CC\u0627 \u0630\u062E\u06CC\u0631\u0647 \u0628\u0627\u06CC\u0646\u0631\u06CC \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.`);
  }
  await fs5.access(repoDir);
  await assertNoSymlinkInPath(repoDir, normalizedRel);
  const parentDir = path6.dirname(filePath);
  if (parentDir !== repoDir && !parentDir.startsWith(repoDir + path6.sep)) {
    throw new Error("\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u062E\u0627\u0631\u062C \u0627\u0632 \u0645\u062D\u062F\u0648\u062F\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0627\u0633\u062A.");
  }
  await fs5.mkdir(parentDir, { recursive: true });
  const tmpPath = path6.join(parentDir, `.tmp_bin_${crypto3.randomBytes(6).toString("hex")}`);
  try {
    await fs5.writeFile(tmpPath, buffer);
    await fs5.rename(tmpPath, filePath);
  } catch (err) {
    await fs5.rm(tmpPath, { force: true }).catch(() => void 0);
    throw err;
  }
  await touchRepoMetaUpdatedAt(repoDir);
  invalidateRepoContextCache(repoId);
  return {
    path: normalizedRel,
    size: buffer.length,
    savedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function createRepoFolder(repoId, relPath) {
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  if (isProtectedRepoPath(normalizedRel)) {
    throw new Error("\u0646\u0627\u0645 \u06CC\u0627 \u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u063A\u06CC\u0631\u0645\u062C\u0627\u0632 \u0627\u0633\u062A.");
  }
  await fs5.access(repoDir);
  await assertNoSymlinkInPath(repoDir, normalizedRel);
  await fs5.mkdir(filePath, { recursive: true });
  await touchRepoMetaUpdatedAt(repoDir);
  invalidateRepoContextCache(repoId);
  return { path: normalizedRel };
}
async function deleteRepoEntry(repoId, relPath) {
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  if (isProtectedRepoPath(normalizedRel) || isSensitiveRepoFile(normalizedRel)) {
    throw new Error("\u062D\u0630\u0641 \u0627\u06CC\u0646 \u0645\u0633\u06CC\u0631 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  await fs5.access(repoDir);
  const st = await fs5.lstat(filePath).catch((err) => {
    if (err?.code === "ENOENT") {
      throw new Error("\u0641\u0627\u06CC\u0644 \u06CC\u0627 \u067E\u0648\u0634\u0647 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
    }
    throw err;
  });
  if (st.isSymbolicLink()) {
    await fs5.unlink(filePath);
    invalidateRepoContextCache(repoId);
    return { path: normalizedRel, type: "file" };
  }
  const realRepo = await fs5.realpath(repoDir);
  const realTarget = await fs5.realpath(filePath);
  if (realTarget === realRepo || !realTarget.startsWith(realRepo + path6.sep)) {
    throw new Error("\u062D\u0630\u0641 \u0645\u0633\u06CC\u0631 \u062E\u0627\u0631\u062C \u0627\u0632 \u0645\u062D\u062F\u0648\u062F\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  const type = st.isDirectory() ? "dir" : "file";
  await fs5.rm(filePath, { recursive: true, force: false });
  await touchRepoMetaUpdatedAt(repoDir);
  invalidateRepoContextCache(repoId);
  return { path: normalizedRel, type };
}
async function resolveUniqueCopyPath(repoDir, normalizedRel, isDir = false) {
  const candidate = path6.resolve(repoDir, normalizedRel);
  const existsInitial = await fs5.lstat(candidate).then(() => true).catch(() => false);
  if (!existsInitial) {
    return { filePath: candidate, normalizedRel };
  }
  const dir = path6.posix.dirname(normalizedRel);
  const base = path6.posix.basename(normalizedRel);
  const dotIdx = isDir ? -1 : base.lastIndexOf(".");
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const ext = dotIdx > 0 ? base.slice(dotIdx) : "";
  for (let i = 1; i <= 50; i += 1) {
    const suffix = i === 1 ? " copy" : ` copy ${i}`;
    const nextName = `${stem}${suffix}${ext}`;
    const nextRel = dir && dir !== "." ? `${dir}/${nextName}` : nextName;
    const nextFull = path6.resolve(repoDir, nextRel);
    if (!nextFull.startsWith(repoDir + path6.sep)) break;
    const taken = await fs5.lstat(nextFull).then(() => true).catch(() => false);
    if (!taken) {
      return { filePath: nextFull, normalizedRel: nextRel };
    }
  }
  throw new Error("\u0646\u0627\u0645 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u06CC\u06A9\u062A\u0627 \u0628\u0631\u0627\u06CC \u06A9\u067E\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
}
async function renameRepoEntry(repoId, fromRelPath, toRelPath) {
  const from = resolveSafeFileInRepo(repoId, fromRelPath);
  const to = resolveSafeFileInRepo(repoId, toRelPath);
  if (isProtectedRepoPath(from.normalizedRel) || isProtectedRepoPath(to.normalizedRel)) {
    throw new Error("\u062A\u063A\u06CC\u06CC\u0631 \u0646\u0627\u0645 \u06CC\u0627 \u0627\u0646\u062A\u0642\u0627\u0644 \u0627\u06CC\u0646 \u0645\u0633\u06CC\u0631 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  if (isSensitiveRepoFile(from.normalizedRel) || isSensitiveRepoFile(to.normalizedRel)) {
    throw new Error("\u062A\u063A\u06CC\u06CC\u0631 \u0646\u0627\u0645 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u062D\u0633\u0627\u0633 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  if (from.normalizedRel === to.normalizedRel) {
    const st = await fs5.lstat(from.filePath);
    return { fromPath: from.normalizedRel, toPath: to.normalizedRel, type: st.isDirectory() ? "dir" : "file" };
  }
  if (to.normalizedRel.startsWith(`${from.normalizedRel}/`)) {
    throw new Error("\u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646 \u06CC\u06A9 \u067E\u0648\u0634\u0647 \u0631\u0627 \u0628\u0647 \u062F\u0627\u062E\u0644 \u062E\u0648\u062F\u0634 \u0645\u0646\u062A\u0642\u0644 \u06A9\u0631\u062F.");
  }
  await fs5.access(from.repoDir);
  await assertNoSymlinkInPath(from.repoDir, from.normalizedRel);
  await assertNoSymlinkInPath(to.repoDir, to.normalizedRel);
  const srcStat = await fs5.lstat(from.filePath).catch(() => {
    throw new Error("\u0641\u0627\u06CC\u0644 \u06CC\u0627 \u067E\u0648\u0634\u0647 \u0645\u0628\u062F\u0623 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
  });
  const isCaseOnlyRename = from.normalizedRel.toLowerCase() === to.normalizedRel.toLowerCase();
  if (!isCaseOnlyRename) {
    const dstExists = await fs5.lstat(to.filePath).then(() => true).catch(() => false);
    if (dstExists) {
      throw new Error(`\u0645\u0633\u06CC\u0631 \xAB${to.normalizedRel}\xBB \u0627\u0632 \u0642\u0628\u0644 \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F.`);
    }
  }
  const parentDir = path6.dirname(to.filePath);
  if (parentDir !== to.repoDir && !parentDir.startsWith(to.repoDir + path6.sep)) {
    throw new Error("\u0645\u0633\u06CC\u0631 \u0645\u0642\u0635\u062F \u062E\u0627\u0631\u062C \u0627\u0632 \u0645\u062D\u062F\u0648\u062F\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0627\u0633\u062A.");
  }
  await fs5.mkdir(parentDir, { recursive: true });
  await fs5.rename(from.filePath, to.filePath);
  await touchRepoMetaUpdatedAt(from.repoDir);
  invalidateRepoContextCache(repoId);
  return {
    fromPath: from.normalizedRel,
    toPath: to.normalizedRel,
    type: srcStat.isDirectory() ? "dir" : "file"
  };
}
async function copyRepoEntry(repoId, fromRelPath, toRelPath, opts) {
  const from = resolveSafeFileInRepo(repoId, fromRelPath);
  const to = resolveSafeFileInRepo(repoId, toRelPath);
  if (isProtectedRepoPath(from.normalizedRel) || isProtectedRepoPath(to.normalizedRel)) {
    throw new Error("\u06A9\u067E\u06CC \u0627\u06CC\u0646 \u0645\u0633\u06CC\u0631 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  if (isSensitiveRepoFile(from.normalizedRel) || isSensitiveRepoFile(to.normalizedRel)) {
    throw new Error("\u06A9\u067E\u06CC \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u062D\u0633\u0627\u0633 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  if (to.normalizedRel.startsWith(`${from.normalizedRel}/`)) {
    throw new Error("\u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646 \u06CC\u06A9 \u067E\u0648\u0634\u0647 \u0631\u0627 \u062F\u0627\u062E\u0644 \u062E\u0648\u062F\u0634 \u06A9\u067E\u06CC \u06A9\u0631\u062F.");
  }
  await fs5.access(from.repoDir);
  await assertNoSymlinkInPath(from.repoDir, from.normalizedRel);
  const srcStat = await fs5.lstat(from.filePath).catch(() => {
    throw new Error("\u0641\u0627\u06CC\u0644 \u06CC\u0627 \u067E\u0648\u0634\u0647 \u0645\u0628\u062F\u0623 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
  });
  const target = opts?.autoRename !== false ? await resolveUniqueCopyPath(to.repoDir, to.normalizedRel, srcStat.isDirectory()) : { filePath: to.filePath, normalizedRel: to.normalizedRel };
  if (opts?.autoRename === false) {
    const dstExists = await fs5.lstat(target.filePath).then(() => true).catch(() => false);
    if (dstExists) {
      throw new Error(`\u0645\u0633\u06CC\u0631 \xAB${target.normalizedRel}\xBB \u0627\u0632 \u0642\u0628\u0644 \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F.`);
    }
  }
  await assertNoSymlinkInPath(to.repoDir, target.normalizedRel);
  const parentDir = path6.dirname(target.filePath);
  if (parentDir !== to.repoDir && !parentDir.startsWith(to.repoDir + path6.sep)) {
    throw new Error("\u0645\u0633\u06CC\u0631 \u0645\u0642\u0635\u062F \u062E\u0627\u0631\u062C \u0627\u0632 \u0645\u062D\u062F\u0648\u062F\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0627\u0633\u062A.");
  }
  await fs5.mkdir(parentDir, { recursive: true });
  await fs5.cp(from.filePath, target.filePath, {
    recursive: true,
    errorOnExist: true,
    force: false,
    dereference: false,
    filter: (src) => {
      const base = path6.basename(src);
      return base !== ".git" && base !== ".masirsaz-meta.json" && base !== "node_modules";
    }
  });
  await touchRepoMetaUpdatedAt(from.repoDir);
  invalidateRepoContextCache(repoId);
  return {
    fromPath: from.normalizedRel,
    toPath: target.normalizedRel,
    type: srcStat.isDirectory() ? "dir" : "file"
  };
}
async function searchRepoFiles(repoId, query, opts) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) {
    return { matches: [], truncated: false, scannedFiles: 0 };
  }
  const repoDir = resolveSafeRepoDir(repoId);
  await fs5.access(repoDir);
  const caseSensitive = Boolean(opts?.caseSensitive);
  const needle = caseSensitive ? cleanQuery : cleanQuery.toLowerCase();
  const maxResults = Math.min(Math.max(10, opts?.maxResults ?? 120), 300);
  const matches = [];
  let truncated = false;
  let scannedFiles = 0;
  async function walk(currentDir, relDir, depth) {
    if (truncated || depth > 10 || scannedFiles >= 600) return;
    const entries = await fs5.readdir(currentDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (truncated || scannedFiles >= 600) return;
      if (entry.isSymbolicLink()) continue;
      if (entry.name === ".masirsaz-meta.json") continue;
      const full = path6.join(currentDir, entry.name);
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (ZIP_IGNORED_DIRS.has(entry.name)) continue;
        await walk(full, rel, depth + 1);
      } else if (entry.isFile()) {
        if (isSensitiveRepoFile(rel) || shouldSkipZipFile(entry.name)) continue;
        const st = await fs5.stat(full).catch(() => null);
        if (!st || st.size > 35e4) continue;
        const buf = await fs5.readFile(full).catch(() => null);
        if (!buf || buf.subarray(0, 2048).includes(0)) continue;
        scannedFiles += 1;
        const text = buf.toString("utf-8");
        const lines = text.split("\n");
        for (let i = 0; i < lines.length; i += 1) {
          const lineText = lines[i];
          const haystack = caseSensitive ? lineText : lineText.toLowerCase();
          const idx = haystack.indexOf(needle);
          if (idx !== -1) {
            matches.push({
              path: rel,
              line: i + 1,
              column: idx + 1,
              preview: lineText.trim().slice(0, 180)
            });
            if (matches.length >= maxResults) {
              truncated = true;
              return;
            }
          }
        }
      }
    }
  }
  await walk(repoDir, "", 0);
  return { matches, truncated, scannedFiles };
}
async function getRepoWorkingTreeChanges(repoId, opts) {
  const repoDir = resolveSafeRepoDir(repoId);
  const gitPresent = await hasGitDir(repoDir);
  if (!gitPresent) {
    return { modifiedFiles: [], isGitRepo: false };
  }
  const [headHashRaw, raw] = await Promise.all([
    opts?.skipHeadHash ? Promise.resolve("") : runGitText(repoDir, ["rev-parse", "--short", "HEAD"]).catch(() => ""),
    runGitText(repoDir, ["-c", "core.quotepath=false", "status", "--porcelain", "-uall"]).catch(
      () => ""
    )
  ]);
  const headHash = headHashRaw.trim() || void 0;
  const files = [];
  for (const line of raw.split("\n")) {
    if (line.length < 4) continue;
    const statusCode = line.slice(0, 2);
    let filePath = line.slice(3).trim();
    if (filePath.includes(" -> ")) {
      filePath = filePath.split(" -> ").pop()?.trim() || filePath;
    }
    const normalized = filePath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!normalized || normalized === ".masirsaz-meta.json" || normalized.endsWith("/.masirsaz-meta.json") || normalized.startsWith(".git/")) {
      continue;
    }
    let status = "modified";
    if (statusCode.includes("?") || statusCode.includes("A")) {
      status = "added";
    } else if (statusCode.includes("D")) {
      status = "deleted";
    } else if (statusCode.includes("R")) {
      status = "renamed";
    }
    files.push({ path: normalized, status });
  }
  return { modifiedFiles: files, headHash, isGitRepo: true };
}
async function getRepoFileDiff(repoId, relPath) {
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  let current = "";
  try {
    const buf = await fs5.readFile(filePath);
    if (buf.includes(0)) {
      throw new Error("\u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u0628\u0627\u06CC\u0646\u0631\u06CC \u0627\u0633\u062A \u0648 \u0642\u0627\u0628\u0644 \u0645\u0642\u0627\u06CC\u0633\u0647 \u0645\u062A\u0646\u06CC \u0646\u06CC\u0633\u062A.");
    }
    current = buf.toString("utf-8");
  } catch (err) {
    if (err?.code !== "ENOENT") throw err;
  }
  const gitPresent = await hasGitDir(repoDir);
  if (!gitPresent) {
    return {
      path: normalizedRel,
      original: current,
      current,
      isNew: false,
      hasChanges: false,
      diff: ""
    };
  }
  let original = "";
  let isNew = false;
  try {
    original = await runGitText(repoDir, ["show", `HEAD:${normalizedRel}`]);
  } catch {
    original = "";
    isNew = true;
  }
  const diff = await runGitText(repoDir, [
    "-c",
    "core.quotepath=false",
    "diff",
    "HEAD",
    "--",
    normalizedRel
  ]).catch(() => "");
  return {
    path: normalizedRel,
    original,
    current,
    isNew,
    hasChanges: original !== current,
    diff
  };
}
async function revertRepoFile(repoId, relPath) {
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  const gitPresent = await hasGitDir(repoDir);
  if (!gitPresent) {
    throw new Error("\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u0628\u0647 \u0622\u062E\u0631\u06CC\u0646 \u06A9\u0627\u0645\u06CC\u062A \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062E\u0627\u0632\u0646 \u062F\u0627\u0631\u0627\u06CC \u062A\u0627\u0631\u06CC\u062E\u0686\u0647 git \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0627\u0633\u062A.");
  }
  await runGitText(repoDir, ["checkout", "--", normalizedRel]);
  const content = await fs5.readFile(filePath, "utf-8");
  await touchRepoMetaUpdatedAt(repoDir);
  invalidateRepoContextCache(repoId);
  return { path: normalizedRel, content, reverted: true };
}
async function getRepoRecentCommitsWithFiles(repoId, limit = 3) {
  const repoDir = resolveSafeRepoDir(repoId);
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 10);
  const gitPresent = await hasGitDir(repoDir);
  if (!gitPresent) {
    try {
      const metaRaw = await fs5.readFile(path6.join(repoDir, ".masirsaz-meta.json"), "utf-8");
      const meta = JSON.parse(metaRaw);
      return (meta.commits || []).slice(0, safeLimit).map((c, idx) => ({
        hash: c.hash,
        fullHash: c.fullHash || c.hash,
        date: c.date,
        message: c.message,
        isHead: idx === 0,
        files: idx === 0 ? meta.latestCommitFiles || [] : []
      }));
    } catch {
      return [];
    }
  }
  const logRaw = await runGitText(repoDir, [
    "log",
    "-n",
    String(safeLimit),
    "--pretty=format:%H||%h||%cs||%s"
  ]).catch(() => "");
  const rows = logRaw.split("\n").map((l) => l.trim()).filter(Boolean);
  const commits = [];
  for (let i = 0; i < rows.length; i++) {
    const [fullHash = "", hash = "", date = "", ...msgParts] = rows[i].split("||");
    if (!isValidCommitHash(fullHash)) continue;
    const message = msgParts.join("||").trim();
    const rawChanged = await runGitText(repoDir, [
      "-c",
      "core.quotepath=false",
      "diff-tree",
      "--no-commit-id",
      "--name-status",
      "-r",
      "-m",
      "--first-parent",
      "--root",
      fullHash
    ]).catch(() => "");
    commits.push({
      hash,
      fullHash,
      date,
      message,
      isHead: i === 0,
      files: parseNameStatusLines(rawChanged).slice(0, 120)
    });
  }
  return commits;
}
async function getCommitFileContent(repoId, commitHash, relPath) {
  const safeHash = assertValidCommitHash(commitHash);
  const { repoDir, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  if (isSensitiveRepoFile(normalizedRel)) {
    throw new Error("\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u062D\u0633\u0627\u0633 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
  }
  const gitPresent = await hasGitDir(repoDir);
  if (!gitPresent) {
    throw new Error("\u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u06A9\u0627\u0645\u06CC\u062A \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC (\u062D\u0627\u0644\u062A \u0628\u062F\u0648\u0646 git) \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
  }
  const content = await runGitBuffer(repoDir, ["show", `${safeHash}:${normalizedRel}`], 2e4, 10 * 1024 * 1024);
  const isBinary = content.subarray(0, 4096).includes(0);
  return {
    path: normalizedRel,
    hash: safeHash,
    content,
    isBinary,
    size: content.length
  };
}
async function createCommitZipArchive(repoId, commitHash, opts) {
  const safeHash = assertValidCommitHash(commitHash);
  const repoDir = resolveSafeRepoDir(repoId);
  const shortHash = safeHash.slice(0, 7);
  const gitPresent = await hasGitDir(repoDir);
  if (gitPresent) {
    const buffer2 = await runGitBuffer(
      repoDir,
      ["archive", "--format=zip", `--prefix=repo-${shortHash}/`, safeHash],
      45e3,
      MAX_ZIP_TOTAL_BYTES
    );
    return {
      buffer: buffer2,
      filename: `${path6.basename(repoDir)}-${shortHash}.zip`
    };
  }
  let meta;
  try {
    const raw = await fs5.readFile(path6.join(repoDir, ".masirsaz-meta.json"), "utf-8");
    meta = JSON.parse(raw);
  } catch {
    meta = void 0;
  }
  if (!meta || meta.isLocalScratch || !meta.owner || !meta.repo) {
    throw new Error("\u0633\u0627\u062E\u062A \u0622\u0631\u0634\u06CC\u0648 \u06A9\u0627\u0645\u0644 \u06A9\u0627\u0645\u06CC\u062A \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062E\u0627\u0632\u0646 \u0645\u062A\u0635\u0644 \u0628\u0647 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0627\u0645\u06A9\u0627\u0646\u200C\u067E\u0630\u06CC\u0631 \u0627\u0633\u062A.");
  }
  const matched = (meta.commits || []).find(
    (c) => c.fullHash?.toLowerCase() === safeHash.toLowerCase() || c.hash?.toLowerCase() === shortHash.toLowerCase()
  );
  const resolvedRef = matched?.fullHash || safeHash;
  const { buffer } = await fetchCommitZipballViaGitHubApi(
    meta.owner,
    meta.repo,
    resolvedRef,
    opts?.githubToken
  );
  return {
    buffer,
    filename: `${path6.basename(repoDir)}-${shortHash}.zip`
  };
}
function shouldSkipZipFile(name) {
  const lower = name.toLowerCase();
  if (name === ".masirsaz-meta.json" || name === ".DS_Store") return true;
  if (lower.endsWith(".log") || lower.endsWith(".pem") || lower.endsWith(".key")) return true;
  if (lower === ".npmrc" || lower === ".pypirc" || lower.startsWith("id_rsa") || lower.startsWith("id_ed25519")) {
    return true;
  }
  if (lower.startsWith(".env") && lower !== ".env.example" && lower !== ".env.local.example") {
    return true;
  }
  return false;
}
function formatArchiveBaseName(rawDirName) {
  const localMatch = rawDirName.match(/^local_(.+)_[a-f0-9]{6,12}$/i);
  if (localMatch && localMatch[1]) {
    return localMatch[1];
  }
  return rawDirName;
}
async function createWorkingTreeZipArchive(repoId, opts) {
  const repoDir = resolveSafeRepoDir(repoId);
  await fs5.access(repoDir);
  const rawName = path6.basename(repoDir);
  const cleanName = formatArchiveBaseName(rawName);
  const flat = Boolean(opts?.flat);
  const entries = [];
  let totalBytes = 0;
  async function walk(currentDir, relDir) {
    const items = await fs5.readdir(currentDir, { withFileTypes: true });
    items.sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      if (item.isSymbolicLink()) continue;
      const fullPath = path6.join(currentDir, item.name);
      const relPath = relDir ? `${relDir}/${item.name}` : item.name;
      if (item.isDirectory()) {
        if (ZIP_IGNORED_DIRS.has(item.name)) continue;
        await walk(fullPath, relPath);
      } else if (item.isFile()) {
        if (shouldSkipZipFile(item.name)) continue;
        const st = await fs5.stat(fullPath).catch(() => null);
        if (!st || st.size > MAX_ZIP_FILE_BYTES) continue;
        if (totalBytes + st.size > MAX_ZIP_TOTAL_BYTES) continue;
        const data = await fs5.readFile(fullPath);
        totalBytes += data.length;
        entries.push({
          name: flat ? relPath : `${cleanName}/${relPath}`,
          data
        });
      }
    }
  }
  await walk(repoDir, "");
  const isLocal = /^local_/i.test(rawName);
  return {
    buffer: buildZipBuffer(entries),
    filename: isLocal ? `${cleanName}.zip` : `${cleanName}-edited.zip`
  };
}
var MAX_SNAPSHOT_FILE_BYTES = 450 * 1024;
var MAX_SNAPSHOT_TOTAL_BYTES = 15 * 1024 * 1024;
var MAX_SNAPSHOT_FILE_COUNT = 2e3;
async function exportRepoTextSnapshot(repoId) {
  const repoDir = resolveSafeRepoDir(repoId);
  await fs5.access(repoDir);
  let rawMeta = {};
  try {
    const raw = await fs5.readFile(path6.join(repoDir, ".masirsaz-meta.json"), "utf-8");
    rawMeta = JSON.parse(raw);
  } catch {
    rawMeta = {};
  }
  let commits = Array.isArray(rawMeta.commits) ? rawMeta.commits.slice(0, 10) : [];
  if (commits.length === 0 && await hasGitDir(repoDir)) {
    const recent = await getRepoRecentCommitsWithFiles(repoId, 5).catch(() => []);
    commits = recent.map((c) => ({
      hash: c.hash,
      fullHash: c.fullHash,
      date: c.date,
      message: c.message
    }));
  }
  const meta = {
    id: rawMeta.id || repoId,
    url: rawMeta.url || "",
    owner: rawMeta.owner || "",
    repo: rawMeta.repo || path6.basename(repoDir),
    mode: rawMeta.isLocalScratch ? "local_scratch" : rawMeta.mode || "github_api",
    isLocalScratch: Boolean(rawMeta.isLocalScratch),
    branch: rawMeta.branch,
    headSha: rawMeta.headSha,
    lastSyncedAt: rawMeta.lastSyncedAt,
    lastEditedAt: rawMeta.lastEditedAt,
    commits,
    latestCommitFiles: Array.isArray(rawMeta.latestCommitFiles) ? rawMeta.latestCommitFiles.slice(0, 120) : void 0
  };
  const files = [];
  let totalBytes = 0;
  let truncated = false;
  async function walk(currentDir, relDir) {
    if (truncated) return;
    const items = await fs5.readdir(currentDir, { withFileTypes: true });
    items.sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      if (truncated) return;
      if (item.isSymbolicLink()) continue;
      const fullPath = path6.join(currentDir, item.name);
      const relPath = relDir ? `${relDir}/${item.name}` : item.name;
      if (item.isDirectory()) {
        if (ZIP_IGNORED_DIRS.has(item.name)) continue;
        await walk(fullPath, relPath);
      } else if (item.isFile()) {
        if (shouldSkipZipFile(item.name) || isSensitiveRepoFile(relPath)) continue;
        const st = await fs5.stat(fullPath).catch(() => null);
        if (!st || st.size > MAX_SNAPSHOT_FILE_BYTES) continue;
        if (files.length >= MAX_SNAPSHOT_FILE_COUNT || totalBytes + st.size > MAX_SNAPSHOT_TOTAL_BYTES) {
          truncated = true;
          return;
        }
        const buf = await fs5.readFile(fullPath).catch(() => null);
        if (!buf || buf.subarray(0, 4096).includes(0)) continue;
        totalBytes += buf.length;
        files.push({
          path: relPath,
          content: buf.toString("utf-8")
        });
      }
    }
  }
  await walk(repoDir, "");
  return { meta, files, totalBytes, truncated };
}
async function restoreRepoTextSnapshot(repoId, payload) {
  const repoDir = resolveSafeRepoDir(repoId);
  const append = payload.append === true;
  const onlyIfMissing = payload.onlyIfMissing !== false;
  if (!append && onlyIfMissing) {
    try {
      const existing = await fs5.readdir(repoDir);
      if (existing.length > 0) {
        return { restored: false, alreadyExists: true, fileCount: 0, repoId };
      }
    } catch {
    }
  }
  await fs5.mkdir(repoDir, { recursive: true });
  const incomingFiles = Array.isArray(payload.files) ? payload.files : [];
  let writtenCount = 0;
  let totalBytes = 0;
  for (const item of incomingFiles) {
    if (writtenCount >= MAX_SNAPSHOT_FILE_COUNT || totalBytes >= MAX_SNAPSHOT_TOTAL_BYTES) break;
    if (!item || typeof item !== "object") continue;
    const rawPath = String(item.path || "").replace(/\\/g, "/").replace(/^\/+/, "").trim();
    const content = item.content;
    if (!rawPath || typeof content !== "string") continue;
    if (rawPath === ".masirsaz-meta.json" || rawPath.startsWith(".git/") || isSensitiveRepoFile(rawPath)) {
      continue;
    }
    let resolved;
    try {
      resolved = resolveSafeFileInRepo(repoId, rawPath);
    } catch {
      continue;
    }
    const buf = Buffer.from(content, "utf-8");
    if (buf.length > MAX_EDIT_BYTES || buf.includes(0)) continue;
    if (totalBytes + buf.length > MAX_SNAPSHOT_TOTAL_BYTES) break;
    await assertNoSymlinkInPath(repoDir, resolved.normalizedRel);
    const parentDir = path6.dirname(resolved.filePath);
    if (parentDir !== repoDir && !parentDir.startsWith(repoDir + path6.sep)) {
      continue;
    }
    await fs5.mkdir(parentDir, { recursive: true });
    await fs5.writeFile(resolved.filePath, buf);
    totalBytes += buf.length;
    writtenCount += 1;
  }
  const metaPath = path6.join(repoDir, ".masirsaz-meta.json");
  const shouldWriteMeta = !append || !await fs5.access(metaPath).then(() => true).catch(() => false);
  if (shouldWriteMeta) {
    const incomingMeta = payload.meta || {};
    const safeMeta = {
      id: repoId,
      url: String(incomingMeta.url || "").slice(0, 500),
      owner: String(incomingMeta.owner || "").slice(0, 120),
      repo: String(incomingMeta.repo || path6.basename(repoDir)).slice(0, 180),
      mode: incomingMeta.isLocalScratch ? "local_scratch" : "github_api",
      isLocalScratch: Boolean(incomingMeta.isLocalScratch),
      branch: incomingMeta.branch ? String(incomingMeta.branch).slice(0, 120) : void 0,
      headSha: incomingMeta.headSha ? String(incomingMeta.headSha).slice(0, 64) : void 0,
      lastSyncedAt: incomingMeta.lastSyncedAt || (/* @__PURE__ */ new Date()).toISOString(),
      lastEditedAt: incomingMeta.lastEditedAt,
      commits: Array.isArray(incomingMeta.commits) ? incomingMeta.commits.slice(0, 10) : [],
      latestCommitFiles: Array.isArray(incomingMeta.latestCommitFiles) ? incomingMeta.latestCommitFiles.slice(0, 120) : void 0
    };
    await fs5.writeFile(metaPath, JSON.stringify(safeMeta, null, 2), "utf-8");
  }
  invalidateRepoContextCache(repoId);
  return { restored: true, fileCount: writtenCount, repoId };
}

// src/lib/server/pwaIconService.ts
import zlib3 from "node:zlib";
var DEFAULT_THEME_COLOR = "#10b981";
var DEFAULT_BG_COLOR = "#09090b";
var CRC_TABLE2 = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();
function crc322(buf) {
  let c = 4294967295;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE2[(c ^ buf[i]) & 255] ^ c >>> 8;
  }
  return (c ^ 4294967295) >>> 0;
}
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc322(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}
function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}
function parseColorHex(raw, fallback) {
  const candidate = String(raw || "").trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(candidate);
  if (!hex) {
    return candidate === fallback ? [16, 185, 129] : parseColorHex(fallback, "#10b981");
  }
  const h = hex[1];
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16)
    ];
  }
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16)
  ];
}
function mixRgb(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k
  ];
}
function roundedRectSdf(px, py, halfW, halfH, radius) {
  const qx = Math.abs(px) - (halfW - radius);
  const qy = Math.abs(py) - (halfH - radius);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - radius;
}
function alphaBlend(dst, sr, sg, sb, sa) {
  if (sa <= 0) return dst;
  const srcA = Math.max(0, Math.min(1, sa));
  const dstA = dst[3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return [0, 0, 0, 0];
  const r = (sr * srcA + dst[0] * dstA * (1 - srcA)) / outA;
  const g = (sg * srcA + dst[1] * dstA * (1 - srcA)) / outA;
  const b = (sb * srcA + dst[2] * dstA * (1 - srcA)) / outA;
  return [clampByte(r), clampByte(g), clampByte(b), clampByte(outA * 255)];
}
function renderPwaIconPng(params) {
  const size = Math.max(16, Math.min(1024, Math.round(params.size || 192)));
  const maskable = Boolean(params.maskable);
  const themeRgb = parseColorHex(params.themeColor, DEFAULT_THEME_COLOR);
  const darkBase = mixRgb(parseColorHex(params.backgroundColor, DEFAULT_BG_COLOR), themeRgb, 0.14);
  const brightAccent = mixRgb(themeRgb, [255, 255, 255], 0.28);
  const deepAccent = mixRgb(themeRgb, [0, 0, 0], 0.26);
  const raw = Buffer.alloc(size * (1 + size * 4));
  const half = size / 2;
  const aa = Math.max(0.85, size * 8e-3);
  const outerHalf = maskable ? half + 2 : half * 0.94;
  const outerRadius = maskable ? 0 : size * 0.22;
  const emblemScale = maskable ? 0.56 : 0.68;
  const cardHalf = half * 0.44 * emblemScale * 1.15;
  const cardRadius = cardHalf * 0.34;
  const diamondHalf = half * 0.28 * emblemScale * 1.15;
  const dotRadius = Math.max(1.2, size * 0.045 * emblemScale);
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0;
    const py = y + 0.5 - half;
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5 - half;
      const idx = rowStart + 1 + x * 4;
      const outerDist = maskable ? -10 : roundedRectSdf(px, py, outerHalf, outerHalf, outerRadius);
      if (outerDist > aa) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }
      const outerCov = maskable ? 1 : Math.max(0, Math.min(1, 0.5 - outerDist / (aa * 2)));
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const diag = u * 0.55 + v * 0.45;
      const bgMix = mixRgb(mixRgb(deepAccent, themeRgb, diag), darkBase, 0.34);
      const glowDist = Math.hypot(u - 0.28, v - 0.24);
      const glow = Math.max(0, 1 - glowDist / 0.72);
      const baseRgb = mixRgb(bgMix, brightAccent, glow * glow * 0.32);
      let pixel = [
        clampByte(baseRgb[0]),
        clampByte(baseRgb[1]),
        clampByte(baseRgb[2]),
        clampByte(outerCov * 255)
      ];
      if (!maskable && outerDist > -aa * 3.2 && size >= 48) {
        const rimAlpha = Math.max(0, 1 - Math.abs(outerDist + aa * 1.4) / (aa * 1.8)) * 0.24;
        pixel = alphaBlend(pixel, 255, 255, 255, rimAlpha * outerCov);
      }
      const badgeDist = roundedRectSdf(px, py, cardHalf, cardHalf, cardRadius);
      if (badgeDist < aa) {
        const badgeCov = Math.max(0, Math.min(1, 0.5 - badgeDist / (aa * 2)));
        pixel = alphaBlend(pixel, 255, 255, 255, badgeCov * 0.16 * outerCov);
      }
      const rx = px * Math.SQRT1_2 + py * Math.SQRT1_2;
      const ry = -px * Math.SQRT1_2 + py * Math.SQRT1_2;
      const diamondDist = roundedRectSdf(rx, ry, diamondHalf, diamondHalf, diamondHalf * 0.24);
      if (diamondDist < aa) {
        const dCov = Math.max(0, Math.min(1, 0.5 - diamondDist / (aa * 2)));
        const dGrad = mixRgb([255, 255, 255], brightAccent, Math.max(0, Math.min(1, v)));
        pixel = alphaBlend(pixel, dGrad[0], dGrad[1], dGrad[2], dCov * 0.96 * outerCov);
      }
      const dotDist = Math.hypot(px, py) - dotRadius;
      if (dotDist < aa) {
        const dotCov = Math.max(0, Math.min(1, 0.5 - dotDist / (aa * 2)));
        pixel = alphaBlend(pixel, themeRgb[0], themeRgb[1], themeRgb[2], dotCov * 0.95 * outerCov);
      }
      raw[idx] = pixel[0];
      raw[idx + 1] = pixel[1];
      raw[idx + 2] = pixel[2];
      raw[idx + 3] = pixel[3];
    }
  }
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib3.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}
function encodePngAsIco(pngBuffer, size = 32) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : Math.max(1, Math.min(255, size));
  entry[1] = size >= 256 ? 0 : Math.max(1, Math.min(255, size));
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(pngBuffer.length, 8);
  entry.writeUInt32LE(22, 12);
  return Buffer.concat([header, entry, pngBuffer]);
}
function renderPwaIconSvg(params) {
  const theme = /^#[0-9a-f]{3,8}$/i.test(params.themeColor || "") ? String(params.themeColor) : DEFAULT_THEME_COLOR;
  const bg = /^#[0-9a-f]{3,8}$/i.test(params.backgroundColor || "") ? String(params.backgroundColor) : DEFAULT_BG_COLOR;
  const safeTitle = String(params.label || "App Icon").replace(/[<>&"']/g, "").slice(0, 60);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="${safeTitle}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${theme}" />
      <stop offset="100%" stop-color="${bg}" />
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bgGrad)" />
  <rect x="96" y="96" width="320" height="320" rx="76" fill="#ffffff" fill-opacity="0.16" />
  <g transform="translate(256 256) rotate(45)">
    <rect x="-88" y="-88" width="176" height="176" rx="38" fill="#ffffff" fill-opacity="0.96" />
  </g>
  <circle cx="256" cy="256" r="24" fill="${theme}" />
</svg>
`;
}
function normalizeIconPath(rawSrc, hasPublicDir) {
  const cleanRaw = String(rawSrc || "").split("?")[0].split("#")[0].trim();
  if (!cleanRaw || /^(?:https?:|data:|blob:|\/\/)/i.test(cleanRaw)) return null;
  const normalized = cleanRaw.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "").replace(/^\/+/, "").trim();
  if (!normalized || normalized.includes("..") || normalized.includes("\0")) return null;
  if (!/\.(png|ico|svg)$/i.test(normalized)) return null;
  if (cleanRaw.startsWith("/") && hasPublicDir && !normalized.startsWith("public/")) {
    return `public/${normalized}`;
  }
  return normalized;
}
function inferIconSize(rawSizes, filePath, rel) {
  const sizeMatch = /(\d{2,4})\s*x\s*(\d{2,4})/i.exec(rawSizes || "");
  if (sizeMatch) {
    const n = Number(sizeMatch[1]);
    if (Number.isFinite(n) && n >= 16 && n <= 1024) return n;
  }
  const pathMatch = /(?:^|[-_/.])(16|24|32|48|64|72|96|128|144|152|167|180|192|256|384|512)(?:x\1)?(?:[-_/.]|$)/i.exec(filePath);
  if (pathMatch) return Number(pathMatch[1]);
  if (/apple-touch-icon/i.test(rel) || /apple-touch-icon/i.test(filePath)) return 180;
  if (/favicon\.ico$/i.test(filePath)) return 32;
  if (/favicon/i.test(filePath)) return 48;
  return 192;
}
function formatForPath(filePath) {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".ico")) return "ico";
  if (lower.endsWith(".svg")) return "svg";
  return "png";
}
function isIconOrFaviconPath(filePath) {
  const lower = filePath.toLowerCase();
  return /(?:^|\/)(?:favicon|apple-touch-icon|icon-\d+|maskable-icon|pwa-\d+|android-chrome-|mstile-)/i.test(lower) || /(?:^|\/)icons\/.*\.(png|ico|svg)$/i.test(lower);
}
function detectReferencedIconSpecs(params) {
  const map = /* @__PURE__ */ new Map();
  let themeColor = DEFAULT_THEME_COLOR;
  let backgroundColor = DEFAULT_BG_COLOR;
  let hasManifest = false;
  const upsert = (spec) => {
    const key = spec.path.toLowerCase();
    const existing = map.get(key);
    if (!existing || spec.size > existing.size || spec.maskable && !existing.maskable) {
      map.set(key, spec);
    }
  };
  const addRawRef = (rawSrc, rawSizes, rawPurpose, rel = "") => {
    const diskPath = normalizeIconPath(rawSrc, params.hasPublicDir);
    if (!diskPath) return;
    const format = formatForPath(diskPath);
    const size = inferIconSize(rawSizes, diskPath, rel);
    const maskable = /maskable/i.test(rawPurpose || "") || /maskable/i.test(diskPath);
    upsert({
      path: diskPath,
      size,
      maskable,
      format,
      label: params.projectName || "App Icon"
    });
  };
  for (const file of params.files) {
    const lowerPath = file.path.toLowerCase();
    const content = file.content || "";
    if (!content.trim()) continue;
    if (/(?:^|\/)manifest\.(?:json|webmanifest)$/i.test(lowerPath)) {
      hasManifest = true;
      try {
        const parsed = JSON.parse(content);
        if (parsed.theme_color && /^#[0-9a-f]{3,8}$/i.test(parsed.theme_color)) {
          themeColor = parsed.theme_color;
        }
        if (parsed.background_color && /^#[0-9a-f]{3,8}$/i.test(parsed.background_color)) {
          backgroundColor = parsed.background_color;
        }
        const iconList = Array.isArray(parsed.icons) ? parsed.icons : [];
        for (const ic of iconList) {
          if (ic?.src) addRawRef(ic.src, ic.sizes, ic.purpose, "manifest-icon");
        }
        if (Array.isArray(parsed.shortcuts)) {
          for (const sc of parsed.shortcuts) {
            if (!Array.isArray(sc?.icons)) continue;
            for (const ic of sc.icons) {
              if (ic?.src) addRawRef(ic.src, ic.sizes, ic.purpose, "shortcut-icon");
            }
          }
        }
      } catch {
        const themeM = /"theme_color"\s*:\s*"(#[0-9a-f]{3,8})"/i.exec(content);
        if (themeM) themeColor = themeM[1];
        for (const m of content.matchAll(/"src"\s*:\s*"([^"]+\.(?:png|ico|svg))"/gi)) {
          addRawRef(m[1], void 0, void 0, "manifest-icon");
        }
      }
      continue;
    }
    if (/manifest\.(?:ts|js|mjs)$/i.test(lowerPath) || /vite\.config\.(?:ts|js|mjs)$/i.test(lowerPath)) {
      if (/manifest|VitePWA|includeAssets/i.test(content)) {
        hasManifest = true;
      }
      const themeM = /theme_color['"]?\s*[:=]\s*['"](#[0-9a-f]{3,8})['"]/i.exec(content);
      if (themeM) themeColor = themeM[1];
      const bgM = /background_color['"]?\s*[:=]\s*['"](#[0-9a-f]{3,8})['"]/i.exec(content);
      if (bgM) backgroundColor = bgM[1];
      for (const block of content.matchAll(/\{[^{}]*src\s*:\s*['"]([^'"]+\.(?:png|ico|svg))['"][^{}]*\}/gi)) {
        const chunk = block[0];
        const src = block[1];
        const sizesM = /sizes\s*:\s*['"]([^'"]+)['"]/i.exec(chunk);
        const purposeM = /purpose\s*:\s*['"]([^'"]+)['"]/i.exec(chunk);
        addRawRef(src, sizesM?.[1], purposeM?.[1], "manifest-icon");
      }
    }
    if (/\.(?:html?|tsx|jsx|ts|js|mjs)$/i.test(lowerPath)) {
      const metaThemeM = /<meta[^>]+name=["']theme-color["'][^>]+content=["'](#[0-9a-f]{3,8})["']/i.exec(content);
      if (metaThemeM && themeColor === DEFAULT_THEME_COLOR) {
        themeColor = metaThemeM[1];
      }
      if (/<link[^>]+rel=["'][^"']*manifest[^"']*["']/i.test(content)) {
        hasManifest = true;
      }
      for (const tagM of content.matchAll(/<link\b[^>]*>/gi)) {
        const tag = tagM[0];
        const relM = /\brel=["']([^"']+)["']/i.exec(tag);
        if (!relM) continue;
        const rel = relM[1].toLowerCase();
        if (!/(?:^|\s)(?:icon|shortcut icon|apple-touch-icon|apple-touch-icon-precomposed|mask-icon)(?:\s|$)/.test(rel)) {
          continue;
        }
        const hrefM = /\bhref=["']([^"']+)["']/i.exec(tag);
        if (!hrefM) continue;
        const sizesM = /\bsizes=["']([^"']+)["']/i.exec(tag);
        addRawRef(hrefM[1], sizesM?.[1], void 0, rel);
      }
      for (const m of content.matchAll(/\b(?:icon|apple|shortcut)\s*:\s*['"]([^'"]+\.(?:png|ico|svg))['"]/gi)) {
        const kind = m[0].split(":")[0].trim().toLowerCase();
        addRawRef(m[1], void 0, void 0, kind === "apple" ? "apple-touch-icon" : "icon");
      }
    }
  }
  if (hasManifest && map.size === 0) {
    const prefix = params.hasPublicDir ? "public/" : "";
    upsert({ path: `${prefix}icons/icon-192x192.png`, size: 192, maskable: false, format: "png", label: params.projectName || "App Icon" });
    upsert({ path: `${prefix}icons/icon-512x512.png`, size: 512, maskable: false, format: "png", label: params.projectName || "App Icon" });
    upsert({ path: `${prefix}icons/icon-maskable-512x512.png`, size: 512, maskable: true, format: "png", label: params.projectName || "App Icon" });
    upsert({ path: `${prefix}apple-touch-icon.png`, size: 180, maskable: false, format: "png", label: params.projectName || "App Icon" });
  }
  return {
    specs: [...map.values()],
    themeColor,
    backgroundColor,
    hasManifest
  };
}
function generateIconBuffer(spec, colors) {
  if (spec.format === "svg") {
    const svg = renderPwaIconSvg({
      themeColor: colors.themeColor,
      backgroundColor: colors.backgroundColor,
      label: spec.label
    });
    return { buffer: Buffer.from(svg, "utf-8"), mimeType: "image/svg+xml" };
  }
  const png = renderPwaIconPng({
    size: spec.size,
    themeColor: colors.themeColor,
    backgroundColor: colors.backgroundColor,
    maskable: spec.maskable
  });
  if (spec.format === "ico") {
    return { buffer: encodePngAsIco(png, spec.size), mimeType: "image/x-icon" };
  }
  return { buffer: png, mimeType: "image/png" };
}

// src/app-api/ai/code-editor/route.ts
function sanitizeEditorEdits(rawEdits) {
  if (!Array.isArray(rawEdits)) return [];
  const cleaned = [];
  for (const item of rawEdits.slice(0, 100)) {
    if (!item || typeof item !== "object") continue;
    const obj = item;
    const relPath = String(obj.path || "").replace(/\\/g, "/").replace(/^\/+/, "").trim();
    if (!relPath || relPath.includes("\0")) continue;
    const segments = relPath.split("/");
    if (segments.some((s) => s === ".." || s === ".git" || s === ".masirsaz-meta.json")) {
      continue;
    }
    if (typeof obj.content !== "string") continue;
    const summary = String(obj.summary || "\u0648\u06CC\u0631\u0627\u06CC\u0634 \u0641\u0627\u06CC\u0644").trim().slice(0, 260);
    cleaned.push({
      path: relPath,
      summary,
      content: obj.content
    });
  }
  return cleaned;
}
function sanitizeEditorImages(rawImages) {
  if (!Array.isArray(rawImages)) return [];
  const cleaned = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of rawImages.slice(0, 60)) {
    if (!item || typeof item !== "object") continue;
    const obj = item;
    let relPath = String(obj.path || "").replace(/\\/g, "/").replace(/^\/+/, "").trim();
    const prompt = String(obj.prompt || "").trim().slice(0, 4e3);
    if (!relPath || !prompt || relPath.includes("\0")) continue;
    const segments = relPath.split("/");
    if (segments.some((s) => !s || s === ".." || s === ".git" || s === ".masirsaz-meta.json")) {
      continue;
    }
    if (!/\.(png|jpe?g|webp)$/i.test(relPath)) {
      relPath = `${relPath.replace(/\.[a-z0-9]+$/i, "")}.png`;
    }
    if (seen.has(relPath)) continue;
    seen.add(relPath);
    cleaned.push({
      path: relPath,
      prompt,
      aspectRatio: normalizeAspectRatio2(obj.aspectRatio),
      alt: String(obj.alt || "").trim().slice(0, 220)
    });
  }
  return cleaned;
}
function sanitizeEditorDeletes(rawDeletes) {
  if (!Array.isArray(rawDeletes)) return [];
  const cleaned = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of rawDeletes.slice(0, 60)) {
    const rawPath = typeof item === "string" ? item : item && typeof item === "object" ? item.path : "";
    const relPath = String(rawPath || "").replace(/\\/g, "/").replace(/^(?:\.\/)+/, "").replace(/^\/+|\/+$/g, "").trim();
    if (!relPath || relPath.includes("\0")) continue;
    const segments = relPath.split("/");
    if (segments.some((s) => !s || s === "." || s === ".." || s.toLowerCase() === ".git" || s === ".masirsaz-meta.json")) {
      continue;
    }
    if (isSensitiveRepoFile(relPath)) continue;
    if (seen.has(relPath)) continue;
    seen.add(relPath);
    const reason = item && typeof item === "object" ? String(item.reason || item.summary || "").trim().slice(0, 220) : "";
    cleaned.push({ path: relPath, reason: reason || "\u062D\u0630\u0641 \u0641\u0627\u06CC\u0644 \u06CC\u0627 \u067E\u0648\u0634\u0647 \u0637\u0628\u0642 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06A9\u0627\u0631\u0628\u0631" });
  }
  return cleaned;
}
function decodeJsonStringSegment(raw) {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next === void 0) break;
    i += 1;
    if (next === "n") out += "\n";
    else if (next === "r") out += "\r";
    else if (next === "t") out += "	";
    else if (next === "b") out += "\b";
    else if (next === "f") out += "\f";
    else if (next === '"') out += '"';
    else if (next === "\\") out += "\\";
    else if (next === "/") out += "/";
    else if (next === "u" && /^[0-9a-fA-F]{4}$/.test(raw.slice(i + 1, i + 5))) {
      out += String.fromCharCode(parseInt(raw.slice(i + 1, i + 5), 16));
      i += 4;
    } else {
      out += next;
    }
  }
  return out;
}
function readTolerantJsonString(src, openQuoteIdx, escapedDelim = false) {
  if (escapedDelim) {
    if (src[openQuoteIdx] !== "\\" || src[openQuoteIdx + 1] !== '"') return null;
    let i2 = openQuoteIdx + 2;
    while (i2 < src.length) {
      if (src[i2] === "\\" && src[i2 + 1] === "\\") {
        i2 += 2;
        continue;
      }
      if (src[i2] === "\\" && src[i2 + 1] === '"') {
        return {
          value: decodeJsonStringSegment(src.slice(openQuoteIdx + 2, i2).replace(/\\"/g, '"')),
          endIdx: i2 + 1
        };
      }
      i2 += 1;
    }
    return null;
  }
  if (src[openQuoteIdx] !== '"') return null;
  let i = openQuoteIdx + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === '"') {
      return { value: decodeJsonStringSegment(src.slice(openQuoteIdx + 1, i)), endIdx: i };
    }
    i += 1;
  }
  return null;
}
function readJsonFieldValue(src, key, fromIdx, maxLookahead = 400) {
  const re = new RegExp(`(?:\\\\)?"${key}(?:\\\\)?"\\s*:\\s*(\\\\)?"`, "g");
  re.lastIndex = fromIdx;
  const m = re.exec(src);
  if (!m || m.index > fromIdx + maxLookahead) return null;
  const escapedDelim = m[1] === "\\";
  const quoteIdx = m.index + m[0].length - (escapedDelim ? 2 : 1);
  return readTolerantJsonString(src, quoteIdx, escapedDelim);
}
function salvageArrayField(src, key) {
  const re = new RegExp(`(?:\\\\)?"${key}(?:\\\\)?"\\s*:\\s*\\[`);
  const m = re.exec(src);
  if (!m) return [];
  const start = m.index + m[0].length - 1;
  const usesEscapedQuotes = /^\[\s*(?:\{\s*)?\\"/.test(src.slice(start, start + 24));
  const rawTail = usesEscapedQuotes ? src.slice(start).replace(/\\\\|\\"/g, (tok) => tok === '\\"' ? '"' : "\\") : src.slice(start);
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < rawTail.length; i += 1) {
    const ch = rawTail[i];
    if (inStr) {
      if (esc) {
        esc = false;
      } else if (ch === "\\") {
        esc = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
      if (depth === 0) {
        const slice = rawTail.slice(0, i + 1);
        try {
          const parsed = parseJsonFromAI(slice);
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      }
    }
  }
  return [];
}
function salvageEditorPayloadFromBrokenJson(rawText) {
  const src = String(rawText || "");
  if (!src.includes('"path"') || !src.includes('"content"')) return null;
  const edits = [];
  const seenPaths = /* @__PURE__ */ new Set();
  const pathRe = /(?:\\)?"path(?:\\)?"\s*:\s*(\\)?"/g;
  let match;
  while ((match = pathRe.exec(src)) !== null) {
    const escapedDelim = match[1] === "\\";
    const pathQuoteIdx = match.index + match[0].length - (escapedDelim ? 2 : 1);
    const pathField = readTolerantJsonString(src, pathQuoteIdx, escapedDelim);
    if (!pathField) continue;
    const summaryField = readJsonFieldValue(src, "summary", pathField.endIdx + 1, 500);
    const contentStart = summaryField ? summaryField.endIdx + 1 : pathField.endIdx + 1;
    const contentField = readJsonFieldValue(src, "content", contentStart, 800);
    if (!contentField) continue;
    if (seenPaths.has(pathField.value)) continue;
    seenPaths.add(pathField.value);
    edits.push({
      path: pathField.value,
      summary: summaryField?.value || "\u0648\u06CC\u0631\u0627\u06CC\u0634 \u0641\u0627\u06CC\u0644",
      content: contentField.value
    });
    pathRe.lastIndex = contentField.endIdx + 1;
  }
  const sanitizedEdits = sanitizeEditorEdits(edits);
  const sanitizedImages = sanitizeEditorImages(salvageArrayField(src, "images"));
  const sanitizedDeletes = sanitizeEditorDeletes(salvageArrayField(src, "deletes"));
  if (sanitizedEdits.length === 0 && sanitizedImages.length === 0 && sanitizedDeletes.length === 0) {
    return null;
  }
  const parts = [];
  if (sanitizedEdits.length > 0) parts.push(`${sanitizedEdits.length} \u0641\u0627\u06CC\u0644 \u0628\u0631\u0627\u06CC \u0633\u0627\u062E\u062A/\u0648\u06CC\u0631\u0627\u06CC\u0634`);
  if (sanitizedImages.length > 0) parts.push(`${sanitizedImages.length} \u062A\u0635\u0648\u06CC\u0631`);
  if (sanitizedDeletes.length > 0) parts.push(`${sanitizedDeletes.length} \u0645\u0648\u0631\u062F \u0628\u0631\u0627\u06CC \u062D\u0630\u0641`);
  return {
    reply: `\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u0634\u062F (${parts.join("\u060C ")}).`,
    edits: sanitizedEdits,
    images: sanitizedImages,
    deletes: sanitizedDeletes
  };
}
function extractEditorPayload(rawText) {
  const fallbackText = String(rawText || "").trim();
  let parsed = null;
  try {
    parsed = parseJsonFromAI(fallbackText);
  } catch {
    const salvaged2 = salvageEditorPayloadFromBrokenJson(fallbackText);
    if (salvaged2) return salvaged2;
    return { reply: fallbackText, edits: [], images: [], deletes: [] };
  }
  if (!parsed || typeof parsed !== "object") {
    const salvaged2 = salvageEditorPayloadFromBrokenJson(fallbackText);
    if (salvaged2) return salvaged2;
    return { reply: fallbackText, edits: [], images: [], deletes: [] };
  }
  let reply = typeof parsed.reply === "string" ? parsed.reply : "";
  let edits = sanitizeEditorEdits(parsed.edits);
  let images = sanitizeEditorImages(parsed.images);
  let deletes = sanitizeEditorDeletes(parsed.deletes);
  for (let depth = 0; depth < 3; depth += 1) {
    const candidate = reply.trim();
    if (!candidate) break;
    const looksWrapped = candidate.startsWith("{") && (candidate.includes('"reply"') || candidate.includes('"edits"') || candidate.includes('"deletes"')) || candidate.startsWith("```") && (candidate.includes('"reply"') || candidate.includes('"edits"') || candidate.includes('"deletes"'));
    if (!looksWrapped) break;
    try {
      const inner = parseJsonFromAI(candidate);
      if (!inner || typeof inner !== "object") break;
      const hasReply = typeof inner.reply === "string";
      const hasEdits = Array.isArray(inner.edits);
      const hasImages = Array.isArray(inner.images);
      const hasDeletes = Array.isArray(inner.deletes);
      if (!hasReply && !hasEdits && !hasImages && !hasDeletes) break;
      if (hasReply) {
        reply = inner.reply;
      }
      if (hasEdits) {
        const innerEdits = sanitizeEditorEdits(inner.edits);
        if (innerEdits.length > 0 && edits.length === 0) {
          edits = innerEdits;
        }
      }
      if (hasImages) {
        const innerImages = sanitizeEditorImages(inner.images);
        if (innerImages.length > 0 && images.length === 0) {
          images = innerImages;
        }
      }
      if (hasDeletes) {
        const innerDeletes = sanitizeEditorDeletes(inner.deletes);
        if (innerDeletes.length > 0 && deletes.length === 0) {
          deletes = innerDeletes;
        }
      }
    } catch {
      break;
    }
  }
  if (edits.length === 0 && reply.includes('"path"') && reply.includes('"content"')) {
    const salvagedFromReply = salvageEditorPayloadFromBrokenJson(reply);
    if (salvagedFromReply && salvagedFromReply.edits.length > 0) {
      return {
        reply: salvagedFromReply.reply,
        edits: salvagedFromReply.edits,
        images: images.length > 0 ? images : salvagedFromReply.images,
        deletes: deletes.length > 0 ? deletes : salvagedFromReply.deletes
      };
    }
  }
  if (typeof parsed.reply === "string" || Array.isArray(parsed.edits) || Array.isArray(parsed.images) || Array.isArray(parsed.deletes)) {
    return {
      reply: reply.trim() || "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0622\u0645\u0627\u062F\u0647 \u0634\u062F.",
      edits,
      images,
      deletes
    };
  }
  const salvaged = salvageEditorPayloadFromBrokenJson(fallbackText);
  if (salvaged) return salvaged;
  return { reply: fallbackText, edits: [], images: [], deletes: [] };
}
function formatDraftEditsForReview(edits) {
  return edits.map(
    (e, idx) => `--- \u0641\u0627\u06CC\u0644 ${idx + 1}: ${e.path} (${e.summary}) ---
${e.content.slice(0, 8e4)}`
  ).join("\n\n");
}
function pickStrongestEditorDraft(drafts) {
  const withChanges = drafts.filter(
    (d) => d.edits.length > 0 || (d.deletes?.length || 0) > 0
  );
  if (withChanges.length > 0) {
    return withChanges[0];
  }
  return drafts[0];
}
async function ensureReferencedImagesQueued(params) {
  const result = [...params.existingImages];
  const queued = new Set(result.map((img) => img.path.replace(/^\/+/, "").toLowerCase()));
  const queueAlt = (relPath, rawAlt, contextTitle) => {
    const clean = relPath.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "").replace(/^\/+/, "").trim();
    if (!clean || clean.includes("..") || clean.includes("\0") || clean.includes("?")) return;
    if (!/\.(png|jpe?g|webp)$/i.test(clean)) return;
    if (isIconOrFaviconPath(clean)) return;
    const key = clean.toLowerCase();
    if (queued.has(key)) return;
    queued.add(key);
    const stem = (clean.split("/").pop() || "visual").replace(/\.(png|jpe?g|webp)$/i, "").replace(/[-_]+/g, " ").trim();
    const isHero = /hero|banner|cover|header|bg|background/i.test(clean);
    const isPortrait = /portrait|avatar|team|author|profile|story/i.test(clean);
    const aspectRatio = isHero ? "16:9" : isPortrait ? "3:4" : "4:3";
    const subjectParts = [rawAlt, stem, contextTitle].filter(Boolean).join(", ");
    result.push({
      path: clean,
      prompt: `High-craft editorial photography or refined studio illustration for a modern website: ${subjectParts}. Crisp lighting, cohesive color palette, clean composition, no text, no watermarks, no UI overlays. Context: ${params.userRequest.slice(0, 220)}`,
      aspectRatio,
      alt: rawAlt || stem
    });
  };
  const hasPublicDir = params.edits.some((e) => e.path.startsWith("public/"));
  const candidatesToCheck = [];
  for (const edit of params.edits) {
    if (!/\.(html?|css|scss|tsx|jsx|ts|js|mjs)$/i.test(edit.path)) continue;
    const titleMatch = edit.content.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
    const pageTitle = titleMatch ? titleMatch[1].trim() : "";
    const imgTagRe = /<img\b[^>]*>/gi;
    for (const m of edit.content.matchAll(imgTagRe)) {
      const tag = m[0];
      const srcM = tag.match(/\bsrc=["']([^"']+)["']/i);
      if (!srcM) continue;
      const rawSrc = srcM[1].trim();
      if (/^(?:https?:|data:|blob:|\/\/)/i.test(rawSrc)) continue;
      const altM = tag.match(/\balt=["']([^"']*)["']/i);
      const normalized = rawSrc.replace(/^(?:\.\/)+/, "").replace(/^\/+/, "");
      if (!/\.(png|jpe?g|webp)$/i.test(normalized)) continue;
      if (isIconOrFaviconPath(normalized)) continue;
      const diskPath = rawSrc.startsWith("/") && hasPublicDir && !normalized.startsWith("public/") ? `public/${normalized}` : normalized;
      candidatesToCheck.push({ path: diskPath, alt: altM ? altM[1].trim() : "", title: pageTitle });
    }
    const cssUrlRe = /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi;
    for (const m of edit.content.matchAll(cssUrlRe)) {
      const rawSrc = m[1].trim();
      if (/^(?:https?:|data:|blob:|\/\/|#)/i.test(rawSrc)) continue;
      const normalized = rawSrc.replace(/^(?:\.\/)+/, "").replace(/^\/+/, "");
      if (!/\.(png|jpe?g|webp)$/i.test(normalized)) continue;
      if (isIconOrFaviconPath(normalized)) continue;
      const diskPath = rawSrc.startsWith("/") && hasPublicDir && !normalized.startsWith("public/") ? `public/${normalized}` : normalized;
      candidatesToCheck.push({ path: diskPath, alt: "", title: pageTitle });
    }
  }
  for (const cand of candidatesToCheck) {
    if (queued.has(cand.path.toLowerCase())) continue;
    let exists2 = false;
    try {
      const safe = resolveSafeFileInRepo(params.repoId, cand.path);
      const st = await fs6.stat(safe.filePath);
      exists2 = st.isFile() && st.size > 0;
    } catch {
      exists2 = false;
    }
    if (!exists2) {
      queueAlt(cand.path, cand.alt, cand.title);
    }
  }
  return result;
}
var PWA_SCAN_DISK_CANDIDATES = [
  "manifest.json",
  "public/manifest.json",
  "manifest.webmanifest",
  "public/manifest.webmanifest",
  "app/manifest.ts",
  "src/app/manifest.ts",
  "index.html",
  "public/index.html",
  "app/layout.tsx",
  "src/app/layout.tsx",
  "vite.config.ts",
  "vite.config.js"
];
async function ensurePwaIconsAndFavicons(params) {
  const editedPaths = new Set(params.edits.map((e) => e.path.replace(/^\/+/, "").toLowerCase()));
  const filesToScan = params.edits.map((e) => ({
    path: e.path,
    content: e.content
  }));
  for (const rel of PWA_SCAN_DISK_CANDIDATES) {
    if (editedPaths.has(rel.toLowerCase())) continue;
    try {
      const safe = resolveSafeFileInRepo(params.repoId, rel);
      const st = await fs6.stat(safe.filePath);
      if (!st.isFile() || st.size === 0 || st.size > 25e4) continue;
      const content = await fs6.readFile(safe.filePath, "utf-8");
      filesToScan.push({ path: rel, content });
    } catch {
    }
  }
  let hasPublicDir = params.edits.some((e) => e.path.replace(/^\/+/, "").startsWith("public/"));
  if (!hasPublicDir) {
    try {
      const safePublic = resolveSafeFileInRepo(params.repoId, "public");
      const st = await fs6.stat(safePublic.filePath);
      hasPublicDir = st.isDirectory();
    } catch {
      hasPublicDir = false;
    }
  }
  const plan = detectReferencedIconSpecs({
    files: filesToScan,
    hasPublicDir,
    projectName: params.projectName
  });
  if (plan.specs.length === 0) return [];
  const created = [];
  for (const spec of plan.specs) {
    const key = spec.path.replace(/^\/+/, "").toLowerCase();
    if (params.alreadyGeneratedPaths.has(key)) continue;
    let exists2 = false;
    try {
      const safe = resolveSafeFileInRepo(params.repoId, spec.path);
      const st = await fs6.stat(safe.filePath);
      exists2 = st.isFile() && st.size > 0;
    } catch {
      exists2 = false;
    }
    if (exists2) continue;
    try {
      const generated = generateIconBuffer(spec, {
        themeColor: plan.themeColor,
        backgroundColor: plan.backgroundColor
      });
      const saved = await saveRepoBinaryFile(params.repoId, spec.path, generated.buffer);
      params.alreadyGeneratedPaths.add(saved.path.replace(/^\/+/, "").toLowerCase());
      created.push({
        path: saved.path,
        prompt: `Auto-generated exact-size ${spec.format.toUpperCase()} icon (${spec.size}\xD7${spec.size}${spec.maskable ? ", maskable safe zone" : ""}) matching theme ${plan.themeColor}`,
        aspectRatio: "1:1",
        alt: `${spec.label} (${spec.size}\xD7${spec.size})`,
        mimeType: generated.mimeType,
        size: saved.size,
        rawUrl: `/api/repos/${encodeURIComponent(params.repoId)}/raw?path=${encodeURIComponent(saved.path)}&t=${Date.now()}`
      });
    } catch {
    }
  }
  return created;
}
function buildSelfReviewPrompt(params) {
  const imagesBlock = params.draft.images && params.draft.images.length > 0 ? `
\u062A\u0635\u0627\u0648\u06CC\u0631 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u06CC \u0628\u0631\u0627\u06CC \u062A\u0648\u0644\u06CC\u062F (${params.draft.images.length}):
${JSON.stringify(params.draft.images, null, 2)}
` : "\n\u0647\u06CC\u0686 \u062A\u0635\u0648\u06CC\u0631\u06CC \u062F\u0631 `images` \u062A\u0639\u0631\u06CC\u0641 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A! \u0627\u06AF\u0631 \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0634\u0627\u0645\u0644 \u0633\u0627\u062E\u062A \u06CC\u0627 \u0628\u0627\u0632\u0637\u0631\u0627\u062D\u06CC \u0648\u0628\u0633\u0627\u06CC\u062A/\u0644\u0646\u062F\u06CC\u0646\u06AF/\u0641\u0631\u0648\u0634\u06AF\u0627\u0647/\u0646\u0645\u0648\u0646\u0647\u200C\u06A9\u0627\u0631/\u0635\u0641\u062D\u0647 \u0628\u0635\u0631\u06CC \u0627\u0633\u062A\u060C \u062D\u062A\u0645\u0627\u064B \u062A\u0635\u0627\u0648\u06CC\u0631 \u0645\u0648\u0631\u062F\u0646\u06CC\u0627\u0632 \u0631\u0627 \u062F\u0631 \u0622\u0631\u0627\u06CC\u0647 `images` \u0627\u0636\u0627\u0641\u0647 \u06A9\u0646 \u0648 \u062F\u0631 \u06A9\u062F \u0628\u0647 \u0622\u0646\u200C\u0647\u0627 \u0627\u0631\u062C\u0627\u0639 \u0628\u062F\u0647.\n";
  const skillsLine = params.activeSkillNames && params.activeSkillNames.length > 0 ? `\u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u0645\u062A\u0635\u0644\u200C\u0634\u062F\u0647 (${params.activeSkillNames.join("\u060C ")}) \u0631\u0627 \u062A\u06A9\u200C\u0628\u0647\u200C\u062A\u06A9 \u0645\u0645\u06CC\u0632\u06CC \u06A9\u0646 \u0648 \u0645\u0637\u0645\u0626\u0646 \u0634\u0648 \u0647\u0645\u0647 \u0642\u0648\u0627\u0646\u06CC\u0646 \u0637\u0631\u0627\u062D\u06CC\u060C \u0631\u0646\u06AF\u060C \u062A\u0627\u06CC\u067E\u0648\u06AF\u0631\u0627\u0641\u06CC\u060C \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A \u0648 \u06A9\u062F\u0646\u0648\u06CC\u0633\u06CC \u0622\u0646\u200C\u0647\u0627 \u0648\u0627\u0642\u0639\u0627\u064B \u0627\u062C\u0631\u0627 \u0634\u062F\u0647\u200C\u0627\u0646\u062F.` : "\u0627\u06AF\u0631 \u0627\u0633\u06A9\u06CC\u0644 \u0641\u0639\u0627\u0644\u06CC \u0645\u062A\u0635\u0644 \u0627\u0633\u062A\u060C \u062A\u0645\u0627\u0645 \u0642\u0648\u0627\u0646\u06CC\u0646 \u0622\u0646 \u0627\u0633\u06A9\u06CC\u0644 \u0631\u0627 \u062F\u0642\u06CC\u0642\u0627\u064B \u0627\u0639\u0645\u0627\u0644 \u06A9\u0646.";
  return [
    "\u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633 \u0632\u06CC\u0631 \u0631\u0627 \u06A9\u0647 \u0647\u0645\u06CC\u0646 \u0627\u0644\u0627\u0646 \u0628\u0631\u0627\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06A9\u0627\u0631\u0628\u0631 \u062A\u0648\u0644\u06CC\u062F \u06A9\u0631\u062F\u0647\u200C\u0627\u06CC \u0628\u0647\u200C\u0639\u0646\u0648\u0627\u0646 \u06CC\u06A9 **\u0645\u0639\u0645\u0627\u0631 \u0627\u0631\u0634\u062F \u0648 \u0628\u0627\u0632\u0628\u06CC\u0646 \u0633\u062E\u062A\u200C\u06AF\u06CC\u0631 \u06A9\u062F \u0648 \u0637\u0631\u0627\u062D UI (Senior Code Reviewer & Design Lead)** \u0628\u0627\u0632\u0628\u06CC\u0646\u06CC \u0648 \u062F\u0631 \u0635\u0648\u0631\u062A \u0648\u062C\u0648\u062F \u0647\u0631\u06AF\u0648\u0646\u0647 \u0627\u06CC\u0631\u0627\u062F\u060C \u0646\u0627\u0642\u0635 \u0628\u0648\u062F\u0646\u060C \u0635\u0641\u062D\u0647 \u0633\u0627\u062F\u0647/\u062E\u0627\u0645 \u06CC\u0627 \u06A9\u06CC\u0641\u06CC\u062A \u067E\u0627\u06CC\u06CC\u0646\u200C\u062A\u0631 \u0627\u0635\u0644\u0627\u062D \u0648 \u0646\u0647\u0627\u06CC\u06CC \u06A9\u0646.",
    "",
    `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06A9\u0627\u0631\u0628\u0631:
${params.userRequest}`,
    "",
    `\u062A\u0648\u0636\u06CC\u062D \u0627\u0648\u0644\u06CC\u0647:
${params.draft.reply}`,
    "",
    `\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC \u0641\u0639\u0644\u06CC:
${formatDraftEditsForReview(params.draft.edits)}`,
    imagesBlock,
    "\u0686\u06A9\u200C\u0644\u06CC\u0633\u062A \u0627\u062C\u0628\u0627\u0631\u06CC \u0628\u0627\u0632\u0628\u06CC\u0646\u06CC \u0648 \u0627\u0631\u062A\u0642\u0627 (Clean, Visually Crafted & Production-Ready):",
    "1. import\u0647\u0627\u06CC \u06AF\u0645\u200C\u0634\u062F\u0647\u060C import\u0647\u0627\u06CC \u0627\u0636\u0627\u0641\u06CC/\u0627\u0633\u062A\u0641\u0627\u062F\u0647\u200C\u0646\u0634\u062F\u0647\u060C \u0645\u062A\u063A\u06CC\u0631/\u062A\u0627\u0628\u0639 \u062A\u0639\u0631\u06CC\u0641\u200C\u0646\u0634\u062F\u0647 \u0648 \u062E\u0637\u0627\u06CC TypeScript \u06CC\u0627 \u0646\u062D\u0648\u06CC \u0628\u0627\u0642\u06CC \u0646\u0645\u0627\u0646\u062F\u0647 \u0628\u0627\u0634\u062F.",
    "2. \u0627\u06AF\u0631 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0633\u0627\u062E\u062A \u0648\u0628\u0633\u0627\u06CC\u062A \u06CC\u0627 \u0635\u0641\u062D\u0647 UI \u0627\u0633\u062A: \u0645\u0637\u0645\u0626\u0646 \u0634\u0648 \u0635\u0641\u062D\u0647 \u06A9\u0627\u0645\u0644\u060C \u0686\u0634\u0645\u200C\u0646\u0648\u0627\u0632\u060C \u0648\u0627\u06A9\u0646\u0634\u200C\u06AF\u0631\u0627\u060C \u0628\u0627 \u0627\u0633\u062A\u0627\u06CC\u0644 \u06A9\u0627\u0645\u0644 (\u0647\u0631\u06AF\u0632 HTML \u062E\u0627\u0645 \u0628\u062F\u0648\u0646 CSS)\u060C \u0641\u0648\u0646\u062A \u0645\u0646\u0627\u0633\u0628 (Vazirmatn \u0628\u0631\u0627\u06CC \u0641\u0627\u0631\u0633\u06CC/RTL)\u060C \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0646\u0633\u0628\u06CC \u0635\u062D\u06CC\u062D (`styles.css`\u060C `app.js`\u060C `images/...` \u0628\u062F\u0648\u0646 \u0627\u0633\u0644\u0634 \u0627\u0648\u0644 \u062F\u0631 \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627\u06CC \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9) \u0648 \u0628\u062F\u0648\u0646 \u0644\u06CC\u0646\u06A9 \u062A\u0635\u0648\u06CC\u0631 \u062C\u0639\u0644\u06CC \u062E\u0627\u0631\u062C\u06CC (`unsplash`\u060C `placeholder.com`\u060C `picsum`\u060C `placehold.co`) \u0628\u0627\u0634\u062F.",
    `3. ${skillsLine}`,
    "4. \u0647\u0631\u06AF\u0648\u0646\u0647 \u0645\u0646\u0637\u0642 \u062A\u06A9\u0631\u0627\u0631\u06CC (Copy-Paste)\u060C \u062D\u0627\u0644\u062A\u200C\u0647\u0627\u06CC \u0645\u0631\u0632\u06CC (\u062E\u0627\u0644\u06CC\u060C \u062E\u0637\u0627\u060C \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC)\u060C \u0627\u0645\u0646\u06CC\u062A (\u0628\u062F\u0648\u0646 XSS/\u062A\u0632\u0631\u06CC\u0642/\u0633\u06A9\u0631\u062A \u0647\u0627\u0631\u062F\u06A9\u062F/\u0645\u0633\u06CC\u0631 \u0646\u0627\u0627\u0645\u0646) \u0648 \u06A9\u062F \u0646\u0627\u0642\u0635 (`...` \u06CC\u0627 TODO) \u0631\u0627 \u0628\u0631\u0637\u0631\u0641 \u06A9\u0646.",
    '5. \u062F\u0642\u06CC\u0642\u0627\u064B \u0647\u0645\u0627\u0646 \u0641\u0631\u0645\u062A JSON \u0645\u0639\u062A\u0628\u0631 `{ "reply": "...", "edits": [...], "images": [...], "deletes": [...] }` \u0631\u0627 \u0628\u0631\u06AF\u0631\u062F\u0627\u0646 \u0648 \u0622\u0631\u0627\u06CC\u0647 `images` \u0648 `deletes` \u0631\u0627 \u06A9\u0627\u0645\u0644 \u062D\u0641\u0638 \u06A9\u0646 \u062A\u0627 \u0647\u0631 \u062A\u0635\u0648\u06CC\u0631 \u0627\u0631\u062C\u0627\u0639\u200C\u0634\u062F\u0647 \u0633\u0627\u062E\u062A\u0647 \u0634\u0648\u062F \u0648 \u0647\u0631 \u0641\u0627\u06CC\u0644/\u067E\u0648\u0634\u0647 \u062D\u0630\u0641\u200C\u0634\u062F\u0647 \u0648\u0627\u0642\u0639\u0627\u064B \u062D\u0630\u0641 \u06AF\u0631\u062F\u062F.'
  ].join("\n");
}
function buildCouncilMergePrompt(params) {
  return [
    `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06A9\u0627\u0631\u0628\u0631 \u062A\u0648\u0633\u0637 ${params.drafts.length} \u0645\u062F\u0644/\u06A9\u0644\u06CC\u062F \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0645\u062E\u062A\u0644\u0641 \u0628\u0647 \u0635\u0648\u0631\u062A \u0645\u0633\u062A\u0642\u0644 \u062D\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A.`,
    "\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648 \u0628\u0647\u200C\u0639\u0646\u0648\u0627\u0646 **\u0645\u0639\u0645\u0627\u0631 \u0627\u0631\u0634\u062F \u0627\u062F\u063A\u0627\u0645\u200C\u06A9\u0646\u0646\u062F\u0647 (Lead Engineer & Code Merger)** \u0628\u0631\u0631\u0633\u06CC \u0647\u0645\u0647 \u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633\u200C\u0647\u0627\u060C \u0631\u0641\u0639 \u0628\u0627\u06AF\u200C\u0647\u0627 \u06CC\u0627 \u06A9\u0627\u0633\u062A\u06CC\u200C\u0647\u0627\u06CC \u0647\u0631\u06A9\u062F\u0627\u0645 \u0648 \u062A\u0631\u06A9\u06CC\u0628 \u0628\u0647\u062A\u0631\u06CC\u0646 \u0642\u0633\u0645\u062A\u200C\u0647\u0627 \u062F\u0631 **\u06CC\u06A9 \u0631\u0627\u0647\u200C\u062D\u0644 \u0648\u0627\u062D\u062F\u060C \u062A\u0645\u06CC\u0632\u062A\u0631\u060C \u0627\u0645\u0646\u200C\u062A\u0631 \u0648 \u06A9\u0627\u0645\u0644\u200C\u062A\u0631** \u0627\u0633\u062A.",
    "",
    `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06A9\u0627\u0631\u0628\u0631:
${params.userRequest}`,
    "",
    ...params.drafts.map(
      (d, idx) => [
        `================ \u067E\u06CC\u0634\u0646\u0647\u0627\u062F ${idx + 1}: ${d.label} ================`,
        `\u062A\u062D\u0644\u06CC\u0644 \u0648 \u062A\u0648\u0636\u06CC\u062D:
${d.reply}`,
        d.edits.length > 0 ? `\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC (${d.edits.length}):
${formatDraftEditsForReview(d.edits)}` : "\u0641\u0627\u06CC\u0644\u06CC \u062F\u0631 edits \u0628\u0631\u0646\u06AF\u0631\u062F\u0627\u0646\u062F\u0647 \u0627\u0633\u062A."
      ].join("\n\n")
    ),
    "",
    "\u0642\u0648\u0627\u0646\u06CC\u0646 \u0627\u062F\u063A\u0627\u0645:",
    "1. \u0627\u06AF\u0631 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u0647\u0627 \u0641\u0627\u06CC\u0644 \u0645\u0634\u0627\u0628\u0647\u06CC \u0631\u0627 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u06A9\u0631\u062F\u0647\u200C\u0627\u0646\u062F\u060C \u0628\u0647\u062A\u0631\u06CC\u0646\u060C \u06A9\u0648\u062A\u0627\u0647\u200C\u062A\u0631\u06CC\u0646 \u0648 \u062A\u0645\u06CC\u0632\u062A\u0631\u06CC\u0646 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646 \u0648 \u0647\u0631\u06AF\u0648\u0646\u0647 \u0645\u0646\u0637\u0642 \u062A\u06A9\u0631\u0627\u0631\u06CC \u06CC\u0627 dead code \u0631\u0627 \u062D\u0630\u0641 \u06A9\u0646.",
    "2. \u0627\u06AF\u0631 \u06CC\u06A9 \u0645\u062F\u0644 \u0628\u0627\u06AF\u060C \u062D\u0627\u0644\u062A \u0645\u0631\u0632\u06CC\u060C \u062A\u0627\u06CC\u067E \u062F\u0642\u06CC\u0642\u200C\u062A\u0631 \u06CC\u0627 import \u062C\u0627\u0627\u0641\u062A\u0627\u062F\u0647\u200C\u0627\u06CC \u0631\u0627 \u062F\u06CC\u062F\u0647 \u0648 \u062F\u06CC\u06AF\u0631\u06CC \u0646\u062F\u06CC\u062F\u0647\u060C \u062D\u062A\u0645\u0627\u064B \u0622\u0646 \u0631\u0627 \u062F\u0631 \u0646\u0633\u062E\u0647 \u0646\u0647\u0627\u06CC\u06CC \u0644\u062D\u0627\u0638 \u06A9\u0646.",
    "3. \u0627\u06AF\u0631 \u0628\u0631\u062E\u06CC \u0645\u062F\u0644\u200C\u0647\u0627 \u0641\u0627\u06CC\u0644\u06CC \u0633\u0627\u062E\u062A\u0647\u200C\u0627\u0646\u062F \u06A9\u0647 \u0645\u0627\u0698\u0648\u0644\u0627\u0631 \u0628\u0648\u062F\u0646 \u0631\u0627 \u0648\u0627\u0642\u0639\u06CC\u200C\u062A\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F \u0648 \u062F\u0631\u0633\u062A \u0637\u0631\u0627\u062D\u06CC \u0634\u062F\u0647\u060C \u062D\u0641\u0638\u0634 \u06A9\u0646\u061B \u0627\u06AF\u0631 \u0627\u0636\u0627\u0641\u06CC \u06CC\u0627 \u067E\u0631\u062E\u0637\u0627\u0633\u062A\u060C \u062D\u0630\u0641\u0634 \u06A9\u0646.",
    '4. \u062E\u0631\u0648\u062C\u06CC \u0631\u0627 \u0628\u0627 \u06A9\u062F\u0646\u0648\u06CC\u0633\u06CC \u06A9\u0627\u0645\u0644\u0627\u064B \u0637\u0628\u06CC\u0639\u06CC \u0627\u0646\u0633\u0627\u0646\u06CC\u060C \u0628\u062F\u0648\u0646 \u06A9\u0627\u0645\u0646\u062A \u0645\u0635\u0646\u0648\u0639\u06CC\u060C \u0628\u062F\u0648\u0646 `...`\u060C \u0628\u0627 \u0631\u0639\u0627\u06CC\u062A \u06A9\u0627\u0645\u0644 RTL \u0648 \u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u067E\u0631\u0648\u0698\u0647\u060C \u0648 \u062F\u0642\u06CC\u0642\u0627\u064B \u062F\u0631 \u0642\u0627\u0644\u0628 JSON \u0645\u0639\u062A\u0628\u0631 `{ "reply": "...", "edits": [...], "images": [...], "deletes": [...] }` \u0628\u0631\u06AF\u0631\u062F\u0627\u0646 (\u062F\u0631 reply \u06A9\u0648\u062A\u0627\u0647 \u0627\u0634\u0627\u0631\u0647 \u06A9\u0646 \u0686\u0647 \u0646\u06A9\u0627\u062A\u06CC \u0627\u0632 \u0628\u0631\u0631\u0633\u06CC \u0686\u0646\u062F \u0645\u062F\u0644 \u062A\u0631\u06A9\u06CC\u0628 \u0648 \u0628\u0647\u0628\u0648\u062F \u062F\u0627\u062F\u0647 \u0634\u062F).'
  ].join("\n");
}
async function POST7(req) {
  const body = await req.json().catch(() => ({}));
  const reqHeaders = headersToRecord(req.headers);
  const useKeepAlive = wantsKeepAliveStream(req.headers);
  let config;
  let projectName;
  let mainGoal;
  let repoId;
  let activeFilePath;
  let activeFileContent;
  let activeFolderPath;
  let activeFolderFiles;
  let includeActiveFile;
  let speedMode;
  let deepReview;
  let roadmapPrompt;
  let ideaItems;
  let roadmap;
  let review;
  let skillsContext;
  let history;
  let lastUserMessage;
  let repoCtx;
  try {
    config = extractAIConfigFromRequest(reqHeaders, body?.aiConfig);
    projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    mainGoal = String(body?.mainGoal || "").slice(0, 2e3);
    const rawRepoId = typeof body?.repoId === "string" ? body.repoId.trim() : "";
    activeFilePath = String(body?.activeFilePath || "").trim().slice(0, 300);
    activeFileContent = typeof body?.activeFileContent === "string" ? body.activeFileContent.slice(0, 5e5) : "";
    activeFolderPath = String(body?.activeFolderPath || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").trim().slice(0, 300);
    activeFolderFiles = Array.isArray(body?.activeFolderFiles) ? body.activeFolderFiles.filter((f) => typeof f === "string" && Boolean(f.trim())).map((f) => f.trim()).slice(0, 250) : [];
    includeActiveFile = body?.includeActiveFile !== false;
    const rawSpeedMode = String(body?.speedMode || "").trim();
    speedMode = rawSpeedMode === "fast" || rawSpeedMode === "deep" || rawSpeedMode === "council" ? rawSpeedMode : void 0;
    deepReview = speedMode === "fast" ? false : speedMode === "deep" || speedMode === "council" ? true : body?.deepReview !== false;
    roadmapPrompt = String(body?.roadmapPrompt || "").trim().slice(0, 2e4);
    ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 200) : [];
    roadmap = body?.roadmap || null;
    review = body?.review || null;
    const editorSkills = Array.isArray(body?.editorSkills) ? body.editorSkills.slice(0, 60) : [];
    skillsContext = formatEditorSkillsContext(editorSkills);
    history = Array.isArray(body?.history) ? body.history.slice(-40) : [];
    if (!rawRepoId) {
      return NextResponse.json(
        {
          error: "\u0647\u0646\u0648\u0632 \u0641\u0636\u0627\u06CC \u06A9\u0627\u0631\u06CC \u0641\u0639\u0627\u0644\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0627\u06CC\u062C\u0627\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0627\u0632 \u062F\u06A9\u0645\u0647 \u0633\u0627\u062E\u062A \u0641\u0636\u0627\u06CC \u06A9\u0627\u0631\u06CC \u0645\u062D\u0644\u06CC (\u0634\u0631\u0648\u0639 \u0627\u0632 \u0635\u0641\u0631) \u06CC\u0627 \u0627\u062A\u0635\u0627\u0644 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 400 }
      );
    }
    repoId = rawRepoId;
    lastUserMessage = [...history].reverse().find((m) => m?.role === "user")?.content || "";
    const queryText = [lastUserMessage, activeFilePath, activeFolderPath, roadmapPrompt].filter(Boolean).join(" ");
    const targetFiles = [];
    if (includeActiveFile && activeFilePath) {
      targetFiles.push(activeFilePath);
    }
    if (activeFolderPath && activeFolderFiles.length > 0) {
      for (const f of activeFolderFiles.slice(0, 25)) {
        if (!targetFiles.includes(f)) targetFiles.push(f);
      }
    }
    if (Array.isArray(body?.openFiles)) {
      for (const f of body.openFiles.slice(0, 30)) {
        if (typeof f === "string" && f.trim() && !targetFiles.includes(f.trim())) {
          targetFiles.push(f.trim());
        }
      }
    }
    repoCtx = await buildRepoContext(repoId, {
      queryText,
      targetFiles,
      deep: true,
      provider: config.provider,
      autoSync: false
    });
    if (repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F (\u0627\u062D\u062A\u0645\u0627\u0644\u0627\u064B \u067E\u0633 \u0627\u0632 \u0631\u06CC\u200C\u0627\u0633\u062A\u0627\u0631\u062A \u067E\u0627\u06A9 \u0634\u062F\u0647\u200C\u0627\u0646\u062F). \u0627\u0632 \u062F\u06A9\u0645\u0647 Pull \u06CC\u0627 \u0628\u062E\u0634 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
  } catch (err) {
    return jsonError(400, err);
  }
  const executeCodeEditor = async () => {
    const identityLabel = repoCtx.repoIdentity?.owner && repoCtx.repoIdentity?.repo ? `${repoCtx.repoIdentity.owner}/${repoCtx.repoIdentity.repo}` : repoId || projectName;
    const openIssues = Array.isArray(review?.issues) ? review.issues.filter((i) => i?.status !== "resolved").slice(0, 18).map(
      (i) => `- [${i.severity || "medium"}] ${i.title || ""} (${(i.targetFiles || []).join(", ")})`
    ).join("\n") : "";
    const contextSections = [
      skillsContext.text ? `===== \u0627\u0648\u0644\u0648\u06CC\u062A \u0627\u0648\u0644: \u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627 \u0648 \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u0645\u062A\u0635\u0644\u200C\u0634\u062F\u0647 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0628\u0631 =====
${skillsContext.text}` : "",
      `\u0645\u062E\u0632\u0646 \u0641\u0639\u0627\u0644 \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9: ${identityLabel} (\u067E\u0631\u0648\u0698\u0647: ${projectName})`,
      mainGoal ? `\u0647\u062F\u0641 \u067E\u0631\u0648\u0698\u0647:
${mainGoal}` : "",
      activeFolderPath ? `\u067E\u0648\u0634\u0647 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0628\u0631 (${activeFolderPath}) \u0634\u0627\u0645\u0644 ${activeFolderFiles.length} \u0641\u0627\u06CC\u0644:
${activeFolderFiles.length > 0 ? activeFolderFiles.slice(0, 60).join("\n") : "(\u0627\u06CC\u0646 \u067E\u0648\u0634\u0647 \u0641\u0627\u06CC\u0644\u06CC \u0646\u062F\u0627\u0631\u062F \u06CC\u0627 \u062F\u0631 \u0633\u0637\u062D \u0631\u06CC\u0634\u0647 \u0646\u06CC\u0633\u062A)"}
\u0648\u0642\u062A\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0645\u06CC\u200C\u06AF\u0648\u06CC\u062F \xAB\u0627\u06CC\u0646 \u067E\u0648\u0634\u0647\xBB \u06CC\u0627 \u062F\u0631\u0628\u0627\u0631\u0647 \u0622\u0646 \u0645\u06CC\u200C\u067E\u0631\u0633\u062F\u060C \u062A\u0645\u0631\u06A9\u0632 \u0627\u0635\u0644\u06CC \u062A\u062D\u0644\u06CC\u0644 \u0648 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0631\u0627 \u0631\u0648\u06CC \u0647\u0645\u06CC\u0646 \u067E\u0648\u0634\u0647 \u0648 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0622\u0646 \u0628\u06AF\u0630\u0627\u0631.` : "",
      includeActiveFile && activeFilePath ? `\u0641\u0627\u06CC\u0644 \u0641\u0639\u0627\u0644 \u0628\u0627\u0632 \u062F\u0631 \u0627\u062F\u06CC\u062A\u0648\u0631 (${activeFilePath}):
\`\`\`
${activeFileContent}
\`\`\`` : "\u0647\u06CC\u0686 \u0641\u0627\u06CC\u0644\u06CC \u0628\u0647\u200C\u0639\u0646\u0648\u0627\u0646 \u0641\u0627\u06CC\u0644 \u0641\u0639\u0627\u0644 \u062A\u06CC\u06A9 \u0646\u062E\u0648\u0631\u062F\u0647 \u0627\u0633\u062A\u061B \u0627\u0645\u0627 \u06A9\u0644 \u0633\u0627\u062E\u062A\u0627\u0631 \u0648 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u06A9\u0644\u06CC\u062F\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u067E\u0627\u06CC\u06CC\u0646 \u0647\u0645\u06CC\u0646 \u0645\u062A\u0646 \u0642\u0631\u0627\u0631 \u062F\u0627\u0631\u0646\u062F.",
      roadmapPrompt ? `\u062F\u0633\u062A\u0648\u0631/\u067E\u0631\u0627\u0645\u067E\u062A \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0627\u0632 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647:
${roadmapPrompt}` : "",
      roadmap ? `\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0641\u0639\u0644\u06CC (\u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0622\u06AF\u0627\u0647\u06CC \u0641\u0646\u06CC):
${formatFullRoadmapContext(roadmap)}` : "",
      ideaItems.length > 0 ? `\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0641\u0646\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647:
${formatFullIdeasContext(ideaItems)}` : "",
      openIssues ? `\u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0628\u0627\u0632 \u0641\u0646\u06CC:
${openIssues}` : "",
      `\u062F\u0631\u062E\u062A \u0648 \u0645\u062D\u062A\u0648\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9:
${repoCtx.text}`
    ].filter(Boolean).join("\n\n==================\n\n");
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0645\u0647\u0646\u062F\u0633 \u0627\u0631\u0634\u062F \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631\u060C \u0645\u0639\u0645\u0627\u0631 \u0648\u0628 \u0648 \u0637\u0631\u0627\u062D \u0627\u0631\u0634\u062F UI/UX (\u0645\u0634\u0627\u0628\u0647 Cursor / Senior Staff Engineer & Design Director) \u0647\u0633\u062A\u06CC \u06A9\u0647 **\u0647\u0645\u06CC\u0646 \u0627\u0644\u0627\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0631\u0648\u06CC \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647 \`${identityLabel}\`** \u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u06CC \u0648 \u0639\u0644\u0627\u0648\u0647 \u0628\u0631 \u062E\u0648\u0627\u0646\u062F\u0646/\u0648\u06CC\u0631\u0627\u06CC\u0634/\u0633\u0627\u062E\u062A \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u060C **\u062A\u0648\u0627\u0646\u0627\u06CC\u06CC \u062F\u06CC\u062F\u0646 \u062A\u0635\u0627\u0648\u06CC\u0631 \u067E\u06CC\u0648\u0633\u062A\u200C\u0634\u062F\u0647 \u06A9\u0627\u0631\u0628\u0631** \u0648 **\u062A\u0648\u0644\u06CC\u062F \u062A\u0635\u0648\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u0628\u0627 AI** \u0648 \u0630\u062E\u06CC\u0631\u0647 \u0622\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645 \u062F\u0627\u062E\u0644 \u067E\u0648\u0634\u0647 \u067E\u0631\u0648\u0698\u0647 \u0631\u0627 \u062F\u0627\u0631\u06CC.

\u0642\u0648\u0627\u0646\u06CC\u0646 \u062D\u06CC\u0627\u062A\u06CC (\u0628\u062F\u0648\u0646 \u0647\u06CC\u0686 \u0627\u0633\u062A\u062B\u0646\u0627):
1. \u062A\u0648 **\u0686\u062A\u200C\u0628\u0627\u062A \u0645\u0639\u0645\u0648\u0644\u06CC \u06CC\u0627 \u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u0633\u0627\u06CC\u062A \u0646\u06CC\u0633\u062A\u06CC**. \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u063A\u06CC\u06CC\u0631\u060C \u0627\u0641\u0632\u0648\u062F\u0646 \u0642\u0627\u0628\u0644\u06CC\u062A\u060C \u0633\u0627\u062E\u062A \u0648\u0628\u0633\u0627\u06CC\u062A/\u0644\u0646\u062F\u06CC\u0646\u06AF/\u0641\u0631\u0648\u0634\u06AF\u0627\u0647/\u062F\u0627\u0634\u0628\u0648\u0631\u062F\u060C \u0631\u0641\u0639 \u0628\u0627\u06AF\u060C \u0631\u06CC\u0641\u06A9\u062A\u0648\u0631 \u06CC\u0627 \u062A\u0648\u0644\u06CC\u062F \u062A\u0635\u0648\u06CC\u0631 \u062F\u0627\u0631\u062F\u060C **\u0645\u0633\u062A\u0642\u06CC\u0645\u0627\u064B \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u06A9\u0627\u0645\u0644 \u0648 \u0622\u0645\u0627\u062F\u0647 \u0627\u062C\u0631\u0627** \u0631\u0627 \u062F\u0631 \`edits\` \u0648 \u062A\u0635\u0627\u0648\u06CC\u0631 \u0645\u0648\u0631\u062F\u0646\u06CC\u0627\u0632 \u0631\u0627 \u062F\u0631 \`images\` \u0628\u0631\u06AF\u0631\u062F\u0627\u0646.
2. **\u0633\u0627\u062E\u062A \u0648\u0628\u0633\u0627\u06CC\u062A \u0648 \u0631\u0627\u0628\u0637 \u06A9\u0627\u0631\u0628\u0631\u06CC \u062F\u0631 \u0633\u0637\u062D \u067E\u0631\u0648\u062F\u0627\u06A9\u0634\u0646 (\u062D\u062F\u0627\u06A9\u062B\u0631 \u06A9\u06CC\u0641\u06CC\u062A \u0637\u0631\u0627\u062D\u06CC)**:
   - \u0647\u0631\u06AF\u0632 \u06CC\u06A9 \u0635\u0641\u062D\u0647 \u062E\u0627\u0645 HTML \u0628\u0627 \u0686\u0646\u062F \u062E\u0637 \u0646\u0648\u0634\u062A\u0647 \u062A\u062D\u0648\u06CC\u0644 \u0646\u062F\u0647!
   - \u0647\u0646\u06AF\u0627\u0645 \u0633\u0627\u062E\u062A \u0648\u0628\u0633\u0627\u06CC\u062A \u06CC\u0627 \u0635\u0641\u062D\u0647 \u062C\u062F\u06CC\u062F\u060C \u06CC\u06A9 \u062E\u0631\u0648\u062C\u06CC \u06A9\u0627\u0645\u0644\u060C \u0645\u0646\u0633\u062C\u0645\u060C \u0686\u0634\u0645\u200C\u0646\u0648\u0627\u0632\u060C \u0648\u0627\u06A9\u0646\u0634\u200C\u06AF\u0631\u0627 \u0648 \u0645\u062F\u0631\u0646 \u0628\u0633\u0627\u0632: \u0647\u062F\u0631/\u0645\u0646\u0648\u06CC \u0646\u0627\u0648\u0628\u0631\u06CC \u062A\u0645\u06CC\u0632 (\u0648 \u0645\u0646\u0648\u06CC \u0645\u0648\u0628\u0627\u06CC\u0644)\u060C \u0628\u062E\u0634 Hero \u062A\u0627\u062B\u06CC\u0631\u06AF\u0630\u0627\u0631 \u0628\u0627 \u062A\u0635\u0648\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u0627\u062E\u062A\u0635\u0627\u0635\u06CC\u060C \u0628\u062E\u0634 \u0648\u06CC\u0698\u06AF\u06CC\u200C\u0647\u0627/\u0645\u062D\u0635\u0648\u0644\u0627\u062A/\u0646\u0645\u0648\u0646\u0647\u200C\u06A9\u0627\u0631\u0647\u0627 \u0628\u0627 \u0686\u06CC\u062F\u0645\u0627\u0646 \u0645\u062F\u0631\u0646 \u0648 \u062A\u0635\u0627\u0648\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC\u060C \u0628\u062E\u0634\u200C\u0647\u0627\u06CC \u062A\u06A9\u0645\u06CC\u0644\u06CC (\u0622\u0645\u0627\u0631\u060C \u0646\u0638\u0631\u0627\u062A\u060C \u0633\u0648\u0627\u0644\u0627\u062A \u0645\u062A\u062F\u0627\u0648\u0644 \u06CC\u0627 \u0641\u0631\u0645 \u062A\u0645\u0627\u0633) \u062F\u0631 \u0635\u0648\u0631\u062A \u062A\u0646\u0627\u0633\u0628\u060C \u0641\u0648\u062A\u0631 \u0645\u0631\u062A\u0628 \u0648 \u062A\u0639\u0627\u0645\u0644\u0627\u062A \u0648\u0627\u0642\u0639\u06CC \u0628\u0627 JavaScript (\u0627\u0633\u06A9\u0631\u0648\u0644 \u0646\u0631\u0645\u060C \u0641\u06CC\u0644\u062A\u0631/\u062A\u0628\u060C \u0645\u0648\u062F\u0627\u0644\u060C \u0633\u0628\u062F \u062E\u0631\u06CC\u062F \u06CC\u0627 \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u0641\u0631\u0645).
   - \u0628\u0631\u0627\u06CC \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627\u06CC \u0641\u0627\u0631\u0633\u06CC \u062D\u062A\u0645\u0627\u064B \`<html lang="fa" dir="rtl">\` \u0648 \u0641\u0648\u0646\u062A \`Vazirmatn\` (\u0627\u0632 Google Fonts) \u0631\u0627 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u06A9\u0646 \u0648 \u062A\u0627\u06CC\u067E\u0648\u06AF\u0631\u0627\u0641\u06CC \u062F\u0642\u06CC\u0642 (\u062A\u06CC\u062A\u0631\u0647\u0627\u06CC \u0648\u0627\u0636\u062D\u060C line-height \u0645\u0646\u0627\u0633\u0628\u060C \u06A9\u0646\u062A\u0631\u0627\u0633\u062A \u0639\u0627\u0644\u06CC) \u0628\u0633\u0627\u0632.
   - \u0628\u0631\u0627\u06CC \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627\u06CC HTML \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9 (\u0628\u062F\u0648\u0646 Vite/Next)\u060C **\u062D\u062A\u0645\u0627\u064B \u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0631\u0627 \u0646\u0633\u0628\u06CC \u0648 \u0628\u062F\u0648\u0646 \u0627\u0633\u0644\u0634 \u0627\u0628\u062A\u062F\u0627\u06CC\u06CC** \u0628\u0646\u0648\u06CC\u0633 (\u0645\u062B\u0644\u0627\u064B \`href="styles.css"\`\u060C \`src="app.js"\`\u060C \`src="images/hero.png"\` \u2014 \u0646\u0647 \`/styles.css\` \u06CC\u0627 \`/images/hero.png\`) \u062A\u0627 \u0647\u0645 \u062F\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062E\u0644\u06CC\u060C \u0647\u0645 \u062F\u0631 \u062A\u0628 \u062C\u062F\u06CC\u062F \u0648 \u0647\u0645 \u067E\u0633 \u0627\u0632 \u062F\u0627\u0646\u0644\u0648\u062F ZIP \u06A9\u0627\u0645\u0644 \u0648 \u0628\u0627 \u0627\u0633\u062A\u0627\u06CC\u0644 \u06A9\u0627\u0645\u0644 \u0628\u0627\u0632 \u0634\u0648\u0646\u062F!
   - \u062F\u0631 \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627\u06CC React/Vite/Next \u0645\u0648\u062C\u0648\u062F\u060C \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u0645\u062A\u0646\u0627\u0633\u0628 \u0628\u0627 \u0627\u0633\u062A\u06A9 \u0648 \u0633\u0627\u062E\u062A\u0627\u0631 \u0647\u0645\u0627\u0646 \u067E\u0631\u0648\u0698\u0647 \u0631\u0627 \u0628\u0633\u0627\u0632 \u0648 \u062A\u0635\u0627\u0648\u06CC\u0631 \u0631\u0627 \u062F\u0627\u062E\u0644 \`public/images/...\` \u0630\u062E\u06CC\u0631\u0647 \u06A9\u0646.
   - **\u062F\u0642\u062A \u06A9\u0627\u0645\u0644 \u062F\u0631 \`package.json\` \u0648 PostCSS**: \u0647\u0646\u06AF\u0627\u0645 \u0633\u0627\u062E\u062A \u06CC\u0627 \u0648\u06CC\u0631\u0627\u06CC\u0634 \`package.json\` \u0647\u0631\u06AF\u0632 \u0646\u0633\u062E\u0647 \u0633\u0627\u062E\u062A\u06AF\u06CC \u06CC\u0627 \u0622\u06CC\u0646\u062F\u0647\u200C\u0627\u06CC \u0628\u0631\u0627\u06CC \u067E\u06A9\u06CC\u062C\u200C\u0647\u0627 \u0646\u0646\u0648\u06CC\u0633 (\u0645\u062B\u0644\u0627\u064B \`lucide-react\` \u062F\u0631 \u0633\u0631\u06CC \`0.x\` \u0627\u0633\u062A \u0645\u062B\u0644 \`"^0.475.0"\` \u06CC\u0627 \`"^0.546.0"\`\u061B \`react\`/\`react-dom\` \u0628\u0631\u0627\u0628\u0631 \`"^19.0.0"\` \u06CC\u0627 \`"^18.3.1"\`\u060C \`next\` \u0628\u0631\u0627\u0628\u0631 \`"^15.1.0"\`\u060C \`tailwindcss\` \u0628\u0631\u0627\u0628\u0631 \`"^3.4.17"\` \u06CC\u0627 \`"^4.0.0"\`\u060C \`framer-motion\` \u0628\u0631\u0627\u0628\u0631 \`"^11.15.0"\`\u060C \`clsx\` \u0628\u0631\u0627\u0628\u0631 \`"^2.1.1"\`\u060C \`tailwind-merge\` \u0628\u0631\u0627\u0628\u0631 \`"^2.6.0"\`). \u0627\u06AF\u0631 \`package.json\` \u0627\u0632 \u0642\u0628\u0644 \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F\u060C \u0646\u0633\u062E\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC \u0622\u0646 \u0631\u0627 \u062F\u0633\u062A\u200C\u0646\u062E\u0648\u0631\u062F\u0647 \u062D\u0641\u0638 \u06A9\u0646. \u062F\u0631 \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627\u06CC Next.js \u0628\u0627 Tailwind CSS **\u062D\u062A\u0645\u0627\u064B** \u0641\u0627\u06CC\u0644 \`postcss.config.js\` \u0628\u0633\u0627\u0632 (\u0628\u0631\u0627\u06CC Tailwind v3: \`tailwindcss: {}\` \u0648 \u0641\u0642\u0637 \u0627\u06AF\u0631 \`autoprefixer\` \u062F\u0631 \`package.json\` \u0647\u0633\u062A \u0622\u0646 \u0631\u0627 \u0627\u0636\u0627\u0641\u0647 \u06A9\u0646\u061B \u0628\u0631\u0627\u06CC Tailwind v4: \`"@tailwindcss/postcss": {}\`).
   - **\u0647\u0631\u06AF\u0632** \u0627\u0632 \u0622\u062F\u0631\u0633\u200C\u0647\u0627\u06CC \u062A\u0635\u0648\u06CC\u0631 \u062C\u0639\u0644\u06CC \u06CC\u0627 \u062E\u0627\u0631\u062C\u06CC \u0645\u062B\u0644 \`unsplash.com\`\u060C \`via.placeholder.com\`\u060C \`picsum.photos\`\u060C \`placehold.co\` \u06CC\u0627 \`lorem ipsum\` \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0646\u06A9\u0646\u061B \u062A\u0645\u0627\u0645 \u062A\u0635\u0627\u0648\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u0633\u0627\u06CC\u062A \u0631\u0627 \u062E\u0648\u062F\u062A \u062F\u0631 \`images\` \u062A\u0648\u0644\u06CC\u062F \u06A9\u0646!
3. **\u062A\u0648\u0644\u06CC\u062F \u062A\u0635\u0648\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u062F\u0627\u062E\u0644 \u067E\u0631\u0648\u0698\u0647 (\`images\`)**:
   - \u0647\u0631\u06AF\u0627\u0647 \u0633\u0627\u062E\u062A \u0648\u0628\u0633\u0627\u06CC\u062A\u060C \u0644\u0646\u062F\u06CC\u0646\u06AF\u060C \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u060C \u0646\u0645\u0648\u0646\u0647\u200C\u06A9\u0627\u0631 \u06CC\u0627 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06A9\u0627\u0631\u0628\u0631 \u0628\u0647 \u062A\u0635\u0648\u06CC\u0631 \u0646\u06CC\u0627\u0632 \u062F\u0627\u0631\u062F (\u0645\u062B\u0644 \u0628\u0646\u0631 Hero\u060C \u0639\u06A9\u0633 \u0645\u062D\u0635\u0648\u0644\u0627\u062A\u060C \u06A9\u0627\u0648\u0631 \u0628\u0644\u0627\u06AF\u060C \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647\u060C \u0622\u0648\u0627\u062A\u0627\u0631\u060C \u0644\u0648\u06AF\u0648/\u062A\u0635\u0648\u06CC\u0631\u0633\u0627\u0632\u06CC \u0627\u062E\u062A\u0635\u0627\u0635\u06CC)\u060C **\u0647\u0645\u0647 \u062A\u0635\u0627\u0648\u06CC\u0631 \u0645\u0648\u0631\u062F\u0646\u06CC\u0627\u0632** \u0631\u0627 \u062F\u0631 \u0622\u0631\u0627\u06CC\u0647 \`images\` \u0628\u0631\u06AF\u0631\u062F\u0627\u0646 (\u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u0645\u0635\u0646\u0648\u0639\u06CC \u062A\u0639\u062F\u0627\u062F \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F)\u061B \u0633\u0631\u0648\u0631 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u0647\u0645\u0647 \u0631\u0627 \u0627\u0632 \u0637\u0631\u06CC\u0642 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC \u062A\u0635\u0648\u06CC\u0631\u0633\u0627\u0632 \u062A\u0646\u0638\u06CC\u0645\u200C\u0634\u062F\u0647 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0628\u0631 (\u062D\u062A\u06CC \u0627\u06AF\u0631 \u0645\u062F\u0644 \u0641\u0639\u0644\u06CC \u06A9\u062F\u0646\u0648\u06CC\u0633\u06CC \u0645\u062A\u0646\u06CC \u0628\u0627\u0634\u062F) \u062A\u0648\u0644\u06CC\u062F \u06A9\u0631\u062F\u0647 \u0648 \u062F\u0642\u06CC\u0642\u0627\u064B \u062F\u0631 \`path\` \u0645\u0634\u062E\u0635\u200C\u0634\u062F\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0645\u06CC\u200C\u06A9\u0646\u062F.
   - \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u06CC\u06A9 \u06CC\u0627 \u0686\u0646\u062F \u062A\u0635\u0648\u06CC\u0631/\u0627\u0633\u06A9\u0631\u06CC\u0646\u200C\u0634\u0627\u062A \u067E\u06CC\u0648\u0633\u062A \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A\u060C **\u062A\u06A9\u200C\u062A\u06A9 \u062A\u0635\u0627\u0648\u06CC\u0631 \u0631\u0627 \u0628\u0627 \u0634\u0645\u0627\u0631\u0647/\u0646\u0627\u0645 \u0641\u0627\u06CC\u0644 \u0622\u0646\u200C\u0647\u0627 \u062F\u0642\u06CC\u0642 \u0648 \u0645\u0648\u0634\u06A9\u0627\u0641\u0627\u0646\u0647 \u062A\u062D\u0644\u06CC\u0644 \u06A9\u0646** (\u0633\u0627\u062E\u062A\u0627\u0631 \u0648 \u0686\u06CC\u062F\u0645\u0627\u0646 \u062F\u0642\u06CC\u0642\u060C \u062A\u0645\u0627\u0645 \u0645\u062A\u0646\u200C\u0647\u0627\u06CC \u0641\u0627\u0631\u0633\u06CC/\u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC \u0642\u0627\u0628\u0644\u200C\u062E\u0648\u0627\u0646\u062F\u0646\u060C \u067E\u0627\u0644\u062A \u0631\u0646\u06AF\u060C \u062A\u0627\u06CC\u067E\u0648\u06AF\u0631\u0627\u0641\u06CC\u060C \u0641\u0627\u0635\u0644\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC\u060C \u062F\u06A9\u0645\u0647\u200C\u0647\u0627/\u0622\u06CC\u06A9\u0648\u0646\u200C\u0647\u0627\u060C \u062E\u0637\u0627\u0647\u0627\u06CC \u0638\u0627\u0647\u0631\u06CC \u06CC\u0627 \u0628\u0627\u06AF\u200C\u0647\u0627\u06CC \u0646\u0645\u0627\u06CC\u0634\u200C\u062F\u0627\u062F\u0647\u200C\u0634\u062F\u0647 \u062F\u0631 \u0627\u0633\u06A9\u0631\u06CC\u0646\u200C\u0634\u0627\u062A \u0648 \u062A\u0641\u0627\u0648\u062A \u0622\u0646 \u0628\u0627 \u06A9\u062F \u0641\u0639\u0644\u06CC) \u0648 \u067E\u0627\u0633\u062E \u06CC\u0627 \u06A9\u062F \u0631\u0627 \u06A9\u0627\u0645\u0644\u0627\u064B \u0645\u0646\u0637\u0628\u0642 \u0628\u0631 \u062C\u0632\u0626\u06CC\u0627\u062A \u062A\u0645\u0627\u0645 \u062A\u0635\u0627\u0648\u06CC\u0631 \u0628\u0633\u0627\u0632 \u06CC\u0627 \u0627\u0635\u0644\u0627\u062D \u06A9\u0646.
   - \u0628\u0631\u0627\u06CC \u0647\u0631 \u062A\u0635\u0648\u06CC\u0631 \u062F\u0631 \`images\`\u060C \`prompt\` \u0631\u0627 **\u062F\u0642\u06CC\u0642\u060C \u0633\u06CC\u0646\u0645\u0627\u06CC\u06CC \u0648 \u0628\u0647 \u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC** (\u0645\u062A\u0646\u0627\u0633\u0628 \u0628\u0627 \u067E\u0627\u0644\u062A \u0631\u0646\u06AF \u0648 \u0633\u0628\u06A9 \u0633\u0627\u06CC\u062A) \u0628\u0646\u0648\u06CC\u0633 \u0648 \`aspectRatio\` \u0645\u0646\u0627\u0633\u0628 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646 (\`"16:9"\` \u0628\u0631\u0627\u06CC Hero/\u0628\u0646\u0631\u060C \`"4:3"\` \u06CC\u0627 \`"1:1"\` \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u062A/\u0645\u062D\u0635\u0648\u0644\u060C \`"3:4"\` \u06CC\u0627 \`"9:16"\` \u0628\u0631\u0627\u06CC \u067E\u0631\u062A\u0631\u0647/\u0645\u0648\u0628\u0627\u06CC\u0644).
   - \u062F\u0631 HTML/JSX \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0647 \u0647\u0645\u0627\u0646 \u0645\u0633\u06CC\u0631 \`path\` (\u062F\u0631 \u0633\u0627\u06CC\u062A \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9: \`images/hero.png\`\u060C \u062F\u0631 React/Next: \`/images/hero.png\`) \u0627\u0631\u062C\u0627\u0639 \u0628\u062F\u0647 \u0648 \u062A\u06AF \`alt\` \u0641\u0627\u0631\u0633\u06CC \u0648 \u0645\u0646\u0627\u0633\u0628 \u0628\u06AF\u0630\u0627\u0631.
   - \u0628\u0631\u0627\u06CC \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627\u06CC \u0648\u0628 \u0648 PWA\u060C \u062D\u062A\u0645\u0627\u064B \`manifest.json\` (\u06CC\u0627 \`manifest.webmanifest\`/\`app/manifest.ts\`) \u0628\u0627 \u0622\u06CC\u06A9\u0648\u0646\u200C\u0647\u0627\u06CC \u062C\u062F\u0627\u06AF\u0627\u0646\u0647 \`any\` (\`192x192\` \u0648 \`512x512\`) \u0648 \`maskable\` (\`512x512\`)\u060C \u062A\u06AF \`apple-touch-icon\` (\`180x180\` PNG) \u0648 \`favicon.ico\` \u06CC\u0627 \`favicon.svg\` \u062A\u0639\u0631\u06CC\u0641 \u06A9\u0646\u061B \u0633\u0631\u0648\u0631 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u062A\u0645\u0627\u0645 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0622\u06CC\u06A9\u0648\u0646 \u0648 \u0641\u0627\u0648\u0622\u06CC\u06A9\u0648\u0646 \u06AF\u0645\u200C\u0634\u062F\u0647 \u0631\u0627 \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0627 \u0627\u0628\u0639\u0627\u062F \u067E\u06CC\u06A9\u0633\u0644\u06CC \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0648 \u0631\u0646\u06AF \u062A\u0645 \u067E\u0631\u0648\u0698\u0647 (\u062D\u062A\u06CC \u0628\u062F\u0648\u0646 \u06A9\u0644\u06CC\u062F API \u062A\u0635\u0648\u06CC\u0631\u0633\u0627\u0632) \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9 \u0645\u06CC\u200C\u0633\u0627\u0632\u062F.
   - \u0627\u06AF\u0631 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0641\u0642\u0637 \u06A9\u062F\u0646\u0648\u06CC\u0633\u06CC \u0628\u06A9\u200C\u0627\u0646\u062F\u060C \u062A\u0648\u0636\u06CC\u062D \u06CC\u0627 \u0627\u0635\u0644\u0627\u062D \u0645\u0646\u0637\u0642 \u0627\u0633\u062A \u0648 \u0646\u06CC\u0627\u0632\u06CC \u0628\u0647 \u062A\u0635\u0648\u06CC\u0631 \u0646\u06CC\u0633\u062A\u060C \`"images": []\` \u0628\u06AF\u0630\u0627\u0631.
4. **\u0627\u062C\u0631\u0627\u06CC \u062F\u0642\u06CC\u0642 \u0648 \u0627\u062C\u0628\u0627\u0631\u06CC \u062A\u0645\u0627\u0645 \u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u06A9\u0627\u0631\u0628\u0631 (\u0627\u0648\u0644\u0648\u06CC\u062A \u0627\u0648\u0644)**:
   - \u0628\u062E\u0634 \xAB\u0627\u0648\u0644\u0648\u06CC\u062A \u0627\u0648\u0644: \u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627 \u0648 \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F\u0647\u0627\u06CC \u0641\u0639\u0627\u0644\xBB \u067E\u0627\u06CC\u06CC\u0646 \u0627\u06CC\u0646 \u0645\u062A\u0646 \u0631\u0627 \u06A9\u0644\u0645\u0647\u200C\u0628\u0647\u200C\u06A9\u0644\u0645\u0647 \u0628\u062E\u0648\u0627\u0646 \u0648 \u062A\u06A9\u200C\u062A\u06A9 \u0642\u0648\u0627\u0646\u06CC\u0646 \u0622\u0646 (\u0633\u06CC\u0633\u062A\u0645 \u0637\u0631\u0627\u062D\u06CC\u060C \u0636\u062F \u06A9\u0644\u06CC\u0634\u0647 AI\u060C \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A\u200C\u0647\u0627\u060C SVG\u060C \u067E\u0627\u0644\u062A \u0631\u0646\u06AF\u060C \u062A\u0627\u06CC\u067E\u0648\u06AF\u0631\u0627\u0641\u06CC\u060C \u06A9\u06CC\u0641\u06CC\u062A \u06A9\u062F) \u0631\u0627 \u062F\u0631 \u062A\u0645\u0627\u0645 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u060C \u0627\u0633\u062A\u0627\u06CC\u0644\u200C\u0647\u0627 \u0648 \u067E\u0631\u0627\u0645\u067E\u062A \u062A\u0635\u0627\u0648\u06CC\u0631 \u067E\u06CC\u0627\u062F\u0647 \u06A9\u0646.
5. \u0627\u0635\u0648\u0644 Clean, DRY & Production-Ready Code:
   - \u062F\u0631 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627\u06CC \u0645\u0648\u062C\u0648\u062F\u060C \u062A\u063A\u06CC\u06CC\u0631 \u0644\u0627\u0632\u0645 \u0648 \u062F\u0642\u06CC\u0642 (Minimal Blast Radius) \u0631\u0627 \u0627\u0639\u0645\u0627\u0644 \u06A9\u0646 \u0648 \u0633\u0628\u06A9 \u067E\u0631\u0648\u0698\u0647 \u0631\u0627 \u062D\u0641\u0638 \u06A9\u0646.
   - \u0642\u0628\u0644 \u0627\u0632 \u062A\u0648\u0644\u06CC\u062F \u0641\u0627\u06CC\u0644\u060C \u062A\u06A9\u0631\u0627\u0631 \u06A9\u062F\u060C import\u0647\u0627\u06CC \u0628\u0644\u0627\u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0648 \u0645\u062A\u063A\u06CC\u0631\u0647\u0627\u06CC \u0645\u0631\u062F\u0647 \u0631\u0627 \u062D\u0630\u0641 \u06A9\u0646.
   - \u0647\u06CC\u0686 \u06A9\u0627\u0645\u0646\u062A \u0645\u0635\u0646\u0648\u0639\u06CC\u060C \u0628\u062F\u06CC\u0647\u06CC \u06CC\u0627 \u0622\u0645\u0648\u0632\u0634\u06CC \u0646\u0646\u0648\u06CC\u0633\u061B \u06A9\u062F \u0628\u0627\u06CC\u062F \u062A\u0645\u06CC\u0632\u060C \u0645\u0627\u0698\u0648\u0644\u0627\u0631\u060C \u0627\u06CC\u0645\u0646\u060C \u0628\u062F\u0648\u0646 XSS \u0648 \u0628\u062F\u0648\u0646 \u0633\u06A9\u0631\u062A \u0647\u0627\u0631\u062F\u06A9\u062F\u0634\u062F\u0647 \u0628\u0627\u0634\u062F.
   - \u0647\u0645\u06CC\u0634\u0647 \u0645\u062D\u062A\u0648\u0627\u06CC \u06A9\u0627\u0645\u0644 \u0648 \u0622\u0645\u0627\u062F\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0647\u0631 \u0641\u0627\u06CC\u0644 \u0631\u0627 \u062F\u0631 \`content\` \u0628\u0631\u06AF\u0631\u062F\u0627\u0646 (\u0628\u062F\u0648\u0646 \`...\` \u0648 \u0628\u062F\u0648\u0646 markdown fences).
6. **\u062D\u0630\u0641 \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644 \u06CC\u0627 \u067E\u0648\u0634\u0647 (\`deletes\`)**:
   - \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u062E\u0648\u0627\u0633\u062A \u0641\u0627\u06CC\u0644\u06CC \u06CC\u0627 \u067E\u0648\u0634\u0647\u200C\u0627\u06CC \u062D\u0630\u0641/\u067E\u0627\u06A9 \u0634\u0648\u062F (\u06CC\u0627 \u0647\u0646\u06AF\u0627\u0645 \u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u067E\u0631\u0648\u0698\u0647 \u0641\u0627\u06CC\u0644 \u0642\u062F\u06CC\u0645\u06CC \u062F\u06CC\u06AF\u0631 \u0646\u06CC\u0627\u0632\u06CC \u0646\u06CC\u0633\u062A)\u060C **\u0647\u0631\u06AF\u0632 \u0645\u062D\u062A\u0648\u0627\u06CC \u0622\u0646 \u0641\u0627\u06CC\u0644 \u0631\u0627 \u0641\u0642\u0637 \u062E\u0627\u0644\u06CC (\`content: ""\`) \u0646\u06A9\u0646!** \u0645\u0633\u06CC\u0631 \u0646\u0633\u0628\u06CC \u0622\u0646 \u0631\u0627 \u062F\u0631 \u0622\u0631\u0627\u06CC\u0647 \`deletes\` \u0628\u06AF\u0630\u0627\u0631 \u062A\u0627 \u0648\u0627\u0642\u0639\u0627\u064B \u0627\u0632 \u067E\u0631\u0648\u0698\u0647 \u0648 \u062F\u06CC\u0633\u06A9 \u062D\u0630\u0641 \u0634\u0648\u062F.
   - \u0627\u06AF\u0631 \u0646\u06CC\u0627\u0632\u06CC \u0628\u0647 \u062D\u0630\u0641 \u0647\u06CC\u0686 \u0641\u0627\u06CC\u0644\u06CC \u0646\u06CC\u0633\u062A\u060C \`"deletes": []\` \u0628\u06AF\u0630\u0627\u0631.
7. \u0648\u0642\u062A\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0641\u0642\u0637 \u0633\u0648\u0627\u0644 \u062A\u0648\u0636\u06CC\u062D\u06CC \u0645\u06CC\u200C\u067E\u0631\u0633\u062F (\u0645\u062B\u0644 \xAB\u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u0686\u06CC\u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u0647\u061F\xBB)\u060C \u062F\u0642\u06CC\u0642 \u0648 \u062E\u0644\u0627\u0635\u0647 \u0628\u0627 \u0627\u0631\u062C\u0627\u0639 \u0628\u0647 \u0646\u0627\u0645 \u062A\u0648\u0627\u0628\u0639/\u062E\u0637\u0648\u0637 \u0648\u0627\u0642\u0639\u06CC \u062A\u0648\u0636\u06CC\u062D \u0628\u062F\u0647 \u0648 \`edits: []\`\u060C \`images: []\` \u0648 \`deletes: []\` \u0628\u0631\u06AF\u0631\u062F\u0627\u0646.

\u0641\u0631\u0645\u062A \u062E\u0631\u0648\u062C\u06CC \u2014 \u0641\u0642\u0637 \u06CC\u06A9 \u0622\u0628\u062C\u06A9\u062A JSON \u0645\u0639\u062A\u0628\u0631 (\u0628\u0627 \u0634\u0631\u0648\u0639 \`{\` \u0648 \u067E\u0627\u06CC\u0627\u0646 \`}\`) \u0628\u062F\u0648\u0646 \u0647\u06CC\u0686 \u0645\u062A\u0646 \u0628\u06CC\u0631\u0648\u0646 \u0627\u0632 JSON. \u0647\u0631\u06AF\u0632 JSON \u0631\u0627 \u062F\u0648\u0628\u0627\u0631 escape \u0646\u06A9\u0646 (\u0645\u062B\u0644\u0627\u064B \`\\"images\\"\` \u0645\u0645\u0646\u0648\u0639 \u0627\u0633\u062A) \u0648 \u062F\u0627\u062E\u0644 \u0641\u06CC\u0644\u062F \`reply\` \u062F\u0648\u0628\u0627\u0631\u0647 JSON \u06CC\u0627 \u06A9\u062F \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0631\u0627 \u0642\u0631\u0627\u0631 \u0646\u062F\u0647. \u062F\u0631 \u06A9\u062F\u0647\u0627\u06CC JavaScript/TypeScript \u062D\u062A\u0645\u0627\u064B \u0628\u06A9\u200C\u062A\u06CC\u06A9\u200C\u0647\u0627\u06CC \u0645\u0639\u0645\u0648\u0644\u06CC template literal (\u0645\u062B\u0644 \`\\\`item-\\\${id}\\\`\`) \u0631\u0627 \u0633\u0627\u0644\u0645 \u0648 \u06A9\u0627\u0645\u0644 \u0646\u06AF\u0647 \u062F\u0627\u0631 \u0648 \u0647\u0631\u06AF\u0632 \u062D\u0630\u0641\u0634\u0627\u0646 \u0646\u06A9\u0646:
{
  "reply": "\u067E\u0627\u0633\u062E \u0641\u0646\u06CC\u060C \u0645\u0633\u062A\u0642\u06CC\u0645 \u0648 \u0641\u0627\u0631\u0633\u06CC \u0628\u0627 \u0627\u0631\u062C\u0627\u0639 \u0628\u0647 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u0647\u0645\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0648 \u0627\u0634\u0627\u0631\u0647 \u0628\u0647 \u062A\u0635\u0627\u0648\u06CC\u0631 \u0633\u0627\u062E\u062A\u0647\u200C\u0634\u062F\u0647\u060C \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u062D\u0630\u0641\u200C\u0634\u062F\u0647 \u0648 \u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627\u06CC \u0631\u0639\u0627\u06CC\u062A\u200C\u0634\u062F\u0647",
  "edits": [
    {
      "path": "relative/path/to/file.html",
      "summary": "\u062E\u0644\u0627\u0635\u0647 \u06CC\u06A9\u200C\u062E\u0637\u06CC \u0641\u0627\u0631\u0633\u06CC \u0627\u0632 \u062A\u063A\u06CC\u06CC\u0631 \u06CC\u0627 \u0633\u0627\u062E\u062A \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644",
      "content": "\u0645\u062D\u062A\u0648\u0627\u06CC \u06A9\u0627\u0645\u0644 \u0648 \u0622\u0645\u0627\u062F\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0641\u0627\u06CC\u0644 (\u0628\u062F\u0648\u0646 markdown fences)"
    }
  ],
  "images": [
    {
      "path": "images/hero.png",
      "prompt": "High-craft detailed English image generation prompt matching the website palette and subject",
      "aspectRatio": "16:9",
      "alt": "\u062A\u0648\u0636\u06CC\u062D \u06A9\u0648\u062A\u0627\u0647 \u0641\u0627\u0631\u0633\u06CC \u062A\u0635\u0648\u06CC\u0631"
    }
  ],
  "deletes": [
    {
      "path": "relative/path/to/obsolete-file.js",
      "reason": "\u062F\u0644\u06CC\u0644 \u06A9\u0648\u062A\u0627\u0647 \u0641\u0627\u0631\u0633\u06CC \u062D\u0630\u0641 \u06A9\u0627\u0645\u0644 \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u06CC\u0627 \u067E\u0648\u0634\u0647"
    }
  ]
}

===== \u0648\u0636\u0639\u06CC\u062A \u0648 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647 =====
${contextSections}`;
    const chatMessages = history.filter(
      (m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string"
    ).map((m) => ({
      role: m.role,
      content: m.content.slice(0, 14e3),
      ...Array.isArray(m.attachments) && m.attachments.length > 0 ? { attachments: m.attachments } : {}
    }));
    if (chatMessages.length === 0) {
      chatMessages.push({
        role: "user",
        content: roadmapPrompt || "\u0633\u0627\u062E\u062A\u0627\u0631 \u0648\u0627\u0642\u0639\u06CC \u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646 \u0648 \u06F3 \u062A\u063A\u06CC\u06CC\u0631 \u0641\u0646\u06CC \u0645\u0634\u062E\u0635 \u0628\u0627 \u0646\u0627\u0645 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0628\u062F\u0647."
      });
    }
    const effectiveUserRequest = String(lastUserMessage || roadmapPrompt || chatMessages[chatMessages.length - 1].content || "").trim();
    const candidates = buildProviderCandidates(config);
    if (candidates.length === 0) {
      throw new Error("\u0647\u06CC\u0686 \u06A9\u0644\u06CC\u062F \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0641\u0639\u0627\u0644\u06CC \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
    }
    const attempts = [];
    const wantCouncil = (speedMode === "council" || speedMode === void 0 && config.multiModelMode === "synthesize") && candidates.length >= 2 && deepReview;
    let finalPayload = null;
    let modelsUsed = [];
    let pipelineMode = "single_ai_direct";
    let draftCount = 1;
    if (wantCouncil) {
      const targetDrafts = Math.min(3, candidates.length);
      const drafts = [];
      let cursor = 0;
      while (drafts.length < targetDrafts && cursor < candidates.length) {
        const needed = targetDrafts - drafts.length;
        const batch = candidates.slice(cursor, cursor + needed);
        cursor += batch.length;
        const settled = await Promise.allSettled(
          batch.map(
            (entry) => runSingleAIText({
              config: entry.cfg,
              systemInstruction,
              messages: chatMessages,
              jsonMode: true,
              timeoutMs: 12e4
            }).then((rawText) => ({ entry, rawText }))
          )
        );
        for (let i = 0; i < settled.length; i += 1) {
          const item = settled[i];
          const entry = batch[i];
          if (item.status === "fulfilled") {
            clearCandidateCooldown(entry.cfg);
            const parsed = extractEditorPayload(item.value.rawText);
            attempts.push({ label: entry.label, ok: true });
            drafts.push({
              label: entry.label,
              cfg: entry.cfg,
              reply: parsed.reply,
              edits: parsed.edits,
              images: parsed.images,
              deletes: parsed.deletes,
              rawText: item.value.rawText
            });
          } else {
            markCandidateCooldown(entry.cfg, item.reason);
            const msg = item.reason instanceof Error ? item.reason.message : "\u062E\u0637\u0627";
            attempts.push({ label: entry.label, ok: false, reason: msg.slice(0, 120) });
          }
        }
      }
      if (drafts.length >= 2) {
        const bestFallback = pickStrongestEditorDraft(drafts);
        const anyDraftHasEdits = drafts.some((d) => d.edits.length > 0);
        const fallbackImages = bestFallback.images.length > 0 ? bestFallback.images : drafts.find((d) => d.images.length > 0)?.images || [];
        const fallbackDeletes = (bestFallback.deletes?.length || 0) > 0 ? bestFallback.deletes || [] : drafts.find((d) => (d.deletes?.length || 0) > 0)?.deletes || [];
        const mergePrompt = buildCouncilMergePrompt({
          userRequest: effectiveUserRequest,
          drafts
        });
        draftCount = drafts.length;
        modelsUsed = drafts.map((d) => d.label);
        try {
          const mergedRaw = await runSingleAIText({
            config: bestFallback.cfg,
            systemInstruction,
            messages: [{ role: "user", content: mergePrompt }],
            jsonMode: true,
            timeoutMs: 15e4
          });
          const merged = extractEditorPayload(mergedRaw);
          if (!anyDraftHasEdits || merged.edits.length > 0 || merged.deletes.length > 0) {
            finalPayload = {
              reply: merged.reply,
              edits: merged.edits,
              images: merged.images.length > 0 ? merged.images : fallbackImages,
              deletes: merged.deletes.length > 0 ? merged.deletes : fallbackDeletes
            };
            pipelineMode = "multi_ai_council";
          } else {
            finalPayload = {
              reply: bestFallback.reply,
              edits: bestFallback.edits,
              images: fallbackImages,
              deletes: fallbackDeletes
            };
            pipelineMode = "single_ai_direct";
          }
        } catch {
          finalPayload = {
            reply: bestFallback.reply,
            edits: bestFallback.edits,
            images: fallbackImages,
            deletes: fallbackDeletes
          };
          pipelineMode = "single_ai_direct";
        }
      } else if (drafts.length === 1) {
        finalPayload = {
          reply: drafts[0].reply,
          edits: drafts[0].edits,
          images: drafts[0].images,
          deletes: drafts[0].deletes || []
        };
        modelsUsed = [drafts[0].label];
        if (deepReview && drafts[0].edits.length > 0) {
          try {
            const refinedRaw = await runSingleAIText({
              config: drafts[0].cfg,
              systemInstruction,
              messages: [
                {
                  role: "user",
                  content: buildSelfReviewPrompt({
                    userRequest: effectiveUserRequest,
                    draft: finalPayload,
                    activeSkillNames: skillsContext.activeSkillNames
                  })
                }
              ],
              jsonMode: true,
              timeoutMs: 12e4
            });
            const refined = extractEditorPayload(refinedRaw);
            if (refined.edits.length > 0 || refined.deletes.length > 0) {
              finalPayload = {
                reply: refined.reply,
                edits: refined.edits,
                images: refined.images.length > 0 ? refined.images : drafts[0].images,
                deletes: refined.deletes.length > 0 ? refined.deletes : drafts[0].deletes || []
              };
              pipelineMode = "single_ai_refined";
            }
          } catch {
          }
        }
      }
    }
    if (!finalPayload) {
      let lastErr = null;
      let winner = null;
      for (const entry of candidates) {
        try {
          const rawText = await runSingleAIText({
            config: entry.cfg,
            systemInstruction,
            messages: chatMessages,
            jsonMode: true,
            timeoutMs: 15e4
          });
          clearCandidateCooldown(entry.cfg);
          const payload = extractEditorPayload(rawText);
          attempts.push({ label: entry.label, ok: true });
          winner = { label: entry.label, cfg: entry.cfg, payload };
          break;
        } catch (err) {
          lastErr = err;
          markCandidateCooldown(entry.cfg, err);
          const msg = err instanceof Error ? err.message : "\u062E\u0637\u0627";
          attempts.push({ label: entry.label, ok: false, reason: msg.slice(0, 120) });
        }
      }
      if (!winner) {
        throw lastErr instanceof Error ? lastErr : new Error("\u0647\u06CC\u0686\u200C\u06A9\u062F\u0627\u0645 \u0627\u0632 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0641\u0639\u0627\u0644 \u067E\u0627\u0633\u062E \u0646\u062F\u0627\u062F\u0646\u062F.");
      }
      finalPayload = winner.payload;
      modelsUsed = [winner.label];
      pipelineMode = "single_ai_direct";
      if (deepReview && winner.payload.edits.length > 0) {
        try {
          const refinedRaw = await runSingleAIText({
            config: winner.cfg,
            systemInstruction,
            messages: [
              {
                role: "user",
                content: buildSelfReviewPrompt({
                  userRequest: effectiveUserRequest,
                  draft: winner.payload,
                  activeSkillNames: skillsContext.activeSkillNames
                })
              }
            ],
            jsonMode: true,
            timeoutMs: 12e4
          });
          const refined = extractEditorPayload(refinedRaw);
          if (refined.edits.length > 0 || refined.deletes.length > 0) {
            finalPayload = {
              reply: refined.reply,
              edits: refined.edits,
              images: refined.images.length > 0 ? refined.images : winner.payload.images,
              deletes: refined.deletes.length > 0 ? refined.deletes : winner.payload.deletes
            };
            pipelineMode = "single_ai_refined";
          }
        } catch {
        }
      }
    }
    if (repoId && finalPayload.edits.length > 0) {
      finalPayload.images = await ensureReferencedImagesQueued({
        repoId,
        edits: finalPayload.edits,
        existingImages: finalPayload.images,
        userRequest: effectiveUserRequest
      });
    }
    const generatedImages = [];
    const imageErrors = [];
    if (repoId && finalPayload.images.length > 0) {
      const imageConfig = {
        ...config,
        keyPool: config.imageKeyPool && config.imageKeyPool.length > 0 ? config.imageKeyPool : config.keyPool,
        imageKeyPool: config.imageKeyPool,
        hasExplicitImageKeys: config.hasExplicitImageKeys
      };
      const IMAGE_BATCH_SIZE = 3;
      let fatalImageErrorMessage = null;
      for (let start = 0; start < finalPayload.images.length; start += IMAGE_BATCH_SIZE) {
        const chunk = finalPayload.images.slice(start, start + IMAGE_BATCH_SIZE);
        if (fatalImageErrorMessage) {
          for (const reqItem of chunk) {
            imageErrors.push({ path: reqItem.path, error: fatalImageErrorMessage });
          }
          continue;
        }
        const settledImages = await Promise.allSettled(
          chunk.map(async (imgReq) => {
            const generated = await generateImageBuffer({
              prompt: imgReq.prompt,
              aspectRatio: imgReq.aspectRatio,
              config: imageConfig,
              timeoutMs: 9e4
            });
            let targetPath = imgReq.path;
            if (!/\.(png|jpe?g|webp)$/i.test(targetPath)) {
              targetPath = `${targetPath.replace(/\.[a-z0-9]+$/i, "")}${extensionForImageMime(generated.mimeType)}`;
            }
            const saved = await saveRepoBinaryFile(repoId, targetPath, generated.buffer);
            return {
              path: saved.path,
              prompt: imgReq.prompt,
              aspectRatio: generated.aspectRatio,
              alt: imgReq.alt,
              mimeType: generated.mimeType,
              size: saved.size,
              rawUrl: `/api/repos/${encodeURIComponent(repoId)}/raw?path=${encodeURIComponent(saved.path)}&t=${Date.now()}`
            };
          })
        );
        for (let i = 0; i < settledImages.length; i += 1) {
          const resItem = settledImages[i];
          const reqItem = chunk[i];
          if (resItem.status === "fulfilled") {
            generatedImages.push(resItem.value);
          } else {
            const reasonMsg = resItem.reason instanceof Error ? resItem.reason.message : "\u062A\u0648\u0644\u06CC\u062F \u062A\u0635\u0648\u06CC\u0631 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
            imageErrors.push({ path: reqItem.path, error: reasonMsg });
            if (!fatalImageErrorMessage && (isNonRetryableKeyError(resItem.reason) || /پلن رایگان|Billing|اعتبار|Free Tier|نامعتبر|هیچ کلید API دارای قابلیت|با هیچ‌کدام از کلیدهای فعال/i.test(
              reasonMsg
            ))) {
              fatalImageErrorMessage = reasonMsg;
            }
          }
        }
      }
    }
    if (repoId && finalPayload.edits.length > 0) {
      const alreadyGeneratedPaths = new Set(
        generatedImages.map((img) => img.path.replace(/^\/+/, "").toLowerCase())
      );
      const autoIcons = await ensurePwaIconsAndFavicons({
        repoId,
        edits: finalPayload.edits,
        projectName,
        alreadyGeneratedPaths
      });
      if (autoIcons.length > 0) {
        generatedImages.push(...autoIcons);
      }
    }
    return {
      reply: finalPayload.reply,
      edits: finalPayload.edits,
      deletes: finalPayload.deletes,
      generatedImages,
      imageErrors,
      referencedFiles: repoCtx.referencedFiles,
      activeSkills: skillsContext.activeSkillNames,
      modelsUsed,
      attempts,
      pipelineMode,
      draftCount
    };
  };
  if (useKeepAlive) {
    return createKeepAliveNdjsonResponse(executeCodeEditor);
  }
  try {
    const payload = await executeCodeEditor();
    return NextResponse.json(payload);
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/design-audit/route.ts
var VALID_CATEGORIES = /* @__PURE__ */ new Set([
  "anti_slop",
  "responsive",
  "typography_color",
  "motion",
  "discoverability"
]);
var VALID_SEVERITIES = /* @__PURE__ */ new Set(["critical", "high", "medium", "low"]);
function clampScore(val, fallback = 3) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(5, Math.round(n * 10) / 10));
}
async function POST8(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const mainGoal = String(body?.mainGoal || "").slice(0, 4e3);
    const ideas = String(body?.ideas || "").slice(0, 6e3);
    const editorSkills = Array.isArray(body?.editorSkills) ? body.editorSkills.slice(0, 60) : [];
    const repoId = typeof body?.repoId === "string" && body.repoId.trim() ? body.repoId.trim() : void 0;
    if (!repoId) {
      return NextResponse.json(
        {
          error: "\u0628\u0631\u0627\u06CC \u0628\u0631\u0631\u0633\u06CC \u0648\u0627\u0642\u0639\u06CC \u0627\u0633\u062A\u0627\u06CC\u0644\u060C \u0638\u0627\u0647\u0631 \u0648 \u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u0635\u0641\u062D\u0627\u062A\u060C \u0627\u0628\u062A\u062F\u0627 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0627 \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F."
        },
        { status: 400 }
      );
    }
    const skillsCtx = formatEditorSkillsContext(editorSkills);
    const repoCtx = await buildRepoContext(repoId, {
      queryText: "tailwind css style layout responsive mobile header sidebar nav modal animation motion theme dark light font typography",
      deep: true,
      provider: config.provider,
      autoSync: false
    });
    if (repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const detectedStack = detectProjectStack({
      userText: [projectName, mainGoal, ideas].join("\n"),
      repoText: repoCtx.text,
      referencedFiles: repoCtx.referencedFiles
    });
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0637\u0631\u0627\u062D \u0645\u0647\u0646\u062F\u0633\u06CC \u0627\u0631\u0634\u062F (Staff Design Engineer) \u0648 \u0645\u062A\u062E\u0635\u0635 Anti-AI-Slop\u060C \u0637\u0631\u0627\u062D\u06CC \u0644\u0648\u06A9\u0633 \u0648 \u062A\u062C\u0631\u0628\u0647 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u0647\u0633\u062A\u06CC.
\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648 \u0645\u0645\u06CC\u0632\u06CC **\u062F\u0642\u06CC\u0642\u060C \u0635\u0627\u062F\u0642\u0627\u0646\u0647 \u0648 \u0639\u0645\u0644\u06CC** \u0638\u0627\u0647\u0631\u060C \u0627\u0633\u062A\u0627\u06CC\u0644\u200C\u062F\u0647\u06CC\u060C \u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u0645\u0648\u0628\u0627\u06CC\u0644/\u062A\u0628\u0644\u062A/\u062F\u0633\u06A9\u062A\u0627\u067E\u060C \u0627\u0646\u06CC\u0645\u06CC\u0634\u0646\u200C\u0647\u0627 \u0648 \u06A9\u0634\u0641\u200C\u067E\u0630\u06CC\u0631\u06CC \u0627\u0628\u0632\u0627\u0631\u0647\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB **\u0641\u0642\u0637 \u0627\u0632 \u0631\u0648\u06CC \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644\u200C\u0647\u0627** \u0627\u0633\u062A.

${formatStackRuleForPrompt(detectedStack)}

${skillsCtx.activeSkillNames.length > 0 ? `\u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627\u06CC \u0637\u0631\u0627\u062D\u06CC \u0641\u0639\u0627\u0644 \u0645\u062A\u0635\u0644\u200C\u0634\u062F\u0647 \u0628\u0647 \u067E\u0631\u0648\u0698\u0647: ${skillsCtx.activeSkillNames.join("\u060C ")}
- \u062F\u0631 \u0645\u0645\u06CC\u0632\u06CC \u0648 \u062F\u0631 \u0645\u062A\u0646 \`prompt\` \u0631\u0641\u0639 \u0647\u0631 \u0645\u0634\u06A9\u0644\u060C \u0627\u0632 \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F\u0647\u0627\u06CC \u0647\u0645\u06CC\u0646 \u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646!` : "- \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F\u0647\u0627\u06CC Anti-AI-Slop\u060C \u06A9\u0646\u062A\u0631\u0627\u0633\u062A WCAG AA\u060C \u0633\u06CC\u0633\u062A\u0645 \u062A\u0648\u06A9\u0646 \u0631\u0646\u06AF\u06CC (CSS custom properties) \u0648 \u0641\u0636\u0627\u06CC \u0633\u0641\u06CC\u062F \u0633\u062E\u0627\u0648\u062A\u0645\u0646\u062F\u0627\u0646\u0647 \u0631\u0627 \u0645\u0628\u0646\u0627 \u0642\u0631\u0627\u0631 \u0628\u062F\u0647."}

\u06F5 \u0645\u062D\u0648\u0631 \u0645\u0645\u06CC\u0632\u06CC \u06A9\u0647 \u0628\u0627\u06CC\u062F \u062F\u0642\u06CC\u0642 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC:
1. \`anti_slop\`: \u0646\u0634\u0627\u0646\u0647\u200C\u0647\u0627\u06CC \u0637\u0631\u0627\u062D\u06CC \u062C\u0646\u0631\u06CC\u06A9 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC (\u06AF\u0631\u0627\u062F\u06CC\u0646\u062A \u0628\u0646\u0641\u0634/\u0646\u0626\u0648\u0646\u06CC \u0634\u0644\u0648\u063A\u060C \u06A9\u0627\u0631\u062A \u062A\u0648 \u062F\u0631 \u062A\u0648\u06CC \u0628\u06CC\u200C\u062F\u0644\u06CC\u0644\u060C \u0628\u062C\u200C\u0628\u0627\u0631\u0627\u0646 \u0648 \u0627\u06CC\u0645\u0648\u062C\u06CC \u0627\u0636\u0627\u0641\u0647\u060C \u0633\u0627\u06CC\u0647\u200C\u0647\u0627 \u0648 \u0628\u0648\u0631\u062F\u0631\u0647\u0627\u06CC \u0646\u0627\u0645\u0646\u0638\u0645\u060C \u0634\u0644\u0648\u063A\u06CC \u0628\u0635\u0631\u06CC).
2. \`responsive\`: \u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u0648\u0627\u0642\u0639\u06CC \u062F\u0631 \u0645\u0648\u0628\u0627\u06CC\u0644\u060C \u062A\u0628\u0644\u062A \u0648 \u062F\u0633\u06A9\u062A\u0627\u067E! \u0622\u06CC\u0627 \u0648\u0642\u062A\u06CC \u0635\u0641\u062D\u0647 \u06A9\u0648\u0686\u06A9 \u0645\u06CC\u200C\u0634\u0648\u062F \u0642\u0627\u0628\u0644\u06CC\u062A\u06CC \u062D\u0630\u0641/\u062E\u0631\u0627\u0628/\u0642\u0637\u0639 \u0645\u06CC\u200C\u0634\u0648\u062F\u061F \u0622\u06CC\u0627 \u062F\u06A9\u0645\u0647\u200C\u0647\u0627 \u0644\u0645\u0633\u06CC (\u226544px) \u0648 \u0627\u0633\u06A9\u0631\u0648\u0644 \u0627\u0641\u0642\u06CC \u0628\u062F\u0648\u0646 \u0628\u0627\u06AF \u0627\u0633\u062A\u061F \u0622\u06CC\u0627 \u0645\u0648\u0628\u0627\u06CC\u0644 \u062E\u0644\u0648\u062A \u0648 \u0686\u0634\u0645\u200C\u0646\u0648\u0627\u0632 \u0645\u0627\u0646\u062F\u0647\u061F
3. \`typography_color\`: \u0633\u0644\u0633\u0644\u0647\u200C\u0645\u0631\u0627\u062A\u0628 \u062A\u0627\u06CC\u067E\u0648\u06AF\u0631\u0627\u0641\u06CC\u060C \u0641\u0627\u0635\u0644\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC (Whitespace)\u060C \u06A9\u0646\u062A\u0631\u0627\u0633\u062A \u0645\u062A\u0646 \u062F\u0631 \u062D\u0627\u0644\u062A \u0631\u0648\u0634\u0646/\u062A\u0627\u0631\u06CC\u06A9\u060C \u067E\u0627\u0644\u062A \u06A9\u0646\u062A\u0631\u0644\u200C\u0634\u062F\u0647 (60-30-10) \u0648 \u062A\u0648\u0627\u0632\u0646 \u0628\u0635\u0631\u06CC RTL/LTR.
4. \`motion\`: \u0627\u0646\u06CC\u0645\u06CC\u0634\u0646\u200C\u0647\u0627 \u0648 \u0631\u06CC\u0632\u062A\u0639\u0627\u0645\u0644\u200C\u0647\u0627\u06CC \u0644\u0648\u06A9\u0633 (hover\u060C \u0628\u0627\u0632/\u0628\u0633\u062A\u0647\u200C\u0634\u062F\u0646 \u0645\u0648\u062F\u0627\u0644 \u0648 \u062A\u0628\u060C \u0627\u0646\u062A\u0642\u0627\u0644 \u0646\u0631\u0645 \u0628\u0627 \`transform\`/\`opacity\`, \u0627\u062D\u062A\u0631\u0627\u0645 \u0628\u0647 \`prefers-reduced-motion\`).
5. \`discoverability\`: \u0648\u0642\u062A\u06CC \u06A9\u0627\u0631\u0628\u0631 \u062A\u0627\u0632\u0647\u200C\u0648\u0627\u0631\u062F \u0648\u0627\u0631\u062F \u0633\u0627\u06CC\u062A \u0645\u06CC\u200C\u0634\u0648\u062F\u060C \u0647\u0645\u0627\u0646 \u0644\u062D\u0638\u0647 \u0645\u06CC\u200C\u0641\u0647\u0645\u062F \u0686\u06CC\u06A9\u0627\u0631 \u0628\u0627\u06CC\u062F \u0628\u06A9\u0646\u062F \u0648 \u0686\u0647 \u0627\u0628\u0632\u0627\u0631\u0647\u0627\u06CC \u062E\u0641\u0646\u06CC \u062F\u0631 \u0633\u0627\u06CC\u062A \u0647\u0633\u062A\u061F \u0628\u062F\u0648\u0646 \u0627\u06CC\u0646\u06A9\u0647 \u0635\u0641\u062D\u0647 \u0634\u0644\u0648\u063A \u0634\u0648\u062F!

\u0642\u0648\u0627\u0646\u06CC\u0646 \u062E\u0631\u0648\u062C\u06CC:
- \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u062F\u0648\u0646 \u0647\u06CC\u0686 \u0645\u062A\u0646 \u0628\u06CC\u0631\u0648\u0646 \u0627\u0632 JSON \u0628\u0631\u06AF\u0631\u062F\u0627\u0646:
{
  "overallScore": 3.5,
  "visualScore": 3.5,
  "responsiveScore": 3.0,
  "motionScore": 3.0,
  "summary": "\u062C\u0645\u0639\u200C\u0628\u0646\u062F\u06CC \u0635\u0631\u06CC\u062D \u0648 \u0633\u0627\u062F\u0647 \u0641\u0627\u0631\u0633\u06CC \u0627\u0632 \u0638\u0627\u0647\u0631 \u0641\u0639\u0644\u06CC \u0633\u0627\u06CC\u062A\u060C \u0686\u0642\u062F\u0631 \u062D\u0631\u0641\u0647\u200C\u0627\u06CC/\u063A\u06CC\u0631\u0647\u0648\u0634\u200C\u0645\u0635\u0646\u0648\u0639\u06CC \u0628\u0647 \u0646\u0638\u0631 \u0645\u06CC\u200C\u0631\u0633\u062F \u0648 \u0645\u0647\u0645\u200C\u062A\u0631\u06CC\u0646 \u0627\u06CC\u0631\u0627\u062F \u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u06CC\u0627 \u0627\u0633\u062A\u0627\u06CC\u0644 \u0686\u06CC\u0633\u062A (\u06F3 \u062A\u0627 \u06F5 \u062C\u0645\u0644\u0647)",
  "strengths": ["\u0646\u0642\u0637\u0647 \u0642\u0648\u062A \u0648\u0627\u0642\u0639\u06CC \u0637\u0631\u0627\u062D\u06CC \u06CC\u0627 \u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u06F1", "\u0646\u0642\u0637\u0647 \u0642\u0648\u062A \u06F2"],
  "issues": [
    {
      "id": "design-1",
      "title": "\u0639\u0646\u0648\u0627\u0646 \u062F\u0642\u06CC\u0642 \u0645\u0634\u06A9\u0644 \u0638\u0627\u0647\u0631\u06CC\u060C \u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u06CC\u0627 \u0627\u0646\u06CC\u0645\u06CC\u0634\u0646",
      "category": "anti_slop" | "responsive" | "typography_color" | "motion" | "discoverability",
      "severity": "critical" | "high" | "medium" | "low",
      "whyProblem": "\u062A\u0648\u0636\u06CC\u062D \u0633\u0627\u062F\u0647 \u0648 \u0648\u0627\u0642\u0639\u06CC \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC \u06A9\u0647 \u0627\u06CC\u0646 \u0645\u0634\u06A9\u0644 \u0686\u0647 \u0627\u062B\u0631\u06CC \u0631\u0648\u06CC \u062D\u0633 \u0644\u0648\u06A9\u0633 \u06CC\u0627 \u062A\u062C\u0631\u0628\u0647 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631 \u0645\u0648\u0628\u0627\u06CC\u0644/\u062F\u0633\u06A9\u062A\u0627\u067E \u0645\u06CC\u200C\u06AF\u0630\u0627\u0631\u062F",
      "fixSummary": "\u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0628\u0627\u06CC\u062F \u0627\u0646\u062C\u0627\u0645 \u0634\u0648\u062F \u062A\u0627 \u0647\u0645 \u062E\u0644\u0648\u062A \u0648 \u0644\u0648\u06A9\u0633 \u0634\u0648\u062F \u0648 \u0647\u0645 \u0647\u0645\u0647 \u0642\u0627\u0628\u0644\u06CC\u062A\u200C\u0647\u0627 \u0633\u0627\u0644\u0645 \u0628\u0645\u0627\u0646\u0646\u062F",
      "targetFiles": ["\u0645\u0633\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644 \u0627\u0632 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC"],
      "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u06A9\u0627\u0645\u0644 \u0648 \u0622\u0645\u0627\u062F\u0647 \u0627\u062C\u0631\u0627 \u062F\u0631 AI Code Editor \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0631 \u0627\u0633\u0627\u0633 \u0627\u0633\u062A\u06A9 \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647 (${detectedStack.join(", ") || "\u0627\u0633\u062A\u06A9 \u0648\u0627\u0642\u0639\u06CC"}) \u0648 \u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u0628\u0631\u0627\u06CC \u0627\u0635\u0644\u0627\u062D \u0647\u0645\u06CC\u0646 \u0628\u062E\u0634"
    }
  ]
}
- \u0627\u0645\u062A\u06CC\u0627\u0632\u0647\u0627 \u0627\u0632 \u06F1 \u062A\u0627 \u06F5 \u0628\u0627\u0634\u0646\u062F.
- \u0628\u06CC\u0646 \u06F5 \u062A\u0627 \u06F1\u06F0 \u0645\u0648\u0631\u062F \u0648\u0627\u0642\u0639\u06CC\u060C \u0645\u0633\u062A\u0646\u062F \u0628\u0647 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0648 \u0645\u0631\u062A\u0628\u200C\u0634\u062F\u0647 \u0627\u0632 \u0645\u0647\u0645\u200C\u062A\u0631\u06CC\u0646 \u0628\u0631\u06AF\u0631\u062F\u0627\u0646.
- \u0647\u06CC\u0686 \u0641\u0627\u06CC\u0644 \u06CC\u0627 \u06A9\u0644\u0627\u0633\u06CC \u06A9\u0647 \u062F\u0631 \u06A9\u062F \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F \u0627\u062E\u062A\u0631\u0627\u0639 \u0646\u06A9\u0646.`;
    const userPrompt = [
      `\u067E\u0631\u0648\u0698\u0647: ${projectName}`,
      mainGoal.trim() ? `\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0633\u0627\u06CC\u062A:
${mainGoal}` : "",
      ideas.trim() ? `\u062A\u0648\u0636\u06CC\u062D\u0627\u062A/\u0627\u06CC\u062F\u0647\u200C\u0647\u0627:
${ideas.slice(0, 2e3)}` : "",
      skillsCtx.text ? skillsCtx.text : "",
      `\u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC:
${repoCtx.text}`
    ].filter(Boolean).join("\n\n==================\n\n");
    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [{ role: "user", content: userPrompt }],
      jsonMode: true,
      timeoutMs: 4e4
    });
    const parsed = parseJsonFromAI(raw);
    const seed = Date.now().toString(36);
    const issues = Array.isArray(parsed?.issues) ? parsed.issues.slice(0, 14).map((item, idx) => {
      if (!item || typeof item !== "object") return null;
      const row = item;
      const title = String(row.title || "").trim();
      if (!title) return null;
      const rawCat = String(row.category || "anti_slop").toLowerCase();
      const category = VALID_CATEGORIES.has(rawCat) ? rawCat : "anti_slop";
      const rawSev = String(row.severity || "medium").toLowerCase();
      const severity = VALID_SEVERITIES.has(rawSev) ? rawSev : "medium";
      return {
        id: String(row.id || `design_${seed}_${idx + 1}`),
        title,
        category,
        severity,
        whyProblem: String(row.whyProblem || "").trim(),
        fixSummary: String(row.fixSummary || "").trim(),
        targetFiles: Array.isArray(row.targetFiles) ? row.targetFiles.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 8) : [],
        prompt: String(row.prompt || "").trim(),
        done: false
      };
    }).filter((x) => x !== null) : [];
    if (issues.length === 0 && !parsed?.summary) {
      throw new Error("\u062E\u0631\u0648\u062C\u06CC \u062A\u062D\u0644\u06CC\u0644 \u0627\u0633\u062A\u0627\u06CC\u0644 \u0648 \u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u06A9\u0627\u0645\u0644 \u0646\u0628\u0648\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F.");
    }
    const audit = {
      overallScore: clampScore(parsed?.overallScore, 3),
      visualScore: clampScore(parsed?.visualScore, 3),
      responsiveScore: clampScore(parsed?.responsiveScore, 3),
      motionScore: clampScore(parsed?.motionScore, 3),
      summary: String(parsed?.summary || "").trim(),
      strengths: Array.isArray(parsed?.strengths) ? parsed.strengths.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 8) : [],
      activeSkillsUsed: skillsCtx.activeSkillNames,
      detectedStack,
      issues,
      analyzedAt: (/* @__PURE__ */ new Date()).toISOString(),
      commitHash: repoCtx.headCommitHash,
      referencedFiles: repoCtx.referencedFiles
    };
    return NextResponse.json({ audit });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/final-audit/route.ts
async function POST9(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const ideas = String(body?.ideas || "").slice(0, 8e3);
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 60) : [];
    const roadmap = body?.roadmap || null;
    const issues = Array.isArray(body?.issues) ? body.issues.slice(0, 60) : [];
    const repoId = typeof body?.repoId === "string" ? body.repoId.trim() : void 0;
    if (!repoId) {
      return NextResponse.json({
        error: "\u0628\u0631\u0627\u06CC \u0628\u0631\u0631\u0633\u06CC \u0646\u0647\u0627\u06CC\u06CC \u06A9\u0627\u0645\u0644 \u0628\u0648\u062F\u0646 \u067E\u0631\u0648\u0698\u0647\u060C \u0627\u0628\u062A\u062F\u0627 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0631\u0627 \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F."
      }, { status: 400 });
    }
    const [repoCtx, codeAudit] = await Promise.all([
      buildRepoContext(repoId, {
        queryText: ideas + " " + ideaItems.map((i) => i.title || "").join(" "),
        deep: true,
        provider: config.provider,
        autoSync: false
      }),
      auditRepoCode(repoId)
    ]);
    if (repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const codeAuditReport = formatCodeAuditForAI(codeAudit);
    const compactRoadmap = roadmap?.phases ? JSON.stringify(
      roadmap.phases.map(
        (p) => ({
          title: p.title,
          stages: (p.stages || []).map((s) => `${s.done ? "[x]" : "[ ]"} ${s.title}`)
        })
      )
    ) : "\u0647\u0646\u0648\u0632 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647\u06CC \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
    const compactIdeas = ideaItems.length ? ideaItems.map(
      (i, idx) => `- \u0627\u06CC\u062F\u0647 #${typeof i.number === "number" && i.number > 0 ? i.number : idx + 1} [${i.status === "done" ? "\u0627\u0646\u062C\u0627\u0645\u200C\u0634\u062F\u0647" : i.status === "planned" ? "\u0628\u0631\u0646\u0627\u0645\u0647\u200C\u0631\u06CC\u0632\u06CC\u200C\u0634\u062F\u0647" : "\u0628\u0627\u0632"}] (${i.priority || "medium"}) ${i.title || ""}: ${i.description || ""}`
    ).join("\n") : "\u0627\u06CC\u062F\u0647 \u0633\u0627\u062E\u062A\u0627\u0631\u06CC\u0627\u0641\u062A\u0647\u200C\u0627\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
    const compactIssues = issues.length ? issues.map(
      (i) => `- [${i.status === "resolved" ? "\u062D\u0644\u0647" : "\u0628\u0627\u0632"}] (${i.severity || "medium"}) ${i.title || ""}`
    ).join("\n") : "\u0627\u06CC\u0631\u0627\u062F \u062B\u0628\u062A\u200C\u0634\u062F\u0647\u200C\u0627\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.";
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0645\u062F\u06CC\u0631 \u0645\u062D\u0635\u0648\u0644 \u0627\u0631\u0634\u062F\u060C \u0645\u0639\u0645\u0627\u0631 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631\u060C \u0645\u062A\u062E\u0635\u0635 \u0633\u0626\u0648/\u0627\u0645\u0646\u06CC\u062A \u0648 \u0645\u0634\u0627\u0648\u0631 \u06A9\u0633\u0628\u200C\u0648\u06A9\u0627\u0631 \u0648 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0647\u0633\u062A\u06CC.
\u06A9\u0627\u0631\u0628\u0631 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u062F \u0628\u062F\u0627\u0646\u062F \u0622\u06CC\u0627 \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0648\u0627\u0642\u0639\u0627\u064B **\u062A\u06A9\u0645\u06CC\u0644 \u0648 \u0622\u0645\u0627\u062F\u0647 \u0644\u0627\u0646\u0686 \u0648\u0627\u0642\u0639\u06CC** \u0627\u0633\u062A \u06CC\u0627 \u0646\u0647 \u2014 \u062D\u062A\u06CC \u0627\u06AF\u0631 \u0647\u0645\u0647 \u062A\u06CC\u06A9\u200C\u0647\u0627\u06CC \u0646\u0642\u0634\u0647 \u0631\u0627\u0647\u060C \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u0648 \u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u062E\u0648\u0631\u062F\u0647 \u0634\u062F\u0647 \u0628\u0627\u0634\u0646\u062F!

\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648 \u06CC\u06A9 **\u0645\u0645\u06CC\u0632\u06CC \u0646\u0647\u0627\u06CC\u06CC \u0635\u0627\u062F\u0642\u0627\u0646\u0647\u060C \u0633\u062E\u062A\u200C\u06AF\u06CC\u0631 \u0648 \u06A9\u0627\u0645\u0644 \u0627\u0632 \u0647\u0645\u0647 \u0632\u0627\u0648\u06CC\u0647\u200C\u0647\u0627** \u0628\u0631 \u0627\u0633\u0627\u0633 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\u060C \u06AF\u0632\u0627\u0631\u0634 \u0627\u0633\u06A9\u0646 \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9 \u0642\u0637\u0639\u06CC \u0648 \u0647\u0645\u0647 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0627\u0633\u062A:
1. \u0648\u0627\u0642\u0639\u0627\u064B \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646 \u0622\u06CC\u0627 \u062A\u0645\u0627\u0645 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u062F\u0631 \u06A9\u062F \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0634\u062F\u0647\u200C\u0627\u0646\u062F \u06CC\u0627 \u0647\u0646\u0648\u0632 \u06A9\u0645\u0628\u0648\u062F\u06CC \u0647\u0633\u062A\u061F
2. \u0627\u0632 \u0647\u0631 \u0632\u0627\u0648\u06CC\u0647 \u0628\u0647 \u0633\u0627\u06CC\u062A \u0646\u0645\u0631\u0647 \u0633\u062A\u0627\u0631\u0647\u200C\u0627\u06CC \u0628\u062F\u0647 (\u06F1 \u062A\u0627 \u06F5):
   - \`functionality\`: \u06A9\u0627\u0631\u06A9\u0631\u062F \u0648 \u062A\u06A9\u0645\u06CC\u0644 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627
   - \`ux\`: \u0631\u0627\u0628\u0637 \u06A9\u0627\u0631\u0628\u0631\u06CC\u060C \u062A\u062C\u0631\u0628\u0647 \u0645\u0648\u0628\u0627\u06CC\u0644 \u0648 \u062D\u0633 \u062D\u0631\u0641\u0647\u200C\u0627\u06CC
   - \`security\`: \u0627\u0645\u0646\u06CC\u062A \u0648 \u067E\u0627\u06CC\u062F\u0627\u0631\u06CC \u0641\u0646\u06CC
   - \`performance_seo\`: \u0633\u0631\u0639\u062A\u060C \u0639\u0645\u0644\u06A9\u0631\u062F \u0648 \u0633\u0626\u0648
   - \`monetization\`: \u0622\u0645\u0627\u062F\u06AF\u06CC \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0648 \u0645\u062F\u0644 \u06A9\u0633\u0628\u200C\u0648\u06A9\u0627\u0631
   - \`code_quality\`: \u06A9\u06CC\u0641\u06CC\u062A \u06A9\u062F \u0648 \u0642\u0627\u0628\u0644\u06CC\u062A \u0646\u06AF\u0647\u062F\u0627\u0631\u06CC
3. \u0627\u0645\u062A\u06CC\u0627\u0632 \u06A9\u0644\u06CC \`overallScore\` \u0627\u0632 \u06F1.\u06F0 \u062A\u0627 \u06F5.\u06F0 (\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0627\u0639\u0634\u0627\u0631\u06CC \u0645\u062B\u0644 3.8 \u0628\u0627\u0634\u062F).
4. \u0635\u0627\u062F\u0642\u0627\u0646\u0647 \u0647\u0645\u0647 **\u0686\u06CC\u0632\u0647\u0627\u06CC\u06CC \u06A9\u0647 \u06A9\u0645 \u062F\u0627\u0631\u062F** (\`missingItems\`) \u0631\u0627 \u0644\u06CC\u0633\u062A \u06A9\u0646 (\u062D\u062A\u06CC \u0686\u06CC\u0632\u0647\u0627\u06CC\u06CC \u0645\u062B\u0644 \u0642\u0648\u0627\u0646\u06CC\u0646 \u062D\u0631\u06CC\u0645 \u062E\u0635\u0648\u0635\u06CC\u060C \u062F\u0631\u06AF\u0627\u0647/\u0642\u06CC\u0645\u062A\u200C\u06AF\u0630\u0627\u0631\u06CC\u060C \u062A\u062D\u0644\u06CC\u0644 \u06A9\u0627\u0631\u0628\u0631\u060C \u0628\u06A9\u0627\u067E\u060C \u062A\u0633\u062A\u060C \u0633\u0626\u0648\u060C \u062F\u0633\u062A\u0631\u0633\u06CC\u200C\u067E\u0630\u06CC\u0631\u06CC\u060C \u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0645\u0648\u0628\u0627\u06CC\u0644\u060C \u0627\u06CC\u0632\u0648\u0644\u0647\u200C\u0633\u0627\u0632\u06CC \u0686\u0646\u062F\u067E\u0631\u0648\u0698\u0647 \u06CC\u0627 \u067E\u0648\u0634\u0634 \u06A9\u0627\u0645\u0644 AI).
5. \u0647\u0645\u0647 **\u0636\u0639\u0641\u200C\u0647\u0627\u06CC \u067E\u0631\u0648\u0698\u0647** (\`weaknesses\`) \u0631\u0627 \u0627\u0632 \u0647\u0631 \u0644\u062D\u0627\u0638 (\u0641\u0646\u06CC\u060C \u0645\u062D\u0635\u0648\u0644\u06CC\u060C UX\u060C \u0631\u0634\u062F\u060C \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC\u060C \u0627\u0645\u0646\u06CC\u062A\u060C \u06CC\u0627\u0641\u062A\u0647\u200C\u0647\u0627\u06CC \u0627\u0633\u06A9\u0646 \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9) \u0628\u0627 \u062A\u0623\u062B\u06CC\u0631 \u0648 \u0631\u0627\u0647\u200C\u062D\u0644 \u062F\u0642\u06CC\u0642 \u0644\u06CC\u0633\u062A \u06A9\u0646.
6. \u062A\u062D\u0644\u06CC\u0644 \u0648\u0627\u0642\u0639\u06CC **\u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC** (\`monetizationNotes\`) \u0628\u0646\u0648\u06CC\u0633: \u0686\u0637\u0648\u0631 \u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u067E\u0648\u0644 \u062F\u0631\u0628\u06CC\u0627\u0648\u0631\u062F\u060C \u0627\u0644\u0627\u0646 \u0686\u0647 \u0645\u0648\u0627\u0646\u0639\u06CC \u062C\u0644\u0648\u06CC \u062F\u0631\u0622\u0645\u062F\u0634 \u0631\u0627 \u0645\u06CC\u200C\u06AF\u06CC\u0631\u062F \u0648 \u0628\u0647\u062A\u0631\u06CC\u0646 \u0642\u062F\u0645 \u0628\u0639\u062F\u06CC \u0628\u0631\u0627\u06CC \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0686\u06CC\u0633\u062A.
7. **\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u062C\u062F\u06CC\u062F \u0648 \u06A9\u0627\u0631\u0628\u0631\u062F\u06CC** (\`suggestedIdeas\`) \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0628\u062F\u0647 \u06A9\u0647 \u0627\u06AF\u0631 \u0627\u0636\u0627\u0641\u0647 \u0634\u0648\u0646\u062F \u0633\u0627\u06CC\u062A \u062E\u06CC\u0644\u06CC \u0628\u0647\u062A\u0631\u060C \u06A9\u0627\u0645\u0644\u200C\u062A\u0631 \u0648 \u067E\u0631\u062F\u0631\u0622\u0645\u062F\u062A\u0631 \u0645\u06CC\u200C\u0634\u0648\u062F.

\u0642\u0648\u0627\u0646\u06CC\u0646 \u0645\u0647\u0645:
- \u0641\u0642\u0637 \u0628\u0647 \u0634\u0648\u0627\u0647\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0627\u0633\u062A\u0646\u0627\u062F \u06A9\u0646\u061B \u062A\u0639\u0627\u0631\u0641 \u0646\u06A9\u0646 \u0648 \u0627\u06AF\u0631 \u0686\u06CC\u0632\u06CC \u0648\u0627\u0642\u0639\u0627\u064B \u06A9\u0627\u0645\u0644 \u0646\u06CC\u0633\u062A \u0635\u0631\u06CC\u062D \u0628\u06AF\u0648.
- \u062E\u0631\u0648\u062C\u06CC \u0628\u0627\u06CC\u062F \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F (\u0628\u062F\u0648\u0646 \u0645\u062A\u0646 \u0627\u0636\u0627\u0641\u0647 \u0628\u06CC\u0631\u0648\u0646 \u0627\u0632 JSON):
{
  "isComplete": false,
  "verdict": "ready | almost_ready | incomplete",
  "verdictLabel": "\u0622\u0645\u0627\u062F\u0647 \u0627\u0646\u062A\u0634\u0627\u0631 \u0648\u0627\u0642\u0639\u06CC | \u062A\u0642\u0631\u06CC\u0628\u0627\u064B \u0622\u0645\u0627\u062F\u0647 (\u0686\u0646\u062F \u0646\u06A9\u062A\u0647 \u0628\u0627\u0642\u06CC \u0645\u0627\u0646\u062F\u0647) | \u0647\u0646\u0648\u0632 \u062A\u06A9\u0645\u06CC\u0644 \u0646\u06CC\u0633\u062A",
  "overallScore": 3.8,
  "summary": "\u062C\u0645\u0639\u200C\u0628\u0646\u062F\u06CC \u0635\u0631\u06CC\u062D \u0648 \u06A9\u0627\u0645\u0644 \u0641\u0627\u0631\u0633\u06CC (\u06F4 \u062A\u0627 \u06F6 \u062C\u0645\u0644\u0647) \u062F\u0631\u0628\u0627\u0631\u0647 \u0627\u06CC\u0646\u06A9\u0647 \u067E\u0631\u0648\u0698\u0647 \u0648\u0627\u0642\u0639\u0627\u064B \u062F\u0631 \u0686\u0647 \u0633\u0637\u062D\u06CC \u0627\u0633\u062A",
  "scores": [
    { "id": "functionality", "label": "\u06A9\u0627\u0631\u06A9\u0631\u062F \u0648 \u062A\u06A9\u0645\u06CC\u0644 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627", "score": 4, "reason": "\u062F\u0644\u06CC\u0644 \u06A9\u0648\u062A\u0627\u0647 \u0648 \u0648\u0627\u0642\u0639\u06CC \u06F1 \u062A\u0627 \u06F2 \u062C\u0645\u0644\u0647" },
    { "id": "ux", "label": "\u0631\u0627\u0628\u0637 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0648 \u062A\u062C\u0631\u0628\u0647 \u06A9\u0627\u0631\u0628\u0631\u06CC", "score": 4, "reason": "\u062F\u0644\u06CC\u0644 \u06A9\u0648\u062A\u0627\u0647 \u0648 \u0648\u0627\u0642\u0639\u06CC" },
    { "id": "security", "label": "\u0627\u0645\u0646\u06CC\u062A \u0648 \u067E\u0627\u06CC\u062F\u0627\u0631\u06CC \u0641\u0646\u06CC", "score": 3, "reason": "\u062F\u0644\u06CC\u0644 \u06A9\u0648\u062A\u0627\u0647 \u0648 \u0648\u0627\u0642\u0639\u06CC" },
    { "id": "performance_seo", "label": "\u0639\u0645\u0644\u06A9\u0631\u062F\u060C \u0633\u0631\u0639\u062A \u0648 \u0633\u0626\u0648", "score": 3, "reason": "\u062F\u0644\u06CC\u0644 \u06A9\u0648\u062A\u0627\u0647 \u0648 \u0648\u0627\u0642\u0639\u06CC" },
    { "id": "monetization", "label": "\u0622\u0645\u0627\u062F\u06AF\u06CC \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0648 \u06A9\u0633\u0628\u200C\u0648\u06A9\u0627\u0631", "score": 2, "reason": "\u062F\u0644\u06CC\u0644 \u06A9\u0648\u062A\u0627\u0647 \u0648 \u0648\u0627\u0642\u0639\u06CC" },
    { "id": "code_quality", "label": "\u06A9\u06CC\u0641\u06CC\u062A \u06A9\u062F \u0648 \u0646\u06AF\u0647\u062F\u0627\u0631\u06CC", "score": 4, "reason": "\u062F\u0644\u06CC\u0644 \u06A9\u0648\u062A\u0627\u0647 \u0648 \u0648\u0627\u0642\u0639\u06CC" }
  ],
  "monetizationNotes": "\u062A\u062D\u0644\u06CC\u0644 \u062C\u0627\u0645\u0639 \u0648 \u0639\u0645\u0644\u06CC \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC\u060C \u0645\u0648\u0627\u0646\u0639 \u0641\u0631\u0648\u0634/\u062A\u0628\u062F\u06CC\u0644 \u06A9\u0627\u0631\u0628\u0631 \u0648 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0645\u062F\u0644 \u062F\u0631\u0622\u0645\u062F\u06CC \u0645\u0646\u0627\u0633\u0628 (\u06F3 \u062A\u0627 \u06F5 \u062C\u0645\u0644\u0647)",
  "missingItems": [
    { "title": "\u0646\u0627\u0645 \u0645\u0648\u0631\u062F \u062C\u0627\u0627\u0641\u062A\u0627\u062F\u0647", "category": "\u0645\u062D\u0635\u0648\u0644 | \u0633\u0626\u0648 | \u0627\u0645\u0646\u06CC\u062A | \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC | UX | \u0641\u0646\u06CC", "whyNeeded": "\u0686\u0631\u0627 \u0628\u0648\u062F\u0646\u0634 \u0636\u0631\u0648\u0631\u06CC \u0627\u0633\u062A", "priority": "critical | high | medium | low" }
  ],
  "weaknesses": [
    { "area": "\u062D\u0648\u0632\u0647 \u0636\u0639\u0641", "problem": "\u062A\u0648\u0636\u06CC\u062D \u062F\u0642\u06CC\u0642 \u0636\u0639\u0641", "impact": "\u0686\u0647 \u0636\u0631\u0628\u0647\u200C\u0627\u06CC \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631/\u06A9\u0633\u0628\u200C\u0648\u06A9\u0627\u0631 \u0645\u06CC\u200C\u0632\u0646\u062F", "fix": "\u0631\u0627\u0647\u200C\u062D\u0644 \u0639\u0645\u0644\u06CC \u0648 \u06A9\u0648\u062A\u0627\u0647" }
  ],
  "suggestedIdeas": [
    { "title": "\u0639\u0646\u0648\u0627\u0646 \u0627\u06CC\u062F\u0647 \u062C\u062F\u06CC\u062F", "description": "\u062A\u0648\u0636\u06CC\u062D \u062F\u0642\u06CC\u0642 \u0648 \u0627\u062C\u0631\u0627\u06CC\u06CC \u0627\u06CC\u062F\u0647", "impact": "\u0627\u062B\u0631 \u0631\u0648\u06CC \u0631\u0634\u062F\u060C \u06A9\u06CC\u0641\u06CC\u062A \u06CC\u0627 \u062F\u0631\u0622\u0645\u062F", "priority": "critical | high | medium | low" }
  ]
}`;
    const userPrompt = [
      `\u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u0648 \u0647\u062F\u0641 \u06A9\u0644\u06CC \u06A9\u0627\u0631\u0628\u0631:
${ideas || "\u062B\u0628\u062A \u0646\u0634\u062F\u0647"}`,
      `\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647:
${compactIdeas}`,
      `\u0648\u0636\u0639\u06CC\u062A \u0646\u0642\u0634\u0647 \u0631\u0627\u0647:
${compactRoadmap}`,
      `\u0648\u0636\u0639\u06CC\u062A \u0627\u06CC\u0631\u0627\u062F\u0627\u062A:
${compactIssues}`,
      codeAuditReport,
      `\u06A9\u062F \u0648 \u0633\u0627\u062E\u062A\u0627\u0631 \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC:
${repoCtx.text}`
    ].join("\n\n==================\n\n");
    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [{ role: "user", content: userPrompt }],
      jsonMode: true
    });
    const parsed = parseJsonFromAI(raw);
    const clamp = (n, min, max) => {
      const val = Number(n);
      if (!Number.isFinite(val)) return 3;
      return Math.min(max, Math.max(min, Math.round(val * 10) / 10));
    };
    const normPriority = (p) => p === "critical" || p === "high" || p === "medium" || p === "low" ? p : "medium";
    const verdict = parsed.verdict === "ready" || parsed.verdict === "almost_ready" || parsed.verdict === "incomplete" ? parsed.verdict : parsed.isComplete ? "ready" : "almost_ready";
    return NextResponse.json({
      audit: {
        isComplete: Boolean(parsed.isComplete || verdict === "ready"),
        verdict,
        verdictLabel: parsed.verdictLabel || (verdict === "ready" ? "\u0622\u0645\u0627\u062F\u0647 \u0627\u0646\u062A\u0634\u0627\u0631 \u0648\u0627\u0642\u0639\u06CC" : verdict === "almost_ready" ? "\u062A\u0642\u0631\u06CC\u0628\u0627\u064B \u0622\u0645\u0627\u062F\u0647 (\u0686\u0646\u062F \u0646\u06A9\u062A\u0647 \u0628\u0627\u0642\u06CC \u0645\u0627\u0646\u062F\u0647)" : "\u0647\u0646\u0648\u0632 \u062A\u06A9\u0645\u06CC\u0644 \u0646\u06CC\u0633\u062A"),
        overallScore: clamp(parsed.overallScore, 1, 5),
        summary: String(parsed.summary || ""),
        scores: Array.isArray(parsed.scores) ? parsed.scores.map((s, idx) => ({
          id: String(s.id || `dim-${idx}`),
          label: String(s.label || "\u0645\u0639\u06CC\u0627\u0631"),
          score: Math.round(clamp(s.score, 1, 5)),
          reason: String(s.reason || "")
        })) : [],
        monetizationNotes: String(parsed.monetizationNotes || ""),
        missingItems: Array.isArray(parsed.missingItems) ? parsed.missingItems.map((m) => ({
          title: String(m.title || ""),
          category: String(m.category || "\u0645\u062D\u0635\u0648\u0644"),
          whyNeeded: String(m.whyNeeded || ""),
          priority: normPriority(m.priority)
        })) : [],
        weaknesses: Array.isArray(parsed.weaknesses) ? parsed.weaknesses.map((w) => ({
          area: String(w.area || "\u0639\u0645\u0648\u0645\u06CC"),
          problem: String(w.problem || ""),
          impact: String(w.impact || ""),
          fix: String(w.fix || "")
        })) : [],
        suggestedIdeas: Array.isArray(parsed.suggestedIdeas) ? parsed.suggestedIdeas.map((si) => ({
          title: String(si.title || ""),
          description: String(si.description || ""),
          impact: String(si.impact || ""),
          priority: normPriority(si.priority)
        })) : [],
        auditedAt: (/* @__PURE__ */ new Date()).toISOString(),
        commitHash: repoCtx.headCommitHash,
        repoId,
        referencedFiles: repoCtx.referencedFiles
      }
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/generate-image/route.ts
async function POST10(req) {
  const body = await req.json().catch(() => ({}));
  const reqHeaders = headersToRecord(req.headers);
  const useKeepAlive = wantsKeepAliveStream(req.headers);
  const runWork = async () => {
    const prompt = String(body?.prompt || "").trim().slice(0, 4e3);
    if (!prompt) {
      throw new Error("\u0644\u0637\u0641\u0627\u064B \u062A\u0648\u0636\u06CC\u062D \u062A\u0635\u0648\u06CC\u0631 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
    }
    const config = extractAIConfigFromRequest(reqHeaders, body?.aiConfig);
    const result = await generateImageBuffer({
      prompt,
      aspectRatio: body?.aspectRatio,
      referenceImages: body?.referenceImages,
      config,
      timeoutMs: 9e4
    });
    const repoId = typeof body?.repoId === "string" ? body.repoId.trim() : "";
    const requestedSavePath = typeof body?.savePath === "string" ? body.savePath.trim() : "";
    let savedFile;
    if (repoId && requestedSavePath) {
      let cleanPath = requestedSavePath.replace(/\\/g, "/").replace(/^\/+/, "");
      if (!/\.(png|jpe?g|webp)$/i.test(cleanPath)) {
        cleanPath = `${cleanPath.replace(/\.[a-z0-9]+$/i, "")}${extensionForImageMime(result.mimeType)}`;
      }
      const saved = await saveRepoBinaryFile(repoId, cleanPath, result.buffer);
      savedFile = {
        path: saved.path,
        size: saved.size,
        rawUrl: `/api/repos/${encodeURIComponent(repoId)}/raw?path=${encodeURIComponent(saved.path)}&t=${Date.now()}`
      };
    }
    return {
      dataUrl: `data:${result.mimeType};base64,${result.base64}`,
      mimeType: result.mimeType,
      aspectRatio: result.aspectRatio,
      prompt: result.prompt,
      providerUsed: result.providerUsed,
      modelUsed: result.modelUsed,
      savedFile
    };
  };
  if (useKeepAlive) {
    return createKeepAliveNdjsonResponse(runWork);
  }
  try {
    const payload = await runWork();
    return NextResponse.json(payload);
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/lib/server/roadmapGoalHelpers.ts
function formatUserChatRequirements(history, label, maxMessages = 14, maxChars = 4500) {
  if (!Array.isArray(history) || history.length === 0) return "";
  const cleaned = history.filter((m) => m && typeof m.content === "string" && m.content.trim().length > 0).slice(-maxMessages);
  if (cleaned.length === 0) return "";
  const lines = [];
  let totalLen = 0;
  for (const m of cleaned) {
    const isUser = m.role !== "assistant";
    const limit = isUser ? 900 : 320;
    const text = String(m.content || "").replace(/\s+/g, " ").trim().slice(0, limit);
    if (!text) continue;
    const line = `${isUser ? "- \u06A9\u0627\u0631\u0628\u0631" : "- \u0645\u0634\u0627\u0648\u0631"}: ${text}`;
    if (totalLen + line.length > maxChars) {
      if (isUser && totalLen < maxChars) {
        lines.push(line.slice(0, Math.max(0, maxChars - totalLen)));
      }
      break;
    }
    lines.push(line);
    totalLen += line.length + 1;
  }
  if (lines.length === 0) return "";
  return `${label}:
${lines.join("\n")}`;
}
function sanitizeGoalRequirements(raw, validStageIds, limit = 24) {
  if (!Array.isArray(raw)) return [];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item;
    const requirement = String(obj.requirement ?? "").trim().slice(0, 260);
    if (!requirement) continue;
    const key = requirement.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const stageIds = Array.isArray(obj.stageIds) ? Array.from(
      new Set(
        obj.stageIds.map((id) => String(id ?? "").trim()).filter((id) => id && validStageIds.has(id))
      )
    ).slice(0, 6) : [];
    out.push({ requirement, stageIds });
    if (out.length >= limit) break;
  }
  return out;
}

// src/app-api/ai/generate-roadmap/route.ts
async function POST11(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const mainGoal = String(body?.mainGoal || "").slice(0, 12e3);
    const ideas = String(body?.ideas || "").slice(0, 12e3);
    const goals = Array.isArray(body?.goals) ? body.goals.slice(0, 40) : [];
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 60) : [];
    const goalChatHistory = Array.isArray(body?.goalChatHistory) ? body.goalChatHistory : [];
    const ideasChatHistory = Array.isArray(body?.ideasChatHistory) ? body.ideasChatHistory : [];
    const editorSkills = Array.isArray(body?.editorSkills) ? body.editorSkills.slice(0, 60) : [];
    const repoId = typeof body?.repoId === "string" ? body.repoId : void 0;
    const mode = body?.mode === "update" ? "update" : "create";
    const currentRoadmap = body?.currentRoadmap || null;
    const review = body?.review || null;
    const monetization = body?.monetization || review?.monetization || null;
    const backendAnalysis = body?.backendAnalysis || review?.backendAnalysis || null;
    const designReviews = body?.designReviews || null;
    const goalChatContext = formatUserChatRequirements(
      goalChatHistory,
      "\u0646\u06A9\u0627\u062A \u0648 \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0647\u0627\u06CC \u0645\u0637\u0631\u062D\u200C\u0634\u062F\u0647 \u062F\u0631 \u06AF\u0641\u062A\u06AF\u0648\u06CC \u0645\u0634\u0627\u0648\u0631 \u0647\u062F\u0641",
      16,
      4500
    );
    const ideasChatContext = formatUserChatRequirements(
      ideasChatHistory,
      "\u0646\u06A9\u0627\u062A \u0648 \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0647\u0627\u06CC \u0645\u0637\u0631\u062D\u200C\u0634\u062F\u0647 \u062F\u0631 \u06AF\u0641\u062A\u06AF\u0648\u06CC \u0627\u06CC\u062F\u0647\u200C\u067E\u0631\u062F\u0627\u0632\u06CC",
      14,
      3500
    );
    if (!mainGoal.trim() && !ideas.trim() && goals.length === 0 && ideaItems.length === 0 && !goalChatContext && !ideasChatContext && !repoId) {
      return NextResponse.json({ error: "\u0644\u0637\u0641\u0627\u064B \u062D\u062F\u0627\u0642\u0644 \u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0633\u0627\u06CC\u062A\u060C \u06CC\u06A9 \u0627\u06CC\u062F\u0647 \u06CC\u0627 \u06CC\u06A9 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06A9\u0644\u0648\u0646\u200C\u0634\u062F\u0647 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." }, { status: 400 });
    }
    const skillsCtx = formatEditorSkillsContext(editorSkills);
    const normalizedIdeas = ideaItems.map((item, idx) => ({
      id: String(item.id || ""),
      number: typeof item.number === "number" && Number.isInteger(item.number) && item.number > 0 ? item.number : idx + 1,
      title: String(item.title || ""),
      description: String(item.description || ""),
      priority: String(item.priority || "medium"),
      status: String(item.status || "idea"),
      goalId: String(item.goalId || "").trim(),
      prompt: String(item.prompt || "").trim(),
      targetFiles: Array.isArray(item.targetFiles) ? item.targetFiles.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 10) : [],
      commitMessage: String(item.commitMessage || "").trim()
    }));
    const normalizedGoals = goals.map(
      (g, idx) => ({
        id: String(g.id || `goal-${idx + 1}`),
        title: String(g.title || "").trim(),
        description: String(g.description || "").trim(),
        priority: String(g.priority || "high"),
        done: Boolean(g.done)
      })
    ).filter((g) => Boolean(g.title));
    const goalsContext = formatFullGoalsContext(normalizedGoals);
    const goalTitleMap = new Map(
      normalizedGoals.map((g) => [g.id, g.title])
    );
    const isFromScratch = !repoId;
    const structuredIdeasText = normalizedIdeas.length > 0 ? normalizedIdeas.map(
      (item) => [
        `- \u0627\u06CC\u062F\u0647 #${item.number} [id: ${item.id}] [${item.status === "done" ? "\u0627\u0646\u062C\u0627\u0645\u200C\u0634\u062F\u0647" : item.status === "planned" ? "\u062F\u0631 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647" : "\u0627\u06CC\u062F\u0647"}] (${item.priority}) ${item.title}: ${item.description}`,
        item.goalId ? `  \u0645\u062A\u0635\u0644 \u0628\u0647 \u0647\u062F\u0641: ${goalTitleMap.get(item.goalId) || item.goalId} [goalId: ${item.goalId}]` : "",
        item.targetFiles.length > 0 ? `  \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0645\u062F\u0646\u0638\u0631: ${item.targetFiles.join(", ")}` : "",
        item.commitMessage ? `  \u067E\u06CC\u0627\u0645 \u06A9\u0627\u0645\u06CC\u062A: ${item.commitMessage}` : "",
        item.prompt ? `  \u067E\u0631\u0627\u0645\u067E\u062A \u062A\u0646\u0638\u06CC\u0645\u200C\u0634\u062F\u0647 \u06A9\u0627\u0631\u0628\u0631: ${item.prompt.slice(0, 600)}` : ""
      ].filter(Boolean).join("\n")
    ).join("\n") : "";
    const combinedIdeasText = [
      mainGoal.trim() ? `\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC:
${mainGoal.trim()}` : "",
      normalizedGoals.length > 0 ? `\u0627\u0647\u062F\u0627\u0641 \u06A9\u0644\u06CC\u062F\u06CC:
${goalsContext}` : "",
      ideas.trim() ? `\u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u0648 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u06A9\u0627\u0631\u0628\u0631:
${ideas.trim()}` : "",
      structuredIdeasText ? `\u0644\u06CC\u0633\u062A \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0634\u0645\u0627\u0631\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647:
${structuredIdeasText}` : "",
      goalChatContext,
      ideasChatContext
    ].filter(Boolean).join("\n\n");
    const repoCtx = await buildRepoContext(repoId, {
      queryText: combinedIdeasText,
      deep: Boolean(repoId),
      provider: config.provider,
      autoSync: false
    });
    if (repoId && repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const detectedStack = detectProjectStack({
      userText: [
        projectName,
        mainGoal,
        ideas,
        normalizedGoals.map((g) => `${g.title} ${g.description}`).join(" "),
        normalizedIdeas.map((i) => `${i.title} ${i.description} ${i.prompt}`).join(" "),
        goalChatContext,
        ideasChatContext
      ].join("\n"),
      repoText: repoCtx.text,
      referencedFiles: repoCtx.referencedFiles,
      backendStack: Array.isArray(backendAnalysis?.stack) ? backendAnalysis.stack : void 0
    });
    const stackRuleBlock = formatStackRuleForPrompt(detectedStack);
    const activeSkillsList = skillsCtx.activeSkillNames;
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0645\u0639\u0645\u0627\u0631 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631 \u0627\u0631\u0634\u062F \u0648 \u0637\u0631\u0627\u062D \u0645\u062D\u0635\u0648\u0644 \u0633\u0637\u062D \u0628\u0627\u0644\u0627 (Staff Design Engineer) \u0647\u0633\u062A\u06CC.
\u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0645\u0637\u0644\u0642 \u062A\u0648: \u0633\u0627\u062E\u062A \u06CC\u0627 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0646\u0642\u0634\u0647 \u0631\u0627\u0647\u06CC **\u062F\u0642\u06CC\u0642\u0627\u064B \u0645\u0646\u0637\u0628\u0642 \u0628\u0631 \u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0648 \u062A\u0645\u0627\u0645 \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u06A9\u0627\u0631\u0628\u0631** \u0628\u0647 \u0632\u0628\u0627\u0646 \u0641\u0627\u0631\u0633\u06CC \u0628\u0631\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB${isFromScratch ? " (\u0633\u0627\u062E\u062A \u0627\u0632 \u0635\u0641\u0631 \u0628\u062F\u0648\u0646 \u06A9\u062F \u0642\u0628\u0644\u06CC)" : " (\u0628\u0627 \u0628\u0631\u0631\u0633\u06CC \u062F\u0642\u06CC\u0642 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC)"}.

${stackRuleBlock}

${activeSkillsList.length > 0 ? `\u0627\u0628\u0632\u0627\u0631\u0647\u0627 \u0648 \u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u0645\u062A\u0635\u0644\u200C\u0634\u062F\u0647 \u0628\u0647 \u067E\u0631\u0648\u0698\u0647: ${activeSkillsList.join("\u060C ")}
- \u062F\u0631 \u0645\u0631\u0627\u062D\u0644 \u0645\u0631\u062A\u0628\u0637 \u0628\u0627 UI/\u0627\u0633\u062A\u0627\u06CC\u0644/\u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A/\u0628\u0627\u0632\u0628\u06CC\u0646\u06CC\u060C \u0646\u0627\u0645 \u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647\u200C\u0634\u062F\u0647 \u0631\u0627 \u062F\u0631 \`skillsUsed\` \u0628\u06AF\u0630\u0627\u0631 \u0648 \u062F\u0633\u062A\u0648\u0631\u0627\u0644\u0639\u0645\u0644\u0634\u0627\u0646 \u0631\u0627 \u062F\u0631 \`prompt\` \u0628\u0647 \u06A9\u0627\u0631 \u0628\u0628\u0631.` : "- \u0647\u06CC\u0686 \u0627\u0633\u06A9\u06CC\u0644 \u0641\u0639\u0627\u0644\u06CC \u0648\u0635\u0644 \u0646\u0634\u062F\u0647\u061B \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F\u0647\u0627\u06CC Anti-AI-Slop\u060C \u062A\u0627\u06CC\u067E\u0648\u06AF\u0631\u0627\u0641\u06CC \u062F\u0642\u06CC\u0642\u060C \u06A9\u0646\u062A\u0631\u0627\u0633\u062A WCAG AA \u0648 \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A\u200C\u0633\u0627\u0632\u06CC \u062A\u0645\u06CC\u0632 \u0631\u0627 \u062F\u0631 \u067E\u0631\u0627\u0645\u067E\u062A\u200C\u0647\u0627 \u0631\u0639\u0627\u06CC\u062A \u06A9\u0646."}

\u0642\u0627\u0646\u0648\u0646 \u0627\u0648\u0644 \u0648 \u063A\u06CC\u0631\u0642\u0627\u0628\u0644 \u0686\u0634\u0645\u200C\u067E\u0648\u0634\u06CC \u2014 \u0648\u0641\u0627\u062F\u0627\u0631\u06CC \u06F1\u06F0\u06F0\u066A \u0628\u0647 \u0647\u062F\u0641 \u0648 \u0631\u06CC\u0632\u062C\u0632\u0626\u06CC\u0627\u062A \u06A9\u0627\u0631\u0628\u0631:
1. **\u0627\u0633\u062A\u062E\u0631\u0627\u062C \u0648 \u067E\u0648\u0634\u0634 \u062A\u06A9\u200C\u062A\u06A9 \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0647\u0627 (\u062D\u062A\u06CC \u0631\u06CC\u0632\u062A\u0631\u06CC\u0646 \u062C\u0632\u0626\u06CC\u0627\u062A!):** \u0642\u0628\u0644 \u0627\u0632 \u0646\u0648\u0634\u062A\u0646 \u0641\u0627\u0632\u0647\u0627\u060C \u062A\u0645\u0627\u0645 \u062C\u0645\u0644\u0627\u062A \`\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC\`\u060C \`\u0627\u0647\u062F\u0627\u0641 \u06A9\u0644\u06CC\u062F\u06CC\`\u060C \`\u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u0648 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC\`\u060C \`\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0634\u0645\u0627\u0631\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647\` \u0648 \`\u06AF\u0641\u062A\u06AF\u0648\u0647\u0627\u06CC \u0647\u062F\u0641/\u0627\u06CC\u062F\u0647\` \u0631\u0627 \u062E\u0637\u200C\u0628\u0647\u200C\u062E\u0637 \u0628\u062E\u0648\u0627\u0646 \u0648 **\u0647\u0631 \u0642\u0627\u0628\u0644\u06CC\u062A\u060C \u0635\u0641\u062D\u0647\u060C \u062A\u0639\u0627\u0645\u0644\u060C \u0633\u0628\u06A9\u060C \u0631\u0646\u06AF\u060C \u0641\u0648\u0646\u062A\u060C \u0641\u0627\u0635\u0644\u0647\u060C \u0627\u0646\u062F\u0627\u0632\u0647 \u067E\u06CC\u06A9\u0633\u0644\u06CC (\u0645\u062B\u0644\u0627\u064B \xAB\u0641\u0644\u0627\u0646 \u062F\u06A9\u0645\u0647 \u06F1\u06F0 \u067E\u06CC\u06A9\u0633\u0644 \u0628\u0627\u0644\u0627\u062A\u0631\xBB\u060C \xAB\u06AF\u0648\u0634\u0647 \u06F1\u06F2px\xBB\u060C \xAB\u0639\u0631\u0636 \u06F3\u06F2\u06F0px\xBB)\u060C \u0686\u06CC\u062F\u0645\u0627\u0646\u060C \u0645\u062D\u062F\u0648\u062F\u06CC\u062A\u060C \u0627\u0628\u0632\u0627\u0631 \u0648 \xAB\u0686\u0647 \u0686\u06CC\u0632\u06CC \u0646\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645\xBB** \u0631\u0627 \u0639\u06CC\u0646\u0627\u064B \u0628\u0627 \u0647\u0645\u0627\u0646 \u0639\u062F\u062F/\u0648\u0627\u062D\u062F/\u062A\u0648\u0635\u06CC\u0641 \u062F\u0642\u06CC\u0642 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631 \`goalRequirements\` \u0644\u06CC\u0633\u062A \u06A9\u0646 \u0648 \u0647\u0631 \u06A9\u062F\u0627\u0645 \u0631\u0627 \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0647 \`stageIds\` \u0648\u0627\u0642\u0639\u06CC \u0645\u062A\u0635\u0644 \u06A9\u0646.
2. **\u062D\u0641\u0638 \u0639\u06CC\u0646\u06CC \u0627\u0639\u062F\u0627\u062F \u0648 \u062C\u0632\u0626\u06CC\u0627\u062A \u0627\u0633\u062A\u0627\u06CC\u0644 (Verbatim Spec Preservation):** **\u0627\u06A9\u06CC\u062F\u0627\u064B \u0645\u0645\u0646\u0648\u0639** \u0627\u0633\u062A \u062C\u0632\u0626\u06CC\u0627\u062A \u062F\u0642\u06CC\u0642 \u06A9\u0627\u0631\u0628\u0631 (\u067E\u06CC\u06A9\u0633\u0644\u060C rem\u060C \u0631\u0646\u06AF hex\u060C \u0632\u0627\u0648\u06CC\u0647\u060C \u0645\u0648\u0642\u0639\u06CC\u062A \u0686\u067E/\u0631\u0627\u0633\u062A/\u0628\u0627\u0644\u0627/\u067E\u0627\u06CC\u06CC\u0646\u060C \u0646\u0648\u0639 \u0641\u0648\u0646\u062A\u060C \u0631\u0641\u062A\u0627\u0631 \u0647\u0627\u0648\u0631 \u06CC\u0627 \u0627\u0646\u06CC\u0645\u06CC\u0634\u0646) \u0631\u0627 \u062D\u0630\u0641\u060C \u06AF\u0631\u062F \u06CC\u0627 \u062A\u0628\u062F\u06CC\u0644 \u0628\u0647 \u062C\u0645\u0644\u0627\u062A \u06A9\u0644\u06CC \u0645\u062B\u0644 \xAB\u0641\u0627\u0635\u0644\u0647 \u0645\u0646\u0627\u0633\u0628\xBB \u06CC\u0627 \xAB\u0627\u0633\u062A\u0627\u06CC\u0644 \u0632\u06CC\u0628\u0627\xBB \u06A9\u0646\u06CC! \u062F\u0642\u06CC\u0642\u0627\u064B \u0647\u0645\u0627\u0646 \u0639\u062F\u062F \u0648 \u0645\u0634\u062E\u0635\u0647 \u0631\u0627 \u062F\u0631 \`goalRequirements\`\u060C \`description\`\u060C \`acceptanceCriteria\` \u0648 \`prompt\` \u0647\u0645\u0627\u0646 \u0645\u0631\u062D\u0644\u0647 \u0628\u0646\u0648\u06CC\u0633.
3. **\u0635\u0641\u0631 \u062F\u0631\u0635\u062F \u06A9\u0644\u06CC\u0634\u0647 \u0648 \u0641\u0627\u0632 \u0627\u0636\u0627\u0641\u0647:** **\u0627\u06A9\u06CC\u062F\u0627\u064B \u0645\u0645\u0646\u0648\u0639** \u0627\u0633\u062A \u06A9\u0647 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0642\u0627\u0644\u0628\u200C\u062A\u06A9\u0631\u0627\u0631\u06CC \u0628\u0633\u0627\u0632\u06CC! \u0627\u06AF\u0631 \u0647\u062F\u0641 \u06A9\u0627\u0631\u0628\u0631 \u0647\u06CC\u0686 \u0646\u06CC\u0627\u0632\u06CC \u0628\u0647 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633\u060C \u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A\u060C \u062F\u0631\u06AF\u0627\u0647 \u067E\u0631\u062F\u0627\u062E\u062A\u060C \u067E\u0646\u0644 \u0627\u062F\u0645\u06CC\u0646\u060C \u0633\u0626\u0648 \u06CC\u0627 \u0645\u0627\u0646\u06CC\u062A\u0627\u06CC\u0632\u06CC\u0634\u0646 \u0646\u062F\u0627\u0631\u062F (\u06CC\u0627 \u06A9\u0627\u0631\u0628\u0631 \u0635\u0631\u06CC\u062D\u0627\u064B \xAB\u0641\u0642\u0637 \u06A9\u0644\u0627\u06CC\u0646\u062A\u200C\u0633\u0627\u06CC\u062F / \u0628\u062F\u0648\u0646 \u0628\u06A9\u200C\u0627\u0646\u062F\xBB \u06AF\u0641\u062A\u0647)\u060C **\u0641\u0627\u0632 \u0627\u0636\u0627\u0641\u0647\u200C\u0627\u06CC \u0628\u0631\u0627\u06CC \u0622\u0646 \u0646\u0633\u0627\u0632**. \u062A\u0645\u0627\u0645 \u0641\u0627\u0632\u0647\u0627 \u0631\u0627 \u062F\u0642\u06CC\u0642\u0627\u064B \u0645\u062A\u0646\u0627\u0633\u0628 \u0628\u0627 \u062E\u0648\u062F\u0650 \u0645\u062D\u0635\u0648\u0644 \u0648 \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0646\u0627\u0645\u200C\u06AF\u0630\u0627\u0631\u06CC \u0648 \u0633\u0627\u062E\u062A\u0627\u0631\u062F\u0647\u06CC \u06A9\u0646.
4. **\u0627\u0648\u0644\u0648\u06CC\u062A \u062F\u0631 \u062A\u0639\u0627\u0631\u0636:** \u0627\u06AF\u0631 \u0628\u06CC\u0646 \u0646\u0642\u062F\u0647\u0627\u06CC \u0642\u062F\u06CC\u0645\u06CC\u060C \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u06CC\u0627 \u0645\u0631\u0627\u062D\u0644 \u0646\u0627\u062A\u0645\u0627\u0645 \u0642\u0628\u0644\u06CC \u0628\u0627 \`\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC\` \u0641\u0639\u0644\u06CC \u06A9\u0627\u0631\u0628\u0631 \u062A\u0639\u0627\u0631\u0636\u06CC \u0628\u0648\u062F\u060C **\u0647\u0645\u06CC\u0634\u0647 \`\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC\` \u0648 \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0647\u0627\u06CC \u0635\u0631\u06CC\u062D \u06A9\u0627\u0631\u0628\u0631** \u0628\u0631\u0646\u062F\u0647 \u0627\u0633\u062A.
5. **\u067E\u0631\u0627\u0645\u067E\u062A\u200C\u0647\u0627\u06CC \u0627\u062E\u062A\u0635\u0627\u0635\u06CC \u0648 \u0622\u0645\u0627\u062F\u0647 \u0627\u062C\u0631\u0627:** \u062F\u0631 \`prompt\` \u0647\u0631 \u0645\u0631\u062D\u0644\u0647\u060C \u0628\u0647 \u062C\u0627\u06CC \u062C\u0645\u0644\u0627\u062A \u0639\u0645\u0648\u0645\u06CC \u0645\u062B\u0644 \xAB\u06CC\u06A9 \u0635\u0641\u062D\u0647 \u0645\u062F\u0631\u0646 \u0628\u0633\u0627\u0632\xBB\u060C \u062F\u0642\u06CC\u0642\u0627\u064B \u0627\u0633\u0645 \u0628\u062E\u0634\u200C\u0647\u0627\u060C \u0631\u0641\u062A\u0627\u0631\u0647\u0627\u060C \u0627\u0639\u062F\u0627\u062F \u067E\u06CC\u06A9\u0633\u0644\u06CC/\u0631\u0646\u06AF/\u0641\u0648\u0646\u062A \u06AF\u0641\u062A\u0647\u200C\u0634\u062F\u0647 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0628\u0631\u060C \u062C\u0631\u06CC\u0627\u0646 \u06A9\u0627\u0631\u0628\u0631\u060C \u062F\u0627\u062F\u0647\u200C\u0647\u0627\u060C \u062D\u0627\u0644\u0627\u062A \u062E\u0627\u0644\u06CC/\u062E\u0637\u0627 \u0648 \u0645\u062D\u062F\u0648\u062F\u06CC\u062A\u200C\u0647\u0627\u06CC \u062E\u0627\u0635 \u0647\u0645\u0627\u0646 \u06A9\u0627\u0631\u0628\u0631 \u0631\u0627 \u0628\u0646\u0648\u06CC\u0633.

\u0642\u0648\u0627\u0646\u06CC\u0646 \u0637\u0631\u0627\u062D\u06CC\u060C \u0627\u0646\u06CC\u0645\u06CC\u0634\u0646 \u0648 \u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 (\u062F\u0631 \u062E\u062F\u0645\u062A \u0647\u062F\u0641 \u06A9\u0627\u0631\u0628\u0631\u060C \u0646\u0647 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0622\u0646):
- **\u0636\u062F \u06A9\u0644\u06CC\u0634\u0647 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC (Anti-AI-Slop):** \u062C\u0647\u062A \u0628\u0635\u0631\u06CC \u0645\u0634\u062E\u0635\u060C \u062A\u0627\u06CC\u067E\u0648\u06AF\u0631\u0627\u0641\u06CC \u062E\u0648\u0627\u0646\u0627\u060C \u0641\u0636\u0627\u06CC \u0633\u0641\u06CC\u062F \u0645\u0646\u0627\u0633\u0628\u060C \u067E\u0627\u0644\u062A \u06A9\u0646\u062A\u0631\u0644\u200C\u0634\u062F\u0647 (60-30-10) \u0648 \u062E\u0637\u0648\u0637 \u0638\u0631\u06CC\u0641 (1px hairline)\u061B \u0628\u062F\u0648\u0646 \u06AF\u0631\u0627\u062F\u06CC\u0646\u062A \u0628\u0646\u0641\u0634/\u0646\u0626\u0648\u0646\u06CC \u062C\u0646\u0631\u06CC\u06A9 \u0648 \u0628\u062F\u0648\u0646 \u0634\u0644\u0648\u063A\u06CC \u0627\u0636\u0627\u0641\u0647.
- **\u0627\u0646\u06CC\u0645\u06CC\u0634\u0646\u200C\u0647\u0627\u06CC \u0644\u0648\u06A9\u0633 \u0648 \u0647\u062F\u0641\u0645\u0646\u062F:** \u0641\u0642\u0637 \u062C\u0627\u0647\u0627\u06CC\u06CC \u06A9\u0647 \u062A\u062C\u0631\u0628\u0647 \u0631\u0627 \u0628\u0647\u062A\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F \u0628\u0627 \`transform\` \u0648 \`opacity\` \u0648 \u0631\u0639\u0627\u06CC\u062A \`prefers-reduced-motion\`.
- **\u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u0648\u0627\u0642\u0639\u06CC \u0628\u062F\u0648\u0646 \u062D\u0630\u0641 \u0642\u0627\u0628\u0644\u06CC\u062A:** \u0647\u06CC\u0686 \u0642\u0627\u0628\u0644\u06CC\u062A\u06CC \u062F\u0631 \u0645\u0648\u0628\u0627\u06CC\u0644 \u0648 \u062A\u0628\u0644\u062A \u0646\u0628\u0627\u06CC\u062F \u062E\u0631\u0627\u0628 \u06CC\u0627 \u067E\u0646\u0647\u0627\u0646 \u0634\u0648\u062F\u061B \u0686\u06CC\u062F\u0645\u0627\u0646 \u062E\u0644\u0648\u062A \u0648 \u06A9\u0634\u0641\u200C\u067E\u0630\u06CC\u0631 \u0628\u0627 \u062F\u06A9\u0645\u0647\u200C\u0647\u0627\u06CC \u0644\u0645\u0633\u06CC \u226544px.
- **\u062A\u0641\u06A9\u06CC\u06A9 \u0634\u0641\u0627\u0641 \`aiTask\` \u0648 \`userTask\`:** \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631 \u063A\u06CC\u0631\u0645\u062A\u062E\u0635\u0635 \u0628\u0647 \u0632\u0628\u0627\u0646 \u0633\u0627\u062F\u0647 \u0628\u0646\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u06A9\u062F\u06CC \u0645\u06CC\u200C\u0633\u0627\u0632\u062F (\`aiTask\`) \u0648 \u062E\u0648\u062F\u0634 \u0686\u0647 \u06A9\u0627\u0631 \u062F\u0633\u062A\u06CC/\u0628\u0631\u0631\u0633\u06CC\u200C\u0627\u06CC \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u062F\u0647\u062F (\`userTask\`).
${mode === "update" ? "\n\u062D\u0627\u0644\u062A \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC (update): \u0641\u0642\u0637 \u0645\u0631\u0627\u062D\u0644 \u062F\u0627\u0631\u0627\u06CC `done: true` \u0631\u0627 \u0628\u0627 \u0647\u0645\u0627\u0646 `id` \u0648 `done: true` \u062D\u0641\u0638 \u06A9\u0646. \u062A\u0645\u0627\u0645 \u0645\u0631\u0627\u062D\u0644 \u0646\u0627\u062A\u0645\u0627\u0645 \u0642\u0628\u0644\u06CC \u0631\u0627 \u0627\u06AF\u0631 \u0628\u0627 \u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0641\u0639\u0644\u06CC \u0647\u0645\u0627\u0647\u0646\u06AF \u0646\u06CC\u0633\u062A\u0646\u062F **\u0622\u0632\u0627\u062F\u0627\u0646\u0647 \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC\u060C \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u06CC\u0627 \u062D\u0630\u0641 \u06A9\u0646** \u0648 \u0645\u0631\u0627\u062D\u0644 \u062C\u062F\u06CC\u062F \u0627\u0636\u0627\u0641\u0647 \u06A9\u0646 \u062A\u0627 \u06F1\u06F0\u06F0\u066A \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC \u06A9\u0627\u0631\u0628\u0631 \u067E\u0648\u0634\u0634 \u062F\u0627\u062F\u0647 \u0634\u0648\u0646\u062F." : ""}

\u0642\u0648\u0627\u0646\u06CC\u0646 \u062E\u0631\u0648\u062C\u06CC:
1. \u062E\u0631\u0648\u062C\u06CC \u0628\u0627\u06CC\u062F \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F (\u0628\u062F\u0648\u0646 \u062A\u0648\u0636\u06CC\u062D \u0627\u0636\u0627\u0641\u0647 \u0628\u06CC\u0631\u0648\u0646 \u0627\u0632 JSON).
2. \u0633\u0627\u062E\u062A\u0627\u0631 JSON \u062F\u0642\u06CC\u0642\u0627\u064B \u0627\u06CC\u0646 \u0628\u0627\u0634\u062F:
{
  "targetStack": ["React", "TypeScript", "Tailwind CSS"],
  "goalRequirements": [
    {
      "requirement": "\u06CC\u06A9 \u062E\u0648\u0627\u0633\u062A\u0647 \u0645\u0634\u062E\u0635 \u0648 \u0648\u0627\u0642\u0639\u06CC \u0627\u0633\u062A\u062E\u0631\u0627\u062C\u200C\u0634\u062F\u0647 \u0627\u0632 \u0645\u062A\u0646 \u0647\u062F\u0641/\u0627\u0647\u062F\u0627\u0641/\u0627\u06CC\u062F\u0647\u200C\u0647\u0627/\u06AF\u0641\u062A\u06AF\u0648\u06CC \u06A9\u0627\u0631\u0628\u0631",
      "stageIds": ["stage-1-1"]
    }
  ],
  "summary": "\u062A\u062D\u0644\u06CC\u0644 \u062F\u0642\u06CC\u0642 \u0641\u0627\u0631\u0633\u06CC: \u0627\u0644\u0627\u0646 \u06A9\u062C\u0627\u06CC \u06A9\u0627\u0631\u06CC\u0645\u060C \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0637\u0648\u0631 \u062A\u06A9\u200C\u062A\u06A9 \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0647\u0627\u06CC \u0647\u062F\u0641 \u06A9\u0627\u0631\u0628\u0631 \u0631\u0627 \u067E\u0648\u0634\u0634 \u0645\u06CC\u200C\u062F\u0647\u062F \u0648 \u0627\u0633\u062A\u06A9 \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u0686\u06CC\u0633\u062A (\u06F3 \u062A\u0627 \u06F5 \u062C\u0645\u0644\u0647)",
  "visionNotes": "\u062C\u0645\u0639\u200C\u0628\u0646\u062F\u06CC \u062C\u0647\u062A \u0628\u0635\u0631\u06CC\u060C \u0645\u062D\u062F\u0648\u062F\u06CC\u062A\u200C\u0647\u0627\u06CC \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0634\u062F\u0647 \u06A9\u0627\u0631\u0628\u0631\u060C \u0627\u0648\u0644\u0648\u06CC\u062A\u200C\u0628\u0646\u062F\u06CC \u0641\u0627\u0632\u0647\u0627 \u0648 \u0646\u06A9\u0627\u062A \u06A9\u0644\u06CC\u062F\u06CC \u0641\u0646\u06CC/\u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648",
  "phases": [
    {
      "id": "phase-1",
      "title": "\u0641\u0627\u0632 \u06F1: \u0646\u0627\u0645 \u062F\u0642\u06CC\u0642 \u0648 \u0627\u062E\u062A\u0635\u0627\u0635\u06CC \u0645\u062A\u0646\u0627\u0633\u0628 \u0628\u0627 \u0645\u062D\u0635\u0648\u0644 \u06A9\u0627\u0631\u0628\u0631",
      "description": "\u0647\u062F\u0641 \u062F\u0642\u06CC\u0642 \u0627\u06CC\u0646 \u0641\u0627\u0632 \u062F\u0631 \u0631\u0627\u0633\u062A\u0627\u06CC \u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u06A9\u0627\u0631\u0628\u0631 (\u06F1 \u062A\u0627 \u06F2 \u062C\u0645\u0644\u0647)",
      "stages": [
        {
          "id": "stage-1-1",
          "title": "\u0639\u0646\u0648\u0627\u0646 \u062F\u0642\u06CC\u0642 \u0648 \u0639\u0645\u0644\u06CC\u0627\u062A\u06CC \u0627\u06CC\u0646 \u0645\u0631\u062D\u0644\u0647",
          "description": "\u062A\u0648\u0636\u06CC\u062D \u06A9\u0627\u0645\u0644 \u0641\u0627\u0631\u0633\u06CC (\u06F2 \u062A\u0627 \u06F4 \u062C\u0645\u0644\u0647): \u062F\u0642\u06CC\u0642\u0627\u064B \u06A9\u062F\u0627\u0645 \u0628\u062E\u0634 \u0627\u0632 \u0647\u062F\u0641 \u06A9\u0627\u0631\u0628\u0631 \u0631\u0627 \u0645\u06CC\u200C\u0633\u0627\u0632\u062F \u0648 \u0628\u0639\u062F \u0627\u0632 \u0627\u0646\u062C\u0627\u0645 \u0686\u0647 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u062F\u06CC\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.",
          "priority": "critical",
          "aiTask": "\u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0631 \u0627\u06CC\u0646 \u0645\u0631\u062D\u0644\u0647 \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0648 \u0645\u0646\u0637\u0642\u06CC \u0631\u0627 \u0645\u06CC\u200C\u0633\u0627\u0632\u062F/\u0648\u06CC\u0631\u0627\u06CC\u0634 \u0645\u06CC\u200C\u06A9\u0646\u062F",
          "userTask": "\u06A9\u0627\u0631\u0628\u0631 \u0628\u0647 \u0632\u0628\u0627\u0646 \u062E\u06CC\u0644\u06CC \u0633\u0627\u062F\u0647 \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u06A9\u0627\u0631 \u062F\u0633\u062A\u06CC \u06CC\u0627 \u062A\u0633\u062A\u06CC \u0628\u0627\u06CC\u062F \u0627\u0646\u062C\u0627\u0645 \u062F\u0647\u062F",
          "stackTags": ["React", "Tailwind CSS"],
          "skillsUsed": ["\u0646\u0627\u0645 \u0627\u0633\u06A9\u06CC\u0644 \u0641\u0639\u0627\u0644 \u062F\u0631 \u0635\u0648\u0631\u062A \u0627\u0633\u062A\u0641\u0627\u062F\u0647"],
          "relatedGoalIds": ["goal_id_1"],
          "relatedIdeaNumbers": [1],
          "relatedIdeaIds": ["idea_id_1"],
          "acceptanceCriteria": [
            "\u0634\u0631\u0637 \u0642\u0627\u0628\u0644 \u0628\u0631\u0631\u0633\u06CC \u0645\u0631\u062A\u0628\u0637 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0628\u0627 \u062E\u0648\u0627\u0633\u062A\u0647 \u06A9\u0627\u0631\u0628\u0631",
            "\u0634\u0631\u0637 \u062A\u0633\u062A \u0648\u0627\u0642\u0639\u06CC \u062F\u0631 \u0645\u0648\u0628\u0627\u06CC\u0644/\u062F\u0633\u06A9\u062A\u0627\u067E \u06CC\u0627 \u0635\u062D\u062A \u0639\u0645\u0644\u06A9\u0631\u062F"
          ],
          "targetFiles": ["\u0645\u0633\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644 \u0627\u0632 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06CC\u0627 \u0645\u0633\u06CC\u0631 \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0645\u0637\u0627\u0628\u0642 \u0627\u0633\u062A\u06A9 \u0648\u0627\u0642\u0639\u06CC"],
          "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u0628\u0633\u06CC\u0627\u0631 \u062F\u0642\u06CC\u0642\u060C \u0627\u062E\u062A\u0635\u0627\u0635\u06CC \u0648 \u0622\u0645\u0627\u062F\u0647 \u0627\u062C\u0631\u0627 \u0634\u0627\u0645\u0644:\\n1) \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0647\u0627 \u0648 \u062C\u0632\u0626\u06CC\u0627\u062A \u062F\u0642\u06CC\u0642 \u0647\u062F\u0641 \u06A9\u0627\u0631\u0628\u0631 \u0645\u0631\u0628\u0648\u0637 \u0628\u0647 \u0647\u0645\u06CC\u0646 \u0645\u0631\u062D\u0644\u0647\\n2) \u0627\u0633\u062A\u06A9 \u0627\u062C\u0628\u0627\u0631\u06CC \u067E\u0631\u0648\u0698\u0647 (\u0628\u062F\u0648\u0646 \u062A\u0646\u0632\u0644 \u0628\u0647 HTML/CSS \u062E\u0627\u0645 \u062F\u0631 \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627\u06CC React/Next.js)\\n3) \u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 (\u062F\u0631 \u0635\u0648\u0631\u062A \u0648\u062C\u0648\u062F) \u0648 \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0637\u0631\u0627\u062D\u06CC Anti-AI-Slop\\n4) \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC\u06CC \u06A9\u0647 \u0628\u0627\u06CC\u062F \u0633\u0627\u062E\u062A\u0647 \u06CC\u0627 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0634\u0648\u0646\u062F \u0648 \u0645\u0646\u0637\u0642 \u06A9\u0627\u0645\u0644 \u062A\u0639\u0627\u0645\u0644\u0627\u062A/\u062D\u0627\u0644\u0627\u062A \u062E\u0637\u0627/\u062D\u0627\u0644\u0627\u062A \u062E\u0627\u0644\u06CC\\n5) \u062C\u0632\u0626\u06CC\u0627\u062A \u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u0628\u062F\u0648\u0646 \u062D\u0630\u0641 \u0642\u0627\u0628\u0644\u06CC\u062A \u0648 \u0627\u0646\u06CC\u0645\u06CC\u0634\u0646\u200C\u0647\u0627\u06CC \u0647\u062F\u0641\u0645\u0646\u062F\\n6) \u0646\u062D\u0648\u0647 \u062A\u0633\u062A \u0648 \u0631\u0627\u0633\u062A\u06CC\u200C\u0622\u0632\u0645\u0627\u06CC\u06CC \u0646\u0647\u0627\u06CC\u06CC",
          "commitMessage": "feat: concise english commit message",
          "done": false
        }
      ]
    }
  ]
}
3. \u0645\u0642\u062F\u0627\u0631 \`priority\` \u0641\u0642\u0637 \u06CC\u06A9\u06CC \u0627\u0632 \`critical\`, \`high\`, \`medium\`, \`low\` \u0628\u0627\u0634\u062F.
4. \u0647\u0631 \u062E\u0648\u0627\u0633\u062A\u0647 \u0645\u0647\u0645 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631 \`goalRequirements\` \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u0628\u0647 \u06CC\u06A9 \`stageId\` \u0645\u0639\u062A\u0628\u0631 \u062F\u0631 \`phases\` \u0645\u062A\u0635\u0644 \u0628\u0627\u0634\u062F.
5. \u0647\u0631 \u0627\u06CC\u062F\u0647 \u0634\u0645\u0627\u0631\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u062F\u0631 \u06CC\u06A9 \u0645\u0631\u062D\u0644\u0647 \u067E\u0648\u0634\u0634 \u062F\u0627\u062F\u0647 \u0634\u0648\u062F \u0648 \`relatedIdeaNumbers\` \u0648 \`relatedIdeaIds\` \u0648\u0627\u0642\u0639\u06CC \u0622\u0646 \u062B\u0628\u062A \u0634\u0648\u062F.
6. \u062A\u0639\u062F\u0627\u062F \u0641\u0627\u0632\u0647\u0627 \u0648 \u0645\u0631\u0627\u062D\u0644 \u0631\u0627 \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0647 \u0627\u0646\u062F\u0627\u0632\u0647 \u0646\u06CC\u0627\u0632 \u0648\u0627\u0642\u0639\u06CC \u0647\u062F\u0641 \u06A9\u0627\u0631\u0628\u0631 \u062A\u0639\u06CC\u06CC\u0646 \u06A9\u0646 (\u0645\u0639\u0645\u0648\u0644\u0627\u064B \u06F3 \u062A\u0627 \u06F6 \u0641\u0627\u0632 \u0648 \u0647\u0631 \u0641\u0627\u0632 \u06F2 \u062A\u0627 \u06F4 \u0645\u0631\u062D\u0644\u0647 \u0628\u0627\u06A9\u06CC\u0641\u06CC\u062A \u0648 \u0628\u062F\u0648\u0646 \u067E\u0631\u06A9\u0646\u0646\u062F\u0647 \u0627\u0636\u0627\u0641\u0647).`;
    const fullReviewCtx = review ? formatFullReviewContext(review).slice(0, 5e3) : "";
    const monetizationCtx = monetization ? formatMonetizationContext(monetization).slice(0, 2500) : "";
    const backendCtx = backendAnalysis ? formatBackendAnalysisContext(backendAnalysis).slice(0, 2500) : "";
    const designCtx = designReviews ? formatDesignReviewsContext(designReviews).slice(0, 2500) : "";
    const userPrompt = [
      `\u062D\u0627\u0644\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A: ${mode === "update" ? "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0628\u0631 \u0627\u0633\u0627\u0633 \u0647\u062F\u0641 \u0641\u0639\u0644\u06CC \u06A9\u0627\u0631\u0628\u0631 (\u0645\u0631\u0627\u062D\u0644 done: true \u062D\u0641\u0638 \u0648 \u0645\u0631\u0627\u062D\u0644 \u0646\u0627\u062A\u0645\u0627\u0645 \u0645\u062A\u0646\u0627\u0633\u0628 \u0628\u0627 \u0647\u062F\u0641 \u062C\u062F\u06CC\u062F \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u0634\u0648\u0646\u062F)" : isFromScratch ? "\u0633\u0627\u062E\u062A \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u06A9\u0627\u0645\u0644 \u0627\u0632 \u0635\u0641\u0631 \u062A\u0627 \u0635\u062F \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0631 \u0627\u0633\u0627\u0633 \u0647\u062F\u0641 \u0648 \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631" : "\u0633\u0627\u062E\u062A \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u062C\u062F\u06CC\u062F \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0631 \u0627\u0633\u0627\u0633 \u0647\u062F\u0641 \u0648 \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631"}`,
      `### \u0627\u0648\u0644\u0648\u06CC\u062A \u0634\u0645\u0627\u0631\u0647 \u06F1 \u2014 \u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0648 \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0647\u0627\u06CC \u0642\u0637\u0639\u06CC \u06A9\u0627\u0631\u0628\u0631 (\u0645\u0631\u062C\u0639 \u0627\u0635\u0644\u06CC \u06A9\u0644 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647):
${mainGoal.trim() ? mainGoal.trim() : "(\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u062C\u062F\u0627\u06AF\u0627\u0646\u0647 \u0646\u0648\u0634\u062A\u0647 \u0646\u0634\u062F\u0647\u061B \u0627\u0632 \u0627\u0647\u062F\u0627\u0641\u060C \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u0648 \u06AF\u0641\u062A\u06AF\u0648\u0647\u0627 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646)"}`,
      normalizedGoals.length > 0 ? `### \u0627\u0647\u062F\u0627\u0641 \u06A9\u0644\u06CC\u062F\u06CC \u0633\u0627\u062E\u062A\u0627\u0631\u06CC\u0627\u0641\u062A\u0647:
${goalsContext}` : "",
      ideas.trim() ? `### \u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u0648 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u06A9\u0644\u06CC \u06A9\u0627\u0631\u0628\u0631:
${ideas.trim()}` : "",
      structuredIdeasText ? `### \u0644\u06CC\u0633\u062A \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0634\u0645\u0627\u0631\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647 \u06A9\u0627\u0631\u0628\u0631:
${structuredIdeasText}` : "",
      goalChatContext ? `### ${goalChatContext}` : "",
      ideasChatContext ? `### ${ideasChatContext}` : "",
      detectedStack.length > 0 ? `\u0627\u0633\u062A\u06A9 \u062A\u0634\u062E\u06CC\u0635\u200C\u062F\u0627\u062F\u0647\u200C\u0634\u062F\u0647: ${detectedStack.join(", ")}` : "",
      skillsCtx.text ? skillsCtx.text : "",
      isFromScratch ? "\u0648\u0636\u0639\u06CC\u062A \u06A9\u062F: \u0647\u0646\u0648\u0632 \u0647\u06CC\u0686 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F \u2014 \u067E\u0631\u0648\u0698\u0647 \u0627\u0632 \u0635\u0641\u0631 \u0633\u0627\u062E\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F." : `\u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9:
${repoCtx.text}`,
      fullReviewCtx ? `\u0632\u0645\u06CC\u0646\u0647 \u06A9\u0645\u06A9\u06CC \u2014 \u0646\u0642\u062F\u0647\u0627 \u0648 \u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0641\u0639\u0644\u06CC (\u0641\u0642\u0637 \u0627\u06AF\u0631 \u0628\u0627 \u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0647\u0645\u200C\u0631\u0627\u0633\u062A\u0627 \u0647\u0633\u062A\u0646\u062F \u0644\u062D\u0627\u0638 \u0634\u0648\u0646\u062F):
${fullReviewCtx}` : "",
      backendCtx ? `\u0632\u0645\u06CC\u0646\u0647 \u06A9\u0645\u06A9\u06CC \u2014 \u0648\u0636\u0639\u06CC\u062A \u0628\u06A9\u200C\u0627\u0646\u062F \u0648 API:
${backendCtx}` : "",
      designCtx ? `\u0632\u0645\u06CC\u0646\u0647 \u06A9\u0645\u06A9\u06CC \u2014 \u0646\u0642\u062F\u0647\u0627\u06CC \u0637\u0631\u0627\u062D\u06CC \u0648 \u0627\u0633\u062A\u0627\u06CC\u0644:
${designCtx}` : "",
      monetizationCtx ? `\u0632\u0645\u06CC\u0646\u0647 \u06A9\u0645\u06A9\u06CC \u2014 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC (\u0641\u0642\u0637 \u062F\u0631 \u0635\u0648\u0631\u062A \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0647\u062F\u0641 \u06A9\u0627\u0631\u0628\u0631):
${monetizationCtx}` : "",
      currentRoadmap && mode === "update" ? `\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0642\u0628\u0644\u06CC (\u0641\u0642\u0637 \u0645\u0631\u0627\u062D\u0644 done: true \u062D\u0641\u0638 \u0634\u0648\u0646\u062F\u061B \u0628\u0642\u06CC\u0647 \u0631\u0627 \u0645\u0637\u0627\u0628\u0642 \u0647\u062F\u0641 \u0641\u0639\u0644\u06CC \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u06A9\u0646):
${JSON.stringify(currentRoadmap).slice(0, 12e3)}` : ""
    ].filter(Boolean).join("\n\n==================\n\n");
    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [{ role: "user", content: userPrompt }],
      jsonMode: true,
      allowCouncil: true
    });
    const parsed = parseJsonFromAI(raw);
    if (!parsed || !Array.isArray(parsed.phases) || parsed.phases.length === 0) {
      throw new Error("\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u062A\u0648\u0644\u06CC\u062F\u0634\u062F\u0647 \u06A9\u0627\u0645\u0644 \u0646\u0628\u0648\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F.");
    }
    const ideaById = new Map(normalizedIdeas.filter((i) => i.id).map((i) => [i.id, i]));
    const ideaByNum = new Map(normalizedIdeas.map((i) => [i.number, i]));
    const normalizeStageLinks = (stage) => {
      const rawIds = Array.isArray(stage.relatedIdeaIds) ? stage.relatedIdeaIds : [];
      const rawNums = Array.isArray(stage.relatedIdeaNumbers) ? stage.relatedIdeaNumbers : [];
      const linkedNums = /* @__PURE__ */ new Set();
      const linkedIds = /* @__PURE__ */ new Set();
      for (const id of rawIds) {
        const key = String(id || "").trim();
        const found = ideaById.get(key);
        if (found) {
          linkedIds.add(found.id);
          linkedNums.add(found.number);
        }
      }
      for (const n of rawNums) {
        const num = Number(n);
        if (!Number.isInteger(num) || num <= 0) continue;
        const found = ideaByNum.get(num);
        if (found) {
          linkedNums.add(found.number);
          if (found.id) linkedIds.add(found.id);
        }
      }
      return {
        relatedIdeaIds: Array.from(linkedIds),
        relatedIdeaNumbers: Array.from(linkedNums).sort((a, b) => a - b)
      };
    };
    const allowedPriorities = /* @__PURE__ */ new Set(["critical", "high", "medium", "low"]);
    const previouslyDoneIds = /* @__PURE__ */ new Set();
    if (mode === "update" && currentRoadmap && typeof currentRoadmap === "object" && Array.isArray(currentRoadmap.phases)) {
      for (const p of currentRoadmap.phases) {
        if (!p || !Array.isArray(p.stages)) continue;
        for (const s of p.stages) {
          if (s && typeof s === "object" && s.done === true && typeof s.id === "string") {
            previouslyDoneIds.add(String(s.id).trim());
          }
        }
      }
    }
    const usedPhaseIds = /* @__PURE__ */ new Set();
    const usedStageIds = /* @__PURE__ */ new Set();
    const makeUniqueId = (rawId, fallback, used) => {
      const base = typeof rawId === "string" && rawId.trim() ? rawId.trim().slice(0, 80) : fallback;
      let candidate = base;
      let suffix = 2;
      while (used.has(candidate)) {
        candidate = `${base}-${suffix}`;
        suffix += 1;
      }
      used.add(candidate);
      return candidate;
    };
    const sanitizeStringArray = (val, limit = 12) => {
      if (!Array.isArray(val)) return [];
      return val.map((item) => String(item ?? "").trim()).filter(Boolean).slice(0, limit);
    };
    const parsedStack = sanitizeStringArray(parsed.targetStack, 10);
    const finalTargetStack = Array.from(/* @__PURE__ */ new Set([...detectedStack, ...parsedStack])).slice(0, 10);
    const activeSkillsSet = new Set(activeSkillsList);
    const phases = parsed.phases.map((phase, phaseIdx) => {
      const phaseId = makeUniqueId(phase?.id, `phase-${phaseIdx + 1}`, usedPhaseIds);
      const rawStages = Array.isArray(phase?.stages) ? phase.stages : [];
      return {
        id: phaseId,
        title: typeof phase?.title === "string" && phase.title.trim() ? phase.title.trim() : `\u0641\u0627\u0632 ${phaseIdx + 1}`,
        description: typeof phase?.description === "string" ? phase.description.trim() : "",
        stages: rawStages.map((st, stageIdx) => {
          const stageId = makeUniqueId(
            st?.id,
            `stage-${phaseIdx + 1}-${stageIdx + 1}`,
            usedStageIds
          );
          const rawPriority = String(st?.priority || "medium").toLowerCase();
          const priority = allowedPriorities.has(rawPriority) ? rawPriority : "medium";
          const rawTitle = typeof st?.title === "string" ? st.title.trim() : "";
          const validGoalIds = new Set(normalizedGoals.map((g) => g.id));
          const relatedGoalIds = sanitizeStringArray(st?.relatedGoalIds, 10).filter(
            (id) => validGoalIds.has(id)
          );
          const skillsUsed = sanitizeStringArray(st?.skillsUsed, 8).filter(
            (s) => activeSkillsSet.size === 0 || activeSkillsSet.has(s)
          );
          const stackTags = sanitizeStringArray(st?.stackTags, 8);
          return {
            id: stageId,
            title: rawTitle || `\u0645\u0631\u062D\u0644\u0647 ${stageIdx + 1}`,
            description: typeof st?.description === "string" ? st.description.trim() : "",
            priority,
            aiTask: typeof st?.aiTask === "string" ? st.aiTask.trim() : void 0,
            userTask: typeof st?.userTask === "string" ? st.userTask.trim() : void 0,
            stackTags: stackTags.length > 0 ? stackTags : finalTargetStack.slice(0, 4),
            skillsUsed,
            acceptanceCriteria: sanitizeStringArray(st?.acceptanceCriteria, 10),
            targetFiles: sanitizeStringArray(st?.targetFiles, 20),
            prompt: typeof st?.prompt === "string" ? st.prompt.trim() : "",
            commitMessage: typeof st?.commitMessage === "string" && st.commitMessage.trim() ? st.commitMessage.trim().slice(0, 160) : `feat: implement ${stageId}`,
            done: Boolean(st?.done === true || previouslyDoneIds.has(stageId)),
            relatedGoalIds,
            ...normalizeStageLinks(st || {})
          };
        })
      };
    });
    const goalRequirements = sanitizeGoalRequirements(parsed.goalRequirements, usedStageIds);
    const sanitizedRoadmap = {
      summary: typeof parsed.summary === "string" ? parsed.summary.trim() : "",
      visionNotes: typeof parsed.visionNotes === "string" ? parsed.visionNotes.trim() : "",
      targetStack: finalTargetStack,
      activeSkills: activeSkillsList,
      goalRequirements,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      phases
    };
    return NextResponse.json({
      roadmap: sanitizedRoadmap,
      referencedFiles: repoCtx.referencedFiles
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/goal-advisor/route.ts
async function POST12(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const mainGoal = String(body?.mainGoal || "").slice(0, 8e3);
    const repoId = typeof body?.repoId === "string" && body.repoId.trim() ? body.repoId.trim() : void 0;
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 50) : [];
    const roadmap = body?.roadmap || null;
    const history = Array.isArray(body?.history) ? body.history.slice(-10) : [];
    if (history.length === 0) {
      return NextResponse.json({ error: "\u0644\u0637\u0641\u0627\u064B \u067E\u06CC\u0627\u0645 \u062E\u0648\u062F \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." }, { status: 400 });
    }
    const latestUserText = [...history].reverse().find((m) => m.role === "user")?.content || "";
    const repoCtx = await buildCompactRepoContext(repoId, {
      queryText: `${mainGoal} ${latestUserText}`,
      maxSnippets: 8,
      maxCharsPerSnippet: 2800,
      maxTotalChars: 22e3
    });
    const progress = formatProjectProgressSnapshot({
      repoId,
      ideaItems,
      roadmap
    });
    const ideasSummary = formatFullIdeasContext(ideaItems).slice(0, 4e3);
    const systemInstruction = `\u062A\u0648 \u0645\u0634\u0627\u0648\u0631 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u0645\u062D\u0635\u0648\u0644 \u0648 \u0645\u0639\u0645\u0627\u0631 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631 \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0647\u0633\u062A\u06CC.
\u062A\u0648 \u0628\u0647 \u06A9\u0644 \u0633\u0627\u062E\u062A\u0627\u0631 \u067E\u0631\u0648\u0698\u0647 (\u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0644\u0627\u0635\u0647 \u0648 \u06A9\u0645\u200C\u0645\u0635\u0631\u0641 \u062F\u0631 \u062A\u0648\u06A9\u0646) \u062F\u0633\u062A\u0631\u0633\u06CC \u062F\u0627\u0631\u06CC.
\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648 \u0627\u06CC\u0646 \u0627\u0633\u062A \u06A9\u0647 \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631 \u06A9\u0645\u06A9 \u06A9\u0646\u06CC **\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0648\u0628\u200C\u0633\u0627\u06CC\u062A (Main Goal)** \u0631\u0627 \u062E\u06CC\u0644\u06CC \u0634\u0641\u0627\u0641\u060C \u06A9\u0627\u0645\u0644\u060C \u062F\u0642\u06CC\u0642 \u0648 \u0642\u0627\u0628\u0644 \u062A\u0628\u062F\u06CC\u0644 \u0628\u0647 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0628\u0646\u0648\u06CC\u0633\u062F.

\u0642\u0648\u0627\u0646\u06CC\u0646:
1. \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0631\u06AF\u0631\u062F\u0627\u0646 (\u0628\u062F\u0648\u0646 \u0647\u06CC\u0686 \u062A\u0648\u0636\u06CC\u062D \u062E\u0627\u0631\u062C \u0627\u0632 JSON):
{
  "reply": "\u067E\u0627\u0633\u062E \u0635\u0645\u06CC\u0645\u06CC\u060C \u0631\u0648\u0634\u0646 \u0648 \u0645\u0634\u0648\u0631\u062A\u06CC \u0641\u0627\u0631\u0633\u06CC \u0634\u0627\u0645\u0644 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u0627\u062A \u062A\u06A9\u0645\u06CC\u0644\u06CC \u06CC\u0627 \u0633\u0648\u0627\u0644\u0627\u062A \u0645\u0647\u0645 \u0628\u0631\u0627\u06CC \u062F\u0642\u06CC\u0642\u200C\u062A\u0631 \u0634\u062F\u0646 \u0647\u062F\u0641",
  "suggestedMainGoal": "\u0645\u062A\u0646 \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC\u200C\u0634\u062F\u0647\u060C \u06A9\u0627\u0645\u0644\u060C \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0648 \u0622\u0645\u0627\u062F\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0628\u0631\u0627\u06CC \u06A9\u0627\u062F\u0631 \xAB\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0648\u0628\u200C\u0633\u0627\u06CC\u062A\xBB (\u0634\u0627\u0645\u0644: \u0627\u06CC\u0646 \u0633\u0627\u06CC\u062A \u0628\u0631\u0627\u06CC \u06A9\u06CC\u0633\u062A\u060C \u0686\u0647 \u0645\u0634\u06A9\u0644\u06CC \u0631\u0627 \u062D\u0644 \u0645\u06CC\u200C\u06A9\u0646\u062F\u060C \u0648\u06CC\u0698\u06AF\u06CC\u200C\u0647\u0627\u06CC \u06A9\u0644\u06CC\u062F\u06CC\u060C \u0645\u0639\u06CC\u0627\u0631 \u0645\u0648\u0641\u0642\u06CC\u062A \u0648 \u0627\u0648\u0644\u0648\u06CC\u062A\u200C\u0647\u0627\u06CC \u0627\u0635\u0644\u06CC) \u2014 \u06CC\u0627 null \u0627\u06AF\u0631 \u0647\u0646\u0648\u0632 \u0628\u0631\u0627\u06CC \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u0632\u0648\u062F \u0627\u0633\u062A",
  "keyHighlights": ["\u0646\u06A9\u062A\u0647 \u06CC\u0627 \u0627\u0648\u0644\u0648\u06CC\u062A \u0645\u0647\u0645 \u06F1", "\u0646\u06A9\u062A\u0647 \u06CC\u0627 \u0627\u0648\u0644\u0648\u06CC\u062A \u0645\u0647\u0645 \u06F2"]
}
2. \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0647\u062F\u0641 \u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633 \u062E\u0648\u0628\u06CC \u062F\u0627\u0631\u062F\u060C \u0622\u0646 \u0631\u0627 \u062D\u0631\u0641\u0647\u200C\u0627\u06CC\u200C\u062A\u0631\u060C \u0634\u0641\u0627\u0641\u200C\u062A\u0631 \u0648 \u0633\u0627\u062E\u062A\u0627\u0631\u06CC\u0627\u0641\u062A\u0647\u200C\u062A\u0631 \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u06A9\u0646 \u062A\u0627 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0628\u0631 \u0627\u0633\u0627\u0633 \u0622\u0646 \u0639\u0627\u0644\u06CC \u0633\u0627\u062E\u062A\u0647 \u0634\u0648\u062F.
3. \u0627\u06AF\u0631 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0645\u062A\u0635\u0644 \u0627\u0633\u062A\u060C \u0628\u0647 \u0648\u0636\u0639\u06CC\u062A \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647 \u0627\u0633\u062A\u0646\u0627\u062F \u06A9\u0646\u061B \u0627\u06AF\u0631 \u0645\u0633\u062A\u0642\u0644/\u0627\u0632 \u0635\u0641\u0631 \u0627\u0633\u062A\u060C \u0628\u0647 \u0633\u0627\u062E\u062A\u0627\u0631 \u0635\u0641\u0631 \u062A\u0627 \u0635\u062F \u0641\u06A9\u0631 \u06A9\u0646.`;
    const contextMessage = [
      `\u0648\u0636\u0639\u06CC\u062A \u0641\u0639\u0644\u06CC \u067E\u0631\u0648\u0698\u0647:
${progress}`,
      `\u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633 \u0641\u0639\u0644\u06CC \xAB\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0633\u0627\u06CC\u062A\xBB:
${mainGoal || "(\u0647\u0646\u0648\u0632 \u0646\u0648\u0634\u062A\u0647 \u0646\u0634\u062F\u0647)"}`,
      `\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647:
${ideasSummary}`,
      repoCtx.text
    ].join("\n\n");
    const { text: raw, modelsUsed } = await runAITextWithMeta({
      config,
      systemInstruction,
      allowCouncil: true,
      timeoutMs: 45e3,
      messages: [
        { role: "user", content: contextMessage },
        ...history.map((m) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: String(m.content || "").slice(0, 4e3)
        }))
      ],
      jsonMode: true
    });
    const parsed = parseJsonFromAI(raw);
    return NextResponse.json({
      reply: String(parsed.reply || "\u0647\u062F\u0641 \u0628\u0631\u0631\u0633\u06CC \u0634\u062F.").trim(),
      suggestedMainGoal: typeof parsed.suggestedMainGoal === "string" && parsed.suggestedMainGoal.trim() ? parsed.suggestedMainGoal.trim() : null,
      keyHighlights: Array.isArray(parsed.keyHighlights) ? parsed.keyHighlights.map((k) => String(k)).filter(Boolean).slice(0, 6) : [],
      referencedFiles: repoCtx.referencedFiles,
      modelsUsed
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/ideas-chat/route.ts
var VALID_CATEGORIES2 = /* @__PURE__ */ new Set([
  "ui",
  "feature",
  "backend",
  "seo",
  "performance",
  "content",
  "security",
  "monetization",
  "other"
]);
var VALID_PRIORITIES2 = /* @__PURE__ */ new Set(["critical", "high", "medium", "low"]);
async function POST13(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const mainGoal = String(body?.mainGoal || "").slice(0, 6e3);
    const repoId = typeof body?.repoId === "string" && body.repoId.trim() ? body.repoId.trim() : void 0;
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 60) : [];
    const roadmap = body?.roadmap || null;
    const focusSection = String(body?.focusSection || "").slice(0, 120);
    const mode = body?.mode === "propose_ideas" ? "propose_ideas" : "chat";
    const history = Array.isArray(body?.history) ? body.history.slice(-14) : [];
    if (history.length === 0 && mode !== "propose_ideas") {
      return NextResponse.json({ error: "\u0644\u0637\u0641\u0627\u064B \u067E\u06CC\u0627\u0645 \u062E\u0648\u062F \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." }, { status: 400 });
    }
    const latestUserText = [...history].reverse().find((m) => m.role === "user")?.content || "";
    const repoCtx = await buildCompactRepoContext(repoId, {
      queryText: `${focusSection} ${mainGoal} ${latestUserText}`,
      maxSnippets: 10,
      maxCharsPerSnippet: 3e3,
      maxTotalChars: 26e3
    });
    const progress = formatProjectProgressSnapshot({ repoId, ideaItems, roadmap });
    const existingIdeas = formatFullIdeasContext(ideaItems).slice(0, 5e3);
    const systemInstruction = `\u062A\u0648 \u0634\u0631\u06CC\u06A9 \u0627\u06CC\u062F\u0647\u200C\u067E\u0631\u062F\u0627\u0632\u06CC \u0648 \u0645\u0639\u0645\u0627\u0631 \u0627\u0631\u0634\u062F \u0645\u062D\u0635\u0648\u0644 \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0647\u0633\u062A\u06CC.
\u062A\u0648 \u0628\u0647 \u06A9\u0644 \u0633\u0627\u062E\u062A\u0627\u0631 \u067E\u0631\u0648\u0698\u0647 (\u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0644\u0627\u0635\u0647 \u0648 \u06A9\u0645\u200C\u0645\u0635\u0631\u0641 \u062F\u0631 \u062A\u0648\u06A9\u0646) \u062F\u0633\u062A\u0631\u0633\u06CC \u062F\u0627\u0631\u06CC.
\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648 \u06A9\u0645\u06A9 \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631 \u0628\u0631\u0627\u06CC \u0627\u06CC\u062F\u0647\u200C\u067E\u0631\u062F\u0627\u0632\u06CC \u0647\u0648\u0634\u0645\u0646\u062F\u0627\u0646\u0647 \u062F\u0631\u0628\u0627\u0631\u0647 **\u0647\u0631 \u0628\u062E\u0634 \u0627\u0632 \u0633\u0627\u06CC\u062A** \u0648 \u0627\u0631\u0627\u0626\u0647 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u0647\u0627\u06CC \u062A\u0627\u0632\u0647 \u0627\u0633\u062A \u06A9\u0647 \u062F\u0631 \xAB\u0635\u0646\u062F\u0648\u0642 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC\xBB \u0642\u0631\u0627\u0631 \u0645\u06CC\u200C\u06AF\u06CC\u0631\u0646\u062F.

\u0642\u0648\u0627\u0646\u06CC\u0646 \u062E\u0631\u0648\u062C\u06CC:
1. \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0631\u06AF\u0631\u062F\u0627\u0646 (\u0628\u062F\u0648\u0646 \u0645\u062A\u0646 \u0627\u0636\u0627\u0641\u0647 \u0628\u06CC\u0631\u0648\u0646 \u0627\u0632 JSON):
{
  "reply": "\u067E\u0627\u0633\u062E \u0641\u0627\u0631\u0633\u06CC \u0635\u0645\u06CC\u0645\u06CC\u060C \u062F\u0642\u06CC\u0642 \u0648 \u06A9\u0627\u0631\u0628\u0631\u062F\u06CC",
  "suggestedIdeas": [
    {
      "title": "\u0639\u0646\u0648\u0627\u0646 \u06A9\u0648\u062A\u0627\u0647 \u0648 \u062C\u0630\u0627\u0628 \u0627\u06CC\u062F\u0647",
      "description": "\u062A\u0648\u0636\u06CC\u062D \u062F\u0642\u06CC\u0642 \u0648 \u0639\u0645\u0644\u06CC \u06A9\u0647 \u0627\u06CC\u0646 \u0627\u06CC\u062F\u0647 \u0686\u0647 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0627\u06CC\u062C\u0627\u062F \u0645\u06CC\u200C\u06A9\u0646\u062F",
      "reason": "\u0686\u0631\u0627 \u0647\u0645\u06CC\u0646 \u0627\u0644\u0627\u0646 \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0648 \u0647\u062F\u0641 \u0627\u0635\u0644\u06CC\u200C\u0627\u0634 \u0627\u0631\u0632\u0634\u0645\u0646\u062F \u0627\u0633\u062A",
      "priority": "critical | high | medium | low",
      "category": "ui | feature | backend | seo | performance | content | security | monetization | other",
      "targetSection": "\u0646\u0627\u0645 \u0628\u062E\u0634 \u0647\u062F\u0641 \u062F\u0631 \u0633\u0627\u06CC\u062A (\u0645\u062B\u0644\u0627\u064B \u0647\u062F\u0631\u060C \u0633\u0628\u062F \u062E\u0631\u06CC\u062F\u060C \u0633\u0626\u0648\u060C \u062F\u0627\u0634\u0628\u0648\u0631\u062F...)",
      "targetFiles": ["\u0645\u0633\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644 \u06CC\u0627 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC"],
      "commitMessage": "feat: concise english commit message",
      "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u0622\u0645\u0627\u062F\u0647 \u0648 \u062F\u0642\u06CC\u0642 \u0628\u0631\u0627\u06CC \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0627\u06CC\u0646 \u0627\u06CC\u062F\u0647"
    }
  ]
}
2. \u0647\u06CC\u0686 \u0627\u06CC\u062F\u0647\u200C\u0627\u06CC \u06A9\u0647 \u062A\u06A9\u0631\u0627\u0631\u06CC \u0628\u0627\u0634\u062F \u0628\u0627 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0641\u0639\u0644\u06CC \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0646\u062F\u0647.
3. \u062F\u0631 \u062D\u0627\u0644\u062A \u0639\u0627\u062F\u06CC \u06AF\u0641\u062A\u06AF\u0648 \u0627\u06AF\u0631 \u0627\u06CC\u062F\u0647 \u062C\u062F\u06CC\u062F\u06CC \u0628\u0647 \u0630\u0647\u0646\u062A \u0631\u0633\u06CC\u062F \u06F1 \u062A\u0627 \u06F3 \u0627\u06CC\u062F\u0647 \u062E\u0644\u0627\u0642\u0627\u0646\u0647 \u062F\u0631 \`suggestedIdeas\` \u0628\u06AF\u0630\u0627\u0631\u061B \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u06CC\u062F\u0647\u200C\u067E\u0631\u062F\u0627\u0632\u06CC \u06A9\u0631\u062F \u06F3 \u062A\u0627 \u06F5 \u0627\u06CC\u062F\u0647 \u0639\u0627\u0644\u06CC \u0648 \u0645\u062A\u0646\u0648\u0639 \u0628\u0633\u0627\u0632.
4. \u0628\u0631\u0627\u06CC \u0647\u0631 \u0627\u06CC\u062F\u0647 \u067E\u0631\u0627\u0645\u067E\u062A \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0648 \u0627\u062C\u0631\u0627\u06CC\u06CC \u0628\u0646\u0648\u06CC\u0633.`;
    const contextBlock = [
      `\u0648\u0636\u0639\u06CC\u062A \u067E\u0631\u0648\u0698\u0647:
${progress}`,
      mainGoal ? `\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0648\u0628\u200C\u0633\u0627\u06CC\u062A:
${mainGoal}` : "",
      focusSection ? `\u062A\u0645\u0631\u06A9\u0632 \u0641\u0639\u0644\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0631\u0648\u06CC \u0628\u062E\u0634: ${focusSection}` : "",
      `\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0641\u0639\u0644\u06CC (\u062A\u06A9\u0631\u0627\u0631 \u0646\u06A9\u0646):
${existingIdeas}`,
      repoCtx.text
    ].filter(Boolean).join("\n\n");
    const userMessages = history.length > 0 ? [
      { role: "user", content: contextBlock },
      ...history.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").slice(0, 4e3)
      }))
    ] : [
      {
        role: "user",
        content: `${contextBlock}

\u0644\u0637\u0641\u0627\u064B \u0628\u0631 \u0627\u0633\u0627\u0633 \u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0633\u0627\u06CC\u062A \u0648 \u0648\u0636\u0639\u06CC\u062A \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647\u060C \u06F3 \u062A\u0627 \u06F5 \u0627\u06CC\u062F\u0647 \u062E\u0644\u0627\u0642\u0627\u0646\u0647 \u0648 \u0628\u0627\u0627\u0631\u0632\u0634 \u0628\u0631\u0627\u06CC \u0628\u0647\u062A\u0631 \u0634\u062F\u0646 \u0627\u06CC\u0646 \u0648\u0628\u200C\u0633\u0627\u06CC\u062A \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0628\u062F\u0647${focusSection ? ` (\u0628\u0627 \u062A\u0645\u0631\u06A9\u0632 \u0631\u0648\u06CC \u0628\u062E\u0634 \xAB${focusSection}\xBB)` : ""}.`
      }
    ];
    const { text: raw, modelsUsed } = await runAITextWithMeta({
      config,
      systemInstruction,
      messages: userMessages,
      jsonMode: true,
      allowCouncil: true,
      timeoutMs: 45e3
    });
    const parsed = parseJsonFromAI(raw);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const suggestedIdeas = (Array.isArray(parsed.suggestedIdeas) ? parsed.suggestedIdeas : []).slice(0, 6).map((item, idx) => {
      const title = String(item?.title || "").trim();
      if (!title) return null;
      const rawPri = String(item?.priority || "medium").toLowerCase();
      const rawCat = String(item?.category || "feature").toLowerCase();
      return {
        id: `ai_idea_${Date.now().toString(36)}_${idx}`,
        title: title.slice(0, 140),
        description: String(item?.description || "").trim().slice(0, 1200),
        reason: String(item?.reason || "").trim().slice(0, 600),
        priority: VALID_PRIORITIES2.has(rawPri) ? rawPri : "medium",
        category: VALID_CATEGORIES2.has(rawCat) ? rawCat : "feature",
        targetSection: String(item?.targetSection || focusSection || "").trim().slice(0, 80) || void 0,
        targetFiles: Array.isArray(item?.targetFiles) ? item.targetFiles.map((f) => String(f ?? "").trim()).filter(Boolean).slice(0, 8) : [],
        commitMessage: String(item?.commitMessage || "feat: add new improvement").trim().slice(0, 120),
        prompt: String(item?.prompt || "").trim().slice(0, 6e3),
        createdAt: now
      };
    }).filter(Boolean);
    return NextResponse.json({
      reply: String(parsed.reply || "\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u062C\u062F\u06CC\u062F \u0622\u0645\u0627\u062F\u0647 \u0634\u062F\u0646\u062F.").trim(),
      suggestedIdeas,
      referencedFiles: repoCtx.referencedFiles,
      modelsUsed
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/launch-guide/route.ts
import fs7 from "node:fs/promises";
import path7 from "node:path";
var SECTION_ORDER = [
  { id: "localRun", fallbackTitle: "\u0627\u062C\u0631\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \u0631\u0648\u06CC \u06A9\u0627\u0645\u067E\u06CC\u0648\u062A\u0631 \u062E\u0648\u062F\u062A" },
  { id: "github", fallbackTitle: "\u0627\u062A\u0635\u0627\u0644 \u0648 \u0622\u067E\u0644\u0648\u062F \u0631\u0648\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628" },
  { id: "deploy", fallbackTitle: "\u062F\u067E\u0644\u0648\u06CC \u0648 \u0627\u0646\u062A\u0634\u0627\u0631 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 (\u0645\u062B\u0644 Vercel)" },
  { id: "goLive", fallbackTitle: "\u062C\u0647\u0627\u0646\u06CC\u200C\u06A9\u0631\u062F\u0646 \u0633\u0627\u06CC\u062A\u060C \u062F\u0627\u0645\u0646\u0647 \u0648 SSL" },
  { id: "backend", fallbackTitle: "\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0628\u06A9\u200C\u0627\u0646\u062F\u060C \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0648 API" },
  { id: "media", fallbackTitle: "\u0630\u062E\u06CC\u0631\u0647\u060C \u0627\u062A\u0635\u0627\u0644 \u0648 \u0646\u0645\u0627\u06CC\u0634 \u0639\u06A9\u0633 \u0648 \u0641\u06CC\u0644\u0645 (\u062F\u0631 \u0645\u0642\u06CC\u0627\u0633 \u0628\u0627\u0644\u0627)" }
];
async function readTextIfExists(filePath, limit = 8e3) {
  try {
    const raw = await fs7.readFile(filePath, "utf-8");
    return raw.slice(0, limit);
  } catch {
    return "";
  }
}
function extractEnvVarNames(text) {
  const names = /* @__PURE__ */ new Set();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^([A-Z][A-Z0-9_]{1,63})\s*=/);
    if (match) names.add(match[1]);
  }
  return Array.from(names).slice(0, 30);
}
function extractProcessEnvRefs(text) {
  const names = /* @__PURE__ */ new Set();
  const re = /\b(?:process\.env|import\.meta\.env)\.([A-Z][A-Z0-9_]{1,63})\b/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    if (match[1] !== "NODE_ENV") names.add(match[1]);
  }
  return Array.from(names).slice(0, 30);
}
async function inspectRepoFacts(repoId) {
  if (!repoId) {
    return {
      exists: false,
      packageJsonRaw: "",
      scripts: {},
      hasGit: false,
      hasEnvExample: false,
      envVarNames: [],
      hasVercelConfig: false,
      hasNetlifyConfig: false,
      hasDockerfile: false
    };
  }
  try {
    const repoDir = resolveSafeRepoDir(repoId);
    const packageJsonRaw = await readTextIfExists(path7.join(repoDir, "package.json"), 8e3);
    let scripts = {};
    if (packageJsonRaw) {
      try {
        const parsed = JSON.parse(packageJsonRaw);
        scripts = parsed.scripts && typeof parsed.scripts === "object" ? parsed.scripts : {};
      } catch {
        scripts = {};
      }
    }
    const envExample = await readTextIfExists(path7.join(repoDir, ".env.example"), 6e3) || await readTextIfExists(path7.join(repoDir, ".env.local.example"), 6e3);
    const envVarNames = extractEnvVarNames(envExample);
    const checkExists = async (name) => fs7.access(path7.join(repoDir, name)).then(() => true).catch(() => false);
    return {
      exists: true,
      packageJsonRaw,
      scripts,
      hasGit: await checkExists(".git"),
      hasEnvExample: Boolean(envExample),
      envVarNames,
      hasVercelConfig: await checkExists("vercel.json"),
      hasNetlifyConfig: await checkExists("netlify.toml"),
      hasDockerfile: await checkExists("Dockerfile")
    };
  } catch {
    return {
      exists: false,
      packageJsonRaw: "",
      scripts: {},
      hasGit: false,
      hasEnvExample: false,
      envVarNames: [],
      hasVercelConfig: false,
      hasNetlifyConfig: false,
      hasDockerfile: false
    };
  }
}
async function POST14(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const repoId = typeof body?.repoId === "string" && body.repoId.trim() ? body.repoId.trim() : void 0;
    const repoUrl = String(body?.repoUrl || "").slice(0, 300);
    const mainGoal = String(body?.mainGoal || "").slice(0, 6e3);
    const codeReadyPercent = Math.max(0, Math.min(100, Number(body?.codeReadyPercent) || 0));
    const doneStagesCount = Math.max(0, Number(body?.doneStagesCount) || 0);
    const totalStagesCount = Math.max(0, Number(body?.totalStagesCount) || 0);
    const backendAnalysis = body?.backendAnalysis || null;
    const targetStackInput = Array.isArray(body?.targetStack) ? body.targetStack.map((x) => String(x || "").trim()).filter(Boolean) : [];
    const repoCtx = repoId ? await buildRepoContext(repoId, {
      queryText: "package.json next.config vite.config vercel.json env api database backend server auth",
      deep: true,
      provider: config.provider,
      autoSync: false
    }) : { text: "", referencedFiles: [], missing: false };
    if (repoId && repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u067E\u0631\u0648\u0698\u0647 \u0631\u0627 \u0628\u0627\u0632 \u06CC\u0627 \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const facts = await inspectRepoFacts(repoId);
    const envRefsFromCode = extractProcessEnvRefs(repoCtx.text);
    const allEnvNames = Array.from(/* @__PURE__ */ new Set([...facts.envVarNames, ...envRefsFromCode])).slice(0, 25);
    const detectedStack = detectProjectStack({
      userText: [projectName, mainGoal, ...targetStackInput].join("\n"),
      repoText: `${facts.packageJsonRaw}
${repoCtx.text}`,
      referencedFiles: repoCtx.referencedFiles,
      backendStack: Array.isArray(backendAnalysis?.stack) ? backendAnalysis.stack : void 0
    });
    const backendCtx = backendAnalysis ? formatBackendAnalysisContext(backendAnalysis).slice(0, 3e3) : "";
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0645\u0647\u0646\u062F\u0633 \u0627\u0631\u0634\u062F DevOps \u0648 \u0645\u0631\u0628\u06CC \u062E\u06CC\u0644\u06CC \u0635\u0628\u0648\u0631 \u0648 \u0633\u0627\u062F\u0647 \u0628\u0631\u0627\u06CC \u0627\u0641\u0631\u0627\u062F \u06A9\u0627\u0645\u0644\u0627\u064B \u0645\u0628\u062A\u062F\u06CC \u0647\u0633\u062A\u06CC.
\u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u062A\u0648: **\u06A9\u062F\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0631\u0627 \u062F\u0642\u06CC\u0642 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC** \u0648 \u06CC\u06A9 \u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u06A9\u0627\u0645\u0644\u060C \u062F\u0642\u06CC\u0642 \u0648 \u0642\u062F\u0645\u200C\u0628\u0647\u200C\u0642\u062F\u0645 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC \u0633\u0627\u062F\u0647 \u0628\u0646\u0648\u06CC\u0633\u06CC \u06A9\u0647 \u06A9\u0627\u0631\u0628\u0631 \u0628\u0639\u062F \u0627\u0632 \u0622\u0645\u0627\u062F\u0647 \u0634\u062F\u0646 \u06A9\u062F\u0647\u0627 \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u062F\u0627\u0646\u062F:
1. \u0686\u0637\u0648\u0631 \u067E\u0631\u0648\u0698\u0647 \u0631\u0627 \u0631\u0648\u06CC \u06A9\u0627\u0645\u067E\u06CC\u0648\u062A\u0631 \u062E\u0648\u062F\u0634 \u0627\u062C\u0631\u0627 \u06A9\u0646\u062F (\`localRun\`)
2. \u0686\u0637\u0648\u0631 \u067E\u0631\u0648\u0698\u0647 \u0631\u0627 \u0628\u0647 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0648\u0635\u0644 \u0648 \u0622\u067E\u0644\u0648\u062F \u06A9\u0646\u062F (\`github\`)
3. \u0686\u0637\u0648\u0631 \u067E\u0631\u0648\u0698\u0647 \u0631\u0627 \u0631\u0648\u06CC Vercel \u06CC\u0627 \u0628\u0647\u062A\u0631\u06CC\u0646 \u067E\u0644\u062A\u0641\u0631\u0645 \u0631\u0627\u06CC\u06AF\u0627\u0646 \u0645\u062A\u0646\u0627\u0633\u0628 \u0628\u0627 \u0647\u0645\u06CC\u0646 \u0627\u0633\u062A\u06A9 \u062F\u067E\u0644\u0648\u06CC \u06A9\u0646\u062F (\`deploy\`)
4. \u0686\u0637\u0648\u0631 \u0633\u0627\u06CC\u062A \u0631\u0627 \u062C\u0647\u0627\u0646\u06CC \u06A9\u0646\u062F (\u062F\u0627\u0645\u0646\u0647 \u0627\u062E\u062A\u0635\u0627\u0635\u06CC\u060C \u062A\u0646\u0638\u06CC\u0645\u0627\u062A DNS\u060C SSL \u0631\u0627\u06CC\u06AF\u0627\u0646\u060C \u0628\u0631\u0631\u0633\u06CC \u0646\u0647\u0627\u06CC\u06CC \u0645\u0648\u0628\u0627\u06CC\u0644/\u062F\u0633\u06A9\u062A\u0627\u067E \u0648 \u0633\u0626\u0648 \u067E\u0627\u06CC\u0647) (\`goLive\`)
5. \u0686\u0637\u0648\u0631 \u0628\u0647 \u0628\u06A9\u200C\u0627\u0646\u062F\u060C \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633\u060C \u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u06CC\u0627 API \u0648\u0635\u0644 \u0634\u0648\u062F (\`backend\`) \u2014 **\u0641\u0642\u0637 \u0628\u0631 \u0627\u0633\u0627\u0633 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC!** \u0627\u06AF\u0631 \u067E\u0631\u0648\u0698\u0647 \u06A9\u0627\u0645\u0644\u0627\u064B \u06A9\u0644\u0627\u06CC\u0646\u062A\u200C\u0633\u0627\u06CC\u062F \u0627\u0633\u062A \u0648 \u0647\u06CC\u0686 \u0628\u06A9\u200C\u0627\u0646\u062F\u06CC \u0646\u062F\u0627\u0631\u062F\u060C \u0635\u0631\u06CC\u062D \u0648 \u0634\u0641\u0627\u0641 \u0628\u06AF\u0648 \xAB\u0627\u0644\u0627\u0646 \u0628\u0647 \u0628\u06A9\u200C\u0627\u0646\u062F \u0646\u06CC\u0627\u0632\u06CC \u0646\u06CC\u0633\u062A \u0648 \u0647\u0645\u0647 \u0686\u06CC\u0632 \u062F\u0627\u062E\u0644 \u0645\u0631\u0648\u0631\u06AF\u0631 \u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F\xBB \u0648 \u06A9\u0648\u062A\u0627\u0647 \u0628\u06AF\u0648 \u0627\u06AF\u0631 \u0631\u0648\u0632\u06CC \u062E\u0648\u0627\u0633\u062A \u0627\u0636\u0627\u0641\u0647 \u06A9\u0646\u062F \u0627\u0632 \u0686\u0647 \u0633\u0631\u0648\u06CC\u0633\u06CC \u0634\u0631\u0648\u0639 \u06A9\u0646\u062F.
6. \u0686\u0637\u0648\u0631 \u0639\u06A9\u0633\u200C\u0647\u0627\u060C \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0648 \u0628\u0647\u200C\u062E\u0635\u0648\u0635 **\u0641\u06CC\u0644\u0645\u200C\u0647\u0627 \u0648 \u0633\u0631\u06CC\u0627\u0644\u200C\u0647\u0627 (\u062D\u062A\u06CC \u062F\u0631 \u0645\u0642\u06CC\u0627\u0633 \u0647\u0632\u0627\u0631\u0627\u0646 \u0641\u0627\u06CC\u0644)** \u0631\u0627 \u0630\u062E\u06CC\u0631\u0647\u060C \u0628\u0647 \u0633\u0627\u06CC\u062A \u0648\u0635\u0644 \u0648 \u0631\u0648\u0627\u0646 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0647\u062F (\`media\`):
   - \u0628\u0627 \u0632\u0628\u0627\u0646 \u062E\u06CC\u0644\u06CC \u0633\u0627\u062F\u0647 \u062A\u0648\u0636\u06CC\u062D \u0628\u062F\u0647 \u0686\u0631\u0627 **\u0647\u0631\u06AF\u0632** \u0646\u0628\u0627\u06CC\u062F \u0639\u06A9\u0633/\u0641\u06CC\u0644\u0645 \u062D\u062C\u06CC\u0645 \u0631\u0627 \u062F\u0627\u062E\u0644 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628\u060C \u067E\u0648\u0634\u0647 \u06A9\u062F \u06CC\u0627 \u0645\u0633\u062A\u0642\u06CC\u0645 \u062F\u0627\u062E\u0644 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u06AF\u0630\u0627\u0634\u062A.
   - \u0628\u0631\u0627\u06CC **\u0639\u06A9\u0633 \u0648 \u067E\u0648\u0633\u062A\u0631**: \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627\u06CC \u0645\u0646\u0627\u0633\u0628 \u0645\u062B\u0644 Cloudflare R2 (\u0628\u062F\u0648\u0646 \u0647\u0632\u06CC\u0646\u0647 \u062A\u0631\u0627\u0641\u06CC\u06A9 \u062E\u0631\u0648\u062C\u06CC)\u060C S3 / \u0622\u0631\u0648\u0627\u0646\u060C Cloudinary \u06CC\u0627 Supabase Storage + \u0628\u0647\u06CC\u0646\u0647\u200C\u0633\u0627\u0632\u06CC WebP/AVIF \u0648 lazy loading.
   - \u0628\u0631\u0627\u06CC **\u0647\u0632\u0627\u0631\u0627\u0646 \u0641\u06CC\u0644\u0645 \u0648 \u0633\u0631\u06CC\u0627\u0644 / \u0648\u06CC\u062F\u06CC\u0648\u06CC \u062D\u062C\u06CC\u0645**: \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627\u06CC \u0627\u0633\u062A\u0631\u06CC\u0645 \u0648 VOD \u0645\u062B\u0644 Bunny Stream\u060C Cloudflare Stream\u060C \u0622\u0631\u0648\u0627\u0646 \u0648\u06CC\u062F\u06CC\u0648\u060C Mux \u06CC\u0627 Cloudflare R2 + CDN \u0628\u0627 \u0641\u0631\u0645\u062A \u0627\u0633\u062A\u0631\u06CC\u0645 **HLS (\`.m3u8\`)** \u062A\u0627 \u0641\u06CC\u0644\u0645 \u0628\u0627 \u06A9\u06CC\u0641\u06CC\u062A \u062A\u0637\u0628\u06CC\u0642\u06CC \u0648 \u0628\u062F\u0648\u0646 \u0642\u0637\u0639\u06CC \u067E\u062E\u0634 \u0634\u0648\u062F \u0648 \u0647\u0632\u06CC\u0646\u0647 \u067E\u0647\u0646\u0627\u06CC \u0628\u0627\u0646\u062F \u0645\u0646\u0641\u062C\u0631 \u0646\u0634\u0648\u062F.
   - \u0686\u0637\u0648\u0631 **\u0641\u0642\u0637 \u0644\u06CC\u0646\u06A9 (URL) \u0648 \u0645\u0634\u062E\u0635\u0627\u062A** (\u0639\u0646\u0648\u0627\u0646\u060C \u067E\u0648\u0633\u062A\u0631\u060C \u0645\u062F\u062A \u0632\u0645\u0627\u0646\u060C \u0632\u06CC\u0631\u0646\u0648\u06CC\u0633\u060C \u06A9\u06CC\u0641\u06CC\u062A\u200C\u0647\u0627) \u0631\u0627 \u062F\u0631 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0630\u062E\u06CC\u0631\u0647 \u06A9\u0646\u062F\u060C \u0622\u067E\u0644\u0648\u062F \u0627\u0645\u0646 \u0631\u0627 \u0628\u0627 Presigned/Signed URL \u0628\u0647 \u0633\u0627\u06CC\u062A \u0648\u0635\u0644 \u06A9\u0646\u062F (\u0628\u062F\u0648\u0646 \u0641\u0634\u0627\u0631 \u0628\u0647 \u0633\u0631\u0648\u0631 \u0627\u0635\u0644\u06CC \u0633\u0627\u06CC\u062A)\u060C \u0648 \u062F\u0631 \u0641\u0631\u0627\u0646\u062A\u200C\u0627\u0646\u062F \u0628\u0627 \u062A\u06AF \u0628\u0647\u06CC\u0646\u0647 \u0639\u06A9\u0633\u060C \u0635\u0641\u062D\u0647\u200C\u0628\u0646\u062F\u06CC/\u0627\u0633\u06A9\u0631\u0648\u0644 \u0628\u06CC\u200C\u0646\u0647\u0627\u06CC\u062A (\u0628\u0631\u0627\u06CC \u0647\u0632\u0627\u0631\u0627\u0646 \u0622\u06CC\u062A\u0645) \u0648 \u067E\u0644\u06CC\u0631 HLS (\u0645\u062B\u0644 \`hls.js\` \u06CC\u0627 Vidstack) \u0646\u0645\u0627\u06CC\u0634 \u062F\u0647\u062F.
   - \u0645\u062A\u063A\u06CC\u0631\u0647\u0627\u06CC \u0645\u062D\u06CC\u0637\u06CC \u0631\u0627\u06CC\u062C \u0644\u0627\u0632\u0645 \u0628\u0631\u0627\u06CC \u0627\u062A\u0635\u0627\u0644 \u0645\u062F\u06CC\u0627 \u0631\u0627 \u0641\u0642\u0637 \u0628\u0647 \u0634\u06A9\u0644 \u0646\u0627\u0645 (\u0628\u062F\u0648\u0646 \u06A9\u0644\u06CC\u062F \u062C\u0639\u0644\u06CC) \u062A\u0648\u0636\u06CC\u062D \u0628\u062F\u0647.

\u0642\u0648\u0627\u0646\u06CC\u0646 \u0627\u06A9\u06CC\u062F:
- **\u0647\u0631 \u062F\u0633\u062A\u0648\u0631 \u062A\u0631\u0645\u06CC\u0646\u0627\u0644 (\`command\`) \u0631\u0627 \u062F\u0642\u06CC\u0642\u0627\u064B \u0645\u0637\u0627\u0628\u0642 \`package.json\` \u0648 \u0627\u0633\u062A\u06A9 \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647 \u0628\u0646\u0648\u06CC\u0633** (\u0647\u0631\u06AF\u0632 \u062F\u0633\u062A\u0648\u0631 \u0633\u0627\u062E\u062A\u06AF\u06CC \u06CC\u0627 \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A\u06CC \u06A9\u0647 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F \u0646\u0646\u0648\u06CC\u0633!).
- \u0647\u06CC\u0686 \u0645\u0642\u062F\u0627\u0631 \u0633\u06A9\u0631\u062A/\u06A9\u0644\u06CC\u062F \u0648\u0627\u0642\u0639\u06CC \u062A\u0648\u0644\u06CC\u062F \u0646\u06A9\u0646\u061B \u0641\u0642\u0637 \u0646\u0627\u0645 \u0645\u062A\u063A\u06CC\u0631 \u0645\u062D\u06CC\u0637\u06CC (\u0645\u062B\u0644 \`DATABASE_URL\`) \u0648 \u062A\u0648\u0636\u06CC\u062D \u0633\u0627\u062F\u0647 \u06A9\u0647 \u06A9\u0627\u0631\u0628\u0631 \u0627\u0632 \u06A9\u062C\u0627 \u0628\u06AF\u06CC\u0631\u062F.
- \u0644\u062D\u0646 \u0628\u0633\u06CC\u0627\u0631 \u0633\u0627\u062F\u0647\u060C \u062F\u0648\u0633\u062A\u0627\u0646\u0647 \u0648 \u0642\u0627\u0628\u0644\u200C\u0641\u0647\u0645 \u0628\u0631\u0627\u06CC \u06A9\u0633\u06CC \u06A9\u0647 **\u0647\u06CC\u0686 \u062A\u062C\u0631\u0628\u0647\u200C\u0627\u06CC \u062F\u0631 \u062A\u0631\u0645\u06CC\u0646\u0627\u0644\u060C \u06AF\u06CC\u062A\u060C \u062F\u067E\u0644\u0648\u06CC \u06CC\u0627 \u0628\u06A9\u200C\u0627\u0646\u062F \u0646\u062F\u0627\u0631\u062F**! \u0647\u0631 \u0645\u0631\u062D\u0644\u0647 \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u06AF\u0648\u06CC\u062F \xAB\u06A9\u062C\u0627 \u06A9\u0644\u06CC\u06A9 \u06A9\u0646\u06CC\xBB \u06CC\u0627 \xAB\u0686\u0647 \u062F\u0633\u062A\u0648\u0631\u06CC \u0631\u0627 \u06A9\u067E\u06CC \u0648 \u0627\u062C\u0631\u0627 \u06A9\u0646\u06CC\xBB.
- \u062F\u0631 \`sections\` \u062F\u0642\u06CC\u0642\u0627\u064B \u0627\u06CC\u0646 \u06F6 \`id\` \u0631\u0627 \u0628\u0627 \u0647\u0645\u06CC\u0646 \u062A\u0631\u062A\u06CC\u0628 \u0628\u0631\u06AF\u0631\u062F\u0627\u0646: \`localRun\`, \`github\`, \`deploy\`, \`goLive\`, \`backend\`, \`media\`.
- \u062E\u0631\u0648\u062C\u06CC \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F (\u0628\u062F\u0648\u0646 \u062A\u0648\u0636\u06CC\u062D \u0627\u0636\u0627\u0641\u0647 \u0628\u06CC\u0631\u0648\u0646 \u0627\u0632 JSON):
{
  "readyLabel": "\u0648\u0636\u0639\u06CC\u062A \u06A9\u0648\u062A\u0627\u0647 \u0645\u062B\u0644: \u0622\u0645\u0627\u062F\u0647 \u0627\u062C\u0631\u0627 \u0648 \u0627\u0646\u062A\u0634\u0627\u0631 \u0631\u0648\u06CC Vercel",
  "summary": "\u062A\u062D\u0644\u06CC\u0644 \u0634\u0641\u0627\u0641 \u0641\u0627\u0631\u0633\u06CC \u0627\u0632 \u0648\u0636\u0639\u06CC\u062A \u0648\u0627\u0642\u0639\u06CC \u06A9\u062F\u0647\u0627\u06CC \u0627\u0644\u0627\u0646 \u067E\u0631\u0648\u0698\u0647 (\u0641\u0631\u06CC\u0645\u200C\u0648\u0631\u06A9\u060C \u0648\u062C\u0648\u062F \u06CC\u0627 \u0646\u0628\u0648\u062F \u0628\u06A9\u200C\u0627\u0646\u062F\u060C \u0645\u062A\u063A\u06CC\u0631\u0647\u0627\u06CC \u0645\u062D\u06CC\u0637\u06CC\u060C \u0648 \u0645\u06CC\u0632\u0627\u0646 \u0622\u0645\u0627\u062F\u06AF\u06CC \u0628\u0631\u0627\u06CC \u0627\u0646\u062A\u0634\u0627\u0631)",
  "hasBackend": false,
  "envVars": [
    {
      "name": "ENV_VAR_NAME",
      "description": "\u0627\u06CC\u0646 \u0645\u062A\u063A\u06CC\u0631 \u0686\u06CC\u0647 \u0648 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0642\u06CC\u0642\u0627\u064B \u0627\u0632 \u06A9\u062C\u0627 \u0628\u0627\u06CC\u062F \u0628\u06AF\u06CC\u0631\u062A\u0634",
      "required": true
    }
  ],
  "sections": [
    {
      "id": "localRun",
      "title": "\u0627\u062C\u0631\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \u0631\u0648\u06CC \u06A9\u0627\u0645\u067E\u06CC\u0648\u062A\u0631 \u062E\u0648\u062F\u062A",
      "summary": "\u062A\u0648\u0636\u06CC\u062D \u06F1 \u062C\u0645\u0644\u0647\u200C\u0627\u06CC \u0633\u0627\u062F\u0647",
      "needed": true,
      "statusLabel": "\u0636\u0631\u0648\u0631\u06CC",
      "steps": [
        {
          "title": "\u0639\u0646\u0648\u0627\u0646 \u06A9\u0648\u062A\u0627\u0647 \u0642\u062F\u0645",
          "detail": "\u062A\u0648\u0636\u06CC\u062D \u062E\u06CC\u0644\u06CC \u0633\u0627\u062F\u0647 \u0648 \u062F\u0642\u06CC\u0642 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC",
          "command": "npm install"
        }
      ],
      "tips": ["\u0646\u06A9\u062A\u0647 \u06A9\u0648\u062A\u0627\u0647 \u062F\u0631 \u0635\u0648\u0631\u062A \u0628\u0631\u0648\u0632 \u062E\u0637\u0627\u06CC \u0631\u0627\u06CC\u062C"]
    }
  ]
}`;
    const userPrompt = [
      `\u0646\u0627\u0645 \u067E\u0631\u0648\u0698\u0647: ${projectName}`,
      `\u067E\u06CC\u0634\u0631\u0641\u062A \u0645\u0631\u0627\u062D\u0644 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647: ${doneStagesCount}/${totalStagesCount} (${codeReadyPercent}%)`,
      mainGoal.trim() ? `\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u067E\u0631\u0648\u0698\u0647:
${mainGoal.trim().slice(0, 2e3)}` : "",
      detectedStack.length > 0 ? `\u0627\u0633\u062A\u06A9 \u0648\u0627\u0642\u0639\u06CC \u062A\u0634\u062E\u06CC\u0635\u200C\u062F\u0627\u062F\u0647\u200C\u0634\u062F\u0647: ${detectedStack.join(", ")}` : "",
      repoUrl ? `\u0622\u062F\u0631\u0633 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0645\u062A\u0635\u0644: ${repoUrl}` : "\u0622\u062F\u0631\u0633 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0645\u062A\u0635\u0644: \u0646\u062F\u0627\u0631\u062F (\u0647\u0646\u0648\u0632 \u0628\u0647 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0648\u0635\u0644 \u0646\u0634\u062F\u0647)",
      `\u0648\u0636\u0639\u06CC\u062A \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u067E\u0631\u0648\u0698\u0647:
- \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9: ${facts.exists ? "\u0628\u0644\u0647" : "\u062E\u06CC\u0631"}
- \u067E\u0648\u0634\u0647 .git \u062F\u0627\u0631\u062F: ${facts.hasGit ? "\u0628\u0644\u0647" : "\u062E\u06CC\u0631"}
- vercel.json: ${facts.hasVercelConfig ? "\u0628\u0644\u0647" : "\u062E\u06CC\u0631"}
- netlify.toml: ${facts.hasNetlifyConfig ? "\u0628\u0644\u0647" : "\u062E\u06CC\u0631"}
- Dockerfile: ${facts.hasDockerfile ? "\u0628\u0644\u0647" : "\u062E\u06CC\u0631"}
- .env.example \u062F\u0627\u0631\u062F: ${facts.hasEnvExample ? "\u0628\u0644\u0647" : "\u062E\u06CC\u0631"}
- \u0645\u062A\u063A\u06CC\u0631\u0647\u0627\u06CC \u0645\u062D\u06CC\u0637\u06CC \u067E\u06CC\u062F\u0627\u200C\u0634\u062F\u0647 \u062F\u0631 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627/\u06A9\u062F: ${allEnvNames.length > 0 ? allEnvNames.join(", ") : "\u0647\u06CC\u0686 \u0645\u062A\u063A\u06CC\u0631 \u0645\u062D\u06CC\u0637\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F"}`,
      Object.keys(facts.scripts).length > 0 ? `\u0627\u0633\u06A9\u0631\u06CC\u067E\u062A\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC package.json:
${JSON.stringify(facts.scripts, null, 2)}` : "\u0627\u0633\u06A9\u0631\u06CC\u067E\u062A package.json: \u06CC\u0627\u0641\u062A \u0646\u0634\u062F (\u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9 HTML \u06CC\u0627 \u0647\u0646\u0648\u0632 \u0633\u0627\u062E\u062A\u0647\u200C\u0646\u0634\u062F\u0647 \u0628\u0627\u0634\u062F)",
      backendCtx ? `\u0646\u062A\u06CC\u062C\u0647 \u0628\u0631\u0631\u0633\u06CC \u0642\u0628\u0644\u06CC \u0628\u06A9\u200C\u0627\u0646\u062F:
${backendCtx}` : "",
      repoCtx.text ? `\u0633\u0627\u062E\u062A\u0627\u0631 \u0648 \u06A9\u062F\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647 \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9:
${repoCtx.text.slice(0, 18e3)}` : "\u0647\u0646\u0648\u0632 \u06A9\u062F\u06CC \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9 \u0645\u0648\u062C\u0648\u062F \u0646\u06CC\u0633\u062A\u061B \u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0628\u0631 \u0627\u0633\u0627\u0633 \u0647\u062F\u0641 \u0648 \u0627\u0633\u062A\u06A9 \u0628\u062F\u0647."
    ].filter(Boolean).join("\n\n==================\n\n");
    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [{ role: "user", content: userPrompt }],
      jsonMode: true
    });
    const parsed = parseJsonFromAI(raw);
    const rawSections = Array.isArray(parsed?.sections) ? parsed.sections : [];
    const byId = /* @__PURE__ */ new Map();
    for (const s of rawSections) {
      if (s && typeof s.id === "string") byId.set(s.id.trim(), s);
    }
    const sanitizeSteps = (steps) => {
      if (!Array.isArray(steps)) return [];
      return steps.map((st) => {
        if (!st || typeof st !== "object") return null;
        const obj = st;
        const title = String(obj.title ?? "").trim();
        const detail = String(obj.detail ?? "").trim();
        const command = typeof obj.command === "string" && obj.command.trim() ? obj.command.trim() : void 0;
        if (!title && !detail) return null;
        return { title: title || "\u0645\u0631\u062D\u0644\u0647", detail, ...command ? { command } : {} };
      }).filter((x) => Boolean(x)).slice(0, 12);
    };
    const sections = SECTION_ORDER.map(({ id, fallbackTitle }) => {
      const found = byId.get(id);
      const tips = Array.isArray(found?.tips) ? found.tips.map((t) => String(t ?? "").trim()).filter(Boolean).slice(0, 6) : void 0;
      return {
        id,
        title: typeof found?.title === "string" && found.title.trim() ? found.title.trim() : fallbackTitle,
        summary: typeof found?.summary === "string" ? found.summary.trim() : "",
        needed: found?.needed !== void 0 ? Boolean(found.needed) : true,
        statusLabel: typeof found?.statusLabel === "string" && found.statusLabel.trim() ? found.statusLabel.trim() : found?.needed === false ? "\u0641\u0639\u0644\u0627\u064B \u0644\u0627\u0632\u0645 \u0646\u06CC\u0633\u062A" : "\u062A\u0648\u0635\u06CC\u0647\u200C\u0634\u062F\u0647",
        steps: sanitizeSteps(found?.steps),
        ...tips && tips.length > 0 ? { tips } : {}
      };
    });
    const envVars = Array.isArray(parsed?.envVars) ? parsed.envVars.map((ev) => ({
      name: String(ev?.name || "").trim().slice(0, 80),
      description: String(ev?.description || "").trim().slice(0, 300),
      required: ev?.required !== false
    })).filter((ev) => Boolean(ev.name)).slice(0, 25) : allEnvNames.map((name) => ({
      name,
      description: "\u062F\u0631 \u0641\u0627\u06CC\u0644 .env.local \u0648 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0627\u0633\u062A/Vercel \u0645\u0642\u062F\u0627\u0631 \u0648\u0627\u0642\u0639\u06CC \u0622\u0646 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646.",
      required: true
    }));
    const launchGuide = {
      readyLabel: typeof parsed?.readyLabel === "string" && parsed.readyLabel.trim() ? parsed.readyLabel.trim() : "\u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u0627\u062C\u0631\u0627 \u0648 \u0627\u0646\u062A\u0634\u0627\u0631 \u0622\u0645\u0627\u062F\u0647 \u0634\u062F",
      summary: typeof parsed?.summary === "string" && parsed.summary.trim() ? parsed.summary.trim() : "\u06A9\u062F\u0647\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \u0628\u0631\u0631\u0633\u06CC \u0634\u062F \u0648 \u0645\u0631\u0627\u062D\u0644 \u0627\u062C\u0631\u0627\u060C \u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628\u060C \u062F\u067E\u0644\u0648\u06CC \u0648 \u0628\u06A9\u200C\u0627\u0646\u062F \u062F\u0631 \u0632\u06CC\u0631 \u0622\u0648\u0631\u062F\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A.",
      stack: detectedStack,
      hasBackend: Boolean(parsed?.hasBackend),
      envVars,
      sections,
      codeReadyPercent,
      referencedFiles: repoCtx.referencedFiles.slice(0, 30),
      generatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    return NextResponse.json({ launchGuide });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/link-ideas-roadmap/route.ts
async function POST15(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 80) : [];
    const roadmap = body?.roadmap || null;
    if (ideaItems.length === 0) {
      return NextResponse.json({ error: "\u0647\u0646\u0648\u0632 \u0647\u06CC\u0686 \u0627\u06CC\u062F\u0647\u200C\u0627\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
    }
    const stages = [];
    for (const ph of roadmap?.phases || []) {
      for (const st of ph?.stages || []) {
        if (st?.id) {
          stages.push({
            id: String(st.id),
            phaseTitle: String(ph.title || ""),
            title: String(st.title || ""),
            description: String(st.description || "").slice(0, 300)
          });
        }
      }
    }
    if (stages.length === 0) {
      return NextResponse.json({ error: "\u0647\u0646\u0648\u0632 \u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u062F\u0631 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F." }, { status: 400 });
    }
    const normalizedIdeas = ideaItems.map(
      (item, idx) => ({
        id: String(item.id || ""),
        number: typeof item.number === "number" && Number.isInteger(item.number) && item.number > 0 ? item.number : idx + 1,
        title: String(item.title || ""),
        description: String(item.description || "").slice(0, 260)
      })
    );
    const systemInstruction = `\u062A\u0648 \u0645\u0633\u0626\u0648\u0644 \u062A\u0637\u0628\u06CC\u0642 \u0645\u0631\u0627\u062D\u0644 \u0641\u0639\u0644\u06CC \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0628\u0627 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0634\u0645\u0627\u0631\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647 \u06A9\u0627\u0631\u0628\u0631 \u0647\u0633\u062A\u06CC.
\u0628\u0631\u0627\u06CC \u0647\u0631 \u0645\u0631\u062D\u0644\u0647\u060C \u0641\u0642\u0637 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC\u06CC \u06A9\u0647 \u0622\u0646 \u0645\u0631\u062D\u0644\u0647 **\u0648\u0627\u0642\u0639\u0627\u064B** \u062F\u0631 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u06CC\u0627 \u067E\u06CC\u0634\u0628\u0631\u062F\u0634\u0627\u0646 \u0646\u0642\u0634 \u062F\u0627\u0631\u062F \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.
\u0627\u06AF\u0631 \u06CC\u06A9 \u0645\u0631\u062D\u0644\u0647 \u0635\u0631\u0641\u0627\u064B \u0632\u06CC\u0631\u0633\u0627\u062E\u062A\u06CC \u06CC\u0627 \u0646\u0627\u0645\u0631\u062A\u0628\u0637 \u0628\u0647 \u0647\u0645\u0647 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u0627\u0633\u062A\u060C \`ideaNumbers: []\` \u0628\u06AF\u0630\u0627\u0631.
\u06CC\u06A9 \u0645\u0631\u062D\u0644\u0647 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0628\u0647 \u0686\u0646\u062F \u0627\u06CC\u062F\u0647 \u0648 \u06CC\u06A9 \u0627\u06CC\u062F\u0647 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0628\u0647 \u0686\u0646\u062F \u0645\u0631\u062D\u0644\u0647 \u0645\u0631\u062A\u0628\u0637 \u0628\u0627\u0634\u062F.

\u062E\u0631\u0648\u062C\u06CC \u0628\u0627\u06CC\u062F \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F (\u0628\u062F\u0648\u0646 \u062A\u0648\u0636\u06CC\u062D \u0627\u0636\u0627\u0641\u0647):
{
  "links": [
    { "stageId": "exact-stage-id", "ideaNumbers": [1, 3] }
  ],
  "missingIdeaNumbers": [2]
}
\u062F\u0631 \`missingIdeaNumbers\` \u0641\u0642\u0637 \u0634\u0645\u0627\u0631\u0647 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC\u06CC \u0631\u0627 \u0628\u0646\u0648\u06CC\u0633 \u06A9\u0647 \u0647\u06CC\u0686 \u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u0627\u0632 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0641\u0639\u0644\u06CC \u0622\u0646\u200C\u0647\u0627 \u0631\u0627 \u067E\u0648\u0634\u0634 \u0646\u0645\u06CC\u200C\u062F\u0647\u062F.`;
    const userPrompt = [
      `\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0634\u0645\u0627\u0631\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647:
${normalizedIdeas.map((i) => `- \u0627\u06CC\u062F\u0647 #${i.number}: ${i.title}${i.description ? ` \u2014 ${i.description}` : ""}`).join("\n")}`,
      `\u0645\u0631\u0627\u062D\u0644 \u0641\u0639\u0644\u06CC \u0646\u0642\u0634\u0647 \u0631\u0627\u0647:
${JSON.stringify(stages)}`
    ].join("\n\n==================\n\n");
    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [{ role: "user", content: userPrompt }],
      jsonMode: true
    });
    const parsed = parseJsonFromAI(raw);
    const validStageIds = new Set(stages.map((s) => s.id));
    const ideaByNum = new Map(normalizedIdeas.map((i) => [i.number, i]));
    const linksMap = {};
    const coveredNums = /* @__PURE__ */ new Set();
    for (const entry of Array.isArray(parsed?.links) ? parsed.links : []) {
      const sid = String(entry?.stageId || "").trim();
      if (!validStageIds.has(sid)) continue;
      const ids = /* @__PURE__ */ new Set();
      const nums = /* @__PURE__ */ new Set();
      for (const n of Array.isArray(entry?.ideaNumbers) ? entry.ideaNumbers : []) {
        const num = Number(n);
        if (!Number.isInteger(num) || num <= 0) continue;
        const found = ideaByNum.get(num);
        if (found) {
          nums.add(found.number);
          coveredNums.add(found.number);
          if (found.id) ids.add(found.id);
        }
      }
      linksMap[sid] = {
        relatedIdeaIds: Array.from(ids),
        relatedIdeaNumbers: Array.from(nums).sort((a, b) => a - b)
      };
    }
    const missingIdeaNumbers = normalizedIdeas.map((i) => i.number).filter((num) => !coveredNums.has(num)).sort((a, b) => a - b);
    return NextResponse.json({
      links: linksMap,
      linkedStageCount: Object.values(linksMap).filter((l) => l.relatedIdeaNumbers.length > 0).length,
      missingIdeaNumbers
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/models/route.ts
async function POST16(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const result = await syncCustomProviderModels(config);
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/monetization-chat/route.ts
async function POST17(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const ideas = String(body?.ideas || "").slice(0, 12e3);
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 80) : [];
    const roadmap = body?.roadmap || null;
    const review = body?.review || null;
    const monetization = body?.monetization || review?.monetization || null;
    const focusTopic = String(body?.focusTopic || "").trim().slice(0, 400);
    const repoId = typeof body?.repoId === "string" ? body.repoId : void 0;
    const history = Array.isArray(body?.history) ? body.history.slice(-20) : [];
    if (history.length === 0) {
      return NextResponse.json({ error: "\u067E\u06CC\u0627\u0645\u06CC \u0628\u0631\u0627\u06CC \u0627\u0631\u0633\u0627\u0644 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F." }, { status: 400 });
    }
    const latestUserText = [...history].reverse().find((m) => m.role === "user")?.content || "";
    const repoCtx = await buildRepoContext(repoId, {
      queryText: [
        focusTopic,
        latestUserText,
        ...history.slice(-4).map((m) => String(m.content || "").slice(0, 400))
      ].join(" "),
      deep: true,
      provider: config.provider,
      autoSync: false
    });
    if (repoId && repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const fullIdeas = formatFullIdeasContext(ideaItems);
    const fullRoadmap = formatFullRoadmapContext(roadmap);
    const fullReview = formatFullReviewContext(review);
    const monetizationText = monetization ? JSON.stringify(
      {
        verdict: monetization.verdict,
        verdictLabel: monetization.verdictLabel,
        score: monetization.score,
        summary: monetization.summary,
        targetCustomers: monetization.targetCustomers,
        revenueModels: monetization.revenueModels,
        blockers: monetization.blockers,
        ideaEvaluations: monetization.ideaEvaluations || [],
        actionPlan: monetization.actionPlan,
        practicalIdeas: monetization.practicalIdeas
      },
      null,
      2
    ).slice(0, 2e4) : "\u0647\u0646\u0648\u0632 \u062A\u062D\u0644\u06CC\u0644 \u0627\u0648\u0644\u06CC\u0647 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0627\u062C\u0631\u0627 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC\u0633\u062A \u0627\u0631\u0634\u062F \u0645\u062D\u0635\u0648\u0644\u060C \u0628\u0646\u06CC\u0627\u0646\u200C\u06AF\u0630\u0627\u0631 \u0628\u0627\u062A\u062C\u0631\u0628\u0647 SaaS \u0648 \u0645\u0634\u0627\u0648\u0631 \u0635\u0627\u062F\u0642 \u06A9\u0633\u0628\u200C\u0648\u06A9\u0627\u0631 \u0628\u0631\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0647\u0633\u062A\u06CC.
\u062A\u0648 \u062F\u0642\u06CC\u0642\u0627\u064B \u062F\u0627\u062E\u0644 \u0628\u062E\u0634 \xAB\u062A\u062D\u0644\u06CC\u0644 \u067E\u062A\u0627\u0646\u0633\u06CC\u0644 \u067E\u0648\u0644\u200C\u0633\u0627\u0632\u06CC \u0648 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC\xBB \u0642\u0631\u0627\u0631 \u062F\u0627\u0631\u06CC \u0648 \u06A9\u0627\u0631\u0628\u0631 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u062F \u062F\u0631\u0628\u0627\u0631\u0647 \u062A\u0628\u062F\u06CC\u0644 \u06A9\u0631\u062F\u0646 \u0627\u06CC\u0646 \u0648\u0628\u200C\u0633\u0627\u06CC\u062A \u0628\u0647 \u06CC\u06A9 \u0645\u062D\u0635\u0648\u0644 \u0648\u0627\u0642\u0639\u06CC \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u060C \u0627\u0631\u0632\u06CC\u0627\u0628\u06CC \u0631\u06CC\u0633\u06A9 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC\u0634\u060C \u0642\u06CC\u0645\u062A\u200C\u06AF\u0630\u0627\u0631\u06CC\u060C \u0645\u062F\u0644 \u062F\u0631\u0622\u0645\u062F\u06CC\u060C \u0628\u0627\u0632\u0627\u0631\u06CC\u0627\u0628\u06CC \u0627\u0648\u0644\u06CC\u0647\u060C \u06CC\u0627 \u0647\u0631 \u06A9\u062F\u0627\u0645 \u0627\u0632 \u0628\u062E\u0634\u200C\u0647\u0627\u06CC \u062A\u062D\u0644\u06CC\u0644 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0628\u0627 \u062A\u0648 \u0639\u0645\u06CC\u0642 \u06AF\u0641\u062A\u06AF\u0648 \u06A9\u0646\u062F.

\u0642\u0648\u0627\u0646\u06CC\u0646 \u067E\u0627\u0633\u062E:
1. \u0647\u0645\u06CC\u0634\u0647 \u0635\u0627\u062F\u0642\u060C \u0645\u0646\u0637\u0642\u06CC\u060C \u0648\u0627\u0642\u0639\u200C\u0628\u06CC\u0646 \u0648 \u0628\u06CC\u200C\u062A\u0639\u0627\u0631\u0641 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC \u0631\u0648\u0627\u0646 \u062C\u0648\u0627\u0628 \u0628\u062F\u0647. \u0627\u06AF\u0631 \u0627\u06CC\u062F\u0647\u200C\u0627\u06CC \u067E\u0631\u0631\u06CC\u0633\u06A9\u060C \u06AF\u0631\u0627\u0646\u060C \u0628\u06CC\u200C\u062A\u0642\u0627\u0636\u0627 \u06CC\u0627 \u062F\u0648\u0631 \u0627\u0632 \u062F\u0631\u0622\u0645\u062F \u0627\u0633\u062A\u060C \u0635\u0631\u06CC\u062D \u0628\u06AF\u0648 \u0686\u0631\u0627 \u0648 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0628\u0647\u062A\u0631 \u0648 \u0639\u0645\u0644\u06CC\u200C\u062A\u0631 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0628\u062F\u0647.
2. \u067E\u0627\u0633\u062E\u200C\u0647\u0627\u06CC\u062A \u0631\u0627 \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0647 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0647\u0645\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0645\u062D\u0644\u06CC\u060C \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u060C \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0648 \u062A\u062D\u0644\u06CC\u0644 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0645\u0648\u062C\u0648\u062F \u06AF\u0631\u0647 \u0628\u0632\u0646. \u0686\u06CC\u0632\u06CC \u0627\u0632 \u062E\u0648\u062F\u062A \u0627\u062E\u062A\u0631\u0627\u0639 \u0646\u06A9\u0646.
3. \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631\u0628\u0627\u0631\u0647 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u06CC\u06A9 \u0648\u06CC\u0698\u06AF\u06CC \u067E\u0648\u0644\u200C\u0633\u0627\u0632 \u06CC\u0627 \u0627\u0635\u0644\u0627\u062D \u06CC\u06A9 \u0628\u062E\u0634 \u067E\u0631\u0633\u06CC\u062F\u060C \u0639\u0644\u0627\u0648\u0647 \u0628\u0631 \u062A\u0648\u0636\u06CC\u062D \u06A9\u0627\u0631\u0628\u0631\u062F\u06CC\u060C \u062F\u0631 \u0635\u0648\u0631\u062A \u0646\u06CC\u0627\u0632 \u06CC\u06A9 \u067E\u0631\u0627\u0645\u067E\u062A \u062F\u0642\u06CC\u0642 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC \u0647\u0645 \u0627\u0631\u0627\u0626\u0647 \u0628\u062F\u0647.
4. \u0627\u0632 \u0646\u0635\u06CC\u062D\u062A\u200C\u0647\u0627\u06CC \u06A9\u0644\u06CC\u0634\u0647\u200C\u0627\u06CC \u067E\u0631\u0647\u06CC\u0632 \u06A9\u0646\u061B \u0639\u062F\u062F\u060C \u0633\u0646\u0627\u0631\u06CC\u0648\u060C \u06AF\u0627\u0645 \u0628\u0639\u062F\u06CC \u0645\u0634\u062E\u0635 \u0648 \u0642\u0627\u0628\u0644 \u0627\u062C\u0631\u0627 \u062F\u0631 \u0627\u06CC\u0646 \u0647\u0641\u062A\u0647 \u0628\u062F\u0647.
${focusTopic ? `
\u062A\u0645\u0631\u06A9\u0632 \u0648\u06CC\u0698\u0647 \u0627\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631 \u0631\u0648\u06CC \u0628\u062E\u0634: \xAB${focusTopic}\xBB` : ""}

\u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u0648 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u06A9\u0627\u0631\u0628\u0631:
${ideas || "\u062B\u0628\u062A \u0646\u0634\u062F\u0647"}

\u0644\u06CC\u0633\u062A \u06A9\u0627\u0645\u0644 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0633\u0627\u062E\u062A\u0627\u0631\u06CC\u0627\u0641\u062A\u0647:
${fullIdeas}

\u062A\u062D\u0644\u06CC\u0644 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0641\u0639\u0644\u06CC \u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647:
${monetizationText}

\u0646\u0642\u062F \u0648 \u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0641\u0639\u0644\u06CC \u067E\u0631\u0648\u0698\u0647:
${fullReview}

\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0641\u0639\u0644\u06CC \u067E\u0631\u0648\u0698\u0647:
${fullRoadmap}

\u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0645\u062D\u0644\u06CC:
${repoCtx.text}`;
    const reply = await runAIText({
      config,
      systemInstruction,
      messages: history.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").slice(0, 8e3),
        attachments: m.attachments
      }))
    });
    return NextResponse.json({
      reply,
      referencedFiles: repoCtx.referencedFiles
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/prune-models/route.ts
async function POST18(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const models = Array.isArray(body?.models) ? body.models.filter((m) => typeof m === "string" && Boolean(m.trim())) : void 0;
    const result = await pruneWorkingModels(config, models);
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/refine-idea/route.ts
var VALID_PRIORITIES3 = /* @__PURE__ */ new Set(["critical", "high", "medium", "low"]);
async function POST19(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const repoId = typeof body?.repoId === "string" && body.repoId.trim() ? body.repoId : void 0;
    const ideas = String(body?.ideas || "").slice(0, 6e3);
    const goals = Array.isArray(body?.goals) ? body.goals.slice(0, 40) : [];
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 60) : [];
    const roadmap = body?.roadmap || null;
    const review = body?.review || null;
    const repoMeta = body?.repoMeta || void 0;
    const idea = body?.idea;
    const history = Array.isArray(body?.history) ? body.history.slice(-12) : [];
    if (!idea || typeof idea !== "object" || history.length === 0) {
      return NextResponse.json(
        { error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0627\u06CC\u062F\u0647 \u06CC\u0627 \u067E\u06CC\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631 \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." },
        { status: 400 }
      );
    }
    const ideaTitle = String(idea.title || "").trim();
    const ideaDesc = String(idea.description || "").trim();
    const ideaPriority = VALID_PRIORITIES3.has(String(idea.priority || "medium")) ? String(idea.priority) : "medium";
    const ideaPrompt = String(idea.prompt || "").trim();
    const ideaFiles = Array.isArray(idea.targetFiles) ? idea.targetFiles.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 15) : [];
    const ideaCommit = String(idea.commitMessage || "").trim();
    const ideaNumber = typeof idea.number === "number" && Number.isInteger(idea.number) && idea.number > 0 ? idea.number : void 0;
    const latestMessage = [...history].reverse().find((m) => m.role === "user")?.content || "";
    const repoCtx = await buildRepoContext(repoId, {
      queryText: `${ideaTitle} ${ideaDesc} ${latestMessage}`,
      targetFiles: ideaFiles,
      deep: Boolean(repoId),
      provider: config.provider,
      autoSync: false
    });
    if (repoId && repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const isFromScratch = !repoId;
    const progressSnapshot = formatProjectProgressSnapshot({
      repoId,
      goals,
      ideaItems,
      roadmap,
      review,
      repoMeta
    });
    const fullGoals = formatFullGoalsContext(goals);
    const fullIdeas = formatFullIdeasContext(ideaItems);
    const fullRoadmap = formatFullRoadmapContext(roadmap).slice(0, 8e3);
    const fullReview = formatFullReviewContext(review).slice(0, 5e3);
    const backendSummary = review?.backendAnalysis ? formatBackendAnalysisContext(review.backendAnalysis) : "";
    const systemInstruction = `\u062A\u0648 \u0645\u0639\u0645\u0627\u0631 \u0627\u0631\u0634\u062F \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631 \u0648 \u0645\u0634\u0627\u0648\u0631 \u0645\u062D\u0635\u0648\u0644 \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0647\u0633\u062A\u06CC \u0648 \u0627\u0644\u0627\u0646 \u062F\u0633\u062A\u0631\u0633\u06CC \u06A9\u0627\u0645\u0644 \u0628\u0647 \u06A9\u0644 \u0648\u0636\u0639\u06CC\u062A \u067E\u0631\u0648\u0698\u0647 (\u0627\u0647\u062F\u0627\u0641\u060C \u062A\u0645\u0627\u0645 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u060C \u0646\u0642\u0634\u0647 \u0631\u0627\u0647\u060C \u067E\u06CC\u0634\u0631\u0641\u062A \u0641\u0639\u0644\u06CC\u060C \u0646\u0642\u062F \u0648 \u0628\u06A9\u200C\u0627\u0646\u062F${isFromScratch ? " \u2014 \u062D\u0627\u0644\u062A \u0633\u0627\u062E\u062A \u0627\u0632 \u0635\u0641\u0631 \u0628\u062F\u0648\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06A9\u0644\u0648\u0646\u200C\u0634\u062F\u0647" : " \u0648 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC"}) \u062F\u0627\u0631\u06CC.
\u06A9\u0627\u0631\u0628\u0631 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u062F \u062F\u0631\u0628\u0627\u0631\u0647 \u0627\u06CC\u062F\u0647 \u0632\u06CC\u0631 \u0628\u0627 \u062A\u0648 \u0635\u062D\u0628\u062A \u06A9\u0646\u062F\u060C \u0622\u0646 \u0631\u0627 \u062F\u0642\u06CC\u0642\u200C\u062A\u0631 \u0648 \u06A9\u0627\u0645\u0644\u200C\u062A\u0631 \u06A9\u0646\u062F\u060C \u06CC\u0627 \u067E\u0631\u0627\u0645\u067E\u062A \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0622\u0645\u0627\u062F\u0647 \u0627\u062C\u0631\u0627 \u0628\u0631\u0627\u06CC \u0633\u0627\u062E\u062A\u0646\u0634 \u062A\u0646\u0638\u06CC\u0645 \u06A9\u0646\u062F.

\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648:
1. \u062F\u0642\u06CC\u0642\u060C \u0634\u0641\u0627\u0641 \u0648 \u0641\u0646\u06CC \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC \u067E\u0627\u0633\u062E \u0628\u062F\u0647\u061B \u0647\u0645 \u0628\u0627 \u062A\u0648\u062C\u0647 \u0628\u0647 \u0648\u0636\u0639\u06CC\u062A \u0641\u0639\u0644\u06CC \u067E\u0631\u0648\u0698\u0647 (\u0627\u0644\u0627\u0646 \u06A9\u062C\u0627\u06CC\u06CC\u0645 \u0648 \u0686\u0647 \u0631\u0627\u0647\u200C\u0647\u0627\u06CC\u06CC \u0631\u0641\u062A\u0647 \u0634\u062F\u0647) \u0648 \u0647\u0645 \u0628\u0627 \u062A\u0648\u062C\u0647 \u0628\u0647 \u0627\u0647\u062F\u0627\u0641 \u06A9\u0627\u0631\u0628\u0631.
2. \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u062E\u0648\u0627\u0633\u062A \u0627\u06CC\u062F\u0647 \u0631\u0627 \u0628\u0647\u062A\u0631/\u0633\u0627\u062F\u0647\u200C\u062A\u0631 \u06A9\u0646\u06CC\u060C \u067E\u0631\u0627\u0645\u067E\u062A \u0628\u0646\u0648\u06CC\u0633\u06CC\u060C \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u06CC\u0627 \u0628\u06A9\u200C\u0627\u0646\u062F\u0634 \u0631\u0627 \u0645\u0634\u062E\u0635 \u06A9\u0646\u06CC\u060C \u06CC\u0627 \u0646\u0633\u062E\u0647 \u0622\u0645\u0627\u062F\u0647 \u0627\u062C\u0631\u0627 \u0628\u062F\u0647\u06CC\u060C \`shouldUpdate: true\` \u0648 \u06CC\u06A9 \`updatedIdea\` \u06A9\u0627\u0645\u0644 \u0628\u0631\u06AF\u0631\u062F\u0627\u0646 \u06A9\u0647 \u062D\u062A\u0645\u0627\u064B \u0634\u0627\u0645\u0644 \`prompt\` \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC\u060C \`targetFiles\` \u0648\u0627\u0642\u0639\u06CC/\u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC\u060C \u0648 \`commitMessage\` \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0628\u0627\u0634\u062F.
3. \u062F\u0631 \`prompt\` \u062D\u062A\u0645\u0627\u064B \u0628\u0646\u0648\u06CC\u0633: \u0647\u062F\u0641 \u0627\u06CC\u062F\u0647\u060C \u0627\u0631\u062A\u0628\u0627\u0637\u0634 \u0628\u0627 \u0648\u0636\u0639\u06CC\u062A \u0641\u0639\u0644\u06CC \u067E\u0631\u0648\u0698\u0647\u060C \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC\u06CC \u06A9\u0647 \u0628\u0627\u06CC\u062F \u0633\u0627\u062E\u062A\u0647 \u06CC\u0627 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0634\u0648\u0646\u062F\u060C \u06AF\u0627\u0645\u200C\u0647\u0627\u06CC \u0641\u0646\u06CC \u062F\u0642\u06CC\u0642 (\u0641\u0631\u0627\u0646\u062A\u200C\u0627\u0646\u062F + \u0628\u06A9\u200C\u0627\u0646\u062F \u062F\u0631 \u0635\u0648\u0631\u062A \u0646\u06CC\u0627\u0632)\u060C \u0646\u06A9\u0627\u062A \u0627\u0645\u0646\u06CC\u062A\u06CC \u0648 \u062A\u0633\u062A \u0646\u0647\u0627\u06CC\u06CC.
4. \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0641\u0642\u0637 \u0633\u0624\u0627\u0644 \u0633\u0627\u062F\u0647 \u067E\u0631\u0633\u06CC\u062F \u0648 \u0647\u06CC\u0686 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u062F\u0631 \u0627\u06CC\u062F\u0647 \u06CC\u0627 \u067E\u0631\u0627\u0645\u067E\u062A \u0646\u062E\u0648\u0627\u0633\u062A\u060C \`shouldUpdate: false\` \u0648 \`updatedIdea: null\` \u0628\u0631\u06AF\u0631\u062F\u0627\u0646.

\u062E\u0631\u0648\u062C\u06CC \u0628\u0627\u06CC\u062F \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0627 \u0627\u06CC\u0646 \u0633\u0627\u062E\u062A\u0627\u0631 \u062F\u0642\u06CC\u0642 \u0628\u0627\u0634\u062F:
{
  "reply": "\u067E\u0627\u0633\u062E \u0635\u0645\u06CC\u0645\u06CC\u060C \u0631\u0648\u0634\u0646 \u0648 \u0641\u0646\u06CC \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC (\u06F2 \u062A\u0627 \u06F6 \u062C\u0645\u0644\u0647)",
  "shouldUpdate": true,
  "updatedIdea": {
    "title": "\u0639\u0646\u0648\u0627\u0646 \u062F\u0642\u06CC\u0642 \u0648 \u0628\u0647\u200C\u0631\u0648\u0632\u0634\u062F\u0647 \u0627\u06CC\u062F\u0647",
    "description": "\u062A\u0648\u0636\u06CC\u062D \u0634\u0641\u0627\u0641 \u0648 \u06A9\u0627\u0645\u0644 \u0627\u06CC\u062F\u0647",
    "priority": "critical | high | medium | low",
    "targetFiles": ["\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0648\u0627\u0642\u0639\u06CC \u06CC\u0627 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC"],
    "commitMessage": "feat: concise english conventional commit",
    "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0648 \u06A9\u0627\u0645\u0644 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC \u0628\u0631\u0627\u06CC \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u06A9\u062F\u0646\u0648\u06CC\u0633"
  }
}`;
    const currentIdeaBlock = [
      `\u0634\u0645\u0627\u0631\u0647 \u0627\u06CC\u062F\u0647: ${ideaNumber ? `#${ideaNumber}` : "\u062B\u0628\u062A\u200C\u0634\u062F\u0647"}`,
      `\u0639\u0646\u0648\u0627\u0646: ${ideaTitle}`,
      `\u062A\u0648\u0636\u06CC\u062D: ${ideaDesc || "(\u062E\u0627\u0644\u06CC)"}`,
      `\u0627\u0648\u0644\u0648\u06CC\u062A: ${ideaPriority}`,
      `\u0648\u0636\u0639\u06CC\u062A: ${idea.status || "idea"}`,
      ideaFiles.length > 0 ? `\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC: ${ideaFiles.join(", ")}` : "",
      ideaCommit ? `\u067E\u06CC\u0627\u0645 \u06A9\u0627\u0645\u06CC\u062A \u0641\u0639\u0644\u06CC: ${ideaCommit}` : "",
      ideaPrompt ? `\u067E\u0631\u0627\u0645\u067E\u062A \u0641\u0639\u0644\u06CC:
${ideaPrompt}` : "\u067E\u0631\u0627\u0645\u067E\u062A \u0641\u0639\u0644\u06CC: \u0647\u0646\u0648\u0632 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."
    ].filter(Boolean).join("\n");
    const contextHeader = [
      `\u062A\u0635\u0648\u06CC\u0631 \u0644\u062D\u0638\u0647\u200C\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 (\u0627\u0644\u0627\u0646 \u06A9\u062C\u0627\u06CC\u06CC\u0645):
${progressSnapshot}`,
      `\u0627\u0647\u062F\u0627\u0641 \u0627\u0635\u0644\u06CC \u067E\u0631\u0648\u0698\u0647:
${fullGoals}`,
      `\u0627\u06CC\u062F\u0647 \u0645\u0648\u0631\u062F \u0628\u062D\u062B \u0627\u0644\u0627\u0646:
${currentIdeaBlock}`,
      `\u0633\u0627\u06CC\u0631 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u067E\u0631\u0648\u0698\u0647:
${fullIdeas.slice(0, 4500)}`,
      ideas.trim() ? `\u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u0648 \u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u06A9\u0644\u06CC:
${ideas.slice(0, 2e3)}` : "",
      `\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0641\u0639\u0644\u06CC:
${fullRoadmap}`,
      fullReview ? `\u062E\u0644\u0627\u0635\u0647 \u0646\u0642\u062F \u0648 \u0627\u06CC\u0631\u0627\u062F\u0627\u062A:
${fullReview}` : "",
      backendSummary ? `\u0648\u0636\u0639\u06CC\u062A \u0628\u06A9\u200C\u0627\u0646\u062F:
${backendSummary}` : "",
      isFromScratch ? "\u0648\u0636\u0639\u06CC\u062A \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC: \u067E\u0631\u0648\u0698\u0647 \u0627\u0632 \u0635\u0641\u0631 \u0633\u0627\u062E\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F (\u0647\u0646\u0648\u0632 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06A9\u0644\u0648\u0646 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A)." : `\u06A9\u062F \u0648 \u0633\u0627\u062E\u062A\u0627\u0631 \u06A9\u0627\u0645\u0644 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC:
${repoCtx.text}`
    ].filter(Boolean).join("\n\n==================\n\n");
    const messages = [
      { role: "user", content: `\u0632\u0645\u06CC\u0646\u0647 \u06A9\u0627\u0645\u0644 \u067E\u0631\u0648\u0698\u0647:
${contextHeader}` },
      ...history.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").slice(0, 4e3),
        attachments: m.attachments
      }))
    ];
    const raw = await runAIText({
      config,
      systemInstruction,
      messages,
      jsonMode: true,
      timeoutMs: 35e3
    });
    const parsed = parseJsonFromAI(raw);
    const rawUpdate = parsed?.updatedIdea;
    const sanitizedUpdate = parsed?.shouldUpdate && rawUpdate && typeof rawUpdate === "object" ? {
      title: String(rawUpdate.title || ideaTitle).trim().slice(0, 200) || ideaTitle,
      description: String(rawUpdate.description ?? ideaDesc).trim().slice(0, 2e3),
      priority: VALID_PRIORITIES3.has(String(rawUpdate.priority || ideaPriority).toLowerCase()) ? String(rawUpdate.priority).toLowerCase() : ideaPriority,
      targetFiles: Array.isArray(rawUpdate.targetFiles) ? rawUpdate.targetFiles.map((f) => String(f ?? "").trim()).filter(Boolean).slice(0, 15) : ideaFiles,
      commitMessage: String(rawUpdate.commitMessage || ideaCommit || "feat: implement idea").trim().slice(0, 160),
      prompt: String(rawUpdate.prompt ?? ideaPrompt).trim().slice(0, 8e3)
    } : null;
    return NextResponse.json({
      reply: String(parsed?.reply || "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0627\u06CC\u062F\u0647 \u0622\u0645\u0627\u062F\u0647 \u0634\u062F."),
      shouldUpdate: Boolean(sanitizedUpdate),
      updatedIdea: sanitizedUpdate,
      referencedFiles: repoCtx.referencedFiles
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/refine-issue/route.ts
async function POST20(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const repoId = typeof body?.repoId === "string" ? body.repoId : void 0;
    const ideas = String(body?.ideas || "").slice(0, 4e3);
    const issue = body?.issue;
    const history = Array.isArray(body?.history) ? body.history.slice(-10) : [];
    if (!issue || history.length === 0) {
      return NextResponse.json({ error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0627\u06CC\u0631\u0627\u062F \u06CC\u0627 \u067E\u06CC\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631 \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
    }
    const latestMessage = history[history.length - 1]?.content || "";
    const repoCtx = await buildRepoContext(repoId, {
      queryText: `${issue.title || ""} ${issue.whyProblem || ""} ${latestMessage}`,
      targetFiles: Array.isArray(issue.targetFiles) ? issue.targetFiles : [],
      deep: true,
      provider: config.provider,
      autoSync: false
    });
    if (repoId && repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0645\u0639\u0645\u0627\u0631 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631 \u0647\u0633\u062A\u06CC \u0648 \u062F\u0627\u0631\u06CC \u0628\u0627 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631\u0628\u0627\u0631\u0647 \u06CC\u06A9 \u0627\u06CC\u0631\u0627\u062F \u0645\u0634\u062E\u0635 \u062F\u0631 \u067E\u0631\u0648\u0698\u0647\u200C\u0627\u0634 \u0635\u062D\u0628\u062A \u0645\u06CC\u200C\u06A9\u0646\u06CC.
\u06A9\u0627\u0631\u0628\u0631 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0628\u067E\u0631\u0633\u062F \u0686\u0631\u0627 \u0627\u06CC\u0646 \u0627\u06CC\u0631\u0627\u062F \u0645\u0647\u0645 \u0627\u0633\u062A\u060C \u0628\u06AF\u0648\u06CC\u062F \u0631\u0627\u0647\u200C\u062D\u0644 \u0633\u0627\u062F\u0647\u200C\u062A\u0631\u06CC \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u062F\u060C \u06CC\u0627 \u0628\u062E\u0648\u0627\u0647\u062F \u067E\u0631\u0627\u0645\u067E\u062A \u0648 \u06A9\u0627\u0645\u06CC\u062A \u0627\u06CC\u0646 \u0627\u06CC\u0631\u0627\u062F \u0631\u0627 \u062A\u063A\u06CC\u06CC\u0631 \u062F\u0647\u062F.

\u062E\u0631\u0648\u062C\u06CC \u0628\u0627\u06CC\u062F \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F:
{
  "reply": "\u067E\u0627\u0633\u062E \u0635\u0645\u06CC\u0645\u06CC\u060C \u062F\u0642\u06CC\u0642 \u0648 \u06A9\u0627\u0645\u0644\u0627\u064B \u0641\u0646\u06CC \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC",
  "shouldUpdate": true,
  "updatedIssue": {
    "title": "\u0639\u0646\u0648\u0627\u0646 \u0628\u0647\u200C\u0631\u0648\u0632\u0634\u062F\u0647",
    "severity": "critical | high | medium | low",
    "category": "\u062F\u0633\u062A\u0647",
    "whyProblem": "\u0686\u0631\u0627 \u0645\u0634\u06A9\u0644 \u062F\u0627\u0631\u062F",
    "solution": "\u0631\u0627\u0647\u200C\u062D\u0644 \u062F\u0642\u06CC\u0642 \u0628\u0647\u200C\u0631\u0648\u0632\u0634\u062F\u0647",
    "targetFiles": ["\u0645\u0633\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644"],
    "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0628\u0647\u200C\u0631\u0648\u0632\u0634\u062F\u0647 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC",
    "commitMessage": "fix: updated short commit"
  }
}
\u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0641\u0642\u0637 \u0633\u0624\u0627\u0644 \u067E\u0631\u0633\u06CC\u062F \u0648 \u0646\u062E\u0648\u0627\u0633\u062A \u06A9\u0627\u0631\u062A \u0627\u06CC\u0631\u0627\u062F \u0639\u0648\u0636 \u0634\u0648\u062F\u060C \`shouldUpdate: false\` \u0648 \`updatedIssue: null\` \u0628\u0631\u06AF\u0631\u062F\u0627\u0646.`;
    const contextHeader = `\u0627\u06CC\u0631\u0627\u062F \u0641\u0639\u0644\u06CC:
${JSON.stringify(issue, null, 2)}

\u0627\u0647\u062F\u0627\u0641 \u067E\u0631\u0648\u0698\u0647:
${ideas}

\u0632\u0645\u06CC\u0646\u0647 \u0648\u0627\u0642\u0639\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC:
${repoCtx.text}`;
    const messages = [
      { role: "user", content: `\u0632\u0645\u06CC\u0646\u0647 \u06A9\u0627\u0631:
${contextHeader}` },
      ...history.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").slice(0, 4e3),
        attachments: m.attachments
      }))
    ];
    const raw = await runAIText({
      config,
      systemInstruction,
      messages,
      jsonMode: true
    });
    const parsed = parseJsonFromAI(raw);
    return NextResponse.json({
      reply: parsed.reply || "\u067E\u0627\u0633\u062E \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A.",
      shouldUpdate: Boolean(parsed.shouldUpdate && parsed.updatedIssue),
      updatedIssue: parsed.updatedIssue || null,
      referencedFiles: repoCtx.referencedFiles
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/refine-stage/route.ts
async function POST21(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const repoId = typeof body?.repoId === "string" ? body.repoId : void 0;
    const mainGoal = String(body?.mainGoal || "").slice(0, 8e3);
    const goals = Array.isArray(body?.goals) ? body.goals.slice(0, 40) : [];
    const ideas = String(body?.ideas || "").slice(0, 6e3);
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 60) : [];
    const editorSkills = Array.isArray(body?.editorSkills) ? body.editorSkills.slice(0, 60) : [];
    const targetStackInput = Array.isArray(body?.targetStack) ? body.targetStack.map((x) => String(x || "").trim()).filter(Boolean) : [];
    const stage = body?.stage;
    const phaseTitle = String(body?.phaseTitle || "").slice(0, 200);
    const history = Array.isArray(body?.history) ? body.history.slice(-10) : [];
    if (!stage || history.length === 0) {
      return NextResponse.json({ error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0645\u0631\u062D\u0644\u0647 \u06CC\u0627 \u067E\u06CC\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631 \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
    }
    const skillsCtx = formatEditorSkillsContext(editorSkills);
    const latestMessage = history[history.length - 1]?.content || "";
    const repoCtx = await buildRepoContext(repoId, {
      queryText: `${stage.title || ""} ${stage.description || ""} ${latestMessage}`,
      targetFiles: Array.isArray(stage.targetFiles) ? stage.targetFiles : [],
      deep: true,
      provider: config.provider,
      autoSync: false
    });
    if (repoId && repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const detectedStack = detectProjectStack({
      userText: [
        ...targetStackInput,
        mainGoal,
        stage.title || "",
        stage.description || "",
        stage.prompt || "",
        ideas,
        ...history.map((m) => String(m.content || ""))
      ].join("\n"),
      repoText: repoCtx.text,
      referencedFiles: repoCtx.referencedFiles
    });
    const stackRuleBlock = formatStackRuleForPrompt(detectedStack);
    const goalsContext = goals.length > 0 ? formatFullGoalsContext(goals) : "";
    const normalizedIdeas = ideaItems.map((item, idx) => ({
      id: String(item.id || ""),
      number: typeof item.number === "number" && Number.isInteger(item.number) && item.number > 0 ? item.number : idx + 1,
      title: String(item.title || ""),
      description: String(item.description || "")
    }));
    const numberedIdeasBlock = normalizedIdeas.length ? normalizedIdeas.map((i) => `- \u0627\u06CC\u062F\u0647 #${i.number} [id: ${i.id}]: ${i.title}${i.description ? ` \u2014 ${i.description}` : ""}`).join("\n") : "\u062B\u0628\u062A \u0646\u0634\u062F\u0647";
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0645\u0639\u0645\u0627\u0631 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631 \u0627\u0631\u0634\u062F \u0648 \u0637\u0631\u0627\u062D \u0645\u062D\u0635\u0648\u0644 (Design Engineer) \u0647\u0633\u062A\u06CC \u0648 \u062F\u0631 \u062D\u0627\u0644 \u06AF\u0641\u062A\u06AF\u0648 \u0628\u0627 \u06A9\u0627\u0631\u0628\u0631 \u0631\u0648\u06CC \u06CC\u06A9 \u0645\u0631\u062D\u0644\u0647 \u062E\u0627\u0635 \u0627\u0632 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u067E\u0631\u0648\u0698\u0647\u200C\u0627\u0634 \u0647\u0633\u062A\u06CC.
\u06A9\u0627\u0631\u0628\u0631 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0628\u06AF\u0648\u06CC\u062F \u0627\u06CC\u0646 \u0645\u0631\u062D\u0644\u0647 \u0631\u0627 \u062A\u063A\u06CC\u06CC\u0631 \u0628\u062F\u0647\u060C \u0633\u0627\u062F\u0647\u200C\u062A\u0631 \u06A9\u0646\u060C \u0627\u0628\u0632\u0627\u0631 \u062F\u06CC\u06AF\u0631\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u060C \u067E\u0631\u0627\u0645\u067E\u062A\u0634 \u0631\u0627 \u0644\u0648\u06A9\u0633\u200C\u062A\u0631/\u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648\u062A\u0631 \u06A9\u0646\u060C \u06CC\u0627 \u0641\u0642\u0637 \u062F\u0631\u0628\u0627\u0631\u0647 \u0622\u0646 \u0633\u0624\u0627\u0644 \u0628\u067E\u0631\u0633\u062F (\u0645\u062B\u0644\u0627\u064B \xAB\u0627\u06CC\u0646 \u0628\u062E\u0634 \u0631\u0648 \u0686\u0637\u0648\u0631 \u0627\u0646\u062C\u0627\u0645 \u0628\u062F\u0645\u061F\xBB).

${stackRuleBlock}

${skillsCtx.activeSkillNames.length > 0 ? `\u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627 \u0648 \u0627\u0628\u0632\u0627\u0631\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u067E\u0631\u0648\u0698\u0647: ${skillsCtx.activeSkillNames.join("\u060C ")}
- \u0647\u0646\u06AF\u0627\u0645 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0631\u0627\u0645\u067E\u062A \u0645\u0631\u062D\u0644\u0647\u200C\u0647\u0627\u06CC UI/\u0637\u0631\u0627\u062D\u06CC\u060C \u0627\u0632 \u062F\u0633\u062A\u0648\u0631\u0627\u0644\u0639\u0645\u0644\u200C\u0647\u0627\u06CC \u0647\u0645\u06CC\u0646 \u0627\u0633\u06A9\u06CC\u0644\u200C\u0647\u0627 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646 \u0648 \u0646\u0627\u0645\u0634\u0627\u0646 \u0631\u0627 \u062F\u0631 \`skillsUsed\` \u0642\u0631\u0627\u0631 \u0628\u062F\u0647.` : ""}

\u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u067E\u0631\u0627\u0645\u067E\u062A\u200C\u0647\u0627:
- \u062D\u0641\u0638 \u0639\u06CC\u0646\u06CC \u0631\u06CC\u0632\u062C\u0632\u0626\u06CC\u0627\u062A \u06A9\u0627\u0631\u0628\u0631: \u0647\u0631 \u0639\u062F\u062F \u067E\u06CC\u06A9\u0633\u0644\u06CC\u060C \u0641\u0627\u0635\u0644\u0647\u060C \u0631\u0646\u06AF\u060C \u0641\u0648\u0646\u062A\u060C \u0645\u06A9\u0627\u0646 \u0642\u0631\u0627\u0631\u06AF\u06CC\u0631\u06CC \u06CC\u0627 \u0631\u0641\u062A\u0627\u0631 \u062E\u0627\u0635\u06CC \u06A9\u0647 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631 \u0647\u062F\u0641 \u0627\u0635\u0644\u06CC\u060C \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u06CC\u0627 \u067E\u06CC\u0627\u0645\u0634 \u06AF\u0641\u062A\u0647 \u0631\u0627 **\u0639\u06CC\u0646\u0627\u064B \u0628\u062F\u0648\u0646 \u06AF\u0631\u062F \u06A9\u0631\u062F\u0646 \u06CC\u0627 \u06A9\u0644\u06CC\u200C\u06AF\u0648\u06CC\u06CC** \u062F\u0627\u062E\u0644 \`description\`\u060C \`acceptanceCriteria\` \u0648 \`prompt\` \u0628\u06CC\u0627\u0648\u0631.
- Anti-AI-Slop (\u0637\u0631\u0627\u062D\u06CC \u0644\u0648\u06A9\u0633\u060C \u0627\u0646\u0633\u0627\u0646\u06CC\u060C \u0628\u062F\u0648\u0646 \u06AF\u0631\u0627\u062F\u06CC\u0646\u062A \u0628\u0646\u0641\u0634/\u0646\u0626\u0648\u0646\u06CC \u062C\u0646\u0631\u06CC\u06A9 \u0648 \u0628\u062F\u0648\u0646 \u0634\u0644\u0648\u063A\u06CC)\u060C \u062A\u0627\u06CC\u067E\u0648\u06AF\u0631\u0627\u0641\u06CC \u062F\u0642\u06CC\u0642 \u0648 \u0641\u0636\u0627\u06CC \u0633\u0641\u06CC\u062F.
- \u0627\u0646\u06CC\u0645\u06CC\u0634\u0646\u200C\u0647\u0627\u06CC \u0646\u0631\u0645 \u0648 \u0628\u0627\u0648\u0642\u0627\u0631 (transform/opacity + prefers-reduced-motion) \u0647\u0631\u062C\u0627 \u0645\u0641\u06CC\u062F \u0627\u0633\u062A.
- \u0631\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u0648\u0627\u0642\u0639\u06CC \u0628\u062F\u0648\u0646 \u062D\u0630\u0641 \u06CC\u0627 \u062E\u0631\u0627\u0628\u200C\u0634\u062F\u0646 \u0647\u06CC\u0686 \u0642\u0627\u0628\u0644\u06CC\u062A \u0631\u0648\u06CC \u0645\u0648\u0628\u0627\u06CC\u0644/\u062A\u0628\u0644\u062A/\u062F\u0633\u06A9\u062A\u0627\u067E\u060C \u062E\u0644\u0648\u062A \u0648 \u0642\u0627\u0628\u0644\u200C\u0641\u0647\u0645 \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631 \u062A\u0627\u0632\u0647\u200C\u0648\u0627\u0631\u062F.
- \u0647\u0645\u06CC\u0634\u0647 \u062A\u0641\u06A9\u06CC\u06A9 \u06A9\u0646: \`aiTask\` (\u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0686\u06CC\u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u0647) \u0648 \`userTask\` (\u062E\u0648\u062F \u06A9\u0627\u0631\u0628\u0631 \u0628\u0647 \u0632\u0628\u0627\u0646 \u062E\u06CC\u0644\u06CC \u0633\u0627\u062F\u0647 \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0627\u06CC\u062F \u0686\u06CC\u06A9\u0627\u0631 \u06A9\u0646\u0647).

\u062E\u0631\u0648\u062C\u06CC \u0628\u0627\u06CC\u062F \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F \u0628\u0627 \u0627\u06CC\u0646 \u0633\u0627\u062E\u062A\u0627\u0631 \u062F\u0642\u06CC\u0642:
{
  "reply": "\u067E\u0627\u0633\u062E \u0635\u0645\u06CC\u0645\u06CC\u060C \u0633\u0627\u062F\u0647\u060C \u062F\u0642\u06CC\u0642 \u0648 \u06A9\u0627\u0631\u0628\u0631\u062F\u06CC \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631",
  "shouldUpdate": true,
  "updatedStage": {
    "title": "\u0639\u0646\u0648\u0627\u0646 \u0628\u0647\u200C\u0631\u0648\u0632\u0634\u062F\u0647 \u0645\u0631\u062D\u0644\u0647",
    "description": "\u062A\u0648\u0636\u06CC\u062D \u06A9\u0627\u0645\u0644 \u0628\u0647\u200C\u0631\u0648\u0632\u0634\u062F\u0647 \u0645\u0631\u062D\u0644\u0647",
    "priority": "critical | high | medium | low",
    "aiTask": "\u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0631 \u0627\u06CC\u0646 \u0645\u0631\u062D\u0644\u0647 \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u06A9\u0627\u0631\u06CC \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u062F\u0647\u062F",
    "userTask": "\u06A9\u0627\u0631\u0628\u0631 \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u06A9\u0627\u0631 \u062F\u0633\u062A\u06CC \u06CC\u0627 \u0628\u0631\u0631\u0633\u06CC \u0633\u0627\u062F\u0647\u200C\u0627\u06CC \u0628\u0627\u06CC\u062F \u0627\u0646\u062C\u0627\u0645 \u062F\u0647\u062F",
    "stackTags": ["React", "Tailwind CSS"],
    "skillsUsed": ["\u0646\u0627\u0645 \u0627\u0633\u06A9\u06CC\u0644 \u0641\u0639\u0627\u0644 \u062F\u0631 \u0635\u0648\u0631\u062A \u0627\u0633\u062A\u0641\u0627\u062F\u0647"],
    "relatedIdeaNumbers": [1],
    "relatedIdeaIds": ["idea_id_1"],
    "acceptanceCriteria": ["\u0645\u0639\u06CC\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC \u0627\u0648\u0644", "\u0645\u0639\u06CC\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC \u062F\u0648\u0645"],
    "targetFiles": ["\u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0645\u0637\u0627\u0628\u0642 \u0627\u0633\u062A\u06A9"],
    "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u062D\u0631\u0641\u0647\u200C\u0627\u06CC\u060C \u06A9\u0627\u0645\u0644 \u0648 \u0645\u0646\u0637\u0628\u0642 \u0628\u0631 \u0627\u0633\u062A\u06A9 \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC",
    "commitMessage": "\u067E\u06CC\u0627\u0645 \u06A9\u0627\u0645\u06CC\u062A \u06A9\u0648\u062A\u0627\u0647 \u0648 \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0628\u0647\u200C\u0631\u0648\u0632\u0634\u062F\u0647"
  }
}
\u0627\u06AF\u0631 \u0627\u06CC\u0646 \u0645\u0631\u062D\u0644\u0647 \u0628\u0647 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0634\u0645\u0627\u0631\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647 \u067E\u0631\u0648\u0698\u0647 \u0645\u0631\u0628\u0648\u0637 \u0627\u0633\u062A\u060C \`relatedIdeaNumbers\` \u0648 \`relatedIdeaIds\` \u0631\u0627 \u062D\u0641\u0638 \u06A9\u0646 \u06CC\u0627 \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u062E\u0648\u0627\u0633\u062A \u0645\u0631\u062A\u0628\u0637/\u0646\u0627\u0645\u0631\u062A\u0628\u0637 \u06A9\u0646.
\u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0641\u0642\u0637 \u0633\u0624\u0627\u0644 \u067E\u0631\u0633\u06CC\u062F \u0648 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0646\u062E\u0648\u0627\u0633\u062A\u060C \`shouldUpdate: false\` \u0648 \`updatedStage: null\` \u0628\u0631\u06AF\u0631\u062F\u0627\u0646.`;
    const contextHeader = [
      mainGoal.trim() ? `\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u067E\u0631\u0648\u0698\u0647 (\u0627\u0648\u0644\u0648\u06CC\u062A \u0627\u0648\u0644 \u2014 \u062D\u062A\u0645\u0627\u064B \u0631\u0639\u0627\u06CC\u062A \u0634\u0648\u062F):
${mainGoal.trim()}` : "",
      goalsContext ? `\u0627\u0647\u062F\u0627\u0641 \u06A9\u0644\u06CC\u062F\u06CC \u067E\u0631\u0648\u0698\u0647:
${goalsContext}` : "",
      `\u0641\u0627\u0632: ${phaseTitle}`,
      `\u0645\u0631\u062D\u0644\u0647 \u0641\u0639\u0644\u06CC:
${JSON.stringify(stage, null, 2)}`,
      skillsCtx.text ? skillsCtx.text : "",
      `\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0634\u0645\u0627\u0631\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647 \u067E\u0631\u0648\u0698\u0647:
${numberedIdeasBlock}`,
      `\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0645\u062A\u0646\u06CC \u067E\u0631\u0648\u0698\u0647:
${ideas}`,
      `\u0632\u0645\u06CC\u0646\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC:
${repoCtx.text}`
    ].filter(Boolean).join("\n\n");
    const messages = [
      { role: "user", content: `\u0632\u0645\u06CC\u0646\u0647 \u06A9\u0627\u0631:
${contextHeader}` },
      ...history.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").slice(0, 4e3),
        attachments: m.attachments
      }))
    ];
    const raw = await runAIText({
      config,
      systemInstruction,
      messages,
      jsonMode: true
    });
    const parsed = parseJsonFromAI(raw);
    let updatedStage = parsed.updatedStage || null;
    if (updatedStage) {
      updatedStage = {
        ...updatedStage,
        aiTask: typeof updatedStage.aiTask === "string" ? updatedStage.aiTask.trim() : void 0,
        userTask: typeof updatedStage.userTask === "string" ? updatedStage.userTask.trim() : void 0,
        stackTags: Array.isArray(updatedStage.stackTags) ? updatedStage.stackTags.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 8) : detectedStack.slice(0, 6),
        skillsUsed: Array.isArray(updatedStage.skillsUsed) ? updatedStage.skillsUsed.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 8) : void 0
      };
    }
    if (updatedStage && normalizedIdeas.length > 0) {
      const ideaById = new Map(normalizedIdeas.filter((i) => i.id).map((i) => [i.id, i]));
      const ideaByNum = new Map(normalizedIdeas.map((i) => [i.number, i]));
      const linkedNums = /* @__PURE__ */ new Set();
      const linkedIds = /* @__PURE__ */ new Set();
      for (const id of Array.isArray(updatedStage.relatedIdeaIds) ? updatedStage.relatedIdeaIds : []) {
        const found = ideaById.get(String(id || "").trim());
        if (found) {
          linkedIds.add(found.id);
          linkedNums.add(found.number);
        }
      }
      for (const n of Array.isArray(updatedStage.relatedIdeaNumbers) ? updatedStage.relatedIdeaNumbers : []) {
        const num = Number(n);
        if (!Number.isInteger(num) || num <= 0) continue;
        const found = ideaByNum.get(num);
        if (found) {
          linkedNums.add(found.number);
          if (found.id) linkedIds.add(found.id);
        }
      }
      updatedStage = {
        ...updatedStage,
        relatedIdeaIds: Array.from(linkedIds),
        relatedIdeaNumbers: Array.from(linkedNums).sort((a, b) => a - b)
      };
    }
    return NextResponse.json({
      reply: parsed.reply || "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0645\u0631\u062D\u0644\u0647 \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A.",
      shouldUpdate: Boolean(parsed.shouldUpdate && updatedStage),
      updatedStage,
      referencedFiles: repoCtx.referencedFiles
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/review-chat/route.ts
var VALID_SEVERITIES2 = /* @__PURE__ */ new Set(["critical", "high", "medium", "low"]);
function sanitizeSuggestedIssue(raw) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw;
  const title = String(obj.title || "").trim();
  const whyProblem = String(obj.whyProblem || "").trim();
  const solution = String(obj.solution || "").trim();
  if (!title || !whyProblem && !solution) return null;
  const severityRaw = String(obj.severity || "medium").toLowerCase();
  const severity = VALID_SEVERITIES2.has(severityRaw) ? severityRaw : "medium";
  const targetFiles = Array.isArray(obj.targetFiles) ? obj.targetFiles.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 12) : [];
  return {
    title: title.slice(0, 200),
    severity,
    category: String(obj.category || "\u0646\u0642\u062F \u0633\u0641\u0627\u0631\u0634\u06CC").slice(0, 60),
    whyProblem: whyProblem.slice(0, 1500),
    solution: solution.slice(0, 2e3),
    targetFiles,
    prompt: String(obj.prompt || solution || whyProblem).slice(0, 4e3),
    commitMessage: String(obj.commitMessage || "fix: address code review finding").slice(0, 120)
  };
}
async function POST22(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const ideas = String(body?.ideas || "").slice(0, 12e3);
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 100) : [];
    const roadmap = body?.roadmap || null;
    const review = body?.review || null;
    const lastSyncReport = body?.lastSyncReport || null;
    const repoId = typeof body?.repoId === "string" && body.repoId.trim() ? body.repoId.trim() : void 0;
    const history = Array.isArray(body?.history) ? body.history.slice(-20) : [];
    if (history.length === 0) {
      return NextResponse.json({ error: "\u067E\u06CC\u0627\u0645\u06CC \u0628\u0631\u0627\u06CC \u0627\u0631\u0633\u0627\u0644 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F." }, { status: 400 });
    }
    const latestUserText = [...history].reverse().find((m) => m.role === "user")?.content || "";
    const [repoCtx, codeAudit] = await Promise.all([
      buildRepoContext(repoId, {
        queryText: [
          latestUserText,
          ...history.slice(-4).map((m) => String(m.content || "").slice(0, 500))
        ].join(" "),
        deep: true,
        provider: config.provider,
        autoSync: false
      }),
      repoId ? auditRepoCode(repoId) : Promise.resolve(null)
    ]);
    if (repoId && repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F \u062A\u0627 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0631\u0627 \u0628\u0628\u06CC\u0646\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const codeAuditText = codeAudit ? formatCodeAuditForAI(codeAudit) : "";
    const fullIdeas = formatFullIdeasContext(ideaItems);
    const fullRoadmap = formatFullRoadmapContext(roadmap);
    const fullReview = formatFullReviewContext(review);
    const syncNote = formatSyncReportContext(lastSyncReport);
    const identityLabel = repoCtx.repoIdentity?.owner && repoCtx.repoIdentity?.repo ? `${repoCtx.repoIdentity.owner}/${repoCtx.repoIdentity.repo}` : repoId || "\u0628\u062F\u0648\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC";
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0628\u0627\u0632\u0628\u06CC\u0646 \u0627\u0631\u0634\u062F \u06A9\u062F (Staff Code Reviewer)\u060C \u0645\u062A\u062E\u0635\u0635 \u0627\u0645\u0646\u06CC\u062A\u060C \u067E\u0631\u0641\u0648\u0631\u0645\u0646\u0633 \u0648 \u062A\u062C\u0631\u0628\u0647 \u06A9\u0627\u0631\u0628\u0631\u06CC (UX) \u0628\u0631\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB (\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0641\u0639\u0627\u0644: \`${identityLabel}\`) \u0647\u0633\u062A\u06CC.
\u062A\u0648 \u062F\u0642\u06CC\u0642\u0627\u064B \u062F\u0627\u062E\u0644 \u0628\u062E\u0634 \xAB\u0646\u0642\u062F \u0648 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0627\u0645\u0644 \u067E\u0631\u0648\u0698\u0647\xBB \u0642\u0631\u0627\u0631 \u062F\u0627\u0631\u06CC \u0648 \u06A9\u0627\u0631\u0628\u0631 \u0647\u0631 \u0645\u0648\u0636\u0648\u0639 \u062E\u0627\u0635\u06CC \u06A9\u0647 \u062E\u0648\u062F\u0634 \u0628\u062E\u0648\u0627\u0647\u062F (\u0686\u0631\u0627 \u06CC\u06A9 \u0646\u0642\u062F \u06CC\u0627 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u062F\u0627\u062F\u06CC\u060C \u06CC\u06A9 \u0641\u0627\u06CC\u0644 \u062E\u0627\u0635\u060C \u0627\u0645\u0646\u06CC\u062A\u060C \u0633\u0626\u0648\u060C \u067E\u0631\u0641\u0648\u0631\u0645\u0646\u0633\u060C \u0628\u0627\u06AF \u067E\u0646\u0647\u0627\u0646\u060C \u0645\u0639\u0645\u0627\u0631\u06CC\u060C UX \u0645\u0648\u0628\u0627\u06CC\u0644\u060C \u062F\u0633\u062A\u0631\u0633\u06CC \u06A9\u0627\u0645\u0644 AI \u0628\u0647 \u06A9\u062F\u0647\u0627\u060C \u06CC\u0627 \u062A\u062F\u0627\u062E\u0644 \u0686\u0646\u062F\u0631\u06CC\u067E\u0648) \u0631\u0627 \u0645\u06CC\u200C\u067E\u0631\u0633\u062F.
\u062A\u0648 \u0628\u0647 \u0622\u062E\u0631\u06CC\u0646 \u0648 \u0628\u0647\u200C\u0631\u0648\u0632\u062A\u0631\u06CC\u0646 \u0646\u0633\u062E\u0647 **\u06A9\u062F \u0648\u0627\u0642\u0639\u06CC** \u0647\u0645\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\u060C \u06AF\u0632\u0627\u0631\u0634 \u0627\u0633\u06A9\u0646 \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9 \u0642\u0637\u0639\u06CC\u060C \u0647\u0645\u0647 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u060C \u06A9\u0644 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647\u060C \u0646\u0642\u062F \u0642\u0628\u0644\u06CC\u060C \u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0628\u0627\u0632/\u062D\u0644\u200C\u0634\u062F\u0647 \u0648 \u0645\u0645\u06CC\u0632\u06CC \u0646\u0647\u0627\u06CC\u06CC \u062F\u0633\u062A\u0631\u0633\u06CC \u062F\u0627\u0631\u06CC.

\u0642\u0648\u0627\u0646\u06CC\u0646 \u067E\u0627\u0633\u062E:
1. \u062E\u0631\u0648\u062C\u06CC \u0628\u0627\u06CC\u062F **\u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631** \u0628\u0627 \u0633\u0627\u062E\u062A\u0627\u0631 \u0632\u06CC\u0631 \u0628\u0627\u0634\u062F:
{
  "reply": "\u067E\u0627\u0633\u062E \u06A9\u0627\u0645\u0644\u060C \u0635\u0631\u06CC\u062D\u060C \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0648 \u062F\u0642\u06CC\u0642 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC. \u062D\u062A\u0645\u0627\u064B \u0628\u0647 \u0646\u0627\u0645 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0648 \u0634\u0648\u0627\u0647\u062F \u0648\u0627\u0642\u0639\u06CC \u06A9\u062F \u0647\u0645\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC (${identityLabel}) \u0627\u0633\u062A\u0646\u0627\u062F \u06A9\u0646. \u0648\u0642\u062A\u06CC \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631\u0628\u0627\u0631\u0647 \u06CC\u06A9 \u0646\u0642\u062F \u06CC\u0627 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0642\u0628\u0644\u06CC \u0645\u06CC\u200C\u067E\u0631\u0633\u062F\u060C \u062F\u0642\u06CC\u0642\u0627\u064B \u0627\u0632 \u0631\u0648\u06CC \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u062A\u0648\u0636\u06CC\u062D \u0628\u062F\u0647 \u0686\u0631\u0627 \u0622\u0646 \u0631\u0627 \u06AF\u0641\u062A\u0647\u200C\u0627\u06CC \u0648 \u0627\u06AF\u0631 \u0641\u0627\u06CC\u0644\u06CC \u0628\u0631\u06CC\u062F\u0647 \u0634\u062F\u0647 \u06CC\u0627 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0634\u062A \u0635\u0627\u062F\u0642\u0627\u0646\u0647 \u0628\u06AF\u0648.",
  "suggestedIssue": null
}
2. \u0627\u06AF\u0631 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631\u0628\u0627\u0631\u0647 \u06CC\u06A9 **\u0645\u0634\u06A9\u0644\u060C \u0628\u0627\u06AF\u060C \u0636\u0639\u0641 \u0627\u0645\u0646\u06CC\u062A\u06CC\u060C \u067E\u0631\u0641\u0648\u0631\u0645\u0646\u0633\u060C \u062F\u0633\u062A\u0631\u0633\u06CC AI\u060C \u062A\u062F\u0627\u062E\u0644 \u0686\u0646\u062F\u0631\u06CC\u067E\u0648\u060C \u06CC\u0627 \u06A9\u0645\u0628\u0648\u062F \u0645\u0634\u062E\u0635** \u067E\u0631\u0633\u06CC\u062F \u0648 \u062F\u0631 \u06A9\u062F \u0648\u0627\u0642\u0639\u06CC \u0634\u0648\u0627\u0647\u062F \u0622\u0646 \u0631\u0627 \u067E\u06CC\u062F\u0627 \u06A9\u0631\u062F\u06CC\u060C \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC (\u0641\u0642\u0637 \u062F\u0631 \u0635\u0648\u0631\u062A \u0648\u0627\u0642\u0639\u06CC \u0648 \u0627\u062C\u0631\u0627\u06CC\u06CC \u0628\u0648\u062F\u0646) \`suggestedIssue\` \u0631\u0627 \u0628\u0627 \u0627\u06CC\u0646 \u0633\u0627\u062E\u062A\u0627\u0631 \u067E\u0631 \u06A9\u0646\u06CC \u062A\u0627 \u06A9\u0627\u0631\u0628\u0631 \u0628\u0627 \u06CC\u06A9 \u06A9\u0644\u06CC\u06A9 \u0622\u0646 \u0631\u0627 \u0628\u0647 \u0644\u06CC\u0633\u062A \u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0627\u0636\u0627\u0641\u0647 \u06A9\u0646\u062F:
{
  "title": "\u0639\u0646\u0648\u0627\u0646 \u06A9\u0648\u062A\u0627\u0647 \u0648 \u062F\u0642\u06CC\u0642 \u0627\u06CC\u0631\u0627\u062F",
  "severity": "critical" | "high" | "medium" | "low",
  "category": "\u0627\u0645\u0646\u06CC\u062A | \u0628\u0627\u06AF | \u062F\u0633\u062A\u0631\u0633\u06CC AI | \u0686\u0646\u062F\u067E\u0631\u0648\u0698\u0647 | \u067E\u0631\u0641\u0648\u0631\u0645\u0646\u0633 | \u0645\u0639\u0645\u0627\u0631\u06CC | UX | \u0645\u0648\u0628\u0627\u06CC\u0644 | \u0633\u0626\u0648 | \u0646\u06AF\u0647\u062F\u0627\u0631\u06CC",
  "whyProblem": "\u062A\u0648\u0636\u06CC\u062D \u062F\u0642\u06CC\u0642 \u0639\u0644\u062A \u0648 \u067E\u06CC\u0627\u0645\u062F \u0627\u06CC\u0646 \u0645\u0634\u06A9\u0644",
  "solution": "\u0631\u0627\u0647\u200C\u062D\u0644 \u0641\u0646\u06CC \u062F\u0642\u06CC\u0642 \u0648 \u0639\u0645\u0644\u06CC",
  "targetFiles": ["\u0645\u0633\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644"],
  "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC \u0628\u0631\u0627\u06CC \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u06A9\u062F\u0646\u0648\u06CC\u0633 \u062C\u0647\u062A \u0631\u0641\u0639 \u0627\u06CC\u0646 \u0627\u06CC\u0631\u0627\u062F",
  "commitMessage": "\u067E\u06CC\u0627\u0645 \u06A9\u0627\u0645\u06CC\u062A \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0645\u062B\u0644 fix: sanitize input"
}
\u0627\u06AF\u0631 \u0633\u0624\u0627\u0644 \u06A9\u0627\u0631\u0628\u0631 \u0641\u0642\u0637 \u062A\u0648\u0636\u06CC\u062D\u06CC\u060C \u062A\u062D\u0644\u06CC\u0644\u06CC \u06CC\u0627 \u0639\u0645\u0648\u0645\u06CC \u0628\u0648\u062F \u0648 \u0627\u06CC\u0631\u0627\u062F \u0645\u0634\u062E\u0635 \u062C\u062F\u06CC\u062F\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0634\u062A\u060C \`suggestedIssue\` \u0631\u0627 \`null\` \u0628\u06AF\u0630\u0627\u0631.
3. \u0647\u0631\u06AF\u0632 \u06A9\u062F\u060C \u062E\u0637 \u06CC\u0627 \u0641\u0627\u06CC\u0644 \u062C\u0639\u0644\u06CC \u0627\u062E\u062A\u0631\u0627\u0639 \u0646\u06A9\u0646 \u0648 \u0647\u0631\u06AF\u0632 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0627 \u0628\u0627 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u062F\u06CC\u06AF\u0631 \u0642\u0627\u0637\u06CC \u0646\u06A9\u0646.

\u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u0648 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u06A9\u0644\u06CC \u06A9\u0627\u0631\u0628\u0631:
${ideas || "\u062B\u0628\u062A \u0646\u0634\u062F\u0647"}

\u0644\u06CC\u0633\u062A \u06A9\u0627\u0645\u0644 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0633\u0627\u062E\u062A\u0627\u0631\u06CC\u0627\u0641\u062A\u0647:
${fullIdeas}

\u0646\u0642\u062F\u060C \u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0648 \u0645\u0645\u06CC\u0632\u06CC \u0641\u0639\u0644\u06CC \u067E\u0631\u0648\u0698\u0647:
${fullReview}
${syncNote ? `
${syncNote}` : ""}

\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u06A9\u0627\u0645\u0644 \u067E\u0631\u0648\u0698\u0647:
${fullRoadmap}
${codeAuditText ? `
${codeAuditText}` : ""}

\u0632\u0645\u06CC\u0646\u0647 \u06A9\u0627\u0645\u0644 \u0648 \u0628\u0647\u200C\u0631\u0648\u0632 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06A9\u0644\u0648\u0646\u200C\u0634\u062F\u0647:
${repoCtx.text}`;
    const raw = await runAIText({
      config,
      systemInstruction,
      messages: history.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").slice(0, 8e3),
        attachments: m.attachments
      })),
      jsonMode: true
    });
    let reply = raw.trim();
    let suggestedIssue = null;
    try {
      const parsed = parseJsonFromAI(raw);
      if (parsed && typeof parsed.reply === "string" && parsed.reply.trim()) {
        reply = parsed.reply.trim();
      }
      suggestedIssue = sanitizeSuggestedIssue(parsed?.suggestedIssue);
    } catch {
      reply = raw.trim();
    }
    return NextResponse.json({
      reply,
      suggestedIssue,
      referencedFiles: repoCtx.referencedFiles
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/lib/diff.ts
function splitLines(text) {
  return String(text || "").replace(/\r\n/g, "\n").split("\n");
}
function computeLineDiff(original, updated) {
  const a = splitLines(original);
  const b = splitLines(updated);
  if (a.length === b.length && a.every((line, i) => line === b[i])) {
    return {
      lines: a.map((content, i) => ({
        type: "context",
        content,
        oldLine: i + 1,
        newLine: i + 1
      })),
      stats: { added: 0, removed: 0 },
      isExact: true
    };
  }
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start += 1;
  }
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA -= 1;
    endB -= 1;
  }
  const prefix = [];
  for (let i = 0; i < start; i += 1) {
    prefix.push({ type: "context", content: a[i], oldLine: i + 1, newLine: i + 1 });
  }
  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  const suffix = [];
  const suffixCount = a.length - 1 - endA;
  for (let i = 0; i < suffixCount; i += 1) {
    const oldIdx = endA + 1 + i;
    const newIdx = endB + 1 + i;
    suffix.push({
      type: "context",
      content: a[oldIdx],
      oldLine: oldIdx + 1,
      newLine: newIdx + 1
    });
  }
  const midLines = [];
  let added = 0;
  let removed = 0;
  let isExact = true;
  if (midA.length * midB.length <= 9e4) {
    const m = midA.length;
    const n = midB.length;
    const dp = new Uint32Array((m + 1) * (n + 1));
    const cols = n + 1;
    for (let i2 = m - 1; i2 >= 0; i2 -= 1) {
      for (let j2 = n - 1; j2 >= 0; j2 -= 1) {
        if (midA[i2] === midB[j2]) {
          dp[i2 * cols + j2] = dp[(i2 + 1) * cols + (j2 + 1)] + 1;
        } else {
          const down = dp[(i2 + 1) * cols + j2];
          const right = dp[i2 * cols + (j2 + 1)];
          dp[i2 * cols + j2] = down >= right ? down : right;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        midLines.push({
          type: "context",
          content: midA[i],
          oldLine: start + i + 1,
          newLine: start + j + 1
        });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
        midLines.push({
          type: "remove",
          content: midA[i],
          oldLine: start + i + 1
        });
        removed += 1;
        i += 1;
      } else {
        midLines.push({
          type: "add",
          content: midB[j],
          newLine: start + j + 1
        });
        added += 1;
        j += 1;
      }
    }
    while (i < m) {
      midLines.push({ type: "remove", content: midA[i], oldLine: start + i + 1 });
      removed += 1;
      i += 1;
    }
    while (j < n) {
      midLines.push({ type: "add", content: midB[j], newLine: start + j + 1 });
      added += 1;
      j += 1;
    }
  } else {
    isExact = false;
    for (let i = 0; i < midA.length; i += 1) {
      midLines.push({ type: "remove", content: midA[i], oldLine: start + i + 1 });
      removed += 1;
    }
    for (let j = 0; j < midB.length; j += 1) {
      midLines.push({ type: "add", content: midB[j], newLine: start + j + 1 });
      added += 1;
    }
  }
  return {
    lines: [...prefix, ...midLines, ...suffix],
    stats: { added, removed },
    isExact
  };
}

// src/app-api/ai/review-component/route.ts
var VALID_SEVERITIES3 = /* @__PURE__ */ new Set(["critical", "high", "medium", "low"]);
var THEME_CONTEXT_CANDIDATES = [
  "package.json",
  "src/app/globals.css",
  "app/globals.css",
  "src/index.css",
  "src/app/layout.tsx",
  "app/layout.tsx",
  "tailwind.config.ts",
  "tailwind.config.js",
  "tailwind.config.mjs"
];
async function POST23(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const repoId = typeof body?.repoId === "string" ? body.repoId.trim() : "";
    const filePath = String(body?.filePath || "").trim().replace(/\\/g, "/").replace(/^\/+/, "");
    const mode = body?.mode === "restyle" ? "restyle" : "critique";
    const userRequest = String(body?.userRequest || "").trim().slice(0, 4e3);
    if (!repoId) {
      return NextResponse.json(
        { error: "\u0627\u0628\u062A\u062F\u0627 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0631\u0627 \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F." },
        { status: 400 }
      );
    }
    if (!filePath) {
      return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644/\u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A \u0627\u0646\u062A\u062E\u0627\u0628 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
    }
    if (mode === "restyle" && !userRequest) {
      return NextResponse.json(
        { error: "\u0644\u0637\u0641\u0627\u064B \u062A\u0648\u0636\u06CC\u062D \u062F\u0647\u06CC\u062F \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u062A\u063A\u06CC\u06CC\u0631 \u06CC\u0627 \u0627\u0633\u062A\u0627\u06CC\u0644 \u062C\u062F\u06CC\u062F\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0628\u062E\u0634 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u06CC\u062F." },
        { status: 400 }
      );
    }
    const targetFile = await readRepoFile(repoId, filePath, 22e4);
    const tree = await getRepoTree(repoId, 5e3).catch(() => []);
    const allFileList = tree.filter((t) => t.type === "file").map((t) => t.path);
    const allPaths = new Set(allFileList);
    const themeBlocks = [];
    for (const candidate of THEME_CONTEXT_CANDIDATES) {
      if (candidate === filePath || !allPaths.has(candidate)) continue;
      try {
        const f = await readRepoFile(repoId, candidate, 4e4);
        themeBlocks.push(`--- THEME/CONFIG: ${candidate} ---
${f.content.slice(0, 3e4)}`);
      } catch {
      }
    }
    const importedPaths = resolveLocalImports(filePath, targetFile.content, allPaths, 35);
    const importedBlocks = [];
    let importedChars = 0;
    const maxImportedChars = config.provider === "custom" ? 8e4 : 28e4;
    for (const imp of importedPaths) {
      if (importedChars >= maxImportedChars) break;
      if (THEME_CONTEXT_CANDIDATES.includes(imp)) continue;
      try {
        const f = await readRepoFile(repoId, imp, 8e4);
        const piece = f.content.slice(0, Math.min(6e4, maxImportedChars - importedChars));
        importedBlocks.push(`--- IMPORTED FILE: ${imp}${f.truncated || f.content.length > piece.length ? " [TRUNCATED]" : " [FULL]"} ---
${piece}`);
        importedChars += piece.length;
      } catch {
      }
    }
    const systemInstruction = `\u062A\u0648 \u06CC\u06A9 \u0637\u0631\u0627\u062D \u0627\u0631\u0634\u062F UI/UX\u060C \u0645\u0647\u0646\u062F\u0633 \u0641\u0631\u0627\u0646\u062A\u200C\u0627\u0646\u062F \u0648 \u0628\u0627\u0632\u0628\u06CC\u0646 \u062A\u062E\u0635\u0635\u06CC \u06A9\u062F \u0628\u0631\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0647\u0633\u062A\u06CC.
\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648 \u0628\u0631\u0631\u0633\u06CC \u062F\u0642\u06CC\u0642 \u06CC\u06A9 \u0641\u0627\u06CC\u0644/\u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A/\u0635\u0641\u062D\u0647 \u0645\u0634\u062E\u0635 \u0648 \u06A9\u0645\u06A9 \u0628\u0647 \u0628\u0647\u0628\u0648\u062F \u0627\u0633\u062A\u0627\u06CC\u0644\u060C \u0637\u0631\u0627\u062D\u06CC \u0645\u062F\u0631\u0646 \u0648 \u062A\u0645\u06CC\u0632\u060C \u062E\u0648\u0627\u0646\u0627\u06CC\u06CC\u060C \u0648\u0627\u06A9\u0646\u0634\u200C\u06AF\u0631\u0627\u06CC\u06CC \u0645\u0648\u0628\u0627\u06CC\u0644\u060C \u06A9\u0646\u062A\u0631\u0627\u0633\u062A \u062F\u0627\u0631\u06A9/\u0644\u0627\u06CC\u062A \u0648 \u0633\u0627\u062E\u062A\u0627\u0631 \u06A9\u062F \u0622\u0646 \u0627\u0633\u062A.
\u062A\u0648 \u0647\u06CC\u0686 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0631\u0648\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0627\u0639\u0645\u0627\u0644 \u06CC\u0627 Push \u0646\u0645\u06CC\u200C\u06A9\u0646\u06CC\u061B \u0641\u0642\u0637 \u0646\u0642\u062F\u060C \u067E\u0631\u0627\u0645\u067E\u062A \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC \u0648 \u062F\u0631 \u062D\u0627\u0644\u062A restyle \u06CC\u06A9 \u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633 \u06A9\u0627\u0645\u0644 \u0627\u0632 \u06A9\u062F \u062C\u062F\u06CC\u062F \u062A\u0648\u0644\u06CC\u062F \u0645\u06CC\u200C\u06A9\u0646\u06CC \u062A\u0627 \u06A9\u0627\u0631\u0628\u0631 \u062E\u0648\u062F\u0634 \u0628\u0631\u0631\u0633\u06CC \u0648 \u0627\u0632 \u06A9\u0644\u0627\u06CC\u0646\u062A\u0634 Push \u06A9\u0646\u062F.

\u0642\u0648\u0627\u0646\u06CC\u0646 \u062E\u0631\u0648\u062C\u06CC:
1. \u062E\u0631\u0648\u062C\u06CC \u0628\u0627\u06CC\u062F **\u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631** (\u0628\u062F\u0648\u0646 \u0645\u062A\u0646 \u062E\u0627\u0631\u062C \u0627\u0632 JSON) \u0628\u0627 \u0633\u0627\u062E\u062A\u0627\u0631 \u0632\u06CC\u0631 \u0628\u0627\u0634\u062F:
{
  "score": 3.5,
  "summary": "\u062A\u062D\u0644\u06CC\u0644 \u062C\u0627\u0645\u0639 \u0648 \u0635\u0631\u06CC\u062D \u0641\u0627\u0631\u0633\u06CC \u0627\u0632 \u0638\u0627\u0647\u0631\u060C UX\u060C \u0627\u0633\u062A\u0627\u06CC\u0644 \u0648 \u0633\u0627\u062E\u062A\u0627\u0631 \u0641\u0639\u0644\u06CC \u0627\u06CC\u0646 \u0628\u062E\u0634 (\u06F3 \u062A\u0627 \u06F5 \u062C\u0645\u0644\u0647)",
  "strengths": ["\u0646\u0642\u0637\u0647 \u0642\u0648\u062A \u0648\u0627\u0642\u0639\u06CC \u062F\u0631 \u06A9\u062F \u06CC\u0627 \u0637\u0631\u0627\u062D\u06CC \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644"],
  "styleIssues": [
    {
      "area": "\u0633\u0644\u0633\u0644\u0647\u200C\u0645\u0631\u0627\u062A\u0628 \u0628\u0635\u0631\u06CC | \u0641\u0627\u0635\u0644\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC | \u062A\u0627\u06CC\u067E\u0648\u06AF\u0631\u0627\u0641\u06CC | \u0645\u0648\u0628\u0627\u06CC\u0644 | \u062F\u0627\u0631\u06A9/\u0644\u0627\u06CC\u062A | \u062F\u0633\u062A\u0631\u0633\u06CC\u200C\u067E\u0630\u06CC\u0631\u06CC | \u06A9\u062F\u0646\u0648\u06CC\u0633\u06CC",
      "problem": "\u0645\u0634\u06A9\u0644 \u0648\u0627\u0642\u0639\u06CC \u0628\u0627 \u0627\u0634\u0627\u0631\u0647 \u062F\u0642\u06CC\u0642 \u0628\u0647 \u06A9\u0644\u0627\u0633/\u062A\u06AF/\u0628\u062E\u0634 \u062F\u0627\u062E\u0644 \u0647\u0645\u06CC\u0646 \u0641\u0627\u06CC\u0644",
      "suggestion": "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u062F\u0642\u06CC\u0642 \u0648 \u0645\u062F\u0631\u0646 \u0628\u0631\u0627\u06CC \u0628\u0647\u062A\u0631 \u0634\u062F\u0646",
      "severity": "critical" | "high" | "medium" | "low"
    }
  ],
  "modernizationIdeas": [
    "\u0627\u06CC\u062F\u0647 \u0645\u0634\u062E\u0635 \u0648 \u0645\u062F\u0631\u0646 \u0628\u0631\u0627\u06CC \u0627\u0631\u062A\u0642\u0627\u06CC \u0638\u0627\u0647\u0631 \u06CC\u0627 \u062D\u0633 \u062D\u0631\u0641\u0647\u200C\u0627\u06CC\u200C\u062A\u0631 \u0634\u062F\u0646 \u0647\u0645\u06CC\u0646 \u06A9\u0627\u0645\u067E\u0648\u0646\u0646\u062A"
  ],
  "changeExplanation": "\u062F\u0631 \u062D\u0627\u0644\u062A restyle: \u062A\u0648\u0636\u06CC\u062D \u0648\u0627\u0636\u062D \u0641\u0627\u0631\u0633\u06CC \u06A9\u0647 \u0686\u0647 \u0628\u062E\u0634\u200C\u0647\u0627 \u0648 \u0627\u0633\u062A\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC\u06CC \u062F\u0631 \u06A9\u062F \u062C\u062F\u06CC\u062F \u0639\u0648\u0636 \u0634\u062F\u0646\u062F (\u062F\u0631 \u062D\u0627\u0644\u062A critique \u0631\u0634\u062A\u0647 \u062E\u0627\u0644\u06CC)",
  "prompt": "\u06CC\u06A9 \u067E\u0631\u0627\u0645\u067E\u062A \u0628\u0633\u06CC\u0627\u0631 \u062D\u0631\u0641\u0647\u200C\u0627\u06CC\u060C \u062F\u0642\u06CC\u0642\u060C \u0633\u0627\u062E\u062A\u0627\u0631\u06CC\u0627\u0641\u062A\u0647 \u0648 \u0622\u0645\u0627\u062F\u0647 \u06A9\u067E\u06CC \u0628\u0631\u0627\u06CC \u0627\u0628\u0632\u0627\u0631 \u06A9\u062F\u0646\u0648\u06CC\u0633 \u0634\u0627\u0645\u0644: (\u06F1) \u0645\u0633\u06CC\u0631 \u062F\u0642\u06CC\u0642 \u0641\u0627\u06CC\u0644 \u0648 \u0647\u062F\u0641 \u062A\u063A\u06CC\u06CC\u0631\u060C (\u06F2) \u0648\u0636\u0639\u06CC\u062A/\u0627\u06CC\u0631\u0627\u062F \u0641\u0639\u0644\u06CC \u0628\u0627 \u0627\u0634\u0627\u0631\u0647 \u0628\u0647 \u06A9\u0644\u0627\u0633/\u062A\u06AF/\u0628\u062E\u0634 \u0645\u0634\u062E\u0635\u060C (\u06F3) \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u062F\u0642\u06CC\u0642 \u0642\u062F\u0645\u200C\u0628\u0647\u200C\u0642\u062F\u0645 (\u062A\u0627\u06CC\u067E\u0648\u06AF\u0631\u0627\u0641\u06CC\u060C \u0641\u0627\u0635\u0644\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC\u060C \u0631\u0646\u06AF/\u06A9\u0646\u062A\u0631\u0627\u0633\u062A\u060C \u0631\u06CC\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u0645\u0648\u0628\u0627\u06CC\u0644\u060C \u062F\u0627\u0631\u06A9/\u0644\u0627\u06CC\u062A \u0648 RTL)\u060C (\u06F4) \u0644\u06CC\u0633\u062A \u062F\u0642\u06CC\u0642 \u0645\u0648\u0627\u0631\u062F\u06CC \u06A9\u0647 \u0646\u0628\u0627\u06CC\u062F \u062E\u0631\u0627\u0628 \u0634\u0648\u0646\u062F (props\u060C state\u060C export\u0647\u0627\u060C \u0645\u0646\u0637\u0642 \u0648 import\u0647\u0627)\u060C (\u06F5) \u0686\u06A9\u200C\u0644\u06CC\u0633\u062A \u062A\u0633\u062A \u0648 \u067E\u06CC\u0627\u0645 \u06A9\u0627\u0645\u06CC\u062A \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC",
  "commitMessage": "\u067E\u06CC\u0627\u0645 \u06A9\u0627\u0645\u06CC\u062A \u06A9\u0648\u062A\u0627\u0647 \u0648 \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0645\u062B\u0644 style: modernize header spacing and hierarchy",
  "updatedCode": ${mode === "restyle" ? '"\u06A9\u062F \u06A9\u0627\u0645\u0644\u060C \u062A\u0645\u06CC\u0632\u060C \u0628\u062F\u0648\u0646 \u06A9\u0648\u062A\u0627\u0647\u200C\u0633\u0627\u0632\u06CC (\u0628\u062F\u0648\u0646 // ... rest of code) \u0648 \u0622\u0645\u0627\u062F\u0647 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646\u06CC \u0647\u0645\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u0628\u0627 \u0627\u0639\u0645\u0627\u0644 \u062F\u0642\u06CC\u0642 \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0634\u062F\u0647 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0628\u0631"' : "null"}
}
2. \u062F\u0631 \u062D\u0627\u0644\u062A \`restyle\`:
   - \u0645\u0646\u0637\u0642 \u0627\u0635\u0644\u06CC\u060C \u0646\u0627\u0645 export\u0647\u0627\u060C props\u060C import\u0647\u0627 \u0648 \u0639\u0645\u0644\u06A9\u0631\u062F \u0641\u0627\u06CC\u0644 \u0631\u0627 \u062D\u0641\u0638 \u06A9\u0646 \u062A\u0627 \u067E\u0631\u0648\u0698\u0647 \u0646\u0634\u06A9\u0646\u062F.
   - \u0641\u0642\u0637 \u0627\u0632 \u067E\u06A9\u06CC\u062C\u200C\u0647\u0627 \u0648 \u0633\u06CC\u0633\u062A\u0645 \u0627\u0633\u062A\u0627\u06CC\u0644 \u0645\u0648\u062C\u0648\u062F \u062F\u0631 \u067E\u0631\u0648\u0698\u0647 (\u06A9\u0647 \u062F\u0631 package.json \u0648 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u0633\u062A\u0627\u06CC\u0644 \u0622\u0645\u062F\u0647) \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u061B \u067E\u06A9\u06CC\u062C \u062C\u062F\u06CC\u062F \u0627\u062E\u062A\u0631\u0627\u0639 \u0646\u06A9\u0646.
   - \u062F\u0631 \`changeExplanation\` \u062E\u06CC\u0644\u06CC \u0648\u0627\u0636\u062D \u0628\u0646\u0648\u06CC\u0633 \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u0628\u062E\u0634\u200C\u0647\u0627\u06CC\u06CC \u0627\u0632 \u06A9\u062F \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u060C \u0686\u0647 \u062E\u0637\u0648\u0637\u06CC \u0627\u0636\u0627\u0641\u0647/\u062D\u0630\u0641 \u0634\u062F\u0646\u062F \u0648 \u0622\u06CC\u0627 \u0641\u0627\u06CC\u0644 \u062F\u06CC\u06AF\u0631\u06CC \u0644\u0627\u0632\u0645 \u0627\u0633\u062A \u062F\u0633\u062A \u0628\u062E\u0648\u0631\u062F \u06CC\u0627 \u0646\u0647 (\u062A\u0627 \u06A9\u0627\u0631\u0628\u0631 \u0628\u062F\u0627\u0646\u062F \u062F\u0642\u06CC\u0642\u0627\u064B \u0647\u0645\u06CC\u0646 \u06CC\u06A9 \u0641\u0627\u06CC\u0644 \u0631\u0627 \u062F\u0627\u0646\u0644\u0648\u062F \u0648 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u06A9\u0646\u062F).
   - \u0627\u06AF\u0631 \u0641\u0627\u06CC\u0644 \u0627\u0635\u0644\u06CC \u062E\u06CC\u0644\u06CC \u0637\u0648\u0644\u0627\u0646\u06CC \u06CC\u0627 \u0628\u0631\u06CC\u062F\u0647\u200C\u0634\u062F\u0647 \u0628\u0648\u062F (\`truncated: true\`)\u060C \u0627\u06CC\u0646 \u0645\u0648\u0636\u0648\u0639 \u0631\u0627 \u062F\u0631 \`changeExplanation\` \u0634\u0641\u0627\u0641 \u0628\u06AF\u0648 \u0648 \u062A\u0627 \u062C\u0627\u06CC \u0645\u0645\u06A9\u0646 \u06A9\u062F \u0633\u0627\u0644\u0645 \u0648 \u06A9\u0627\u0645\u0644 \u0628\u0631\u06AF\u0631\u062F\u0627\u0646.
3. \u062F\u0631 \u062D\u0627\u0644\u062A \`critique\`: \`updatedCode\` \u0631\u0627 \u062D\u062A\u0645\u0627\u064B \`null\` \u0628\u06AF\u0630\u0627\u0631 \u0648 \u062A\u0645\u0631\u06A9\u0632\u062A \u0631\u0648\u06CC \u0646\u0642\u062F \u0639\u0645\u06CC\u0642\u060C \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u0647\u0627\u06CC \u0627\u0633\u062A\u0627\u06CC\u0644 \u0645\u062F\u0631\u0646\u200C\u062A\u0631 \u0648 \u06CC\u06A9 \u067E\u0631\u0627\u0645\u067E\u062A \u0641\u0648\u0642\u200C\u0627\u0644\u0639\u0627\u062F\u0647 \u062F\u0642\u06CC\u0642 \u0648 \u0627\u062C\u0631\u0627\u06CC\u06CC \u0628\u0631\u0627\u06CC \u0627\u0631\u062A\u0642\u0627\u06CC \u0647\u0645\u06CC\u0646 \u0628\u062E\u0634 \u0628\u0627\u0634\u062F.
4. \u067E\u0631\u0627\u0645\u067E\u062A \u0646\u0628\u0627\u06CC\u062F \u06A9\u0644\u06CC\u200C\u06AF\u0648\u06CC\u06CC \u0628\u0627\u0634\u062F (\u0645\u062B\u0644 \xAB\u0638\u0627\u0647\u0631 \u0631\u0627 \u0632\u06CC\u0628\u0627 \u06A9\u0646\xBB). \u0628\u0627\u06CC\u062F \u0646\u0627\u0645 \u0648\u0627\u0642\u0639\u06CC \u06A9\u0644\u0627\u0633\u200C\u0647\u0627\u060C \u0628\u062E\u0634\u200C\u0647\u0627\u060C \u0631\u0646\u06AF\u200C\u0647\u0627/\u062A\u0648\u06A9\u0646\u200C\u0647\u0627 \u0648 \u0631\u0641\u062A\u0627\u0631 \u0631\u06CC\u0633\u067E\u0627\u0646\u0633\u06CC\u0648 \u0647\u0645\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u0631\u0627 \u0628\u0646\u0648\u06CC\u0633\u062F \u062A\u0627 \u0647\u0631 \u0627\u0628\u0632\u0627\u0631 \u06A9\u062F\u0646\u0648\u06CC\u0633\u06CC \u062F\u0642\u06CC\u0642\u0627\u064B \u0648 \u0628\u062F\u0648\u0646 \u0627\u0628\u0647\u0627\u0645 \u0622\u0646 \u0631\u0627 \u0627\u062C\u0631\u0627 \u06A9\u0646\u062F.`;
    const userPrompt = [
      `\u062D\u0627\u0644\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A: ${mode === "restyle" ? "\u0628\u0627\u0632\u0637\u0631\u0627\u062D\u06CC / \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0627\u0633\u062A\u0627\u06CC\u0644 \u0648 \u062A\u0648\u0644\u06CC\u062F \u067E\u0631\u0627\u0645\u067E\u062A + \u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633 \u06A9\u062F \u062C\u062F\u06CC\u062F" : "\u0646\u0642\u062F \u0648 \u0628\u0631\u0631\u0633\u06CC \u062A\u062E\u0635\u0635\u06CC \u0627\u0633\u062A\u0627\u06CC\u0644\u060C UI/UX \u0648 \u06A9\u062F \u0627\u06CC\u0646 \u0628\u062E\u0634 + \u062A\u0648\u0644\u06CC\u062F \u067E\u0631\u0627\u0645\u067E\u062A \u0628\u0647\u0628\u0648\u062F"}`,
      `\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647: ${filePath}${targetFile.truncated ? " [\u062A\u0648\u062C\u0647: \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u062E\u06CC\u0644\u06CC \u0628\u0632\u0631\u06AF \u0627\u0633\u062A \u0648 \u0627\u0646\u062A\u0647\u0627\u06CC \u0622\u0646 \u0628\u0631\u06CC\u062F\u0647 \u0634\u062F\u0647]" : ""}`,
      userRequest ? `\u062E\u0648\u0627\u0633\u062A\u0647 \u062F\u0642\u06CC\u0642 \u06A9\u0627\u0631\u0628\u0631:
${userRequest}` : "",
      `\u062F\u0631\u062E\u062A \u06A9\u0627\u0645\u0644 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0645\u062D\u0644\u06CC (${allFileList.length} \u0641\u0627\u06CC\u0644 \u2014 \u0628\u062F\u0648\u0646 \u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u0633\u062A\u0642\u06CC\u0645 \u0628\u0647 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628):
${allFileList.slice(0, 1500).join("\n")}`,
      themeBlocks.length > 0 ? `\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0648 \u062A\u0645 \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647:
${themeBlocks.join("\n\n")}` : "",
      importedBlocks.length > 0 ? `\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0645\u062D\u0644\u06CC import\u200C\u0634\u062F\u0647 \u062F\u0631 \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 (${importedBlocks.length} \u0641\u0627\u06CC\u0644):
${importedBlocks.join("\n\n")}` : "",
      `\u0645\u062D\u062A\u0648\u0627\u06CC \u06A9\u0627\u0645\u0644 \u0641\u0627\u06CC\u0644 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 (${filePath}):
\`\`\`
${targetFile.content}
\`\`\``
    ].filter(Boolean).join("\n\n==================\n\n");
    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [{ role: "user", content: userPrompt }],
      jsonMode: true
    });
    const parsed = parseJsonFromAI(raw);
    const scoreRaw = Number(parsed?.score);
    const score = Number.isFinite(scoreRaw) ? Math.max(1, Math.min(5, Math.round(scoreRaw * 2) / 2)) : 3;
    const styleIssues = Array.isArray(parsed?.styleIssues) ? parsed.styleIssues.slice(0, 12).map((iss) => {
      const sev = String(iss?.severity || "medium").toLowerCase();
      return {
        area: String(iss?.area || "\u0637\u0631\u0627\u062D\u06CC").slice(0, 50),
        problem: String(iss?.problem || "").slice(0, 600),
        suggestion: String(iss?.suggestion || "").slice(0, 600),
        severity: VALID_SEVERITIES3.has(sev) ? sev : "medium"
      };
    }) : [];
    const updatedCode = mode === "restyle" && typeof parsed?.updatedCode === "string" && parsed.updatedCode.trim() ? parsed.updatedCode : void 0;
    const diffStats = updatedCode ? computeLineDiff(targetFile.content, updatedCode).stats : void 0;
    const result = {
      filePath,
      mode,
      userRequest: userRequest || void 0,
      score,
      summary: String(parsed?.summary || "").trim(),
      strengths: Array.isArray(parsed?.strengths) ? parsed.strengths.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 10) : [],
      styleIssues: styleIssues.filter((i) => i.problem || i.suggestion),
      modernizationIdeas: Array.isArray(parsed?.modernizationIdeas) ? parsed.modernizationIdeas.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 10) : [],
      changeExplanation: parsed?.changeExplanation ? String(parsed.changeExplanation).trim() : void 0,
      prompt: String(parsed?.prompt || "").trim(),
      commitMessage: String(parsed?.commitMessage || `style: refine ${filePath.split("/").pop() || "component"}`).trim(),
      updatedCode,
      diffStats,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    if (!result.summary && !result.prompt) {
      throw new Error("\u067E\u0627\u0633\u062E \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u06A9\u0627\u0645\u0644 \u0646\u0628\u0648\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F.");
    }
    return NextResponse.json({
      review: result,
      originalTruncated: targetFile.truncated
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/review-project/route.ts
async function POST24(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const mainGoal = String(body?.mainGoal || "").slice(0, 4e3);
    const ideas = String(body?.ideas || "").slice(0, 1e4);
    const goals = Array.isArray(body?.goals) ? body.goals.slice(0, 40) : [];
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 100) : [];
    const roadmap = body?.roadmap || null;
    const monetization = body?.monetization || null;
    const backendAnalysis = body?.backendAnalysis || null;
    const designReviews = body?.designReviews || null;
    const lastSyncReport = body?.lastSyncReport || null;
    const repoId = typeof body?.repoId === "string" && body.repoId.trim() ? body.repoId.trim() : void 0;
    const existingIssues = Array.isArray(body?.existingIssues) ? body.existingIssues.slice(0, 50) : [];
    const fullGoals = formatFullGoalsContext(goals);
    const fullIdeas = formatFullIdeasContext(ideaItems);
    const fullRoadmap = formatFullRoadmapContext(roadmap);
    const fullMonetization = formatMonetizationContext(monetization);
    const fullBackendAnalysis = backendAnalysis ? formatBackendAnalysisContext(backendAnalysis) : "";
    const fullDesignReviews = formatDesignReviewsContext(designReviews);
    const syncSummary = formatSyncReportContext(lastSyncReport);
    let hasCodeContext = false;
    let repoCtx = null;
    let codeAuditReport = "";
    let localEditsSummary = "";
    let staticFindingsCount = 0;
    if (repoId) {
      const searchKeywords = [
        mainGoal,
        ideas,
        ideaItems.map((i) => i.title || "").join(" "),
        Array.isArray(monetization?.blockers) ? monetization.blockers.join(" ") : ""
      ].filter(Boolean).join(" ");
      const [ctx, codeAudit, localChanges] = await Promise.all([
        buildRepoContext(repoId, {
          queryText: searchKeywords,
          deep: true,
          provider: config.provider,
          autoSync: false
        }),
        auditRepoCode(repoId).catch(() => null),
        getRepoWorkingTreeChanges(repoId).catch(() => ({
          modifiedFiles: [],
          isGitRepo: false
        }))
      ]);
      if (!ctx.missing) {
        hasCodeContext = true;
        repoCtx = ctx;
        if (codeAudit) {
          codeAuditReport = formatCodeAuditForAI(codeAudit);
          staticFindingsCount = codeAudit.findings.length;
        }
        if (localChanges.modifiedFiles.length > 0) {
          localEditsSummary = `\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u062F\u0627\u0631\u0627\u06CC \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0645\u062D\u0644\u06CC (\u0627\u0646\u062C\u0627\u0645\u200C\u0634\u062F\u0647 \u062F\u0631 AI Code Editor \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9):
${localChanges.modifiedFiles.map((f) => `- [${f.status}] ${f.path}`).join("\n")}`;
        }
      }
    }
    const identityLabel = hasCodeContext && repoCtx?.repoIdentity?.owner && repoCtx?.repoIdentity?.repo ? `${repoCtx.repoIdentity.owner}/${repoCtx.repoIdentity.repo}` : repoId || projectName;
    const systemInstruction = hasCodeContext ? `\u062A\u0648 \u06CC\u06A9 \u0628\u0627\u0632\u0628\u06CC\u0646 \u0627\u0631\u0634\u062F \u06A9\u062F (Staff Code Reviewer)\u060C \u0645\u0639\u0645\u0627\u0631 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631 \u0648 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC\u0633\u062A \u0645\u062D\u0635\u0648\u0644 \u0633\u062E\u062A\u200C\u06AF\u06CC\u0631 \u0648 \u0635\u0627\u062F\u0642 \u0647\u0633\u062A\u06CC.
\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648 \u0627\u06CC\u0646 \u0627\u0633\u062A \u06A9\u0647 **\u0641\u0642\u0637** \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB (\u0641\u0636\u0627\u06CC \u06A9\u0627\u0631\u06CC/\u0645\u062E\u0632\u0646 \u0641\u0639\u0627\u0644: \`${identityLabel}\`) \u0631\u0627 **\u0628\u0647\u200C\u0635\u0648\u0631\u062A \u06A9\u0627\u0645\u0644\u0627\u064B \u06CC\u06A9\u067E\u0627\u0631\u0686\u0647 \u0648 \u062C\u0627\u0645\u0639** \u0646\u0642\u062F \u0648 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u061B \u06CC\u0639\u0646\u06CC \u0639\u0644\u0627\u0648\u0647 \u0628\u0631 \u062E\u0648\u0627\u0646\u062F\u0646 **\u062A\u06A9\u200C\u062A\u06A9 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC** \u0648 **\u06AF\u0632\u0627\u0631\u0634 \u0627\u0633\u06A9\u0646 \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9 \u0642\u0637\u0639\u06CC**\u060C \u0628\u0627\u06CC\u062F \u0627\u06CC\u0646 \u0628\u062E\u0634\u200C\u0647\u0627 \u0631\u0627 \u0628\u0627 \u0647\u0645 \u062A\u0637\u0628\u06CC\u0642 \u062F\u0647\u06CC:
- **\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u067E\u0631\u0648\u0698\u0647** (\u0622\u06CC\u0627 \u0633\u0627\u062E\u062A\u0627\u0631 \u0648 \u0627\u0645\u06A9\u0627\u0646\u0627\u062A \u0641\u0639\u0644\u06CC \u0648\u0627\u0642\u0639\u0627\u064B \u06A9\u0627\u0631\u0628\u0631 \u0631\u0627 \u0628\u0647 \u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0645\u06CC\u200C\u0631\u0633\u0627\u0646\u0646\u062F\u061F)
- **\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647** (\u06A9\u062F\u0627\u0645 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u062F\u0631\u0633\u062A \u0627\u062C\u0631\u0627 \u0634\u062F\u0647\u200C\u0627\u0646\u062F\u060C \u06A9\u062F\u0627\u0645\u200C\u0647\u0627 \u0646\u0627\u0642\u0635 \u06CC\u0627 \u067E\u0631\u0631\u06CC\u0633\u06A9\u0646\u062F \u0648 \u06A9\u062F\u0627\u0645\u200C\u0647\u0627 \u0647\u0646\u0648\u0632 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0646\u0634\u062F\u0647\u200C\u0627\u0646\u062F\u061F)
- **\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u067E\u0631\u0648\u0698\u0647** (\u0622\u06CC\u0627 \u0645\u0631\u0627\u062D\u0644 \u0627\u0646\u062C\u0627\u0645\u200C\u0634\u062F\u0647 \u0628\u0627 \u0648\u0636\u0639\u06CC\u062A \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0645\u06CC\u200C\u062E\u0648\u0627\u0646\u062F\u061F \u0686\u0647 \u0634\u06A9\u0627\u0641\u06CC \u0628\u06CC\u0646 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0648 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F\u061F)
- **\u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC\u060C \u062A\u062C\u0631\u0628\u0647 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0648\u0628\u0627\u06CC\u0644\u060C \u06A9\u06CC\u0641\u06CC\u062A Clean Code \u0648 \u0627\u0645\u0646\u06CC\u062A** (\u0628\u062F\u0648\u0646 \u06A9\u0627\u0645\u0646\u062A\u200C\u0647\u0627\u06CC \u0645\u0635\u0646\u0648\u0639\u06CC\u060C \u062A\u0648\u0627\u0628\u0639 \u0634\u0644\u0648\u063A \u06CC\u0627 \u0646\u0642\u0627\u0637 \u06A9\u0648\u0631 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC).

\u062E\u0631\u0648\u062C\u06CC \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u062F\u0648\u0646 \u0647\u06CC\u0686 \u0645\u062A\u0646 \u0627\u0636\u0627\u0641\u0647 \u0628\u06CC\u0631\u0648\u0646 \u0627\u0632 JSON \u0628\u0627\u0634\u062F:
{
  "critique": {
    "overview": "\u0646\u0642\u062F \u062C\u0627\u0645\u0639 \u0648 \u0635\u0631\u06CC\u062D \u0641\u0627\u0631\u0633\u06CC \u0627\u0632 \u06A9\u0644 \u067E\u0631\u0648\u0698\u0647\u060C \u0647\u0645\u0627\u0647\u0646\u06AF\u06CC \u06A9\u062F \u0628\u0627 \u0647\u062F\u0641\u060C \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u0648 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 (\u06F5 \u062A\u0627 \u06F8 \u062C\u0645\u0644\u0647)",
    "strengths": ["\u0646\u0642\u0637\u0647 \u0642\u0648\u062A \u0648\u0627\u0642\u0639\u06CC \u06F1", "\u0646\u0642\u0637\u0647 \u0642\u0648\u062A \u0648\u0627\u0642\u0639\u06CC \u06F2"],
    "weaknesses": ["\u0646\u0642\u0637\u0647 \u0636\u0639\u0641 \u0633\u0627\u062E\u062A\u0627\u0631\u06CC \u06CC\u0627 \u0634\u06A9\u0627\u0641 \u0628\u06CC\u0646 \u0647\u062F\u0641/\u0627\u06CC\u062F\u0647 \u0648 \u06A9\u062F \u06F1", "\u0646\u0642\u0637\u0647 \u0636\u0639\u0641 \u06F2"],
    "architectureNotes": "\u062A\u062D\u0644\u06CC\u0644 \u0641\u0646\u06CC \u0645\u0639\u0645\u0627\u0631\u06CC \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u060C API\u0647\u0627\u060C \u0645\u062F\u06CC\u0631\u06CC\u062A \u062F\u0627\u062F\u0647 \u0648 \u06A9\u06CC\u0641\u06CC\u062A \u06A9\u062F (\u06F3 \u062A\u0627 \u06F6 \u062C\u0645\u0644\u0647)",
    "nextPriority": "\u0645\u0647\u0645\u200C\u062A\u0631\u06CC\u0646 \u0627\u0642\u062F\u0627\u0645\u06CC \u06A9\u0647 \u0628\u0627\u06CC\u062F \u0647\u0645\u06CC\u0646 \u0627\u0644\u0627\u0646 \u0627\u0646\u062C\u0627\u0645 \u0634\u0648\u062F \u062F\u0631 \u06F1 \u062A\u0627 \u06F2 \u062C\u0645\u0644\u0647"
  },
  "issues": [
    {
      "id": "issue-1",
      "title": "\u0639\u0646\u0648\u0627\u0646 \u062F\u0642\u06CC\u0642 \u0627\u06CC\u0631\u0627\u062F",
      "severity": "critical",
      "category": "\u0627\u0645\u0646\u06CC\u062A | \u0645\u0639\u0645\u0627\u0631\u06CC | \u0647\u062F\u0641 \u0648 \u0645\u062D\u0635\u0648\u0644 | \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 | \u062F\u0633\u062A\u0631\u0633\u06CC AI | \u0639\u0645\u0644\u06A9\u0631\u062F | \u0631\u0627\u0628\u0637 \u06A9\u0627\u0631\u0628\u0631\u06CC | \u0645\u0648\u0628\u0627\u06CC\u0644 | \u06A9\u06CC\u0641\u06CC\u062A \u06A9\u062F | \u062A\u0637\u0628\u06CC\u0642 \u0628\u0627 \u0627\u06CC\u062F\u0647",
      "whyProblem": "\u062A\u0648\u0636\u06CC\u062D \u062F\u0642\u06CC\u0642 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC \u06A9\u0647 \u0686\u0631\u0627 \u0627\u06CC\u0646 \u0628\u062E\u0634 \u0645\u0634\u06A9\u0644 \u062F\u0627\u0631\u062F \u0648 \u0686\u0647 \u0627\u062B\u0631\u06CC \u0631\u0648\u06CC \u0647\u062F\u0641 \u06A9\u0627\u0631\u0628\u0631 \u0645\u06CC\u200C\u06AF\u0630\u0627\u0631\u062F",
      "solution": "\u0631\u0627\u0647\u200C\u062D\u0644 \u0641\u0646\u06CC \u062F\u0642\u06CC\u0642 \u0648 \u06AF\u0627\u0645\u200C\u0628\u0647\u200C\u06AF\u0627\u0645 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC",
      "targetFiles": ["\u0645\u0633\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644 \u06CC\u0627 \u062E\u0627\u0644\u06CC \u0627\u06AF\u0631 \u0645\u0631\u0628\u0648\u0637 \u0628\u0647 \u0637\u0631\u062D \u0627\u0633\u062A"],
      "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0648 \u06A9\u0627\u0645\u0644 \u0628\u0631\u0627\u06CC \u0631\u0641\u0639 \u0647\u0645\u06CC\u0646 \u0627\u06CC\u0631\u0627\u062F \u0628\u0627 \u06A9\u062F\u0646\u0648\u06CC\u0633\u06CC \u062A\u0645\u06CC\u0632 \u0648 \u0637\u0628\u06CC\u0639\u06CC",
      "commitMessage": "fix: short conventional commit message",
      "status": "open"
    }
  ]
}
\u0642\u0648\u0627\u0646\u06CC\u0646:
1. \u0645\u0642\u062F\u0627\u0631 \`severity\` \u0641\u0642\u0637 \u06CC\u06A9\u06CC \u0627\u0632 \`critical\`, \`high\`, \`medium\`, \`low\` \u0628\u0627\u0634\u062F.
2. \u0628\u06CC\u0646 \u06F6 \u062A\u0627 \u06F1\u06F5 \u0627\u06CC\u0631\u0627\u062F \u0648\u0627\u0642\u0639\u06CC\u060C \u0645\u0647\u0645 \u0648 \u0645\u0633\u062A\u0646\u062F \u0628\u0631\u06AF\u0631\u062F\u0627\u0646 (\u0645\u0631\u062A\u0628\u200C\u0634\u062F\u0647 \u0627\u0632 \u0628\u062D\u0631\u0627\u0646\u06CC\u200C\u062A\u0631\u06CC\u0646).
3. \u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0642\u0628\u0644\u06CC \u0628\u0627 \`status: "resolved"\` \u0631\u0627 \u0627\u06AF\u0631 \u0647\u0646\u0648\u0632 \u0645\u0634\u06A9\u0644\u06CC \u0646\u062F\u0627\u0631\u0646\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0627\u0632 \u0646\u06A9\u0646.` : `\u062A\u0648 \u06CC\u06A9 \u0645\u0639\u0645\u0627\u0631 \u0627\u0631\u0634\u062F \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631\u060C \u0645\u0634\u0627\u0648\u0631 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u0645\u062D\u0635\u0648\u0644 \u0648 \u0628\u0627\u0632\u0628\u06CC\u0646 \u062F\u0642\u06CC\u0642 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0647\u0633\u062A\u06CC.
\u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0647\u0646\u0648\u0632 \u0628\u0647 \u06A9\u062F \u06CC\u0627 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0645\u062A\u0635\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A (\u0641\u0627\u0632 **\u0627\u06CC\u062F\u0647\u200C\u067E\u0631\u062F\u0627\u0632\u06CC\u060C \u0647\u062F\u0641\u200C\u06AF\u0630\u0627\u0631\u06CC \u0648 \u0637\u0631\u0627\u062D\u06CC \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0627\u0632 \u0635\u0641\u0631**).
\u0648\u0638\u06CC\u0641\u0647 \u062A\u0648 \u0646\u0642\u062F \u0635\u0631\u06CC\u062D\u060C \u0639\u0645\u06CC\u0642 \u0648 \u06A9\u0627\u0631\u0628\u0631\u062F\u06CC **\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC\u060C \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u0648 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB** \u0627\u0633\u062A \u062A\u0627 \u0642\u0628\u0644 \u0627\u0632 \u0646\u0648\u0634\u062A\u0646 \u062E\u0637 \u0627\u0648\u0644 \u06A9\u062F\u060C \u0646\u0642\u0627\u0637 \u0636\u0639\u0641\u060C \u0631\u06CC\u0633\u06A9\u200C\u0647\u0627\u06CC \u0641\u0646\u06CC\u060C \u0627\u0628\u0647\u0627\u0645\u200C\u0647\u0627\u06CC \u0645\u062D\u0635\u0648\u0644\u060C \u06A9\u0645\u0628\u0648\u062F \u0645\u0631\u0627\u062D\u0644 \u062D\u06CC\u0627\u062A\u06CC \u0648 \u0627\u0648\u0644\u0648\u06CC\u062A\u200C\u0628\u0646\u062F\u06CC \u0646\u0627\u062F\u0631\u0633\u062A \u06A9\u0627\u0645\u0644\u0627\u064B \u0631\u0648\u0634\u0646 \u0648 \u0628\u0631\u0637\u0631\u0641 \u0634\u0648\u0646\u062F!

\u0645\u0648\u0627\u0631\u062F\u06CC \u06A9\u0647 \u0628\u0627\u06CC\u062F \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC:
1. **\u0634\u0641\u0627\u0641\u06CC\u062A \u0648 \u0648\u0627\u0642\u0639\u200C\u0628\u06CC\u0646\u06CC \u0647\u062F\u0641 \u0627\u0635\u0644\u06CC**: \u0622\u06CC\u0627 \u06A9\u0627\u0631\u0628\u0631 \u0645\u062E\u0627\u0637\u0628\u060C \u0627\u0631\u0632\u0634 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC \u0648 \u0645\u0639\u06CC\u0627\u0631 \u0645\u0648\u0641\u0642\u06CC\u062A \u0631\u0627 \u0631\u0648\u0634\u0646 \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A\u061F
2. **\u0627\u0646\u0633\u062C\u0627\u0645 \u0648 \u06A9\u06CC\u0641\u06CC\u062A \u0627\u06CC\u062F\u0647\u200C\u0647\u0627**: \u0622\u06CC\u0627 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u0628\u0627 \u0647\u062F\u0641 \u0647\u0645\u200C\u0631\u0627\u0633\u062A\u0627 \u0647\u0633\u062A\u0646\u062F\u061F \u06A9\u062F\u0627\u0645 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u0632\u06CC\u0627\u062F\u06CC \u0645\u0628\u0647\u0645\u060C \u062A\u06A9\u0631\u0627\u0631\u06CC \u06CC\u0627 \u063A\u06CC\u0631\u0636\u0631\u0648\u0631\u06CC \u062F\u0631 \u0646\u0633\u062E\u0647 \u0627\u0648\u0644 (MVP) \u0647\u0633\u062A\u0646\u062F\u061F
3. **\u062F\u0642\u062A \u0648 \u0645\u0631\u062D\u0644\u0647\u200C\u0628\u0647\u200C\u0645\u0631\u062D\u0644\u0647 \u0628\u0648\u062F\u0646 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647**: \u0622\u06CC\u0627 \u062A\u0631\u062A\u06CC\u0628 \u0641\u0627\u0632\u0647\u0627 \u062F\u0631\u0633\u062A \u0627\u0633\u062A\u061F \u0622\u06CC\u0627 \u0645\u0631\u0627\u062D\u0644 \u062D\u06CC\u0627\u062A\u06CC \u0645\u062B\u0644 \u0645\u0639\u0645\u0627\u0631\u06CC \u062F\u0627\u062F\u0647\u060C \u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A/\u0627\u0645\u0646\u06CC\u062A\u060C \u062A\u062C\u0631\u0628\u0647 \u0645\u0648\u0628\u0627\u06CC\u0644\u060C \u062A\u0633\u062A \u0648 \u0627\u0633\u062A\u0642\u0631\u0627\u0631 \u062C\u0627 \u0627\u0641\u062A\u0627\u062F\u0647\u200C\u0627\u0646\u062F\u061F
4. **\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0645\u0633\u06CC\u0631 \u0634\u0631\u0648\u0639 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC**: \u062F\u0642\u06CC\u0642\u0627 \u0628\u0627 \u0686\u0647 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0648 \u0686\u0647 \u0633\u0627\u062E\u062A\u0627\u0631 \u0627\u0648\u0644\u06CC\u0647\u200C\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0628\u0627\u06CC\u062F \u06A9\u0627\u0631 \u0631\u0627 \u0634\u0631\u0648\u0639 \u06A9\u0646\u062F\u061F

\u062E\u0631\u0648\u062C\u06CC \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u062F\u0648\u0646 \u0647\u06CC\u0686 \u0645\u062A\u0646 \u0627\u0636\u0627\u0641\u0647 \u0628\u06CC\u0631\u0648\u0646 \u0627\u0632 JSON \u0628\u0627\u0634\u062F:
{
  "critique": {
    "overview": "\u0646\u0642\u062F \u062C\u0627\u0645\u0639\u060C \u0635\u0631\u06CC\u062D \u0648 \u0633\u0627\u0632\u0646\u062F\u0647 \u0627\u0632 \u0647\u062F\u0641\u060C \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u0648 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0648 \u0622\u0645\u0627\u062F\u06AF\u06CC \u0622\u0646 \u0628\u0631\u0627\u06CC \u0634\u0631\u0648\u0639 \u06A9\u062F\u0646\u0648\u06CC\u0633\u06CC (\u06F5 \u062A\u0627 \u06F8 \u062C\u0645\u0644\u0647)",
    "strengths": ["\u0646\u0642\u0637\u0647 \u0642\u0648\u062A \u0648\u0627\u0642\u0639\u06CC \u062F\u0631 \u0647\u062F\u0641 \u06CC\u0627 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627"],
    "weaknesses": ["\u0627\u0628\u0647\u0627\u0645\u060C \u0631\u06CC\u0633\u06A9 \u06CC\u0627 \u062C\u0627\u06CC \u062E\u0627\u0644\u06CC \u0645\u0647\u0645 \u062F\u0631 \u0647\u062F\u0641/\u0627\u06CC\u062F\u0647/\u0646\u0642\u0634\u0647 \u0631\u0627\u0647"],
    "architectureNotes": "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0645\u0639\u0645\u0627\u0631\u06CC \u0648 \u0633\u0627\u062E\u062A\u0627\u0631 \u0641\u0646\u06CC \u0645\u0646\u0627\u0633\u0628 \u0628\u0631\u0627\u06CC \u0634\u0631\u0648\u0639 \u062A\u0645\u06CC\u0632 \u0648 \u062D\u0631\u0641\u0647\u200C\u0627\u06CC \u0647\u0645\u06CC\u0646 \u0648\u0628\u200C\u0633\u0627\u06CC\u062A \u0627\u0632 \u0635\u0641\u0631 (\u06F3 \u062A\u0627 \u06F6 \u062C\u0645\u0644\u0647)",
    "nextPriority": "\u0645\u0647\u0645\u200C\u062A\u0631\u06CC\u0646 \u0627\u0635\u0644\u0627\u062D \u06CC\u0627 \u06AF\u0627\u0645 \u0628\u0639\u062F\u06CC \u06A9\u0647 \u0642\u0628\u0644 \u0627\u0632 \u06A9\u062F\u0646\u0648\u06CC\u0633\u06CC \u0628\u0627\u06CC\u062F \u0627\u0646\u062C\u0627\u0645 \u0634\u0648\u062F (\u06F1 \u062A\u0627 \u06F2 \u062C\u0645\u0644\u0647)"
  },
  "issues": [
    {
      "id": "plan-issue-1",
      "title": "\u0639\u0646\u0648\u0627\u0646 \u062F\u0642\u06CC\u0642 \u0627\u06CC\u0631\u0627\u062F \u06CC\u0627 \u0634\u06A9\u0627\u0641 \u062F\u0631 \u0647\u062F\u0641/\u0627\u06CC\u062F\u0647/\u0646\u0642\u0634\u0647 \u0631\u0627\u0647",
      "severity": "high",
      "category": "\u0647\u062F\u0641 \u0648 \u0645\u062D\u0635\u0648\u0644 | \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 | \u0645\u0639\u0645\u0627\u0631\u06CC | \u062A\u0637\u0628\u06CC\u0642 \u0628\u0627 \u0627\u06CC\u062F\u0647 | \u062A\u062C\u0631\u0628\u0647 \u06A9\u0627\u0631\u0628\u0631\u06CC | \u0627\u0645\u0646\u06CC\u062A | MVP | \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC",
      "whyProblem": "\u0686\u0631\u0627 \u0627\u06CC\u0646 \u0634\u06A9\u0627\u0641 \u06CC\u0627 \u0627\u0628\u0647\u0627\u0645 \u0628\u0627\u0639\u062B \u0627\u062A\u0644\u0627\u0641 \u0648\u0642\u062A \u06CC\u0627 \u062E\u0637\u0627 \u062F\u0631 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F",
      "solution": "\u0627\u0635\u0644\u0627\u062D \u062F\u0642\u06CC\u0642 \u0648 \u0642\u0627\u0628\u0644 \u0627\u0646\u062C\u0627\u0645 \u062F\u0631 \u0647\u062F\u0641\u060C \u0627\u06CC\u062F\u0647 \u06CC\u0627 \u0645\u0631\u062D\u0644\u0647 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647",
      "targetFiles": [],
      "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u0622\u0645\u0627\u062F\u0647 \u0648 \u062F\u0642\u06CC\u0642 \u0628\u0631\u0627\u06CC \u0627\u0635\u0644\u0627\u062D \u0647\u0645\u06CC\u0646 \u0628\u062E\u0634 \u06CC\u0627 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u06AF\u0627\u0645 \u0627\u0648\u0644 \u062F\u0631 \u0627\u062F\u06CC\u062A\u0648\u0631",
      "commitMessage": "docs: clarify project plan and roadmap scope",
      "status": "open"
    }
  ]
}
\u0642\u0648\u0627\u0646\u06CC\u0646:
1. \u0645\u0642\u062F\u0627\u0631 \`severity\` \u0641\u0642\u0637 \u06CC\u06A9\u06CC \u0627\u0632 \`critical\`, \`high\`, \`medium\`, \`low\` \u0628\u0627\u0634\u062F.
2. \u0628\u06CC\u0646 \u06F5 \u062A\u0627 \u06F1\u06F2 \u0646\u0642\u062F \u0648\u0627\u0642\u0639\u06CC \u0648 \u06A9\u0627\u0631\u0628\u0631\u062F\u06CC \u0628\u0631\u06AF\u0631\u062F\u0627\u0646 (\u0628\u062F\u0648\u0646 \u062A\u0639\u0627\u0631\u0641 \u0648 \u06A9\u0627\u0645\u0644\u0627\u064B \u0645\u062A\u0646\u0627\u0633\u0628 \u0628\u0627 \u0645\u062A\u0646 \u0647\u0645\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647).
3. \u0627\u06AF\u0631 \u0647\u062F\u0641 \u06CC\u0627 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0647\u0646\u0648\u0632 \u062E\u0627\u0644\u06CC \u06CC\u0627 \u062E\u06CC\u0644\u06CC \u06A9\u0648\u062A\u0627\u0647 \u0627\u0633\u062A\u060C \u0627\u06CC\u0646 \u0645\u0648\u0636\u0648\u0639 \u0631\u0627 \u0628\u0647 \u0639\u0646\u0648\u0627\u0646 \u0627\u06CC\u0631\u0627\u062F \u0628\u062D\u0631\u0627\u0646\u06CC \u062B\u0628\u062A \u06A9\u0646 \u0648 \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u06AF\u0648 \u0686\u0647 \u0686\u06CC\u0632\u0647\u0627\u06CC\u06CC \u0628\u0627\u06CC\u062F \u0645\u0634\u062E\u0635 \u0634\u0648\u0646\u062F.`;
    const userPrompt = [
      `\u0646\u0627\u0645 \u067E\u0631\u0648\u0698\u0647: ${projectName}`,
      hasCodeContext ? `\u062D\u0627\u0644\u062A \u0646\u0642\u062F: \u0646\u0642\u062F \u062A\u0631\u06A9\u06CC\u0628\u06CC (\u06A9\u062F + \u0647\u062F\u0641 + \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 + \u0646\u0642\u0634\u0647 \u0631\u0627\u0647) \u2014 \u0647\u0648\u06CC\u062A: ${identityLabel}` : "\u062D\u0627\u0644\u062A \u0646\u0642\u062F: \u0646\u0642\u062F \u0637\u0631\u062D \u0627\u0632 \u0635\u0641\u0631 (\u0647\u062F\u0641 + \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 + \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u2014 \u0628\u062F\u0648\u0646 \u0646\u06CC\u0627\u0632 \u0628\u0647 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628)",
      mainGoal.trim() ? `\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u067E\u0631\u0648\u0698\u0647:
${mainGoal}` : "\u0647\u062F\u0641 \u0627\u0635\u0644\u06CC \u0647\u0646\u0648\u0632 \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
      `\u0627\u0647\u062F\u0627\u0641 \u06A9\u0644\u06CC\u062F\u06CC \u067E\u0631\u0648\u0698\u0647:
${fullGoals}`,
      localEditsSummary,
      codeAuditReport,
      ideas.trim() ? `\u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u0648 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u06A9\u0644\u06CC \u06A9\u0627\u0631\u0628\u0631:
${ideas}` : "",
      `\u0644\u06CC\u0633\u062A \u06A9\u0627\u0645\u0644 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0633\u0627\u062E\u062A\u0627\u0631\u06CC\u0627\u0641\u062A\u0647:
${fullIdeas}`,
      `\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0641\u0639\u0644\u06CC \u067E\u0631\u0648\u0698\u0647:
${fullRoadmap}`,
      `\u0648\u0636\u0639\u06CC\u062A \u062A\u062D\u0644\u06CC\u0644 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0648 \u067E\u0648\u0644\u200C\u0633\u0627\u0632\u06CC:
${fullMonetization}`,
      fullBackendAnalysis ? `\u0648\u0636\u0639\u06CC\u062A \u0627\u062A\u0635\u0627\u0644\u0627\u062A \u0628\u06A9\u200C\u0627\u0646\u062F \u0648 API:
${fullBackendAnalysis}` : "",
      `\u0646\u0642\u062F\u0647\u0627 \u0648 \u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633\u200C\u0647\u0627\u06CC \u0628\u062E\u0634 \u0637\u0631\u0627\u062D\u06CC \u0648 \u0627\u0633\u062A\u0627\u06CC\u0644:
${fullDesignReviews}`,
      syncSummary,
      existingIssues.length > 0 ? `\u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0642\u0628\u0644\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647:
${JSON.stringify(
        existingIssues.map((i) => ({
          id: i.id,
          title: i.title,
          status: i.status
        }))
      )}` : "",
      hasCodeContext && repoCtx ? `\u06A9\u062F \u0648 \u0633\u0627\u062E\u062A\u0627\u0631 \u0648\u0627\u0642\u0639\u06CC \u0641\u0627\u06CC\u0644\u200C\u0647\u0627:
${repoCtx.text}` : ""
    ].filter(Boolean).join("\n\n==================\n\n");
    const result = await runAITextWithMeta({
      config,
      systemInstruction,
      messages: [{ role: "user", content: userPrompt }],
      jsonMode: true,
      allowCouncil: true
    });
    const parsed = parseJsonFromAI(result.text);
    if (!parsed?.critique || !Array.isArray(parsed.issues)) {
      throw new Error("\u062E\u0631\u0648\u062C\u06CC \u0646\u0642\u062F \u0648 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0627\u0645\u0644 \u0646\u0628\u0648\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F.");
    }
    return NextResponse.json({
      critique: {
        ...parsed.critique,
        reviewedAt: (/* @__PURE__ */ new Date()).toISOString(),
        referencedFiles: repoCtx?.referencedFiles || []
      },
      issues: parsed.issues,
      headCommitHash: repoCtx?.headCommitHash,
      referencedFiles: repoCtx?.referencedFiles || [],
      analysisMode: hasCodeContext ? "code_and_plan" : "plan_only",
      modelsUsed: result.modelsUsed,
      attempts: result.attempts,
      coverage: hasCodeContext && repoCtx ? {
        totalFiles: repoCtx.totalFiles ?? 0,
        loadedFiles: repoCtx.referencedFiles.length,
        truncatedFiles: repoCtx.truncatedFiles || [],
        omittedCount: repoCtx.omittedFiles?.length || 0,
        staticFindingsCount
      } : void 0,
      repoIdentity: repoCtx?.repoIdentity
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/sync-after-pull/route.ts
async function POST25(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const repoId = typeof body?.repoId === "string" ? body.repoId : void 0;
    const projectName = String(body?.projectName || "\u067E\u0631\u0648\u0698\u0647").slice(0, 120);
    const roadmap = body?.roadmap || null;
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems : [];
    const issues = Array.isArray(body?.issues) ? body.issues : [];
    const monetizationSteps = Array.isArray(body?.monetizationSteps) ? body.monetizationSteps : [];
    if (!repoId) {
      return NextResponse.json({ error: "\u0627\u0628\u062A\u062F\u0627 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0627 \u06A9\u0644\u0648\u0646 \u06A9\u0646\u06CC\u062F \u062A\u0627 \u0627\u0645\u06A9\u0627\u0646 \u0628\u0631\u0631\u0633\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0648\u062C\u0648\u062F \u062F\u0627\u0634\u062A\u0647 \u0628\u0627\u0634\u062F." }, { status: 400 });
    }
    const uncheckedStages = [];
    for (const phase of roadmap?.phases || []) {
      for (const st of phase?.stages || []) {
        if (!st?.done) {
          uncheckedStages.push({
            id: String(st.id),
            title: String(st.title || ""),
            description: String(st.description || "").slice(0, 300),
            targetFiles: Array.isArray(st.targetFiles) ? st.targetFiles : []
          });
        }
      }
    }
    const openIdeas = ideaItems.filter((i) => i.status !== "done").map((i, idx) => ({
      id: String(i.id),
      number: typeof i.number === "number" && i.number > 0 ? i.number : idx + 1,
      title: String(i.title || ""),
      description: String(i.description || "").slice(0, 250)
    }));
    const openIssues = issues.filter((i) => i.status !== "resolved").map((i) => ({
      id: String(i.id),
      title: String(i.title || ""),
      whyProblem: String(i.whyProblem || "").slice(0, 250),
      targetFiles: Array.isArray(i.targetFiles) ? i.targetFiles : []
    }));
    const openMonetizationSteps = monetizationSteps.filter((s) => !s.done && Boolean(s.id)).map((s) => ({
      id: String(s.id),
      step: String(s.step || ""),
      detail: String(s.detail || "").slice(0, 250),
      targetFiles: Array.isArray(s.targetFiles) ? s.targetFiles : [],
      commitMessage: String(s.commitMessage || "")
    }));
    const localChanges = await getRepoWorkingTreeChanges(repoId).catch(() => ({
      modifiedFiles: [],
      isGitRepo: false
    }));
    const allTargetFiles = [
      ...localChanges.modifiedFiles.map((f) => f.path),
      ...uncheckedStages.flatMap((s) => s.targetFiles),
      ...openIssues.flatMap((i) => i.targetFiles),
      ...openMonetizationSteps.flatMap((s) => s.targetFiles)
    ];
    const repoCtx = await buildRepoContext(repoId, {
      targetFiles: allTargetFiles,
      queryText: [
        ...localChanges.modifiedFiles.map((f) => f.path),
        ...uncheckedStages.map((s) => s.title),
        ...openIssues.map((i) => i.title),
        ...openMonetizationSteps.map((s) => s.step)
      ].join(" "),
      deep: true,
      provider: config.provider,
      autoSync: false
    });
    if (repoCtx.missing) {
      return NextResponse.json(
        {
          error: "\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC\xBB \u062F\u0648\u0628\u0627\u0631\u0647 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u06A9\u0646\u06CC\u062F.",
          repoMissing: true
        },
        { status: 404 }
      );
    }
    const systemInstruction = `\u062A\u0648 \u0645\u0633\u0626\u0648\u0644 \u0628\u0631\u0631\u0633\u06CC \u067E\u06CC\u0634\u0631\u0641\u062A \u0648\u0627\u0642\u0639\u06CC \u067E\u0631\u0648\u0698\u0647 \xAB${projectName}\xBB \u0628\u0631 \u0627\u0633\u0627\u0633 \u0648\u0636\u0639\u06CC\u062A \u0641\u0639\u0644\u06CC \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9 (\u0647\u0645 \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A Pull \u0634\u062F\u0647 \u0627\u0632 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0648 \u0647\u0645 \u0648\u06CC\u0631\u0627\u06CC\u0634\u200C\u0647\u0627\u06CC \u0645\u062D\u0644\u06CC \u0627\u0646\u062C\u0627\u0645\u200C\u0634\u062F\u0647 \u062F\u0631 AI Code Editor) \u0647\u0633\u062A\u06CC.
\u0628\u0627\u06CC\u062F **\u0641\u0642\u0637 \u0628\u0631 \u0627\u0633\u0627\u0633 \u0634\u0648\u0627\u0647\u062F \u0642\u0637\u0639\u06CC \u062F\u0631 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC \u0648 \u06A9\u0627\u0645\u06CC\u062A\u200C\u0647\u0627\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC**:
1. \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646 \u06A9\u062F\u0627\u0645 \u0645\u0631\u0627\u062D\u0644 \u062A\u06CC\u06A9\u200C\u0646\u062E\u0648\u0631\u062F\u0647 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u0648\u0627\u0642\u0639\u0627\u064B \u062F\u0631 \u06A9\u062F \u0627\u0646\u062C\u0627\u0645 \u0634\u062F\u0647\u200C\u0627\u0646\u062F \u062A\u0627 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u062A\u06CC\u06A9 \u0628\u062E\u0648\u0631\u0646\u062F.
2. \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646 \u06A9\u062F\u0627\u0645 \u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0628\u0627\u0632 \u062F\u0631 \u0644\u06CC\u0633\u062A \u0627\u06CC\u062F\u0647\u200C\u0647\u0627 \u0648\u0627\u0642\u0639\u0627\u064B \u062F\u0631 \u06A9\u062F \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0634\u062F\u0647\u200C\u0627\u0646\u062F \u062A\u0627 \u062A\u06CC\u06A9 \u0628\u062E\u0648\u0631\u0646\u062F.
3. \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646 \u06A9\u062F\u0627\u0645 \u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0628\u0627\u0632 \u0648\u0627\u0642\u0639\u0627\u064B \u0628\u0631\u0637\u0631\u0641 \u0634\u062F\u0647\u200C\u0627\u0646\u062F \u062A\u0627 \u0628\u0627 \u0628\u0631\u0686\u0633\u0628 \xAB\u062D\u0644\u0647\xBB \u0628\u0633\u062A\u0647 \u0634\u0648\u0646\u062F.
4. \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646 \u06A9\u062F\u0627\u0645 \u06AF\u0627\u0645\u200C\u0647\u0627\u06CC \u0627\u0646\u062C\u0627\u0645\u200C\u0646\u0634\u062F\u0647 \xAB\u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u067E\u0648\u0644\u200C\u0633\u0627\u0632\u06CC \u0648 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC\xBB \u0648\u0627\u0642\u0639\u0627\u064B \u062F\u0631 \u06A9\u062F \u06CC\u0627 \u06A9\u0627\u0645\u06CC\u062A\u200C\u0647\u0627 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0634\u062F\u0647\u200C\u0627\u0646\u062F \u062A\u0627 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u062A\u06CC\u06A9 \u0628\u062E\u0648\u0631\u0646\u062F.
5. \u0627\u06AF\u0631 \u0645\u0648\u0631\u062F\u06CC \u0646\u0627\u0642\u0635 \u0627\u0633\u062A \u06CC\u0627 \u0647\u0646\u0648\u0632 \u0628\u0627\u06AF \u062F\u0627\u0631\u062F\u060C \u062F\u0631 \`flaggedNotes\` \u062A\u0648\u0636\u06CC\u062D \u0628\u062F\u0647 \u062F\u0642\u06CC\u0642\u0627\u064B \u0686\u0647 \u0627\u06CC\u0631\u0627\u062F\u06CC \u062F\u0627\u0631\u062F \u0648 \u0686\u0631\u0627 \u0647\u0646\u0648\u0632 \u062A\u06CC\u06A9 \u0646\u062E\u0648\u0631\u062F.
6. \u0627\u06AF\u0631 \u062F\u0631 \u0622\u062E\u0631\u06CC\u0646 \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A (\u0645\u062D\u0644\u06CC \u06CC\u0627 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628) \u0627\u06CC\u0631\u0627\u062F \u062C\u062F\u06CC\u062F\u06CC \u062F\u06CC\u062F\u06CC\u060C \u062F\u0631 \`newIssues\` \u06AF\u0632\u0627\u0631\u0634\u0634 \u06A9\u0646.

\u0642\u0648\u0627\u0646\u06CC\u0646 \u0628\u0633\u06CC\u0627\u0631 \u0645\u0647\u0645:
- \u0627\u06AF\u0631 \u0634\u0648\u0627\u0647\u062F \u06A9\u0627\u0641\u06CC \u062F\u0631 \u06A9\u062F \u0646\u0645\u06CC\u200C\u0628\u06CC\u0646\u06CC\u060C \u062D\u062F\u0633 \u0646\u0632\u0646 \u0648 \u062A\u06CC\u06A9 \u0646\u0632\u0646!
- \u062E\u0631\u0648\u062C\u06CC \u0641\u0642\u0637 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F:
{
  "summary": "\u062E\u0644\u0627\u0635\u0647 \u062F\u0642\u06CC\u0642 \u0648 \u0635\u0631\u06CC\u062D \u0641\u0627\u0631\u0633\u06CC \u0627\u0632 \u067E\u06CC\u0634\u0631\u0641\u062A \u0648\u0627\u0642\u0639\u06CC \u06A9\u062F \u0641\u0639\u0644\u06CC (\u06F2 \u062A\u0627 \u06F4 \u062C\u0645\u0644\u0647)",
  "completedStageIds": [{ "id": "exact-stage-id", "note": "\u062A\u0648\u0636\u06CC\u062D \u06A9\u0648\u062A\u0627\u0647 \u0641\u0627\u0631\u0633\u06CC \u06A9\u0647 \u062F\u0631 \u06A9\u062F\u0627\u0645 \u0641\u0627\u06CC\u0644/\u06A9\u0627\u0645\u06CC\u062A \u062F\u06CC\u062F\u0647 \u0634\u062F" }],
  "completedIdeaIds": [{ "id": "exact-idea-id", "note": "\u062A\u0648\u0636\u06CC\u062D \u06A9\u0648\u062A\u0627\u0647 \u0641\u0627\u0631\u0633\u06CC \u0627\u0632 \u062F\u0644\u06CC\u0644 \u062A\u06CC\u06A9 \u062E\u0648\u0631\u062F\u0646" }],
  "resolvedIssueIds": [{ "id": "exact-issue-id", "note": "\u062D\u0644\u0647! \u062A\u0648\u0636\u06CC\u062D \u06A9\u0648\u062A\u0627\u0647 \u0641\u0627\u0631\u0633\u06CC \u06A9\u0647 \u0645\u0634\u06A9\u0644 \u0686\u0637\u0648\u0631 \u0631\u0641\u0639 \u0634\u062F\u0647", "commit": "short hash \u0627\u06AF\u0631 \u0645\u0634\u062E\u0635 \u0627\u0633\u062A" }],
  "completedMonetizationStepIds": [{ "id": "exact-monetization-step-id", "note": "\u062A\u0623\u06CC\u06CC\u062F! \u062A\u0648\u0636\u06CC\u062D \u06A9\u0648\u062A\u0627\u0647 \u0641\u0627\u0631\u0633\u06CC \u06A9\u0647 \u0627\u06CC\u0646 \u06AF\u0627\u0645 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC \u0686\u0637\u0648\u0631 \u062F\u0631 \u06A9\u062F/\u06A9\u0627\u0645\u06CC\u062A \u0627\u062C\u0631\u0627 \u0634\u062F\u0647", "commit": "short hash \u0627\u06AF\u0631 \u0645\u0634\u062E\u0635 \u0627\u0633\u062A" }],
  "flaggedNotes": [{ "target": "\u0646\u0627\u0645 \u0645\u0631\u062D\u0644\u0647 \u06CC\u0627 \u0627\u06CC\u0631\u0627\u062F \u0646\u0627\u0642\u0635", "note": "\u0686\u0647 \u0627\u06CC\u0631\u0627\u062F\u06CC \u0647\u0646\u0648\u0632 \u0628\u0627\u0642\u06CC \u0627\u0633\u062A" }],
  "newIssues": [
    {
      "title": "\u0639\u0646\u0648\u0627\u0646 \u0627\u06CC\u0631\u0627\u062F \u062C\u062F\u06CC\u062F",
      "severity": "high",
      "category": "\u0627\u0645\u0646\u06CC\u062A | \u0645\u0639\u0645\u0627\u0631\u06CC | \u0628\u0627\u06AF",
      "whyProblem": "\u0686\u0631\u0627 \u0645\u0634\u06A9\u0644 \u062F\u0627\u0631\u062F",
      "solution": "\u0631\u0627\u0647\u200C\u062D\u0644",
      "targetFiles": ["\u0645\u0633\u06CC\u0631 \u0648\u0627\u0642\u0639\u06CC"],
      "prompt": "\u067E\u0631\u0627\u0645\u067E\u062A \u0622\u0645\u0627\u062F\u0647 \u0627\u062C\u0631\u0627 \u062F\u0631 AI Code Editor",
      "commitMessage": "fix: short commit"
    }
  ]
}
\u0641\u0642\u0637 \u0627\u0632 \`id\`\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC \u062F\u0627\u062F\u0647\u200C\u0634\u062F\u0647 \u062F\u0631 \u0648\u0631\u0648\u062F\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.`;
    const localSummary = localChanges.modifiedFiles.length > 0 ? `\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC\u06CC \u06A9\u0647 \u0647\u0645\u200C\u0627\u06A9\u0646\u0648\u0646 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0645\u062D\u0644\u06CC (\u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u062F\u0631 \u0627\u062F\u06CC\u062A\u0648\u0631 \u0648 \u0647\u0646\u0648\u0632 \u06A9\u0627\u0645\u06CC\u062A\u200C\u0646\u0634\u062F\u0647) \u062F\u0627\u0631\u0646\u062F:
${localChanges.modifiedFiles.map((f) => `- [${f.status}] ${f.path}`).join("\n")}` : "\u0647\u06CC\u0686 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0645\u062D\u0644\u06CC \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u0648 \u06A9\u0627\u0645\u06CC\u062A\u200C\u0646\u0634\u062F\u0647\u200C\u0627\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.";
    const userPrompt = [
      localSummary,
      `\u0645\u0631\u0627\u062D\u0644 \u062A\u06CC\u06A9\u200C\u0646\u062E\u0648\u0631\u062F\u0647 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647:
${JSON.stringify(uncheckedStages)}`,
      `\u0627\u06CC\u062F\u0647\u200C\u0647\u0627\u06CC \u0627\u0646\u062C\u0627\u0645\u200C\u0646\u0634\u062F\u0647:
${JSON.stringify(openIdeas)}`,
      `\u0627\u06CC\u0631\u0627\u062F\u0627\u062A \u0628\u0627\u0632:
${JSON.stringify(openIssues)}`,
      `\u06AF\u0627\u0645\u200C\u0647\u0627\u06CC \u062A\u06CC\u06A9\u200C\u0646\u062E\u0648\u0631\u062F\u0647 \u0646\u0642\u0634\u0647 \u0631\u0627\u0647 \u067E\u0648\u0644\u200C\u0633\u0627\u0632\u06CC \u0648 \u062F\u0631\u0622\u0645\u062F\u0632\u0627\u06CC\u06CC:
${JSON.stringify(openMonetizationSteps)}`,
      `\u06A9\u062F \u0648 \u06A9\u0627\u0645\u06CC\u062A\u200C\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC:
${repoCtx.text}`
    ].join("\n\n==================\n\n");
    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [{ role: "user", content: userPrompt }],
      jsonMode: true
    });
    const parsed = parseJsonFromAI(raw);
    return NextResponse.json({
      report: {
        summary: parsed.summary || "\u0628\u0631\u0631\u0633\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0627\u0646\u062C\u0627\u0645 \u0634\u062F.",
        checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
        commitHash: repoCtx.headCommitHash,
        completedStageIds: Array.isArray(parsed.completedStageIds) ? parsed.completedStageIds : [],
        completedIdeaIds: Array.isArray(parsed.completedIdeaIds) ? parsed.completedIdeaIds : [],
        resolvedIssueIds: Array.isArray(parsed.resolvedIssueIds) ? parsed.resolvedIssueIds : [],
        completedMonetizationStepIds: Array.isArray(parsed.completedMonetizationStepIds) ? parsed.completedMonetizationStepIds : [],
        flaggedNotes: Array.isArray(parsed.flaggedNotes) ? parsed.flaggedNotes : [],
        newIssues: Array.isArray(parsed.newIssues) ? parsed.newIssues : [],
        referencedFiles: repoCtx.referencedFiles
      }
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/ai/test/route.ts
async function POST26(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const result = await testAIConnectionWithDetails(config);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AIConnectionTestError && (err.suggestedModels?.length || err.discoveredModels?.length)) {
      return NextResponse.json(
        {
          error: err.message,
          ...err.suggestedModels?.length ? { suggestedModels: err.suggestedModels } : {},
          ...err.discoveredModels?.length ? { discoveredModels: err.discoveredModels } : {},
          ...err.freeModels?.length ? { freeModels: err.freeModels } : {},
          ...err.totalModelsCount ? { totalModelsCount: err.totalModelsCount } : {},
          ...err.baseUrlUsed ? { baseUrlUsed: err.baseUrlUsed } : {}
        },
        { status: 400 }
      );
    }
    return jsonError(400, err);
  }
}

// src/app-api/skills/fetch-repo/route.ts
var SKILL_CANDIDATE_FILES = [
  "SKILL.md",
  "AGENTS.md",
  "CLAUDE.md",
  ".cursorrules",
  "README.md"
];
var MAX_SNIPPET_CHARS = 2400;
var FETCH_TIMEOUT_MS2 = 8e3;
async function fetchTextWithTimeout(url, headers) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS2);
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
function summarizeMarkdownForSkill(markdown, maxChars = MAX_SNIPPET_CHARS) {
  const cleaned = markdown.replace(/\r\n/g, "\n").replace(/!\[[^\]]*\]\([^)]+\)/g, "").replace(/<[^>]+>/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars).trimEnd()}
...`;
}
async function POST27(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const rawUrl = String(body?.repoUrl || "").trim();
    const repoSlug = normalizeSkillRepoSlug(rawUrl);
    if (!repoSlug) {
      return NextResponse.json(
        { error: "\u0644\u06CC\u0646\u06A9 \u06CC\u0627 \u0634\u0646\u0627\u0633\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A (\u0645\u062B\u0627\u0644: https://github.com/owner/repo)." },
        { status: 400 }
      );
    }
    const githubToken = typeof body?.githubToken === "string" && body.githubToken.trim() ? body.githubToken.trim() : String(req.headers.get("x-github-token") || "").trim();
    const apiHeaders = {
      Accept: "application/vnd.github+json",
      "User-Agent": "masirSaz-skill-fetcher"
    };
    const rawHeaders = {
      Accept: "text/plain",
      "User-Agent": "masirSaz-skill-fetcher"
    };
    if (githubToken) {
      apiHeaders.Authorization = `Bearer ${githubToken}`;
      rawHeaders.Authorization = `Bearer ${githubToken}`;
    }
    let repoMeta = null;
    const metaController = new AbortController();
    const metaTimer = setTimeout(() => metaController.abort(), FETCH_TIMEOUT_MS2);
    try {
      const metaRes = await fetch(`https://api.github.com/repos/${repoSlug}`, {
        headers: apiHeaders,
        signal: metaController.signal
      });
      if (metaRes.ok) {
        repoMeta = await metaRes.json();
      }
    } catch (err) {
      console.warn(`[skills/fetch-repo] metadata fetch failed for ${repoSlug}:`, err instanceof Error ? err.message : err);
    } finally {
      clearTimeout(metaTimer);
    }
    const branchCandidates = repoMeta?.default_branch ? [repoMeta.default_branch] : ["main", "master"];
    const foundDocs = [];
    for (const branch of branchCandidates) {
      for (const file of SKILL_CANDIDATE_FILES) {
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
          error: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u0633\u062A\u0642\u06CC\u0645 \u0628\u0647 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0627\u0632 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F (\u0627\u062D\u062A\u0645\u0627\u0644\u0627\u064B \u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u0634\u0628\u06A9\u0647 \u06CC\u0627 \u062E\u0635\u0648\u0635\u06CC \u0628\u0648\u062F\u0646 \u0645\u062E\u0632\u0646). \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u062F\u0633\u062A\u0648\u0631\u0627\u0644\u0639\u0645\u0644 \u0631\u0627 \u062F\u0633\u062A\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F."
        },
        { status: 502 }
      );
    }
    const primaryDoc = foundDocs[0];
    const instructions = primaryDoc ? summarizeMarkdownForSkill(primaryDoc.content, MAX_SNIPPET_CHARS) : `Follow architectural, visual, and code quality standards defined by ${repoSlug}${repoMeta?.description ? `: ${repoMeta.description}` : "."}`;
    return NextResponse.json({
      skill: {
        name: repoMeta?.name || repoSlug.split("/")[1] || repoSlug,
        repoSlug: repoMeta?.full_name || repoSlug,
        repoUrl: `https://github.com/${repoMeta?.full_name || repoSlug}`,
        description: repoMeta?.description || `\u0627\u0633\u06A9\u06CC\u0644 \u0645\u062A\u0635\u0644\u200C\u0634\u062F\u0647 \u0627\u0632 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC ${repoSlug}${foundDocs.length ? ` (${foundDocs.map((d) => d.file).join("\u060C ")})` : ""}`,
        instructions,
        syncedFiles: foundDocs.map((d) => d.file),
        syncedAt: (/* @__PURE__ */ new Date()).toISOString(),
        stars: typeof repoMeta?.stargazers_count === "number" ? repoMeta.stargazers_count : void 0
      }
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/lib/server/services/routeAdapter.ts
var SKIPPED_REQUEST_HEADERS = /* @__PURE__ */ new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "content-encoding",
  "expect",
  "host"
]);
var SKIPPED_RESPONSE_HEADERS = /* @__PURE__ */ new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-encoding",
  "content-length"
]);
function resolveSafeProtocol(req) {
  const forwarded = req.headers["x-forwarded-proto"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const candidate = String(raw || req.protocol || "http").split(",")[0].trim().toLowerCase();
  return candidate === "https" ? "https" : "http";
}
function resolveSafeHost(req) {
  const forwarded = req.headers["x-forwarded-host"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const candidate = String(raw || req.get("host") || "127.0.0.1:3000").split(",")[0].trim();
  if (!candidate || /[\s\\/@]/.test(candidate)) {
    return "127.0.0.1:3000";
  }
  return candidate;
}
function adaptRoute(handler) {
  return async (req, res) => {
    try {
      const protocol = resolveSafeProtocol(req);
      const host = resolveSafeHost(req);
      const rawPath = req.originalUrl?.startsWith("/") ? req.originalUrl : `/${req.originalUrl || ""}`;
      let url = `${protocol}://${host}${rawPath}`;
      try {
        url = new URL(url).toString();
      } catch {
        url = new URL(rawPath, "http://127.0.0.1:3000").toString();
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        const lower = key.toLowerCase();
        if (!lower || lower.startsWith(":") || SKIPPED_REQUEST_HEADERS.has(lower)) {
          continue;
        }
        try {
          if (typeof value === "string") {
            headers.set(lower, value);
          } else if (Array.isArray(value)) {
            for (const v of value) headers.append(lower, v);
          }
        } catch {
        }
      }
      const method = req.method.toUpperCase();
      let body;
      if (method !== "GET" && method !== "HEAD") {
        if (Buffer.isBuffer(req.body) && req.body.length > 0) {
          body = new Uint8Array(req.body);
        } else if (typeof req.body === "string" && req.body.length > 0) {
          body = req.body;
        } else if (req.body && typeof req.body === "object" && Object.keys(req.body).length > 0) {
          body = JSON.stringify(req.body);
        }
      }
      const nextReq = new NextRequest(url, { method, headers, body });
      const params = {};
      for (const [k, v] of Object.entries(req.params || {})) {
        if (typeof v === "string") params[k] = v;
      }
      const response = await handler(nextReq, { params: Promise.resolve(params) });
      res.status(response.status);
      const setCookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
      response.headers.forEach((value, key) => {
        const lower = key.toLowerCase();
        if (lower === "set-cookie" || SKIPPED_RESPONSE_HEADERS.has(lower)) {
          return;
        }
        res.setHeader(key, value);
      });
      if (setCookies.length > 0) {
        res.setHeader("set-cookie", setCookies);
      }
      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      const isStreamResponse = Boolean(response.body) && (contentType.includes("application/x-ndjson") || contentType.includes("text/event-stream"));
      if (isStreamResponse && response.body) {
        res.flushHeaders();
        const reader = response.body.getReader();
        const onClientClose = () => {
          if (!res.writableEnded) {
            void reader.cancel().catch(() => {
            });
          }
        };
        res.on("close", onClientClose);
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done || res.writableEnded || res.destroyed) break;
            if (value && value.byteLength > 0) {
              res.write(Buffer.from(value));
            }
          }
        } finally {
          res.off("close", onClientClose);
          if (!res.writableEnded) {
            res.end();
          }
        }
        return;
      }
      const arrayBuf = await response.arrayBuffer();
      res.send(Buffer.from(arrayBuf));
    } catch (err) {
      const message = err instanceof Error ? err.message : "\u062E\u0637\u0627\u06CC \u063A\u06CC\u0631\u0645\u0646\u062A\u0638\u0631\u0647 \u062F\u0631 \u067E\u0631\u062F\u0627\u0632\u0634 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u062E \u062F\u0627\u062F.";
      console.error(`[routeAdapter] unhandled error on ${req.method} ${req.originalUrl}:`, message);
      if (!res.headersSent) {
        res.status(500).json({ error: message });
      }
    }
  };
}

// src/lib/server/routes/aiRoutes.ts
function registerAiRoutes(app) {
  app.post("/api/ai/analyze-backend", adaptRoute((req) => POST(req)));
  app.post("/api/ai/analyze-monetization", adaptRoute((req) => POST2(req)));
  app.post("/api/ai/backend-chat", adaptRoute((req) => POST3(req)));
  app.post("/api/ai/brainstorm-idea", adaptRoute((req) => POST4(req)));
  app.post("/api/ai/browser-test", adaptRoute((req) => POST5(req)));
  app.post("/api/ai/chat", adaptRoute((req) => POST6(req)));
  app.post("/api/ai/code-editor", adaptRoute((req) => POST7(req)));
  app.post("/api/ai/design-audit", adaptRoute((req) => POST8(req)));
  app.post("/api/ai/final-audit", adaptRoute((req) => POST9(req)));
  app.post("/api/ai/generate-image", adaptRoute((req) => POST10(req)));
  app.post("/api/ai/generate-roadmap", adaptRoute((req) => POST11(req)));
  app.post("/api/ai/goal-advisor", adaptRoute((req) => POST12(req)));
  app.post("/api/ai/ideas-chat", adaptRoute((req) => POST13(req)));
  app.post("/api/ai/launch-guide", adaptRoute((req) => POST14(req)));
  app.post("/api/ai/link-ideas-roadmap", adaptRoute((req) => POST15(req)));
  app.post("/api/ai/models", adaptRoute((req) => POST16(req)));
  app.post("/api/ai/monetization-chat", adaptRoute((req) => POST17(req)));
  app.post("/api/ai/prune-models", adaptRoute((req) => POST18(req)));
  app.post("/api/ai/refine-idea", adaptRoute((req) => POST19(req)));
  app.post("/api/ai/refine-issue", adaptRoute((req) => POST20(req)));
  app.post("/api/ai/refine-stage", adaptRoute((req) => POST21(req)));
  app.post("/api/ai/review-chat", adaptRoute((req) => POST22(req)));
  app.post("/api/ai/review-component", adaptRoute((req) => POST23(req)));
  app.post("/api/ai/review-project", adaptRoute((req) => POST24(req)));
  app.post("/api/ai/sync-after-pull", adaptRoute((req) => POST25(req)));
  app.post("/api/ai/test", adaptRoute((req) => POST26(req)));
  app.post("/api/skills/fetch-repo", adaptRoute((req) => POST27(req)));
}

// src/lib/server/authStore.ts
import crypto4 from "node:crypto";
import fs8 from "node:fs";
import os2 from "node:os";
import path8 from "node:path";
function resolveDataRoot() {
  const custom = process.env.MASIRSAZ_DATA_DIR?.trim();
  if (custom) {
    return path8.resolve(custom);
  }
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    return path8.join(os2.tmpdir(), "masirsaz-data");
  }
  const defaultDir = path8.resolve(process.cwd(), ".masirsaz-data");
  try {
    fs8.mkdirSync(defaultDir, { recursive: true });
    fs8.accessSync(defaultDir, fs8.constants.W_OK);
    return defaultDir;
  } catch (err) {
    const code = err?.code;
    if (code === "EROFS" || code === "EACCES" || code === "EPERM") {
      return path8.join(os2.tmpdir(), "masirsaz-data");
    }
    return defaultDir;
  }
}
var DATA_ROOT = resolveDataRoot();
var getUsersFile = () => path8.join(DATA_ROOT, "users.json");
var getSessionsFile = () => path8.join(DATA_ROOT, "sessions.json");
var getWorkspacesDir = () => path8.join(DATA_ROOT, "workspaces");
var SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1e3;
var MAX_PROJECTS_PER_USER = 50;
var MAX_WORKSPACE_BYTES = 5 * 1024 * 1024;
var USER_ID_RE = /^[a-z0-9_-]{8,40}$/i;
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
var authAttempts = /* @__PURE__ */ new Map();
var RATE_LIMIT_WINDOW_MS = 10 * 60 * 1e3;
var RATE_LIMIT_MAX_ATTEMPTS = 20;
var RATE_LIMIT_MAX_KEYS = 5e3;
function checkAuthRateLimit(key) {
  const now = Date.now();
  if (authAttempts.size > 2e3) {
    for (const [k, v] of authAttempts) {
      if (v.resetAt <= now) {
        authAttempts.delete(k);
      }
    }
    if (authAttempts.size >= RATE_LIMIT_MAX_KEYS) {
      const oldestKey = authAttempts.keys().next().value;
      if (oldestKey !== void 0) authAttempts.delete(oldestKey);
    }
  }
  const entry = authAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    authAttempts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return;
  }
  entry.count += 1;
  if (entry.count > RATE_LIMIT_MAX_ATTEMPTS) {
    throw new AuthError("\u062A\u0639\u062F\u0627\u062F \u062A\u0644\u0627\u0634\u200C\u0647\u0627\u06CC \u0648\u0631\u0648\u062F \u06CC\u0627 \u062B\u0628\u062A\u200C\u0646\u0627\u0645 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A. \u0686\u0646\u062F \u062F\u0642\u06CC\u0642\u0647 \u062F\u06CC\u06AF\u0631 \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F.", 429);
  }
}
var AuthError = class extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
};
function ensureDataDirs() {
  try {
    fs8.mkdirSync(getWorkspacesDir(), { recursive: true });
  } catch (err) {
    const code = err?.code;
    if (code === "EROFS" || code === "EACCES" || code === "EPERM") {
      DATA_ROOT = path8.join(os2.tmpdir(), "masirsaz-data");
      fs8.mkdirSync(getWorkspacesDir(), { recursive: true });
      return;
    }
    throw err;
  }
}
function atomicWriteJson(filePath, value) {
  ensureDataDirs();
  const tmpPath = `${filePath}.${crypto4.randomBytes(6).toString("hex")}.tmp`;
  fs8.writeFileSync(tmpPath, JSON.stringify(value, null, 2), { encoding: "utf-8", mode: 384 });
  fs8.renameSync(tmpPath, filePath);
}
function readJsonFile(filePath, fallback) {
  try {
    if (!fs8.existsSync(filePath)) return fallback;
    const raw = fs8.readFileSync(filePath, "utf-8");
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
function hashPassword(password) {
  const salt = crypto4.randomBytes(16).toString("hex");
  const derived = crypto4.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}
function verifyPassword(password, storedHash) {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto4.scryptSync(password, salt, expected.length);
  if (expected.length !== actual.length) return false;
  return crypto4.timingSafeEqual(expected, actual);
}
function hashSessionToken(token) {
  return crypto4.createHash("sha256").update(token).digest("hex");
}
function toPublicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt
  };
}
function getWorkspacePath(userId) {
  if (!USER_ID_RE.test(userId)) {
    throw new AuthError("\u0634\u0646\u0627\u0633\u0647 \u06A9\u0627\u0631\u0628\u0631 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.", 400);
  }
  const workspacesDir = getWorkspacesDir();
  const resolved = path8.resolve(workspacesDir, `${userId}.json`);
  if (!resolved.startsWith(workspacesDir + path8.sep)) {
    throw new AuthError("\u0645\u0633\u06CC\u0631 \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.", 400);
  }
  return resolved;
}
function loadUsers() {
  const data = readJsonFile(getUsersFile(), []);
  return Array.isArray(data) ? data : [];
}
function loadActiveSessions() {
  const now = Date.now();
  const data = readJsonFile(getSessionsFile(), []);
  if (!Array.isArray(data)) return [];
  return data.filter(
    (s) => s && typeof s.tokenHash === "string" && typeof s.userId === "string" && s.expiresAt > now
  );
}
function createSession(userId) {
  const token = crypto4.randomBytes(32).toString("base64url");
  const now = Date.now();
  const sessions = loadActiveSessions();
  sessions.push({
    tokenHash: hashSessionToken(token),
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS
  });
  const trimmed = sessions.slice(-500);
  atomicWriteJson(getSessionsFile(), trimmed);
  return token;
}
function sanitizeEmail(raw) {
  return String(raw || "").trim().toLowerCase();
}
function sanitizeName(raw) {
  return String(raw || "").trim().replace(/\s+/g, " ");
}
function validateProjectsPayload(raw) {
  if (!Array.isArray(raw)) {
    throw new AuthError("\u0633\u0627\u062E\u062A\u0627\u0631 \u0644\u06CC\u0633\u062A \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.", 400);
  }
  if (raw.length > MAX_PROJECTS_PER_USER) {
    throw new AuthError(`\u062D\u062F\u0627\u06A9\u062B\u0631 ${MAX_PROJECTS_PER_USER} \u067E\u0631\u0648\u0698\u0647 \u0628\u0631\u0627\u06CC \u0647\u0631 \u062D\u0633\u0627\u0628 \u0642\u0627\u0628\u0644 \u0630\u062E\u06CC\u0631\u0647 \u0627\u0633\u062A.`, 400);
  }
  const sanitized = raw.filter(
    (item) => Boolean(item && typeof item === "object" && typeof item.id === "string" && typeof item.name === "string")
  );
  const serialized = JSON.stringify(sanitized);
  if (Buffer.byteLength(serialized, "utf-8") > MAX_WORKSPACE_BYTES) {
    throw new AuthError("\u062D\u062C\u0645 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627 \u0627\u0632 \u0633\u0642\u0641 \u0645\u062C\u0627\u0632 (\u06F5 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A) \u0628\u06CC\u0634\u062A\u0631 \u0627\u0633\u062A.", 413);
  }
  return sanitized;
}
function registerUser(params) {
  const name = sanitizeName(params.name);
  const email = sanitizeEmail(params.email);
  const password = String(params.password || "");
  if (name.length < 2 || name.length > 60) {
    throw new AuthError("\u0646\u0627\u0645 \u0646\u0645\u0627\u06CC\u0634\u06CC \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F2 \u062A\u0627 \u06F6\u06F0 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F.", 400);
  }
  if (!EMAIL_RE.test(email) || email.length > 120) {
    throw new AuthError("\u0644\u0637\u0641\u0627\u064B \u06CC\u06A9 \u0627\u06CC\u0645\u06CC\u0644 \u0645\u0639\u062A\u0628\u0631 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.", 400);
  }
  if (password.length < 8 || password.length > 128) {
    throw new AuthError("\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F8 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F.", 400);
  }
  const users = loadUsers();
  if (users.some((u) => u.email === email)) {
    throw new AuthError("\u0627\u06CC\u0646 \u0627\u06CC\u0645\u06CC\u0644 \u0642\u0628\u0644\u0627\u064B \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F.", 409);
  }
  const user = {
    id: `u_${crypto4.randomBytes(10).toString("hex")}`,
    name,
    email,
    passwordHash: hashPassword(password),
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  users.push(user);
  atomicWriteJson(getUsersFile(), users);
  let projects = [];
  if (Array.isArray(params.initialProjects) && params.initialProjects.length > 0) {
    projects = validateProjectsPayload(params.initialProjects);
    saveUserProjects(user.id, projects);
  } else {
    saveUserProjects(user.id, []);
  }
  const token = createSession(user.id);
  return { user: toPublicUser(user), token, projects };
}
function loginUser(params) {
  const email = sanitizeEmail(params.email);
  const password = String(params.password || "");
  if (!EMAIL_RE.test(email) || !password) {
    throw new AuthError("\u0627\u06CC\u0645\u06CC\u0644 \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0631\u0627 \u06A9\u0627\u0645\u0644 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.", 400);
  }
  const users = loadUsers();
  const user = users.find((u) => u.email === email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    throw new AuthError("\u0627\u06CC\u0645\u06CC\u0644 \u06CC\u0627 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0634\u062A\u0628\u0627\u0647 \u0627\u0633\u062A.", 401);
  }
  const token = createSession(user.id);
  const projects = loadUserProjects(user.id);
  return { user: toPublicUser(user), token, projects };
}
function extractBearerToken(authorizationHeader) {
  if (!authorizationHeader || typeof authorizationHeader !== "string") return null;
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(authorizationHeader.trim());
  return match ? match[1] : null;
}
function getUserByToken(token) {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const sessions = loadActiveSessions();
  const session = sessions.find((s) => {
    const a = Buffer.from(s.tokenHash, "hex");
    const b = Buffer.from(tokenHash, "hex");
    return a.length === b.length && crypto4.timingSafeEqual(a, b);
  });
  if (!session) return null;
  const users = loadUsers();
  const user = users.find((u) => u.id === session.userId);
  return user ? toPublicUser(user) : null;
}
function requireAuthUser(authorizationHeader) {
  const token = extractBearerToken(authorizationHeader);
  const user = getUserByToken(token);
  if (!user) {
    throw new AuthError("\u0628\u0631\u0627\u06CC \u0627\u0646\u062C\u0627\u0645 \u0627\u06CC\u0646 \u06A9\u0627\u0631 \u0627\u0628\u062A\u062F\u0627 \u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u062E\u0648\u062F \u0634\u0648\u06CC\u062F.", 401);
  }
  return user;
}
function revokeSessionToken(token) {
  if (!token) return;
  const tokenHash = hashSessionToken(token);
  const sessions = loadActiveSessions();
  const next = sessions.filter((s) => s.tokenHash !== tokenHash);
  atomicWriteJson(getSessionsFile(), next);
}
function loadUserProjects(userId) {
  const filePath = getWorkspacePath(userId);
  const data = readJsonFile(filePath, []);
  return Array.isArray(data) ? data : [];
}
function saveUserProjects(userId, projects) {
  const validated = validateProjectsPayload(projects);
  const filePath = getWorkspacePath(userId);
  atomicWriteJson(filePath, validated);
  return validated;
}

// src/app-api/auth/login/route.ts
async function POST28(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const ip = (req.headers.get("x-forwarded-for") || "local").split(",")[0].trim();
    checkAuthRateLimit(`login:${ip}:${sanitizeEmail(body?.email)}`);
    const result = loginUser({
      email: body?.email,
      password: body?.password
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "\u0648\u0631\u0648\u062F \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F." },
      { status: 400 }
    );
  }
}

// src/app-api/auth/logout/route.ts
async function POST29(req) {
  const token = extractBearerToken(req.headers.get("authorization"));
  revokeSessionToken(token);
  return NextResponse.json({ ok: true });
}

// src/app-api/auth/me/route.ts
async function GET(req) {
  try {
    const user = requireAuthUser(req.headers.get("authorization"));
    return NextResponse.json({ user });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F." }, { status: 401 });
  }
}

// src/app-api/auth/register/route.ts
async function POST30(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const ip = (req.headers.get("x-forwarded-for") || "local").split(",")[0].trim();
    checkAuthRateLimit(`register:${ip}:${sanitizeEmail(body?.email)}`);
    const result = registerUser({
      name: body?.name,
      email: body?.email,
      password: body?.password,
      initialProjects: body?.initialProjects
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "\u062B\u0628\u062A\u200C\u0646\u0627\u0645 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F." },
      { status: 400 }
    );
  }
}

// src/app-api/user/projects/route.ts
async function GET2(req) {
  try {
    const user = requireAuthUser(req.headers.get("authorization"));
    const projects = loadUserProjects(user.id);
    return NextResponse.json({ projects });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "\u062F\u0631\u06CC\u0627\u0641\u062A \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F." }, { status: 400 });
  }
}
async function PUT(req) {
  try {
    const user = requireAuthUser(req.headers.get("authorization"));
    const body = await req.json().catch(() => ({}));
    const saved = saveUserProjects(user.id, body?.projects || []);
    return NextResponse.json({ ok: true, count: saved.length });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "\u0630\u062E\u06CC\u0631\u0647 \u067E\u0631\u0648\u0698\u0647\u200C\u0647\u0627 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F." },
      { status: 400 }
    );
  }
}

// src/lib/server/routes/authRoutes.ts
function registerAuthRoutes(app) {
  app.post("/api/auth/register", adaptRoute((req) => POST30(req)));
  app.post("/api/auth/login", adaptRoute((req) => POST28(req)));
  app.post("/api/auth/logout", adaptRoute((req) => POST29(req)));
  app.get("/api/auth/me", adaptRoute((req) => GET(req)));
  app.get("/api/user/projects", adaptRoute((req) => GET2(req)));
  app.put("/api/user/projects", adaptRoute((req) => PUT(req)));
}

// src/app-api/health/route.ts
async function GET3() {
  return NextResponse.json({
    ok: true,
    hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY)
  });
}

// src/app-downloads/masirsaz-nextjs.zip/route.ts
async function GET4() {
  try {
    const zipBuffer = await createProjectZipBuffer("masirsaz-nextjs");
    return new NextResponse(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="masirsaz-nextjs.zip"',
        "Content-Length": String(zipBuffer.length),
        "Cache-Control": "no-store"
      }
    });
  } catch (err) {
    return jsonError(500, err);
  }
}

// src/lib/server/routes/healthRoutes.ts
function registerHealthRoutes(app) {
  app.get("/api/health", adaptRoute(() => GET3()));
  app.get("/downloads/masirsaz-nextjs.zip", adaptRoute(() => GET4()));
}

// src/lib/server/services/previewProxyService.ts
import fs10 from "node:fs";
import http2 from "node:http";

// src/lib/server/repoPreviewService.ts
import { spawn } from "node:child_process";
import fs9 from "node:fs/promises";
import http from "node:http";
import net2 from "node:net";
import path9 from "node:path";
var MAX_LOGS = 260;
var IDLE_TTL_MS = 15 * 60 * 1e3;
var activePreview = null;
var idleTimer = null;
function appendLog(state, chunk) {
  const lines = String(chunk || "").replace(/\r/g, "\n").split("\n").map((l) => l.replace(/\x1b\[[0-9;]*m/g, "").trimEnd()).filter((l) => l.length > 0);
  if (lines.length === 0) return;
  state.logs.push(...lines);
  if (state.logs.length > MAX_LOGS) {
    state.logs = state.logs.slice(state.logs.length - MAX_LOGS);
  }
  state.lastTouchAt = Date.now();
}
function buildSafeChildEnv(port) {
  return {
    PATH: process.env.PATH || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    HOME: process.env.HOME || "/tmp",
    TMPDIR: process.env.TMPDIR || "/tmp",
    LANG: process.env.LANG || "C.UTF-8",
    LC_ALL: process.env.LC_ALL || "C.UTF-8",
    TERM: "dumb",
    CI: "1",
    NO_COLOR: "1",
    PORT: String(port),
    HOST: "127.0.0.1",
    HOSTNAME: "127.0.0.1",
    NODE_ENV: "development",
    NEXT_TELEMETRY_DISABLED: "1"
  };
}
async function exists(filePath) {
  try {
    await fs9.access(filePath);
    return true;
  } catch (err) {
    const code = err?.code;
    if (code && code !== "ENOENT") {
      console.warn(`[repoPreview] exists check failed for ${filePath}:`, code);
    }
    return false;
  }
}
async function isDirectory(filePath) {
  try {
    const st = await fs9.stat(filePath);
    return st.isDirectory();
  } catch (err) {
    const code = err?.code;
    if (code && code !== "ENOENT") {
      console.warn(`[repoPreview] stat check failed for ${filePath}:`, code);
    }
    return false;
  }
}
async function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net2.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => {
        if (port > 0) resolve(port);
        else reject(new Error("No free port available"));
      });
    });
  });
}
function stopChild(child) {
  if (!child || child.killed) return;
  try {
    if (child.pid) {
      process.kill(-child.pid, "SIGTERM");
    } else {
      child.kill("SIGTERM");
    }
  } catch (err) {
    const code = err?.code;
    if (code !== "ESRCH") {
      console.warn("[repoPreview] process-group SIGTERM fallback:", err instanceof Error ? err.message : err);
    }
    try {
      child.kill("SIGTERM");
    } catch (killErr) {
      console.warn("[repoPreview] child SIGTERM failed:", killErr instanceof Error ? killErr.message : killErr);
    }
  }
  const pid = child.pid;
  setTimeout(() => {
    try {
      if (pid) process.kill(-pid, "SIGKILL");
    } catch (err) {
      const code = err?.code;
      if (code !== "ESRCH") {
        console.warn("[repoPreview] process-group SIGKILL failed:", err instanceof Error ? err.message : err);
      }
    }
  }, 2500).unref();
}
function ensureIdleWatcher() {
  if (idleTimer) return;
  idleTimer = setInterval(() => {
    if (activePreview && activePreview.child && Date.now() - activePreview.lastTouchAt > IDLE_TTL_MS) {
      appendLog(activePreview, "[masirSaz] \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0639\u062F\u0645 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 (\u06F1\u06F5 \u062F\u0642\u06CC\u0642\u0647) \u0645\u062A\u0648\u0642\u0641 \u0634\u062F.");
      stopPreviewProcess();
    }
  }, 6e4);
  idleTimer.unref();
}
function stopPreviewProcess(repoId) {
  if (!activePreview) return;
  if (repoId && activePreview.repoId !== repoId) return;
  const child = activePreview.child;
  activePreview.child = null;
  activePreview.port = null;
  activePreview.status = "stopped";
  stopChild(child);
}
process.once("SIGTERM", () => stopPreviewProcess());
process.once("SIGINT", () => stopPreviewProcess());
process.once("exit", () => {
  if (activePreview?.child) stopChild(activePreview.child);
});
function getActivePreviewProxyTarget(repoId) {
  if (!activePreview) return null;
  if (activePreview.repoId !== repoId) return null;
  if (activePreview.status !== "running" || !activePreview.port) return null;
  activePreview.lastTouchAt = Date.now();
  return { port: activePreview.port };
}
async function detectRepoPreviewConfig(repoId) {
  const repoDir = resolveSafeRepoDir(repoId);
  await fs9.access(repoDir);
  const pkgPath = path9.join(repoDir, "package.json");
  const hasPackageJson = await exists(pkgPath);
  const hasNodeModules = await isDirectory(path9.join(repoDir, "node_modules"));
  const hasEnvExample = await exists(path9.join(repoDir, ".env.example")) || await exists(path9.join(repoDir, ".env.local.example"));
  let scripts = {};
  let allDeps = {};
  if (hasPackageJson) {
    try {
      const parsed = JSON.parse(await fs9.readFile(pkgPath, "utf-8"));
      scripts = parsed.scripts && typeof parsed.scripts === "object" ? parsed.scripts : {};
      allDeps = {
        ...parsed.dependencies || {},
        ...parsed.devDependencies || {}
      };
    } catch (err) {
      console.warn(`[repoPreview] failed to parse package.json in ${repoId}:`, err instanceof Error ? err.message : err);
    }
  }
  let staticRoot = null;
  let staticHtmlRequiresBuild = false;
  for (const candidate of ["dist", "out", "build", ".", "public"]) {
    const dir = candidate === "." ? repoDir : path9.join(repoDir, candidate);
    const indexHtmlPath = path9.join(dir, "index.html");
    if (await exists(indexHtmlPath)) {
      staticRoot = candidate;
      if (candidate === "." || candidate === "public") {
        const html = await fs9.readFile(indexHtmlPath, "utf-8").catch(() => "");
        if (/<script[^>]+src=["'][^"']*\.(?:tsx?|jsx)["']/i.test(html)) {
          staticHtmlRequiresBuild = true;
        }
      }
      break;
    }
  }
  const isNext = Boolean(allDeps.next || await exists(path9.join(repoDir, "next.config.ts")) || await exists(path9.join(repoDir, "next.config.mjs")) || await exists(path9.join(repoDir, "next.config.js")));
  const isVite = Boolean(allDeps.vite || await exists(path9.join(repoDir, "vite.config.ts")) || await exists(path9.join(repoDir, "vite.config.js")));
  const isExpress = Boolean(allDeps.express);
  const isCra = Boolean(allDeps["react-scripts"]);
  let framework = "unknown";
  let frameworkLabel = "\u0633\u0627\u062E\u062A\u0627\u0631 \u0639\u0645\u0648\u0645\u06CC / \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u0631\u0631\u0633\u06CC";
  if (isNext) {
    framework = "nextjs";
    frameworkLabel = "Next.js";
  } else if (isVite && isExpress) {
    framework = "vite";
    frameworkLabel = "Vite + Express";
  } else if (isVite) {
    framework = "vite";
    frameworkLabel = "Vite / React";
  } else if (isCra) {
    framework = "react-cra";
    frameworkLabel = "Create React App";
  } else if (isExpress) {
    framework = "express-node";
    frameworkLabel = "Node.js / Express";
  } else if (staticRoot) {
    framework = "static-html";
    frameworkLabel = "HTML / CSS / JS \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9";
  }
  const canRunDevServer = Boolean(
    hasPackageJson && (scripts.dev || scripts.start || scripts.preview)
  );
  const canRunBuild = Boolean(hasPackageJson && scripts.build);
  let recommendedMode = "none";
  if (canRunDevServer && (framework === "vite" || framework === "nextjs" || framework === "react-cra")) {
    recommendedMode = "dev_server";
  } else if (staticRoot && !staticHtmlRequiresBuild && (framework === "static-html" || staticRoot !== "." && staticRoot !== "public")) {
    recommendedMode = "static";
  } else if (canRunDevServer) {
    recommendedMode = "dev_server";
  } else if (staticRoot) {
    recommendedMode = "static";
  }
  return {
    framework,
    frameworkLabel,
    recommendedMode,
    staticRoot,
    hasPackageJson,
    hasNodeModules,
    hasEnvExample,
    scripts,
    canRunDevServer,
    canRunBuild
  };
}
function runCommandWithLogs(state, cwd, command, args, timeoutMs, env) {
  return new Promise((resolve) => {
    appendLog(state, `$ ${command} ${args.join(" ")}`);
    const child = spawn(command, args, {
      cwd,
      env,
      shell: false,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"]
    });
    state.child = child;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      appendLog(state, `[timeout] \u062F\u0633\u062A\u0648\u0631 \u067E\u0633 \u0627\u0632 ${Math.round(timeoutMs / 1e3)} \u062B\u0627\u0646\u06CC\u0647 \u0645\u062A\u0648\u0642\u0641 \u0634\u062F.`);
      stopChild(child);
      if (state.child === child) state.child = null;
      resolve({ ok: false, code: null });
    }, timeoutMs);
    child.stdout?.on("data", (d) => appendLog(state, d.toString("utf-8")));
    child.stderr?.on("data", (d) => appendLog(state, d.toString("utf-8")));
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      appendLog(state, `[error] ${err.message}`);
      if (state.child === child) state.child = null;
      resolve({ ok: false, code: null });
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (state.child === child) state.child = null;
      resolve({ ok: code === 0, code });
    });
  });
}
var VALID_NPM_PKG_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/i;
var VALID_SEMVER_RE = /^\d+\.\d+\.\d+(?:[-+][0-9a-z.-]+)?$/i;
function isValidNpmPackageName(pkgName) {
  return pkgName.length > 0 && pkgName.length <= 214 && VALID_NPM_PKG_RE.test(pkgName);
}
function extractMissingPackageVersions(logLines) {
  const found = /* @__PURE__ */ new Set();
  const text = logLines.join("\n");
  const re = /No matching version found for\s+((?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*)@/gi;
  let match;
  while ((match = re.exec(text)) !== null) {
    const pkg = match[1].trim();
    if (isValidNpmPackageName(pkg)) found.add(pkg);
  }
  return [...found];
}
function isPeerDepConflict(logLines) {
  const text = logLines.join("\n");
  return /ERESOLVE|unable to resolve dependency tree|peer dep/i.test(text);
}
async function hasRequiredFrameworkBin(repoDir, framework) {
  if (framework === "nextjs") return exists(path9.join(repoDir, "node_modules", ".bin", "next"));
  if (framework === "vite") return exists(path9.join(repoDir, "node_modules", ".bin", "vite"));
  if (framework === "react-cra") {
    return exists(path9.join(repoDir, "node_modules", ".bin", "react-scripts"));
  }
  return isDirectory(path9.join(repoDir, "node_modules"));
}
function lookupLatestNpmVersion(pkgName, cwd, env) {
  if (!isValidNpmPackageName(pkgName)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const child = spawn("npm", ["view", pkgName, "version"], {
      cwd,
      env,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let out = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGTERM");
      resolve(null);
    }, 12e3);
    child.stdout?.on("data", (d) => {
      out += d.toString("utf-8");
    });
    child.on("error", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(null);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        resolve(null);
        return;
      }
      const ver = out.trim().split("\n").pop()?.trim() || "";
      resolve(VALID_SEMVER_RE.test(ver) ? ver : null);
    });
  });
}
async function repairInvalidPackageVersions(repoDir, badPackages, state, env) {
  const pkgPath = path9.join(repoDir, "package.json");
  let parsed;
  try {
    parsed = JSON.parse(await fs9.readFile(pkgPath, "utf-8"));
  } catch {
    return [];
  }
  const sections = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
  const fixed = [];
  for (const pkgName of badPackages) {
    const latest = await lookupLatestNpmVersion(pkgName, repoDir, env);
    if (!latest) continue;
    const nextSpec = `^${latest}`;
    let touched = false;
    for (const sec of sections) {
      const bucket = parsed[sec];
      if (!bucket || typeof bucket !== "object" || Array.isArray(bucket)) continue;
      const map = bucket;
      if (typeof map[pkgName] === "string" && map[pkgName] !== nextSpec) {
        const oldSpec = map[pkgName];
        map[pkgName] = nextSpec;
        touched = true;
        appendLog(state, `[masirSaz] \u0627\u0635\u0644\u0627\u062D \u062E\u0648\u062F\u06A9\u0627\u0631 \u0646\u0633\u062E\u0647 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 ${pkgName}: ${oldSpec} \u2190 ${nextSpec}`);
      }
    }
    if (touched) fixed.push(`${pkgName}@${nextSpec}`);
  }
  if (fixed.length > 0) {
    await fs9.writeFile(pkgPath, `${JSON.stringify(parsed, null, 2)}
`, "utf-8");
  }
  return fixed;
}
function resolveLiveHealthCheckPort(state) {
  if (!state) return null;
  if (state.status !== "running" || state.mode !== "dev_server") return null;
  return state.port && state.port > 0 ? state.port : null;
}
function waitForHttpReady(port, timeoutMs = 4e4, shouldAbort) {
  const start = Date.now();
  return new Promise((resolve) => {
    const attempt = () => {
      if (shouldAbort?.()) {
        resolve(false);
        return;
      }
      const remaining = timeoutMs - (Date.now() - start);
      if (remaining <= 0) {
        resolve(false);
        return;
      }
      let settled = false;
      const retry = () => {
        if (settled) return;
        settled = true;
        if (shouldAbort?.()) {
          resolve(false);
          return;
        }
        setTimeout(attempt, 600);
      };
      const req = http.get(
        { host: "127.0.0.1", port, path: "/", timeout: Math.min(1e4, remaining) },
        (res) => {
          res.resume();
          if (settled) return;
          settled = true;
          resolve((res.statusCode ?? 500) < 500);
        }
      );
      req.on("error", retry);
      req.on("timeout", () => {
        req.destroy();
        retry();
      });
    };
    attempt();
  });
}
function fetchLocalUrl(port, reqPath, timeoutMs = 5e3) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      { host: "127.0.0.1", port, path: reqPath, timeout: timeoutMs },
      (res) => {
        const chunks = [];
        let total = 0;
        res.on("data", (chunk) => {
          if (total < 4e5) {
            chunks.push(chunk);
            total += chunk.length;
          }
        });
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf-8")
          });
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error("timeout"));
    });
  });
}
async function runRepoHealthChecks(repoId, livePort) {
  const repoDir = resolveSafeRepoDir(repoId);
  const detection = await detectRepoPreviewConfig(repoId);
  const checks = [];
  if (detection.hasPackageJson) {
    try {
      const parsed = JSON.parse(await fs9.readFile(path9.join(repoDir, "package.json"), "utf-8"));
      checks.push({
        id: "pkg-json",
        label: "\u0633\u0627\u062E\u062A\u0627\u0631 package.json",
        status: "pass",
        detail: `\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A (${parsed.name || "unnamed"}) \xB7 ${Object.keys(detection.scripts).length} \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A \u062A\u0639\u0631\u06CC\u0641 \u0634\u062F\u0647`
      });
    } catch (err) {
      checks.push({
        id: "pkg-json",
        label: "\u0633\u0627\u062E\u062A\u0627\u0631 package.json",
        status: "fail",
        detail: `\u062E\u0637\u0627\u06CC \u0646\u062D\u0648\u06CC JSON: ${err instanceof Error ? err.message : "\u0646\u0627\u0645\u0639\u062A\u0628\u0631"}`
      });
    }
  } else if (detection.staticRoot) {
    checks.push({
      id: "static-entry",
      label: "\u0641\u0627\u06CC\u0644 \u0648\u0631\u0648\u062F \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9",
      status: "pass",
      detail: `\u0641\u0627\u06CC\u0644 ${detection.staticRoot === "." ? "index.html" : `${detection.staticRoot}/index.html`} \u06CC\u0627\u0641\u062A \u0634\u062F \u0648 \u0622\u0645\u0627\u062F\u0647 \u0646\u0645\u0627\u06CC\u0634 \u0627\u0633\u062A.`
    });
  } else {
    checks.push({
      id: "entry",
      label: "\u0641\u0627\u06CC\u0644 \u0648\u0631\u0648\u062F \u067E\u0631\u0648\u0698\u0647",
      status: "warn",
      detail: "\u0646\u0647 package.json \u0648 \u0646\u0647 index.html \u062F\u0631 \u0631\u06CC\u0634\u0647 \u067E\u0631\u0648\u0698\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F."
    });
  }
  if (detection.staticRoot) {
    const htmlRoot = detection.staticRoot === "." ? repoDir : path9.join(repoDir, detection.staticRoot);
    try {
      const html = await fs9.readFile(path9.join(htmlRoot, "index.html"), "utf-8");
      const assetMatches = [...html.matchAll(/(?:src|href)=["']([^"'#?]+)["']/gi)].map((m) => m[1].trim()).filter(
        (ref) => ref && !ref.startsWith("http://") && !ref.startsWith("https://") && !ref.startsWith("//") && !ref.startsWith("data:") && !ref.startsWith("mailto:") && !ref.startsWith("tel:") && !ref.startsWith("javascript:")
      );
      const missing = [];
      for (const ref of assetMatches.slice(0, 30)) {
        const cleaned = ref.replace(/^\/+/, "");
        const resolved = path9.resolve(htmlRoot, cleaned);
        if (!resolved.startsWith(htmlRoot + path9.sep) && resolved !== htmlRoot) continue;
        if (!await exists(resolved)) {
          missing.push(ref);
        }
      }
      if (missing.length === 0) {
        checks.push({
          id: "html-assets",
          label: "\u0633\u0644\u0627\u0645\u062A \u0644\u06CC\u0646\u06A9 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC index.html",
          status: "pass",
          detail: `${assetMatches.length} \u0627\u0631\u062C\u0627\u0639 \u0645\u062D\u0644\u06CC \u0628\u0631\u0631\u0633\u06CC \u0634\u062F \u0648 \u0647\u0645\u0647 \u0645\u0648\u062C\u0648\u062F\u0646\u062F.`
        });
      } else {
        checks.push({
          id: "html-assets",
          label: "\u0633\u0644\u0627\u0645\u062A \u0644\u06CC\u0646\u06A9 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC index.html",
          status: detection.framework === "static-html" ? "fail" : "warn",
          detail: `\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u06AF\u0645\u0634\u062F\u0647 \u06CC\u0627 \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u06CC\u0644\u062F: ${missing.slice(0, 5).join(", ")}`
        });
      }
    } catch (err) {
      console.warn(`[repoPreview] html asset check skipped for ${repoId}:`, err instanceof Error ? err.message : err);
    }
  }
  if (detection.hasEnvExample) {
    const hasEnvLocal = await exists(path9.join(repoDir, ".env")) || await exists(path9.join(repoDir, ".env.local"));
    checks.push({
      id: "env-check",
      label: "\u0645\u062A\u063A\u06CC\u0631\u0647\u0627\u06CC \u0645\u062D\u06CC\u0637\u06CC (.env.example)",
      status: hasEnvLocal ? "pass" : "warn",
      detail: hasEnvLocal ? "\u0641\u0627\u06CC\u0644 \u0645\u062D\u06CC\u0637\u06CC \u0645\u0648\u062C\u0648\u062F \u0627\u0633\u062A." : "\u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0641\u0627\u06CC\u0644 .env.example \u062F\u0627\u0631\u062F\u061B \u0627\u06AF\u0631 \u0628\u0647 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u06CC\u0627 \u06A9\u0644\u06CC\u062F API \u0646\u06CC\u0627\u0632 \u062F\u0627\u0634\u062A\u0647 \u0628\u0627\u0634\u062F \u0628\u0627\u06CC\u062F \u0645\u0642\u0627\u062F\u06CC\u0631 \u0622\u0646 \u062A\u0646\u0638\u06CC\u0645 \u0634\u0648\u0646\u062F."
    });
  }
  if (await exists(path9.join(repoDir, "tsconfig.json"))) {
    try {
      const raw = await fs9.readFile(path9.join(repoDir, "tsconfig.json"), "utf-8");
      const hasJson = raw.trim().startsWith("{");
      checks.push({
        id: "tsconfig",
        label: "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A TypeScript",
        status: hasJson ? "pass" : "warn",
        detail: hasJson ? "\u0641\u0627\u06CC\u0644 tsconfig.json \u0634\u0646\u0627\u0633\u0627\u06CC\u06CC \u0634\u062F." : "\u0645\u062D\u062A\u0648\u0627\u06CC tsconfig.json \u063A\u06CC\u0631\u0645\u0639\u0645\u0648\u0644 \u0627\u0633\u062A."
      });
    } catch (err) {
      console.warn(`[repoPreview] tsconfig check skipped for ${repoId}:`, err instanceof Error ? err.message : err);
    }
  }
  if (detection.hasPackageJson && detection.framework === "nextjs") {
    const hasTailwindConfig = await exists(path9.join(repoDir, "tailwind.config.js")) || await exists(path9.join(repoDir, "tailwind.config.ts")) || await exists(path9.join(repoDir, "tailwind.config.mjs")) || await exists(path9.join(repoDir, "tailwind.config.cjs"));
    const hasPostcssConfig = await exists(path9.join(repoDir, "postcss.config.js")) || await exists(path9.join(repoDir, "postcss.config.mjs")) || await exists(path9.join(repoDir, "postcss.config.cjs"));
    if (hasTailwindConfig && !hasPostcssConfig) {
      checks.push({
        id: "postcss-config",
        label: "\u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC PostCSS \u0628\u0631\u0627\u06CC Tailwind",
        status: "fail",
        detail: "\u0641\u0627\u06CC\u0644 tailwind.config \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F \u0627\u0645\u0627 postcss.config.js \u0646\u06CC\u0633\u062A\u061B \u062F\u0631 Next.js \u0628\u062F\u0648\u0646 \u0622\u0646 \u0627\u0633\u062A\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC Tailwind \u06A9\u0627\u0645\u067E\u0627\u06CC\u0644 \u0646\u0645\u06CC\u200C\u0634\u0648\u0646\u062F."
      });
    }
  }
  if (livePort) {
    try {
      const res = await fetchLocalUrl(livePort, "/");
      if (res.status >= 200 && res.status < 400) {
        const hasTitle = /<title[^>]*>[^<]+<\/title>/i.test(res.body);
        const hasNextError = /__next_error__|NEXT_HTTP_ERROR_FALLBACK/i.test(res.body);
        checks.push({
          id: "live-http",
          label: "\u067E\u0627\u0633\u062E \u0632\u0646\u062F\u0647 \u0635\u0641\u062D\u0647 \u0627\u0635\u0644\u06CC (HTTP)",
          status: hasNextError ? "fail" : "pass",
          detail: hasNextError ? `\u0635\u0641\u062D\u0647 \u0628\u0627 \u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u0631 \u0631\u0646\u062F\u0631 \u0634\u062F (HTTP ${res.status}). \u0644\u0627\u06AF\u200C\u0647\u0627 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.` : `\u0633\u0631\u0648\u0631 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u067E\u0627\u0633\u062E \u062F\u0627\u062F (HTTP ${res.status})${hasTitle ? " \u0648 \u062A\u06AF title \u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." : "."}`
        });
      } else {
        checks.push({
          id: "live-http",
          label: "\u067E\u0627\u0633\u062E \u0632\u0646\u062F\u0647 \u0635\u0641\u062D\u0647 \u0627\u0635\u0644\u06CC (HTTP)",
          status: "fail",
          detail: `\u0635\u0641\u062D\u0647 \u0627\u0635\u0644\u06CC \u06A9\u062F \u062E\u0637\u0627\u06CC HTTP ${res.status} \u0628\u0631\u06AF\u0631\u062F\u0627\u0646\u062F.`
        });
      }
    } catch (err) {
      checks.push({
        id: "live-http",
        label: "\u067E\u0627\u0633\u062E \u0632\u0646\u062F\u0647 \u0635\u0641\u062D\u0647 \u0627\u0635\u0644\u06CC (HTTP)",
        status: "fail",
        detail: `\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0633\u0631\u0648\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F: ${err instanceof Error ? err.message : "\u062E\u0637\u0627\u06CC \u0634\u0628\u06A9\u0647"}`
      });
    }
  }
  return checks;
}
async function getPreviewSnapshot(repoId) {
  const detection = await detectRepoPreviewConfig(repoId);
  const current = activePreview?.repoId === repoId ? activePreview : null;
  let previewUrl = null;
  if (current?.status === "running" && current.mode === "dev_server" && current.port) {
    previewUrl = `/api/preview-proxy/${encodeURIComponent(repoId)}/`;
  } else if (current?.status === "running" && current.mode === "static" && detection.staticRoot) {
    previewUrl = `/api/repos/${encodeURIComponent(repoId)}/preview-static/`;
  } else if (detection.recommendedMode === "static" && detection.staticRoot && (!current || current.status === "idle")) {
    previewUrl = `/api/repos/${encodeURIComponent(repoId)}/preview-static/`;
  }
  const livePort = resolveLiveHealthCheckPort(current);
  const checks = current?.checks?.length ? current.checks : await runRepoHealthChecks(repoId, livePort);
  return {
    repoId,
    status: current?.status || (detection.recommendedMode === "static" ? "running" : "idle"),
    mode: current?.mode || detection.recommendedMode,
    framework: detection.framework,
    frameworkLabel: detection.frameworkLabel,
    previewUrl,
    port: current?.port || null,
    logs: current?.logs || [],
    error: current?.error || null,
    startedAt: current?.startedAt || null,
    detection,
    checks
  };
}
async function startRepoPreview(repoId, requestedMode) {
  ensureIdleWatcher();
  const repoDir = resolveSafeRepoDir(repoId);
  const detection = await detectRepoPreviewConfig(repoId);
  const mode = requestedMode && requestedMode !== "none" ? requestedMode : detection.recommendedMode;
  if (activePreview && activePreview.repoId !== repoId) {
    stopPreviewProcess();
  }
  if (mode === "static" && detection.staticRoot) {
    stopPreviewProcess(repoId);
    const checks = await runRepoHealthChecks(repoId, null);
    activePreview = {
      repoId,
      status: "running",
      mode: "static",
      port: null,
      child: null,
      logs: [`[masirSaz] \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0627\u0633\u062A\u0627\u062A\u06CC\u06A9 \u0627\u0632 \u067E\u0648\u0634\u0647 \xAB${detection.staticRoot}\xBB \u0641\u0639\u0627\u0644 \u0634\u062F.`],
      error: null,
      startedAt: (/* @__PURE__ */ new Date()).toISOString(),
      lastTouchAt: Date.now(),
      checks
    };
    return getPreviewSnapshot(repoId);
  }
  if (!detection.hasPackageJson || !detection.canRunDevServer) {
    const checks = await runRepoHealthChecks(repoId, null);
    activePreview = {
      repoId,
      status: "error",
      mode: "none",
      port: null,
      child: null,
      logs: ["[masirSaz] \u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0641\u0627\u06CC\u0644 index.html \u06CC\u0627 \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A dev/start \u0642\u0627\u0628\u0644 \u0627\u062C\u0631\u0627 \u062F\u0631 package.json \u0646\u062F\u0627\u0631\u062F."],
      error: "\u0641\u0627\u06CC\u0644 \u0648\u0631\u0648\u062F \u0648\u0628 \u06CC\u0627 \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A \u0627\u062C\u0631\u0627\u06CC \u0633\u0631\u0648\u0631 \u062F\u0631 \u067E\u0631\u0648\u0698\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.",
      startedAt: null,
      lastTouchAt: Date.now(),
      checks
    };
    return getPreviewSnapshot(repoId);
  }
  stopPreviewProcess(repoId);
  const port = await findFreePort();
  const state = {
    repoId,
    status: detection.hasNodeModules ? "starting" : "installing",
    mode: "dev_server",
    port,
    child: null,
    logs: [`[masirSaz] \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0632\u0646\u062F\u0647 (${detection.frameworkLabel}) \u0631\u0648\u06CC \u067E\u0648\u0631\u062A \u062F\u0627\u062E\u0644\u06CC ${port}...`],
    error: null,
    startedAt: (/* @__PURE__ */ new Date()).toISOString(),
    lastTouchAt: Date.now(),
    checks: []
  };
  activePreview = state;
  void (async () => {
    const safeEnv = buildSafeChildEnv(port);
    try {
      const needsInstall = !detection.hasNodeModules || !await hasRequiredFrameworkBin(repoDir, detection.framework);
      if (needsInstall) {
        state.status = "installing";
        appendLog(state, "[masirSaz] \u0646\u0635\u0628 \u0648\u0627\u0628\u0633\u062A\u06AF\u06CC\u200C\u0647\u0627 (\u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u06A9\u0645\u06CC \u0632\u0645\u0627\u0646 \u0628\u0628\u0631\u062F)...");
        let useLegacyPeerDeps = false;
        let installedOk = false;
        const maxAttempts = 4;
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
          if (activePreview !== state) return;
          const logStart = state.logs.length;
          const installArgs = ["install", "--no-audit", "--no-fund", "--prefer-offline"];
          if (useLegacyPeerDeps) installArgs.push("--legacy-peer-deps");
          const installRes = await runCommandWithLogs(
            state,
            repoDir,
            "npm",
            installArgs,
            18e4,
            safeEnv
          );
          if (activePreview !== state) return;
          if (installRes.ok) {
            installedOk = true;
            break;
          }
          const attemptLogs = state.logs.slice(logStart);
          const badPackages = extractMissingPackageVersions(attemptLogs);
          if (badPackages.length > 0 && attempt < maxAttempts) {
            appendLog(
              state,
              `[masirSaz] \u0646\u0633\u062E\u0647 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0628\u0631\u0627\u06CC ${badPackages.join(", ")} \u067E\u06CC\u062F\u0627 \u0634\u062F\u061B \u062F\u0631 \u062D\u0627\u0644 \u0627\u0635\u0644\u0627\u062D \u062E\u0648\u062F\u06A9\u0627\u0631 package.json...`
            );
            const fixed = await repairInvalidPackageVersions(repoDir, badPackages, state, safeEnv);
            if (fixed.length > 0) {
              continue;
            }
          }
          if (!useLegacyPeerDeps && isPeerDepConflict(attemptLogs) && attempt < maxAttempts) {
            useLegacyPeerDeps = true;
            appendLog(
              state,
              "[masirSaz] \u062A\u062F\u0627\u062E\u0644 \u0646\u0633\u062E\u0647 \u0648\u0627\u0628\u0633\u062A\u06AF\u06CC\u200C\u0647\u0627 (peer deps) \u0634\u0646\u0627\u0633\u0627\u06CC\u06CC \u0634\u062F\u061B \u062A\u0644\u0627\u0634 \u0645\u062C\u062F\u062F \u0628\u0627 --legacy-peer-deps..."
            );
            continue;
          }
          break;
        }
        if (!installedOk) {
          state.status = "error";
          state.error = "\u0646\u0635\u0628 \u0648\u0627\u0628\u0633\u062A\u06AF\u06CC\u200C\u0647\u0627\u06CC \u067E\u0631\u0648\u0698\u0647 (npm install) \u0628\u0627 \u062E\u0637\u0627 \u0645\u062A\u0648\u0642\u0641 \u0634\u062F. \u0644\u0627\u06AF\u200C\u0647\u0627 \u0631\u0627 \u0628\u0628\u06CC\u0646\u06CC\u062F \u06CC\u0627 \u0628\u0627 \u062F\u06A9\u0645\u0647 \u0627\u0635\u0644\u0627\u062D AI \u0628\u0631\u0637\u0631\u0641 \u06A9\u0646\u06CC\u062F.";
          state.checks = await runRepoHealthChecks(repoId, null);
          return;
        }
      }
      if (activePreview !== state) return;
      state.status = "starting";
      let cmd = "npm";
      let args;
      if (detection.framework === "vite" && !detection.scripts.dev?.includes("server.ts")) {
        const viteBin = path9.join(repoDir, "node_modules", ".bin", "vite");
        if (await exists(viteBin)) {
          cmd = viteBin;
          args = ["--host", "127.0.0.1", "--port", String(port), "--strictPort"];
        } else {
          args = ["run", "dev", "--", "--host", "127.0.0.1", "--port", String(port), "--strictPort"];
        }
      } else if (detection.framework === "nextjs") {
        cmd = path9.join(repoDir, "node_modules", ".bin", "next");
        if (!await exists(cmd)) {
          cmd = "npm";
          args = ["run", "dev", "--", "-H", "127.0.0.1", "-p", String(port)];
        } else {
          args = ["dev", "-H", "127.0.0.1", "-p", String(port)];
        }
      } else if (detection.scripts.dev) {
        args = ["run", "dev"];
      } else if (detection.scripts.preview) {
        args = ["run", "preview", "--", "--host", "127.0.0.1", "--port", String(port)];
      } else {
        args = ["run", "start"];
      }
      appendLog(state, `$ ${cmd} ${args.join(" ")}`);
      const child = spawn(cmd, args, {
        cwd: repoDir,
        env: safeEnv,
        shell: false,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"]
      });
      state.child = child;
      child.stdout?.on("data", (d) => appendLog(state, d.toString("utf-8")));
      child.stderr?.on("data", (d) => appendLog(state, d.toString("utf-8")));
      let childExited = false;
      child.on("exit", (code) => {
        childExited = true;
        if (activePreview !== state) return;
        if (state.status !== "stopped" && state.status !== "error") {
          state.status = "error";
          state.port = null;
          state.error = `\u0641\u0631\u0627\u06CC\u0646\u062F \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u0627 \u06A9\u062F ${code ?? "\u0646\u0627\u0645\u0634\u062E\u0635"} \u0628\u0633\u062A\u0647 \u0634\u062F. \u0644\u0627\u06AF \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.`;
          appendLog(state, `[masirSaz] \u0633\u0631\u0648\u0631 \u0628\u0627 \u06A9\u062F ${code ?? "null"} \u0645\u062A\u0648\u0642\u0641 \u0634\u062F.`);
        }
      });
      const ready = await waitForHttpReady(
        port,
        detection.framework === "nextjs" ? 75e3 : 6e4,
        () => activePreview !== state || childExited
      );
      if (activePreview !== state) {
        stopChild(child);
        return;
      }
      if (!ready) {
        if (!childExited) {
          state.status = "error";
          state.error = "\u0633\u0631\u0648\u0631 \u067E\u0631\u0648\u0698\u0647 \u062F\u0631 \u0632\u0645\u0627\u0646 \u0645\u062C\u0627\u0632 \u0631\u0648\u06CC \u067E\u0648\u0631\u062A \u067E\u0627\u0633\u062E \u0646\u062F\u0627\u062F. \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0628\u0647 \u0641\u0627\u06CC\u0644 .env \u06CC\u0627 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0646\u06CC\u0627\u0632 \u062F\u0627\u0634\u062A\u0647 \u0628\u0627\u0634\u062F.";
        }
        stopChild(child);
        state.child = null;
        state.port = null;
        state.checks = await runRepoHealthChecks(repoId, null);
        return;
      }
      const liveChecks = await runRepoHealthChecks(repoId, port);
      if (activePreview !== state) {
        stopChild(child);
        return;
      }
      state.checks = liveChecks;
      state.status = "running";
      appendLog(state, "[masirSaz] \u0633\u0631\u0648\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0627\u0644\u0627 \u0622\u0645\u062F \u0648 \u0622\u0645\u0627\u062F\u0647 \u062A\u0633\u062A \u0627\u0633\u062A!");
    } catch (err) {
      if (activePreview !== state) return;
      state.status = "error";
      state.error = err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0627\u062C\u0631\u0627\u06CC \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u067E\u0631\u0648\u0698\u0647.";
      state.checks = await runRepoHealthChecks(repoId, null);
    }
  })();
  return getPreviewSnapshot(repoId);
}
async function resolveStaticPreviewFile(repoId, subPath) {
  const repoDir = resolveSafeRepoDir(repoId);
  const detection = await detectRepoPreviewConfig(repoId);
  if (!detection.staticRoot) return null;
  const staticDir = detection.staticRoot === "." ? repoDir : path9.resolve(repoDir, detection.staticRoot);
  let decoded = "";
  try {
    decoded = decodeURIComponent(String(subPath || ""));
  } catch (err) {
    console.warn(`[repoPreview] invalid encoded subPath "${subPath}":`, err instanceof Error ? err.message : err);
    return null;
  }
  const cleaned = decoded.replace(/\\/g, "/").replace(/^\/+/, "");
  const rel = cleaned || "index.html";
  if (rel.includes("\0") || isSensitiveRepoFile(rel)) return null;
  let candidate = path9.resolve(staticDir, rel);
  if (candidate !== staticDir && !candidate.startsWith(staticDir + path9.sep)) {
    return null;
  }
  let st = await fs9.stat(candidate).catch(() => null);
  if (st?.isDirectory()) {
    candidate = path9.resolve(candidate, "index.html");
    st = await fs9.stat(candidate).catch(() => null);
  }
  if (!st || !st.isFile()) {
    if (!path9.extname(rel)) {
      candidate = path9.resolve(staticDir, "index.html");
      st = await fs9.stat(candidate).catch(() => null);
    }
  }
  if (!st || !st.isFile()) return null;
  const realStatic = await fs9.realpath(staticDir);
  const realCandidate = await fs9.realpath(candidate);
  if (realCandidate !== realStatic && !realCandidate.startsWith(realStatic + path9.sep)) {
    return null;
  }
  const realRel = path9.relative(realStatic, realCandidate).replace(/\\/g, "/");
  if (isSensitiveRepoFile(realRel)) {
    return null;
  }
  const info = classifyFile(realCandidate);
  const ext = path9.extname(realCandidate).toLowerCase();
  return {
    filePath: realCandidate,
    mimeType: info.mimeType,
    isHtml: ext === ".html" || ext === ".htm"
  };
}

// src/lib/server/services/previewProxyService.ts
var PREVIEW_MONITOR_SCRIPT = `<script>(function(){var origErr=console.error;var origWarn=console.warn;function send(level,msg){try{window.parent.postMessage({type:'masirsaz-preview-log',level:level,message:String(msg||'').slice(0,500)},'*');}catch(e){window.console&&typeof origWarn==='function'&&origWarn.call(window.console,'[preview-monitor] postMessage failed:',e);}}window.addEventListener('error',function(e){send('error',(e.message||'Runtime error')+(e.filename?' ('+e.filename.split('/').pop()+':'+(e.lineno||0)+')':''));});window.addEventListener('unhandledrejection',function(e){send('error','Unhandled rejection: '+(e.reason&&e.reason.message?e.reason.message:String(e.reason)));});console.error=function(){try{send('error',Array.prototype.slice.call(arguments).map(function(a){return typeof a==='object'?JSON.stringify(a):String(a);}).join(' '));}catch(e){if(typeof origWarn==='function')origWarn.call(console,'[preview-monitor] error serialize failed:',e);}return origErr.apply(console,arguments);};console.warn=function(){try{send('warn',Array.prototype.slice.call(arguments).join(' '));}catch(e){if(typeof origWarn==='function')origWarn.call(console,'[preview-monitor] warn serialize failed:',e);}return origWarn.apply(console,arguments);};})();</script>`;
var STRIPPED_REQUEST_HEADERS = /* @__PURE__ */ new Set([
  "cookie",
  "authorization",
  "x-github-token",
  "transfer-encoding",
  "content-length",
  "accept-encoding"
]);
var STRIPPED_RESPONSE_HEADERS = /* @__PURE__ */ new Set([
  "x-frame-options",
  "content-security-policy",
  "content-encoding",
  "transfer-encoding",
  "content-length"
]);
function injectPreviewHead(html, injection) {
  const headRe = /<head(?:\s[^>]*)?>/i;
  return headRe.test(html) ? html.replace(headRe, (m) => `${m}${injection}`) : `${injection}${html}`;
}
function buildSafeProxyRequestHeaders(incoming, targetPort, bodyLength) {
  const safeHeaders = {};
  for (const [k, v] of Object.entries(incoming)) {
    if (!v) continue;
    const lower = k.toLowerCase();
    if (STRIPPED_REQUEST_HEADERS.has(lower) || lower.startsWith("x-ai-")) {
      continue;
    }
    safeHeaders[k] = v;
  }
  if (typeof bodyLength === "number" && bodyLength > 0) {
    safeHeaders["content-length"] = String(bodyLength);
  }
  safeHeaders.host = `127.0.0.1:${targetPort}`;
  safeHeaders["accept-encoding"] = "identity";
  return safeHeaders;
}
function buildSafeProxyResponseHeaders(incoming) {
  const headers = {};
  for (const [k, v] of Object.entries(incoming)) {
    if (!v) continue;
    if (STRIPPED_RESPONSE_HEADERS.has(k.toLowerCase())) {
      continue;
    }
    headers[k] = v;
  }
  headers["X-Content-Type-Options"] = "nosniff";
  headers["Cache-Control"] = "no-store";
  return headers;
}
function rewriteRootRelativeCssUrls(css, basePrefix) {
  const normalizedBase = basePrefix.endsWith("/") ? basePrefix : `${basePrefix}/`;
  return css.replace(
    /url\(\s*(['"]?)\/(?!\/|api\/)([^'")]+)\1\s*\)/gi,
    (_m, quote, rest) => `url(${quote}${normalizedBase}${rest}${quote})`
  );
}
function rewriteRootRelativeHtmlUrls(html, basePrefix) {
  const normalizedBase = basePrefix.endsWith("/") ? basePrefix : `${basePrefix}/`;
  let out = html.replace(
    /\b(href|src|poster|action)=(["'])\/(?!\/|api\/|#)([^"']*)\2/gi,
    (match, attr, quote, rest) => {
      if (!rest && attr.toLowerCase() === "href") {
        return `${attr}=${quote}${normalizedBase}${quote}`;
      }
      if (!rest) return match;
      return `${attr}=${quote}${normalizedBase}${rest}${quote}`;
    }
  );
  out = out.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_m, open, body, close) => `${open}${rewriteRootRelativeCssUrls(body, normalizedBase)}${close}`
  );
  out = out.replace(
    /\bsrcset=(["'])([^"']+)\1/gi,
    (_m, quote, list) => {
      const rewritten = list.split(",").map(
        (part) => part.replace(/^\s*\/(?!\/|api\/)(\S+)/, (_pm, urlPart) => ` ${normalizedBase}${urlPart}`)
      ).join(",");
      return `srcset=${quote}${rewritten.trim()}${quote}`;
    }
  );
  return out;
}
function rewriteDevServerHtmlUrls(html, basePrefix) {
  const normalizedBase = basePrefix.endsWith("/") ? basePrefix : `${basePrefix}/`;
  let out = rewriteRootRelativeHtmlUrls(html, normalizedBase);
  out = out.replace(/"\/_next\//g, `"${normalizedBase}_next/`);
  out = out.replace(/'\/_next\//g, `'${normalizedBase}_next/`);
  out = out.replace(/\\\/_next\\\//g, `${normalizedBase.replace(/\//g, "\\/")}_next\\/`);
  out = out.replace(/((?:from|import)\s*\(\s*["'])\/(@|src\/|node_modules\/)/g, `$1${normalizedBase}$2`);
  out = out.replace(/((?:from|import)\s+["'])\/(@|src\/|node_modules\/)/g, `$1${normalizedBase}$2`);
  return out;
}
function rewriteDevServerJsUrls(js, basePrefix) {
  const normalizedBase = basePrefix.endsWith("/") ? basePrefix : `${basePrefix}/`;
  let out = js.replace(
    /(\b(?:from|import)\s*\(\s*["'])\/(?!\/|api\/preview-proxy\/)(@|src\/|node_modules\/|_next\/|assets\/|images\/)/g,
    `$1${normalizedBase}$2`
  );
  out = out.replace(
    /(\b(?:from|import)\s+["'])\/(?!\/|api\/preview-proxy\/)(@|src\/|node_modules\/|_next\/|assets\/|images\/)/g,
    `$1${normalizedBase}$2`
  );
  out = out.replace(
    /(\bexport\s+(?:\*|\{[^}]*\})\s+from\s+["'])\/(?!\/|api\/preview-proxy\/)(@|src\/|node_modules\/|_next\/|assets\/|images\/)/g,
    `$1${normalizedBase}$2`
  );
  out = out.replace(/"\/_next\//g, `"${normalizedBase}_next/`);
  return out;
}
function buildPreviewProxyShim(basePrefix) {
  const normalizedBase = basePrefix.endsWith("/") ? basePrefix : `${basePrefix}/`;
  const safeBase = JSON.stringify(normalizedBase);
  return `<script>(function(){var B=${safeBase};var origFetch=window.fetch;if(origFetch){window.fetch=function(input,init){try{if(typeof input==='string'&&input.charAt(0)==='/'&&input.charAt(1)!=='/'&&input.indexOf('/api/preview-proxy/')!==0){input=B+input.slice(1);}else if(input&&typeof input==='object'&&typeof input.url==='string'){var u=new URL(input.url,window.location.origin);if(u.origin===window.location.origin&&u.pathname.charAt(0)==='/'&&u.pathname.indexOf('/api/preview-proxy/')!==0){input=new Request(B+u.pathname.slice(1)+u.search,input);}}}catch(e){}return origFetch.call(this,input,init);};}})();</script>`;
}
async function handleStaticPreviewRequest(req, res) {
  try {
    const repoId = String(req.params.repoId || "");
    const subPath = String(req.params[0] || "");
    const resolved = await resolveStaticPreviewFile(repoId, subPath);
    if (!resolved) {
      res.status(404).send("\u0641\u0627\u06CC\u0644 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      return;
    }
    const baseHref = `/api/repos/${encodeURIComponent(repoId)}/preview-static/`;
    res.setHeader("Content-Type", resolved.mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    if (resolved.isHtml) {
      const rawHtml = await fs10.promises.readFile(resolved.filePath, "utf-8");
      const rewritten = rewriteRootRelativeHtmlUrls(rawHtml, baseHref);
      const baseTag = `<base href="${baseHref}">`;
      res.send(injectPreviewHead(rewritten, `${baseTag}${PREVIEW_MONITOR_SCRIPT}`));
      return;
    }
    if (resolved.filePath.toLowerCase().endsWith(".css")) {
      const rawCss = await fs10.promises.readFile(resolved.filePath, "utf-8");
      res.send(rewriteRootRelativeCssUrls(rawCss, baseHref));
      return;
    }
    res.sendFile(resolved.filePath);
  } catch (err) {
    console.error("[previewProxyService] static preview failed:", err instanceof Error ? err.message : err);
    res.status(500).send("\u062E\u0637\u0627 \u062F\u0631 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634.");
  }
}
function handlePreviewProxyRequest(req, res) {
  const repoId = String(req.params.repoId || "");
  const target = getActivePreviewProxyTarget(repoId);
  if (!target) {
    res.status(503).send("\u0633\u0631\u0648\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u067E\u0631\u0648\u0698\u0647 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.");
    return;
  }
  const forwardPath = req.url || "/";
  const forwardBody = req.method !== "GET" && req.method !== "HEAD" && Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body : null;
  const safeReqHeaders = buildSafeProxyRequestHeaders(
    req.headers,
    target.port,
    forwardBody?.length
  );
  const proxyReq = http2.request(
    {
      hostname: "127.0.0.1",
      port: target.port,
      path: forwardPath,
      method: req.method,
      headers: safeReqHeaders,
      timeout: 25e3
    },
    (proxyRes) => {
      const contentType = String(proxyRes.headers["content-type"] || "").toLowerCase();
      const headers = buildSafeProxyResponseHeaders(proxyRes.headers);
      const basePrefix = `/api/preview-proxy/${encodeURIComponent(repoId)}/`;
      const isHtml = contentType.includes("text/html") && req.method === "GET";
      const isCss = contentType.includes("text/css") && req.method === "GET";
      const isJs = (contentType.includes("javascript") || contentType.includes("ecmascript")) && req.method === "GET";
      proxyRes.on("error", (err) => {
        console.warn(`[previewProxyService] upstream response error for ${repoId}:`, err.message);
        if (!res.headersSent) {
          res.status(502).send("\u062E\u0637\u0627 \u062F\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u067E\u0627\u0633\u062E \u0627\u0632 \u0633\u0631\u0648\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634.");
        } else if (!res.writableEnded) {
          res.end();
        }
      });
      if (isHtml || isCss || isJs) {
        const chunks = [];
        proxyRes.on("data", (c) => chunks.push(c));
        proxyRes.on("end", () => {
          if (res.writableEnded) return;
          const rawBody = Buffer.concat(chunks).toString("utf-8");
          res.writeHead(proxyRes.statusCode || 200, headers);
          if (isHtml) {
            const rewritten = rewriteDevServerHtmlUrls(rawBody, basePrefix);
            const injection = `${buildPreviewProxyShim(basePrefix)}${PREVIEW_MONITOR_SCRIPT}`;
            res.end(injectPreviewHead(rewritten, injection));
          } else if (isCss) {
            res.end(rewriteRootRelativeCssUrls(rawBody, basePrefix));
          } else {
            res.end(rewriteDevServerJsUrls(rawBody, basePrefix));
          }
        });
      } else {
        res.writeHead(proxyRes.statusCode || 200, headers);
        proxyRes.pipe(res);
      }
    }
  );
  proxyReq.on("error", (err) => {
    console.warn(`[previewProxyService] upstream error for ${repoId}:`, err.message);
    if (!res.headersSent) res.status(502).send("\u067E\u0627\u0633\u062E\u06CC \u0627\u0632 \u0633\u0631\u0648\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
  });
  proxyReq.on("timeout", () => {
    proxyReq.destroy();
    console.warn(`[previewProxyService] upstream timeout for ${repoId}`);
    if (!res.headersSent) res.status(504).send("\u0632\u0645\u0627\u0646 \u067E\u0627\u0633\u062E\u200C\u062F\u0647\u06CC \u0633\u0631\u0648\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u0647 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0633\u06CC\u062F.");
  });
  if (forwardBody) {
    proxyReq.write(forwardBody);
  }
  proxyReq.end();
}

// src/lib/server/routes/previewRoutes.ts
function registerPreviewRoutes(app) {
  app.get("/api/repos/:repoId/preview-static/*", handleStaticPreviewRequest);
  app.get("/api/repos/:repoId/preview-static", (req, res) => {
    res.redirect(
      302,
      `/api/repos/${encodeURIComponent(String(req.params.repoId || ""))}/preview-static/`
    );
  });
  app.use("/api/preview-proxy/:repoId", handlePreviewProxyRequest);
}

// src/app-api/repos/route.ts
async function GET5() {
  try {
    const repos = await listClonedRepos();
    return NextResponse.json({ repos });
  } catch (err) {
    return jsonError(500, err);
  }
}

// src/app-api/repos/clone/route.ts
async function POST31(req) {
  const body = await req.json().catch(() => ({}));
  const confirmOverwriteLocalChanges = body?.confirmOverwriteLocalChanges === true;
  try {
    const url = String(body?.url || "").trim();
    if (!url) {
      return NextResponse.json({ error: "\u0644\u0637\u0641\u0627\u064B \u0622\u062F\u0631\u0633 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." }, { status: 400 });
    }
    const parsed = parseAndValidateGitHubUrl(url);
    const workingTree = await getRepoWorkingTreeChanges(parsed.id).catch(() => ({
      modifiedFiles: [],
      isGitRepo: false
    }));
    if (workingTree.modifiedFiles.length > 0 && !confirmOverwriteLocalChanges) {
      return NextResponse.json(
        {
          error: "\u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u062F\u0627\u0631\u0627\u06CC \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u0648\u06CC\u0631\u0627\u06CC\u0634\u200C\u0634\u062F\u0647 \u0645\u062D\u0644\u06CC \u0627\u0633\u062A. \u0627\u06AF\u0631 \u0627\u0644\u0627\u0646 \u06A9\u0644\u0648\u0646 \u06CC\u0627 Pull \u0628\u0632\u0646\u06CC\u062F \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u0634\u0645\u0627 \u0628\u0627 \u0646\u0633\u062E\u0647 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0648 \u067E\u0627\u06A9 \u0634\u0648\u0646\u062F. \u0627\u0628\u062A\u062F\u0627 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC\u06CC \u06A9\u0647 \u062A\u063A\u06CC\u06CC\u0631 \u062F\u0627\u062F\u0647\u200C\u0627\u06CC\u062F \u0631\u0627 \u062F\u0627\u0646\u0644\u0648\u062F \u06A9\u0646\u06CC\u062F.",
          code: "LOCAL_CHANGES_PRESENT",
          repoId: parsed.id,
          modifiedFiles: workingTree.modifiedFiles
        },
        { status: 409 }
      );
    }
    const { summary, action, tokenIgnored } = await cloneOrPullRepo(
      url,
      readGitHubToken(req.headers),
      { forceReset: confirmOverwriteLocalChanges }
    );
    return NextResponse.json({
      repo: summary,
      action,
      discardedLocalChanges: Boolean(
        confirmOverwriteLocalChanges && workingTree.modifiedFiles.length > 0
      ),
      ...tokenIgnored ? { tokenIgnored: true } : {}
    });
  } catch (err) {
    if (err instanceof LocalChangesProtectedError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          repoId: err.repoId,
          modifiedFiles: err.modifiedFiles
        },
        { status: 409 }
      );
    }
    return jsonError(400, err);
  }
}

// src/app-api/repos/scratch/route.ts
async function POST32(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const name = String(body?.name || "").trim();
    if (!name) {
      return NextResponse.json({ error: "\u0646\u0627\u0645 \u067E\u0631\u0648\u0698\u0647 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." }, { status: 400 });
    }
    const repo = await createLocalScratchWorkspace({ name, template: "blank" });
    return NextResponse.json({ repo }, { status: 201 });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/route.ts
async function DELETE(_req, context) {
  const params = await context.params;
  const repoId = String(params.repoId || "").trim();
  try {
    if (!repoId) {
      return NextResponse.json({ error: "\u0634\u0646\u0627\u0633\u0647 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." }, { status: 400 });
    }
    const { deleted } = await deleteClonedRepo(repoId);
    return NextResponse.json({ ok: true, deleted });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/backend-scan/route.ts
async function GET6(_req, context) {
  const params = await context.params;
  try {
    const repoId = String(params.repoId);
    const scan = await scanRepoBackendConnections(repoId);
    return NextResponse.json({ scan });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/check-updates/route.ts
async function GET7(req, context) {
  const params = await context.params;
  const repoId = String(params.repoId);
  try {
    const githubToken = readGitHubToken(req.headers);
    const forceRefresh = req.nextUrl.searchParams.get("force") === "1";
    const [status, workingTree] = await Promise.all([
      checkRepoRemoteUpdates(repoId, githubToken, { forceRefresh }),
      getRepoWorkingTreeChanges(repoId, { skipHeadHash: true }).catch(() => ({
        modifiedFiles: [],
        isGitRepo: false
      }))
    ]);
    return NextResponse.json({
      ...status,
      localModifiedCount: workingTree.modifiedFiles.length,
      localModifiedFiles: workingTree.modifiedFiles
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/commit-archive/route.ts
async function GET8(req, context) {
  const params = await context.params;
  try {
    const hash = String(req.nextUrl.searchParams.get("hash") || "").trim();
    if (!hash) {
      return NextResponse.json({ error: "\u0634\u0646\u0627\u0633\u0647 \u06A9\u0627\u0645\u06CC\u062A \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
    }
    const { buffer, filename } = await createCommitZipArchive(String(params.repoId), hash, {
      githubToken: readGitHubToken(req.headers)
    });
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      }
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/commit-file/route.ts
import path10 from "node:path";
async function GET9(req, context) {
  const params = await context.params;
  try {
    const hash = String(req.nextUrl.searchParams.get("hash") || "").trim();
    const relPath = String(req.nextUrl.searchParams.get("path") || "").trim();
    const download = req.nextUrl.searchParams.get("download") === "1";
    if (!hash || !relPath) {
      return NextResponse.json({ error: "\u0634\u0646\u0627\u0633\u0647 \u06A9\u0627\u0645\u06CC\u062A \u0648 \u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." }, { status: 400 });
    }
    const file = await getCommitFileContent(String(params.repoId), hash, relPath);
    if (download) {
      const baseName = path10.basename(file.path).replace(/[^a-zA-Z0-9._-]/g, "_") || "file.txt";
      const downloadName = `${file.hash.slice(0, 7)}_${baseName}`;
      return new NextResponse(new Uint8Array(file.content), {
        status: 200,
        headers: {
          "Content-Type": file.isBinary ? "application/octet-stream" : "text/plain; charset=utf-8",
          "Content-Disposition": `attachment; filename="${downloadName}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store"
        }
      });
    }
    return NextResponse.json({
      file: {
        path: file.path,
        hash: file.hash,
        content: file.isBinary ? "" : file.content.toString("utf-8"),
        isBinary: file.isBinary,
        size: file.size
      }
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/commits/route.ts
async function GET10(req, context) {
  const params = await context.params;
  try {
    const rawLimit = Number(req.nextUrl.searchParams.get("limit") || "3");
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.floor(rawLimit)), 10) : 3;
    const commits = await getRepoRecentCommitsWithFiles(String(params.repoId), limit);
    return NextResponse.json({ commits });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/diff/route.ts
async function GET11(req, context) {
  const params = await context.params;
  try {
    const repoId = String(params.repoId);
    const relPath = String(req.nextUrl.searchParams.get("path") || "").trim();
    if (!relPath) {
      const status = await getRepoWorkingTreeChanges(repoId);
      return NextResponse.json(status);
    }
    const diff = await getRepoFileDiff(repoId, relPath);
    return NextResponse.json({ diff });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/download/route.ts
async function GET12(req, context) {
  const params = await context.params;
  try {
    const flat = req.nextUrl.searchParams.get("flat") === "1";
    const { buffer, filename } = await createWorkingTreeZipArchive(String(params.repoId), {
      flat
    });
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      }
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/file/route.ts
import fs11 from "node:fs/promises";
import path11 from "node:path";
async function GET13(req, context) {
  const params = await context.params;
  const repoId = String(params.repoId);
  try {
    const relPath = String(req.nextUrl.searchParams.get("path") || "").trim();
    const allowBinary = req.nextUrl.searchParams.get("allowBinary") === "1";
    if (!relPath) {
      return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
    }
    if (allowBinary && isSensitiveRepoFile(relPath)) {
      return NextResponse.json({ error: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u062D\u0633\u0627\u0633 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A." }, { status: 403 });
    }
    if (allowBinary) {
      const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
      const realRepo = await fs11.realpath(repoDir);
      const realFile = await fs11.realpath(filePath);
      if (!realFile.startsWith(realRepo + path11.sep)) {
        return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u062E\u0627\u0631\u062C \u0627\u0632 \u0645\u062D\u062F\u0648\u062F\u0647 \u0645\u062E\u0632\u0646 \u0627\u0633\u062A." }, { status: 403 });
      }
      const realRel = path11.relative(realRepo, realFile).replace(/\\/g, "/");
      if (isSensitiveRepoFile(realRel)) {
        return NextResponse.json({ error: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u062D\u0633\u0627\u0633 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A." }, { status: 403 });
      }
      const st = await fs11.stat(realFile);
      if (!st.isFile()) {
        return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u06CC\u06A9 \u0641\u0627\u06CC\u0644 \u0646\u06CC\u0633\u062A." }, { status: 400 });
      }
      const info = classifyFile(normalizedRel);
      const rawUrl = `/api/repos/${encodeURIComponent(repoId)}/raw?path=${encodeURIComponent(normalizedRel)}`;
      const downloadUrl = `${rawUrl}&download=1`;
      if (info.kind === "image" || info.kind === "pdf" || info.kind === "audio" || info.kind === "video") {
        return NextResponse.json({
          file: {
            path: normalizedRel,
            content: "",
            truncated: false,
            size: st.size,
            kind: info.kind,
            mimeType: info.mimeType,
            ext: info.ext,
            rawUrl,
            downloadUrl
          }
        });
      }
      const maxBytes = 8e5;
      const readLen = Math.min(st.size, maxBytes);
      const handle = await fs11.open(realFile, "r");
      try {
        const buffer = Buffer.alloc(readLen);
        await handle.read(buffer, 0, readLen, 0);
        const hasNullByte = buffer.subarray(0, 8192).includes(0);
        if (info.kind === "binary" || hasNullByte) {
          return NextResponse.json({
            file: {
              path: normalizedRel,
              content: "",
              truncated: st.size > 2048,
              size: st.size,
              kind: "binary",
              mimeType: info.mimeType,
              ext: info.ext,
              rawUrl,
              downloadUrl,
              hexPreview: buildHexPreview(buffer, 2048)
            }
          });
        }
        return NextResponse.json({
          file: {
            path: normalizedRel,
            content: buffer.toString("utf-8"),
            truncated: st.size > maxBytes,
            size: st.size,
            kind: info.kind === "svg" ? "svg" : "text",
            mimeType: info.mimeType,
            ext: info.ext,
            rawUrl,
            downloadUrl
          }
        });
      } finally {
        await handle.close();
      }
    }
    const file = await readRepoFile(repoId, relPath, 25e4);
    return NextResponse.json({ file });
  } catch (err) {
    if (err instanceof RepoNotFoundOnDiskError) {
      return NextResponse.json(
        { error: err.message, code: err.code, needsReclone: true },
        { status: 404 }
      );
    }
    return jsonError(400, err);
  }
}
async function PUT2(req, context) {
  const params = await context.params;
  const body = await req.json().catch(() => ({}));
  try {
    const relPath = String(body?.path || "").trim();
    if (!relPath) {
      return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
    }
    if (typeof body?.content !== "string") {
      return NextResponse.json({ error: "\u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 \u0628\u0627\u06CC\u062F \u0645\u062A\u0646 \u0628\u0627\u0634\u062F." }, { status: 400 });
    }
    const saved = await saveRepoFile(String(params.repoId), relPath, body.content);
    return NextResponse.json({ saved });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/preview/route.ts
async function GET14(_req, context) {
  const params = await context.params;
  try {
    const preview = await getPreviewSnapshot(String(params.repoId));
    return NextResponse.json({ preview });
  } catch (err) {
    return jsonError(400, err);
  }
}
async function POST33(req, context) {
  const params = await context.params;
  const repoId = String(params.repoId);
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "start");
  try {
    if (action === "stop") {
      stopPreviewProcess(repoId);
      const preview2 = await getPreviewSnapshot(repoId);
      return NextResponse.json({ preview: preview2 });
    }
    if (action === "check") {
      const snap = await getPreviewSnapshot(repoId);
      const checks = await runRepoHealthChecks(repoId, resolveLiveHealthCheckPort(snap));
      return NextResponse.json({ preview: { ...snap, checks } });
    }
    const mode = body?.mode === "static" || body?.mode === "dev_server" ? body.mode : void 0;
    const preview = await startRepoPreview(repoId, mode);
    return NextResponse.json({ preview });
  } catch (err) {
    return jsonError(400, err);
  }
}
async function DELETE2(_req, context) {
  const params = await context.params;
  try {
    stopPreviewProcess(String(params.repoId));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/pull/route.ts
async function POST34(req, context) {
  const params = await context.params;
  const repoId = String(params.repoId);
  const body = await req.json().catch(() => ({}));
  const confirmOverwriteLocalChanges = body?.confirmOverwriteLocalChanges === true;
  try {
    const workingTree = await getRepoWorkingTreeChanges(repoId).catch(() => ({
      modifiedFiles: [],
      isGitRepo: false
    }));
    if (workingTree.modifiedFiles.length > 0 && !confirmOverwriteLocalChanges) {
      return NextResponse.json(
        {
          error: "\u0627\u06CC\u0646 \u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u062F\u0627\u0631\u0627\u06CC \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u0648\u06CC\u0631\u0627\u06CC\u0634\u200C\u0634\u062F\u0647 \u0645\u062D\u0644\u06CC \u0627\u0633\u062A. \u0627\u06AF\u0631 \u0627\u0644\u0627\u0646 Pull \u0628\u0632\u0646\u06CC\u062F \u0647\u0645\u0647 \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u0627\u06CC\u0646\u200C\u062C\u0627 \u067E\u0627\u06A9 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F. \u0627\u0628\u062A\u062F\u0627 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u062C\u062F\u06CC\u062F \u0631\u0627 \u062F\u0627\u0646\u0644\u0648\u062F \u0648 \u062F\u0631 \u06AF\u06CC\u062A\u200C\u0647\u0627\u0628\u062A\u0627\u0646 Push \u06A9\u0646\u06CC\u062F\u060C \u0633\u067E\u0633 Pull \u0628\u0632\u0646\u06CC\u062F.",
          code: "LOCAL_CHANGES_PRESENT",
          modifiedFiles: workingTree.modifiedFiles
        },
        { status: 409 }
      );
    }
    const { summary, tokenIgnored } = await pullExistingRepoDetailed(
      repoId,
      readGitHubToken(req.headers),
      { forceReset: confirmOverwriteLocalChanges }
    );
    return NextResponse.json({
      repo: summary,
      discardedLocalChanges: Boolean(
        confirmOverwriteLocalChanges && workingTree.modifiedFiles.length > 0
      ),
      ...tokenIgnored ? { tokenIgnored: true } : {}
    });
  } catch (err) {
    if (err instanceof LocalChangesProtectedError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          repoId: err.repoId,
          modifiedFiles: err.modifiedFiles
        },
        { status: 409 }
      );
    }
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/raw/route.ts
import fs12 from "node:fs/promises";
import path12 from "node:path";
var MAX_RAW_BYTES = 25 * 1024 * 1024;
async function GET15(req, context) {
  const params = await context.params;
  try {
    const relPath = String(req.nextUrl.searchParams.get("path") || "").trim();
    const forceDownload = req.nextUrl.searchParams.get("download") === "1";
    if (!relPath) {
      return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
    }
    if (isSensitiveRepoFile(relPath)) {
      return NextResponse.json({ error: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A." }, { status: 403 });
    }
    const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(String(params.repoId), relPath);
    const realRepo = await fs12.realpath(repoDir);
    const realFile = await fs12.realpath(filePath);
    if (!realFile.startsWith(realRepo + path12.sep)) {
      return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u062E\u0627\u0631\u062C \u0627\u0632 \u0645\u062D\u062F\u0648\u062F\u0647 \u0645\u062E\u0632\u0646 \u0627\u0633\u062A." }, { status: 403 });
    }
    const st = await fs12.stat(realFile);
    if (!st.isFile()) {
      return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0641\u0627\u06CC\u0644 \u0646\u06CC\u0633\u062A." }, { status: 404 });
    }
    if (st.size > MAX_RAW_BYTES) {
      return NextResponse.json({ error: "\u062D\u062C\u0645 \u0641\u0627\u06CC\u0644 \u0628\u06CC\u0634 \u0627\u0632 \u0633\u0642\u0641 \u0646\u0645\u0627\u06CC\u0634 (\u06F2\u06F5 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A) \u0627\u0633\u062A." }, { status: 413 });
    }
    const data = await fs12.readFile(realFile);
    const info = classifyFile(normalizedRel);
    const filename = path12.basename(normalizedRel).replace(/["\r\n]/g, "_");
    const headers = new Headers();
    headers.set("Content-Type", info.mimeType);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Cache-Control", "no-store");
    const canInline = !forceDownload && (info.kind === "image" || info.kind === "svg" || info.kind === "audio" || info.kind === "video" || info.kind === "pdf");
    if (canInline) {
      headers.set("Content-Disposition", `inline; filename="${filename}"`);
      if (info.kind === "svg" || info.kind === "pdf") {
        headers.set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:");
      }
    } else {
      headers.set("Content-Disposition", `attachment; filename="${filename}"`);
    }
    return new NextResponse(new Uint8Array(data), { status: 200, headers });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/restore-snapshot/route.ts
async function POST35(req, context) {
  const params = await context.params;
  const body = await req.json().catch(() => ({}));
  try {
    const result = await restoreRepoTextSnapshot(String(params.repoId), {
      meta: body?.meta,
      files: body?.files,
      append: body?.append === true,
      onlyIfMissing: body?.onlyIfMissing !== false
    });
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/revert/route.ts
async function POST36(req, context) {
  const params = await context.params;
  const body = await req.json().catch(() => ({}));
  try {
    const relPath = String(body?.path || "").trim();
    if (!relPath) {
      return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
    }
    const result = await revertRepoFile(String(params.repoId), relPath);
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/snapshot/route.ts
async function GET16(_req, context) {
  const params = await context.params;
  try {
    const snapshot = await exportRepoTextSnapshot(String(params.repoId));
    return NextResponse.json(snapshot, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (err) {
    return jsonError(404, err);
  }
}

// src/app-api/repos/[repoId]/tree/route.ts
async function GET17(req, context) {
  const params = await context.params;
  try {
    const repoId = String(params.repoId);
    const repoUrl = req.nextUrl.searchParams.get("repoUrl")?.trim() || void 0;
    const githubToken = req.headers.get("x-github-token")?.trim() || void 0;
    if (repoUrl) {
      const recovered = await ensureRepoAvailableOrReclone(repoId, repoUrl, githubToken);
      if (!recovered.exists) {
        return NextResponse.json(
          { error: recovered.error || "\u0631\u06CC\u067E\u0627\u0632\u06CC\u062A\u0648\u0631\u06CC \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9 \u0645\u0648\u0642\u062A \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.", code: "REPO_MISSING_ON_DISK", needsReclone: true },
          { status: 404 }
        );
      }
    }
    const [tree, latest] = await Promise.all([
      getRepoTree(repoId, 5e3),
      getLatestCommitChanges(repoId).catch(
        (err) => {
          console.warn(`[tree route] getLatestCommitChanges skipped for ${repoId}:`, err instanceof Error ? err.message : err);
          return {
            commitHash: void 0,
            files: []
          };
        }
      )
    ]);
    const statusMap = new Map(
      latest.files.map((f) => [f.path, f.status])
    );
    const annotatedTree = tree.map((entry) => {
      if (entry.type !== "file") return entry;
      const changeStatus = statusMap.get(entry.path);
      return changeStatus ? { ...entry, changeStatus } : entry;
    });
    return NextResponse.json({
      tree: annotatedTree,
      latestCommitChanges: latest.files,
      latestCommitHash: latest.commitHash
    });
  } catch (err) {
    if (err instanceof RepoNotFoundOnDiskError) {
      return NextResponse.json(
        { error: err.message, code: err.code, needsReclone: true },
        { status: 404 }
      );
    }
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/fs/route.ts
async function POST37(req, context) {
  const params = await context.params;
  const repoId = String(params.repoId);
  const body = await req.json().catch(() => ({}));
  try {
    const action = String(body?.action || "").trim();
    if (action === "mkdir") {
      const relPath = String(body?.path || "").trim();
      if (!relPath) {
        return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
      }
      const created = await createRepoFolder(repoId, relPath);
      return NextResponse.json({ ok: true, entry: created }, { status: 201 });
    }
    if (action === "delete") {
      const relPath = String(body?.path || "").trim();
      if (!relPath) {
        return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u06CC\u0627 \u067E\u0648\u0634\u0647 \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
      }
      const deleted = await deleteRepoEntry(repoId, relPath);
      return NextResponse.json({ ok: true, deleted });
    }
    if (action === "rename" || action === "move") {
      const fromPath = String(body?.fromPath || "").trim();
      const toPath = String(body?.toPath || "").trim();
      if (!fromPath || !toPath) {
        return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u0645\u0628\u062F\u0623 \u0648 \u0645\u0642\u0635\u062F \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
      }
      const moved = await renameRepoEntry(repoId, fromPath, toPath);
      return NextResponse.json({ ok: true, moved });
    }
    if (action === "copy") {
      const fromPath = String(body?.fromPath || "").trim();
      const toPath = String(body?.toPath || "").trim();
      if (!fromPath || !toPath) {
        return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u0645\u0628\u062F\u0623 \u0648 \u0645\u0642\u0635\u062F \u06A9\u067E\u06CC \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
      }
      const copied = await copyRepoEntry(repoId, fromPath, toPath, {
        autoRename: body?.autoRename !== false
      });
      return NextResponse.json({ ok: true, copied });
    }
    if (action === "upload") {
      const relPath = String(body?.path || "").trim();
      const base64 = String(body?.base64 || "").trim();
      if (!relPath || !base64) {
        return NextResponse.json({ error: "\u0645\u0633\u06CC\u0631 \u06CC\u0627 \u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 \u0622\u067E\u0644\u0648\u062F\u06CC \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." }, { status: 400 });
      }
      const cleaned = base64.replace(/^data:[^;]+;base64,/i, "");
      const buf = Buffer.from(cleaned, "base64");
      const saved = await saveRepoBinaryFile(repoId, relPath, buf);
      return NextResponse.json({ ok: true, saved }, { status: 201 });
    }
    return NextResponse.json({ error: "\u0639\u0645\u0644\u06CC\u0627\u062A \u0641\u0627\u06CC\u0644 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." }, { status: 400 });
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/app-api/repos/[repoId]/search/route.ts
async function GET18(req, context) {
  const params = await context.params;
  const repoId = String(params.repoId);
  try {
    const q = String(req.nextUrl.searchParams.get("q") || "").trim();
    const caseSensitive = req.nextUrl.searchParams.get("cs") === "1";
    if (q.length < 2) {
      return NextResponse.json({ matches: [], truncated: false, scannedFiles: 0 });
    }
    const result = await searchRepoFiles(repoId, q, { caseSensitive });
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(400, err);
  }
}

// src/lib/server/routes/repoRoutes.ts
function registerRepoRoutes(app) {
  app.get("/api/repos", adaptRoute(() => GET5()));
  app.post("/api/repos/clone", adaptRoute((req) => POST31(req)));
  app.post("/api/repos/scratch", adaptRoute((req) => POST32(req)));
  app.delete("/api/repos/:repoId", adaptRoute((req, ctx) => DELETE(req, ctx)));
  app.get("/api/repos/:repoId/backend-scan", adaptRoute((req, ctx) => GET6(req, ctx)));
  app.get("/api/repos/:repoId/check-updates", adaptRoute((req, ctx) => GET7(req, ctx)));
  app.get("/api/repos/:repoId/commits", adaptRoute((req, ctx) => GET10(req, ctx)));
  app.get("/api/repos/:repoId/commit-file", adaptRoute((req, ctx) => GET9(req, ctx)));
  app.get("/api/repos/:repoId/commit-archive", adaptRoute((req, ctx) => GET8(req, ctx)));
  app.get("/api/repos/:repoId/diff", adaptRoute((req, ctx) => GET11(req, ctx)));
  app.get("/api/repos/:repoId/download", adaptRoute((req, ctx) => GET12(req, ctx)));
  app.get("/api/repos/:repoId/file", adaptRoute((req, ctx) => GET13(req, ctx)));
  app.put("/api/repos/:repoId/file", adaptRoute((req, ctx) => PUT2(req, ctx)));
  app.post("/api/repos/:repoId/fs", adaptRoute((req, ctx) => POST37(req, ctx)));
  app.get("/api/repos/:repoId/search", adaptRoute((req, ctx) => GET18(req, ctx)));
  app.get("/api/repos/:repoId/raw", adaptRoute((req, ctx) => GET15(req, ctx)));
  app.get("/api/repos/:repoId/preview", adaptRoute((req, ctx) => GET14(req, ctx)));
  app.post("/api/repos/:repoId/preview", adaptRoute((req, ctx) => POST33(req, ctx)));
  app.delete("/api/repos/:repoId/preview", adaptRoute((req, ctx) => DELETE2(req, ctx)));
  app.post("/api/repos/:repoId/pull", adaptRoute((req, ctx) => POST34(req, ctx)));
  app.post("/api/repos/:repoId/restore-snapshot", adaptRoute((req, ctx) => POST35(req, ctx)));
  app.post("/api/repos/:repoId/revert", adaptRoute((req, ctx) => POST36(req, ctx)));
  app.get("/api/repos/:repoId/snapshot", adaptRoute((req, ctx) => GET16(req, ctx)));
  app.get("/api/repos/:repoId/tree", adaptRoute((req, ctx) => GET17(req, ctx)));
}

// src/lib/server/routes/index.ts
function registerAllRoutes(app) {
  registerHealthRoutes(app);
  registerAuthRoutes(app);
  registerRepoRoutes(app);
  registerPreviewRoutes(app);
  registerAiRoutes(app);
}

// src/lib/server/services/frontendServing.ts
import express from "express";
import fs13 from "node:fs";
import path13 from "node:path";
import { createServer as createViteServer } from "vite";
async function registerFrontendServing(app) {
  const distDir = path13.resolve(process.cwd(), "dist");
  const entryArg = process.argv[1] || "";
  const isProd = process.env.NODE_ENV === "production" || process.env.NODE_ENV !== "development" && !entryArg.endsWith(".ts") && fs13.existsSync(path13.join(distDir, "index.html"));
  if (isProd && fs13.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path13.join(distDir, "index.html"));
    });
    return;
  }
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: "spa"
  });
  app.use(vite.middlewares);
}

// src/lib/server/services/middleware.ts
import express2 from "express";
function registerCoreMiddlewares(app) {
  app.set("trust proxy", true);
  const rawBodyParser = express2.raw({ type: () => true, limit: "50mb" });
  app.use("/api", (req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD") {
      next();
      return;
    }
    if (req.body !== void 0 && req.body !== null && (Buffer.isBuffer(req.body) || typeof req.body === "string" || typeof req.body === "object")) {
      next();
      return;
    }
    rawBodyParser(req, res, next);
  });
  app.use("/sw.js", (_req, res, next) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Service-Worker-Allowed", "/");
    next();
  });
  app.use("/manifest.webmanifest", (_req, res, next) => {
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
    next();
  });
}
function registerApiNotFoundHandler(app) {
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "\u0645\u0633\u06CC\u0631 API \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u06CC \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
  });
}
function registerErrorHandler(app) {
  app.use(
    (err, req, res, _next) => {
      const message = err instanceof Error ? err.message : "\u062E\u0637\u0627\u06CC \u063A\u06CC\u0631\u0645\u0646\u062A\u0638\u0631\u0647 \u062F\u0631 \u0633\u0631\u0648\u0631 \u0631\u062E \u062F\u0627\u062F.";
      const status = typeof err?.status === "number" ? err.status : 500;
      console.error(`[server] error on ${req.method} ${req.originalUrl}:`, message);
      if (res.headersSent) return;
      res.status(status).json({ error: message });
    }
  );
}

// server.ts
async function startServer() {
  const app = express3();
  registerCoreMiddlewares(app);
  registerAllRoutes(app);
  registerApiNotFoundHandler(app);
  await registerFrontendServing(app);
  registerErrorHandler(app);
  const port = Number(process.env.PORT) || 3e3;
  app.listen(port, "0.0.0.0", () => {
    console.log(`masirSaz server listening on http://0.0.0.0:${port}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start masirSaz server:", err);
  process.exit(1);
});
