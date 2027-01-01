<!-- Only ever loaded with import(), so its CSS comes in its own JS chunk rather than on every game page. -->
<svelte:options css="injected" />

<script lang="ts">
  import type { HandSummary } from '../../lib/engine/view';
  import type { PlayerView } from '../../lib/types';
  import PlayingCard from '../PlayingCard.svelte';

  interface Props {
    /** The hand that just ended early, with everyone's last cards (`left`). */
    hand: HandSummary;
    players: PlayerView[];
    me: number | null;
  }
  let { hand, players, me }: Props = $props();

  // You first, then round the table to your left.
  const seats = $derived((hand.left ?? []).map((_, i, all) => ((me ?? 0) + i) % all.length));
  const nameOf = (seat: number) => (seat === me ? 'You' : (hand.names?.[seat] ?? players[seat]?.name ?? `Seat ${seat + 1}`));
</script>

<!-- Everyone lays down what they had left. Game.svelte takes it away, and a tap skips it. -->
<div class="last panel" class:five={seats.length === 5} role="status">
  <p>No points left. Here’s what everyone held.</p>
  <ul>
    {#each seats as seat (seat)}
      <li>
        <span class="nm">{nameOf(seat)}</span>
        <span class="cards">
          {#each hand.left![seat] as card (card)}<span><PlayingCard {card} width={36} /></span>{/each}
        </span>
      </li>
    {/each}
  </ul>
</div>

<style>
  /* Over the middle of the table, where the trick inspector opens, and over the taunts' layer (5) as it is. */
  .last {
    position: absolute;
    z-index: 6;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(330px, 100% - 16px);
    padding: 10px;
    font-size: 12px;
    animation: lay-down 0.3s var(--ease);
  }

  .five {
    width: min(480px, 100% - 16px);
  }

  @keyframes lay-down {
    from {
      opacity: 0;
      transform: translate(-50%, -46%);
    }
  }

  p {
    color: var(--muted);
    text-align: center;
  }

  /* Two hands to a row on a phone held upright; five players get three where there's room. */
  ul {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(134px, 1fr));
    gap: 8px 12px;
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
  }

  li {
    min-width: 0;
  }

  /* A 32-character name is cut short. */
  .nm {
    display: block;
    margin-bottom: 3px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }

  /* Side by side while they fit, then closing up like a held hand: the last card keeps its width and the
     rest show at least their rank and suit. */
  .cards {
    display: flex;
    gap: 3px;
  }

  .cards > span {
    flex: 0 1 36px;
    min-width: 0;
  }

  .cards > span:last-child {
    flex: none;
  }
</style>
