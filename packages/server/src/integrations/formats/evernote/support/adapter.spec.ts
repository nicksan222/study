import { expect, test } from 'vite-plus/test';

import { exportFile } from '../../../../../test/testing/export-fixtures.ts';
import { evernoteProvider } from './adapter.ts';

const plan = (notes: string) =>
  evernoteProvider.capabilities.import!.plan({
    files: [
      exportFile(
        'Biology.enex',
        `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd"><en-export>${notes}</en-export>`
      )
    ]
  });

const note = (title: string, body: string, rest = '') =>
  `<note><title>${title}</title><created>20240131T100000Z</created>${rest}<content><![CDATA[<?xml version="1.0" encoding="UTF-8" standalone="no"?><!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd"><en-note>${body}</en-note>]]></content></note>`;

test('imports formatted notes with their tags, tasks and attachments', () => {
  const result = plan(
    note(
      'Cells &amp; DNA',
      '<h1>Cells</h1><div>The <b>unit</b> of&nbsp;life, see <a href="https://example.com">this</a>.</div><div><br/></div><div><en-todo checked="true"/>Read</div><div><en-todo/>Revise</div><ul><li><div>One</div><ul><li>Nested</li></ul></li><li>Two</li></ul><table><tr><td>a | b</td><td>c</td></tr><tr><td>1</td><td>2</td></tr></table><en-media type="image/png" hash="78805a221a988e79ef3f42d7c5bfd418"/><div>After</div>',
      '<tag>exam prep</tag>'
    ).replace(
      '</note>',
      '<resource><data encoding="base64">aW1h\nZ2U=</data><mime>image/png</mime><resource-attributes><file-name>cell.png</file-name></resource-attributes></resource></note>'
    )
  );

  expect(result.warnings).toEqual([]);
  expect(result.notes).toMatchObject([
    {
      key: 'Cells & DNA.md',
      title: 'Cells & DNA',
      attachments: ['Cells & DNA/cell.png'],
      text: [
        '# Cells',
        'The **unit** of life, see [this](https://example.com).',
        '- [x] Read\n- [ ] Revise',
        '- One\n  - Nested\n- Two',
        '| a / b | c |\n| --- | --- |\n| 1 | 2 |',
        'cell.png',
        'After',
        '#exam-prep'
      ].join('\n\n')
    }
  ]);
  expect(result.files.map((file) => [file.path, atob(file.content)])).toEqual([
    ['Cells & DNA.md', result.notes[0]!.text],
    ['Cells & DNA/cell.png', 'image']
  ]);
});

test('reads the current checklist and code block markup', () => {
  const result = plan(
    note(
      'Lab',
      '<ul style="--en-todo:true;"><li style="--en-checked:true;"><div>Done</div></li><li style="--en-checked:false;"><div>Open</div></li></ul><div style="-en-codeblock:true;"><div>let a = 1;</div><div>  a += 1;</div></div>'
    )
  );

  expect(result.notes[0]?.text).toBe('- [x] Done\n- [ ] Open\n\n```\nlet a = 1;\n  a += 1;\n```');
});

test('gives notes with the same or unsafe titles their own stable names', () => {
  const later = note('A/B: ../c', '<div>Later</div>').replace('20240131', '20240201');
  const result = plan(`${later}${note('A/B: ../c', '<div>First</div>')}${note('Empty', '')}`);

  expect(result.notes.map(({ key, title, text }) => [key, title, text])).toEqual([
    ['A-B- ..-c.md', 'A/B: ../c', 'First'],
    ['A-B- ..-c (20240201T100000Z).md', 'A/B: ../c', 'Later']
  ]);
  expect(result.warnings).toEqual([{ code: 'empty_note', path: 'Empty.md', target: null }]);
});

test('refuses a file that is not an Evernote export', () => {
  expect(() =>
    evernoteProvider.capabilities.import!.plan({ files: [exportFile('a.enex', '<html></html>')] })
  ).toThrow('Not an Evernote export');
});
