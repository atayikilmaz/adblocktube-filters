// Connects the page's audio/video to the app's native player UI (mini player, Now Playing, sleep timer, PiP).
// Reports state to `window.webkit.messageHandlers.abtMedia`; the app calls `window.__abt.*` to control playback.
(() => {
  if (window.__abt) return;
  const post = (message) => {
    try { window.webkit.messageHandlers.abtMedia.postMessage(message); } catch (_) {}
  };

  let active = null;
  let lastTick = 0;
  let fadeTimer = null;

  const isNativeManaged = () => window.__abtVideoNative === true || window.__abtMusicNative === true;

  // OTA fallback for AdBlockTube 1.12 binaries whose ScriptLibrary omitted keep-visible.js on youtube-music
  // when NativeMusicPlayer.isEnabled was true: signed-out YouTube Music sets `__abtMusicNative = false` and
  // plays via WebKit, so install playback-gated visibility spoofing here when keep-visible.js was not injected.
  if (window.__abtMusicNative === false && !window.__abtKeepVisible) {
    window.__abtKeepVisible = true;
    const kvPlaying = new Set();
    let kvGraceUntil = 0;
    const kvGrant = (ms) => {
      const until = Date.now() + ms;
      if (until > kvGraceUntil) kvGraceUntil = until;
    };
    window.__abtKeepVisibleGrace = (ms = 8000) => {
      if (isNativeManaged()) return;
      kvGrant(Number(ms) > 0 ? Number(ms) : 8000);
    };
    const kvTarget = (event) => {
      const el = (event.composedPath && event.composedPath()[0]) || event.target;
      return el instanceof HTMLMediaElement ? el : null;
    };
    const kvPlay = (event) => {
      const el = kvTarget(event);
      if (!el || el.__abtDead || el.muted) return;
      kvPlaying.add(el);
      kvGrant(5000);
    };
    const kvVolume = (event) => {
      const el = kvTarget(event);
      if (!el || el.__abtDead || el.muted || el.paused || el.ended) return;
      kvPlaying.add(el);
      kvGrant(5000);
    };
    const kvLoadStart = (event) => {
      const el = kvTarget(event);
      if (!el || el.__abtDead || el.muted) return;
      if (kvPlaying.size > 0 || Date.now() < kvGraceUntil) kvGrant(8000);
    };
    const kvStop = (event) => {
      const el = kvTarget(event);
      if (!el) return;
      if (kvPlaying.delete(el)) kvGrant(event.type === 'pause' ? 5000 : 10000);
    };
    for (const type of ['play', 'playing']) document.addEventListener(type, kvPlay, true);
    document.addEventListener('volumechange', kvVolume, true);
    document.addEventListener('loadstart', kvLoadStart, true);
    for (const type of ['pause', 'ended', 'emptied', 'abort']) document.addEventListener(type, kvStop, true);
    const kvShouldSpoof = () => {
      if (isNativeManaged()) return false;
      for (const el of kvPlaying) {
        if (el.__abtDead) {
          kvPlaying.delete(el);
        } else if (!el.isConnected || el.ended) {
          kvPlaying.delete(el);
          kvGrant(10000);
        } else if (el.paused) {
          kvPlaying.delete(el);
          kvGrant(5000);
        }
      }
      return kvPlaying.size > 0 || Date.now() < kvGraceUntil;
    };
    const kvWrap = (target, key, spoofed) => {
      const desc = Object.getOwnPropertyDescriptor(target, key);
      const origGet = desc && desc.get;
      try {
        Object.defineProperty(target, key, {
          configurable: true,
          enumerable: desc ? desc.enumerable : true,
          get() {
            if (kvShouldSpoof()) return spoofed;
            return origGet ? origGet.call(this) : spoofed;
          },
        });
      } catch (_) {}
    };
    kvWrap(Document.prototype, 'hidden', false);
    kvWrap(Document.prototype, 'webkitHidden', false);
    kvWrap(Document.prototype, 'visibilityState', 'visible');
    kvWrap(Document.prototype, 'webkitVisibilityState', 'visible');
    const kvOrigHasFocus = Document.prototype.hasFocus;
    Document.prototype.hasFocus = function () {
      if (kvShouldSpoof()) return true;
      return kvOrigHasFocus ? kvOrigHasFocus.call(this) : true;
    };
    const kvSwallow = (event) => {
      if (kvShouldSpoof()) event.stopImmediatePropagation();
    };
    for (const type of ['visibilitychange', 'webkitvisibilitychange']) {
      document.addEventListener(type, kvSwallow, true);
      window.addEventListener(type, kvSwallow, true);
    }
  }

  const keepVisible = (ms = 8000) => {
    if (!isNativeManaged() && typeof window.__abtKeepVisibleGrace === 'function') {
      window.__abtKeepVisibleGrace(ms);
    }
  };

  // A pause or play from the lock screen, Control Center, the Dynamic Island or headphones reaches the page as a
  // media session action; a pause the system makes for another app's sound never does. The page's handlers for
  // the two are wrapped (ours stand in until it sets its own), and the report of the pause or play that follows
  // says it was the user's. The app could not tell otherwise: in the background WebKit's sound counts as "other
  // audio" for seconds after any pause (iPhone 15, 16 Nov), so every lock-screen pause of a page looked like an
  // interruption and played on half a second later.
  let userActionAt = 0;
  const mediaSession = navigator.mediaSession;
  if (!isNativeManaged() && mediaSession && window.MediaSession && MediaSession.prototype.setActionHandler) {
    const setHandler = MediaSession.prototype.setActionHandler;
    const marked = (action, handler) => (details) => {
      userActionAt = Date.now();
      if (action === 'play') keepVisible(8000);
      if (handler) return handler(details);
      const el = media();
      if (el) { if (action === 'pause') el.pause(); else el.play(); }
      return undefined;
    };
    MediaSession.prototype.setActionHandler = function (action, handler) {
      if (action === 'pause' || action === 'play') return setHandler.call(this, action, marked(action, handler));
      return setHandler.call(this, action, handler);
    };
    for (const action of ['pause', 'play']) {
      try { setHandler.call(mediaSession, action, marked(action, null)); } catch (_) {}
    }
  }

  const isMedia = (el) => el instanceof HTMLMediaElement;
  // Muted, tiny or ad media (feed previews, ad slots) never becomes "now playing". A hidden player (no size at
  // all) is audio playback, so it counts, and so does YouTube Music's player whatever its size: a song started
  // from the app's native pages plays in its small docked artwork, which youtube-music.css keeps invisible.
  const isHidden = (el) => el.clientWidth === 0 && el.clientHeight === 0;
  const isMusicPlayer = (el) => location.hostname === 'music.youtube.com' && el.closest('ytmusic-player') !== null;
  const isRealPlayback = (el) =>
    !el.muted && el.closest('.ad-showing, .ad-interrupting') === null &&
    (el instanceof HTMLAudioElement || isHidden(el) || isMusicPlayer(el) ||
      (el.clientWidth >= 120 && el.clientHeight >= 68) ||
      document.pictureInPictureElement === el || el.webkitDisplayingFullscreen);

  const metadata = () => {
    const meta = navigator.mediaSession && navigator.mediaSession.metadata;
    const artwork = meta && meta.artwork && meta.artwork.length ? meta.artwork[meta.artwork.length - 1].src : null;
    const ogImage = document.querySelector('meta[property="og:image"]');
    return {
      title: (meta && meta.title) || document.title.replace(/ - YouTube( Music)?$/, ''),
      artist: (meta && meta.artist) || '',
      artwork: artwork || (ogImage && ogImage.content) || null,
    };
  };

  // WebKit leaves the lock screen's artwork blank for YouTube's smaller thumbnails (mqdefault, sddefault) but
  // shows hqdefault, so a YouTube thumbnail goes to the system as that. The page (and the app's mini player)
  // still reads the site's own.
  const lockScreenMetadata = (meta) => {
    if (!meta || typeof MediaMetadata === 'undefined' || !meta.artwork || !meta.artwork.length) return meta;
    const ids = meta.artwork.map((a) => (a.src.match(/^https:\/\/i\.ytimg\.com\/vi\/([\w-]{11})\//) || [])[1]);
    if (!ids[0] || ids.some((id) => id !== ids[0])) return meta;
    const src = `https://i.ytimg.com/vi/${ids[0]}/hqdefault.jpg`;
    if (meta.artwork.length === 1 && meta.artwork[0].src === src) return meta;
    try {
      return new MediaMetadata({
        title: meta.title, artist: meta.artist, album: meta.album,
        artwork: [{ src, sizes: '480x360', type: 'image/jpeg' }],
      });
    } catch (_) { return meta; }
  };
  const metadataProperty = window.MediaSession && Object.getOwnPropertyDescriptor(MediaSession.prototype, 'metadata');
  if (!isNativeManaged() && metadataProperty && metadataProperty.get && metadataProperty.set && navigator.mediaSession) {
    let siteMetadata = metadataProperty.get.call(navigator.mediaSession);
    try {
      Object.defineProperty(MediaSession.prototype, 'metadata', {
        configurable: true,
        enumerable: metadataProperty.enumerable,
        get() { return siteMetadata; },
        set(value) {
          siteMetadata = value;
          metadataProperty.set.call(this, lockScreenMetadata(value));
        },
      });
    } catch (_) {}
  }

  // The lock screen, Control Center and Dynamic Island show the page's media info. YouTube's mobile site leaves
  // out artwork, so the video's thumbnail (or the page's preview image) is filled in.
  const ensureArtwork = () => {
    const session = navigator.mediaSession;
    if (!session || typeof MediaMetadata === 'undefined') return;
    const current = session.metadata;
    if (current && current.artwork && current.artwork.length) return;
    const id = new URLSearchParams(location.search).get('v') || (location.pathname.match(/\/shorts\/([\w-]{11})/) || [])[1];
    const preview = document.querySelector('meta[property="og:image"]');
    const src = id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : preview && preview.content;
    if (!src) return;
    const info = metadata();
    try {
      session.metadata = new MediaMetadata({
        title: info.title, artist: info.artist, album: (current && current.album) || '',
        artwork: [{ src, sizes: '480x360', type: 'image/jpeg' }],
      });
    } catch (_) {}
  };

  const state = (type, el) => ({
    type,
    currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
    duration: Number.isFinite(el.duration) ? el.duration : 0,
    paused: el.paused,
    rate: el.playbackRate,
    isVideo: el instanceof HTMLVideoElement,
    pageURL: location.href,
    userAction: Date.now() - userActionAt < 1500,
    ...metadata(),
  });

  const handle = (event) => {
    const el = event.target;
    if (!isMedia(el)) return;
    switch (event.type) {
      case 'playing':
        // Picture in Picture starts from its button only, never as the app is left.
        if (el.autoPictureInPicture) el.autoPictureInPicture = false;
        if (el.hasAttribute('autopictureinpicture')) el.removeAttribute('autopictureinpicture');
        if (!isRealPlayback(el)) return;
        active = el;
        ensureArtwork();
        post(state('playing', el));
        // Heard as it started: the check for a video already playing before this script listened (`restorePoll`)
        // has nothing left to find, and its own report repeated this one.
        sawPlayback = true;
        break;
      case 'volumechange':
        // Muted previews that get unmuted (or a muted autoplay the user unmutes) become real playback.
        if (el !== active && !el.paused && isRealPlayback(el)) {
          active = el;
          post(state('playing', el));
        }
        break;
      case 'pause':
      case 'ended':
      case 'ratechange':
      case 'loadedmetadata':
        if (el === active) post(state(event.type, el));
        break;
      case 'timeupdate': {
        const now = Date.now();
        if (el === active && now - lastTick > 1000) {
          lastTick = now;
          ensureArtwork();
          post(state('timeupdate', el));
        }
        break;
      }
      case 'webkitbeginfullscreen':
        post({ type: 'fullscreen', on: true });
        break;
      case 'webkitendfullscreen':
        post({ type: 'fullscreen', on: false });
        break;
    }
  };
  let sawPlayback = false;
  if (!isNativeManaged()) {
    for (const type of ['playing', 'volumechange', 'pause', 'ended', 'ratechange', 'loadedmetadata', 'timeupdate',
      'webkitbeginfullscreen', 'webkitendfullscreen']) {
      document.addEventListener(type, handle, true);
    }
    // A video that starts playing before this script was listening (a restored page brings its player back by
    // itself): check once on DOMContentLoaded / load / pageshow rather than polling twice a second for 30 s.
    const checkRestored = () => {
      if (sawPlayback) return;
      const el = active || document.querySelector('video, audio');
      if (el && !el.__abtDead && !el.paused && el.currentTime > 0 && isRealPlayback(el)) {
        active = el;
        sawPlayback = true;
        ensureArtwork();
        post(state('playing', el));
      }
    };
    document.addEventListener('DOMContentLoaded', () => setTimeout(checkRestored, 500), { once: true });
    window.addEventListener('load', () => setTimeout(checkRestored, 500), { once: true });
    window.addEventListener('pageshow', checkRestored);
    // Picture in Picture closed as a playlist or the queue moved on (user feedback, 20 Nov): when the window opens and
    // closes, and what the video in it does meanwhile (a new source, an element swapped), for the app's journal.
    const navPost = (message) => {
      try { window.webkit.messageHandlers.abtNav.postMessage(message); } catch (_) {}
    };
    const inPiP = (el) => el instanceof HTMLVideoElement && el.webkitPresentationMode === 'picture-in-picture';
    const pipNote = (event) => {
      const el = event.target;
      if (!(el instanceof HTMLVideoElement)) return;
      const relevant = event.type === 'webkitpresentationmodechanged' || inPiP(el);
      if (!relevant) return;
      navPost({ type: 'pipNote', event: event.type, mode: el.webkitPresentationMode || '', connected: el.isConnected,
        path: location.pathname + location.search, time: Math.round(el.currentTime || 0) });
    };
    for (const type of ['webkitpresentationmodechanged', 'loadstart', 'emptied', 'ended']) {
      document.addEventListener(type, pipNote, true);
    }
    document.addEventListener('fullscreenchange', () => post({ type: 'fullscreen', on: !!document.fullscreenElement }));
    document.addEventListener('webkitfullscreenchange', () =>
      post({ type: 'fullscreen', on: !!document.webkitFullscreenElement }));
  }

  const media = () => (active && active.isConnected ? active : document.querySelector('video, audio'));
  const withMedia = (fn) => { const el = media(); if (el) fn(el); return !!el; };

  window.__abt = {
    play: () => { keepVisible(8000); return withMedia((el) => { el.volume = 1; el.play(); }); },
    pause: () => withMedia((el) => el.pause()),
    toggle: () => withMedia((el) => { if (el.paused) { keepVisible(8000); el.play(); } else { el.pause(); } }),
    seek: (time) => withMedia((el) => { el.currentTime = Math.max(0, time); }),
    skip: (delta) => withMedia((el) => { el.currentTime = Math.max(0, el.currentTime + delta); }),
    // Through YouTube's player where there is one, so its own state agrees (`youtube-playback.js`); the element too,
    // for every other site and for a player that ignores it.
    setRate: (rate) => withMedia((el) => {
      if (el.__abtSpeedGuard) { el.removeEventListener('ratechange', el.__abtSpeedGuard); el.__abtSpeedGuard = null; }
      const player = el.closest && el.closest('.html5-video-player');
      if (player && typeof player.setPlaybackRate === 'function' && !window.__abtSpeedHolding) player.setPlaybackRate(rate);
      if (el.playbackRate !== rate) el.playbackRate = rate;
    }),
    // Leaving the app: media keeps playing in the background; Picture in Picture starts only from its button.
    pip: () => withMedia((el) => {
      if (!(el instanceof HTMLVideoElement)) return;
      // Sites (YouTube) opt their player out of PiP; we opt it back in.
      el.disablePictureInPicture = false;
      el.removeAttribute('disablepictureinpicture');
      const mode = el.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
      el.webkitSetPresentationMode(mode);
    }),
    airplay: () => withMedia((el) => el.webkitShowPlaybackTargetPicker && el.webkitShowPlaybackTargetPicker()),
    // Native iOS player (system controls, PiP, AirPlay) instead of the site's own fullscreen.
    fullscreen: () => withMedia((el) => el instanceof HTMLVideoElement && el.webkitEnterFullscreen()),
    exitFullscreen: () => withMedia((el) => {
      if (el.webkitDisplayingFullscreen) el.webkitExitFullscreen();
      if (document.fullscreenElement) document.exitFullscreen();
    }),
    // In-page navigation (single-page sites): a same-origin link click the site's own router handles.
    navigate: (href) => {
      // YouTube Music, a song or playlist: its app's own navigation, in place. A link of ours there reloaded the
      // whole page (measured 10 Nov: everything the page held was gone after the first song), which lost the
      // menus the app's native screens had read from it, so Play next and Add to queue then did nothing.
      const music = location.hostname === 'music.youtube.com' && document.querySelector('ytmusic-app');
      if (music) {
        let url = null;
        try { url = new URL(href, location.href); } catch (_) {}
        if (url && url.hostname === location.hostname && url.pathname === '/watch') {
          const watchEndpoint = {};
          const query = url.searchParams;
          if (query.get('v')) watchEndpoint.videoId = query.get('v');
          if (query.get('list')) watchEndpoint.playlistId = query.get('list');
          if (query.get('params')) watchEndpoint.params = query.get('params');
          if (query.get('index') && !Number.isNaN(Number(query.get('index')))) watchEndpoint.index = Number(query.get('index'));
          if (watchEndpoint.videoId || watchEndpoint.playlistId) {
            keepVisible(10000);
            music.dispatchEvent(new CustomEvent('yt-navigate', {
              bubbles: true, composed: true, detail: { endpoint: { watchEndpoint } },
            }));
            return true;
          }
        }
      }
      if (!window.__abtInternalNav) {
        if (typeof window.__abtOnExternalNavigate === 'function') {
          try {
            if (window.__abtOnExternalNavigate(href) === false) return false;
          } catch (_) {}
        }
        try {
          const u = new URL(href, location.href);
          if (u.pathname === '/watch') {
            const targetID = u.searchParams.get('v');
            if (targetID) {
              window.__abtSwiftSwitchAt = Date.now();
              window.__abtSwiftSwitchID = targetID;
            }
          }
        } catch (_) {}
      }
      const link = document.createElement('a');
      link.href = href;
      link.style.display = 'none';
      const host = document.querySelector('ytm-app') || document.body || document.documentElement;
      if (!host) return false;
      host.appendChild(link);
      // The app's own move: the player page's link handler (youtube-player.js) must let it through to the site's
      // router. Caught there, it went back to the app as a new "open this video", which navigated again, thousands
      // of times a second, until the app gave up and reloaded the whole page 2.5 s later.
      window.__abtNavigating = true;
      try { link.click(); } finally { window.__abtNavigating = false; }
      link.remove();
      return true;
    },
    // After the app loads a queued video: YouTube starts it muted ("tap to unmute"); turn the sound on.
    unmuteWhenPlaying: () => {
      if (isNativeManaged()) return true;
      let tries = 0;
      const timer = setInterval(() => {
        tries += 1;
        const el = document.querySelector('video');
        if (el && !el.paused && el.readyState > 2) {
          el.muted = false;
          el.volume = 1;
          const button = [...document.querySelectorAll('button, [role="button"]')]
            .find((b) => /unmute/i.test(b.getAttribute('aria-label') || b.textContent || ''));
          if (button) button.click();
          clearInterval(timer);
        }
        if (tries > 100) clearInterval(timer);
      }, 100);
      return true;
    },
    // The app resumed a saved video in the mini player: start it once it can play (an off-screen page doesn't
    // autoplay by itself).
    playWhenReady: () => {
      if (isNativeManaged()) return true;
      keepVisible(8000);
      let tries = 0;
      const timer = setInterval(() => {
        tries += 1;
        const el = document.querySelector('video, audio');
        if (el && el.readyState >= 2) {
          keepVisible(8000);
          if (el.paused) el.play();
          clearInterval(timer);
        }
        if (tries > 100) clearInterval(timer);
      }, 100);
      return true;
    },
    // A tab restored from the last launch has its video back at its saved moment (and playing if it was): the
    // mini player shows that moment again instead of the page's first reports from the start.
    resumed: () => post({ type: 'resumed' }),
    // Sleep timer: lower the volume over a few seconds, then pause.
    fadeOutAndPause: (seconds) => withMedia((el) => {
      clearInterval(fadeTimer);
      const start = el.volume;
      const steps = Math.max(1, Math.round(seconds * 10));
      let step = 0;
      fadeTimer = setInterval(() => {
        step += 1;
        el.volume = Math.max(0, start * (1 - step / steps));
        if (step >= steps) { clearInterval(fadeTimer); el.pause(); el.volume = start; }
      }, 100);
    }),
  };
})();
