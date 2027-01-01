/** What the taunt route and the cats' chatter share: the cooldowns, and one way onto the live stream. */

import { TAUNT_COOLDOWN_MS, type TauntEvent } from '../taunts';
import { sendToSeated } from './games';
import { type AttemptKey, type AttemptResult, peekLimit, rateLimit } from './rate-limit';

/** The cats keep a longer one than people, so their chatter stays light. */
export const CAT_COOLDOWN_MS = 15_000;

const cooldown = (gameId: string, userId: number, windowMs: number): AttemptKey => ({ key: `taunt:${gameId}:${userId}`, limit: 1, windowMs });

/**
 * One cooldown per player, emotes and throws together. It's kept per table because the seven cats
 * are shared: Rosie can sit at several games at once. It lives in memory, so a restart resets it.
 */
export const takeTauntCooldown = (gameId: string, userId: number, windowMs = TAUNT_COOLDOWN_MS): AttemptResult =>
  rateLimit([cooldown(gameId, userId, windowMs)]);

/** Whether a cat is still under its cooldown here, without starting one: checked before choosing who speaks. */
export const catCoolingDown = (gameId: string, catId: number): boolean => !peekLimit([cooldown(gameId, catId, CAT_COOLDOWN_MS)]).ok;

/** Every seated player gets the same event, through its own named live-stream event. Never throws. */
export const sendTaunt = (gameId: string, event: TauntEvent): void => sendToSeated(gameId, 'taunt', event);
