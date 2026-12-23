// 繧ｪ繝輔Λ繧､繝ｳ蟇ｾ蠢懊ょ撫鬘後ｄ繧ｳ繝ｼ繝峨ｒ譖ｴ譁ｰ縺励◆繧・VERSION 繧剃ｸ翫￡繧九％縺ｨ
const VERSION = "v8";
const CACHE = "takken-" + VERSION;
const FILES = [
  "./", "index.html", "style.css", "app.js", "questions.js", "details.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"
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
// 繝阪ャ繝亥━蜈医・螟ｱ謨励＠縺溘ｉ繧ｭ繝｣繝・す繝･・域峩譁ｰ縺後☆縺仙渚譏縺輔ｌ縲∝恟螟悶〒繧ょ虚縺擾ｼ・self.addEventListener("fetch", e => {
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
