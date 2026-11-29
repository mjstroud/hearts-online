import { DEFAULT_COLORS, THEME_KEYS, type Theme, type ThemeKey, readThemeInput } from '../themes';
import { type User, setUserTheme } from './auth';
import { takeAttempt } from './rate-limit';

/** Saves per person per 15 minutes: plenty for trying colours out, by the form or by /api/account/theme. */
export const THEME_SAVE_LIMIT = 60;
export const TOO_MANY_SAVES = 'That’s a lot of saves. Please wait a few minutes and try again.';

/** Counts one save (or reset) against someone's limit; false when they're over it. */
export const takeThemeAttempt = (userId: number) => takeAttempt([{ key: `theme:user:${userId}`, limit: THEME_SAVE_LIMIT }]);

const HEX = /^#[0-9a-f]{6}$/i;
const field = (form: Record<string, string>, key: ThemeKey) => (Object.hasOwn(form, key) ? form[key] : undefined);

/** Every colour the builder shows: the theme's own, and Color Block's wherever it leaves one alone. */
export function pickerColors(theme: Theme | null, form?: Record<string, string>): Record<ThemeKey, string> {
  const out = { ...DEFAULT_COLORS, ...theme?.colors };
  // After a refused save, the pickers keep what was tried, so it can be fixed rather than picked again.
  for (const key of THEME_KEYS) {
    const tried = form && field(form, key);
    if (tried && HEX.test(tried)) out[key] = tried.toLowerCase();
  }
  return out;
}

/** A submitted builder form as theme input: one field per colour, named by its key. Other fields are ignored. */
export function themeInputFromForm(form: Record<string, string>): { colors: Record<string, string> } {
  const colors: Record<string, string> = {};
  for (const key of THEME_KEYS) {
    const value = field(form, key);
    if (value !== undefined) colors[key] = value;
  }
  return { colors };
}

export type ThemeFormResult =
  | { done: 'saved' | 'reset'; theme: Theme | null }
  | { error: string; status: 400 | 429; colors: Record<ThemeKey, string> };

/**
 * The builder's form without JavaScript: intent=reset goes back to Color Block, anything else saves the
 * colours. The same checks as the JSON endpoint, so neither is a way round the other.
 */
export function submitThemeForm(user: User, form: Record<string, string>): ThemeFormResult {
  const colors = pickerColors(user.theme, form);
  if (!takeThemeAttempt(user.id)) return { error: TOO_MANY_SAVES, status: 429, colors };
  if (form.intent === 'reset') {
    setUserTheme(user.id, null);
    return { done: 'reset', theme: null };
  }
  const read = readThemeInput(themeInputFromForm(form));
  if ('error' in read) return { error: read.error, status: 400, colors };
  const saved = setUserTheme(user.id, read.theme);
  if ('error' in saved) return { error: saved.error, status: 400, colors };
  return { done: 'saved', theme: saved.theme };
}
