import { assert, expect, test } from 'vite-plus/test';

import { canonicalText, documentSchema } from '../entities/document.entity.ts';
import { documentMarkdown } from '../support/markdown.shared.ts';
import { decodeHtml } from './html.decoder.ts';

const bytes = (value: string) => new TextEncoder().encode(value);

const valid = (value: unknown) => documentSchema.parse(value);

test('HTML extracts visible content and preserves URL fragments', () => {
  const document = decodeHtml({
    bytes: bytes(
      '<header>hidden</header><main><h1 id="top">Title</h1><p>Body &amp; detail</p><nav>menu</nav><style>bad</style><script>bad</script></main>'
    ),
    url: 'https://example.test/'
  });

  expect(document.blocks.map((block) => block.text)).toStrictEqual(['Title', 'Body & detail']);
  expect(document.blocks[0]!.anchor).toStrictEqual({
    type: 'url',
    url: 'https://example.test/',
    fragment: 'top'
  });
  expect(
    decodeHtml({
      bytes: bytes(
        '<main><div>Intro <b>detail</b></div><ul><li>Parent<ul><li>Child</li></ul>After</li></ul></main>'
      )
    }).blocks.map((block) => [block.kind, block.text])
  ).toStrictEqual([
    ['paragraph', 'Intro detail'],
    ['list_item', 'Parent\nChild\nAfter']
  ]);
  expect(
    decodeHtml({ bytes: bytes('<main><p>Attachment</p></main>') }).blocks[0]!.anchor
  ).toStrictEqual({ type: 'paragraph', index: 1 });
});

test('HTML retains nested lists, cell boundaries, language, links and supported marks', () => {
  const html = valid(
    decodeHtml({
      bytes: bytes(
        '<main><h3><strong>Title</strong></h3><ol start="3"><li>Parent<ul><li><em>Child</em></li></ul>After</li></ol><table><tr><th>A</th><td></td></tr></table><pre><code class="language-ts">let n = 1;</code></pre><p><a href="https://example.test/">Link</a></p><img src="external.png"></main>'
      )
    })
  );
  const [, list, table, code, link] = html.blocks.map((block) => block.content);

  expect(html.blocks.map((block) => block.text)).toStrictEqual([
    'Title',
    'Parent\nChild\nAfter',
    'A | ',
    'let n = 1;',
    'Link'
  ]);
  expect(
    list?.type === 'list_item' &&
      list.items.map((item) => [item.depth, item.ordered, item.start, item.continuation])
  ).toStrictEqual([
    [0, true, 3, false],
    [1, false, 1, false],
    [0, true, 3, true]
  ]);
  expect(table?.type === 'table' && table.rows[0]!.cells.map((cell) => cell.header)).toStrictEqual([
    true,
    false
  ]);
  expect(code?.type === 'code' && code.language).toBe('ts');
  expect(link?.type === 'paragraph' && link.inlines[0]!.type).toBe('link');
  expect(html.meta.omissions).toContain('embedded_media');

  for (const block of html.blocks) expect(block.text).toBe(canonicalText(block.content));
});

test('HTML preserves empty list ancestors without inventing continuations', () => {
  for (const [source, depths, continuations] of [
    ['<ul><li><ul><li>Child</li></ul></li></ul>', [0, 1], [false, false]],
    [
      '<ul><li><ul><li><ol><li>Child</li></ol></li></ul></li></ul>',
      [0, 1, 2],
      [false, false, false]
    ],
    [
      '<ul><li><ul><li>Child</li></ul>After<ul><li>Second</li></ul></li></ul>',
      [0, 1, 0, 1],
      [false, false, true, false]
    ]
  ] as const) {
    const content = valid(decodeHtml({ bytes: bytes('<main>' + source + '</main>') })).blocks[0]!
      .content;

    assert(content.type === 'list_item');
    expect(content.items.map((item) => item.depth)).toStrictEqual(depths);
    expect(content.items.map((item) => item.continuation)).toStrictEqual(continuations);
    expect(content.items[0]!.inlines).toHaveLength(0);
  }
});

test('HTML table cells retain paragraphs, empty paragraphs and surrounding inline text', () => {
  const result = valid(
    decodeHtml({
      bytes: bytes(
        '<main><table><tr><td>Before<p><strong>First</strong></p><p></p><div><p>Second</p></div>After</td><td></td></tr></table></main>'
      )
    })
  );
  const content = result.blocks[0]!.content;

  assert(content.type === 'table');
  const cell = content.rows[0]!.cells[0]!;

  expect(
    cell.paragraphs.map((inlines) => canonicalText({ type: 'paragraph', inlines }))
  ).toStrictEqual(['Before', 'First', '', 'Second', 'After']);
  expect(cell.paragraphs[1]).toStrictEqual([{ type: 'text', text: 'First', marks: ['strong'] }]);
  expect(content.rows[0]!.cells[1]!.paragraphs).toStrictEqual([[]]);
  expect(result.blocks[0]!.text).toBe('Before\nFirst\n\nSecond\nAfter | ');
});

test('HTML groups loose phrasing without breaking words or losing inline marks', () => {
  for (const tag of ['main', 'article', 'section', 'div']) {
    const result = decodeHtml({
      bytes: bytes(
        `<${tag} id="flow">inter<strong>national</strong> <a href="https://example.test">link</a><p>Next</p>end<em>ing</em></${tag}>`
      ),
      url: 'https://example.test/page'
    });
    const first = result.blocks[0]!.content;

    expect(result.blocks.map((block) => block.text)).toStrictEqual([
      'international link',
      'Next',
      'ending'
    ]);
    expect(first.type === 'paragraph' && first.inlines).toStrictEqual([
      { type: 'text', text: 'inter', marks: [] },
      { type: 'text', text: 'national', marks: ['strong'] },
      { type: 'text', text: ' ', marks: [] },
      { type: 'link', href: 'https://example.test/', text: 'link' }
    ]);
    expect(result.blocks[0]!.anchor).toStrictEqual({
      type: 'url',
      url: 'https://example.test/page',
      fragment: 'flow'
    });
  }
});

