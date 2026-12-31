<!--
  The live page of every game but Hearts: the connection, your moves, the end of a hand, alerts, taunts and
  chat. The game itself comes as a kit (kit.ts). Hearts has its own copy of all this in Game.svelte, from before
  there were other games: a fix to the parts they share (stream, chat, taunts, alerts) belongs in both, until
  Hearts moves onto this one (ROADMAP.md, Phase 8).
-->
<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { fly } from '../../lib/motion';
  import type { ChatMessage } from '../../lib/chat';
  import { CHAT_BESIDE, type ChatControls, type ChatShow, lastChatId, mergeChat, newestEach, routeChat, unreadCount } from '../../lib/chat-client';
  import { type ChatBack, chatBack } from '../../lib/chat-back';
  import { clipToLength } from '../../lib/names';
  import { postJson } from '../../lib/post-json';
  import type { TauntShow } from '../../lib/taunt-client';
  import { dueHeld, hold, routeTaunt, sendOutcome } from '../../lib/taunt-route';
  import { TAUNT_COOLDOWN_MS, type TauntEvent, type TauntRequest, tauntById } from '../../lib/taunts';
  import type { GameAction, GameView } from '../../lib/types';
  import { SITE_NAME } from '../../lib/ui';
  import type { Kit, Round, TableUi } from './kit';
  import End from './End.svelte';
  import Result from './Result.svelte';
  import WaitingRoom from './WaitingRoom.svelte';

  let { initial, kit }: { initial: GameView; kit: Kit } = $props();

  // svelte-ignore state_referenced_locally
  let view = $state<GameView>(initial);
  let busy = $state(false);
  let connected = $state(true);
  let toast = $state<{ id: number; text: string } | null>(null);
  let resultOpen = $state(false);
  let notify = $state(false);

  // Tabs stay open for days and keep running old code after a deploy, so offer a refresh.
  // Never reload on our own, and if a move is on its way, wait for it to land first.
  let newVersion = $state(false);
  let reloadAsked = $state(false);
  $effect(() => {
    if (reloadAsked && !busy) location.reload();
  });

  const seenKey = $derived(`hearts:seen-hand:${view.id}`);
  // "Your turn" (tab title, alerts) means the table is waiting on you. The server says so, leaving out
  // seats it's about to play itself (a cat sitting in for you, or a move with nothing to decide).
  const myTurn = $derived(!!view.yourTurn);

  // The move timer's deadline on this device's clock. Set only when a server view arrives, so a
  // locally predicted view can't re-anchor it with a stale "time left".
  const deadlineOf = (v: GameView) => (v.moveClock ? Date.now() + v.moveClock.endsIn : null);
  // svelte-ignore state_referenced_locally
  let clockEndsAt = $state<number | null>(deadlineOf(initial));

  function showToast(text: string) {
    const id = Date.now();
    toast = { id, text };
    setTimeout(() => {
      if (toast?.id === id) toast = null;
    }, 3800);
  }

  /**
   * While your own move is on its way, the version the guess was built on. Live updates at that
   * version (e.g. someone's online dot changing) would put your card back in your hand, so skip them.
   */
  let pendingBase: number | null = null;

  function apply(next: GameView | null) {
    if (!next) return;
    if (pendingBase !== null && next.version <= pendingBase) return;
    if (next.version >= view.version) {
      const before = view;
      view = next;
      clockEndsAt = deadlineOf(next);
      const round = next.round;
      if (round && round.number > (before.round?.number ?? 0)) handEnded(round, kit.finish(before, round));
    }
  }

  async function act(action: GameAction): Promise<boolean> {
    busy = true;
    // Your own move shows at once; the server's answer (or the next live update) replaces the guess.
    const guess = action.type === 'move' ? kit.predict(view, action.move) : null;
    if (guess) {
      pendingBase = view.version;
      view = guess;
      // The next player's clock starts on the server; wait for its real deadline.
      clockEndsAt = null;
    }
    try {
      const { ok, status, data } = await postJson(`/api/games/${view.id}/action`, action);
      pendingBase = null;
      if (!status) {
        // Timed out or offline. The move may or may not have landed, so ask the server.
        showToast('Network hiccup — please try again.');
        refresh();
        return false;
      }
      if (!ok) {
        showToast(data.error ?? 'Something went wrong.');
        if (guess) refresh();
        return false;
      }
      apply(data);
      return true;
    } finally {
      busy = false;
    }
  }

  // Off a game you can no longer open (left, removed, deleted, signed out), the page replaces its own history
  // entry rather than adding one, so back doesn't bounce off it: twice over with chat's entry (chat-back.ts).
  let leaving = false;
  async function leave() {
    leaving = true;
    if (await act({ type: 'leave' })) location.replace('/games?notice=left');
    else leaving = false;
  }

  async function refresh() {
    try {
      const res = await fetch(`/api/games/${view.id}/state`, { cache: 'no-store' });
      if (res.ok) apply(await res.json());
      else if (res.status === 404 || res.status === 401) location.replace('/games');
    } catch {
      /* offline; SSE will retry */
    }
  }

  // ----- The end of a hand
  // Watched live: the finished board stays up for a moment, then the result. On a page load or reconnect it
  // goes straight to the result. A tap anywhere skips ahead. Each result opens once per device (remembered in
  // memory too, in case storage is blocked).
  let seenInMemory = 0;
  function seen(): number {
    try {
      return Math.max(seenInMemory, Number(localStorage.getItem(seenKey) ?? 0));
    } catch {
      return seenInMemory;
    }
  }
  /** Save something for this device. Storage can be blocked or full, which is never worth an error. */
  function remember(key: string, value: number | string) {
    try {
      localStorage.setItem(key, String(value));
    } catch {}
  }

  /** The finished board while it's held on the felt. The next hand is already dealt (or the game is over) underneath. */
  let ending = $state.raw<{ round: Round; held: GameView } | null>(null);
  let endingTimer: ReturnType<typeof setTimeout> | undefined;
  /** A hand ended while the tab was hidden; it plays as a page load when the tab is back. */
  let endedHidden = false;

  function handEnded(round: Round, held: GameView | null) {
    // Out of sight, or under a chat sheet: it plays as a page load once it's back in view.
    if (document.visibilityState === 'hidden' || chatCovers) {
      endedHidden = true;
      return;
    }
    clearTimeout(endingTimer);
    resultOpen = false;
    resultWaiting = false;
    if (held) {
      ending = { round, held };
      endingTimer = setTimeout(endHand, kit.holdMs);
    } else {
      ending = null;
      if (round.number > seen()) resultWaiting = true;
    }
  }

  /** The last step (or a skip straight to it): the result, unless this device has already seen it. */
  function endHand() {
    if (!ending) return;
    clearTimeout(endingTimer);
    const { round } = ending;
    ending = null;
    if (round.number > seen()) resultWaiting = true;
  }

  /**
   * The result is due. Beside the chat panel on a wide screen, it waits while you're typing a message, so
   * the end of a hand never takes over mid-sentence, and opens a moment after you send it or look away.
   */
  let resultWaiting = $state(false);
  $effect(() => {
    if (!resultWaiting || chatTyping) return;
    const show = () => {
      resultWaiting = false;
      resultOpen = true;
    };
    const t = chatOpen ? setTimeout(show, 400) : (show(), undefined);
    return () => clearTimeout(t);
  });

  // The tap that skips does nothing else, so it can't also play something or land on the result's backdrop.
  // Typing in the chat, or opening it, never skips: a space or Enter there is part of a message.
  function skipEnding(e: Event) {
    if (!ending || (e.target as Element | null)?.closest?.('[data-chat]')) return;
    e.preventDefault();
    e.stopPropagation();
    endHand();
  }

  // After a game's last hand, the felt stays up until the hand end has played.
  const tableView = $derived(ending ? ending.held : view.status === 'active' && view.board ? view : null);

  function closeResult() {
    resultOpen = false;
    resultWaiting = false;
    seenInMemory = view.round?.number ?? 0;
    remember(seenKey, seenInMemory);
  }

  // ----- Taunts: emotes and throws (src/lib/taunts.ts), during play only. They come over the live stream as
  // their own event, never as a game update, and the table draws them (TauntLayer.svelte).
  let tauntFeed = $state.raw<TauntShow[]>([]);
  /** When you may taunt again, on this device's clock. The server keeps the real cooldown. */
  let tauntCooldown = $state(0);
  let tauntsShown = 0;
  /** Taunts that arrived during the end of a hand or its result: they play afterwards, if still fresh. */
  let heldTaunts: { ev: TauntEvent; at: number }[] = [];
  /** This tab's own sends, by client id, so their echoes are skipped (they played when tapped). */
  const sentTaunts = new Set<string>();
  let tabId = '';
  let sends = 0;
  let tipped = false;

  function showTaunt(ev: TauntEvent) {
    const at = Date.now();
    tauntFeed = [...tauntFeed.filter((s) => at - s.at < 5000), { ...ev, id: ++tauntsShown, at }].slice(-6);
  }

  /** Once per device, the first time the table actually draws someone else's taunt. */
  function tauntShown(from: number) {
    if (from === view.me.userId || tipped) return;
    tipped = true;
    try {
      if (localStorage.getItem('hearts:taunt-tip')) return;
    } catch {}
    remember('hearts:taunt-tip', 1);
    showToast('Tap any avatar to send one back.');
  }

  function onTaunt(ev: TauntEvent) {
    const { route, cooldown } = routeTaunt(ev, {
      status: view.status,
      players: view.players,
      me: view.me.userId,
      hidden: document.hidden,
      holding: !!ending || resultOpen || resultWaiting || chatCovers,
      sent: sentTaunts,
    });
    if (cooldown) tauntCooldown = Math.max(tauntCooldown, Date.now() + TAUNT_COOLDOWN_MS);
    if (route === 'hold') heldTaunts = hold(heldTaunts, { ev, at: Date.now() });
    else if (route === 'show') showTaunt(ev);
  }

  $effect(() => {
    if (ending || resultOpen || resultWaiting || chatCovers) return;
    untrack(() => {
      const due = dueHeld(heldTaunts, Date.now(), { status: view.status, hidden: document.hidden });
      heldTaunts = [];
      due.forEach((h) => showTaunt(h.ev));
    });
  });

  /** Shows at once (ground rule 1) and never holds up the cards: it doesn't go through act(). */
  function sendTaunt(taunt: string, to: number | null) {
    const sentAt = Date.now();
    if (!tauntById(taunt) || sentAt < tauntCooldown) return;
    // Not crypto.randomUUID, which plain http (a phone on the LAN) doesn't have.
    tabId ||= crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
    const cid = `${tabId}.${++sends}`;
    sentTaunts.add(cid);
    const before = tauntCooldown;
    tauntCooldown = sentAt + TAUNT_COOLDOWN_MS;
    showTaunt({ taunt, from: view.me.userId, to, cid });
    const body: TauntRequest = { taunt, to, cid };
    postJson(`/api/games/${view.id}/taunt`, body).then((res) => {
      const { until, forget, toast } = sendOutcome(res, before, Date.now());
      if (until !== null) tauntCooldown = until;
      if (forget) sentTaunts.delete(cid);
      if (toast) showToast(toast);
    });
  }

  // ----- Chat (src/lib/chat.ts): the game's own, open in the waiting room, at the table and on the end screen.
  // History comes from its own endpoint and new messages over the live stream as their own event, never as
  // a game update. The sheet, and sending, load the first time it's opened.
  let chat = $state.raw<readonly ChatMessage[]>([]);
  let chatOpen = $state(false);
  /** What's typed and not yet sent, kept while the sheet is closed. */
  let chatDraft = $state('');
  /** The box you type in has focus (the sheet says so). */
  let chatFocus = $state(false);
  /** Per device: the chat previews (on avatars, or a note off the table) are switched off. The count and the sheet stay. */
  let chatMuted = $state(false);
  /** Per device: the newest message read here. */
  let chatRead = $state(0);
  /** The server's clock less this device's, so messages go at 24 hours even on a device whose clock is off. */
  let chatSkew = 0;
  /** Wide enough for chat to open beside the table (over the standings) rather than over it. */
  let wideScreen = $state(false);
  // The sheet's code, fetched the first time chat is opened (or the button is first touched).
  type ChatSheetModule = typeof import('../game/ChatSheet.svelte');
  let chatSheet: Promise<unknown> | undefined;
  let ChatSheet = $state.raw<ChatSheetModule['default'] | null>(null);
  /**
   * The sheet is drawn over the screen (not just asked for): the end of a hand waits for it to go, and plays
   * then. Only the table keeps room beside it (the standings column); the waiting room and the end screen
   * would lose their buttons under a panel, so there it covers, with a backdrop, on any screen.
   */
  const chatCovers = $derived(chatOpen && !!ChatSheet && !(wideScreen && !!tableView));
  /** Typing in the panel beside the table: the hand result waits until the message is sent or you look away. */
  const chatTyping = $derived(chatOpen && !chatCovers && chatFocus && !!chatDraft.trim());
  const chatReadKey = $derived(`hearts:chat-read:${view.id}`);
  const chatUnread = $derived(unreadCount(chat, view.me.userId, chatRead));
  /** Previews for the table to draw on avatars, newest last. */
  let chatFeed = $state.raw<ChatShow[]>([]);
  let previews = 0;
  let heldChat: { m: ChatMessage; at: number }[] = [];
  /** How far down the page was when a sheet over the table opened, to go back to when it closes. */
  let scrollBefore: number | null = null;
  /** Open chat's history entry, so back closes it (src/lib/chat-back.ts). Set up on mount. */
  let chatHistory: ChatBack | undefined;

  const loadChat = () =>
    (chatSheet ??= import('../game/ChatSheet.svelte').then(
      (m) => (ChatSheet = m.default),
      () => {
        // Offline for a moment, or an old tab whose chunks went with a deploy (the stream's build event then
        // shows the New version pill). Either way the next tap tries again.
        chatSheet = undefined;
        if (chatOpen) {
          closeChat();
          showToast('Chat didn’t load. Check your connection and tap it again.');
        }
      },
    ));

  function openChat() {
    loadChat();
    if (chatOpen) return;
    chatOpen = true;
    chatHistory?.opened();
    // Insurance against anything the stream missed; its reconnects ask too.
    syncChat();
  }

  function closeChat() {
    if (!chatOpen) return;
    chatOpen = false;
    chatFocus = false;
    // Now, not on the next tick, so taunts held for chat don't play before the hand end they belong after.
    setCovering(false);
    chatHistory?.closed();
  }

  /**
   * Whether chat is covering the table, so the end of a hand is held. It starts once the sheet is actually
   * drawn over it (opened, or a tablet turned upright with chat open) and ends when chat closes or the screen
   * turns wide enough for chat to sit beside the table.
   */
  let covering = false;
  function setCovering(on: boolean) {
    if (on === covering) return;
    covering = on;
    if (on) {
      scrollBefore = window.scrollY;
      // The end of a hand would play unseen under the sheet: it stops, and plays as on a page load once the
      // sheet is out of the way.
      if (ending || resultWaiting || resultOpen) {
        clearTimeout(endingTimer);
        ending = null;
        resultWaiting = false;
        resultOpen = false;
        endedHidden = true;
      }
      return;
    }
    if (!chatOpen && scrollBefore !== null) {
      // A phone may have scrolled the page to the box you typed in. Back to where it was; sideways, the
      // table centres itself again (Frame.svelte).
      window.scrollTo(0, scrollBefore);
      window.dispatchEvent(new Event('hearts:refit'));
    }
    scrollBefore = null;
    if (endedHidden && view.round && document.visibilityState === 'visible') {
      endedHidden = false;
      handEnded(view.round, null);
    }
  }
  $effect(() => {
    const on = chatCovers;
    untrack(() => setCovering(on));
  });

  function addChat(incoming: readonly ChatMessage[]) {
    if (incoming.length) chat = mergeChat(chat, incoming, Date.now() + chatSkew);
  }

  /**
   * Everything newer than what this tab holds, a page at a time: the stream doesn't replay what a tab missed.
   * One at a time; asked again meanwhile, it goes once more when done. Failures wait for the next reconnect:
   * a deploy's 502, or an older server with no chat. Being removed is the live stream's business, not this.
   */
  let syncing = false;
  let syncAgain = false;
  /**
   * The newest id history has answered with. Only history moves it, never the stream or your own send: a
   * message you send while the stream is down mustn't hide the ones others sent meanwhile.
   */
  let chatSynced = 0;
  async function syncChat() {
    if (syncing) {
      syncAgain = true;
      return;
    }
    syncing = true;
    try {
      for (let page = 0; page < 20; page++) {
        const after = chatSynced;
        const res = await fetch(`/api/games/${view.id}/chat?after=${after}`, { cache: 'no-store' });
        if (!res.ok) break;
        const data = await res.json();
        if (!Array.isArray(data?.messages)) break;
        if (typeof data.now === 'number') chatSkew = data.now - Date.now();
        addChat(data.messages);
        // Oldest first either way, so the last is the newest.
        chatSynced = Math.max(chatSynced, data.messages.at(-1)?.id ?? 0);
        // From nothing, the newest page is enough. From an id, keep going until caught up.
        if (!after || !data.more || !data.messages.length) break;
      }
    } catch {
      /* offline; the next reconnect asks again */
    } finally {
      syncing = false;
      if (syncAgain) {
        syncAgain = false;
        syncChat();
      }
    }
  }

  function showPreview(m: ChatMessage) {
    const at = Date.now();
    chatFeed = [...chatFeed.filter((s) => at - s.at < 8000), { id: ++previews, from: m.from, text: m.text, at }].slice(-6);
  }

  /** Cut short for a note: a 32-character name and 280 characters won't fit in one. */
  const clip = (text: string, units: number) => (text.length > units ? `${clipToLength(text, units - 1)}…` : text);

  function onChat(m: ChatMessage) {
    if (chat.some((x) => x.id === m.id)) return;
    addChat([m]);
    const route = routeChat(m, {
      status: view.status,
      players: view.players,
      me: view.me.userId,
      muted: chatMuted,
      open: chatOpen,
      hidden: document.hidden,
      holding: !!ending || resultOpen || resultWaiting,
    });
    if (route === 'hold') heldChat = hold(heldChat, { m, at: Date.now() });
    else if (route === 'show') showPreview(m);
    else if (route === 'toast') noteChat(m);
  }

  /** A short note off the table (the waiting room, the end screen), which has no avatars to put a preview on. */
  const noteChat = (m: ChatMessage) => showToast(`💬 ${clip(m.name, 20)}: ${clip(m.text, 70)}`);

  // Held previews play once the end of the hand and its result have cleared, if they're still fresh: on the
  // table's avatars, or after a game's last hand, as notes on the end screen.
  $effect(() => {
    if (ending || resultOpen || resultWaiting || chatCovers) return;
    untrack(() => {
      const atTable = view.status === 'active';
      const due = newestEach(dueHeld(heldChat, Date.now(), { status: 'active', hidden: document.hidden }));
      heldChat = [];
      if (chatMuted || chatOpen) return;
      for (const h of due) atTable ? showPreview(h.m) : noteChat(h.m);
    });
  });

  /** The sheet says what's been scrolled into view; only that counts as read. */
  function markChatRead(id: number) {
    if (id <= chatRead) return;
    chatRead = id;
    remember(chatReadKey, id);
  }

  function toggleChatMute() {
    chatMuted = !chatMuted;
    remember('hearts:chat-mute', chatMuted ? '1' : '0');
    if (chatMuted) chatFeed = [];
  }

  const chatControls = $derived<ChatControls>({
    unread: chatUnread,
    open: chatOpen,
    show: openChat,
    preload: loadChat,
    muted: chatMuted,
    toggleMute: toggleChatMute,
  });

  // Alerts go through a service worker (public/sw.js), because Android Chrome won't let a page
  // construct a Notification. Every page also registers it (Layout.astro) so the site can be installed;
  // registering again here is harmless and gives us the registration to show alerts with.
  let alertWorker: Promise<ServiceWorkerRegistration | null> | null = null;
  function registerAlertWorker(): Promise<ServiceWorkerRegistration | null> {
    try {
      if (!('serviceWorker' in navigator)) return Promise.resolve(null);
      return (alertWorker ??= navigator.serviceWorker.register('/sw.js').catch(() => {
        alertWorker = null; // try again next time
        return null;
      }));
    } catch {
      // Some privacy modes throw here instead of rejecting, and this runs inside an effect.
      return Promise.resolve(null);
    }
  }
  $effect(() => {
    if (notify) registerAlertWorker();
  });

  async function showTurnAlert() {
    const title = `Your turn in ${view.name}`;
    // renotify: buzz again even if the last alert for this game is still in the tray.
    const options = {
      body: kit.alert,
      icon: '/icons/icon-192.png',
      tag: view.id,
      renotify: true,
      data: { url: `/games/${view.id}` },
    };
    try {
      // The worker activates moments after registering, long before your turn comes round.
      const reg = await registerAlertWorker();
      if (reg?.active) return await reg.showNotification(title, options);
    } catch {
      /* fall back to a page notification */
    }
    try {
      const n = new Notification(title, options);
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch {
      /* no way to alert on this browser */
    }
  }

  // Tab title + optional notification when it becomes your turn.
  let wasMyTurn = false;
  $effect(() => {
    document.title = `${myTurn ? '● Your turn · ' : ''}${view.name} · ${SITE_NAME}`;
    try {
      if (myTurn && !wasMyTurn && notify && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        showTurnAlert();
      }
    } catch {
      /* an alert is never worth breaking the page over */
    }
    wasMyTurn = myTurn;
  });

  async function toggleNotify() {
    if (!('Notification' in window)) return showToast('This browser does not support notifications.');
    if (!notify && Notification.permission !== 'granted') {
      const p = await Notification.requestPermission();
      if (p !== 'granted') return showToast('Notifications are blocked for this site.');
    }
    notify = !notify;
    remember('hearts:notify', notify ? '1' : '0');
  }

  onMount(() => {
    try {
      notify = localStorage.getItem('hearts:notify') === '1' && Notification.permission === 'granted';
    } catch {}
    try {
      chatMuted = localStorage.getItem('hearts:chat-mute') === '1';
      chatRead = Number(localStorage.getItem(chatReadKey)) || 0;
    } catch {}
    // Read in another tab on this device: the count here goes down too.
    const onStorage = (e: StorageEvent) => {
      if (e.key === chatReadKey) chatRead = Math.max(chatRead, Number(e.newValue) || 0);
      else if (e.key === 'hearts:chat-mute') chatMuted = e.newValue === '1';
    };
    window.addEventListener('storage', onStorage);
    const beside = matchMedia(CHAT_BESIDE);
    const onBeside = () => (wideScreen = beside.matches);
    onBeside();
    beside.addEventListener('change', onBeside);
    chatHistory = chatBack(() => chatOpen, openChat, closeChat);

    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;
    const connect = () => {
      clearTimeout(retryTimer);
      es?.close();
      const source = new EventSource(`/api/games/${view.id}/events`);
      es = source;
      source.addEventListener('open', () => {
        connected = true;
        retries = 0;
        // On page load and after every drop: the stream only carries what's said from now on.
        syncChat();
      });
      source.addEventListener('error', () => {
        connected = false;
        // Browsers retry a dropped stream on their own, but give up for good after an error
        // response (like a 502 while the server restarts for a deploy). Keep trying ourselves.
        if (source.readyState === EventSource.CLOSED && es === source) {
          const delay = Math.min(30_000, 1000 * 2 ** retries++);
          retryTimer = setTimeout(() => {
            refresh();
            connect();
          }, delay);
        }
      });
      source.addEventListener('state', (e) => {
        connected = true;
        apply(JSON.parse((e as MessageEvent).data));
      });
      // Each new stream says which build the server is running; a deploy shows up here on reconnect.
      source.addEventListener('build', (e) => {
        try {
          newVersion = JSON.parse((e as MessageEvent).data) !== __BUILD_ID__;
        } catch {}
      });
      source.addEventListener('removed', () => {
        if (!leaving) location.replace('/games?notice=removed');
      });
      source.addEventListener('deleted', () => location.replace('/games?notice=deleted'));
      source.addEventListener('taunt', (e) => {
        try {
          onTaunt(JSON.parse((e as MessageEvent).data));
        } catch {}
      });
      source.addEventListener('chat', (e) => {
        try {
          onChat(JSON.parse((e as MessageEvent).data));
        } catch {}
      });
    };
    connect();

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      // A stream that's down asks when it's back up.
      if (es?.readyState === EventSource.OPEN) syncChat();
      if (endedHidden && view.round) {
        endedHidden = false;
        handEnded(view.round, null);
      }
      if (!es || es.readyState === EventSource.CLOSED) connect();
      refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    // Opening the page, the last hand's result shows once.
    if (view.round) handEnded(view.round, null);
    return () => {
      clearTimeout(endingTimer);
      clearTimeout(retryTimer);
      es?.close();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('storage', onStorage);
      beside.removeEventListener('change', onBeside);
      chatHistory?.stop();
    };
  });

  const ui = $derived<TableUi | null>(
    tableView && {
      view: tableView,
      act,
      // A held board is a picture of the past: nothing on it can be played.
      busy: busy || !!ending,
      ended: ending?.round ?? null,
      notify,
      toggleNotify,
      clockEndsAt: ending ? null : clockEndsAt,
      onShowResult: () => (resultOpen = true),
      tauntFeed,
      tauntCooldown,
      sendTaunt,
      tauntShown,
      chat: chatControls,
      chatFeed,
    },
  );
  const Table = $derived(kit.Table);
</script>

{#if !connected}
  <div class="conn" class:at-table={!!tableView} transition:fly={{ y: -10, duration: 200 }}>Reconnecting…</div>
{/if}

{#if newVersion && connected}
  <button class="new-version" class:at-table={!!tableView} disabled={reloadAsked} onclick={() => (reloadAsked = true)}>
    {reloadAsked ? 'Refreshing…' : 'New version · tap to refresh'}
  </button>
{/if}

<svelte:window onclickcapture={skipEnding} onkeydowncapture={(e) => (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') && skipEnding(e)} />

<!-- While chat covers the screen, nothing behind it can be reached by keyboard or tapped. -->
<div class="screen" inert={chatCovers}>
{#if view.kind === null}
  <!-- Made by a newer version of the site than this one (a release that was taken back, say). -->
  <div class="container page"><p class="panel panel-pad muted">This game needs a newer version of the site. It’s safe, and it’ll be back.</p></div>
{:else if view.status === 'lobby'}
  <WaitingRoom {view} {act} {leave} {busy} chat={chatControls} />
{:else if ui}
  <Table {ui} />
{:else}
  <End {view} {act} {busy} onShowResult={() => (resultOpen = true)} chat={chatControls} />
{/if}
</div>

<!-- Outside every screen, so it lasts from the waiting room through the table to the end screen. -->
{#if chatOpen && ChatSheet}
  <ChatSheet
    gameId={view.id}
    messages={chat}
    me={view.me.userId}
    bind:draft={chatDraft}
    covers={chatCovers}
    muted={chatMuted}
    toggleMute={toggleChatMute}
    received={(m: ChatMessage) => addChat([m])}
    markRead={markChatRead}
    close={closeChat}
    onfocus={(f: boolean) => (chatFocus = f)}
    {connected}
    yourTurn={myTurn}
    {clockEndsAt}
  />
{/if}

{#if resultOpen && view.round}
  <Result {view} round={view.round} Details={kit.Result} onclose={closeResult} />
{/if}

{#if toast}
  {#key toast.id}
    <div class="toast" role="status" transition:fly={{ y: 16, duration: 220 }}>{toast.text}</div>
  {/key}
{/if}

<style>
  .screen {
    display: contents;
  }

  .toast {
    position: fixed;
    left: 50%;
    bottom: calc(28px + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    z-index: 100;
    max-width: calc(100vw - 32px);
    padding: 12px 18px;
    border-radius: 12px;
    background: #2a1218;
    border: 1px solid rgb(240 71 91 / 0.4);
    color: #ffd0d6;
    font-size: 14px;
    font-weight: 500;
    box-shadow: var(--shadow-lg);
    /* Just words: taps go through to the hand or felt beneath (a tip can show up mid-play, unasked). */
    pointer-events: none;
    /* A message's long word wraps rather than running off the screen. */
    overflow-wrap: anywhere;
  }

  /* The sticky header grows by the top safe-area inset in a home-screen app, so these pills move down with it. */
  /* Just words, so a tap goes through to the chat button beneath. */
  .conn {
    pointer-events: none;
    position: fixed;
    top: calc(72px + env(safe-area-inset-top, 0px));
    left: 50%;
    transform: translateX(-50%);
    z-index: 60;
    padding: 6px 14px;
    border-radius: 99px;
    font-size: 13px;
    font-weight: 600;
    background: var(--gold-soft);
    color: var(--gold);
    border: 1px solid rgb(242 196 109 / 0.3);
  }

  /* Takes the reconnecting pill's spot, which is free whenever we're connected. No animation. */
  .new-version {
    position: fixed;
    top: calc(72px + env(safe-area-inset-top, 0px));
    left: 50%;
    transform: translateX(-50%);
    z-index: 60;
    max-width: calc(100vw - 32px);
    padding: 7px 14px;
    border-radius: 99px;
    border: 1px solid var(--border-strong);
    background: var(--surface-3);
    color: var(--text);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
    touch-action: manipulation;
    box-shadow: var(--shadow);
  }

  .new-version:hover:not(:disabled) {
    border-color: rgb(var(--hi) / 0.25);
  }

  .new-version:disabled {
    cursor: progress;
    color: var(--muted);
  }

  .new-version:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 2px;
  }

  /* A phone on its side at the table (Frame.svelte): the header has scrolled away and the table fills the
     screen, so the pills sit in its top-right corner, over the chips rather than the trick, and narrow
     enough to clear the top seats. A toast sits above the hand, and taps go through it to the felt. Keep in
     step with SIDEWAYS in src/lib/phones.ts; src/lib/phones.test.ts checks. */
  @media (orientation: landscape) and (max-height: 500px) and (min-width: 540px) {
    .conn.at-table,
    .new-version.at-table {
      top: calc(6px + env(safe-area-inset-top, 0px));
      left: auto;
      right: max(20px, env(safe-area-inset-right, 0px));
      max-width: calc(50% - 184px);
      transform: none;
    }

    .toast {
      bottom: calc(84px + env(safe-area-inset-bottom, 0px));
    }
  }
</style>
