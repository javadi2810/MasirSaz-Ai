# Security Summary

**Reviewed Files**: 22 core server, API, and frontend files + 5 unit test suites + dependency audit (`npm audit`)
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Data Exposure in Export | `src/lib/server/projectZip.ts` | 5 | The project source ZIP export excluded `data` and `.git` but did not exclude `.masirsaz-data` (user accounts, session hashes, and private workspaces) or private key files. | High | Fixed | Added `.masirsaz-data`, `.masirsaz-data-test`, `.npmrc`, `.pypirc`, `*.pem`, `*.key`, `id_rsa*`, and `id_ed25519*` exclusions. |
| Symlink Escape & Sensitive Reads | `src/app-api/repos/[repoId]/file/route.ts` | 27 | `allowBinary=1` file reads checked path lexically but did not verify `fs.realpath()` confinement inside the repository root or re-check sensitivity after resolution. | High | Fixed | Added `fs.realpath()` confinement check and post-resolution `isSensitiveRepoFile()` verification. |
| Symlink Escape & Sensitive Reads | `src/lib/server/gitService.ts` | 899 | `readRepoFile()` did not check `isSensitiveRepoFile()` or `fs.realpath()` confinement, and `resolveSafeFileInRepo()` checked `.git` case-sensitively. | High | Fixed | Enforced `isSensitiveRepoFile()` and `fs.realpath()` confinement in `readRepoFile()` and case-insensitive `.git` blocking in `resolveSafeFileInRepo()`. |
| Commit History Sensitive Reads & Path Check | `src/lib/server/repoEditorService.ts` | 187 | `saveRepoFile()` checked `parentDir.startsWith(repoDir)` without a trailing separator; `getCommitFileContent()` did not block sensitive files; ZIP skip list omitted private keys. | Medium | Fixed | Added trailing `path.sep` check, blocked sensitive files in `getCommitFileContent()`, and extended `shouldSkipZipFile()`. |
| Sensitive File Matching | `src/lib/server/fileTypes.ts` | 159 | `isSensitiveRepoFile()` matched `.git` and `.masirsaz-meta.json` case-sensitively and omitted key/token files (`.pem`, `.key`, `.npmrc`, `.pypirc`, SSH keys). | Medium | Fixed | Normalized checks to lowercase and added key/credential file patterns. |
| Orphaned Process & Malformed URI | `src/lib/server/repoPreviewService.ts` | 709 | Timed-out preview dev servers stayed running after marking status as error; malformed percent-encoded URLs threw uncaught `URIError`; resolved static paths weren't re-checked for sensitivity. | High | Fixed | Called `stopChild(child)` on startup timeout, caught `URIError` in `decodeURIComponent`, and re-checked `isSensitiveRepoFile()` after `fs.realpath()`. |
| Outbound URL Bypass (Custom AI Base URL) | `src/lib/server/aiService.ts` | 107 | Hostname checks missed IPv6 private/link-local ranges, CGNAT (`100.64.0.0/10`), DNS resolution checks, and allowed HTTP redirects on custom endpoint requests. | High | Fixed | Expanded IPv4/IPv6 checks, ran async DNS public-URL validation via `validateSafePublicUrl()`, and set `redirect: 'manual'`. |
| Unbounded Archive Decompression | `src/lib/server/githubArchive.ts` | 139 | `zlib.gunzipSync()` ran without `maxOutputLength`, and tar extraction did not block case-insensitive `.git` segments. | Medium | Fixed | Added `{ maxOutputLength: MAX_TOTAL_BYTES * 2 }` and case-insensitive `.git` filtering. |
| Rate Limiter Memory Growth | `src/lib/server/authStore.ts` | 37 | The in-memory `authAttempts` map never evicted expired keys unless revisited. | Medium | Fixed | Added expired-entry pruning and a 5,000-key ceiling in `checkAuthRateLimit()`. |
| API Fallback & Proxy Headers | `server.ts` | 158 | Unknown `/api/*` paths returned SPA `index.html` with HTTP 200; head script injection only matched exact `<head>`; proxied bodies forwarded original `transfer-encoding`/`content-length`. | Medium | Fixed | Added `/api` JSON 404 handler, case-insensitive `/<head(?:\s[^>]*)?>/i` injection, and normalized proxy request headers. |
| Unverified Frame Message & Sandbox | `src/components/editor/ProjectPreviewModal.tsx`, `src/components/BrowserTestSection.tsx`, `src/components/RepoView.tsx` | 96 | Console `postMessage` listener did not verify `e.source`; self-origin browser preview kept `allow-same-origin`; repo anchor did not verify `http/https` scheme. | Medium | Fixed | Verified `e.source === iframeRef.current.contentWindow`, removed `allow-same-origin` on exact same-origin URLs, and validated `http(s)` scheme on repo links. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Passwords & Sessions | `src/lib/server/authStore.ts` | Passwords hashed with random-salted `scrypt` and compared with `crypto.timingSafeEqual`; session tokens stored as SHA-256 hashes and kept only in JS memory (`src/lib/authApi.ts`). |
| Live URL Probe | `src/lib/server/browserProbe.ts` | Restricts schemes to `http/https`, resolves DNS, blocks loopback/private/CGNAT/metadata IPs, and re-validates every manual redirect hop. |
| Dependency Security | `package-lock.json` | `npm audit --omit=dev` reported `0 vulnerabilities`. |
| Safe Rendering | `src/components/SafeMessageText.tsx`, `src/components/editor/UniversalFileViewer.tsx` | Uses React nodes (no raw HTML injection) and validates markdown link URLs to `http(s)` or `#`. |
| Git Execution | `src/lib/server/gitService.ts`, `src/lib/server/repoEditorService.ts` | Uses `execFile` with `shell: false` and explicit argument arrays (`--` separator before repo paths/URLs). |

