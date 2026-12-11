import type { Locale } from './catalog.ts';
import { text } from './i18n.ts';
import { timestamp } from './time.ts';

export type Anchor =
  | { kind: 'time'; startMs: number; endMs: number }
  | { kind: 'page'; page: number }
  | { kind: 'text'; lineStart: number; lineEnd: number }
  | { kind: 'slide' | 'paragraph'; index: number }
  | { kind: 'url'; fragment?: string | null };

export function anchorLabel(l: Locale, a: Anchor): string | undefined {
  switch (a.kind) {
    case 'time':
      return timeAnchorLabel(a);
    case 'page':
      return text(l, 'SourceAnchorPage', { page: a.page });
    case 'text':
      return a.lineStart === a.lineEnd
        ? text(l, 'SourceAnchorLine', { line: a.lineStart })
        : text(l, 'SourceAnchorLineRange', { start: a.lineStart, end: a.lineEnd });
    case 'slide':
      return text(l, 'SourceAnchorSlide', { index: a.index });
    case 'paragraph':
      return text(l, 'SourceAnchorParagraph', { index: a.index });
    case 'url':
      return a.fragment == null ? undefined : `#${a.fragment}`;
  }
}

function timeAnchorLabel(a: Extract<Anchor, { kind: 'time' }>) {
  return Math.floor(a.endMs / 1000) > Math.floor(a.startMs / 1000)
    ? `${timestamp(a.startMs)}–${timestamp(a.endMs)}`
    : timestamp(a.startMs);
}
