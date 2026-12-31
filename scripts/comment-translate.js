// "Translate to …" under YouTube's comments, as in the YouTube app: the comment's text swaps for its translation
// into the user's language, and "See original" swaps it back. The app decides and translates (on the device, with
// Apple's Translation, `CommentTranslator`):
// - new comments go to the app as `abtNav` {type: 'commentLanguages', items: [{id, text}]}; it answers with the
//   ones written in another language: `__abtTranslate.offer(ids, labels)`;
// - a tap sends {type: 'translateComment', id, text}; the app answers `__abtTranslate.done(id, text, needsDownload)`
//   (text null when it couldn't; `needsDownload` when only Apple's Translation could, without its languages on the
//   device: the button then offers the download, and its tap sends `download: true`).
(() => {
  if (window.__abtTranslate) return;
  const post = (message) => {
    try { window.webkit.messageHandlers.abtNav.postMessage(message); } catch (_) {}
  };

  const TEXT = 'ytm-comment-renderer .YtmCommentRendererText';
  let nextID = 1;
  let labels = {
    translate: 'Translate', original: 'See original', translating: 'Translating…', failed: 'Couldn’t translate',
    download: 'Download language to translate',
  };
  // id → { el, original (copies of its nodes: YouTube's Trusted Types refuse innerHTML), translated, button }
  const comments = new Map();
  let timer = null;

  const textOf = (el) => (el.innerText || el.textContent || '').trim();

  const scan = () => {
    timer = null;
    const items = [];
    document.querySelectorAll(`${TEXT}:not([data-abt-cid])`).forEach((el) => {
      const text = textOf(el);
      if (!text) return;
      const id = String(nextID++);
      el.dataset.abtCid = id;
      comments.set(id, { el, original: [...el.childNodes].map((node) => node.cloneNode(true)), text });
      items.push({ id, text: text.slice(0, 600) });
    });
    if (items.length) post({ type: 'commentLanguages', items });
    // Comments scrolled far away and dropped by YouTube.
    for (const [id, entry] of comments) if (!entry.el.isConnected) comments.delete(id);
  };
  // Only schedule a scan when added nodes actually include a comment or engagement panel (skipping player,
  // counter, and unrelated feed mutations that previously triggered full scans whenever any comment was in the DOM).
  const renderers = document.getElementsByTagName('ytm-comment-renderer');
  const COMMENT_TAGS = /^(YTM-COMMENT-RENDERER|YTM-COMMENT-THREAD-RENDERER|YTM-ENGAGEMENT-PANEL|YTM-ENGAGEMENT-PANEL-SECTION-LIST-RENDERER|YTM-ITEM-SECTION-RENDERER)$/;
  const hasAddedComment = (records) => {
    for (const record of records) {
      if (!record.addedNodes.length) continue;
      const target = record.target;
      if (target && target.nodeType === 1 && (target.id === 'movie_player'
        || (target.closest && target.closest('#movie_player')))) continue;
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (COMMENT_TAGS.test(node.tagName)) return true;
        if (node.firstElementChild && node.getElementsByTagName('ytm-comment-renderer').length > 0) return true;
      }
    }
    return false;
  };
  const schedule = (records) => {
    if (!renderers.length) {
      if (comments.size) comments.clear();
      return;
    }
    if (timer) return;
    if (records && !hasAddedComment(records)) return;
    timer = setTimeout(scan, 400);
  };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', () => { if (renderers.length) schedule(); }, { once: true });

  const setLabel = (entry, label) => { if (entry.button) entry.button.textContent = label; };

  const toggle = (id) => {
    const entry = comments.get(id);
    if (!entry || entry.busy) return;
    if (entry.showing) {
      entry.el.replaceChildren(...entry.original.map((node) => node.cloneNode(true)));
      entry.showing = false;
      setLabel(entry, labels.translate);
      return;
    }
    if (entry.translated) {
      entry.el.textContent = entry.translated;
      entry.showing = true;
      setLabel(entry, labels.original);
      return;
    }
    entry.busy = true;
    setLabel(entry, labels.translating);
    post({ type: 'translateComment', id, text: entry.text, download: !!entry.needsDownload });
  };

  // The comment's text sits inside YouTube's own button (a tap opens the replies): the tap is ours alone. Taken
  // on touchend (whose default is cancelled, so no click follows), unless the finger moved (a scroll).
  let touch = null;
  let touchedAt = 0;
  const linkOf = (event) => event.target.closest && event.target.closest('.abt-translate');
  window.addEventListener('touchstart', (event) => {
    const link = linkOf(event);
    const point = event.touches[0];
    touch = link && point ? { link, x: point.clientX, y: point.clientY } : null;
  }, { capture: true, passive: true });
  window.addEventListener('touchend', (event) => {
    const link = linkOf(event);
    if (!link) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const point = event.changedTouches[0];
    const still = touch && touch.link === link && point
      && Math.hypot(point.clientX - touch.x, point.clientY - touch.y) < 10;
    touch = null;
    if (still) {
      touchedAt = Date.now();
      toggle(link.dataset.abtCid);
    }
  }, { capture: true, passive: false });
  const swallow = (event) => {
    const link = linkOf(event);
    if (!link) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === 'click' && Date.now() - touchedAt > 600) toggle(link.dataset.abtCid);
  };
  for (const type of ['click', 'mousedown', 'mouseup']) window.addEventListener(type, swallow, true);

  window.__abtTranslate = {
    offer(ids, newLabels) {
      labels = { ...labels, ...newLabels };
      for (const id of ids) {
        const entry = comments.get(id);
        if (!entry || entry.button || !entry.el.isConnected) continue;
        const button = document.createElement('span');
        button.className = 'abt-translate';
        button.setAttribute('role', 'button');
        button.dataset.abtCid = id;
        button.textContent = labels.translate;
        entry.el.insertAdjacentElement('afterend', button);
        entry.button = button;
      }
    },
    done(id, text, needsDownload) {
      const entry = comments.get(id);
      if (!entry) return;
      entry.busy = false;
      entry.needsDownload = !text && !!needsDownload;
      if (!text) { setLabel(entry, entry.needsDownload ? labels.download : labels.failed); return; }
      entry.translated = text;
      entry.el.textContent = text;
      entry.showing = true;
      setLabel(entry, labels.original);
    },
  };
})();

