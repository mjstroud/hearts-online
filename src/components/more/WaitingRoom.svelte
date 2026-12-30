<script lang="ts">
  import { onMount } from 'svelte';
  import type { ChatControls } from '../../lib/chat-client';
  import { houseRules } from '../../lib/house-rules';
  import { KINDS, type OtherKind, seatsText } from '../../lib/kinds';
  import type { GameAction, GameView } from '../../lib/types';
  import { SITE_NAME } from '../../lib/ui';
  import { BY_EMAIL, hasUsername } from '../../lib/usernames';
  import Avatar from '../Avatar.svelte';
  import ChatButton from '../game/ChatButton.svelte';

  /** The waiting room of any game but Hearts (Lobby.svelte's look): invite, seats and partners, house rules. */
  interface Props {
    view: GameView;
    act: (a: GameAction) => Promise<boolean>;
    leave: () => void;
    busy: boolean;
    chat: ChatControls;
  }
  let { view, act, leave, busy, chat }: Props = $props();

  let copied = $state<'code' | 'link' | null>(null);
  const kind = $derived(view.kind as OtherKind);
  const info = $derived(KINDS[kind]);
  const isOwner = $derived(view.me.isOwner);
  const count = $derived(view.players.length);
  const canStart = $derived(count >= info.min && count <= info.max);
  const rules = $derived(view.rules ? houseRules(kind, view.rules, view.settings, Math.min(Math.max(count, info.min === 2 ? 2 : info.min), info.max)) : []);
  /** The seat across from this one, once four are here and it's played in pairs. */
  const partner = (seat: number) => (view.teams && count === 4 ? view.players[(seat + 2) % 4] : null);

  // Only phones (and a few desktop browsers) have a share sheet, and the server can't tell, so look after mount.
  let canShare = $state(false);
  onMount(() => (canShare = typeof navigator.share === 'function'));

  function share() {
    // Called straight from the tap, with nothing awaited first, or Safari refuses: it needs the tap itself.
    navigator
      .share({ title: view.name, text: `Join me at ${view.name} on ${SITE_NAME}.`, url: `${location.origin}/join/${view.joinCode}` })
      .catch((err: unknown) => {
        // Closing the share sheet isn't a failure. Anything else falls back to copying the link.
        if ((err as { name?: string })?.name !== 'AbortError') copy('link');
      });
  }

  async function copy(what: 'code' | 'link') {
    const text = what === 'code' ? view.joinCode : `${location.origin}/join/${view.joinCode}`;
    try {
      await navigator.clipboard.writeText(text);
      copied = what;
      setTimeout(() => (copied = null), 1600);
    } catch {
      prompt('Copy this:', text);
    }
  }
</script>

