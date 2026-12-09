/* QR NQAL v12.9 - service worker: الصفحة بتتحمّل من النت الأول (عشان التحديثات توصل فوراً)، ولو مفيش نت بتفتح من الكاش. */
var V = "qrnqal-v12j";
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
  // التفعيل والسحابة (جوجل): مفيش كاش ولا تدخّل أبداً
  if (u.hostname === "script.google.com" || u.hostname.endsWith("googleusercontent.com") || u.hostname.endsWith("google.com")) return;
  if (r.mode === "navigate") {           // الصفحة الرئيسية: النت الأول، الكاش احتياطي
    e.respondWith(fetch(r).then(function (res) {
      if (res && res.ok) { var cp = res.clone(); caches.open(V).then(function (c) { c.put("./", cp); }); }
      return res;
    }).catch(function () {
      return caches.open(V).then(function (c) { return c.match(r).then(function (m) { return m || c.match("./") || new Response("offline", { status: 503 }); }); });
    }));
    return;
  }
  e.respondWith(caches.open(V).then(function (c) {
    return c.match(r).then(function (m) {
      var net = fetch(r).then(function (res) {
        if (res && (res.ok || res.type === "opaque")) c.put(r, res.clone());
        return res;
      }).catch(function () { return m || new Response("offline", { status: 503 }); });
      return m || net;
    });
  }));
});
