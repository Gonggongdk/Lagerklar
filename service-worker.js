// Lagerklar Service Worker
// Version 1.0

const CACHE_NAME = "lagerklar-v5";

const FILES_TO_CACHE = [
    "./",
    "./index.html",
    "./modern.css",
    "./modern.js",
    "./cloud.js",
    "./manifest.json",
    "./icons/icon-192.png",
    "./icons/icon-512.png"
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

        event.respondWith(

            caches.match(
                event.request
            )
            .then(response => {

                // Return cache first

                if (response) {
                    return response;
                }

                // Otherwise fetch

                return fetch(
                    event.request
                )
                .then(networkResponse => {

                    return caches
                        .open(CACHE_NAME)
                        .then(cache => {

                            cache.put(
                                event.request,
                                networkResponse.clone()
                            );

                            return networkResponse;

                        });

                })
                .catch(() => {

                    // Offline fallback

                    if (
                        event.request.mode ===
                        "navigate"
                    ) {

                        return caches.match(
                            "./index.html"
                        );

                    }

                });

            })

        );

    }
);