import fs from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';

/**
 * The guard in Layout.astro that stops a second tap from sending a form twice. It's inline, so that it's there
 * before anything can be tapped, and so it's read out of the page here.
 */
const page = fs.readFileSync('src/layouts/Layout.astro', 'utf8');
const guard = page.slice(page.indexOf('let sent = null;'), page.indexOf("addEventListener('load'"));

interface Submit {
  target: object;
  defaultPrevented: boolean;
  preventDefault(): void;
}
function load() {
  let onSubmit!: (e: Submit) => void;
  new Function('addEventListener', guard)((type: string, fn: typeof onSubmit) => {
    expect(type).toBe('submit');
    onSubmit = fn;
  });
  /** Whether the form goes. `handled`: the page's own script has already dealt with it, as the chat box does. */
  return (form: object, handled = false) => {
    const e: Submit = { target: form, defaultPrevented: handled, preventDefault: () => (e.defaultPrevented = true) };
    onSubmit(e);
    return !e.defaultPrevented;
  };
}
afterEach(() => void vi.useRealTimers());

it('sends a form once however fast it’s tapped, and again after three seconds in case the first got lost', () => {
  vi.useFakeTimers({ now: 1_000_000 });
  const send = load();
  const [code, again] = [{}, {}];
  expect([send(code), send(code), send(code)]).toEqual([true, false, false]);
  // Another button's form is another matter.
  expect(send(again)).toBe(true);
  vi.advanceTimersByTime(2999);
  expect(send(again)).toBe(false);
  vi.advanceTimersByTime(1);
  expect(send(again)).toBe(true);
});

it('leaves forms that never leave the page alone', () => {
  const send = load();
  const chat = {};
  send(chat, true);
  expect(send(chat)).toBe(true);
});
