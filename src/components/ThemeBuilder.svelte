<script lang="ts">
  import { onMount, tick } from 'svelte';
  import {
    DEFAULT_COLORS,
    THEME_KEYS,
    THEME_LABELS,
    type ThemeKey,
    checkTheme,
    parseTheme,
    readThemeInput,
    themeColor,
    themeStyle,
  } from '../lib/themes';

  type Colors = Record<ThemeKey, string>;

  /**
   * The colour pickers on /account/theme. Rendered on the server as a plain form that posts to the page,
   * so it works without JavaScript; once it loads, it recolours the whole page as you pick, checks the
   * colours as you go, and saves through /api/account/theme without leaving the page.
   */
  interface Props {
    /** What the pickers start at: your saved colours, or the ones a refused save just tried. */
    colors: Colors;
    /** Your saved colours, with Color Block's wherever you haven't changed one. */
    saved: Colors;
  }
  // Named, not a props object: that would pull a helper into the Svelte code every page shares, the game's too.
  const { colors: startColors, saved: startSaved }: Props = $props();

  const API = '/api/account/theme';
  const GROUPS: { title: string; keys: ThemeKey[] }[] = [
    { title: 'Table', keys: ['felt', 'plaque'] },
    { title: 'Cards', keys: ['back', 'cardInk'] },
    { title: 'Suits', keys: ['red', 'black', 'fourD', 'fourC'] },
    { title: 'Page', keys: ['page'] },
  ];
  const OFFLINE = 'Couldn’t reach the server. Check your connection and try again.';

  const uid = $props.id();
  // svelte-ignore state_referenced_locally
  let colors = $state<Colors>({ ...startColors });
  // svelte-ignore state_referenced_locally
  let saved = $state<Colors>({ ...startSaved });
  /** What <html> wore for the saved colours: the page's own attribute until the first save. */
  let savedStyle = $state<string | null>(null);
  let savedBar = $state('');
  /** The colours from before "Back to Color Block", to put back until something else changes. */
  let beforeReset = $state<Colors | null>(null);
  let live = $state(false);
  let busy = $state<'save' | 'reset' | null>(null);
  let status = $state<{ ok: boolean; text: string } | null>(null);

  const read = (c: Colors) => {
    const r = readThemeInput({ colors: c });
    return 'theme' in r ? r.theme : null;
  };
  const theme = $derived(read(colors));
  const problems = $derived(checkTheme(theme));
  const dirty = $derived(THEME_KEYS.some((k) => colors[k] !== saved[k]));
  const blocked = $derived(problems.errors.length > 0);

  // Each problem shows once, under the last colour it involves, and marks every colour it involves.
  const notes = $derived([
    ...problems.errors.map((p, i) => ({ ...p, id: `${uid}-e${i}`, error: true })),
    ...problems.warnings.map((p, i) => ({ ...p, id: `${uid}-w${i}`, error: false })),
  ]);
  const lastKey = (keys: ThemeKey[]) => THEME_KEYS[Math.max(...keys.map((k) => THEME_KEYS.indexOf(k)))];

  // The whole page shows the picked colours. They go on <html>, as the server writes a saved theme, because
  // the suit colours are worked out there: set on anything smaller, the cards wouldn't change.
  // A refused page colour stays in its own swatch only: worn by the whole page, it would hide its own error.
  $effect(() => {
    if (!live) return;
    const pageBad = problems.errors.some((p) => p.keys.includes('page'));
    const shown = pageBad ? read({ ...colors, page: saved.page }) : theme;
    const style = dirty ? themeStyle(shown) : savedStyle;
    const html = document.documentElement;
    if (style) html.setAttribute('style', style);
    else html.removeAttribute('style');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dirty ? themeColor(shown) : savedBar);
  });

  onMount(() => {
    savedStyle = document.documentElement.getAttribute('style');
    savedBar = document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? themeColor(null);
    live = true;
    // Drop ?theme=… once it's been shown, so a reload doesn't say it again.
    const url = new URL(location.href);
    if (url.searchParams.has('theme')) {
      url.searchParams.delete('theme');
      history.replaceState(history.state, '', url);
    }
  });

  /** Our own news replaces the page's (from a save made before this loaded). */
  function say(next: { ok: boolean; text: string } | null) {
    for (const el of document.querySelectorAll('[data-theme-notice]')) el.remove();
    status = next;
  }

  function changed() {
    beforeReset = null;
    if (status) say(null);
  }

  async function send(method: 'PUT' | 'DELETE', body?: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
    try {
      const res = await fetch(API, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        // A request that hangs (a phone between wifi and cellular) mustn't leave the buttons stuck.
        signal: AbortSignal.timeout?.(15_000),
      });
      const data: unknown = await res.json().catch(() => ({}));
      return { status: res.status, data: data && typeof data === 'object' ? (data as Record<string, unknown>) : {} };
    } catch {
      return { status: 0, data: {} };
    }
  }

  /** The server's own words for what went wrong, or a fallback when something else answered. */
  function problem(code: number, data: Record<string, unknown>): string {
    if (code === 0) return OFFLINE;
    if (code === 401) return 'You’ve been signed out. Sign in again, then try once more.';
    if (typeof data.error === 'string' && data.error) return data.error;
    return 'Something went wrong on our end. Please try again.';
  }

  /** What the server now has saved: its colours, and the style attribute that goes with them. */
  function settle(data: Record<string, unknown>) {
    const next = parseTheme(data.theme);
    saved = { ...DEFAULT_COLORS, ...next?.colors };
    savedStyle = (typeof data.style === 'string' ? data.style : themeStyle(next)) || null;
    savedBar = themeColor(next);
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (busy || blocked) return;
    busy = 'save';
    say(null);
    const res = await send('PUT', { colors: { ...colors } });
    busy = null;
    if (res.status !== 200) return say({ ok: false, text: problem(res.status, res.data) });
    settle(res.data);
    say({ ok: true, text: 'Saved. Only you see these colours.' });
  }

  async function reset(e: MouseEvent) {
    e.preventDefault(); // the server's own reset is for pages without JavaScript
    if (busy) return;
    const before = { ...colors };
    busy = 'reset';
    say(null);
    const res = await send('DELETE');
    busy = null;
    if (res.status !== 200) return say({ ok: false, text: problem(res.status, res.data) });
    settle(res.data);
    colors = { ...saved };
    beforeReset = THEME_KEYS.some((k) => before[k] !== DEFAULT_COLORS[k]) ? before : null;
    say({ ok: true, text: 'Back to the default colours.' });
  }

  /** Back to what's saved, page and pickers both. */
  // The button pressed goes away with the change, so keyboard and screen-reader focus moves to Save.
  let saveButton = $state<HTMLButtonElement>();
  async function undo() {
    colors = { ...saved };
    changed();
    await tick();
    saveButton?.focus();
  }

  /** The colours from before a reset, back in the pickers to save again. */
  async function putBack() {
    if (!beforeReset) return;
    colors = { ...beforeReset };
    beforeReset = null;
    say({ ok: true, text: 'Your colours are back. Save to keep them.' });
    await tick();
    saveButton?.focus();
  }
