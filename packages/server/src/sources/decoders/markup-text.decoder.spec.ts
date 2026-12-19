import { load, loadBuffer } from 'cheerio';
import { describe, expect, it } from 'vite-plus/test';

import { decodeMarkupText, markupEncoding } from './markup-text.decoder.ts';

const bytes = (latin1: string) => Uint8Array.from(latin1, (character) => character.charCodeAt(0));

describe('markup text decoding', () => {
  it.each([
    ['no declaration', '<p>caf\xe9</p>', 'windows-1252'],
    ['a charset attribute', '<META CHARSET=UTF-8><p>caf\xc3\xa9</p>', 'utf-8'],
    ['a self-closed charset attribute', '<meta charset=utf-8/><p>caf\xc3\xa9</p>', 'utf-8'],
    ['a quoted charset attribute', "<meta charset = 'ISO-8859-2' ><p>\xb1</p>", 'iso-8859-2'],
    [
      'a content type pragma',
      '<meta http-equiv="Content-Type" content="text/html; charset=windows-1251"><p>\xcf\xf0</p>',
      'windows-1251'
    ],
    [
      'a pragma written after its content',
      '<meta content="text/html; charset=koi8-r" http-equiv=content-type><p>\xcf</p>',
      'koi8-r'
    ],
    [
      'content without a pragma',
      '<meta content="text/html; charset=utf-8"><p>\xc3\xa9</p>',
      'windows-1252'
    ],
    [
      'a declaration inside a comment',
      '<!-- <meta charset=utf-8> --><p>\xc3\xa9</p>',
      'windows-1252'
    ],
    [
      'a declaration inside an attribute',
      "<html data-x='<meta charset=utf-8>'><p>\xc3\xa9</p>",
      'windows-1252'
    ],
    [
      'an unknown label before a known one',
      '<meta charset=bogus><meta charset=utf-8><p>\xc3\xa9</p>',
      'utf-8'
    ],
    ['a UTF-16 label read as ASCII', '<meta charset=utf-16><p>\xc3\xa9</p>', 'utf-8'],
    ['x-user-defined', '<meta charset=x-user-defined><p>\xe9</p>', 'windows-1252'],
    [
      'an XML declaration',
      '<?xml version="1.0" encoding="shift_jis"?><p>\x82\xa0</p>',
      'shift_jis'
    ],
    [
      'a meta element after an XML declaration',
      '<?xml version="1.0" encoding="iso-8859-5"?><meta charset=utf-8><p>\xc3\xa9</p>',
      'utf-8'
    ],
    ['a UTF-8 byte order mark', '\xef\xbb\xbf<meta charset=windows-1251><p>\xc3\xa9</p>', 'utf-8'],
    ['a little-endian byte order mark', '\xff\xfe<\0p\0>\0\xe9\0', 'utf-16le'],
    ['a big-endian byte order mark', '\xfe\xff\0<\0p\0>\0\xe9', 'utf-16be'],
    ['UTF-16 XML without a byte order mark', '<\0?\0x\0m\0l\0?\0>\0\xe9\0', 'utf-16le'],
    [
      'a declaration within the first 1024 bytes',
      `${' '.repeat(1000)}<meta charset=utf-8>\xc3\xa9`,
      'utf-8'
    ],
    [
      'a declaration past the first 1024 bytes',
      `${' '.repeat(1030)}<meta charset=utf-8>\xc3\xa9`,
      'windows-1252'
    ],
    ['an unfinished declaration', '<meta charset="utf-8', 'windows-1252']
  ])('reads %s', (_name, latin1, encoding) => {
    const input = bytes(latin1);

    expect(markupEncoding(input)).toBe(encoding);
    expect(load(decodeMarkupText(input)).root().text()).toBe(
      loadBuffer(Buffer.from(input)).root().text()
    );
  });
});
