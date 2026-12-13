import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { AssistantTool } from '#core/ai';

import { agentRulesSchema } from '../entities/agent-rules.entity.ts';
import { appSettingsSchema } from '../entities/app-settings.entity.ts';
import { appearancePreferencesSchema } from '../entities/appearance-preferences.entity.ts';
import { concurrencySettingsSchema } from '../entities/concurrency-settings.entity.ts';
import { llmSettingsSchema } from '../entities/llm-settings.entity.ts';
import { materialSettingsSchema } from '../entities/material-settings.entity.ts';
import { quizSettingsSchema } from '../entities/quiz-settings.entity.ts';
import { reviewSettingsSchema } from '../entities/review-settings.entity.ts';
import { workspacePreferencesSchema } from '../entities/workspace-preferences.entity.ts';
import { ModelSettingsService } from '../model-settings.service.ts';
import { SettingsService } from '../settings.service.ts';
import { parseSetting } from '../support/settings-input.ts';

const noInput = z.strictObject({});

const general = appSettingsSchema.omit({ username: true }).partial();

const appearance = appearancePreferencesSchema.partial();

const models = llmSettingsSchema.partial();

const workspace = workspacePreferencesSchema.partial();

const quiz = quizSettingsSchema.partial();

const review = reviewSettingsSchema.partial();

const materials = materialSettingsSchema.partial();

const concurrency = concurrencySettingsSchema.partial();

const instructions = agentRulesSchema.partial();

/** The current value with `patch` applied, valid as a whole. */
async function patched<T>(
  schema: z.ZodType<T>,
  current: T,
  patch: Partial<T>,
  save: (value: T) => unknown
): Promise<T> {
  const value = parseSetting(schema, { ...current, ...patch }, 'Invalid settings patch');

  await save(value);

  return value;
}

/** Local preferences the Assistant can read and change, one group per tool. */
@Injectable()
export class AssistantSettingsTools {
  constructor(
    private readonly settings: SettingsService,
    private readonly models: ModelSettingsService
  ) {}

  @AssistantTool({
    name: 'read_settings',
    description:
      'Read all current local application preferences before changing or explaining them.',
    inputSchema: noInput,
    mutates: false,
    when: 'Check current values and available settings.',
    examples: ['What settings can I change?', 'What is my current quiz difficulty?'],
    limits:
      'Returns local preferences only. Language 1=English/2=Italian; appearance 1=light/2=dark/3=system; ChatGPT model 1=Luna/2=Sol/3=Astra, provider=1. Preserve onboarding state unless explicitly asked.'
  })
  async readSettings() {
    return {
      general: await this.settings.appSettings(),
      appearance: await this.settings.appearancePreferences(),
      models: await this.models.llmSettings(),
      workspace: await this.settings.workspacePreferences(),
      quiz: await this.settings.quizSettings(),
      review: await this.settings.reviewSettings(),
      materials: await this.settings.materialSettings(),
      concurrency: await this.settings.concurrencySettings(),
      instructions: await this.settings.agentRules()
    };
  }

  @AssistantTool({
    name: 'update_general_settings',
    description: 'Change language, color scheme or interface zoom.',
    inputSchema: general,
    mutates: true,
    when: 'Use for language, appearance and zoom preferences.',
    examples: ['Switch to Italian and dark mode.'],
    limits:
      'Language 1=English, 2=Italian. Appearance 1=light, 2=dark, 3=system. Preserve onboarded unless explicitly requested.'
  })
  async updateGeneral(patch: z.infer<typeof general>) {
    return patched(appSettingsSchema, await this.settings.appSettings(), patch, async (value) =>
      this.settings.saveAppSettings(value)
    );
  }

  @AssistantTool({
    name: 'update_appearance_settings',
    description: 'Change contrast, glass opacity and animation duration.',
    inputSchema: appearance,
    mutates: true,
    when: 'Tune the visual interface without replacing themes.',
    examples: ['Increase contrast and reduce animations.'],
    limits: 'Percentages and milliseconds must stay within the schema bounds.'
  })
  async updateAppearance(patch: z.infer<typeof appearance>) {
    return patched(
      appearancePreferencesSchema,
      await this.settings.appearancePreferences(),
      patch,
      async (value) => this.settings.saveAppearancePreferences(value)
    );
  }