---

## PoC Verification

### Project ZIP Data Directory Exclusion
#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive Data Exposure in Export |
| Impact | High |
| Affected File | `src/lib/server/projectZip.ts:5` |
| Test Scenario | `GET /downloads/masirsaz-nextjs.zip` when `.masirsaz-data/users.json` and `.masirsaz-data/workspaces/*.json` exist on disk |

#### How It Was Fixed
Added `.masirsaz-data` and `.masirsaz-data-test` to `EXCLUDED_DIRS`, and extended `shouldSkipFile()` to exclude credential and private key files.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request reaches `createProjectZipBuffer()` via `GET /downloads/masirsaz-nextjs.zip` | Directory walk starts at `process.cwd()` |
| 2 | `walk()` encounters `.masirsaz-data` at `src/lib/server/projectZip.ts:144` | `EXCLUDED_DIRS.has(item.name)` evaluates to `true` and skips recursion |
| 3 | Any `.pem`/`.key`/`.npmrc`/`.env` file hits `shouldSkipFile()` | Excluded before reading file bytes |

#### Conclusion
**Fix Verified** - Runtime user accounts, sessions, workspaces, and private keys are never included in exported ZIP archives.

### Symlink Escape & Sensitive File Read Protection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Symlink Escape & Sensitive File Read |
| Impact | High |
| Affected File | `src/app-api/repos/[repoId]/file/route.ts:27`, `src/lib/server/gitService.ts:899` |
| Test Scenario | `GET /api/repos/<id>/file?path=evil_link&allowBinary=1` where `evil_link` is a symlink pointing to `../../../etc/passwd` or `.env` |

#### How It Was Fixed
Added `fs.realpath()` confinement checks against the resolved repository directory and re-ran `isSensitiveRepoFile()` on the resolved relative path in both text and binary read paths.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request enters `file/route.ts` or `readRepoFile()` | Lexical validation passes `resolveSafeFileInRepo()` |
| 2 | `fs.realpath()` resolves `repoDir` and the target symlink | Target resolves outside `realRepo + path.sep` (or to a sensitive filename) |
| 3 | Guard check triggers | Request rejected with HTTP 403 / error before opening file |

#### Conclusion
**Fix Verified** - Symlinks inside cloned repositories can no longer escape the repo directory or expose sensitive files.

### Custom AI Endpoint SSRF Prevention
#### Summary
| Field | Value |
|---|---|
| Issue Type | Outbound Request Bypass |
| Impact | High |
| Affected File | `src/lib/server/aiService.ts:852` |
| Test Scenario | Custom provider request with `baseUrl: "https://127.0.0.1.nip.io/v1"` or an endpoint redirecting to `http://169.254.169.254/` |

#### How It Was Fixed
Added async DNS validation using `validateSafePublicUrl()`, expanded private IPv4/IPv6/CGNAT checks, and configured `redirect: 'manual'` on custom OpenAI-compatible `fetch()` calls.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Custom `baseUrl` passes syntax check and reaches `validateSafePublicUrl(base)` | DNS resolves hostname to all IP addresses |
| 2 | `isPrivateOrBlockedIp()` detects `127.0.0.1` | Throws error before any outbound HTTP request is sent |
| 3 | Even for a public domain returning a `302` redirect | `redirect: 'manual'` prevents following the redirect |

#### Conclusion
**Fix Verified** - Custom AI endpoints cannot reach loopback, private, CGNAT, or cloud metadata addresses via DNS aliases or redirects.

### Preview Timeout Process Leak & Malformed URI Handling
#### Summary
| Field | Value |
|---|---|
| Issue Type | Resource Leak & Uncaught URI Error |
| Impact | High |
| Affected File | `src/lib/server/repoPreviewService.ts:709` |
| Test Scenario | Preview dev server hangs past 45s startup timeout; or `GET /api/repos/<id>/preview-static/%E0%A4%A` |

#### How It Was Fixed
Added `stopChild(child)` cleanup when `waitForHttpReady()` returns `false`, and wrapped `decodeURIComponent()` in a `try/catch` returning `null`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `waitForHttpReady(port, 45_000)` returns `false` | Timeout branch executes |
| 2 | `stopChild(child)` sends SIGTERM (and SIGKILL fallback) to process group | Orphaned process terminated cleanly |
| 3 | Malformed `%E0%A4%A` reaches `resolveStaticPreviewFile()` | Caught and returned as `null` (HTTP 404) instead of crashing |

#### Conclusion
**Fix Verified** - Timed-out preview processes are always cleaned up and malformed URLs return safe 404 responses.
