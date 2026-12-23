import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  server: {
    headers: {
      // Allow Firebase Auth popups to communicate back across origins.
      // Without this, Chrome warns that COOP "would block" window.closed
      // polling that Firebase uses to detect the popup closing.
      "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    },
  },
  build: {
    // Firestore alone is ~400 kB minified — that's the floor, no amount
    // of chunking gets it under Vite's default 500 kB warning. Gzipped
    // it's well under 150 kB, which is fine for a PWA that precaches
    // once and lives on the home screen. Raise the threshold so the
    // warning fires for things that *would* be actionable.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Split heavy third-party libs into their own chunks so the app
        // bundle stays small and vendor chunks can be cached across
        // deploys that don't touch them. Firebase is split per product
        // rather than as one mega-chunk — Firestore is the bulk and a
        // patch to firebase/functions shouldn't invalidate its cache.
        manualChunks: {
          "firebase-firestore": ["firebase/firestore"],
          "firebase-auth": ["firebase/auth"],
          "firebase-core": [
            "firebase/app",
            "firebase/functions",
            "firebase/storage",
          ],
          react: ["react", "react-dom", "react-router"],
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // "prompt" — when a new service worker is waiting, we ask the user
      // before reloading. Silent auto-update is too disruptive mid-cooking
      // (a reload would scroll the recipe back to the top while their
      // hands are wet). The UpdatePrompt component handles the toast.
      registerType: "prompt",
      manifest: {
        name: "MarksRecipeBook",
        short_name: "Recipes",
        description: "A personal recipe library with AI-assisted import",
        lang: "en",
        dir: "ltr",
        id: "/",
        start_url: "/",
        scope: "/",
        display: "standalone",
        display_override: ["window-controls-overlay", "standalone", "minimal-ui", "browser"],
        orientation: "portrait-primary",
        // Design-system colors: tomato-500 for theme (browser chrome,
        // splash icon tint) and paper-100 for the splash background so the
        // initial paint matches the body color before React mounts.
        theme_color: "#C8553D",
        background_color: "#FBF6EE",
        categories: ["food", "lifestyle"],
        launch_handler: { client_mode: "navigate-existing" },
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-256.png", sizes: "256x256", type: "image/png" },
          { src: "/icons/icon-384.png", sizes: "384x384", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
          { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        // screenshots: intentionally omitted until we capture real ones at
        // 1280x720 (wide) and 750x1334 (narrow). Re-add the block with
        // matching files in web/public/screenshots/ when ready — the
        // install prompt still works fine without them.
        shortcuts: [
          {
            name: "New recipe",
            url: "/recipes/new",
            icons: [
              { src: "/icons/shortcut-new-96.png", sizes: "96x96", type: "image/png" },
            ],
          },
          {
            name: "Import a recipe",
            url: "/import?via=shortcut",
            icons: [
              { src: "/icons/shortcut-import-96.png", sizes: "96x96", type: "image/png" },
            ],
          },
        ],
        // POST + multipart so Android can hand us an image from the
        // gallery / camera share sheet. URL/text sharing still works —
        // those keys remain in `params` and are read from FormData by
        // public/share-target-handler.js (or by the SPA when no file is
        // attached). iOS WebKit ignores share_target entirely; that
        // hasn't changed.
        share_target: {
          action: "/import",
          method: "POST",
          enctype: "multipart/form-data",
          params: {
            title: "title",
            text: "text",
            url: "url",
            files: [
              {
                name: "photo",
                accept: [
                  "image/jpeg",
                  "image/png",
                  "image/webp",
                  "image/gif",
                  // PDFs ride the same vision-import pipeline as photos;
                  // Claude's `document` content block reads multi-page
                  // PDFs natively. Sharing a recipe export from a PDF
                  // viewer (e.g. Files → Share → Recipes) lands on the
                  // same /import flow.
                  "application/pdf",
                ],
              },
            ],
          },
        },
        protocol_handlers: [
          { protocol: "web+recipe", url: "/recipes/%s" },
        ],
        file_handlers: [
          { action: "/import", accept: { "text/markdown": [".md", ".markdown"] } },
        ],
        prefer_related_applications: false,
      },
      workbox: {
        // Pulled into the generated SW so we can intercept POST /import
        // (the share_target endpoint) and stash the uploaded photo in
        // CacheStorage before redirecting the user to /import?via=share-photo.
        // Lives in web/public/ so it's served at /share-target-handler.js.
        importScripts: ["/share-target-handler.js"],
        cleanupOutdatedCaches: true,
        // SPA navigation falls back to the cached index.html so deep
        // links work offline. Skip Firebase Auth's iframe handler and
        // any /api/* paths — they must always hit the network.
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [
          /^\/__\/auth/,
          /^\/api\//,
          // MCP connector endpoints are served by a Cloud Function.
          /^\/mcp/,
          /^\/\.well-known\//,
        ],
        // Bump the precache size budget so the variable Newsreader
        // and Manrope font files fit comfortably in the app shell.
        // Without this Workbox refuses to precache files > 2 MiB.
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        // Include fonts and other public assets the default globs miss.
        globPatterns: ["**/*.{js,css,html,ico,png,svg,webp,woff,woff2,ttf}"],
        runtimeCaching: [
          {
            // Firebase Storage recipe photos — cache once seen so the
            // user can still see them offline. SWR keeps them fresh
            // without blocking the UI when the network comes back.
            urlPattern: /^https:\/\/firebasestorage\.googleapis\.com\//,
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "recipe-photos",
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Externally-hosted recipe photos (Unsplash, NYT, etc.) that
            // owners may have pasted as photoUrl. Lighter cache, shorter
            // TTL — these are someone else's CDN.
            urlPattern: /\.(?:png|jpg|jpeg|webp|gif|avif)$/i,
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "external-images",
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24 * 7, // 1 week
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
});