test('HTML list wrappers preserve descendants, paragraph boundaries and continuations', () => {
  const contents = [
    'Parent<ul><li>Child</li></ul>After',
    '<div>Parent<ul><li>Child</li></ul>After</div>',
    '<section><div><p>Parent</p><ul><li>Child</li></ul><p>After</p></div></section>'
  ].map((item) => {
    const result = valid(
      decodeHtml({
        bytes: bytes(`<ol start="3"><li>${item}</li><li><p>First</p><p>Second</p></li></ol>`)
      })
    );

    expect(result.blocks[0]!.text).toBe('Parent\nChild\nAfter\nFirst\nSecond');

    return result.blocks[0]!.content;
  });
  const content = contents[0]!;

  expect(contents[1]).toStrictEqual(content);
  expect(contents[2]).toStrictEqual(content);
  expect(
    content.type === 'list_item' &&
      content.items.map(({ depth, start, continuation }) => ({ depth, start, continuation }))
  ).toStrictEqual([
    { depth: 0, start: 3, continuation: false },
    { depth: 1, start: 1, continuation: false },
    { depth: 0, start: 3, continuation: true },
    { depth: 0, start: 4, continuation: false },
    { depth: 0, start: 4, continuation: true }
  ]);
});

test('HTML structural and unknown wrappers retain nested flow without splitting phrasing', () => {
  for (const wrapper of ['details open', 'study-wrapper']) {
    const tag = wrapper.split(' ')[0];
    const result = valid(
      decodeHtml({
        bytes: bytes(
          `<main><${wrapper}><summary>Topic</summary><p>Before</p><ul><li>Evidence</li></ul><table><tr><td>Cell</td></tr></table>inter<strong>national</strong></${tag}></main>`
        )
      })
    );

    expect(result.blocks.map((block) => [block.content.type, block.text])).toStrictEqual([
      ['paragraph', 'Topic'],
      ['paragraph', 'Before'],
      ['list_item', 'Evidence'],
      ['table', 'Cell'],
      ['paragraph', 'international']
    ]);
    const list = valid(
      decodeHtml({
        bytes: bytes(
          `<ol start="3"><li><${wrapper}><summary>Topic</summary><p>Before</p><ul><li>Evidence</li></ul><p>After</p>inter<strong>national</strong></${tag}></li></ol>`
        )
      })
    );
    const content = list.blocks[0]!.content;

    expect(list.blocks).toHaveLength(1);
    expect(list.blocks[0]!.text).toBe('Topic\nBefore\nEvidence\nAfter\ninternational');
    expect(
      content.type === 'list_item' &&
        content.items.map(({ depth, continuation }) => [depth, continuation])
    ).toStrictEqual([
      [0, false],
      [0, true],
      [1, false],
      [0, true],
      [0, true]
    ]);
  }
});

test.each([
  ['windows-1252 without a declaration', '<p>caf\xe9</p>', 'café'],
  ['a charset attribute', '<meta charset=utf-8><p>caf\xc3\xa9</p>', 'café'],
  [
    'a content type pragma',
    '<meta http-equiv="Content-Type" content="text/html; charset=windows-1251"><p>\xcf\xf0</p>',
    'Пр'
  ],
  ['an XML declaration', '<?xml version="1.0" encoding="shift_jis"?><p>\x82\xa0</p>', 'あ'],
  ['a byte order mark over a declaration', '\xef\xbb\xbf<meta charset=koi8-r><p>\xc3\xa9</p>', 'é'],
  ['a UTF-16 byte order mark', '\xff\xfe<\0p\0>\0\xe9\0<\0/\0p\0>\0', 'é'],
  ['an encoding that cannot be decoded', '<meta charset=iso-2022-kr><p>caf\xe9</p>', 'café']
])('HTML reads %s', (_name, latin1, text) => {
  const document = decodeHtml({
    bytes: Uint8Array.from(latin1, (character) => character.charCodeAt(0))
  });

  expect(document.blocks.map((block) => block.text)).toStrictEqual([text]);
});

test('HTML documents render as the Markdown a note body stores', () => {
  const markdown = documentMarkdown(
    decodeHtml({
      bytes: bytes(`<html><body>
        <article>
          <h1>Cells</h1>
          <p>The <strong>nucleus</strong> holds <em>DNA</em>, see <a href="https://example.test/a b">this page</a>.</p>
          <ul><li>Membrane<ul><li>Lipids</li></ul></li><li>Cytoplasm</li></ul>
          <ol><li>Prophase</li><li>Metaphase</li></ol>
          <table><tr><th>Part</th><th>Role</th></tr><tr><td>Ribosome</td><td>Protein</td></tr></table>
          <pre><code>let x = \`a\`;</code></pre>
        </article></body></html>`),
      url: 'https://example.test/'
    })
  );

  expect(markdown).toBe(
    [
      '# Cells',
      'The **nucleus** holds *DNA*, see [this page](https://example.test/a%20b).',
      '- Membrane\n   - Lipids\n- Cytoplasm',
      '1. Prophase\n2. Metaphase',
      '| Part | Role |\n| --- | --- |\n| Ribosome | Protein |',
      '```\nlet x = `a`;\n```'
    ].join('\n\n')
  );
});
