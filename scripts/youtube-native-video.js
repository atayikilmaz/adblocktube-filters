// YouTube videos in the app's own player (NativeVideoPlayer), when Settings → YouTube → Video Player says so.
//
// The page's media is dead from birth (as on YouTube Music: it can't load or play, Media Source is gone) and the page
// only shows the video's title, actions, comments and related videos. It tells the app which video it is on; the app
// asks YouTube for that video's streams itself (`VideoStreamSource`), signed in or not.
//
// A video the app's player couldn't play (`window.__abtVideoNativeSkip`, its id, or "*" for every video while the
// app's player rests) plays in YouTube's player as usual; the page still says which video it moves on to, so the
// app can take the next one back.
(() => {
  if (window.__abtVideoNative !== undefined || !/(^|\.)youtube\.com$/.test(location.hostname)) return;

  const post = (body) => {
    try { window.webkit.messageHandlers.abtVideoNative.postMessage(body); } catch (_) {}
  };
  const videoIDOf = (raw) => {
    try {
      const url = new URL(raw || location.href, location.href);
      return url.pathname === '/watch' ? url.searchParams.get('v') : null;
    } catch (_) { return null; }
  };
  const videoID = () => videoIDOf(location.href);
  const skip = window.__abtVideoNativeSkip;
  const skipped = !!skip && (skip === '*' || skip === videoID());
  window.__abtVideoNative = !skipped;
  post({ kind: 'page', native: !skipped, id: videoID(), reason: skipped ? 'skip' : undefined });

  // 1. The video the page is on: its first, and each one YouTube's in-page navigation moves to.
  // Driven purely by navigation hooks (no 500 ms setInterval polling).
  // Guard `history.replaceState`: YouTube's router calls `replaceState(state, '', 'https://m.youtube.com/watch?v=OLD&ra=m')`
  // ~700 ms asynchronously after a navigation. If the user already stepped to a new video via `pushState` (e.g.
  // Previous/Next), letting that stale `replaceState` overwrite `location.href` yanks the player back to `OLD` and
  // then resets the new video when its own `replaceState` lands.
  let last = null;
  let quietTimer = null;
  const scheduleQuiet = () => {};
  let onVideoChange = scheduleQuiet;

  const check = () => {
    const id = videoID();
    if (!id || id === last) return;
    if (typeof window.__abtShouldIgnoreVideo === 'function' && window.__abtShouldIgnoreVideo(id)) return;
    last = id;
    post({ kind: 'video', id });
    onVideoChange();
  };
  const deferCheck = () => queueMicrotask(check);
  for (const name of ['yt-navigate-finish', 'state-navigateend', 'yt-page-data-updated', 'popstate']) {
    window.addEventListener(name, deferCheck);
  }
  const origPushState = history.pushState;
  if (typeof origPushState === 'function') {
    history.pushState = function (...args) {
      const result = origPushState.apply(this, args);
      queueMicrotask(check);
      return result;
    };
  }
  const origReplaceState = history.replaceState;
  if (typeof origReplaceState === 'function') {
    history.replaceState = function (...args) {
      const currentID = videoID();
      const nextID = args.length >= 3 && args[2] != null ? videoIDOf(String(args[2])) : null;
      if (currentID && nextID && nextID !== currentID) {
        // Stale async `&ra=m` replaceState from an earlier video after the user already moved on: ignore it.
        return undefined;
      }
      const result = origReplaceState.apply(this, args);
      if (!currentID && nextID) queueMicrotask(check);
      return result;
    };
  }
  check();
  if (skipped) return;

  // Mark <html> so youtube-player.css hides #movie_player's dead renderers, spinners and ambient glow canvases.
  const root = document.documentElement;
  const keepClass = () => {
    if (!root.classList.contains('abt-native-video')) root.classList.add('abt-native-video');
  };
  keepClass();
  new MutationObserver(keepClass).observe(root, { attributes: true, attributeFilter: ['class'] });

  // 2. Stop YouTube's deadened `#movie_player` from sitting in buffering/stall retry loops, while preserving
  // `getPlayerResponse()` (needed by NativeVideoPlayer.pageTracking, chapters, and storyboard).
  // Defer `stopVideo()` on SPA switches until `yt-page-data-updated` or once `getPlayerResponse()` reports the new
  // `expectedID`, so `#movie_player` never clears the incoming video's response prematurely.
  const cacheResponse = (resp) => {
    const respID = resp && resp.videoDetails && resp.videoDetails.videoId;
    if (!respID) return;
    window.__abtPlayerResponse = resp;
    const map = window.__abtPlayerResponses || (window.__abtPlayerResponses = Object.create(null));
    delete map[respID];
    map[respID] = resp;
    const keys = Object.keys(map);
    if (keys.length > 10) delete map[keys[0]];
  };
  const quietPlayer = (force = false) => {
    const p = document.getElementById('movie_player');
    if (!p) return;
    try {
      const expected = videoID();
      const resp = typeof p.getPlayerResponse === 'function' ? p.getPlayerResponse() : null;
      const respID = resp && resp.videoDetails && resp.videoDetails.videoId;
      if (respID) cacheResponse(resp);
      if (!p.__abtResponseGuarded && typeof p.getPlayerResponse === 'function') {
        p.__abtResponseGuarded = true;
        const origGet = p.getPlayerResponse.bind(p);
        p.getPlayerResponse = () => {
          const id = videoID();
          const cur = origGet();
          const curID = cur && cur.videoDetails && cur.videoDetails.videoId;
          if (curID) {
            cacheResponse(cur);
            if (!id || curID === id) return cur;
          }
          const cached = (id && window.__abtPlayerResponses && window.__abtPlayerResponses[id])
            || window.__abtPlayerResponse;
          return cached && cached.videoDetails && cached.videoDetails.videoId === id ? cached : cur;
        };
      }
      if (!force && expected && respID !== expected) return;
      if (typeof p.pauseVideo === 'function') p.pauseVideo();
      if (typeof p.stopVideo === 'function') p.stopVideo();
    } catch (_) {}
  };
  let quietFallbackTimer = null;
  const scheduleQuietAfterData = () => {
    clearTimeout(quietTimer);
    clearTimeout(quietFallbackTimer);
    quietTimer = setTimeout(() => quietPlayer(false), 180);
    quietFallbackTimer = setTimeout(() => quietPlayer(true), 2200);
  };
  onVideoChange = () => {
    // Do not call `stopVideo()` synchronously at `pushState`; wait for `yt-page-data-updated` (with a safety fallback).
    clearTimeout(quietTimer);
    clearTimeout(quietFallbackTimer);
    quietFallbackTimer = setTimeout(() => quietPlayer(true), 2500);
  };
  document.addEventListener('DOMContentLoaded', scheduleQuietAfterData, { once: true });
  for (const name of ['yt-page-data-updated', 'yt-navigate-finish']) {
    window.addEventListener(name, scheduleQuietAfterData);
  }

  // 3. Media that can't play.
  const deaden = (el) => {
    if (el.__abtDead) return el;
    el.__abtDead = true;
    try { el.muted = true; el.setAttribute('muted', ''); } catch (_) {}
    el.play = () => Promise.resolve();
    el.pause = () => {};
    el.load = () => {};
    for (const key of ['src', 'srcObject']) {
      try { Object.defineProperty(el, key, { configurable: true, get: () => (key === 'src' ? '' : null), set: () => {} }); } catch (_) {}
    }
    try { Element.prototype.removeAttribute.call(el, 'src'); } catch (_) {}
    return el;
  };
  const createElement = Document.prototype.createElement;
  Document.prototype.createElement = function (tag, options) {
    const el = createElement.call(this, tag, options);
    if (typeof tag === 'string' && /^(video|audio)$/i.test(tag)) deaden(el);
    return el;
  };
  const setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if (this.__abtDead && /^src$/i.test(name)) return undefined;
    return setAttribute.call(this, name, value);
  };
  for (const name of ['MediaSource', 'ManagedMediaSource', 'WebKitMediaSource']) {
    try { Object.defineProperty(window, name, { configurable: true, get: () => undefined }); } catch (_) {}
  }
  // Media the parser or innerHTML made (not through createElement): skip comments and related video cards so
  // scrolling/reading comments never runs `querySelectorAll('video, audio')`.
  const MEDIA = /^(VIDEO|AUDIO)$/;
  const SKIP_SUBTREE = /^(YTM-COMMENT-THREAD-RENDERER|YTM-COMMENT-RENDERER|YTM-COMPACT-VIDEO-RENDERER|YTM-VIDEO-WITH-CONTEXT-RENDERER|YTM-RICH-ITEM-RENDERER|YT-LOCKUP-VIEW-MODEL|YTM-PLAYLIST-VIDEO-RENDERER)$/;
  const sweepAdded = (node) => {
    if (node.nodeType !== 1) return;
    const tag = node.tagName;
    if (MEDIA.test(tag)) { deaden(node); return; }
    if (node.id === 'movie_player') setTimeout(() => quietPlayer(false), 150);
    if (SKIP_SUBTREE.test(tag)) return;
    if (node.firstElementChild) node.querySelectorAll('video, audio').forEach(deaden);
  };
  new MutationObserver((records) => {
    for (const record of records) {
      const target = record.target;
      if (target && target.nodeType === 1 && SKIP_SUBTREE.test(target.tagName)) continue;
      record.addedNodes.forEach(sweepAdded);
    }
  }).observe(document, { childList: true, subtree: true });
  document.querySelectorAll('video, audio').forEach(deaden);

  // 4. Timestamps (in the description, a comment, a chapter: links to this video at a time) seek the app's player;
  // YouTube's own code would seek its dead one, and the video went on where it was (App Store review, 10 Dec).
  // Only apps that take the seek say so (`__abtVideoNativeSeeks`); older ones leave the tap to YouTube.
  if (!window.__abtVideoNativeSeeks) return;
  const secondsOf = (raw) => {
    if (raw === null || raw === undefined) return null;
    const text = String(raw).trim();
    if (!text) return null;
    if (/^\d+(?:\.\d+)?s?$/i.test(text)) {
      const n = Number(text.replace(/s$/i, ''));
      return Number.isFinite(n) && n >= 0 ? n : null;
    }
    if (/^\d+(?::\d{1,2}){1,2}(?:\.\d+)?$/.test(text)) {
      const n = text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
      return Number.isFinite(n) && n >= 0 ? n : null;
    }
    const parts = text.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/i);
    if (!parts || !(parts[1] || parts[2] || parts[3])) return null;
    const n = Number(parts[1] || 0) * 3600 + Number(parts[2] || 0) * 60 + Number(parts[3] || 0);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const sameVideoTimestamp = (url, id) => {
    const host = url.hostname.toLowerCase();
    const isYT = host === 'youtube.com' || host.endsWith('.youtube.com');
    const isShort = host === 'youtu.be' || host.endsWith('.youtu.be');
    let matches = false;
    if (isYT && url.pathname === '/watch') {
      const target = url.searchParams.get('v');
      matches = !target || target === id;
    } else if (isShort) {
      const target = url.pathname.replace(/^\/+/, '').split('/')[0];
      matches = !!target && target === id;
    }
    if (!matches) return null;
    const raw = url.searchParams.get('t') || url.searchParams.get('start')
      || ((url.hash.match(/^#t=([^&]+)/i) || [])[1] || null);
    return secondsOf(raw);
  };
  document.addEventListener('click', (event) => {
    if (window.__abtNavigating) return;
    const target = event.target instanceof Element ? event.target : event.target && event.target.parentElement;
    const link = target && target.closest && target.closest('a[href]');
    if (!link) return;
    let url;
    try { url = new URL(link.getAttribute('href'), location.href); } catch (_) { return; }
    const id = videoID();
    if (!id) return;
    const seconds = sameVideoTimestamp(url, id);
    if (seconds === null) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    post({ kind: 'seek', id, seconds });
  }, true);
})();
