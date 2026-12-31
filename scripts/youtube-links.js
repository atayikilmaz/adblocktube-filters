// YouTube browsing tabs: videos open in the app's native player (so the feed never navigates away and keeps
// its scroll position), and Shorts open in the Shorts tab. Matched on link targets, not YouTube's class names.
// Other pages (a channel, a playlist) open as a new page pushed over this one (`openPage`), as in a native app:
// YouTube rebuilds a page it goes back to with fresh items, so a feed left for a channel came back somewhere
// else entirely (16 Nov). A channel's own tabs (Videos, Playlists) stay in its page.
// Most ways into a channel are not links: the avatar beside a video is a button YouTube's own code follows. Its
// address is in the data YouTube keeps on the item's element (the avatar's own part of it, found by the avatar's
// element name), read as it is tapped. Stopping YouTube later, at its `pushState`, came too late: it empties the
// page whatever happens to the address.
(() => {
  const post = (message) => {
    try { window.webkit.messageHandlers.abtNav.postMessage(message); } catch (_) {}
  };
  const isYouTube = (url) => /(^|\.)youtube\.com$/.test(url.hostname) || url.hostname === 'youtu.be';
  // The page a URL belongs to: a channel with all its tabs, or the path and query.
  const pageOf = (url) => {
    const channel = url.pathname.match(/^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)/);
    return channel ? channel[1] : url.pathname + url.search;
  };
  // Not Home (YouTube's logo), searches (the app's Search tab takes them) or signing in and out.
  const staysInPage = (url) => url.pathname === '/' || url.pathname === '/results'
    || /^\/(signin|logout)/.test(url.pathname);
  // Only apps that can push pages say so (`__abtPushesPages`); older ones get this bundle too.
  const opensAsPage = (url) => !!window.__abtPushesPages && isYouTube(url) && url.hostname !== 'youtu.be'
    && url.pathname !== '/watch' && !url.pathname.startsWith('/shorts') && !staysInPage(url)
    && pageOf(url) !== pageOf(new URL(location.href));

  // A button's address, from the data of the item it sits in: `yt-decorated-avatar-view-model` is that data's
  // `decoratedAvatarViewModel`, whose tap command carries the URL. Only the element's own part: the item's data
  // holds every address in it (the video, the channel).
  const camel = (tag) => tag.toLowerCase().replace(/^(yt|ytm)-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const commandURL = (obj, depth) => {
    if (!obj || typeof obj !== 'object' || depth > 12) return null;
    const meta = obj.webCommandMetadata;
    if (meta && typeof meta.url === 'string') return meta.url;
    for (const key of Object.keys(obj)) {
      const found = commandURL(obj[key], depth + 1);
      if (found) return found;
    }
    return null;
  };
  const parts = (obj, key, depth, found = []) => {
    if (!obj || typeof obj !== 'object' || depth > 10) return found;
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      if (obj[key]) found.push(obj[key]);
      return found;
    }
    for (const k of Object.keys(obj)) parts(obj[k], key, depth + 1, found);
    return found;
  };
  // Of several, the one that says what the button says: a shelf's View all and its ✕ are two of a name, and the ✕ of
  // Playables opened their page instead of closing them (user feedback, 1 Dec).
  const part = (obj, key, label) => {
    const found = parts(obj, key, 0);
    if (found.length < 2 || !label) return found[0] || null;
    const says = JSON.stringify(label);
    return found.find((one) => JSON.stringify(one).includes(says)) || found[0];
  };
  const OVERLAY_SHEET = 'bottom-sheet-container, .ytSpecBottomSheetLayoutHost, ytm-bottom-sheet-renderer, div.dialog-container, .eom-dialog-container';
  const buttonURL = (target) => {
    const button = target.closest && target.closest('[role="button"], button');
    if (!button || button.closest(OVERLAY_SHEET)) return null;
    const label = button.getAttribute('aria-label') || button.textContent.trim();
    const tags = [];
    for (let el = button; el && el !== document.body; el = el.parentElement) {
      if (el.data && typeof el.data === 'object' && tags.length) {
        for (const tag of tags.slice(0, 2)) {
          const own = part(el.data, camel(tag), label);
          if (own) return commandURL(own, 0);
        }
        return null;
      }
      if (el.tagName.includes('-')) tags.push(el.tagName);
    }
    return null;
  };

  // The feed a tapped Short starts, as YouTube's own site would ask for it (`sequenceParams` of its tap command):
  // on a channel's Shorts, that channel's Shorts in its order. Read from the data of the nearest item that has a
  // Short's command, and only when that command is for the Short tapped.
  // The tapped Short's own command, wherever it sits in the item's data (a shelf's data holds several), looked
  // through a bounded number of objects so a large or looping structure can't hold up the tap.
  const reelEndpoint = (node, videoID, depth, budget) => {
    if (!node || typeof node !== 'object' || depth > 6 || budget.left-- <= 0) return null;
    const ep = node.reelWatchEndpoint;
    if (ep && typeof ep === 'object' && ep.videoId === videoID && typeof ep.sequenceParams === 'string') return ep;
    for (const key of Object.keys(node)) {
      const found = reelEndpoint(node[key], videoID, depth + 1, budget);
      if (found) return found;
    }
    return null;
  };
  const shortsSequence = (link, videoID) => {
    for (let el = link, i = 0; el && i < 8; i++, el = el.parentElement) {
      let endpoint = null;
      try { endpoint = reelEndpoint(el.data, videoID, 0, { left: 2000 }); } catch (_) { continue; }
      if (endpoint) return endpoint.sequenceParams;
    }
    return null;
  };

  document.addEventListener('click', (event) => {
    const link = event.target.closest && event.target.closest('a[href]');
    let href = link && link.getAttribute('href');
    if (!link && window.__abtPushesPages) {
      try { href = buttonURL(event.target); } catch (_) { href = null; }
      // Only buttons that lead to another page; the rest (menus, likes) are YouTube's.
      if (!href) return;
      let target;
      try { target = new URL(href, location.href); } catch (_) { return; }
      if (!opensAsPage(target)) return;
    }
    if (!href) return;
    let url;
    try { url = new URL(href, location.href); } catch (_) { return; }
    if (!isYouTube(url)) return;
    const isVideo = (url.pathname === '/watch' && url.searchParams.get('v')) || url.hostname === 'youtu.be';
    const isShort = url.pathname.startsWith('/shorts/') && !location.pathname.startsWith('/shorts');
    const isPage = !isVideo && !isShort && opensAsPage(url);
    if (!isVideo && !isShort && !isPage) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const message = { type: isVideo ? 'openVideo' : isShort ? 'openShorts' : 'openPage', url: url.href };
    // Never in the way of the tap: whatever the page's data holds, the Short opens.
    if (isShort && link) {
      try {
        const sequence = shortsSequence(link, url.pathname.split('/')[2]);
        if (sequence) message.sequenceParams = sequence;
      } catch (_) {}
    }
    post(message);
  }, true);
})();

