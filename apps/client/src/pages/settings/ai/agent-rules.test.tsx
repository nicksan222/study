import { agentRulesSchema, defaultAgentRules } from '@study/server/api';
import type { AgentRules } from '@study/server/api';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type * as __StudyMockType0 from '#client/pages/settings/ai/agent-rules.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

function createApi() {
  return {
    read: vi.fn<() => Promise<AgentRules>>(),
    save: vi.fn<(rules: AgentRules) => Promise<object>>()
  };
}

let api: ReturnType<typeof createApi>;

let AgentRulesSettings: typeof __StudyMockType0.AgentRulesSettings;

test.beforeEach(async ({ moduleMocks }) => {
  api = createApi();
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  const __studyMockModule0 = await import('./agent-rules');

  AgentRulesSettings = __studyMockModule0.AgentRulesSettings;
});

test.beforeEach(() => {
  vi.clearAllMocks();
  api.read.mockResolvedValue(defaultAgentRules);
  api.save.mockResolvedValue({});
});

function mount({
  rpcTestTransport,
  render
}: Pick<ClientTestContext, 'rpcTestTransport' | 'render'>) {
  const fixture = rpcTestTransport(async (tag, input) => {
    if (tag === 'settings.agentRules') return api.read();

    if (tag === 'settings.saveAgentRules') {
      const value = agentRulesSchema.parse(input);

      await api.save(value);

      api.read.mockResolvedValue(value);
      await fixture.notify();

      return {};
    }

    throw new Error(`Unexpected endpoint ${tag}`);
  });

  render(<AgentRulesSettings />, { wrapper: fixture.wrapper });

  return fixture;
}

test('keeps drafts when switching tasks and automatically saves each category', async ({
  expect
}) => {
  mount({ rpcTestTransport, render });
  const user = userEvent.setup();
  const pages = await screen.findByRole('textbox', { name: 'AgentRulesPages' });

  expect(pages).toHaveAttribute('maxlength', '8000');
  fireEvent.change(pages, { target: { value: 'Use clear headings.' } });

  await user.click(screen.getByRole('combobox', { name: 'AgentRulesTask' }));
  await user.click(await screen.findByRole('option', { name: 'AgentRulesTitles' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'AgentRulesTitles' }), {
    target: { value: 'Use short titles.' }
  });
  await waitFor(() =>
    expect(api.save).toHaveBeenLastCalledWith({
      ...defaultAgentRules,
      pages: 'Use clear headings.',
      titles: 'Use short titles.'
    })
  );
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'AgentRulesUseDefault' }));
  await waitFor(() =>
    expect(api.save).toHaveBeenLastCalledWith({
      ...defaultAgentRules,
      pages: 'Use clear headings.'
    })
  );
});

test('preserves unsaved text after failure and retries the same change', async ({ expect }) => {
  api.save.mockRejectedValueOnce(new Error('Unavailable'));
  mount({ rpcTestTransport, render });
  const input = await screen.findByRole('textbox', { name: 'AgentRulesPages' });

  fireEvent.change(input, { target: { value: 'Keep examples.' } });
  expect(await screen.findByText('AgentRulesSaveFailed')).toBeInTheDocument();
  expect(input).toHaveValue('Keep examples.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.queryByText('AgentRulesSaveFailed')).toBeNull());
  expect(api.save).toHaveBeenLastCalledWith({ ...defaultAgentRules, pages: 'Keep examples.' });
});

test('shows a recoverable load failure without editable defaults', async ({ expect }) => {
  api.read.mockRejectedValueOnce(new Error('Unavailable'));
  mount({ rpcTestTransport, render });
  expect(await screen.findByText('AgentRulesLoadFailed')).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('textbox', { name: 'AgentRulesPages' })).toBeEnabled();
});