<div class="container page">
  <div class="page-head">
    <div class="stack" style="--gap: 6px">
      <span class="eyebrow">{info.name} · Waiting room</span>
      <h1 class="display">{view.name}</h1>
    </div>
    <div class="head-actions">
      <ChatButton label unread={chat.unread} open={chat.open} onopen={chat.show} onpreload={chat.preload} />
      {#if isOwner}<a class="btn btn-sm" href={`/games/${view.id}/settings`}>Room settings</a>{/if}
    </div>
  </div>

  <div class="grid">
    <section class="panel panel-pad stack invite">
      <div class="stack" style="--gap: 4px">
        <h2 class="panel-title">Invite family and friends</h2>
        <p class="muted">Share the code or link. Anyone with an account can use it to take a seat.</p>
      </div>
      <button class="code" onclick={() => copy('code')} title="Copy join code">
        {#each view.joinCode.split('') as ch}<span>{ch}</span>{/each}
      </button>
      <div class="row">
        {#if canShare}<button class="btn btn-sm" onclick={share}>Share invite</button>{/if}
        <button class="btn btn-sm" onclick={() => copy('code')}>{copied === 'code' ? 'Copied!' : 'Copy code'}</button>
        <button class="btn btn-sm" onclick={() => copy('link')}>{copied === 'link' ? 'Copied!' : 'Copy invite link'}</button>
      </div>
    </section>

    <section class="panel panel-pad stack seats">
      <div class="spread">
        <h2 class="panel-title">Seats <span class="faint num">{count}/{info.max}</span></h2>
        {#if isOwner && count > 1}
          <div class="row">
            {#if view.teams && count === 4}
              <button class="btn btn-ghost btn-sm" disabled={busy} onclick={() => act({ type: 'nextPartners' })}>⇄ Change partners</button>
            {/if}
            <button class="btn btn-ghost btn-sm" disabled={busy} onclick={() => act({ type: 'shuffleSeats' })}>⤨ Shuffle seats</button>
          </div>
        {/if}
      </div>
      <ol class="seat-list">
        {#each view.players as p (p.userId)}
          {@const mate = partner(p.seat)}
          <li>
            <span class="seat-no num">{p.seat + 1}</span>
            <Avatar name={p.name} seed={p.username} isBot={p.isBot} src={p.avatar} />
            <span class="who">
              <strong title={p.name}>{p.name}</strong>
              <small class="faint">
                {#if mate}<span class="with">With {mate.userId === view.me.userId ? 'you' : mate.name}</span>
                {:else if p.isBot}Computer player 🐾{:else if hasUsername(p.username)}@{p.username}{:else}{BY_EMAIL}{/if}
                {#if p.userId === view.ownerId} · Host{/if}
                {#if p.userId === view.me.userId} · You{/if}
              </small>
            </span>
            {#if !p.isBot}<span class="dot" class:on={p.online} title={p.online ? 'Online now' : 'Offline'}></span>{/if}
            {#if isOwner && p.userId !== view.ownerId}
              <button class="btn btn-ghost btn-sm" disabled={busy} onclick={() => act({ type: 'removePlayer', userId: p.userId })}>Remove</button>
            {/if}
          </li>
        {/each}
        {#each Array(Math.max(0, info.min - count)) as _, i}
          <li class="open"><span class="seat-no num">{count + i + 1}</span><span class="faint">Open seat</span></li>
        {/each}
      </ol>
      <p class="hint">{view.teams ? 'Partners sit opposite: seats 1 and 3 play seats 2 and 4.' : 'Play goes round in seat order: 1 → 2 → 3 …'}</p>

      {#if isOwner}
        <div class="row actions">
          <button class="btn" disabled={busy || count >= info.max} onclick={() => act({ type: 'addBot' })} title="Seats one of the cats">+ Computer player</button>
          <button class="btn btn-primary" disabled={busy || !canStart} onclick={() => act({ type: 'start' })}>Deal the first hand →</button>
        </div>
        {#if !canStart}<p class="hint">{info.name} needs {seatsText(info)} players.</p>{/if}
      {:else}
        <div class="row actions">
          <p class="muted">Waiting for the host to start the game…</p>
          <button class="btn btn-ghost btn-sm" disabled={busy} onclick={leave}>Leave game</button>
        </div>
      {/if}
    </section>

    <section class="panel panel-pad stack rules">
      <h2 class="panel-title">House rules for this game</h2>
      <ul class="rule-list">
        {#each rules as line (line)}<li>{line}</li>{/each}
      </ul>
      <a class="muted small" href={info.rules}>Full rules →</a>
    </section>
  </div>
</div>

<style>
  .head-actions {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  /* Zero minimums, so a long name ellipsizes instead of widening the columns. */
  .grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
    gap: 20px;
    align-items: start;
  }

  .seats {
    grid-row: span 2;
    grid-column: 2;
  }

  .invite,
  .rules {
    grid-column: 1;
  }

  .code {
    all: unset;
    display: flex;
    gap: 8px;
    cursor: pointer;
  }

  .code:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 4px;
    border-radius: 12px;
  }

  .code span {
    flex: 1;
    max-width: 52px;
    height: 60px;
    display: grid;
    place-items: center;
    border-radius: 12px;
    font-family: var(--font-mono);
    font-size: 26px;
    font-weight: 500;
    background: rgb(var(--lo) / 0.3);
    border: 1px solid var(--border-strong);
    color: var(--gold);
  }

  .seat-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .seat-list li {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border-radius: 14px;
    background: rgb(var(--hi) / 0.025);
    border: 1px solid var(--border);
    min-height: 60px;
  }

  .seat-list li.open {
    border-style: dashed;
    background: transparent;
  }

  .seat-no {
    flex: none;
    width: 22px;
    text-align: center;
    color: var(--faint);
    font-weight: 600;
    font-size: 13px;
  }

  .who {
    display: flex;
    flex-direction: column;
    line-height: 1.3;
    margin-right: auto;
    min-width: 0;
  }

  .who strong,
  .who small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--faint);
  }

  .dot.on {
    background: var(--mint);
    box-shadow: 0 0 0 3px var(--mint-soft);
  }

  .actions {
    justify-content: space-between;
    padding-top: 6px;
  }

  .rule-list {
    margin: 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 14px;
    color: var(--muted);
  }

  .small {
    font-size: 13px;
  }

  @media (max-width: 860px) {
    .grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .seats,
    .invite,
    .rules {
      grid-column: 1;
      grid-row: auto;
    }
  }
</style>
