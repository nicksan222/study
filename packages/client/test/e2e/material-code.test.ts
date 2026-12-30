import { catalogs } from '@study/localization';
import { Appearance, Language } from '@study/server/api';

import { codeMaterials } from './fixtures/code-materials.ts';
import { test } from './harness/index.ts';

const copy = catalogs.english;

test('Material code reads as a numbered, coloured file', async ({
  context,
  page,
  rpc,
  setDevice,
  expect,
  expectScreenshot
}) => {
  const project = await rpc.client.projects.create({ name: 'Practical computing' });
  const settings = await rpc.client.settings.appSettings({});
  const paths = new Map<string, string>();

  for (const { name, code } of Object.values(codeMaterials)) {
    const source = await rpc.client.sources.create({
      projectId: project.id,
      name,
      bytes: new TextEncoder().encode(code)
    });

    paths.set(name, `/projects/${project.id}/sources/${source.id}?fromUploads=1`);
  }

  const { python, typescript, html, markdown, text: plain } = codeMaterials;
  const file = ({ name }: { name: string }) => page.getByRole('figure', { name, exact: true });
  const materials = page.getByRole('navigation', { name: copy.UploadedMaterials });
  const appearance = (value: Appearance) =>
    rpc.client.settings.saveAppSettings({
      ...settings,
      appearance: value,
      language: Language.ENGLISH
    });
  const open = (material: { name: string }) => page.goto(paths.get(material.name)!);
  // Plain text shows first, so colour is the sign that the grammar has loaded.
  const coloured = (material: { name: string }, token: string) =>
    expect(
      file(material).locator('pre span span').filter({ hasText: token }).first()
    ).toBeVisible();

  await context.grantPermissions(['clipboard-write']);
  await appearance(Appearance.DARK);
  await setDevice('desktop');
  await open(python);

  // Sidebar rows show every material's status, so captures wait until all extractions settle.
  for (const { name } of Object.values(codeMaterials))
    await expect(materials.getByRole('link', { name, exact: true })).toHaveAccessibleDescription(
      new RegExp(` · ${copy.UploadedMaterialsReady} · `)
    );

  await expectScreenshot('python', { ready: () => coloured(python, 'dataclass') });
  await open(typescript);
  await expectScreenshot('typescript', { ready: () => coloured(typescript, 'transaction') });
  await open(html);
  await expectScreenshot('html', { ready: () => coloured(html, 'figcaption') });
  await open(markdown);
  await expectScreenshot('markdown', { ready: () => coloured(markdown, 'Revision plan') });
  await open(plain);
  await expectScreenshot('text', {
    ready: () => expect(file(plain).getByText(/^Blot every core/)).toBeVisible()
  });

  await open(python);
  await coloured(python, 'dataclass');
  await file(python).getByRole('button', { name: copy.CopyText, exact: true }).click();
  await expect(
    file(python).getByRole('button', { name: copy.MaterialCopied, exact: true })
  ).toBeVisible();

  await appearance(Appearance.LIGHT);
  await setDevice('phone');
  await open(markdown);
  await expectScreenshot('markdown', { ready: () => coloured(markdown, 'Revision plan') });
  await open(python);
  await expectScreenshot('python', { ready: () => coloured(python, 'dataclass') });

  const text = file(python).locator('pre');
  const overflows = () => text.evaluate((element) => element.scrollWidth > element.clientWidth);
  const wrap = file(python).getByRole('button', { name: copy.MaterialWrapLines, exact: true });
  const summary = text.getByText('standard deviation');

  await expect.poll(overflows).toBe(true);
  await wrap.click();
  await expect(wrap).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(overflows).toBe(false);

  // The header stays in reach however far the file is read.
  await expectScreenshot('python-wrapped', {
    center: summary,
    ready: () => expect(wrap).toBeInViewport()
  });
});
