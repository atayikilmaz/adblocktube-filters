// Twitch ad blocking for m.twitch.tv (iPhone/iPad native HLS) and www.twitch.tv:
// 1. Rewrites PlaybackAccessToken GQL requests to `playerType: "popout"` / `platform: "web"` (same technique as
//    TwitchAdSolutions `vaft`) so usher serves ad-free streams instead of mobile_web/vertical SSAI pre-rolls.
// 2. Detects stitched ad breaks in real time via BOTH HLS ID3/DATERANGE metadata cues on `<video>.textTracks`
//    (`X-TV-TWITCH-AD-*`, `X-TV-TWITCH-STREAM-SOURCE !== "live"`, `twitch-stitched-ad`) AND mobile/desktop DOM
//    ad indicators.
// 3. Actively swaps `<video>` to a verified ad-free backup HLS stream (`embed`, `autoplay`, `picture-by-picture`,
//    `popout`) when a stitched ad break begins, and mutes/hides the stream (`html.abt-twitch-ad`) whenever an ad
//    cannot be swapped immediately.
(() => {
  if (window.__abtTwitchAds) return;
  window.__abtTwitchAds = true;

  const CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
  const PAT_HASH = 'ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9';
  const FORCE_PLAYER_TYPE = 'popout';
  const BACKUP_PLAYER_TYPES = ['embed', 'autoplay', 'picture-by-picture', 'popout'];
  const AD_SELECTORS = [
    '[data-a-target="video-ad-label"]',
    '[data-a-target="video-ad-countdown"]',
    '[data-a-target="video-ad-overlay"]',
    '[data-a-target="ad-countdown-text"]',
    '[data-a-target="ad-label"]',
    '[data-a-target="player-ad-notice"]',
    '[data-test-selector="ad-banner-default-text"]',
    '[class*="ad-countdown" i]',
  ].join(', ');
  const CHAT = '[data-a-target="chat-scroller"], .chat-list, .chat-scrollable-area__message-container, .chat-line__message, [data-test-selector="chat-room-component-layout"]';
  const AD_TEXT = /^(?:ad\s*\(\d+\s*(?:of|\/)\s*\d+\)|ad\s*[·•:\-]\s*\d+:\d+|commercial break(?:\s+in\s+progress)?|advertisement)$/i;

  const capturedHeaders = {
    clientId: CLIENT_ID,
    deviceId: null,
    authorization: null,
    integrity: null,
    clientVersion: null,
    clientSessionId: null,
  };
  let activeChannel = null;
  let activeUsherSearch = '';
  let lastSwapAt = 0;
  let swapInFlight = false;
  let swappingSrc = false;

  // MARK: 1. Intercept GQL PlaybackAccessToken requests

  const headerValue = (headers, name) => {
    if (!headers) return null;
    if (typeof headers.get === 'function') return headers.get(name);
    const lower = name.toLowerCase();
    if (Array.isArray(headers)) {
      const pair = headers.find((p) => Array.isArray(p) && String(p[0]).toLowerCase() === lower);
      return pair ? pair[1] : null;
    }
    for (const k of Object.keys(headers)) {
      if (k.toLowerCase() === lower) return headers[k];
    }
    return null;
  };

  const captureGqlHeaders = (headers) => {
    if (!headers) return;
    const cid = headerValue(headers, 'Client-ID') || headerValue(headers, 'Client-Id');
    if (cid) capturedHeaders.clientId = cid;
    const dev = headerValue(headers, 'X-Device-Id') || headerValue(headers, 'Device-ID');
    if (dev) capturedHeaders.deviceId = dev;
    const auth = headerValue(headers, 'Authorization');
    if (auth) capturedHeaders.authorization = auth;
    const integrity = headerValue(headers, 'Client-Integrity');
    if (integrity) capturedHeaders.integrity = integrity;
    const ver = headerValue(headers, 'Client-Version');
    if (ver) capturedHeaders.clientVersion = ver;
    const sess = headerValue(headers, 'Client-Session-Id');
    if (sess) capturedHeaders.clientSessionId = sess;
  };

  const rewritePlaybackAccessTokenBody = (rawBody) => {
    if (typeof rawBody !== 'string' || !rawBody.includes('PlaybackAccessToken')) return null;
    try {
      const parsed = JSON.parse(rawBody);
      let modified = false;
      const patchOp = (op) => {
        if (!op || typeof op !== 'object') return;
        const isPat = op.operationName === 'PlaybackAccessToken'
          || (op.extensions && op.extensions.persistedQuery && op.extensions.persistedQuery.sha256Hash === PAT_HASH);
        if (!isPat || !op.variables || !op.variables.isLive) return;
        if (op.variables.login) activeChannel = String(op.variables.login).toLowerCase();
        if (op.variables.playerType !== FORCE_PLAYER_TYPE) {
          op.variables.playerType = FORCE_PLAYER_TYPE;
          modified = true;
        }
        if (op.variables.platform !== 'web') {
          op.variables.platform = 'web';
          modified = true;
        }
      };
      if (Array.isArray(parsed)) parsed.forEach(patchOp);
      else patchOp(parsed);
      return modified ? JSON.stringify(parsed) : null;
    } catch (_) {
      return null;
    }
  };

  const realFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  if (realFetch) {
    window.fetch = function (input, init) {
      try {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        if (url.includes('gql.twitch.tv/gql')) {
          captureGqlHeaders((init && init.headers) || (input && input.headers));
          if (init && typeof init.body === 'string') {
            const rewritten = rewritePlaybackAccessTokenBody(init.body);
            if (rewritten) {
              return realFetch(input, { ...init, body: rewritten });
            }
          }
        }
      } catch (_) {}
      return realFetch(input, init);
    };
  }

  // MARK: 2. Track active Usher HLS channel URL

  const noteUsherURL = (raw) => {
    if (typeof raw !== 'string' || !raw.includes('usher.ttvnw.net')) return;
    try {
      const u = new URL(raw, location.href);
      const m = u.pathname.match(/\/channel\/hls\/([^/.]+)\.m3u8/i);
      if (m && m[1]) {
        activeChannel = m[1].toLowerCase();
        activeUsherSearch = u.search;
      }
    } catch (_) {}
  };

  const srcDesc = typeof HTMLMediaElement !== 'undefined'
    ? Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')
    : null;
  if (srcDesc && srcDesc.set) {
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      configurable: true,
      enumerable: srcDesc.enumerable,
      get() { return srcDesc.get.call(this); },
      set(value) {
        if (!swappingSrc) noteUsherURL(value);
        srcDesc.set.call(this, value);
      },
    });
  }
  const origSetAttr = typeof Element !== 'undefined' ? Element.prototype.setAttribute : null;
  if (origSetAttr) {
    Element.prototype.setAttribute = function (name, value) {
      if (!swappingSrc && this instanceof HTMLMediaElement && /^src$/i.test(name)) noteUsherURL(String(value));
      return origSetAttr.call(this, name, value);
    };
  }

  // MARK: 3. Backup HLS stream lookup & swap (VAFT-style for native HLS)

  const playlistHasStitchedAd = (text) => {
    if (!text) return false;
    return /twitch-stitched-ad|stitched-ad|amazon-adsystem|X-TV-TWITCH-AD-|#EXT-X-SCTE35-OUT/i.test(text);
  };

  const fetchAccessToken = async (channel, playerType) => {
    if (!realFetch) return null;
    const headers = {
      'Client-ID': capturedHeaders.clientId || CLIENT_ID,
      'Content-Type': 'text/plain;charset=UTF-8',
    };
    if (capturedHeaders.deviceId) headers['X-Device-Id'] = capturedHeaders.deviceId;
    if (capturedHeaders.authorization && playerType !== 'embed') headers.Authorization = capturedHeaders.authorization;
    if (capturedHeaders.integrity) headers['Client-Integrity'] = capturedHeaders.integrity;
    if (capturedHeaders.clientVersion) headers['Client-Version'] = capturedHeaders.clientVersion;
    if (capturedHeaders.clientSessionId) headers['Client-Session-Id'] = capturedHeaders.clientSessionId;
    const body = JSON.stringify({
      operationName: 'PlaybackAccessToken',
      variables: {
        isLive: true,
        login: channel,
        isVod: false,
        vodID: '',
        playerType,
        platform: playerType === 'autoplay' ? 'android' : 'web',
      },
      extensions: {
        persistedQuery: { version: 1, sha256Hash: PAT_HASH },
      },
    });
    const res = await realFetch('https://gql.twitch.tv/gql', { method: 'POST', headers, body });
    if (!res.ok) return null;
    const json = await res.json();
    const token = json && json.data && json.data.streamPlaybackAccessToken;
    return token && token.value && token.signature ? token : null;
  };

  const buildUsherURL = (channel, token) => {
    const params = new URLSearchParams(activeUsherSearch || '');
    params.set('allow_source', 'true');
    params.set('allow_audio_only', 'true');
    params.set('fast_bread', 'true');
    params.set('p', String(Math.floor(Math.random() * 9000000) + 1000000));
    params.set('sig', token.signature);
    params.set('token', token.value);
    params.delete('play_session_id');
    return `https://usher.ttvnw.net/api/v2/channel/hls/${encodeURIComponent(channel)}.m3u8?${params.toString()}`;
  };

  const verifyCleanUsher = async (usherURL) => {
    if (!realFetch) return false;
    try {
      const masterRes = await realFetch(usherURL);
      if (!masterRes.ok) return false;
      const master = await masterRes.text();
      if (playlistHasStitchedAd(master)) return false;
      const variant = master.split('\n').map((l) => l.trim()).find((l) => /^https?:\/\//.test(l));
      if (!variant) return false;
      const mediaRes = await realFetch(variant);
      if (!mediaRes.ok) return false;
      const media = await mediaRes.text();
      return !playlistHasStitchedAd(media);
    } catch (_) {
      return false;
    }
  };

  const trySwapToCleanStream = async (video) => {
    if (!video || !activeChannel || swapInFlight || Date.now() - lastSwapAt < 12000) return false;
    swapInFlight = true;
    lastSwapAt = Date.now();
    try {
      const channel = activeChannel;
      for (const playerType of BACKUP_PLAYER_TYPES) {
        const token = await fetchAccessToken(channel, playerType);
        if (!token) continue;
        const candidateURL = buildUsherURL(channel, token);
        if (await verifyCleanUsher(candidateURL)) {
          if (video.isConnected && activeChannel === channel) {
            swappingSrc = true;
            try {
              video.src = candidateURL;
              if (typeof video.play === 'function') video.play().catch(() => {});
            } finally {
              swappingSrc = false;
            }
            return true;
          }
          return false;
        }
      }
    } catch (_) {}
    finally {
      swapInFlight = false;
    }
    return false;
  };

  // MARK: 4. Real-time HLS metadata cue + DOM ad detection & mute/hide fallback

  const cueIndicatesAd = (cue) => {
    if (!cue) return false;
    const val = cue.value;
    if (val && typeof val === 'object') {
      const key = String(val.key || '');
      const data = String(val.data || '');
      if (/^X-TV-TWITCH-AD-/i.test(key)) return true;
      if (key === 'X-TV-TWITCH-STREAM-SOURCE' && data && data.toLowerCase() !== 'live') return true;
      if (/twitch-stitched-ad|amazon-adsystem/i.test(key + ' ' + data)) return true;
    }
    const text = String(cue.text || '');
    if (text && /twitch-stitched-ad|X-TV-TWITCH-AD-|amazon-adsystem/i.test(text)) return true;
    return false;
  };

  const metadataIndicatesAd = (video) => {
    if (!video || !video.textTracks) return false;
    for (const track of video.textTracks) {
      if (track.kind !== 'metadata') continue;
      if (track.mode === 'disabled') {
        try { track.mode = 'hidden'; } catch (_) {}
      }
      const cues = track.activeCues;
      if (!cues) continue;
      for (const cue of cues) {
        if (cueIndicatesAd(cue)) return true;
      }
    }
    return false;
  };

  const domIndicatesAd = (video) => {
    if (document.querySelector(AD_SELECTORS)) return true;
    const host = (video && video.closest && video.closest('[data-a-target="video-player"], .video-player, main, section')) || null;
    if (!host) return false;
    for (const el of host.querySelectorAll('p, span, div')) {
      if (el.closest && el.closest(CHAT)) continue;
      if (el.childNodes.length === 1 && el.childNodes[0].nodeType === 3) {
        const text = (el.textContent || '').trim();
        if (text && text.length <= 48 && AD_TEXT.test(text)) return true;
      }
    }
    return false;
  };

  const watchedVideos = new WeakSet();
  const bindVideoTracks = (video) => {
    if (!video || watchedVideos.has(video)) return;
    watchedVideos.add(video);
    noteUsherURL(video.currentSrc || video.src);
    const bindTrack = (track) => {
      if (!track || track.kind !== 'metadata') return;
      if (track.mode === 'disabled') {
        try { track.mode = 'hidden'; } catch (_) {}
      }
      track.addEventListener('cuechange', scheduleCheck);
    };
    if (video.textTracks) {
      for (const t of video.textTracks) bindTrack(t);
      if (typeof video.textTracks.addEventListener === 'function') {
        video.textTracks.addEventListener('addtrack', (e) => {
          if (e && e.track) bindTrack(e.track);
          scheduleCheck();
        });
      }
    }
  };

  let muted = null; // the video's own mute state before an ad break
  let checkTimer = null;

  const check = () => {
    checkTimer = null;
    const video = document.querySelector('video');
    if (video) bindVideoTracks(video);
    const inAd = metadataIndicatesAd(video) || domIndicatesAd(video);
    if (inAd && video) {
      if (muted === null) {
        muted = video.muted;
        video.muted = true;
        document.documentElement.classList.add('abt-twitch-ad');
      } else if (!video.muted) {
        video.muted = true; // the player unmuted itself mid-ad
      }
      trySwapToCleanStream(video);
    } else if (!inAd && muted !== null) {
      if (video) video.muted = muted;
      muted = null;
      document.documentElement.classList.remove('abt-twitch-ad');
    }
  };

  const scheduleCheck = () => {
    if (checkTimer) return;
    checkTimer = setTimeout(check, 150);
  };

  let observedBody = null;
  const observer = typeof MutationObserver !== 'undefined' ? new MutationObserver((records) => {
    for (const record of records) {
      if (!record.addedNodes.length && !record.removedNodes.length) continue;
      const target = record.target;
      if (target && target.nodeType === 1 && target.closest && target.closest(CHAT)) continue;
      scheduleCheck();
      return;
    }
  }) : null;

  const attach = () => {
    if (observer && document.body && document.body !== observedBody) {
      observedBody = document.body;
      observer.disconnect();
      observer.observe(document.body, { childList: true, subtree: true });
    }
    check();
  };

  for (const type of ['volumechange', 'play', 'playing', 'loadedmetadata', 'loadstart']) {
    document.addEventListener(type, (event) => {
      if (!(event.target instanceof HTMLVideoElement)) return;
      if (muted !== null && !event.target.muted) event.target.muted = true;
      scheduleCheck();
    }, true);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleCheck(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach, { once: true });
  else attach();

  window.__abtTwitchAdsDebug = {
    rewritePlaybackAccessTokenBody,
    playlistHasStitchedAd,
    cueIndicatesAd,
    check,
  };
})();
