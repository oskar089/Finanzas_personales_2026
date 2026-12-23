// =====================================================================
// FINANZAS PERSONALES 2026 - Capa de persistencia
// =====================================================================
// Wrapper sobre IndexedDB con fallback a localStorage.
// API: load/save/clear de movimientos, presupuestos, recurrentes, categorías, ajustes,
// clave de cifrado (initKey, changePassphrase, wipeAll) y backups (exportAll, importAll).
// =====================================================================

const DB_NAME = 'finanzas_personales_2026';
const DB_VERSION = 7; // v3: añadido store recurring | v4: añadido store customCategories | v5: añadido store aiSettings | v6: añadido store settings | v7: añadido store cryptoMeta
const STORE_NAME = 'entries';
const BUDGETS_STORE = 'budgets';
const RECURRING_STORE = 'recurring';
const CUSTOM_CATEGORIES_STORE = 'customCategories';
const AI_SETTINGS_STORE = 'aiSettings';
const SETTINGS_STORE = 'settings';
const CRYPTO_META_STORE = 'cryptoMeta';
const LS_CRYPTO_META_KEY = 'finanzas:crypto-meta:v1';
const ENC_KEY = '__enc__'; // clave fija del envelope para stores con keyPath (no active)
const LS_KEY = 'finanzas:gastos:v1';
const LS_BUDGETS_KEY = 'finanzas:budgets:v1';
const LS_RECURRING_KEY = 'finanzas:recurring:v1';
const LS_CUSTOM_CATEGORIES_KEY = 'finanzas:custom-categories:v1';
const LS_AI_SETTINGS_KEY = 'finanzas:ai-settings:v1';
const LS_SETTINGS_KEY = 'finanzas:settings:v1';
const LS_MIGRATED_KEY = 'finanzas:migrated';
const LS_RECOVERY_WARNED_KEY = 'finanzas:recovery-warned';
const FALLBACK_AUTHORITY_FIELD = '__fallbackAuthority';
const FALLBACK_AUTHORITY_VERSION = 1;
const FALLBACK_DELETION_FIELD = '__fallbackDeletion';

// crypto.js carga ANTES que storage.js en index.html (contrato de orden).
// En tests (Node) resolvemos ambos módulos vía require.
const fpCrypto = (typeof window !== 'undefined' && window.fpCrypto)
    ? window.fpCrypto
    : (typeof require === 'function' ? require('./crypto.js') : null);

// --- Helpers de envelope -----------------------------------------------------

function isEnvelope(v) {
    return !!v && typeof v === 'object' && v.v === 1 && typeof v.alg === 'string'
        && typeof v.iv === 'string' && typeof v.ct === 'string';
}

class EncryptedStorageReadError extends Error {
    constructor(store) {
        super('No se pudieron verificar los datos cifrados.');
        this.name = 'EncryptedStorageReadError';
        this.store = store;
    }
}

// Fail-closed genérico de LECTURA: se lanza ante cualquier fallo inesperado al
// leer IDB (no solo cuando el cifrado falla). El boot lo interpreta como
// bloqueante para nunca arrancar vacío y sobreescribir datos buenos.
class StorageReadError extends Error {
    constructor(message, options) {
        super(message, options);
        this.name = 'StorageReadError';
    }
}

function wrapStorageReadError(err) {
    if (!err) return new StorageReadError('No se pudieron leer los datos guardados.');
    if (err.name === 'EncryptedStorageReadError'
        || err.name === 'StorageReadError'
        || err.name === 'MigrationVerifyError') return err;
    return new StorageReadError('No se pudieron leer los datos guardados.', { cause: err });
}

async function decryptEncryptedPayload(store, envelope) {
    try {
        return await fpCrypto.decryptPayload(store, envelope);
    } catch {
        throw new EncryptedStorageReadError(store);
    }
}

function isObjectRecord(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Valida el schema PLANO (no-envelope) de un store antes de re-encriptarlo
// durante una migración: las claves LS con JSON válido pero estructura
// incorrecta son corrupción, no datos migrables.
function assertPlainSchemaValid(aad, parsed) {
    if (aad === STORE_NAME || aad === RECURRING_STORE || aad === CUSTOM_CATEGORIES_STORE) {
        if (!Array.isArray(parsed)) throw new StorageReadError();
        return;
    }
    if (!isObjectRecord(parsed)) throw new StorageReadError();
}

function assertKeyReady() {
    if (!fpCrypto || !fpCrypto.isEncryptionReady()) {
        throw new Error('Cifrado no inicializado: llamá storage.initKey(passphrase) primero.');
    }
}

// Los stores keyPath usan la clave fija '__enc__'; aiSettings/settings usan 'active'.
// Cada store tiene distinto campo de clave primaria (entries/recurring/... = 'id',
// budgets = 'categoria', customCategories = 'nombre'), así que el envelope debe
// portar el keyField correcto o el put de IDB falla (missing key).
const STORE_KEY_FIELD = {
    [STORE_NAME]: 'id',
    [BUDGETS_STORE]: 'categoria',
    [RECURRING_STORE]: 'id',
    [CUSTOM_CATEGORIES_STORE]: 'nombre',
    [AI_SETTINGS_STORE]: 'id',
    [SETTINGS_STORE]: 'id',
};

function storeKeyFor(store) {
    return (store === AI_SETTINGS_STORE || store === SETTINGS_STORE) ? 'active' : ENC_KEY;
}

function envelopeRecord(store, env) {
    const keyField = STORE_KEY_FIELD[store] || 'id';
    return { [keyField]: storeKeyFor(store), ...env };
}

// Cifra el payload una sola vez y devuelve el registro-envelope listo para persistir.
// Reutilizado por el dual-write (IDB + LS) para que ambos espejos sean BYTE-idénticos.
async function encryptAndRecord(store, payload) {
    assertKeyReady();
    const env = await fpCrypto.encryptPayload(store, payload);
    return envelopeRecord(store, env);
}

// --- Detección de soporte -------------------------------------------

function isIDBAvailable() {
    try {
        return typeof indexedDB !== 'undefined' && indexedDB !== null;
    } catch {
        return false;
    }
}

// --- IndexedDB helpers -----------------------------------------------

function openDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        function handleUpgradeNeeded(event) {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(BUDGETS_STORE)) {
                db.createObjectStore(BUDGETS_STORE, { keyPath: 'categoria' });
            }
            if (!db.objectStoreNames.contains(RECURRING_STORE)) {
                db.createObjectStore(RECURRING_STORE, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(CUSTOM_CATEGORIES_STORE)) {
                db.createObjectStore(CUSTOM_CATEGORIES_STORE, { keyPath: 'nombre' });
            }
            if (!db.objectStoreNames.contains(AI_SETTINGS_STORE)) {
                db.createObjectStore(AI_SETTINGS_STORE, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(SETTINGS_STORE)) {
                db.createObjectStore(SETTINGS_STORE, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(CRYPTO_META_STORE)) {
                db.createObjectStore(CRYPTO_META_STORE, { keyPath: 'id' });
            }
        }
        request.onupgradeneeded = handleUpgradeNeeded;

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function idbGetAll(db) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const request = store.getAll();
        request.onsuccess = async () => {
            const rows = request.result;
            if (rows.length === 1 && isEnvelope(rows[0])) {
                // Envelope de almacén: descifrar payload completo (DE11)
                try {
                    const payload = await decryptEncryptedPayload(STORE_NAME, rows[0]);
                    if (!Array.isArray(payload)) throw new EncryptedStorageReadError(STORE_NAME);
                    resolve(payload);
                } catch (err) {
                    reject(err);
                }
                return;
            }
            resolve(rows); // vacío o plaintext legacy pre-migración
        };
        request.onerror = () => reject(request.error);
    });
}

