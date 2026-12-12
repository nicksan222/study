export function telemetryTestEnvironment(endpoint: string) {
  return {
    // On macOS, the source server uses Homebrew to locate its SQLite library.
    PATH: Bun.env.PATH,
    HOME: Bun.env.HOME,
    STUDY_DATABASE: ':memory:',
    STUDY_OBSERVE: '1',
    OBSERVE_ENDPOINT: endpoint,
    OBSERVE_APP_KEY: '',
    OBSERVE_APP_SECRET: ''
  };
}
