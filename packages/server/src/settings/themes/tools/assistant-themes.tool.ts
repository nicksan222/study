import { Injectable } from '@nestjs/common';
import { serializeTheme, themeFileSchema } from '@study/theme';
import type { ThemeFile } from '@study/theme';
import { z } from 'zod';

import { AssistantTool } from '#core/ai';

import { selectThemeInputSchema, themeIdInputSchema } from '../dto/theme-inputs.dto.ts';
import { themePageInputSchema } from '../dto/theme-page.dto.ts';
import type { ThemePage } from '../dto/theme-page.dto.ts';
import { ThemesService } from '../themes.service.ts';

const noInput = z.strictObject({});

/** Themes the Assistant can list, read, select, save and delete. */
@Injectable()
export class AssistantThemesTools {
  constructor(private readonly themes: ThemesService) {}

  @AssistantTool({
    name: 'list_themes',
    description: 'List available themes, following next with before for more pages.',
    inputSchema: themePageInputSchema,
    mutates: false,
    when: 'Discover available interface themes.',
    examples: ['Which themes can I use?'],
    limits: 'Returns theme metadata, at most 100 entries per page.'
  })
  async listThemes(input: z.infer<typeof themePageInputSchema>): Promise<ThemePage> {
    return this.themes.list(input);
  }

  @AssistantTool({
    name: 'read_theme',
    description: 'Read the full definition of a theme.',
    inputSchema: themeIdInputSchema,
    mutates: false,
    when: 'Inspect theme colors before editing.',
    examples: ['What colors does my theme use?'],
    limits: 'Use a theme ID from list_themes. Does not select the theme.'
  })
  async readTheme({ id }: z.infer<typeof themeIdInputSchema>): Promise<ThemeFile> {
    return this.themes.theme(id);
  }

  @AssistantTool({
    name: 'selected_theme',
    description: 'Read the selected theme ID, or null for the default.',
    inputSchema: noInput,
    mutates: false,
    when: 'Find the currently selected theme.',
    examples: ['Which theme is active?'],
    limits: 'Light, dark and system appearance are separate general settings.'
  })
  async selectedTheme(): Promise<string | null> {
    return this.themes.selectedTheme();
  }

  @AssistantTool({
    name: 'select_theme',
    description: 'Select an existing theme, or restore the default using null.',
    inputSchema: selectThemeInputSchema,
    mutates: true,
    when: 'The user asks to switch themes.',
    examples: ['Switch to my Ocean theme.'],
    limits: 'Read available IDs first. Does not change light/dark/system mode.'
  })
  async selectTheme(input: z.infer<typeof selectThemeInputSchema>): Promise<boolean> {
    await this.themes.select(input);

    return true;
  }

  @AssistantTool({
    name: 'save_theme',
    description: 'Create or replace a custom theme using its complete validated definition.',
    inputSchema: themeFileSchema,
    mutates: true,
    when: 'The user requests a custom theme or edits to an existing one.',
    examples: ['Make my custom theme a little warmer.'],
    limits:
      'Read an existing theme first and preserve unrelated tokens. Built-in themes cannot be overwritten; use a new custom ID.'
  })
  async saveTheme(theme: ThemeFile): Promise<ThemeFile> {
    return this.themes.save({ json: serializeTheme(theme) });
  }

  @AssistantTool({
    name: 'delete_theme',
    description: 'Delete a custom theme; a deleted active theme falls back to the default.',
    inputSchema: themeIdInputSchema,
    mutates: true,
    when: 'The user explicitly asks to delete a named custom theme.',
    examples: ['Delete my Ocean theme.'],
    limits: 'Resolve its exact ID first. Built-in themes cannot be deleted. Deletion is permanent.'
  })
  async deleteTheme(input: z.infer<typeof themeIdInputSchema>): Promise<boolean> {
    await this.themes.delete(input);

    return true;
  }
}
