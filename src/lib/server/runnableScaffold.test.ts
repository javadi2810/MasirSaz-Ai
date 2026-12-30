import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureRunnableProjectFiles } from './runnableScaffold';

test('ensureRunnableProjectFiles scaffolds full Next.js infrastructure and prepends use client safely', () => {
  const result = ensureRunnableProjectFiles({
    projectName: 'My Store',
    edits: [
      {
        path: 'app/page.tsx',
        summary: 'Home page',
        content: `import { useState } from 'react';\nimport Link from 'next/link';\n\nexport default function Page() {\n  const [n, setN] = useState(0);\n  return <button onClick={() => setN(n + 1)}><Link href="/">{n}</Link></button>;\n}\n`,
      },
      {
        path: 'app/layout.tsx',
        summary: 'Root layout',
        content: `export const metadata = { title: 'Test' };\nexport default function RootLayout({ children }: { children: React.ReactNode }) {\n  return <html><body>{children}</body></html>;\n}\n`,
      },
    ],
  });

  assert.equal(result.framework, 'nextjs');
  const paths = new Set(result.edits.map((e) => e.path));
  assert.ok(paths.has('.gitignore'));
  assert.ok(paths.has('package.json'));
  assert.ok(paths.has('next.config.mjs'));
  assert.ok(paths.has('tsconfig.json'));

  const pkg = JSON.parse(result.edits.find((e) => e.path === 'package.json')!.content);
  assert.equal(pkg.scripts.dev, 'next dev');
  assert.equal(pkg.scripts.build, 'next build');
  assert.ok(pkg.dependencies.next);
  assert.ok(pkg.dependencies.react);

  const page = result.edits.find((e) => e.path === 'app/page.tsx')!;
  assert.ok(page.content.startsWith("'use client';"));
  assert.ok(result.fixedFiles.includes('app/page.tsx'));

  const layout = result.edits.find((e) => e.path === 'app/layout.tsx')!;
  assert.equal(layout.content.includes("'use client'"), false);
});

test('ensureRunnableProjectFiles fixes Tailwind v3/v4 CSS directive mismatches', () => {
  // Tailwind v4 package with legacy v3 @tailwind directives
  const v4Fix = ensureRunnableProjectFiles({
    edits: [
      {
        path: 'package.json',
        summary: 'pkg',
        content: JSON.stringify({
          name: 'demo',
          dependencies: { next: '^15.1.0', react: '^19.0.0', 'react-dom': '^19.0.0' },
          devDependencies: { tailwindcss: '^4.0.0' },
        }),
      },
      {
        path: 'app/globals.css',
        summary: 'css',
        content: `@tailwind base;\n@tailwind components;\n@tailwind utilities;\nbody { margin: 0; }\n`,
      },
    ],
  });
  const v4Css = v4Fix.edits.find((e) => e.path === 'app/globals.css')!;
  assert.ok(v4Css.content.includes('@import "tailwindcss";'));
  assert.equal(v4Css.content.includes('@tailwind base'), false);
  assert.ok(v4Fix.addedFiles.includes('postcss.config.mjs'));

  // Tailwind v3 package with v4 @import directive
  const v3Fix = ensureRunnableProjectFiles({
    edits: [
      {
        path: 'package.json',
        summary: 'pkg',
        content: JSON.stringify({
          name: 'demo',
          dependencies: { next: '^15.1.0', react: '^19.0.0', 'react-dom': '^19.0.0' },
          devDependencies: { tailwindcss: '^3.4.17' },
        }),
      },
      {
        path: 'app/globals.css',
        summary: 'css',
        content: `@import "tailwindcss";\nbody { margin: 0; }\n`,
      },
    ],
  });
  const v3Css = v3Fix.edits.find((e) => e.path === 'app/globals.css')!;
  assert.ok(v3Css.content.includes('@tailwind base;'));
  assert.equal(v3Css.content.includes('@import "tailwindcss"'), false);
  assert.ok(v3Fix.addedFiles.includes('tailwind.config.js'));
  assert.ok(v3Fix.addedFiles.includes('postcss.config.mjs'));
});

