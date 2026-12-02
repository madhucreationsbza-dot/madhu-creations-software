import fs from "node:fs";
import path from "node:path";
import { NextResponse, connection } from "next/server";

declare global {
  var __mcSwBootVersion: string | undefined;
}

function getBuildVersion(): { version: string; isProd: boolean } {
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    return { version: "dev-nocache-v2", isProd: false };
  }

  try {
    const buildIdPath = path.join(process.cwd(), ".next", "BUILD_ID");
    if (fs.existsSync(buildIdPath)) {
      const id = fs.readFileSync(buildIdPath, "utf8").trim();
      if (id) return { version: id, isProd: true };
    }
  } catch {
    // Fallback below if filesystem read fails
  }

  if (process.env.VERCEL_GIT_COMMIT_SHA) {
    return { version: process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 12), isProd: true };
  }

  if (!globalThis.__mcSwBootVersion) {
    globalThis.__mcSwBootVersion = Date.now().toString(36);
  }
  return { version: globalThis.__mcSwBootVersion, isProd: true };
}

export async function GET() {
  await connection();
  const { version, isProd } = getBuildVersion();

  const swScript = `/* Madhu Creations Auto-Updating Service Worker */
const SW_VERSION = ${JSON.stringify(version)};
const IS_PROD = ${JSON.stringify(isProd)};
const CACHE_PREFIX = "mc-pwa-";
const CACHE_NAME = CACHE_PREFIX + SW_VERSION;
const CORE_ICONS = [
  "/icons/icon-48x48.png",
  "/icons/icon-96x96.png",
  "/icons/icon-180x180.png",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/app-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ICONS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
      .then(async () => {
        const allClients = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true
        });
        for (const client of allClients) {
          client.postMessage({ type: "SW_UPDATED", version: SW_VERSION });
        }
      })
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return;

  // In production only: content-hashed _next/static assets can be cached for fast boot.
  // In development, never intercept _next/static so HMR/edits always load live!
  if (IS_PROD && url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const fresh = await fetch(request);
        if (fresh && fresh.ok && fresh.type === "basic") {
          cache.put(request, fresh.clone()).catch(() => undefined);
        }
        return fresh;
      })
    );
    return;
  }

  // App icons: stale-while-revalidate
  if (url.pathname.startsWith("/icons/") || url.pathname === "/app-icon.png") {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((res) => {
            if (res && res.ok) cache.put(request, res.clone()).catch(() => undefined);
            return res;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
    return;
  }

  // Navigation requests: always network-first so deployed UI & auth state stay live
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Madhu Creations - Offline</title><style>body{font-family:system-ui,sans-serif;background:#fafafa;color:#18181b;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px}.card{background:#fff;border:1px solid #e4e4e7;border-radius:16px;padding:28px;max-width:380px;text-align:center;box-shadow:0 10px 25px rgba(0,0,0,.06)}h1{font-size:18px;margin:0 0 8px}p{font-size:13px;color:#52525b;margin:0 0 18px}button{background:#107548;color:#fff;border:none;border-radius:8px;padding:10px 18px;font-size:13px;font-weight:600;cursor:pointer}</style></head><body><div class="card"><h1>You are offline</h1><p>Madhu Creations requires an active connection to sync POS & inventory data.</p><button onclick="location.reload()">Retry Connection</button></div></body></html>',
            {
              status: 503,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            }
          )
      )
    );
  }
});
`;

  return new NextResponse(swScript, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Service-Worker-Allowed": "/",
    },
  });
}
