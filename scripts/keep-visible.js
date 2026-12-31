// Keeps web media playing when the tab is hidden, the app is in the background or the screen is locked.
// Spoofs visibility ONLY while an HTMLMediaElement in this page is actively playing (or during a brief
// transition window for WebKit's background pause-and-resume, track switches, or lock-screen play/skip).
// When idle, paused, or played natively by AVPlayer (`__abtVideoNative` / `__abtMusicNative`), real
// visibility propagates so WebKit and the site throttle timers and animations cleanly.
(() => {
  if (window.__abtKeepVisible) return;
  window.__abtKeepVisible = true;
  if (window.__abtVideoNative === true || window.__abtMusicNative === true) return;

  const playing = new Set();
  let graceUntil = 0;

  const grantGrace = (ms) => {
    const until = Date.now() + ms;
    if (until > graceUntil) graceUntil = until;
  };
  window.__abtKeepVisibleGrace = (ms = 8000) => {
    if (window.__abtVideoNative === true || window.__abtMusicNative === true) return;
    grantGrace(Number(ms) > 0 ? Number(ms) : 8000);
  };

  const targetMedia = (event) => {
    const el = (event.composedPath && event.composedPath()[0]) || event.target;
    return el instanceof HTMLMediaElement ? el : null;
  };

  const onPlay = (event) => {
    const el = targetMedia(event);
    if (!el || el.__abtDead || el.muted) return;
    playing.add(el);
    grantGrace(5000);
  };
  const onVolume = (event) => {
    const el = targetMedia(event);
    if (!el || el.__abtDead || el.muted || el.paused || el.ended) return;
    playing.add(el);
    grantGrace(5000);
  };
  const onLoadStart = (event) => {
    const el = targetMedia(event);
    if (!el || el.__abtDead || el.muted) return;
    // Extend an active track-transition grace window while the next song buffers on a slow network.
    if (playing.size > 0 || Date.now() < graceUntil) grantGrace(8000);
  };
  const onStop = (event) => {
    const el = targetMedia(event);
    if (!el) return;
    if (playing.delete(el)) {
      // WebKit briefly pauses media on entering background before MediaController resumes it,
      // and track transitions (`ended`, `emptied`, `abort`) need a window to start the next song.
      grantGrace(event.type === 'pause' ? 5000 : 10000);
    }
  };
  for (const type of ['play', 'playing']) document.addEventListener(type, onPlay, true);
  document.addEventListener('volumechange', onVolume, true);
  document.addEventListener('loadstart', onLoadStart, true);
  for (const type of ['pause', 'ended', 'emptied', 'abort']) document.addEventListener(type, onStop, true);

  const shouldSpoof = () => {
    if (window.__abtVideoNative === true || window.__abtMusicNative === true) return false;
    for (const el of playing) {
      if (el.__abtDead) {
        playing.delete(el);
      } else if (!el.isConnected || el.ended) {
        playing.delete(el);
        grantGrace(10000);
      } else if (el.paused) {
        playing.delete(el);
        grantGrace(5000);
      }
    }
    return playing.size > 0 || Date.now() < graceUntil;
  };

  const wrapGetter = (target, key, spoofed) => {
    const desc = Object.getOwnPropertyDescriptor(target, key);
    const origGet = desc && desc.get;
    try {
      Object.defineProperty(target, key, {
        configurable: true,
        enumerable: desc ? desc.enumerable : true,
        get() {
          if (shouldSpoof()) return spoofed;
          return origGet ? origGet.call(this) : spoofed;
        },
      });
    } catch (_) {}
  };

  wrapGetter(Document.prototype, 'hidden', false);
  wrapGetter(Document.prototype, 'webkitHidden', false);
  wrapGetter(Document.prototype, 'visibilityState', 'visible');
  wrapGetter(Document.prototype, 'webkitVisibilityState', 'visible');

  const origHasFocus = Document.prototype.hasFocus;
  Document.prototype.hasFocus = function () {
    if (shouldSpoof()) return true;
    return origHasFocus ? origHasFocus.call(this) : true;
  };

  const swallow = (event) => {
    if (shouldSpoof()) event.stopImmediatePropagation();
  };
  for (const type of ['visibilitychange', 'webkitvisibilitychange']) {
    document.addEventListener(type, swallow, true);
    window.addEventListener(type, swallow, true);
  }
})();
