import type { GameSettings } from '../engine/rules';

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
  // Likewise the pace options, which can change mid-game too.
  if (form.paceForm) {
    out.autoPlayLast = form.autoPlayLast === 'on';
    out.autoFinish = form.autoFinish === 'on';
  }
  // And restaurant mode, the one switch that only changes how the table looks.
  if (form.lookForm) out.restaurant = form.restaurant === 'on';
  return out;
}
