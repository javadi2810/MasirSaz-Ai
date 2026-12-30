export interface ScaffoldEdit {
  path: string;
  summary: string;
  content: string;
}

export type DetectedFramework = 'nextjs' | 'vite' | 'node' | 'static';

export interface ScaffoldResult {
  framework: DetectedFramework;
  edits: ScaffoldEdit[];
  addedFiles: string[];
  fixedFiles: string[];
}

const DEFAULT_GITIGNORE = `# Dependencies
node_modules/
.pnp
.pnp.js

# Build outputs
.next/
out/
dist/
build/
coverage/
.turbo/
.vercel/

# Environment & secrets
.env
.env.local
.env.*.local
!.env.example
!.env.local.example

# Misc & logs
.DS_Store
Thumbs.db
*.pem
*.log
npm-debug.log*
yarn-debug.log*
yarn-error.log*
pnpm-debug.log*

# TypeScript
*.tsbuildinfo
next-env.d.ts
`;

const CLIENT_HOOK_RE =
  /\b(useState|useEffect|useRef|useMemo|useCallback|useReducer|useContext|useLayoutEffect|createContext)\b/;
const CLIENT_EVENT_RE =
  /\b(onClick|onChange|onSubmit|onInput|onKeyDown|onKeyUp|onFocus|onBlur|onMouseEnter|onMouseLeave)\s*=/;
const CLIENT_MOTION_RE = /from\s+['"](?:framer-motion|motion\/react)['"]/;
const SERVER_EXPORT_RE = /export\s+(?:const\s+metadata|async\s+function\s+generateMetadata|const\s+dynamic|const\s+revalidate)/;

function parsePackageJson(raw?: string): {
  name?: string;
  version?: string;
  type?: string;
  private?: boolean;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  [key: string]: unknown;
} | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function getMajorVersion(range?: string): number | null {
  if (!range) return null;
  const m = String(range).match(/(\d+)/);
  return m ? Number(m[1]) : null;
}

function normalizeRel(p: string): string {
  return String(p || '')
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '')
    .replace(/^\/+/, '')
    .trim();
}

/**
 * Pure, deterministic post-processor for AI-generated edits:
 * Ensures React / Vite / Next.js projects always contain runnable infrastructure
 * (.gitignore, package.json scripts/deps, tsconfig.json, next.config.mjs / vite.config.ts,
 * postcss.config.mjs, tailwind.config.js when v3, index.html for Vite, vite-env.d.ts),
 * fixes Tailwind v3/v4 CSS syntax mismatches, and adds "use client" on interactive
 * Next.js App Router components so generated apps actually install and run.
 */
