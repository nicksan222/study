import { projectSchema, automaticProjectIcon } from '@study/contracts';
import type { ProjectIcon } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';
import { Schema } from 'effect';

import { SubjectIconEditor } from './subject-icon-editor';

const en = catalogs.english;

const project = Schema.decodeUnknownSync(projectSchema)({
  id: 91n,
  name: 'Cell Biology',
  icon: automaticProjectIcon,
  examOn: null,
  createdAt: 1n,
  updatedAt: 1n
});

function mount(
  { rpcTestTransport, render }: Pick<test.unit.Context, 'rpcTestTransport' | 'render'>,
  save: (input: unknown) => Promise<unknown>,
  icon: ProjectIcon = automaticProjectIcon
) {
  const transport = rpcTestTransport(async (tag, input) => {
    if (tag !== 'projects.setIcon') throw new Error(`Unexpected ${tag}`);

    return save(input);
  });

  return render(<SubjectIconEditor project={{ ...project, icon }} />, {
    wrapper: transport.wrapper
  });
}

test.unit.stable(
  'saves a valid custom monogram with exact subject identity, closing the reviewed dialog',
  async ({ fireEvent, screen, expect, waitFor, rpcTestTransport, render, vi }) => {
    const save = vi.fn().mockImplementation(async (input) => ({ ...project, icon: input.icon }));

    mount({ rpcTestTransport, render }, save);

    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconChange }));
    expect(screen.getByText('CB')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconCustom }));
    const input = screen.getByRole('textbox', { name: en.SubjectIconLetters });

    fireEvent.change(input, { target: { value: 'ABCD' } });
    expect(screen.getByRole('button', { name: en.Save })).toBeDisabled();
    fireEvent.change(input, { target: { value: 'bio' } });
    fireEvent.click(screen.getByRole('button', { name: en.Save }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledExactlyOnceWith({
        id: project.id,
        icon: { kind: 'monogram', value: 'BIO', color: 'neutral' }
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }
);

test.unit.stable(
  'restores automatic mode without storing the derived initials',
  async ({ fireEvent, screen, waitFor, expect, rpcTestTransport, render, vi }) => {
    const save = vi.fn().mockResolvedValue(project);

    mount({ rpcTestTransport, render }, save, { kind: 'monogram', value: 'BIO', color: 'neutral' });
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconChange }));
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconAutomatic }));
    fireEvent.click(screen.getByRole('button', { name: en.Save }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledExactlyOnceWith({ id: project.id, icon: automaticProjectIcon })
    );
  }
);

test.unit.stable(
  'retains custom letters on save failure and allows explicit retry',
  async ({ fireEvent, screen, expect, rpcTestTransport, render, vi }) => {
    const save = vi.fn().mockRejectedValue(new Error('offline'));

    mount({ rpcTestTransport, render }, save);
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconChange }));
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconCustom }));
    fireEvent.change(screen.getByRole('textbox', { name: en.SubjectIconLetters }), {
      target: { value: 'BIO' }
    });
    fireEvent.click(screen.getByRole('button', { name: en.Save }));
    expect(await screen.findByText(en.SubjectIconSaveFailed)).toBeVisible();
    expect(screen.getByRole('textbox', { name: en.SubjectIconLetters })).toHaveValue('BIO');
    expect(screen.getByRole('button', { name: en.Save })).toBeEnabled();
  }
);

test.unit.stable(
  'saves a searched symbol with its selected color and survives reopening the editor',
  async ({ fireEvent, screen, waitFor, expect, rpcTestTransport, render, vi }) => {
    const save = vi.fn().mockImplementation(async (input) => ({ ...project, icon: input.icon }));
    const view = mount({ rpcTestTransport, render }, save);

    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconChange }));
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconSymbols }));
    fireEvent.change(screen.getByRole('searchbox', { name: en.SubjectIconSearch }), {
      target: { value: en.SubjectSymbolAtom }
    });
    fireEvent.click(screen.getByRole('radio', { name: en.SubjectSymbolAtom }));
    fireEvent.click(screen.getByRole('radio', { name: en.SubjectColorViolet }));
    fireEvent.click(screen.getByRole('button', { name: en.Save }));
    const icon = { kind: 'symbol', value: 'atom', color: 'violet' } as const;

    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ id: project.id, icon }));
    view.rerender(<SubjectIconEditor project={{ ...project, icon }} />);
    fireEvent.click(await screen.findByRole('button', { name: en.SubjectIconChange }));
    expect(screen.getByRole('radio', { name: en.SubjectSymbolAtom })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(screen.getByRole('radio', { name: en.SubjectColorViolet })).toHaveAttribute(
      'aria-checked',
      'true'
    );
  }
);

test.unit.stable(
  'saves a selected emoji as a typed icon rather than a monogram',
  async ({ fireEvent, screen, waitFor, expect, rpcTestTransport, render, vi }) => {
    const save = vi.fn().mockImplementation(async (input) => ({ ...project, icon: input.icon }));

    mount({ rpcTestTransport, render }, save);
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconChange }));
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconEmojis }));
    fireEvent.click(screen.getByRole('radio', { name: `${en.SubjectIconEmojiLabel} 📚` }));
    fireEvent.click(screen.getByRole('button', { name: en.Save }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledExactlyOnceWith({
        id: project.id,
        icon: { kind: 'emoji', value: '📚', color: 'neutral' }
      })
    );
  }
);

test.unit.stable(
  'retains unsaved icon choices across repeated mode clicks and switching modes',
  ({ fireEvent, screen, expect, rpcTestTransport, render, vi }) => {
    mount({ rpcTestTransport, render }, vi.fn());
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconChange }));
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconSymbols }));
    fireEvent.click(screen.getByRole('radio', { name: en.SubjectSymbolAtom }));
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconSymbols }));
    expect(screen.getByRole('radio', { name: en.SubjectSymbolAtom })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconEmojis }));
    fireEvent.click(screen.getByRole('button', { name: en.SubjectIconSymbols }));
    expect(screen.getByRole('radio', { name: en.SubjectSymbolAtom })).toHaveAttribute(
      'aria-checked',
      'true'
    );
  }
);
