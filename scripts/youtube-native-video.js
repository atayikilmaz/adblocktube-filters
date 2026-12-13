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
  const videoID = () => {
    try { return new URL(location.href).searchParams.get('v'); } catch (_) { return null; }
  };
  const skip = window.__abtVideoNativeSkip;
  const skipped = !!skip && (skip === '*' || skip === videoID());
  window.__abtVideoNative = !skipped;
  post({ kind: 'page', native: !skipped, id: videoID(), reason: skipped ? 'skip' : undefined });

  // 1. The video the page is on: its first, and each one YouTube's in-page navigation moves to.
  let last = null;
  const check = () => {
    const id = videoID();
    if (!id || id === last) return;
    last = id;
    post({ kind: 'video', id });
  };
  for (const name of ['yt-navigate-finish', 'state-navigateend', 'popstate']) {
    window.addEventListener(name, () => setTimeout(check, 0));
  }
  setInterval(check, 500);
  check();
  if (skipped) return;

  // 2. Media that can't play.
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
  // Media the parser or innerHTML made (not through createElement): looked for only in what was added, not the whole
  // page on every change of it (comments, related videos and counters change it all video long).
  const MEDIA = /^(VIDEO|AUDIO)$/;
  const sweepAdded = (node) => {
    if (node.nodeType !== 1) return;
    if (MEDIA.test(node.tagName)) deaden(node);
    else if (node.firstElementChild) node.querySelectorAll('video, audio').forEach(deaden);
  };
  new MutationObserver((records) => {
    for (const record of records) record.addedNodes.forEach(sweepAdded);
  }).observe(document, { childList: true, subtree: true });
  document.querySelectorAll('video, audio').forEach(deaden);

  // 3. Timestamps (in the description, a comment, a chapter: links to this video at a time) seek the app's player;
  // YouTube's own code would seek its dead one, and the video went on where it was (App Store review, 10 Dec).
  // Only apps that take the seek say so (`__abtVideoNativeSeeks`); older ones leave the tap to YouTube.
  if (!window.__abtVideoNativeSeeks) return;
  const secondsOf = (text) => {
    if (!text) return null;
    if (/^\d+$/.test(text)) return Number(text);
    const parts = text.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    if (!parts || !(parts[1] || parts[2] || parts[3])) return null;
    return Number(parts[1] || 0) * 3600 + Number(parts[2] || 0) * 60 + Number(parts[3] || 0);
  };
  document.addEventListener('click', (event) => {
    const link = event.target.closest && event.target.closest('a[href]');
    if (!link) return;
    let url;
    try { url = new URL(link.getAttribute('href'), location.href); } catch (_) { return; }
    const id = videoID();
    if (!id || url.pathname !== '/watch' || url.searchParams.get('v') !== id) return;
    const seconds = secondsOf(url.searchParams.get('t') || url.searchParams.get('start'));
    if (seconds === null) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    post({ kind: 'seek', id, seconds });
  }, true);
})();
