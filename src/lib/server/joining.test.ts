import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// A throwaway database, set before the server modules open it.
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-test-')), 'test.db');
const { createUser } = await import('./auth');
const { createGame, loadGame } = await import('./games');
const { WRONG_CODE_LIMIT, codesBlocked, lookUpCode } = await import('./joining');
const { normalizeSettings } = await import('../engine/rules');

describe('join codes', () => {
  it('finds a game however the code is typed, and never counts a right one', async () => {
    const host = (await createUser('host', 'Host', 'long-enough-pw'))!;
    const id = createGame(host.id, 'Table', normalizeSettings({}));
    const code = loadGame(id)!.joinCode;
    for (let i = 0; i <= WRONG_CODE_LIMIT; i++) expect(lookUpCode(host.id, ` ${code.toLowerCase()} `)).toEqual({ id });
    expect(codesBlocked(host.id)).toBeNull();
  });

  it('stops one person guessing after 20 wrong codes, even with a right one, and nobody else', async () => {
    const guesser = (await createUser('guesser', 'Guesser', 'long-enough-pw'))!;
    const other = (await createUser('other', 'Other', 'long-enough-pw'))!;
    const id = createGame(other.id, 'Table', normalizeSettings({}));
    const code = loadGame(id)!.joinCode;
    for (let i = 0; i < WRONG_CODE_LIMIT; i++) {
      expect(lookUpCode(guesser.id, '000000')).toEqual({ error: expect.stringMatching(/No game/) });
    }
    expect(lookUpCode(guesser.id, code)).toEqual({ error: expect.stringMatching(/a lot of wrong codes/) });
    expect(codesBlocked(guesser.id)).not.toBeNull();
    expect(lookUpCode(other.id, code)).toEqual({ id });
  });
});
