'use client';

import { useEffect, useRef } from 'react';
import { EditorState, Compartment, RangeSetBuilder, type Extension } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  highlightSpecialChars,
  type DecorationSet,
} from '@codemirror/view';
import type { LineHighlightDiff } from './inlineDiff';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands';
import {
  foldGutter,
  foldKeymap,
  indentOnInput,
  bracketMatching,
  syntaxHighlighting,
  defaultHighlightStyle,
} from '@codemirror/language';
import { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { oneDark } from '@codemirror/theme-one-dark';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { sql } from '@codemirror/lang-sql';
import { xml } from '@codemirror/lang-xml';
import { yaml } from '@codemirror/lang-yaml';
import { php } from '@codemirror/lang-php';
import { rust } from '@codemirror/lang-rust';
import { java } from '@codemirror/lang-java';
import { cpp } from '@codemirror/lang-cpp';
import { go } from '@codemirror/lang-go';

export interface CursorPosition {
  line: number;
  col: number;
  totalLines: number;
}

interface CodeMirrorEditorProps {
  filePath: string;
  value: string;
  onChange: (nextValue: string) => void;
  onSave?: () => void;
  onCursorChange?: (pos: CursorPosition) => void;
  wordWrap?: boolean;
  fontSize?: number;
  readOnly?: boolean;
  highlightedLines?: LineHighlightDiff;
  scrollToLine?: number;
  scrollRequestId?: number;
}

const addedLineDeco = Decoration.line({ class: 'cm-ai-line-added' });
const modifiedLineDeco = Decoration.line({ class: 'cm-ai-line-modified' });

function buildHighlightExtension(diff?: LineHighlightDiff): Extension {
  if (!diff || (diff.added.length === 0 && diff.modified.length === 0)) {
    return [];
  }
  const addedSet = new Set(diff.added);
  const modifiedSet = new Set(diff.modified);
  const lineEntries: Array<{ line: number; deco: Decoration }> = [];
  for (const l of modifiedSet) {
    if (l >= 1) lineEntries.push({ line: l, deco: modifiedLineDeco });
  }
  for (const l of addedSet) {
    if (l >= 1 && !modifiedSet.has(l)) lineEntries.push({ line: l, deco: addedLineDeco });
  }
  lineEntries.sort((a, b) => a.line - b.line);

  return EditorView.decorations.compute(['doc'], (state) => {
    const builder = new RangeSetBuilder<Decoration>();
    const total = state.doc.lines;
    for (const entry of lineEntries) {
      if (entry.line > total) break;
      const lineObj = state.doc.line(entry.line);
      builder.add(lineObj.from, lineObj.from, entry.deco);
    }
    return builder.finish() as DecorationSet;
  });
}

function getFileExtension(filePath: string): string {
  const base = filePath.split('/').pop()?.toLowerCase() || '';
  if (base === 'dockerfile') return 'dockerfile';
  if (base === 'makefile') return 'makefile';
  if (base.startsWith('.env')) return 'env';
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1) : '';
}

export function getLanguageLabel(filePath: string): string {
  const ext = getFileExtension(filePath);
  const map: Record<string, string> = {
    ts: 'TypeScript',
    mts: 'TypeScript',
    cts: 'TypeScript',
    tsx: 'TypeScript JSX',
    js: 'JavaScript',
    mjs: 'JavaScript',
    cjs: 'JavaScript',
    jsx: 'JavaScript JSX',
    json: 'JSON',
    jsonc: 'JSONC',
    webmanifest: 'Web Manifest',
    html: 'HTML',
    htm: 'HTML',
    css: 'CSS',
    scss: 'SCSS',
    sass: 'Sass',
    less: 'Less',
    md: 'Markdown',
    mdx: 'MDX',
    py: 'Python',
    sql: 'SQL',
    xml: 'XML',
    svg: 'SVG',
    yaml: 'YAML',
    yml: 'YAML',
    php: 'PHP',
    rs: 'Rust',
    java: 'Java',
    kt: 'Kotlin',
    c: 'C',
    h: 'C Header',
    cpp: 'C++',
    hpp: 'C++ Header',
    go: 'Go',
    sh: 'Shell',
    bash: 'Shell',
    zsh: 'Shell',
    env: 'Env Config',
    toml: 'TOML',
    ini: 'INI',
    prisma: 'Prisma',
    rules: 'Firestore Rules',
    dockerfile: 'Dockerfile',
    makefile: 'Makefile',
    txt: 'Plain Text',
  };
  return map[ext] || 'Plain Text';
}

function getLanguageExtension(filePath: string): Extension[] {
  const ext = getFileExtension(filePath);
  switch (ext) {
    case 'ts':
    case 'mts':
    case 'cts':
      return [javascript({ typescript: true })];
    case 'tsx':
      return [javascript({ typescript: true, jsx: true })];
    case 'js':
    case 'mjs':
    case 'cjs':
      return [javascript()];
    case 'jsx':
      return [javascript({ jsx: true })];
    case 'html':
    case 'htm':
      return [html()];
    case 'css':
    case 'scss':
    case 'sass':
    case 'less':
      return [css()];
    case 'json':
    case 'jsonc':
    case 'webmanifest':
      return [json()];
    case 'md':
    case 'mdx':
      return [markdown()];
    case 'py':
      return [python()];
    case 'sql':
      return [sql()];
    case 'xml':
    case 'svg':
      return [xml()];
    case 'yaml':
    case 'yml':
      return [yaml()];
    case 'php':
      return [php()];
    case 'rs':
      return [rust()];
    case 'java':
    case 'kt':
      return [java()];
    case 'c':
    case 'h':
    case 'cpp':
    case 'hpp':
      return [cpp()];
    case 'go':
      return [go()];
    default:
      return [];
  }
}