function idbClear(db) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const request = store.clear();
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

async function idbReplaceAll(db, storeName, payload) {
    const record = payload.length > 0 ? await encryptAndRecord(storeName, payload) : null;
    await idbReplaceAllRaw(db, storeName, record);
}

function idbReplaceAllRaw(db, storeName, record) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new DOMException('Se abortó el reemplazo en IndexedDB', 'AbortError'));

        try {
            const store = tx.objectStore(storeName);
            store.clear();
            if (record) store.put(record);
        } catch (err) {
            try { tx.abort(); } catch { /* La transacción ya estaba abortada. */ }
            reject(err);
        }
    });
}

// --- Helpers de presupuestos ----------------------------------------------------

function idbGetAllBudgets(db) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(BUDGETS_STORE, 'readonly');
        const store = tx.objectStore(BUDGETS_STORE);
        const request = store.getAll();
        request.onsuccess = async () => {
            const rows = request.result;
            if (rows.length === 1 && isEnvelope(rows[0])) {
                try {
                    const payload = await decryptEncryptedPayload(BUDGETS_STORE, rows[0]);
                    if (!Array.isArray(payload)) throw new EncryptedStorageReadError(BUDGETS_STORE);
                    resolve(payload);
                } catch (err) {
                    reject(err);
                }
                return;
            }
            resolve(rows);
        };
        request.onerror = () => reject(request.error);
    });
}

// --- Helpers de recurrentes -------------------------------------------------

function idbGetAllRecurring(db) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(RECURRING_STORE, 'readonly');
        const store = tx.objectStore(RECURRING_STORE);
        const request = store.getAll();
        request.onsuccess = async () => {
            const rows = request.result;
            if (rows.length === 1 && isEnvelope(rows[0])) {
                try {
                    const payload = await decryptEncryptedPayload(RECURRING_STORE, rows[0]);
                    if (!Array.isArray(payload)) throw new EncryptedStorageReadError(RECURRING_STORE);
                    resolve(payload);
                } catch (err) {
                    reject(err);
                }
                return;
            }
            resolve(rows);
        };
        request.onerror = () => reject(request.error);
    });
}

// --- Helpers de categorías personalizadas -----------------------------------------

function idbGetAllCustomCategories(db) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(CUSTOM_CATEGORIES_STORE, 'readonly');
        const store = tx.objectStore(CUSTOM_CATEGORIES_STORE);
        const request = store.getAll();
        request.onsuccess = async () => {
            const rows = request.result;
            if (rows.length === 1 && isEnvelope(rows[0])) {
                try {
                    const payload = await decryptEncryptedPayload(CUSTOM_CATEGORIES_STORE, rows[0]);
                    if (!Array.isArray(payload)) throw new EncryptedStorageReadError(CUSTOM_CATEGORIES_STORE);
                    resolve(payload);
                } catch (err) {
                    reject(err);
                }
                return;
            }
            resolve(rows);
        };
        request.onerror = () => reject(request.error);
    });
}

// --- Helpers de ajustes de IA -----------------------------------------------

async function idbGetAiSettings(db) {
    const rec = await idbGetRaw(db, AI_SETTINGS_STORE, 'active');
    if (rec && isEnvelope(rec)) {
        const payload = await decryptEncryptedPayload(AI_SETTINGS_STORE, rec);
        if (payload === null) return null;
        if (!isObjectRecord(payload)) throw new EncryptedStorageReadError(AI_SETTINGS_STORE);
        return payload;
    }
    return rec || null; // legacy plaintext (pre-v7) o ausente
}

async function idbPutAiSettings(db, settings) {
    assertKeyReady();
    const env = await fpCrypto.encryptPayload(AI_SETTINGS_STORE, settings);
    await idbPutRaw(db, AI_SETTINGS_STORE, envelopeRecord(AI_SETTINGS_STORE, env));
}

// --- Helpers de ajustes de moneda -----------------------------------------

async function idbGetSettings(db) {
    const rec = await idbGetRaw(db, SETTINGS_STORE, 'active');
    if (rec && isEnvelope(rec)) {
        const payload = await decryptEncryptedPayload(SETTINGS_STORE, rec);
        if (payload === null) return null;
        if (!isObjectRecord(payload)) throw new EncryptedStorageReadError(SETTINGS_STORE);
        return payload;
    }
    return rec || null; // legacy plaintext (pre-v7) o ausente
}

async function idbPutSettings(db, settings) {
    assertKeyReady();
    const env = await fpCrypto.encryptPayload(SETTINGS_STORE, settings);
    await idbPutRaw(db, SETTINGS_STORE, envelopeRecord(SETTINGS_STORE, env));
}

// --- localStorage fallback -------------------------------------------

async function lsLoad() {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        // Corrupción ≠ ausencia: la clave EXISTE pero es ilegible. Devolver []
        // permitiría que el próximo save sobreescriba el dato bueno.
        throw new StorageReadError();
    }
    if (isFallbackDeletion(parsed)) return [];
    if (isEnvelope(parsed)) {
        const plain = await decryptEncryptedPayload(STORE_NAME, parsed);
        if (!Array.isArray(plain)) throw new EncryptedStorageReadError(STORE_NAME);
        return plain;
    }
    // JSON válido pero estructuralmente corrupto para este store: la clave EXISTE
    // con datos que no son lo que esperamos. No es ausencia — es corrupción.
    if (!Array.isArray(parsed)) throw new StorageReadError();
    return parsed;
}

async function lsSave(entries, { fallbackAuthority = false } = {}) {
    assertKeyReady();
    const env = await fpCrypto.encryptPayload(STORE_NAME, entries);
    const record = envelopeRecord(STORE_NAME, env);
    localStorage.setItem(LS_KEY, JSON.stringify(fallbackAuthority ? markFallbackAuthority(record) : record));
}

