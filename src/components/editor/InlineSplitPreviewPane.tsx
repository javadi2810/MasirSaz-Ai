'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  Maximize2,
  Monitor,
  Play,
  RefreshCw,
  Smartphone,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  controlRepoPreviewApi,
  fetchRepoPreviewApi,
  type PreviewSnapshot,
} from '@/lib/api';

interface ConsoleEntry {
  level: 'error' | 'warn';
  message: string;
}

interface InlineSplitPreviewPaneProps {
  repoId: string;
  projectName: string;
  refreshNonce: number;
  onClose: () => void;
  onExpandModal: () => void;
  onSendErrorsToAI?: (errorReport: string) => void;
}

export function InlineSplitPreviewPane({
  repoId,
  projectName,
  refreshNonce,
  onClose,
  onExpandModal,
  onSendErrorsToAI,
}: InlineSplitPreviewPaneProps) {
  const [snapshot, setSnapshot] = useState<PreviewSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [mobileFrame, setMobileFrame] = useState(false);
  const [consoleLogs, setConsoleLogs] = useState<ConsoleEntry[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const autoStartedForRef = useRef<string>('');

  const loadSnapshot = useCallback(async () => {
    try {
      const res = await fetchRepoPreviewApi(repoId);
      setSnapshot(res.preview);
      setErrorMsg('');
      return res.preview;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در خواندن وضعیت اجرا.');
      return null;
    }
  }, [repoId]);

  const startPreview = useCallback(
    async (mode: 'static' | 'dev_server') => {
      setBusy(true);
      setErrorMsg('');
      setConsoleLogs([]);
      try {
        const res = await controlRepoPreviewApi(repoId, 'start', mode);
        setSnapshot(res.preview);
        setIframeKey((k) => k + 1);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'خطا در اجرای پروژه.');
      } finally {
        setBusy(false);
      }
    },
    [repoId]
  );

  // Initial load + automatic launch for static HTML / scratch projects
  useEffect(() => {
    let active = true;
    setLoading(true);
    setConsoleLogs([]);
    void loadSnapshot().then((snap) => {
      if (!active) return;
      setLoading(false);
      if (
        snap &&
        snap.status !== 'running' &&
        snap.detection.recommendedMode === 'static' &&
        snap.detection.staticRoot !== null &&
        autoStartedForRef.current !== repoId
      ) {
        autoStartedForRef.current = repoId;
        void startPreview('static');
      }
    });
    return () => {
      active = false;
    };
  }, [repoId, loadSnapshot, startPreview]);

  // Auto-refresh iframe when files are saved or AI edits are applied
  useEffect(() => {
    if (refreshNonce === 0) return;
    if (snapshot?.status === 'running') {
      setConsoleLogs([]);
      setIframeKey((k) => k + 1);
    }
  }, [refreshNonce, snapshot?.status]);

  // Poll while installing/building/starting
  useEffect(() => {
    if (!snapshot) return;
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
  }, [snapshot?.status, loadSnapshot]);

  // Listen strictly to messages originating from our preview iframe
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      const data = e.data;
      if (!data || data.type !== 'masirsaz-preview-log') return;
      const level: 'error' | 'warn' = data.level === 'warn' ? 'warn' : 'error';
      const message = String(data.message || '').slice(0, 400);
      if (!message) return;
      setConsoleLogs((prev) =>
        prev.length > 40 ? [...prev.slice(-39), { level, message }] : [...prev, { level, message }]
      );
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const handleStop = async () => {
    setBusy(true);
    try {
      const res = await controlRepoPreviewApi(repoId, 'stop');
      setSnapshot(res.preview);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در توقف اجرا.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendErrors = () => {
    if (!onSendErrorsToAI) return;
    const parts: string[] = [
      `هنگام اجرای زنده پروژه «${projectName}» این خطاها دیده شد؛ لطفاً علت را پیدا و فایل‌ها را اصلاح کن:`,
    ];
    if (snapshot?.error) parts.push(`خطای اجرا: ${snapshot.error}`);
    if (consoleLogs.length > 0) {
      parts.push(
        `کنسول مرورگر:\n${consoleLogs
          .slice(0, 12)
          .map((l) => `- [${l.level}] ${l.message}`)
          .join('\n')}`
      );
    }
    if (snapshot?.status === 'error' && snapshot.logs?.length) {
      parts.push(`انتهای لاگ سرور:\n${snapshot.logs.slice(-20).join('\n')}`);
    }
    onSendErrorsToAI(parts.join('\n\n'));
  };

  const isRunning = snapshot?.status === 'running' && Boolean(snapshot?.previewUrl);
  const isTransitioning =
    snapshot?.status === 'installing' ||
    snapshot?.status === 'building' ||
    snapshot?.status === 'starting';
  const errorCount =
    consoleLogs.filter((c) => c.level === 'error').length + (snapshot?.error ? 1 : 0);

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#09090b] border-r border-white/[0.08] w-full">
      {/* Compact Header */}
      <div className="h-9 px-2 bg-[#161b22] border-b border-white/[0.08] flex items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isRunning
                ? 'bg-[#00d294]'
                : snapshot?.status === 'error'
                ? 'bg-rose-500'
                : 'bg-amber-400'
            }`}
          />
          <span className="text-[11px] font-semibold text-zinc-200 truncate">
            پیش‌نمایش زنده
          </span>
          {errorCount > 0 && (
            <span className="px-1.5 py-px rounded bg-rose-500/20 text-rose-300 text-[9.5px] font-bold tabular-nums shrink-0">
              {errorCount} خطا
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setMobileFrame((v) => !v)}
            title={mobileFrame ? 'نمای دسکتاپ' : 'نمای موبایل'}
            className={`p-1 rounded cursor-pointer ${
              mobileFrame ? 'bg-[#00d294]/20 text-[#00d294]' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {mobileFrame ? <Smartphone className="w-3.5 h-3.5" /> : <Monitor className="w-3.5 h-3.5" />}
          </button>
          {isRunning && (
            <button
              type="button"
              onClick={() => {
                setConsoleLogs([]);
                setIframeKey((k) => k + 1);
              }}
              title="بارگذاری مجدد پیش‌نمایش"
              className="p-1 rounded text-zinc-400 hover:text-[#00d294] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
          {isRunning && snapshot?.previewUrl && (
            <a
              href={snapshot.previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="باز کردن در تب جدید"
              className="p-1 rounded text-zinc-400 hover:text-zinc-100"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {isRunning && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStop()}
              title="توقف اجرا"
              className="p-1 rounded text-zinc-400 hover:text-rose-400 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
            </button>
          )}
          <button
            type="button"
            onClick={onExpandModal}
            title="نمای کامل و تست سلامت"
            className="p-1 rounded text-zinc-400 hover:text-[#00d294] cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="بستن پیش‌نمایش دوتکه"
            className="p-1 rounded text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 flex items-center justify-center overflow-auto bg-[#0f1117] p-1">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin text-[#00d294]" />
            <span>در حال آماده‌سازی...</span>
          </div>
        ) : isRunning && snapshot?.previewUrl ? (
          <iframe
            ref={iframeRef}
            key={`${snapshot.previewUrl}:${iframeKey}`}
            src={snapshot.previewUrl}
            title={`پیش‌نمایش زنده ${projectName}`}
            sandbox="allow-scripts allow-forms allow-same-origin allow-modals"
            className={`h-full bg-white rounded border border-white/[0.1] transition-all ${
              mobileFrame ? 'w-[375px] max-w-full' : 'w-full'
            }`}
          />
        ) : (
          <div className="p-4 text-center space-y-3 max-w-xs">
            {isTransitioning ? (
              <Loader2 className="w-7 h-7 animate-spin text-[#00d294] mx-auto" />
            ) : (
              <Play className="w-7 h-7 text-[#00d294] mx-auto" />
            )}
            <div className="text-xs font-semibold text-zinc-200">
              {isTransitioning
                ? 'در حال بالا آوردن سرور پروژه...'
                : snapshot?.status === 'error'
                ? 'اجرای پروژه با خطا روبه‌رو شد'
                : 'آماده اجرای زنده کنار کد'}
            </div>
            {(errorMsg || snapshot?.error) && (
              <p className="text-[11px] text-rose-300 leading-5 break-words">
                {errorMsg || snapshot?.error}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {snapshot &&
                (snapshot.detection.staticRoot !== null ||
                  snapshot.detection.recommendedMode === 'static') && (
                <button
                  type="button"
                  disabled={busy || isTransitioning}
                  onClick={() => void startPreview('static')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#00d294] text-[#09090b] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3 h-3" />
                  <span>اجرای HTML/استاتیک</span>
                </button>
              )}
              {snapshot?.detection.canRunDevServer && (
                <button
                  type="button"
                  disabled={busy || isTransitioning}
                  onClick={() => void startPreview('dev_server')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#00d294]/40 bg-[#00d294]/10 text-[#00d294] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3 h-3" />
                  <span>اجرای Dev Server</span>
                </button>
              )}
            </div>
            {snapshot?.logs && snapshot.logs.length > 0 && snapshot.status === 'error' && (
              <pre
                dir="ltr"
                className="text-left text-[10px] font-mono bg-[#09090b] border border-white/[0.08] rounded-lg p-2 max-h-32 overflow-auto text-rose-200 whitespace-pre-wrap"
              >
                {snapshot.logs.slice(-12).join('\n')}
              </pre>
            )}
          </div>
        )}
      </div>

      {/* Console Error Footer Bar */}
      {(consoleLogs.length > 0 || snapshot?.status === 'error') && (
        <div className="border-t border-white/[0.08] bg-[#18181b] px-2.5 py-2 space-y-1.5 shrink-0 max-h-36 overflow-y-auto">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-rose-300">
              <AlertTriangle className="w-3 h-3" />
              <span>خطاهای اجرا ({errorCount})</span>
            </span>
            {onSendErrorsToAI && (
              <button
                type="button"
                onClick={handleSendErrors}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#00d294] text-[#09090b] text-[10px] font-bold cursor-pointer"
              >
                <Sparkles className="w-2.5 h-2.5" />
                <span>ارسال خطا به AI</span>
              </button>
            )}
          </div>
          {consoleLogs.slice(-5).map((entry, idx) => (
            <div
              key={`${idx}:${entry.message}`}
              dir="ltr"
              className={`text-[10px] font-mono break-all ${
                entry.level === 'error' ? 'text-rose-300' : 'text-amber-300'
              }`}
            >
              [{entry.level}] {entry.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
