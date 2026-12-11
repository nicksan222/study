import { DarkThemeIcon, LightThemeIcon } from '@study/icons';
import { resolveTheme } from '@study/theme';
import type { Appearance, ThemeDefinition, ThemeColors } from '@study/theme';
import type { CSSProperties } from 'react';

function previewColor(
  colors: ThemeColors,
  keys: readonly (keyof ThemeColors)[],
  fallback: string
): string {
  return keys.map((key) => colors[key]).find((value) => value !== undefined) ?? fallback;
}

function paletteStyle(theme: ThemeDefinition, appearance: 'light' | 'dark'): CSSProperties {
  const { colors } = resolveTheme(theme, appearance);

  return {
    '--preview-canvas': previewColor(colors, ['background'], 'var(--background)'),
    '--preview-sidebar': previewColor(colors, ['sidebar'], 'var(--sidebar)'),
    '--preview-line': previewColor(colors, ['input', 'border'], 'var(--input)'),
    '--preview-accent': previewColor(colors, ['ring', 'primary'], 'var(--ring)')
  } as CSSProperties;
}

/**
 * Shows a theme's pale and deep accent tints as a pair of shaded spheres. The pale tint is the
 * accent a theme tunes to stand out on dark surfaces, so the light sphere takes the dark
 * appearance's ring and the dark sphere the light appearance's ring.
 */
export function ThemeSwatches({
  theme,
  selected = false
}: {
  theme: ThemeDefinition;
  selected?: boolean;
}) {
  return (
    <>
      {(['light', 'dark'] as const).map((appearance) => (
        <span
          key={appearance}
          className="theme-swatch"
          data-selected={selected || undefined}
          aria-hidden="true"
          style={paletteStyle(theme, appearance === 'light' ? 'dark' : 'light')}
        >
          {selected && (
            <span className="theme-swatch-badge">
              {appearance === 'light' ? <LightThemeIcon /> : <DarkThemeIcon />}
            </span>
          )}
        </span>
      ))}
    </>
  );
}

/** Draws a miniature workspace in a theme's light, dark or split system appearance. */
export function ThemeWireframe({
  theme,
  appearance
}: {
  theme: ThemeDefinition;
  appearance: Appearance;
}) {
  const modes = appearance === 'system' ? (['light', 'dark'] as const) : [appearance];

  return (
    <span className="theme-wireframe" aria-hidden="true">
      {modes.map((mode) => (
        <span key={mode} className="theme-wireframe-pane" style={paletteStyle(theme, mode)}>
          <span className="theme-wireframe-sidebar">
            <span />
            <span />
            <span />
          </span>
          <span className="theme-wireframe-main">
            <span />
            <span />
            <span />
            <span />
            <span />
          </span>
        </span>
      ))}
    </span>
  );
}
