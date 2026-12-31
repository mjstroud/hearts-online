<script module lang="ts">
  // Keep playing and the rematch only matter once a game is over, so they load on their own, once.
  let endChoices: Promise<typeof import('../game/EndChoices.svelte')> | undefined;
  const loadEndChoices = () => (endChoices ??= import('../game/EndChoices.svelte'));
</script>

<script lang="ts">
  import type { ChatControls } from '../../lib/chat-client';
  import { KINDS, placesOf } from '../../lib/kinds';
  import type { GameAction, GameView } from '../../lib/types';
  import { ordinal } from '../../lib/ui';
  import Avatar from '../Avatar.svelte';
  import ChatButton from '../game/ChatButton.svelte';

  /** The end of a game (FinalResults.svelte's look), where the highest total wins and partners win together. */
  interface Props {
    view: GameView;
    act: (a: GameAction) => Promise<boolean>;
    busy: boolean;
    onShowResult: () => void;
    chat: ChatControls;
  }
  let { view, act, busy, onShowResult, chat }: Props = $props();

  const ranked = $derived.by(() => {
    const places = placesOf(view.players.map((p) => p.score), KINDS[view.kind ?? 'hearts'].wins, !!view.teams);
    return view.players.map((p) => ({ ...p, rank: places[p.seat] })).sort((a, b) => a.rank - b.rank || a.seat - b.seat);
  });
  const winners = $derived(ranked.filter((p) => p.rank === 1));
  /** One player, or one pair. Anything else is a tie. */
  const oneWinner = $derived(winners.length <= (view.teams ? 2 : 1));
</script>

<div class="container page">
  <div class="end-top"><ChatButton label unread={chat.unread} open={chat.open} onopen={chat.show} onpreload={chat.preload} /></div>
  <div class="hero panel">
    <span class="eyebrow">Final · {view.handsPlayed} hand{view.handsPlayed === 1 ? '' : 's'} played</span>
    <h1 class="display">{view.name}</h1>
    {#if view.handsPlayed > 0}
      <div class="crown" aria-hidden="true">♛</div>
      <p class="winner">
        {winners.map((w) => w.name).join(' & ')}
        {oneWinner ? (winners.length > 1 ? 'win' : 'wins') : 'share the win'} with {winners[0].score} {winners[0].score === 1 ? 'point' : 'points'}
      </p>
    {:else}
      <p class="muted">This game ended before any hands were finished.</p>
    {/if}

    <ol class="podium">
      {#each ranked as p (p.userId)}
        <li class:first={p.rank === 1}>
          <span class="place">{ordinal(p.rank)}</span>
          <Avatar name={p.name} seed={p.username} isBot={p.isBot} src={p.avatar} size={34} />
          <span class="name">{p.name}{p.userId === view.me.userId ? ' (you)' : ''}</span>
          <strong class="num">{p.score}</strong>
        </li>
      {/each}
    </ol>

    {#await loadEndChoices() then choices}
      <choices.default {view} {act} {busy} step={KINDS[view.kind ?? 'hearts'].limit} />
    {:catch}
      <!-- Say, an old tab whose copy of it went away with a deploy. -->
      <p class="hint">Refresh the page to see what’s next.</p>
    {/await}

    <div class="row center">
      <a class="btn btn-gold" href={`/games/${view.id}/scoreboard`}>Full scoreboard</a>
      {#if view.round}<button class="btn" onclick={onShowResult}>Last hand</button>{/if}
      {#if view.tools}
        <button class="btn" disabled={busy || !view.tools.canUndo} onclick={() => act({ type: 'dev:undo' })}>↶ Undo last move</button>
        <a class="btn btn-ghost" href={`/playtest?game=${view.kind}`}>New playtest</a>
      {:else}
        <a class="btn btn-ghost" href={`/games/new?game=${view.kind}`}>Start a new game</a>
      {/if}
    </div>
  </div>
</div>

<style>
  .end-top {
    display: flex;
    justify-content: flex-end;
    max-width: 640px;
    margin: 0 auto 10px;
  }

  .hero {
    max-width: 640px;
    margin: 0 auto;
    padding: 40px 32px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    background:
      radial-gradient(400px 200px at 50% 0%, rgb(242 196 109 / 0.16), transparent 70%),
      linear-gradient(180deg, var(--surface-2), var(--surface));
  }

  h1 {
    font-size: clamp(30px, 5vw, 44px);
  }

  h1,
  .winner {
    max-width: 100%;
    overflow-wrap: anywhere;
  }

  .crown {
    font-size: 44px;
    color: var(--gold);
    line-height: 1;
    margin-top: 8px;
    text-shadow: 0 6px 30px rgb(242 196 109 / 0.5);
  }

  .winner {
    font-size: 18px;
    font-weight: 600;
  }

  .podium {
    list-style: none;
    padding: 0;
    margin: 12px 0 8px;
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .podium li {
    display: grid;
    grid-template-columns: 44px 34px minmax(0, 1fr) auto;
    gap: 12px;
    align-items: center;
    padding: 10px 14px;
    border-radius: 14px;
    background: rgb(var(--hi) / 0.03);
    border: 1px solid var(--border);
    text-align: left;
  }

  .podium li.first {
    border-color: rgb(242 196 109 / 0.4);
    background: rgb(242 196 109 / 0.08);
  }

  .place {
    font-weight: 700;
    color: var(--muted);
  }

  .first .place {
    color: var(--gold);
  }

  .name {
    font-weight: 600;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .center {
    justify-content: center;
  }
</style>
