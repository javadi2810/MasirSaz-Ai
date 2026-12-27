import type { EditorSkillCategory, EditorSkillItem } from '@/types';

export interface PresetEditorSkill {
  id: string;
  name: string;
  repoSlug: string;
  repoUrl: string;
  category: EditorSkillCategory;
  shortTag: string;
  description: string;
  instructions: string;
}

export const SKILL_CATEGORY_LABELS: Record<EditorSkillCategory, string> = {
  design_system: 'سیستم طراحی',
  anti_slop: 'ضد کلیشه AI',
  components: 'کامپوننت و الگو',
  illustration: 'گرافیک و SVG',
  code_quality: 'کیفیت کد',
  custom: 'سفارشی',
};

export const PRESET_EDITOR_SKILLS: PresetEditorSkill[] = [
  {
    id: 'preset_meta_astryx',
    name: 'Astryx (Meta)',
    repoSlug: 'meta/astryx',
    repoUrl: 'https://github.com/meta/astryx',
    category: 'design_system',
    shortTag: 'Design System',
    description:
      'سیستم طراحی متن‌باز React از متا (بیش از ۱۵۰ کامپوننت دسترس‌پذیر، تم‌گذاری با CSS custom properties، دارک‌مود استاندارد و سازگار با CLI/MCP).',
    instructions: [
      'Use CSS custom properties for semantic surface/text/border/accent tokens so light and dark themes switch without React re-render overhead.',
      'Build accessible React primitives with complete keyboard navigation, ARIA attributes, visible focus-visible rings, and strict WCAG AA contrast.',
      'Keep styling decoupled from rigid build plugins; produce clean composable components and page templates with predictable spacing and size scales.',
    ].join('\n'),
  },
  {
    id: 'preset_nutlope_hallmark',
    name: 'Hallmark (Nutlope)',
    repoSlug: 'Nutlope/hallmark',
    repoUrl: 'https://github.com/Nutlope/hallmark',
    category: 'anti_slop',
    shortTag: 'Anti-AI-Slop',
    description:
      'اسکیل ضد طراحی‌های کلیشه‌ای هوش مصنوعی برای بازطراحی، ممیزی و ساخت رابط‌های کاربری منحصربه‌فرد با ساختار و تم مشخص.',
    instructions: [
      'Avoid generic AI aesthetics: no purple/neon gradient spam, no badge sandwiches, no repetitive rounded-2xl translucent cards inside cards.',
      'Choose a single intentional visual direction, deliberate typography hierarchy, restrained 60-30-10 color budget, and strong whitespace rhythm.',
      'Before finalizing UI code, audit layout overflow, single-line controls, contrast, and alignment so every screen feels crafted by a human designer.',
    ].join('\n'),
  },
  {
    id: 'preset_lucasmarkes_hairline',
    name: 'Hairline (lucasmarkes)',
    repoSlug: 'lucasmarkes/hairline',
    repoUrl: 'https://github.com/lucasmarkes/hairline',
    category: 'illustration',
    shortTag: 'Interactive SVG',
    description:
      'کتابخانه بدون وابستگی از فیگورهای خطی SVG ایزومتریک واکنش‌پذیر به نشانگر و اسکیل همراه آن برای React و DOM.',
    instructions: [
      'When lightweight visual accents or diagrams are needed, prefer crisp zero-dependency inline SVG linework over heavy Canvas/WebGL bundles.',
      'Use thin hairline strokes, subtle pointer/hover parallax via transform/opacity only, and clean responsive viewBox scaling.',
      'Respect prefers-reduced-motion and keep SVG markup semantic, accessible (aria-hidden when decorative), and theme-aware via currentColor.',
    ].join('\n'),
  },
  {
    id: 'preset_serafimcloud_21st',
    name: '21st (serafimcloud)',
    repoSlug: 'serafimcloud/21st',
    repoUrl: 'https://github.com/serafimcloud/21st',
    category: 'components',
    shortTag: 'UI Registry',
    description:
      'رجیستری کامپوننت‌های Tailwind/React برای مهندسان طراحی و الگوی اتصال MCP به ادیتور جهت تولید رابط‌های مدرن و واقعی.',
    instructions: [
      'Structure React + Tailwind components cleanly like a reusable registry: minimal required props, sensible defaults, and full TypeScript types.',
      'Compose interfaces from proven modern patterns (crisp hairline borders, subtle interactive states, accessible modals/tabs/command bars).',
      'Avoid monolithic JSX files; keep reusable UI primitives focused, self-contained, and cleanly separated from data-fetching logic.',
    ].join('\n'),
  },
  {
    id: 'preset_heydamir_unslop',
    name: 'Unslop (heydamir)',
    repoSlug: 'heydamir/unslop',
    repoUrl: 'https://github.com/heydamir/unslop',
    category: 'anti_slop',
    shortTag: 'Redline Review',
    description:
      'اسکیل بازبینی چندمرحله‌ای برای تبدیل رابط‌های جنریک و شلوغ هوش مصنوعی به طراحی‌های تمیز، سنجیده و حرفه‌ای.',
    instructions: [
      'Run a redline polish pass: remove random glow effects, unnecessary emojis, thick colored left accent stripes, and cluttered status dots.',
      'Tighten copy into clear, natural human prose; eliminate fake telemetry, placeholder jargon, and redundant nested wrappers.',
      'Ensure optical balance, consistent border radius math, crisp 1px structural dividers, and calm purposeful motion (<= 200ms).',
    ].join('\n'),
  },
];

