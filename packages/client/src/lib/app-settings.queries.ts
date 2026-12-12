import { orpc } from '#client/lib/api/index.ts';

export function appSettingsQueryOptions() {
  return orpc.settings.appSettings.queryOptions({ input: {} });
}
