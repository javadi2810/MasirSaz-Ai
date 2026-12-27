import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { buildRepoContext, resolveSafeRepoDir } from '@/lib/server/gitService';
import { extractAIConfigFromRequest, parseJsonFromAI, runAIText } from '@/lib/server/aiService';
import { headersToRecord, jsonError } from '@/lib/server/http';
import { detectProjectStack } from '@/lib/server/stackDetector';
import { formatBackendAnalysisContext } from '@/lib/server/projectContext';
import type {
  LaunchGuideEnvVar,
  LaunchGuideSection,
  LaunchGuideSectionId,
  LaunchGuideStep,
  ProjectLaunchGuide,
} from '@/types';

export const runtime = 'nodejs';

const SECTION_ORDER: Array<{ id: LaunchGuideSectionId; fallbackTitle: string }> = [
  { id: 'localRun', fallbackTitle: 'اجرای پروژه روی کامپیوتر خودت' },
  { id: 'github', fallbackTitle: 'اتصال و آپلود روی گیت‌هاب' },
  { id: 'deploy', fallbackTitle: 'دپلوی و انتشار روی سرور (مثل Vercel)' },
  { id: 'goLive', fallbackTitle: 'جهانی‌کردن سایت، دامنه و SSL' },
  { id: 'backend', fallbackTitle: 'اتصال به بک‌اند، دیتابیس و API' },
  { id: 'media', fallbackTitle: 'ذخیره، اتصال و نمایش عکس و فیلم (در مقیاس بالا)' },
];

async function readTextIfExists(filePath: string, limit = 8000): Promise<string> {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    return raw.slice(0, limit);
  } catch {
    return '';
  }
}

function extractEnvVarNames(text: string): string[] {
  const names = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([A-Z][A-Z0-9_]{1,63})\s*=/);
    if (match) names.add(match[1]);
  }
  return Array.from(names).slice(0, 30);
}

function extractProcessEnvRefs(text: string): string[] {
  const names = new Set<string>();
  const re = /\b(?:process\.env|import\.meta\.env)\.([A-Z][A-Z0-9_]{1,63})\b/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match[1] !== 'NODE_ENV') names.add(match[1]);
  }
  return Array.from(names).slice(0, 30);
}

