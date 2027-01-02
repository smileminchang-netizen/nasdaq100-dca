const CACHE_NAME = "n100-schd-pwa-v45-__APP_VERSION__";
const APP_SHELL = [
  "./",
  "./index.html",
  "./article.html",
  "./styles.css",
  "./js/state.js",
  "./js/scoring.js",
  "./js/chart.js",
  "./js/backtest.js",
  "./js/tracker.js",
  "./js/sync.js",
  "./js/etf_holdings.js",
  "./js/analytics.js",
  "./js/calculators.js",
  "./js/insights.js",
  "./js/goals.js",
  "./js/briefing.js",
  "./js/app.js",
  "./lib/lightweight-charts.min.js",
  "./manifest.webmanifest",
  "./icon.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
