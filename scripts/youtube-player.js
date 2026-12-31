// The native video player's page (a YouTube watch page): related videos stay in the player; other links
// (channels, hashtags) open in the app and the player shrinks; a swipe down on the video minimizes it,
// like the YouTube app.
(() => {
  const post = (message) => {
    try { window.webkit.messageHandlers.abtNav.postMessage(message); } catch (_) {}
  };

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

  // Button-based navigation targets (YouTube's newer `[role="button"]` channel headers and decorated avatars on
  // watch pages): read from Polymer/Lit `data` / `__data`, matching `youtube-links.js`.
  const camel = (tag) => tag.toLowerCase().replace(/^(yt|ytm)-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const dataOf = (el) => {
    if (!el) return null;
    if (el.data && typeof el.data === 'object') return el.data;
    if (el.__data && typeof el.__data === 'object') {
      return el.__data.data && typeof el.__data.data === 'object' ? el.__data.data : el.__data;
    }
    return null;
  };
  const NON_NAV_COMMAND_KEYS = [
    'showEngagementPanelEndpoint',
    'changeEngagementPanelVisibilityAction',
    'showSheetCommand',
    'openPopupAction',
    'confirmDialogEndpoint',
    'modalWithTitleAndButtonRenderer',
    'modalEndpoint',
    'performCommentActionEndpoint',
    'createCommentReplyDialogEndpoint',
    'createCommentDialogEndpoint',
    'likeEndpoint',
    'subscribeEndpoint',
    'unsubscribeEndpoint',
    'signalServiceEndpoint',
    'feedbackEndpoint',
    'playlistEditEndpoint',
    'addToPlaylistServiceEndpoint',
    'getAddToPlaylistServiceEndpoint',
  ];
  const SKIP_COMMAND_KEYS = new Set([
    'subscribeButton', 'subscribeButtonViewModel', 'likeButton', 'dislikeButton', 'menu', 'menuRenderer',
    'overflowMenu', 'shareButton', 'saveButton', 'actionBar',
    ...NON_NAV_COMMAND_KEYS,
  ]);
  const OWN_TAP_KEYS = ['onTap', 'onTapCommand', 'navigationEndpoint', 'serviceEndpoint', 'innertubeCommand'];
  const PRIORITY_COMMAND_KEYS = [
    'commandMetadata', 'browseEndpoint', 'watchEndpoint', 'innertubeCommand', 'navigationEndpoint',
    'onTap', 'onTapCommand', 'commandContext', 'rendererContext',
  ];
  const hasNonNavCommand = (obj, depth = 0, budget = { left: 100 }) => {
    if (!obj || typeof obj !== 'object' || depth > 6 || budget.left-- <= 0) return false;
    if (typeof Node !== 'undefined' && obj instanceof Node) return false;
    if (Array.isArray(obj)) {
      return obj.some((item) => hasNonNavCommand(item, depth + 1, budget));
    }
    for (const key of NON_NAV_COMMAND_KEYS) {
      if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key]) return true;
    }
    for (const key of ['innertubeCommand', 'command', 'commands', 'serialCommand', 'onTap', 'onTapCommand', 'navigationEndpoint', 'serviceEndpoint', 'commandContext', 'rendererContext']) {
      if (Object.prototype.hasOwnProperty.call(obj, key) && hasNonNavCommand(obj[key], depth + 1, budget)) {
        return true;
      }
    }
    return false;
  };
  const commandURL = (obj, depth = 0, budget = { left: 1000 }) => {
    if (!obj || typeof obj !== 'object' || depth > 12 || budget.left-- <= 0) return null;
    if (typeof Node !== 'undefined' && obj instanceof Node) return null;
    // If this object directly declares a non-navigation command (opening an engagement panel, sheet, dialog,
    // or comment/like/subscribe mutation), stop immediately instead of scraping unrelated sibling fields
    // (e.g. hashtags inside `videoSubtitle` / `videoBadges` or `authorEndpoint`).
    for (const key of NON_NAV_COMMAND_KEYS) {
      if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key]) return null;
    }
    for (const key of OWN_TAP_KEYS) {
      if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] && hasNonNavCommand(obj[key])) {
        return null;
      }
    }
    if (obj.rendererContext && hasNonNavCommand(obj.rendererContext)) return null;
    const meta = obj.webCommandMetadata;
    if (meta && typeof meta.url === 'string' && (meta.url.startsWith('/') || /^https?:\/\//i.test(meta.url))
      && !/^\/(service_ajax|youtubei)\b/.test(meta.url)) {
      return meta.url;
    }
    const browse = obj.browseEndpoint;
    if (browse && typeof browse === 'object') {
      if (typeof browse.canonicalBaseUrl === 'string' && browse.canonicalBaseUrl.startsWith('/')) {
        return browse.canonicalBaseUrl;
      }
      if (typeof browse.browseId === 'string' && /^UC[\w-]+$/.test(browse.browseId)) {
        return `/channel/${browse.browseId}`;
      }
    }
    const watch = obj.watchEndpoint;
    if (watch && typeof watch === 'object' && typeof watch.videoId === 'string' && watch.videoId) {
      return `/watch?v=${encodeURIComponent(watch.videoId)}`
        + (watch.playlistId ? `&list=${encodeURIComponent(watch.playlistId)}` : '');
    }
    for (const key of PRIORITY_COMMAND_KEYS) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        const found = commandURL(obj[key], depth + 1, budget);
        if (found) return found;
      }
    }
    for (const key of Object.keys(obj)) {
      if (SKIP_COMMAND_KEYS.has(key) || PRIORITY_COMMAND_KEYS.includes(key)) continue;
      const found = commandURL(obj[key], depth + 1, budget);
      if (found) return found;
    }
    return null;
  };
  const parts = (obj, key, depth = 0, found = [], budget = { left: 1000 }) => {
    if (!obj || typeof obj !== 'object' || depth > 10 || budget.left-- <= 0) return found;
    if (typeof Node !== 'undefined' && obj instanceof Node) return found;
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      if (obj[key]) found.push(obj[key]);
      return found;
    }
    for (const k of Object.keys(obj)) {
      if (SKIP_COMMAND_KEYS.has(k)) continue;
      parts(obj[k], key, depth + 1, found, budget);
    }
    return found;
  };
  const part = (obj, key, label) => {
    const found = parts(obj, key, 0);
    if (found.length < 2 || !label) return found[0] || null;
    const says = JSON.stringify(label);
    return found.find((one) => { try { return JSON.stringify(one).includes(says); } catch (_) { return false; } }) || found[0];
  };
  const DESCRIPTION_HEADER_HOSTS = [
    'yt-video-metadata-view-model',
    'ytm-slim-video-information-renderer',
    'ytm-slim-video-metadata-renderer .slim-video-metadata-header',
    'ytm-slim-video-metadata-section-renderer yt-description-preview-view-model.ytDescriptionPreviewViewModelClickable',
  ].join(', ');
  const DESCRIPTION_NESTED_TARGETS = 'a, yt-badge-view-model, yt-video-badge-view-model';
  const SKIP_BUTTON_ANCESTORS = [
    '#player-container-id',
    'ytm-subscribe-button-renderer',
    'subscribe-button-view-model',
    'yt-subscribe-button-view-model',
    'like-button-view-model',
    'dislike-button-view-model',
    'segmented-like-dislike-button-view-model',
    'ytm-menu-renderer',
    'bottom-sheet-container',
    'div.dialog-container',
    'ytm-engagement-panel .engagement-panel-section-list-header-wrapper',
    DESCRIPTION_HEADER_HOSTS,
    'ytm-comments-entry-point-header-renderer',
    'ytm-comments-entry-point-teaser-renderer',
    'ytm-item-section-renderer[section-identifier="comments-entry-point"]',
    'ytm-comment-simplebox-renderer',
    'ytm-comment-dialog-renderer',
    'comment-simplebox-view-model',
    'ytm-comment-action-buttons-renderer',
    'ytm-toggle-button-renderer',
    '[aria-haspopup="dialog"]',
    '[aria-haspopup="true"]',
    '[aria-haspopup="menu"]',
  ].join(', ');
  const COMMENT_CONTAINERS = 'ytm-comment-renderer, ytm-comment-thread-renderer, comment-view-model';
  const DIRECT_DATA_HOSTS = [
    'yt-compact-channel-bar-view-model',
    'yt-channel-bar-header-view-model',
    'yt-decorated-avatar-view-model',
  ].join(', ');
  const buttonURL = (target) => {
    if (!target || !target.closest || target.closest(SKIP_BUTTON_ANCESTORS)) return null;
    // Inside comments, never hijack comment body, thumbs-up/down, reply, or ⋮ menu buttons to `/@author`.
    // Only explicit decorated-avatar hosts (without an `<a href>`) resolve their own avatar command.
    const inComment = !!target.closest(COMMENT_CONTAINERS);
    const anchor = inComment
      ? target.closest('yt-decorated-avatar-view-model')
      : target.closest(DIRECT_DATA_HOSTS);
    if (!anchor) return null;
    const inButtonViewModel = !!target.closest('button-view-model')
      && !target.closest('yt-channel-bar-header-view-model, yt-decorated-avatar-view-model');
    if (inButtonViewModel) return null;
    const label = (anchor.getAttribute('aria-label') || anchor.textContent || '').trim();
    const ownKey = camel(anchor.tagName);
    for (let el = anchor; el && el !== document.body; el = el.parentElement) {
      const data = dataOf(el);
      if (!data) continue;
      if (el === anchor) {
        const found = commandURL(data);
        if (found) return found;
      } else {
        const own = part(data, ownKey, label);
        if (own) {
          const found = commandURL(own);
          if (found) return found;
        }
        if (!inComment && el.matches && el.matches(DIRECT_DATA_HOSTS)) {
          const found = commandURL(data);
          if (found) return found;
        }
        return null;
      }
    }
    return null;
  };

  const currentVideoID = () => {
    const id = new URLSearchParams(location.search).get('v');
    if (id) return id;
    const player = document.getElementById('movie_player');
    try {
      return player && typeof player.getVideoData === 'function' ? (player.getVideoData() || {}).video_id || null : null;
    } catch (_) { return null; }
  };

  let forwardingDescClick = false;
  const descriptionTriggerFor = (header) => {
    if (!header) return null;
    if (header.tagName === 'YTM-SLIM-VIDEO-INFORMATION-RENDERER') {
      const direct = header.querySelector && header.querySelector('button.slim-video-information-content');
      if (direct) return direct;
      const buttons = header.querySelectorAll ? [...header.querySelectorAll('button, [role="button"]')] : [];
      const candidate = buttons.find((el) => !el.closest || !el.closest(DESCRIPTION_NESTED_TARGETS));
      if (candidate) return candidate;
    }
    return header;
  };

  document.addEventListener('click', (event) => {
    // The app switching videos in place (`__abt.navigate`): YouTube's own router takes that click.
    if (window.__abtNavigating) return;
    const target = event.target instanceof Element ? event.target : event.target && event.target.parentElement;
    if (!target) return;
    // Tapping a hashtag, mention, or metadata badge inside the collapsed video title/subtitle header must open
    // the Description panel instead of collapsing the player and navigating to a hashtag/channel page.
    // Once the Description panel (`ytm-engagement-panel`) is open, links and hashtags inside it work normally.
    const descHeader = target.closest && !target.closest('ytm-engagement-panel')
      ? target.closest(DESCRIPTION_HEADER_HOSTS) : null;
    if (descHeader && target.closest(DESCRIPTION_NESTED_TARGETS)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!forwardingDescClick) {
        const trigger = descriptionTriggerFor(descHeader);
        if (trigger && (!trigger.closest || !trigger.closest(DESCRIPTION_NESTED_TARGETS))
            && typeof trigger.click === 'function') {
          forwardingDescClick = true;
          try { trigger.click(); } finally { forwardingDescClick = false; }
        }
      }
      return;
    }
    // A commenter's name leads where their picture does; in YouTube's page it only opens the comment's menu.
    const name = target.closest && target.closest('ytm-comment-renderer .YtmCommentRendererTitle');
    const link = name ? name.closest('ytm-comment-renderer').querySelector('a.YtmCommentRendererIconContainer[href]')
      : target.closest && target.closest('a[href]');
    let href = link && link.getAttribute('href');
    let fromButton = false;
    if (!href) {
      try {
        href = buttonURL(target);
        if (!href && name) {
          const avatar = name.closest('ytm-comment-renderer').querySelector('yt-decorated-avatar-view-model');
          if (avatar) href = buttonURL(avatar);
        }
      } catch (_) { href = null; }
      fromButton = !!href;
    }
    if (!href) return;
    let url;
    try { url = new URL(href, location.href); } catch (_) { return; }
    if (url.href.startsWith('javascript:')) return;
    if (fromButton && !/^https?:$/i.test(url.protocol)) return;
    const host = url.hostname.toLowerCase();
    const isYT = host === 'youtube.com' || host.endsWith('.youtube.com');
    const isShort = host === 'youtu.be' || host.endsWith('.youtu.be');
    if ((isYT && url.pathname === '/watch') || isShort) {
      const targetId = isShort ? (url.pathname.replace(/^\/+/, '').split('/')[0] || null) : url.searchParams.get('v');
      const currentId = currentVideoID();
      const isSameVideo = isShort ? (!!targetId && targetId === currentId) : (!targetId || targetId === currentId);
      if (isSameVideo) {
        // Timestamps in the description and comments seek this video in place: after `__abt.navigate` or inside
        // a playlist, YouTube's own router otherwise triggers a full `get_watch` reload that closes comments.
        const raw = url.searchParams.get('t') || url.searchParams.get('start')
          || ((url.hash.match(/^#t=([^&]+)/i) || [])[1] || null);
        const seconds = secondsOf(raw);
        if (seconds === null) return;
        const player = document.getElementById('movie_player');
        const video = (player && player.querySelector('video')) || document.querySelector('video');
        // iOS player active: let `youtube-native-video.js` handle it.
        if (video && video.__abtDead) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        let sought = false;
        if (player && typeof player.seekTo === 'function') {
          try {
            player.seekTo(seconds, true);
            if (video && video.paused && typeof player.playVideo === 'function') player.playVideo();
            sought = true;
          } catch (_) {}
        }
        if (!sought && video) {
          video.currentTime = seconds;
          if (video.paused) video.play().catch(() => {});
        }
        return;
      }
      if (targetId) {
        // Another video: through the app, which covers the switch with its thumbnail and the page skeleton (as
        // when opening one from a feed) and then moves the page in place, instead of the black page filling in.
        event.preventDefault();
        event.stopImmediatePropagation();
        post({ type: 'openVideo', url: url.href });
        return;
      }
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    post({ type: 'openLink', url: url.href });
  }, true);

  let start = null;
  // Neutralize YouTube's mobile watch pull-down-to-fullscreen DOM0 handlers on `.watch-below-the-player`, which call
  // `preventDefault()` and translate `ytm-watch` away from the pinned video and `PlayerActionRow`.
  document.addEventListener('touchstart', (event) => {
    const el = event.target instanceof Element ? event.target : event.target && event.target.parentElement;
    const below = el && el.closest && el.closest('.watch-below-the-player');
    if (!below) return;
    if (below.ontouchstart) below.ontouchstart = null;
    if (below.ontouchmove) below.ontouchmove = null;
    if (below.ontouchend) below.ontouchend = null;
  }, { capture: true, passive: true });
  document.addEventListener('touchstart', (event) => {
    const player = document.getElementById('player-container-id');
    if (event.touches.length !== 1 || !player || !player.contains(event.target)) { start = null; return; }
    const touch = event.touches[0];
    start = { x: touch.clientX, y: touch.clientY, time: Date.now() };
  }, { capture: true, passive: true });

  document.addEventListener('touchend', (event) => {
    if (!start) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const quick = Date.now() - start.time < 800;
    start = null;
    // A hold-for-2× gesture also slides down (to lock); that one is not a minimize.
    if (window.__abtSpeedHolding || window.__abtSpeedHoldEndedAt > Date.now() - 300) return;
    // Newer apps follow the swipe natively, finger and all.
    if (window.__abtNativeSwipeDown) return;
    if (dy > 70 && Math.abs(dx) < 60 && quick && !document.fullscreenElement) post({ type: 'minimize' });
  }, { capture: true, passive: true });

  // A pull down on a panel's header (comments, the description, chapters) closes it, as its sheet would in the
  // YouTube app. The page only closes it from its small X, or by a swipe that runs down to the screen's bottom
  // edge, where iOS takes it for Reachability.
  const PANEL_HEADER = 'ytm-engagement-panel .engagement-panel-section-list-header-wrapper';
  let headerPull = null;
  document.addEventListener('touchstart', (event) => {
    const header = event.target.closest && event.target.closest(PANEL_HEADER);
    const touch = event.touches[0];
    headerPull = header && event.touches.length === 1 ? { header, x: touch.clientX, y: touch.clientY } : null;
  }, { capture: true, passive: true });
  document.addEventListener('touchend', (event) => {
    if (!headerPull) return;
    const { header, x, y } = headerPull;
    headerPull = null;
    const touch = event.changedTouches[0];
    if (touch.clientY - y < 45 || Math.abs(touch.clientX - x) > 70) return;
    // Not in the tablet layout, where the panel is a column of the page rather than a sheet: there it moves under
    // the finger as its comments scroll back to the top, and the same pull closed it.
    if (isTablet()) return;
    const close = header.querySelector('button');
    if (close) close.click();
  }, { capture: true, passive: true });

  // Comments, the description and chapters open in a panel that fills in piece by piece: placeholders cover its
  // content (youtube-player.css, html.abt-panel-loading) until it has stopped changing and holds something, or for
  // three seconds at most.
  const root = document.documentElement;
  const openPanel = () => [...document.querySelectorAll('ytm-engagement-panel')]
    .find((panel) => panel.getBoundingClientRect().height > 80);
  let watching = null;
  const watchPanel = (panel) => {
    if (watching === panel) return;
    watching = panel;
    root.classList.add('abt-panel-loading');
    let quiet = null;
    const done = () => {
      clearTimeout(quiet);
      clearTimeout(limit);
      observer.disconnect();
      requestAnimationFrame(() => root.classList.remove('abt-panel-loading'));
    };
    const filled = () => {
      const content = panel.querySelector('.engagement-panel-content-wrapper') || panel;
      return content.scrollHeight > 200 && (content.textContent || '').trim().length > 80;
    };
    const wait = () => {
      clearTimeout(quiet);
      quiet = setTimeout(() => (filled() ? done() : wait()), 250);
    };
    const observer = new MutationObserver(wait);
    observer.observe(panel, { childList: true, subtree: true });
    const limit = setTimeout(done, 3000);
    wait();
  };
  const checkPanel = () => {
    const panel = openPanel();
    // The app's action row steps aside for a panel: tell it at once, not on its next state report.
    if (!!panel !== !!watching && window.__abtControls && window.__abtControls.report) window.__abtControls.report();
    if (panel) watchPanel(panel);
    else watching = null;
    return panel;
  };
  // Event-driven panel watch: observes `document.body[engagement-panel-open]` directly (`subtree: false`) and runs
  // a brief bounded check only when that attribute flips or the user taps outside `#movie_player` (zero steady-state polling).
  let fastUntil = 0;
  let fastTimer = null;
  const panelMarked = () => !!document.body && document.body.hasAttribute('engagement-panel-open');
  const checkFast = () => {
    fastUntil = Math.max(fastUntil, Date.now() + 1200);
    if (fastTimer) return;
    fastTimer = setInterval(() => {
      const panel = checkPanel();
      if (panel) collapseMix();
      const settled = panel ? watching === panel : !panelMarked();
      if (settled && Date.now() > fastUntil) {
        clearInterval(fastTimer);
        fastTimer = null;
      }
    }, 100);
  };
  const bodyPanelObserver = new MutationObserver(() => { checkPanel(); checkFast(); });
  const attachBodyObserver = () => {
    if (!document.body) return;
    bodyPanelObserver.disconnect();
    bodyPanelObserver.observe(document.body, { attributes: true, attributeFilter: ['engagement-panel-open'] });
  };
  if (document.body) attachBodyObserver();
  else document.addEventListener('DOMContentLoaded', attachBodyObserver, { once: true });
  document.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('#movie_player')) return;
    checkFast();
  }, { capture: true, passive: true });

  // Tablet layout (youtube-player.css sets --abt-tablet): comments, the description and chapters open full-height
  // in the right sidebar beside the video, over the related videos until closed.
  // YouTube's pull-down-to-dismiss doesn't apply there: with the comments scrolled back to their top, a pull down
  // closed them. It never sees a panel's drags here (the page still scrolls them; taps are clicks, untouched).
  window.addEventListener('touchmove', (event) => {
    if (event.target instanceof Element && event.target.closest('ytm-engagement-panel') && isTablet()) {
      event.stopPropagation();
    }
  }, { capture: true, passive: true });
  // The comments and the related videos run to the screen's bottom edge, under the home indicator, as the rest of
  // the app does: the app stops keeping the page above it and gives its height in --abt-bottom-bars
  // (youtube-player.css pads by it). Left above it, both ended on an empty band (18 Nov).
  let underBars = false;
  const syncUnderBars = (on) => {
    if (on === underBars) return;
    underBars = on;
    try { window.webkit.messageHandlers.abtNav.postMessage({ type: 'underBottomBars', on }); } catch (_) {}
  };
  // The tablet layout's conditions, as youtube-player.css has them (its --abt-tablet), kept up to date as the
  // window or the page's classes change: read from the page's style, it cost a style pass ten times a second.
  const tabletQuery = matchMedia('(min-width: 700px) and (min-height: 500px) and (min-aspect-ratio: 1/1)');
  let tablet = false;
  const updateTablet = () => {
    tablet = tabletQuery.matches && root.classList.contains('abt-tablet-layout') && !root.classList.contains('abt-no-recs');
    syncUnderBars(tablet);
  };
  const isTablet = () => tablet;
  tabletQuery.addEventListener('change', updateTablet);
  new MutationObserver(updateTablet).observe(root, { attributes: true, attributeFilter: ['class'] });
  updateTablet();
  const videoID = () => new URLSearchParams(location.search).get('v');
  // A Mix opens with its list expanded over the whole column: once per video it goes down to its "Up next" bar.
  // Opened by hand (its bar tapped), it stays.
  let collapsedListFor = null;
  let listOpenedFor = null;
  document.addEventListener('click', (event) => {
    if (event.isTrusted && event.target instanceof Element && event.target.closest('ytm-playlist-panel-entry-point')) {
      listOpenedFor = videoID();
    }
  }, { capture: true, passive: true });
  const collapseMix = () => {
    if (!isTablet() || location.pathname !== '/watch') return;
    const id = videoID();
    // The cheap checks first: the panels' places are read only for a video whose Mix list hasn't been seen to.
    if (!id || collapsedListFor === id || listOpenedFor === id) return;
    const panel = openPanel();
    if (!panel) return;
    if (!panel.querySelector('.engagement-panel-playlist')) return;
    // Its own X ("Hide playlist videos"): the header's first button is Loop, which a looser match pressed instead.
    const close = panel.querySelector('[class*="header-close"] button');
    if (!close) return;
    collapsedListFor = id;
    close.click();
  };
  // Run `collapseMix` on video navigation and panel opens (no permanent 100 ms setInterval on tablet/Duo).
  const scheduleMixCheck = () => {
    if (!isTablet()) return;
    for (const ms of [150, 500, 1100]) setTimeout(collapseMix, ms);
  };
  tabletQuery.addEventListener('change', scheduleMixCheck);
  for (const name of ['yt-navigate-finish', 'state-navigateend', 'popstate']) {
    window.addEventListener(name, scheduleMixCheck);
  }
  document.addEventListener('DOMContentLoaded', scheduleMixCheck, { once: true });

  // A video whose media went away while the page was suspended in the background (Web Player mode only; skipped
  // completely when NativeVideoPlayer owns playback). Triggered on return-to-visible / stall / waiting events with
  // a bounded check sequence rather than an infinite 1.5 s setInterval.
  if (window.__abtVideoNative !== true) {
    let emptyChecks = 0;
    let recoveredAt = 0;
    let recoveryTimer = null;
    const stopRecovery = () => {
      if (recoveryTimer) { clearInterval(recoveryTimer); recoveryTimer = null; }
      emptyChecks = 0;
    };
    const checkRecovery = () => {
      if (window.__abtVideoNative === true || document.visibilityState !== 'visible' || location.pathname !== '/watch') {
        stopRecovery();
        return;
      }
      const player = document.querySelector('#movie_player');
      const video = player && player.querySelector('video');
      if (!video || video.__abtDead || video.readyState > 0 || typeof player.loadVideoById !== 'function') {
        stopRecovery();
        return;
      }
      let state = -1;
      let id = null;
      let at = 0;
      try {
        state = player.getPlayerState();
        id = player.getVideoData().video_id;
        at = player.getCurrentTime();
      } catch (_) { stopRecovery(); return; }
      const wantsToPlay = state === 1 || state === 3 || !video.paused;
      if (!id || !wantsToPlay) { stopRecovery(); return; }
      emptyChecks += 1;
      if (emptyChecks < (video.currentSrc ? 4 : 2) || Date.now() - recoveredAt < 15000) return;
      stopRecovery();
      recoveredAt = Date.now();
      player.loadVideoById({ videoId: id, startSeconds: at });
      if (at < 2) return;
      const seekBack = () => {
        const media = player.querySelector('video');
        if (media && media.readyState > 0 && player.getDuration() > 0) {
          if (Math.abs(player.getCurrentTime() - at) > 2) player.seekTo(at, true);
          return;
        }
        if (Date.now() - recoveredAt < 10000) setTimeout(seekBack, 100);
      };
      setTimeout(seekBack, 100);
    };
    const startRecoveryWatch = () => {
      if (window.__abtVideoNative === true || recoveryTimer || location.pathname !== '/watch') return;
      emptyChecks = 0;
      let ticks = 0;
      recoveryTimer = setInterval(() => {
        ticks += 1;
        checkRecovery();
        if (ticks >= 6) stopRecovery();
      }, 1500);
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') startRecoveryWatch();
    });
    window.addEventListener('pageshow', startRecoveryWatch);
    window.addEventListener('focus', startRecoveryWatch);
    for (const type of ['waiting', 'stalled', 'emptied']) {
      document.addEventListener(type, (event) => {
        if (event.target instanceof HTMLVideoElement) startRecoveryWatch();
      }, true);
    }
  }
  // Back from iOS's fullscreen player after a turn to portrait (a swipe down from landscape), the video sometimes
  // stayed at its landscape size and place: off to the right and cut off, under the open comments (iPhone 15,
  // 19 Nov). YouTube only places it again when it sees its player change size, which it already had, so each
  // moment while the turn settles the video is checked against its player and fitted back into it (centred, at
  // its own shape), and WebKit is made to draw it again.
  const fitVideoToPlayer = () => {
    const player = document.getElementById('movie_player');
    const video = player && player.querySelector('video');
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const box = player.getBoundingClientRect();
    const rect = video.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const scale = Math.min(box.width / video.videoWidth, box.height / video.videoHeight);
    const width = Math.round(video.videoWidth * scale);
    const height = Math.round(video.videoHeight * scale);
    const left = Math.round((box.width - width) / 2);
    const top = Math.round((box.height - height) / 2);
    const off = Math.abs(rect.width - width) > 2 || Math.abs(rect.height - height) > 2
      || Math.abs(rect.left - box.left - left) > 2 || Math.abs(rect.top - box.top - top) > 2;
    if (off) {
      video.style.width = `${width}px`;
      video.style.height = `${height}px`;
      video.style.left = `${left}px`;
      video.style.top = `${top}px`;
    }
    video.style.transform = 'translateZ(0)';
    requestAnimationFrame(() => { video.style.transform = ''; });
  };
  document.addEventListener('webkitendfullscreen', () => {
    for (const delay of [100, 400, 900, 1600]) setTimeout(fitVideoToPlayer, delay);
  }, true);
})();

// Pause offscreen continuation/loading spinners on watch pages (also active when ad-blocking is toggled off;
// guarded by `window.__abtSpinnerGate` so only one observer runs if `youtube-playback.js` is also injected).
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
