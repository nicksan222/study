const previewLength = 160;

/** One line of plain text from Markdown, cut at a word near the preview length. */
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
