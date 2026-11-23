// Syntax highlighting with Prism, flattened to one CSS class string per character,
// so the typing view can colour each character and still track it individually.
import Prism from 'prismjs';
import 'prismjs/components/prism-markup-templating';
import 'prismjs/components/prism-php';
import 'prismjs/components/prism-sql';
import 'prismjs/components/prism-docker';
import 'prismjs/components/prism-yaml';
import 'prismjs/components/prism-csharp';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-powershell';

const GRAMMARS: Record<string, string> = {
  php: 'php',
  sql: 'sql',
  dockerfile: 'docker',
  yaml: 'yaml',
  csharp: 'csharp',
  python: 'python',
  javascript: 'javascript',
  git: 'bash',
  bash: 'bash',
  powershell: 'powershell',
};

function grammarName(language: string, code: string): string {
  if (language === 'html-css') return code.trimStart().startsWith('<') ? 'markup' : 'css';
  return GRAMMARS[language] ?? 'plain';
}

function walk(stream: Prism.TokenStream, inherited: string, out: string[]): void {
  if (typeof stream === 'string') {
    for (let i = 0; i < stream.length; i++) out.push(inherited);
    return;
  }
  if (Array.isArray(stream)) {
    for (const part of stream) walk(part, inherited, out);
    return;
  }
  const aliases = Array.isArray(stream.alias) ? stream.alias : stream.alias ? [stream.alias] : [];
  const classes = [inherited, 'token', stream.type, ...aliases].filter(Boolean).join(' ');
  walk(stream.content, classes, out);
}

/** One class string per UTF-16 unit of `code` (the data is ASCII, so per character). */
export function charClasses(code: string, language: string): string[] {
  const grammar = Prism.languages[grammarName(language, code)];
  if (!grammar) return Array.from({ length: code.length }, () => '');
  const out: string[] = [];
  walk(Prism.tokenize(code, grammar), '', out);
  return out;
}
