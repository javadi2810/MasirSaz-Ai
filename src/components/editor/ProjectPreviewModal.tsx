'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Monitor,
  Play,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  Tablet,
  Terminal,
  Wrench,
  Hammer,
  X,
  XCircle,
} from 'lucide-react';
import {
  controlRepoPreviewApi,
  fetchRepoPreviewApi,
  type PreviewSnapshot,
} from '@/lib/api';

interface ConsoleEntry {
  level: 'error' | 'warn';
  message: string;
  at: string;
}

interface ProjectPreviewModalProps {
  open: boolean;
  repoId: string;
  projectName: string;
  onClose: () => void;
  onSendErrorsToAI?: (errorReport: string) => void;
}

type ViewportMode = 'desktop' | 'tablet' | 'mobile';
type DiagTab = 'checks' | 'console' | 'logs';

export function ProjectPreviewModal({
  open,
  repoId,
  projectName,
  onClose,
  onSendErrorsToAI,
}: ProjectPreviewModalProps) {
  const [snapshot, setSnapshot] = useState<PreviewSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [viewport, setViewport] = useState<ViewportMode>('desktop');
  const [diagTab, setDiagTab] = useState<DiagTab>('checks');
  const [consoleLogs, setConsoleLogs] = useState<ConsoleEntry[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const loadSnapshot = useCallback(async () => {
    if (!repoId) return;
    try {
      const res = await fetchRepoPreviewApi(repoId);
      setSnapshot(res.preview);
      setErrorMsg('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در بررسی وضعیت پیش‌نمایش.');
    }
  }, [repoId]);

  useEffect(() => {
    if (!open || !repoId) return;
    setLoading(true);
    setConsoleLogs([]);
    void loadSnapshot().finally(() => setLoading(false));
  }, [open, repoId, loadSnapshot]);

  // Poll live status while installing/starting
  useEffect(() => {
    if (!open || !snapshot) return;
    if (
      snapshot.status !== 'installing' &&
      snapshot.status !== 'building' &&
      snapshot.status !== 'starting'
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void loadSnapshot();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [open, snapshot?.status, loadSnapshot]);

  // Capture live console/runtime errors from sandboxed preview iframe
  useEffect(() => {
    if (!open) return;
    const onMessage = (e: MessageEvent) => {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      const data = e.data;
      if (!data || data.type !== 'masirsaz-preview-log') return;
      const level: 'error' | 'warn' = data.level === 'warn' ? 'warn' : 'error';
      const message = String(data.message || '').slice(0, 500);
      if (!message) return;
      setConsoleLogs((prev) => {
        if (prev.length > 80) return [...prev.slice(-79), { level, message, at: new Date().toLocaleTimeString('fa-IR') }];
        return [...prev, { level, message, at: new Date().toLocaleTimeString('fa-IR') }];
      });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [open]);

  if (!open) return null;

  const handleAction = async (
    action: 'start' | 'stop' | 'check' | 'repair' | 'build',
    mode?: 'static' | 'dev_server'
  ) => {
    setActionBusy(true);
    setErrorMsg('');
    if (action === 'start') {
      setConsoleLogs([]);
      if (mode === 'dev_server') setDiagTab('logs');
    }
    if (action === 'build') {
      setDiagTab('logs');
    }
    try {
      const res = await controlRepoPreviewApi(repoId, action, mode);
      setSnapshot(res.preview);
      if (action === 'start') {
        setIframeKey((k) => k + 1);
      }
      if (action === 'check' || action === 'repair') {
        setDiagTab('checks');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در اجرای عملیات.');
    } finally {
      setActionBusy(false);
    }
  };

  const failCount =
    (snapshot?.checks || []).filter((c) => c.status === 'fail').length +
    consoleLogs.filter((c) => c.level === 'error').length +
    (snapshot?.error ? 1 : 0);

  const handleSendToAI = () => {
    if (!onSendErrorsToAI) return;
    const sections: string[] = [
      `هنگام اجرای و تست پروژه «${projectName}» این موارد یا خطاها مشاهده شد. لطفاً ریشه‌یابی و فایل‌های مربوطه را اصلاح کن:`,
    ];
    if (snapshot?.error) {
      sections.push(`خطای اجرا: ${snapshot.error}`);
    }
    const badChecks = (snapshot?.checks || []).filter((c) => c.status !== 'pass');
    if (badChecks.length > 0) {
      sections.push(
        `نتیجه تست‌های سلامت:\n${badChecks.map((c) => `- [${c.status}] ${c.label}: ${c.detail}`).join('\n')}`
      );
    }
    if (consoleLogs.length > 0) {
      sections.push(
        `خطاهای کنسول مرورگر:\n${consoleLogs
          .slice(0, 15)
          .map((l) => `- [${l.level}] ${l.message}`)
          .join('\n')}`
      );
    }
    const tailLogs = (snapshot?.logs || []).slice(-25);
    if (tailLogs.length > 0 && snapshot?.status === 'error') {
      sections.push(`انتهای لاگ سرور:\n${tailLogs.join('\n')}`);
    }
    onSendErrorsToAI(sections.join('\n\n'));
    onClose();
  };

  const isRunning = snapshot?.status === 'running' && Boolean(snapshot?.previewUrl);
  const isTransitioning =
    snapshot?.status === 'installing' ||
    snapshot?.status === 'building' ||
    snapshot?.status === 'starting';

  const statusText: Record<string, string> = {
    idle: 'آماده اجرا',
    installing: 'در حال نصب وابستگی‌ها...',
    building: 'در حال بیلد...',
    starting: 'در حال راه‌اندازی سرور...',
    running: 'در حال اجرا',
    error: 'خطا در اجرا',
    stopped: 'متوقف شده',
  };

  const iframeWidthClass =
    viewport === 'mobile'
      ? 'w-[390px] max-w-full'
      : viewport === 'tablet'
      ? 'w-[768px] max-w-full'
      : 'w-full';

  return (
    <div className="fixed inset-0 z-50 bg-[#09090b] text-zinc-100 flex flex-col">
      {/* Header */}
      <header className="h-12 px-3 bg-[#18181b] border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Play className="w-4 h-4 text-[#00d294] shrink-0" />
          <span className="text-xs sm:text-sm font-bold truncate">پیش‌نمایش و تست زنده: {projectName}</span>
          {snapshot && (
            <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[10px] font-mono text-zinc-300 shrink-0">
              {snapshot.frameworkLabel}
            </span>
          )}
          {snapshot && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                snapshot.status === 'running'
                  ? 'bg-[#00d294]/15 text-[#00d294] border border-[#00d294]/30'
                  : snapshot.status === 'error'
                  ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
              }`}
            >
              {isTransitioning && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>{statusText[snapshot.status] || snapshot.status}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Viewport switcher */}
          <div className="hidden sm:flex items-center bg-[#09090b] border border-white/[0.08] rounded-lg p-0.5">
            {[
              { id: 'desktop' as const, icon: Monitor, title: 'دسکتاپ' },
              { id: 'tablet' as const, icon: Tablet, title: 'تبلت (768px)' },
              { id: 'mobile' as const, icon: Smartphone, title: 'موبایل (390px)' },
            ].map((v) => {
              const Icon = v.icon;
              return (
                <button
                  key={v.id}
                  type="button"
                  title={v.title}
                  onClick={() => setViewport(v.id)}
                  className={`p-1.5 rounded-md cursor-pointer ${
                    viewport === v.id ? 'bg-[#00d294]/20 text-[#00d294]' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={actionBusy}
            onClick={() => void handleAction('check')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.1] hover:border-[#00d294]/50 text-[11px] font-medium text-zinc-200 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#00d294]" />
            <span className="hidden sm:inline">بررسی سلامت</span>
          </button>

          {snapshot?.detection.hasPackageJson && (
            <button
              type="button"
              disabled={actionBusy || isTransitioning}
              onClick={() => void handleAction('repair')}
              title="ساخت و اصلاح خودکار فایل‌های زیرساختی (.gitignore، package.json، تنظیمات Vite/Next/Tailwind، use client)"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.1] hover:border-amber-400/50 text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-50"
            >
              <Wrench className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden md:inline">ترمیم زیرساخت</span>
            </button>
          )}

          {snapshot?.detection.canRunBuild && (
            <button
              type="button"
              disabled={actionBusy || isTransitioning}
              onClick={() => void handleAction('build')}
              title="اجرای npm run build برای اطمینان از نبود خطای بیلد"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.1] hover:border-sky-400/50 text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-50"
            >
              <Hammer className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden md:inline">تست بیلد</span>
            </button>
          )}

          {snapshot?.detection.staticRoot && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleAction('start', 'static')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#00d294]/40 bg-[#00d294]/10 hover:bg-[#00d294]/20 text-[11px] font-semibold text-[#00d294] cursor-pointer"
            >
              <Play className="w-3 h-3" />
              <span className="hidden md:inline">نمایش استاتیک</span>
            </button>
          )}

          {snapshot?.detection.canRunDevServer && (
            <button
              type="button"
              disabled={actionBusy || isTransitioning}
              onClick={() => void handleAction('start', 'dev_server')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-[#09090b] text-[11px] font-bold cursor-pointer"
            >
              {isTransitioning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>اجرای سرور</span>
            </button>
          )}

          {snapshot?.mode === 'dev_server' && (snapshot.status === 'running' || isTransitioning) && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleAction('stop')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-[11px] font-semibold text-rose-300 cursor-pointer"
            >
              <Square className="w-3 h-3" />
              <span className="hidden sm:inline">توقف</span>
            </button>
          )}

          {isRunning && snapshot?.previewUrl && (
            <>
              <button
                type="button"
                onClick={() => setIframeKey((k) => k + 1)}
                title="رفرش پیش‌نمایش"
                className="p-1.5 rounded-lg border border-white/[0.1] hover:border-[#00d294]/50 text-zinc-300 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <a
                href={snapshot.previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="باز کردن در تب جدید"
                className="p-1.5 rounded-lg border border-white/[0.1] hover:border-[#00d294]/50 text-zinc-300"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پیش‌نمایش"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Live Preview Canvas */}
        <div className="flex-1 min-h-0 bg-[#0d1117] flex flex-col items-center justify-center p-3 overflow-auto">
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin text-[#00d294]" />
              <span>در حال شناسایی ساختار پروژه...</span>
            </div>
          ) : isRunning && snapshot?.previewUrl ? (
            <div
              className={`${iframeWidthClass} h-full min-h-[360px] rounded-xl border border-white/[0.12] overflow-hidden bg-white shadow-2xl transition-all`}
            >
              <iframe
                ref={iframeRef}
                key={iframeKey}
                title={`پیش‌نمایش ${projectName}`}
                src={`${snapshot.previewUrl}${snapshot.previewUrl.includes('?') ? '&' : '?'}t=${iframeKey}`}
                sandbox="allow-scripts allow-forms allow-same-origin allow-modals allow-popups"
                className="w-full h-full border-0 bg-white"
              />
            </div>
          ) : (
            <div className="max-w-md text-center space-y-3 p-6 rounded-2xl border border-white/[0.08] bg-[#18181b]">
              {isTransitioning ? (
                <Loader2 className="w-8 h-8 text-[#00d294] animate-spin mx-auto" />
              ) : snapshot?.status === 'error' ? (
                <XCircle className="w-8 h-8 text-rose-400 mx-auto" />
              ) : (
                <Play className="w-8 h-8 text-[#00d294] mx-auto" />
              )}
              <h3 className="text-sm font-bold text-zinc-100">
                {isTransitioning
                  ? statusText[snapshot?.status || 'starting']
                  : snapshot?.status === 'error'
                  ? 'راه‌اندازی پروژه با خطا روبه‌رو شد'
                  : 'آماده اجرای و تست پروژه'}
              </h3>
              <p className="text-xs text-zinc-400 leading-6">
                {errorMsg ||
                  snapshot?.error ||
                  'روی «نمایش استاتیک» برای باز شدن فوری سایت‌های HTML/dist یا روی «اجرای سرور» برای بالا آوردن پروژه‌های Vite و Next.js کلیک کنید.'}
              </p>
              {snapshot?.detection.canRunDevServer && !isTransitioning && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleAction('start', 'dev_server')}
                  className="px-4 py-2 rounded-xl bg-[#00d294] text-[#09090b] text-xs font-bold cursor-pointer"
                >
                  بالا آوردن پروژه ({snapshot.frameworkLabel})
                </button>
              )}
              {snapshot?.detection.staticRoot && !isTransitioning && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleAction('start', 'static')}
                  className="px-4 py-2 rounded-xl border border-[#00d294]/40 bg-[#00d294]/10 text-[#00d294] text-xs font-bold cursor-pointer mr-2"
                >
                  پیش‌نمایش استاتیک آنی
                </button>
              )}
            </div>
          )}
        </div>

        {/* Diagnostics Sidebar */}
        <aside className="w-full lg:w-[340px] h-[250px] lg:h-full shrink-0 bg-[#18181b] border-t lg:border-t-0 lg:border-r border-white/[0.08] flex flex-col min-h-0">
          <div className="grid grid-cols-3 border-b border-white/[0.08] bg-[#121215] text-[11px] shrink-0">
            {[
              { id: 'checks' as const, label: `سلامت (${snapshot?.checks.length || 0})`, icon: ShieldCheck },
              { id: 'console' as const, label: `کنسول (${consoleLogs.length})`, icon: AlertTriangle },
              { id: 'logs' as const, label: 'لاگ سرور', icon: Terminal },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDiagTab(t.id)}
                  className={`flex items-center justify-center gap-1 py-2.5 border-b-2 font-medium cursor-pointer ${
                    diagTab === t.id
                      ? 'border-[#00d294] text-[#00d294]'
                      : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
            {diagTab === 'checks' && (
              <>
                {(snapshot?.checks || []).length === 0 ? (
                  <p className="text-xs text-zinc-500 text-center py-4">
                    برای تست ساختار، روی «بررسی سلامت» کلیک کنید.
                  </p>
                ) : (
                  snapshot!.checks.map((chk) => (
                    <div
                      key={chk.id}
                      className="rounded-lg border border-white/[0.08] bg-[#09090b] p-2.5 flex items-start gap-2"
                    >
                      {chk.status === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-[#00d294] shrink-0 mt-0.5" />
                      ) : chk.status === 'warn' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-[11px] font-semibold text-zinc-100">{chk.label}</p>
                        <p className="text-[10.5px] text-zinc-400 leading-5 break-words">{chk.detail}</p>
                      </div>
                    </div>
                  ))
                )}
              </>
            )}

            {diagTab === 'console' && (
              <>
                {consoleLogs.length === 0 ? (
                  <p className="text-xs text-zinc-500 text-center py-4">
                    هیچ خطای جاوااسکریپت یا کنسولی ثبت نشده است.
                  </p>
                ) : (
                  consoleLogs.map((entry, idx) => (
                    <div
                      key={idx}
                      dir="ltr"
                      className={`rounded-lg border p-2 font-mono text-[10.5px] leading-4 break-words ${
                        entry.level === 'error'
                          ? 'border-rose-500/30 bg-rose-950/30 text-rose-200'
                          : 'border-amber-500/30 bg-amber-950/30 text-amber-200'
                      }`}
                    >
                      <span className="opacity-60 mr-1.5">[{entry.at}]</span>
                      {entry.message}
                    </div>
                  ))
                )}
              </>
            )}

            {diagTab === 'logs' && (
              <pre
                dir="ltr"
                className="rounded-lg border border-white/[0.08] bg-[#09090b] p-2.5 font-mono text-[10.5px] text-zinc-300 leading-5 whitespace-pre-wrap break-words"
              >
                {(snapshot?.logs || []).length > 0
                  ? snapshot!.logs.join('\n')
                  : 'هنوز لاگی ثبت نشده است.'}
              </pre>
            )}
          </div>

          {onSendErrorsToAI && (failCount > 0 || consoleLogs.length > 0) && (
            <div className="p-2.5 border-t border-white/[0.08] bg-[#121215] shrink-0">
              <button
                type="button"
                onClick={handleSendToAI}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#00d294] hover:opacity-90 text-[#09090b] text-xs font-bold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>ارسال خطاها به AI Code Editor</span>
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
