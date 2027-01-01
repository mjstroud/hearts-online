import type { GameSettings } from '../engine/rules';
import type { GameKind } from '../kinds';

/** Turn a submitted RuleSettings form into raw settings input (checkboxes are absent when off). */
export function settingsFromForm(form: Record<string, string>): Partial<Record<keyof GameSettings, unknown>> {
  const out: Partial<Record<keyof GameSettings, unknown>> = {};
  if ('scoreLimit' in form) out.scoreLimit = form.scoreLimit === '' ? null : form.scoreLimit;
  if ('moveTimer' in form) out.moveTimer = form.moveTimer === '' ? null : form.moveTimer;
  if (form.rulesForm) {
    out.jackOfDiamonds = form.jackOfDiamonds === 'on';
    out.shootTheMoon = form.shootTheMoon === 'on';
    out.shootTheSun = form.shootTheSun === 'on';
    out.noPointsOnFirstTrick = form.noPointsOnFirstTrick === 'on';
  }
  // Its own marker: this switch sits outside the house-rules fieldset, which is disabled mid-game.
  if (form.watchesForm) out.showWatches = form.showWatches === 'on';
  // Likewise the pace option, which can change mid-game too.
  if (form.paceForm) out.autoFinish = form.autoFinish === 'on';
  // A marker of its own: a settings page open since before this switch came sends paceForm without it.
  if (form.forcedForm) out.autoPlay = form.autoPlay === 'on';
  // And restaurant mode, the one switch that only changes how the table looks.
  if (form.lookForm) out.restaurant = form.restaurant === 'on';
  return out;
}

/** Another game's house rules from its KindSettings form, or undefined when it didn't send any (they're locked mid-game). */
export function rulesFromForm(kind: GameKind, form: Record<string, string>): Record<string, unknown> | undefined {
  // The marker says which game's rules these are, in case an old tab's form is for another.
  if (form.kindRules !== kind) return undefined;
  if (kind === 'dominoes') {
    return {
      scoring: form.scoring,
      spinner: form.spinner,
      draw: form.draw === 'on',
      tiles: form.tiles === 'auto' ? 'auto' : Number(form.tiles),
      leftovers: form.leftovers === 'on',
      teams: form.teams === 'on',
    };
  }
  return { stickDealer: form.stickDealer === 'on' };
}
