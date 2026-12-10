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
  const POST = 'ytm-backstage-post-thread-renderer, ytm-backstage-post-renderer, ytm-post-renderer, ytm-shared-post-renderer';
  const POST_ITEM = 'ytm-rich-item-renderer, ytm-rich-section-renderer';
  // Where a link to a post isn't a post: notifications, comments, descriptions, a channel's header and About.
  const NOT_POST = 'ytm-notification-renderer, ytm-comment-thread-renderer, ytm-comment-renderer, ' +
    'ytm-engagement-panel-section-list-renderer, ytm-expandable-video-description-body-renderer, ' +
    'ytm-structured-description-content-renderer, ytm-profile-page-header-renderer, ytm-c4-tabbed-header-renderer, ' +
    'ytm-about-channel-renderer';
  const markPostsPage = () => document.documentElement.toggleAttribute('data-abt-posts-page',
    /^\/post\/|\/(posts|community)\/?$/.test(location.pathname));
  markPostsPage();
  // A video in the box that isn't a post's own attachment.
  const holdsVideo = (el) => [...el.querySelectorAll('a[href*="/watch"], a[href*="/shorts/"]')].some((a) => !a.closest(POST));
  // Anything else worth keeping: a video, a playlist or a channel that isn't part of a post.
  const holdsOther = (el) => [...el.querySelectorAll('a[href*="/watch"], a[href*="/shorts/"], a[href*="/playlist"], ' +
    'a[href^="/@"], a[href^="/channel/"]')].some((a) => !a.closest(POST));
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
  // The settings' page classes, held: YouTube's player page rewrites <html>'s classes as it starts, which took
  // Hide Recommendations off the videos under a video just opened until the app came back (16 Nov).
  const holdClasses = () => {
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
    if ('ambientMode' in c && root.classList.contains('abt-no-ambient') !== !c.ambientMode) {
      root.classList.toggle('abt-no-ambient', !c.ambientMode);
    }
  };
  setInterval(() => { holdClasses(); markHistory(); hideShorts(); markPostsPage(); hidePosts(); }, 500);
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

  const onEnded = (event) => {
    if (!(event.target instanceof HTMLVideoElement) || location.pathname !== '/watch') return;
    const { autoplayNext = true, skipAutoplayDelay = true, queueHasItems = false } = config();
    // With a queue, the app plays the next queued video; YouTube's own up-next is cancelled.
    const playYouTubesNext = autoplayNext && !queueHasItems;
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
  const click = (selector, last = false) => {
    const all = document.querySelectorAll(selector);
    const el = all[last ? all.length - 1 : 0];
    if (!el || el.disabled || el.classList.contains('icon-disable')) return false;
    el.click();
    return true;
  };
  const PREV_NEXT = 'button.player-middle-controls-prev-next-button';
  window.__abtPlayer = {
    // The two buttons by position, not label (the label is in the user's language): previous first, next last.
    next: () => document.querySelectorAll(PREV_NEXT).length > 1 && click(PREV_NEXT, true),
    // Like music players: the start of this video, or the one before when already near the start.
    previous: () => {
      const v = document.querySelector('video');
      if (v && v.currentTime > 3) { v.currentTime = 0; return true; }
      if (document.querySelectorAll(PREV_NEXT).length > 1 && click(PREV_NEXT)) return true;
      if (v) v.currentTime = 0;
      return true;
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
  if (!session || !session.setActionHandler) return;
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
