'use client';

import { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AIKeyEntry, AISettings, MultiModelMode } from '@/types';
import {
  pruneProviderModelsApi,
  syncProviderModelsApi,
  testAIConnectionApi,
} from '@/lib/api';
import {
  isKeyEnabledForProfile,
  isKeyImageOnly,
  maskApiKey,
  resolveKnownGatewayUrl,
  sanitizeApiKey,
  validateHeaderSafeToken,
} from '@/lib/aiKeyConfig';
import { makeId } from '@/lib/storage';
import { MultiKeyGuideCard } from '@/components/settings/MultiKeyGuideCard';
import { DiscoveredModelPicker } from '@/components/settings/DiscoveredModelPicker';
import { runChunkedModelPrune } from '@/lib/modelPruneClient';

interface KeyPoolManagerProps {
  settings: AISettings;
  onChangeSettings: (next: AISettings) => boolean | void;
  onOpenProviderGuide?: () => void;
}

type PoolOptionId =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'vercel'
  | 'cerebras'
  | 'sambanova'
  | 'freemodel'
  | 'tokenharbor'
  | 'numes'
  | 'coarena'
  | 'dahl'
  | 'xingchi'
  | 'opencode'
  | 'deepseek'
  | 'openai'
  | 'anthropic'
  | 'custom';

interface PoolProviderOption {
  id: PoolOptionId;
  provider: AIKeyEntry['provider'];
  label: string;
  defaultModel: string;
  defaultBaseUrl: string;
  placeholder: string;
  showBaseUrl?: boolean;
}

const POOL_PROVIDERS: PoolProviderOption[] = [
  {
    id: 'gemini',
    provider: 'gemini',
    label: 'Gemini (Google AI Studio)',
    defaultModel: 'gemini-3.5-flash-lite',
    defaultBaseUrl: '',
    placeholder: 'AIzaSy...',
  },
  {
    id: 'groq',
    provider: 'custom',
    label: 'Groq (سریع و رایگان)',
    defaultModel: 'openai/gpt-oss-120b',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    placeholder: 'gsk_...',
  },
  {
    id: 'openrouter',
    provider: 'custom',
    label: 'OpenRouter (چندمدلی)',
    defaultModel: 'openrouter/free',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    placeholder: 'sk-or-v1-...',
  },
  {
    id: 'vercel',
    provider: 'custom',
    label: 'Vercel AI Gateway (چندمدلی)',
    defaultModel: 'openai/gpt-oss-120b',
    defaultBaseUrl: 'https://ai-gateway.vercel.sh/v1',
    placeholder: 'vck_...',
  },
  {
    id: 'cerebras',
    provider: 'custom',
    label: 'Cerebras (فوق‌سریع)',
    defaultModel: 'gpt-oss-120b',
    defaultBaseUrl: 'https://api.cerebras.ai/v1',
    placeholder: 'Cerebras API key...',
  },
  {
    id: 'sambanova',
    provider: 'custom',
    label: 'SambaNova Cloud',
    defaultModel: 'gpt-oss-120b',
    defaultBaseUrl: 'https://api.sambanova.ai/v1',
    placeholder: 'SambaNova API key...',
  },
  {
    id: 'freemodel',
    provider: 'custom',
    label: 'FreeModel (OpenAI-Compatible)',
    defaultModel: 'gpt-6-luna',
    defaultBaseUrl: 'https://freemodel.in/v1',
    placeholder: 'FreeModel API key...',
  },
  {
    id: 'tokenharbor',
    provider: 'custom',
    label: 'Token Harbor (tokenharbor.ai)',
    defaultModel: '',
    defaultBaseUrl: 'https://tokenharbor.ai/v1',
    placeholder: 'thk_live_...',
  },
  {
    id: 'numes',
    provider: 'custom',
    label: 'Numes AI (numes.ai)',
    defaultModel: '',
    defaultBaseUrl: 'https://api.numes.ai/api/v1',
    placeholder: 'sk-...',
  },
  {
    id: 'coarena',
    provider: 'custom',
    label: 'Coarena (coarena.ai)',
    defaultModel: '',
    defaultBaseUrl: 'https://coarena.ai/api/v1',
    placeholder: 'Coarena API key...',
  },
  {
    id: 'dahl',
    provider: 'custom',
    label: 'Dahl Inference (dahl.global)',
    defaultModel: '',
    defaultBaseUrl: 'https://inference.dahl.global/v1',
    placeholder: 'Dahl API key...',
  },
  {
    id: 'xingchi',
    provider: 'custom',
    label: 'Xingchi API (xingchiapi.com)',
    defaultModel: '',
    defaultBaseUrl: 'https://api.xingchiapi.com/v1',
    placeholder: 'sk-...',
  },
  {
    id: 'opencode',
    provider: 'custom',
    label: 'OpenCode Zen (opencode.ai)',
    defaultModel: '',
    defaultBaseUrl: 'https://opencode.ai/zen/v1',
    placeholder: 'OpenCode API key...',
  },
  {
    id: 'deepseek',
    provider: 'custom',
    label: 'DeepSeek',
    defaultModel: 'deepseek-flash',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    placeholder: 'sk-...',
  },
  {
    id: 'openai',
    provider: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-6-luna',
    defaultBaseUrl: '',
    placeholder: 'sk-proj-...',
  },
  {
    id: 'anthropic',
    provider: 'anthropic',
    label: 'Anthropic Claude',
    defaultModel: 'claude-sonnet-5-6',
    defaultBaseUrl: '',
    placeholder: 'sk-ant-...',
  },
  {
    id: 'custom',
    provider: 'custom',
    label: 'سرویس دلخواه (HTTPS)',
    defaultModel: '',
    defaultBaseUrl: '',
    placeholder: 'API key...',
    showBaseUrl: true,
  },
];

function detectOptionFromKey(key: string): PoolOptionId | null {
  if (key.startsWith('AIza')) return 'gemini';
  if (key.startsWith('thk_')) return 'tokenharbor';
  if (key.startsWith('gsk_')) return 'groq';
  if (key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('vck_')) return 'vercel';
  if (key.startsWith('sk-ant-')) return 'anthropic';
  return null;
}

