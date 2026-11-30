import type { openWebStack } from './stack.ts';

type App = Awaited<ReturnType<typeof openWebStack>>['app'];

const trigger = 'e2e_reject_workspace_preferences';

/**
 * Makes the real server reject workspace preference writes until disposed. A connection-local
 * trigger aborts the settings transaction, so the client sees the same failure as a database
 * fault and nothing in the persisted schema changes.
 */
export function rejectWorkspacePreferenceWrites(app: App) {
  const database = app.store.db;

  database.exec(
    ['INSERT', 'UPDATE']
      .map(
        (event) =>
          `CREATE TEMP TRIGGER ${trigger}_${event.toLowerCase()} BEFORE ${event} ON main.preferences
           WHEN NEW.scope = 'workspace'
           BEGIN SELECT RAISE(ABORT, 'Workspace preferences are unavailable'); END;`
      )
      .join('\n')
  );

  return {
    [Symbol.dispose]() {
      database.exec(
        `DROP TRIGGER IF EXISTS temp.${trigger}_insert; DROP TRIGGER IF EXISTS temp.${trigger}_update;`
      );
    }
  };
}