function lsClear({ fallbackAuthority = false } = {}) {
    if (fallbackAuthority) {
        localStorage.setItem(LS_KEY, JSON.stringify(fallbackDeletionRecord()));
        return;
    }
    localStorage.removeItem(LS_KEY);
}

async function lsLoadBudgets() {
    const raw = localStorage.getItem(LS_BUDGETS_KEY);
    if (!raw) return {};
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new StorageReadError();
    }
    if (isFallbackDeletion(parsed)) return {};
    if (isEnvelope(parsed)) {
        const plain = await decryptEncryptedPayload(BUDGETS_STORE, parsed);
        if (!isObjectRecord(plain)) throw new EncryptedStorageReadError(BUDGETS_STORE);
        return plain;
    }
    if (!isObjectRecord(parsed)) throw new StorageReadError();
    return parsed;
}

async function lsSaveBudgets(budgets, { fallbackAuthority = false } = {}) {
    assertKeyReady();
    const env = await fpCrypto.encryptPayload(BUDGETS_STORE, budgets);
    const record = envelopeRecord(BUDGETS_STORE, env);
    localStorage.setItem(LS_BUDGETS_KEY, JSON.stringify(fallbackAuthority ? markFallbackAuthority(record) : record));
}

async function lsLoadRecurring() {
    const raw = localStorage.getItem(LS_RECURRING_KEY);
    if (!raw) return [];
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new StorageReadError();
    }
    if (isFallbackDeletion(parsed)) return [];
    if (isEnvelope(parsed)) {
        const plain = await decryptEncryptedPayload(RECURRING_STORE, parsed);
        if (!Array.isArray(plain)) throw new EncryptedStorageReadError(RECURRING_STORE);
        return plain;
    }
    if (!Array.isArray(parsed)) throw new StorageReadError();
    return parsed;
}

async function lsSaveRecurring(recurring, { fallbackAuthority = false } = {}) {
    assertKeyReady();
    const env = await fpCrypto.encryptPayload(RECURRING_STORE, recurring);
    const record = envelopeRecord(RECURRING_STORE, env);
    localStorage.setItem(LS_RECURRING_KEY, JSON.stringify(fallbackAuthority ? markFallbackAuthority(record) : record));
}

async function lsLoadCustomCategories() {
    const raw = localStorage.getItem(LS_CUSTOM_CATEGORIES_KEY);
    if (!raw) return [];
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new StorageReadError();
    }
    if (isFallbackDeletion(parsed)) return [];
    if (isEnvelope(parsed)) {
        const plain = await decryptEncryptedPayload(CUSTOM_CATEGORIES_STORE, parsed);
        if (!Array.isArray(plain)) throw new EncryptedStorageReadError(CUSTOM_CATEGORIES_STORE);
        return plain;
    }
    if (!Array.isArray(parsed)) throw new StorageReadError();
    return parsed;
}

async function lsSaveCustomCategories(categories, { fallbackAuthority = false } = {}) {
    assertKeyReady();
    const env = await fpCrypto.encryptPayload(CUSTOM_CATEGORIES_STORE, categories);
    const record = envelopeRecord(CUSTOM_CATEGORIES_STORE, env);
    localStorage.setItem(LS_CUSTOM_CATEGORIES_KEY, JSON.stringify(fallbackAuthority ? markFallbackAuthority(record) : record));
}

async function lsLoadAiSettings() {
    const raw = localStorage.getItem(LS_AI_SETTINGS_KEY);
    if (!raw) return null;
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new StorageReadError();
    }
    if (isFallbackDeletion(parsed)) return null;
    if (isEnvelope(parsed)) {
        const plain = await decryptEncryptedPayload(AI_SETTINGS_STORE, parsed);
        if (plain === null) return null;
        if (!isObjectRecord(plain)) throw new EncryptedStorageReadError(AI_SETTINGS_STORE);
        return plain;
    }
    if (!isObjectRecord(parsed)) throw new StorageReadError();
    return parsed;
}

async function lsSaveAiSettings(settings, { fallbackAuthority = false } = {}) {
    assertKeyReady();
    const env = await fpCrypto.encryptPayload(AI_SETTINGS_STORE, settings);
    const record = envelopeRecord(AI_SETTINGS_STORE, env);
    localStorage.setItem(LS_AI_SETTINGS_KEY, JSON.stringify(fallbackAuthority ? markFallbackAuthority(record) : record));
}

async function lsLoadSettings() {
    const raw = localStorage.getItem(LS_SETTINGS_KEY);
    if (!raw) return null;
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new StorageReadError();
    }
    if (isFallbackDeletion(parsed)) return null;
    if (isEnvelope(parsed)) {
        const plain = await decryptEncryptedPayload(SETTINGS_STORE, parsed);
        if (plain === null) return null;
        if (!isObjectRecord(plain)) throw new EncryptedStorageReadError(SETTINGS_STORE);
        return plain;
    }
    if (!isObjectRecord(parsed)) throw new StorageReadError();
    return parsed;
}

async function lsSaveSettings(settings, { fallbackAuthority = false } = {}) {
    assertKeyReady();
    const env = await fpCrypto.encryptPayload(SETTINGS_STORE, settings);
    const record = envelopeRecord(SETTINGS_STORE, env);
    localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(fallbackAuthority ? markFallbackAuthority(record) : record));
}

async function reconcileFallbackAuthority(db, store, lsKey, loadFallback, writeIdb, { clearMirror = false } = {}) {
    const record = fallbackAuthorityRecord(lsKey);
    if (!record) return false;

    if (isFallbackDeletion(record)) {
        await idbReplaceAllRaw(db, store, null);
    } else {
        const payload = await loadFallback();
        await writeIdb(payload);
    }

    // El marcador se elimina solo después de completarse la transacción IDB. Si esta
    // operación de localStorage falla, reintentar el mismo envelope autoritativo es seguro.
    if (clearMirror) {
        localStorage.removeItem(lsKey);
    } else {
        const { [FALLBACK_AUTHORITY_FIELD]: _authority, ...mirror } = record;
        localStorage.setItem(lsKey, JSON.stringify(mirror));
    }
    return true;
}

// --- Migración localStorage → IndexedDB (legacy v6) ----------------------------
// Restaura formato v6: records individuales con sus propios IDs (no envelope).
// migrateEncryption() luego leerá todo, cifrará el array completo, y reemplazará
// con un único envelope record (key='__enc__').

