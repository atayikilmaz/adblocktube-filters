// The app's own Shorts player (Features/Shorts): YouTube's embed player, one per web view, driven by the app. Each
// Short is preloaded (started muted and held at its first frame) so it plays the moment it's swiped to; it plays,
// pauses and loops on the app's word and reports its state. shorts-embed.css hides the embed's own overlay.
(() => {
  if (window.top !== window || !location.pathname.startsWith('/embed/')) return;
  const post = (message) => { try { window.webkit.messageHandlers.abtShorts.postMessage(message); } catch (_) {} };
  const player = () => document.getElementById('movie_player');
  const video = () => document.querySelector('video');
  let id = location.pathname.split('/')[2] || '';
  // The app wants it playing (it's the Short on screen).
  let wanted = false;
  let ready = false;
  let failed = false;
  let loadedAt = performance.now();
  // Hold for 2× (the app's gesture). YouTube resets the speed for each video, so it's put back as each one starts.
  let rate = 1;
  const applyRate = () => {
    const v = video();
    if (v && v.playbackRate !== rate) v.playbackRate = rate;
  };
  document.addEventListener('playing', applyRate, true);
  document.addEventListener('ratechange', applyRate, true);

  const report = () => {
    const v = video();
    post({
      type: 'state', id,
      playing: wanted && !!v && !v.paused,
      time: v ? v.currentTime : 0,
      duration: v && isFinite(v.duration) ? v.duration : 0,
    });
  };
  const checkReady = () => {
    const v = video();
    if (ready || !v || v.readyState < 2 || v.videoWidth === 0) return;
    ready = true;
    stopErrorWatch();
    post({ type: 'ready', id });
  };
  const unmute = () => {
    const p = player();
    if (p && p.isMuted && p.isMuted()) p.unMute();
    const v = video();
    if (v) v.muted = false;
  };
  const start = () => {
    const p = player();
    unmute();
    if (p && p.playVideo) p.playVideo(); else if (video()) video().play().catch(() => {});
  };
  // The app's Shorts quality (Settings → YouTube, or Data Saver's): YouTube's label (`hd720`, `large`, …) in the
  // address's fragment (`#abtq=`) for the page's first Short, then from `setQuality` for each one loaded after. Given
  // to YouTube's player before a Short starts, so it starts at that quality (set once it plays, the stream switched
  // and stalled). Absent (an older app, or Auto), YouTube picks as it always did. Measured 6 Dec 2026: held to
  // hd720, the next Shorts played 720×1280 with no wait.
  const QUALITY = /^(hd1080|hd720|large|medium|small)$/;
  const known = (value) => (QUALITY.test(value || '') ? value : '');
  let quality = known(new URLSearchParams(location.hash.slice(1)).get('abtq'));
  let capped = false;
  // YouTube keeps a quality set this way for a year (`yt-player-quality` in the embed's storage, which nothing else
  // writes: the embed has no quality menu), and plays every Short at it after. Auto lets go of it before YouTube's
  // player reads it. The app's four Shorts players share that storage: one held to a quality (on cellular, say) left
  // it there for the others, so Auto checks it again before each Short.
  // A page's first Short starts from that stored quality alone: asked as the page starts, YouTube's player took no
  // range and played it at 1080p (7 Dec 2026). So the quality is stored here, as YouTube stores it, before its player
  // reads it; set by hand on a playing Short, YouTube stored `{"quality":480,"previousQuality":1080}` for `large`.
  const STORED = 'yt-player-quality';
  const HEIGHTS = { hd1080: 1080, hd720: 720, large: 480, medium: 360, small: 240 };
  const YEAR = 365 * 24 * 3600 * 1000;
  const stored = () => { try { return localStorage.getItem(STORED) !== null; } catch (_) { return false; } };
  const forget = () => { try { localStorage.removeItem(STORED); } catch (_) {} };
  const store = () => {
    const height = HEIGHTS[quality];
    if (!height) return;
    const now = Date.now();
    try {
      localStorage.setItem(STORED, JSON.stringify({
        data: JSON.stringify({ quality: height, previousQuality: height }), expiration: now + YEAR, creation: now,
      }));
    } catch (_) {}
  };
  if (quality) store(); else forget();
  const applyQuality = () => {
    const p = player();
    const held = !!quality || capped || stored();
    if (quality) store();
    if (p && p.setPlaybackQualityRange && held) {
      try {
        p.setPlaybackQualityRange(quality || 'auto', quality || 'auto');
        capped = !!quality;
      } catch (_) {}
    }
    if (!quality) forget();
  };
  // Loads the stream and its first frames without a sound; the `playing` handler holds it at the start.
  const prime = () => {
    if (wanted) { start(); return; }
    const p = player();
    if (p && p.mute) p.mute();
    if (video()) video().muted = true;
    if (p && p.playVideo) p.playVideo(); else if (video()) video().play().catch(() => {});
  };

  document.addEventListener('playing', (event) => {
    const v = event.target;
    if (!(v instanceof HTMLVideoElement)) return;
    if (wanted) {
      unmute();
    } else {
      const p = player();
      if (p && p.pauseVideo) p.pauseVideo(); else v.pause();
      v.currentTime = 0;
    }
    checkReady();
    report();
  }, true);
  for (const type of ['pause', 'waiting', 'loadeddata', 'canplay', 'seeked']) {
    document.addEventListener(type, () => { checkReady(); report(); }, true);
  }
  document.addEventListener('ended', (event) => {
    if (!wanted) return;
    event.target.currentTime = 0;
    start();
  }, true);
  let lastReport = 0;
  document.addEventListener('timeupdate', () => {
    const now = performance.now();
    if (!wanted || now - lastReport < 500) return;
    lastReport = now;
    report();
  }, true);

  // A Short that can't play here (embedding turned off, removed): the app shows it on YouTube's own page instead.
  // YouTube's embed now draws its errors as an interstitial ("This video is unavailable, Error code: 152"), not
  // `.ytp-error`: unseen, such a Short sat on its first frame for good and the feed kept bringing it back (12 Dec).
  // A playing or preloaded Short has no interstitial at all (checked on the iPhone). It sits in #player-controls,
  // which shorts-embed.css hides, so it has no box: it counts once it has words in it.
  // Observed via MutationObserver (plus a delayed fallback check) and disconnected immediately once the video is
  // ready or failed (zero steady-state 400 ms setInterval polling across pooled Shorts web views).
  const errorScreen = () => {
    const old = document.querySelector('.ytp-error');
    if (old && old.getClientRects && old.getClientRects().length > 0) return old;
    const screen = document.querySelector('yt-player-interstitial-renderer');
    return screen && (screen.textContent || '').trim() ? screen : null;
  };
  let errorObserver = null;
  let errorFallback = null;
  const stopErrorWatch = () => {
    if (errorObserver) { errorObserver.disconnect(); errorObserver = null; }
    if (errorFallback && typeof clearTimeout === 'function') clearTimeout(errorFallback);
    errorFallback = null;
  };
  const checkError = () => {
    if (failed || ready || performance.now() - loadedAt < 800) return;
    const error = errorScreen();
    if (error) {
      failed = true;
      stopErrorWatch();
      post({ type: 'error', id, message: (error.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200) });
    }
  };
  const startErrorWatch = () => {
    stopErrorWatch();
    if (failed || ready) return;
    if (typeof MutationObserver !== 'undefined') {
      const host = document.body || player() || document.documentElement;
      if (host) {
        errorObserver = new MutationObserver(checkError);
        errorObserver.observe(host, {
          childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style'],
        });
      }
    }
    errorFallback = setTimeout(checkError, 1500);
  };

  window.__abtShort = {
    load(next) {
      if (next === id && !failed) return;
      const p = player();
      if (failed || !p || !p.loadVideoById) {
        // With the quality, which the page reads from the fragment (the app loads a failed page afresh itself).
        location.replace(`/embed/${next}${location.search}${quality ? `#abtq=${quality}` : ''}`);
        return;
      }
      id = next;
      ready = false;
      loadedAt = performance.now();
      if (!wanted && p.mute) p.mute();
      applyQuality();
      startErrorWatch();
      p.loadVideoById({ videoId: next });
    },
    play() { wanted = true; start(); report(); },
    // Muted too: a paused Short with its sound on stays WebKit's pick for the lock screen, and came back there
    // later in place of what played since. Playing turns the sound back on.
    pause() {
      wanted = false;
      const p = player();
      if (p && p.pauseVideo) p.pauseVideo(); else if (video()) video().pause();
      if (p && p.mute) p.mute();
      if (video()) video().muted = true;
      report();
    },
    setRate(value) { rate = value; applyRate(); },
    // The quality for the Shorts loaded from now on ('' for YouTube's choice); the one playing keeps its own, as
    // switching it would stall it.
    setQuality(value) { quality = known(value); },
    // Coming back on screen (after Control Center, a call): the picture is drawn again. The sound and the time went
    // on, but the video stayed black (16 Nov); hiding and showing it for a frame makes WebKit lay its layer again.
    repaint() {
      const v = video();
      if (!v) return;
      v.style.visibility = 'hidden';
      requestAnimationFrame(() => requestAnimationFrame(() => { v.style.visibility = ''; }));
    },
    // Fill the screen (cropping the sides) or fit the whole video (shorts-embed.css).
    setFill(on) { document.documentElement.classList.toggle('abt-fill', !!on); },
    seek(seconds) {
      const p = player();
      if (p && p.seekTo) p.seekTo(seconds, true); else if (video()) video().currentTime = seconds;
    },
  };

  // Once YouTube's player is up: tell the app, and start loading the Short.
  const began = performance.now();
  const boot = setInterval(() => {
    const p = player();
    if (p && p.playVideo) {
      clearInterval(boot);
      post({ type: 'loaded', id });
      applyQuality();
      startErrorWatch();
      prime();
    } else if (performance.now() - began > 15000) {
      clearInterval(boot);
    }
  }, 100);
})();
