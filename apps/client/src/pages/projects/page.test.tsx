import { projectIdSchema, automaticProjectIcon, StudyError } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

test.unit.stable.for(['english', 'italian'] as const)(
  'opens the Projects page in %s',
  async (locale, { page, rpc, expect, screen }) => {
    rpc.given({
      'projects.project': {
        id: projectIdSchema.make(9007199254740993n),
        name: 'Biology',
        icon: automaticProjectIcon,
        examOn: null,
        createdAt: 1n,
        updatedAt: 1n
      }
    });
    const { router } = await page.open('/projects?project=9007199254740993', { locale });

    expect(
      await screen.findByRole('heading', { name: catalogs[locale].Projects })
    ).toBeInTheDocument();
    expect(router.state.location.search.project).toBe('9007199254740993');
  }
);

const biology = {
  id: projectIdSchema.make(9007199254740993n),
  name: 'Biology',
  icon: automaticProjectIcon,
  examOn: null,
  createdAt: 1n,
  updatedAt: 1n
};

test.unit.stable.for(['english', 'italian'] as const)(
  'names the subject while it opens in %s',
  async (locale, { page, rpc, expect, screen }) => {
    const opened = Promise.withResolvers<typeof biology>();

    rpc.given({ 'projects.projects': { items: [biology], next: null } });
    rpc.handle({ 'projects.project': () => opened.promise });
    await page.open('/projects?project=9007199254740993', { locale });

    expect(
      await screen.findByText(catalogs[locale].SubjectOpening.replace('{name}', 'Biology'))
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: catalogs[locale].ProjectSettingsDelete })
    ).toBeDisabled();
    opened.resolve(biology);
    expect(await screen.findByRole('link', { name: catalogs[locale].NewNote })).toBeVisible();
    expect(
      screen.getByRole('button', { name: catalogs[locale].ProjectSettingsDelete })
    ).toBeEnabled();
  }
);

test.unit.stable.for(['english', 'italian'] as const)(
  'explains a subject that did not open and retries it in %s',
  async (locale, { page, rpc, expect, screen, userEvent }) => {
    const user = userEvent.setup();
    let fail = true;

    rpc.given({ 'projects.projects': { items: [biology], next: null } });
    rpc.handle({
      'projects.project': () => {
        if (fail) throw new StudyError('transient', 'Offline');

        return biology;
      }
    });
    await page.open('/projects?project=9007199254740993', { locale });

    expect(
      await screen.findByRole('heading', { name: catalogs[locale].SubjectOpenErrorTitle })
    ).toBeVisible();
    expect(
      screen.getByText(catalogs[locale].SubjectOpenErrorBody.replace('{name}', 'Biology'))
    ).toBeVisible();
    expect(screen.getByText(catalogs[locale].SubjectNothingChanged)).toBeVisible();
    expect(
      screen.getByText(catalogs[locale].SubjectReadFailed.replace('{id}', '9007199254740993'))
    ).toBeVisible();
    expect(screen.getByRole('link', { name: catalogs[locale].AllProjects })).toHaveAttribute(
      'href',
      '/projects'
    );
    fail = false;
    await user.click(screen.getByRole('button', { name: catalogs[locale].SubjectTryAgain }));
    expect(await screen.findByRole('link', { name: catalogs[locale].NewNote })).toBeVisible();
  }
);
