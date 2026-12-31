<!-- The end of a hand: each game's own summary inside the dialog every table uses (HandResult.svelte's look). -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { fade, scale } from '../../lib/motion';
  import type { GameView } from '../../lib/types';
  import type { Kit, Round } from './kit';

  interface Props {
    view: GameView;
    round: Round;
    Details: Kit['Result'];
    onclose: () => void;
  }
  let { view, round, Details, onclose }: Props = $props();

  // Who played the hand: after the host removes someone, their hands stay theirs (the server says so).
  const names = $derived(view.players.map((p) => round.names?.[p.seat] ?? p.name));

  let dialog: HTMLDivElement;
  onMount(() => {
    dialog?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onclose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
</script>

<div class="backdrop" transition:fade={{ duration: 150 }} onclick={onclose} role="presentation"></div>
<div class="dialog panel" role="dialog" aria-modal="true" aria-label={`Hand ${round.number}`} tabindex="-1" bind:this={dialog} transition:scale={{ start: 0.96, duration: 200 }}>
  <Details {view} {round} {names} />
  <button class="btn btn-primary btn-lg btn-block" onclick={onclose}>Continue</button>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 80;
    background: rgb(0 0 0 / 0.72);
  }

  .dialog {
    position: fixed;
    z-index: 81;
    left: 50%;
    top: 50%;
    translate: -50% -50%;
    /* Centred, so shrinking by both insets leaves every edge clear of a notch, status bar or home indicator. */
    width: min(560px, calc(100vw - 24px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)));
    max-height: calc(100dvh - 32px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
    overflow-y: auto;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 18px;
    box-shadow: var(--shadow-lg);
    outline: none;
  }

  /* When it's taller than the screen the dialog scrolls; nothing in it gets squashed. */
  .dialog > :global(*) {
    flex-shrink: 0;
  }

  .dialog :global(h2) {
    font-size: 26px;
  }

  /* A long one-word name breaks rather than widening the box. */
  .dialog :global(:is(h2, p)) {
    overflow-wrap: anywhere;
  }

  .dialog :global(.data .nm) {
    display: inline-block;
    max-width: var(--nm, 9em);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    vertical-align: bottom;
  }

  .dialog :global(tr.best td) {
    background: rgb(79 209 161 / 0.06);
  }

  @media (max-width: 520px) {
    .dialog {
      padding: 18px;
    }

    .dialog :global(h2) {
      font-size: 22px;
    }
  }
</style>