async function migrateFromLS(db) {
    const lsData = await lsLoad();
    if (lsData.length === 0) {
        localStorage.setItem(LS_MIGRATED_KEY, 'true');
        return;
    }

    // Escribir cada entry como record individual (formato v6 legacy)
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    lsData.forEach(entry => store.put(entry));
    await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });

    localStorage.setItem(LS_MIGRATED_KEY, 'true');
    // NO limpiar LS aquí: la migración es lossless. El fallback LS plaintext debe
    // sobrevivir hasta que migrateEncryption() cifre y verifique (DE12). Si el
    // cifrado falla, load() rechaza y LS sigue siendo el respaldo íntegro.
    // migrateEncryption() elimina/purga las claves LS por plan tras el verify.
}

// --- Migración v6→v7 (cifrado en reposo) -----------------------------------

// Esquema de migración por store: { store, lsKey, aad, mode }
// mode: 'fallback' = solo LS legacy (se purga), 'dual' = dual-write IDB+LS (se migra espejo)
const MIGRATION_PLAN = [
    { store: STORE_NAME, lsKey: LS_KEY, aad: STORE_NAME, mode: 'fallback' },
    { store: BUDGETS_STORE, lsKey: LS_BUDGETS_KEY, aad: BUDGETS_STORE, mode: 'fallback' },
    { store: RECURRING_STORE, lsKey: LS_RECURRING_KEY, aad: RECURRING_STORE, mode: 'fallback' },
    { store: CUSTOM_CATEGORIES_STORE, lsKey: LS_CUSTOM_CATEGORIES_KEY, aad: CUSTOM_CATEGORIES_STORE, mode: 'fallback' },
    { store: AI_SETTINGS_STORE, lsKey: LS_AI_SETTINGS_KEY, aad: AI_SETTINGS_STORE, mode: 'dual' },
    { store: SETTINGS_STORE, lsKey: LS_SETTINGS_KEY, aad: SETTINGS_STORE, mode: 'dual' },
];

// Excepción de migración para propagar fallos de verificación
class MigrationVerifyError extends Error {
    constructor(message) {
        super(message);
        this.name = 'MigrationVerifyError';
    }
}

// Helpers raw genéricos para migración (bypass del límite de cifrado)
function rawGetAll(db, storeName) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function rawPut(db, storeName, record, { replace = false } = {}) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        if (replace) store.clear();
        store.put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

function rawClear(db, storeName) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const req = tx.objectStore(storeName).clear();
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
}

// Re-escribe una clave LS legacy (plaintext) como envelope cifrado con read-back verify
// Solo para espejos dual-write (aiSettings, settings); fallback keys se purgan en su lugar
async function migrateLsKey(lsKey, aad) {
    const raw = localStorage.getItem(lsKey);
    if (!raw) return; // nada que migrar
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return; // malformed, ignorar
    }
    if (isEnvelope(parsed)) return; // ya es envelope, no tocar

    assertKeyReady();
    const env = await fpCrypto.encryptPayload(aad, parsed);
    const rec = envelopeRecord(aad, env); // usa storeKeyFor implícito via aad
    localStorage.setItem(lsKey, JSON.stringify(rec));

    // Read-back verify: descifrar y comparar byte a byte con el original
    const decrypted = await fpCrypto.decryptPayload(aad, rec);
    const origStr = JSON.stringify(parsed);
    const decStr = JSON.stringify(decrypted);
    if (origStr !== decStr) {
        throw new MigrationVerifyError(`Falló la verificación de migrateLsKey para ${lsKey}`);
    }
}

// Migración principal v6→v7: cifra todos los stores legacy y purga claves fallback
async function migrateEncryption(db) {
    for (const plan of MIGRATION_PLAN) {
        const { store, lsKey, aad, mode } = plan;

        // Un marcador de fallback indica que LS tiene una escritura más nueva. Su load
        // propietario la reconcilia antes de que una migración inspeccione o purgue este store.
        if (fallbackAuthorityRecord(lsKey)) continue;

        // Leer estado raw actual (sin descifrar)
        const rows = await rawGetAll(db, store);

        // Saltar si ya está migrado (vacío o ya envelope)
        const hasEnvelope = rows.some(r => isEnvelope(r));
        if (rows.length === 0 || hasEnvelope) {
            // En modo dual, aun así migramos el espejo LS si existe
            if (mode === 'dual') {
                await migrateLsKey(lsKey, aad);
            }
            continue;
        }

        // Hay datos legacy plaintext: cifrar payload completo
        assertKeyReady();
        const payload = rows; // array completo para stores keyPath, objeto para key='active'
        const env = await fpCrypto.encryptPayload(aad, payload);
        const rec = envelopeRecord(store, env);

        // Escribir el cifrado y verificar antes de purgar (verificar-antes-de-purgar)
        await rawPut(db, store, rec);

        // Verificar: read-back y comparar JSON serializado
        const back = await rawGetAll(db, store);
        const backEnv = back.find(r => isEnvelope(r));
        if (!backEnv || JSON.stringify(backEnv) !== JSON.stringify(rec)) {
            throw new MigrationVerifyError(`Falló la verificación de la migración del store ${store}`);
        }

        // Reemplazar atómicamente las filas legacy por el envelope verificado.
        await rawPut(db, store, rec, { replace: true });

        // Modo dual: migrar espejo LS (read-back verify incluido en migrateLsKey)
        if (mode === 'dual') {
            await migrateLsKey(lsKey, aad);
        } else {
            // Modo fallback: purgar clave LS legacy
            localStorage.removeItem(lsKey);
        }
    }
}

// Migración de claves LS cuando IDB no está disponible (DE12-LS + DE15)
// Llama desde: (1) load() catch path ANTES de fallback reads, (2) migrateEncryption() defensivo
async function migrateLsKeysWhenIdbDown() {
    for (const plan of MIGRATION_PLAN) {
        const { lsKey, aad, mode } = plan;
        const raw = localStorage.getItem(lsKey);
        if (!raw) continue;
        let parsed;
        try {
            parsed = JSON.parse(raw);
        } catch {
            continue;
        }
        if (isFallbackDeletion(parsed)) continue;
        if (isEnvelope(parsed)) continue; // ya migrado

        // Corrupción estructural: la clave EXISTE con JSON válido pero schema
        // incorrecto para su store. No migrar ni re-encriptar basura: eso la
        // persistiría enmascarada como envelope y luego fallaría confuso al leer.
        assertPlainSchemaValid(aad, parsed);

        // Cifrar in-place con read-back verify
        assertKeyReady();
        const env = await fpCrypto.encryptPayload(aad, parsed);
        const rec = envelopeRecord(aad, env);
        localStorage.setItem(lsKey, JSON.stringify(rec));

        // Verificar
        const decrypted = await fpCrypto.decryptPayload(aad, rec);
        if (JSON.stringify(decrypted) !== JSON.stringify(parsed)) {
            throw new MigrationVerifyError(`Falló la verificación de migrateLsKeysWhenIdbDown para ${lsKey}`);
        }
    }
}