function getPoolBadgeLabel(entry: AIKeyEntry): string {
  const b = (entry.baseUrl || '').toLowerCase();
  if (b.includes('tokenharbor.ai')) return 'tokenharbor';
  if (b.includes('numes.ai')) return 'numes';
  if (b.includes('coarena.ai')) return 'coarena';
  if (b.includes('dahl.global')) return 'dahl';
  if (b.includes('xingchiapi.com')) return 'xingchi';
  if (b.includes('opencode.ai')) return 'opencode';
  if (b.includes('groq.com')) return 'groq';
  if (b.includes('openrouter.ai')) return 'openrouter';
  if (b.includes('ai-gateway.vercel.sh')) return 'vercel';
  if (b.includes('api.cerebras.ai')) return 'cerebras';
  if (b.includes('api.sambanova.ai')) return 'sambanova';
  if (b.includes('freemodel.in')) return 'freemodel';
  if (b.includes('deepseek.com')) return 'deepseek';
  return entry.provider;
}

export function KeyPoolManager({
  settings,
  onChangeSettings,
  onOpenProviderGuide,
}: KeyPoolManagerProps) {
  const pool = settings.keyPool || [];
  const codingMode: MultiModelMode =
    settings.codingMultiMode === 'synthesize'
      ? 'synthesize'
      : settings.codingMultiMode === 'failover'
      ? 'failover'
      : settings.multiModelMode === 'synthesize'
      ? 'synthesize'
      : 'failover';

  const [label, setLabel] = useState('');
  const [optionId, setOptionId] = useState<PoolOptionId>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [newUseForCoding, setNewUseForCoding] = useState(true);
  const [newUseForReview, setNewUseForReview] = useState(true);
  const [newUseForChat, setNewUseForChat] = useState(true);
  const [newUseForRoadmap, setNewUseForRoadmap] = useState(true);
  const [newUseForImage, setNewUseForImage] = useState(false);
  const [showNewKey, setShowNewKey] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [filterText, setFilterText] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [pruningId, setPruningId] = useState<string | null>(null);
  const [pruneUndoEntry, setPruneUndoEntry] = useState<{ id: string; prev: AIKeyEntry } | null>(null);
  const [expandedModelsId, setExpandedModelsId] = useState<string | null>(null);
  const [testingAll, setTestingAll] = useState(false);
  const [testStatuses, setTestStatuses] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [error, setError] = useState('');

  const selectedMeta = POOL_PROVIDERS.find((p) => p.id === optionId) || POOL_PROVIDERS[0];

  const handleCodingModeChange = (nextMode: MultiModelMode) => {
    const nextCount =
      nextMode === 'failover'
        ? 1
        : Math.max(2, settings.parallelKeyCount || 2);
    onChangeSettings({
      ...settings,
      multiModelMode: nextMode,
      codingMultiMode: nextMode,
      simpleMultiMode: nextMode === 'synthesize' ? 'synthesize' : 'failover',
      parallelKeyCount: nextCount,
    });
  };

  const handleParallelCountChange = (count: number) => {
    const nextMode: MultiModelMode = count >= 2 ? 'synthesize' : 'failover';
    onChangeSettings({
      ...settings,
      multiModelMode: nextMode,
      codingMultiMode: nextMode,
      simpleMultiMode: nextMode,
      parallelKeyCount: count,
    });
  };

  const effectiveParallelCount =
    codingMode === 'failover' ? 1 : Math.max(2, settings.parallelKeyCount || 2);

  const handleKeyInput = (raw: string) => {
    setApiKey(raw);
    setError('');
    const cleaned = sanitizeApiKey(raw);
    const detected = detectOptionFromKey(cleaned);
    if (detected && detected !== optionId) {
      const meta = POOL_PROVIDERS.find((p) => p.id === detected);
      if (meta) {
        setOptionId(detected);
        setModel('');
        setBaseUrl(meta.defaultBaseUrl);
      }
    }
  };

  const handleAddKey = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanedKey = sanitizeApiKey(apiKey);
    if (!cleanedKey) {
      setError('کلید API را وارد کن.');
      return;
    }
    const keyErr = validateHeaderSafeToken(cleanedKey, 'کلید API');
    if (keyErr) {
      setError(keyErr);
      return;
    }

    const detected = detectOptionFromKey(cleanedKey);
    const effectiveMeta =
      POOL_PROVIDERS.find((p) => p.id === (detected && optionId === 'custom' ? detected : optionId)) ||
      selectedMeta;

    let cleanedBase =
      effectiveMeta.provider === 'custom'
        ? (effectiveMeta.id === 'custom' ? baseUrl.trim() : effectiveMeta.defaultBaseUrl || baseUrl.trim()).replace(/\/+$/, '')
        : '';

    if (effectiveMeta.provider === 'custom') {
      if (!cleanedBase) {
        setError('برای سرویس دلخواه، آدرس Base URL با https:// را وارد کن.');
        return;
      }
      if (!/^https:\/\//i.test(cleanedBase)) {
        setError('آدرس Base URL باید با https:// شروع شود.');
        return;
      }
      try {
        cleanedBase = resolveKnownGatewayUrl(new URL(cleanedBase));
      } catch {
        setError('آدرس Base URL نامعتبر است.');
        return;
      }
    }

    const entry: AIKeyEntry = {
      id: makeId('key'),
      label: label.trim() || `${effectiveMeta.label.split(' (')[0]} #${pool.length + 1}`,
      provider: effectiveMeta.provider,
      apiKey: cleanedKey,
      model: model.trim() || effectiveMeta.defaultModel,
      baseUrl: cleanedBase,
      enabled: true,
      useForSimple: newUseForChat,
      useForCoding: newUseForCoding,
      useForReview: newUseForReview,
      useForChat: newUseForChat,
      useForRoadmap: newUseForRoadmap,
      useForImage: newUseForImage,
    };

    onChangeSettings({
      ...settings,
      keyPool: [...pool, entry],
    });
    setLabel('');
    setApiKey('');
    setModel('');
    setBaseUrl('');
    setNewUseForCoding(true);
    setNewUseForReview(true);
    setNewUseForChat(true);
    setNewUseForRoadmap(true);
    setNewUseForImage(false);
  };

  const updatePoolEntry = (id: string, patch: Partial<AIKeyEntry>) => {
    onChangeSettings({
      ...settings,
      keyPool: (settings.keyPool || []).map((k) => (k.id === id ? { ...k, ...patch } : k)),
    });
  };

  const handleSyncModels = async (entry: AIKeyEntry) => {
    if (
      syncingId ||
      pruningId ||
      testingId ||
      testingAll ||
      (entry.provider !== 'custom' && entry.provider !== 'openai')
    ) {
      return;
    }
    setSyncingId(entry.id);
    setTestStatuses((prev) => {
      const next = { ...prev };
      delete next[entry.id];
      return next;
    });
    try {
      const res = await syncProviderModelsApi({
        ...settings,
        provider: entry.provider,
        apiKey: sanitizeApiKey(entry.apiKey),
        model: entry.model || '',
        baseUrl: entry.provider === 'custom' ? entry.baseUrl || '' : '',
        keyPool: [],
        multiModelMode: 'failover',
      });
      updatePoolEntry(entry.id, {
        ...(entry.provider === 'custom' ? { baseUrl: res.baseUrlUsed || entry.baseUrl } : {}),
        discoveredModels: res.models,
        freeModels: res.freeModels,
        totalModelsCount: res.totalCount,
        modelsSyncedAt: new Date().toISOString(),
      });
      setExpandedModelsId(entry.id);
      const freeNote =
        res.freeModels.length > 0
          ? ` (${res.freeModels.length.toLocaleString('fa-IR')} مدل رایگان)`
          : '';
      setTestStatuses((prev) => ({
        ...prev,
        [entry.id]: {
          ok: true,
          text: `${res.totalCount.toLocaleString('fa-IR')} مدل از سرویس کشف و ذخیره شد${freeNote}.`,
        },
      }));
    } catch (err) {
      setTestStatuses((prev) => ({
        ...prev,
        [entry.id]: {
          ok: false,
          text: err instanceof Error ? err.message : 'دریافت فهرست مدل‌ها ناموفق بود.',
        },
      }));
    } finally {
      setSyncingId(null);
    }
  };

  const handlePruneModels = async (entry: AIKeyEntry) => {
    if (
      pruningId ||
      syncingId ||
      testingId ||
      testingAll ||
      (entry.provider !== 'custom' && entry.provider !== 'openai')
    ) {
      return;
    }
    setPruningId(entry.id);
    setPruneUndoEntry(null);
    setTestStatuses((prev) => {
      const next = { ...prev };
      delete next[entry.id];
      return next;
    });
    try {
      const singleSettings: AISettings = {
        ...settings,
        provider: entry.provider,
        apiKey: sanitizeApiKey(entry.apiKey),
        model: entry.model || '',
        baseUrl: entry.provider === 'custom' ? entry.baseUrl || '' : '',
        keyPool: [],
        multiModelMode: 'failover',
      };
      const totalToTest = (entry.discoveredModels || []).length;
      if (totalToTest > 0) {
        setTestStatuses((prev) => ({
          ...prev,
          [entry.id]: {
            ok: true,
            text: `در حال تست همه مدل‌ها: ۰ از ${totalToTest.toLocaleString('fa-IR')}...`,
          },
        }));
      }

      const res = await runChunkedModelPrune({
        models: entry.discoveredModels || [],
        freeModels: entry.freeModels || [],
        chunkSize: 12,
        probeChunk: (chunk) => pruneProviderModelsApi(singleSettings, chunk),
        onProgress: (p) => {
          setTestStatuses((prev) => ({
            ...prev,
            [entry.id]: {
              ok: true,
              text: `در حال تست مدل‌ها: ${p.tested.toLocaleString('fa-IR')} از ${p.total.toLocaleString('fa-IR')} (${p.working.toLocaleString('fa-IR')} سالم · ${p.rateLimited.toLocaleString('fa-IR')} محدودیت موقت · ${p.removed.toLocaleString('fa-IR')} خراب)...`,
            },
          }));
        },
      });

      if (res.allFailed) {
        setTestStatuses((prev) => ({
          ...prev,
          [entry.id]: {
            ok: false,
            text: `هیچ‌کدام از ${res.testedCount.toLocaleString('fa-IR')} مدل کار نکرد (${res.primaryError || 'خطا'}). فهرست حفظ شد.`,
          },
        }));
        return;
      }

      const keptModels = res.keptModels;
      const keptSet = new Set(keptModels);
      const nextFree = res.keptFreeModels;
      const nextModel = keptSet.has(entry.model)
        ? entry.model
        : res.workingModels[0] || keptModels[0] || entry.model;

      setPruneUndoEntry({ id: entry.id, prev: entry });
      updatePoolEntry(entry.id, {
        ...(entry.provider === 'custom' ? { baseUrl: res.baseUrlUsed || entry.baseUrl } : {}),
        model: nextModel,
        discoveredModels: keptModels,
        freeModels: nextFree,
        totalModelsCount: keptModels.length,
        modelsSyncedAt: new Date().toISOString(),
      });
      setExpandedModelsId(entry.id);
      const removedNote =
        res.removedModels.length > 0
          ? ` · ${res.removedModels.length.toLocaleString('fa-IR')} مدل خراب حذف شد`
          : '';
      const rateNote =
        res.rateLimitedModels.length > 0
          ? ` · ${res.rateLimitedModels.length.toLocaleString('fa-IR')} محدودیت موقت`
          : '';
      setTestStatuses((prev) => ({
        ...prev,
        [entry.id]: {
          ok: true,
          text: `${keptModels.length.toLocaleString('fa-IR')} مدل سالم نگه داشته شد${removedNote}${rateNote}.`,
        },
      }));
    } catch (err) {
      setTestStatuses((prev) => ({
        ...prev,
        [entry.id]: {
          ok: false,
          text: err instanceof Error ? err.message : 'تست و پاکسازی مدل‌ها ناموفق بود.',
        },
      }));
    } finally {
      setPruningId(null);
    }
  };

  const handleTestPoolKey = async (entry: AIKeyEntry) => {
    if (testingId || testingAll || syncingId) return;
    setTestingId(entry.id);
    setTestStatuses((prev) => {
      const next = { ...prev };
      delete next[entry.id];
      return next;
    });
    try {
      const singleSettings: AISettings = {
        ...settings,
        provider: entry.provider,
        apiKey: sanitizeApiKey(entry.apiKey),
        model: entry.model || '',
        baseUrl: entry.baseUrl || '',
        keyPool: [],
        multiModelMode: 'failover',
      };
      const res = await testAIConnectionApi(singleSettings);
      const patch: Partial<AIKeyEntry> = {};
      if (res.modelUsed && res.modelUsed !== entry.model) patch.model = res.modelUsed;
      if (res.baseUrlUsed && res.baseUrlUsed !== entry.baseUrl) patch.baseUrl = res.baseUrlUsed;
      if (res.discoveredModels?.length) {
        patch.discoveredModels = res.discoveredModels;
        patch.freeModels = res.freeModels || [];
        patch.totalModelsCount = res.totalModelsCount || res.discoveredModels.length;
        patch.modelsSyncedAt = new Date().toISOString();
      }
      if (Object.keys(patch).length > 0) updatePoolEntry(entry.id, patch);
      const countSuffix =
        res.totalModelsCount && res.totalModelsCount > 0
          ? ` (${res.totalModelsCount.toLocaleString('fa-IR')} مدل کشف شد)`
          : '';
      setTestStatuses((prev) => ({
        ...prev,
        [entry.id]: { ok: true, text: `${res.reply || 'اتصال برقرار است.'}${countSuffix}` },
      }));
    } catch (err) {
      const typedErr = err as {
        discoveredModels?: string[];
        freeModels?: string[];
        totalModelsCount?: number;
        baseUrlUsed?: string;
      } | null;
      if (typedErr?.discoveredModels?.length) {
        updatePoolEntry(entry.id, {
          ...(typedErr.baseUrlUsed ? { baseUrl: typedErr.baseUrlUsed } : {}),
          discoveredModels: typedErr.discoveredModels,
          freeModels: typedErr.freeModels || [],
          totalModelsCount: typedErr.totalModelsCount || typedErr.discoveredModels.length,
          modelsSyncedAt: new Date().toISOString(),
        });
        setExpandedModelsId(entry.id);
      }
      setTestStatuses((prev) => ({
        ...prev,
        [entry.id]: {
          ok: false,
          text: err instanceof Error ? err.message : 'اتصال برقرار نشد.',
        },
      }));
    } finally {
      setTestingId(null);
    }
  };

  const handleTestAllKeys = async () => {
    const enabledEntries = pool.filter((k) => k.enabled !== false && sanitizeApiKey(k.apiKey));
    if (enabledEntries.length === 0 || testingAll || testingId) return;
    setTestingAll(true);
    setTestStatuses({});
    const pendingPatches: Record<string, Partial<AIKeyEntry>> = {};
    try {
      await Promise.allSettled(
        enabledEntries.map(async (entry) => {
          try {
            const singleSettings: AISettings = {
              ...settings,
              provider: entry.provider,
              apiKey: sanitizeApiKey(entry.apiKey),
              model: entry.model || '',
              baseUrl: entry.baseUrl || '',
              keyPool: [],
              multiModelMode: 'failover',
            };
            const res = await testAIConnectionApi(singleSettings);
            if (res.discoveredModels?.length) {
              pendingPatches[entry.id] = {
                ...(res.modelUsed ? { model: res.modelUsed } : {}),
                ...(res.baseUrlUsed ? { baseUrl: res.baseUrlUsed } : {}),
                discoveredModels: res.discoveredModels,
                freeModels: res.freeModels || [],
                totalModelsCount: res.totalModelsCount || res.discoveredModels.length,
                modelsSyncedAt: new Date().toISOString(),
              };
            }
            const countSuffix =
              res.totalModelsCount && res.totalModelsCount > 0
                ? ` (${res.totalModelsCount.toLocaleString('fa-IR')} مدل)`
                : '';
            setTestStatuses((prev) => ({
              ...prev,
              [entry.id]: { ok: true, text: `${res.reply || 'اتصال برقرار است.'}${countSuffix}` },
            }));
          } catch (err) {
            const typedErr = err as {
              discoveredModels?: string[];
              freeModels?: string[];
              totalModelsCount?: number;
              baseUrlUsed?: string;
            } | null;
            if (typedErr?.discoveredModels?.length) {
              pendingPatches[entry.id] = {
                ...(typedErr.baseUrlUsed ? { baseUrl: typedErr.baseUrlUsed } : {}),
                discoveredModels: typedErr.discoveredModels,
                freeModels: typedErr.freeModels || [],
                totalModelsCount: typedErr.totalModelsCount || typedErr.discoveredModels.length,
                modelsSyncedAt: new Date().toISOString(),
              };
            }
            setTestStatuses((prev) => ({
              ...prev,
              [entry.id]: {
                ok: false,
                text: err instanceof Error ? err.message : 'اتصال برقرار نشد.',
              },
            }));
          }
        })
      );
      if (Object.keys(pendingPatches).length > 0) {
        onChangeSettings({
          ...settings,
          keyPool: (settings.keyPool || []).map((k) =>
            pendingPatches[k.id] ? { ...k, ...pendingPatches[k.id] } : k
          ),
        });
      }
    } finally {
      setTestingAll(false);
    }
  };

  type RoleField =
    | 'useForCoding'
    | 'useForReview'
    | 'useForChat'
    | 'useForRoadmap'
    | 'useForImage';

  const handleToggleField = (
    id: string,
    field: 'enabled' | 'useForSimple' | RoleField
  ) => {
    onChangeSettings({
      ...settings,
      keyPool: pool.map((k) => {
        if (k.id !== id) return k;
        if (field === 'enabled') {
          return { ...k, enabled: !(k.enabled !== false) };
        }
        if (field === 'useForImage') {
          const nextUseImage = k.useForImage !== true;
          if (nextUseImage) {
            return {
              ...k,
              useForCoding: false,
              useForReview: false,
              useForChat: false,
              useForRoadmap: false,
              useForSimple: false,
              useForImage: true,
            };
          }
          const wasImageOnly = isKeyImageOnly(k);
          return {
            ...k,
            useForImage: false,
            ...(wasImageOnly
              ? {
                  useForCoding: true,
                  useForReview: true,
                  useForChat: true,
                  useForRoadmap: true,
                  useForSimple: true,
                }
              : {}),
          };
        }
        if (field === 'useForReview') {
          return { ...k, useForReview: !isKeyEnabledForProfile(k, 'review') };
        }
        if (field === 'useForRoadmap') {
          return { ...k, useForRoadmap: !isKeyEnabledForProfile(k, 'roadmap') };
        }
        if (field === 'useForChat') {
          const nextChat = !isKeyEnabledForProfile(k, 'chat');
          return { ...k, useForChat: nextChat, useForSimple: nextChat };
        }
        const curr = k[field] !== false;
        return { ...k, [field]: !curr };
      }),
    });
  };

  const handleSetImageOnly = (id: string) => {
    onChangeSettings({
      ...settings,
      keyPool: pool.map((k) => {
        if (k.id !== id) return k;
        const alreadyImageOnly = isKeyImageOnly(k);
        if (alreadyImageOnly) {
          return {
            ...k,
            useForCoding: true,
            useForReview: true,
            useForChat: true,
            useForRoadmap: true,
            useForSimple: true,
            useForImage: true,
          };
        }
        return {
          ...k,
          useForCoding: false,
          useForReview: false,
          useForChat: false,
          useForRoadmap: false,
          useForSimple: false,
          useForImage: true,
        };
      }),
    });
  };

  const handleMove = (id: string, delta: -1 | 1) => {
    const idx = pool.findIndex((k) => k.id === id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= pool.length) return;
    const next = [...pool];
    const [item] = next.splice(idx, 1);
    next.splice(targetIdx, 0, item);
    onChangeSettings({ ...settings, keyPool: next });
  };

  const handleDelete = (id: string) => {
    onChangeSettings({
      ...settings,
      keyPool: pool.filter((k) => k.id !== id),
    });
  };

  const counts = useMemo(() => {
    const active = pool.filter((k) => k.enabled !== false && sanitizeApiKey(k.apiKey));
    const textActive = active.filter((k) => !isKeyImageOnly(k));
    return {
      total: pool.length,
      active: active.length,
      coding: textActive.filter((k) => isKeyEnabledForProfile(k, 'coding')).length,
      review: textActive.filter((k) => isKeyEnabledForProfile(k, 'review')).length,
      chat: textActive.filter((k) => isKeyEnabledForProfile(k, 'chat')).length,
      roadmap: textActive.filter((k) => isKeyEnabledForProfile(k, 'roadmap')).length,
      image: active.filter((k) => k.useForImage === true).length,
    };
  }, [pool]);

  const filteredPool = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return pool;
    return pool.filter(
      (k) =>
        k.label.toLowerCase().includes(q) ||
        k.model.toLowerCase().includes(q) ||
        getPoolBadgeLabel(k).toLowerCase().includes(q)
    );
  }, [pool, filterText]);

  return (
    <section className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101012] p-4 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-white/[0.08]">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-zinc-400 dark:text-zinc-500 shrink-0" />
            <h2 className="text-[14px] sm:text-[15px] font-semibold text-zinc-950 dark:text-zinc-100">
              استخر نامحدود کلیدها و اولویت‌بندی چند هوش مصنوعی
            </h2>
          </div>
          <p className="text-[12px] text-zinc-500 dark:text-zinc-400 leading-6 max-w-2xl">
            هر تعداد کلید API اضافه کن و ترتیب اولویت (۱، ۲، ۳...) را مشخص کن؛ کلیدهای کند یا خطادار موقتاً به‌صورت خودکار رد می‌شوند تا پاسخ‌ها همیشه سریع و یکدست بمانند.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
          <button
            type="button"
            aria-expanded={showGuide}
            onClick={() => setShowGuide((v) => !v)}
            className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-transparent hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-[11.5px] font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap transition-colors duration-200"
          >
            <BookOpen className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span>راهنمای چند کلید</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 shrink-0 ${showGuide ? 'rotate-180' : ''}`}
            />
          </button>
          {counts.active >= 2 && (
            <button
              type="button"
              disabled={testingAll || Boolean(testingId)}
              onClick={() => void handleTestAllKeys()}
              className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-transparent hover:bg-zinc-50 dark:hover:bg-white/[0.05] text-[11.5px] font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors duration-200"
            >
              {testingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <span>تست همه</span>
            </button>
          )}
        </div>
      </div>

      {/* Summary counters (flat hairline divider strip, monochrome 60-30-10) */}
      <div className="grid grid-cols-3 sm:grid-cols-6 divide-x divide-x-reverse divide-zinc-200 dark:divide-white/[0.08] border-t border-b border-zinc-200 dark:border-white/[0.08] text-center">
        <div className="py-3 px-1.5">
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">کل فعال</div>
          <div className="text-[15px] font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
            {counts.active}
            <span className="text-[11px] font-normal text-zinc-400 dark:text-zinc-500">/{counts.total}</span>
          </div>
        </div>
        <div className="py-3 px-1.5">
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">کد ادیتور</div>
          <div className="text-[15px] font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-100 mt-0.5">
            {counts.coding}
          </div>
        </div>
        <div className="py-3 px-1.5">
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">نقد و بررسی</div>
          <div className="text-[15px] font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-100 mt-0.5">
            {counts.review}
          </div>
        </div>
        <div className="py-3 px-1.5 border-t sm:border-t-0 border-zinc-200 dark:border-white/[0.08]">
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">چت AI</div>
          <div className="text-[15px] font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-100 mt-0.5">
            {counts.chat}
          </div>
        </div>
        <div className="py-3 px-1.5 border-t sm:border-t-0 border-zinc-200 dark:border-white/[0.08]">
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">نقشه‌سازی</div>
          <div className="text-[15px] font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-100 mt-0.5">
            {counts.roadmap}
          </div>
        </div>
        <div className="py-3 px-1.5 border-t sm:border-t-0 border-zinc-200 dark:border-white/[0.08]">
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">تولید عکس</div>
          <div className="text-[15px] font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-100 mt-0.5">
            {counts.image}
          </div>
        </div>
      </div>

      {counts.image > 0 && (
        <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
          <ImageIcon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <span>
            {counts.image} کلید «تولید عکس» در چت و کارهای متنی مصرف نمی‌شوند و در کد ادیتور، چت AI و ابزار تصویرسازی همیشه گوش‌به‌زنگ و آماده تولید تصویر هستند.
          </span>
        </p>
      )}

      {showGuide && <MultiKeyGuideCard onOpenProviderGuide={onOpenProviderGuide} />}

      {/* Routing behavior */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => handleCodingModeChange('failover')}
          className={`rounded-lg border p-3.5 text-right transition-colors duration-200 cursor-pointer space-y-1 ${
            codingMode === 'failover'
              ? 'border-zinc-900 dark:border-white/30 bg-zinc-100/80 dark:bg-white/[0.06]'
              : 'border-zinc-200 dark:border-white/[0.08] bg-transparent hover:bg-zinc-50 dark:hover:bg-white/[0.03]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-semibold text-zinc-950 dark:text-zinc-100">
              اولویت‌بندی با جایگزینی خودکار
            </span>
            {codingMode === 'failover' && (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            )}
          </div>
          <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 leading-5">
            در گفتگوی ساده از یک کلید شروع می‌کند؛ در کدنویسی و کارهای حساس، کلیدهای تیک‌خورده را به ترتیب اولویت اجرا و در صورت محدودیت، فوری جایگزین می‌کند.
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleCodingModeChange('synthesize')}
          className={`rounded-lg border p-3.5 text-right transition-colors duration-200 cursor-pointer space-y-1 ${
            codingMode === 'synthesize'
              ? 'border-zinc-900 dark:border-white/30 bg-zinc-100/80 dark:bg-white/[0.06]'
              : 'border-zinc-200 dark:border-white/[0.08] bg-transparent hover:bg-zinc-50 dark:hover:bg-white/[0.03]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-zinc-950 dark:text-zinc-100">
              <Sparkles className="w-3.5 h-3.5 text-zinc-400" />
              <span>همکاری همزمان چند AI برای کدنویسی و تحلیل‌های حساس</span>
            </span>
            {codingMode === 'synthesize' && (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            )}
          </div>
          <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 leading-5">
            در کد ادیتور، نقد و نقشه راه همزمان از چند کلید تیک‌خورده خروجی می‌گیرد و بهترین نسخه را ادغام می‌کند (در صورت خطا، کلید بعدی جایگزین می‌شود)؛ حتی با یک کلید هم بازبینی خودکار کد انجام می‌گیرد.
          </p>
        </button>
      </div>

      {/* Explicit parallel key count selector (clean segmented control) */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-t border-b border-zinc-200 dark:border-white/[0.08]">
        <div className="text-[12px] font-medium text-zinc-700 dark:text-zinc-300">
          تعداد کلید همزمان در هر پاسخ (با جایگزینی خودکار هنگام لیمیت):
        </div>
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#09090b] border border-zinc-200 dark:border-white/[0.08]">
          {[
            { count: 1, label: '۱ کلید' },
            { count: 2, label: '۲ کلید همزمان' },
            { count: 3, label: '۳ کلید همزمان' },
            { count: 5, label: 'همه (تا ۵)' },
          ].map((opt) => {
            const active = effectiveParallelCount === opt.count;
            return (
              <button
                key={opt.count}
                type="button"
                aria-pressed={active}
                onClick={() => handleParallelCountChange(opt.count)}
                className={`min-h-[44px] sm:min-h-[28px] px-2.5 rounded-md text-[11.5px] font-medium transition-colors duration-200 cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-white/[0.1] text-zinc-950 dark:text-zinc-100'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter when many keys exist */}
      {pool.length >= 4 && (
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="جست‌وجو بین کلیدها (نام، مدل یا سرویس)..."
            className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#09090b] pr-9 pl-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 transition-colors duration-200 focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500/60"
          />
        </div>
      )}

      {/* Existing pool list (flat hairline divide-y rows, zero nested cards) */}
      {filteredPool.length > 0 && (
        <div className="divide-y divide-zinc-200 dark:divide-white/[0.08] border-t border-b border-zinc-200 dark:border-white/[0.08] max-h-[460px] overflow-y-auto">
          {filteredPool.map((entry) => {
            const realIndex = pool.findIndex((k) => k.id === entry.id);
            const revealed = Boolean(revealedIds[entry.id]);
            const status = testStatuses[entry.id];
            const isTesting = testingId === entry.id;
            const useCoding = isKeyEnabledForProfile(entry, 'coding');
            const useReview = isKeyEnabledForProfile(entry, 'review');
            const useChat = isKeyEnabledForProfile(entry, 'chat');
            const useRoadmap = isKeyEnabledForProfile(entry, 'roadmap');
            const useImage = entry.useForImage === true;
            const imageOnly = isKeyImageOnly(entry);

            return (
              <div
                key={entry.id}
                className={`py-3.5 px-1 space-y-2.5 transition-opacity duration-200 ${
                  entry.enabled !== false ? '' : 'opacity-55'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {/* Priority order controls */}
                    <div className="flex flex-col items-center justify-center shrink-0 border-l border-zinc-200 dark:border-white/[0.08] pl-2.5 gap-0.5">
                      <button
                        type="button"
                        disabled={realIndex <= 0}
                        onClick={() => handleMove(entry.id, -1)}
                        title="افزایش اولویت"
                        className="p-1 rounded text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-25 cursor-pointer transition-colors duration-200"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <span className="text-[10.5px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {realIndex + 1}
                      </span>
                      <button
                        type="button"
                        disabled={realIndex >= pool.length - 1}
                        onClick={() => handleMove(entry.id, 1)}
                        title="کاهش اولویت"
                        className="p-1 rounded text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-25 cursor-pointer transition-colors duration-200"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-[12.5px] font-semibold text-zinc-950 dark:text-zinc-100 truncate">
                        {entry.label}
                      </span>
                      <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                        · {getPoolBadgeLabel(entry)}
                      </span>
                      {entry.model && (
                        <span dir="ltr" className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate max-w-[200px]">
                          {entry.model}
                        </span>
                      )}
                      {entry.discoveredModels && entry.discoveredModels.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedModelsId((prev) => (prev === entry.id ? null : entry.id))
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 cursor-pointer hover:underline"
                          title="نمایش و انتخاب از فهرست مدل‌های کشف‌شده"
                        >
                          <span>
                            · {(entry.totalModelsCount || entry.discoveredModels.length).toLocaleString('fa-IR')} مدل
                            {entry.freeModels && entry.freeModels.length > 0
                              ? ` (${entry.freeModels.length.toLocaleString('fa-IR')} رایگان)`
                              : ''}
                          </span>
                          <ChevronDown
                            className={`w-3 h-3 transition-transform duration-200 ${
                              expandedModelsId === entry.id ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      )}
                      {imageOnly && (
                        <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                          · فقط عکس
                        </span>
                      )}
                    </div>

                    <div dir="ltr" className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500 truncate">
                      {revealed ? entry.apiKey : maskApiKey(entry.apiKey)}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={useCoding}
                          onChange={() => handleToggleField(entry.id, 'useForCoding')}
                          className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
                        />
                        <span>کد ادیتور</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={useReview}
                          onChange={() => handleToggleField(entry.id, 'useForReview')}
                          className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
                        />
                        <span>نقد و بررسی</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={useChat}
                          onChange={() => handleToggleField(entry.id, 'useForChat')}
                          className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
                        />
                        <span>چت AI</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={useRoadmap}
                          onChange={() => handleToggleField(entry.id, 'useForRoadmap')}
                          className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
                        />
                        <span>نقشه‌سازی</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={useImage}
                          onChange={() => handleToggleField(entry.id, 'useForImage')}
                          className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
                        />
                        <span>تولید عکس</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => handleSetImageOnly(entry.id)}
                        className={`text-[11px] font-medium cursor-pointer transition-colors duration-200 hover:underline ${
                          imageOnly
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                        }`}
                      >
                        {imageOnly ? 'بازگرداندن به همه‌کاره' : 'فقط تولید عکس'}
                      </button>
                    </div>
                  </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    {(entry.provider === 'custom' || entry.provider === 'openai') && (
                      <button
                        type="button"
                        disabled={syncingId === entry.id || pruningId === entry.id || isTesting || testingAll}
                        onClick={() => void handleSyncModels(entry)}
                        title="کشف و همگام‌سازی تمام مدل‌های سرویس"
                        aria-label={`همگام‌سازی مدل‌های ${entry.label}`}
                        className="inline-flex items-center gap-1 min-h-[38px] sm:min-h-[30px] px-2.5 rounded-md text-[11px] font-medium cursor-pointer border border-zinc-200 dark:border-white/[0.08] bg-transparent text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.05] disabled:opacity-50 transition-colors duration-200"
                      >
                        <RefreshCw
                          className={`w-3 h-3 text-zinc-400 ${
                            syncingId === entry.id ? 'animate-spin' : ''
                          }`}
                        />
                        <span className="hidden sm:inline">مدل‌ها</span>
                      </button>
                    )}
                    {(entry.provider === 'custom' || entry.provider === 'openai') &&
                      entry.discoveredModels &&
                      entry.discoveredModels.length > 0 && (
                        <button
                          type="button"
                          disabled={pruningId === entry.id || syncingId === entry.id || isTesting || testingAll}
                          onClick={() => void handlePruneModels(entry)}
                          title="تست همه مدل‌ها، نگهداری فقط سالم‌ها و حذف خراب‌ها"
                          aria-label={`پاکسازی مدل‌های خراب ${entry.label}`}
                          className="inline-flex items-center gap-1 min-h-[38px] sm:min-h-[30px] px-2.5 rounded-md text-[11px] font-medium cursor-pointer border border-zinc-200 dark:border-white/[0.08] bg-transparent text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.05] disabled:opacity-50 transition-colors duration-200"
                        >
                          {pruningId === entry.id ? (
                            <Loader2 className="w-3 h-3 animate-spin text-zinc-400" />
                          ) : (
                            <Scissors className="w-3 h-3 text-zinc-400" />
                          )}
                          <span className="hidden sm:inline">پاکسازی</span>
                        </button>
                      )}
                    <button
                      type="button"
                      disabled={isTesting}
                      onClick={() => void handleTestPoolKey(entry)}
                      className="inline-flex items-center gap-1 min-h-[38px] sm:min-h-[30px] px-2.5 rounded-md text-[11px] font-medium cursor-pointer border border-zinc-200 dark:border-white/[0.08] bg-transparent text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.05] disabled:opacity-50 transition-colors duration-200"
                    >
                      {isTesting ? (
                        <Loader2 className="w-3 h-3 animate-spin text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Activity className="w-3 h-3 text-zinc-400" />
                      )}
                      <span className="hidden sm:inline">تست</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIds((prev) => ({ ...prev, [entry.id]: !prev[entry.id] }))
                      }
                      aria-label={revealed ? 'مخفی کردن کلید' : 'نمایش کلید'}
                      className="w-9 h-9 sm:w-7 sm:h-7 inline-flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer transition-colors duration-200"
                    >
                      {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleField(entry.id, 'enabled')}
                      className={`min-h-[38px] sm:min-h-[30px] px-2.5 rounded-md text-[11px] font-medium cursor-pointer border transition-colors duration-200 ${
                        entry.enabled !== false
                          ? 'border-emerald-600/30 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 hover:bg-zinc-50 dark:hover:bg-white/[0.04]'
                          : 'border-zinc-200 dark:border-white/[0.08] text-zinc-500'
                      }`}
                    >
                      {entry.enabled !== false ? 'فعال' : 'خاموش'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(entry.id)}
                      aria-label={`حذف ${entry.label}`}
                      className="w-9 h-9 sm:w-7 sm:h-7 inline-flex items-center justify-center rounded-md text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer transition-colors duration-200"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {status && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] leading-5 pt-1">
                    <span
                      className={
                        status.ok
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {status.text}
                    </span>
                    {pruneUndoEntry?.id === entry.id && (
                      <button
                        type="button"
                        onClick={() => {
                          updatePoolEntry(entry.id, pruneUndoEntry.prev);
                          setPruneUndoEntry(null);
                          setTestStatuses((prev) => ({
                            ...prev,
                            [entry.id]: {
                              ok: true,
                              text: 'فهرست قبلی مدل‌ها بازگردانی شد.',
                            },
                          }));
                        }}
                        className="inline-flex items-center gap-1 min-h-[34px] sm:min-h-[26px] px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.08] text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.05] cursor-pointer shrink-0 transition-colors duration-200"
                      >
                        <RotateCcw className="w-3 h-3 text-zinc-400" />
                        <span>بازگردانی</span>
                      </button>
                    )}
                  </div>
                )}

                {expandedModelsId === entry.id &&
                  entry.discoveredModels &&
                  entry.discoveredModels.length > 0 && (
                    <div className="pt-3 border-t border-zinc-200 dark:border-white/[0.08]">
                      <DiscoveredModelPicker
                        models={entry.discoveredModels}
                        freeModels={entry.freeModels}
                        totalCount={entry.totalModelsCount}
                        selectedModel={entry.model || ''}
                        onSelect={(selectedModel) => {
                          updatePoolEntry(entry.id, { model: selectedModel });
                          setTestStatuses((prev) => ({
                            ...prev,
                            [entry.id]: {
                              ok: true,
                              text: `مدل «${selectedModel}» انتخاب و ذخیره شد. برای بررسی اتصال روی دکمه تست بزنید.`,
                            },
                          }));
                        }}
                      />
                    </div>
                  )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add new key form (clean hairline top section, zero nested box) */}
      <form
        onSubmit={handleAddKey}
        className="pt-5 border-t border-zinc-200 dark:border-white/[0.08] space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="نام نمایشی (مثلاً: Gemini حساب دوم یا Groq)"
            className="min-h-[44px] sm:min-h-[38px] rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#09090b] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 transition-colors duration-200 focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500/60"
          />
          <select
            value={optionId}
            onChange={(e) => {
              const nextId = e.target.value as PoolOptionId;
              setOptionId(nextId);
              const meta = POOL_PROVIDERS.find((p) => p.id === nextId);
              if (meta) {
                setModel('');
                setBaseUrl(meta.defaultBaseUrl);
              }
            }}
            aria-label="انتخاب سرویس"
            className="min-h-[44px] sm:min-h-[38px] rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#09090b] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 transition-colors duration-200 focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500/60"
          >
            {POOL_PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[1.3fr_0.9fr] gap-2.5">
          <div className="relative">
            <input
              dir="ltr"
              type={showNewKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              value={apiKey}
              onChange={(e) => handleKeyInput(e.target.value)}
              placeholder={selectedMeta.placeholder}
              className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#09090b] pl-12 sm:pl-9 pr-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 transition-colors duration-200 focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500/60"
            />
            <button
              type="button"
              onClick={() => setShowNewKey((v) => !v)}
              aria-label={showNewKey ? 'مخفی کردن' : 'نمایش'}
              className="absolute left-0.5 sm:left-2 top-1/2 -translate-y-1/2 w-11 h-11 sm:w-8 sm:h-8 inline-flex items-center justify-center text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 cursor-pointer"
            >
              {showNewKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
          <input
            dir="ltr"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={selectedMeta.defaultModel}
            aria-label="نام مدل (اختیاری)"
            className="min-h-[44px] sm:min-h-[38px] rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#09090b] px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 transition-colors duration-200 focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500/60"
          />
        </div>

        {selectedMeta.showBaseUrl && (
          <input
            dir="ltr"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.example.com/v1"
            className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#09090b] px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 transition-colors duration-200 focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500/60"
          />
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11.5px] pt-0.5 text-zinc-600 dark:text-zinc-400">
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={newUseForCoding}
              onChange={(e) => setNewUseForCoding(e.target.checked)}
              className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
            />
            <span>کد ادیتور</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={newUseForReview}
              onChange={(e) => setNewUseForReview(e.target.checked)}
              className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
            />
            <span>نقد و بررسی</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={newUseForChat}
              onChange={(e) => {
                setNewUseForChat(e.target.checked);
              }}
              className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
            />
            <span>چت AI</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={newUseForRoadmap}
              onChange={(e) => setNewUseForRoadmap(e.target.checked)}
              className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
            />
            <span>نقشه‌سازی</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={newUseForImage}
              onChange={(e) => {
                const checked = e.target.checked;
                setNewUseForImage(checked);
                if (checked) {
                  setNewUseForCoding(false);
                  setNewUseForReview(false);
                  setNewUseForChat(false);
                  setNewUseForRoadmap(false);
                } else if (
                  !newUseForCoding &&
                  !newUseForReview &&
                  !newUseForChat &&
                  !newUseForRoadmap
                ) {
                  setNewUseForCoding(true);
                  setNewUseForReview(true);
                  setNewUseForChat(true);
                  setNewUseForRoadmap(true);
                }
              }}
              className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
            />
            <span>تولید عکس</span>
          </label>
          <button
            type="button"
            onClick={() => {
              const nextImageOnly =
                newUseForImage &&
                !newUseForCoding &&
                !newUseForReview &&
                !newUseForChat &&
                !newUseForRoadmap;
              if (nextImageOnly) {
                setNewUseForCoding(true);
                setNewUseForReview(true);
                setNewUseForChat(true);
                setNewUseForRoadmap(true);
              } else {
                setNewUseForCoding(false);
                setNewUseForReview(false);
                setNewUseForChat(false);
                setNewUseForRoadmap(false);
                setNewUseForImage(true);
              }
            }}
            className={`min-h-[44px] sm:min-h-0 px-1 inline-flex items-center text-[11px] font-medium cursor-pointer transition-colors duration-200 hover:underline ${
              newUseForImage &&
              !newUseForCoding &&
              !newUseForReview &&
              !newUseForChat &&
              !newUseForRoadmap
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            فقط تولید عکس
          </button>
        </div>

        {error && <p className="text-[11.5px] text-rose-600 dark:text-rose-400">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="inline-flex items-center gap-1.5 text-[11.5px] text-zinc-400 dark:text-zinc-500">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>بدون محدودیت تعداد کلید · تشخیص خودکار سرویس از پیشوند کلید</span>
          </span>
          <button
            type="submit"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-4 rounded-lg bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors duration-200"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>افزودن به استخر</span>
          </button>
        </div>
      </form>
    </section>
  );
}

