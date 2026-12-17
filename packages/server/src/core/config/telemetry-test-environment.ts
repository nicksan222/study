import { optionalEnvironment } from '@study/env';

export function telemetryTestEnvironment(endpoint: string) {
  return {
    // On macOS, the source server uses Homebrew to locate its SQLite library.
    PATH: optionalEnvironment('PATH'),
    HOME: optionalEnvironment('HOME'),
    STUDY_DATABASE: ':memory:',
    STUDY_OBSERVE: '1',
    OBSERVE_ENDPOINT: endpoint,
    OBSERVE_APP_KEY: '',
    OBSERVE_APP_SECRET: ''
  };
}
