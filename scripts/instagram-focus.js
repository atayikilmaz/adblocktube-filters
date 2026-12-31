// Settings → Instagram's blocks: Block Feed, Block Stories, Block Posts in Search, Block Comments, DMs Only. The
// style sheet (`instagram-focus.css`) hides what's on a page (classes `abt-ig-…` on <html>, set by the app); this
// marks which page it is, stops the pages Instagram moves to by itself (the app stops whole page loads,
// `InstagramFocus`), and pauses videos the blocks have hidden. With DMs Only, a post, reel, story or profile sent in a
// chat opens on its own; nothing goes on from it but Back. A browse script, not an ad blocking one: it runs with
// Block Ads off too, as the app's tabs follow these settings either way.
(() => {
  if (window.__abtIgFocus) return;
  const html = document.documentElement;
  const config = () => window.__abtConfig || {};
  const anyBlock = () => { const c = config(); return !!(c.igBlockFeed || c.igBlockStories || c.igBlockSearchPosts || c.igBlockComments || c.igDMsOnly); };
  // Only instagram.com's own pages: Accounts Center and the help pages are left alone.
  const onSite = /^(www\.|m\.)?instagram\.com$/.test(location.hostname);
  const userID = () => (/(?:^|;\s*)ds_user_id=(\d+)/.exec(document.cookie) || [])[1] || '';
  const signedIn = () => !!userID();

  // First path words that are Instagram's own pages, never a user's name.
  const RESERVED = /^\/(explore|reels?|direct|stories|accounts|p|tv|u|challenge|two_factor|consent|checkpoint|auth_platform|oauth|legal|about|privacy|terms|web|api|emails|session|ads|developer|lite|notifications|create|your_activity|qr|nametag|topics|directory|graphql)(\/|$)/;
  // Signing in, its checks, and the user's own settings: always open.
  const ACCOUNT = /^\/(accounts|challenge|two_factor|consent|checkpoint|auth_platform|oauth|legal|privacy|terms|session|emails|your_activity|u\/profile)(\/|$)/;
  // A post or reel (`/p/…`, `/reel/…`, also as `/name/p/…`), and what hangs off it (`/comments/`, `/liked_by/`). Not
  // an audio's page of reels (`/reels/audio/…`): that is a feed.
  const POST = /^\/(?:[\w.]+\/)?(?:p|reels?|tv)\/(?!audio\/)([\w-]+)(?:\/|$)/;
  const STORY = /^\/stories\//;
  const COMMENTS = /^\/(?:[\w.]+\/)?(?:p|reels?|tv)\/[\w-]+\/comments(?:\/|$)/;
  const CHAT = /^\/direct(\/|$)/;
  const profileOf = (p) => { const m = /^\/[\w.]+\//.exec(p.endsWith('/') ? p : p + '/'); return m && !RESERVED.test(m[0]) ? m[0] : ''; };
  // `p` is `prefix` or a page under it (`/explorer/` is an account, not Explore).
  const under = (prefix, p) => p === prefix || p.startsWith(prefix + '/');
  // Explore and what search leads to (hashtags, places), not search itself.
  const exploreGrid = (p) => under('/explore', p) && !under('/explore/search', p);
  const homeHidden = (c) => !!(c.igDMsOnly || (c.igBlockFeed && c.igBlockStories));

  // The signed-in user's own profile (`/name/`): the last link of Instagram's own (hidden) bottom bar. Kept with the
  // account it belongs to, for pages without the bar: another account signed in later isn't given this one's.
  const me = () => {
    const id = userID();
    const inbox = document.querySelector('a[href="/direct/inbox/"]');
    const row = inbox && inbox.closest('div[data-visualcompletion="ignore-dynamic"]');
    const links = row ? [...row.querySelectorAll('a[href]')] : [];
    const href = links.length ? links[links.length - 1].getAttribute('href') : '';
    if (href && profileOf(href) === href) {
      try { localStorage.setItem('abtIgMe', id + ' ' + href); } catch (e) {}
      return href.toLowerCase();
    }
    let saved = '';
    try { saved = localStorage.getItem('abtIgMe') || ''; } catch (e) {}
    const [savedID, savedHref] = saved.split(' ');
    return id && savedID === id && savedHref ? savedHref.toLowerCase() : '';
  };
  // The item a page belongs to, for one opened from a chat: the post (whether as `/p/`, `/reel/` or its comments),
  // the story's account, or the profile.
  const itemOf = (p) => {
    const post = POST.exec(p);
    if (post) return 'post:' + post[1];
    const story = /^\/stories\/[\w.]+\//.exec(p);
    if (story) return story[0];
    return profileOf(p);
  };
  // Pages DMs Only always lets open: chats, the user's own profile, settings and signing in.
  const dmsHome = (p) => CHAT.test(p) || ACCOUNT.test(p) || (!!me() && profileOf(p) === me());
  const single = (p) => POST.test(p) || STORY.test(p) || !!profileOf(p);

  // Whether a page is left out, moving there from `from` (a path, or null for the document's first page).
  const blocks = (p, from) => {
    if (!onSite) return false;
    const c = config();
    if (c.igBlockStories && STORY.test(p)) return true;
    if (c.igBlockComments && COMMENTS.test(p)) return true;
    if ((c.igBlockSearchPosts || c.igDMsOnly) && exploreGrid(p)) return true;
    // Home, with nothing left on it (its tab is gone too).
    if (homeHidden(c) && p === '/' && signedIn()) return true;
    if (c.igDMsOnly && signedIn()) {
      if (dmsHome(p)) return false;
      // Opened from a chat or the user's own profile, or within the item that was (its comments, Back to it); or
      // loaded on its own, as a link from another app opens it.
      if (single(p) && (!from || dmsHome(from) || itemOf(from) === itemOf(p))) return false;
      return true;
    }
    return false;
  };

  // Block Posts in Search: Instagram's results page is only a grid of posts. Its own search box lists people instead,
  // so a search goes there and is typed in for the user (the box itself is hidden: the app's field is its twin).
  // Typed in again when Instagram draws the box afresh (Back from a profile found there) or empties it.
  let leaving = false;
  let filledInput = null;
  const searchPeople = (p) => {
    if (!onSite || !config().igBlockSearchPosts || leaving) {
      html.classList.remove('abt-ig-search-filled');
      return leaving;
    }
    const query = new URLSearchParams(location.search).get('q') || '';
    if (p.startsWith('/explore/search/keyword')) {
      leaving = true;
      location.replace('/explore/search/?q=' + encodeURIComponent(query));
      return true;
    }
    const onSearch = p === '/explore/search/' && !!query;
    if (onSearch) {
      const input = document.querySelector('input[type="search"]');
      if (input && (input !== filledInput || !input.value)) {
        filledInput = input;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, query);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    html.classList.toggle('abt-ig-search-filled', onSearch && !!filledInput && filledInput.isConnected);
    return false;
  };

  // Block Stories: the row's frames keep their room once the row is hidden, so the outermost of them is marked for
  // the style sheet (it stays marked; the rule only applies while the setting is on).
  const markStoriesRow = () => {
    const main = document.querySelector('main');
    for (const row of document.querySelectorAll('main div[style*="overflow-x"]')) {
      if (row.closest('article') || !row.querySelector('canvas')) continue;
      let box = row;
      while (box.parentElement && box.parentElement !== main && box.parentElement.tagName === 'DIV'
        && box.parentElement.childElementCount === 1) box = box.parentElement;
      if (!box.hasAttribute('data-abt-ig-stories')) box.setAttribute('data-abt-ig-stories', '');
    }
  };

  // Media out of sight: on a stopped page (hidden with `visibility`, which a plain `checkVisibility()` counts as
  // shown), or hidden by a block.
  const isHidden = (m) => html.classList.contains('abt-ig-stopped') || !m.checkVisibility({ visibilityProperty: true });
  const silence = (m) => { m.muted = true; m.pause(); };
  const pauseHidden = () => {
    for (const m of document.querySelectorAll('video, audio')) {
      if (!m.paused && isHidden(m)) silence(m);
    }
  };
  // Stopped as it starts, before a sound is heard, rather than at the next check.
  document.addEventListener('play', (event) => {
    const m = event.target;
    if (m instanceof HTMLMediaElement && anyBlock() && isHidden(m)) silence(m);
  }, true);

  // Marks the page for the style sheet: which page it is, and whether it is empty by design (the app then leaves it
  // be rather than reloading it, `recoverIfEmpty`).
  const mark = (p, stopped) => {
    const c = config();
    html.classList.toggle('abt-ig-home', p === '/');
    html.classList.toggle('abt-ig-search', p.startsWith('/explore/search'));
    html.classList.toggle('abt-ig-post', POST.test(p));
    html.classList.toggle('abt-ig-chat', CHAT.test(p));
    html.classList.toggle('abt-ig-inbox', p === '/direct/inbox/');
    html.classList.toggle('abt-ig-profile', !!profileOf(p) && !POST.test(p));
    html.classList.toggle('abt-ig-stopped', stopped);
    html.classList.toggle('abt-emptied', stopped || (p === '/' && !!c.igBlockFeed && !!c.igBlockStories));
  };

  // The pages let through in this document, last one last; how many Backs in a row stopped pages have asked for.
  const trail = [];
  let shown = null;
  let backs = 0;
  // `again`: settings changed, and the page on screen is judged once more, as if moved to from the one before it.
  const check = (again = false) => {
    const p = location.pathname.toLowerCase();
    if (searchPeople(p)) return;
    if (p === shown && !again) return;
    shown = p;
    // Judged again, or reached by stepping Back off a stopped page: this page is the trail's last, and is judged as
    // moved to from the one before it. (Judged from itself, every page Back reached let itself through, 7 Dec.)
    if ((again || backs > 0) && trail[trail.length - 1] === p) trail.pop();
    const from = trail.length ? trail[trail.length - 1] : null;
    if (!blocks(p, from)) {
      if (trail[trail.length - 1] !== p) trail.push(p);
      if (trail.length > 20) trail.shift();
      backs = 0;
      mark(p, false);
      return;
    }
    mark(p, true);
    pauseHidden();
    // Signing in moves on to Home by itself: the whole page loads instead, which the app sends to the tab's own
    // page. Back would only go to the sign-in page again.
    if (from !== null && ACCOUNT.test(from)) {
      location.replace(location.href);
      return;
    }
    // Moved here from a page of its own: back there, as if the tap never happened. Otherwise (the first page, or
    // Back keeps landing on stopped pages) the page stays empty.
    if (from !== null && backs < 3) {
      backs += 1;
      shown = null;
      history.back();
    }
  };

  // Taps on links to stopped pages do nothing, so the page never moves there at all.
  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element && event.target.closest('a[href]');
    if (!link) return;
    let url;
    try { url = new URL(link.getAttribute('href'), location.href); } catch (e) { return; }
    if (url.origin !== location.origin) return;
    if (blocks(url.pathname.toLowerCase(), location.pathname.toLowerCase())) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  // Instagram moves between its pages without loading: each move is checked as it happens, before the new page
  // draws. Not by wrapping `history.pushState`: with that, Home's loading splash never went away (7 Dec).
  // Event-driven triggers (Navigation API, popstate, DOM observer when focus blocks are active, visibilitychange,
  // and bounded post-navigation checks) replace the old 500 ms and 250 ms polling intervals.
  let domTimer = null;
  let domObserver = null;
  let domHost = null;
  let searchTries = 0;
  let searchTimer = null;

  const syncDomEffects = () => {
    domTimer = null;
    if (document.hidden) return;
    check();
    const c = config();
    if (anyBlock()) pauseHidden();
    if (c.igBlockStories && html.classList.contains('abt-ig-home')) markStoriesRow();
    if (c.igBlockSearchPosts && location.pathname.toLowerCase() === '/explore/search/') {
      searchPeople('/explore/search/');
      if ((!filledInput || !filledInput.isConnected) && searchTries < 20) {
        searchTries += 1;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(syncDomEffects, 200);
      } else {
        searchTries = 0;
      }
    }
  };
  const scheduleDomSync = (delay = 120) => {
    if (domTimer) return;
    domTimer = setTimeout(syncDomEffects, delay);
  };
  const syncObserver = () => {
    const needsObserver = anyBlock() || typeof window.navigation === 'undefined';
    if (!needsObserver) {
      if (domObserver) { domObserver.disconnect(); domObserver = null; domHost = null; }
      return;
    }
    const desired = document.querySelector('main') || document.body;
    if (!desired) return;
    if (!domObserver || domHost !== desired) {
      if (!domObserver) {
        domObserver = new MutationObserver((records) => {
          for (const record of records) {
            if (record.addedNodes.length) { scheduleDomSync(120); return; }
          }
        });
      } else {
        domObserver.disconnect();
      }
      domHost = desired;
      domObserver.observe(desired, { childList: true, subtree: true });
    }
  };

  const onRouteChange = () => {
    searchTries = 0;
    check();
    syncObserver();
    if (anyBlock()) {
      pauseHidden();
      scheduleDomSync(150);
    }
  };

  if (window.navigation) navigation.addEventListener('currententrychange', onRouteChange);
  window.addEventListener('popstate', onRouteChange);
  window.addEventListener('hashchange', onRouteChange);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) onRouteChange();
  });
  document.addEventListener('playing', (event) => {
    const m = event.target;
    if (m instanceof HTMLMediaElement && anyBlock() && isHidden(m)) silence(m);
  }, true);
  document.addEventListener('click', () => {
    if (anyBlock() || typeof window.navigation === 'undefined') scheduleDomSync(180);
  }, { capture: true, passive: true });

  window.__abtIgFocus = {
    // Settings changed: the page is judged again as if just opened.
    refresh: () => {
      searchTries = 0;
      check(true);
      syncObserver();
      if (anyBlock()) {
        pauseHidden();
        scheduleDomSync(80);
      }
    },
  };
  check();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { onRouteChange(); }, { once: true });
  } else {
    onRouteChange();
  }
})();