export function normalizeSkillRepoSlug(input: string): string | null {
  const trimmed = String(input || '').trim();
  if (!trimmed) return null;

  // Support owner/repo shorthand directly
  const shortMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (shortMatch) {
    const owner = shortMatch[1];
    const repo = shortMatch[2].replace(/\.git$/i, '');
    if (owner && repo && owner !== '..' && repo !== '..') {
      return `${owner}/${repo}`;
    }
    return null;
  }

  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (parsed.hostname.toLowerCase() !== 'github.com' && parsed.hostname.toLowerCase() !== 'www.github.com') {
      return null;
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 2) return null;
    const owner = segments[0];
    const repo = segments[1].replace(/\.git$/i, '');
    if (
      !/^[A-Za-z0-9_.-]+$/.test(owner) ||
      !/^[A-Za-z0-9_.-]+$/.test(repo) ||
      owner === '..' ||
      repo === '..'
    ) {
      return null;
    }
    return `${owner}/${repo}`;
  } catch {
    return null;
  }
}

export function buildPresetSkillItem(
  preset: PresetEditorSkill,
  override?: Partial<Pick<EditorSkillItem, 'description' | 'instructions' | 'syncedAt' | 'syncedFiles'>>
): EditorSkillItem {
  return {
    id: preset.id,
    name: preset.name,
    repoSlug: preset.repoSlug,
    repoUrl: preset.repoUrl,
    category: preset.category,
    sourceType: 'preset',
    description: override?.description?.trim() || preset.description,
    instructions: override?.instructions?.trim() || preset.instructions,
    enabled: true,
    installedAt: new Date().toISOString(),
    syncedAt: override?.syncedAt,
    syncedFiles: override?.syncedFiles,
  };
}

export function makeCustomSkillId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return `skill_${slug || 'custom'}_${Date.now().toString(36)}`;
}

const MAX_SKILLS_IN_PROMPT = 60;
const MAX_SKILL_CHARS_EACH = 16_000;
const MAX_TOTAL_SKILLS_CHARS = 80_000;

export function getEnabledEditorSkills(skills?: EditorSkillItem[]): EditorSkillItem[] {
  if (!Array.isArray(skills)) return [];
  return skills
    .filter(
      (s) =>
        s &&
        typeof s === 'object' &&
        s.enabled === true &&
        typeof s.name === 'string' &&
        s.name.trim().length > 0 &&
        typeof s.instructions === 'string' &&
        s.instructions.trim().length > 0
    )
    .slice(0, MAX_SKILLS_IN_PROMPT);
}

export function formatEditorSkillsContext(skills?: EditorSkillItem[]): {
  text: string;
  activeSkillNames: string[];
} {
  const enabled = getEnabledEditorSkills(skills);
  if (enabled.length === 0) {
    return { text: '', activeSkillNames: [] };
  }

  const sections: string[] = [];
  const activeSkillNames: string[] = [];
  let usedChars = 0;

  for (const skill of enabled) {
    const cleanName = skill.name.trim().slice(0, 80);
    const refLabel = skill.repoSlug ? ` (${skill.repoSlug})` : '';
    const trimmedInstr = skill.instructions.trim().slice(0, MAX_SKILL_CHARS_EACH);
    const block = `### ${cleanName}${refLabel}\n${trimmedInstr}`;
    if (usedChars + block.length > MAX_TOTAL_SKILLS_CHARS) break;
    sections.push(block);
    activeSkillNames.push(cleanName);
    usedChars += block.length;
  }

  if (sections.length === 0) {
    return { text: '', activeSkillNames: [] };
  }

  return {
    text: [
      'اسکیل‌ها و استانداردهای فعال متصل‌شده به AI Code Editor (حتماً در تولید، طراحی UI و بازبینی کد رعایت کن):',
      ...sections,
    ].join('\n\n'),
    activeSkillNames,
  };
}