  @AssistantTool({
    name: 'update_model_settings',
    description: 'Change AI provider and model assignments for task tiers.',
    inputSchema: models,
    mutates: true,
    when: 'Change tiny, medium or smart tier selection.',
    examples: ['Use Sol for everyday tasks.'],
    limits:
      'ChatGPT uses provider 1 and models 1=Luna, 2=Sol, 3=Astra. API providers use their registered provider ID and one of their registered model IDs. Each supplied tier is a complete replacement; omit model inside that tier to restore automatic selection. Never changes sign-in credentials.'
  })
  async updateModels(patch: z.infer<typeof models>) {
    return patched(llmSettingsSchema, await this.models.llmSettings(), patch, (value) =>
      this.models.saveLlmSettings(value)
    );
  }

  @AssistantTool({
    name: 'update_workspace_settings',
    description:
      'Change writing, reading, export, sidebar display and automatic assistance preferences.',
    inputSchema: workspace,
    mutates: true,
    when: 'Tune autosave, spellcheck, font sizes, AI detail, automatic titles or answers, text/PDF conversion mode and strategy, sidebar density, compact navigation and time format, export format and expanded pages.',
    examples: ['Save notes every five seconds and use a larger reader font.'],
    limits:
      'Changes affect future actions; they do not rewrite existing content. Export formats are aid_json and csv.'
  })
  async updateWorkspace(patch: z.infer<typeof workspace>) {
    return patched(
      workspacePreferencesSchema,
      await this.settings.workspacePreferences(),
      patch,
      async (value) => this.settings.saveWorkspacePreferences(value)
    );
  }

  @AssistantTool({
    name: 'update_quiz_settings',
    description: 'Change quiz setup and generation defaults.',
    inputSchema: quiz,
    mutates: true,
    when: 'Tune question counts, ordering, answer shuffling, kinds, choice counts or difficulty.',
    examples: ['Make future quizzes challenging with six choices per question.'],
    limits:
      'Existing questions retain their content. Difficulty is easy, balanced or challenging; questionKind is all, choice or open.'
  })
  async updateQuiz(patch: z.infer<typeof quiz>) {
    return patched(quizSettingsSchema, await this.settings.quizSettings(), patch, async (value) =>
      this.settings.saveQuizSettings(value)
    );
  }

  @AssistantTool({
    name: 'update_review_settings',
    description: 'Change the daily allowance of new flashcards.',
    inputSchema: review,
    mutates: true,
    when: 'Adjust spaced-repetition study workload.',
    examples: ['Show ten new cards per day.'],
    limits: 'Does not reset existing review history or due dates.'
  })
  async updateReview(patch: z.infer<typeof review>) {
    return patched(
      reviewSettingsSchema,
      await this.settings.reviewSettings(),
      patch,
      async (value) => this.settings.saveReviewSettings(value)
    );
  }

  @AssistantTool({
    name: 'update_material_settings',
    description: 'Change material-processing preferences.',
    inputSchema: materials,
    mutates: true,
    when: 'Tune the existing sift preference.',
    examples: ['Disable material sifting.'],
    limits: 'No model downloads, deletion or regeneration are triggered.'
  })
  async updateMaterials(patch: z.infer<typeof materials>) {
    return patched(
      materialSettingsSchema,
      await this.settings.materialSettings(),
      patch,
      async (value) => this.settings.saveMaterialSettings(value)
    );
  }

  @AssistantTool({
    name: 'update_concurrency_settings',
    description: 'Change parallel AI work and queue limits.',
    inputSchema: concurrency,
    mutates: true,
    when: 'Control background model workload.',
    examples: ['Run one AI task at a time.'],
    limits:
      'Active work is preserved; limits apply to admission. Do not bypass provider usage limits.'
  })
  async updateConcurrency(patch: z.infer<typeof concurrency>) {
    return patched(
      concurrencySettingsSchema,
      await this.settings.concurrencySettings(),
      patch,
      async (value) => this.settings.saveConcurrencySettings(value)
    );
  }

  @AssistantTool({
    name: 'update_custom_instructions',
    description: 'Change user-authored instructions for individual AI tasks.',
    inputSchema: instructions,
    mutates: true,
    when: 'Customize pages, titles, answers, quizzes, flashcards, grading, transcription or question detection.',
    examples: ['Use concise descriptive titles and worked examples in pages.'],
    limits:
      'Each field allows at most 8000 characters. Empty restores built-in behavior. New instructions apply to future runs and cannot grant unavailable tools.'
  })
  async updateInstructions(patch: z.infer<typeof instructions>) {
    return patched(agentRulesSchema, await this.settings.agentRules(), patch, async (value) =>
      this.settings.saveAgentRules(value)
    );
  }
}
