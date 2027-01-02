import { catalogs, createLocalization } from '@study/localization';
import type { ErrorKind } from '@study/server/api';
import { ContextMenu, ContextMenuPopup, ContextMenuTrigger } from '@study/ui';
import { fireEvent, render, screen } from '@testing-library/react';

import {
  AiFailureActions,
  aiFailureMessage,
  AiFailureMenuItems,
  aiFailureToastAction,
  settingsOffered
} from '#client/lib/ai-failure.tsx';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

const copy = catalogs.english;

const settings = copy.AiReadinessOpenSettings;

const retry = { label: copy.Retry, onClick: () => undefined };

const cases: {
  kind: ErrorKind;
  message?: string;
  actions: string[];
}[] = [
  { kind: 'auth', message: 'AiFailureAuth', actions: [settings, copy.Retry] },
  { kind: 'config', message: 'AiFailureConfig', actions: [settings, copy.Retry] },
  {
    kind: 'model_unavailable',
    message: 'AiFailureModelUnavailable',
    actions: [settings, copy.Retry]
  },
  { kind: 'rate_limited', message: 'AiFailureRateLimited', actions: [copy.Retry, settings] },
  { kind: 'transient', message: 'AiFailureTransient', actions: [copy.Retry] },
  { kind: 'not_found', actions: [copy.Retry] }
];

test.for(cases)('$kind offers the same way out on every surface', async (failure, { expect }) => {
  const { kind, message, actions } = failure;
  const { wrapper } = rpcHandlersTransport({});
  const names = (role: string) => screen.getAllByRole(role).map(({ textContent }) => textContent);

  expect(aiFailureMessage(kind)).toBe(message);
  expect(aiFailureToastAction(kind, createLocalization('english').t)?.children).toBe(
    actions.includes(settings) ? settings : undefined
  );

  const banner = render(<AiFailureActions kind={kind} retry={retry} />, { wrapper });

  expect(names('button')).toEqual(actions);
  banner.rerender(<AiFailureActions kind={kind} retry={retry} quiet />);
  expect(names('button')).toEqual(actions);
  banner.unmount();

  render(
    <ContextMenu>
      <ContextMenuTrigger>Failed work</ContextMenuTrigger>
      <ContextMenuPopup>
        <AiFailureMenuItems kind={kind} retry={retry} />
      </ContextMenuPopup>
    </ContextMenu>,
    { wrapper }
  );
  fireEvent.contextMenu(screen.getByText('Failed work'));
  await screen.findAllByRole('menuitem');
  expect(names('menuitem')).toEqual(actions);
});

test('Settings is already offered only by a failure it can fix, during setup', ({ expect }) => {
  expect(settingsOffered('setup', 'auth')).toBe(true);
  expect(settingsOffered('setup', 'rate_limited')).toBe(false);
  expect(settingsOffered('setup', null)).toBe(false);
  expect(settingsOffered('ready', 'auth')).toBe(false);
});
