import {
  projectIdSchema,
  materialIdSchema,
  automaticProjectIcon,
  StudyError
} from '@study/contracts';
import { age, catalogs, countText, text } from '@study/localization';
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

test.unit.stable.for(['english', 'italian'] as const)(
  'shows what is waiting in the subject and links the next steps in %s',
  async (locale, { page, rpc, expect, screen, within }) => {
    rpc.given({
      'projects.project': biology,
      'learning.studySummary': {
        dueToday: 24,
        lastStudiedAt: BigInt(Math.floor(Date.now() / 1000) - 2 * 3600),
        retry: { materialId: materialIdSchema.make(7n), title: 'Glycolysis' }
      },
      'notes.count': 4n,
      'sources.count': 2n
    });
    await page.open('/projects?project=9007199254740993', { locale });

    const stats = within(
      await screen.findByRole('list', { name: catalogs[locale].SubjectStatsLabel })
    );

    expect(stats.getByText(countText(locale, 'card', 24))).toBeVisible();
    expect(stats.getByText(countText(locale, 'note', 4))).toBeVisible();
    expect(stats.getByText(countText(locale, 'material', 2))).toBeVisible();
    expect(
      stats.getByText(text(locale, 'SubjectLastStudied', { age: age(locale, 2 * 3600) }))
    ).toBeVisible();
    expect(screen.getByText(catalogs[locale].SubjectUpNext)).toBeVisible();
    expect(
      screen.getByRole('link', {
        name: text(locale, 'SubjectReviewDue', { cards: countText(locale, 'dueCard', 24) })
      })
    ).toHaveAttribute('href', '/projects/9007199254740993/flashcards');
    expect(
      screen.getByRole('link', { name: text(locale, 'SubjectRetry', { title: 'Glycolysis' }) })
    ).toHaveAttribute('href', '/projects/9007199254740993/practice/7');
  }
);

test.unit.stable.for(['english', 'italian'] as const)(
  'explains subject progress that did not load and retries it in %s',
  async (locale, { page, rpc, expect, screen, userEvent }) => {
    const user = userEvent.setup();
    const copy = catalogs[locale];
    let fail = true;

    rpc.given({
      'projects.project': biology,
      'learning.studySummary': { dueToday: 3, lastStudiedAt: null, retry: null },
      'sources.count': 2n
    });
    rpc.handle({
      'notes.count': () => {
        if (fail) throw new StudyError('transient', 'Offline');

        return 4n;
      }
    });
    await page.open('/projects?project=9007199254740993', { locale });

    expect(await screen.findByRole('heading', { name: copy.SubjectStatsLoadFailed })).toBeVisible();
    fail = false;
    await user.click(screen.getByRole('button', { name: copy.Retry }));
    expect(await screen.findByRole('list', { name: copy.SubjectStatsLabel })).toBeVisible();
    expect(screen.queryByRole('heading', { name: copy.SubjectStatsLoadFailed })).toBeNull();
  }
);

test.unit.stable.for(['english', 'italian'] as const)(
  'opens the subject details from the top bar in %s',
  async (locale, { page, rpc, expect, screen, within, userEvent }) => {
    const user = userEvent.setup();
    const copy = catalogs[locale];

    rpc.given({
      'projects.project': biology,
      'learning.studySummary': { dueToday: 3, lastStudiedAt: null, retry: null }
    });
    await page.open('/projects?project=9007199254740993', { locale });
    await screen.findByRole('list', { name: copy.SubjectStatsLabel });
    await user.click(screen.getByRole('button', { name: copy.SubjectDetails }));
    const details = within(await screen.findByRole('dialog', { name: copy.SubjectDetails }));

    expect(details.getByRole('button', { name: copy.SubjectWorkspaceManage })).toBeVisible();
    expect(details.getByRole('button', { name: copy.ProjectSettingsDelete })).toBeVisible();
    expect(
      details.getByRole('link', {
        name: text(locale, 'SubjectReviewDue', { cards: countText(locale, 'dueCard', 3) })
      })
    ).toHaveAttribute('href', '/projects/9007199254740993/flashcards');

    await user.click(details.getByRole('button', { name: copy.SubjectIconTitle }));
    expect(await screen.findByRole('dialog', { name: copy.SubjectIconTitle })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: copy.SubjectDetails })).not.toBeInTheDocument();
  }
);

test.unit.stable(
  'leaves out the next steps when nothing is waiting',
  async ({ page, rpc, expect, screen }) => {
    rpc.given({ 'projects.project': biology });
    await page.open('/projects?project=9007199254740993');

    expect(
      await screen.findByRole('list', { name: catalogs.english.SubjectStatsLabel })
    ).toBeVisible();
    expect(screen.queryByText(catalogs.english.SubjectUpNext)).not.toBeInTheDocument();
  }
);
