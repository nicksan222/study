import {
  defaultAppearancePreferences,
  defaultWorkspacePreferences,
  noteIdSchema
} from '@study/server/api';

import type { RpcFixtureValues } from '#client/lib/api/testing.tsx';

import type { Locale } from '../lib/i18n';

export const readyVoiceStatus = {
  state: 'ready',
  downloadedBytes: 740749632,
  totalBytes: 740749632,
  modelId: 'test-recognizer',
  models: [
    {
      id: 'test-recognizer',
      name: 'Test recognizer',
      languages: ['en', 'it'],
      languageDetection: 'automatic'
    }
  ]
} as const satisfies RpcFixtureValues['voice.status'];

export const missingNarratorStatus = {
  state: 'missing',
  downloadedBytes: 0,
  totalBytes: 139_000_000
} as const satisfies RpcFixtureValues['voice.narratorStatus'];

/** Empty, bounded product snapshots for route presentation tests. Individual journeys supply their own fixtures. */
export function pageTestValues(locale: Locale = 'english'): RpcFixtureValues {
  const snapshots: RpcFixtureValues = {
    'voice.status': {
      ...readyVoiceStatus,
      state: 'missing',
      downloadedBytes: 0
    },
    'voice.narratorStatus': missingNarratorStatus,
    'settings.voiceSettings': { filterSilence: true },
    'system.health': { protocolVersion: 1, workersRunning: true, testMode: false },

    'settings.modelUpdates': [],
    'settings.modelCatalog': { models: {}, recommendations: [] },
    'settings.appSettings': {
      language: locale === 'italian' ? 2 : 1,
      appearance: 3,
      zoomPercent: 100,
      onboarded: true
    },

    'settings.workspacePreferences': defaultWorkspacePreferences,
    'notes.noteSummaries': { items: [] },

    'settings.appearancePreferences': defaultAppearancePreferences,

    'notes.count': 0n,
    'pages.count': 0n,
    'materials.count': 0n,
    'sources.count': 0n,
    'learning.studySummary': { dueToday: 0, lastStudiedAt: null, retry: null },
    'projects.find': null,
    'projects.list': { items: [], next: null },
    'notes.list': { items: [], next: null },
    'notes.assistantChats': { items: [], next: null },
    'workflows.executions': { items: [], next: null },
    'workflows.agentProgress': [],
    'notes.thread': { items: [], next: null },
    'pages.list': { items: [], nextCursor: null },
    'pages.merges': [],
    'sources.list': { items: [], next: null },
    'materials.activeMaterialGenerations': [],
    'materials.list': { items: [], nextCursor: null },
    'shorts.list': { items: [], next: null },
    'shorts.requests': [],
    'shorts.storage': { count: 0, bytes: 0 },
    'shorts.availability': { available: true },
    'shorts.start': { id: null },
    'shorts.more': { outcome: 'not_started' },
    'shorts.watched': undefined,
    'themes.list': { items: [], next: null },

    'themes.selectedTheme': null,

    'auth.status': { signedIn: false, email: null, sharing: false },

    'auth.providers': [],

    'settings.llmSettings': {
      tiny: { provider: 1, model: 1 },
      medium: { provider: 1, model: 2 },
      smart: { provider: 1, model: 2 }
    },

    'notes.assistantNote': {
      id: noteIdSchema.parse(91n),
      projectIds: [],
      title: 'Assistant',
      titleSource: 'user',
      archivedAt: null,
      createdAt: 1n,
      updatedAt: 1n
    },

    'notes.assistantContext': {
      estimatedTokens: 0,
      maxTokens: 50000,
      autoCompact: true,
      lastCompactedAtMs: null
    }
  };

  return snapshots;
}
