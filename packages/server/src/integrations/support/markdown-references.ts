/** Finds the notes and files that one Markdown note points at, in wiki or inline link form. */
import type { IntegrationNote, IntegrationWarning } from '../entities/integration-plan.entity.ts';

type Warning = IntegrationWarning;

type Link = IntegrationNote['links'][number];

type ReferenceTargets = {
  readonly paths: readonly string[];
  /** Paths that become notes; every other resolved path is an attachment. */
  readonly notes: ReadonlySet<string>;
  /** Extra names a wiki link may use for a note, in lower case. */
  readonly aliases?: ReadonlyMap<string, string>;
};

function relativePath(from: string, target: string) {
  const parts = from.split('/').slice(0, -1);

  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }

  return parts.join('/');
}

function resolveTarget(from: string, target: string, { paths, aliases }: ReferenceTargets) {
  const alias = aliases?.get(target.toLowerCase());

  if (alias) return [alias];

  const names = [target, `${target}.md`];
  const relative = names.map((name) => relativePath(from, name));
  const local = paths.filter((path) => relative.includes(path));

  if (local.length) return local;

  const exact = paths.filter((path) => names.includes(path));

  return exact.length
    ? exact
    : paths.filter((path) => names.some((name) => path.endsWith(`/${name}`)));
}

/** Mask code without changing offsets, so code examples never become dependencies. */
function visibleText(text: string) {
  return text.replace(/(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\2[^\n]*(?=\n|$)|`[^`\n]*`/g, (value) =>
    ' '.repeat(value.length)
  );
}

type Reference = {
  raw: string;
  destination: string;
  target: string;
  label: string;
  fragment: string;
  embedded: boolean;
  start: number;
  end: number;
};

/** Drops the angle brackets and the quoted title that Markdown allows around a destination. */
function inlineDestination(value: string) {
  return value
    .trim()
    .replace(/\s+(?:"[^"]*"|'[^']*')$/, '')
    .replace(/^<(.*)>$/, '$1');
}

function reference(match: RegExpExecArray): Reference | null {
  const wiki = match[2] !== undefined;
  const embedded = (wiki ? match[1] : match[3]) === '!';
  const [destination = '', alias] = (wiki ? match[2]! : inlineDestination(match[5]!)).split('|');

  if (!wiki && /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(destination)) return null;

  const [target = '', ...fragments] = destination.split('#');

  return {
    raw: match[0],
    destination,
    target,
    label: alias ?? (wiki ? target || fragments.join('#') : match[4]!),
    fragment: fragments.join('#'),
    embedded,
    start: match.index,
    end: match.index + match[0].length
  };
}

function unresolvedWarning(ref: Reference, ambiguous: boolean): Warning['code'] {
  if (ambiguous) return 'ambiguous_link';

  return ref.embedded ? 'missing_attachment' : 'missing_link';
}

function resolveReference(path: string, ref: Reference, targets: ReferenceTargets) {
  const candidates = ref.target ? resolveTarget(path, decodeTarget(ref.target), targets) : [path];
  const resolved = candidates.length === 1 ? candidates[0] : undefined;
  const warnings: Warning[] = [];
  const links: Link[] = [];
  const attachments: string[] = [];

  if (!resolved)
    warnings.push({
      code: unresolvedWarning(ref, candidates.length > 1),
      path,
      target: ref.destination
    });
  else if (!targets.notes.has(resolved)) attachments.push(resolved);
  else {
    links.push({ ...ref, target: resolved });

    if (ref.embedded) warnings.push({ code: 'embedded_note', path, target: ref.destination });
  }

  return { links, attachments, warnings };
}

export type MarkdownReferences = {
  links: Link[];
  attachments: string[];
  warnings: Warning[];
};

export function markdownReferences(
  path: string,
  text: string,
  targets: ReferenceTargets
): MarkdownReferences {
  // A destination may hold one level of balanced parentheses, as in `Cells (draft).md`.
  const pattern = /(!?)\[\[([^\]\n]+)\]\]|(!?)\[([^\]\n]*)\]\(((?:[^()\n]|\([^()\n]*\))+)\)/g;
  const references = [...visibleText(text).matchAll(pattern)]
    .map(reference)
    .filter((ref) => ref !== null)
    .map((ref) => resolveReference(path, ref, targets));

  return {
    links: references.flatMap((ref) => ref.links),
    attachments: [...new Set(references.flatMap((ref) => ref.attachments))],
    warnings: references.flatMap((ref) => ref.warnings)
  };
}

function decodeTarget(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
