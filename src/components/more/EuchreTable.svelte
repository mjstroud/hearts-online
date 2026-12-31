<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { type Card, SUIT_NAME, SUIT_SYMBOL, type Suit, cardLabel, suitOf } from '../../lib/engine/cards';
  import { euchreBoard, euchreLines, playHint, topSeat, wentBack } from '../../lib/euchre-client';
  import { fade, fly } from '../../lib/motion';
  import { createSayer, createWatcher } from '../../lib/say.svelte';
  import type { PlayerView } from '../../lib/types';
  import DeckToggle from '../DeckToggle.svelte';
  import TrickCards from '../game/TrickCards.svelte';
  import PlayingCard from '../PlayingCard.svelte';
  import Frame from './Frame.svelte';
  import type { TableUi } from './kit';

  let { ui }: { ui: TableUi } = $props();

  const view = $derived(ui.view);
  const b = $derived(euchreBoard(view)!);
  const me = $derived(view.me.seat);
  const anchor = $derived(me ?? 0);
  const POS = ['bottom', 'left', 'top', 'right'];
  const posOf = (seat: number) => POS[(seat - anchor + 4) % 4];
  const FROM: Record<string, { x: number; y: number }> = { bottom: { x: 0, y: 140 }, top: { x: 0, y: -140 }, left: { x: -160, y: 0 }, right: { x: 160, y: 0 } };
  const nameOf = (seat: number) => (seat === me ? 'You' : (view.players[seat]?.name ?? ''));
  const sym = (s: Suit) => `${SUIT_SYMBOL[s]}\uFE0E`;
  const manual = $derived(view.tools?.botMode === 'manual');
  const onMe = $derived(!ui.ended && me !== null && b.turn === me && !view.players[me]?.autopilot);
  const myTurn = $derived(onMe && view.yourTurn);
  // The last trick plays itself, and so does the discard of a dealer whose partner is going alone.
  const playsItself = $derived(onMe && !view.yourTurn);
  const playing = $derived(b.phase === 'playing');
  const moves = $derived(b.handNumber * 40 + b.deal * 9 + b.bids.length + Math.max(0, b.trickNumber - 1) * (b.alone ? 3 : 4) + (b.current?.plays.length ?? 0));

  // ----- The felt: the trick in progress, else the last one until the next lead.
  const shown = $derived(b.current?.plays.length ? b.current : playing ? b.lastTrick : null);
  const top = $derived(shown ? (shown.winner ?? (shown.plays.length > 1 ? topSeat(shown, b.trump) : null)) : null);

  const watcher = createWatcher();
  const sayer = createSayer();
  let prev = untrack(() => b);
  let live = $state(false);
  $effect.pre(() => {
    const v = view.version;
    untrack(() => (live = watcher.saw(v)));
  });
  $effect(() => {
    const next = b;
    untrack(() => {
      if (next === prev) return;
      const lines = live ? euchreLines(prev, next, nameOf, me) : [];
      if (ui.ended) sayer.finish(...lines);
      else if (live && !wentBack(prev, next)) sayer.say(...lines);
      else sayer.hush();
      prev = next;
    });
  });
  onMount(() => {
    const back = () => !document.hidden && watcher.back();
    document.addEventListener('visibilitychange', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      sayer.hush();
    };
  });

  // ----- Bidding
  let alone = $state(false);
  // Not the phase, which a bid moves on before the server has it: one that failed must come back as it was.
  const bidKey = $derived(`${b.handNumber}:${b.deal}:${b.turnedDown}`);
  $effect(() => {
    void bidKey;
    alone = false;
  });
  const bidding = $derived(myTurn && b.bid ? b.bid : null);
  const move = (m: object) => ui.act({ type: 'move', move: m });
  const solo = $derived(alone ? { alone: true } : {});

  // ----- Cards: a click plays one with a mouse. On a touch screen the first tap picks it and the second plays it.
  let picked = $state<Card | null>(null);
  const cardKey = $derived(`${bidKey}:${b.phase}:${b.trickNumber}:${b.myHand.length}`);
  $effect(() => {
    void cardKey;
    picked = null;
  });
  const discarding = $derived(myTurn && b.phase === 'discard');
  const choosing = $derived(discarding || (myTurn && playing));
  const finePointer = typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  function send(card: Card) {
    picked = null;
    move({ type: discarding ? 'discard' : 'play', card });
  }
  function tap(card: Card) {
    if (ui.busy || !choosing || !b.legal.includes(card)) return;
    // Putting a card down can't be taken back and isn't a play, so it always takes a second tap.
    if (picked === card || (finePointer && !discarding)) send(card);
    else picked = card;
  }

  let looking = $state(false);
  const last = $derived(playing && !ui.ended ? b.lastTrick : null);
  $effect(() => {
    if (!last) looking = false;
  });

  const partner = $derived(me === null ? null : (me + 2) % 4);
  const tricks = (seat: number) => b.tricksWon[seat] + b.tricksWon[(seat + 2) % 4];
  const hint = $derived.by(() => {
    if (ui.ended) return 'That’s the hand.';
    if (me === null) return 'You are watching this game.';
    if (b.out === me) return `${nameOf(partner!)} is going alone, so you sit this one out.`;
    if (discarding) return picked ? `Put down the ${cardLabel(picked)}? Tap it again, or the button.` : `You picked up the ${b.pickedUp ? cardLabel(b.pickedUp) : 'card'}. Pick a card to put down.`;
    if (bidding) return b.phase === 'order' ? 'Your bid.' : bidding.pass ? 'Your bid: name trump, or pass.' : 'You’re stuck, so name trump.';
    if (playsItself) return 'Last trick · your card plays itself';
    if (myTurn && playing) return playHint(b);
    // Your card finished the trick, and the server is about to say who took it.
    if (b.turn < 0) return '';
    if (manual) return `${nameOf(b.turn)} is up. Move for them in the playtest tools.`;
    if (b.phase === 'discard') return `Waiting for ${nameOf(b.dealer)} to put a card down…`;
    return `Waiting for ${nameOf(b.turn)} to ${playing ? 'play' : 'bid'}…`;
  });

  const bidOf = (seat: number) => (playing ? null : b.bids.filter((x) => x.seat === seat && x.round === (b.phase === 'call' ? 2 : 1)).at(-1));
  // A gentle fan, as at a Hearts table.
  const mid = $derived((b.myHand.length - 1) / 2);
