/* OSOUL web client service worker.
   Keeps the app shell available offline and keeps a local copy of property
   photos that were actually seen. Listing data itself is kept by the app in
   localStorage (app.js), so the data cache can be cleared on logout. */
var SHELL = "osoul-shell-v4";
var IMG = "osoul-img-v1";
var ASSETS = [
  "./",
  "./index.html",
  "./app.js",
  "./styles.css",
  "./manifest.webmanifest",
  "./logo.png",
  "./logo-mark.png",
  "./icon-180.png",
  "./icon-512.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(SHELL).then(function (c) {
      return c.addAll(ASSETS);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) {
          return k !== SHELL && k !== IMG;
        }).map(function (k) {
          return caches.delete(k);
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function isImage(request, url) {
  return request.destination === "image" || /\.(png|jpe?g|webp|gif)$/i.test(url.pathname);
}

function cacheFirst(request) {
  return caches.match(request).then(function (hit) {
    if (hit) return hit;
    return fetch(request).then(function (reply) {
      if (reply && (reply.ok || reply.type === "opaque")) {
        var copy = reply.clone();
        caches.open(IMG).then(function (c) {
          c.put(request, copy);
        });
      }
      return reply;
    }).catch(function () {
      return new Response("", { status: 504, statusText: "offline" });
    });
  });
}

function staleWhileRevalidate(request) {
  return caches.open(SHELL).then(function (cache) {
    return cache.match(request).then(function (hit) {
      var network = fetch(request).then(function (reply) {
        if (reply && reply.ok) cache.put(request, reply.clone());
        return reply;
      }).catch(function () {
        return hit || new Response("", { status: 504, statusText: "offline" });
      });
      return hit || network;
    });
  });
}

function networkFirstDocument(request) {
  return fetch(request).then(function (reply) {
    if (reply && reply.ok) {
      var copy = reply.clone();
      caches.open(SHELL).then(function (c) {
        c.put("./index.html", copy);
      });
    }
    return reply;
  }).catch(function () {
    return caches.match("./index.html").then(function (hit) {
      return hit || caches.match("./") || new Response("", { status: 504, statusText: "offline" });
    });
  });
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  var url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return;
  }
  if (url.origin !== self.location.origin) {
    if (isImage(request, url)) event.respondWith(cacheFirst(request));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(networkFirstDocument(request));
    return;
  }
  if (isImage(request, url)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});

/* The page asks for this on logout: role data and photos go away, the shell stays. */
self.addEventListener("message", function (event) {
  var data = event.data || {};
  if (data.type === "clear-data") {
    event.waitUntil(caches.delete(IMG));
  }
});
