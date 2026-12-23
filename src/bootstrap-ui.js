// Registro del service worker e inicialización de toasts.
// Vive en un archivo propio (no inline) para poder usar una CSP sin 'unsafe-inline' en scripts.

function registerServiceWorker() {
    // Solo hay "actualización" si ya había un SW controlando la página: en la
    // primera instalación no se avisa (evita molestar mientras se escribe la contraseña).
    const hadController = !!navigator.serviceWorker.controller;

    function handleWorkerStateChange(event) {
        if (event.target.state === 'activated') {
            window.toast.showInfo('Hay una versión nueva. Recargá la página para actualizar.');
        }
    }

    function handleUpdateFound(reg) {
        const newWorker = reg.installing;
        if (!newWorker || !hadController) return;
        newWorker.addEventListener('statechange', handleWorkerStateChange);
    }

    function handleRegistered(reg) {
        reg.update();
        function handleRegUpdateFound() {
            handleUpdateFound(reg);
        }
        reg.addEventListener('updatefound', handleRegUpdateFound);
    }

    function handleRegisterError(err) {
        console.warn('No se pudo registrar el service worker:', err);
    }

    navigator.serviceWorker.register('./sw.js').then(handleRegistered).catch(handleRegisterError);
}

if ('serviceWorker' in navigator) {
    registerServiceWorker();
}

// Inicializar container de toasts
function handleToastReady() {
    window.toast.initToastContainer();
}
document.addEventListener('DOMContentLoaded', handleToastReady);
