// Registro del service worker e inicialización de toasts.
// Vive en un archivo propio (no inline) para poder usar una CSP sin 'unsafe-inline' en scripts.

if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').then(reg => {
        // Chequear actualizaciones cada vez que se carga la página
        reg.update();
        // Cuando haya un nuevo SW, recargar automáticamente
        reg.addEventListener('updatefound', () => {
            const newWorker = reg.installing;
            newWorker.addEventListener('statechange', () => {
                if (newWorker.state === 'activated') {
                    window.location.reload();
                }
            });
        });
    });
}

// Inicializar container de toasts
document.addEventListener('DOMContentLoaded', () => {
    window.toast.initToastContainer();
});
