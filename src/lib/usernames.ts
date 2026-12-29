/**
 * Accounts from before email sign-up have a username their owner chose. One made with an email address has only a
 * made-up one, "new:" and random letters: it picks the colour of their picture and is never shown. The ':' keeps
 * it out of reach of signing in and signing up, like "deleted:" and the dev tools' "dev:".
 */
export const hasUsername = (username: string): boolean => !username.includes(':');

/** What a table shows in place of a username, in fixed words nobody can choose as a name. */
export const BY_EMAIL = 'joined by email';

/** For /admin, where what tells people apart has to be something they can't change: "@gran", or "#42". */
export const adminHandle = ({ id, username }: { id: number; username: string }): string => (hasUsername(username) ? `@${username}` : `#${id}`);
