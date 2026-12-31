// Hides "Open App" / "Get the app" buttons, banners and dialogs that class-name CSS misses.
// Matches on what the control does (links to an app or the App Store) or says, not on class names.
// Only newly added nodes are checked, so long pages with endless feeds stay fast.
(() => {
  const APP_LINK = /^(youtube|vnd\.youtube|youtubemusic|intent|itms-apps?|twitch|reddit|instagram|fb|twitter):/i;
  const STORE_LINK = /(apps\.apple\.com|itunes\.apple\.com|\.app\.link\/|onelink\.me\/)/i;
  const LABEL = /^(open( in)?( the)? app|get( the)? app|use( the)? app|switch to( the)? app|open youtube|open youtube music)$/i;
  const CONTROLS = 'a[href], button, [role="button"]';

  const label = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ');

  const check = (el) => {
    const href = el.getAttribute('href') || '';
    if (APP_LINK.test(href) || STORE_LINK.test(href) || (el.textContent.length < 40 && LABEL.test(label(el)))) {
      const target = el.closest('ytm-button-renderer, ytmusic-button-renderer, button, a') || el;
      target.style.setProperty('display', 'none', 'important');
    }
  };

  const isYouTube = /(^|\.)youtube\.com$/.test(location.hostname);
  // On YouTube, playback, comments and video cards never hold "Open App" nags (top-level promos/dialogs do, and
  // youtube.css already hides YouTube's upsell renderers). Skipping these subtrees avoids regex scans on scroll/play.
  const YT_SKIP = /^(YTM-COMMENT-THREAD-RENDERER|YTM-COMMENT-RENDERER|YTM-RICH-ITEM-RENDERER|YTM-VIDEO-WITH-CONTEXT-RENDERER|YTM-COMPACT-VIDEO-RENDERER|YT-LOCKUP-VIEW-MODEL|YTM-PLAYLIST-VIDEO-RENDERER|YTM-SHORTS-LOCKUP-VIEW-MODEL|YTM-SHORTS-LOCKUP-VIEW-MODEL-V2)$/;
  const skipOnYouTube = (node) => isYouTube && (node.id === 'movie_player' || YT_SKIP.test(node.tagName));

  const scan = (node) => {
    if (node.nodeType !== 1 || skipOnYouTube(node)) return;
    if (node.matches(CONTROLS)) check(node);
    if (node.firstElementChild) node.querySelectorAll(CONTROLS).forEach(check);
  };

  new MutationObserver((records) => {
    for (const record of records) {
      if (!record.addedNodes.length) continue;
      if (isYouTube && record.target && record.target.nodeType === 1) {
        const t = record.target;
        if (skipOnYouTube(t) || (t.closest && t.closest('#movie_player, ytm-comment-thread-renderer, ytm-rich-item-renderer, ytm-compact-video-renderer'))) continue;
      }
      record.addedNodes.forEach(scan);
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', () => scan(document.documentElement));
})();
