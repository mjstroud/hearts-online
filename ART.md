# Art list

Every graphic the site could use, worked out from the code on 2026-12-01 for the [art pass](ROADMAP.md#art-pass-when-the-owners-designs-are-ready). It's a list to draw from on the side: tick an item when its drawing is done. The sections run in a suggested drawing order. Sizes are what a browser draws, in CSS pixels. "Phone" means a 375px-wide phone held upright unless it says otherwise, and "sideways" means a phone turned on its side.

The [drawing spec](#drawing-spec) at the end covers colours, backgrounds to test against, line weights and how to hand files over. Read it before the first drawing.

## 0. Settle the style first

Draw three test pieces, then look at them at real size on the **art bench** before drawing the rest. The bench is `/dev/art` on the dev site (or a local dev server). Choose a file, named as its card says (`tomato.svg`), and it shows everywhere that drawing appears, at real size, on every test background and felt. Nothing is uploaded. Between them they cover the smallest sizes, a face, and the site's namesake:

- [ ] **The tomato**, in flight and splatted. It sticks on an avatar at about 20px, the smallest any detailed drawing gets.
- [ ] **The laugh emote**, as a face at 28px.
- [ ] **The Sun**, from a 10.5px icon up to full screen.

**One style that works on every background.** Art over the table meets the cream felt, the mint diner felt, any felt colour a player picks for their own theme (dark green, black, bright red), dark seat plates, photos and the dark page. A dark outline around flat, mid-to-light fills is the safe construction: the outline carries the drawing on light felts and the fills carry it on dark ones. Players can recolour the felt, plates, card backs, suits and page, but never the accents (gold, mint, sky blue, heart red).

**Everything with meaning stays as text.** Each moment already has its words ("Name eats the Queen · +13"), so a drawing only ever adds to them. If a drawing fails to load, nothing is lost.

## 1. Taunts (12 pieces, the most-seen art)

Taunts are emoji today. Only a name like `tomato` travels between players, so a drawing can replace an emoji without other changes. Every taunt shows in two places:

- **The tray** opens when you tap an avatar. Each taunt is drawn at 28px on a dark panel, and at 40% strength for the 5 seconds between taunts.
- **At the table**, an emote pops up in a 44px cream circle (#f3ede2) beside the sender's avatar, with the drawing at 28px. A throw is drawn in a 38px box and is only ever shrunk. It starts at 19px, grows up to 38px at the top of its arc, and sticks on the target's avatar at about 22px (20px sideways, 24px on desktop).

**Emotes:** one drawing each, used in both the tray and the bubble.

- [ ] **Laugh** (😂), the cats' jeer when someone eats the Q♠.
- [ ] **Cool** (😎), the cats' usual brag after winning a trick.
- [ ] **Shock** (😱). It's nearly all Carlito, the timid cat, ever says, so "startled" suits it better than "horrified".
- [ ] **Sob** (😭)
- [ ] **Devil** (😈), Cali's favourite.
- [ ] **Sleepy** (😴). It was picked to mean "hurry up"; the cats use it as "bored" when they win a trick.
- [ ] **Clap** (👏), the cheer.
- [ ] **Heart** (❤️)

**Throws:** each needs an in-flight drawing and a landed one. The tray icon can be the in-flight drawing. With reduced motion only the landed drawing shows, so it has to make sense on its own.

- [ ] **Tomato.** It tumbles two whole turns in flight, so it must look right at any angle. Landed: a splat on the avatar.
- [ ] **Pie.** It flies like a frisbee, squashed to about half its height while it spins, so draw it from above or at three-quarters, never from the side. Landed: a cream splat.
- [ ] **Fish.** It flips left to right twice in flight, so no lettering and nothing one-sided. Landed: the fish stuck on, squashed.
- [ ] **Rose.** It sways and lands tilted 16°, so draw it upright. Landed: the rose resting, not squashed.

Every throw sticks for about four seconds, then slides off and fades. The code does all the movement (flying, spinning, squashing, sliding), so each drawing only needs its states as separate layers (see [Animated pieces](#animated-pieces)).

- [ ] **Maybe: cat-only taunts.** The roadmap lists these as a maybe: one or two per cat, from their personalities, at the same sizes as above.

## 2. The Sun, the Moon and the table moments

One Sun design and one Moon design should work at every size they appear:

| Where | Size | Today |
|---|---|---|
| Small icons: the corner cluster, scoreboard, stats, waiting room | 10.5–13px | ☀ ☾ text symbols |
| Hand result banner, rules page | 28–30px | the same symbols |
| Watch glow behind the avatar | about 75px | already drawn in code (rays, halo); redraw only to match yours |
| The full-screen shot | 300–390px on phones, about 850px on desktop | a soft glow with a 64px ☀ or ☾ above the name |

- [ ] **Sun and Moon icons.** One colour each: the code tints them gold, blue, red or grey in different places. They're tiny, so use solid shapes with no inner detail.
- [ ] **Sun shot (sunrise).** It plays for 2.2s before the hand result: the sun rises from below behind "Name shot the Sun!". Draw the disc (or face), the long rays and the short rays as separate layers. With reduced motion only the words show today; a still, risen sun would be a small code change.
- [ ] **Moon shot (moonrise).** The same, in blue: the disc, any craters and any stars as layers.
- [ ] **Hearts-broken icon, in three states:**
  - not broken (an outline heart);
  - broken;
  - broken by the Q♠ (today the text "Q♠").

  It's 20px on the dark corner counter, which stays #1d1b19 whatever theme a player picks.
- [ ] **Hearts broken, on the felt.** Today a warm band sweeps across the table in 0.9s. Draw a crack or burst as a centred spot about 200 units wide, never a full-width scene: the felt runs from square (phones upright) to nearly three times as wide as it is tall (sideways). It sits under the trick cards, so mostly at the edges and in the gaps. Layers: the heart, the crack, the fragments.
- [ ] **The Queen eaten** ("Name eats the Queen · +13"). Today it's text only. Draw either a small icon (16–18px) for the dark message pill, or something at the eater's avatar (a 74–78px box). A chomp with separate parts would animate well.
- [ ] **The J♦ glint.** It's promised in the roadmap and was never built: a gold shine or two or three sparkles across the J♦ as the trick closes. The card is 56×78px on phones and up to 118×165px on desktop. Keep off the rank corner (the left half of the top half) and the "−10" tag near the bottom.

Not to draw: the dark ripple when the Q♠ lands, the gold edge on the winning card and the ring round whoever's turn it is. They're simple CSS effects and fine as they are.

## 3. Restaurant mode (all of it under 30 KB, loaded only at diner tables)

The canvas is the felt, with 34px rounded corners:

- **Phones upright:** about 260–330 × 274px.
- **Sideways:** about 520–710 × 240–330px, with the bottom 60px under your hand.
- **Desktop:** up to about 950 × 520px.

Everything is seen from above, since the cards lie flat. With 5 players a phone has no free corners, so props there sit faintly under everything. On desktop the top corners have about 100–250 × 100–200px. Life-size props won't fit: draw them toy-sized.

If Restaurant mode is on for the season game, the tabletop and the rings are what everyone looks at all game, so they come first.

- [ ] **The tabletop:** a seamless repeating tile (laminate fleck, a boomerang pattern or red-and-white checks) plus a chrome edge. Today it's a plain mint gradient with a thin CSS chrome rim. The same tile also shows in the tent card's strip of table in the waiting room.
- [ ] **Glass rings:** three to five shapes (full, broken, doubled, with a drip). They're faint and about one card across (35–60px on phones, 70–120px on desktop). The plan is one more ring each hand, in the same place for everyone, so a long season looks well used. The rings, props, napkin and waiter aren't built yet; they wait for these drawings.
- [ ] **Salt and pepper shakers.** Tell them apart without colour, by letters or hole counts.
- [ ] **Napkin dispenser**
- [ ] **Sugar caddy**
- [ ] **Sweating glass with a straw.** Draw the beads of water as shapes, not blur.
- [ ] **The napkin scoreboard:** a napkin that stretches to 4 or 5 rows, delivered as a top piece, a middle piece that repeats and a bottom piece. Add pen tally marks for 1 to 5 (five being the struck-through four). The side panel is 268px wide on desktop and about 310px on phones.
- [ ] **Order up! bell:** 24–32px beside the words in the diner check, still and ringing. Draw the bell, the striker and a "ding" mark as separate layers.
- [ ] **Cat waiter with a notepad** ("Ready to order?"). It would show while the game waits on you, and needs arriving, waiting and leaving. Roughly 40–56px tall on phones and 80–120px on desktop; we'll settle where it stands once it's drawn. Never trace the real cats' photos. It should share a style with any other drawn cat.

The personal restaurant preset needs no new art: it reuses these.

## 4. Brand (your call, since it changes the site's look)

Everything here is still a heart from the "Hearts Table" days: the favicon dates from 2026-10-02, and the site became Shoot the Sun on 2026-11-25. Nothing in the brand shows a sun yet; the Sun from section 2 could become the mark. Draw the mark first, since everything below comes from it.

- [ ] **The mark.** It's 30px in the header (the only brand on an upright phone, where the name is hidden), 44px on the sign-in cards, and 16px as the favicon. Draw it on a 64- or 96-unit square grid.
- [ ] **The favicon:** an SVG plus a 32px PNG.
- [ ] **Home-screen icons** (PNG):
  - 180px for iPhones, opaque, since iPhones ignore transparency;
  - 192px and 512px;
  - a "maskable" 512px, with the mark inside the central 80% circle, because Android crops it.

  The background should be the page colour #0f0e0d; today's icons use an old greenish #111916.
- [ ] **Notification badge:** a white silhouette on transparent, about 96px. Android shows it at 24px in the status bar for "Your turn" alerts, and today it shows a generic browser icon there.
- [ ] **Link preview:** a 1200×630 PNG on a solid background, shown when someone pastes an invite link into a chat app. Keep the mark in the middle, since some apps crop to a square, and leave out game names. It's in the roadmap's art pass.
- [ ] **Optional: a dev-site version** of the icon, so the real site and the dev site are easy to tell apart on a home screen.

The name "Shoot the Sun" can stay as live text (Archivo, bold). A drawn wordmark is optional.

## 5. Small icons that look different on every phone (not in the roadmap)

These are emoji or symbols today. The site's own fonts don't include them, so iPhone, Android and Windows each draw their own version. ☀ once turned into a colour emoji on iPhones. One family of simple one-colour icons, which the code tints, would make them match everywhere. Draw them on a 24-unit grid with thick lines (2.5–3 units) and no inner detail, because most show at 10–20px.

Seen every hand:

- [ ] **Chat** (💬), 15px in the chat button.
- [ ] **Alerts on and off** (🔔 🔕), 13px.
- [ ] **Move timer** (⏱), 10.5–14px.
- [ ] **Pass directions:** left, right, across, left-across and right-across (← → ↑ ↖ ↗). They're 30px in the middle of the felt while cards are being passed (diner red at restaurant tables, gold otherwise). Add one more for "passing" in general (⇄), at 12px in the chip above the table and in the waiting room.
- [ ] **Away or computer player** (🐾), 10.5px in a seat tag.
- [ ] **Passed** (✓), 10.5px.
- [ ] **Final hand and score limit** (⚑), 12px. It also goes on the "Check, please" chip.

Waiting-room house rules (12px in 22px tiles) and the game stats awards (18–24px in 40px gold tiles):

- [ ] **Crib** (▣), which shows up in many places at 10.5–18px.
- [ ] **Watches on** (◎)
- [ ] **Points allowed on the first trick** (!)
- [ ] **Squeaky clean award** (✧). The other awards reuse a suit shape, the crib or "passing".

The suits (♠ ♥ ♦ ♣) need no new drawing: the cards' own suit shapes can be reused wherever a suit appears as an icon.

Elsewhere:

- [ ] **Landing-page features:** a lock (Private tables), an hourglass (Play at your own pace) and a rising chart (Stats that settle arguments), at 18–22px in 38px tiles. The other tile (Your house rules) is a suit.
- [ ] **Game-won crown** (♛), 44px in gold on the end screen. The face cards already have drawn crowns (K, Q, J), so one of those could be reused.
- [ ] **A cat without a photo** (🐱). It's drawn at 0.38× the avatar circle, about 10–33px. It shows only until a cat's photo is uploaded on /admin, so it's low priority.
- [ ] **Low priority, seen only by the host or on playtests:** playtest (⚗) and shuffle seats (⤨).
- [ ] **Optional: birthday banner** cake and party popper (🎂 🎉), 15px.

## 6. Empty states

- [ ] **No games yet** (/games). It's the first page a new account sees, with a row of four suit symbols today. A spot about 160 × 120.
- [ ] **No hands scored yet**, one small drawing (64–96px) reused on /stats, a game's stats, the scoreboard and its chart. Today it's text only.
- [ ] **Optional: no chat messages yet**, in the chat sheet.
- [ ] **Optional: 404 "Misdealt."** Today it shows a real Q♠ card, which already works.

## 7. Optional extras (not planned)

- [ ] **Rules page diagrams:** passing with 4 and 5 players, and the Sun and Moon watches' three steps.
- [ ] **Get the app:** a small phone sketch for each install step.
- [ ] **Waiting room:** a picture for an open seat (36px).
- [ ] **Later phases:** a logo for sign-in emails (Phase 6), an empty state for the open-tables list (Phase 6), and store icons and listing art at 1024 × 1024 and 1024 × 500 (Phase 7).

## Already drawn in code

These don't need drawing unless you want them to match your style:

- the suits, the face-card crowns, and the card backs with their heart emblem;
- the Sun rays and Moon halo behind an avatar during a watch;
- the birthday party hat and confetti;
- the diner check (receipt) and the table tent card, which are CSS;
- the turn ring, the Q♠ ripple and the card glows.

## Drawing spec

### Colours

The site is dark only, with no light mode.

| Use | Colour |
|---|---|
| Page | #0f0e0d |
| Text | #f6f3ee |
| Seat plates, corner counter, house outline | #1d1b19 |
| Heart red | #e5383b, and #ff6b4a for warm highlights |
| Gold | #ffc531 |
| Mint | #2fd08a |
| Sky blue | #4aa3ff |
| Cards | red #e5383b, black #2e2b28, white ink; the 4-colour deck adds blue #2f6fdf and green #1f9d55 |
| Cream (card stock, emote bubble) | #f3ede2 |
| Felt | cream paper, #f4f0e8 to #dcd5c7 |
| Diner felt | mint, #e2f2e9 to #c9e4d6; diner red #b8282f |
| The watch glows' Sun | #fff6cc, #ffe9a8, #ffc531, #ffab22, #f0651a |
| The watch glows' Moon | #f4f8ff, #c4ddff, #7cb4ff, #3f7fe0 |

A player's own theme can change the felt, the seat plates, the card backs, the card ink, the suit colours and the page. It never changes the gold, mint, sky blue, heart red, the cream or the corner counter.

### Test every piece against

Check each piece at its smallest size on each of these:

- #e6e0d4, the cream felt;
- #d3eadf, the diner felt;
- #f3ede2, the emote bubble;
- #1d1b19, a seat plate;
- #0f0e0d, the page;
- #12301f, a dark theme felt;
- #2f6fdf and #e5383b, bright theme felts;
- a photo.

### Construction

- A dark outline (about #1d1b19) and flat fills.
- Leave holes truly transparent. Never paint in the felt colour.
- Anything that should be in a suit's colour gets `fill="currentColor"`, so the code can feed it the player's suit colour. The same goes for marks that should look printed on the table (rings, pass arrows): one colour, which the code fades and tints to suit each felt.
- No gradients in still art (icons, props, rings, empty states). Draw shadows as flat shapes at low opacity, never with blur.
- Outlines at least 1.5px at the smallest size the piece is drawn, inner lines at least 1px, and no detail smaller than about 2px. Use round joins and caps: sharp corners spike at small sizes, and hairlines shimmer when a piece turns.

### Artboards

| Piece | Board (units) | Drawn at | Outline |
|---|---|---|---|
| Emote | 28 × 28, or 56 × 56 | 28px | 2 units (4 on a 56 board) |
| Throw | 38 × 38, centred | 19–38px, landed about 22px | 3 units |
| Small icon | 24 × 24 | 10–20px (30px for pass arrows) | 2.5–3 units |
| Sun or Moon shot | 200 × 200, centred | 300–390px on phones, about 850px on desktop | 2–3 units |
| J♦ glint | 100 × 140 (the card) | cards 56–118px wide | about 3 units |
| Felt moment | a spot about 200 wide | most of the felt's middle | 2–3 units |
| Glass ring | 64 × 64 | 35–120px | one faint colour |
| Prop | 100 × 100 | about 80–100px on desktop | 2.5 units |
| Cat waiter | 120 × 160 | to be settled | 2.5 units |
| Empty state | 160 × 120 | about 120–160px | 2.5 units |
| Brand mark | 64 or 96 square | 16–44px, PNGs up to 512px | — |
| Link preview | 1200 × 630 px | — | — |

For anything that turns or scales (throws, emotes, the Sun and Moon), put the centre of the board at the middle of the drawing (a viewBox like `-19 -19 38 38`), so it turns about its middle.

### Animated pieces

- Each part that moves on its own is its own top-level group with an id: `tomato-body`, `tomato-splat`, `pie-tin`, `pie-cream`, `sun-disc`, `sun-rays-long`, `bell-body`, `bell-striker` and so on.
- Alternate states (a splat, a landed rose, a broken heart's halves) are separate groups in the same file. The code fades between them.
- If a part should turn about a particular point, mark that point with a tiny circle with an id like `pivot-tail`.
- Say what the still frame shows: the drawing that appears when a phone asks for reduced motion.
- The code only moves, turns, scales and fades parts, and nothing repeats forever. So don't draw anything that relies on a colour change, a blur or a loop.

### Handing over

- Plain SVG with a viewBox and no width or height, with coordinates to one decimal place.
- Colours written on each shape (`fill="#e5383b"`), not in a `<style>` block or classes.
- Lettering converted to outlines. Build it from the site's fonts (Archivo, Geist, Geist Mono), which are all free to use. Names and scores stay as live text, never lettered.
- Nothing embedded: no photos or images, filters, masks, clip paths or editor extras.
- One file per piece, named for the code: `laugh`, `cool`, `shock`, `sob`, `devil`, `sleepy`, `clap`, `heart`, `tomato`, `rose`, `fish`, `pie`; the rest by their names here.
- PNGs only for the home-screen icons, the badge and the link preview.
- Originals only: no emoji or icon sets, never traced from the real cats' photos, and no family names or details. The repo is public.

### Why lean matters

A cartoony piece is usually 1.5–3 KB of drawing, about 0.6–1.2 KB once compressed. All 12 taunts with their landed states should come to about 8 KB, and restaurant mode to under 30 KB. The game page has about 1 KB to spare, so art loads separately, only when it's needed.

## What the code needs before the art lands (not your job)

Done on 2026-12-01:

- [x] The art bench (`/dev/art`): every slot at its real size, with today's stand-ins, on any felt and ART.md's test backgrounds. It shows each file's compressed size against its budget.
- [x] A check in `/dev/phones` that no art covers a card's corner, plus a run with the cats' throws and bubbles up.
- [x] A size budget for art files (see [Why lean matters](#why-lean-matters)).
- [x] A slot in the taunts for drawings, falling back to the emoji.
- [x] Link-preview text on every page; your image is the last piece.

Still to do, once the first drawings arrive:

- [ ] A way to ship still art (icons, empty states, props) as one file.
- [ ] A still Sun and Moon for the shot under reduced motion. Today it shows only the words.
- [ ] The restaurant pieces' placement: rings building up hand by hand, props in the corners, the napkin and the waiter.