</script>

<form method="post" action="/account/theme" class="panel panel-pad stack" onsubmit={save} aria-labelledby={`${uid}-title`}>
  <h2 class="panel-title" id={`${uid}-title`}>Colours</h2>
  {#each GROUPS as group (group.title)}
    <fieldset class="group">
      <legend class="label">{group.title}</legend>
      {#each group.keys as key (key)}
        {@const mine = notes.filter((n) => n.keys.includes(key))}
        <label class="pick" class:bad={mine.some((n) => n.error)} class:warn={mine.length > 0}>
          <input
            type="color"
            name={key}
            value={colors[key]}
            oninput={(e) => {
              colors[key] = e.currentTarget.value;
              changed();
            }}
            aria-invalid={mine.some((n) => n.error) || undefined}
            aria-describedby={mine.map((n) => n.id).join(' ') || undefined}
          />
          <span class="pick-name">{THEME_LABELS[key]}</span>
          <span class="hex" aria-hidden="true">{colors[key]}</span>
          {#if colors[key] !== DEFAULT_COLORS[key]}
            <button
              class="link reset-one"
              type="button"
              aria-label={`Reset ${THEME_LABELS[key]} to the default`}
              onclick={() => {
                colors[key] = DEFAULT_COLORS[key];
                changed();
              }}>Reset</button
            >
          {:else}<span></span>{/if}
        </label>
        {#each notes.filter((n) => lastKey(n.keys) === key) as note (note.id)}
          <p class="note" class:error={note.error} id={note.id}>{note.message}</p>
        {/each}
      {/each}
    </fieldset>
  {/each}

  {#if live}
    <p class="hint">{blocked ? 'Fix the colours marked in red to save.' : 'This page shows your colours as you pick them. Save to keep them.'}</p>
  {/if}
  <div class="row">
    <!-- Disabled only once this has loaded: without JavaScript the server does the checking. -->
    <button class="btn btn-primary" type="submit" name="intent" value="save" disabled={live && (!!busy || blocked)} bind:this={saveButton}>
      {busy === 'save' ? 'Saving…' : 'Save'}
    </button>
    {#if live && dirty}
      <button class="btn" type="button" disabled={!!busy} onclick={undo}>Undo changes</button>
    {/if}
    <button class="btn btn-ghost" type="submit" name="intent" value="reset" disabled={live && !!busy} onclick={reset}>
      {busy === 'reset' ? 'Resetting…' : 'Reset to default'}
    </button>
  </div>
  <!-- Always here, so screen readers announce what goes in it (a live region added with its news often isn't). -->
  <div class="say" role="status">
    {#if status?.ok}
      <p class="alert ok">
        {status.text}
        {#if beforeReset}<button class="link" type="button" onclick={putBack}>Undo</button>{/if}
      </p>
    {/if}
  </div>
  {#if status && !status.ok}<p class="alert" role="alert">{status.text}</p>{/if}
</form>

<style>
  /* No room taken while there's nothing to say (the form is a .stack, which spaces its children). */
  .say:empty {
    margin-top: calc(-1 * var(--gap, 16px));
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  /* A legend sits outside the fieldset's flex layout, so it brings its own space. */
  .group legend {
    padding: 0;
    margin-bottom: 8px;
  }

  /* The whole row opens the picker, and the name wraps rather than widening the page. */
  .pick {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    cursor: pointer;
  }

  .pick-name {
    min-width: 0;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.3;
  }

  .reset-one {
    font-size: 13px;
  }

  .hex {
    font-family: var(--font-mono);
    font-size: 12.5px;
    color: var(--faint);
  }

  input[type='color'] {
    -webkit-appearance: none;
    appearance: none;
    display: block;
    width: 56px;
    height: 44px;
    padding: 4px;
    border-radius: 11px;
    border: 1px solid var(--border-strong);
    background: rgb(var(--lo) / 0.25);
    cursor: pointer;
  }

  input[type='color']::-webkit-color-swatch-wrapper {
    padding: 0;
  }

  input[type='color']::-webkit-color-swatch {
    border: 0;
    border-radius: 7px;
  }

  input[type='color']::-moz-color-swatch {
    border: 0;
    border-radius: 7px;
  }

  .warn input[type='color'] {
    border-color: var(--gold);
  }

  .bad input[type='color'] {
    border-color: var(--heart);
    box-shadow: 0 0 0 1px var(--heart);
  }

  .note {
    margin-left: 68px;
    font-size: 13px;
    line-height: 1.4;
    color: var(--gold);
  }

  .note.error {
    color: var(--alert-ink);
  }

  /* Inline, so the padding makes it a fingertip's size to tap without moving the words around it. */
  .link {
    all: unset;
    padding: 12px 6px;
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }

  .link:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 2px;
  }

  @media (max-width: 400px) {
    /* Room for the words on a small phone: the notes sit under the colour rather than beside the swatch. */
    .note {
      margin-left: 0;
    }
  }
</style>
