// オフライン対応。問題やコードを更新したら VERSION を上げること
const VERSION = "v11";
const CACHE = "takken-" + VERSION;
const FILES = [
  "./", "index.html", "style.css", "app.js", "questions.js", "details.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/takken-180.png", "icons/takken-192.png", "icons/takken-512.png"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
// ネット優先。失敗したらキャッシュ（更新がすぐ反映され、圏外でも動く）
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});