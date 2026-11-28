/** What the taunt route and the cats' chatter share: one cooldown, one way onto the live stream. */

import { TAUNT_COOLDOWN_MS, type TauntEvent } from '../taunts';
import { sendToSeated } from './games';
import { type AttemptKey, type AttemptResult, peekLimit, rateLimit } from './rate-limit';

const cooldown = (gameId: string, userId: number): AttemptKey => ({ key: `taunt:${gameId}:${userId}`, limit: 1, windowMs: TAUNT_COOLDOWN_MS });

/**
 * One 15s cooldown per player, emotes and throws together. It's kept per table because the seven cats
 * are shared: Rosie can sit at several games at once. It lives in memory, so a restart resets it.
 */
export const takeTauntCooldown = (gameId: string, userId: number): AttemptResult => rateLimit([cooldown(gameId, userId)]);

/** Whether a player is still under that cooldown here, without starting one: the cats check it before choosing who speaks. */
export const tauntCoolingDown = (gameId: string, userId: number): boolean => !peekLimit([cooldown(gameId, userId)]).ok;

/** Every seated player gets the same event, through its own named live-stream event. Never throws. */
export const sendTaunt = (gameId: string, event: TauntEvent): void => sendToSeated(gameId, 'taunt', event);