// --- API del material de clave (DB v7 cryptoMeta + espejo LS) -----------------------

async function idbGetCryptoMeta() {
    if (!isIDBAvailable()) return null;
    const db = await openDB();
    try {
        const rows = await rawGetAll(db, CRYPTO_META_STORE);
        return rows.find(r => r.id === 'meta') || null;
    } finally {
        db.close();
    }
}

async function idbPutCryptoMeta(meta) {
    const db = await openDB();
    try {
        await idbPutRaw(db, CRYPTO_META_STORE, { id: 'meta', ...meta });
    } finally {
        db.close();
    }
}

function lsLoadCryptoMeta() {
    const raw = localStorage.getItem(LS_CRYPTO_META_KEY);
    if (!raw) return null;
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        // Clave EXISTE pero es ilegible: corrupción ≠ ausencia.
        throw new StorageReadError();
    }
    if (!isObjectRecord(parsed) || parsed.id !== 'meta') throw new StorageReadError();
    return parsed;
}

function lsSaveCryptoMeta(meta) {
    localStorage.setItem(LS_CRYPTO_META_KEY, JSON.stringify({ id: 'meta', ...meta }));
}

// ¿Hay datos cifrados en cualquier store? Guarda contra meta ausente + ciphertext.
async function hasEncryptedData() {
    if (!isIDBAvailable()) {
        for (const key of [LS_KEY, LS_BUDGETS_KEY, LS_RECURRING_KEY, LS_CUSTOM_CATEGORIES_KEY, LS_AI_SETTINGS_KEY, LS_SETTINGS_KEY]) {
            const raw = localStorage.getItem(key);
            if (raw) {
                try {
                    if (isEnvelope(JSON.parse(raw))) return true;
                } catch { /* ignorar malformed */ }
            }
        }
        return false;
    }
    const db = await openDB();
    try {
        for (const store of [STORE_NAME, BUDGETS_STORE, RECURRING_STORE, CUSTOM_CATEGORIES_STORE, AI_SETTINGS_STORE, SETTINGS_STORE]) {
            const rows = await rawGetAll(db, store);
            if (rows.some(isEnvelope)) return true;
        }
        return false;
    } finally {
        db.close();
    }
}

async function initKey(passphrase) {
    if (fpCrypto.isEncryptionReady()) return true; // ya resuelta en este arranque
    const meta = (await idbGetCryptoMeta()) || lsLoadCryptoMeta();
    if (!meta && (await hasEncryptedData())) {
        // ciphertext sin clave: rehusar, nunca re-envolver en silencio (corrompería todo)
        throw new Error('Faltan los materiales de clave para datos cifrados existentes.');
    }
    const result = await fpCrypto.init(passphrase, meta); // TooShort / WrongPassphrase / SecureContext
    await idbPutCryptoMeta(result);
    lsSaveCryptoMeta(result);
    return true;
}

async function changePassphrase(current, next) {
    const meta = await fpCrypto.changePassphrase(current, next);
    await idbPutCryptoMeta(meta);
    lsSaveCryptoMeta(meta);
}

// Reinicio destructivo (contraseña olvidada): elimina la base IndexedDB, todos los
// espejos de localStorage y el flag del aviso de recuperación. Conserva preferencias
// no sensibles (modo oscuro). Deja la app en estado "setup" para elegir otra contraseña.
function deleteDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(DB_NAME);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        // Otra pestaña mantiene la base abierta: no se puede borrar hasta cerrarla.
        request.onblocked = () => reject(new Error('Cerrá las otras pestañas de la app e intentá de nuevo.'));
    });
}

async function wipeAll() {
    if (isIDBAvailable()) await deleteDatabase();
    for (const key of [LS_KEY, LS_BUDGETS_KEY, LS_RECURRING_KEY, LS_CUSTOM_CATEGORIES_KEY, LS_AI_SETTINGS_KEY, LS_SETTINGS_KEY, LS_CRYPTO_META_KEY, LS_RECOVERY_WARNED_KEY]) {
        localStorage.removeItem(key);
    }
    fpCrypto.reset();
}

async function hasEncryptionKey() {
    const m = await idbGetCryptoMeta().catch(() => null);
    return !!(m || lsLoadCryptoMeta());
}

// --- Accessores raw (bypass del límite) usados por el meta y la migración -----

function idbPutRaw(db, storeName, record) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

function idbGetRaw(db, storeName, key) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
    });
}

// --- API pública -----------------------------------------------------

async function load() {
    assertKeyReady(); // gate: sin clave resuelta no hay lectura (no fallback en claro)
    if (!isIDBAvailable()) {
        // IDB caído: migrar claves LS legacy ANTES de fallback reads (DE12-LS)
        await migrateLsKeysWhenIdbDown();
        return lsLoad();
    }

    // Solo un fallo REAL de apertura de IndexedDB cae al fallback LS. Un fallo de
    // MIGRACIÓN (p. ej. cifrado) debe RECHAZAR: la migración es lossless y aborta
    // sin purgar el plaintext legacy, nunca devolviéndolo en claro (DE12).
    let db;
    try {
        db = await openDB();
    } catch {
        // IDB no disponible de verdad: migrar claves LS y fallback
        await migrateLsKeysWhenIdbDown();
        return lsLoad();
    }

    try {
        const reconciledFallback = await reconcileFallbackAuthority(
            db,
            STORE_NAME,
            LS_KEY,
            lsLoad,
            payload => idbReplaceAll(db, STORE_NAME, payload),
            { clearMirror: true },
        );
        // ¿Necesita migración legacy localStorage→IDB?
        const migrated = localStorage.getItem(LS_MIGRATED_KEY);
        if (!migrated && !reconciledFallback) {
            await migrateFromLS(db);
        }

        // Migración v6→v7: cifrado en reposo
        await migrateEncryption(db);

        const entries = await idbGetAll(db);
        // Normalizar: entries sin `tipo` son 'expense' (backward compat)
        return entries.map(e => ({ ...e, tipo: e.tipo || 'expense' }));
    } catch (err) {
        // Fail-closed: cualquier fallo inesperado del bloque de lectura
        // (reconciliación, migración, IDB) bloquea en vez de arrancar vacío.
        // Los errores del dominio ya-semánticos se re-lanzan tal cual.
        throw wrapStorageReadError(err);
    } finally {
        db.close(); // cerrar la conexión (los stores migrados ya están persistidos)
    }
}

