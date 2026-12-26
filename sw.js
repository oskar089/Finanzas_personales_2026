// =====================================================================
// Service Worker — Finanzas Personales 2026
// =====================================================================
// Network-first para archivos locales (siempre sirve la versión más nueva).
// Cache-first para CDN (no cambian y tienen SRI).
// =====================================================================

const CACHE_NAME = 'finanzas-v12';
// Rutas relativas: en GitHub Pages el sitio se sirve en un subpath
// (https://<user>.github.io/<repo>/), y los assets absolutos con "/" romperían.
const ASSETS = [
    './',
    './index.html',
    './styles.css',
    './app.js',
    './src/finance.js',
    './src/crypto.js',
    './src/boot.js',
    './src/family-budget-ui.js',
    './src/storage.js',
    './src/cloud-sync.js',
    './src/toast.js',
    './src/ai-providers.js',
    './src/bootstrap-ui.js',
    './manifest.json',
    './icons/icon-192x192.svg',
    './icons/icon-512x512.svg',
    './vendor/xlsx.full.min.js',
    'https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.min.css',
    'https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/js/bootstrap.bundle.min.js',
    'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js'
];

// --- Instalación: pre-cache de assets -------------------------------

function handleInstall(event) {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(ASSETS))
            .then(() => self.skipWaiting())
    );
}
self.addEventListener('install', handleInstall);

// --- Activación: limpiar caches viejos ------------------------------

function handleActivate(event) {
    event.waitUntil(
        caches.keys().then(keys =>
            Promise.all(
                keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
            )
        ).then(() => self.clients.claim())
    );
}
self.addEventListener('activate', handleActivate);

// --- Fetch: red primero en local, cache primero en CDN --------------------

function handleFetch(event) {
    const url = new URL(event.request.url);

    // Ollama API: siempre ir a la red (nunca cachear respuestas de IA)
    if (url.hostname === 'localhost' && url.port === '11434') {
        return;
    }

    // Recursos de CDN (Bootstrap, Chart.js): primero el cache
    // Nota: solo estos tienen hashes SRI en el tag script
    if (url.origin !== location.origin) {
        event.respondWith(
            caches.match(event.request)
                .then(cached => cached || fetch(event.request))
        );
        return;
    }

    // Recursos locales: primero la red (cache si no hay conexión)
    event.respondWith(
        fetch(event.request)
            .then(response => {
                // Actualizar cache solo con respuestas válidas (nunca 404/500)
                if (response.ok) {
                    const clone = response.clone();
                    caches.open(CACHE_NAME).then(cache => {
                        cache.put(event.request, clone);
                    });
                }
                return response;
            })
            .catch(() => caches.match(event.request))
    );
}
self.addEventListener('fetch', handleFetch);
