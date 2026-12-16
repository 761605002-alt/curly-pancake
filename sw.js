/* Travel Journal v5 · 静态 PWA 缓存（自动生成，请修改工具后重跑） */
var CACHE = "tj-v5-17715ce821ff";
var SHELL = ["./", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png", "./manifest.webmanifest", "./README.md", "./static/css/base.css", "./static/css/desktop.css", "./static/css/mobile.css", "./static/img/app/icon-192.png", "./static/img/app/icon-512.png", "./static/img/app/icon-maskable-512.png", "./static/img/app/icon.ico", "./static/img/cover/fallback.jpg", "./static/img/cover/form.jpg", "./static/img/cover/hero-1.jpg", "./static/img/cover/hero-2.jpg", "./static/img/cover/hero-3.jpg", "./static/img/cover/hero-mobile.jpg", "./static/img/cover/map.jpg", "./static/img/cover/trips.jpg", "./static/js/base.js", "./static/js/desktop.js", "./static/js/mobile.js", "./static/js/sharing.js", "./static/vendor/fflate.min.js", "./static/vendor/leaflet/images/layers-2x.png", "./static/vendor/leaflet/images/layers.png", "./static/vendor/leaflet/images/marker-icon-2x.png", "./static/vendor/leaflet/images/marker-icon.png", "./static/vendor/leaflet/images/marker-shadow.png", "./static/vendor/leaflet/leaflet.css", "./static/vendor/leaflet/leaflet.js", "./index.html"];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return Promise.all(SHELL.map(function (url) {
        return cache.add(url).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
    event.waitUntil(
      caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (key) {
        return /^tj-(site|v5)/.test(key) && key !== CACHE;
      }).map(function (key) {
        return caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  var url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put("./index.html", copy); });
        }
        return response;
      }).catch(function () {
        return caches.match("./index.html").then(function (cached) {
          return cached || caches.match(event.request);
        });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(function (cached) {
      if (cached) return cached;
      return fetch(event.request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(event.request, copy); });
        }
        return response;
      }).catch(function () {
        return new Response("", { status: 503, statusText: "Offline" });
      });
    })
  );
});