async function save(entries) {
    assertKeyReady(); // gate: sin clave resuelta no hay escritura
    if (!isIDBAvailable()) {
        // Modo degradado intencional: sin IDB no hay espejo que diverja
        await lsSave(entries, { fallbackAuthority: true });
        return;
    }

    // Fail-closed: si el write a IDB falla, el save RECHAZA y LS no se toca,
    // para que ambos stores conserven el envelope consistente previo.
    const db = await openDB();
    try {
        await idbReplaceAll(db, STORE_NAME, entries);
        localStorage.removeItem(LS_KEY);
    } finally {
        db.close();
    }
}

async function clear() {
    if (!isIDBAvailable()) {
        lsClear({ fallbackAuthority: true });
        return;
    }

    const db = await openDB();
    try {
        await idbClear(db);
        localStorage.removeItem(LS_KEY);
    } finally {
        db.close();
    }
}

function markFallbackAuthority(record) {
    return { ...record, [FALLBACK_AUTHORITY_FIELD]: FALLBACK_AUTHORITY_VERSION };
}

function fallbackDeletionRecord() {
    return {
        [FALLBACK_AUTHORITY_FIELD]: FALLBACK_AUTHORITY_VERSION,
        [FALLBACK_DELETION_FIELD]: true,
    };
}

function isFallbackDeletion(record) {
    return !!record && record[FALLBACK_AUTHORITY_FIELD] === FALLBACK_AUTHORITY_VERSION
        && record[FALLBACK_DELETION_FIELD] === true;
}

function fallbackAuthorityRecord(lsKey) {
    const raw = localStorage.getItem(lsKey);
    if (!raw) return null;
    try {
        const record = JSON.parse(raw);
        return record && record[FALLBACK_AUTHORITY_FIELD] === FALLBACK_AUTHORITY_VERSION
            && (isEnvelope(record) || isFallbackDeletion(record))
            ? record
            : null;
    } catch {
        return null;
    }
}

// --- API de presupuestos ------------------------------------------------------

async function loadBudgets() {
    if (!isIDBAvailable()) {
        return lsLoadBudgets();
    }

    try {
        const db = await openDB();
        try {
            await reconcileFallbackAuthority(
                db,
                BUDGETS_STORE,
                LS_BUDGETS_KEY,
                lsLoadBudgets,
                budgets => idbReplaceAll(db, BUDGETS_STORE, Object.entries(budgets).map(([categoria, monto]) => ({ categoria, monto }))),
                { clearMirror: true },
            );
            const budgets = await idbGetAllBudgets(db);
            // Convertir array de {categoria, monto} a objeto {categoria: monto}
            return Object.fromEntries(budgets.map(b => [b.categoria, b.monto]));
        } finally {
            db.close();
        }
    } catch (err) {
        // Fail-closed: fallos inesperados de lectura bloquean, nunca vacío
        if (err instanceof EncryptedStorageReadError) throw err;
        throw wrapStorageReadError(err);
    }
}

async function saveBudgets(budgets) {
    if (!isIDBAvailable()) {
        // Modo degradado intencional: sin IDB no hay espejo que diverja
        await lsSaveBudgets(budgets, { fallbackAuthority: true });
        return;
    }

    // Fail-closed: si el write a IDB falla, el save RECHAZA y LS no se toca
    const db = await openDB();
    try {
        // Convertir objeto {categoria: monto} a array de {categoria, monto}
        const arr = Object.entries(budgets).map(([categoria, monto]) => ({ categoria, monto }));
        await idbReplaceAll(db, BUDGETS_STORE, arr);
        localStorage.removeItem(LS_BUDGETS_KEY);
    } finally {
        db.close();
    }
}

// --- API de recurrentes -----------------------------------------------------

async function loadRecurring() {
    if (!isIDBAvailable()) {
        return lsLoadRecurring();
    }

    try {
        const db = await openDB();
        try {
            await reconcileFallbackAuthority(
                db,
                RECURRING_STORE,
                LS_RECURRING_KEY,
                lsLoadRecurring,
                payload => idbReplaceAll(db, RECURRING_STORE, payload),
                { clearMirror: true },
            );
            const recurring = await idbGetAllRecurring(db);
            return recurring;
        } finally {
            db.close();
        }
    } catch (err) {
        // Fail-closed: fallos inesperados de lectura bloquean, nunca vacío
        if (err instanceof EncryptedStorageReadError) throw err;
        throw wrapStorageReadError(err);
    }
}

async function saveRecurring(recurring) {
    if (!isIDBAvailable()) {
        // Modo degradado intencional: sin IDB no hay espejo que diverja
        await lsSaveRecurring(recurring, { fallbackAuthority: true });
        return;
    }

    // Fail-closed: si el write a IDB falla, el save RECHAZA y LS no se toca
    const db = await openDB();
    try {
        await idbReplaceAll(db, RECURRING_STORE, recurring);
        localStorage.removeItem(LS_RECURRING_KEY);
    } finally {
        db.close();
    }
}

// --- API de categorías personalizadas ---------------------------------------------

async function loadCustomCategories() {
    if (!isIDBAvailable()) {
        return lsLoadCustomCategories();
    }

    try {
        const db = await openDB();
        try {
            await reconcileFallbackAuthority(
                db,
                CUSTOM_CATEGORIES_STORE,
                LS_CUSTOM_CATEGORIES_KEY,
                lsLoadCustomCategories,
                payload => idbReplaceAll(db, CUSTOM_CATEGORIES_STORE, payload),
                { clearMirror: true },
            );
            return await idbGetAllCustomCategories(db);
        } finally {
            db.close();
        }
    } catch (err) {
        // Fail-closed: fallos inesperados de lectura bloquean, nunca vacío
        if (err instanceof EncryptedStorageReadError) throw err;
        throw wrapStorageReadError(err);
    }
}

async function saveCustomCategories(categories) {
    if (!isIDBAvailable()) {
        // Modo degradado intencional: sin IDB no hay espejo que diverja
        await lsSaveCustomCategories(categories, { fallbackAuthority: true });
        return;
    }

    // Fail-closed: si el write a IDB falla, el save RECHAZA y LS no se toca
    const db = await openDB();
    try {
        await idbReplaceAll(db, CUSTOM_CATEGORIES_STORE, categories);
        localStorage.removeItem(LS_CUSTOM_CATEGORIES_KEY);
    } finally {
        db.close();
    }
}

// --- API de ajustes de IA ----------------------------------------------------

async function loadAiSettings() {
    if (!isIDBAvailable()) {
        return lsLoadAiSettings();
    }

    try {
        const db = await openDB();
        try {
            await reconcileFallbackAuthority(
                db,
                AI_SETTINGS_STORE,
                LS_AI_SETTINGS_KEY,
                lsLoadAiSettings,
                payload => idbPutAiSettings(db, payload),
            );
            return await idbGetAiSettings(db);
        } finally {
            db.close();
        }
    } catch (err) {
        // Fail-closed: fallos inesperados de lectura bloquean, nunca vacío
        if (err instanceof EncryptedStorageReadError) throw err;
        throw wrapStorageReadError(err);
    }
}

