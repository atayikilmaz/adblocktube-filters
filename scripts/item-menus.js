// Long-press an item (a video, song, album, playlist) to get the site's own ⋮ menu as a native menu, like the
// YouTube and YouTube Music apps. The ⋮ buttons themselves are hidden (item-menus.css).
// - On a long press the app is told at once (`abtNav` message `itemMenu`: the finger, the item's link and preview),
//   so its native menu opens every time, straight away, with its own entries.
// - Meanwhile the item's ⋮ menu is opened invisibly (html.abt-menu-hidden) and its entries are read; they follow
//   as `itemMenuEntries` (empty if the site's menu never came) and join the native menu.
// - The app calls `__abtMenu.choose(index)` to press the real entry, or `__abtMenu.close()` when dismissed.
(() => {
  if (window.__abtMenu) return;
  const post = (message) => {
    try { window.webkit.messageHandlers.abtNav.postMessage(message); } catch (_) {}
  };

  const MUSIC = location.hostname.startsWith('music.');
  const S = MUSIC ? {
    item: 'ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer, ytmusic-player-queue-item',
    button: 'ytmusic-menu-renderer button, ytmusic-menu-renderer yt-icon-button, ytmusic-menu-renderer tp-yt-paper-icon-button',
    entries: () => [...document.querySelectorAll('ytmusic-menu-popup-renderer ytmusic-menu-navigation-item-renderer, ' +
      'ytmusic-menu-popup-renderer ytmusic-menu-service-item-renderer, ' +
      'ytmusic-menu-popup-renderer ytmusic-toggle-menu-service-item-renderer, ' +
      'ytmusic-menu-popup-renderer ytmusic-menu-service-item-download-renderer')],
    close: 'tp-yt-iron-overlay-backdrop',
  } : {
    // `ytm-video-card-renderer`: the cards of the History shelf on the You page (side by side once it holds two
    // videos), where long-press played the video instead (13 Dec 2026).
    item: 'ytm-rich-item-renderer, ytm-video-with-context-renderer, ytm-compact-video-renderer, ' +
      'ytm-playlist-video-renderer, ytm-shorts-lockup-view-model, yt-lockup-view-model, ytm-reel-item-renderer, ' +
      'ytm-video-card-renderer',
    // Found by the page's structure, not the button's label: the label is in the user's language ("More actions",
    // "Diğer işlemler", …), so matching it left long-press dead in every other language. The labels stay last.
    button: '.ytLockupMetadataViewModelMenuButton button, .yt-lockup-metadata-view-model__menu-button button, ' +
      '[class*="InlineMetadataMenu"] button, .media-item-menu button, .YtmCompactMediaItemMenu button, ' +
      '.video-card-menu button, ' +
      'ytm-menu-renderer button, ' +
      'button[aria-label="More actions"], button[aria-label="Action menu"]',
    // Every sheet is searched (the page keeps empty sheet containers around too, some nested in others), and
    // each entry is counted once.
    entries: () => [...new Set([...document.querySelectorAll('.ytSpecBottomSheetLayoutHost, bottom-sheet-container, ' +
      'ytm-bottom-sheet-renderer')].flatMap((sheet) => [...sheet.querySelectorAll('yt-list-item-view-model, ytm-menu-item, ' +
      'ytm-menu-service-item-renderer, ytm-menu-navigation-item-renderer')]))],
    close: 'ytw-scrim, .bottom-sheet-overlay, c3-overlay',
  };

  // A little quicker than iOS's own half second: the menu itself still needs a moment for the site's entries.
  const HOLD_MS = 400;
  const MOVE_CANCEL_PX = 10;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const shown = (el) => el.getClientRects().length > 0;
  const label = (el) => ((el && el.textContent) || '').trim().replace(/\s+/g, ' ');

  let timer = null;
  let start = null;
  // The pressed item sinks a little while the finger holds, like an iOS context menu building up. Only once the
  // finger has stayed a moment: started on every touch, every scroll began with a card shrinking and growing back.
  const PRESS_DELAY_MS = 100;
  let pressed = null;
  let pressTimer = null;
  const press = (item) => {
    release();
    pressTimer = setTimeout(() => {
      pressTimer = null;
      pressed = item;
      item.style.transition = `transform ${HOLD_MS - PRESS_DELAY_MS}ms cubic-bezier(0.2, 0, 0, 1)`;
      item.style.transformOrigin = 'center';
      item.style.transform = 'scale(0.95)';
    }, PRESS_DELAY_MS);
  };
  const release = () => {
    clearTimeout(pressTimer);
    pressTimer = null;
    if (!pressed) return;
    const item = pressed;
    pressed = null;
    item.style.transition = 'transform 220ms cubic-bezier(0.2, 0, 0, 1)';
    item.style.transform = '';
  };
  let firedAt = 0;
  let current = [];

  const hide = (on) => document.documentElement.classList.toggle('abt-menu-hidden', on);
  // The site's menu is open invisibly, waiting for the app. While the app shows its menu, its overlay covers the
  // page, so a new touch reaching the page means the app's menu isn't up (it never appeared, or went without
  // telling the page). Left open, the invisible scrim would swallow every touch and the page would look frozen.
  let waiting = false;

  // The pressed item, for the app's preview card above the menu: its title, the line under it and its artwork.
  const TITLE = MUSIC
    ? '.title, .title-column .title, yt-formatted-string.title'
    : 'h3, .media-item-headline, .video-card-title, [class*="LockupMetadataViewModelTitle"], [class*="lockup-metadata-view-model__title"], .yt-core-attributed-string';
  const SUBTITLE = MUSIC
    ? '.subtitle, .secondary-flex-columns, .details'
    : '[class*="ContentMetadataViewModelMetadataRow"], .media-item-byline, .video-card-subhead, [class*="metadata-row"], .ytmBadgeAndBylineRendererHost';
  const preview = (item) => {
    const titleEl = item.querySelector(TITLE);
    const subtitleEl = item.querySelector(SUBTITLE);
    const image = [...item.querySelectorAll('img')].find((img) => (img.currentSrc || img.src || '').startsWith('http')
      && img.getBoundingClientRect().width > 30);
    const rect = (image || item).getBoundingClientRect();
    return {
      title: label(titleEl),
      // As shown, so lines laid out apart stay apart (the History shelf's channel and views ran together).
      subtitle: ((subtitleEl && subtitleEl.innerText) || label(subtitleEl)).trim().replace(/\s+/g, ' ').slice(0, 120),
      image: image ? image.currentSrc || image.src : null,
      wide: rect.width > rect.height * 1.25,
    };
  };

  // Each long press gets an id, so late entries from an earlier press (or one the user already dismissed) are dropped.
  let menuID = 0;
  let cancelled = false;
  const open = async (item, point) => {
    const button = item.querySelector(S.button);
    if (!button) return;
    // A playlist's card links both to its first video and to the playlist: the playlist is what was pressed.
    const link = item.querySelector('a[href*="playlist?list="]') ||
      item.querySelector('a[href*="watch?v="], a[href*="/shorts/"], a[href*="browse/"], a[href*="channel/"]');
    const id = ++menuID;
    cancelled = false;
    current = [];
    waiting = true;
    // The preview is a nicety: markup it doesn't know must never stop the menu (a missing line once threw here,
    // and long-press did nothing on those items).
    let card = null;
    try { card = preview(item); } catch (_) {}
    post({ type: 'itemMenu', id, x: point.x, y: point.y, href: link ? link.href : null, preview: card });
    hide(true);
    // The site's sheet gives focus back, as it closes, to whatever had it before it opened, and the browser scrolls
    // there. That was often a link tapped long ago (a Short the app opened natively keeps it), far up the page: the
    // page jumped to it for a few frames on every menu, then back.
    const focused = document.activeElement;
    if (focused && focused !== document.body && focused.blur) focused.blur();
    button.click();
    let entries = [];
    // Looked for every 20 ms: the app's menu waits for them (`ItemMenuCenter.siteEntriesWait`).
    for (let i = 0; i < 80 && !entries.length && !cancelled && id === menuID; i += 1) {
      await sleep(20);
      // Once per label: YouTube can hold two copies of the open sheet (or an entry nested in another).
      const seen = new Set();
      entries = S.entries().filter(shown).filter((el) => {
        const text = label(el);
        if (!text || seen.has(text)) return false;
        seen.add(text);
        return true;
      });
    }
    if (id !== menuID) return;
    if (cancelled) { closeSiteMenu(); return; }
    current = entries;
    if (!entries.length) { waiting = false; hide(false); }
    post({ type: 'itemMenuEntries', id, items: entries.map(label) });
  };

  document.addEventListener('touchstart', (event) => {
    if (waiting && event.isTrusted) window.__abtMenu.close();
    // A new touch means the last hold is over, even if its lift never reached the page (a cancelled touch):
    // otherwise every tap after it was swallowed and items needed several taps to open.
    if (event.isTrusted && firedAt > liftedAt) liftedAt = Date.now() - 1000;
    clearTimeout(timer);
    timer = null;
    // A second finger (or a palm) ends the press: the card was left shrunk, with nothing left to grow it back.
    release();
    if (event.touches.length !== 1 || window.__abtSpeedHolding) return;
    const item = event.target.closest && event.target.closest(S.item);
    if (!item || !item.querySelector(S.button)) return;
    const touch = event.touches[0];
    start = { x: touch.clientX, y: touch.clientY };
    press(item);
    timer = setTimeout(() => {
      timer = null;
      release();
      firedAt = Date.now();
      open(item, start);
    }, HOLD_MS);
  }, { capture: true, passive: true });

  document.addEventListener('touchmove', (event) => {
    if (!timer || !start) return;
    const touch = event.touches[0];
    if (touch && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > MOVE_CANCEL_PX) {
      clearTimeout(timer);
      timer = null;
      release();
    }
  }, { capture: true, passive: true });

  // Only real touches: the script's own clicks (opening the ⋮ menu, choosing an entry) must go through.
  // However long the finger stays down after the menu opens, the lift (and the click it makes) doesn't open the item.
  let liftedAt = 0;
  const holdActive = () => firedAt > liftedAt || Date.now() - liftedAt < 500;
  // On the window, capturing, and registered before the site's own scripts: YouTube Music opens a song from its
  // own window-level tap handling, which a document-level stop came too late for.
  const swallowAfterHold = (event) => {
    if (event.isTrusted && firedAt && holdActive()) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  window.addEventListener('touchend', (event) => {
    if (timer) { clearTimeout(timer); timer = null; release(); return; }
    swallowAfterHold(event);
    if (firedAt > liftedAt) liftedAt = Date.now();
  }, { capture: true, passive: false });
  for (const type of ['pointerup', 'mouseup', 'click']) window.addEventListener(type, swallowAfterHold, true);
  window.addEventListener('touchcancel', () => {
    if (timer) { clearTimeout(timer); timer = null; release(); }
    if (firedAt > liftedAt) liftedAt = Date.now();
  }, true);
  document.addEventListener('contextmenu', (event) => { if (Date.now() - firedAt < 2000) event.preventDefault(); }, true);

  // History's rows keep their ⋮ in sight (and so do the cards of the You page's History shelf): a tap on it is the
  // app's menu too, as a long press is everywhere. The site's own sheet opened under the mini player and the tab
  // bar, its last entries out of reach.
  if (!MUSIC) {
    window.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      const button = event.target.closest && event.target.closest('.YtmCompactMediaItemMenu button, .video-card-menu button');
      const item = button && button.closest(S.item);
      if (!item) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const r = button.getBoundingClientRect();
      open(item, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    }, true);
  }

  // The site's feed preview (the inline player it starts for the topmost item, which long-press shows too):
  // the menu flow interrupts its gesture, so the site never fires its own end event and a frozen preview card
  // (thumbnail, play icon, title) stays floating over the item, surviving scrolls. `yt-end-video-preview` is
  // the site's own teardown (stops the preview player, removes its per-item portal); the sweep catches a host
  // or portal the site no longer tracks.
  const endSitePreview = () => {
    const portal = document.querySelector('.video-preview');
    if (portal) portal.dispatchEvent(new CustomEvent('yt-end-video-preview'));
    for (const stray of document.querySelectorAll('#video-preview-portal')) stray.remove();
    document.querySelector('ytm-video-preview')?.classList.remove('ytmVideoPreviewHostShow');
  };

  const closeSiteMenu = () => {
    current = [];
    waiting = false;
    endSitePreview();
    // The open sheet's own backdrop: the page keeps stale, hidden ones around too.
    const backdrop = [...document.querySelectorAll(S.close)].find(shown);
    const id = menuID;
    if (backdrop) {
      backdrop.click();
      // Unless another menu was opened meanwhile: its sheet would show behind the app's.
      setTimeout(() => { if (id === menuID) hide(false); }, 300);
      return;
    }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    // Closed before the site's sheet came (the app's menu opens without waiting for it): a slow sheet still comes,
    // and showed over the feed once unhidden. It's closed as it comes, still hidden, for up to 2 s.
    (async () => {
      for (let i = 0; i < 40 && id === menuID; i += 1) {
        await sleep(50);
        const late = [...document.querySelectorAll(S.close)].find(shown);
        if (late) { late.click(); break; }
      }
      await sleep(300);
      if (id === menuID) hide(false);
    })();
  };

  window.__abtMenu = {
    choose(index) {
      const el = current[index];
      current = [];
      waiting = false;
      endSitePreview();
      if (!el) { this.close(); return false; }
      const target = el.querySelector('a, button, tp-yt-paper-item, [role="menuitem"]') || el;
      target.click();
      // The menu closes itself; whatever it opens next (e.g. "Save to playlist") shows normally.
      const id = menuID;
      setTimeout(() => { if (id === menuID) hide(false); }, 250);
      return true;
    },
    close() {
      cancelled = true;
      closeSiteMenu();
      return true;
    },
  };

  // YouTube's own toasts ("Saved to Watch later", "Removed from D") are light, sit at the bottom under the app's
  // bars and flashed white there (17 Nov). youtube.css hides them; their text goes to the app's own glass toast
  // (`pageToast`), with their button, which the app presses back through `__abtToast.act()`.
  if (!MUSIC) {
    let shown = '';
    let action = null;
    const readToast = () => {
      const open = document.querySelector('snackbar-container .ytSnackbarContainerOpened snackbar-view-model');
      const text = open ? (open.querySelector('.snackbarViewModelTitle') || open).textContent.trim().replace(/\s+/g, ' ') : '';
      if (!text) { shown = ''; return; }
      if (text === shown) return;
      shown = text;
      action = open.querySelector('button');
      const actionTitle = action ? action.textContent.trim() : '';
      post({ type: 'pageToast', text, action: actionTitle || null });
    };
    // The toasts' own box is watched (toasts coming, going, their text changing); the outer document observer
    // disconnects immediately once `snackbar-container` is found (re-attaching only if the container disconnects).
    const toastObserver = new MutationObserver(() => {
      if (container && !container.isConnected) {
        container = null;
        toastObserver.disconnect();
        watchForContainer();
        return;
      }
      readToast();
    });
    const containers = document.getElementsByTagName('snackbar-container');
    let container = null;
    const outerObserver = new MutationObserver(() => attachToastContainer());
    const watchForContainer = () => {
      outerObserver.observe(document.documentElement, { childList: true, subtree: true });
    };
    const attachToastContainer = () => {
      if (container && container.isConnected) { outerObserver.disconnect(); return; }
      container = containers[0] || null;
      if (!container) return;
      outerObserver.disconnect();
      toastObserver.disconnect();
      toastObserver.observe(container, {
        childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'],
      });
      readToast();
    };
    attachToastContainer();
    if (!container) watchForContainer();
    window.addEventListener('yt-navigate-finish', () => {
      if (!container || !container.isConnected) {
        container = null;
        attachToastContainer();
        if (!container) watchForContainer();
      }
    });
    window.__abtToast = { act: () => { if (action && action.isConnected) action.click(); } };
  }
})();
