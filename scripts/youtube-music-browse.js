// YouTube Music's pages for the app's native Home, Explore, Library and album / artist / playlist screens.
// The request goes out from YouTube Music's own page, the way the page itself asks for the same page: its own client
// context (`ytcfg`), its own cookies and sign-in. The app never talks to YouTube Music's API itself.
// The answer is boiled down here to plain shelves and items, so a change at YouTube Music is fixed in this file
// (it updates over the air) rather than in the app.
(() => {
  if (window.__abtMusicBrowse) return;

  const cookie = (name) => {
    const found = document.cookie.split('; ').find((c) => c.startsWith(name + '='));
    return found ? found.slice(name.length + 1) : '';
  };
  // YouTube's signed-in header, as the page sends it: a hash of the time, the SAPISID cookie and the origin.
  const authorization = async () => {
    const sapisid = cookie('__Secure-3PAPISID') || cookie('SAPISID');
    if (!sapisid) return null;
    const time = Math.floor(Date.now() / 1000);
    const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${time} ${sapisid} ${location.origin}`));
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `SAPISIDHASH ${time}_${hex}`;
  };
  const musicHost = 'music.youtube.com';
  const ready = async () => {
    // Another site (Google's sign-in) never gets YouTube Music's client: say so at once rather than wait it out.
    if (location.hostname !== musicHost) throw new Error(`wrong host: ${location.hostname}`);
    for (let i = 0; i < 100; i += 1) {
      if (window.ytcfg && ytcfg.get && ytcfg.get('INNERTUBE_CONTEXT')) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('not ready');
  };
  // The page's client context, naming the channel in use as the page's own requests do.
  const context = () => {
    const base = ytcfg.get('INNERTUBE_CONTEXT');
    const channel = ytcfg.get('DELEGATED_SESSION_ID');
    const delegation = ytcfg.get('INNERTUBE_CONTEXT_SERIALIZED_DELEGATION_CONTEXT');
    if (!channel && !delegation) return base;
    const user = { ...base.user };
    if (channel) user.onBehalfOfUser = channel;
    if (delegation) user.serializedDelegationContext = delegation;
    return { ...base, user };
  };
  const request = async (endpoint, body) => {
    await ready();
    const headers = {
      'Content-Type': 'application/json',
      'X-Youtube-Client-Name': String(ytcfg.get('INNERTUBE_CONTEXT_CLIENT_NAME') || 67),
      'X-Youtube-Client-Version': ytcfg.get('INNERTUBE_CLIENT_VERSION'),
      'X-Origin': location.origin,
    };
    const auth = await authorization();
    if (auth) {
      headers.Authorization = auth;
      headers['X-Goog-AuthUser'] = String(ytcfg.get('SESSION_INDEX') || 0);
      // A channel other than the Google account's own: without it YouTube answers for the account's own channel,
      // whichever one was switched to (user mail, 29 Nov).
      if (ytcfg.get('DELEGATED_SESSION_ID')) headers['X-Goog-PageId'] = ytcfg.get('DELEGATED_SESSION_ID');
    }
    const visitor = ytcfg.get('VISITOR_DATA');
    if (visitor) headers['X-Goog-Visitor-Id'] = visitor;
    const response = await fetch(`/youtubei/v1/${endpoint}?prettyPrint=false`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ context: context(), ...body }),
    });
    if (!response.ok) {
      // Why, for the app's report (`MusicBrowseReport`): YouTube's own word for it (UNAUTHENTICATED,
      // PERMISSION_DENIED…) and which sign-in the request carried; never what the page holds.
      let word = '';
      try { word = ((await response.json()).error || {}).status || ''; } catch (_) { /* not JSON */ }
      const sent = [ytcfg.get('LOGGED_IN') ? 'signed-in' : 'signed-out', auth ? 'auth' : 'no-auth',
        ytcfg.get('DELEGATED_SESSION_ID') ? 'channel' : null,
        ytcfg.get('INNERTUBE_CONTEXT_SERIALIZED_DELEGATION_CONTEXT') ? 'delegation' : null].filter(Boolean).join('+');
      throw new Error(`status ${response.status} ${word} ${endpoint} (${sent})`.replace(/\s+/g, ' '));
    }
    return response.json();
  };
  // A page YouTube answered but this file couldn't read: said apart from a refused request.
  const reading = (read, json) => {
    try {
      return JSON.stringify(read(json));
    } catch (error) {
      throw new Error(`read: ${error && error.message}`);
    }
  };

  // MARK: Reading the answer

  const text = (t) => (t ? t.simpleText || (t.runs || []).map((r) => r.text).join('') : '');
  // The largest picture, asked for at a size that's sharp on the phone (Google's image URLs take a size).
  const image = (renderer) => {
    const thumbs = renderer && (renderer.musicThumbnailRenderer || renderer.croppedSquareThumbnailRenderer || renderer);
    const list = (thumbs && thumbs.thumbnail && thumbs.thumbnail.thumbnails) || (thumbs && thumbs.thumbnails) || [];
    const last = list[list.length - 1];
    if (!last || !last.url) return null;
    const url = last.url.startsWith('//') ? 'https:' + last.url : last.url;
    return url.replace(/=w\d+-h\d+/, '=w544-h544').replace(/=s\d+/, '=s544');
  };
  const crop = (renderer) => renderer && renderer.musicThumbnailRenderer && renderer.musicThumbnailRenderer.thumbnailCrop;
  const pageType = (e) => {
    const config = e && e.browseEndpointContextSupportedConfigs;
    return (config && config.browseEndpointContextMusicConfig && config.browseEndpointContextMusicConfig.pageType) || null;
  };
  const browseTarget = (e, title) => (e && e.browseEndpoint && e.browseEndpoint.browseId
    ? { id: e.browseEndpoint.browseId, params: e.browseEndpoint.params || null,
        pageType: pageType(e.browseEndpoint), title: title || null }
    : null);
  // A search (the Search tab, a filter of its results, a shelf's "Show all"): `query` marks it as one.
  const searchTarget = (e, title) => (e && e.searchEndpoint && e.searchEndpoint.query
    ? { id: 'search', params: e.searchEndpoint.params || null, pageType: 'SEARCH', title: title || null,
        query: e.searchEndpoint.query }
    : null);
  const playTarget = (e) => {
    if (!e) return null;
    const watch = e.watchEndpoint;
    if (watch && (watch.videoId || watch.playlistId)) {
      return { videoID: watch.videoId || null, playlistID: watch.playlistId || null, params: watch.params || null,
        index: typeof watch.index === 'number' ? watch.index : null };
    }
    const list = e.watchPlaylistEndpoint;
    if (list && list.playlistId) return { videoID: null, playlistID: list.playlistId, params: list.params || null, index: null };
    return null;
  };
  // The play button over an item's artwork (albums and playlists play from it; tapping the item opens its page).
  const overlayPlay = (overlay) => {
    const content = overlay && overlay.musicItemThumbnailOverlayRenderer && overlay.musicItemThumbnailOverlayRenderer.content;
    return playTarget(content && content.musicPlayButtonRenderer && content.musicPlayButtonRenderer.playNavigationEndpoint);
  };
  const shapeOf = (renderer, aspect) => {
    if (crop(renderer) === 'MUSIC_THUMBNAIL_CROP_CIRCLE') return 'circle';
    if (aspect && /16_9/.test(aspect)) return 'wide';
    return 'square';
  };
  // Ids differ from one load of the page to the next: the app's screens keep items read before the page was loaded
  // again (WebKit dropped it in the background, a recovery), and a counter starting over gave their menus to other
  // items, so Go to album on a playlist's song found nothing or ran another song's entry (user mail, 3 Dec).
  const load = Math.random().toString(36).slice(2, 8);
  let counter = 0;
  const uid = (prefix) => `${prefix}-${load}-${(counter += 1)}`;

  // An item's ⋮ menu (Play next, Add to queue, Start mix, Go to artist…). The app gets the titles; the endpoints
  // stay here, and `choose` runs the one picked the way the page's own menu would.
  const menus = new Map();
  const cleanPlaylistID = (raw) => (typeof raw === 'string' && raw ? raw.replace(/^VL/, '') : null);
  const normalizePrivacy = (raw) => {
    const s = String(raw || '').trim().toUpperCase();
    if (s === 'PUBLIC' || s === 'UNLISTED' || s === 'PRIVATE') return s;
    if (s.includes('PUBLIC')) return 'PUBLIC';
    if (s.includes('UNLISTED')) return 'UNLISTED';
    return 'PRIVATE';
  };
  const itemPlaylistID = (item) => {
    if (!item) return null;
    if (item.playlistID) return cleanPlaylistID(item.playlistID);
    if (item.browse && typeof item.browse.id === 'string' && item.browse.id.startsWith('VL')) {
      return cleanPlaylistID(item.browse.id);
    }
    if (item.artworkPlay && item.artworkPlay.playlistID) return cleanPlaylistID(item.artworkPlay.playlistID);
    if (item.play && !item.play.videoID && item.play.playlistID) return cleanPlaylistID(item.play.playlistID);
    return null;
  };
  const editPlaylistInfo = (endpoint, item, iconType) => {
    if (!endpoint || typeof endpoint !== 'object') return null;
    const editor = findEndpoint(endpoint, 'playlistEditorEndpoint')
      || findEndpoint(endpoint, 'playlistEditHeaderRenderer')
      || findEndpoint(endpoint, 'musicPlaylistEditHeaderRenderer')
      || findEndpoint(endpoint, 'playlistEditorDialogRenderer')
      || findEndpoint(endpoint, 'musicPlaylistEditorDialogRenderer');
    if (editor) {
      const id = cleanPlaylistID(editor.playlistId || itemPlaylistID(item));
      if (id) {
        return {
          id,
          title: text(editor.editTitle || editor.title) || (item && item.title) || '',
          description: text(editor.editDescription || editor.description) || '',
          privacy: normalizePrivacy(editor.privacy || editor.privacyStatus),
          hasFullDetails: !!(editor.editTitle || editor.privacy || editor.privacyStatus),
        };
      }
    }
    const isEditIcon = iconType === 'EDIT' || iconType === 'PENCIL' || iconType === 'CREATE';
    const isEditBrowse = endpoint.browseEndpoint && endpoint.browseEndpoint.browseId
      && /playlist_editor/i.test(endpoint.browseEndpoint.browseId);
    if (isEditIcon || isEditBrowse) {
      const id = cleanPlaylistID(itemPlaylistID(item));
      if (id) {
        return {
          id,
          title: (item && item.title) || '',
          description: '',
          privacy: 'PRIVATE',
          hasFullDetails: false,
        };
      }
    }
    return null;
  };
  const deletePlaylistInfo = (endpoint, item, iconType) => {
    if (!endpoint || typeof endpoint !== 'object') return null;
    const del = findEndpoint(endpoint, 'deletePlaylistEndpoint');
    const id = cleanPlaylistID((del && del.playlistId) || (iconType === 'DELETE' ? itemPlaylistID(item) : null));
    if (!id) return null;
    return {
      id,
      title: (item && item.title) || '',
      description: '',
      privacy: 'PRIVATE',
    };
  };
  const removeVideoEndpoint = (endpoint) => {
    const edit = findEndpoint(endpoint, 'playlistEditEndpoint');
    if (!edit || !Array.isArray(edit.actions)) return null;
    const removes = edit.actions.filter((a) => a && a.action === 'ACTION_REMOVE_VIDEO');
    return removes.length && edit.playlistId ? { playlistId: cleanPlaylistID(edit.playlistId), actions: removes } : null;
  };
  const menuEntries = (menu) => {
    const items = (menu && menu.menuRenderer && menu.menuRenderer.items) || [];
    return items.map((wrapper) => {
      const nav = wrapper.menuNavigationItemRenderer;
      const service = wrapper.menuServiceItemRenderer;
      const toggle = wrapper.toggleMenuServiceItemRenderer;
      const r = nav || service || toggle;
      if (!r) return null;
      const title = text(nav || service ? r.text : r.defaultText);
      const endpoint = nav ? r.navigationEndpoint : service ? r.serviceEndpoint : r.defaultServiceEndpoint;
      if (!title || !endpoint) return null;
      // Share is the app's own. Saving to a playlist opens a dialog in the page, which the app doesn't show: it
      // shows its own list of the user's playlists instead (`playlists`, `addToPlaylist`). Apps from before that
      // list (no `musicPlaylists` in their config) never get the entry: they couldn't open it.
      if (endpoint.shareEntityEndpoint) return null;
      if (endpoint.addToPlaylistEndpoint && !(window.__abtConfig || {}).musicPlaylists) return null;
      const iconType = (r.icon && r.icon.iconType) || null;
      return { title, endpoint, iconType };
    }).filter(Boolean);
  };
  const shareURL = (play, browse) => {
    if (play && play.videoID) return `https://music.youtube.com/watch?v=${play.videoID}`;
    if (play && play.playlistID) return `https://music.youtube.com/playlist?list=${play.playlistID}`;
    if (browse) {
      if (browse.id.startsWith('VL')) return `https://music.youtube.com/playlist?list=${browse.id.slice(2)}`;
      if (browse.id.startsWith('UC')) return `https://music.youtube.com/channel/${browse.id}`;
      if (browse.id.startsWith('MPRE')) return `https://music.youtube.com/browse/${browse.id}`;
    }
    return null;
  };
  // Adds what every item carries for its long-press menu.
  const withMenu = (item, menu) => {
    const entries = menuEntries(menu);
    // Pages read long ago are gone from the app's screens too.
    if (menus.size > 5000) menus.delete(menus.keys().next().value);
    menus.set(item.id, entries.map((e) => ({ ...e, item })));
    item.menu = entries.map((e) => e.title);
    // Which entries queue the item ('next', 'last'): the app can still queue it should this page have been
    // loaded again since (the menus kept here are gone then).
    // 'playlist' is Save to playlist; 'editPlaylist' Edit playlist; 'deletePlaylist' Delete playlist;
    // 'removeFromPlaylist' Remove song from playlist; 'artist' Go to artist; 'unqueue' Remove from queue.
    item.actions = entries.map((e) => {
      const ep = e.endpoint;
      if (editPlaylistInfo(ep, item, e.iconType)) return 'editPlaylist';
      if (deletePlaylistInfo(ep, item, e.iconType)) return 'deletePlaylist';
      if (removeVideoEndpoint(ep)) return 'removeFromPlaylist';
      if (ep.queueAddEndpoint) return ep.queueAddEndpoint.queueInsertPosition === 'INSERT_AT_END' ? 'last' : 'next';
      if (ep.addToPlaylistEndpoint) return 'playlist';
      if (ep.removeFromQueueEndpoint) return 'unqueue';
      const target = browseTarget(ep);
      if (target && /ARTIST|USER_CHANNEL/.test(target.pageType || '')) return 'artist';
      return null;
    });
    // The page each entry opens (Go to album, Go to artist, View song credits): the app opens it itself, with no
    // need of the menus kept here. Edit/delete playlist entries stay null so they open the native editor/alert.
    item.menuPages = entries.map((e, idx) => (
      item.actions[idx] === 'editPlaylist' || item.actions[idx] === 'deletePlaylist'
        ? null : (browseTarget(e.endpoint) || null)
    ));
    item.share = shareURL(item.play, item.browse);
    return item;
  };
  // Every artist the item names (a song with several), each with its page, from the runs of its byline.
  const artistsIn = (...texts) => {
    const found = [];
    for (const t of texts) {
      for (const run of (t && t.runs) || []) {
        const target = browseTarget(run.navigationEndpoint, run.text);
        if (target && /ARTIST|USER_CHANNEL/.test(target.pageType || '') && !found.some((a) => a.id === target.id)) {
          found.push(target);
        }
      }
    }
    return found.length ? found : null;
  };
  // The album a song's byline names.
  const albumIn = (...texts) => {
    for (const t of texts) {
      for (const run of (t && t.runs) || []) {
        const target = browseTarget(run.navigationEndpoint, run.text);
        if (target && /ALBUM/.test(target.pageType || '')) return target;
      }
    }
    return null;
  };

  const twoRow = (r) => {
    const title = text(r.title);
    const play = playTarget(r.navigationEndpoint);
    return withMenu({
      id: uid('i'),
      title,
      subtitle: text(r.subtitle).replace(/\s•\s*$/, ''),
      image: image(r.thumbnailRenderer),
      shape: shapeOf(r.thumbnailRenderer, r.aspectRatio),
      play,
      browse: browseTarget(r.navigationEndpoint, title),
      // Only for what opens a page when tapped (an album, a playlist); a song plays from anywhere on it.
      artworkPlay: play ? null : overlayPlay(r.thumbnailOverlay),
      index: null,
      color: null,
      artists: play ? artistsIn(r.subtitle) : null,
    }, r.menu);
  };
  const listItem = (r, shelfPlaylistID = null) => {
    const columns = (r.flexColumns || []).map((c) => c.musicResponsiveListItemFlexColumnRenderer && c.musicResponsiveListItemFlexColumnRenderer.text);
    const fixed = (r.fixedColumns || []).map((c) => c.musicResponsiveListItemFixedColumnRenderer && c.musicResponsiveListItemFixedColumnRenderer.text);
    const first = columns[0];
    const title = text(first);
    const firstRun = first && first.runs && first.runs[0];
    const videoID = r.playlistItemData && r.playlistItemData.videoId;
    const setVideoID = (r.playlistItemData && r.playlistItemData.playlistSetVideoId) || null;
    let play = playTarget(r.navigationEndpoint) || playTarget(firstRun && firstRun.navigationEndpoint) ||
      overlayPlay(r.overlay);
    if (!play && videoID) play = { videoID, playlistID: null, params: null, index: null };
    const browse = play ? null : browseTarget(r.navigationEndpoint, title);
    const subtitle = columns.slice(1).map(text).filter(Boolean).join(' • ').replace(/\s•\s*$/, '');
    return withMenu({
      id: uid('i'),
      title,
      subtitle: [subtitle, ...fixed.map(text)].filter(Boolean).join(' • '),
      image: image(r.thumbnail),
      shape: shapeOf(r.thumbnail),
      play,
      browse,
      artworkPlay: null,
      index: r.index ? text(r.index) : null,
      color: null,
      artists: play ? artistsIn(...columns.slice(1)) : null,
      album: play ? albumIn(...columns.slice(1)) : null,
      setVideoID,
      playlistID: cleanPlaylistID(shelfPlaylistID),
    }, r.menu);
  };
  // Moods & genres and the Explore buttons: a coloured tile that opens a page.
  const navigationButton = (r) => {
    const title = text(r.buttonText);
    const color = r.solid && typeof r.solid.leftStripeColor === 'number'
      ? '#' + (r.solid.leftStripeColor & 0xffffff).toString(16).padStart(6, '0') : null;
    return {
      id: uid('i'), title, subtitle: '', image: null, shape: 'tile', play: null,
      browse: browseTarget(r.clickCommand, title), artworkPlay: null, index: null, color,
    };
  };
  // A podcast episode (Podcasts, a show's page): its title, date and length, and the show it belongs to. Unread,
  // every shelf of episodes came back empty and the Podcasts filter spun at its foot for good (16 Nov).
  const multiRow = (r) => {
    const title = text(r.title);
    const play = playTarget(r.onTap) || overlayPlay(r.overlay);
    return withMenu({
      id: uid('i'),
      title,
      subtitle: [text(r.secondTitle), text(r.subtitle)].filter(Boolean).join(' • '),
      image: image(r.thumbnail),
      shape: shapeOf(r.thumbnail),
      play,
      browse: play ? null : browseTarget(r.onTap, title),
      artworkPlay: null,
      index: null,
      color: null,
    }, r.menu);
  };
  const item = (wrapper, shelfPlaylistID = null) => {
    if (wrapper.musicTwoRowItemRenderer) return twoRow(wrapper.musicTwoRowItemRenderer);
    if (wrapper.musicMultiRowListItemRenderer) return multiRow(wrapper.musicMultiRowListItemRenderer);
    if (wrapper.musicResponsiveListItemRenderer) return listItem(wrapper.musicResponsiveListItemRenderer, shelfPlaylistID);
    if (wrapper.musicNavigationButtonRenderer) return navigationButton(wrapper.musicNavigationButtonRenderer);
    return null;
  };
  const itemsAndContinuation = (list, shelfPlaylistID = null) => {
    const items = [];
    let continuation = null;
    for (const wrapper of list || []) {
      const cont = wrapper.continuationItemRenderer;
      if (cont) {
        const command = cont.continuationEndpoint && cont.continuationEndpoint.continuationCommand;
        continuation = (command && command.token) || null;
        continue;
      }
      const parsed = item(wrapper, shelfPlaylistID);
      if (parsed && parsed.title) items.push(parsed);
    }
    return { items, continuation };
  };
  const nextContinuation = (renderer) => {
    const first = renderer && renderer.continuations && renderer.continuations[0];
    return (first && first.nextContinuationData && first.nextContinuationData.continuation) || null;
  };

  const section = (wrapper) => {
    const carousel = wrapper.musicCarouselShelfRenderer;
    if (carousel) {
      const header = carousel.header && (carousel.header.musicCarouselShelfBasicHeaderRenderer || {});
      const title = text(header.title);
      const more = header.moreContentButton && header.moreContentButton.buttonRenderer;
      const { items } = itemsAndContinuation(carousel.contents);
      const rows = (carousel.contents || []).some((c) => c.musicResponsiveListItemRenderer || c.musicMultiRowListItemRenderer);
      const tiles = items.length && items.every((i) => i.shape === 'tile');
      return {
        id: uid('s'), kind: tiles ? 'tiles' : rows ? 'rows' : 'carousel', title, strapline: text(header.strapline) || null,
        more: browseTarget(more && more.navigationEndpoint, title) ||
          browseTarget(header.title && header.title.runs && header.title.runs[0].navigationEndpoint, title),
        items, text: null, continuation: null,
      };
    }
    const shelf = wrapper.musicShelfRenderer || wrapper.musicPlaylistShelfRenderer;
    if (shelf) {
      const title = text(shelf.title) || text(shelf.header && shelf.header.musicShelfHeaderRenderer && shelf.header.musicShelfHeaderRenderer.title);
      const bottom = shelf.bottomEndpoint || (shelf.bottomButton && shelf.bottomButton.buttonRenderer && shelf.bottomButton.buttonRenderer.navigationEndpoint);
      const shelfPlaylistID = shelf.playlistId || null;
      const { items, continuation } = itemsAndContinuation(shelf.contents, shelfPlaylistID);
      return { id: uid('s'), kind: 'list', title: title || null, strapline: null,
        more: browseTarget(bottom, title) || searchTarget(bottom, title),
        items, text: null, continuation: continuation || nextContinuation(shelf) };
    }
    const grid = wrapper.gridRenderer;
    if (grid) {
      const header = grid.header && grid.header.gridHeaderRenderer;
      const { items, continuation } = itemsAndContinuation(grid.items);
      const tiles = items.length && items.every((i) => i.shape === 'tile');
      return { id: uid('s'), kind: tiles ? 'tiles' : 'grid', title: text(header && header.title) || null, strapline: null,
        more: null, items, text: null, continuation: continuation || nextContinuation(grid) };
    }
    const description = wrapper.musicDescriptionShelfRenderer;
    if (description) {
      return { id: uid('s'), kind: 'text', title: text(description.header) || null, strapline: null, more: null,
        items: [], text: text(description.description), continuation: null };
    }
    return null;
  };
  const sections = (list) => (list || []).map(section).filter((s) => s && (s.items.length || s.text));

  const buttonsPlay = (buttons) => {
    for (const b of buttons || []) {
      const play = b.musicPlayButtonRenderer && playTarget(b.musicPlayButtonRenderer.playNavigationEndpoint);
      if (play) return play;
    }
    return null;
  };
  const findEndpoint = (node, key) => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = findEndpoint(item, key);
        if (found) return found;
      }
      return null;
    }
    if (node[key] && typeof node[key] === 'object') return node[key];
    for (const value of Object.values(node)) {
      const found = findEndpoint(value, key);
      if (found) return found;
    }
    return null;
  };
  const subscriptionOf = (renderer) => {
    if (!renderer || renderer.enabled === false) return null;
    const subscribeEndpoint = findEndpoint(renderer.serviceEndpoints || renderer.onSubscribeEndpoints, 'subscribeEndpoint')
      || findEndpoint(renderer, 'subscribeEndpoint');
    const unsubscribeEndpoint = findEndpoint(renderer.serviceEndpoints || renderer.onUnsubscribeEndpoints, 'unsubscribeEndpoint')
      || findEndpoint(renderer, 'unsubscribeEndpoint');
    const channelID = renderer.channelId
      || (subscribeEndpoint && Array.isArray(subscribeEndpoint.channelIds) && subscribeEndpoint.channelIds[0])
      || (unsubscribeEndpoint && Array.isArray(unsubscribeEndpoint.channelIds) && unsubscribeEndpoint.channelIds[0])
      || null;
    if (!channelID) return null;
    return {
      channelID,
      isSubscribed: !!renderer.subscribed,
      subscribeParams: (subscribeEndpoint && subscribeEndpoint.params) || null,
      unsubscribeParams: (unsubscribeEndpoint && unsubscribeEndpoint.params) || null,
    };
  };
  const header = (h) => {
    if (!h) return null;
    if (h.musicEditablePlaylistDetailHeaderRenderer) {
      const wrapper = h.musicEditablePlaylistDetailHeaderRenderer;
      const base = header(wrapper.header);
      const edit = wrapper.editHeader && wrapper.editHeader.musicPlaylistEditHeaderRenderer;
      const id = cleanPlaylistID(wrapper.playlistId || (edit && edit.playlistId) || (base && base.play && base.play.playlistID));
      if (base && id) {
        base.editablePlaylist = {
          id,
          title: text(edit && (edit.editTitle || edit.title)) || base.title || '',
          description: text(edit && (edit.editDescription || edit.description)) || base.description || '',
          privacy: normalizePrivacy((edit && edit.privacy) || wrapper.privacy),
        };
      }
      return base;
    }
    const responsive = h.musicResponsiveHeaderRenderer || h.musicDetailHeaderRenderer;
    if (responsive) {
      const strapline = responsive.straplineTextOne;
      const artistRun = strapline && strapline.runs && strapline.runs.find((r) => r.navigationEndpoint);
      const play = buttonsPlay(responsive.buttons);
      const desc = responsive.description && responsive.description.musicDescriptionShelfRenderer
        ? text(responsive.description.musicDescriptionShelfRenderer.description)
        : (text(responsive.description) || null);
      const editorEp = findEndpoint(responsive.buttons, 'playlistEditorEndpoint')
        || findEndpoint(responsive.menu, 'playlistEditorEndpoint')
        || findEndpoint(responsive.buttons, 'musicPlaylistEditHeaderRenderer');
      const hasEditButton = (responsive.buttons || []).some((b) => {
        const br = b.buttonRenderer || b.musicPlayButtonRenderer;
        const icon = br && br.icon && br.icon.iconType;
        return icon === 'EDIT' || icon === 'PENCIL' || icon === 'CREATE';
      });
      const editPlaylistID = cleanPlaylistID((editorEp && editorEp.playlistId)
        || (hasEditButton ? (play && play.playlistID) : null));
      const subtitleText = [text(strapline), text(responsive.subtitle)].filter(Boolean).join('\n').replace(/\s•\s*$/, '');
      const editablePlaylist = editPlaylistID ? {
        id: editPlaylistID,
        title: text(editorEp && (editorEp.editTitle || editorEp.title)) || text(responsive.title),
        description: text(editorEp && (editorEp.editDescription || editorEp.description)) || desc || '',
        privacy: normalizePrivacy((editorEp && (editorEp.privacy || editorEp.privacyStatus)) || subtitleText),
      } : null;
      return {
        style: 'collection',
        title: text(responsive.title),
        subtitle: subtitleText,
        detail: text(responsive.secondSubtitle).replace(/\s•\s*$/, '') || null,
        description: desc,
        image: image(responsive.thumbnail),
        play,
        artist: artistRun ? browseTarget(artistRun.navigationEndpoint, artistRun.text) : null,
        subscription: null,
        editablePlaylist,
      };
    }
    const immersive = h.musicImmersiveHeaderRenderer || h.musicVisualHeaderRenderer;
    if (immersive) {
      const shuffle = immersive.playButton && immersive.playButton.buttonRenderer &&
        playTarget(immersive.playButton.buttonRenderer.navigationEndpoint);
      const radio = immersive.startRadioButton && immersive.startRadioButton.buttonRenderer &&
        playTarget(immersive.startRadioButton.buttonRenderer.navigationEndpoint);
      const subscribe = immersive.subscriptionButton && immersive.subscriptionButton.subscribeButtonRenderer;
      return {
        style: 'artist',
        title: text(immersive.title),
        subtitle: subscribe ? text(subscribe.longSubscriberCountText) || null : null,
        detail: null,
        description: text(immersive.description) || null,
        image: image(immersive.thumbnail || immersive.foregroundThumbnail),
        play: shuffle || radio,
        artist: null,
        subscription: subscriptionOf(subscribe),
      };
    }
    return null;
  };
  const chips = (list) => {
    const cloud = list && list.header && list.header.chipCloudRenderer;
    return ((cloud && cloud.chips) || []).map((c) => {
      const chip = c.chipCloudChipRenderer;
      if (!chip) return null;
      const target = browseTarget(chip.isSelected ? chip.onDeselectedCommand : chip.navigationEndpoint, text(chip.text));
      return target ? { title: text(chip.text), target, isSelected: !!chip.isSelected } : null;
    }).filter(Boolean);
  };

  // A song's credits (View song credits) come as a dialog: the song, then Performed by, Written by, Produced by…
  const credits = (json) => {
    const dialog = (json.onResponseReceivedActions || [])
      .map((a) => a.openPopupAction && a.openPopupAction.popup && a.openPopupAction.popup.dismissableDialogRenderer)
      .find(Boolean);
    if (!dialog) return null;
    const song = dialog.metadata && dialog.metadata.musicMultiRowListItemRenderer;
    const linked = (t) => ((t && t.runs) || []).find((r) => r.navigationEndpoint);
    const artistRun = song && linked(song.subtitle);
    const titleRun = song && linked(song.title);
    return {
      header: {
        style: 'collection',
        title: song ? text(song.title) : text(dialog.title),
        // The artist shows as its link already: a byline naming only them would say it twice.
        subtitle: (song && text(song.subtitle) !== (artistRun && artistRun.text) && text(song.subtitle)) || null,
        detail: (song && text(song.secondTitle)) || null,
        description: null,
        image: song ? image(song.thumbnail) : null,
        play: titleRun ? playTarget(titleRun.navigationEndpoint) : null,
        artist: artistRun ? browseTarget(artistRun.navigationEndpoint, artistRun.text) : null,
      },
      chips: [],
      sections: (dialog.sections || []).map((s) => s.dismissableDialogContentSectionRenderer).filter(Boolean)
        .map((s) => ({ id: uid('s'), kind: 'text', title: text(s.title) || null, strapline: null, more: null,
          items: [], text: text(s.subtitle), continuation: null }))
        .filter((s) => s.text),
      continuation: null,
    };
  };

  const page = (json) => {
    const dialog = credits(json);
    if (dialog) return dialog;
    const contents = json.contents || {};
    const single = contents.singleColumnBrowseResultsRenderer;
    const double = contents.twoColumnBrowseResultsRenderer;
    const tabs = (single || double || {}).tabs || [];
    const tab = tabs[0] && tabs[0].tabRenderer && tabs[0].tabRenderer.content;
    const list = tab && tab.sectionListRenderer;
    let found = [];
    let top = header(json.header);
    if (double) {
      const firsts = (list && list.contents) || [];
      top = top || header(firsts[0]);
      const secondary = double.secondaryContents && double.secondaryContents.sectionListRenderer;
      found = sections(secondary && secondary.contents);
      // A long playlist goes on in its list; the page's own continuation only brings further shelves.
      const more = found.map((s) => s.continuation).filter(Boolean).pop();
      return { header: top, chips: [], sections: found, continuation: more || nextContinuation(secondary) };
    }
    found = sections(list && list.contents);
    return { header: top, chips: chips(list), sections: found, continuation: nextContinuation(list) };
  };
  // More of a page: further shelves (Home), or more of a list (a long playlist).
  const continued = (json) => {
    const section = json.continuationContents && json.continuationContents.sectionListContinuation;
    if (section) return { header: null, chips: [], sections: sections(section.contents), continuation: nextContinuation(section) };
    const shelf = json.continuationContents &&
      (json.continuationContents.musicShelfContinuation || json.continuationContents.musicPlaylistShelfContinuation);
    if (shelf) {
      const { items, continuation } = itemsAndContinuation(shelf.contents);
      return { header: null, chips: [], continuation: continuation || nextContinuation(shelf),
        sections: [{ id: uid('s'), kind: 'list', title: null, strapline: null, more: null, items, text: null, continuation: null }] };
    }
    const actions = json.onResponseReceivedActions || [];
    const append = actions.map((a) => a.appendContinuationItemsAction).find(Boolean);
    if (append) {
      const { items, continuation } = itemsAndContinuation(append.continuationItems);
      return { header: null, chips: [], continuation,
        sections: [{ id: uid('s'), kind: 'list', title: null, strapline: null, more: null, items, text: null, continuation: null }] };
    }
    return { header: null, chips: [], sections: [], continuation: null };
  };

  // MARK: Search

  // More of a search goes back to `search`, not `browse`: its continuations are marked so.
  const searchMark = 's:';
  // The top result: one big card (an artist, a song, an album), with a few songs under it.
  const topResult = (r) => {
    const title = text(r.title);
    const run = r.title && r.title.runs && r.title.runs[0];
    const nav = r.onTap || (run && run.navigationEndpoint);
    const play = playTarget(nav);
    const card = withMenu({
      id: uid('i'),
      title,
      subtitle: text(r.subtitle).replace(/\s•\s*$/, ''),
      image: image(r.thumbnail),
      shape: shapeOf(r.thumbnail),
      play,
      browse: play ? null : browseTarget(nav, title),
      artworkPlay: null,
      index: null,
      color: null,
      artists: play ? artistsIn(r.subtitle) : null,
    }, r.menu);
    const { items } = itemsAndContinuation(r.contents);
    const header = r.header && r.header.musicCardShelfHeaderBasicRenderer;
    return { id: uid('s'), kind: 'list', title: text(header && header.title) || null, strapline: null, more: null,
      items: card.title ? [card, ...items] : items, text: null, continuation: null };
  };
  // "Did you mean" / "Showing results for": the other search, as a filter-like chip above the results.
  const correction = (r) => {
    const fix = r.didYouMeanRenderer || r.showingResultsForRenderer;
    if (!fix) return null;
    const endpoint = fix.correctedQueryEndpoint || fix.originalQueryEndpoint;
    const query = text(fix.correctedQuery) || text(fix.originalQuery);
    const target = searchTarget(endpoint, query);
    return target ? { title: `${text(fix.didYouMean || fix.showingResultsFor) || ''} ${query}`.trim(), target, isSelected: false } : null;
  };
  const searchPage = (json) => {
    const tabs = (json.contents && json.contents.tabbedSearchResultsRenderer &&
      json.contents.tabbedSearchResultsRenderer.tabs) || [];
    const tab = (tabs.find((t) => t.tabRenderer && t.tabRenderer.selected) || tabs[0] || {}).tabRenderer;
    const list = tab && tab.content && tab.content.sectionListRenderer;
    const found = [];
    const fixes = [];
    let continuation = null;
    // Results one per `itemSectionRenderer` (YouTube Music's flat list of songs, videos, albums and artists since
    // late 2026) join into one list, until a shelf of its own comes between.
    let flat = null;
    for (const wrapper of (list && list.contents) || []) {
      if (wrapper.musicCardShelfRenderer) {
        found.push(topResult(wrapper.musicCardShelfRenderer));
        flat = null;
        continue;
      }
      if (wrapper.itemSectionRenderer) {
        for (const c of wrapper.itemSectionRenderer.contents || []) {
          const fix = correction(c);
          if (fix) { fixes.push(fix); continue; }
          const parsed = item(c);
          if (!parsed || !parsed.title) continue;
          if (!flat) {
            flat = { id: uid('s'), kind: 'list', title: null, strapline: null, more: null, items: [], text: null,
              continuation: null };
            found.push(flat);
          }
          flat.items.push(parsed);
        }
        continue;
      }
      flat = null;
      const shelf = section(wrapper);
      if (!shelf) continue;
      if (shelf.continuation) continuation = searchMark + shelf.continuation;
      shelf.continuation = null;
      found.push(shelf);
    }
    const cloud = list && list.header && list.header.chipCloudRenderer;
    const filters = ((cloud && cloud.chips) || []).map((c) => {
      const chip = c.chipCloudChipRenderer;
      if (!chip) return null;
      // A filtered search starts with a chip that only has an icon (✕, "Clear filters"): named by its label.
      const label = chip.accessibilityData && chip.accessibilityData.accessibilityData &&
        chip.accessibilityData.accessibilityData.label;
      const title = text(chip.text) || label || '';
      const icon = chip.icon && chip.icon.iconType === 'CLOSE' ? 'close' : null;
      const target = searchTarget(chip.isSelected ? chip.onDeselectedCommand : chip.navigationEndpoint, title);
      return target && title ? { title, target, isSelected: !!chip.isSelected, icon } : null;
    }).filter(Boolean);
    return { header: null, chips: [...fixes, ...filters], sections: found.filter((s) => s.items.length), continuation };
  };
  const searchContinued = (json) => {
    const page = continued(json);
    if (page.continuation) page.continuation = searchMark + page.continuation;
    return page;
  };

  // MARK: A song on its own (Up Next, Related, the song playing)

  // A queue row as the player's queue holds it (`playlistPanelVideoRenderer`), with its menu and artists.
  const panelRenderer = (entry) => {
    if (!entry) return null;
    const wrapper = entry.playlistPanelVideoWrapperRenderer;
    return entry.playlistPanelVideoRenderer ||
      (wrapper && wrapper.primaryRenderer && wrapper.primaryRenderer.playlistPanelVideoRenderer) || null;
  };
  const panelItem = (r) => withMenu({
    id: uid('i'),
    title: text(r.title),
    subtitle: text(r.longBylineText || r.shortBylineText),
    image: image(r.thumbnail),
    shape: 'square',
    play: { videoID: r.videoId, playlistID: null, params: null, index: null },
    browse: null,
    artworkPlay: null,
    index: null,
    color: null,
    artists: artistsIn(r.longBylineText, r.shortBylineText),
    album: albumIn(r.longBylineText, r.shortBylineText),
  }, r.menu);
  // The song from the page's own queue when it's there (no request), otherwise as YouTube Music reads one to queue it.
  const songItem = async (videoID) => {
    const el = document.querySelector('ytmusic-player-queue');
    let q = null;
    try { q = el && el.getState ? el.getState().queue : null; } catch (_) { q = null; }
    const local = [...((q && q.items) || []), ...((q && q.automixItems) || [])].map(panelRenderer)
      .find((r) => r && r.videoId === videoID && r.menu);
    if (local) return panelItem(local);
    const json = await request('music/get_queue', { videoIds: [videoID] });
    const found = (json.queueDatas || []).map((d) => panelRenderer(d.content)).find((r) => r && r.videoId);
    return found ? panelItem(found) : null;
  };

  // MARK: Playlists

  // The user's playlists to save a song or a playlist to, as YouTube Music's own dialog lists them.
  const playlistsFor = async (videoID, playlistID) => {
    const body = videoID ? { videoIds: [videoID] } : { playlistId: playlistID, excludeWatchLater: true };
    const json = await request('playlist/get_add_to_playlist', body);
    const found = [];
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(walk); return; }
      const option = node.playlistAddToOptionRenderer;
      if (option && option.playlistId) {
        found.push({ id: option.playlistId, title: text(option.title), image: image(option.thumbnail),
          contains: option.containsSelectedVideos === 'ALL' });
        return;
      }
      Object.values(node).forEach(walk);
    };
    walk(json.contents);
    return found;
  };

  // Play next / Add to queue. YouTube Music's own handler only fills the queue while its player page is open (it
  // says "Song will play next" and adds nothing otherwise, and that page stays closed in the app), so the song is
  // read the way it reads it (`music/get_queue`) and put into the queue's store directly. With nothing playing,
  // the song just plays, as YouTube Music does.
  const queueAdd = async (endpoint) => {
    const add = endpoint.queueAddEndpoint;
    const target = add.queueTarget || {};
    const queueElement = document.querySelector('ytmusic-player-queue');
    const state = queueElement && queueElement.getState && queueElement.getState().queue;
    if (!state || !state.items || !state.items.length) {
      const play = playTarget(target.onEmptyQueue) ||
        { videoID: target.videoId || null, playlistID: target.playlistId || null, params: null, index: null };
      const query = new URLSearchParams();
      if (play.videoID) query.set('v', play.videoID);
      if (play.playlistID) query.set('list', play.playlistID);
      window.__abt && __abt.navigate(`/watch?${query}`);
      return true;
    }
    const body = target.videoId ? { videoIds: [target.videoId] } : target.playlistId ? { playlistId: target.playlistId } : null;
    if (!body) return false;
    const json = await request('music/get_queue', body);
    const items = (json.queueDatas || []).map((d) => d.content).filter(Boolean);
    if (!items.length) return false;
    const next = add.queueInsertPosition !== 'INSERT_AT_END';
    const current = Math.max(0, state.selectedItemIndex || 0);
    queueElement.dispatch({
      type: 'ADD_ITEMS',
      payload: {
        nextQueueItemId: state.nextQueueItemId,
        index: next ? current + 1 : state.items.length,
        items,
        shuffleEnabled: false,
        shouldAssignIds: true,
      },
    });
    return true;
  };

  // The search box's latest request for suggestions (`suggestions`).
  let suggestionCall = 0;
  window.__abtMusicBrowse = {
    // `{ id, params }` for a page, or `{ continuation }` for more of one. Answers JSON (see `MusicBrowsePage`).
    async browse(target) {
      // The page the app reads from, left on another site (an account switch or Google sign-in that never came
      // back), can't answer, and the app restored it there at every launch: Home and Library said "The page didn't
      // load" for good (user mail, 2 Dec). It goes back to YouTube Music, where the app's next try reads it. Only
      // once that site's page has settled: a sign-in still on its way back is left to land.
      if (location.hostname !== musicHost) {
        if (document.readyState === 'complete') location.replace(`https://${musicHost}/`);
        throw new Error(`wrong host: ${location.hostname}`);
      }
      if (target.continuation && target.continuation.startsWith(searchMark)) {
        const token = target.continuation.slice(searchMark.length);
        return reading(searchContinued, await request('search', { continuation: token }));
      }
      if (target.continuation) {
        return reading(continued, await request('browse', { continuation: target.continuation }));
      }
      if (target.query) {
        const body = { query: target.query };
        if (target.params) body.params = target.params;
        return reading(searchPage, await request('search', body));
      }
      const body = { browseId: target.id };
      if (target.params) body.params = target.params;
      return reading(page, await request('browse', body));
    },
    // Runs entry `index` of an item's menu. Answers what the app does next: open a page (`browse`), open a native
    // playlist sheet (`playlist` / `editPlaylist` / `deletePlaylist`), reload after a mutation (`mutated`), or nothing
    // more (`done`; the page plays or queues it itself, as its own menu would).
    async choose(itemID, index) {
      const entry = (menus.get(itemID) || [])[index];
      if (!entry) return JSON.stringify({ result: 'missing' });
      const endpoint = entry.endpoint;
      const editInfo = editPlaylistInfo(endpoint, entry.item, entry.iconType);
      if (editInfo) {
        return JSON.stringify({
          result: 'editPlaylist',
          editablePlaylist: {
            id: editInfo.id,
            title: editInfo.title,
            description: editInfo.description,
            privacy: editInfo.privacy,
          },
        });
      }
      const delInfo = deletePlaylistInfo(endpoint, entry.item, entry.iconType);
      if (delInfo) {
        return JSON.stringify({ result: 'deletePlaylist', editablePlaylist: delInfo });
      }
      const removeEp = removeVideoEndpoint(endpoint);
      if (removeEp) {
        try {
          const json = await request('browse/edit_playlist', {
            playlistId: removeEp.playlistId,
            actions: removeEp.actions,
          });
          const ok = json.status ? json.status === 'STATUS_SUCCEEDED' : !json.error;
          return JSON.stringify({ result: ok ? 'mutated' : 'missing' });
        } catch (_) {
          return JSON.stringify({ result: 'missing' });
        }
      }
      if (endpoint.addToPlaylistEndpoint) {
        const add = endpoint.addToPlaylistEndpoint;
        return JSON.stringify({ result: 'playlist',
          playlist: { videoID: add.videoId || null, playlistID: add.playlistId || null } });
      }
      if (endpoint.queueAddEndpoint) {
        return JSON.stringify({ result: (await queueAdd(endpoint)) ? 'done' : 'missing' });
      }
      const browse = browseTarget(endpoint);
      if (browse) return JSON.stringify({ result: 'browse', browse });
      const play = playTarget(endpoint);
      if (play) {
        const query = new URLSearchParams();
        if (play.videoID) query.set('v', play.videoID);
        if (play.playlistID) query.set('list', play.playlistID);
        if (play.params) query.set('params', play.params);
        window.__abt && __abt.navigate(`/watch?${query}`);
        return JSON.stringify({ result: 'done' });
      }
      // Like, pin, not interested: the page's own action router, the way its ⋮ menu sends them.
      const app = document.querySelector('ytmusic-app');
      if (!app) return JSON.stringify({ result: 'missing' });
      app.dispatchEvent(new CustomEvent('yt-action', {
        bubbles: true, composed: true,
        detail: { actionName: 'yt-service-request', args: [app, endpoint], returnValue: [] },
      }));
      return JSON.stringify({ result: 'done' });
    },
    // Queues a song or playlist by its id alone (see `actions`).
    async queue(videoID, playlistID, next) {
      const queueTarget = videoID ? { videoId: videoID } : { playlistId: playlistID };
      const done = await queueAdd({
        queueAddEndpoint: { queueTarget, queueInsertPosition: next ? 'INSERT_AFTER_CURRENT_VIDEO' : 'INSERT_AT_END' },
      });
      return JSON.stringify({ result: done ? 'done' : 'missing' });
    },
    // One song as an item, with its ⋮ menu and artists (a row of Up Next or Related, the song playing).
    async song(videoID) {
      await ready();
      const found = await songItem(videoID);
      return found ? JSON.stringify(found) : null;
    },
    // What the search field suggests for `input` as it is typed: the user's own past searches first, then YouTube
    // Music's, as its own search box lists them (the songs and artists it shows under them are left out).
    async suggestions(input) {
      // Only the latest keystroke's: one typed on while the page was still getting ready asks nothing.
      const call = ++suggestionCall;
      await ready();
      if (call !== suggestionCall) return '[]';
      const json = await request('music/get_search_suggestions', { input });
      const found = [];
      const walk = (node) => {
        if (!node || typeof node !== 'object' || found.length >= 10) return;
        const r = node.historySuggestionRenderer || node.searchSuggestionRenderer;
        if (r) {
          const t = text(r.suggestion).trim();
          if (t && !found.includes(t)) found.push(t);
          return;
        }
        Object.values(node).forEach(walk);
      };
      walk(json.contents);
      return JSON.stringify(found);
    },
    // Adds the song to the user's Liked songs, as its thumbs up does.
    async like(videoID) {
      await request('like/like', { target: { videoId: videoID } });
      return true;
    },
    // Subscribes to or unsubscribes from an artist channel (`subscription/subscribe` or `subscription/unsubscribe`).
    // Answers `{ ok, signedIn }` so the app distinguishes signed-out taps from transient failures.
    async subscribe(channelID, subscribed, params) {
      await ready();
      if (!(window.ytcfg && ytcfg.get && ytcfg.get('LOGGED_IN'))) {
        return JSON.stringify({ ok: false, signedIn: false });
      }
      const body = { channelIds: [channelID] };
      if (params) body.params = params;
      try {
        await request(subscribed ? 'subscription/subscribe' : 'subscription/unsubscribe', body);
        return JSON.stringify({ ok: true, signedIn: true });
      } catch (error) {
        const msg = String((error && error.message) || '');
        if (/status 401|UNAUTHENTICATED|signed-out|no-auth/i.test(msg)) {
          return JSON.stringify({ ok: false, signedIn: false });
        }
        return JSON.stringify({ ok: false, signedIn: true });
      }
    },
    // `[{ id, title, image, contains }]`: the user's playlists for Save to playlist.
    async playlists(videoID, playlistID) {
      return JSON.stringify(await playlistsFor(videoID, playlistID));
    },
    // Adds a song (or all of a playlist) to the user's playlist `target`; a song already there isn't added twice.
    async addToPlaylist(target, videoID, playlistID) {
      const action = videoID
        ? { action: 'ACTION_ADD_VIDEO', addedVideoId: videoID, dedupeOption: 'DEDUPE_OPTION_SKIP' }
        : { action: 'ACTION_ADD_PLAYLIST', addedFullListId: playlistID, dedupeOption: 'DEDUPE_OPTION_SKIP' };
      const json = await request('browse/edit_playlist', { playlistId: target, actions: [action] });
      return json.status ? json.status === 'STATUS_SUCCEEDED' : !json.error;
    },
    // A new private playlist with the song (or the playlist's songs) in it. Answers its id.
    async createPlaylist(title, videoID, playlistID) {
      const body = { title, description: '', privacyStatus: 'PRIVATE' };
      if (videoID) body.videoIds = [videoID];
      else if (playlistID) body.sourcePlaylistId = playlistID;
      const json = await request('playlist/create', body);
      return json.playlistId || null;
    },
    // Reads current title, description and privacy of a user-owned playlist for the native editor sheet.
    async playlistDetails(playlistID) {
      const id = cleanPlaylistID(playlistID);
      if (!id) return null;
      const json = await request('browse', { browseId: `VL${id}` });
      const parsed = page(json);
      if (parsed && parsed.header && parsed.header.editablePlaylist) {
        return JSON.stringify(parsed.header.editablePlaylist);
      }
      if (parsed && parsed.header) {
        return JSON.stringify({
          id,
          title: parsed.header.title || '',
          description: parsed.header.description || '',
          privacy: normalizePrivacy(parsed.header.subtitle),
        });
      }
      return null;
    },
    // Updates a user-owned playlist's title, description, and privacy status (`browse/edit_playlist`).
    async editPlaylist(playlistID, title, description, privacy) {
      await ready();
      if (!(window.ytcfg && ytcfg.get && ytcfg.get('LOGGED_IN'))) {
        return JSON.stringify({ ok: false, signedIn: false });
      }
      const id = cleanPlaylistID(playlistID);
      if (!id) return JSON.stringify({ ok: false, signedIn: true });
      const actions = [];
      if (typeof title === 'string' && title.trim()) {
        actions.push({ action: 'ACTION_SET_PLAYLIST_NAME', playlistName: title.trim() });
      }
      if (typeof description === 'string') {
        actions.push({ action: 'ACTION_SET_PLAYLIST_DESCRIPTION', playlistDescription: description });
      }
      if (typeof privacy === 'string' && privacy) {
        actions.push({ action: 'ACTION_SET_PLAYLIST_PRIVACY', playlistPrivacy: normalizePrivacy(privacy) });
      }
      if (!actions.length) return JSON.stringify({ ok: true, signedIn: true });
      try {
        const json = await request('browse/edit_playlist', { playlistId: id, actions });
        const ok = json.status ? json.status === 'STATUS_SUCCEEDED' : !json.error;
        return JSON.stringify({ ok, signedIn: true });
      } catch (error) {
        const msg = String((error && error.message) || '');
        if (/status 401|UNAUTHENTICATED|signed-out|no-auth/i.test(msg)) {
          return JSON.stringify({ ok: false, signedIn: false });
        }
        return JSON.stringify({ ok: false, signedIn: true });
      }
    },
    // Removes a song from a user-owned playlist (`ACTION_REMOVE_VIDEO`).
    async removeFromPlaylist(playlistID, videoID, setVideoID) {
      await ready();
      if (!(window.ytcfg && ytcfg.get && ytcfg.get('LOGGED_IN'))) {
        return JSON.stringify({ ok: false, signedIn: false });
      }
      const id = cleanPlaylistID(playlistID);
      if (!id || !videoID || !setVideoID) return JSON.stringify({ ok: false, signedIn: true });
      try {
        const json = await request('browse/edit_playlist', {
          playlistId: id,
          actions: [{ action: 'ACTION_REMOVE_VIDEO', removedVideoId: videoID, setVideoId: setVideoID }],
        });
        const ok = json.status ? json.status === 'STATUS_SUCCEEDED' : !json.error;
        return JSON.stringify({ ok, signedIn: true });
      } catch (error) {
        const msg = String((error && error.message) || '');
        if (/status 401|UNAUTHENTICATED|signed-out|no-auth/i.test(msg)) {
          return JSON.stringify({ ok: false, signedIn: false });
        }
        return JSON.stringify({ ok: false, signedIn: true });
      }
    },
    // Moves a song before another song (or to the end when `successorSetVideoID` is null) in a user-owned playlist.
    async movePlaylistItem(playlistID, setVideoID, successorSetVideoID) {
      await ready();
      if (!(window.ytcfg && ytcfg.get && ytcfg.get('LOGGED_IN'))) {
        return JSON.stringify({ ok: false, signedIn: false });
      }
      const id = cleanPlaylistID(playlistID);
      if (!id || !setVideoID) return JSON.stringify({ ok: false, signedIn: true });
      const action = { action: 'ACTION_MOVE_VIDEO_BEFORE', setVideoId: setVideoID };
      if (successorSetVideoID) action.movedSetVideoIdSuccessor = successorSetVideoID;
      try {
        const json = await request('browse/edit_playlist', { playlistId: id, actions: [action] });
        const ok = json.status ? json.status === 'STATUS_SUCCEEDED' : !json.error;
        return JSON.stringify({ ok, signedIn: true });
      } catch (error) {
        const msg = String((error && error.message) || '');
        if (/status 401|UNAUTHENTICATED|signed-out|no-auth/i.test(msg)) {
          return JSON.stringify({ ok: false, signedIn: false });
        }
        return JSON.stringify({ ok: false, signedIn: true });
      }
    },
    // Permanently deletes a user-owned playlist (`playlist/delete`).
    async deletePlaylist(playlistID) {
      await ready();
      if (!(window.ytcfg && ytcfg.get && ytcfg.get('LOGGED_IN'))) {
        return JSON.stringify({ ok: false, signedIn: false });
      }
      const id = cleanPlaylistID(playlistID);
      if (!id) return JSON.stringify({ ok: false, signedIn: true });
      try {
        const json = await request('playlist/delete', { playlistId: id });
        const ok = json.status ? json.status === 'STATUS_SUCCEEDED' : !json.error;
        return JSON.stringify({ ok, signedIn: true });
      } catch (error) {
        const msg = String((error && error.message) || '');
        if (/status 401|UNAUTHENTICATED|signed-out|no-auth/i.test(msg)) {
          return JSON.stringify({ ok: false, signedIn: false });
        }
        return JSON.stringify({ ok: false, signedIn: true });
      }
    },
    signedIn() {
      return !!(window.ytcfg && ytcfg.get && ytcfg.get('LOGGED_IN'));
    },
    // The account or channel this page was loaded for, as the account list's `key`s name it.
    identity() {
      return (window.ytcfg && ytcfg.get && ytcfg.get('LOGGED_IN') && ytcfg.get('DATASYNC_ID')) || null;
    },
    // The accounts and channels the user can switch to, as YouTube Music's own account menu lists them (the native
    // tabs hide its avatar button; user mail, 20 Nov). JSON `[{ name, handle, email, photo, selected, url, key }]`:
    // `url` is the entry's own sign-in address, which the page opens to switch, as its menu does. The menu's
    // `getAccountSwitcherEndpoint` has every Google account; `accounts_list` only the channels of the page's own
    // (a second Google account never showed, 29 Nov), so it only adds what the menu left out.
    async accounts() {
      await ready();
      const found = [];
      const owner = (key) => { const ids = (key || '').split('||'); return ids[1] || ids[0]; };
      const add = (item, email) => {
        const tokens = ((item.serviceEndpoint || {}).selectActiveIdentityEndpoint || {}).supportedTokens || [];
        const signin = tokens.map((t) => t.accountSigninToken && t.accountSigninToken.signinUrl).find(Boolean);
        const key = tokens.map((t) => t.datasyncIdToken && t.datasyncIdToken.datasyncIdToken).find(Boolean) || null;
        if (key && found.some((account) => account.key === key)) return;
        const url = signin ? new URL(signin, 'https://music.youtube.com') : null;
        // Back to YouTube Music, whichever site's home the list names ("/").
        if (url) url.searchParams.set('next', 'https://music.youtube.com/');
        found.push({
          name: text(item.accountName), handle: text(item.channelHandle) || text(item.accountByline) || null,
          email, photo: image(item.accountPhoto), selected: !!item.isSelected, url: url && url.href, key,
        });
      };
      const walk = (node, email) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { node.forEach((n) => walk(n, email)); return; }
        const item = node.accountItem || node.accountItemRenderer;
        if (item) { add(item, email(item)); return; }
        // The Google account's address heads its list: the one in use outside its items, the others' among them.
        const list = node.accountSectionListRenderer || node.accountItemSectionRenderer;
        if (list) {
          const header = list.header || {};
          const title = text((header.googleAccountHeaderRenderer || {}).email)
            || text((header.accountItemSectionHeaderRenderer || {}).title);
          walk(list.contents, title ? () => title : email);
          return;
        }
        Object.values(node).forEach((n) => walk(n, email));
      };
      try {
        const response = await fetch('/getAccountSwitcherEndpoint', { credentials: 'include' });
        walk(JSON.parse((await response.text()).replace(/^\)\]\}'?\s*/, '')), () => null);
      } catch (_) { /* The list below has the page's own account. */ }
      const menu = found.slice();
      try {
        const keyOf = (item) => ((((item.serviceEndpoint || {}).selectActiveIdentityEndpoint || {}).supportedTokens || [])
          .map((t) => t.datasyncIdToken && t.datasyncIdToken.datasyncIdToken).find(Boolean));
        walk(await request('account/accounts_list', {}), (item) => {
          const own = menu.find((account) => account.key && owner(account.key) === owner(keyOf(item)));
          return own ? own.email : null;
        });
      } catch (error) {
        if (!menu.length) throw error;
      }
      // Who is in use is the menu's word alone: the list answers for the page, which may still be the last account's.
      const inUse = menu.find((account) => account.selected);
      if (inUse) found.forEach((account) => { account.selected = account === inUse; });
      return JSON.stringify(found.filter((account) => account.name && (account.url || account.selected)));
    },
    // A request of the page's own, unread (the player's lyrics, `__abtMusic.lyrics`).
    raw: (endpoint, body) => request(endpoint, body),
  };
})();
