import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { stamp } from './backup';

/** What the privacy page says goes after a while goes by itself, as the server starts and then every day. */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-prune-test-'));
process.env.DATABASE_PATH = path.join(dir, 'test.db');
const DAY = 24 * 60 * 60 * 1000;

/** db.ts keeps its connection and timer on globalThis. Let go of both, so importing it is a fresh start. */
const g = globalThis as { __heartsDb?: { close(): void }; __heartsStmts?: unknown; __heartsPrune?: ReturnType<typeof setInterval> };
async function start() {
  clearInterval(g.__heartsPrune);
  g.__heartsDb?.close();
  delete g.__heartsDb;
  delete g.__heartsStmts;
  delete g.__heartsPrune;
  vi.resetModules();
  return import('./db');
}
afterEach(() => void vi.useRealTimers());

it('deletes what admins did after a year and old copies after 14 days, with nobody doing anything', async () => {
  vi.useFakeTimers({ now: Date.now(), toFake: ['Date', 'setInterval', 'clearInterval'] });
  const first = await start();
  const cat = first.sql('SELECT id FROM users LIMIT 1').get() as { id: number };
  const did = (days: number) => first.sql("INSERT INTO admin_actions (at, admin_id, action) VALUES (?, ?, 'rename')").run(Date.now() - days * DAY, cat.id);
  const copy = (days: number) => fs.writeFileSync(path.join(dir, `pre-v11-${stamp(Date.now() - days * DAY)}.db`), 'x');
  for (const days of [366, 364.5, 1]) did(days);
  for (const days of [15, 13.5, 1]) copy(days);
  // The newest database, asked straight, so nothing is pruned by looking.
  const left = () => [(g.__heartsDb as unknown as typeof first.db).prepare('SELECT * FROM admin_actions').all().length, fs.readdirSync(dir).filter((f) => f.startsWith('pre-')).length];
  expect(left()).toEqual([3, 3]);
  await start();
  expect(left()).toEqual([2, 2]);
  vi.advanceTimersByTime(DAY);
  expect(left()).toEqual([1, 1]);
});