test('ensureRunnableProjectFiles scaffolds full Vite React infrastructure with RTL Persian index.html', () => {
  const result = ensureRunnableProjectFiles({
    projectName: 'فروشگاه',
    edits: [
      {
        path: 'src/App.tsx',
        summary: 'App component',
        content: `import React from 'react';\nexport default function App() { return <h1>سلام دنیا</h1>; }\n`,
      },
    ],
  });

  assert.equal(result.framework, 'vite');
  const paths = new Set(result.edits.map((e) => e.path));
  assert.ok(paths.has('.gitignore'));
  assert.ok(paths.has('package.json'));
  assert.ok(paths.has('vite.config.ts'));
  assert.ok(paths.has('tsconfig.json'));
  assert.ok(paths.has('src/vite-env.d.ts'));
  assert.ok(paths.has('index.html'));

  const indexHtml = result.edits.find((e) => e.path === 'index.html')!.content;
  assert.ok(indexHtml.includes('lang="fa" dir="rtl"'));
  assert.ok(indexHtml.includes('/src/main.tsx'));
});

test('ensureRunnableProjectFiles leaves plain static HTML untouched and respects existingPaths', () => {
  const staticRes = ensureRunnableProjectFiles({
    edits: [
      {
        path: 'index.html',
        summary: 'Static page',
        content: `<!doctype html><html><body><h1>Hello</h1></body></html>`,
      },
    ],
  });
  assert.equal(staticRes.framework, 'static');
  assert.deepEqual(staticRes.addedFiles, []);
  assert.deepEqual(staticRes.fixedFiles, []);

  const existingRes = ensureRunnableProjectFiles({
    existingPaths: [
      '.gitignore',
      'vite.config.ts',
      'tsconfig.json',
      'src/vite-env.d.ts',
      'src/main.tsx',
      'index.html',
    ],
    existingPackageJson: JSON.stringify({
      name: 'already-set',
      scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
      dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
      devDependencies: { vite: '^6.0.0', '@vitejs/plugin-react': '^4.3.0', typescript: '^5.7.0', '@types/react': '^19.0.0', '@types/react-dom': '^19.0.0' },
    }),
    edits: [
      {
        path: 'src/App.tsx',
        summary: 'Updated App',
        content: `export default function App() { return <div>ok</div>; }\n`,
      },
    ],
  });
  assert.deepEqual(existingRes.addedFiles, []);
  assert.deepEqual(existingRes.fixedFiles, []);
});

test('ensureRunnableProjectFiles auto-generates missing Next.js app/layout.tsx and Vite src/main.tsx', () => {
  const nextRes = ensureRunnableProjectFiles({
    projectName: 'فروشگاه نکست',
    edits: [
      {
        path: 'app/page.tsx',
        summary: 'Home',
        content: `import Link from 'next/link';\nexport default function Page() { return <Link href="/">سلام</Link>; }\n`,
      },
      {
        path: 'app/globals.css',
        summary: 'Styles',
        content: `@import "tailwindcss";\n`,
      },
    ],
  });
  const nextLayout = nextRes.edits.find((e) => e.path === 'app/layout.tsx');
  assert.ok(nextLayout);
  assert.ok(nextLayout.content.includes("import './globals.css';"));
  assert.ok(nextLayout.content.includes('lang="fa" dir="rtl"'));

  const viteRes = ensureRunnableProjectFiles({
    projectName: 'Vite Demo',
    edits: [
      {
        path: 'src/App.tsx',
        summary: 'App',
        content: `export default function App() { return <div>Hi</div>; }\n`,
      },
      {
        path: 'src/index.css',
        summary: 'CSS',
        content: `@import "tailwindcss";\n`,
      },
    ],
  });
  const viteMain = viteRes.edits.find((e) => e.path === 'src/main.tsx');
  assert.ok(viteMain);
  assert.ok(viteMain.content.includes("import './index.css';"));
  assert.ok(viteMain.content.includes("import App from './App';"));
});