// A comment held down: its text goes to the app, which shows it to select from and copy (the page's own text can't be
// selected: youtube.css). A hold only, so a tap still opens the replies and a drag still scrolls; the lift after it
// does nothing in the page.
(() => {
  if (window.__abtCommentHold) return;
  window.__abtCommentHold = true;
  const HOLD_MS = 450;
  const MOVE_CANCEL_PX = 10;
  const COMMENT = 'ytm-comment-renderer';
  const TEXT = '.YtmCommentRendererText';
  let timer = null;
  let start = null;
  let firedAt = 0;
  let liftedAt = 0;
  const cancel = () => { clearTimeout(timer); timer = null; };
  window.addEventListener('touchstart', (event) => {
    cancel();
    // A new touch: the last hold is over, even if its lift never reached the page (the sheet took it).
    if (event.isTrusted) { firedAt = 0; liftedAt = 0; }
    // Only for an app that shows the text: in an older one the hold would do nothing and take the tap with it.
    if (!(window.__abtConfig || {}).commentText) return;
    const touch = event.touches[0];
    const target = event.target;
    if (event.touches.length !== 1 || !target.closest || target.closest('input, textarea, .abt-translate')) return;
    const comment = target.closest(COMMENT);
    const text = comment && comment.querySelector(TEXT);
    if (!text) return;
    start = { x: touch.clientX, y: touch.clientY };
    timer = setTimeout(() => {
      timer = null;
      const value = (text.innerText || text.textContent || '').trim();
      if (!value) return;
      firedAt = Date.now();
      try { window.webkit.messageHandlers.abtNav.postMessage({ type: 'commentText', text: value.slice(0, 20000) }); } catch (_) {}
    }, HOLD_MS);
  }, { capture: true, passive: true });
  window.addEventListener('touchmove', (event) => {
    const touch = event.touches[0];
    if (timer && start && touch && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > MOVE_CANCEL_PX) cancel();
  }, { capture: true, passive: true });
  const swallow = (event) => {
    if (!event.isTrusted || !firedAt || !(firedAt > liftedAt || Date.now() - liftedAt < 500)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  window.addEventListener('touchend', (event) => {
    cancel();
    swallow(event);
    if (firedAt > liftedAt) liftedAt = Date.now();
  }, { capture: true, passive: false });
  window.addEventListener('touchcancel', () => {
    cancel();
    if (firedAt > liftedAt) liftedAt = Date.now();
  }, true);
  for (const type of ['pointerup', 'mouseup', 'click']) window.addEventListener(type, swallow, true);
})();