function buildEditorTheme(fontSize: number) {
  return EditorView.theme(
    {
      '&': {
        height: '100%',
        backgroundColor: '#0d1117',
        color: '#e6edf3',
        fontSize: `${fontSize}px`,
      },
      '.cm-scroller': {
        overflow: 'auto',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
        lineHeight: '1.6',
      },
      '.cm-content': {
        padding: '10px 0',
        caretColor: '#00d294',
      },
      '.cm-gutters': {
        backgroundColor: '#0b0f14',
        color: '#5c6672',
        borderRight: '1px solid rgba(255,255,255,0.06)',
        userSelect: 'none',
      },
      '.cm-activeLine': {
        backgroundColor: 'rgba(255, 255, 255, 0.04)',
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'rgba(0, 210, 148, 0.08)',
        color: '#e6edf3',
      },
      '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
        backgroundColor: 'rgba(0, 210, 148, 0.25) !important',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: '#00d294',
      },
      '.cm-panels': {
        backgroundColor: '#161b22',
        color: '#e6edf3',
        borderBottom: '1px solid rgba(255,255,255,0.08)',
      },
      '.cm-panels.cm-panels-top': {
        borderBottom: '1px solid rgba(255,255,255,0.1)',
      },
      '.cm-textfield': {
        backgroundColor: '#09090b',
        color: '#f4f4f5',
        border: '1px solid rgba(255,255,255,0.15)',
        borderRadius: '4px',
        padding: '2px 6px',
      },
      '.cm-button': {
        backgroundImage: 'none',
        backgroundColor: '#27272a',
        color: '#f4f4f5',
        border: '1px solid rgba(255,255,255,0.14)',
        borderRadius: '4px',
        padding: '2px 8px',
        cursor: 'pointer',
      },
      '.cm-line.cm-ai-line-added': {
        backgroundColor: 'rgba(0, 210, 148, 0.14)',
        boxShadow: 'inset 3px 0 0 #00d294',
      },
      '.cm-line.cm-ai-line-modified': {
        backgroundColor: 'rgba(245, 158, 11, 0.15)',
        boxShadow: 'inset 3px 0 0 #f59e0b',
      },
    },
    { dark: true }
  );
}

export function CodeMirrorEditor({
  filePath,
  value,
  onChange,
  onSave,
  onCursorChange,
  wordWrap = false,
  fontSize = 13,
  readOnly = false,
  highlightedLines,
  scrollToLine,
  scrollRequestId,
}: CodeMirrorEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const onCursorChangeRef = useRef(onCursorChange);
  const skipExternalSyncRef = useRef(false);

  const wrapCompRef = useRef(new Compartment());
  const themeCompRef = useRef(new Compartment());
  const readOnlyCompRef = useRef(new Compartment());
  const highlightCompRef = useRef(new Compartment());

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);
  useEffect(() => {
    onCursorChangeRef.current = onCursorChange;
  }, [onCursorChange]);

  // Create/recreate editor instance when switching filePath so undo history & language stay isolated per file.
  useEffect(() => {
    if (!containerRef.current) return;

    const reportCursor = (state: EditorState) => {
      if (!onCursorChangeRef.current) return;
      const head = state.selection.main.head;
      const lineObj = state.doc.lineAt(head);
      onCursorChangeRef.current({
        line: lineObj.number,
        col: head - lineObj.from + 1,
        totalLines: state.doc.lines,
      });
    };

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        foldGutter(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        bracketMatching(),
        closeBrackets(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: true }),
        oneDark,
        themeCompRef.current.of(buildEditorTheme(fontSize)),
        wrapCompRef.current.of(wordWrap ? EditorView.lineWrapping : []),
        readOnlyCompRef.current.of(EditorState.readOnly.of(readOnly)),
        highlightCompRef.current.of(buildHighlightExtension(highlightedLines)),
        ...getLanguageExtension(filePath),
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              onSaveRef.current?.();
              return true;
            },
          },
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            skipExternalSyncRef.current = true;
            onChangeRef.current(update.state.doc.toString());
          }
          if (update.docChanged || update.selectionSet) {
            reportCursor(update.state);
          }
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: containerRef.current,
    });
    viewRef.current = view;
    reportCursor(state);

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath]);

  // Apply external value updates (e.g., Revert to HEAD or AI Apply Edit) without destroying undo state.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (skipExternalSyncRef.current) {
      skipExternalSyncRef.current = false;
      return;
    }
    const currentDoc = view.state.doc.toString();
    if (currentDoc !== value) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: value },
      });
    }
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: wrapCompRef.current.reconfigure(wordWrap ? EditorView.lineWrapping : []),
    });
  }, [wordWrap]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompRef.current.reconfigure(buildEditorTheme(fontSize)),
    });
  }, [fontSize]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompRef.current.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: highlightCompRef.current.reconfigure(buildHighlightExtension(highlightedLines)),
    });
  }, [highlightedLines, filePath]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !scrollToLine || scrollToLine < 1) return;
    const clampedLine = Math.min(scrollToLine, view.state.doc.lines);
    const lineObj = view.state.doc.line(clampedLine);
    view.dispatch({
      selection: { anchor: lineObj.from },
      effects: EditorView.scrollIntoView(lineObj.from, { y: 'center' }),
    });
  }, [scrollToLine, scrollRequestId, filePath]);

  return (
    <div
      ref={containerRef}
      dir="ltr"
      className="h-full w-full overflow-hidden bg-[#0d1117]"
    />
  );
}
