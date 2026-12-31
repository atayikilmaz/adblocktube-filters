# AdBlockTube filters

The over-the-air filter bundle for [AdBlockTube](https://adblocktube.com/), a free video browser for iPhone that blocks YouTube ads, plays in the background with the screen locked and supports Picture in Picture.

The app checks this repo on launch and in the background, verifies the Ed25519 signature in `manifest.sig` and the hash of every file, then swaps the bundle in. That way site fixes reach phones without an App Store update.

- Website: [adblocktube.com](https://adblocktube.com/)
- Guides: [block YouTube ads on iPhone](https://adblocktube.com/block-youtube-ads-iphone/), [play YouTube in the background](https://adblocktube.com/youtube-background-play-iphone/), [YouTube Music in the background](https://adblocktube.com/youtube-music-background-play-iphone/)
- App Store: [AdBlockTube: Video Ad Blocker](https://apps.apple.com/app/id6827962789)

## What is in it

| Path | Contents |
|---|---|
| `manifest.json`, `manifest.sig` | Version, file hashes and their signature |
| `rules/` | WebKit content blocker rules converted from EasyList, EasyPrivacy and "Hide YouTube Shorts" with Brave's [adblock-rust](https://github.com/brave/adblock-rust) |
| `scripts/`, `styles/` | Per-site scripts and styles |
| `sites.json` | The sites AdBlockTube opens and their tabs |

## Credits

- [EasyList and EasyPrivacy](https://easylist.to/) (CC BY-SA 3.0)
- [Hide YouTube Shorts](https://github.com/gijsdev/ublock-hide-yt-shorts) by gijsdev (MIT)

This repo is generated. Every publish replaces its history, so pull requests can't be merged here. Report a broken site at [adblocktube.com/support](https://adblocktube.com/support/).
