# Hyperlane

Placeholder iPhone Home Screen web app (PWA), hosted on GitHub Pages.

## Structure

```
index.html              page shell + iOS Home Screen meta tags
manifest.webmanifest    app name, icons, standalone display
sw.js                   service worker (offline cache)
css/styles.css
js/app.js
icons/icon.png          app icon (1254×1254)
```

## Updating

After changing files, bump `CACHE_VERSION` in `sw.js` so the installed app picks up the new version.
