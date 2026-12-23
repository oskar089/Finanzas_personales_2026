import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const VALID_BUNDLE = {
    version: 1,
    dbVersion: 7,
    timestamp: '2026-09-04T20:30:00.000Z',
    cryptoMeta: { id: 'meta' },
    stores: { entries: [] },
};

function createFile({ name = 'finanzas-backup.fpkg', type = 'application/json', text = JSON.stringify(VALID_BUNDLE) } = {}) {
    return { name, type, text };
}

function createDeferred() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
}

class FakeFileReader {
    readAsText(file) {
        if (file.text instanceof Error) {
            this.error = file.text;
            this.onerror();
            return;
        }
        this.result = file.text;
        this.onload();
    }
}

describe('secure backup UI orchestration', () => {
    let cloudSync;
    let storage;
    let toast;
    let reload;
    let modal;

    beforeEach(async () => {
        vi.resetModules();
        vi.stubGlobal('FileReader', FakeFileReader);
        document.body.innerHTML = `
            <input id="fileInputFPKG" type="file">
            <button id="writeControl">Save</button>
            <div id="importConfirmModal"></div>
            <ul id="importBundleInfo"></ul>
            <input id="importPassphrase" type="password">
            <div id="importError"></div>
            <button id="btnConfirmImport">Import</button>
            <div id="backupImportLock" class="d-none">
                <h2 id="backupImportLockTitle"></h2>
                <p id="backupImportLockDetail"></p>
                <button id="backupImportReload" class="d-none">Recargar y desbloquear</button>
            </div>
        `;
        storage = {
            exportAll: vi.fn().mockResolvedValue(VALID_BUNDLE),
            importAll: vi.fn().mockResolvedValue({ ok: true, errors: [] }),
            verifyBackupPassphrase: vi.fn().mockResolvedValue(true),
        };
        toast = { showError: vi.fn(), showSuccess: vi.fn() };
        reload = vi.fn();
        modal = { show: vi.fn(), hide: vi.fn() };

        const module = await import('./cloud-sync.js');
        cloudSync = module.createCloudSync({
            document,
            storage: () => storage,
            toast: () => toast,
            modal: () => modal,
            reload,
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        document.body.innerHTML = '';
    });

    it('reports export failures without leaking the underlying error', async () => {
        storage.exportAll.mockRejectedValue(new Error('storage internals'));

        await expect(cloudSync.downloadPackage()).resolves.toEqual({ ok: false });

        expect(toast.showError).toHaveBeenCalledWith('No se pudo crear el archivo de backup.');
    });

    it.each([
        ['a.txt', 'application/json'],
        ['a.fpkg', 'image/png'],
    ])('rejects an unsupported backup file type: %s', async (name, type) => {
        const result = await cloudSync.handlePickedFile(createFile({ name, type }));

        expect(result).toEqual({ ok: false });
        expect(toast.showError).toHaveBeenCalledWith('Elegí un archivo de backup .fpkg válido.');
        expect(storage.importAll).not.toHaveBeenCalled();
    });

    it('reports JSON parsing failures without opening the confirmation modal', async () => {
        const result = await cloudSync.handlePickedFile(createFile({ text: 'not valid JSON' }));

        expect(result).toEqual({ ok: false });
        expect(toast.showError).toHaveBeenCalledWith('El archivo de backup no es un JSON válido.');
        expect(modal.show).not.toHaveBeenCalled();
    });

    it('reports file read failures without opening the confirmation modal', async () => {
        const result = await cloudSync.handlePickedFile(createFile({ text: new Error('read failed') }));

        expect(result).toEqual({ ok: false });
        expect(toast.showError).toHaveBeenCalledWith('No se pudo leer el archivo de backup.');
        expect(modal.show).not.toHaveBeenCalled();
    });

    it('forwards the explicitly-entered passphrase and clears it before import', async () => {
        await cloudSync.handlePickedFile(createFile());
        document.getElementById('importPassphrase').value = 'backup passphrase';
        storage.importAll.mockImplementation(async (_bundle, passphrase) => {
            expect(passphrase).toBe('backup passphrase');
            expect(document.getElementById('importPassphrase').value).toBe('');
            return { ok: true, errors: [] };
        });

        await document.getElementById('btnConfirmImport').onclick();

        expect(storage.importAll).toHaveBeenCalledWith(VALID_BUNDLE, 'backup passphrase');
        expect(reload).toHaveBeenCalledOnce();
    });

    it('keeps the app usable and the modal open when the backup passphrase is wrong', async () => {
        await cloudSync.handlePickedFile(createFile());
        document.getElementById('importPassphrase').value = 'wrong passphrase';
        storage.verifyBackupPassphrase.mockResolvedValue(false);

        const result = await document.getElementById('btnConfirmImport').onclick();

        expect(result).toEqual({ ok: false });
        expect(storage.verifyBackupPassphrase).toHaveBeenCalledWith(VALID_BUNDLE, 'wrong passphrase');
        expect(storage.importAll).not.toHaveBeenCalled();
        expect(modal.hide).not.toHaveBeenCalled();
        expect(document.getElementById('backupImportLock').classList.contains('d-none')).toBe(true);
        expect(document.getElementById('importError').textContent).toBe('Contraseña incorrecta o backup dañado. Probá de nuevo.');
        expect(document.getElementById('importPassphrase').value).toBe('');
        expect(reload).not.toHaveBeenCalled();
    });

    it('ignores a second confirm click while the passphrase is still being verified', async () => {
        const verification = createDeferred();
        storage.verifyBackupPassphrase.mockReturnValue(verification.promise);
        await cloudSync.handlePickedFile(createFile());
        document.getElementById('importPassphrase').value = 'backup passphrase';

        const first = document.getElementById('btnConfirmImport').onclick();
        document.getElementById('importPassphrase').value = 'backup passphrase';
        const second = await document.getElementById('btnConfirmImport').onclick();

        expect(second).toEqual({ ok: false, busy: true });
        verification.resolve(true);
        await first;
        expect(storage.verifyBackupPassphrase).toHaveBeenCalledOnce();
        expect(storage.importAll).toHaveBeenCalledOnce();
    });

    it('allows confirming again after a wrong passphrase', async () => {
        await cloudSync.handlePickedFile(createFile());
        storage.verifyBackupPassphrase.mockResolvedValueOnce(false);
        document.getElementById('importPassphrase').value = 'wrong passphrase';
        await document.getElementById('btnConfirmImport').onclick();

        document.getElementById('importPassphrase').value = 'right passphrase';
        const result = await document.getElementById('btnConfirmImport').onclick();

        expect(result).toEqual({ ok: true });
        expect(storage.importAll).toHaveBeenCalledOnce();
    });

    it('does not start the import without a passphrase', async () => {
        await cloudSync.handlePickedFile(createFile());

        await document.getElementById('btnConfirmImport').onclick();

        expect(storage.importAll).not.toHaveBeenCalled();
        expect(document.getElementById('importError').textContent).toBe('Ingresá la contraseña del backup.');
    });

    it('blocks interactions before an in-progress import can alter crypto state', async () => {
        const pending = createDeferred();
        storage.importAll.mockReturnValue(pending.promise);
        await cloudSync.handlePickedFile(createFile());
        document.getElementById('importPassphrase').value = 'backup passphrase';

        const importPromise = document.getElementById('btnConfirmImport').onclick();
        // La verificación de contraseña es asíncrona: esperar a que se bloquee la UI.
        await vi.waitFor(() => expect(document.getElementById('writeControl').disabled).toBe(true));

        expect(document.getElementById('writeControl').disabled).toBe(true);
        expect(document.getElementById('backupImportLock')).not.toBeNull();
        expect(document.getElementById('backupImportLock').textContent).toContain('Restaurando backup');
        pending.resolve({ ok: false, errors: ['Backup authentication failed.'] });
        await importPromise;
    });

    it('keeps the application locked after a failed import result', async () => {
        storage.importAll.mockResolvedValue({ ok: false, errors: ['Backup authentication failed.'] });
        await cloudSync.handlePickedFile(createFile());
        document.getElementById('importPassphrase').value = 'wrong passphrase';

        await document.getElementById('btnConfirmImport').onclick();

        expect(document.getElementById('writeControl').disabled).toBe(true);
        expect(document.getElementById('backupImportLock').textContent).toContain('Recargar y desbloquear');
        expect(reload).not.toHaveBeenCalled();
        expect(toast.showError).toHaveBeenCalledWith('Falló la importación del backup. Recargá y desbloqueá antes de continuar.');
    });

    it('keeps the application locked when importAll throws', async () => {
        storage.importAll.mockRejectedValue(new Error('storage internals'));
        await cloudSync.handlePickedFile(createFile());
        document.getElementById('importPassphrase').value = 'backup passphrase';

        await document.getElementById('btnConfirmImport').onclick();

        expect(document.getElementById('writeControl').disabled).toBe(true);
        expect(document.getElementById('backupImportLock').textContent).toContain('Recargar y desbloquear');
        expect(reload).not.toHaveBeenCalled();
    });

    it('transitions immediately to a non-interactive reload state after a successful import', async () => {
        await cloudSync.handlePickedFile(createFile());
        document.getElementById('importPassphrase').value = 'backup passphrase';

        await document.getElementById('btnConfirmImport').onclick();

        expect(document.getElementById('writeControl').disabled).toBe(true);
        expect(document.getElementById('backupImportLock').textContent).toContain('Recargando');
        expect(modal.hide).toHaveBeenCalledOnce();
        expect(reload).toHaveBeenCalledOnce();
    });
});
