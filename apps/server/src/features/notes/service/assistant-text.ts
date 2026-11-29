/** @file Owns the plain-text presentation of Assistant chats: default titles and list previews. */

import type { Locale } from '@study/localization';
import { catalogs, text } from '@study/localization';

/** The name a chat carries until its first question renames it. */
export const assistantChatTitle = (language: Locale) => text(language, 'AssistantNewChat');

/** Whether a chat still carries the default name of any app language. */
export const isNewChatTitle = (title: string) =>
  (Object.keys(catalogs) as Locale[]).some((language) => assistantChatTitle(language) === title);

const previewLength = 160;

/**
 * Reduces an Assistant reply in Markdown to the plain sentence shown in the chat list:
 * markup, links and code fences go, their visible text stays, whitespace collapses and a long
 * reply ends on a whole word.
 */
export function plainPreview(markdown: string) {
  const plain = markdown
    .replace(/^\s*(```|~~~).*$/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\^[^\]]*\]/g, '')
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/gm, '')
    .replace(/^\s*([-*_]\s*){3,}$/gm, '')
    .replace(/^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-*:?\s*$/gm, '')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/(\*\*|__|~~)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(^|[^\w*])([*_])(?=\S)([^*_\n]*?\S)\2(?!\w)/g, '$1$3')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  const characters = [...plain];

  if (characters.length <= previewLength) return plain;

  const cut = characters.slice(0, previewLength - 1).join('');
  const word = characters[previewLength - 1] === ' ' ? cut : cut.slice(0, cut.lastIndexOf(' '));

  return `${(word.length > cut.length / 2 ? word : cut).trimEnd()}…`;
}
