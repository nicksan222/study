/** Each grammar loads on its own, so opening one file never downloads the others. */
export const grammars = {
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  kotlin: () => import('shiki/langs/kotlin.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  shellscript: () => import('shiki/langs/shellscript.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  swift: () => import('shiki/langs/swift.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs')
};

export type CodeLanguage = keyof typeof grammars;

export type Grammar = Awaited<ReturnType<(typeof grammars)[CodeLanguage]>>['default'];

const extensions = new Map<string, CodeLanguage>([
  ['c', 'c'],
  ['cpp', 'cpp'],
  ['css', 'css'],
  ['go', 'go'],
  ['h', 'c'],
  ['htm', 'html'],
  ['html', 'html'],
  ['ipynb', 'json'],
  ['java', 'java'],
  ['js', 'javascript'],
  ['json', 'json'],
  ['jsx', 'jsx'],
  ['kt', 'kotlin'],
  ['markdown', 'markdown'],
  ['md', 'markdown'],
  ['py', 'python'],
  ['rb', 'ruby'],
  ['rs', 'rust'],
  ['sh', 'shellscript'],
  ['sql', 'sql'],
  ['swift', 'swift'],
  ['toml', 'toml'],
  ['ts', 'typescript'],
  ['tsx', 'tsx'],
  ['xml', 'xml'],
  ['yaml', 'yaml'],
  ['yml', 'yaml']
]);

/** The language a file's extension names, or none when it is not one the highlighter knows. */
export function codeLanguage(fileName: string) {
  return extensions.get(/\.([^.]+)$/u.exec(fileName)?.[1]?.toLowerCase() ?? '');
}

/** Lines as an editor numbers them: any line ending counts, and a final one opens no new line. */
export function codeLines(value: string) {
  return value.replace(/\r\n?/gu, '\n').replace(/\n$/u, '').split('\n');
}