// YouTube's mobile web routes `/feed/you` to `browseId: "FEyou"` for a large experiment slice (~60% of accounts),
// returning an empty `ytInitialData` stub (only `responseContext`, no `contents`) that leaves `<ytm-browse>` blank
// with no error and no failed API call. YouTube's own mobile web "You" tab points to `/feed/library` (`FElibrary`),
// which always returns full contents. Rescue any restored or linked `/feed/you` page that comes back empty.
(() => {
  if (!/^\/feed\/you\/?$/.test(location.pathname)) return;
  const redirect = () => { location.replace('/feed/library'); };
  const checkInitial = () => {
    const browseId = window.ytCommand && window.ytCommand.browseEndpoint && window.ytCommand.browseEndpoint.browseId;
    const data = window.ytInitialData;
    if (browseId === 'FEyou' || (data && typeof data === 'object' && !data.contents)) {
      redirect();
      return;
    }
    setTimeout(() => {
      if (!/^\/feed\/you\/?$/.test(location.pathname)) return;
      const browse = document.querySelector('ytm-browse');
      const spinner = [...document.querySelectorAll('ytm-spinner, .spinner, [role="progressbar"]')]
        .some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
      if (!spinner && (!browse || browse.innerText.trim().length === 0)) redirect();
    }, 3000);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', checkInitial, { once: true });
  else checkInitial();
})();

// Feeds never play: real playback happens in the native player, and inline feed previews in browse tabs not only
// waste battery/bandwidth, they also load a muted `blob:` `<video>` that keeps WebKit.GPU's CoreAudio
// `HALC_ProxyIOContext` audio render thread awake indefinitely across idle, playback, and Shorts.
// Deaden `<video>` / `<audio>` and MSE at document-start on YouTube `.browse` tabs (never `.player`, and never
// `/shorts`), while leaving static `<img>` thumbnails untouched.
(() => {
  const isShortsPath = () => location.pathname.startsWith('/shorts');
  if (!isShortsPath()) {
    for (const name of ['MediaSource', 'ManagedMediaSource', 'WebKitMediaSource']) {
      try {
        Object.defineProperty(window, name, {
          configurable: true,
          get: () => undefined,
        });
      } catch (_) {}
    }

    const deaden = (el) => {
      if (!el || el.__abtDead || isShortsPath()) return el;
      el.__abtDead = true;
      try {
        el.muted = true;
        el.autoplay = false;
        el.preload = 'none';
        el.setAttribute('muted', '');
        el.style.display = 'none';
      } catch (_) {}
      el.play = () => Promise.resolve();
      el.pause = () => {};
      el.load = () => {};
      for (const key of ['src', 'srcObject']) {
        try {
          Object.defineProperty(el, key, {
            configurable: true,
            get: () => (key === 'src' ? '' : null),
            set: () => {},
          });
        } catch (_) {}
      }
      try { Element.prototype.removeAttribute.call(el, 'src'); } catch (_) {}
      return el;
    };

    const origCreateElement = Document.prototype.createElement;
    Document.prototype.createElement = function (tag, options) {
      const el = origCreateElement.call(this, tag, options);
      if (typeof tag === 'string' && /^(video|audio)$/i.test(tag) && !isShortsPath()) deaden(el);
      return el;
    };

    const origSetAttribute = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      if (this.__abtDead && /^src$/i.test(name)) return undefined;
      return origSetAttribute.call(this, name, value);
    };

    const MEDIA = /^(VIDEO|AUDIO)$/;
    const SKIP_SUBTREE = /^(YTM-COMMENT-THREAD-RENDERER|YTM-COMMENT-RENDERER|YTM-CONTINUATION-ITEM-RENDERER)$/;
    const sweep = (node) => {
      if (!node || node.nodeType !== 1 || isShortsPath()) return;
      const tag = node.tagName;
      if (MEDIA.test(tag)) { deaden(node); return; }
      if (SKIP_SUBTREE.test(tag)) return;
      if (node.firstElementChild) node.querySelectorAll('video, audio').forEach(deaden);
    };
    const mediaObserver = new MutationObserver((records) => {
      if (isShortsPath()) return;
      for (const record of records) {
        const target = record.target;
        if (target && target.nodeType === 1 && SKIP_SUBTREE.test(target.tagName)) continue;
        record.addedNodes.forEach(sweep);
      }
    });
    mediaObserver.observe(document, { childList: true, subtree: true });
    document.querySelectorAll('video, audio').forEach(deaden);
  }

  // Backstop for any feed video that somehow existed before deadening (or on non-deaden paths).
  const post = (message) => {
    try { window.webkit.messageHandlers.abtNav.postMessage(message); } catch (_) {}
  };
  const silence = (event) => {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement) || video.__abtDead || isShortsPath()) return;
    const loud = !video.muted;
    if (loud) video.muted = true;
    if (video.paused || event.type === 'loadstart' || event.type === 'volumechange') return;
    if (event.type !== 'timeupdate' || loud) {
      post({ type: 'feedPlay', event: event.type, loud, time: Math.round(video.currentTime), url: location.pathname });
    }
    video.pause();
  };
  for (const type of ['loadstart', 'play', 'playing', 'volumechange']) {
    document.addEventListener(type, silence, true);
  }
  const muteAll = () => {
    if (isShortsPath()) return;
    for (const video of document.querySelectorAll('video')) {
      if (!video.__abtDead) silence({ target: video, type: 'loadstart' });
    }
  };
  document.addEventListener('DOMContentLoaded', muteAll, { once: true });
  window.addEventListener('load', muteAll, { once: true });
})();
