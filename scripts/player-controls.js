// The app's own player controls (PlayerControls in the app) stand in for YouTube's, which youtube-player.css hides.
// This is their link to the page:
// - Taps on the video go to the app (`playerTap`, with the side it landed on) instead of YouTube. Holds (2×,
//   youtube-speed-hold.js) and swipes are left alone.
// - What the controls show is posted as `playerState` whenever it changes: captions, loop, autoplay, chapters, the
//   storyboard (scrub previews), previous / next, YouTube's own settings switches, the like / subscribe row, and
//   where YouTube's action row sits in the page (the app draws its own there).
// - `__abtControls.*` presses YouTube's own controls for the app.
(() => {
  if (window.__abtControls) return;
  const post = (message) => {
    try { window.webkit.messageHandlers.abtNav.postMessage(message); } catch (_) {}
  };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const $ = (selector) => document.querySelector(selector);
  const player = () => document.getElementById('movie_player');
  const isNativeVideo = () => window.__abtVideoNative === true;
  const call = (name, ...args) => {
    const p = player();
    try { return p && typeof p[name] === 'function' ? p[name](...args) : undefined; } catch (_) { return undefined; }
  };
  const visible = (el) => !!el && el.getClientRects().length > 0;
  const label = (el) => (el ? (el.textContent || '').trim().replace(/\s+/g, ' ') : '');

  // MARK: Taps

  const OVERLAY_TARGETS = 'bottom-sheet-container, div.dialog-container, .eom-dialog-container, c3-overlay, ytw-scrim, ytm-engagement-panel';
  const elementOf = (node) => (typeof Element !== 'undefined' && node instanceof Element
    ? node : (node && typeof node.closest === 'function' ? node : node && node.parentElement));
  const isOverlayTarget = (node) => {
    const el = elementOf(node);
    return !!(el && typeof el.closest === 'function' && el.closest(OVERLAY_TARGETS));
  };
  const playerRect = () => {
    const p = player();
    if (!p) return null;
    const r = p.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : null;
  };
  const inPlayer = (x, y) => {
    const r = playerRect();
    return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };
  const tapSide = (x) => {
    const r = playerRect();
    const left = r ? r.left : 0;
    const width = r ? r.width : innerWidth;
    const relX = (x - left) / Math.max(width, 1);
    return relX < 1 / 3 ? 'left' : relX > 2 / 3 ? 'right' : 'center';
  };
  let touch = null;
  document.addEventListener('touchstart', (event) => {
    const t = event.touches[0];
    touch = event.touches.length === 1 && !isOverlayTarget(event.target) && inPlayer(t.clientX, t.clientY)
      ? { x: t.clientX, y: t.clientY, at: Date.now(), moved: false } : null;
  }, { capture: true, passive: true });
  document.addEventListener('touchmove', (event) => {
    const t = event.touches[0];
    if (touch && t && Math.hypot(t.clientX - touch.x, t.clientY - touch.y) > 10) touch.moved = true;
  }, { capture: true, passive: true });
  document.addEventListener('touchend', (event) => {
    const t = touch;
    touch = null;
    if (!t || t.moved || !event.isTrusted || Date.now() - t.at > 450) return;
    if (window.__abtSpeedHolding || Date.now() - (window.__abtSpeedHoldEndedAt || 0) < 400) return;
    // YouTube never sees it (its controls are hidden; its double-tap seek would double ours).
    event.preventDefault();
    event.stopPropagation();
    post({ type: 'playerTap', side: tapSide(t.x) });
  }, { capture: true, passive: false });
  for (const type of ['click', 'dblclick']) {
    document.addEventListener(type, (event) => {
      const el = elementOf(event.target);
      if (event.isTrusted && !isOverlayTarget(el) && inPlayer(event.clientX, event.clientY)
          && !(el && typeof el.closest === 'function' && el.closest('.ytp-ad-module'))) {
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);
  }

  // MARK: YouTube's settings sheet (Ambient mode, Stable volume, Stats for nerds…), read and pressed invisibly

  // The last good list. YouTube's switches are global, so it carries over from video to video, and a read that
  // comes back short (sheet not ready, an ad's own sheet) never replaces it on its own.
  let sheetSettings = [];
  let sheetBusy = false;
  const visibleItems = () => {
    const all = [...document.querySelectorAll('yt-list-item-view-model')].filter(visible);
    const inSheet = all.filter((el) => el.closest('.ytSpecBottomSheetLayoutHost, bottom-sheet-container, ytm-bottom-sheet-renderer'));
    return inSheet.length ? inSheet : all;
  };
  // The sheet fills in over a few frames: reading at the first item missed the switches further down (Ambient mode
  // came and went). Waits until the count holds still.
  const settledItems = async () => {
    let items = [];
    let steady = 0;
    for (let i = 0; i < 30; i += 1) {
      await sleep(60);
      const now = visibleItems();
      steady = now.length && now.length === items.length ? steady + 1 : 0;
      items = now;
      if (steady >= 2) break;
    }
    return items;
  };
  const closeSheet = () => {
    const close = [...document.querySelectorAll('button[aria-label]')].find((b) => visible(b) && b.closest('.ytSpecBottomSheetLayoutHost, bottom-sheet-container') && /close/i.test(b.getAttribute('aria-label')));
    const scrim = $('ytw-scrim');
    if (close) close.click(); else if (scrim) scrim.click();
  };
  const sheetOpen = () => visible($('ytw-scrim'))
    || [...document.querySelectorAll('yt-list-item-view-model')].some((el) => visible(el) && el.closest('.ytSpecBottomSheetLayoutHost, bottom-sheet-container, ytm-bottom-sheet-renderer'));
  // Closes the sheet and waits until it has stayed closed for a moment. A sheet that hadn't opened yet (the app was
  // inactive under a system prompt, or the page was slow) can come late, after the read gave up: it is watched for
  // longer, and closed while still out of sight. False when it's still open.
  const closeUntilGone = async (seen) => {
    const quietNeeded = seen ? 3 : 12;
    let quiet = 0;
    for (let i = 0; i < 30 && quiet < quietNeeded; i += 1) {
      if (sheetOpen()) {
        quiet = 0;
        closeSheet();
      } else {
        quiet += 1;
      }
      await sleep(120);
    }
    return !sheetOpen();
  };
  let sheetWatch = null;
  // The sheet only shows again once it's really closed: before, a close that missed (or a sheet that opened after
  // it) was left on screen, visible and stuck over the page. Keeps trying for half a minute, then lets go.
  const revealSheetWhenClosed = (stillOpen) => {
    clearInterval(sheetWatch);
    if (!stillOpen) {
      document.documentElement.classList.remove('abt-sheet-hidden');
      return;
    }
    const started = Date.now();
    sheetWatch = setInterval(() => {
      if (sheetBusy) return;
      if (sheetOpen() && Date.now() - started < 30000) {
        closeSheet();
        return;
      }
      clearInterval(sheetWatch);
      document.documentElement.classList.remove('abt-sheet-hidden');
    }, 500);
  };
  // Opens the sheet out of sight (html.abt-sheet-hidden, youtube-player.css: invisible and untouchable), runs
  // `action` on its items and closes it. Null when it couldn't open (no settings button yet, or already open).
  const withSettingsSheet = async (action) => {
    const button = $('.player-settings-icon');
    if (!button || sheetBusy) return null;
    sheetBusy = true;
    clearInterval(sheetWatch);
    document.documentElement.classList.add('abt-sheet-hidden');
    let result = null;
    let seen = false;
    try {
      button.click();
      const items = await settledItems();
      seen = items.length > 0;
      if (seen) result = await action(items);
    } catch (_) {}
    const closed = await closeUntilGone(seen);
    revealSheetWhenClosed(!closed);
    sheetBusy = false;
    return result;
  };
  // Switches (Ambient mode, Stable volume, Loop) and plain actions (Stats for nerds, Copy debug info); the
  // entries with a value (Quality, Speed, Captions) have native pickers.
  const readSheet = (items) => items.map((item) => {
    const toggle = item.querySelector('[role="switch"]');
    const parts = [...item.querySelectorAll('.ytListItemViewModelTitle, .ytListItemViewModelSubtitle, span[role="text"], .yt-core-attributed-string')]
      .map(label).filter(Boolean);
    const title = parts[0] || label(item);
    if (toggle) return { kind: 'toggle', title: toggle.getAttribute('aria-label') || title, on: toggle.getAttribute('aria-checked') === 'true' };
    return parts.length > 1 ? null : { kind: 'action', title };
  }).filter(Boolean);
  const switchCount = (list) => list.filter((s) => s.kind === 'toggle').length;
  const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  let refreshTimer = null;
  let shorterRead = null;
  let sheetLoadedOnce = false;
  // Reads the sheet after `delay` ms (Web Player mode only, once per page session since YouTube's switches are global).
  const scheduleRefresh = (delay, attempt = 0) => {
    if (isNativeVideo() || sheetLoadedOnce) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(async () => {
      if (isNativeVideo() || sheetLoadedOnce) return;
      const p = player();
      const ready = p && !p.classList.contains('ad-showing');
      const read = ready ? await withSettingsSheet(async (items) => readSheet(items)) : null;
      if (read && switchCount(read)) {
        sheetLoadedOnce = true;
        accept(read);
      } else if (attempt < 3) {
        scheduleRefresh(Math.min(2000 * 2 ** attempt, 10000), attempt + 1);
      }
    }, delay);
  };
  // A list with fewer switches than the known one is believed only once a second read agrees with it.
  const accept = (read) => {
    if (switchCount(read) < switchCount(sheetSettings) && !(shorterRead && sameList(read, shorterRead))) {
      shorterRead = read;
      scheduleRefresh(4000, 5);
      return;
    }
    shorterRead = null;
    if (!sameList(read, sheetSettings)) { sheetSettings = read; send(); }
  };

  // MARK: State for the app

  const chapters = () => {
    const parts = [...document.querySelectorAll('yt-chaptered-progress-bar-line .ytChapteredProgressBarChapteredPlayerBarChapter')];
    if (parts.length < 2) return [];
    let start = 0;
    return parts.map((el) => {
      const at = start;
      start += (parseFloat(el.style.width) || 0) / 100;
      return at;
    });
  };
  // Chapter times from a page ("1:21" → 81).
  const seconds = (stamp) => (stamp || '').split(':').reduce((total, part) => total * 60 + Number(part), 0);
  // The description's own chapter lines ("0:00 Intro"), when the video has them. YouTube's rule: the list starts
  // at zero, and a single line alone is no list. A line may lead with a symbol or emoji ("⌨️ (0:00) Introduction",
  // "• 1:45 Setup"): such lists were missed, and the first chapter's name stayed all video long (17 Nov).
  const describedChapters = (description) => {
    const lines = (description || '').split('\n').map((line) => {
      const m = line.match(/^\s*(?:[^\w\s([]{1,8}\s*)?[\[(]?(\d{1,2}:\d{2}(?::\d{2})?)[\])]?\s*(?:[-–—:.]\s*)?(\S.*)/);
      return m ? { title: m[2].trim(), start: seconds(m[1]) } : null;
    }).filter(Boolean);
    return lines.length > 1 && lines[0].start === 0 ? lines : [];
  };
  // The same chapters with their titles, from the macro markers in the player overlays. Desktop web keeps them
  // there; mobile web sends no overlays in the player response at all — its page data carries them instead
  // (keyed DESCRIPTION_CHAPTERS rather than MACRO_MARKERS_TYPE_CHAPTERS).
  const overlayChapters = (overlays) => {
    const markers = ((overlays || {}).playerOverlayRenderer || {}).decoratedPlayerBarRenderer || {};
    const bar = (markers.decoratedPlayerBarRenderer || {}).playerBar || {};
    const map = ((bar.multiMarkersPlayerBarRenderer || {}).markersMap || []);
    const chapters = ((map.find((m) => m.value && m.value.chapters) || {}).value || {}).chapters || [];
    return chapters.map((c) => {
      const r = c.chapterRenderer || {};
      const title = r.title && (r.title.simpleText || (r.title.runs || []).map((x) => x.text).join('')) || '';
      return { title, start: (r.timeRangeStartMillis || 0) / 1000 };
    }).filter((c) => c.title);
  };
  // No panel needs opening for any of these. Sources, in order: the player response (always current); the page
  // data (window.ytInitialData), which however goes stale once the player switches videos without a page reload,
  // so it only counts while the page still is this video's; and last the description's timestamps, which the
  // player response always has for the playing video.
  // Worked out once per player response (and page data): the description's lines were split and matched on every
  // report, twice a second.
  let chaptersFor = { response: null, page: null, list: [] };
  const chapterList = (response) => {
    if (response === chaptersFor.response && window.ytInitialData === chaptersFor.page) return chaptersFor.list;
    const list = readChapterList(response);
    chaptersFor = { response, page: window.ytInitialData, list };
    return list;
  };
  const readChapterList = (response) => {
    try {
      const details = ((response || {}).videoDetails || {});
      const chapters = overlayChapters((response || {}).playerOverlays);
      if (chapters.length) return chapters;
      const page = window.ytInitialData || {};
      if (details.videoId && (((page.currentVideoEndpoint || {}).watchEndpoint || {}).videoId) === details.videoId) {
        const pageChapters = overlayChapters(page.playerOverlays);
        if (pageChapters.length) return pageChapters;
      }
      return describedChapters(details.shortDescription);
    } catch (_) { return []; }
  };
  const captionTracks = (response) => {
    let tracks = call('getOption', 'captions', 'tracklist', { includeAsr: true }) || [];
    if (!tracks.length && response && response.captions && response.captions.playerCaptionsTracklistRenderer) {
      tracks = (response.captions.playerCaptionsTracklistRenderer.captionTracks || []).map((t) => ({
        languageCode: t.languageCode, kind: t.kind || '',
        displayName: (t.name && (t.name.simpleText || (t.name.runs || []).map((r) => r.text).join(''))) || t.languageCode,
      }));
    }
    return tracks.map((t) => ({ code: t.languageCode, kind: t.kind || '', name: t.displayName || t.languageName || t.languageCode }));
  };
  // Extracts a track's metadata from `#movie_player.getAvailableAudioTracks()` / `getAudioTrack()`. YouTube minifies
  // the nested descriptor property name (e.g. `qb`, `nb`), so we locate the first object property carrying `{name, id}`
  // and fall back to `String(track)` (YouTube's `toString()`).
  const audioTrackDescriptor = (track) => {
    if (!track || typeof track !== 'object') return null;
    for (const key of Object.keys(track)) {
      const value = track[key];
      if (value && typeof value === 'object' && typeof value.name === 'string' && typeof value.id === 'string') {
        return value;
      }
    }
    return null;
  };
  const audioTrackID = (track) => {
    if (!track) return null;
    const info = audioTrackDescriptor(track);
    if (typeof track.id === 'string' && track.id) return track.id;
    if (info && info.id) return info.id;
    const text = String(track).trim();
    return text && text !== '[object Object]' ? text : null;
  };
  const audioTrackEntry = (track) => {
    const id = audioTrackID(track);
    if (!id) return null;
    const info = audioTrackDescriptor(track);
    const rawName = (info && info.name) || String(track || '').trim();
    const name = rawName && rawName !== '[object Object]' ? rawName : id;
    const infoID = (info && typeof info.id === 'string') ? info.id : '';
    const lang = infoID ? infoID.split('.')[0] : '';
    const isOriginal = /original/i.test(name) || /\.4$/.test(infoID);
    return { id, name, lang: lang || null, isOriginal };
  };
  const audioTracks = () => {
    const raw = call('getAvailableAudioTracks');
    if (!Array.isArray(raw) || raw.length < 2) return [];
    const seen = new Set();
    const list = [];
    for (const track of raw) {
      const entry = audioTrackEntry(track);
      if (!entry || seen.has(entry.id)) continue;
      seen.add(entry.id);
      list.push(entry);
    }
    return list.length > 1 ? list : [];
  };
  const currentAudioTrack = () => audioTrackID(call('getAudioTrack'));
  const digits = (text) => {
    const number = (text || '').replace(/[^\d]/g, '');
    return number ? Number(number) : null;
  };
  // A sheet's dim that is drawn. One kept invisible (html.abt-quiet-sheets, while Save picks its way through the
  // More menu) doesn't count: it hid the app's row, showed it, and hid it again within 200 ms (17 Nov).
  // A scrim with no size dims nothing: an open panel leaves one 0 px tall at the page's foot, which in the tablet
  // layout (the panel beside the row) hid the app's row for nothing.
  const dimmed = () => [...document.querySelectorAll('ytw-scrim')].some((s) => {
    const box = s.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(s).visibility !== 'hidden';
  });
  const LEGACY_BAR = 'ytm-slim-video-action-bar-renderer';
  const COMPACT_BAR = 'yt-compactify-video-action-bar-view-model';
  const ACTION_BAR = `${LEGACY_BAR}, ${COMPACT_BAR}`;
  const findActionBar = () => {
    const bars = [...document.querySelectorAll(ACTION_BAR)];
    return bars.find(visible) || bars[0] || null;
  };
  const dataOf = (el) => {
    if (!el) return null;
    if (el.data && typeof el.data === 'object') return el.data;
    if (el.__data && typeof el.__data === 'object') {
      return el.__data.data && typeof el.__data.data === 'object' ? el.__data.data : el.__data;
    }
    return null;
  };
  const SKIP_CHANNEL_KEYS = new Set([
    'subscribeButton', 'subscribeButtonViewModel', 'likeButton', 'dislikeButton', 'menu', 'menuRenderer',
    'overflowMenu', 'shareButton', 'saveButton', 'showSheetCommand', 'openPopupAction', 'modalEndpoint',
  ]);
  const extractChannelURL = (obj, depth = 0, budget = { left: 800 }) => {
    if (!obj || typeof obj !== 'object' || depth > 12 || budget.left-- <= 0) return null;
    if (typeof Node !== 'undefined' && obj instanceof Node) return null;
    const meta = obj.webCommandMetadata;
    if (meta && typeof meta.url === 'string' && /^\/(@|channel\/|c\/|user\/)/.test(meta.url)) return meta.url;
    const browse = obj.browseEndpoint;
    if (browse && typeof browse === 'object') {
      if (typeof browse.canonicalBaseUrl === 'string' && browse.canonicalBaseUrl.startsWith('/')) {
        return browse.canonicalBaseUrl;
      }
      if (typeof browse.browseId === 'string' && /^UC[\w-]+$/.test(browse.browseId)) {
        return `/channel/${browse.browseId}`;
      }
    }
    for (const key of Object.keys(obj)) {
      if (SKIP_CHANNEL_KEYS.has(key)) continue;
      const found = extractChannelURL(obj[key], depth + 1, budget);
      if (found) return found;
    }
    return null;
  };
  const findSubscribeHost = (bar = findActionBar()) => (
    (bar && bar.querySelector('ytm-subscribe-button-renderer, subscribe-button-view-model, yt-subscribe-button-view-model'))
    || $('yt-compact-channel-bar-view-model ytm-subscribe-button-renderer, yt-compact-channel-bar-view-model subscribe-button-view-model, yt-compact-channel-bar-view-model yt-subscribe-button-view-model, ytm-slim-owner-renderer ytm-subscribe-button-renderer, ytm-slim-owner-renderer subscribe-button-view-model')
  );
  const subscribeButtonOf = (host) => (host ? (host.querySelector('button') || host.querySelector('[role="button"]')) : null);
  const isSubscribedHost = (host, button) => {
    if (!host) return false;
    if (host.tagName === 'YTM-SUBSCRIBE-BUTTON-RENDERER') return !host.classList.contains('is-not-subscribed');
    if (host.classList.contains('is-not-subscribed')) return false;
    if (host.classList.contains('is-subscribed') || host.hasAttribute('subscribed')) return true;
    if (button && button.getAttribute('aria-pressed') === 'true') return true;
    const d = dataOf(host);
    if (d && typeof d.isSubscribed === 'boolean') return d.isSubscribed;
    if (d && typeof d.subscribed === 'boolean') return d.subscribed;
    const aria = (button && button.getAttribute('aria-label')) || '';
    if (/unsubscribe|subscribed/i.test(aria)) return true;
    return !!host.querySelector('[class*="Unsubscribe" i], [class*="Subscribed" i]');
  };
  const findChannelURL = () => {
    const bar = findActionBar();
    const ownerLink = (bar && bar.querySelector('a[href^="/@"], a[href^="/channel/"], a[href^="/c/"], a[href^="/user/"]'))
      || $('yt-compact-channel-bar-view-model a[href], ytm-slim-owner-renderer a[href]');
    const rawHref = ownerLink && ownerLink.getAttribute('href');
    if (rawHref) {
      try { return new URL(rawHref, location.href).href; } catch (_) {}
    }
    const hosts = [
      bar && bar.querySelector('yt-compact-channel-bar-view-model'),
      bar && bar.querySelector('yt-channel-bar-header-view-model'),
      bar && bar.querySelector('yt-decorated-avatar-view-model'),
      $('yt-compact-channel-bar-view-model'),
      $('yt-channel-bar-header-view-model'),
      $('ytm-slim-owner-renderer'),
      bar,
    ].filter(Boolean);
    for (const host of hosts) {
      const found = extractChannelURL(dataOf(host));
      if (found) {
        try { return new URL(found, location.href).href; } catch (_) {}
      }
    }
    const response = call('getPlayerResponse') || {};
    const channelId = response.videoDetails && response.videoDetails.channelId;
    if (typeof channelId === 'string' && /^UC[\w-]+$/.test(channelId)) {
      try { return new URL(`/channel/${channelId}`, location.href).href; } catch (_) {}
    }
    return null;
  };
  const actionRow = (details = {}) => {
    const bar = findActionBar();
    const root = document.documentElement;
    if (!bar) {
      root.classList.remove('abt-compact-actions');
      return null;
    }
    const isCompact = bar.matches(COMPACT_BAR);
    const like = bar.querySelector('like-button-view-model button, like-button-view-model [role="button"]');
    const dislike = bar.querySelector('dislike-button-view-model button, dislike-button-view-model [role="button"]');
    const subscribe = findSubscribeHost(bar);
    const subscribeBtn = subscribeButtonOf(subscribe);
    const owner = bar.querySelector('a[href^="/@"], a[href^="/channel/"], a[href^="/c/"], a[href^="/user/"]')
      || $('yt-compact-channel-bar-view-model a[href], ytm-slim-owner-renderer a[href]');
    const compactChannel = bar.querySelector('yt-compact-channel-bar-view-model, yt-channel-bar-header-view-model')
      || $('yt-compact-channel-bar-view-model, yt-channel-bar-header-view-model');
    // "Name, 126K subscribers. Go to channel." or compact header "Name 4.57M subscribers"
    const compactAriaHost = compactChannel && (
      ((compactChannel.matches('[role="button"][aria-label], button[aria-label]')) ? compactChannel : null)
      || [...compactChannel.querySelectorAll('[role="button"][aria-label], button[aria-label]')]
        .find((el) => !el.closest('ytm-subscribe-button-renderer, subscribe-button-view-model, yt-subscribe-button-view-model'))
    );
    const rawOwnerLabel = (owner && owner.getAttribute('aria-label'))
      || (compactAriaHost && compactAriaHost.getAttribute('aria-label')) || '';
    const ownerLabel = rawOwnerLabel.replace(/\.\s[^.]*\.?$/, '');
    const comma = ownerLabel.lastIndexOf(', ');
    let channel = comma > 0 ? ownerLabel.slice(0, comma) : ownerLabel;
    let channelSubscribers = comma > 0 ? ownerLabel.slice(comma + 2) : '';
    // YouTube's compact SHOW_ONLY_AVATAR header renders no text spans and omits the comma in `aria-label`; read
    // structured title + subtitle directly from `channelBarHeaderViewModel` when available.
    const compactData = dataOf(compactChannel) || dataOf($('ytm-slim-video-metadata-section-renderer'));
    const headerVM = compactData && (
      (compactData.channelBarHeader && compactData.channelBarHeader.channelBarHeaderViewModel)
      || compactData.channelBarHeaderViewModel
    );
    if (headerVM && typeof headerVM === 'object') {
      const vmTitle = (typeof headerVM.title === 'string' && headerVM.title.trim())
        || (headerVM.attributedTitle && typeof headerVM.attributedTitle.content === 'string' && headerVM.attributedTitle.content.trim())
        || '';
      const vmSub = headerVM.showSubtitle === false ? ''
        : ((typeof headerVM.subtitle === 'string' && headerVM.subtitle.trim())
          || (headerVM.attributedSubtitle && typeof headerVM.attributedSubtitle.content === 'string' && headerVM.attributedSubtitle.content.trim())
          || '');
      if (vmTitle) channel = vmTitle;
      if (vmSub) {
        // Keep multi-word localized counts (e.g. "4,57 Mio.") intact across Swift's `split(separator: " ").first`.
        const safeSub = vmSub.replace(/ /g, '\u00A0');
        const a11y = typeof headerVM.titleAccessibilityText === 'string' ? headerVM.titleAccessibilityText.trim() : '';
        let fromA11y = '';
        if (a11y && vmTitle && a11y.toLowerCase().startsWith(vmTitle.toLowerCase())) {
          fromA11y = a11y.slice(vmTitle.length).replace(/^[\s,]+/, '').trim();
        }
        channelSubscribers = fromA11y ? fromA11y.replace(vmSub, safeSub) : safeSub;
      }
    }
    if (!channelSubscribers && comma < 0 && ownerLabel && typeof details.author === 'string' && details.author.trim()) {
      const author = details.author.trim();
      if (ownerLabel.toLowerCase().startsWith(author.toLowerCase())) {
        const rest = ownerLabel.slice(author.length).replace(/^[\s,]+/, '').trim();
        if (/\d/.test(rest)) {
          channel = author;
          channelSubscribers = rest;
        }
      }
    }
    if ((!channel || !channelSubscribers) && compactChannel) {
      const texts = [...compactChannel.querySelectorAll('span[role="text"], .yt-core-attributed-string')]
        .filter((el) => !el.closest('ytm-subscribe-button-renderer, subscribe-button-view-model, yt-subscribe-button-view-model'))
        .map(label).filter(Boolean);
      if (!channel && texts[0]) channel = texts[0];
      if (!channelSubscribers && texts[1]) channelSubscribers = texts[1];
    }
    if (!channel && typeof details.author === 'string') channel = details.author;
    const avatar = (owner && owner.querySelector('img'))
      || (compactChannel && compactChannel.querySelector('yt-decorated-avatar-view-model img, yt-avatar-shape img, img'))
      || bar.querySelector('yt-decorated-avatar-view-model img, yt-avatar-shape img');
    const rect = bar.getBoundingClientRect();
    if (isCompact) {
      const usable = rect.height > 0 && (!!like || !!subscribeBtn || !!channel);
      root.classList.toggle('abt-compact-actions', usable);
      if (!usable) return null;
    } else {
      root.classList.remove('abt-compact-actions');
    }
    // The page shows comments, the description or chapters over everything below the video on phones / portrait /
    // single-column: the app's row hides. In the two-column tablet layout they open in the right sidebar beside the
    // video, so their rect does not overlap the action row and the row stays visible.
    const panel = [...document.querySelectorAll('ytm-engagement-panel')].some((p) => {
      const box = p.getBoundingClientRect();
      // A few points of slack: adjacent columns or rows share an edge, rounded.
      return box.height > 80 && box.left < rect.right - 4 && box.right > rect.left + 4
        && box.top < rect.bottom - 4 && box.bottom > rect.top + 4;
    });
    return {
      // The invisible settings sheet's scrim (read in the background) doesn't count.
      top: rect.top + scrollY, height: rect.height, covered: panel || (!sheetBusy && !quietDialog && !root.classList.contains('abt-sheet-hidden') && dimmed()),
      liked: !!like && like.getAttribute('aria-pressed') === 'true',
      disliked: !!dislike && dislike.getAttribute('aria-pressed') === 'true',
      likes: like ? digits(like.getAttribute('aria-label')) : null,
      subscribed: isSubscribedHost(subscribe, subscribeBtn),
      subscribeLabel: label(subscribeBtn),
      channel,
      channelSubscribers,
      channelAvatar: (avatar && avatar.src) || null,
    };
  };
  const liveWindow = (details) => {
    if (!details.isLiveContent || !details.isLive) return null;
    const progress = call('getProgressState');
    if (!progress || !Number.isFinite(progress.seekableEnd)) return null;
    return {
      start: Math.floor(progress.seekableStart || 0),
      end: Math.floor(progress.seekableEnd),
      atHead: !!progress.isAtLiveHead,
    };
  };
  const snapshot = () => {
    const p = player();
    if (!p) return null;
    const native = isNativeVideo();
    const expected = new URLSearchParams(location.search).get('v');
    const liveResponse = call('getPlayerResponse');
    const cachedResponse = (expected && window.__abtPlayerResponses && window.__abtPlayerResponses[expected])
      || window.__abtPlayerResponse;
    const liveID = liveResponse && liveResponse.videoDetails && liveResponse.videoDetails.videoId;
    const response = (liveID && (!expected || liveID === expected))
      ? liveResponse
      : (cachedResponse && cachedResponse.videoDetails && (!expected || cachedResponse.videoDetails.videoId === expected)
        ? cachedResponse : (liveResponse || {}));
    const details = response.videoDetails || {};
    const board = response.storyboards && response.storyboards.playerStoryboardSpecRenderer;
    const prevNext = [...document.querySelectorAll('.player-middle-controls-prev-next-button')];
    const overlayMounted = !!document.getElementById('player-control-overlay');
    const hasPrevious = !native && prevNext[0]
      ? prevNext[0].getAttribute('aria-disabled') !== 'true'
      : ((native || !overlayMounted) && !!(window.__abtPlayer && typeof window.__abtPlayer.hasPrevious === 'function' && window.__abtPlayer.hasPrevious()));
    const hasNext = !native && prevNext[1]
      ? prevNext[1].getAttribute('aria-disabled') !== 'true'
      : ((native || !overlayMounted) && !!(window.__abtPlayer && typeof window.__abtPlayer.hasNext === 'function' && window.__abtPlayer.hasNext()));
    const autoplay = $('player-autonav-toggle button');
    const chapterStarts = chapters();
    if (native) {
      return {
        videoID: details.videoId || null,
        videoAspectRatio: null,
        isLive: !!details.isLiveContent && !!details.isLive,
        live: null,
        captions: [],
        caption: null,
        loop: !!call('getLoopVideo'),
        rates: [],
        autoplay: autoplay ? autoplay.getAttribute('aria-pressed') === 'true' : null,
        hasPrevious,
        hasNext,
        chapters: chapterStarts,
        chapterList: chapterList(response),
        chapterTitle: '',
        storyboard: board ? board.spec : null,
        buffered: 0,
        settings: [],
        adShowing: false,
        actions: actionRow(details),
      };
    }
    const track = call('getOption', 'captions', 'track') || {};
    const chapterButton = $('.ytwPlayerTimeDisplayPlayerBarButton');
    const video = p.querySelector('video');
    const videoAspectRatio = video && video.videoWidth && video.videoHeight
      ? video.videoWidth / video.videoHeight : null;
    return {
      videoID: details.videoId || null,
      videoAspectRatio,
      isLive: !!details.isLiveContent && !!details.isLive,
      // A live stream's <video> duration is a placeholder far past the live edge; the window it can play is this.
      live: liveWindow(details),
      captions: captionTracks(response),
      // When captions are off (or never enabled), report off immediately so the menu checkmark never flickers while
      // YouTube finishes unloading its captions module.
      caption: captionChoice() === 'off' ? null
        : fullscreenVideo && subtitles().length ? (Date.now() < settledAt ? shownCaption || null : showingCaption())
        : track.languageCode ? { code: track.languageCode, kind: track.kind || '' } : null,
      audioTracks: audioTracks(),
      audioTrack: currentAudioTrack(),
      loop: !!call('getLoopVideo'),
      rates: call('getAvailablePlaybackRates') || [],
      autoplay: autoplay ? autoplay.getAttribute('aria-pressed') === 'true' : null,
      hasPrevious,
      hasNext,
      chapters: chapterStarts,
      chapterList: chapterList(response),
      // YouTube's controls are hidden, so this reads the (hidden) chapter button's text.
      chapterTitle: chapterStarts.length > 1 ? label(chapterButton) : '',
      storyboard: board ? board.spec : null,
      // Rounded: as it crept up while loading, every report differed from the last and was sent to the app.
      buffered: Math.round((call('getVideoLoadedFraction') || 0) * 200) / 200,
      settings: sheetSettings,
      adShowing: p.classList.contains('ad-showing'),
      actions: actionRow(details),
    };
  };

  // MARK: Captions choice

  // The user's last captions choice (from the app's menu), kept for every video after it: YouTube turns captions on
  // by itself for many videos (another language than the app's, muted start, or its own sticky setting), which had
  // to be turned off again each time. Defaults to 'off' unless the user explicitly picked a track.
  const CAPTIONS_KEY = 'abt-captions';
  const captionChoice = () => {
    try {
      const value = localStorage.getItem(CAPTIONS_KEY);
      if (!value || value === 'off') return 'off';
      const parsed = JSON.parse(value);
      return parsed && parsed.code ? parsed : 'off';
    } catch (_) { return 'off'; }
  };
  const rememberCaptions = (code, kind) => {
    try { localStorage.setItem(CAPTIONS_KEY, code ? JSON.stringify({ code, kind: kind || '' }) : 'off'); } catch (_) {}
  };
  let lastSubtitleButtonClick = 0;
  const hasShowingTextTracks = () => {
    const video = player() && player().querySelector('video');
    if (!video || !video.textTracks) return false;
    for (const track of video.textTracks) {
      if ((track.kind === 'subtitles' || track.kind === 'captions' || track.kind === 'forced') && track.mode === 'showing') {
        return true;
      }
    }
    return false;
  };
  const clearCaptions = () => {
    document.documentElement.classList.add('abt-captions-off');
    call('setOption', 'captions', 'track', {});
    call('setOption', 'cc', 'track', {});
    call('unloadModule', 'captions');
    call('unloadModule', 'cc');
    const p = player();
    const video = p && p.querySelector('video');
    if (video && video.textTracks) {
      for (const track of video.textTracks) {
        if ((track.kind === 'subtitles' || track.kind === 'captions' || track.kind === 'forced') && track.mode === 'showing') {
          track.mode = fullscreenVideo ? 'hidden' : 'disabled';
        }
      }
    }
    // Clear YouTube's own sticky caption storage so it doesn't turn captions back on after a seek or next video.
    try { localStorage.removeItem('yt-player-sticky-caption'); } catch (_) {}
    try { sessionStorage.removeItem('yt-player-sticky-caption'); } catch (_) {}
    const active = call('getOption', 'captions', 'track') || call('getOption', 'cc', 'track') || {};
    const button = p && p.querySelector('.ytp-subtitles-button[aria-pressed="true"]');
    if (button && (active.languageCode || button.getAttribute('aria-pressed') === 'true')
        && Date.now() - lastSubtitleButtonClick > 1500) {
      lastSubtitleButtonClick = Date.now();
      button.click();
    }
  };
  document.documentElement.classList.toggle('abt-captions-off', captionChoice() === 'off');
  // "en-US" for "en", where the video has it only so.
  const sameLanguage = (a, b) => a.split('-')[0] === b.split('-')[0];
  // The video a remembered track was already picked for (once each, so the page doesn't fight anything later).
  let captionsPickedFor = null;
  const keepCaptionChoice = () => {
    const choice = captionChoice();
    if (!player()) return;
    const track = call('getOption', 'captions', 'track') || {};
    const ccTrack = call('getOption', 'cc', 'track') || {};
    // Off unless explicitly enabled: keeps YouTube from auto-enabling captions or leaving stale captions visible
    // after turning them off (both inline and fullscreen).
    if (choice === 'off') {
      document.documentElement.classList.add('abt-captions-off');
      const pressed = !!(player() && player().querySelector('.ytp-subtitles-button[aria-pressed="true"]'));
      if (track.languageCode || ccTrack.languageCode || hasShowingTextTracks() || pressed) {
        clearCaptions();
      }
      return;
    }
    document.documentElement.classList.remove('abt-captions-off');
    if (fullscreenVideo) return;
    const id = (call('getVideoData') || {}).video_id;
    if (!id || captionsPickedFor === id) return;
    if (track.languageCode === choice.code) { captionsPickedFor = id; return; }
    const tracks = captionTracks(call('getPlayerResponse'));
    if (!tracks.length) return;
    captionsPickedFor = id;
    const match = tracks.find((t) => t.code === choice.code && t.kind === (choice.kind || ''))
      || tracks.find((t) => t.code === choice.code) || tracks.find((t) => sameLanguage(t.code, choice.code));
    if (!match) return;
    call('loadModule', 'captions');
    call('setOption', 'captions', 'track', { languageCode: match.code, kind: match.kind || undefined });
    shownCaption = { code: match.code, kind: match.kind || '' };
    pickedAt = Date.now();
  };

  // MARK: Captions in iOS's fullscreen player

  // There YouTube gives the video a text track per language and turns the chosen one on, and WebKit, adding each,
  // turns them all off again (or one on, by the device's accessibility setting): captions went in fullscreen, and
  // YouTube took that for the user's choice, so they stayed off after it, or came on by themselves (iPhone 15, 30
  // Nov). What was chosen inline is put back while the tracks come, and again once fullscreen ends; a change in
  // between is the user's, from iOS's own menu or the app's.
  const SETTLE_MS = 2500;
  let fullscreenVideo = null;
  let settledAt = 0;
  // What shows inline: {code, kind}, null for off, undefined while it isn't known; carried through fullscreen.
  let shownCaption;
  let pickedAt = 0;
  const noteShownCaption = () => {
    if (fullscreenVideo || Date.now() < settledAt) return;
    const track = call('getOption', 'captions', 'track') || {};
    if (track.languageCode) { shownCaption = { code: track.languageCode, kind: track.kind || '' }; return; }
    // A saved choice still to be picked, or just picked and not loaded yet: a video that goes fullscreen at once
    // (Always Start Fullscreen) would take it for off.
    const choice = captionChoice();
    const id = (call('getVideoData') || {}).video_id;
    if (choice && choice !== 'off' && (captionsPickedFor !== id || Date.now() - pickedAt < 3000)) shownCaption = choice;
    else shownCaption = null;
  };
  // YouTube names its tracks "en: English - .en - ", an automatic one "en: English (auto-generated) - a.en - ".
  const isAutomatic = (track) => / - a\.[^ ]* - /.test(track.id);
  const subtitles = () => [...((fullscreenVideo && fullscreenVideo.textTracks) || [])].filter((t) => t.kind === 'subtitles' || t.kind === 'captions');
  const wantedTrack = (tracks) => shownCaption && (
    tracks.find((t) => t.language === shownCaption.code && isAutomatic(t) === (shownCaption.kind === 'asr'))
    || tracks.find((t) => t.language === shownCaption.code)
    || tracks.find((t) => sameLanguage(t.language, shownCaption.code)));
  // What shows in fullscreen, where the video may only have the language automatically, or not at all.
  const showingCaption = () => {
    const track = subtitles().find((t) => t.mode === 'showing');
    return track ? { code: track.language, kind: isAutomatic(track) ? 'asr' : '' } : null;
  };
  // `seen`: the video had a track per language in this fullscreen. YouTube may instead draw every language on its own
  // line's track (10 Dec): then nothing here says what showed, and the choice stands as made.
  let lastTracks = { showing: null, seen: false };
  const noteTracks = () => {
    const tracks = subtitles();
    if (tracks.length) lastTracks = { showing: showingCaption(), seen: true };
  };
  // YouTube's own line, which it draws inline, is on a track of its own there, and the one on screen as fullscreen
  // began could stay over the language's (1 of 3 times, 1 Dec).
  const hideOwnLine = () => {
    if (!fullscreenVideo || !showingCaption()) return;
    for (const track of fullscreenVideo.textTracks) {
      if (track.kind === 'forced' && track.mode === 'showing') track.mode = 'hidden';
    }
  };
  const showWanted = () => {
    if (shownCaption === undefined) return;
    const tracks = subtitles();
    const wanted = wantedTrack(tracks);
    for (const track of tracks) {
      // Hidden, not disabled: disabled, WebKit left the line on screen there until fullscreen ended.
      if (track !== wanted && track.mode === 'showing') track.mode = 'hidden';
    }
    if (wanted && wanted.mode !== 'showing') wanted.mode = 'showing';
    hideOwnLine();
    noteTracks();
  };
  const tracksChanged = () => {
    if (!fullscreenVideo) return;
    if (Date.now() < settledAt) { setTimeout(showWanted, 30); return; }
    hideOwnLine();
    const next = showingCaption();
    const before = lastTracks.showing;
    noteTracks();
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    shownCaption = next;
    rememberCaptions(next && next.code, next && next.kind);
    soon();
  };
  // Also for the next video in fullscreen: its tracks come new.
  let settling = null;
  const settle = () => {
    settledAt = Date.now() + SETTLE_MS;
    if (settling) return;
    settling = setInterval(() => {
      if (fullscreenVideo) { showWanted(); try { keepCaptionChoice(); } catch (_) {} }
      // As long as tracks kept coming, not only since the first.
      if (!fullscreenVideo || Date.now() > settledAt) { clearInterval(settling); settling = null; }
    }, 150);
  };
  // Each time fullscreen is left, and each choice after it: what an earlier one was still to do is over.
  let leaving = 0;
  const enteredFullscreen = (video) => {
    if (fullscreenVideo === video) return;
    fullscreenVideo = video;
    leaving += 1;
    lastTracks = { showing: null, seen: false };
    video.textTracks.addEventListener('change', tracksChanged);
    video.textTracks.addEventListener('addtrack', settle);
    settle();
  };
  const leftFullscreen = (video) => {
    if (fullscreenVideo !== video) return;
    video.textTracks.removeEventListener('change', tracksChanged);
    video.textTracks.removeEventListener('addtrack', settle);
    fullscreenVideo = null;
    // YouTube takes its tracks down and reads what they showed: ours is said after that.
    // The language as this video has it. Left before its tracks had all come, what was chosen; where the video has it
    // not, none: YouTube takes another for it otherwise.
    const settled = Date.now() >= settledAt;
    const has = () => captionTracks(call('getPlayerResponse')).some((t) => sameLanguage(t.code, shownCaption.code));
    const wanted = !shownCaption || !lastTracks.seen ? shownCaption
      : lastTracks.showing || (settled || !has() ? null : shownCaption);
    if (wanted === undefined) return;
    settledAt = Date.now() + SETTLE_MS;
    leaving += 1;
    const run = leaving;
    const id = (call('getVideoData') || {}).video_id;
    const apply = () => {
      if (fullscreenVideo || run !== leaving || (call('getVideoData') || {}).video_id !== id) return;
      const track = call('getOption', 'captions', 'track') || {};
      if ((track.languageCode || null) === (wanted ? wanted.code : null) && (!wanted || (track.kind || '') === wanted.kind)) return;
      showCaptions(wanted && wanted.code, wanted && wanted.kind);
    };
    for (const ms of [200, 600, 1200, 2000]) setTimeout(apply, ms);
  };
  const isMainVideo = (video) => video instanceof HTMLVideoElement && !!video.closest('.html5-video-player');
  document.addEventListener('webkitbeginfullscreen', (event) => {
    if (isMainVideo(event.target)) enteredFullscreen(event.target);
  }, true);
  document.addEventListener('webkitendfullscreen', (event) => {
    if (fullscreenVideo === event.target) leftFullscreen(event.target);
  }, true);

  // The player's captions: a language's track, or none.
  const showCaptions = (code, kind) => {
    if (!code) {
      clearCaptions();
    } else {
      document.documentElement.classList.remove('abt-captions-off');
      call('loadModule', 'captions');
      call('setOption', 'captions', 'track', { languageCode: code, kind: kind || undefined });
    }
  };

  let lastSent = '';
  let lastVideo = null;
  let lastState = null;
  let sendTimer = null;
  const scheduleSend = (delay = 80) => {
    clearTimeout(sendTimer);
    sendTimer = setTimeout(send, delay);
  };
  const send = () => {
    clearTimeout(sendTimer);
    sendTimer = null;
    attachObservers();
    if (!isNativeVideo()) {
      try { keepCaptionChoice(); noteShownCaption(); } catch (_) {}
    }
    const state = snapshot();
    if (!state) return;
    lastState = state;
    const json = JSON.stringify(state);
    if (json === lastSent) return;
    lastSent = json;
    post({ type: 'playerState', state: json });
    if (state.videoID && state.videoID !== lastVideo) {
      lastVideo = state.videoID;
      // Read YouTube's settings sheet once per session in Web Player mode only (native video ignores it).
      if (!isNativeVideo() && !sheetLoadedOnce) scheduleRefresh(1500);
    }
  };

  // Event-driven DOM observers replace the permanent 600 ms / 120 ms polling intervals:
  // - ResizeObserver on the action bar & metadata section tracks `actions.top`/`height` as title expands or rotates.
  // - Attribute/child observers on the action bar track like/dislike/subscribe toggles.
  // - `document.body[engagement-panel-open]` + bottom-sheet observer track `actions.covered`.
  let observedBar = null;
  let observedMeta = null;
  let observedBody = null;
  let observedSheet = null;
  const resizeObserver = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => scheduleSend(60)) : null;
  const actionObserver = new MutationObserver(() => scheduleSend(60));
  const bodyAttrObserver = new MutationObserver(() => scheduleSend(30));
  const sheetObserver = new MutationObserver(() => scheduleSend(40));
  const bodyChildObserver = new MutationObserver(() => {
    attachObservers();
    scheduleSend(60);
  });

  // Event-driven fullscreen resize sync: toggling `html.abt-fullscreen` on iPad landscape keeps `innerWidth`
  // unchanged, so YouTube's captions module keeps stale inline dimensions until `setSize()` and a `resize` event
  // run once layout updates. Strictly event-driven (zero setIntervals).
  let lastFullscreen = document.documentElement.classList.contains('abt-fullscreen');
  let fullscreenResizeRaf = null;
  let fullscreenResizeTimer = null;
  const syncFullscreenSize = () => {
    if (isNativeVideo()) return;
    call('setSize');
    try { window.dispatchEvent(new Event('resize')); } catch (_) {}
  };
  const scheduleFullscreenResize = () => {
    if (fullscreenResizeRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(fullscreenResizeRaf);
      fullscreenResizeRaf = null;
    }
    clearTimeout(fullscreenResizeTimer);
    fullscreenResizeTimer = null;
    if (typeof requestAnimationFrame === 'function') {
      fullscreenResizeRaf = requestAnimationFrame(() => {
        fullscreenResizeRaf = null;
        syncFullscreenSize();
      });
    } else {
      syncFullscreenSize();
    }
    fullscreenResizeTimer = setTimeout(() => {
      fullscreenResizeTimer = null;
      syncFullscreenSize();
    }, 380);
  };
  const rootClassObserver = new MutationObserver(() => {
    const fs = document.documentElement.classList.contains('abt-fullscreen');
    if (fs === lastFullscreen) return;
    lastFullscreen = fs;
    scheduleFullscreenResize();
  });
  rootClassObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  if (lastFullscreen) scheduleFullscreenResize();

  const attachObservers = () => {
    const bar = findActionBar();
    if (bar && bar !== observedBar) {
      if (observedBar && resizeObserver) resizeObserver.unobserve(observedBar);
      observedBar = bar;
      if (resizeObserver) resizeObserver.observe(bar);
      actionObserver.disconnect();
      actionObserver.observe(bar, {
        attributes: true, attributeFilter: ['aria-pressed', 'aria-label', 'class'],
        childList: true, subtree: true,
      });
    }
    const meta = $('ytm-slim-video-metadata-section-renderer');
    if (meta && meta !== observedMeta) {
      if (observedMeta && resizeObserver) resizeObserver.unobserve(observedMeta);
      observedMeta = meta;
      if (resizeObserver) resizeObserver.observe(meta);
    }
    if (document.body && document.body !== observedBody) {
      observedBody = document.body;
      bodyAttrObserver.disconnect();
      bodyAttrObserver.observe(document.body, { attributes: true, attributeFilter: ['engagement-panel-open'] });
      bodyChildObserver.disconnect();
      bodyChildObserver.observe(document.body, { childList: true });
    }
    const sheet = $('bottom-sheet-container');
    if (sheet && sheet !== observedSheet) {
      observedSheet = sheet;
      sheetObserver.disconnect();
      sheetObserver.observe(sheet, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'],
      });
    }
  };

  // Bounded settle probes on page load / video switch: stop only once the player response's `details.videoId`
  // matches the URL's `expectedID`, the new video's action row has laid out (`height > 0`), and observers are attached.
  let settleTimers = [];
  const cancelSettle = () => {
    for (const id of settleTimers) clearTimeout(id);
    settleTimers = [];
  };
  const triggerSettle = () => {
    cancelSettle();
    const expectedID = new URLSearchParams(location.search).get('v');
    const step = () => {
      send();
      if (observedBar && lastState && (!expectedID || lastState.videoID === expectedID)
          && lastState.actions && lastState.actions.height > 0
          && (!isNativeVideo() || lastState.hasNext)) {
        cancelSettle();
      }
    };
    queueMicrotask(send);
    for (const ms of [120, 350, 750, 1400, 2600]) {
      settleTimers.push(setTimeout(step, ms));
    }
  };

  let lastHref = location.href;
  const hrefChanged = () => {
    if (location.href === lastHref) return;
    lastHref = location.href;
    triggerSettle();
  };
  for (const name of ['pushState', 'replaceState']) {
    const original = history[name];
    history[name] = function (...args) {
      const result = original.apply(this, args);
      queueMicrotask(hrefChanged);
      return result;
    };
  }
  window.addEventListener('popstate', () => queueMicrotask(hrefChanged));
  for (const name of ['yt-navigate-finish', 'state-navigateend', 'yt-page-data-updated']) {
    window.addEventListener(name, () => triggerSettle());
  }
  window.addEventListener('resize', () => scheduleSend(100));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) triggerSettle();
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { attachObservers(); triggerSettle(); }, { once: true });
  } else {
    attachObservers();
    triggerSettle();
  }
  window.addEventListener('load', () => { attachObservers(); scheduleSend(150); }, { once: true });

  // Web Player mode media updates (skipped completely in Native Video mode).
  if (!isNativeVideo()) {
    for (const type of ['loadedmetadata', 'playing', 'pause', 'seeked', 'ratechange']) {
      document.addEventListener(type, () => scheduleSend(50), true);
    }
    let lastSlowMediaSend = 0;
    const slowMediaUpdate = (event) => {
      if (!(event.target instanceof HTMLVideoElement)) return;
      const now = Date.now();
      if (now - lastSlowMediaSend < 2000) return;
      if (event.type === 'timeupdate' && !(lastState && (lastState.isLive || (lastState.chapters && lastState.chapters.length > 1)))) return;
      lastSlowMediaSend = now;
      scheduleSend(50);
    };
    document.addEventListener('progress', slowMediaUpdate, true);
    document.addEventListener('timeupdate', slowMediaUpdate, true);
  }
  const soon = () => {
    scheduleSend(180);
    setTimeout(() => scheduleSend(0), 500);
  };

  const clickEl = (el) => {
    if (el) el.click();
    soon();
    return !!el;
  };
  // The app asks "Unsubscribe?" natively, so YouTube's own dialog is confirmed out of sight.
  let quietDialog = false;
  const unsubscribe = () => {
    quietDialog = true;
    document.documentElement.classList.add('abt-quiet-dialog');
    const done = () => {
      quietDialog = false;
      document.documentElement.classList.remove('abt-quiet-dialog');
      soon();
    };
    if (!clickEl(subscribeButtonOf(findSubscribeHost()))) return done();
    const started = Date.now();
    const confirm = () => {
      const buttons = [...document.querySelectorAll('div.dialog-container .ytSpecDialogLayoutFooterContainer button')];
      if (buttons.length > 1) { buttons[buttons.length - 1].click(); setTimeout(done, 400); return; }
      if (Date.now() - started > 2000) return done();
      setTimeout(confirm, 50);
    };
    confirm();
  };

  const press = (selector) => clickEl($(selector));

  window.__abtControls = {
    // Reports the state now (a panel opening over the page shouldn't wait for the next tick).
    report: () => send(),
    refresh: () => { lastSent = ''; send(); return true; },
    setCaptions(code, kind) {
      rememberCaptions(code, kind);
      shownCaption = code ? { code, kind: kind || '' } : null;
      captionsPickedFor = code ? (call('getVideoData') || {}).video_id || null : null;
      leaving += 1;
      if (fullscreenVideo && subtitles().length) {
        settle();
        showWanted();
        if (!code) clearCaptions();
      } else {
        showCaptions(code, kind);
      }
      lastSent = '';
      send();
      soon();
      return true;
    },
    setAudioTrack(id) {
      if (!id) return false;
      const available = call('getAvailableAudioTracks');
      if (!Array.isArray(available) || !available.length) return false;
      const match = available.find((track) => {
        if (audioTrackID(track) === id) return true;
        const info = audioTrackDescriptor(track);
        return !!(info && (info.id === id || info.name === id));
      });
      if (!match) return false;
      call('setAudioTrack', match);
      lastSent = '';
      send();
      soon();
      return true;
    },
    setLoop(on) {
      call('setLoopVideo', !!on);
      const video = player() && player().querySelector('video');
      if (video) video.loop = !!on;
      soon();
      return true;
    },
    toggleAutoplay: () => press('player-autonav-toggle button'),
    // A switch or action from YouTube's settings sheet, by its title. A switch shows its new state at once (the
    // app does the same), and the sheet is read back once the switch has moved. If a background read has the sheet
    // open, it waits its turn instead of being dropped.
    pressSetting(title) {
      sheetSettings = sheetSettings.map((s) => (s.kind === 'toggle' && s.title === title ? { ...s, on: !s.on } : s));
      const attempt = async (tries) => {
        const pressed = await withSettingsSheet(async (items) => {
          const item = items.find((i) => {
            const toggle = i.querySelector('[role="switch"]');
            return (toggle && toggle.getAttribute('aria-label') === title) || label(i).startsWith(title);
          });
          if (!item) return false;
          const toggle = item.querySelector('[role="switch"]');
          const before = toggle && toggle.getAttribute('aria-checked');
          (toggle || item.querySelector('button') || item).click();
          for (let i = 0; toggle && i < 20 && toggle.getAttribute('aria-checked') === before; i += 1) await sleep(50);
          const read = readSheet(visibleItems());
          if (switchCount(read)) sheetSettings = read;
          return true;
        });
        if (pressed === null && tries < 8) { await sleep(250); return attempt(tries + 1); }
        return pressed;
      };
      attempt(0).then(() => { lastSent = ''; send(); });
      return true;
    },
    openChapters: () => press('.ytwPlayerTimeDisplayPlayerBarButton'),
    like: () => {
      const bar = findActionBar();
      return clickEl(bar && bar.querySelector('like-button-view-model button, like-button-view-model [role="button"]'));
    },
    dislike: () => {
      const bar = findActionBar();
      return clickEl(bar && bar.querySelector('dislike-button-view-model button, dislike-button-view-model [role="button"]'));
    },
    openChannel() {
      const url = findChannelURL();
      if (url) {
        post({ type: 'openLink', url });
        return true;
      }
      return press(
        'ytm-slim-video-action-bar-renderer a[href^="/@"], ytm-slim-video-action-bar-renderer a[href^="/channel/"], '
        + 'yt-compact-channel-bar-view-model a[href], ytm-slim-owner-renderer a'
      );
    },
    subscribe: () => clickEl(subscribeButtonOf(findSubscribeHost())),
    unsubscribe,
    // "Save to playlist": the action row's Save button, found by its bookmark icon or its label. Many videos have
    // none in the row (Like, Dislike, Share, Ask, More); then it is the Save item in the More sheet. Never guesses
    // by position: the second button is Dislike.
    save() {
      const SAVE_LABEL = /playlist|save|kaydet|speichern|enregistrer|guardar|salva|сохран|保存|저장|حفظ|सहेज/i;
      const BOOKMARK = 'path[d^="M19 2H5"]';
      const itemLabel = (el) => {
        const direct = el.getAttribute('aria-label');
        if (direct) return direct;
        const inner = el.querySelector('[aria-label]');
        return (inner && inner.getAttribute('aria-label')) || label(el);
      };
      const isSave = (el) => !!el.querySelector(BOOKMARK) || SAVE_LABEL.test(itemLabel(el));
      const bar = findActionBar();
      const row = [...(bar ? bar.querySelectorAll('button-view-model button, button-view-model [role="button"]') : [])]
        .filter((b) => !b.closest('like-button-view-model, dislike-button-view-model, subscribe-button-view-model, yt-subscribe-button-view-model, ytm-subscribe-button-renderer, yt-compact-channel-bar-view-model'));
      const direct = row.find((b) => b.querySelector(BOOKMARK))
        || row.find((b) => SAVE_LABEL.test(b.getAttribute('aria-label') || label(b)));
      if (direct) { direct.click(); return true; }
      const more = row[row.length - 1];
      if (!more) return false;
      // The More sheet is only a step on the way: it showed for 4 frames, then nothing for 10, then "Save to…"
      // popped in (a flash, 17 Nov). Every sheet stays invisible (still laid out and tappable) until "Save to…"
      // is up; that one then slides up over a fading dim, as a sheet should.
      const root = document.documentElement;
      root.classList.add('abt-quiet-sheets');
      const sheets = () => [...document.querySelectorAll('bottom-sheet-container .ytSpecBottomSheetLayoutHost')]
        .filter(visible);
      const dialogs = () => [...document.querySelectorAll('div.dialog-container .ytSpecDialogLayoutHost, div.dialog-container [role="dialog"]')]
        .filter(visible);
      const isPlaylistSheet = (el) => {
        const sheet = el.closest('.ytSpecBottomSheetLayoutHost, ytm-bottom-sheet-renderer, [role="dialog"]');
        if (!sheet) return false;
        if (sheet.querySelector('[role="checkbox"], input[type="checkbox"], yt-checkbox-view-model')) return true;
        const heading = sheet.querySelector('h2, [role="heading"], .ytSpecBottomSheetLayoutHeaderTitle, .ytSpecBottomSheetLayoutHeaderTitleWrapper');
        if (heading && SAVE_LABEL.test(label(heading))) return true;
        const aria = sheet.getAttribute('aria-label') || '';
        return SAVE_LABEL.test(aria) && /playlist|\bto\b|\.\.\.|…/i.test(aria);
      };
      const isMoreMenuRow = (el) => {
        if (!visible(el) || before.has(el) || isPlaylistSheet(el)) return false;
        const pressed = el.querySelector('[aria-pressed]');
        if (!pressed) return true;
        // YouTube renders the More sheet's Save item inside `<toggleable-list-item-view-model>` with
        // `button[role="menuitem"][aria-pressed]`, unlike playlist-picker rows inside an already-open Save-to sheet.
        return pressed.getAttribute('role') === 'menuitem' || !!el.closest('toggleable-list-item-view-model');
      };
      const reveal = (host) => {
        root.classList.remove('abt-quiet-sheets');
        if (!host) return;
        const scrim = host.closest('bottom-sheet-container') && host.closest('bottom-sheet-container').querySelector('ytw-scrim');
        const ease = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
        try {
          host.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 320, easing: ease });
          if (scrim) scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
        } catch (_) {}
      };
      // Only the More menu's own rows: a "Save to…" sheet still closing has the same bookmark icon on every
      // playlist, and tapping its first row saved the video to Watch later (17 Nov). Capture any rows already up
      // before More is pressed and exclude playlist-picker sheets.
      const before = new Set([...document.querySelectorAll('bottom-sheet-container yt-list-item-view-model')].filter(visible));
      more.click();
      (async () => {
        let menu = null;
        for (let i = 0; i < 40 && !menu; i += 1) {
          await sleep(25);
          const items = [...document.querySelectorAll('bottom-sheet-container yt-list-item-view-model')]
            .filter(isMoreMenuRow);
          const item = items.find((e) => e.querySelector(BOOKMARK)) || items.find(isSave);
          // Prefer the row's tappable wrapper; fall back to a menuitem button or the item itself.
          if (item) {
            menu = item;
            (item.querySelector('.ytListItemViewModelTappable')
              || item.querySelector('button[role="menuitem"], [role="menuitem"]')
              || item).click();
          }
        }
        if (!menu) { reveal(null); return; }
        // "Save to…" (or sign-in dialog) is the first sheet/dialog up once the More menu has gone.
        for (let i = 0; i < 80; i += 1) {
          await sleep(25);
          if (!menu.isConnected || !visible(menu)) {
            const host = sheets()[0];
            if (host) { reveal(host); return; }
            if (dialogs().length) { reveal(null); return; }
          }
        }
        reveal(null);
      })();
      return true;
    },
  };
})();