async function saveAiSettings(settings) {
    if (!settings) {
        // Borrar ajustes
        if (!isIDBAvailable()) {
            localStorage.setItem(LS_AI_SETTINGS_KEY, JSON.stringify(fallbackDeletionRecord()));
            return;
        }
        const db = await openDB();
        try {
            const tx = db.transaction(AI_SETTINGS_STORE, 'readwrite');
            tx.objectStore(AI_SETTINGS_STORE).delete('active');
            await new Promise((resolve, reject) => {
                tx.oncomplete = resolve;
                tx.onerror = () => reject(tx.error);
            });
        } finally {
            db.close();
        }
        localStorage.removeItem(LS_AI_SETTINGS_KEY);
        return;
    }

    const record = { ...settings, id: 'active', updatedAt: Date.now() };

    if (!isIDBAvailable()) {
        // Modo degradado intencional: sin IDB no hay espejo que diverja
        await lsSaveAiSettings(record, { fallbackAuthority: true });
        return;
    }

    // Fail-closed: si el write a IDB falla, el save RECHAZA y el espejo LS no
    // se toca: ambos stores conservan el envelope consistente previo (DE11).
    const db = await openDB();
    try {
        // Dual-write: un solo encrypt, el MISMO envelope a IDB y al espejo LS (DE11)
        const rec = await encryptAndRecord(AI_SETTINGS_STORE, record);
        await idbPutRaw(db, AI_SETTINGS_STORE, rec);
        localStorage.setItem(LS_AI_SETTINGS_KEY, JSON.stringify(rec));
    } finally {
        db.close();
    }
}

// --- API de ajustes de moneda ---------------------------------------------

async function loadCurrencySettings() {
    if (!isIDBAvailable()) {
        return lsLoadSettings();
    }

    try {
        const db = await openDB();
        try {
            await reconcileFallbackAuthority(
                db,
                SETTINGS_STORE,
                LS_SETTINGS_KEY,
                lsLoadSettings,
                payload => idbPutSettings(db, payload),
            );
            return await idbGetSettings(db);
        } finally {
            db.close();
        }
    } catch (err) {
        // Fail-closed: fallos inesperados de lectura bloquean, nunca vacío
        if (err instanceof EncryptedStorageReadError) throw err;
        throw wrapStorageReadError(err);
    }
}

async function saveCurrencySettings(settings) {
    if (!settings) {
        // Borrar ajustes
        if (!isIDBAvailable()) {
            localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(fallbackDeletionRecord()));
            return;
        }
        const db = await openDB();
        try {
            const tx = db.transaction(SETTINGS_STORE, 'readwrite');
            tx.objectStore(SETTINGS_STORE).delete('active');
            await new Promise((resolve, reject) => {
                tx.oncomplete = resolve;
                tx.onerror = () => reject(tx.error);
            });
        } finally {
            db.close();
        }
        localStorage.removeItem(LS_SETTINGS_KEY);
        return;
    }

    const record = { ...settings, id: 'active', updatedAt: Date.now() };

    if (!isIDBAvailable()) {
        // Modo degradado intencional: sin IDB no hay espejo que diverja
        await lsSaveSettings(record, { fallbackAuthority: true });
        return;
    }

    // Fail-closed: si el write a IDB falla, el save RECHAZA y el espejo LS no
    // se toca: ambos stores conservan el envelope consistente previo (DE13).
    const db = await openDB();
    try {
        // Dual-write: un solo encrypt, el MISMO envelope a IDB y al espejo LS (DE13)
        const rec = await encryptAndRecord(SETTINGS_STORE, record);
        await idbPutRaw(db, SETTINGS_STORE, rec);
        localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(rec));
    } finally {
        db.close();
    }
}

async function clearCurrencySettings() {
    if (!isIDBAvailable()) {
        localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(fallbackDeletionRecord()));
        return;
    }

    const db = await openDB();
    try {
        const tx = db.transaction(SETTINGS_STORE, 'readwrite');
        tx.objectStore(SETTINGS_STORE).delete('active');
        await new Promise((resolve, reject) => {
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
    localStorage.removeItem(LS_SETTINGS_KEY);
}

// --- Paquetes de backup seguros -----------------------------------------------

const BACKUP_STORES = [STORE_NAME, BUDGETS_STORE, RECURRING_STORE, CUSTOM_CATEGORIES_STORE, AI_SETTINGS_STORE, SETTINGS_STORE];
const BACKUP_VERSION = 1;
const BACKUP_TOP_LEVEL_KEYS = ['version', 'dbVersion', 'timestamp', 'cryptoMeta', 'stores'];
const CRYPTO_META_KEYS = ['id', 'v', 'alg', 'iterations', 'salt', 'wrappedDek', 'updatedAt'];
const ENVELOPE_KEYS = ['v', 'alg', 'salt', 'iv', 'ct'];
const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function hasExactKeys(record, keys) {
    return isObjectRecord(record) && Object.keys(record).length === keys.length
        && keys.every(key => Object.prototype.hasOwnProperty.call(record, key));
}

function isBase64(value, byteLength) {
    if (typeof value !== 'string' || !BASE64_RE.test(value)) return false;
    try {
        const decoded = atob(value);
        return byteLength === undefined || decoded.length === byteLength;
    } catch {
        return false;
    }
}

function isValidCryptoMeta(meta) {
    return hasExactKeys(meta, CRYPTO_META_KEYS)
        && meta.id === 'meta'
        && meta.v === 1
        && meta.alg === 'PBKDF2-SHA256'
        // Fijo a propósito: es parte del formato de backup v1 (no sigue a crypto.js).
        && meta.iterations === 600000
        && isBase64(meta.salt, 16)
        && isBase64(meta.wrappedDek, 48)
        && Number.isFinite(meta.updatedAt);
}

function isValidEnvelopeRecord(store, record, meta) {
    const keyField = STORE_KEY_FIELD[store];
    return hasExactKeys(record, [keyField, ...ENVELOPE_KEYS])
        && record[keyField] === storeKeyFor(store)
        && record.v === 1
        && record.alg === 'AES-GCM-256'
        && record.salt === meta.salt
        && isBase64(record.salt, 16)
        && isBase64(record.iv, 12)
        && isBase64(record.ct)
        && atob(record.ct).length >= 16;
}

function isValidBackupTimestamp(timestamp) {
    try {
        return typeof timestamp === 'string' && new Date(timestamp).toISOString() === timestamp;
    } catch {
        return false;
    }
}

function validateBackupPackage(bundle) {
    if (!hasExactKeys(bundle, BACKUP_TOP_LEVEL_KEYS)
        || bundle.version !== BACKUP_VERSION
        || bundle.dbVersion !== DB_VERSION
        || !isValidBackupTimestamp(bundle.timestamp)
        || !isValidCryptoMeta(bundle.cryptoMeta)
        || !hasExactKeys(bundle.stores, BACKUP_STORES)) {
        return false;
    }

    return BACKUP_STORES.every(store => {
        const records = bundle.stores[store];
        return Array.isArray(records) && records.length === 1
            && isValidEnvelopeRecord(store, records[0], bundle.cryptoMeta);
    });
}

function isValidBackupPayload(store, payload) {
    return (store === AI_SETTINGS_STORE || store === SETTINGS_STORE)
        ? payload === null || (isObjectRecord(payload) && payload.id === 'active')
        : Array.isArray(payload);
}

function emptyBackupPayload(store) {
    return (store === AI_SETTINGS_STORE || store === SETTINGS_STORE) ? null : [];
}

async function authenticateBackupPackage(bundle) {
    for (const store of BACKUP_STORES) {
        const payload = await fpCrypto.decryptPayload(store, bundle.stores[store][0]);
        if (!isValidBackupPayload(store, payload)) throw new Error(`Contenido inválido para el store ${store}`);
    }
}

function commitBackupPackage(db, bundle) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction([...BACKUP_STORES, CRYPTO_META_STORE], 'readwrite');
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('Falló el reemplazo con el backup'));
        tx.onabort = () => reject(tx.error || new Error('Se abortó el reemplazo con el backup'));

        try {
            for (const store of BACKUP_STORES) {
                const objectStore = tx.objectStore(store);
                objectStore.clear();
                objectStore.put(bundle.stores[store][0]);
            }
            const metaStore = tx.objectStore(CRYPTO_META_STORE);
            metaStore.clear();
            metaStore.put(bundle.cryptoMeta);
        } catch (err) {
            try { tx.abort(); } catch { /* La transacción ya estaba abortada. */ }
            reject(err);
        }
    });
}

