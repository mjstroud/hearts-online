# Shoot the Sun

Online Hearts with house rules for one family, live at https://shootthesun.com. Real people play on it, and a season game runs all year, so treat every deploy and every stored row as production data. README.md covers the features, the house rules, configuration and deploying. ROADMAP.md is the plan: what to build next, in phases, and why.

Stack: Astro 7 (server-rendered, node adapter), Svelte 5 with runes for the live table, SQLite through Node's built-in `node:sqlite`, and live updates over Server-Sent Events from an in-process hub. One Node process and one SQLite file on one Fly.io machine.

## Commands

```bash
npm run dev               # http://localhost:4321, database at ./data/hearts.db
npm run dev -- --host     # also on the LAN, for testing on a real iPhone (see below)
npm test                  # Vitest
npm run check             # types: astro check (.astro, .ts) and svelte-check (.svelte, warnings fail too)
npm run build             # production build into ./dist
npm run check:budgets     # after a build: fails if the browser bundle is over budget
npm run check:security    # after a build: attacks it over HTTP; fails if anyone gets something they shouldn't
npm start                 # run the production build
```

- **Dev seed with long names:** sign in locally, then open `/dev/long-names` for a 5-player playtest table where every other seat has a 32-character, one-word name. `?players=4` gives four seats, and `me=long` (as in `/dev/long-names?players=4&me=long`) gives your own local account a 32-character name too, and `restaurant=1` makes it a diner table. `game=dominoes` or `game=euchre` makes it a table for one of those. It also works on the dev site; the real site answers 404.
- **Phone sizes:** `/dev/phones` shows one of your games at every phone size in ground rule 8, one at a time, with automatic checks; **Check every size** runs them all. Its sizes are what a browser leaves the page after its own bars (estimates); `&fit=app` uses the whole screen, as an installed app. At a playtest table of yours, **Check this size with taunts** has the cats throw at every seat and send an emote each, then checks again while they show. `/dev/checklist` is the family's five-minute check on their own phones.
- **Art bench:** `/dev/art` shows every drawing in ART.md at the sizes the site draws it, with today's stand-in. Choose an SVG or PNG (several at once go to the cards with their names) to see it in place, on ART.md's test backgrounds and on any felt; nothing is uploaded. Its sizes are in `src/lib/art-bench.ts`, whose test fails when a CSS size it copies changes.
- **Real iPhone:** run `npm run dev -- --host` and open the Network address it prints on an iPhone on the same Wi-Fi. Sign-in works over plain http. Leave `SITE_URL` blank in `.env`, or the phone gets redirected to that address. Service workers, home-screen installs and push need https, so test those on the dev site (dev.shootthesun.com).
- **CI** (`.github/workflows/ci.yml`) runs the type check, the tests, the build, the budget check and the security check on every push to `dev` or `main` and on pull requests.
- **Branches:** `dev` is the default branch. Work branches off `dev` and lands by merging it into `dev` locally with a merge commit (`git merge --no-ff`) and pushing `dev`. No pull request is needed (and `gh` isn't installed). Every push to `dev` deploys the dev site, dev.shootthesun.com (`fly.dev.toml`, app `hearts-table-dev`, its own database). A release merges `dev` into `main` the same way, with a merge commit (never squash or rebase). Every push to `main` deploys the real site (`fly.toml`, app `hearts-table`), restarting its one machine. Never merge or push to `main` unless the owner asks for a release or an urgent fix. For an urgent fix, branch off `main`, merge into `main`, then merge `main` back into `dev`. README → Branches and releases has the full steps.
- **`fly` commands default to the real app** (`fly.toml` names `hearts-table`). For the dev site, always pass `--app hearts-table-dev` or `--config fly.dev.toml`. Only deploy the real app by hand from a clean, up-to-date `main`.
- **Dev site:** `src/lib/server/env.ts` (`isDevSite()`, from `SITE_ENV=dev`) adds the DEV badge and noindex and turns on dev tools. Anything dev-only must check `devToolsEnabled()`, never just `import.meta.env.DEV`.

## Layout

- `src/lib/engine/`: the pure rules engine (dealing, passing, legal plays, scoring, bots) and `view.ts`, which builds what one seat may see. Keep game rules here.
- `src/lib/server/`: SQLite and migrations (`db.ts`), copies of the database and restoring them (`backup.ts`, README → Backups), auth and sessions, game actions and `publish()` (`games.ts`), the live-update hub (`hub.ts`), stats.
- **Games other than Hearts** (Dominoes, Euchre): the list is `src/lib/kinds.ts`, where `open: 'dev'` keeps a game off the real site. Each game's rules are an `Engine` (`src/lib/engine/table.ts`) in `src/lib/engine/<game>/`, listed in `src/lib/server/engines.ts`; its position is `games.play`, its house rules `games.rules`, its finished hands the `rounds` table. `games.ts` runs them through the same moves, timers, cats and `publish()` as Hearts, and never looks inside a position. `engine.board()` is all one seat may see: whatever isn't in it can't leak. The table is `src/components/more/`: `Shell.svelte` (the live connection, chat, the end of a hand), `Frame.svelte` (felt, seats, clock, taunts; Hearts' class names, so TauntLayer and `/dev/phones` work), then `DominoTable` and `EuchreTable`. `src/lib/{dominoes,euchre}-client.ts` predict your own move and put moves into words. Hearts shares none of that code yet, so a fix to seats, chat or the clock may be needed in both `game/` and `more/`. Tests: `other-games.test.ts` plays whole games through the server.
- `src/lib/types.ts`: `GameView` and the other shapes the browser receives.
- `src/components/game/`: the live table island. `Game.svelte` is the entry, `Table.svelte` the felt, `DevPanel.svelte` the playtest tools.
- `src/pages/`: routes, plus the JSON and SSE API under `api/games/[id]/` (`action`, `state`, `events`, and `hands/[number]` for the trick review). `src/pages/dev/` holds dev-only routes.
- `src/middleware.ts`: sessions, sign-in for protected paths, same-origin checks, security headers.
- `src/styles/global.css`: shared styles and theme variables. `scripts/check-budgets.mjs`: the size budgets.
- Site admins: `src/lib/server/admin.ts`, behind `/admin`, `/admin/accounts/[id]` and `api/admin/` (wrapped by `adminRoute` in `admin-api.ts`). Every change goes through `act()`, which checks the sign-in, the role and a recent password inside the change's own transaction; never change an account or a host for an admin any other way. Accounts are never deleted from `users`, because games point at them: `deleted_at` and `disabled_at` mark them, and auth.ts refuses both in every lookup (`USABLE`). `moveHost` in `games.ts` changes who hosts and nothing else.
- Email: `src/lib/server/mail.ts` is the only file that sends any (Resend; printed in the terminal in dev, off without a key elsewhere), and nothing a player typed ever goes in one. `src/lib/server/email.ts` has the addresses and the 6-digit codes, behind `/signup`, `/login/code`, `/account/email` and `api/auth/`. An address is saved only once its code is typed. It isn't in `User`, `GameView` or anything a table is sent: ask `emailOf()`. Whatever changes how somebody gets in calls `cancelWaysIn()` in the same transaction, while the account still has its address. Tests never send: stub `fetch` and set a fake key.
- New accounts are made with an email and have no username, and a password only if they chose one: `username` holds `new:` and random letters, which only picks a colour and is never shown. Never write `@{username}` by itself: use `hasUsername`, `adminHandle` and `BY_EMAIL` (`src/lib/usernames.ts`), `ownHandle` and `signInName` (email.ts), and `hasPassword` before any words about a password. The form with a username (`usernameSignup()`) is only for a site without email and a new database's first account.
- A new API route goes in the list in `src/lib/server/routes.test.ts`, and a new page in `scripts/security-check.mjs`, saying who may use it. Both fail until it's there.
- Stats: `src/lib/server/stats.ts` keeps each game's hands in memory as `HandFacts` (`storedHands`), checked against the newest stored hand on every view. Hands are only ever added at the end or cut from the end (a playtest undo); a test that rewrites older hand records calls `forgetStoredHands()`. The scoreboard's Keep playing dividers are `src/lib/scoresheet.ts`.
- Link previews: Layout.astro writes og and twitter tags on every page. `og:url` is the path only (`previewUrl` in http.ts), because a signed-out join link's `?next=` carries the join code.
- Tests sit next to the code as `*.test.ts`. Server tests point `DATABASE_PATH` at a throwaway file before importing any server module (see the top of `src/lib/server/games.test.ts`). The cats' chatter is random and on its own timers, so `vitest.setup.ts` switches it off for every test file; a test that wants it turns it on with scripted dice, as `chatter.test.ts` does.
- Chatter (taunts and chat) goes to seated players through `sendToSeated` in `games.ts`, never `publish()`. Taunts: `src/lib/taunts.ts` (the list), `api/games/[id]/taunt.ts`, `src/lib/server/chatter.ts` (the cats; each cat's personality is in `src/lib/server/cats.ts`, keyed by username, server only), and the lazy `TauntLayer.svelte` (tray, bubbles, throws, and chat previews on avatars). Each taunt draws in a fixed square through `TauntArt.svelte`, with drawings looked up in `taunt-art.ts` (its comment is a drawing's contract) and the emoji as the fallback. Both load only with TauntLayer, never from `taunts.ts`.
- Anything drawn over the table with `pointer-events: none` (art, effects, taunts) gets `data-overlay="<name>"` on what's drawn, never on a layer that spans the table, so `/dev/phones` can see it over a rank corner (`src/lib/phone-check.ts`).
- Restaurant mode is the `restaurant` table setting. Its look is the `diner` class on Table.svelte's `.arena` (felt tokens scoped to that table, never `:root`). The check is `src/lib/restaurant.ts` (receipt lines that must add up to the hand's score, and Order up!) and the lazy `HandReceipt.svelte`, which HandResult shows in place of its score table; the tent card is the lazy `TentCard.svelte` in the Lobby; the final-hand words are in `src/lib/diner.ts`. Anything bigger loads with `import()` only at a restaurant table.
- Personal themes: `src/lib/themes.ts` (the nine colours, strict #rrggbb in and out, the contrast checks, and `themeStyle`, which Layout.astro writes into a style attribute on `<html>` for the signed-in user; nothing for no theme, never `--suit-*`), `users.theme` (v10), `setUserTheme` in auth.ts, `api/account/theme.ts`, and the builder page `src/pages/account/theme.astro` with its island `ThemeBuilder.svelte` and form handling in `src/lib/server/theme-form.ts`. Keep the island free of helpers the game's islands don't already use (`bind:`, `$state.snapshot`, a whole-props object): Vite moves shared Svelte runtime into the chunk every page loads. A restaurant table's `.diner` scope must set every `--felt-*` token a theme can write (`diner.test.ts` checks).
- Chat: `src/lib/chat.ts` (limits and the `ChatMessage` shape, shared), `src/lib/server/chat.ts` and `api/games/[id]/chat.ts` (table `chat_messages`, kept 24 hours), `src/lib/chat-client.ts` (what every game page does), and the lazy `ChatSheet.svelte` with `chat-send.svelte.ts` (sending). `ChatMessage`, like `GameView`, only ever gains fields. Game.svelte owns when the end of a hand waits for chat (`chatCovers`, `chatTyping`).

## Ground rules

1. **Your own actions show instantly.** A play, pass or queued card appears in the same frame it's tapped; the server's update confirms it a moment later.
2. **Stay within the budgets** (gzipped; CI fails a change that goes over):
   - Game page JS at most 55 KB (`npm run check:budgets`).
   - Any other single JS file at most 15 KB; aim for 10 KB or less for a new interactive component.
   - The CSS any one page loads at most 14 KB: its stylesheet files plus any inline CSS (also `npm run check:budgets`). Optional pieces bring their own CSS when they load (`<svelte:options css="injected" />`).
   - One player's live update at most 4 KB (`src/lib/server/view-size.test.ts`).
   - Art files: each SVG at most 15 KB, each PNG, WebP, AVIF or JPEG at most 15 KB as stored (the link preview, named `og…` or `link-preview…`, 150 KB), and all restaurant art (named `diner…` or in a `diner/` folder) 30 KB together.
   Don't raise a budget to make a change fit without asking first.
3. **Load only what's needed.** Optional pieces (the playtest panel, restaurant or taunt art) load with a dynamic `import()` only when they're switched on, never for every player.
4. **Animate with CSS keyframes on `transform` and `opacity` only.** No animated shadows or filters, nothing that loops forever, one shared overlay layer, and full `prefers-reduced-motion` support, Svelte transitions included. `src/lib/motion.test.ts` checks every stylesheet for loops, and for shadow, filter or `all` transitions; a shadow that should fade goes on a pseudo-element that fades its opacity (the acting plaque's `::before`).
5. **Keep chatter off `publish()`.** Reactions and chat get their own broadcast, and chat history its own endpoint. A game update rebuilds every player's view and reorders /games, so only real game changes go through it.
6. **Never put existing games at risk.**
   - Migrations only add things: append to `MIGRATIONS` in `db.ts`, never edit an old one.
   - Work facts out from the tricks already stored instead of storing them again.
   - Only add `GameView` and `TableView` fields; never rename or remove one. Tabs stay open for days running old code.
   - The server copies the database before it migrates (`backup.ts`), and CI snapshots the volume before every deploy, stopping a release that could change the database if it can't. Don't work around either. Download a backup from `/admin` before a release with a migration.
   - Everything waiting runs in one transaction, so a migration can't use `VACUUM` or change `PRAGMA`s.
   - New host options reach running games through their defaults (`normalizeSettings` in `rules.ts`), so choose defaults on purpose.
7. **The table only learns from face-up cards.** Anything shown to the whole table, and every table-wide moment, comes from cards played face-up. The crib winner's own view counts the crib (`queenTakenBy`, `jackTakenBy`, `pointsTaken`), so those fields must never trigger a moment.
8. **Phones come first.** Check every change that affects phones at four sizes, each upright and sideways, with 4 and 5 players and 32-character one-word names (old accounts still have them; new names stop at 16):
   - a small Android, 360×780;
   - an iPhone SE, 375×667;
   - a standard iPhone, 393×852;
   - a large phone, 430×932.

   `/dev/phones` shows a game at all eight and checks each for overflow, overlaps and a hand out of reach. The sizes live in `src/lib/phones.ts`.
   - Anything that shows a player name must cope with a 32-character name: cut short with "…" is fine; overflowing or overlapping never is.
   - Sideways, the whole table, your hand's rank corners and the action button must fit on the screen without scrolling.
   - Check on a real iPhone before merging anything that affects phones. `/dev/checklist` on the dev site is a five-minute check anyone in the family can run on their own phone.
9. **Try it on the dev site first, and release between play sessions.** Every release to `main` restarts the real site's one machine, mid-game for anyone playing. **Right now** on `/admin` says whether it's quiet.
10. **Ask before** adding an outside service (fonts, CDNs, APIs, push, paid accounts) or changing the site's look or branding. The default look stays as it is.
11. **The GitHub repo is public.** No secrets, no personal details, no family photos in it. Photos live in the database.

Hidden cards never leave the server: each player's view is built for them (`buildView` in `games.ts`, `tableViewFor` in `view.ts`), and only the owner of a playtest table gets the whole deal (`dev`). Keep it that way for anything new.

Also: give every new feature a JSON endpoint, not just a server-rendered form, so a future app can use the same server. Keep comments short and in plain English, explaining why, and match the surrounding code style.
