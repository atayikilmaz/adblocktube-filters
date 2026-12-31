// YouTube end-of-video behaviour from the app's settings (window.__abtConfig):
// - autoplayNext off: cancel YouTube's "Up next" countdown.
// - skipAutoplayDelay on: start the next video right away instead of waiting out the countdown.
// Matches controls by role and label rather than class names, since YouTube renames classes often.
(() => {
  const config = () => window.__abtConfig || {};
  // History keeps its Shorts with Block Shorts on (youtube.css): the page says when it is History.
  const markHistory = () => document.documentElement.toggleAttribute('data-abt-history', location.pathname.startsWith('/feed/history'));
  markHistory();
  // Block Shorts: whatever holds only Shorts (a shelf, a grid, a single Short among videos) is marked and hidden
  // (youtube.css, [data-abt-shorts]), whatever YouTube calls it this week. Walked up from each Short's link to the
  // largest box around it that holds no ordinary video, short of the feed's own list.
  const FEED = /^(LAZY-LIST|YTM-SECTION-LIST-RENDERER|YTM-RICH-GRID-RENDERER|YTM-BROWSE|YTM-SEARCH|YTM-APP|BODY|HTML)$/;
  const SHORT = 'a[href*="/shorts/"], ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, ytm-reel-item-renderer';
  const hideShorts = () => {
    const root = document.documentElement;
    if (!root.classList.contains('abt-no-shorts') || root.hasAttribute('data-abt-history')
      || location.pathname.startsWith('/shorts')) return;
    for (const el of document.querySelectorAll(SHORT)) {
      if (el.closest('[data-abt-shorts]')) continue;
      let box = el;
      let depth = 0;
      while (box.parentElement && !FEED.test(box.parentElement.tagName) && depth < 10
        && !box.parentElement.querySelector('a[href*="/watch"]')) {
        box = box.parentElement;
        depth += 1;
      }
      // Only a box that sits in a feed list: never the page itself.
      if (box.parentElement && FEED.test(box.parentElement.tagName) || box.parentElement.querySelector('a[href*="/watch"]')) {
        box.setAttribute('data-abt-shorts', '');
      }
    }
  };
  // Hide Community Posts: a channel's posts, wherever they sit in a feed, are hidden (youtube.css); whatever holds
  // only posts (a "Latest posts" shelf) is marked and hidden too, walked up from each post as for Shorts. A post
  // whose renderer YouTube renamed is still found by its link (/post/<id>), but only as a whole feed item. A
  // channel's Posts tab and a post opened on its own keep them (data-abt-posts-page); a video's page is left alone
  // (a description can link a post, and its box held the description).
  const POST = 'ytm-backstage-post-thread-renderer, ytm-backstage-post-renderer, ytm-post-renderer, ytm-shared-post-renderer, yt-shared-post-renderer';
  const POST_ITEM = 'ytm-rich-item-renderer, ytm-rich-section-renderer';
  // Where a link to a post isn't a post: notifications, comments, descriptions, a channel's header and About.
  const NOT_POST = 'ytm-notification-renderer, ytm-comment-thread-renderer, ytm-comment-renderer, ' +
    'ytm-engagement-panel-section-list-renderer, ytm-expandable-video-description-body-renderer, ' +
    'ytm-structured-description-content-renderer, ytm-profile-page-header-renderer, ytm-c4-tabbed-header-renderer, ' +
    'ytm-about-channel-renderer';
  const markPostsPage = () => {
    const root = document.documentElement;
    const isChannelPosts = /\/(posts|community)\/?$/.test(location.pathname);
    const isSinglePost = location.pathname.startsWith('/post/')
      || (isChannelPosts && /[?&]lb=/.test(location.search));
    root.toggleAttribute('data-abt-posts-page', isSinglePost || isChannelPosts);
    root.toggleAttribute('data-abt-post-detail', isSinglePost);
  };
  markPostsPage();
  const markPlayablesPage = () => {
    document.documentElement.toggleAttribute('data-abt-playables-page', location.pathname.startsWith('/playables'));
  };
  markPlayablesPage();
  // A video in the box that isn't a post's own attachment.
  const holdsVideo = (el) => [...el.querySelectorAll('a[href*="/watch"], a[href*="/shorts/"]')].some((a) => !a.closest(POST));
  // Anything else worth keeping: a video, a playlist or a channel that isn't part of a post.
  const holdsOther = (el) => [...el.querySelectorAll('a[href*="/watch"], a[href*="/shorts/"], a[href*="/playlist"], ' +
    'a[href^="/@"], a[href^="/channel/"]')].some((a) => !a.closest(POST));
  const PLAYABLE = 'mini-game-card-view-model, ytm-mini-game-card-view-model, ytm-game-card-renderer, a[href^="/playables"], a[href*="/playables?"]';
  const PLAYABLE_SHELF = 'ytm-rich-section-renderer, grid-shelf-view-model, ytm-item-section-renderer, ytm-rich-item-renderer';
  const objectHasPlayables = (node, depth = 0, budget = { left: 300 }) => {
    if (!node || typeof node !== 'object' || depth > 8 || budget.left-- <= 0) return false;
    if (typeof Node !== 'undefined' && node instanceof Node) return false;
    if (node.miniGameCardViewModel || node.gameCardRenderer) return true;
    const meta = node.webCommandMetadata;
    if (meta && typeof meta.url === 'string' && /^\/playables(?:$|[/?#])/.test(meta.url)) return true;
    const browse = node.browseEndpoint;
    if (browse && (browse.browseId === 'FEplayables' || (typeof browse.canonicalBaseUrl === 'string' && /^\/playables(?:$|[/?#])/.test(browse.canonicalBaseUrl)))) {
      return true;
    }
    for (const key of Object.keys(node)) {
      if (objectHasPlayables(node[key], depth + 1, budget)) return true;
    }
    return false;
  };
  const dataOf = (el) => {
    if (!el) return null;
    if (el.data && typeof el.data === 'object') return el.data;
    if (el.__data && typeof el.__data === 'object') {
      return el.__data.data && typeof el.__data.data === 'object' ? el.__data.data : el.__data;
    }
    return null;
  };
  const hidePlayables = () => {
    const root = document.documentElement;
    for (const box of document.querySelectorAll('[data-abt-playable]')) {
      if (!root.classList.contains('abt-no-playables') || root.hasAttribute('data-abt-playables-page')
        || holdsVideo(box) || (!box.matches(PLAYABLE) && !box.querySelector(PLAYABLE) && !objectHasPlayables(dataOf(box)))) {
        box.removeAttribute('data-abt-playable');
      }
    }
    if (!root.classList.contains('abt-no-playables') || root.hasAttribute('data-abt-playables-page')
      || /^\/(watch|shorts)/.test(location.pathname)) return;
    for (const el of document.querySelectorAll(PLAYABLE)) {
      if (el.closest('[data-abt-playable]')) continue;
      let box = el;
      let depth = 0;
      while (box.parentElement && !FEED.test(box.parentElement.tagName) && depth < 10
        && !holdsVideo(box.parentElement)) {
        box = box.parentElement;
        depth += 1;
      }
      if (box.parentElement && (FEED.test(box.parentElement.tagName) || holdsVideo(box.parentElement))) {
        box.setAttribute('data-abt-playable', '');
      }
    }
    for (const shelf of document.querySelectorAll(PLAYABLE_SHELF)) {
      if (shelf.hasAttribute('data-abt-playable') || shelf.closest('[data-abt-playable]') || holdsVideo(shelf)) continue;
      if (objectHasPlayables(dataOf(shelf))) shelf.setAttribute('data-abt-playable', '');
    }
  };
  const hidePosts = () => {
    const root = document.documentElement;
    // A box marked before that no longer holds only a post (the page reuses its boxes) is shown again.
    for (const box of document.querySelectorAll('[data-abt-post]')) {
      if (!box.matches(POST) && !box.querySelector(`${POST}, a[href^="/post/"]`) || holdsVideo(box)) box.removeAttribute('data-abt-post');
    }
    if (!root.classList.contains('abt-no-posts') || root.hasAttribute('data-abt-posts-page')
      || /^\/(watch|shorts)/.test(location.pathname)) return;
    for (const el of document.querySelectorAll(POST)) {
      if (el.closest(`[data-abt-post], ${NOT_POST}`)) continue;
      // The outermost post around it: a thread holds its post.
      let box = el;
      for (let up = el.parentElement?.closest(POST); up; up = up.parentElement?.closest(POST)) box = up;
      let depth = 0;
      while (box.parentElement && !FEED.test(box.parentElement.tagName) && depth < 10 && !holdsOther(box.parentElement)) {
        box = box.parentElement;
        depth += 1;
      }
      if (box.parentElement && (FEED.test(box.parentElement.tagName) || holdsOther(box.parentElement))) {
        box.setAttribute('data-abt-post', '');
      }
    }
    // A renamed post: the feed item around its link, when nothing else is in it.
    for (const link of document.querySelectorAll('a[href^="/post/"]')) {
      if (link.closest(`[data-abt-post], ${POST}, ${NOT_POST}`)) continue;
      const item = link.closest(POST_ITEM);
      if (item && !holdsVideo(item) && !item.querySelector('a[href*="/playlist"]')) item.setAttribute('data-abt-post', '');
    }
  };
  // The settings' page classes, held via a targeted <html> class observer (no 500 ms setInterval polling).
  let holdingClasses = false;
  let feedObserver = null;
  let feedObserverHost = null;
  let feedFilterTimer = null;
  const runFeedFilters = () => {
    feedFilterTimer = null;
    hideShorts();
    hidePosts();
    hidePlayables();
  };
  const scheduleFeedFilters = () => {
    if (feedFilterTimer) return;
    feedFilterTimer = setTimeout(runFeedFilters, 250);
  };
  const syncFeedObserver = () => {
    const root = document.documentElement;
    const needsShorts = root.classList.contains('abt-no-shorts') && !root.hasAttribute('data-abt-history')
      && !location.pathname.startsWith('/shorts');
    const needsPosts = root.classList.contains('abt-no-posts') && !root.hasAttribute('data-abt-posts-page')
      && !/^\/(watch|shorts)/.test(location.pathname);
    const needsPlayables = root.classList.contains('abt-no-playables') && !root.hasAttribute('data-abt-playables-page')
      && !/^\/(watch|shorts)/.test(location.pathname);
    if (!needsPosts && document.querySelector('[data-abt-post]')) hidePosts();
    if (!needsPlayables && document.querySelector('[data-abt-playable]')) hidePlayables();
    if (!needsShorts && !needsPosts && !needsPlayables) {
      if (feedObserver) { feedObserver.disconnect(); feedObserver = null; feedObserverHost = null; }
      clearTimeout(feedFilterTimer);
      feedFilterTimer = null;
      return;
    }
    const desiredHost = document.querySelector('ytm-app') || document.documentElement;
    if (!feedObserver || feedObserverHost !== desiredHost) {
      if (!feedObserver) {
        const SKIP_TARGET = /^(YTM-COMMENT-THREAD-RENDERER|YTM-COMMENT-RENDERER)$/;
        feedObserver = new MutationObserver((records) => {
          for (const record of records) {
            if (!record.addedNodes.length) continue;
            const target = record.target;
            if (target && target.nodeType === 1 && (target.id === 'movie_player' || SKIP_TARGET.test(target.tagName)
              || (target.closest && target.closest('#movie_player')))) continue;
            for (const node of record.addedNodes) {
              if (node.nodeType === 1) { scheduleFeedFilters(); return; }
            }
          }
        });
      } else {
        feedObserver.disconnect();
      }
      feedObserverHost = desiredHost;
      feedObserver.observe(desiredHost, { childList: true, subtree: true });
    }
    scheduleFeedFilters();
  };

  const holdClasses = () => {
    if (holdingClasses) return;
    holdingClasses = true;
    try {
      const c = window.__abtConfig || {};
      const root = document.documentElement;
      if ('hideRecommendations' in c && root.classList.contains('abt-no-recs') !== !!c.hideRecommendations) {
        root.classList.toggle('abt-no-recs', !!c.hideRecommendations);
      }
      if ('blockShorts' in c && root.classList.contains('abt-no-shorts') !== !!c.blockShorts) {
        root.classList.toggle('abt-no-shorts', !!c.blockShorts);
      }
      if ('hidePosts' in c && root.classList.contains('abt-no-posts') !== !!c.hidePosts) {
        root.classList.toggle('abt-no-posts', !!c.hidePosts);
      }
      if ('hidePlayables' in c && root.classList.contains('abt-no-playables') !== !!c.hidePlayables) {
        root.classList.toggle('abt-no-playables', !!c.hidePlayables);
      }
      if ('ambientMode' in c && root.classList.contains('abt-no-ambient') !== !c.ambientMode) {
        root.classList.toggle('abt-no-ambient', !c.ambientMode);
      }
    } finally {
      holdingClasses = false;
    }
    syncFeedObserver();
  };
  const onNav = () => {
    holdClasses();
    markHistory();
    markPostsPage();
    markPlayablesPage();
    syncFeedObserver();
  };
  new MutationObserver(holdClasses).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  for (const name of ['yt-navigate-finish', 'state-navigateend', 'yt-page-data-updated', 'popstate']) {
    window.addEventListener(name, onNav);
  }
  for (const name of ['pushState', 'replaceState']) {
    const orig = history[name];
    if (typeof orig === 'function') {
      history[name] = function (...args) {
        const result = orig.apply(this, args);
        queueMicrotask(onNav);
        return result;
      };
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onNav, { once: true });
  else onNav();
  const UP_NEXT_AREA = '[class*="autonav" i], [class*="endscreen" i], [class*="up-next" i], [class*="upnext" i]';
  const PLAY_NEXT = /^(play( next)?|next( video)?|play now)$/i;
  const CANCEL = /^(cancel|stop autoplay)$/i;

  const label = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim();
  const findButton = (pattern) => {
    for (const area of document.querySelectorAll(UP_NEXT_AREA)) {
      for (const el of area.querySelectorAll('button, a, [role="button"]')) {
        if (pattern.test(label(el)) && el.offsetParent !== null) return el;
      }
    }
    return null;
  };

  let endedFallbackTimer = null;
  const onEnded = (event) => {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement) || video.__abtDead || location.pathname !== '/watch') return;
    const { autoplayNext = true, skipAutoplayDelay = true, queueHasItems = false } = config();
    // With a queue, the app plays the next queued video; YouTube's own up-next is cancelled.
    const playYouTubesNext = autoplayNext && !queueHasItems;
    const endedURL = new URL(location.href);
    const endedID = endedURL.searchParams.get('v');
    const isPlaylist = !!endedURL.searchParams.get('list');
    clearTimeout(endedFallbackTimer);
    if (playYouTubesNext && (isPlaylist || skipAutoplayDelay)) {
      const waitMs = skipAutoplayDelay ? 1500 : 2500;
      endedFallbackTimer = setTimeout(() => {
        endedFallbackTimer = null;
        const nowID = new URLSearchParams(location.search).get('v');
        const activeVideo = document.querySelector('video');
        if (location.pathname !== '/watch' || !endedID || nowID !== endedID) return;
        if (activeVideo && !activeVideo.ended && !activeVideo.paused) return;
        if (window.__abtPlayer) {
          if (typeof window.__abtPlayer.next === 'function' && window.__abtPlayer.next()) return;
          if (typeof window.__abtPlayer.nextURL === 'function') {
            const url = window.__abtPlayer.nextURL();
            if (url) {
              if (window.__abt && typeof window.__abt.navigate === 'function') window.__abt.navigate(url);
              else location.assign(url);
            }
          }
        }
      }, waitMs);
    }
    if (playYouTubesNext && !skipAutoplayDelay) return;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      const button = findButton(playYouTubesNext ? PLAY_NEXT : CANCEL);
      if (button) { button.click(); clearInterval(timer); }
      if (tries > 30) clearInterval(timer);
    }, 100);
  };
  document.addEventListener('ended', onEnded, true);

  // Opens YouTube's History Settings sheet (Clear/Pause watch history, Manage all history), which YouTube places
  // inside `ytm-mobile-topbar-renderer` (hidden by youtube.css because the app provides its own top bar).
  window.__abtOpenHistorySettings = () => {
    const topbar = document.querySelector('ytm-mobile-topbar-renderer');
    if (topbar) {
      const candidates = [
        topbar.querySelector('button[aria-label="More options"]'),
        topbar.querySelector('ytm-menu-renderer button'),
        topbar.querySelector('ytm-topbar-menu-button-renderer button'),
        ...[...topbar.querySelectorAll('button')].reverse().filter((b) => {
          const cls = String(b.className || '');
          return !cls.includes('back-arrow') && !cls.includes('search') && !cls.includes('Search');
        }),
      ].filter(Boolean);
      if (candidates[0]) {
        candidates[0].click();
        return true;
      }
    }
    return false;
  };

  // YouTube mutes a video it autoplays (then shows "Tap to unmute") because web pages usually can't autoplay
  // sound. The app can, so on watch and Shorts pages the page may not mute the player by itself: it starts with
  // sound from the first frame, no flash of the muted state. The user's own mute (a tap) still goes through, and
  // feed previews stay muted.
  const mutedProperty = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'muted');
  const blocksAutoMute = (el) => {
    const path = location.pathname;
    if (path !== '/watch' && !path.startsWith('/shorts')) return false;
    if (navigator.userActivation && navigator.userActivation.isActive) return false;
    // SponsorBlock muting a segment (sponsorblock.js).
    if (window.__abtMuting) return false;
    return !!(el.closest && el.closest('.html5-video-player'));
  };
  if (mutedProperty && mutedProperty.set) {
    Object.defineProperty(HTMLMediaElement.prototype, 'muted', {
      configurable: true,
      enumerable: mutedProperty.enumerable,
      get() { return mutedProperty.get.call(this); },
      set(value) { mutedProperty.set.call(this, value && blocksAutoMute(this) ? false : value); },
    });
  }

  // Videos and Shorts play with sound, like the YouTube app. YouTube starts them muted ("Tap to unmute") because a
  // web page usually can't autoplay sound; the app can, so each one is unmuted through YouTube's own player as it
  // starts: on `play`, before the first frame, since turning the sound (or the quality) on once frames are moving
  // stalls playback for a moment. `playing` is the backstop. Once per page, so a video the user mutes stays muted.
  let unmutedPage = null;
  const onStart = (event) => {
    const video = event.target;
    const path = location.pathname;
    if (!(video instanceof HTMLVideoElement) || !(path.startsWith('/shorts') || path === '/watch')) return;
    if (unmutedPage === location.href) return;
    unmutedPage = location.href;
    applyPreferences(video);
    const player = video.closest('.html5-video-player');
    if (player && typeof player.isMuted === 'function' && typeof player.unMute === 'function') {
      if (player.isMuted()) player.unMute();
    }
    if (video.muted) video.muted = false;
  };
  document.addEventListener('play', onStart, true);
  document.addEventListener('playing', onStart, true);

  // The app's quality menu: apply the newly chosen quality to what's playing now.
  window.__abtApplyQuality = () => {
    const video = [...document.querySelectorAll('video')].find((v) => !v.paused) || document.querySelector('video');
    if (video) applyPreferences(video);
  };

  // The app's default quality and speed, once per video: the highest available quality up to the chosen one, and
  // the default speed unless 2× is locked. YouTube's player API, so its own menus stay in sync.
  const PICK_KEY = 'abt-quality-picked';
  const hasPick = () => { try { return localStorage.getItem(PICK_KEY) === '1'; } catch { return false; } };
  const rememberPick = (on) => {
    try { if (on) localStorage.setItem(PICK_KEY, '1'); else localStorage.removeItem(PICK_KEY); } catch { /* private */ }
  };
  const QUALITY_ORDER = ['tiny', 'small', 'medium', 'large', 'hd720', 'hd1080', 'hd1440', 'hd2160', 'highres'];
  function applyPreferences(video) {
    const { videoQuality = 'auto', defaultSpeed = 1 } = config();
    const player = video.closest('.html5-video-player');
    // Not on Shorts: a forced quality switches streams as each one starts, a stall on every swipe for a clip
    // that's over in seconds.
    if (player && videoQuality !== 'auto' && !location.pathname.startsWith('/shorts')
        && typeof player.getAvailableQualityLevels === 'function') {
      const cap = QUALITY_ORDER.indexOf(videoQuality);
      const pick = player.getAvailableQualityLevels()
        .filter((q) => QUALITY_ORDER.indexOf(q) >= 0 && QUALITY_ORDER.indexOf(q) <= cap)
        .sort((a, b) => QUALITY_ORDER.indexOf(b) - QUALITY_ORDER.indexOf(a))[0];
      if (pick && typeof player.setPlaybackQualityRange === 'function') {
        player.setPlaybackQualityRange(pick, pick);
        rememberPick(true);
      }
    } else if (player && videoQuality === 'auto' && hasPick() && !location.pathname.startsWith('/shorts')
        && typeof player.setPlaybackQualityRange === 'function') {
      // Back to Auto: YouTube's player keeps the quality set here for the videos after it (Data Saver's 480p, on
      // Wi-Fi again).
      player.setPlaybackQualityRange('auto', 'auto');
      rememberPick(false);
    }
    applySpeed(video, player, Number(defaultSpeed) || 1);
  }

  // The start speed (Settings', or the one last picked in the player: `defaultSpeed`) through YouTube's own player,
  // so its state and menus agree with what plays; set on the element alone, YouTube put its own rate back as the
  // next video in a playlist started, while the app still said 1.5× (user feedback, 20 Nov). YouTube can still
  // reset it as the stream starts: for a few seconds a reset is undone.
  function applySpeed(video, player, speed) {
    const set = () => {
      if (window.__abtSpeedHolding || Math.abs(video.playbackRate - speed) < 0.01) return;
      if (player && typeof player.setPlaybackRate === 'function') player.setPlaybackRate(speed);
      if (Math.abs(video.playbackRate - speed) >= 0.01) video.playbackRate = speed;
    };
    set();
    if (video.__abtSpeedGuard) video.removeEventListener('ratechange', video.__abtSpeedGuard);
    const until = Date.now() + 4000;
    video.__abtSpeedGuard = () => {
      if (Date.now() > until) {
        video.removeEventListener('ratechange', video.__abtSpeedGuard);
        video.__abtSpeedGuard = null;
        return;
      }
      set();
    };
    video.addEventListener('ratechange', video.__abtSpeedGuard);
  }
})();

// Previous / next video (on every YouTube page, not just the player's, so YouTube's own ±10 s handlers never
// take the lock screen), for the app's mini player and the lock screen (which then shows track buttons instead of
// ±10 seconds). Next goes through the app first, so the Up Next queue wins over YouTube's own next video.
(() => {
  // `last`: the last match instead of the first.
  const isButtonEnabled = (el) => !!el && !el.disabled
    && !(el.classList && el.classList.contains('icon-disable'))
    && el.getAttribute('aria-disabled') !== 'true';
  const click = (selector, last = false) => {
    const all = document.querySelectorAll(selector);
    const el = all[last ? all.length - 1 : 0];
    if (!isButtonEnabled(el)) return false;
    el.click();
    return true;
  };
  const PREV_NEXT = 'button.player-middle-controls-prev-next-button';

  // Event-driven watch history stack (zero polling): YouTube mobile web no longer mounts `#player-control-overlay`
  // (or `.player-middle-controls-prev-next-button`) while the page's `<video>` is deadened for the iOS Player
  // (`youtube-native-video.js`). Tracking `/watch` transitions in `sessionStorage` lets `hasPrevious()` / `previous()`
  // stay accurate even across a full page reload fallback, and lets `hasNext()` / `next()` use playlist or related items.
  const HISTORY_KEY = 'abt-watch-history';
  const MAX_HISTORY = 50;
  const watchID = (raw) => {
    try {
      const url = new URL(raw || location.href, location.href);
      return url.pathname === '/watch' ? url.searchParams.get('v') : null;
    } catch (_) { return null; }
  };
  const watchPath = (raw) => {
    try {
      const url = new URL(raw || location.href, location.href);
      if (url.pathname !== '/watch' || !url.searchParams.get('v')) return null;
      url.searchParams.delete('ra');
      url.searchParams.delete('t');
      return url.pathname + url.search;
    } catch (_) { return null; }
  };
  const loadHistory = () => {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(HISTORY_KEY) || 'null');
      if (parsed && Array.isArray(parsed.entries) && Number.isInteger(parsed.index)) {
        const clamped = parsed.entries.length ? Math.max(0, Math.min(parsed.index, parsed.entries.length - 1)) : -1;
        return { entries: parsed.entries, index: clamped };
      }
    } catch (_) {}
    return { entries: [], index: -1 };
  };
  let watchHistory = loadHistory();
  // Single source of truth for iOS-player Prev/Next navigation:
  // - `pendingNav`: the latest target requested by `__abtPlayer.previous()` / `.next()`.
  // - `inFlightIDs`: all targets issued during a rapid burst so stale intermediate transitions never corrupt history.
  // - `abandonedNavs`: superseded targets with a 2.5 s TTL (persists even after `pendingNav` resolves, guarding
  //   rapid `B -> Prev(A) -> Next(B)` where `A`'s delayed `pushState` arrives after `B` already resolved).
  // - `ourOpenVideoIDs`: our own `openVideo` posts (sent to cancel Swift's 2.5 s `switchFallback`) so a superseded
  //   IPC round-trip never looks like a manual user navigation.
  let pendingNav = null;
  const inFlightIDs = new Set();
  const abandonedNavs = new Map();
  const ourOpenVideoIDs = new Map();
  let navWatchdogTimer = null;
  let navBackstopTimer = null;
  const pruneMap = (map, id) => {
    if (!id) return false;
    const exp = map.get(id);
    if (!exp) return false;
    if (Date.now() > exp) { map.delete(id); return false; }
    return true;
  };
  const isAbandoned = (id) => pruneMap(abandonedNavs, id);
  const markAbandoned = (id, ttl = 2500) => {
    if (id) abandonedNavs.set(id, Date.now() + ttl);
  };
  const clearNavTimers = () => {
    clearTimeout(navWatchdogTimer);
    clearTimeout(navBackstopTimer);
    navWatchdogTimer = null;
    navBackstopTimer = null;
  };
  const clearPendingNav = () => {
    pendingNav = null;
    inFlightIDs.clear();
    clearNavTimers();
  };
  const saveHistory = () => {
    try { sessionStorage.setItem(HISTORY_KEY, JSON.stringify(watchHistory)); } catch (_) {}
  };
  const isNativeVideo = () => window.__abtVideoNative === true;
  const activeWatchPath = () => (pendingNav && Date.now() <= pendingNav.until ? pendingNav.path : location.href);
  const activeWatchID = () => (pendingNav && Date.now() <= pendingNav.until ? pendingNav.id : watchID(location.href));
  const expectedHistoryPath = () => (
    watchHistory.index >= 0 && watchHistory.index < watchHistory.entries.length
      ? watchHistory.entries[watchHistory.index] : null
  );

  // Checked by `youtube-native-video.js` before posting `{ kind: 'video', id }` to Swift so stale intermediate
  // or abandoned rapid-tap `pushState`s never tear down the active `NativeVideoPlayer` stream.
  window.__abtShouldIgnoreVideo = (id) => {
    if (!id) return false;
    if (pendingNav) {
      if (Date.now() > pendingNav.until) {
        clearPendingNav();
      } else if (id === pendingNav.id) {
        return false;
      } else if (id === pendingNav.fromID || inFlightIDs.has(id) || isAbandoned(id)) {
        return true;
      }
    }
    if (isAbandoned(id)) {
      const expectedID = watchID(expectedHistoryPath());
      if (expectedID && id !== expectedID) return true;
    }
    return false;
  };

  // Called by `media-bridge.js` when Swift invokes `__abt.navigate(href)` externally (Home, related card, Pro Queue,
  // or our own `openVideo` round-trip). Returns `false` only to drop a superseded internal `openVideo` round-trip.
  window.__abtOnExternalNavigate = (href) => {
    const id = watchID(href);
    if (!id) return true;
    const isOurRoundTrip = pruneMap(ourOpenVideoIDs, id);
    if (isOurRoundTrip) {
      ourOpenVideoIDs.delete(id);
      if (pendingNav && Date.now() <= pendingNav.until && pendingNav.id !== id) {
        return false;
      }
      abandonedNavs.delete(id);
      return true;
    }
    if (pendingNav && Date.now() <= pendingNav.until && pendingNav.id === id) {
      abandonedNavs.delete(id);
      return true;
    }
    clearPendingNav();
    abandonedNavs.delete(id);
    return true;
  };

  // Real user clicks always win over any previously abandoned rapid-tap target.
  document.addEventListener('click', (event) => {
    if (window.__abtNavigating || !event.isTrusted) return;
    abandonedNavs.clear();
  }, true);

  const reissueTarget = (targetPath, targetID) => {
    setTimeout(() => {
      if (watchID(location.href) === targetID) return;
      if (pendingNav && pendingNav.path !== targetPath) return;
      if (!pendingNav && watchID(expectedHistoryPath()) !== targetID) return;
      navigateWatch(targetPath, false);
    }, 50);
  };

  const recordWatch = (source = 'event') => {
    const path = watchPath(location.href);
    const id = watchID(path);
    if (!path || !id) return;
    if (pendingNav) {
      if (Date.now() > pendingNav.until) {
        clearPendingNav();
      } else if (id === pendingNav.id) {
        const target = pendingNav;
        clearPendingNav();
        if (watchHistory.index >= 0 && watchHistory.index < watchHistory.entries.length
            && watchID(watchHistory.entries[watchHistory.index]) === id) {
          watchHistory.entries[watchHistory.index] = path;
          saveHistory();
        } else if (target.path) {
          const idx = watchHistory.entries.findIndex((entry) => watchID(entry) === id);
          if (idx >= 0) {
            watchHistory.index = idx;
            watchHistory.entries[idx] = path;
            saveHistory();
          }
        }
        return;
      } else if (id === pendingNav.fromID || inFlightIDs.has(id) || isAbandoned(id)) {
        // On a delayed `pushState` for a stale/superseded/fromID video (e.g. rapid `Next(B) -> Prev(A)` where `B`'s
        // `pushState` lands late), consume the abandoned entry, ignore it for `watchHistory`, and re-issue target.
        // On delayed non-pushState events (`state-navigateend`, `yt-navigate-finish`) for `fromID`, ignore quietly.
        if (source === 'pushState') abandonedNavs.delete(id);
        const shouldReissue = source === 'pushState' || (inFlightIDs.has(id) && id !== pendingNav.fromID);
        if (shouldReissue && !pendingNav.reissued && pendingNav.path) {
          pendingNav.reissued = true;
          reissueTarget(pendingNav.path, pendingNav.id);
        }
        return;
      } else {
        // User navigated somewhere else manually while a Prev/Next was pending; accept the user's choice.
        clearPendingNav();
      }
    } else if (isAbandoned(id)) {
      const expectedPath = expectedHistoryPath();
      const expectedID = watchID(expectedPath);
      if (expectedID && id !== expectedID) {
        if (source === 'pushState' || source === 'popstate') {
          abandonedNavs.delete(id);
          pendingNav = { id: expectedID, fromID: id, path: expectedPath, until: Date.now() + 3000, reissued: true };
          reissueTarget(expectedPath, expectedID);
        }
        return;
      }
    }
    const fromPopstate = source === 'popstate';
    const { entries, index } = watchHistory;
    const curID = index >= 0 && index < entries.length ? watchID(entries[index]) : null;
    if (curID === id) {
      if (index >= 0 && entries[index] !== path) { entries[index] = path; saveHistory(); }
      return;
    }
    if (fromPopstate && index > 0 && watchID(entries[index - 1]) === id) {
      watchHistory.index = index - 1;
      saveHistory();
      return;
    }
    if (fromPopstate && index + 1 < entries.length && watchID(entries[index + 1]) === id) {
      watchHistory.index = index + 1;
      saveHistory();
      return;
    }
    const nextEntries = entries.slice(0, index + 1);
    nextEntries.push(path);
    if (nextEntries.length > MAX_HISTORY) nextEntries.splice(0, nextEntries.length - MAX_HISTORY);
    watchHistory = { entries: nextEntries, index: nextEntries.length - 1 };
    saveHistory();
  };
  window.addEventListener('popstate', () => recordWatch('popstate'));
  for (const name of ['yt-navigate-finish', 'state-navigateend', 'yt-page-data-updated']) {
    window.addEventListener(name, () => queueMicrotask(() => recordWatch('event')));
  }
  const origPushState = history.pushState;
  if (typeof origPushState === 'function') {
    history.pushState = function (...args) {
      const result = origPushState.apply(this, args);
      queueMicrotask(() => recordWatch('pushState'));
      return result;
    };
  }
  const origReplaceState = history.replaceState;
  if (typeof origReplaceState === 'function') {
    history.replaceState = function (...args) {
      const curID = watchID(location.href);
      const nextID = args.length >= 3 && args[2] != null ? watchID(String(args[2])) : null;
      if (curID && nextID && nextID !== curID) {
        // Ignore stale async `&ra=m` replaceState from an older video after we already navigated away.
        return undefined;
      }
      const result = origReplaceState.apply(this, args);
      if (!curID && nextID) queueMicrotask(() => recordWatch('replaceState'));
      return result;
    };
  }
  recordWatch('init');

  const endpointWatchPath = (endpoint, listID, fallbackIndex) => {
    if (!endpoint || typeof endpoint !== 'object') return null;
    const url = endpoint.commandMetadata && endpoint.commandMetadata.webCommandMetadata
      && endpoint.commandMetadata.webCommandMetadata.url;
    if (typeof url === 'string') {
      const parsed = watchPath(url);
      if (parsed) {
        try {
          const u = new URL(parsed, location.href);
          if (!listID || u.searchParams.get('list') === listID) return parsed;
        } catch (_) {}
      }
    }
    const watch = endpoint.watchEndpoint;
    if (watch && typeof watch.videoId === 'string') {
      const targetList = watch.playlistId || listID;
      if (listID && targetList && targetList !== listID) return null;
      const params = new URLSearchParams();
      params.set('v', watch.videoId);
      if (targetList) params.set('list', targetList);
      const idx = typeof watch.index === 'number' ? watch.index + 1 : fallbackIndex;
      if (typeof idx === 'number' && idx > 0) params.set('index', String(idx));
      return `/watch?${params.toString()}`;
    }
    return null;
  };
  const watchNextResults = (curID, listID) => {
    const candidates = [];
    const watchEl = document.querySelector('ytm-watch');
    if (watchEl && watchEl.data) candidates.push(watchEl.data);
    if (watchEl && watchEl.__data && watchEl.__data.data) candidates.push(watchEl.__data.data);
    const appEl = document.querySelector('ytm-app');
    if (appEl && appEl.data && appEl.data.response) candidates.push(appEl.data.response);
    if (window.ytInitialData) candidates.push(window.ytInitialData);
    for (const data of candidates) {
      const sc = data && data.contents && data.contents.singleColumnWatchNextResults;
      if (!sc) continue;
      const pl = sc.playlist && sc.playlist.playlist;
      const ep = data.currentVideoEndpoint && data.currentVideoEndpoint.watchEndpoint;
      const matchesList = !listID || (pl && pl.playlistId === listID) || (ep && ep.playlistId === listID);
      const matchesVideo = !curID || (ep && ep.videoId === curID)
        || (pl && Array.isArray(pl.contents) && pl.contents.some((c) => {
          const r = c && (c.playlistPanelVideoRenderer
            || (c.playlistPanelVideoWrapperRenderer && c.playlistPanelVideoWrapperRenderer.primaryRenderer
              && c.playlistPanelVideoWrapperRenderer.primaryRenderer.playlistPanelVideoRenderer));
          return r && r.videoId === curID;
        }));
      if (matchesList && matchesVideo) return sc;
    }
    return null;
  };
  const playlistNeighbor = (delta) => {
    let listID = null;
    let urlIndex = null;
    try {
      const activeURL = new URL(activeWatchPath(), location.href);
      listID = activeURL.searchParams.get('list');
      if (!listID) return null;
      const rawIdx = Number(activeURL.searchParams.get('index'));
      if (Number.isInteger(rawIdx) && rawIdx > 0) urlIndex = rawIdx - 1;
    } catch (_) { return null; }
    const curID = activeWatchID();

    // 1. Live watch page data (`ytm-watch.data` / `ytm-app.data.response` / `ytInitialData`): always populated even
    //    when YouTube has collapsed/unmounted `ytm-playlist-panel-video-renderer` DOM nodes after SPA navigation.
    const sc = watchNextResults(curID, listID);
    if (sc) {
      const pl = sc.playlist && sc.playlist.playlist;
      const rawContents = (pl && Array.isArray(pl.contents)) ? pl.contents : [];
      const entries = rawContents.map((c) => c && (c.playlistPanelVideoRenderer
        || (c.playlistPanelVideoWrapperRenderer && c.playlistPanelVideoWrapperRenderer.primaryRenderer
          && c.playlistPanelVideoWrapperRenderer.primaryRenderer.playlistPanelVideoRenderer))).filter((r) => r && r.videoId);
      if (entries.length >= 2) {
        let idx = -1;
        if (urlIndex !== null && entries[urlIndex] && (!curID || entries[urlIndex].videoId === curID)) {
          idx = urlIndex;
        }
        if (idx < 0 && curID) {
          idx = entries.findIndex((r) => r.videoId === curID && r.selected);
          if (idx < 0) idx = entries.findIndex((r) => r.videoId === curID);
        }
        if (idx < 0) idx = entries.findIndex((r) => r.selected);
        if (idx < 0 && typeof pl.currentIndex === 'number' && pl.currentIndex >= 0 && pl.currentIndex < entries.length) {
          idx = pl.currentIndex;
        }
        if (idx >= 0) {
          const targetIdx = idx + delta;
          if (targetIdx >= 0 && targetIdx < entries.length) {
            const target = entries[targetIdx];
            const path = endpointWatchPath(target.navigationEndpoint, listID, targetIdx + 1)
              || `/watch?v=${encodeURIComponent(target.videoId)}&list=${encodeURIComponent(listID)}&index=${targetIdx + 1}`;
            if (path) return path;
          } else {
            return null;
          }
        }
      }
      const sets = sc.autoplay && sc.autoplay.autoplay && sc.autoplay.autoplay.sets;
      const normalSet = Array.isArray(sets) ? (sets.find((s) => s && s.mode === 'NORMAL') || sets[0]) : null;
      if (normalSet) {
        const ep = delta > 0 ? (normalSet.autoplayVideo || normalSet.nextButtonVideo) : normalSet.previousButtonVideo;
        const apPath = endpointWatchPath(ep, listID, null);
        if (apPath && watchID(apPath) !== curID) return apPath;
      }
    }

    // 2. Player API fallback when active.
    const player = document.getElementById('movie_player');
    if (player && typeof player.getPlaylist === 'function' && typeof player.getPlaylistIndex === 'function') {
      try {
        const ids = player.getPlaylist();
        const pIdx = player.getPlaylistIndex();
        if (Array.isArray(ids) && ids.length >= 2 && Number.isInteger(pIdx)) {
          const targetIdx = pIdx + delta;
          if (targetIdx >= 0 && targetIdx < ids.length && ids[targetIdx]) {
            return `/watch?v=${encodeURIComponent(ids[targetIdx])}&list=${encodeURIComponent(listID)}&index=${targetIdx + 1}`;
          }
        }
      } catch (_) {}
    }

    // 3. DOM fallback when the playlist panel is expanded.
    const items = [...document.querySelectorAll('ytm-playlist-panel-video-renderer, ytm-playlist-panel-video-wrapper-renderer')];
    if (items.length < 2) return null;
    let idx = curID ? items.findIndex((el) => {
      const a = el.querySelector('a[href*="/watch"]');
      return a && watchID(a.getAttribute('href')) === curID;
    }) : -1;
    if (idx < 0) {
      idx = items.findIndex((el) => el.getAttribute('aria-selected') === 'true'
        || el.hasAttribute('selected')
        || el.classList.contains('selected')
        || el.classList.contains('ytmPlaylistPanelVideoRendererV2Selected'));
    }
    if (idx < 0) return null;
    const target = items[idx + delta];
    const link = target && target.querySelector('a[href*="/watch"]');
    return link ? watchPath(link.getAttribute('href')) : null;
  };
  const NOT_RELATED = 'ytm-slim-video-metadata-section-renderer, ytm-comment-thread-renderer, '
    + 'ytm-comment-renderer, ytm-expandable-video-description-body-renderer, '
    + 'ytm-structured-description-content-renderer, ytm-engagement-panel, [data-abt-shorts]';
  const relatedNextPath = (excludeVisited = true) => {
    const curID = activeWatchID();
    const visited = new Set();
    if (curID) visited.add(curID);
    if (excludeVisited) {
      for (const entry of watchHistory.entries) {
        const eid = watchID(entry);
        if (eid) visited.add(eid);
      }
      for (const fid of inFlightIDs) visited.add(fid);
    }
    const prevID = watchHistory.index > 0 ? watchID(watchHistory.entries[watchHistory.index - 1]) : null;
    const links = document.querySelectorAll(
      'ytm-single-column-watch-next-results-renderer a[href*="/watch?v="], '
      + 'ytm-compact-video-renderer a[href*="/watch?v="], '
      + 'ytm-video-with-context-renderer a[href*="/watch?v="], '
      + 'yt-lockup-view-model a[href*="/watch?v="]'
    );
    let fallbackNonPrev = null;
    let fallbackAny = null;
    for (const a of links) {
      if (a.closest && a.closest(NOT_RELATED)) continue;
      const path = watchPath(a.getAttribute('href'));
      const id = watchID(path);
      if (!path || !id || id === curID) continue;
      if (!fallbackAny) fallbackAny = path;
      if (!fallbackNonPrev && id !== prevID) fallbackNonPrev = path;
      if (!visited.has(id)) return path;
    }
    return fallbackNonPrev || fallbackAny;
  };
  // Cancel Swift 1.12's 2.5 s `PlayerController.switchFallback` when stepping away within 2.8 s of an external
  // `PlayerController.play()` (related card, Home, Pro Queue), ONLY while expanded or fullscreen (never minimized).
  const shouldCancelSwiftSwitch = (targetID) => {
    if (!targetID || !isNativeVideo()) return false;
    const switchAt = window.__abtSwiftSwitchAt || 0;
    const switchID = window.__abtSwiftSwitchID || null;
    if (!switchID || switchID === targetID || Date.now() - switchAt >= 2800) return false;
    return !document.hidden || document.documentElement.classList.contains('abt-fullscreen');
  };
  const navigateWatch = (path, allowOpenVideo = true) => {
    if (!path) return false;
    const targetID = watchID(path);
    if (allowOpenVideo && shouldCancelSwiftSwitch(targetID)
        && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.abtNav) {
      try {
        const abs = new URL(path, location.href).href;
        window.__abtSwiftSwitchAt = Date.now();
        window.__abtSwiftSwitchID = targetID;
        ourOpenVideoIDs.set(targetID, Date.now() + 2500);
        window.webkit.messageHandlers.abtNav.postMessage({ type: 'openVideo', url: abs });
        return true;
      } catch (_) {}
    }
    if (window.__abt && typeof window.__abt.navigate === 'function') {
      window.__abtInternalNav = true;
      try { return window.__abt.navigate(path); } finally { window.__abtInternalNav = false; }
    }
    if (typeof location.assign === 'function') location.assign(path);
    else location.href = path;
    return true;
  };
  const moveToTarget = (path, mode) => {
    const id = watchID(path);
    if (!path || !id) return false;
    const fromID = activeWatchID();
    if (pendingNav && pendingNav.id && pendingNav.id !== id) {
      markAbandoned(pendingNav.id);
      inFlightIDs.add(pendingNav.id);
    }
    abandonedNavs.delete(id);
    if (mode === 'back' && watchHistory.index > 0) {
      watchHistory.index -= 1;
    } else if (mode === 'forward' && watchHistory.index + 1 < watchHistory.entries.length) {
      watchHistory.index += 1;
    } else if (mode === 'prepend') {
      const entries = watchHistory.entries.slice();
      if (watchID(entries[0]) !== id) {
        entries.unshift(path);
        if (entries.length > MAX_HISTORY) entries.length = MAX_HISTORY;
      } else {
        entries[0] = path;
      }
      watchHistory = { entries, index: 0 };
    } else {
      const nextEntries = watchHistory.entries.slice(0, watchHistory.index + 1);
      if (watchID(nextEntries[nextEntries.length - 1]) !== id) {
        nextEntries.push(path);
        if (nextEntries.length > MAX_HISTORY) nextEntries.splice(0, nextEntries.length - MAX_HISTORY);
      }
      watchHistory = { entries: nextEntries, index: nextEntries.length - 1 };
    }
    saveHistory();
    inFlightIDs.add(id);
    clearNavTimers();
    pendingNav = { id, fromID, path, until: Date.now() + 5000, reissued: false };
    const ok = navigateWatch(path, true);
    // Bounded watchdog (zero setInterval): if `ytm-app` silently dropped `link.click()` mid-transition, retry once
    // at 350 ms and fall back to hard navigation at 1200 ms (`sessionStorage` already holds the updated history).
    if (pendingNav && pendingNav.id === id) {
      navWatchdogTimer = setTimeout(() => {
        navWatchdogTimer = null;
        if (pendingNav && pendingNav.id === id && watchID(location.href) !== id) {
          navigateWatch(path, false);
        }
      }, 350);
      navBackstopTimer = setTimeout(() => {
        navBackstopTimer = null;
        if (pendingNav && pendingNav.id === id && watchID(location.href) !== id) {
          if (typeof location.assign === 'function') location.assign(path);
          else location.href = path;
        }
      }, 1200);
    }
    // Push updated `hasPrevious`/`hasNext` to Swift immediately (crucial in fullscreen/minimized where timers throttle).
    queueMicrotask(() => {
      if (window.__abtControls && typeof window.__abtControls.report === 'function') {
        try { window.__abtControls.report(); } catch (_) {}
      }
    });
    return ok;
  };

  window.__abtPlayer = {
    hasPrevious: () => {
      if (!isNativeVideo()) {
        const all = document.querySelectorAll(PREV_NEXT);
        if (all.length > 1 && isButtonEnabled(all[0])) return true;
      }
      if (!pendingNav) recordWatch('query');
      return !!playlistNeighbor(-1) || watchHistory.index > 0;
    },
    hasNext: () => {
      if (!isNativeVideo()) {
        const all = document.querySelectorAll(PREV_NEXT);
        if (all.length > 1) return isButtonEnabled(all[all.length - 1]);
      }
      if (!pendingNav) recordWatch('query');
      return !!(playlistNeighbor(1)
        || (watchHistory.index >= 0 && watchHistory.index + 1 < watchHistory.entries.length)
        || relatedNextPath(false));
    },
    // Resolves the next watch URL for Swift-driven auto-advance (works even while the player web view is hibernated
    // in fullscreen, mini player, or locked-screen background playback).
    nextURL: () => {
      if (!pendingNav) recordWatch('query');
      let path = null;
      if (watchHistory.index >= 0 && watchHistory.index + 1 < watchHistory.entries.length) {
        path = watchHistory.entries[watchHistory.index + 1];
      } else {
        path = playlistNeighbor(1) || relatedNextPath(true);
      }
      if (!path) return null;
      try { return new URL(path, location.href).href; } catch (_) { return null; }
    },
    // The two buttons by position, not label (the label is in the user's language): previous first, next last.
    next: () => {
      if (!pendingNav) recordWatch('query');
      if (!isNativeVideo() && document.querySelectorAll(PREV_NEXT).length > 1) return click(PREV_NEXT, true);
      if (watchHistory.index >= 0 && watchHistory.index + 1 < watchHistory.entries.length) {
        return moveToTarget(watchHistory.entries[watchHistory.index + 1], 'forward');
      }
      const nextPlaylist = playlistNeighbor(1);
      if (nextPlaylist) {
        return moveToTarget(nextPlaylist, 'push');
      }
      const nextRelated = relatedNextPath(true);
      if (nextRelated) return moveToTarget(nextRelated, 'push');
      if (!isNativeVideo()) {
        const player = document.getElementById('movie_player');
        if (player && typeof player.nextVideo === 'function') {
          try { player.nextVideo(); return true; } catch (_) {}
        }
      }
      return false;
    },
    // Matches YouTube's player: goes straight to the previous video without restarting the current one to 0:00.
    previous: () => {
      if (!pendingNav) recordWatch('query');
      if (!isNativeVideo()) {
        const all = document.querySelectorAll(PREV_NEXT);
        if (all.length > 1 && isButtonEnabled(all[0])) return click(PREV_NEXT);
      }
      // Step deterministically through `watchHistory` (or playlist neighbor when at index 0)
      // via `navigateWatch`, never deferring to YouTube's deadened or disabled overlay buttons.
      if (watchHistory.index > 0) {
        return moveToTarget(watchHistory.entries[watchHistory.index - 1], 'back');
      }
      const prevPlaylist = playlistNeighbor(-1);
      if (prevPlaylist) {
        return moveToTarget(prevPlaylist, 'prepend');
      }
      return false;
    },
    // Tells YouTube where the video is, with the player's own watch-time ping: History and Continue Watching open
    // it there. The player sends these now and then as it plays, and as the page is hidden, which the app's pages
    // never are (keep-visible.js): paused or left, the last stretch was never reported.
    syncWatchTime: () => {
      try {
        const player = document.querySelector('#movie_player');
        const v = document.querySelector('video');
        if (!player || !v || typeof player.getPlayerResponse !== 'function' || v.__abtDead) return false;
        const response = player.getPlayerResponse() || {};
        const id = response.videoDetails && response.videoDetails.videoId;
        const tracking = response.playbackTracking || {};
        const base = tracking.videostatsWatchtimeUrl && tracking.videostatsWatchtimeUrl.baseUrl;
        if (!id || !base || (response.videoDetails && response.videoDetails.isLive) || !(v.currentTime > 3)) return false;
        const sync = window.__abtWatchSync && window.__abtWatchSync.id === id ? window.__abtWatchSync : { id, upTo: 0, cpn: '' };
        if (!sync.cpn) {
          const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_';
          for (let i = 0; i < 16; i += 1) sync.cpn += letters[Math.floor(Math.random() * 64)];
        }
        window.__abtWatchSync = sync;
        const now = v.currentTime;
        if (Math.abs(now - sync.upTo) < 1) return false;
        const url = new URL(base);
        const set = { ver: '2', cpn: sync.cpn, el: 'detailpage', state: 'paused', cmt: now.toFixed(3),
          st: Math.min(sync.upTo, now).toFixed(3), et: now.toFixed(3) };
        for (const key of Object.keys(set)) url.searchParams.set(key, set[key]);
        sync.upTo = now;
        fetch(url.href, { credentials: 'include', mode: 'no-cors', keepalive: true }).catch(() => {});
        return true;
      } catch (_) { return false; }
    },
    // Back to the live edge of a live stream.
    goLive: () => {
      const player = document.querySelector('#movie_player');
      if (player && typeof player.seekToLiveHead === 'function') player.seekToLiveHead();
    },
  };

  const post = (type) => {
    try { window.webkit.messageHandlers.abtNav.postMessage({ type }); } catch (_) {}
  };
  const session = navigator.mediaSession;
  if (window.__abtVideoNative === true || !session || !session.setActionHandler) return;
  const original = MediaSession.prototype.setActionHandler;
  const set = (action, handler) => {
    try { original.call(session, action, handler); } catch (_) {}
  };
  // Previous and Next, or (Settings → YouTube → Lock Screen Buttons) a skip of so many seconds either way.
  const skipBy = (seconds) => {
    const v = document.querySelector('video');
    if (v && Number.isFinite(v.duration)) v.currentTime = Math.min(Math.max(0, v.currentTime + seconds), v.duration);
  };
  const ours = () => {
    const skip = Number((window.__abtConfig || {}).lockScreenSkip) || 0;
    set('nexttrack', skip ? null : () => post('nextTrack'));
    set('previoustrack', skip ? null : () => post('previousTrack'));
    set('seekbackward', skip ? () => skipBy(-skip) : null);
    set('seekforward', skip ? () => skipBy(skip) : null);
  };
  window.__abtLockButtons = ours;
  // YouTube may register its own handlers per video; ours stay in place, and are set again as each video starts
  // (WebKit can drop a page's handlers when its media changes).
  const guard = function (action, handler) {
    if (['nexttrack', 'previoustrack', 'seekbackward', 'seekforward'].includes(action)) return undefined;
    return original.call(this, action, handler);
  };
  session.setActionHandler = guard;
  MediaSession.prototype.setActionHandler = guard;
  ours();
  for (const type of ['playing', 'loadedmetadata']) {
    document.addEventListener(type, (event) => { if (event.target instanceof HTMLMediaElement) ours(); }, true);
  }
})();

// Pause offscreen continuation/loading spinners unless actually intersecting the viewport while visible
// (prevents CoreAnimation / backboardd 60-120 Hz wakeups on offscreen `DIV.spinner` elements).
(() => {
  if (window.__abtSpinnerGate || typeof IntersectionObserver === 'undefined') return;
  window.__abtSpinnerGate = true;
  const SPINNER = '.spinner, ytm-spinner, yt-spinner, tp-yt-paper-spinner-lite, .ytp-spinner, .ytp-spinner-rotator';
  const SKIP_NODE = /^(YTM-COMMENT-RENDERER|YTM-VIDEO-WITH-CONTEXT-RENDERER|YTM-COMPACT-VIDEO-RENDERER|YT-LOCKUP-VIEW-MODEL)$/;
  const root = document.documentElement;
  const observed = new WeakSet();
  const intersecting = new Set();

  const isNativeBlocked = (el) => {
    if (!root.classList.contains('abt-native-video')) return false;
    return !!(el.closest && el.closest('#player-container-id, #movie_player'));
  };

  const syncVisibility = () => {
    const visible = !document.hidden;
    for (const el of [...intersecting]) {
      if (!el.isConnected) {
        intersecting.delete(el);
        el.classList.remove('abt-spinner-visible');
        continue;
      }
      el.classList.toggle('abt-spinner-visible', visible && !isNativeBlocked(el));
    }
  };

  const io = new IntersectionObserver((entries) => {
    const visible = !document.hidden;
    for (const entry of entries) {
      const el = entry.target;
      if (entry.isIntersecting && el.isConnected) {
        intersecting.add(el);
        el.classList.toggle('abt-spinner-visible', visible && !isNativeBlocked(el));
      } else {
        intersecting.delete(el);
        el.classList.remove('abt-spinner-visible');
      }
    }
  }, { threshold: 0 });

  const watch = (el) => {
    if (!el || el.nodeType !== 1 || observed.has(el)) return;
    observed.add(el);
    el.classList.remove('abt-spinner-visible');
    io.observe(el);
  };

  const scan = (scope) => {
    if (!scope || scope.nodeType !== 1 || SKIP_NODE.test(scope.tagName)) return;
    if (scope.matches && scope.matches(SPINNER)) watch(scope);
    if (scope.firstElementChild) {
      for (const el of scope.querySelectorAll(SPINNER)) watch(el);
    }
  };

  let moHost = null;
  const mo = new MutationObserver((records) => {
    const native = root.classList.contains('abt-native-video');
    for (const record of records) {
      if (!record.addedNodes.length) continue;
      const target = record.target;
      if (target && target.nodeType === 1 && (SKIP_NODE.test(target.tagName)
        || (native && (target.id === 'movie_player' || (target.closest && target.closest('#movie_player')))))) continue;
      for (const node of record.addedNodes) {
        if (node.nodeType === 1) scan(node);
      }
    }
  });

  const attach = () => {
    const desired = document.querySelector('ytm-app') || document.body;
    if (desired && desired !== moHost) {
      mo.disconnect();
      moHost = desired;
      mo.observe(desired, { childList: true, subtree: true });
    }
    if (document.body) scan(document.body);
    syncVisibility();
  };

  document.addEventListener('visibilitychange', syncVisibility);
  for (const name of ['yt-navigate-finish', 'state-navigateend', 'yt-page-data-updated', 'popstate']) {
    window.addEventListener(name, () => setTimeout(attach, 100));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach, { once: true });
  else attach();
  window.addEventListener('load', attach, { once: true });
})();
