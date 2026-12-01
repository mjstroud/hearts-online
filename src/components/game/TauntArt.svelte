<!-- One taunt in a fixed square: its drawing (taunt-art.ts), or else its emoji at the square's size. Only
     TauntLayer imports it, so it loads with the taunts. -->
<svelte:options css="injected" />

<script lang="ts">
  import type { Taunt } from '../../lib/taunts';
  import { type DrawingProps, drawingOf } from './taunt-art';

  interface Props {
    taunt: Taunt;
    /** The square's side: EMOTE_PX or THROW_PX. */
    px: number;
    at: DrawingProps['at'];
  }
  let { taunt, px, at }: Props = $props();
  const Drawing = $derived(drawingOf(taunt.id));
</script>

<span class="art" style={`--px:${px}px`}>{#if Drawing}<Drawing {at} />{:else}{taunt.emoji}{/if}</span>

<style>
  /* Centred, even an emoji wider than the square (Windows'). */
  .art {
    display: grid;
    place-items: center;
    place-content: center;
    width: var(--px);
    height: var(--px);
    font-size: var(--px);
    line-height: 1;
  }

  .art > :global(svg) {
    width: 100%;
    height: 100%;
  }
</style>