function mirrorImportedBackup(bundle) {
    // Best-effort: el espejo LS es solo conveniencia; IDB es la autoridad y el
    // backup ya se comprometió en commitBackupPackage. Un fallo de mirror
    // (quota/privacidad) no debe reportar un import como fallido cuando el
    // backup SÍ se aplicó: eso dejaría IDB nuevo + UI diciendo "falló".
    try {
        localStorage.setItem(LS_AI_SETTINGS_KEY, JSON.stringify(bundle.stores[AI_SETTINGS_STORE][0]));
        localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(bundle.stores[SETTINGS_STORE][0]));
        localStorage.setItem(LS_CRYPTO_META_KEY, JSON.stringify(bundle.cryptoMeta));
    } catch (err) {
        console.warn('No se pudo espejar el backup en localStorage; IDB quedó aplicado.', err);
    }
}

async function exportAll() {
    assertKeyReady();
    const db = await openDB();
    try {
        const storeEntries = await Promise.all(BACKUP_STORES.map(async (store) => {
            const records = await rawGetAll(db, store);
            return [store, records.length === 0
                ? [await encryptAndRecord(store, emptyBackupPayload(store))]
                : records];
        }));
        const stores = Object.fromEntries(storeEntries);
        const metaRecords = await rawGetAll(db, CRYPTO_META_STORE);
        const cryptoMeta = metaRecords.length === 1 && metaRecords[0].id === 'meta' ? metaRecords[0] : null;
        const bundle = {
            version: BACKUP_VERSION,
            dbVersion: DB_VERSION,
            timestamp: new Date().toISOString(),
            cryptoMeta,
            stores,
        };
        if (!validateBackupPackage(bundle)) throw new Error('No se puede exportar un snapshot cifrado incompleto.');
        await authenticateBackupPackage(bundle);
        return bundle;
    } finally {
        db.close();
    }
}

async function importAll(bundle, passphrase) {
    if (!validateBackupPackage(bundle)) return { ok: false, errors: ['Paquete de backup inválido.'] };

    try {
        await fpCrypto.init(passphrase, bundle.cryptoMeta);
        await authenticateBackupPackage(bundle);
    } catch {
        // Una clave candidata que autenticó el metadata pero no todos los stores es insegura.
        // Se bloquea en lugar de dejar una clave candidata capaz de escribir sobre el cifrado existente.
        fpCrypto.reset();
        return { ok: false, errors: ['Falló la autenticación del backup.'] };
    }

    let db;
    try {
        db = await openDB();
        await commitBackupPackage(db, bundle);
    } catch {
        fpCrypto.reset();
        return { ok: false, errors: ['Falló el reemplazo con el backup.'] };
    } finally {
        if (db) db.close();
    }

    mirrorImportedBackup(bundle);
    return { ok: true, errors: [] };
}

// Comprueba la contraseña de un backup SIN tocar datos ni la sesión activa:
// la clave candidata se descarta siempre y se restaura la anterior. Permite
// reintentar una contraseña equivocada sin bloquear la app.
async function verifyBackupPassphrase(bundle, passphrase) {
    if (!validateBackupPackage(bundle)) return false;
    const restorePreviousKey = fpCrypto.snapshot();
    try {
        await fpCrypto.init(passphrase, bundle.cryptoMeta);
        await authenticateBackupPackage(bundle);
        return true;
    } catch {
        return false;
    } finally {
        restorePreviousKey();
    }
}

// --- Exportaciones ---------------------------------------------------------

// Soporte tanto para Node.js (vitest) como navegador
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { load, save, clear, loadBudgets, saveBudgets, loadRecurring, saveRecurring, loadCustomCategories, saveCustomCategories, loadAiSettings, saveAiSettings, loadCurrencySettings, saveCurrencySettings, clearCurrencySettings, isIDBAvailable, initKey, changePassphrase, hasEncryptionKey, wipeAll, migrateEncryption, migrateLsKeysWhenIdbDown, MigrationVerifyError, EncryptedStorageReadError, StorageReadError, rawGetAll, rawPut, rawClear, exportAll, importAll, verifyBackupPassphrase, MIGRATION_PLAN };
}

if (typeof window !== 'undefined') {
    window.storage = { load, save, clear, loadBudgets, saveBudgets, loadRecurring, saveRecurring, loadCustomCategories, saveCustomCategories, loadAiSettings, saveAiSettings, loadCurrencySettings, saveCurrencySettings, clearCurrencySettings, initKey, changePassphrase, hasEncryptionKey, wipeAll, exportAll, importAll, verifyBackupPassphrase };
}
