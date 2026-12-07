import { defineConfig } from "vitest/config";
import { VitePWA } from "vite-plugin-pwa";
import releaseNotes from "./src/releaseNotes.json";

// GitHub Pages serves the site from /<repo>/, so assets need that base path.
// The dev branch builds the same app under /<repo>/beta/ (BASE_PATH set by the
// deploy workflow), installable on its own as "RF Toolkit Beta".
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const base = env.BASE_PATH ?? "/swamp-fox-labs-rf-toolkit/";
const beta = base.endsWith("/beta/");

// The outside services the app talks to: map, imagery, elevation, land cover,
// lidar and building data. A host not listed here can't be reached, so a script
// slipped in through a crafted file or link couldn't send saved plans anywhere.
// Add a host here when a feature starts using it.
const DATA_HOSTS = [
  "https://tile.openstreetmap.org",
  "https://tiles.maps.eox.at",
  "https://basemap.nationalmap.gov",
  "https://clarity.maptiles.arcgis.com",
  "https://server.arcgisonline.com",
  "https://s3.amazonaws.com",
  "https://ic.imagery1.arcgis.com",
  "https://elevation.nationalmap.gov",
  "https://tiles.openfreemap.org",
].join(" ");

/** The SHA-256 of a script's text, as a CSP source. */
async function scriptHash(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return `'sha256-${btoa(String.fromCharCode(...digest))}'`;
}

export default defineConfig({
  base,
  // The 3D view is one large chunk (MapLibre), loaded only when opened.
  build: { chunkSizeWarningLimit: 1200 },
  plugins: [
    // A content security policy in the built page (not the dev server, whose
    // live reload needs more): only the app's own scripts run, by hash for the
    // small inline ones, and it connects only to DATA_HOSTS. GitHub Pages can't
    // send headers, so it goes in a meta tag.
    {
      name: "content-security-policy",
      apply: "build",
      transformIndexHtml: {
        order: "post",
        async handler(html) {
          // Inline scripts with text; an empty one runs nothing, so needs no hash.
          const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter((text) => text.trim());
          const hashes = (await Promise.all(inline.map(scriptHash))).join(" ");
          const policy = [
            "default-src 'self'",
            `script-src 'self' ${hashes} 'wasm-unsafe-eval'`,
            "style-src 'self' 'unsafe-inline'",
            `img-src 'self' data: blob: ${DATA_HOSTS}`,
            `connect-src 'self' ${DATA_HOSTS}`,
            "worker-src 'self' blob:",
            "font-src 'self' data:",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
          ].join("; ");
          return html.replace("<head>", `<head>
    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
        },
      },
    },
    // Publishes the release notes beside the app, so a page still running an
    // older version can fetch the new version's notes when it offers the update.
    {
      name: "release-notes",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "release-notes.json", source: JSON.stringify(releaseNotes) });
      },
    },
    VitePWA({
      // A new version waits until the user taps "Update available" (see main.ts),
      // so a deploy never reloads a page in the middle of someone's work.
      registerType: "prompt",
      includeAssets: ["favicon-fox-32.png", "brand-fox.png", "apple-touch-icon-dark.png", "icon-fox-192.png", "icon-fox-512.png", "icon-maskable-dark-512.png"],
      manifest: {
        name: beta ? "RF Toolkit Beta" : "RF Toolkit",
        short_name: beta ? "RF Beta" : "RF Toolkit",
        description: "Practical RF calculators for planning radio links in the field.",
        theme_color: "#111110",
        background_color: "#111110",
        display: "standalone",
        // PNG only: iOS can pick an SVG entry here, fail to use it and draw a letter instead.
        icons: [
          { src: "icon-fox-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "icon-fox-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "icon-maskable-dark-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // App shell plus the bundled SVGs (the topographic page background) and the
        // 3D view with its MapLibre worker (.mjs), so it all works offline.
        // The HF engine's .wasm too; its monthly data (hf/*.hfz, about 6 MB a month) is
        // cached below as each month is first used, not precached.
        globPatterns: ["**/*.{js,mjs,css,html,svg,webp,wasm}"],
        // The stable site's service worker covers the whole repo path, so it
        // leaves the beta's pages to the network (and the beta's own worker).
        navigateFallbackDenylist: beta ? [] : [/\/beta\//],
        // Keep map tiles the user has looked at, so the map background still
        // shows offline. Stale-while-revalidate refreshes them when online.
        // OpenStreetMap tiles are never downloaded in bulk (per its tile usage
        // policy); "save this view" stores only the imagery, terrain and land cover below.
        // Esri Clarity imagery (clarity.maptiles.arcgis.com) is left out on purpose:
        // Esri doesn't allow its tiles to be stored for offline use.
        runtimeCaching: [
          {
            // The ITU HF engine's data: ionosphere maps and noise data by month.
            // Fixed files, so kept until evicted once fetched.
            urlPattern: ({ url }) => url.origin === self.location.origin && /\/hf\/[^/]+\.hfz$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "hf-data",
              expiration: { maxEntries: 40 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // OpenStreetMap tiles, used by both the Streets and Dark maps. Fetched
            // with CORS, so this can't share a cache with older no-CORS copies.
            urlPattern: /^https:\/\/tile\.openstreetmap\.org\//,
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "street-tiles",
              expiration: { maxEntries: 400, maxAgeSeconds: 30 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Satellite imagery tiles you've viewed or saved. Fetched with CORS,
            // so only real images are kept (USGS answers 404 outside the US).
            urlPattern: /^https:\/\/(tiles\.maps\.eox\.at|basemap\.nationalmap\.gov)\//,
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "imagery-tiles",
              expiration: { maxEntries: 5000, maxAgeSeconds: 180 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Terrain elevation tiles never change, so keep them until evicted.
            urlPattern: /^https:\/\/s3\.amazonaws\.com\/elevation-tiles-prod\//,
            handler: "CacheFirst",
            options: {
              cacheName: "elevation-tiles",
              expiration: { maxEntries: 3000, maxAgeSeconds: 180 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Land-cover tiles for one year's map, which doesn't change either.
            urlPattern: /^https:\/\/ic\.imagery1\.arcgis\.com\/arcgis\/rest\/services\/Sentinel2_10m_LandCover\//,
            handler: "CacheFirst",
            options: {
              cacheName: "land-cover-tiles",
              expiration: { maxEntries: 3000, maxAgeSeconds: 365 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  test: {
    include: ["src/**/*.test.ts"],
  },
});