export function ensureRunnableProjectFiles(params: {
  edits: ScaffoldEdit[];
  existingPaths?: string[];
  existingPackageJson?: string;
  projectName?: string;
}): ScaffoldResult {
  const edits: ScaffoldEdit[] = params.edits.map((e) => ({
    ...e,
    path: normalizeRel(e.path),
  }));
  const editMap = new Map<string, ScaffoldEdit>();
  for (const e of edits) {
    editMap.set(e.path.toLowerCase(), e);
  }
  const existingSet = new Set(
    (params.existingPaths || []).map((p) => normalizeRel(p).toLowerCase())
  );

  const hasFile = (relPath: string) => {
    const k = normalizeRel(relPath).toLowerCase();
    return editMap.has(k) || existingSet.has(k);
  };
  const allPaths = Array.from(
    new Set([
      ...edits.map((e) => e.path),
      ...(params.existingPaths || []).map(normalizeRel),
    ])
  ).filter(Boolean);

  const pkgEdit = editMap.get('package.json');
  const pkg = parsePackageJson(pkgEdit?.content ?? params.existingPackageJson);
  const allDeps: Record<string, string> = {
    ...(pkg?.dependencies || {}),
    ...(pkg?.devDependencies || {}),
  };

  const importsNext = edits.some((e) =>
    /from\s+['"]next(?:\/[^'"]*)?['"]/.test(e.content)
  );
  const importsReact = edits.some((e) =>
    /from\s+['"]react['"]/.test(e.content)
  );
  const hasTsFiles = allPaths.some((p) => /\.(ts|tsx)$/i.test(p));
  const hasJsxFiles = allPaths.some((p) => /\.(jsx|tsx)$/i.test(p));
  const hasAppRouterLayout = allPaths.some((p) =>
    /^(?:src\/)?app\/layout\.(tsx|jsx|ts|js)$/i.test(p)
  );
  const hasNextConfig = allPaths.some((p) =>
    /^next\.config\.(js|mjs|ts|cjs)$/i.test(p)
  );
  const hasViteConfig = allPaths.some((p) =>
    /^vite\.config\.(js|mjs|ts|cjs)$/i.test(p)
  );
  const hasSrcMain = allPaths.some((p) =>
    /^src\/main\.(tsx|jsx|ts|js)$/i.test(p)
  );
  const usesTailwindDirective = edits.some(
    (e) =>
      /\.css$/i.test(e.path) &&
      (/@import\s+['"]tailwindcss['"]/.test(e.content) ||
        /@tailwind\s+(base|components|utilities)/.test(e.content))
  );
  const usesPersian = edits.some((e) => /[\u0600-\u06FF]/.test(e.content));

  let framework: DetectedFramework = 'static';
  if (allDeps.next || hasNextConfig || hasAppRouterLayout || importsNext) {
    framework = 'nextjs';
  } else if (allDeps.vite || hasViteConfig || hasSrcMain || (hasJsxFiles && !hasAppRouterLayout) || (importsReact && !importsNext)) {
    framework = 'vite';
  } else if (pkg) {
    framework = 'node';
  }

  const addedFiles: string[] = [];
  const fixedFiles: string[] = [];

  if (framework === 'static') {
    return { framework, edits, addedFiles, fixedFiles };
  }

  const pushNew = (relPath: string, summary: string, content: string) => {
    if (hasFile(relPath)) return;
    const item: ScaffoldEdit = { path: relPath, summary, content };
    edits.push(item);
    editMap.set(relPath.toLowerCase(), item);
    addedFiles.push(relPath);
  };

  // 1) Always ensure .gitignore exists for JS/TS/React/Next/Vite/Node projects
  pushNew(
    '.gitignore',
    'افزودن فایل استاندارد .gitignore برای نادیده‌گرفتن node_modules، خروجی build و فایل‌های محرمانه',
    DEFAULT_GITIGNORE
  );

  const safeSlug =
    String(params.projectName || 'my-app')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'my-app';

  const hasTailwindDep = Boolean(allDeps.tailwindcss);
  const usesTailwind = hasTailwindDep || usesTailwindDirective;
  const tailwindMajor = getMajorVersion(allDeps.tailwindcss);
  const cssPrefersV4 = edits.some(
    (e) => /\.css$/i.test(e.path) && /@import\s+['"]tailwindcss['"]/.test(e.content)
  );
  const tailwindIsV4 = tailwindMajor !== null ? tailwindMajor >= 4 : cssPrefersV4 || usesTailwind;

  // 2) Ensure package.json exists and has runnable scripts + essential dependencies
  let finalPkg = pkg ? { ...pkg } : null;
  let pkgMutated = false;

  if (!finalPkg) {
    if (framework === 'nextjs') {
      finalPkg = {
        name: safeSlug,
        version: '0.1.0',
        private: true,
        scripts: {
          dev: 'next dev',
          build: 'next build',
          start: 'next start',
          lint: 'next lint',
        },
        dependencies: {
          next: '^15.1.6',
          react: '^19.0.0',
          'react-dom': '^19.0.0',
        },
        devDependencies: {
          ...(hasTsFiles
            ? {
                typescript: '^5.7.3',
                '@types/node': '^22.10.0',
                '@types/react': '^19.0.0',
                '@types/react-dom': '^19.0.0',
              }
            : {}),
          ...(usesTailwind
            ? {
                tailwindcss: '^4.0.0',
                '@tailwindcss/postcss': '^4.0.0',
                postcss: '^8.5.0',
              }
            : {}),
        },
      };
      const newPkgEdit: ScaffoldEdit = {
        path: 'package.json',
        summary: 'افزودن package.json کامل و قابل اجرا برای پروژه Next.js',
        content: JSON.stringify(finalPkg, null, 2) + '\n',
      };
      edits.push(newPkgEdit);
      editMap.set('package.json', newPkgEdit);
      addedFiles.push('package.json');
    } else if (framework === 'vite') {
      finalPkg = {
        name: safeSlug,
        version: '0.1.0',
        private: true,
        type: 'module',
        scripts: {
          dev: 'vite',
          build: 'vite build',
          preview: 'vite preview',
        },
        dependencies: {
          react: '^19.0.0',
          'react-dom': '^19.0.0',
        },
        devDependencies: {
          vite: '^6.0.7',
          '@vitejs/plugin-react': '^4.3.4',
          ...(hasTsFiles
            ? {
                typescript: '^5.7.3',
                '@types/react': '^19.0.0',
                '@types/react-dom': '^19.0.0',
              }
            : {}),
          ...(usesTailwind
            ? {
                tailwindcss: '^4.0.0',
                '@tailwindcss/vite': '^4.0.0',
              }
            : {}),
        },
      };
      const newPkgEdit: ScaffoldEdit = {
        path: 'package.json',
        summary: 'افزودن package.json کامل و قابل اجرا برای پروژه React + Vite',
        content: JSON.stringify(finalPkg, null, 2) + '\n',
      };
      edits.push(newPkgEdit);
      editMap.set('package.json', newPkgEdit);
      addedFiles.push('package.json');
    }
  } else {
    const scripts = { ...(finalPkg.scripts || {}) };
    const deps = { ...(finalPkg.dependencies || {}) };
    const devDeps = { ...(finalPkg.devDependencies || {}) };
    const hasDep = (name: string) => Boolean(deps[name] || devDeps[name]);

    if (framework === 'nextjs') {
      if (!scripts.dev) {
        scripts.dev = 'next dev';
        pkgMutated = true;
      }
      if (!scripts.build) {
        scripts.build = 'next build';
        pkgMutated = true;
      }
      if (!scripts.start) {
        scripts.start = 'next start';
        pkgMutated = true;
      }
      if (!hasDep('next')) {
        deps.next = '^15.1.6';
        pkgMutated = true;
      }
      if (!hasDep('react')) {
        deps.react = '^19.0.0';
        pkgMutated = true;
      }
      if (!hasDep('react-dom')) {
        deps['react-dom'] = '^19.0.0';
        pkgMutated = true;
      }
      if (hasTsFiles && !hasDep('typescript')) {
        devDeps.typescript = '^5.7.3';
        pkgMutated = true;
      }
      if (hasTsFiles && !hasDep('@types/react')) {
        devDeps['@types/react'] = '^19.0.0';
        pkgMutated = true;
      }
      if (hasTsFiles && !hasDep('@types/react-dom')) {
        devDeps['@types/react-dom'] = '^19.0.0';
        pkgMutated = true;
      }
      if (hasTsFiles && !hasDep('@types/node')) {
        devDeps['@types/node'] = '^22.10.0';
        pkgMutated = true;
      }
      if (usesTailwind && !hasDep('tailwindcss')) {
        devDeps.tailwindcss = tailwindIsV4 ? '^4.0.0' : '^3.4.17';
        pkgMutated = true;
      }
      if (usesTailwind && tailwindIsV4 && !hasDep('@tailwindcss/postcss')) {
        devDeps['@tailwindcss/postcss'] = '^4.0.0';
        pkgMutated = true;
      }
      if (usesTailwind && !hasDep('postcss')) {
        devDeps.postcss = '^8.5.0';
        pkgMutated = true;
      }
      if (usesTailwind && !tailwindIsV4 && !hasDep('autoprefixer')) {
        devDeps.autoprefixer = '^10.4.20';
        pkgMutated = true;
      }
    } else if (framework === 'vite') {
      if (!scripts.dev) {
        scripts.dev = 'vite';
        pkgMutated = true;
      }
      if (!scripts.build) {
        scripts.build = 'vite build';
        pkgMutated = true;
      }
      if (!scripts.preview) {
        scripts.preview = 'vite preview';
        pkgMutated = true;
      }
      if (!hasDep('vite')) {
        devDeps.vite = '^6.0.7';
        pkgMutated = true;
      }
      if (!hasDep('@vitejs/plugin-react') && (hasJsxFiles || hasDep('react'))) {
        devDeps['@vitejs/plugin-react'] = '^4.3.4';
        pkgMutated = true;
      }
      if (!hasDep('react') && (hasJsxFiles || importsReact)) {
        deps.react = '^19.0.0';
        pkgMutated = true;
      }
      if (!hasDep('react-dom') && (hasJsxFiles || importsReact)) {
        deps['react-dom'] = '^19.0.0';
        pkgMutated = true;
      }
      if (hasTsFiles && !hasDep('typescript')) {
        devDeps.typescript = '^5.7.3';
        pkgMutated = true;
      }
      if (hasTsFiles && !hasDep('@types/react')) {
        devDeps['@types/react'] = '^19.0.0';
        pkgMutated = true;
      }
      if (hasTsFiles && !hasDep('@types/react-dom')) {
        devDeps['@types/react-dom'] = '^19.0.0';
        pkgMutated = true;
      }
      if (usesTailwind && !hasDep('tailwindcss')) {
        devDeps.tailwindcss = tailwindIsV4 ? '^4.0.0' : '^3.4.17';
        pkgMutated = true;
      }
      if (usesTailwind && tailwindIsV4 && !hasDep('@tailwindcss/vite')) {
        devDeps['@tailwindcss/vite'] = '^4.0.0';
        pkgMutated = true;
      }
      if (usesTailwind && !tailwindIsV4 && !hasDep('postcss')) {
        devDeps.postcss = '^8.5.0';
        pkgMutated = true;
      }
      if (usesTailwind && !tailwindIsV4 && !hasDep('autoprefixer')) {
        devDeps.autoprefixer = '^10.4.20';
        pkgMutated = true;
      }
    }

    if (pkgMutated) {
      finalPkg = {
        ...finalPkg,
        scripts,
        dependencies: deps,
        ...(Object.keys(devDeps).length > 0 ? { devDependencies: devDeps } : {}),
      };
      const serialized = JSON.stringify(finalPkg, null, 2) + '\n';
      if (pkgEdit) {
        pkgEdit.content = serialized;
        fixedFiles.push('package.json');
      } else {
        const updatedPkgEdit: ScaffoldEdit = {
          path: 'package.json',
          summary: 'تکمیل خودکار scripts و وابستگی‌های جاافتاده در package.json برای اجرای بی‌خطا',
          content: serialized,
        };
        edits.push(updatedPkgEdit);
        editMap.set('package.json', updatedPkgEdit);
        fixedFiles.push('package.json');
      }
    }
  }

  const hasPostCss = allPaths.some((p) =>
    /^postcss\.config\.(js|mjs|ts|cjs)$/i.test(p)
  );
  const hasTailwindConfig = allPaths.some((p) =>
    /^tailwind\.config\.(js|mjs|ts|cjs)$/i.test(p)
  );
  const usesSrcDir = allPaths.some((p) => p.startsWith('src/'));

  // 3) Framework-specific config files
  if (framework === 'nextjs') {
    if (!hasNextConfig) {
      pushNew(
        'next.config.mjs',
        'افزودن تنظیمات استاندارد Next.js (next.config.mjs)',
        `/** @type {import('next').NextConfig} */\nconst nextConfig = {\n  images: {\n    unoptimized: true,\n  },\n};\n\nexport default nextConfig;\n`
      );
    }

    if (hasTsFiles && !hasFile('tsconfig.json')) {
      const aliasTarget = usesSrcDir ? './src/*' : './*';
      pushNew(
        'tsconfig.json',
        'افزودن tsconfig.json استاندارد Next.js',
        JSON.stringify(
          {
            compilerOptions: {
              target: 'ES2022',
              lib: ['dom', 'dom.iterable', 'esnext'],
              allowJs: true,
              skipLibCheck: true,
              strict: true,
              noEmit: true,
              esModuleInterop: true,
              module: 'esnext',
              moduleResolution: 'bundler',
              resolveJsonModule: true,
              isolatedModules: true,
              jsx: 'preserve',
              incremental: true,
              plugins: [{ name: 'next' }],
              paths: { '@/*': [aliasTarget] },
            },
            include: ['next-env.d.ts', '**/*.ts', '**/*.tsx', '.next/types/**/*.ts'],
            exclude: ['node_modules'],
          },
          null,
          2
        ) + '\n'
      );
    }

    if (usesTailwind && !hasPostCss) {
      pushNew(
        'postcss.config.mjs',
        tailwindIsV4
          ? 'افزودن postcss.config.mjs برای Tailwind CSS v4'
          : 'افزودن postcss.config.mjs برای Tailwind CSS v3',
        tailwindIsV4
          ? `const config = {\n  plugins: {\n    '@tailwindcss/postcss': {},\n  },\n};\n\nexport default config;\n`
          : `const config = {\n  plugins: {\n    tailwindcss: {},\n    autoprefixer: {},\n  },\n};\n\nexport default config;\n`
      );
    }

    if (usesTailwind && !tailwindIsV4 && !hasTailwindConfig) {
      pushNew(
        'tailwind.config.js',
        'افزودن tailwind.config.js برای اسکن مسیرهای Next.js',
        `/** @type {import('tailwindcss').Config} */\nmodule.exports = {\n  content: [\n    './app/**/*.{js,ts,jsx,tsx,mdx}',\n    './pages/**/*.{js,ts,jsx,tsx,mdx}',\n    './components/**/*.{js,ts,jsx,tsx,mdx}',\n    './src/**/*.{js,ts,jsx,tsx,mdx}',\n  ],\n  theme: {\n    extend: {},\n  },\n  plugins: [],\n};\n`
      );
    }

    // Ensure Next.js App Router has a root layout.tsx when a page exists without one
    const hasRootPage = hasFile('app/page.tsx') || hasFile('app/page.jsx');
    const hasSrcPage = hasFile('src/app/page.tsx') || hasFile('src/app/page.jsx');
    if (
      (hasRootPage && !hasFile('app/layout.tsx') && !hasFile('app/layout.jsx')) ||
      (hasSrcPage && !hasFile('src/app/layout.tsx') && !hasFile('src/app/layout.jsx'))
    ) {
      const appPrefix = hasSrcPage && !hasRootPage ? 'src/app' : 'app';
      const layoutExt = hasTsFiles ? 'tsx' : 'jsx';
      const cssImport = hasFile(`${appPrefix}/globals.css`) ? `import './globals.css';\n\n` : '';
      const htmlAttrs = usesPersian ? 'lang="fa" dir="rtl"' : 'lang="en"';
      const safeTitle = String(params.projectName || 'App').replace(/['"`<>]/g, '');
      const layoutContent = hasTsFiles
        ? `${cssImport}import type { Metadata } from 'next';\n\nexport const metadata: Metadata = {\n  title: '${safeTitle}',\n};\n\nexport default function RootLayout({\n  children,\n}: {\n  children: React.ReactNode;\n}) {\n  return (\n    <html ${htmlAttrs}>\n      <body>{children}</body>\n    </html>\n  );\n}\n`
        : `${cssImport}export const metadata = {\n  title: '${safeTitle}',\n};\n\nexport default function RootLayout({ children }) {\n  return (\n    <html ${htmlAttrs}>\n      <body>{children}</body>\n    </html>\n  );\n}\n`;
      pushNew(
        `${appPrefix}/layout.${layoutExt}`,
        `افزودن فایل ریشه ${appPrefix}/layout.${layoutExt} برای اجرای بی‌خطای Next.js App Router`,
        layoutContent
      );
    }

    // Ensure "use client" directive on interactive App Router components
    for (const edit of edits) {
      if (!/\.(tsx|jsx)$/i.test(edit.path)) continue;
      if (/^(?:src\/)?app\/layout\.(tsx|jsx)$/i.test(edit.path)) continue;
      if (/^(?:src\/)?app\/api\//i.test(edit.path)) continue;
      if (!/^(?:src\/)?(?:app|components)\//i.test(edit.path)) continue;
      const trimmedStart = edit.content.trimStart();
      if (/^['"]use client['"]/.test(trimmedStart) || /^['"]use server['"]/.test(trimmedStart)) {
        continue;
      }
      if (SERVER_EXPORT_RE.test(edit.content)) continue;
      if (
        CLIENT_HOOK_RE.test(edit.content) ||
        CLIENT_EVENT_RE.test(edit.content) ||
        CLIENT_MOTION_RE.test(edit.content)
      ) {
        edit.content = `'use client';\n\n${edit.content}`;
        if (!fixedFiles.includes(edit.path)) fixedFiles.push(edit.path);
      }
    }
  } else if (framework === 'vite') {
    if (!hasViteConfig) {
      const importTailwind = usesTailwind && tailwindIsV4;
      const content = importTailwind
        ? `import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\nimport tailwindcss from '@tailwindcss/vite';\n\nexport default defineConfig({\n  plugins: [react(), tailwindcss()],\n});\n`
        : `import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\n\nexport default defineConfig({\n  plugins: [react()],\n});\n`;
      pushNew(
        hasTsFiles ? 'vite.config.ts' : 'vite.config.js',
        'افزودن تنظیمات استاندارد Vite + React',
        content
      );
    }

    if (hasTsFiles && !hasFile('tsconfig.json')) {
      pushNew(
        'tsconfig.json',
        'افزودن tsconfig.json استاندارد Vite + React',
        JSON.stringify(
          {
            compilerOptions: {
              target: 'ES2022',
              useDefineForClassFields: true,
              lib: ['ES2022', 'DOM', 'DOM.Iterable'],
              module: 'ESNext',
              skipLibCheck: true,
              moduleResolution: 'bundler',
              allowImportingTsExtensions: true,
              isolatedModules: true,
              moduleDetection: 'force',
              noEmit: true,
              jsx: 'react-jsx',
              strict: true,
              paths: { '@/*': ['./src/*'] },
            },
            include: ['src'],
          },
          null,
          2
        ) + '\n'
      );
    }

    if (hasTsFiles && !hasFile('src/vite-env.d.ts')) {
      pushNew(
        'src/vite-env.d.ts',
        'افزودن تعریف تایپ‌های Vite (src/vite-env.d.ts)',
        `/// <reference types="vite/client" />\n`
      );
    }

    if (usesTailwind && !tailwindIsV4 && !hasPostCss) {
      pushNew(
        'postcss.config.js',
        'افزودن postcss.config.js برای Tailwind CSS v3',
        `export default {\n  plugins: {\n    tailwindcss: {},\n    autoprefixer: {},\n  },\n};\n`
      );
    }

    if (usesTailwind && !tailwindIsV4 && !hasTailwindConfig) {
      pushNew(
        'tailwind.config.js',
        'افزودن tailwind.config.js برای اسکن فایل‌های Vite',
        `/** @type {import('tailwindcss').Config} */\nexport default {\n  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],\n  theme: {\n    extend: {},\n  },\n  plugins: [],\n};\n`
      );
    }

    // Ensure Vite React entry file exists when src/App exists without src/main
    const hasAppFile =
      hasFile('src/App.tsx') || hasFile('src/App.jsx') || hasFile('src/App.ts') || hasFile('src/App.js');
    const hasAnyMain =
      hasFile('src/main.tsx') ||
      hasFile('src/main.jsx') ||
      hasFile('src/main.ts') ||
      hasFile('src/main.js');
    if (hasAppFile && !hasAnyMain) {
      const mainExt = hasTsFiles ? 'tsx' : 'jsx';
      const cssImport = hasFile('src/index.css') ? `import './index.css';\n` : '';
      const nonNull = hasTsFiles ? '!' : '';
      pushNew(
        `src/main.${mainExt}`,
        `افزودن فایل ورود src/main.${mainExt} برای اتصال App به index.html در Vite`,
        `import { StrictMode } from 'react';\nimport { createRoot } from 'react-dom/client';\n${cssImport}import App from './App';\n\ncreateRoot(document.getElementById('root')${nonNull}).render(\n  <StrictMode>\n    <App />\n  </StrictMode>\n);\n`
      );
    }

    if (!hasFile('index.html')) {
      const entryCandidate =
        ['src/main.tsx', 'src/main.jsx', 'src/main.ts', 'src/main.js'].find((p) =>
          hasFile(p)
        ) || (hasTsFiles ? 'src/main.tsx' : 'src/main.jsx');
      const htmlAttrs = usesPersian ? 'lang="fa" dir="rtl"' : 'lang="en"';
      const title = String(params.projectName || 'App').replace(/[<>]/g, '');
      pushNew(
        'index.html',
        'افزودن فایل ریشه index.html برای اجرای Vite',
        `<!doctype html>\n<html ${htmlAttrs}>\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>${title}</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/${entryCandidate}"></script>\n  </body>\n</html>\n`
      );
    }
  }

  // 4) Fix Tailwind v3/v4 CSS directive mismatch in edited CSS files
  if (usesTailwind) {
    for (const edit of edits) {
      if (!/\.css$/i.test(edit.path)) continue;
      if (tailwindIsV4 && /@tailwind\s+base\s*;/i.test(edit.content) && !/@import\s+['"]tailwindcss['"]/i.test(edit.content)) {
        edit.content = edit.content.replace(
          /@tailwind\s+base\s*;\s*(?:@tailwind\s+components\s*;\s*)?(?:@tailwind\s+utilities\s*;)?/i,
          '@import "tailwindcss";'
        );
        if (!fixedFiles.includes(edit.path)) fixedFiles.push(edit.path);
      } else if (!tailwindIsV4 && /@import\s+['"]tailwindcss['"]\s*;/i.test(edit.content) && !/@tailwind\s+base/i.test(edit.content)) {
        edit.content = edit.content.replace(
          /@import\s+['"]tailwindcss['"]\s*;/i,
          '@tailwind base;\n@tailwind components;\n@tailwind utilities;'
        );
        if (!fixedFiles.includes(edit.path)) fixedFiles.push(edit.path);
      }
    }
  }

  return { framework, edits, addedFiles, fixedFiles };
}
