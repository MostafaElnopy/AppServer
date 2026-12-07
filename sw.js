/* مستودع تويوتا - service worker: الشبكة أولاً، والكاش احتياطي لو مفيش نت.
   اسم الكاش بيتغيّر مع كل نسخة، فالتحديث بيظهر فوراً من غير ما تحتاج تمسح بيانات الموقع. */
var V = "toyota-v5.1";
var CORE = [
  "./", "manifest.json", "icon-192.png", "icon-512.png",
  "vendor/JsBarcode.all.min.js", "vendor/qrcode.min.js", "vendor/html5-qrcode.min.js", "vendor/exceljs.min.js"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(V).then(function (c) {
    // كل ملف لوحده: لو واحد ناقص (زي أيقونة) باقي الأوفلاين يفضل شغال
    return Promise.all(CORE.map(function (u) { return c.add(u).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== V; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var r = e.request;
  if (r.method !== "GET") return;
  if (r.mode === "navigate") {           // الصفحة الرئيسية: النت أولاً، الكاش احتياطي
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
