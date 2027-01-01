# Roadmap

Updated 2026-12-31: a round of family feedback is live (`release-2026-12-31.1`). Before that, updated 2026-12-30: [Phase 8](#phase-8-more-games) has started, and Dominoes and Euchre are open to play (`release-2026-12-30.2`). The accounts half of [Phase 6](#phase-6-accounts-and-open-tables) is live, from the safety net (`release-2026-12-28.1`) to open sign-up by email with an optional password (`release-2026-12-30.1`). Public tables are still to come. Before that, updated 2026-12-01: [art prep and fixes](#art-prep-and-fixes-2026-12-01) are live as `release-2026-12-01.1`, and [ART.md](ART.md) lists the drawings for the art pass. Before that, updated 2026-11-28, checked against the code and the git history. Phases 1 to 3 are live, and so is the [phone pass](#phone-pass-before-phase-4) (`release-2026-11-27.1`, polished in `.2`). Phase 4 was planned on 2026-11-26 after a read of the code it touches, and its [code pointers](#phase-4-code-pointers) cover the sideways layout. Every open question is answered (see [Decisions](#decisions)). Phase 4 is live: 4a (taunts) as `release-2026-11-27.4` and 4b (chat, migration v9) as `release-2026-11-28.1`, with back closing the chat added in `.2` (see [Phase 4](#phase-4-talk-and-tease)). Neither needed a budget rise. Phase 5 (personality) started on 2026-11-28 without new graphics: 5a and 5b are live as `release-2026-11-28.4`, and 5c (your colours, migration v10) as `release-2026-11-28.5`. The graphics moved to an [art pass](#art-pass-when-the-owners-designs-are-ready) once the owner has designed them.

Sizes are in Claude Code working sessions:

- **XS:** a few minutes
- **S:** a short session
- **M:** a full session with tests
- **L:** several sessions, with schema or protocol changes
- **XL:** a project in itself, with outside services or paid accounts

## What changed after your answers

- **Two-corner cards are out.** Instead: trick cards stack by seat, the 5-player side cards move in on phones, hovering raises a card on desktop, and tapping the trick on a phone opens a strip showing each card with who played it.
- **Last trick** is scoped to the cards, who won and what was led. **Trick review after each hand** replaces the per-game history setting. Every trick of every finished hand is already saved (about 1.5 KB a hand, about 0.6 MB for a 300-hand season), so it needs no new storage.
- **Autocomplete** now follows your rule: end the hand once nothing left can score *and everyone can see that from face-up cards*. A rule that only uses face-up cards leaks nothing about the crib. "Claim the rest" is dropped. Auto-playing the final trick stays, because it saves a trick in every hand.
- **Pre-moves** are confirmed and designed (Phase 3).
- **New: table-wide moments** for hearts, the Q♠, the J♦, and Sun/Moon watches and shots (Phase 2).
- **Performance moves to Phase 1** as guardrails, so new features can't quietly slow the game.
- **Phones first.** Phone fixes and the home-screen basics move to Phase 1.
- **Chat:** a simple saved text chat. No calling built into the app. (The "Join call" button has since moved to [Someday](#someday).)
- **Public lobbies:** anyone can ask to join a public table, and the host accepts, rejects or kicks.
- **Restaurant mode, cartoony art, cat photos and thrown taunts** are planned (Phase 5). (Thrown taunts now get their workings in Phase 4 and their art in Phase 5.)
- **A store app** is a long-term goal (Phase 7), built on the same server and accounts.

## What changed when planning Phase 4

Decided 2026-11-26:

- **The "Join call" link is out** of Phase 4 and onto the [Someday](#someday) list.
- **Taunts are emoji only:** emotes on your own avatar and throwables aimed at someone else's, with one 15s cooldown. No preset phrases, because chat covers words. Phase 4 builds how they work; Phase 5 draws them.
- **The cats chatter lightly** in Phase 4. Each cat gets a personality later.
- **Chat belongs to the game:** a removed player loses it, a rematch starts empty, and nobody can delete messages. Mute is per device and hides only the chat previews on avatars.
- **A phone pass comes first.** A player on Android Chrome had to scroll off the table to play in landscape.
- **Phase 4 ships in two releases:** 4a, taunts (no migration), then 4b, chat (migration v9). Measuring CSS per page comes first.
- **New work:**
  - personal themes, with presets and a theme builder (Phase 5);
  - email sign-in, replacing usernames (Phase 6);
  - a new last phase for more card games, starting with Euchre (Phase 8).
- **Push and the store app move to Phase 7.**
- **New sections:** [Thinking ahead](#thinking-ahead), for public players and paying for the site, and [Someday](#someday).

## Ground rules

These are the "build it fast from the start" rules. Phase 1 wrote them into `CLAUDE.md`, which every session reads, and **`CLAUDE.md` is the source of truth**: if this list and `CLAUDE.md` ever disagree, `CLAUDE.md` wins. This is the same list in short, with the sizes measured along the way.

1. **Your own actions show instantly.** Anything you do (play, pass, queue a card) appears on screen in the same frame, and the server's update confirms it a moment later. A dev-only readout in the playtest panel shows tap to screen, tap to server reply and tap to live update.
2. **Budgets, gzipped and checked in CI** (`npm run check:budgets` and `view-size.test.ts`):
   - Game page JS: at most 55 KB (39.5 KB after Phase 1, 44.3 KB after Phase 2, 48.3 KB after the phone pass, 54.0 KB on 2026-12-01; raised from 45 KB with the owner's OK).
   - Any other single JS file: at most 15 KB. Aim for 10 KB or less for a new interactive component.
   - The CSS any one page loads: at most 14 KB, counting its stylesheet files and any inline CSS. The owner OK'd raising the cap from 11 KB for the Phase 2 visuals. Since 2026-11-27 the check measures each page (it used to add up every CSS file and missed inline CSS); the game page is 13.2 KB (2026-12-01).
   - Art files (since 2026-12-01): each SVG at most 15 KB gzipped, each image at most 15 KB as stored (the link preview 150 KB), and all restaurant art 30 KB together.
   - One player's live update: at most 4 KB. The largest update in a hand, with 32-character names, photos, a move timer and four-figure scores, is about 2.7 KB with 4 players and 3.0 KB with 5 (measured 2026-11-27; the test prints both).
   A change that goes over fails CI, so it never deploys. Raise a budget only with the owner's OK.
3. **Load only what's needed.** Optional pieces load with `import()` only when they're needed: the playtest panel and its latency timer on playtest tables, the end-screen choices, the Sun/Moon banner and the trick review. Restaurant art should load only when the mode is on, and taunt art only when the first taunt arrives.
4. **Animation:** CSS keyframes on `transform` and `opacity` only. No animated shadows or filters, nothing that loops forever, one shared overlay layer, and reduced motion fully respected (Svelte transitions go through src/lib/motion.ts so they respect it). src/lib/motion.test.ts checks every stylesheet for loops, for shadow, filter or `all` transitions, and for keyframes on anything else (since 2026-12-01, when the last loops and shadow transitions were fixed; see [Bugs found](#bugs-found)).
5. **Chatter stays out of `publish()`.** Reactions and chat get their own broadcast, and chat history gets its own endpoint. Every game update rebuilds every player's view and reorders /games, so only real game changes go through it.
6. **Existing games are never at risk:**
   - Migrations only add things: append to `MIGRATIONS` in db.ts, never edit an old one.
   - Facts are worked out from tricks already stored, never stored again.
   - `GameView` and `TableView` fields are only ever added, never renamed or removed, because tabs open for days run old code.
   - The server copies the database before it migrates, and CI snapshots the volume before every deploy. Download a backup from `/admin` before a release with a migration.
   - New host options reach running games through their defaults (`normalizeSettings` in rules.ts), so choose defaults on purpose.
7. **The table only learns from face-up cards.** Anything shown to the table, and every table-wide moment, comes from cards played face-up. The crib winner's view counts the crib's points (`queenTakenBy`, `jackTakenBy`, `pointsTaken`), so those fields must never trigger a moment.
8. **Phones come first.** Check every change that affects phones at four sizes, each upright and sideways, with 4 and 5 players and 32-character one-word names: a small Android (360×780), an iPhone SE (375×667), a standard iPhone (393×852) and a large phone (430×932). The sizes live in src/lib/phones.ts, and `/dev/phones` checks all eight.
   - A name may be cut short with "…", but never overflow or overlap.
   - Sideways, the whole table, your hand's rank corners and the action button fit on the screen without scrolling.
   - Check on a real iPhone before merging anything that affects phones. `/dev/checklist` on the dev site is the family's five-minute check (see [Rollout](#rollout)).
9. **Try it on the dev site first, and release between play sessions.** Every release to `main` restarts the real site's one machine, mid-game for anyone playing. **Right now** on `/admin` says whether it's quiet.
10. **Ask before** adding an outside service (fonts, CDNs, APIs, push, paid accounts) or changing the site's look or branding.
11. **The GitHub repo is public.** No secrets, no personal details and no family photos in it. Photos live in the database.

## Bugs found

Open ones first, then the fixed ones, oldest first.

**Open**

- **On small upright phones the tip toast covers the hand's middle rank corners while it shows.** "Tap any avatar to send one back" (Game.svelte's `.toast`, `pointer-events: none`) sits over the hand for a few seconds. It's a page notice, not art, so `/dev/phones` doesn't report it. Found 2026-12-01; the owner's call whether it matters.

**Fixed**

The Phase 1 fixes are all commit `b103966`, live in `release-2026-11-26.1`.

- **Fixed (2026-11-26, Phase 1): Android turn alerts never fired.** Android Chrome rejects `new Notification()`. `showTurnAlert` in Game.svelte now goes through the service worker's `showNotification`, with a page notification as the fallback. Not yet seen on a real Android phone.
- **Fixed (2026-11-26, Phase 1): the winning card covered things.** Its z-index painted over the "takes it" pill and the seat plaques. `.trick` in Table.svelte is now isolated, so the cards' z-indexes stay inside the trick.
- **Fixed (2026-11-26, Phase 1): 5 players on a phone.** On phones the tricks-left counter moved to the felt's bottom-left corner, out from under the top-left plaque. Under 640px the side trick cards pull in (`.five .played`), and further still under 375px, so their ranks clear a long-name plaque.
- **Fixed (2026-11-26, Phase 1): reduced motion was half on.** The rule in global.css now also plays loops once, and Svelte transitions go through src/lib/motion.ts.
- **Fixed (2026-11-26, Phase 1): iPhones zoomed into text boxes.** `.input` is 16px, and buttons, links and form fields get `touch-action: manipulation`, so a quick tap-tap isn't a double-tap zoom (global.css). Whether that cured the zoom after rotating still needs a real iPhone (see the [real-phone backlog](#phone-pass-before-phase-4)). The admin page's reset-link box was missed; it was fixed on 2026-12-01.
- **Fixed (2026-11-26, Phase 1): `viewport-fit=cover` with no safe-area padding.** The header, `.container`'s sides, the table's bottom, the toast, the pills and the hand result now keep clear of the insets. One gap stayed: `.page` wiped `.container`'s side gutter on every screen wider than 640px, every sideways phone included. That was fixed in `release-2026-11-27.2` (commit `b68f721`).
- **Fixed (2026-11-26, Phase 1): the hand jumped on phones** between the select and confirm taps. The action bar is one row, at least 44px tall, and never wraps.
- **Fixed (2026-11-26, Phase 1): the playtest panel shipped to every player.** Table.svelte loads DevPanel with `import()`, only on a playtest table.
- **Fixed (2026-11-26, Phase 1): Google Fonts blocked the first paint.** The fonts are self-hosted (src/styles/fonts.css, with the files in src/assets/fonts), and the two every page uses are preloaded.
- **Fixed (2026-11-26, Phase 1): opening the live stream sent your first update twice.** events.ts now runs one `publish()` that does both jobs: the new stream's first state and everyone's online dots.
- **Fixed (2026-11-26, Phase 1): the alerts button read backwards.** It now says what a tap does ("Alerts on · Turn off"), and `aria-pressed` carries the state.
- **Fixed (2026-11-26, Phase 2): nobody saw the final trick.** The hand result used to open the instant the last card landed. Now the hand-end sequence in Game.svelte holds the final trick on the felt (`finalTrickHoldMs` in moments.ts), then plays any Sun or Moon, then opens the result, and HandResult draws the final trick too. Commit `0bcbf29`, live in `release-2026-11-26.2`.
- **Fixed (2026-11-27): landscape phones.** At 667×375, a long-name "takes it" message overlapped the status cluster. The sideways layout keeps the message clear of the cluster and "Last trick" at the eight phone sizes, and `/dev/phones` now checks for it. On a sideways screen narrower than those (540–640px) it can still touch the cluster in a rare case: two digits of tricks left, a watch on a long name, and hearts broken by the Q♠. Measured in the browser, not yet on a phone.
- **Fixed (2026-11-27): the hand is off screen on a phone turned sideways.** A player on Android Chrome could see the table but had to scroll off it to pick a card. A sideways phone is wider than 640px, so it got the desktop layout. That layout needs at least 340px of height for the table alone, which pushed the hand below the bottom of the screen. The [phone pass](#phone-pass-before-phase-4) gives sideways phones a layout of their own.
- **Fixed (2026-11-27): upright, your own seat's tags touched the button.** "Choosing" (and any tag of yours) hung 3px into the Pass or Play button at every phone size. `/dev/phones` found it; the hand now sits a few pixels lower.
- **Fixed (2026-12-01): /stats re-read every hand of every game on each view.** stats.ts keeps each game's hands in memory as small `HandFacts` (`storedHands`), checked against the newest stored hand (its number, time and text) on every view, so a new hand reads one record. On a synthetic 300-hand season `userOverview` went from 4.2 to 0.4 ms; at 2,100 hands (a year) from 32 to 1.5 ms, holding about 1 MB. The pages show exactly the same numbers as before (checked field by field against the old code).
- **Fixed (2026-12-01): two animations looped forever.** The acting seat's ring spins three times and rests (still marking the turn), and starts again with every card played, even when the same seat stays on turn (a trick's winner leading). The "Your turn" badge on /games pulses three times. `src/lib/motion.test.ts` now fails on any `infinite` animation.
- **Fixed (2026-12-01): short transitions animated shadows and filters.** The acting plaque's glow is a `::before` that fades by opacity; everywhere else (a picked card, `.btn`, `.input`, `.segmented`'s `transition: all`, BarList's filter, AvatarEditor's drop frame) the shadow or filter changes at once. Nothing looks different at rest. motion.test.ts checks every stylesheet for shadow, filter or `all` transitions and for keyframes on anything but transform and opacity.
- **Fixed (2026-12-01): the admin page's reset-link box was 13px,** so an iPhone zoomed in. It's 16px.
- **Fixed (2026-12-01): upright phones lost `.page`'s top and bottom room.** The 640px `.container` rule sets only the sides now, so pages get their 24px above and 64px below again. The live table didn't move (every box under `.layout` measured the same at all eight sizes).
- **Fixed (2026-12-01): the scoreboard had no marker for extended games.** The score sheet has a divider row where a game was kept playing ("Kept playing · limit 100 → 150"), and the running-totals chart a dashed line (src/lib/scoresheet.ts).
- **Fixed (2026-12-01): `/dev/phones` could fail a sideways size by racing the table's own scroll.** It checked one second after each switch, and a busy or hidden tab can take longer to scroll the table into place, so a sideways size sometimes reported your plaque "below the screen". It now waits (up to 3s) for the table to be placed, and no longer waits out the turn ring's spin.
- **Fixed (2026-12-01): thrown emoji sat a few pixels right of centre.** On Windows a thrown emoji is wider than its 38px box and used to overflow to the right (about 7px at full size, 4px stuck). It's centred in its box now, as drawings will be; checked at every phone size with a throw stuck on every avatar.

## Phases

Each phase can ship on its own, between play sessions.

### Phase 1: Guardrails and phone basics

**Status (2026-11-26): live.** It's commit `b103966`, Fly release v9, deployed after volume snapshot `vs_eGg8PO2lb3pFQ8lq4xZK1a0`. Existing family accounts were covered by the terms without a click: `terms_version` = 1, with `terms_accepted_at` left empty.

- **Checked:** 150 tests and the build pass, and budgets are met. A browser check covered sign-up, the terms gate, 5- and 4-player tables with 32-char names at 375×812, 812×375 and 1280×800, the self-hosted fonts, the manifest and the service worker. Console and server logs show no errors.
- **Still needs a real device:**
  - Android turn alerts.
  - Adding to the home screen on an iPhone.
  - The rotation zoom.
  - The new-version pill after a real deploy.

No change to how the game plays. The database gets one migration (v7, terms acceptance).

- **S:** size budgets in CI, plus a test that keeps a 5-player update with 32-char names under 4 KB.
- **S:** the dev latency readout.
- **XS:** load the playtest panel only on playtest tables.
- **XS:** write the ground rules into `CLAUDE.md`.
- **S:** self-host the same fonts, subset and preloaded.
- **S:** a "New version, tap to refresh" pill, driven by a build id in the live stream.
- **S:** a dev seed with 32-char names at 4 and 5 players, a 375px checklist, and a first real-iPhone pass (including the rotation zoom).
- **M:** phone fixes: 16px inputs, `touch-action: manipulation`, safe areas, a fixed-height action bar, and real reduced motion.
- **S:** 5-player phone layout: side trick cards move in, the counter comes out from under the plaque, and trick isolation.
- **S:** home-screen basics: manifest, icons from the existing favicon, an apple-touch-icon, and a service worker with **no** caching, used only for alerts (fixes Android). Also the alerts label.
- **S:** trick cards stack by seat, so the led card no longer gets buried. Pulled forward from Phase 2.
- **S–M:** terms and privacy pages, a required "I agree" checkbox at sign-up, and existing players accept once. Acceptance is recorded in migration v7. The terms are boilerplate about liability and user content: no operator name, address or governing law.

### Phase 2: Read the table, and table moments

**Status (2026-11-26): live.** Released with Get the app and keep playing / rematch as `release-2026-11-26.2` (Fly release v10), after volume snapshot `vs_xxm03p9lvbKtppwP5lDmRz3`.

- **Checked:** 230 tests pass and budgets are met. In the browser:
  - a 5-player hand with 32-char names, with moments, watches and a real Shoot the Sun celebration;
  - the trick review;
  - keep playing and rematch on a playtest.
- **Not checked on real phones yet:** the look of the animations, the inspector on touch, and the install flow on the two Android phones.
- **One design change:** a Sun or Moon shot is announced once, by the full-screen celebration, not also on the felt.

All client code plus facts worked out in the view. No rule changes and no migration.

- **S–M:** hover raises a trick card on desktop. Tapping the trick on a phone opens the inspector strip (play order, names, led card, winner).
- **S:** the finished trick stays on the felt until the next lead, even on a cold open. A "Last trick" button in the felt's bottom-right corner opens the inspector for it.
- **S:** a ring on the led card and a suit dot on the leader's avatar. A glow, with no raise, on the card currently winning.
- **S:** one message slot on the felt with a priority queue (see [Table moments](#table-moments)).
- **S:** public table facts in the view, the same for every seat: who broke hearts, the Sun watch and the Moon watch. A test proves the crib never changes them. The watches are **on by default**, and the host can turn them off.
- **S:** a status cluster in the felt's bottom-left corner: tricks left, a heart that goes solid when broken, and the ☀/☾ watch. It replaces the statusbar chip.
- **M:** the moments themselves (below).
- **S:** a hand-end sequence: the final trick sits on the felt about 1.2s, then any Sun or Moon moment, then the result. Tap to skip. The hand result also shows the final trick.
- **M:** a trick review after each hand, from the hand result and the scoreboard: each trick's cards, who led, who won, and the points.

### Added 2026-11-26 (owner requests)

- **S: Get the app.** A `/app` page with an Install button when the browser offers one, plus step-by-step instructions for iPhone, Android Chrome, Samsung Internet, Firefox and desktop. It's linked from the account menu and footer, with a dismissible nudge on /games on phones, all hidden inside the app. The service worker is registered on every page so browsers treat the site as installable. **Live** in release-2026-11-26.2.
- **M: Finished games: keep playing or rematch** (host only). **Live** in release-2026-11-26.2.
  - **Keep playing** continues the same game: totals carry on, as do hand numbers and the pass rotation. If the game ended on its score limit, the host picks a new limit above the highest total, or none. Anyone a cat was sitting in for gets their seat back, and the cats and the move timer start again.
  - **Rematch** opens a waiting room with the same players, seats and settings, with scores reset. Everyone's end screen links to it, and a second click returns the same rematch. A playtest rematch is dealt straight away.
  - Both go through the game action API (`extend` and `rematch`) and are stored in the existing game state (`rematchId`, and an `extensions` history of each limit change), so no migration is needed. Views gain one field, `rematchId`.
  - Decisions: a rematch goes back to the limit the game first finished with. Keep playing is blocked while a rematch exists; deleting the rematch brings it back. An extended game counts as in progress in lifetime stats until it finishes again. Rematch names add a plain " rematch" (then " rematch 2"), which is easy to type when deleting one.
  - Size: the end-screen choices and the Sun/Moon banner now load with `import()`, and so does the playtest latency timer (ground rule 3). The game page's JS went from 44.3 KB to 44.0 KB.
  - Follow-up (XS), done 2026-12-01: a divider row on the score sheet and a dashed line on the chart where a game was kept playing.
- **XS: The last trick plays at a readable pace.** All of its cards used to arrive in one update, 150ms apart, along with the next deal and the new totals, so it was over before anyone could see who played what. Now the server plays it one card at a time at the cats' pace: the usual 1.7s trick pause, then 0.9s before each card after the first (`BOT_DELAYS`). It looks like any other trick, and only the last card brings the next deal. That adds about 2.3s a hand with four players and 3s with five. On your turn, a tap on your own card still plays it at once. It's all on the server, so tabs running old code get it too. One side effect: a tab still running code from before Phase 3 (release .4) works out "Your turn" from `toAct`, so it now flashes "Your turn" for each person in the last trick, not just the leader, until it's refreshed. **Live** in `release-2026-11-26.6` (Fly release v14), released mid-game at the owner's request; no migration, so no snapshot. Not checked yet on a real iPhone or in Firefox.
- **XS: Forced cards play themselves (owner request): live 2026-12-29** as `release-2026-12-29.5` (main 85e0df8, Fly release v31, volume snapshot vs_4v0RzP9Ky6VSVpV9QbDvg5). When you can play only one card, it’s marked “Next” with no Cancel. A follower’s goes down the moment the turn arrives, like a queued card; a lead waits the cats’ pause. It first widened the “Last trick plays itself” switch; the owner then had the switch removed (live the same night in `release-2026-12-29.6`, main 627ad6a, Fly release v32, volume snapshot vs_pkG1YeqRbxKSYZpZjL4JYB), so forced cards and the last trick always play themselves. “New” tags on passed cards now last all of trick 1. **Checked:** 958 tests, 4 and 5 players in the browser. **Not checked:** a real iPhone.

- **S: Family feedback (owner request, 2026-12-31): live 2026-12-31** as `release-2026-12-31.1` (main ae8eb35, no migration, volume snapshot vs_w8Qgp2OXbDKS04L0RNAP1xY).
  - **Forced cards wait like a person.** Going down the instant the turn came, they told the table their player was out of that suit. Now a forced card waits the cats' pause and then 0.6 to 2.6 seconds, picked afresh each time (`FORCED_EXTRA_MS`), and its player can tap it sooner or queue it. The switch is back, as `autoPlay`, on by default. The last trick still always plays itself.
  - **A hand that ends early shows everyone's last cards** face up for four seconds (`LEFT_MS`) between the final trick and the scores. The summary carries them as `left`, only for such a hand, once it's over.
  - **Taunts and chat previews stay up five seconds,** with a five-second cooldown for people. A bubble a card lands under moves off it, and turning the phone clears them. The cats keep their 15, so they don't chatter three times as much.
  - **Dominoes deals 7 tiles each to two, three or four players,** and 5 to five. Games already going on the usual deal switch at their next hand, and at a four-player table that draws there's then nothing left to draw.
  - **Dominoes no longer says what a tile would score** before it's played, by pointer, tap or screen reader. The count of the open ends stays. Points pop up over the tile once it's down, for everybody (`justScored` in `dominoes-client.ts`).
  - **Your games** has a section for each game, and finished games and playtests are a line each. **Deleting a game** is a tap and a confirm there, or a tick box on its Settings page: no typing its name.

### Follow-up: measure CSS per page

Astro inlines small stylesheets into each page's HTML. That CSS is re-sent with every page load, and `check:budgets` doesn't count it: about 3 KB gzipped on the game page after Phase 2. Switching to `build.inlineStylesheets: 'never'` makes all CSS cacheable files. But then the "all CSS together" budget sums every page's CSS (23.7 KB) instead of what one page loads.

So change `check:budgets` to read each route's `styles` list from the server build (`dist/server/entry.mjs`) and cap the largest page, then switch. **S.** Check every page's styles in the browser after the switch. Scheduled as the first step of Phase 4.

**Done (2026-11-27, before Phase 4), live in `release-2026-11-27.3` (Fly release v17).** `check:budgets` now measures each page's CSS (its files plus any inline CSS) and fails if any page is over 14 KB. It also fails on a prerendered page, whose CSS Astro doesn't list. `build.inlineStylesheets` is `'never'`, so all CSS is cacheable files. The four pieces the game page only loads with `import()` (the playtest panel, the Sun/Moon banner, the end-of-game choices and the trick review) now bring their own CSS when they load (`<svelte:options css="injected" />`). The game page went from 13.7 KB to 12.7 KB; the scoreboard is next at 7.8 KB. Every public page kept the same CSS rules in the same order.

### Phase 3: Less waiting

**Status (2026-11-26): live.** Released as `release-2026-11-26.4` (Fly release v12) after volume snapshot `vs_w8Qgp2OXbDKSla6laDYmPo`. Migration v8 (one table, `removed_players`) ran on the real site.

- **Checked:**
  - A six-lens design review, then a five-lens code review with each finding verified by a skeptic.
  - The tests (simulations included), the type check, the build and the budgets: game page JS 46.2 of 55 KB, CSS 11.6 of 14 KB.
  - In the browser: queueing, the stagger, the last trick and auto-finish at 375px and on desktop, and removing a player end to end with a 32-character name.
- **Decisions made while building:**
  - **Queued cards live in server memory,** a map beside the playtest undo history, not in the database. Losing one on a deploy just means it isn't queued. Queueing never touches the version, `updated_at`, the move clock or a cat's pause, so the table can't tell. Your own other tabs get a quiet refresh.
  - **The last trick plays in one go** after the usual trick pause (one save, one update), and the browser slides the cards in 150ms apart. *Changed since: it now plays one card at a time (see [Added 2026-11-26](#added-2026-11-26-owner-requests)).*
  - **Auto-finish never cuts in when only the last trick is left;** that trick always plays out visibly and counts. It also requires the J♦ to be played face up even when the J♦ rule is off, so every stored "who took what" fact comes from a face-up card.
  - **Auto-finish turns out to be rare.** "A suit every player has shown they're out of" can never hold in legal play: whoever leads a suit for the last time still had it. So the rule fires only once every heart, the Q♠ and the J♦ have been played. In simulation that's about 1 hand in 6,700 with the bots, and around 1% with looser play. Nearly all the time saved comes from the last trick.
  - **Removing a player** swaps a cat into the seat and never deletes or reseats. Their open streams are told and closed. They can't open the game afterwards: /stats lists it as "Removed", with only their own hands counted. The trick review and the hand result name each hand's own players.
  - **A JSON `settings` action** mirrors the settings form, so a future app can switch the pace options.
- **Not checked yet:** a real iPhone, and Firefox on the dev site. Tabs left open from before the release may raise a false "Your turn" alert at the last trick until they're refreshed.

- **M:** one rule for "seats the server is about to play", so no false "Your turn" alerts, /games badges or move-timer hand-offs.
- **S:** auto-play the final trick after the normal pause. A late tap just succeeds.
- **M–L:** pre-moves:
  - You can queue a card once the lead suit is known: straight away on trick 1, otherwise once the lead card is down.
  - It plays in the same instant your turn arrives, and only you see it.
  - It's stored apart from the game's versioned state, so the rest of the table can't see that you queued something.
  - Tap-tap to queue, tap again to cancel.
  - Cards that arrive together slide in about 150ms apart, so the play order still reads.
- **S:** public-information auto-finish (see [Autocomplete rule](#autocomplete-rule)). The server plays out the rest at once and marks where it took over, so trick counts can leave those tricks out. Each hand record also gains player ids, which protects stats if seats ever change hands.
- **XS:** host options for final-trick auto-play and auto-finish, changeable mid-game. Both are **on by default, including in the current season game**.
- **S–M:** the host can remove a player at any time. In the lobby the seat empties. Mid-game a cat takes the seat for good. Earlier hands stay credited to the removed player through the player ids above.

### Since Phase 3: watch glows and a type check

**Status (2026-11-26): live.** Released as `release-2026-11-26.5` (Fly release v13). There was no migration, so no snapshot.

- **Sun and Moon watches glow** behind the watcher's avatar from the first trick or heart, in three steps, with no pop-ups (see [Table moments](#table-moments)). New public facts `sunRun` and `moonRun` drive them. `sunWatch` and `moonWatch` keep their meaning for tabs running old code.
- **The hearts-broken icon** in the status cluster is bigger.
- **Phones lay out at their own width on first paint.** Card and avatar sizes come from container queries, not measured widths.
- **CI type-checks** every .astro, .ts and .svelte file (`npm run check`), and Svelte warnings fail it too. It was added after a stale call in a .svelte file reached the dev site: the build and the tests don't check types, and astro check never looks inside .svelte files. It reached `main` in `release-2026-11-26.6`, along with plain-text suns on iPhones.
- **Not checked yet:** a real iPhone, and the owner's Firefox.

### Phone pass (before Phase 4)

The family nearly always plays on phones, and a player on Android Chrome had to scroll off the table to play in landscape. This comes before Phase 4 because Phase 4 adds bubbles, a taunt tray and a chat sheet to the same small screen, so the layout should settle first. No migration.

**Status (2026-11-27): live.** Released as `release-2026-11-27.1` (Fly release v15), after the real site's games had been quiet for 20 minutes. No migration, so no snapshot. Checked in the browser at every size, but not yet on a real phone.

- **Sideways phones get their own layout:** `(orientation: landscape) and (max-height: 500px) and (min-width: 540px)`, now `SIDEWAYS` in src/lib/phones.ts, copied into the CSS of Table, WatchGlow, Game and Layout (src/lib/phones.test.ts checks the copies).
  - The table fills the screen. Three designs were prototyped and judged; this one won on playability and robustness.
  - The page opens scrolled past the site header to the table. On a sideways phone the header scrolls away instead of staying pinned (the owner's choice, 2026-11-27), so the menu is a scroll up. Turning the phone upright scrolls back to the top.
  - Your cards run along the bottom edge, showing only their tops: the rank corners and a picked card always show. Your plaque sits bottom-left, and the hint and button sit in a dark box bottom-right.
  - The name and chips sit in the table's top corners on dark ground. The Playtest chip is hidden there (the panel under the table says so).
  - It costs 0.6 KB of CSS (12.9 of 14 KB) and a few lines of script. Upright phones and ordinary desktop windows are unchanged, apart from the 3px fix in [Bugs found](#bugs-found). Any window at least 540px wide and at most 500px tall (say, a quarter-screen window, or a laptop zoomed right in) gets the sideways layout too, which fits it better than the old one did.
- **Polish after the owner tried it on their phone (2026-11-27), live in `release-2026-11-27.2` (Fly release v16):** the table ran into the screen's edges, and the cards cut off at the bottom made it look as if there was more to scroll to.
  - A little room above and below the table (8–16px, less on the shortest screens), and the felt's bottom edge now shows, with your cards tucked into it.
  - The page centres the table when it opens or the phone turns, and again 400ms later once a turning phone has settled. The old scroll passed `behavior: 'instant'`, which some phone browsers reject outright, so it may never have scrolled at all.
  - Sideways, the "Hand N" chip makes way so the chips take at most two rows.
  - Pages beside the table (/games, the waiting room, final results and the rest) had no side margin on screens wider than 640px, every sideways phone included: `.page` wiped the container's gutter. They get the gutter now. Desktop widths are unchanged.
  - Checked in headless Edge with iPhone notch and home-bar insets: all four phones, upright and sideways, in a browser and as an app, with 4 and 5 players.
- **`/dev/phones`** shows one of your games at all eight sizes, as a browser leaves them (estimates) or as an installed app (`&fit=app`). It checks each for a page wider than the screen, pieces on top of each other, covered rank corners and, sideways, anything off the screen. It also fails a size when the page didn't get the layout it should (sideways or not), or when it can't find the pieces it checks (the plaques, the status cluster, the action bar, the hand's cards), so a renamed class can't quietly pass. **Check every size** runs all eight. `/dev/long-names?then=phones` starts a table there. The dev server and the dev site allow same-site frames for it; the real site still refuses all frames.
- **`/dev/checklist`** is the family's five-minute check, on the dev site: upright, sideways, chat (since 4b), alerts and the app. It ends with a box that says what the phone told the site, for screenshots.
- **The phone sizes** are in CLAUDE.md's phone rule and the README.
- **Not checked on a real phone yet**, so the checklist is how to catch these:
  - the sideways layout in real Android Chrome and iPhone Safari: their toolbars, the home-bar and notch insets, and whether opening scrolled to the table sticks;
  - turning the phone mid-game;
  - everything in the backlog below.

The plan as it was made, and where each piece stands:

- **Shipped (S–M): a layout for short sideways screens,** in `release-2026-11-27.1` and polished in `.2`, as described above. A sideways phone is wider than 640px, so it used to keep the desktop table, which pushed the hand below the bottom of the screen. Now the hand lies over the bottom of the felt with the button in reach. It also cleared the long-name "takes it" overlap at 667×375 (see [Bugs found](#bugs-found)).
- **Shipped (S): a fixed set of phone sizes:** 360×780, 375×667, 393×852 and 430×932, each upright and sideways, with 4 and 5 players and 32-character names. They're in CLAUDE.md's ground rule 8, the README and src/lib/phones.ts, and `/dev/phones` checks all eight.
- **Shipped (XS): a five-minute checklist for the family,** `/dev/checklist` on the dev site, because real phones catch what emulation misses.
- **Open (S): clear the real-phone backlog.** These have only been checked in emulation so far:
  - the zoom after rotating, and the first-load layout;
  - Android turn alerts, and the Android install flow;
  - adding to the home screen, and Get the app, on an iPhone;
  - the new-version pill after a real deploy;
  - the animations, and the inspector on touch;
  - queueing a card (tap-tap, cancel) and the stagger, on touch;
  - the last trick's pace, and the watch glows;
  - uploading a profile photo in iPhone Safari;
  - the polished sideways layout (`release-2026-11-27.2`); the owner tried the first version on their phone.
- **Later: the Android emulator.** The emulator that comes with Android Studio is free, runs on the owner's PC and has real Chrome for Android in it, so the sideways layout can be checked in the browser where the bug was reported. The owner wants it set up, but not as part of the phone pass (2026-11-27). It's a multi-gigabyte download, and the owner accepts Google's SDK licence during setup. Also on the [Someday](#someday) list so it isn't lost.

### Phase 4: Talk and tease

Planned 2026-11-26 after a read of the code it touches (see [Phase 4 code pointers](#phase-4-code-pointers)). It comes after the [phone pass](#phone-pass-before-phase-4) and ships in two releases.

**First step, done 2026-11-27: [measure CSS per page](#follow-up-measure-css-per-page).**
- The game page loads 12.7 of 14 KB of CSS, all of it counted, so 4a has about 1.3 KB. If bubbles, throws and the taunt tray need more, tell the owner the exact increase. The taunt tray and the chat sheet load with `import()`, so their CSS should travel with them (`<svelte:options css="injected" />`) rather than add to the page.
- Game page JS is 48.4 of 55 KB. That's enough, as long as the chat sheet loads with `import()`.
- The helpers 4a needs are in place: `postJson` for the new POSTs and `rateLimit` for the cooldowns (see the code pointers).

**Release 4a: taunts (no migration)**

**Status (2026-11-27): live** as `release-2026-11-27.4` (main c03bf39, Fly release v18), after the real site had been quiet for hours. No migration, so no snapshot. Checked in the browser at every phone size and on desktop, and the cats were seen chattering on their own in a local playtest; not yet checked on a real phone. The owner chose the starter list (below), the gesture, the cats' chattiness and the release (see [Decisions](#decisions), 20–23). What was built, and where it differs from the plan below:

- **Tap any avatar, during play.** Your own opens the 8 emotes; anyone else's opens the 4 throws, aimed at them. The tray opens mid-table where the inspector does (they share the spot, z 6; `.insp` moved from 5 to 6). That replaces "tap your own avatar, then theirs", and it needs no placement rules of its own sideways.
- **One overlay layer** (`.taunts`, z 5) inside the arena, after the seats. Bubbles look round their avatar for the spot that covers least: never a card's rank corner, rarely someone else's plaque, and they may use the visible screen just above the table (never under the site header). Upright, a top seat's bubble sits on its own plaque, as nothing else fits. Checked in the browser at all eight phone sizes and desktop, with 4 and 5 players and 32-character names.
- **Lazy:** `TauntLayer.svelte` (tray, bubbles, throws, their CSS) loads on the first taunt or the first touch on an avatar, 4.0 KB. The game page grew 1.9 KB of JS (50.3 of 55) and no CSS (12.7 of 14), so no budget rise was needed.
- **The starter list:** emotes 😂 laugh, 😎 cool, 😱 shock, 😭 sob, 😈 devil, 😴 sleepy, 👏 clap, ❤️ heart; throws 🍅 tomato, 🌹 rose, 🐟 fish, 🥧 pie (src/lib/taunts.ts).
- **Server:** `POST /api/games/:id/taunt` (validation before the cooldown, so a bad tap never costs the 15s; 409 outside play), `sendToSeated` in games.ts, the cooldown kept per table (`taunt:<game>:<user>`), because the cats sit at several tables at once. The owner of a playtest table can send as its cats (`as`, no cooldown): the panel's **Cat taunt**.
- **The cats:** `tableEvents` (src/lib/engine/table-events.ts) turns a change into face-up moments; `chatter.ts` picks at most one and at most one cat, with the chances in one table at the top of the file. Hand-end reactions wait out the final-trick hold, any Sun or Moon banner (`SHOT_MS`, shared with Game.svelte) and a second's margin, so they arrive once the result is up; every tab holds taunts while its result is open and plays the newest four, up to 30 seconds old, when it closes. Tests switch the chatter off (vitest.setup.ts) unless they turn it on.
- **Share invite** in the waiting room, where the browser has a share sheet.

- **S: a broadcast to seated players only.** A new helper in games.ts beside `publishTo`, which already looks up the players and then calls the hub's `sendTo`. hub.ts knows nothing about seats.
  - It looks up who is seated each time it sends, because a removed player's stream stays open until `publish()` hangs it up.
  - It uses a new named live-stream event, which tabs running old code ignore.
  - No database write, no version bump, and never through `publish()`.
- **M: taunts.** Emoji only; words belong in chat.
  - **Emotes** pop up in a bubble on the sender's avatar.
  - **Throwables** are aimed at another player: tap your own avatar to open the tray, then tap theirs. The item arcs from avatar to avatar using one CSS keyframe on `transform` and `opacity`.
  - **Sideways,** your plaque sits bottom-left beside your hand, so the tray has to open up over the felt, and the top seats have no room above them for a bubble (see [Phase 4 code pointers](#phase-4-code-pointers)).
  - **A fixed starter list** of about 8 emotes and 4 throwables, for the owner to veto. The server sends an id from the list, never the emoji itself, so Phase 5's art can replace the emoji without changing anything else. Characters with two forms (such as ❤) get a variation selector, so every phone draws them in colour.
  - **One 15s cooldown per player** covers emotes and throws together. The server enforces it in memory, so it resets on a restart, which is fine. The button shows how long is left.
  - **Taunts can't be muted.**
  - **Layers:** bubbles and thrown items get one new layer above the message slot and below dialogs. That means renumbering the arena's z-indexes, since nothing fits between the message slot (4) and the inspector (5). Sideways, the game's name and chips (the statusbar, z 4) lie over the arena's top corners, and the arena isn't a stacking context: its pieces below z 4 (seats, glows, the status cluster) go under the name and chips, while `.msg` (z 4, later in the page), `.insp` (z 5) and a bubble layer above them paint over them. Keep the seats below 4 when renumbering, or decide on purpose which wins. Throws wait until big moments are over.
- **S–M: the cats chatter, lightly.** Now and then a cat sends an emote or a throw, under the same 15s cooldown, with at most one cat reacting to any moment.
  - **Triggers come only from face-up events:** a trick won, the Q♠ or J♦ taken in a trick, hearts broken, a Sun or Moon shot, or being hit by a throw.
  - **Never from hidden cards:** not the cat's own hand, its pass, the crib, its legal plays or a queued card, or the table could read hidden cards from the reaction (ground rule 7).
  - Reactions to the end of a hand wait until everyone's screen has shown the result.
  - **Only real cats react.** A cat sitting in for an absent player doesn't, and neither does the server playing out the last trick.
  - **Testable:** the chance comes from a random source passed in, so tests stay predictable.
  - **Wiring:** reactions fire after the change is saved, from the two places that play cards: `performAction` and `runBots` (queued cards fire inside both, through `applyResult`). They use their own timers, never `botTimers`.
  - Personalities come later (Phase 5).
- **XS: Share invite** in the waiting room. It opens the phone's share sheet with the join link.

**Release 4b: chat (migration v9; take a volume snapshot first)**

**Status (2026-11-28): live** as `release-2026-11-28.1` (main 3f9a198, Fly release v19), after the real site had been quiet for over an hour. Migration v9 ran on the real database with nothing lost (4 games, 39 hands, 12 users, integrity ok); the volume snapshot taken just before is `vs_yy8n03XNbZKfm7Yo3wwDbn`. The design was checked by four critics (phones and the keyboard, data safety, the hand-end and focus rules, budgets) before it was built, and the change by five reviewers with a skeptic each. Checked in the browser at all eight phone sizes with the sheet open and closed, 5 players and 32-character names, and on a wide screen; not yet on a real phone. What was built, and where it differs from the plan below:

- **Server:** migration v9, `chat_messages` with `AUTOINCREMENT` ids (devices remember the last id they read, so an id must never come back after a quiet day empties the table). `GET /api/games/:id/chat` answers `{ messages, more, now }` a page of 200 at a time: the newest page, or with `?after=<id>` what's newer, oldest first. `POST` takes `{ text, cid? }`: a retry with the same `cid` within 24 hours gets the saved message back, uncounted. About 5 messages in 10 seconds per person; the playtest owner's `as` (Cat chat) has a looser limit of its own, since every message is a row. Old messages are deleted on every send and on reads at most every 5 minutes (no background job), and left out of reads at 24 hours.
- **names.ts:** the stray-tag pass of `normalizeDisplayName` is now one linear regex. The old lookbehind took about 0.9s of CPU for a 64 KB run of tag characters, which any sign-up or rename could send; its output is unchanged (fuzzed against the old one).
- **The button:** 💬 with an unread count (per device, `hearts:chat-read:<id>`) just after the game's name; sideways it takes the top-left corner and the name shortens. In the waiting room beside Room settings, and above the results on the end screen.
- **The sheet** (`ChatSheet.svelte`, lazy, 6.1 KB) follows `visualViewport`, so the box stays above the keyboard on iOS and Android without touching the viewport meta. Upright: a bottom sheet. Sideways and up to 1080px: a panel from the right (full width while a sideways keyboard is up). Wider (`CHAT_BESIDE`): a panel beside the table over the standings, under the hand result, and the table stays playable. It shows "Your turn" and the move timer, which it may be covering, and a Reconnecting line. Errors show inside it, not as a toast (the keyboard would hide one). Sending (`chat-send.svelte.ts`) loads with it.
- **The end of a hand** (replaces "the result waits until it's closed"): while the sheet covers the table, the whole hand end waits and then plays as on a page load once chat closes, so a Sun or Moon isn't spent unseen. Beside the table, only the result waits, while you have a message half typed. Taps and keys in chat never skip the hand end.
- **Previews:** on the sender's avatar at the table, at most two lines, one per person, four at once, never over a rank corner (left out instead), held through the hand end like taunts. In the waiting room and on the end screen, which have no avatars, a short note instead. Never your own. Mute is "Bubbles on/off", in the sheet and under the table.
- **Budgets:** game page JS 52.7 of 55 KB (+2.4), its CSS 12.9 of 14 KB (+0.2); a longest-possible chat event is 3.5 KB of the 4 KB live-update budget (view-size.test.ts checks it).
- **Releasing:** the quiet check now also looks at the newest `chat_messages.created_at`, since chat in a waiting room or on an end screen never touches `games.updated_at` (README → Branches and releases).
- **On a real phone:** `/dev/checklist` has a Chat section for the family: the keyboard upright and sideways, Send keeping the keyboard up, the keyboard's own send key, a cat's preview and the unread count, catching up after the phone is locked, and a hand ending while they type, and back closing the chat; plus chat in the home-screen app. Cat chat now waits 5 seconds (one at a time), so there's time to scroll from the playtest panel back up to the table, or to lock the phone.
- **Back closes the chat** (`src/lib/chat-back.ts`; live as `release-2026-11-28.2`, main c2f8fd4, Fly release v20, with no migration). Open chat is a history entry of its own at the same address, so Android's back gesture or button, a swipe in from the edge in iPhone Safari, or a mouse's back button closes it and stays at the table. Closing it any other way (×, the backdrop, Escape) takes the entry off again, so the next back still leaves the game. A page that opens on chat's entry (a reload with chat open, a tab the phone put away, back from another page) opens with chat closed, as before, so a Sun or Moon not yet seen never plays under the sheet; the entry comes off once the page has loaded. The browser's own scroll restoring is off while chat is open, so it can't undo the table re-centring itself after the phone turns; each entry keeps that setting through reloads, so it goes back to 'auto' once chat's entry is off and whenever the page opens on its own entry. Leaving a game you can no longer open (left, removed, deleted, signed out) now replaces the page's history entry, so back doesn't bounce off it, twice over with chat open. Checked by four reviewers (iOS Safari, Android, Firefox, the game page's state) with a skeptic each: three small problems, all fixed. Game page JS 53.1 of 55 KB (+0.4).

- **M–L: text chat.**
  - **It belongs to one game.** It carries on through Keep playing, and a rematch starts empty.
  - It's open in the waiting room, during play and after the game ends.
  - **Plain text:** one line, emoji allowed, up to 280 characters, counted and cleaned the way display names are. Links aren't clickable and nothing is drawn as HTML, because the site has no Content-Security-Policy to fall back on.
  - **Kept 24 hours.** Older messages are deleted whenever a new one is written, and left out when history is read. There's no background job.
  - **Its own JSON endpoints:** `GET` for history and `POST` to send. History is fetched on page load, on every reconnect and when the tab comes back, because the live stream doesn't replay anything a tab missed. New messages go out through the seated-only broadcast.
  - **A mild spam limit:** about 5 messages in 10 seconds, not the 15s taunt cooldown.
  - **Only seated players** can read or send.
    - A removed player loses access straight away, and their earlier messages stay, under their name.
    - Anyone who comes back sees the last 24 hours: after a reload, after "I'm back", or after leaving a waiting room and joining again.
    - A player removed from a waiting room can still join again with the link, as today, and then sees the last 24 hours like anyone else who comes back.
  - **Nobody deletes messages by hand:** not the sender, the host or an admin. Messages go only when they're 24 hours old or the game is deleted.
  - Its table references `games(id) ON DELETE CASCADE`, so deleting a game deletes its chat.
- **S: a chat button with an unread count** in the bar above the table, on every screen size.
  - On phones it opens a bottom sheet. On desktop the same sheet opens as a panel beside the table.
  - **Sideways, both need their own place.** The bar lies over the table's top corners, taps pass through it, and the Reconnecting and New version pills already sit in its right-hand corner. A bottom sheet would cover the hand, which runs along the bottom edge (see [Phase 4 code pointers](#phase-4-code-pointers)).
  - The sheet is drawn from Game.svelte, outside the arena, so chat lasts through the waiting room, the table and the end screen.
  - New messages also show as a short preview bubble on the sender's avatar.
  - The unread count is kept per device. Chat never sends notifications.
- **XS: mute, per device,** in the chat sheet, so it can be reached in the waiting room, at the table and on the end screen. It's also in the panel below the hand, beside the deck and alerts switches (on a sideways phone that panel is a scroll down from the table). It hides only the chat previews on avatars. The unread count stays, and the sheet still shows everything.
- **XS: the end of a hand doesn't interrupt typing.**
  - Today the hand-end sequence swallows every tap, plus the Escape, Enter and Space keys, so a space or Enter typed in chat would be lost.
  - The hand result takes focus when it opens, and closes on any Escape pressed anywhere.
  - While the chat sheet is open, the result waits until it's closed.
- **XS: the privacy page** gets a line about chat, kept 24 hours. The terms already cover chat, so the terms version stays the same and nobody is asked to accept again. The terms' line about removing offensive content is a right the site keeps; Phase 4 builds no tool for it.

### Birthday mode (2026-11-28, urgent)

Live as `release-2026-11-28.3` (main f191769, Fly release v21), shipped as an urgent fix off `main` at the owner's request, with no migration. The account named in the `BIRTHDAY_USERNAME` Fly setting wears a party hat on its avatar at the table until `BIRTHDAY_UNTIL` (ms since 1970), and a table with a birthday opens with one burst of confetti and a “Happy birthday” banner (src/lib/server/birthday.ts, `birthday` on PlayerView, the hat in Table.svelte, the lazy Birthday.svelte). The settings live on the server, never in this public repo, so nobody's birthday is written down. It switches itself off at the end time; for another birthday, set the two settings again (`fly secrets set ... --stage` and a deploy, or without `--stage` to restart at once). Checked on a production build locally at desktop and phone size; not on a real phone.

### Phase 5: Personality

Started 2026-11-28 after a read of the code it touches. The owner hasn't designed the graphics yet, so everything that needs new drawings moved to the [art pass](#art-pass-when-the-owners-designs-are-ready), and Phase 5 builds the rest in three releases (see [Decisions](#decisions), 24–28).

**Release 5a: the cats and the throws (no migration)**

**Status (2026-11-28): live** as `release-2026-11-28.4` (main 83ec3e9, Fly release v22), together with 5b, at the owner's go-ahead and after the real site had been quiet for 20 minutes. No migration, so no snapshot. Built by three builders in parallel, checked in the browser (an upload as admin; 288 throws between every pair of seats at all eight phone sizes and desktop with 5 players, and the tightest sizes with 4, none off screen or over a rank corner), and reviewed by four reviewers with a skeptic each: four small problems, all fixed. Game page JS unchanged at 53.1 of 55 KB; TauntLayer 6.4 KB. Not checked on a real phone or in Firefox. After the release the owner uploads the cats' photos on /admin, on each site.

- **S: cat photos.** An admin uploads them on /admin (with a JSON endpoint) into the existing photo storage, so they stay out of the public repo, and the "cats never have photos" checks (see [Code pointers](#code-pointers)) are lifted. A cat without a photo keeps its 🐱. The owner uploads the photos on the dev site and on the real site, since each has its own database.
- **S: cat personalities, the plumbing.** One server-only table keyed by username (`bot-1` to `bot-7`), not display name, with today's behaviour as every cat's default. Once the owner has described each cat, only that table changes: its own taunts and its own chattiness, building on Phase 4's light chatter. Never how a cat plays its cards, which would shift season stats. Ground rule 7 still holds: face-up moments only.
- **S: the poker-style throw.** Thrown taunts get a fuller flight with today's emoji: a lob with a spin, a squash on the target's avatar, a moment stuck there, then a slide and a fade. How taunts work (the list, the cooldown, waiting out big moments) stays as Phase 4 built it. A cat's answer to a hit waits for the impact.
- **Then: each cat's character.** **Status (2026-11-28): live** as `release-2026-11-28.6` (main 7f280c1, Fly release v24; no migration). From the owner's descriptions, each cat has its own chattiness and taunts, plus friends and rivals: when nobody else has spoken about a moment, a cat with a feeling about whoever it's about may cheer or jeer, and its throw goes at them. A simulation of whole hands puts every cat at about one reaction a hand or less before cooldowns; a table of cats speaks about half again as often as the Phase 4a cats did (about 1.5 a hand with three cats, against 0.9).

**Release 5b: restaurant mode, without the art (no migration)**

**Status (2026-11-28): live** as `release-2026-11-28.4` (main 83ec3e9, Fly release v22), with 5a. No migration. Checked in the browser: the diner table and the check at desktop and phone sizes, the tent card at 360px with a 32-character name, and /dev/phones at all eight sizes with “Check, please” showing. Reviewed by four reviewers with a skeptic each: two small problems fixed (the check could replace the plain table a moment after a page load opened it; the checklist promised a side order on every check). Game page JS 53.5 of 55 KB, CSS 13.0 of 14 KB; the check (3.4 KB) and the tent card (1.1 KB) load only at a restaurant table. After the release the season game's host switches Restaurant mode on in Room settings.

The no-art parts of [Restaurant mode](#restaurant-mode):

- A per-game host switch, off for new games and **switched on for the current season game** by its host, that sets the table's colours for everyone there. It reaches running games through `normalizeSettings`.
- Diner colours for the table.
- The check: the hand result as a diner receipt.
- "Check, please" for the host's final hand.
- "Order up!" now and then at the end of a hand, the same for everyone (picked from the game id and hand number).
- A table tent card with the table name and join code, in the waiting room.

The tabletop, glass rings, props, napkin scoreboard and cat waiter wait for the art pass, and so does the personal restaurant preset.

**Release 5c: the theme builder (migration v10; take a volume snapshot first)**

**Status (2026-11-28): live** as `release-2026-11-28.5` (main 6a5b735, Fly release v23), at the owner's go-ahead, after the real site had been quiet for over an hour. The volume snapshot taken just before is `vs_G0RpGvV7YmJUalDoL2PzwZ`. Migration v10 ran on the real database with nothing lost (4 games, 39 hands, 12 users, integrity ok). Patched the same night at the owner's request (live in `release-2026-11-28.6`, Fly v24, along with the cats and “Last trick” centred in its button): nothing stops a theme being saved any more (what might be hard to read is only a warning, since only whoever picks a theme sees it; only real #rrggbb colours still get in), each changed colour has its own Reset beside “Reset to default”, and the card back's bottom-left corner, which was the fixed gold accent, follows the spades colour when a theme sets one. What was built, with Claude's calls the owner may revisit:

- **Nine colours** (src/lib/themes.ts): the table, the seat plates, the card backs, the card numbers and symbols, each suit (the 4-colour deck's diamonds and clubs too) and the page background. Accents (gold, mint, the red buttons) stay fixed: about 20 files hard-code them. Writing on the table turns dark or light by itself. The page stays dark. The counter, and the action bar and chips on a sideways phone, keep their dark box.
- **Checks:** saving is refused when card numbers fall under 3:1 on any suit, names or this hand's points on the plates are hard to read, no writing reads well on the table, or the page is lighter than the site's text allows. Suits that look alike only get a warning. Color Block passes its own checks.
- **Storage and drawing:** `users.theme` (v10), strict #rrggbb on the way in and checked again on the way out, since the site has no Content-Security-Policy. Layout.astro writes only the changed colours into a style attribute on `<html>` (at most about 420 characters); with no theme the page is byte for byte as before. The led-suit dot now sits on the card ink, white for Color Block.
- **The builder** at /account/theme (linked from Account → Your colours): a live preview of a table, plates, every suit and a card back, which recolours the whole page as you pick; it works without JavaScript too. `GET`, `PUT` and `DELETE /api/account/theme` do the same in JSON. Restaurant tables keep their diner felt (diner.test.ts checks the scope covers every felt colour a theme can set).
- **Checked:** the builder at all eight phone sizes and desktop (no sideways scroll, 56×44 colour swatches, a 32-character name cut with “…”), saving, refusing, undoing and resetting in the browser and without JavaScript, an injection attempt refused, /dev/phones at all eight sizes with a dark custom theme at 4 and 5 players, and a diner table in a theme. Reviewed by four reviewers with a skeptic each: six problems fixed (white pages passed the page check, the plate colour reached the counter and sideways action bar, light suits on the white led-suit dot, the builder wearing a refused page colour, focus lost after Undo, Saved not announced). Not checked on a real phone, or in Firefox, where colour inputs are styled differently.
- **Budgets:** no change to the game page (53.9 of 55 KB of JS); the island (4.6 KB) loads only on the builder page and pulls nothing into the Svelte code every page shares.

- **M–L: themes.** A personal choice that changes only what you see, saved to your account so it follows you between devices.
  - A theme builder with colour pickers for the table, the cards, each suit and the other parts of the page. No presets beyond Color Block for now (decision 28).
  - The builder checks contrast, so the suits stay readable. Colours are strict hex only, because a theme becomes CSS on the page and the site has no Content-Security-Policy.
  - The server draws the page in your theme, as it does for the 4-colour deck, so pages never flash the default look first.
  - The default look stays Color Block.
  - A head start: the October theme lab had six looks and a picker. Commit `c1f3a90` removed it.
    - Its deleted files (src/lib/themes.ts, src/pages/themes.astro, src/styles/themes.css) can be restored from `c1f3a90~1`.
    - Reverting the whole commit now conflicts with later work in PlayingCard.svelte, Table.svelte, Layout.astro and global.css, so treat the lab as reference, not a revert.
    - The theme-lab branch it mentions no longer exists.
  - Saving it to the account needs a migration. The builder is its own page, so it adds nothing to the game page.
  - The privacy page gains a line about saved themes.

### Art prep and fixes (2026-12-01)

While the owner designs the art from [ART.md](ART.md), everything the art pass could build without drawings, plus the open bugs. **Status (2026-12-01): live** as `release-2026-12-01.1` (main facfe6a, Fly release v25), at the owner's go-ahead, after the real site had been quiet for over two hours. No migration, no new `GameView` fields; a volume snapshot was taken anyway, `vs_D2aj6vp741GhVQ3Y2aLoOb`. The owner OK'd the link-preview wording, and asked for thrown emoji to be centred, which went out in the same release. Built in four parallel branches, merged, then reviewed by four reviewers with a skeptic each (six small findings, all fixed).

- **Art prep:** ART.md, the `/dev/art` bench, art budgets, `/dev/phones` seeing overlays (plus a taunt check), and a slot for drawn taunts. See [Art pass](#art-pass-when-the-owners-designs-are-ready).
- **Bugs fixed:** /stats re-reading every hand, the two endless loops, shadow and filter transitions, the 13px admin box, upright pages' lost top and bottom room, and no marker for kept-playing games (see [Bugs found](#bugs-found)).
- **Link previews:** og and twitter tags on every page (wording OK'd by the owner): "Online Hearts with house rules, for family games that run all year.", with each page's title. `og:url` is path-only, and a reset link's points at /login.
- **Budgets:** game page JS 54.0 of 55 KB, its CSS 13.2 of 14 KB; TauntLayer 6.8 KB.
- **Checked:** 673 tests, the type check, the build and the budgets. In headless Edge on a production build: `/dev/phones` at all eight sizes with 4 and 5 players and 32-character names, plain, with a throw stuck on every avatar and with a bubble by every cat (all fine); today's emoji taunts pixel-identical before and after; thrown emoji centred on their box once stuck (0–0.1px off, from about 4px), the turn ring starting again when a trick's winner leads, and holding still in gold under reduced motion; `/dev/art` with no sideways scroll at 360px. **Not checked:** a real phone, Firefox (the plaque's new glow layer is worth a look there) and Safari.

### Art pass (when the owner's designs are ready)

Moved out of Phase 5 on 2026-11-28: the owner wants to design the graphics before they're built (decision 24). It starts once the owner has a style in mind, with a dev-only sheet of the first drawings to approve on the dev site (ground rule 10). **[ART.md](ART.md)** (2026-12-01) lists every drawing the code has room for, with sizes, states and a drawing spec; the owner draws from it on the side while other work goes on.

- **M: a cartoony SVG set** for moments (hearts broken, the Q♠ eaten, the J♦ glint the roadmap promised but never built, the Sun and Moon shots), empty states and a link-preview image.
- **M: taunts, drawn.** The emotes and throwables swap their emoji for art from that set, landing states included (a tomato's splat, a pie's cream). The flight itself ships in 5a.
- **M–L: restaurant decor:** the diner tabletop, glass rings, props, the napkin scoreboard and the cat waiter (see [Restaurant mode](#restaurant-mode)), plus the personal restaurant preset.
- **Maybe:** cat-only taunts, drawn.

**Prep done 2026-12-01, without any drawings** (live in `release-2026-12-01.1`, see [Art prep and fixes](#art-prep-and-fixes-2026-12-01)):

- **[ART.md](ART.md)**: the owner's list of every drawing, with sizes, states and a drawing spec.
- **`/dev/art`, the art bench:** every drawing in ART.md at the sizes the site draws it, with today's stand-in. The owner chooses an SVG or PNG and sees it in place, on the test backgrounds and on any felt.
- **Art budgets** in check-budgets.mjs: each SVG 15 KB gzipped, each image 15 KB as stored (the link preview, `og…` or `link-preview…`, 150 KB), all restaurant art (`diner…` or `diner/`) 30 KB together.
- **`/dev/phones` sees overlays:** anything drawn over the table with `pointer-events: none` is marked `data-overlay`, and the corner check finds it over a rank corner, in paint order. **Check this size with taunts** has the cats throw at every seat and emote, then checks again while they show.
- **A slot for drawn taunts:** each taunt draws in a fixed square (TauntArt.svelte), looking up a drawing in taunt-art.ts and falling back to its emoji. A drawing is a small Svelte component with inline SVG; a throw's `data-state="air"` and `data-state="landed"` groups swap at impact.
- **Link-preview text:** og and twitter tags on every page; only the image is left.

Still to build when the first drawings arrive: shipping still art as one sprite file, a still Sun and Moon for the shot under reduced motion, and placing the restaurant pieces.

What the read of the code found (2026-11-28), for when it starts:

- **Two ways to ship art.** Still drawings (moments, empty states) suit one `<symbol>` sprite drawn with `<use>`, imported with `?url&no-inline` so it becomes an immutable hashed file (Vite turns a file under 4 KB into a data: URL, which `<use>` can't load). Art that animates in parts (taunts, the Sun and Moon) has to be inline paths inside its own lazy chunk (TauntLayer, HandEndCelebration), as WatchGlow does: page CSS can't reach inside a `<use>`, and a `<use>` whose file is gone after a deploy draws blank with no error. Every moment must still read from its text alone.
- **Budgets.** check-budgets.mjs measures only JS and CSS, so an art file needs a new budget line (the owner's OK). *Added 2026-12-01 (see above).* Taunt art must never go in src/lib/taunts.ts, which is on the game page. On 2026-11-28 the game page had 1.9 KB of JS and 1.1 KB of CSS to spare.
- **/dev/phones can't see overlays.** Its overlap check uses `elementFromPoint`, which skips anything with `pointer-events: none`, so art, decor and stuck throws can cover a rank corner and still pass. Give it a rectangle check for marked overlay elements first. *Done 2026-12-01 (see above).*
- **The link preview** has to be a PNG (unfurlers ignore SVG), about 1200×630, with an absolute URL, no game names, and an `og:url` without the query (`/login?next=/join/CODE` carries the join code). Layout.astro has its og tags since 2026-12-01 (text only, `og:url` path-only through `previewUrl`); the image is what's left. Nothing in the repo turns SVG into PNG; a headless-browser screenshot of a dev-only page needs no new dependency.
- **Originals only:** art drawn in the repo. Outside emoji or icon sets bring licences and attribution, and count as an outside asset (ground rule 10). Never trace the real cats' photos.
- No CSS masks on transformed elements (the Firefox hairline), no SMIL, and no gradients, filters or clip paths inside a sprite.

### Phase 6: Accounts and open tables

This is everything a stranger needs before they can sit down.

**Started 2026-12-28,** because a few friends from outside the family want to play. It goes out in four releases: a safety net, admin controls, email for the people who already play, then open sign-up by email. Public tables stay for later. See Decisions 29–32.

- **Safety net (no migration): live 2026-12-28** as `release-2026-12-28.1` (main 980e658). Backups that can be put back, a **Right now** card on `/admin`, limits on what one account can pile up, and small security gaps closed. Astro and its adapters were updated first, alone. README → Backups and Security notes describe it.
  - **Checked:** 708 tests, the type check, the build and the budgets (game page JS 53.0 of 55 KB). End to end on a local production build. On the dev app, CI's snapshot, then a restore both ways: from a copy on its disk, and from a zipped file like the one `/admin` downloads. Two rounds of review, and everything they confirmed was fixed. **Not checked:** the signed-in pages on the dev and real sites, a real phone, and restoring from a Fly snapshot.
- **Admin controls (migration v11): live 2026-12-29** as `release-2026-12-29.1` (main 6dee21e, volume snapshot vs_6X1QOvl7zeBS43o005pbv22). The admin role in the database, a page per account (reset link, rename, sign out, switch off and on, delete), changing a game's host, a switch to pause new accounts, and a record of what admins did. README → Site admins describes it.
  - **Checked:** 846 tests, the type check, the build and the budgets (game page JS 53.0 of 55 KB). `npm run check:security`, new and now in CI, attacks the built site 623 ways. Two rounds of attackers on throwaway copies: nobody got in, and everything they confirmed was fixed. About 275 deliberate breakages of the code, one at a time: the tests notice all but 12, which are harmless or covered twice. Upgrading a database from the live release, rolling back and going forward again left the game as it was. **Not checked:** the signed-in pages on the dev and real sites, a real phone, and Safari.

- **Email for the people already playing (migration v12): live 2026-12-29** as `release-2026-12-29.2` (main 5c0cbc8, volume snapshot vs_m3N76oQ4bmwH9G1R9Mv4PJp). Nobody's account is deleted or replaced: everyone keeps theirs, and is asked on the games page to add an email. "Not now" is fine, and a username and password go on working. A 6-digit code by email gets anyone with an address back in. `/admin` marks who hasn't added one, for the owner to chase later. README → Email describes it.
  - **Checked:** 931 tests, the type check, the build and the budgets (game page JS 53.0 of 55 KB), and 781 attacks on the built site. Five attackers and two checkers on throwaway copies: nobody got into an account that wasn't theirs, and what they confirmed was fixed. Upgrading a database from the live release, rolling back and going forward again left every account and game as it was, with nobody signed out. The owner added an address and signed in with a code on their phone on the dev site, by real email. **Not checked:** the signed-in pages on the real site, and how each mail service treats the emails.
- **Softer words: live 2026-12-29** as `release-2026-12-29.3` (main 8a10075, volume snapshot vs_gAj89O3LbV0Co1Bvvz4mjDy). The neighborhood card table, for family and friends. Words only.
- **Open sign-up by email (no migration): live 2026-12-29** as `release-2026-12-29.4` (main 5f8579c, volume snapshot vs_0j4Q8vgDml2cQbOlbQ7kpb). A new person types their address, its code and a name, and an invite link still ends at the table. No username, and a password is optional. An address that already has an account is never given a second one: the page says whose it is and asks before signing in. The username form is left only for a site without email and a new database's first account. README → Email describes it.
  - **Checked:** 952 tests, the type check, the build and the budgets (game page JS 53.0 of 55 KB), and 853 attacks on the built site. Four attackers on throwaway copies, each followed by a sceptic: nobody got into an account without its mailbox or its browser. What mattered was fixed, mainly that signing out on a shared tablet left a half-done sign-up for the next person. 19 deliberate breakages, all noticed by the tests. The live release's code ran on a database with people who joined by email, and going forward again changed nobody. Every step looked at on a 360×780 screen. **Not checked:** a real phone, Safari, and a whole sign-up by real email on the dev or real site.
  - **Known and left:** somebody with two internet connections who knows the address of a person without a password can use up that person's codes for a day. It only matters if they're signed out, and a reset link from `/admin` still gets them in.
- **A password at sign-up, for anybody who'd like one (no migration): live 2026-12-30** as `release-2026-12-30.1` (main 0ec8fcc, volume snapshot vs_QxO7VYyZQD1t7AeJ4Q3gpMX). An optional box on the step with their name, so nobody has to wait for a code when they sign in. Without one, codes work as before.
  - **Checked:** 960 tests, the type check, the build and the budgets, and 868 attacks on the built site. Two attackers and a reviewer on throwaway copies: nobody got into, took over or locked out an account. Fixed: a form sent back for another reason dropped the password without a word. **Not checked:** a real phone, and Safari.
  - Plan the store app's token sign-in at the same time, with an endpoint for changing a password (only the Account page can today).
- **S–M, maybe: Google sign-in,** after email works. It's mostly useful for public players. If the store app offers Google sign-in, Apple's rules generally require an Apple-approved privacy-friendly option as well (Sign in with Apple qualifies). So decide on Google when the app is closer.
- **M: chat moderation before public tables.** Phase 4 has no deleting, which is fine for the family. Strangers sharing a table need at least report, block and a host mute.
- **L:** public lobbies (a migration):
  - A host makes a lobby public, and it appears in an open-tables list.
  - People request a seat. The host accepts or rejects (a rejected person can't ask again) and can kick at any time (built in Phase 3).
  - Includes rate limits and a move timer on by default.
  - Needs the Phase 1 terms, email sign-in and chat moderation.
- **S:** landing page: a simple join / log in / sign up page with lighter copy. It goes with public lobbies, because today's "only the family can sit down" line becomes false. It can come earlier with copy that's true either way.

### Phase 7: Push and the store app

- **L:** push notifications through Apple's and Google's push services (approved, for later).
- **XL:** a store app (see [Mobile app path](#mobile-app-path)).

### Phase 8: More games

Started 2026-12-30, ahead of Phase 7, when the owner asked for Dominoes and Euchre. **Live 2026-12-30** as `release-2026-12-30.2` (main 3242324, Fly v34, migration v13, volume snapshot vs_qBAV4G8MbyKf7pNxo5leGOV). Both are on the More games tab, open to everyone. The owner settled the house rules the same day (below). **After the first real games, the same evening:** `release-2026-12-30.3` (main ddd19ed, no migration) put Dominoes' doubles right. The first double's ends count until they're played on, its four sides are open in any order and stay clear on the table, and a later double is played on only from its two pip ends. Hands under way carried on under the new rules.

**How it's built.** Hearts keeps its own engine, table and storage, untouched. Every other game is an `Engine` (`src/lib/engine/table.ts`): deal, check and apply a move, what one seat may see, what the cats would do, and a summary of each finished hand. `games.ts` handles seats, turns, timers, cats, undo, rematches and live updates the same way for all of them. In the browser, `src/components/more/` holds one shared table (the felt, seats, chat, taunts, the clock, the end of a hand) and each game fills in the middle. Migration v13 added `games.kind`, `rules` and `play`, and the `rounds` table for finished hands. Old rows are Hearts by default.

**Another game later** starts with `open: 'dev'` in `src/lib/kinds.ts`, so the family can try it on the dev site first. `'live'` opens it on the real one. Going back to `'dev'` stops new games there, while the ones already started carry on.

**House rules, from the owner.** Dominoes: only the first double can be played on from all four sides, in any order: its long sides needn't be covered before its pip ends. A later double goes down sideways, and only its two pip ends can be played on, never its far side. Every double's pip ends count, one half each, until somebody plays on them (all settled 2026-12-30, after the first real games). Points are counted pip for pip, and a multiple of 15 pays double. There's no drawing: if nothing fits, you pass. Whoever goes out scores all the pips left in everyone else's hands, and if nobody can go, whoever has the fewest does. The game ends the moment somebody reaches the score it's played to, even in the middle of a hand. Euchre: if everyone passes twice, the dealer has to name trump.

**Defaults nobody has objected to,** so still easy to change: Dominoes with 7 tiles each (5 with five players; the owner's change, 2026-12-31), everyone for themselves at four, a tie for the fewest pips scoring nothing, and playing to 250. Euchre to 10, with no farmer's hand and no defending alone.

**Still to do:** a try on real phones, and in Safari and Firefox.

**Later, not in this version:**

- Stats pages for the other games. Every hand is stored, so they can be worked out from the first one played. For now the scoreboard shows a few numbers for each player.
- Trick review and hand replay for the other games.
- Queued cards (pre-moves) at a Euchre table.
- Restaurant mode's receipt for the other games. The diner colours already work.
- Domino sets beyond double-six, and calling your own points (muggins).
- Drawn dominoes and a Euchre look for the [art pass](#art-pass-when-the-owners-designs-are-ready).
- Moving Hearts onto the shared table, so a change to seats, chat or taunts is made once. Only when there's a reason to touch both.

## Table moments

Every moment plays on a live change only, never on a page load or reconnect. Each uses CSS keyframes, with a still version for reduced motion.

| Moment | What happens |
|---|---|
| Hearts not broken / broken | The heart in the status cluster is an outline, then turns solid red, or becomes the Q♠ if that broke them. A short warm wash crosses the felt, with "Hearts are broken: Mom's 7♥". |
| Q♠ played | A quick dark ripple from the card. When the trick closes: "Dad eats the Queen · +13". |
| J♦ taken | A gold glint on the card, then "Mom grabs the Jack · −10". |
| Sun watch | Sun rays behind the avatar of the seat that has won every trick so far, from the first trick. Three steps: faint from trick 1, clear from 3 in a row, blazing from two thirds of the hand (8 of 12, 6 of 9). From the clear step the status cluster names them. When someone else takes a trick the sun sinks and goes out. No message. This is exact: trick winners are public, and the shooter is always the crib winner. |
| Moon watch | A pale halo behind the avatar of the seat that has taken every point card played so far, once that includes a heart. Three steps: faint from the first heart, clear from 5, full with the Q♠ and 7 hearts (or 10). It's a "watch", not a sure thing, because the crib may hold a heart someone else won. When it's blocked the halo greys and goes out. No message. |
| Sun or Moon shot | A full-table sunrise or moonrise sweep before the hand result, in the hand-end sequence. |

- **One message slot, in priority order:** shot, then auto-finished, Q♠ eaten, hearts broken, J♦, "takes it", and "your lead". Messages merge where they can ("Bob takes it · Q♠ +13") and each shows for at least 1.2s.
- **Room on a phone:** with 5 players at 375px, the only free spots are the felt's bottom corners. The status cluster goes bottom-left, "Last trick" goes bottom-right, and taunts aim at avatars. Sideways, your hand and plaque take the bottom edge, so the cluster sits above your plaque and "Last trick" above the button.
- **Layers, bottom to top:** restaurant decor, then moment washes, then trick cards, then plaques, then the message slot, then bubbles and thrown items, then dialogs. Nothing ever covers a card's rank corner.
- **Gameplay effect:** a visible Moon watch makes it easier for the table to stop a shooter. The watches are on by default, and the host can turn them off (see [Decisions](#decisions), 2).

## Autocomplete rule

Check at the end of each trick. End the hand early only when both hold:

1. **No scoring card can still be in a hand, as everyone can see.** Every heart, the Q♠ and the J♦ (if that rule is on) has either been played face-up, or belongs to a suit every player has shown they're out of, so it can only be in the crib.
2. **The Sun can't happen.** Either the Sun rule is off, or two different players have won tricks.

The Moon needs no separate check: once no scoring card can be in a hand, it's settled. Never test the real hands or the crib, because that would tell the table where the crib's points are.

- **How the hand ends:** scoring needs every card played, so the server plays out the rest instantly and marks where it took over. Trick counts and the trick review leave those tricks out.
- **How often:** in 20,000 simulated hands each at 4 and 5 players, this fires in 0.1–5% of hands, depending on how freely hearts get led, and saves about one trick when it does. Auto-playing the final trick saves a trick in every hand, so most of the time saved comes from that.

## Restaurant mode

This is an easter egg for a family that played most of a season waiting for food. It's ranked by fun for the effort:

1. **A diner tabletop** instead of the paper felt: a red-checked tablecloth or laminate with a chrome edge.
2. **Glass rings that build up.** One faint ring per hand played, placed from the game id and hand number so everyone sees the same table. A long season looks well loved.
3. **The check.** The hand result becomes a diner receipt: "Q♠ ...... 13", "J♦ ...... −10", "Hearts ×5 ...... 5", "Crib (side order)", total, "Thanks, come again". The host's "final hand" button reads "Check, please".
4. **Props:** salt and pepper shakers, a napkin dispenser, a sugar caddy, a sweating glass with a straw. On desktop they sit in the corners. On phones they sit faintly under everything, because the free corners are taken.
5. **The scoreboard on a napkin,** with a pen tally.
6. **Order's up.** Now and then, at the end of a hand, a bell and "Order up! Hand 212 is served."
7. **A table tent card** with the table name and join code.
8. **A cat waiter** with a notepad when the game is waiting on you: "Ready to order?"

All of it is opt-in decoration drawn under the game layers. The art stays under 30 KB, loads only when the mode is on, and nothing animates continuously.

It's switched on two ways:

- **The host switch** overrides everyone's theme at that table, so everyone there sees the same diner. It's on for the season game. Release 5b builds it with the parts that need no art (3, 6, 7 and the diner colours); the rest comes with the [art pass](#art-pass-when-the-owners-designs-are-ready).
- **The personal preset** in the theme picker brings the same decor everywhere you play (the tabletop, rings, the check, the props), seen only by you. It comes with the art pass.

## Mobile app path

You want an app that shares accounts, data and games with the site. The server already does every game action through JSON endpoints and a live stream, so an app would talk to the same server. The staged path:

1. **Home-screen web app** (Phase 1): manifest, icons, alerts. No store, no fees.
2. **Push notifications** (Phase 7): "your turn" alerts while the app is closed. Needs Apple's and Google's push services. On iPhone it only works once the site is added to the home screen.
3. **Store app** (Phase 7, XL): a native shell (for example Capacitor) around the same site, with native push, haptics and share.
   - Apple rejects apps that are "just a website" (App Store guideline 4.2), so the native extras matter.
   - Apple's developer program is $99 a year; Google Play is $25 once.
   - A shell that loads the live site keeps sign-in and the same-origin checks working as they do today. A fully bundled app would need token sign-in instead.
   - If the app offers Google sign-in, Apple generally requires a privacy-friendly option too, such as Sign in with Apple (see Phase 6).

**Things to keep doing now so the app doesn't force a rewrite:**

- Keep the rules in the shared engine.
- Give every new feature a JSON endpoint, not just a server-rendered form.
- Only ever add view fields, since old app builds linger like old tabs.
- Plan a token sign-in path along with email sign-in (Phase 6).

## Terms and privacy

- **Terms:** boilerplate to keep you out of trouble, with no operator name, address or governing law. It covers:
  - the site is provided as-is, with no warranty and a limit on liability;
  - players are responsible for what they post (names, game names, photos, chat), the site doesn't screen it and isn't responsible for it, and offensive content or accounts can be removed;
  - acceptable use, permission to show what people upload, no real-money gambling, a minimum age of 13, and terms that can change.
- **Privacy:** list only what's actually stored: username, display name, password hash, sessions, games and hands, and photos. (Google Fonts left the list when Phase 1 self-hosted the fonts.) Promise no account deletion until it exists.
- **Acceptance:** a required checkbox with the acceptance and terms version recorded is much stronger than a line of text. It's worth it if ads or email ever come.
- This isn't legal advice. If ads, payments or a real user base arrive, talk to a lawyer. A business entity (an LLC), not a terms page, is what actually separates you personally from the site.
- **What each phase adds to the privacy page:** Phase 4 adds chat (kept 24 hours), Phase 5 adds saved themes, and Phase 6 adds email addresses.
- **Before a real public launch:** email sign-in and chat moderation (both Phase 6), and a cookie-consent banner if ads come (see [Thinking ahead](#thinking-ahead)).

## Thinking ahead

The long-term goal is a site that public players use, that pays for itself (through ads or something like them), and that hosts more than one card game. None of that is a task yet, but early decisions should leave room for it:

- **Ads never go on the live table.** If they come, they go on pages like /games, stats or the end screen, and load after the page, so play stays fast and the game page budgets hold. Ads also bring an ad network (an outside service), a cookie-consent banner and a privacy rewrite.
- **If the site ever needs to pay for itself, a "support the site" link is worth trying before ads.** It runs on one small Fly machine, so tips might cover it with far less work.
- **Public players need email sign-in and chat moderation first** (Phase 6).
- **Keep features that aren't about the cards game-agnostic** (see [Phase 8](#phase-8-more-games)).
- **Keep giving every feature a JSON endpoint, and only ever add view fields,** so the store app (Phase 7) can use the same server.
- **Store only what a feature needs,** and list it on the privacy page.
- **One machine is fine for a long time.** One Node process and one SQLite file can serve far more players than the family. The in-process live hub ties the site to one machine, and each deploy restarts games in play. Revisit that only if public play grows.
- **The legal side:** if ads, payments or a real user base arrive, talk to a lawyer and consider an LLC (see [Terms and privacy](#terms-and-privacy)).

## Someday

Ideas worth keeping that aren't planned:

- **A "Join call" button.** The host pastes a FaceTime, Meet or Discord link, and players get a button. Dropped from Phase 4 on 2026-11-26. Calling built into the app stays on [Won't do](#wont-do).
- **Set up the Android emulator** (Android Studio, on the owner's PC) to test real Chrome for Android, starting with the sideways layout. The owner said yes, later (2026-11-27). See the [phone pass](#phone-pass-before-phase-4).

## Won't do

- **Two-corner card faces.**
- **Calling built into the app.** A "Join call" link is on the [Someday](#someday) list instead.
- **Autocomplete checks that look at hidden hands or the crib.**
- **"Claim the rest", and a mid-hand trick-history setting.** They're replaced by auto-finish and the post-hand review.
- **Illustrated court cards, or changing the default look.** Color Block stays the default. Themes (Phase 5) and restaurant mode are opt-in. (A theme picker used to be on this list. The owner asked for themes on 2026-11-26.)
- **A service worker that caches pages.** It would keep stale code on phones.

## Rollout

- **Try everything on the dev site first** (dev.shootthesun.com, deployed from the `dev` branch), then release `dev` to `main` between play sessions. CI takes a Fly volume snapshot of the real site before every deploy. Migrations so far, each with a snapshot: v7 (terms acceptance, done), v8 (removed players, done), v9 (chat, Phase 4b, done), v10 (themes, Phase 5c, done), v11 (admin controls, Phase 6, done), v12 (email, Phase 6, done), v13 (other games, Phase 8, done), then a later one for public lobbies.
- **The dev site is the https test bed** for service workers, home-screen installs and push on real phones.
- **Real-iPhone loop:** run `npm run dev -- --host`, then open the PC's network address on an iPhone on the same Wi-Fi. Sign-in works over plain http there. Service workers, home-screen installs and push need https, so test those on the dev site (dev.shootthesun.com).
- **The GitHub repo is public.** Cat photos go in the database, not the repo.

## Decisions

Made 2026-11-26.

1. **Season game:** final-trick auto-play and auto-finish switch on in the current game as soon as they ship.
2. **Moon/Sun watch:** on by default. The host can turn it off.
3. **Chat:** messages are kept 24 hours and survive reconnects.
4. **Kicking:** the host can remove a player at any time.
5. **Outside services:** push services and app-store developer accounts are OK, but not needed until much later.
6. **Terms:** boilerplate about liability and user content only, with no name, address or governing law. The 13+ minimum age and the sign-up checkbox stay.
7. **Restaurant mode:** a per-game host toggle for now, switched on for the current main game. Decision 17 replaces "it moves to per-player themes if those ever exist": it stays a host switch and also becomes a theme preset.
8. **Fonts:** self-hosted. The Google Fonts files (OFL) now live in `src/assets/fonts/`.

Made while planning Phase 4, 2026-11-26:

9. **Join call link:** out of Phase 4, onto the [Someday](#someday) list.
10. **Taunts:** emoji emotes and emoji throwables only, no preset phrases. Phase 4 builds how they work, and Phase 5 draws them.
11. **Cooldowns:** one cooldown per player for taunts, shared by emotes and throws: 15s at first, 5s for people since 2026-12-31. Chat gets only a mild spam limit.
12. **Cats:** light chatter in Phase 4. Each cat gets a personality later.
13. **Mute:** per device, and for chat only. It hides the chat previews on avatars and keeps the unread count.
14. **Chat belongs to the game:**
    - A removed player loses access.
    - Anyone who comes back sees the last 24 hours.
    - A rematch starts empty.
    - Nobody can delete a message by hand.
15. **Phone pass first:** before Phase 4, to fix landscape phones and set up a repeatable phone check.
16. **Email joins usernames** for signing in (Phase 6): existing accounts are kept and asked for an address, never deleted (2026-12-29). New ones start with an email. Google sign-in maybe, later.
17. **Themes are personal:** presets plus a theme builder (Phase 5). Restaurant mode is both a table-wide host switch and a preset.
18. **The long view:** more card games (Euchre first) come last. Public players and paying for the site guide decisions now, but aren't tasks yet (see [Thinking ahead](#thinking-ahead)).
19. **Phase 4 ships in two releases:** measuring CSS per page comes first, then 4a (taunts, no migration), then 4b (chat, migration v9, with a volume snapshot of the real site first).

Made when starting 4a, 2026-11-27:

20. **The starter taunt list:** the emotes 😂 😎 😱 😭 😈 😴 👏 ❤️ and the throws 🍅 🌹 🐟 🥧.
21. **The gesture:** tap any avatar. Your own opens the emotes, anyone else's the throws at them, in a tray mid-table.
22. **The cats chatter lightly:** about 1 in 4 of the moments a cat is part of, rarely a plain trick.
23. **4a releases after Claude's own checks** on the dev site, between play sessions, without waiting for the owner's phone check.

Made when starting Phase 5, 2026-11-28:

24. **No new graphics in Phase 5.** The cartoony art set, drawn taunts, the link-preview image and restaurant decor move to the [art pass](#art-pass-when-the-owners-designs-are-ready), once the owner has designed them.
25. **Restaurant mode's no-art parts ship now:** the host switch, diner colours, the receipt, "Check, please", "Order up!" and the table tent (5b).
26. **The poker-style throw ships now,** with today's emoji (5a).
27. **The owner describes each cat** before their personalities are filled in.
28. **Themes: the builder only,** with no presets beyond Color Block for now (5c).

Made when starting Phase 6, 2026-12-28:

29. **Anyone can make an account.** No invites and no approval: it's a family-friendly card game, and what matters is that nobody can sit at a table without its code. A shared `SIGNUP_CODE` still works as an off switch.
30. **Admin is a role on the account,** set in the database, instead of a list of usernames in a Fly secret (the admin controls release).
31. **Email goes through an outside service,** the free plan first, with sending in one place so it's easy to switch.
32. **13 and up stays,** as a line people agree to. The site never asks for an age or a birth date.

Made when starting Phase 8, 2026-12-30:

33. **Dominoes and Euchre get their own More games tab,** marked under construction until they're ready, and keep the look and feel of the Hearts table.
34. **Dominoes starts with the family's game:** the open ends score on multiples of three and five, and multiples of fifteen count double, with a double-six set. Other ways to play are host options.
35. **Euchre is the standard game,** with the dealer stuck with naming trump.
36. **Dominoes has no drawing, and ends the moment the score is reached.** The rest of the family's rules are in [Phase 8](#phase-8-more-games).

## Code pointers

Function and component names rather than line numbers, because those move.

- **Trick area:** the `.trick` inside `.center` in Table.svelte, with one `.played` card per seat (`at-top`, `at-left` and so on). Cards stack by seat, not play order (yours on top), so every rank corner shows, and `.trick` is isolated so their z-indexes stay inside it. The 5-player transforms are the `.five .played` rules, pulled in further in the 640px and 374px phone blocks. The sideways rules are the last media block (see [Phase 4 code pointers](#phase-4-code-pointers)). TrickCards.svelte draws a trick off the table, in the hand result and the trick review.
- **Last trick:** `lastTrick` in `tableViewFor` (view.ts) is the latest finished trick, or last hand's final trick at the start of a hand. `HandSummary.finalTrick` (from `summarizeHand`) drives the hand-end sequence in Game.svelte, and HandResult draws it.
- **Trick review:** `HandRecord.tricks` (scoring.ts) is written to `hands.record` by `recordHand` in games.ts, which adds the hand's `players`. `/api/games/:id/hands/:number` serves `reviewHand` (review.ts) with `handNames`, and TrickReview.svelte draws it.
- **Moments:** `heartsBroken` is set for any point card (`playCard` in hand.ts), so the Q♠ breaks hearts. The crib winner's points and tags include the crib (`tableViewFor` in view.ts), so moments come from face-up trick cards only: `publicFacts` in view.ts works out the table facts, and `detectMoments` in src/lib/moments.ts compares one view with the next. The watch glows come from `sunRun` and `moonRun` through `glowOf` in watch.ts. The Sun is "one seat won every trick" and the Moon is "penalty 26, crib included", both in `scoreHand` (scoring.ts).
- **Server-played seats:** one rule, `serverPlays` in games.ts (the cats, a cat sitting in while someone's still here, and the last trick). `clocked` is the move timer's side of it. `yourTurn` in the view and on /games comes from the same rule. Bot pauses at normal speed are 900ms and 1700ms (`BOT_DELAYS`). The next hand deals in the same update as the last card (`gamePlay` in game.ts).
- **Pre-moves:** `queueSuit` and `followPlays` in hand.ts are shared by the server and the browser. Queued cards live in the `premoves` map in games.ts and fire from `applyResult`, after every play. A person's only legal card (`onlyPlay`) goes through the bot timer instead, with `FORCED_EXTRA_MS` on top, unless the host has switched `autoPlay` off. The last trick can't be switched off: `autoPlayLast` is always true, and only still sent for tabs running older code. `saveGame` bumps the version and `updated_at`, which is why queued cards never go through it.
- **Mid-game host options:** `MID_GAME_SETTINGS` in rules.ts. Grow that list for new toggles. `normalizeSettings` fills in defaults with no migration.
- **Auto-finish:** `canAutoFinish` in autofinish.ts, called from `gamePlay` (through `autoFinishes`). Records carry `autoFrom`; `tableTricks` and `tableTricksWon` in scoring.ts leave the played-out tricks out. `summarizeHand` adds `left`, everyone's last cards, which Game.svelte's hand end shows with the lazy LastCards.svelte while it holds the old table.
- **Who played each hand:** done in Phase 3. `recordHand` in games.ts stores each hand's player ids as `record.players`, and `occupants()` in games.ts gives each hand's player per seat from them. Older records fall back to the `removed_players` table (v8), then to whoever sits there now. stats.ts and `handNames` both go through `occupants()`, so a seat that changes hands mid-game keeps its earlier hands with the person who played them.
- **Live updates:** `publish` in games.ts rebuilds a view per player. Since Phase 3 it also sends `removed` to anyone no longer seated and closes their stream. Every stream that opens or closes also runs `publish()`, to update the online dots. People asking to join a public table aren't seated, so they need their own channel.
- **Public lobbies:** `joinGame` in games.ts works in the lobby only, and refuses playtests. Removing a player is the `removePlayer` action in `performAction`. It works in the lobby and mid-game, but not once the game has finished (Keep playing first): in the lobby the seat empties and the others move up, and mid-game `removeMidGame` gives the seat to a cat for good. The games list is `listGamesForUser` in games.ts, laid out by `sortGames` in src/lib/games-list.ts. It parses every game's state blob for its row, so don't do the same for an open-tables list.
- **Cat photos:** since 5a, a site admin sets them on /admin (the Cats section, which reuses AvatarEditor with its `api`, `returnTo` and `isBot` props) or through `GET /api/admin/cats` and `POST`/`DELETE /api/admin/cats/:username/avatar`. Cats are found by username with `is_bot = 1` (`listCats` and `findCat` in auth.ts), so a person's photo can't be touched that way. Both photo routes share `readAvatarUpload` (avatars.ts) and `readCapped` (http.ts). A cat without a photo shows 🐱, which also sits under every cat's photo in case it fails to load.
- **Cat personalities:** `CATS` in src/lib/server/cats.ts, keyed by username, with `withTraits` laying each cat's differences over `DEFAULT_CAT` (the Phase 4a cat, with no feelings). Each cat's `friends` and `rivals` (a weight toward every cat, one cat by username, or people, never one person) feed the last step of `reactionTo` in chatter.ts, which speaks only when the cat whose moment it is, or for a person's moment the onlookers, said nothing. What a feeling says is `FEELINGS` in cats.ts, how often `FEELING_OUT_OF` in chatter.ts; with no feelings at the table nothing is rolled. A cat's throw never calls `catHit`, so cats can't answer each other. Only chatter.ts reads cats.ts, through `personalityOf`; never import it from browser code. Tests pin a personality through `__heartsChatter.cats`, since cats are seated at random; chatter-sim.test.ts plays whole hands to check how chatty each cat is (`CHATTER_SIM=1` with `--reporter=verbose` prints the numbers).
- **Themes:** src/lib/themes.ts holds the colours, the checks and `themeStyle`; `users.theme` (v10) with `setUserTheme` in auth.ts; Layout.astro writes the style attribute; api/account/theme.ts; the builder page src/pages/account/theme.astro with ThemeBuilder.svelte and src/lib/server/theme-form.ts. A new token on the table that a theme should colour needs adding to all of: `THEME_KEYS`, `themeStyle`, `checkTheme` (against whatever is drawn on it) and, for felt tokens, the `.diner` scope.
- **Throws:** `FLIGHTS` in src/lib/taunt-client.ts times each throw (flight, stick, slide off) and `lob()` draws its path. chatter.ts times a cat's answer to a hit from `THROW_LANDS_MS`, so change the two together.
- **Restaurant mode:** since 5b, the `restaurant` setting (rules.ts, read from forms with the `lookForm` marker). Its look is the `diner` class on Table.svelte's `.arena`, which sets the felt tokens (`--felt-bg`, `--felt-shadow`, `--felt-ink`, `--felt-strong` and `--felt-arrow`) for that table only, so a later personal theme must not reach inside it. The check is `receiptLines` and `orderUp` in src/lib/restaurant.ts with the lazy HandReceipt.svelte inside HandResult; the tent card is the lazy TentCard.svelte in Lobby.svelte; the final-hand words are in src/lib/diner.ts. The art pass hangs decor inside `.felt`, before `.fx`, under every game layer. The default table is cream paper (`--felt-bg` in global.css).
- **Landing page:** signed-in users go straight to /games (the redirect at the top of src/pages/index.astro).
- **Display names:** every new piece of UI that shows a name (bubbles, chat, open tables, the inspector) must cope with a 32-character name at every phone size in [ground rule 8](#ground-rules). Cut short with "…" is fine; overflowing or overlapping never is.

### Phase 4 code pointers

From a read of the code on 2026-11-26, with the phone layout brought up to date for the sideways layout on 2026-11-27. Function names are given rather than line numbers, because those move.

- **Hub:** hub.ts has `subscribe`, `subscribers`, `sendTo` and `onlineUsers`, but nothing that sends to everyone. A subscriber holds only a user id. events.ts checks membership only when a stream opens.
- **Live-stream events:** `state`, `build`, `removed` and `deleted`.
  - They carry no `id:` lines, so nothing is replayed after a drop.
  - Game.svelte listens by event name, so tabs running old code ignore new names. Don't name one `message` (the default type), `open` or `error` (Game.svelte already listens for the stream's own open and error events).
- **Who may see a game:** only seated players, through `isMember`. There are no spectators. Once a game has started, `joinGame` refuses everyone, so a player removed mid-game can never come back to that game.
- **Where cats could react:**
  - **Hooks:** after `publish()` in `performAction` and in `runBots`, both in games.ts.
  - **Detecting moments:** the browser does it today (`detectMoments` in src/lib/moments.ts, from `publicFacts` in view.ts). The server would compare a face-up snapshot from before and after the change.
  - **Hand ends:** `gamePlay` drops `trickComplete` and deals the next hand in the same call. Queued cards can also end a hand inside `applyResult`, and `botTurn` returns only a boolean. So compare `state.lastHand?.number` before and after the change, never `state.hand`, and don't rely on the first play's `result.completedHand`.
  - **Randomness:** there's no `Math.random` in src; deals use `secureRng`.
- **Rate limits:** `rateLimit(keys)` in src/lib/server/rate-limit.ts: fixed windows (15 minutes unless a key passes `windowMs`), with counts kept on `globalThis` so a dev reload doesn't reset them. It returns `{ ok, retryAfterMs }` for a 429 and the button's countdown, e.g. `rateLimit([{ key: 'taunt:user:ID', limit: 1, windowMs: 15_000 }])`. `takeAttempt` is its yes/no form, used by sign-in, sign-up, password changes, resets and photo uploads.
- **New POSTs from the table:** `postJson(url, body)` in src/lib/post-json.ts: a 15-second timeout, never throws, and `status: 0` when nothing came back (show the "Network hiccup" toast then, as `act()` in Game.svelte does).
- **Text:** `normalizeDisplayName` and `graphemes` in src/lib/names.ts clean text and count characters the way people see them. `normalizeDisplayName` turns line breaks into spaces. Nothing uses `{@html}`; keep it that way.
- **New endpoints:** in this order:
  - a signed-in user (the middleware);
  - membership, with the same 404 for "no such game" and "not your game", as in state.ts, events.ts and hands/[number].ts;
  - a rate limit (429), as in the avatar upload;
  - validation (400);
  - then the action.

  action.ts itself answers non-members with a 403 from `performAction` and has no rate limit. Chat and taunts get their own routes, not new `GameAction` types, because every change through `performAction` is saved with `saveGame` and then sent to everyone with `publish()`. `saveGame` bumps the version and `updated_at`, which reorders /games.
- **Layers and focus:**
  - Inside the arena, since 4a: the seats are z 3, `.msg` z 4, the taunt layer (`.taunts` in TauntLayer.svelte, bubbles and throws) z 5, and `.insp` and the taunt tray z 6. 4b's chat previews on avatars belong in the taunt layer's level, or one between it and the tray.
  - `.arena` and `.hand-zone` are size containers. That doesn't make them stacking contexts, or containing blocks for fixed children (a `position: fixed` child is still placed against the screen). A chat sheet still belongs in Game.svelte, so it outlasts the table.
  - During the hand-end sequence, `skipEnding` in Game.svelte swallows every click and the Escape, Enter and Space keys. HandResult takes focus when it opens and closes on any Escape pressed anywhere in the window.
- **Per-device settings:** localStorage keys start with `hearts:` (`hearts:notify`, `hearts:seen-hand:<id>`, `hearts:seen-shot:<id>`, `hearts:app-nudge`, and `hearts:phone-check` on /dev/checklist). The 4-colour deck is the `hearts_deck` cookie, read on the server.
- **Rematch:** `insertRematch` makes a new game id, so chat stored per game starts empty there. Keep playing keeps the same id.
- **What 4a left for chat to reuse:**
  - `sendToSeated(gameId, event, data)` in games.ts sends a named live-stream event to seated players only. Game.svelte's `connect()` adds one listener per event name (`taunt` today).
  - `beside()` in src/lib/taunt-client.ts places a bubble beside an avatar, clear of rank corners, plaques and the message slot. TauntLayer.svelte measures what to avoid (`obstacles()`) and the visible part of the screen (`room()`). A chat preview on an avatar can use the same.
  - `routeTaunt`, `hold` and `dueHeld` in src/lib/taunt-route.ts drop a tab's own echo and hold taunts while the hand-end sequence or the result is showing. Chat previews likely want the same hold; the chat sheet itself doesn't.
- **Phone layout:** Table.svelte has three sets of rules for small screens, in this order:
  - **Below 1080px** the side panel (standings, the deck and alerts switches) moves under the table.
  - **Upright phones:** `@media (max-width: 640px)`, plus `max-width: 374px` for 360px phones. Plaques stack (avatar over name), the status cluster sits in the felt's bottom-left corner and "Last trick" bottom-right, and the hand and action bar sit under the table.
  - **Sideways phones:** the last block, `@media (orientation: landscape) and (max-height: 500px) and (min-width: 540px)`. It comes after the 640px rules and overrides them where both apply. The query is `SIDEWAYS` in src/lib/phones.ts (built from `SIDEWAYS_MAX_HEIGHT` and `SIDEWAYS_MIN_WIDTH`), which Table.svelte's script imports to centre the table (and scroll back to the top when the phone turns upright). CSS can't import it, so it's copied into Table.svelte, WatchGlow.svelte (the glow turns with the plaque), Game.svelte (the pills and the toast) and Layout.astro (the header scrolls away). src/lib/phones.test.ts fails if any copy differs or goes missing.
- **What Phase 4 has to fit around, sideways:**
  - **The bar above the table isn't above it.** The statusbar (the game's name and chips) lies over the table's top corners with `pointer-events: none`, so taps pass through to the seats, and each half is capped at `calc(50% - 164px)` to stay clear of the top seats. The Reconnecting and New version pills (Game.svelte) sit in the same top-right corner, over the chips. A chat button "in the bar above the table" needs a place of its own here, with taps turned back on for it, clear of the pills.
  - **The hand runs along the bottom edge,** showing only the tops of the cards, tucked into the felt's bottom edge. A phone bottom sheet would cover it, so the chat sheet needs another shape sideways, such as a panel from one side.
  - **Your own plaque is bottom-left,** beside your hand, with its tags stacked above it and the status cluster higher up the same corner. That's where the taunt tray opens from, so it has to open up and over the felt.
  - **The hint and button sit in a dark box at bottom-right,** at most 27% of the width, with "Last trick" above it.
  - **The top seats sit 6px from the top edge,** between the name and the chips. A bubble above a top seat's avatar would go off the screen, and in the corners it meets the name and chips (see Layers in 4a for which paints over which). A Sun or Moon glow's tips can already be cut there.
  - **The toast** sits 84px up from the bottom, over the hand area, and lets taps through.
  - **What's under the table** (the playtest panel, then the standings and the deck and alerts switches) is a scroll down, since the page opens scrolled to the table. A mute switch there is out of sight during play; the one in the chat sheet isn't.
  - **Check every new piece with `/dev/phones`,** which looks for overflow, overlaps, covered rank corners and, sideways, anything off the screen.
