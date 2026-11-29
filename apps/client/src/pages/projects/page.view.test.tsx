import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { NewSubjectContext } from '#client/features/collections/index.ts';
import { LanguageProvider } from '#client/lib/i18n.tsx';

import { PageView } from './page.view';

test.unit.stable.for(['english', 'italian'] as const)(
  'keeps the unselected workspace quiet in %s',
  (locale, { render, expect, screen }) => {
    render(
      <LanguageProvider locale={locale}>
        <PageView />
      </LanguageProvider>
    );
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  }
);

test.unit.stable.for(['english', 'italian'] as const)(
  'invites the first subject in %s',
  async (locale, { render, expect, screen, userEvent, vi }) => {
    const user = userEvent.setup();
    const setOpen = vi.fn();

    render(
      <LanguageProvider locale={locale}>
        <NewSubjectContext value={{ open: false, setOpen }}>
          <PageView noSubjects />
        </NewSubjectContext>
      </LanguageProvider>
    );
    expect(
      screen.getByRole('heading', { name: catalogs[locale].SubjectsEmptyTitle })
    ).toBeInTheDocument();
    expect(screen.getByText(catalogs[locale].SubjectsEmptyBody)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: catalogs[locale].NewProject }));
    expect(setOpen).toHaveBeenCalledWith(true);
  }
);
