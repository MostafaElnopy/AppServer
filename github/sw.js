/* QR NQAL - service worker: فتح فوري وأوفلاين.
   الصفحة بتتفتح من الكاش فوراً وبتتحدّث في الخلفية (التحديث بيظهر في الفتحة اللي بعدها). */
var V = "qrnqal-v6";
var CORE = ["./", "manifest.json", "icon-192.png", "icon-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(V).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== V; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var r = e.request;
  if (r.method !== "GET") return;
  var u = new URL(r.url);
  // التفعيل والسحابة: مفيش كاش أبداً
  if (u.hostname === "script.google.com" || u.hostname.endsWith("googleusercontent.com")) return;
  e.respondWith(caches.open(V).then(function (c) {
    return c.match(r).then(function (m) {
      var net = fetch(r).then(function (res) {
        if (res && (res.ok || res.type === "opaque")) c.put(r, res.clone());
        return res;
      }).catch(function () {
        return m || (r.mode === "navigate" ? c.match("./") : null) || new Response("offline", { status: 503 });
      });
      return m || net;   // الكاش أول، والشبكة بتحدّثه في الخلفية
    });
  }));
});
