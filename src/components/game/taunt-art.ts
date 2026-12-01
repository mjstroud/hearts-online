/**
 * The taunts' drawings (ART.md's art pass), by taunt id. Only TauntArt.svelte imports this, so drawings load
 * with the taunts' lazy layer, never with the game page. A taunt without one shows its emoji: every taunt, for now.
 *
 * A drawing is a small Svelte component of inline SVG (never {@html}), one per taunt, named for its id
 * (taunt-art/Tomato.svelte, say). TauntArt puts it in a fixed square and the layer does all the moving, so it
 * only draws:
 * - Its <svg> fills the square (TauntArt sizes it), with its viewBox centred on the drawing's middle so it
 *   turns and squashes about it: "-14 -14 28 28" for an emote, "-19 -19 38 38" for a throw.
 * - The square is EMOTE_PX (28px) in the tray and an emote's bubble, and THROW_PX (38px) for a throw at the
 *   table, which is only ever scaled down from there (taunt-client.ts).
 * - `at` says where it is: 'tray' (still, and a throw draws only its in-flight state there) or 'table'.
 * - A throw at the table draws both its states: in flight in a group with data-state="air", and landed (a
 *   splat, a squashed fish, a resting rose) in one with data-state="landed". The layer's CSS fades from one
 *   to the other as it lands, when a splat's squash starts (TauntLayer's art-air and art-landed). With reduced
 *   motion only the landed group shows, so it has to make sense alone.
 * - Colours on the shapes, nothing that loops forever, and no filters, masks or images (ART.md's drawing spec).
 */
import type { Component } from 'svelte';

export interface DrawingProps {
  at: 'tray' | 'table';
}

/** Taunt id to drawing. Add one with its import, as `['tomato', Tomato]`. */
export const DRAWINGS = new Map<string, Component<DrawingProps>>([]);

export const drawingOf = (id: string): Component<DrawingProps> | null => DRAWINGS.get(id) ?? null;
