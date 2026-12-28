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
    <section className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] p-3.5 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-white/[0.08]">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <h2 className="text-[13px] sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
              استخر نامحدود کلیدها و اولویت‌بندی چند هوش مصنوعی
            </h2>
          </div>
          <p className="text-[11.5px] sm:text-xs text-slate-500 dark:text-slate-400 leading-5">
            هر تعداد کلید API اضافه کن و ترتیب اولویت (۱، ۲، ۳...) را مشخص کن؛ کلیدهای کند یا خطادار موقتاً به‌صورت خودکار رد می‌شوند تا پاسخ‌ها همیشه سریع و یکدست بمانند.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
          <button
            type="button"
            aria-expanded={showGuide}
            onClick={() => setShowGuide((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] hover:border-[#00d294]/40 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <span>راهنمای چند کلید</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform shrink-0 ${showGuide ? 'rotate-180' : ''}`}
            />
          </button>
          {counts.active >= 2 && (
            <button
              type="button"
              disabled={testingAll || Boolean(testingId)}
              onClick={() => void handleTestAllKeys()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-500/35 dark:border-[#00d294]/35 bg-white dark:bg-[#09090b] hover:bg-emerald-50 dark:hover:bg-[#00d294]/10 text-[11px] font-semibold text-emerald-700 dark:text-[#00d294] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {testingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Activity className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>تست همه</span>
            </button>
          )}
        </div>
      </div>

      {/* Summary counters (tabular-nums, flat divider layout) */}
      <div className="grid grid-cols-3 sm:grid-cols-6 divide-x divide-x-reverse divide-slate-200 dark:divide-white/[0.08] rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/50 dark:bg-[#09090b]/45 text-center">
        <div className="py-2 px-1.5">
          <div className="text-[10px] text-slate-500 dark:text-slate-400">کل فعال</div>
          <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-100">
            {counts.active}
            <span className="text-[10.5px] font-normal text-slate-400">/{counts.total}</span>
          </div>
        </div>
        <div className="py-2 px-1.5">
          <div className="text-[10px] text-slate-500 dark:text-slate-400">کد ادیتور</div>
          <div className="text-sm font-bold font-mono tabular-nums text-emerald-700 dark:text-[#00d294]">
            {counts.coding}
          </div>
        </div>
        <div className="py-2 px-1.5">
          <div className="text-[10px] text-slate-500 dark:text-slate-400">نقد و بررسی</div>
          <div className="text-sm font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            {counts.review}
          </div>
        </div>
        <div className="py-2 px-1.5 border-t sm:border-t-0 border-slate-200 dark:border-white/[0.08]">
          <div className="text-[10px] text-slate-500 dark:text-slate-400">چت AI</div>
          <div className="text-sm font-bold font-mono tabular-nums text-sky-600 dark:text-sky-400">
            {counts.chat}
          </div>
        </div>
        <div className="py-2 px-1.5 border-t sm:border-t-0 border-slate-200 dark:border-white/[0.08]">
          <div className="text-[10px] text-slate-500 dark:text-slate-400">نقشه‌سازی</div>
          <div className="text-sm font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
            {counts.roadmap}
          </div>
        </div>
        <div className="py-2 px-1.5 border-t sm:border-t-0 border-slate-200 dark:border-white/[0.08]">
          <div className="text-[10px] text-slate-500 dark:text-slate-400">تولید عکس</div>
          <div className="text-sm font-bold font-mono tabular-nums text-pink-600 dark:text-pink-400">
            {counts.image}
          </div>
        </div>
      </div>

      {counts.image > 0 && (
        <p className="text-[11px] text-slate-600 dark:text-zinc-300 flex items-center gap-1.5 px-1">
          <ImageIcon className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400 shrink-0" />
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
          className={`rounded-xl border p-3 text-right transition-colors cursor-pointer space-y-1 ${
            codingMode === 'failover'
              ? 'border-emerald-500 dark:border-[#00d294]/50 bg-emerald-50/70 dark:bg-[#00d294]/10'
              : 'border-slate-200 dark:border-white/[0.08] bg-slate-50/40 dark:bg-[#09090b]/40 hover:bg-slate-100/70 dark:hover:bg-white/[0.04]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              اولویت‌بندی با جایگزینی خودکار
            </span>
            {codingMode === 'failover' && (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0" />
            )}
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-5">
            در گفتگوی ساده از یک کلید شروع می‌کند؛ در کدنویسی و کارهای حساس، کلیدهای تیک‌خورده را به ترتیب اولویت اجرا و در صورت محدودیت، فوری جایگزین می‌کند.
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleCodingModeChange('synthesize')}
          className={`rounded-xl border p-3 text-right transition-colors cursor-pointer space-y-1 ${
            codingMode === 'synthesize'
              ? 'border-emerald-500 dark:border-[#00d294]/50 bg-emerald-50/70 dark:bg-[#00d294]/10'
              : 'border-slate-200 dark:border-white/[0.08] bg-slate-50/40 dark:bg-[#09090b]/40 hover:bg-slate-100/70 dark:hover:bg-white/[0.04]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294]" />
              <span>همکاری همزمان چند AI برای کدنویسی و تحلیل‌های حساس</span>
            </span>
            {codingMode === 'synthesize' && (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0" />
            )}
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-5">
            در کد ادیتور، نقد و نقشه راه همزمان از چند کلید تیک‌خورده خروجی می‌گیرد و بهترین نسخه را ادغام می‌کند (در صورت خطا، کلید بعدی جایگزین می‌شود)؛ حتی با یک کلید هم بازبینی خودکار کد انجام می‌گیرد.
          </p>
        </button>
      </div>

      {/* Explicit parallel key count selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/50 dark:bg-[#09090b]/50 px-3 py-2">
        <div className="text-[11.5px] font-medium text-slate-700 dark:text-zinc-200">
          تعداد کلید همزمان در هر پاسخ (با جایگزینی خودکار هنگام لیمیت):
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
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
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-600 dark:bg-[#00d294] border-emerald-600 dark:border-[#00d294] text-white dark:text-[#09090b]'
                    : 'bg-white dark:bg-[#16171d] border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-zinc-300 hover:border-emerald-500/50'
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
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="جست‌وجو بین کلیدها (نام، مدل یا سرویس)..."
            className="w-full rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-50/60 dark:bg-[#09090b] pr-8 pl-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#00d294]"
          />
        </div>
      )}

      {/* Existing pool list */}
      {filteredPool.length > 0 && (
        <div className="space-y-2 max-h-[420px] overflow-y-auto pl-0.5">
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
                className={`rounded-xl border px-3 py-2.5 space-y-2 transition-colors ${
                  entry.enabled !== false
                    ? 'border-slate-200 dark:border-white/[0.1] bg-slate-50/60 dark:bg-[#09090b]/60'
                    : 'border-dashed border-slate-200 dark:border-white/[0.08] opacity-60'
                }`}
              >
                <div className="flex items-start sm:items-center justify-between gap-2.5">
                  {/* Priority order controls */}
                  <div className="flex flex-col items-center justify-center shrink-0 border-l border-slate-200 dark:border-white/[0.08] pl-2 gap-0.5">
                    <button
                      type="button"
                      disabled={realIndex <= 0}
                      onClick={() => handleMove(entry.id, -1)}
                      title="افزایش اولویت"
                      className="p-0.5 rounded text-slate-400 hover:text-emerald-600 dark:hover:text-[#00d294] disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                      {realIndex + 1}
                    </span>
                    <button
                      type="button"
                      disabled={realIndex >= pool.length - 1}
                      onClick={() => handleMove(entry.id, 1)}
                      title="کاهش اولویت"
                      className="p-0.5 rounded text-slate-400 hover:text-emerald-600 dark:hover:text-[#00d294] disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {entry.label}
                      </span>
                      <span className="text-[10.5px] font-mono text-emerald-700 dark:text-[#00d294]">
                        {getPoolBadgeLabel(entry)}
                      </span>
                      {entry.model && (
                        <span dir="ltr" className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                          {entry.model}
                        </span>
                      )}
                      {entry.discoveredModels && entry.discoveredModels.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedModelsId((prev) => (prev === entry.id ? null : entry.id))
                          }
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-medium cursor-pointer hover:bg-emerald-500/25 transition-colors"
                          title="نمایش و انتخاب از فهرست مدل‌های کشف‌شده"
                        >
                          <span>
                            {(entry.totalModelsCount || entry.discoveredModels.length).toLocaleString('fa-IR')} مدل
                            {entry.freeModels && entry.freeModels.length > 0
                              ? ` (${entry.freeModels.length.toLocaleString('fa-IR')} رایگان)`
                              : ''}
                          </span>
                          <ChevronDown
                            className={`w-2.5 h-2.5 transition-transform ${
                              expandedModelsId === entry.id ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      )}
                      {imageOnly && (
                        <span className="text-[10px] font-semibold text-pink-600 dark:text-pink-400">
                          · فقط عکس
                        </span>
                      )}
                    </div>

                    <div dir="ltr" className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {revealed ? entry.apiKey : maskApiKey(entry.apiKey)}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[10.5px]">
                      <label className="inline-flex items-center gap-1 cursor-pointer select-none text-slate-700 dark:text-zinc-300">
                        <input
                          type="checkbox"
                          checked={useCoding}
                          onChange={() => handleToggleField(entry.id, 'useForCoding')}
                          className="w-3.5 h-3.5 accent-[#00d294] rounded cursor-pointer"
                        />
                        <span>کد ادیتور</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer select-none text-slate-700 dark:text-zinc-300">
                        <input
                          type="checkbox"
                          checked={useReview}
                          onChange={() => handleToggleField(entry.id, 'useForReview')}
                          className="w-3.5 h-3.5 accent-amber-500 rounded cursor-pointer"
                        />
                        <span>نقد و بررسی</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer select-none text-slate-700 dark:text-zinc-300">
                        <input
                          type="checkbox"
                          checked={useChat}
                          onChange={() => handleToggleField(entry.id, 'useForChat')}
                          className="w-3.5 h-3.5 accent-sky-500 rounded cursor-pointer"
                        />
                        <span>چت AI</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer select-none text-slate-700 dark:text-zinc-300">
                        <input
                          type="checkbox"
                          checked={useRoadmap}
                          onChange={() => handleToggleField(entry.id, 'useForRoadmap')}
                          className="w-3.5 h-3.5 accent-indigo-500 rounded cursor-pointer"
                        />
                        <span>نقشه‌سازی</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer select-none text-pink-700 dark:text-pink-300 font-medium">
                        <input
                          type="checkbox"
                          checked={useImage}
                          onChange={() => handleToggleField(entry.id, 'useForImage')}
                          className="w-3.5 h-3.5 accent-pink-500 rounded cursor-pointer"
                        />
                        <span>تولید عکس</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => handleSetImageOnly(entry.id)}
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-medium cursor-pointer transition-colors ${
                          imageOnly
                            ? 'border-pink-500/50 bg-pink-500/10 text-pink-700 dark:text-pink-300'
                            : 'border-slate-200 dark:border-white/[0.1] text-slate-500 dark:text-zinc-400 hover:border-pink-400/50 hover:text-pink-600 dark:hover:text-pink-300'
                        }`}
                      >
                        {imageOnly ? 'بازگرداندن به همه‌کاره' : 'فقط تولید عکس'}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {(entry.provider === 'custom' || entry.provider === 'openai') && (
                      <button
                        type="button"
                        disabled={syncingId === entry.id || pruningId === entry.id || isTesting || testingAll}
                        onClick={() => void handleSyncModels(entry)}
                        title="کشف و همگام‌سازی تمام مدل‌های سرویس"
                        aria-label={`همگام‌سازی مدل‌های ${entry.label}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-medium cursor-pointer border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#18181b] text-zinc-700 dark:text-zinc-200 hover:border-[#00d294]/50 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 text-emerald-600 dark:text-[#00d294] ${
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
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-medium cursor-pointer border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#18181b] text-zinc-700 dark:text-zinc-200 hover:border-amber-500/50 disabled:opacity-50"
                        >
                          {pruningId === entry.id ? (
                            <Loader2 className="w-3 h-3 animate-spin text-amber-500" />
                          ) : (
                            <Scissors className="w-3 h-3 text-amber-500" />
                          )}
                          <span className="hidden sm:inline">پاکسازی</span>
                        </button>
                      )}
                    <button
                      type="button"
                      disabled={isTesting}
                      onClick={() => void handleTestPoolKey(entry)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-medium cursor-pointer border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#18181b] text-zinc-700 dark:text-zinc-200 hover:border-[#00d294]/50 disabled:opacity-50"
                    >
                      {isTesting ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Activity className="w-3 h-3 text-emerald-600 dark:text-[#00d294]" />
                      )}
                      <span className="hidden sm:inline">تست</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIds((prev) => ({ ...prev, [entry.id]: !prev[entry.id] }))
                      }
                      aria-label={revealed ? 'مخفی کردن کلید' : 'نمایش کلید'}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleField(entry.id, 'enabled')}
                      className={`px-2 py-1 rounded-md text-[10.5px] font-medium cursor-pointer border transition-colors ${
                        entry.enabled !== false
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-[#00d294]'
                          : 'border-slate-200 dark:border-white/[0.1] text-slate-500'
                      }`}
                    >
                      {entry.enabled !== false ? 'فعال' : 'خاموش'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(entry.id)}
                      aria-label={`حذف ${entry.label}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {status && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 text-[11px] leading-5 px-2.5 py-1.5 rounded-lg border ${
                      status.ok
                        ? 'border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300'
                        : 'border-red-300 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                    }`}
                  >
                    <span>{status.text}</span>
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
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-current/25 text-[10.5px] font-medium hover:bg-current/10 cursor-pointer shrink-0"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>بازگردانی</span>
                      </button>
                    )}
                  </div>
                )}

                {expandedModelsId === entry.id &&
                  entry.discoveredModels &&
                  entry.discoveredModels.length > 0 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-white/[0.08]">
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

      {/* Add new key form */}
      <form
        onSubmit={handleAddKey}
        className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/50 dark:bg-[#09090b]/45 p-3 space-y-2.5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="نام نمایشی (مثلاً: Gemini حساب دوم یا Groq)"
            className="rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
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
            className="rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
          >
            {POOL_PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[1.3fr_0.9fr] gap-2">
          <div className="relative">
            <input
              dir="ltr"
              type={showNewKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              value={apiKey}
              onChange={(e) => handleKeyInput(e.target.value)}
              placeholder={selectedMeta.placeholder}
              className="w-full rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] pl-9 pr-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
            <button
              type="button"
              onClick={() => setShowNewKey((v) => !v)}
              aria-label={showNewKey ? 'مخفی کردن' : 'نمایش'}
              className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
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
            className="rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
          />
        </div>

        {selectedMeta.showBaseUrl && (
          <input
            dir="ltr"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.example.com/v1"
            className="w-full rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
          />
        )}

        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11px] pt-0.5">
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-slate-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={newUseForCoding}
              onChange={(e) => setNewUseForCoding(e.target.checked)}
              className="w-3.5 h-3.5 accent-[#00d294] rounded cursor-pointer"
            />
            <span>کد ادیتور</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-slate-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={newUseForReview}
              onChange={(e) => setNewUseForReview(e.target.checked)}
              className="w-3.5 h-3.5 accent-amber-500 rounded cursor-pointer"
            />
            <span>نقد و بررسی</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-slate-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={newUseForChat}
              onChange={(e) => {
                setNewUseForChat(e.target.checked);
              }}
              className="w-3.5 h-3.5 accent-sky-500 rounded cursor-pointer"
            />
            <span>چت AI</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-slate-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={newUseForRoadmap}
              onChange={(e) => setNewUseForRoadmap(e.target.checked)}
              className="w-3.5 h-3.5 accent-indigo-500 rounded cursor-pointer"
            />
            <span>نقشه‌سازی</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-pink-700 dark:text-pink-300 font-medium">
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
              className="w-3.5 h-3.5 accent-pink-500 rounded cursor-pointer"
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
            className={`px-2 py-0.5 rounded border text-[10.5px] font-medium cursor-pointer transition-colors ${
              newUseForImage &&
              !newUseForCoding &&
              !newUseForReview &&
              !newUseForChat &&
              !newUseForRoadmap
                ? 'border-pink-500/50 bg-pink-500/10 text-pink-700 dark:text-pink-300'
                : 'border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-zinc-400 hover:border-pink-400/50'
            }`}
          >
            فقط تولید عکس
          </button>
        </div>

        {error && <p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <span>بدون محدودیت تعداد کلید · تشخیص خودکار سرویس از پیشوند کلید.</span>
          </span>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-white dark:text-[#09090b] text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>افزودن به استخر</span>
          </button>
        </div>
      </form>
    </section>
  );
}