async function inspectRepoFacts(repoId?: string) {
  if (!repoId) {
    return {
      exists: false,
      packageJsonRaw: '',
      scripts: {} as Record<string, string>,
      hasGit: false,
      hasEnvExample: false,
      envVarNames: [] as string[],
      hasVercelConfig: false,
      hasNetlifyConfig: false,
      hasDockerfile: false,
    };
  }
  try {
    const repoDir = resolveSafeRepoDir(repoId);
    const packageJsonRaw = await readTextIfExists(path.join(repoDir, 'package.json'), 8000);
    let scripts: Record<string, string> = {};
    if (packageJsonRaw) {
      try {
        const parsed = JSON.parse(packageJsonRaw) as { scripts?: Record<string, string> };
        scripts = parsed.scripts && typeof parsed.scripts === 'object' ? parsed.scripts : {};
      } catch {
        scripts = {};
      }
    }
    const envExample =
      (await readTextIfExists(path.join(repoDir, '.env.example'), 6000)) ||
      (await readTextIfExists(path.join(repoDir, '.env.local.example'), 6000));
    const envVarNames = extractEnvVarNames(envExample);

    const checkExists = async (name: string) =>
      fs
        .access(path.join(repoDir, name))
        .then(() => true)
        .catch(() => false);

    return {
      exists: true,
      packageJsonRaw,
      scripts,
      hasGit: await checkExists('.git'),
      hasEnvExample: Boolean(envExample),
      envVarNames,
      hasVercelConfig: await checkExists('vercel.json'),
      hasNetlifyConfig: await checkExists('netlify.toml'),
      hasDockerfile: await checkExists('Dockerfile'),
    };
  } catch {
    return {
      exists: false,
      packageJsonRaw: '',
      scripts: {} as Record<string, string>,
      hasGit: false,
      hasEnvExample: false,
      envVarNames: [] as string[],
      hasVercelConfig: false,
      hasNetlifyConfig: false,
      hasDockerfile: false,
    };
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || 'پروژه').slice(0, 120);
    const repoId = typeof body?.repoId === 'string' && body.repoId.trim() ? body.repoId.trim() : undefined;
    const repoUrl = String(body?.repoUrl || '').slice(0, 300);
    const mainGoal = String(body?.mainGoal || '').slice(0, 6000);
    const codeReadyPercent = Math.max(0, Math.min(100, Number(body?.codeReadyPercent) || 0));
    const doneStagesCount = Math.max(0, Number(body?.doneStagesCount) || 0);
    const totalStagesCount = Math.max(0, Number(body?.totalStagesCount) || 0);
    const backendAnalysis = body?.backendAnalysis || null;
    const targetStackInput = Array.isArray(body?.targetStack)
      ? body.targetStack.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];

    const repoCtx = repoId
      ? await buildRepoContext(repoId, {
          queryText: 'package.json next.config vite.config vercel.json env api database backend server auth',
          deep: true,
          provider: config.provider,
          autoSync: false,
        })
      : { text: '', referencedFiles: [] as string[], missing: false };

    if (repoId && repoCtx.missing) {
      return NextResponse.json(
        {
          error: 'فایل‌های این ریپازیتوری روی سرور یافت نشد. لطفاً دوباره پروژه را باز یا کلون کنید.',
          repoMissing: true,
        },
        { status: 404 }
      );
    }

    const facts = await inspectRepoFacts(repoId);
    const envRefsFromCode = extractProcessEnvRefs(repoCtx.text);
    const allEnvNames = Array.from(new Set([...facts.envVarNames, ...envRefsFromCode])).slice(0, 25);

    const detectedStack = detectProjectStack({
      userText: [projectName, mainGoal, ...targetStackInput].join('\n'),
      repoText: `${facts.packageJsonRaw}\n${repoCtx.text}`,
      referencedFiles: repoCtx.referencedFiles,
      backendStack: Array.isArray(backendAnalysis?.stack) ? backendAnalysis.stack : undefined,
    });

    const backendCtx = backendAnalysis ? formatBackendAnalysisContext(backendAnalysis).slice(0, 3000) : '';

    const systemInstruction = `تو یک مهندس ارشد DevOps و مربی خیلی صبور و ساده برای افراد کاملاً مبتدی هستی.
مأموریت تو: **کدهای واقعی پروژه «${projectName}» را دقیق بررسی کنی** و یک راهنمای کامل، دقیق و قدم‌به‌قدم به فارسی ساده بنویسی که کاربر بعد از آماده شدن کدها دقیقاً بداند:
1. چطور پروژه را روی کامپیوتر خودش اجرا کند (\`localRun\`)
2. چطور پروژه را به گیت‌هاب وصل و آپلود کند (\`github\`)
3. چطور پروژه را روی Vercel یا بهترین پلتفرم رایگان متناسب با همین استک دپلوی کند (\`deploy\`)
4. چطور سایت را جهانی کند (دامنه اختصاصی، تنظیمات DNS، SSL رایگان، بررسی نهایی موبایل/دسکتاپ و سئو پایه) (\`goLive\`)
5. چطور به بک‌اند، دیتابیس، احراز هویت یا API وصل شود (\`backend\`) — **فقط بر اساس کد واقعی!** اگر پروژه کاملاً کلاینت‌ساید است و هیچ بک‌اندی ندارد، صریح و شفاف بگو «الان به بک‌اند نیازی نیست و همه چیز داخل مرورگر کار می‌کند» و کوتاه بگو اگر روزی خواست اضافه کند از چه سرویسی شروع کند.
6. چطور عکس‌ها، فایل‌ها و به‌خصوص **فیلم‌ها و سریال‌ها (حتی در مقیاس هزاران فایل)** را ذخیره، به سایت وصل و روان نمایش دهد (\`media\`):
   - با زبان خیلی ساده توضیح بده چرا **هرگز** نباید عکس/فیلم حجیم را داخل گیت‌هاب، پوشه کد یا مستقیم داخل دیتابیس گذاشت.
   - برای **عکس و پوستر**: سرویس‌های مناسب مثل Cloudflare R2 (بدون هزینه ترافیک خروجی)، S3 / آروان، Cloudinary یا Supabase Storage + بهینه‌سازی WebP/AVIF و lazy loading.
   - برای **هزاران فیلم و سریال / ویدیوی حجیم**: سرویس‌های استریم و VOD مثل Bunny Stream، Cloudflare Stream، آروان ویدیو، Mux یا Cloudflare R2 + CDN با فرمت استریم **HLS (\`.m3u8\`)** تا فیلم با کیفیت تطبیقی و بدون قطعی پخش شود و هزینه پهنای باند منفجر نشود.
   - چطور **فقط لینک (URL) و مشخصات** (عنوان، پوستر، مدت زمان، زیرنویس، کیفیت‌ها) را در دیتابیس ذخیره کند، آپلود امن را با Presigned/Signed URL به سایت وصل کند (بدون فشار به سرور اصلی سایت)، و در فرانت‌اند با تگ بهینه عکس، صفحه‌بندی/اسکرول بی‌نهایت (برای هزاران آیتم) و پلیر HLS (مثل \`hls.js\` یا Vidstack) نمایش دهد.
   - متغیرهای محیطی رایج لازم برای اتصال مدیا را فقط به شکل نام (بدون کلید جعلی) توضیح بده.

قوانین اکید:
- **هر دستور ترمینال (\`command\`) را دقیقاً مطابق \`package.json\` و استک واقعی پروژه بنویس** (هرگز دستور ساختگی یا اسکریپتی که وجود ندارد ننویس!).
- هیچ مقدار سکرت/کلید واقعی تولید نکن؛ فقط نام متغیر محیطی (مثل \`DATABASE_URL\`) و توضیح ساده که کاربر از کجا بگیرد.
- لحن بسیار ساده، دوستانه و قابل‌فهم برای کسی که **هیچ تجربه‌ای در ترمینال، گیت، دپلوی یا بک‌اند ندارد**! هر مرحله دقیقاً بگوید «کجا کلیک کنی» یا «چه دستوری را کپی و اجرا کنی».
- در \`sections\` دقیقاً این ۶ \`id\` را با همین ترتیب برگردان: \`localRun\`, \`github\`, \`deploy\`, \`goLive\`, \`backend\`, \`media\`.
- خروجی فقط یک JSON معتبر باشد (بدون توضیح اضافه بیرون از JSON):
{
  "readyLabel": "وضعیت کوتاه مثل: آماده اجرا و انتشار روی Vercel",
  "summary": "تحلیل شفاف فارسی از وضعیت واقعی کدهای الان پروژه (فریم‌ورک، وجود یا نبود بک‌اند، متغیرهای محیطی، و میزان آمادگی برای انتشار)",
  "hasBackend": false,
  "envVars": [
    {
      "name": "ENV_VAR_NAME",
      "description": "این متغیر چیه و کاربر دقیقاً از کجا باید بگیرتش",
      "required": true
    }
  ],
  "sections": [
    {
      "id": "localRun",
      "title": "اجرای پروژه روی کامپیوتر خودت",
      "summary": "توضیح ۱ جمله‌ای ساده",
      "needed": true,
      "statusLabel": "ضروری",
      "steps": [
        {
          "title": "عنوان کوتاه قدم",
          "detail": "توضیح خیلی ساده و دقیق به فارسی",
          "command": "npm install"
        }
      ],
      "tips": ["نکته کوتاه در صورت بروز خطای رایج"]
    }
  ]
}`;

    const userPrompt = [
      `نام پروژه: ${projectName}`,
      `پیشرفت مراحل نقشه راه: ${doneStagesCount}/${totalStagesCount} (${codeReadyPercent}%)`,
      mainGoal.trim() ? `هدف اصلی پروژه:\n${mainGoal.trim().slice(0, 2000)}` : '',
      detectedStack.length > 0 ? `استک واقعی تشخیص‌داده‌شده: ${detectedStack.join(', ')}` : '',
      repoUrl ? `آدرس گیت‌هاب متصل: ${repoUrl}` : 'آدرس گیت‌هاب متصل: ندارد (هنوز به گیت‌هاب وصل نشده)',
      `وضعیت واقعی فایل‌های پروژه:\n- ریپازیتوری روی دیسک: ${facts.exists ? 'بله' : 'خیر'}\n- پوشه .git دارد: ${facts.hasGit ? 'بله' : 'خیر'}\n- vercel.json: ${facts.hasVercelConfig ? 'بله' : 'خیر'}\n- netlify.toml: ${facts.hasNetlifyConfig ? 'بله' : 'خیر'}\n- Dockerfile: ${facts.hasDockerfile ? 'بله' : 'خیر'}\n- .env.example دارد: ${facts.hasEnvExample ? 'بله' : 'خیر'}\n- متغیرهای محیطی پیدا‌شده در فایل‌ها/کد: ${allEnvNames.length > 0 ? allEnvNames.join(', ') : 'هیچ متغیر محیطی پیدا نشد'}`,
      Object.keys(facts.scripts).length > 0
        ? `اسکریپت‌های واقعی package.json:\n${JSON.stringify(facts.scripts, null, 2)}`
        : 'اسکریپت package.json: یافت نشد (ممکن است استاتیک HTML یا هنوز ساخته‌نشده باشد)',
      backendCtx ? `نتیجه بررسی قبلی بک‌اند:\n${backendCtx}` : '',
      repoCtx.text ? `ساختار و کدهای واقعی پروژه روی دیسک:\n${repoCtx.text.slice(0, 18000)}` : 'هنوز کدی روی دیسک موجود نیست؛ راهنمای استاندارد بر اساس هدف و استک بده.',
    ]
      .filter(Boolean)
      .join('\n\n==================\n\n');

    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [{ role: 'user', content: userPrompt }],
      jsonMode: true,
    });

    const parsed = parseJsonFromAI<{
      readyLabel?: string;
      summary?: string;
      hasBackend?: boolean;
      envVars?: Array<Partial<LaunchGuideEnvVar>>;
      sections?: Array<Partial<LaunchGuideSection>>;
    }>(raw);

    const rawSections = Array.isArray(parsed?.sections) ? parsed.sections : [];
    const byId = new Map<string, Partial<LaunchGuideSection>>();
    for (const s of rawSections) {
      if (s && typeof s.id === 'string') byId.set(s.id.trim(), s);
    }

    const sanitizeSteps = (steps: unknown): LaunchGuideStep[] => {
      if (!Array.isArray(steps)) return [];
      return steps
        .map((st) => {
          if (!st || typeof st !== 'object') return null;
          const obj = st as { title?: unknown; detail?: unknown; command?: unknown };
          const title = String(obj.title ?? '').trim();
          const detail = String(obj.detail ?? '').trim();
          const command = typeof obj.command === 'string' && obj.command.trim() ? obj.command.trim() : undefined;
          if (!title && !detail) return null;
          return { title: title || 'مرحله', detail, ...(command ? { command } : {}) };
        })
        .filter((x): x is LaunchGuideStep => Boolean(x))
        .slice(0, 12);
    };

    const sections: LaunchGuideSection[] = SECTION_ORDER.map(({ id, fallbackTitle }) => {
      const found = byId.get(id);
      const tips = Array.isArray(found?.tips)
        ? found!.tips.map((t) => String(t ?? '').trim()).filter(Boolean).slice(0, 6)
        : undefined;
      return {
        id,
        title: typeof found?.title === 'string' && found.title.trim() ? found.title.trim() : fallbackTitle,
        summary: typeof found?.summary === 'string' ? found.summary.trim() : '',
        needed: found?.needed !== undefined ? Boolean(found.needed) : true,
        statusLabel:
          typeof found?.statusLabel === 'string' && found.statusLabel.trim()
            ? found.statusLabel.trim()
            : found?.needed === false
            ? 'فعلاً لازم نیست'
            : 'توصیه‌شده',
        steps: sanitizeSteps(found?.steps),
        ...(tips && tips.length > 0 ? { tips } : {}),
      };
    });

    const envVars: LaunchGuideEnvVar[] = Array.isArray(parsed?.envVars)
      ? parsed.envVars
          .map((ev) => ({
            name: String(ev?.name || '').trim().slice(0, 80),
            description: String(ev?.description || '').trim().slice(0, 300),
            required: ev?.required !== false,
          }))
          .filter((ev) => Boolean(ev.name))
          .slice(0, 25)
      : allEnvNames.map((name) => ({
          name,
          description: 'در فایل .env.local و تنظیمات هاست/Vercel مقدار واقعی آن را وارد کن.',
          required: true,
        }));

    const launchGuide: ProjectLaunchGuide = {
      readyLabel:
        typeof parsed?.readyLabel === 'string' && parsed.readyLabel.trim()
          ? parsed.readyLabel.trim()
          : 'راهنمای اجرا و انتشار آماده شد',
      summary:
        typeof parsed?.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim()
          : 'کدهای پروژه بررسی شد و مراحل اجرا، اتصال به گیت‌هاب، دپلوی و بک‌اند در زیر آورده شده است.',
      stack: detectedStack,
      hasBackend: Boolean(parsed?.hasBackend),
      envVars,
      sections,
      codeReadyPercent,
      referencedFiles: repoCtx.referencedFiles.slice(0, 30),
      generatedAt: new Date().toISOString(),
    };

    return NextResponse.json({ launchGuide });
  } catch (err) {
    return jsonError(400, err);
  }
}
