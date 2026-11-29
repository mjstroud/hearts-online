/**
 * Birthday mode: the account named in BIRTHDAY_USERNAME wears a party hat at the table, and the table gets
 * some confetti, until BIRTHDAY_UNTIL (milliseconds since 1970). Both are settings on the server, never in
 * this public repo, so nobody's birthday is written down. Unset, unreadable or past that time, it's off.
 */
export function isBirthday(username: string, now = Date.now()): boolean {
  const who = process.env.BIRTHDAY_USERNAME?.trim().toLowerCase();
  const until = Number(process.env.BIRTHDAY_UNTIL);
  return !!who && Number.isFinite(until) && now < until && username.toLowerCase() === who;
}
