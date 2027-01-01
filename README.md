# ☀ Shoot the Sun

Private online Hearts, with house rules, for a family game that runs all year. Lives at [shootthesun.com](https://shootthesun.com). Sign in, share a join code, and play live together or a few tricks at a time. Every move is saved, the scoreboard keeps a running total across hundreds of hands, and the stats pages track who keeps getting stuck with the Queen.

Built with [Astro](https://astro.build) (server-rendered), [Svelte](https://svelte.dev) for the live table, and SQLite through Node's built-in `node:sqlite`. There are no native modules and no external services.

## Features

- **Accounts and private games.** Join with an email address: type the 6-digit code it's sent and choose a name, and a password if you'd like one. A code gets you back in either way. Accounts from before that keep their username and password, and can add an email so a forgotten password can't lock them out. Each game has a 6-character join code and invite link, and only seated players can see it. On a phone, Share invite in the waiting room opens the share sheet with the link. Leave and come back from any device. The host can hand a game to someone else at the table. Site admins run the site from `/admin`: see [Site admins](#site-admins).
- **Profile photos.** Upload one from the Account page and it replaces your initials wherever players are shown. The browser crops it to a 256px square before uploading. It's stored in the SQLite file with camera and location metadata stripped. The cats get theirs from a site admin on `/admin` (`POST` or `DELETE /api/admin/cats/:username/avatar`, and `GET /api/admin/cats` lists them), so photos of the real cats stay out of this public repo; a cat without one shows 🐱.
- **Live or at your own pace.** Moves sync instantly over Server-Sent Events. A game can also sit idle for days and resume where it left off. Optional browser alerts tell you when it's your turn, through a small service worker so they work on Android too. A tab left open across a deploy shows a "New version, tap to refresh" pill.
- **Phone-first.** Built for phones: no zooming on text boxes or quick taps, notch-safe padding, an action bar that doesn't move the hand, and full reduced-motion support. Turned sideways, the table fills the screen with your cards along its bottom edge, and the page opens scrolled past the header to it. Add it to your home screen for an app-style icon and full-screen window. The Get the app page (`/app`, linked from the account menu, the footer and a dismissible card on /games on phones) shows a one-tap Install button when the browser offers one, and step-by-step instructions for iPhone, Android and computers when it doesn't.
- **An easy-to-read table.**
  - Trick cards stack by seat, so the led card is never buried. A ring marks the led card and a glow marks the card currently winning.
  - The finished trick stays on the felt until the next lead, and a Last trick button brings it back. Tap a trick, or hover on a computer, to see who played what.
  - A corner of the felt shows tricks left and whether hearts are broken.
  - **Sun and Moon watches.** Anyone who could still shoot glows: sun rays behind the avatar of whoever has won every trick so far (from the first trick), and a pale Moon halo behind whoever has taken every point card so far (from the first heart). The glow grows in three steps as the run goes on, and from the second step (3 tricks in a row, or 5 hearts) the corner names them too. It's worked out from face-up cards only, so the crib stays secret. The host can turn the watches off.
- **Table moments.** Short messages when hearts break, the Q♠ is played and eaten, or the J♦ is grabbed. A Sun or Moon watch has no message: its glow lights up, grows, and goes out when the run is broken. When someone shoots the Moon or the Sun, a sunrise or moonrise plays before the results.
- **Your colours.** Account → Your colours (`/account/theme`) recolours the table, the seat plates, the card backs, the card numbers, each suit (the 4-colour deck's too) and the page background, with a live preview. Only you see them, on any device you sign in on; the server draws each page in them, so nothing flashes, and without any it draws exactly the usual Color Block. Saving is refused when cards, names or the table's writing would be hard to read, or the page too light for the site's text; suits that look alike only get a warning. Restaurant tables keep their diner tabletop. `GET`, `PUT` and `DELETE /api/account/theme` do the same in JSON.
- **Restaurant mode.** A table setting the host can switch on at any time (Room settings, or the JSON `settings` action), for a family that played most of a season waiting for food. Everyone at that table gets a diner: a mint laminate tabletop with a chrome rim, the hand result as a check (your own itemised lines, with the crib as a side order and a Sun or Moon “on the house”, then the table's tab and “Thanks, come again”), “Order up!” on about one hand in six (the same hands for everyone, picked from the game and hand number), “Check, please” for the final hand, and a table tent card with the join code in the waiting room. It's off for new games, and the rest of the site keeps its usual look. The check and the tent card load only at a restaurant table.
- **Taunts.** During play, tap your own avatar for an emote (😂 😎 😱 😭 😈 😴 👏 ❤️) that pops up beside it, or tap someone else's to throw a 🍅, 🌹, 🐟 or 🥧 at them. A throw lobs across the table with a spin, lands on their avatar with a squash, sticks for about four seconds and slides off (with reduced motion it just appears there, already landed). The tray opens in the middle of the table, and everyone seated sees the taunt at once. Every taunt stays up for five seconds, flight and all, and each player gets one every five seconds. An emote gives way if a card lands under it. Taunts wait until the end of a hand and its result have cleared. They go out over the live stream (`POST /api/games/:id/taunt` sends one), never as a game update, so nothing is saved and /games keeps its order.
  - **The cats chatter, lightly.** Now and then a cat answers a moment it's part of (taking the Q♠ or J♦, breaking hearts, shooting, being hit), a person's Q♠ or shot, or very occasionally a trick it won. If nobody has spoken, a cat with a feeling about whoever the moment is about may cheer them on (a clap, a rose thrown their way) or jeer (a laugh, a devil, a tomato or a fish). At most one cat reacts to any moment, a cat still on its 15-second cooldown is passed over, and a cat's throw at another cat never gets an answer, so they can't keep it up. What a cat says comes only from cards played face up, never from its hand or the crib. Each cat has its own chattiness, taunts, friends and rivals, in `src/lib/server/cats.ts`, keyed by username (`bot-1` to `bot-7`):
    - **Rosie**, the dumb cat, gets her reactions a bit muddled (a heart for eating the Q♠, a laugh for a tomato). The others mostly pick on her, and she has it in for Serena.
    - **Raul** is mild and speaks up less than most, sometimes a little grouchy, and joins in on Rosie now and then.
    - **Pippi** is the aggressive one. She goes for every other cat, Carlito most and Rosie next, but leaves Raul alone, and throws back every tomato, pie or fish she answers.
    - **Dash** is the friendliest. He cheers everyone on, cat or person, and is sorry rather than amused when someone eats the Q♠, though he still scraps with Pippi and Rosie now and then.
    - **Carlito** is the most timid. He rarely speaks up, never about a person, never throws back, and is sweet on Dash.
    - **Serena** is friendly and a little timid. She quietly cheers everyone on, Rosie included, and never throws back.
    - **Cali**, the outsider, likes nobody, cat or person, though she leaves Rosie be. She jeers at anyone else's moment, throws back whatever she answers, and ignores a rose.
- **Table chat.** Each game has its own text chat, open in the waiting room, during play and after the game ends. The 💬 button by the game's name shows how many messages you haven't read on this device. Messages are one line of plain text, up to 280 characters, emoji welcome, and only the players seated at that game can read them. They're kept 24 hours; nobody deletes one by hand.
  - **On a phone** it opens as a sheet from the bottom, or from the right when the phone is sideways, and follows the keyboard so the box you type in stays in view. Back (Android's gesture, or a swipe in from the edge in Safari) closes it and stays at the table. **On a wide screen** it opens beside the table, over the standings, and you can keep playing.
  - **New messages also show** for a few seconds as a bubble beside the sender's avatar at the table, or as a short note in the waiting room and on the end screen. "Bubbles on/off" (in the chat, and under the table) switches those off on this device; the count and the chat stay.
  - **The end of a hand never interrupts you.** While chat covers the table, the hand end waits until you close it. Beside the table, the result waits until you've sent what you're typing.
  - A rematch starts with an empty chat; Keep playing keeps it. Someone the host removes can't read it any more, and what they wrote stays under their name.
  - History comes from `GET /api/games/:id/chat` (a page at a time; `?after=<id>` for what's newer) and `POST /api/games/:id/chat` sends one. New messages go out over the live stream, never as a game update. About five messages in ten seconds per person is the limit.
- **Trick review.** Every finished hand's tricks can be replayed from the results screen ("See the tricks") or by tapping a hand number on the scoreboard. They load on demand from `/api/games/:id/hands/:number`.
- **Terms and privacy.** Short Terms and Privacy pages. New players agree at sign-up, and existing players agree once on their next visit.
- **Less waiting.**
  - **Queue your card.** Once the lead card is down (on the first trick, as soon as play starts), tap a card you could follow with and it goes down the moment your turn arrives. Tap it again to cancel. Nobody else can tell you queued it until it's played.
  - **Forced cards play themselves.** When you can play only one card, it's marked "Next" and goes down by itself, after about as long as a person takes: the cats' pause and then 0.6 to 2.6 seconds, different every time. Down the instant your turn came, it would tell the table you were out of that suit. For the same reason your clock and the "waiting on" list don't change, and you can tap it to play it sooner, or before your turn to queue it, so a card that goes down at once doesn't say you had a choice either. It isn't airtight: the table doesn't wait for someone who has stepped away, so a card from a player shown as offline was a forced one.
  - **The last trick plays itself.** Everyone's last card is forced, so after the usual pause the server plays the trick one card at a time, at the cats' pace, so everyone can see who played what. On your turn, a tap on your last card still plays it straight away.
  - **Hands end early** once nobody can take any more points, as everyone can see from the cards played face up. The server plays out the rest at once. Those tricks are left out of trick counts and the trick review. It never looks at hidden hands or the crib, so it fires only once every heart, the Q♠ and the J♦ have been played. The final trick stays up as usual, then everyone's last cards show face up for four seconds, then the scores. A tap skips ahead.
  - The tab title, turn alerts and the "Your move" list on /games only count moves you actually have to make, not a card a cat or the server is about to play for you.
  - The host can switch forced cards and early ending off on the game's Settings page, each on its own, mid-game too. Both are on by default. The last trick always plays itself: everyone can see it's forced, so it gives nothing away.
- **Your games** (`/games`) puts the games waiting on you first, then a section for each game you have going (Hearts, Dominoes, Euchre), with tables being played before waiting rooms. Finished games and playtest tables are a line each, the latest four and the rest behind a tap.
- **Deleting a game.** Its host can delete a waiting room, a finished game or a playtest table right from `/games`: Delete, then Yes, delete it. A game being played is deleted from its Settings page, with a box to tick, so nobody tidying up loses the season. `DELETE /api/games/:id` does the same in JSON.
- **Removing a player.** The host can remove anyone but themselves from the game's Settings page at any time. In a waiting room the seat empties. Mid-game a cat takes the seat for good and plays out the hand in progress, and the hands the person finished stay theirs in the stats, scoreboard and trick review.
- **Optional move timer** (30 s to 5 min, off by default). When someone runs out of time, a cat sits in for them until they tap "I'm back" or play a card. If every person at the table is away, the table pauses instead of playing itself.
- **House rules** (configurable per game):
  - Jack of Diamonds is **−10**.
  - A 4-card face-down **crib** goes to whoever wins the first trick. Only they get to see it, and its cards count toward their score.
  - **Shooting the Moon** (all hearts and the Q♠): everyone else +26.
  - **Shooting the Sun** (win every trick): everyone else +52.
  - The **lowest club in play** leads the first trick.
  - Passing rotates left → right → across → keep. With 5 players it's left → right → left across → right across → keep.
  - **5-player games** take out the 2♣, 2♦ and 2♠, so the 4-card crib still works and everyone gets 9 cards.
  - Games only end on a **completed hand**. By default there's no score limit, and the host marks a final hand when the season's over. If a limit is set, the game ends after the first hand in which someone reaches it.
- **Keep playing or rematch.** When a game is over, the host can do one of two things from the results screen:
  - **Keep playing:** the same game deals on. Totals, hand numbers and the pass rotation carry on, and the scoreboard and stats keep counting. If the game ended on its score limit, the host picks a higher limit or no limit.
  - **Set up a rematch:** a new waiting room with the same players, seats and house rules, scores back to zero. The host can shuffle seats or add and remove players before dealing. Everyone's results screen links to it, and a second click opens the same rematch.

  While a rematch exists, the old game can't be continued; deleting the rematch brings Keep playing back. Both go through the action API (`extend` and `rematch`).
- **Playtest tables.** A solo sandbox for trying out rules:
  - every hand and the crib face up (each can be toggled)
  - computer players on auto at a chosen speed, or on manual so you play their cards yourself
  - AI-step one move, finish a trick or a hand, and undo
  - stacked deals: Moon and Sun setups, the Q♠, J♦ or lowest club in the crib, or your own custom deck, with a choice of pass direction
  - Cat taunt: the cats send every taunt in turn, with no cooldown, and each throw goes between the next pair of seats (cat to cat as well as at you), so every flight path can be seen
  - Cat chat: a random cat says something in the chat 5 seconds later, to try the previews on avatars (on a phone, that's time to scroll back up to the table)

  The panel also shows latency: tap to screen, tap to server reply, and tap to live update. Playtest games don't count toward lifetime stats.
- **Scoreboard.** Standings, a running-total chart, and a hand-by-hand score sheet marking who took the Q♠, the J♦, the crib, or shot the moon or sun.
- **Advanced stats**, per game and lifetime:
  - average points per hand
  - Q♠ %, J♦ %, and crib %, plus the average crib value
  - hearts and tricks per hand
  - clean hands and hands won
  - moons and suns
  - best and worst hand
  - how often each player passed or received the Queen
  - fun superlatives
- **Computer players.** The host can fill empty seats with simple bots.
- **How to play** page covering the house rules.
- **More games.** A More games tab has Dominoes and Euchre, each with its own rules page (`/rules/dominoes`, `/rules/euchre`). Both are played against each other or the cats, at the same kind of table as Hearts: chat, taunts, themes, the move timer, invite codes and the scoreboard all carry over. A game whose `open` in `src/lib/kinds.ts` says `'dev'` can be started only where the dev tools are on (the dev site and `npm run dev`), and the tab says it's under construction everywhere else.
  - **Dominoes:** 2 to 5 players and a double-six set, 7 tiles each (5 with five players). The open ends score when they add up to a multiple of three or five, and a multiple of fifteen counts double. The first double can be played on from all four sides, in any order. Any double after it goes down sideways and is played on only from its two pip ends, so the line splits there. Each pip end counts until it's played on. The table keeps the ends added up, but what your next tile would score is for you to work out: nothing says until it's down, and then the points pop up over it. Nobody draws: if nothing fits, you pass. Whoever goes out scores the pips left in everyone else's hands (whoever has the fewest does, if nobody can go), and the game to 250 ends the moment somebody gets there. The host can choose All Fives, All Threes or no scoring until the hand ends, which doubles can be played on from all four sides, drawing instead of passing, how many tiles each, and pairs for four.
  - **Euchre:** four players in two pairs and 24 cards, to 10, with going alone. The host can have the dealer stuck with naming trump or the hand thrown in.

## Running locally

Requires **Node 22.23.4+** (Node 24 recommended).

```bash
npm install
npm run dev        # http://localhost:4321
```

The database is created at `./data/hearts.db` on first run. To try things out by yourself, sign up (the first account on a new database has a username and a password; after that, each code for signing up is printed in the terminal) and open **⚗ Playtest** on the Games page.

Other scripts:

```bash
npm test               # unit tests (Vitest)
npm run check          # type check: astro check and svelte-check (CI runs it; warnings in .svelte files fail it)
npm run build          # production build into ./dist
npm run check:security # after a build: attack it over HTTP as strangers, players and shut-out accounts would
npm run check:budgets  # after a build: fail if the game page's JS, any JS file or any page's CSS goes over its budget
npm start              # run the production server
```

In dev, `/dev/long-names?players=5` (or `4`) makes a playtest table full of 32-character names for checking layouts; add `&me=long` to lengthen your own, and `&restaurant=1` for a diner table (`/dev/phones` has a button for one).

**Phone sizes.** Every change that affects phones is checked at four sizes, each upright and sideways, with 4 and 5 players and 32-character names: a small Android (360×780), an iPhone SE (375×667), a standard iPhone (393×852) and a large phone (430×932). `/dev/phones` shows a game at each one and checks for overflow, overlaps and a hand that's out of reach. At a playtest table of yours, **Check this size with taunts** has the cats throw at every seat and emote, then checks again while they show. `/dev/checklist` is a five-minute check for anyone to run on their own phone on the dev site. Both are dev tools: the real site answers 404.

**Art bench.** `/dev/art` shows every drawing in [ART.md](ART.md) at the sizes the site draws it, with today's stand-in. Choose an SVG or PNG and it takes the stand-in's place everywhere on the page, on every test background and felt. Nothing is uploaded. Dev only, like the phone tools.

To try it on a real phone, run `npm run dev -- --host` and open the PC's network address on the same Wi-Fi (leave `SITE_URL` unset). `CLAUDE.md` has the project's ground rules and [ROADMAP.md](ROADMAP.md) the plan.

## Configuration

Set these as environment variables, or in a `.env` file (see `.env.example`):

| Variable        | Default             | Purpose                                                                 |
| --------------- | ------------------- | ----------------------------------------------------------------------- |
| `DATABASE_PATH` | `./data/hearts.db`  | SQLite file location. Put it on a persistent disk in production.        |
| `SIGNUP_CODE`   | _(unset)_           | If set, new accounts must enter this code, so only people you've given it to can join. |
| `ADMIN_USERNAMES` | _(unset)_         | Comma-separated usernames, used only while nobody has the admin role: a new database, or one from before v11. After that the role is in the database and this gives it to nobody. Nobody can sign up with one of these names, except as the first account on a new database. |
| `SITE_URL`      | _(unset)_           | The one public address (`https://shootthesun.com`). Other hosts redirect there, and reset links use it. |
| `RESEND_API_KEY`, `EMAIL_FROM` | _(unset)_ | For sending email: a send-only key, and who it's from. See [Email](#email). Without both, email is off. |
| `EMAIL_ALLOW`   | _(unset)_           | The dev site only: comma-separated addresses it may write to. With `you@example.com` on it, `you+anything@example.com` works too, for trying out new accounts. |
| `SITE_ENV`      | _(unset)_           | `dev` only on the dev site: DEV badge, "Dev ·" titles, noindex, and the `/dev` tools. Leave unset everywhere else. |
| `HOST` / `PORT` | `localhost` / `4321`| Address the production server listens on.                               |

## Deploying

The app is a single long-running Node process with a SQLite file. Any host with a **persistent volume** works. Serverless platforms won't work because live updates need a running server and the database needs a disk.

### Docker

```bash
docker build -t hearts-table .
docker run -p 8080:8080 -v hearts-data:/data -e SIGNUP_CODE=letmein hearts-table
```

### Fly.io

A `fly.toml` is included. GitHub Actions does the deploying, so no machine needs `flyctl` installed.

**One-time setup**

1. Pick a unique app name and set `app` in `fly.toml`.
2. In the Fly dashboard, create an org token for your `personal` organization. Add it to the GitHub repo as the secret `FLY_ORG_TOKEN`.
3. Optional: add a `SIGNUP_CODE` repo secret, so only people who have the code can sign up. Without it, anyone with an email address can. `/admin` can pause sign-ups at any time.
4. In GitHub, go to Actions → **Fly launch** → Run workflow. It creates the app, the `hearts_data` volume, and the secret, then deploys.
5. In the Fly dashboard, create a deploy token for the new app. Add it as the secret `FLY_API_TOKEN`, then delete `FLY_ORG_TOKEN` from GitHub and revoke it in Fly.

**After that:** every push to `main` that passes tests deploys automatically. Logs, secrets, and machine status are in the Fly dashboard. Each deploy restarts the single machine, which causes a few seconds of downtime. Day-to-day work goes to the dev site first; see [Branches and releases](#branches-and-releases).

You can also do the one-time setup from your own computer with `fly auth login`, then `fly apps create`, `fly volumes create hearts_data --region ord --size 1`, `fly secrets set ...` and `fly deploy`. You still need step 5 afterwards so that pushes to `main` deploy.

**Secrets to set:** `SIGNUP_CODE`, `ADMIN_USERNAMES` (your username), and `SITE_URL` once the custom domain works (see below).

**Custom domain (shootthesun.com, DNS on Cloudflare)**

1. `fly ips allocate-v6`, plus `fly ips allocate-v4 --shared` if the app has no IPv4 yet. `fly ips list` shows the addresses.
2. In Cloudflare DNS, add an `A` record for `shootthesun.com` pointing at the shared IPv4 and an `AAAA` record pointing at the IPv6. Add a `CNAME` for `www` pointing at `<app>.fly.dev`. Set all three to **DNS only** (grey cloud) so Fly can issue and serve the certificates.
3. `fly certs add shootthesun.com` and `fly certs add www.shootthesun.com`. Then `fly certs check shootthesun.com` until both are issued.
4. `fly secrets set SITE_URL=https://shootthesun.com`. From then on, the fly.dev address and `www.` redirect to the apex domain. Don't set this before the certificate is issued, or every visit gets redirected to an address that doesn't work yet.

### Site admins

An admin is an account with the admin role, which is kept in the database. The first one comes from `ADMIN_USERNAMES`: sign up with that username before anybody else does, or, if the account already exists, set it and restart. After that, admins give and take the role on each other's account pages.

`/admin` shows how the site is doing, everyone's accounts, the cats, and everything admins have done in the last year, backups included. Looking needs only the role. **Changing anything needs your password again,** which lasts 10 minutes on that device. (Signing in counts, and a backup asks every time.) From there an admin can:

- pause new accounts, and open them again;
- on one person's page: see and remove their email address, make a reset link, rename them, remove their photo, sign them out everywhere, switch the account off and on, give or take the admin role, and delete it;
- give an unfinished game a new host, for when the old one has gone quiet. Only who hosts changes. Admins never see cards or chat.

Some things are never possible: switching off or deleting an admin (take the role away first), and changing your own role, so there's always an admin. Taking the role away cancels every reset link that admin had made and nobody had used. If you took it away because you don't trust them, their account page lists everyone they made a link for: sign each of those out everywhere and send its owner a new link, in case they used one themselves. A backup they downloaded holds everything it held. Deleting an account wipes everything about the person, down to an empty row with the date it was deleted, but never touches a game, so scores and stats stay as they were, under "Former player". A game's own name stays too, so if it has theirs in it, have the host rename it first. The database file is rewritten to leave no trace, which holds everyone up for a moment once it's over about 20 MB, so delete accounts between play sessions, as for a release. Someone switched off or deleted keeps any seat they have until the host gives it to a cat.

**Locked out of the only admin account?** If it has an email address, sign in with a code and choose a new password on the Account page. If it doesn't, put a backup back from before you were locked out, or change the account's row in a downloaded backup and restore that. Without an address there's no other way in, on purpose.

### Email

**New people** join at `/signup` with an email address: a 6-digit code, then a name, a password if they'd like one, and the Terms. They have no username. Without a password they sign in with a code each time, and can still choose one for 10 minutes after using one. Nothing is stored about them until the end, except the address, which works for up to 40 minutes and is deleted within a day after that. If the address already has an account, the right code says whose and offers to carry on as them: it never makes a second one. The form with a username and a password is still there on a site that can't send email, and for a new database's first account, which may need a name from `ADMIN_USERNAMES`.

In the database, their username is `new:` and random letters. Nobody is shown it: a table says "joined by email", and `/admin` says `#42`, which you can search for and which is what you type to delete them. Their address can be changed but never taken off, because it's all they sign in with. To be an admin they need a password first.

**People who joined before that** can add an address to their account. Then a code gets them in when they've forgotten their password. Nobody has to: a username and password always work, and so does an admin's reset link. Everyone without one sees **Add your email** on the games page, and "Not now" puts it away for 30 days on that device. `/admin` counts who has added one and marks who hasn't.

It goes through [Resend](https://resend.com), from one file (`src/lib/server/mail.ts`), so changing service means rewriting one function. The free plan allows 100 emails a day, shared by the real site and the dev site. Each site stops itself at 90, counting only its own: 30 codes for signing in, 30 for signing up, 20 for adding an address and 10 notices that something was changed (at most 3 for one person).

**To set it up** for one site:

1. In Resend, turn on two-step sign-in (anyone in the account can read the codes), then add a domain of its own for sending: `mail.shootthesun.com` for the real site, `mail.dev.shootthesun.com` for the dev site. Add the DNS records it shows, to Cloudflare, as **DNS only**. Leave open and click tracking off.
2. Once, for both: a TXT record `_dmarc` with `v=DMARC1; p=none;`. Some mail services refuse a domain without one.
3. Make an API key with **Sending access**, for that one domain.
4. In the Fly dashboard, set the app's secrets `RESEND_API_KEY` and `EMAIL_FROM` (`Shoot the Sun <hello@mail.shootthesun.com>`). The dev site needs `EMAIL_ALLOW` too. Never put a key in this repo. Do this before releasing: everyone is asked to agree to a privacy page that says they can add an email, so there has to be somewhere to do it.
5. Add your own address on the site, then look at `/admin`: it should say one was sent and none failed.

**Two accounts by mistake.** Somebody with a username may sign up again with their email and wonder where their games are. Delete the new account on `/admin` (it says `#` and a number), which frees the address. Then they sign in with their username and add it there. If they've forgotten the password, make them a reset link on the old account.

**"It never came."** Look at the account on `/admin`: is the address right? Then find it in Resend's list of sent emails. **Delivered** means it's in their spam folder. **Bounced** means the address is wrong, and Resend won't write to it again until you take it off its blocked list. In the meantime, a reset link gets them in, and from there they can change the address. Somebody still signing up has no account to look at: check Resend's list for the address they say they typed. If `/admin` says some **failed**, Resend turned them down, so they aren't in its list: the reason is in the app's logs in the Fly dashboard, on a line starting "An email".

Whoever can read somebody's email can get into their account, as on most sites. For an admin that means everything on `/admin`, so an admin's mailbox needs two-step sign-in.

### Backups

Everything is in the one SQLite file, and there are four kinds of copy of it:

| Copy | Made | Kept | Good for |
|---|---|---|---|
| A download from `/admin` | When a site admin asks, with their password again | By you, somewhere private. Delete it within 30 days. | Anything, even losing the Fly account |
| `pre-vNN-….db` on the volume | By the server, just before it migrates the database | 14 days | A migration that went wrong |
| `replaced-….db` on the volume | By a restore: the database it replaced | 14 days | Undoing a restore |
| Fly's snapshots of the volume | Daily, and by CI before every deploy (`scripts/snapshot-volume.sh`) | 14 days | A damaged volume |

The two 14s are there because a copy on the volume is in Fly's snapshots of it too, and the privacy page says deleted things are gone from every backup within 30 days.

**To put one back.** A file named `restore.db` (or `restore.db.gz`, as `/admin` downloads it) next to the database takes its place the next time the server starts, if that's within the hour. It's checked first, and one that isn't a whole Shoot the Sun database, or has been waiting too long, is set aside as `refused-….db` and ignored. Everything played since the backup is lost from the site, but the database it replaced is kept.

- **Accounts go back too.** Anyone switched off, deleted or signed out since the backup is back in on their old devices, and passwords, email addresses and admin roles are as they were then. Do those again straight away. The record of what was done is in the `replaced-….db`. New accounts are open or paused as they were then, and a reset link made in the day before the backup works again until its 24 hours are up.
- **If a migration did the damage, revert that release first** and let it deploy (below). The code that's running migrates whatever it opens, so the bad release would only do it again.
- (The next two were rehearsed on the dev app on 2026-12-28, the second with the file already on its disk.)
- **A copy that's already on the volume:** in GitHub, Actions → **Restore a copy** → Run workflow. Leave the file name blank to list what's there. It needs no `flyctl`.
- **A download:** from a computer with `flyctl`, run `fly ssh sftp shell --app <app>`, then `put <file>.db.gz /data/restore.db.gz`, then `fly machine restart --app <app>`.
- **A Fly snapshot**, when the volume itself is damaged (never rehearsed, so try a download first): `fly volumes snapshots list <volume id>`, then `fly volumes create hearts_data --snapshot-id <id> --region ord --size 1`. Stop the machine before anything else, so two can't answer at once with different databases. Then `fly machine clone <machine id> --attach-volume <new volume id>:/data`, check the site, and destroy the old machine and the old volume, which still holds everyone's data.
- **To look inside one on your own computer:** put it at `data/restore.db.gz`, run `npm run dev` and open the site. To get your own back afterwards, stop the server, rename `data/replaced-….db` to `data/restore.db`, start it again and open the site. Then delete the backup, which is now the newest `replaced-….db`, and any `pre-v….db` made while you were looking.

**If a release goes wrong,** revert its merge on `main` and push. Older code runs fine on a newer database, so only restore a copy if the data itself is wrong. When a migration fails, nothing in the database has changed: the server stops, the deploy shows as failed, and reverting brings the site back.

### Branches and releases

Two long-lived branches, each deployed by CI when it's pushed:

| Branch | Deploys to | What goes there |
|---|---|---|
| `dev` | [dev.shootthesun.com](https://dev.shootthesun.com) (Fly app `hearts-table-dev`, `fly.dev.toml`) | Finished work, ready to try on real phones. |
| `main` | [shootthesun.com](https://shootthesun.com) (Fly app `hearts-table`, `fly.toml`) | Releases only. |

`dev` is the repo's default branch on GitHub. Work lands by merging locally and pushing, with no pull requests (`gh` isn't installed). Every merge makes a merge commit (`git merge --no-ff`), never a squash or a rebase, so the history shows where each piece of work came in, and `dev` and `main` keep one shared history instead of drifting apart.

- **Everyday work:** branch off `dev` (for example `feat/table-moments`). When it's done and `npm run check`, `npm test`, `npm run build` and `npm run check:budgets` all pass, merge it into `dev` and push:

  ```bash
  git checkout dev && git pull
  git merge --no-ff feat/table-moments -m "Merge feat/table-moments: what it does"
  git push origin dev
  ```

  Pushing `dev` deploys the dev site. Try it there, on real phones too, before it goes any further.
- **A release** merges `dev` into `main`. Do it between play sessions: every push to `main` restarts the real site's one machine, mid-game for anyone playing. **Right now** on `/admin` says whether it's quiet: the last move, the last chat, and how many people have a game open.
  - CI snapshots the real site's volume before it deploys, and waits for the snapshot to be ready. If it can't get one, it stops when the release could change the database (`db.ts` or `backup.ts` changed since the last deploy that worked) and carries on with a warning when it couldn't, or when there are fewer migrations than before, as in a revert. Before a migration, download a backup from `/admin` as well.
  - Then merge and push. Pushing `main` deploys the real site once CI passes.

    ```bash
    git checkout main && git pull
    git merge --no-ff dev -m "Release: what's in it"
    git push origin main
    ```

  - Tag what was deployed with an annotated tag on `main`, named `release-YYYY-MM-DD.N`, where N counts that day's releases from 1: `git tag -a release-YYYY-MM-DD.N main -m "What's in it"`, then `git push origin release-YYYY-MM-DD.N` (for example `release-2026-11-27.2`, the day's second release). Tags don't trigger CI.
  - Note the release in ROADMAP.md on `dev`: the tag, the Fly release number (`fly releases`) and any snapshot.
- **An urgent fix for the real site:** branch off `main`, merge it into `main` (`--no-ff`) and push, then merge `main` back into `dev` (also `--no-ff`) and push, so the two don't drift.
- Only a release or an urgent fix ever goes to `main`. CI also runs the checks on pull requests, but this repo doesn't use them.

### Dev site

`dev.shootthesun.com` is a second Fly app (`hearts-table-dev`) with its own volume and database. Accounts and games there are separate from the real site, so test freely.

- It has a gold **DEV** badge by the logo, a "Dev ·" tab title, and headers that keep search engines out.
- The `/dev/long-names` table, `/dev/phones`, `/dev/checklist` and `/dev/art` work there too.
- It sleeps when nobody's using it (`auto_stop_machines`), so the first visit after a while takes a few seconds to wake it.
- **Manual deploy:** `fly deploy --remote-only --config fly.dev.toml` deploys whatever is in your working copy, committed or not. It's handy for a quick check before pushing.

> **Careful:** in this repo, any `fly` command without `--app` or `--config` acts on the **real** app, because `fly.toml` names it. For the dev site, always add `--app hearts-table-dev` (or `--config fly.dev.toml` for deploys). Only deploy the real app by hand from a clean, up-to-date `main`.

**One-time setup** (already done for `hearts-table-dev`; kept here in case it ever needs redoing):

1. `fly apps create hearts-table-dev --org personal`, then `fly volumes create hearts_dev_data --app hearts-table-dev --region ord --size 1`.
2. `fly secrets set SIGNUP_CODE=<a code> ADMIN_USERNAMES=<your username> --app hearts-table-dev --stage`, so sign-up is never open. Sign up on the dev site under that username first, before anyone else: its database is separate, and only the first account can take an admin's name. It gets the admin role with it.
3. First deploy: `fly deploy --remote-only --config fly.dev.toml`. Then `fly ips list --app hearts-table-dev` should show an IPv6 and a shared IPv4; if not, run `fly ips allocate-v6 --app hearts-table-dev` and `fly ips allocate-v4 --shared --app hearts-table-dev`.
4. `fly certs add dev.shootthesun.com --app hearts-table-dev`. It prints the DNS records to add (`fly certs setup dev.shootthesun.com --app hearts-table-dev` shows them again). In Cloudflare DNS for shootthesun.com, add an `A` record and an `AAAA` record, both named `dev`, pointing at the dev app's shared IPv4 and IPv6 from `fly ips list --app hearts-table-dev`. Set both to **DNS only** (grey cloud), like the main domain's records.
5. `fly certs check dev.shootthesun.com --app hearts-table-dev` until it says the certificate is issued, usually within a few minutes of the DNS records existing.
6. Only then: `fly secrets set SITE_URL=https://dev.shootthesun.com --app hearts-table-dev`. Setting it earlier redirects visits to an address that doesn't work yet. Never copy the real site's `SITE_URL` here: it would send every dev visit to shootthesun.com.
7. CI: `fly tokens create deploy --app hearts-table-dev`, then save the output as the GitHub repo secret `FLY_DEV_API_TOKEN` (Settings → Secrets and variables → Actions). Until it's set, pushes to `dev` run the tests but skip the deploy with a warning.
8. On GitHub, make `dev` the default branch (Settings → General → Default branch).

### Railway / Render

Deploy from this repo with the Dockerfile. Attach a volume mounted at `/data` and set `SIGNUP_CODE`.

[Backups](#backups) work the same way anywhere, apart from Fly's snapshots.

## Project layout

```text
src/
  lib/engine/      Pure, tested rules engine: dealing, passing, legal plays, scoring, bots, per-player views
  lib/engine/dominoes/, lib/engine/euchre/   The other games' rules, behind the Engine interface in lib/engine/table.ts
  lib/server/      SQLite storage, auth/sessions, game actions, live-update hub, stats
  components/      PlayingCard, the live game table (Svelte, in game/; the other games' in more/), charts, shared Astro pieces
  pages/           Routes: landing, auth, games, scoreboard, stats, rules, JSON/SSE API
  middleware.ts    Sessions, route protection, same-origin checks, security headers
```

### How a move flows

1. The browser POSTs `{type: "play", card: "QS"}` to `/api/games/:id/action`.
2. The server loads the game and checks that the player is seated and the move is legal. It applies the move and saves it in one SQLite transaction. A finished hand is appended to the `hands` table, and every stat is computed from that table.
3. Each connected player's `/api/games/:id/events` stream receives **their own** view of the table. Other players' cards, and the crib unless you won it, never leave the server.
4. If a computer player is next, the server plays for it after a short pause. If the next person has queued a card, it goes down in the same transaction. Queued cards live in server memory, apart from the game's saved state, so queueing changes nothing the rest of the table can see.

## Security notes

- Passwords are hashed with scrypt. Sessions use random tokens, stored only as SHA-256 hashes, in `HttpOnly`, `SameSite=Lax` cookies.
- State-changing requests must come from the same origin. The check works behind a TLS proxy.
- Sign-in and sign-up attempts are rate-limited. Wrong passwords count against a username from one address at a time (an IPv6 /64 counts as one), so one person can't easily lock someone else out from elsewhere. A name also has a higher limit of its own, over all addresses. Changing your password signs out your other devices, cancels any reset link or code (one for signing up with your address included), and tells you by email if you've added one.
- An emailed code is 6 digits, works once, for 10 minutes and 5 tries, and only in the browser that asked for it. Only hashes are stored. For signing in, one address can be asked for 3 times in 15 minutes and 8 times a day from one place, and 15 a day in all, so a stranger can't easily use up somebody else's. For signing up and adding an address, one address is sent at most 5 a day, whoever asks. One place can ask 15 times in 15 minutes and 20 a day. Someone signed out gets the same answer whether or not an address has an account, and signing up sends every address the same email: only typing its code says whether there's an account. (Enough wrong passwords do show that an address and a username belong together, to somebody who had both already.) An address is saved to an account only once its code has been typed, and adding one takes the password or a code used in the last 10 minutes.
- One person can try 20 wrong join codes in 15 minutes. Once a game has started or is full, its code shows nothing about it.
- Accounts have limits far above ordinary use (`src/lib/server/limits.ts`): 10 unfinished games started (whoever hosts them now), 5 playtest tables, 20 new tables a day (rematches included) and 20 live streams. There can be 30 new accounts a day, 10 of them from one address.
- Every page sends a small Content-Security-Policy (no plugins or `<base>`, forms post only to this site, and no other site can frame it), plus HSTS over https.
- Every admin change goes through one function (`act` in `src/lib/server/admin.ts`), which checks the sign-in, the role and a password given in the last 10 minutes inside the same transaction as the change, and records it. A backup, which changes nothing, checks the same things and is recorded too. Everyone else gets the 404 an unknown address gets.
- A switched-off or deleted account is refused where every sign-in, reset link and session is looked up, not route by route. Its open games are hung up at once, and a request it had half sent is refused when the rest arrives.
- `src/lib/server/routes.test.ts` asks every API route as everyone who shouldn't get an answer, and `npm run check:security` attacks the built site over HTTP. Both fail if a new route or page isn't in their list.
- A backup holds everything, so downloading one needs a site admin's password again. Backup files are in `.gitignore`: this repo is public.
- Redirects after sign-in only go to paths on this site.
- Profile photos are checked on the server, whatever the browser says they are. The format is worked out from the bytes and the file is parsed: JPEG or WebP only, no animation, at most 60 KB and a 32–512px square, so a tiny file can't claim to be huge. Each upload gets a new unguessable URL, served only to signed-in people with a sandboxing Content-Security-Policy.
