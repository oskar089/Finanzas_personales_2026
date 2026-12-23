// Orquestación de la UI de backup seguro.

const ACCEPTED_BACKUP_TYPES = new Set(['', 'application/json', 'application/octet-stream']);

function createCloudSync(dependencies = {}) {
    const getDocument = () => dependencies.document || document;
    const getStorage = dependencies.storage || (() => window.storage);
    const getToast = dependencies.toast || (() => window.toast);
    const getModal = dependencies.modal || (() => {
        const modalEl = getDocument().getElementById('importConfirmModal');
        return window.bootstrap?.Modal?.getOrCreateInstance(modalEl);
    });
    const reload = dependencies.reload || (() => window.location.reload());

    function showError(message) {
        getToast()?.showError(message);
    }

    function backupFilename() {
        const now = new Date();
        const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
        return `finanzas-backup-${date}.fpkg`;
    }

    function isBackupFile(file) {
        return !!file
            && typeof file.name === 'string'
            && file.name.toLowerCase().endsWith('.fpkg')
            && ACCEPTED_BACKUP_TYPES.has(file.type || '');
    }

    function isCandidateBundle(bundle) {
        return !!bundle
            && typeof bundle === 'object'
            && !Array.isArray(bundle)
            && bundle.version === 1
            && bundle.cryptoMeta
            && typeof bundle.cryptoMeta === 'object'
            && bundle.stores
            && typeof bundle.stores === 'object'
            && !Array.isArray(bundle.stores);
    }

    function readFileAsText(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error || new Error('Falló la lectura del archivo.'));
            reader.readAsText(file);
        });
    }

    function disableInteractiveControls() {
        getDocument().querySelectorAll('button, input, select, textarea').forEach((control) => {
            control.disabled = true;
        });
    }

    function setImportLock(message, canReload) {
        const page = getDocument();
        disableInteractiveControls();
        page.body.setAttribute('aria-busy', 'true');

        // La estructura del overlay vive en index.html; acá solo se muestra y se rellena.
        const overlay = page.getElementById('backupImportLock');
        page.getElementById('backupImportLockTitle').textContent = canReload ? '🔒 Falló la importación del backup' : '🔒 Restaurando backup';
        page.getElementById('backupImportLockDetail').textContent = message;
        const reloadButton = page.getElementById('backupImportReload');
        reloadButton.classList.toggle('d-none', !canReload);
        // disableInteractiveControls() también deshabilitó este botón: se reactiva a propósito.
        reloadButton.disabled = false;
        reloadButton.onclick = reload;
        overlay.classList.remove('d-none');
        overlay.classList.add('d-flex');
    }

    async function downloadPackage() {
        try {
            const bundle = await getStorage().exportAll();
            const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const anchor = getDocument().createElement('a');
            anchor.href = url;
            anchor.download = backupFilename();
            getDocument().body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
            return { ok: true };
        } catch {
            showError('No se pudo crear el archivo de backup.');
            return { ok: false };
        }
    }

    // Evita dos verificaciones/importaciones simultáneas (la derivación de la clave tarda
    // varios segundos y el botón sigue activo hasta que se bloquea la UI).
    let importInFlight = false;

    async function confirmImport(bundle) {
        if (importInFlight) return { ok: false, busy: true };
        importInFlight = true;
        try {
            return await runConfirmedImport(bundle);
        } finally {
            importInFlight = false;
        }
    }

    async function runConfirmedImport(bundle) {
        const page = getDocument();
        const passphraseInput = page.getElementById('importPassphrase');
        const errorEl = page.getElementById('importError');
        let passphrase = passphraseInput.value;

        if (!passphrase) {
            errorEl.textContent = 'Ingresá la contraseña del backup.';
            return { ok: false };
        }

        // Verificar antes de bloquear: una contraseña equivocada se corrige
        // en el mismo modal, sin recargar ni perder la sesión.
        let verified = false;
        try {
            verified = await getStorage().verifyBackupPassphrase(bundle, passphrase);
        } catch {
            verified = false;
        }
        if (!verified) {
            passphraseInput.value = '';
            passphrase = '';
            errorEl.textContent = 'Contraseña incorrecta o backup dañado. Probá de nuevo.';
            return { ok: false };
        }

        passphraseInput.value = '';
        getModal()?.hide();
        setImportLock('Restaurando backup. Esperá un momento.', false);

        try {
            const result = await getStorage().importAll(bundle, passphrase);
            if (!result || !result.ok) {
                setImportLock('Falló la importación del backup. Recargá y desbloqueá antes de continuar.', true);
                showError('Falló la importación del backup. Recargá y desbloqueá antes de continuar.');
                return { ok: false };
            }

            setImportLock('Backup restaurado. Recargando...', false);
            getToast()?.showSuccess('Backup restaurado. Recargando...');
            reload();
            return { ok: true };
        } catch {
            setImportLock('Falló la importación del backup. Recargá y desbloqueá antes de continuar.', true);
            showError('Falló la importación del backup. Recargá y desbloqueá antes de continuar.');
            return { ok: false };
        } finally {
            passphrase = '';
        }
    }

    function showImportConfirmation(bundle) {
        const page = getDocument();
        const list = page.getElementById('importBundleInfo');
        const createdAt = new Date(bundle.timestamp);
        const details = [
            `Creado: ${Number.isNaN(createdAt.getTime()) ? bundle.timestamp || 'desconocido' : createdAt.toLocaleString()}`,
            `Versión de base de datos: ${bundle.dbVersion ?? 'desconocida'}`,
            `Almacenes cifrados: ${Object.keys(bundle.stores).length}`,
        ];
        list.replaceChildren(...details.map((detail) => {
            const item = page.createElement('li');
            item.textContent = detail;
            return item;
        }));
        page.getElementById('importPassphrase').value = '';
        page.getElementById('importError').textContent = '';
        function handleConfirmImportClick() {
            return confirmImport(bundle);
        }
        page.getElementById('btnConfirmImport').onclick = handleConfirmImportClick;
        getModal()?.show();
    }

    async function handlePickedFile(file) {
        if (!isBackupFile(file)) {
            showError('Elegí un archivo de backup .fpkg válido.');
            return { ok: false };
        }

        let text;
        try {
            text = await readFileAsText(file);
        } catch {
            showError('No se pudo leer el archivo de backup.');
            return { ok: false };
        }

        let bundle;
        try {
            bundle = JSON.parse(text);
        } catch {
            showError('El archivo de backup no es un JSON válido.');
            return { ok: false };
        }

        if (!isCandidateBundle(bundle)) {
            showError('El paquete de backup tiene un formato no soportado.');
            return { ok: false };
        }

        showImportConfirmation(bundle);
        return { ok: true };
    }

    async function uploadPackage() {
        const input = getDocument().getElementById('fileInputFPKG');
        if (!input) {
            showError('No se encontró el campo del archivo de backup.');
            return { ok: false };
        }

        input.value = '';
        input.click();
        return new Promise((resolve) => {
            const handleFilePicked = async (event) => {
                try {
                    resolve(await handlePickedFile(event.target.files?.[0]));
                } catch {
                    showError('No se pudo leer el archivo de backup.');
                    resolve({ ok: false });
                }
            };
            input.onchange = handleFilePicked;
        });
    }

    return { backupFilename, confirmImport, downloadPackage, handlePickedFile, isBackupFile, readFileAsText, uploadPackage };
}

const cloudSync = createCloudSync();

if (typeof window !== 'undefined') window.fpCloudSync = cloudSync;
if (typeof module !== 'undefined' && module.exports) module.exports = { ...cloudSync, createCloudSync };
