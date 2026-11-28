<!-- Only ever loaded with import(), at a restaurant table, so its CSS comes in its own JS chunk rather than on every game page. -->
<svelte:options css="injected" />

<script lang="ts">
  interface Props {
    /** The table's name. */
    name: string;
    /** Its join code. */
    code: string;
  }
  let { name, code }: Props = $props();
</script>

<!-- A folded table tent on a strip of the diner's mint table: the back half shows above the fold, the front
     carries the name and code. The invite next to it says the same, so screen readers skip this. -->
<div class="tent" aria-hidden="true">
  <div class="card">
    <span class="back"></span>
    <span class="label">Table</span>
    <strong class="name" title={name}>{name}</strong>
    <span class="code">{code}</span>
  </div>
</div>

<style>
  /* Fills the room the waiting room keeps for it, so nothing moves when it arrives. */
  .tent {
    height: 100%;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding: 0 16px 12px;
    border-radius: 14px;
    background: radial-gradient(ellipse at 50% 85%, #e2f2e9, #c9e4d6 75%);
  }

  /* Card stock, its shadow falling on the table behind it. One column no wider than the card, so a long name gives way. */
  .card {
    width: min(100%, 240px);
    min-width: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    padding: 0 14px 9px;
    border-radius: 7px 7px 3px 3px;
    background: #fbf6ea;
    color: #2a2522;
    text-align: center;
    box-shadow: 0 14px 14px -12px rgb(16 42 33 / 0.55);
  }

  /* The back half leans away beyond the fold, so only a strip of it shows: the diner's red, then the crease. */
  .back {
    justify-self: stretch;
    height: 13px;
    margin: 0 -14px 6px;
    border-radius: 7px 7px 0 0;
    background: #b8282f;
    box-shadow: 0 2px 0 #7f1a20;
  }

  /* Here and on the code, the trailing letter space is taken back so the letters sit in the middle. */
  .label {
    margin-right: -0.3em;
    font-family: var(--font-mono);
    font-size: 10px;
    font-weight: 600;
    line-height: 14px;
    letter-spacing: 0.3em;
    text-transform: uppercase;
    color: #6b625a;
  }

  /* One line: a 32-character one-word name (or a 60-character one) is cut short with "…". */
  .name {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 560;
    line-height: 24px;
  }

  .code {
    margin-right: -0.25em;
    font-family: var(--font-mono);
    font-size: 19px;
    font-weight: 500;
    line-height: 24px;
    letter-spacing: 0.25em;
    color: #8f1d26;
  }
</style>