</script>

{#snippet felt()}
  {#if shown}
    <div class="trick">
      {#each shown.plays as p, i (p.card)}
        {@const pos = posOf(p.seat)}
        <div
          class={`played at-${pos}`}
          class:led={i === 0}
          class:winner={top === p.seat}
          class:loser={shown.winner !== null && top !== p.seat}
          in:fly|global={{ ...FROM[pos], duration: live ? 280 : 0, opacity: 0.2 }}
          out:fade={{ duration: 160 }}
        >
          <PlayingCard card={p.card} width="var(--tw)" showValue={false} />
        </div>
      {/each}
    </div>
  {:else if b.upCard}
    <div class="turned" in:fade>
      <span class="stock"><PlayingCard width="calc(var(--tw) * 0.9)" /></span>
      <PlayingCard card={b.upCard} width="calc(var(--tw) * 0.9)" showValue={false} />
    </div>
  {:else if b.phase === 'call'}
    <div class="note" in:fade>
      <strong>{b.turnedDown ? SUIT_NAME[b.turnedDown] : ''} turned down</strong><span>Any other suit can be trump</span>
    </div>
  {:else if b.phase === 'discard'}
    <div class="note" in:fade>
      <strong>{nameOf(b.dealer)} {b.dealer === me ? 'pick' : 'picks'} it up</strong><span>and {b.dealer === me ? 'put' : 'puts'} a card down</span>
    </div>
  {:else if playing}
    <div class="note" in:fade>
      <strong>{nameOf(b.turn)} {b.turn === me ? 'lead' : 'leads'}</strong><span>First trick</span>
    </div>
  {/if}
{/snippet}

{#snippet corner()}
  <div class="counter" title={b.trump ? `${SUIT_NAME[b.trump]} are trump` : 'No trump yet'}>
    {#if b.trump}
      <span class="trump" style={`color: var(--suit-${b.trump.toLowerCase()})`}>{sym(b.trump)}</span>
      <span class="tally"><span>You <b class="num">{tricks(anchor)}</b></span><span>Them <b class="num">{tricks(anchor + 1)}</b></span></span>
    {:else}
      <span>No trump<br />yet</span>
    {/if}
  </div>
  {#if last}
    <button class="counter last" data-look aria-expanded={looking} onclick={() => (looking = !looking)}>Last<br />trick</button>
  {/if}
{/snippet}

{#snippet over()}
  {#if bidding}
    <div class="insp panel bid" role="group" aria-label="Your bid" transition:fade={{ duration: 120 }}>
      {#if bidding.order && b.upCard}
        <PlayingCard card={b.upCard} width={58} compact={false} showValue={false} />
        <div class="ask">
          <p>
            {#if b.dealer === me}<strong>Pick it up?</strong> {SUIT_NAME[suitOf(b.upCard)]} would be trump.
            {:else}<strong>Make {SUIT_NAME[suitOf(b.upCard)].toLowerCase()} trump?</strong> <span class="nm">{nameOf(b.dealer)}</span>{b.dealer === partner ? ', your partner,' : ''} would pick it up.{/if}
          </p>
          <div class="buttons">
            <button class="btn btn-sm" disabled={ui.busy} onclick={() => move({ type: 'pass' })}>{b.dealer === me ? 'Turn it down' : 'Pass'}</button>
            <button class="btn btn-primary btn-sm" disabled={ui.busy} onclick={() => move({ type: 'order', ...solo })}>{b.dealer === me ? 'Pick it up' : 'Order it up'}</button>
          </div>
        </div>
      {:else}
        <div class="ask">
          <p><strong>{bidding.pass ? 'Name trump, or pass' : 'You’re stuck: name trump'}</strong></p>
          <div class="buttons">
            {#each bidding.suits as s (s)}
              <button class="btn suit" disabled={ui.busy} aria-label={SUIT_NAME[s]} onclick={() => move({ type: 'call', suit: s, ...solo })}>
                <span style={`color: var(--suit-${s.toLowerCase()})`}>{sym(s)}</span>
              </button>
            {/each}
            {#if bidding.pass}<button class="btn btn-sm" disabled={ui.busy} onclick={() => move({ type: 'pass' })}>Pass</button>{/if}
          </div>
        </div>
      {/if}
      <label class="alone"><input type="checkbox" checked={alone} onchange={() => (alone = !alone)} /> Go alone</label>
    </div>
  {:else if looking && last}
    <div class="insp panel" data-look role="dialog" aria-label="The last trick" transition:fade={{ duration: 120 }}>
      <p class="took"><span class="nm">{nameOf(last.winner ?? 0)}</span> took it</p>
      <TrickCards plays={last.plays} winner={last.winner} names={view.players.map((p) => nameOf(p.seat))} />
    </div>
  {/if}
{/snippet}

{#snippet beside(p: PlayerView)}
  {#if b.tricksWon[p.seat]}<span class="won num" title="Tricks this hand">{b.tricksWon[p.seat]} {b.tricksWon[p.seat] === 1 ? 'trick' : 'tricks'}</span>{/if}
{/snippet}

{#snippet tags(p: PlayerView)}
  {@const bid = bidOf(p.seat)}
  {#if b.dealer === p.seat}<span class="tag" title="Dealt this hand">Dealer</span>{/if}
  {#if b.maker === p.seat && b.trump}<span class="tag gold" title="Named trump">{sym(b.trump)} {b.alone ? 'Alone' : 'Called'}</span>{/if}
  {#if b.out === p.seat}<span class="tag">Sitting out</span>{/if}
  {#if bid?.bid === 'pass'}<span class="tag">Passed</span>{/if}
{/snippet}

{#snippet action()}
  <button class="btn btn-primary act" disabled={ui.busy} onclick={() => send(picked!)}>{discarding ? 'Put down' : 'Play'}&nbsp;{cardLabel(picked!)}</button>
{/snippet}

{#snippet hand()}
  <div class="hand" style={`--gaps: ${Math.max(1, b.myHand.length - 1)}`}>
    {#each b.myHand as card, i (card)}
      {@const can = choosing && b.legal.includes(card)}
      <div class="slot" style={`--i: ${i - mid}; z-index: ${i}`} out:fly={{ y: -60, duration: 200 }}>
        <PlayingCard
          {card}
          width="var(--cw)"
          selected={picked === card}
          dimmed={(choosing && !can) || b.out === me}
          fresh={discarding && card === b.pickedUp}
          showValue={false}
          onclick={choosing ? () => tap(card) : undefined}
          disabled={ui.busy || !can}
        />
      </div>
    {/each}
  </div>
{/snippet}

{#snippet side()}<DeckToggle compact />{/snippet}

<svelte:window
  onpointerdown={(e) => {
    if (looking && !(e.target as Element).closest?.('[data-look]')) looking = false;
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape') looking = false;
  }}
/>

<Frame
  {ui}
  {moves}
  seating="round"
  {hint}
  mine={myTurn}
  line={sayer.now}
  {felt}
  {corner}
  {over}
  {beside}
  {tags}
  action={picked && choosing ? action : false}
  {hand}
  {side}
  ontray={() => (looking = false)}
/>

<style>
  /* The trick, laid out as at a four-player Hearts table (Table.svelte). */
  .trick {
    position: relative;
    isolation: isolate;
    width: var(--tw);
    height: calc(var(--tw) * 1.4);
  }

  .played {
    position: absolute;
    inset: 0;
    z-index: 1;
    transition: opacity 0.3s;
  }

  .played.at-right {
    z-index: 2;
    transform: translate(72%, 0) rotate(5deg);
  }
  .played.at-bottom {
    z-index: 3;
    transform: translate(0, 40%) rotate(-2deg);
  }
  .played.at-top {
    transform: translate(0, -40%) rotate(3deg);
  }
  .played.at-left {
    transform: translate(-72%, 0) rotate(-6deg);
  }

  .winner :global(.pc) {
    box-shadow:
      0 0 0 2px var(--gold),
      0 0 22px rgb(242 196 109 / 0.6);
  }

  .led :global(.pc) {
    outline: 2px solid var(--faint);
    outline-offset: 2px;
  }

  .played.loser {
    opacity: 0.75;
  }

  .turned {
    display: flex;
    gap: 10px;
  }

  .stock {
    box-shadow: 3px 3px 0 -1px rgb(0 0 0 / 0.2);
    border-radius: 8px;
  }

  .note {
    display: grid;
    justify-items: center;
    gap: 2px;
    max-width: 70%;
    color: var(--felt-ink);
    font-size: 13px;
    text-align: center;
  }

  .note strong {
    max-width: 100%;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 560;
    line-height: 1.15;
    color: var(--felt-strong);
    overflow-wrap: anywhere;
  }

  /* Trump on a scrap of card stock, so its own colour reads on the dark cluster. */
  .trump {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 8px;
    background: var(--card-face);
    font-size: 22px;
    line-height: 1;
  }

  .tally {
    display: grid;
    gap: 2px;
  }

  .tally b {
    font-size: 14px;
  }

  .won {
    color: var(--muted);
  }

  .bid {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 10px 12px;
  }

  .ask {
    display: grid;
    gap: 10px;
    min-width: 0;
  }

  .ask:first-child {
    grid-column: 1 / -1;
  }

  .ask p {
    color: var(--muted);
    overflow-wrap: anywhere;
  }

  .ask strong {
    color: var(--text);
  }

  .nm {
    display: inline-block;
    max-width: 9em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    vertical-align: bottom;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .suit {
    min-width: 54px;
    padding: 4px 10px;
  }

  .suit span {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 8px;
    background: var(--card-face);
    font-size: 22px;
    line-height: 1;
  }

  .alone {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 32px;
    font-weight: 600;
    cursor: pointer;
  }

  .alone input {
    width: 18px;
    height: 18px;
    margin: 0;
    accent-color: var(--gold);
  }

  .took {
    margin-bottom: 8px;
    color: var(--muted);
  }

  /* Your cards: Hearts' fan, with room to spare for five or six. */
  .hand {
    --cw: 96px;
    --step: min(var(--cw) * 0.86, (100cqi - var(--cw) - 8px) / var(--gaps));
    position: relative;
    margin-top: 10px;
    height: calc(var(--cw) * 1.4 + 34px);
  }

  @container hand (width < 760px) {
    .hand {
      --cw: 84px;
    }
  }

  @container hand (width < 520px) {
    .hand {
      --cw: 72px;
    }
  }

  .slot {
    position: absolute;
    top: 26px;
    left: 0;
    transform: translate(calc(50cqi - var(--cw) / 2 + var(--i) * var(--step)), calc(var(--i) * var(--i) * 0.6px)) rotate(calc(var(--i) * 1.5deg));
    transform-origin: 50% 120%;
    transition: transform 0.25s var(--ease);
  }

  @media (orientation: landscape) and (max-height: 500px) and (min-width: 540px) {
    .hand {
      --cw: var(--hc);
      height: var(--band);
      margin: 0;
      clip-path: inset(-99px -99px 0);
    }

    .slot {
      top: 6px;
    }
  }
</style>
