<script lang="ts">
  /** A photo over the player's initials (the cats get 🐱 under theirs). Same markup as Avatar.astro. */
  import { BOT_AVATAR, avatarColor, initials } from '../lib/ui';

  interface Props {
    name: string;
    /** The username: it picks the colour, so the colour stays put when the display name changes. */
    seed: string;
    isBot?: boolean;
    /** Photo URL from avatarSrc. A cat's photo comes from a site admin. */
    src?: string | null;
    /** Width and height: px, or a CSS length such as `var(--av)` when the page's CSS sizes it. */
    size?: number | string;
  }
  let { name, seed, isBot = false, src = null, size = 36 }: Props = $props();

  // The initials (or 🐱) sit under the photo, so one that's loading or broken just shows them.
  let broken = $state<string | null>(null);
  const photo = $derived(src && src !== broken ? src : null);
  const px = $derived(typeof size === 'number' ? size : undefined);
</script>

<span class="avatar" class:has-photo={!!photo} style={`--size: ${px ? `${px}px` : size}; --avatar: ${avatarColor(seed)}`}
  >{isBot ? BOT_AVATAR : initials(name)}{#if photo}<img
      src={photo}
      alt=""
      width={px}
      height={px}
      loading="lazy"
      decoding="async"
      draggable="false"
      onerror={() => (broken = photo)}
    />{/if}</span
>
