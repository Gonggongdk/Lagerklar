// Forrådskammer Service Worker
// Version 1.0

const CACHE_NAME = "lagerklar-v20";

const FILES_TO_CACHE = [
    "./",
    "./index.html",
    "./modern.css?v=19",
    "./modern.js?v=19",
    "./cloud.js?v=20",
    "./manifest.json",
    "./icons/icon-192.png",
    "./icons/icon-512.png",
    "./icons/forraadskammer.svg"
];

// Install

self.addEventListener(
    "install",
    event => {

        event.waitUntil(

            caches.open(CACHE_NAME)
                .then(cache => {

                    return cache.addAll(
                        FILES_TO_CACHE
                    );

                })

        );

        self.skipWaiting();

    }
);

// Activate

self.addEventListener(
    "activate",
    event => {

        event.waitUntil(

            caches.keys()
                .then(cacheNames => {

                    return Promise.all(

                        cacheNames.map(name => {

                            if (
                                name !== CACHE_NAME
                            ) {
                                return caches.delete(name);
                            }

                        })

                    );

                })

        );

        self.clients.claim();

    }
);

// Fetch

self.addEventListener(
    "fetch",
    event => {

        if (event.request.method !== "GET") return;

        event.respondWith(
            fetch(event.request)
                .then(networkResponse => {
                    if (networkResponse && networkResponse.ok) {
                        const copy = networkResponse.clone();
                        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
                    }
                    return networkResponse;
                })
                .catch(async () => {
                    const cachedResponse = await caches.match(event.request);
                    if (cachedResponse) return cachedResponse;

                    if (event.request.mode === "navigate") {
                        return caches.match("./index.html");
                    }

                    return new Response("Offline", {
                        status: 503,
                        headers: { "Content-Type": "text/plain" }
                    });
                })
        );

    }
);