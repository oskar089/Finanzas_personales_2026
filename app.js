// =====================================================================
// FINANZAS PERSONALES 2026 - Lógica de la app
// =====================================================================
// Decisiones de diseño:
// - Una sola fuente de verdad: el array `entries` en memoria.
// - Los datos se persisten cifrados (IndexedDB) en cada cambio, antes de pintarlos.
// - La UI se re-renderiza completa desde el array, no por parche.
// - Datos legacy sin `tipo` se tratan como 'expense' (backward compat).
// - Las funciones puras viven en src/finance.js y se exponen via window.*.
// =====================================================================

// --- Constantes ---------------------------------------------------

const DARK_MODE_KEY = 'finanzas:dark-mode';

// --- Estado -------------------------------------------------------

let entries = [];           // fuente de verdad en memoria
let filterType = '';        // '' | 'expense' | 'income'
let filterCategory = '';    // '' = todas
let filterMonthFrom = '';     // '' = sin límite inferior, formato YYYY-MM
let filterMonthTo = '';       // '' = sin límite superior, formato YYYY-MM
let filterSearch = '';      // búsqueda en descripción/categoría
let inlineEditingId = null; // null = sin edición inline, string = ID de la fila en edición
let inlineEditField = null; // null = edición de fila completa, string = campo individual
let searchDebounceTimer = null;
let customCategories = [];  // [{ nombre, tipo: 'expense'|'income', createdAt, emoji?, grupo?, fondo?: { montoAnual, mesPago } }] definidas por el usuario
let aiSettings = null;      // configuración activa de IA (cargada desde storage)

// --- Persistencia -------------------------------------------------

function isEncryptedStorageReadError(err) {
    return window.FPBoot.shouldBlockOnStorageReadError(err);
}

function blockEncryptedStorageRead(err) {
    console.error('No se pudieron verificar los datos cifrados; la app quedó bloqueada.', err);
    document.getElementById('encryptedStorageReadError').classList.remove('d-none');
}

async function loadFromStorage() {
    try {
        entries = await storage.load();
    } catch (err) {
        if (isEncryptedStorageReadError(err)) throw err;
        console.error('No se pudo leer storage, arrancamos vacíos.', err);
        entries = [];
    }
}

// Persist-first: recibe el estado NUEVO; la mutación en memoria (`entries`) ocurre
// solo DESPUÉS de que el persist tuvo éxito — nunca se pinta lo no guardado.
async function saveToStorage(next) {
    await storage.save(next);
}

// Serializa las mutaciones de movimientos: cada una calcula `next` desde el estado
// vigente cuando le toca el turno, así dos acciones rápidas no se pisan.
let writeQueue = Promise.resolve();
function enqueueWrite(task) {
    const run = writeQueue.then(task);
    writeQueue = run.catch(() => {});
    return run;
}

// --- Categorías personalizadas ------------------------------------

function getCustomCategoryNames() {
    return customCategories.map(c => c.nombre);
}

// Única fuente de categorías: predefinidas + personalizadas.
function getMergedCategories() {
    return mergeCategories(getAllCategories(), getCustomCategoryNames());
}

async function loadCustomCategoriesFromStorage() {
    try {
        if (storage.loadCustomCategories) {
            customCategories = await storage.loadCustomCategories();
        }
    } catch (err) {
        if (isEncryptedStorageReadError(err)) throw err;
        console.error('No se pudieron leer las categorias personalizadas.', err);
        customCategories = [];
    }
}

async function persistCustomCategories(next) {
    if (storage.saveCustomCategories) {
        await storage.saveCustomCategories(next);
    }
}

// --- Ajustes de IA --------------------------------------------------

async function loadAiSettingsFromStorage() {
    try {
        aiSettings = await storage.loadAiSettings();
    } catch (err) {
        if (isEncryptedStorageReadError(err)) throw err;
        console.error('No se pudieron leer las configuraciones de IA.', err);
        aiSettings = null;
    }
}

// --- Moneda de visualización ---------------------------------------

// Único punto de conmutación para sitios de DISPLAY: formatea `n` en la
// moneda de visualización activa (lee la config cacheada dentro de formatAmount).
// Los sitios de prompt de IA y las celdas numéricas de Excel NO usan fmt()
// (permanecen en EUR base por NFR).
function fmt(n) {
    return formatAmount(n);
}

// Carga las preferencias de moneda desde storage al arrancar y aplica la
// config de visualización activa sobre el cache de finance. Sin ajustes
// guardados deja la salida EUR/es-ES byte-idéntica al legacy.
async function loadCurrencySettingsFromStorage() {
    try {
        const s = await storage.loadCurrencySettings();
        setDisplayConfig(s ? { displayCurrency: s.displayCurrency, rate: s.rates?.[s.displayCurrency] } : null);
    } catch (err) {
        if (isEncryptedStorageReadError(err)) throw err;
        console.error('No se pudieron leer las configuraciones de moneda.', err);
        setDisplayConfig(null); // EUR por defecto — byte-idéntico
    }
}

async function loadApplicationState() {
    try {
        await loadFromStorage();
        await loadBudgets();
        await loadRecurring();
        await loadCustomCategoriesFromStorage();
        await loadAiSettingsFromStorage();
        await loadCurrencySettingsFromStorage();
        return true;
    } catch (err) {
        if (isEncryptedStorageReadError(err)) {
            blockEncryptedStorageRead(err);
            return false;
        }
        throw err;
    }
}

// --- Modal gestionar categorías ------------------------------------

// Nombre de la categoría personalizada que se está editando (null = alta de una nueva).
let editingCustomCategoryName = null;

// Controles del formulario de categorías personalizadas.
function getCustomCategoryFormElements() {
    return {
        tipoSelect: document.getElementById('newCatTipo'),
        nameInput: document.getElementById('newCatName'),
        emojiInput: document.getElementById('newCatEmoji'),
        grupoGroup: document.getElementById('newCatGrupoGroup'),
        grupoSelect: document.getElementById('newCatGrupo'),
        fondoGroup: document.getElementById('newCatFondoGroup'),
        fondoCheckbox: document.getElementById('newCatEsFondo'),
        fondoFields: document.getElementById('newCatFondoFields'),
        montoAnualInput: document.getElementById('newCatMontoAnual'),
        mesPagoSelect: document.getElementById('newCatMesPago'),
        cuotaText: document.getElementById('newCatCuota'),
        addButton: document.getElementById('btnAddCustomCat'),
        editActions: document.getElementById('customCatEditActions')
    };
}

// Etiqueta legible de un grupo ('fijo' -> 'Fijo').
function formatGrupoLabel(grupo) {
    return grupo ? grupo.charAt(0).toUpperCase() + grupo.slice(1) : '';
}

// Texto del fondo anual: "Fondo anual: <monto> en <mes> (cuota <x>/mes)".
function describeCustomCategoryFund(fondo) {
    const cuota = fmt(calculateFundQuota(fondo.montoAnual));
    return `Fondo anual: ${fmt(fondo.montoAnual)} en ${NOMBRES_MESES[fondo.mesPago - 1]} (cuota ${cuota}/mes)`;
}

// Una categoría personalizada: emoji + nombre, grupo, fondo anual y botones editar/eliminar.
function renderCustomCategoryItem(categoria, fondos) {
    const nombre = escapeHTML(categoria.nombre);
    const emoji = escapeHTML(getCategoryEmoji(categoria.nombre, categoria.tipo, customCategories));
    const grupo = categoria.tipo === 'expense' ? getCategoryGrupo(categoria.nombre, 'expense', customCategories) : '';
    const fondo = fondos.find(candidate => candidate.nombre === categoria.nombre);
    const grupoBadge = grupo ? `<span class="badge grupo-badge grupo-${grupo}">${formatGrupoLabel(grupo)}</span>` : '';
    const fondoDetalle = fondo ? `<span class="fondo-detalle small">${escapeHTML(describeCustomCategoryFund(fondo))}</span>` : '';
    return `
        <div class="custom-cat-item d-flex flex-wrap align-items-center gap-2 mb-2">
            <span class="fw-semibold">${emoji} ${nombre}</span>
            ${grupoBadge}
            ${fondoDetalle}
            <button type="button" class="btn btn-outline-secondary btn-sm ms-auto"
                aria-label="Editar ${nombre}" data-edit-category="${nombre}">✏️ Editar</button>
            <button type="button" class="btn-close btn-sm p-0 btn-close-xs"
                 aria-label="Eliminar ${nombre}"
                data-delete-category="${nombre}"></button>
        </div>
    `;
}

function renderCustomCategoryGroup(tipo) {
    const items = customCategories.filter(c => c.tipo === tipo);
    if (items.length === 0) {
        return '<p class="text-muted small mb-2">Sin categorías personalizadas.</p>';
    }
    const fondos = listFunds(customCategories);
    return items.map(c => renderCustomCategoryItem(c, fondos)).join('');
}

// Llena los selects de grupo (GRUPOS) y mes de pago (NOMBRES_MESES, valores 1..12).
function populateCustomCategorySelects() {
    const { grupoSelect, mesPagoSelect } = getCustomCategoryFormElements();
    grupoSelect.innerHTML = GRUPOS.map(grupo =>
        `<option value="${grupo}"${grupo === 'variable' ? ' selected' : ''}>${formatGrupoLabel(grupo)}</option>`
    ).join('');
    mesPagoSelect.innerHTML = NOMBRES_MESES.map((mes, index) =>
        `<option value="${index + 1}">${mes}</option>`
    ).join('');
}

// Cuota mensual sugerida en vivo: monto anual / 12.
function updateFondoCuotaPreview() {
    const { montoAnualInput, cuotaText } = getCustomCategoryFormElements();
    cuotaText.textContent = `Cuota mensual sugerida: ${fmt(calculateFundQuota(parseAmount(montoAnualInput.value)))}`;
}

// Grupo y fondo anual solo aplican a categorías de gasto; los campos del fondo, solo si está marcado.
function updateCustomCategoryFormVisibility() {
    const { tipoSelect, grupoGroup, fondoGroup, fondoCheckbox, fondoFields } = getCustomCategoryFormElements();
    const esGasto = tipoSelect.value === 'expense';
    grupoGroup.classList.toggle('d-none', !esGasto);
    fondoGroup.classList.toggle('d-none', !esGasto);
    fondoFields.classList.toggle('d-none', !(esGasto && fondoCheckbox.checked));
    updateFondoCuotaPreview();
}

// Lee el formulario; grupo y fondo se ignoran si la categoría no es de gasto.
function readCustomCategoryForm() {
    const { tipoSelect, nameInput, emojiInput, grupoSelect, fondoCheckbox, montoAnualInput, mesPagoSelect } = getCustomCategoryFormElements();
    const tipo = tipoSelect.value;
    const esGasto = tipo === 'expense';
    return {
        nombre: nameInput.value.trim(),
        tipo,
        emoji: emojiInput.value.trim(),
        grupo: esGasto ? grupoSelect.value : '',
        fondo: esGasto && fondoCheckbox.checked
            ? { montoAnual: parseAmount(montoAnualInput.value), mesPago: Number(mesPagoSelect.value) }
            : null
    };
}

// Muestra "+ Agregar" (alta) o "Guardar cambios"/"Cancelar" (edición).
function showCustomCategoryEditMode(editando) {
    const { tipoSelect, nameInput, addButton, editActions } = getCustomCategoryFormElements();
    tipoSelect.disabled = editando;
    nameInput.readOnly = editando;
    addButton.classList.toggle('d-none', editando);
    editActions.classList.toggle('d-none', !editando);
}

// Vuelve el formulario al modo alta con los campos vacíos (conserva el tipo elegido).
function resetCustomCategoryForm() {
    const { nameInput, emojiInput, grupoSelect, fondoCheckbox, montoAnualInput, mesPagoSelect } = getCustomCategoryFormElements();
    editingCustomCategoryName = null;
    nameInput.value = '';
    emojiInput.value = '';
    grupoSelect.value = 'variable';
    fondoCheckbox.checked = false;
    montoAnualInput.value = '';
    mesPagoSelect.value = '1';
    showCustomCategoryEditMode(false);
    updateCustomCategoryFormVisibility();
}

// Carga una categoría personalizada en el formulario para editar emoji, grupo y fondo.
// El nombre no se puede cambiar: los movimientos guardan la categoría por nombre.
function startCustomCategoryEdit(nombre) {
    const categoria = customCategories.find(c => c.nombre === nombre);
    if (!categoria) return;
    const { tipoSelect, nameInput, emojiInput, grupoSelect, fondoCheckbox, montoAnualInput, mesPagoSelect } = getCustomCategoryFormElements();
    const fondo = listFunds([categoria])[0];
    editingCustomCategoryName = categoria.nombre;
    tipoSelect.value = categoria.tipo;
    nameInput.value = categoria.nombre;
    emojiInput.value = categoria.emoji || '';
    grupoSelect.value = GRUPOS.includes(categoria.grupo) ? categoria.grupo : 'variable';
    fondoCheckbox.checked = Boolean(fondo);
    montoAnualInput.value = fondo ? String(fondo.montoAnual) : '';
    mesPagoSelect.value = fondo ? String(fondo.mesPago) : '1';
    showCustomCategoryEditMode(true);
    updateCustomCategoryFormVisibility();
    emojiInput.focus();
}

// Guarda los cambios de emoji, grupo y fondo de la categoría en edición (persist-first).
async function saveCustomCategoryEdit() {
    const nombre = editingCustomCategoryName;
    const actual = customCategories.find(c => c.nombre === nombre);
    if (!actual) {
        resetCustomCategoryForm();
        return;
    }
    const datos = readCustomCategoryForm();
    const otrosNombres = getMergedCategories().filter(c => c.toLowerCase() !== nombre.toLowerCase());
    const errors = validateCustomCategory({ ...datos, nombre: actual.nombre, tipo: actual.tipo }, otrosNombres);
    if (errors.length > 0) {
        toast.showError(errors.join(' '));
        return;
    }

    const actualizada = applyCustomCategoryExtras(actual, datos);
    const next = customCategories.map(c => (c === actual ? actualizada : c));
    try {
        await persistCustomCategories(next);
    } catch (err) {
        console.error('No se pudo actualizar la categoría.', err);
        toast.showError('No se pudo actualizar la categoría.');
        return;
    }
    // Solo se limpia el formulario si el guardado tuvo éxito.
    customCategories = next;
    resetCustomCategoryForm();
    renderManageCategoriesModal();
    refreshAfterCategoryChange();
    toast.showSuccess(`Categoría "${nombre}" actualizada.`);
}

// Enter o botón: agrega una categoría nueva o guarda la edición en curso.
function submitCustomCategoryForm() {
    if (editingCustomCategoryName !== null) {
        saveCustomCategoryEdit();
    } else {
        addCustomCategory();
    }
}

function renderManageCategoriesModal() {
    document.getElementById('customExpenseCats').innerHTML = renderCustomCategoryGroup('expense');
    document.getElementById('customIncomeCats').innerHTML = renderCustomCategoryGroup('income');

    const defaults = getAllCategories().map(c =>
        `<span class="badge text-bg-light border me-1 mb-1">${escapeHTML(c)}</span>`
    ).join('');
    document.getElementById('defaultCats').innerHTML = defaults;
}

async function addCustomCategory() {
    const datos = readCustomCategoryForm();
    const { nombre } = datos;
    const errors = validateCustomCategory(datos, getMergedCategories());
    if (errors.length > 0) {
        toast.showError(errors.join(' '));
        return;
    }

    // Emoji, grupo y fondo se guardan solo si se informaron (campos opcionales).
    const next = [...customCategories, applyCustomCategoryExtras({
        nombre,
        tipo: datos.tipo,
        createdAt: new Date().toISOString()
    }, datos)];

    try {
        await persistCustomCategories(next);
    } catch (err) {
        console.error('No se pudo guardar la categoría.', err);
        toast.showError('No se pudo guardar la categoría.');
        return;
    }
    // Solo se limpian los campos si el guardado tuvo éxito.
    customCategories = next;
    resetCustomCategoryForm();
    renderManageCategoriesModal();
    refreshAfterCategoryChange();
    toast.showSuccess(`Categoría "${nombre}" agregada.`);
}

async function deleteCustomCategory(nombre) {
    if (!confirm(`¿Eliminar la categoría "${nombre}"? Los movimientos que ya la usan se conservan, pero pierden su emoji y su grupo.`)) return;
    const next = customCategories.filter(
        c => c.nombre.toLowerCase() !== nombre.toLowerCase()
    );
    try {
        await persistCustomCategories(next);
    } catch (err) {
        console.error('No se pudo borrar la categoría.', err);
        toast.showError('No se pudo borrar la categoría.');
        return;
    }
    customCategories = next;
    // Si se borró la categoría que se estaba editando, el formulario vuelve al modo alta.
    if (editingCustomCategoryName !== null && editingCustomCategoryName.toLowerCase() === nombre.toLowerCase()) {
        resetCustomCategoryForm();
    }
    renderManageCategoriesModal();
    refreshAfterCategoryChange();
    toast.showSuccess(`Categoría "${nombre}" eliminada.`);
}

function refreshAfterCategoryChange() {
    // Repoblar todas las superficies de categorías (datalist del formulario, filtros, datalists inline de la tabla).
    renderCategories();
    render();
}

function setupManageCategoriesModal() {
    const modalEl = document.getElementById('categoriesModal');
    if (!modalEl) return;

    modalEl.addEventListener('shown.bs.modal', renderManageCategoriesModal);

    populateCustomCategorySelects();
    updateCustomCategoryFormVisibility();

    // Al cerrar el modal se descarta una edición sin guardar.
    function handleCategoriesModalHidden() {
        if (editingCustomCategoryName !== null) {
            resetCustomCategoryForm();
        }
    }

    modalEl.addEventListener('hidden.bs.modal', handleCategoriesModalHidden);

    function handleBtnAddCustomCatClick() {
        addCustomCategory();
    }

    document.getElementById('btnAddCustomCat').addEventListener('click', handleBtnAddCustomCatClick);

    // Enter en el input también agrega (o guarda la edición en curso)
    function handleNewCatNameKeydown(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            submitCustomCategoryForm();
        }
    }

    document.getElementById('newCatName').addEventListener('keydown', handleNewCatNameKeydown);

    document.getElementById('newCatTipo').addEventListener('change', updateCustomCategoryFormVisibility);

    // Un fondo anual se planifica como ahorro, pero su grupo es el del pago real
    // (fijo o variable): lo apartado se apunta aparte como Ahorro.
    function handleNewCatEsFondoChange() {
        updateCustomCategoryFormVisibility();
    }

    document.getElementById('newCatEsFondo').addEventListener('change', handleNewCatEsFondoChange);
    document.getElementById('newCatMontoAnual').addEventListener('input', updateFondoCuotaPreview);

    function handleBtnSaveCustomCatEditClick() {
        saveCustomCategoryEdit();
    }

    document.getElementById('btnSaveCustomCatEdit').addEventListener('click', handleBtnSaveCustomCatEditClick);
    document.getElementById('btnCancelCustomCatEdit').addEventListener('click', resetCustomCategoryForm);

    // Delegación de eventos para los botones editar y eliminar
    function handleCustomCategoryListClick(e) {
        const editBtn = e.target.closest('[data-edit-category]');
        if (editBtn) {
            startCustomCategoryEdit(editBtn.getAttribute('data-edit-category'));
            return;
        }
        const btn = e.target.closest('[data-delete-category]');
        if (btn) {
            deleteCustomCategory(btn.getAttribute('data-delete-category'));
        }
    }

    ['customExpenseCats', 'customIncomeCats'].forEach(id => {
        document.getElementById(id).addEventListener('click', handleCustomCategoryListClick);
    });
}

// --- Modal configurar IA -------------------------------------------

function setupAiSettingsModal() {
    const modalEl = document.getElementById('aiSettingsModal');
    if (!modalEl) return;

    const providerSelect = document.getElementById('aiProvider');
    const baseUrlGroup = document.getElementById('aiBaseUrlGroup');
    const baseUrlInput = document.getElementById('aiBaseUrl');
    const apiKeyGroup = document.getElementById('aiApiKeyGroup');
    const apiKeyInput = document.getElementById('aiApiKey');
    const modelInput = document.getElementById('aiModel');
    const modelListEl = document.getElementById('aiModelList');
    const statusEl = document.getElementById('aiConnectionStatus');
    const btnDiscover = document.getElementById('btnDiscoverModels');
    const btnTest = document.getElementById('btnTestConnection');
    const btnSave = document.getElementById('btnSaveAiSettings');
    const btnToggleKey = document.getElementById('btnToggleApiKey');
    const privacyNotice = document.getElementById('aiPrivacyNotice');

    const INVALID_BASE_URL_MESSAGE = 'La URL base no es válida (usá https://; http:// solo para localhost o la red local).';

    // Valores por defecto de cada proveedor
    const PROVIDER_DEFAULTS = Object.fromEntries(
        Object.entries(aiProviders.PROVIDERS).map(([key, provider]) => [key, { baseUrl: provider.baseUrl, apiKey: '', model: provider.defaultModel }])
    );

    function updateFieldVisibility() {
        const provider = providerSelect.value;
        const isLocal = provider === 'local';
        const needsKey = provider !== 'local';
        const hasModelsEndpoint = provider === 'local' || provider === 'openai';

        // Aviso de privacidad: solo se oculta si el proveedor es local Y la URL
        // apunta a localhost/127.0.0.1. Cualquier otra combinación envía datos afuera.
        const baseUrl = (baseUrlInput.value || '').trim();
        const isLocalUrl = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(baseUrl);
        if (privacyNotice) {
            privacyNotice.classList.toggle('d-none', isLocal && isLocalUrl);
        }

        baseUrlGroup.classList.toggle('d-none', !isLocal);
        apiKeyGroup.classList.toggle('d-none', !needsKey);
        btnDiscover.classList.toggle('d-none', !hasModelsEndpoint);
    }

    // Poblar el modal con los ajustes guardados
    async function handleAiSettingsModalShown() {
        statusEl.textContent = '';
        modelListEl.innerHTML = '';

        const settings = aiSettings || {};
        const provider = settings.provider || 'local';
        providerSelect.value = provider;
        baseUrlInput.value = settings.baseUrl || PROVIDER_DEFAULTS[provider].baseUrl || '';
        apiKeyInput.value = settings.apiKey || '';
        modelInput.value = settings.model || PROVIDER_DEFAULTS[provider].model || '';

        updateFieldVisibility();
    }

    modalEl.addEventListener('shown.bs.modal', handleAiSettingsModalShown);

    // Cambio de proveedor: actualizar valores por defecto y visibilidad
    function handleProviderSelectChange() {
        const provider = providerSelect.value;
        const defaults = PROVIDER_DEFAULTS[provider];
        baseUrlInput.value = defaults.baseUrl;
        apiKeyInput.value = defaults.apiKey;
        modelInput.value = defaults.model;
        modelListEl.innerHTML = '';
        statusEl.textContent = '';
        updateFieldVisibility();
    }

    providerSelect.addEventListener('change', handleProviderSelectChange);

    // Mostrar/ocultar la API key
    function handleBtnToggleKeyClick() {
        const isPassword = apiKeyInput.type === 'password';
        apiKeyInput.type = isPassword ? 'text' : 'password';
        btnToggleKey.textContent = isPassword ? '🙈' : '👁️';
        btnToggleKey.setAttribute('aria-pressed', String(isPassword));
        btnToggleKey.setAttribute('aria-label', isPassword ? 'Ocultar API key' : 'Mostrar API key');
    }

    btnToggleKey.addEventListener('click', handleBtnToggleKeyClick);

    // Descubrir modelos
    async function handleDiscoverModels() {
        const settings = {
            provider: providerSelect.value,
            baseUrl: baseUrlInput.value.trim(),
            apiKey: apiKeyInput.value.trim()
        };

        if (!aiProviders.isSecureProviderUrl(settings.baseUrl)) {
            modelListEl.innerHTML = `<small class="text-danger">${INVALID_BASE_URL_MESSAGE}</small>`;
            return;
        }

        btnDiscover.disabled = true;
        btnDiscover.textContent = '⏳';
        modelListEl.innerHTML = '';

        try {
            const models = await aiProviders.discoverModels(settings);
            if (models.length === 0) {
                modelListEl.innerHTML = '<small class="text-muted">No se encontraron modelos. Ingresá el nombre manualmente.</small>';
            } else {
                modelListEl.innerHTML = models.map(m =>
                    `<button type="button" class="btn btn-outline-secondary btn-sm me-1 mb-1 btn-select-model" data-model="${escapeHTML(m)}">${escapeHTML(m)}</button>`
                ).join('');
            }
        } catch {
            modelListEl.innerHTML = '<small class="text-muted">Error al descubrir modelos. Ingresá el nombre manualmente.</small>';
        } finally {
            btnDiscover.disabled = false;
            btnDiscover.textContent = '🔍';
        }
    }

    btnDiscover.addEventListener('click', handleDiscoverModels);

    // Delegar los clicks de selección de modelo
    function handleModelListElClick(e) {
        const btn = e.target.closest('.btn-select-model');
        if (btn) {
            modelInput.value = btn.dataset.model;
        }
    }

    modelListEl.addEventListener('click', handleModelListElClick);

    // Probar conexión
    async function handleTestConnection() {
        const settings = {
            provider: providerSelect.value,
            baseUrl: baseUrlInput.value.trim(),
            apiKey: apiKeyInput.value.trim(),
            model: modelInput.value.trim()
        };

        if (!aiProviders.isSecureProviderUrl(settings.baseUrl)) {
            statusEl.textContent = `✗ ${INVALID_BASE_URL_MESSAGE}`;
            statusEl.className = 'small text-danger';
            return;
        }

        btnTest.disabled = true;
        statusEl.textContent = 'Probando...';
        statusEl.className = 'small text-muted';

        try {
            const result = await aiProviders.testConnection(settings);
            if (result.ok) {
                statusEl.textContent = '✓ Conectado';
                statusEl.className = 'small text-success';
            } else {
                statusEl.textContent = `✗ Error: ${result.error}`;
                statusEl.className = 'small text-danger';
            }
        } catch (err) {
            statusEl.textContent = `✗ Error: ${err.message}`;
            statusEl.className = 'small text-danger';
        } finally {
            btnTest.disabled = false;
        }
    }

    btnTest.addEventListener('click', handleTestConnection);

    // Guardar ajustes
    async function handleSaveAiSettings() {
        const settings = {
            provider: providerSelect.value,
            baseUrl: baseUrlInput.value.trim(),
            apiKey: apiKeyInput.value.trim(),
            model: modelInput.value.trim()
        };

        if (!aiProviders.isSecureProviderUrl(settings.baseUrl)) {
            toast.showWarning(INVALID_BASE_URL_MESSAGE);
            return;
        }
        if (!settings.model) {
            toast.showWarning('Ingresá un nombre de modelo.');
            return;
        }

        try {
            await storage.saveAiSettings(settings);
        } catch (err) {
            console.error('No se pudieron guardar las configuraciones de IA.', err);
            toast.showError('No se pudo guardar la configuración de IA.');
            return;
        }
        aiSettings = settings;
        bootstrap.Modal.getInstance(modalEl).hide();
        toast.showSuccess('Configuración de IA guardada.');
    }

    btnSave.addEventListener('click', handleSaveAiSettings);
}

// --- Modal configurar moneda de visualización ----------------------

function setupCurrencySettingsModal() {
    const modalEl = document.getElementById('currencySettingsModal');
    if (!modalEl) return;

    const currencySelect = document.getElementById('currencySelect');
    const rateInput = document.getElementById('currencyRate');
    const btnSave = document.getElementById('btnSaveCurrencySettings');
    const btnFetch = document.getElementById('btnFetchLiveRate');

    // Record de la última vez que se guardó una tasa por código, para
    // repoblar el campo rate al cambiar de moneda sin haber guardado.
    let lastRates = {};
    // Tasas ya persistidas: lastRates puede incluir tasas traídas que el usuario no confirmó.
    let savedRates = {};

    // Sincroniza el estado del input de tasa y del botón "Actualizar tasas"
    // según la moneda seleccionada: EUR (base, sin tasa) oculta/deshabilita ambos.
    function updateRateControls() {
        const isEUR = currencySelect.value === 'EUR';
        rateInput.disabled = isEUR;
        btnFetch.disabled = isEUR;
        btnFetch.classList.toggle('d-none', isEUR);
    }

    // Trae la tasa live EUR → moneda desde Frankfurter. Rechaza (lanza) ante
    // cualquier fallo: red, timeout, parseo o error del API. Nunca toca storage.
    async function fetchLiveRate(code) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
            const res = await fetch(`https://api.frankfurter.app/latest?from=EUR&to=${code}`, {
                signal: controller.signal
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            const rate = parseRateResponse(data, code); // helper puro, desde finance.js
            if (!rate) throw new Error('tasa no disponible');
            return rate;
        } finally {
            clearTimeout(timer);
        }
    }

    // Prefill desde la config activa al abrir; carga además el último
    // conjunto de tasas guardadas para repoblar al alternar moneda.
    async function handleCurrencyModalShown() {
        const active = getActiveFormat();
        try {
            const saved = await storage.loadCurrencySettings();
            lastRates = (saved && saved.rates && typeof saved.rates === 'object') ? saved.rates : {};
        } catch {
            lastRates = {};
        }
        savedRates = lastRates;

        currencySelect.value = active.displayCurrency;
        if (active.displayCurrency === 'EUR') {
            rateInput.value = '';
            rateInput.placeholder = 'EUR no requiere tasa';
        } else {
            const last = lastRates[active.displayCurrency];
            rateInput.value = (last && last > 0) ? last : active.rate;
            rateInput.placeholder = '1 EUR = X';
        }
        updateRateControls();
    }

    modalEl.addEventListener('shown.bs.modal', handleCurrencyModalShown);

    // Cambio de moneda: repoblar la tasa desde el último valor conocido.
    function handleCurrencySelectChange() {
        const code = currencySelect.value;
        if (code === 'EUR') {
            rateInput.value = '';
        } else {
            const last = lastRates[code];
            rateInput.value = (last && last > 0) ? last : '';
        }
        updateRateControls();
    }

    currencySelect.addEventListener('change', handleCurrencySelectChange);

    // "Actualizar tasas": precarga la tasa live como valor EDITABLE. Nunca
    // persiste ni bloquea: en caso de fallo muestra error y conserva lo manual.
    async function handleFetchLiveRate() {
        const code = currencySelect.value;
        if (code === 'EUR') return; // guardia: EUR no tiene tasa

        const originalText = btnFetch.textContent;
        btnFetch.disabled = true;
        btnFetch.textContent = '↻ Actualizando…';
        try {
            const rate = await fetchLiveRate(code);
            if (!(rate > 0)) throw new Error('tasa inválida');
            rateInput.value = rate;
            lastRates = { ...lastRates, [code]: rate };
            toast.showSuccess('Tasa actualizada: 1 EUR = ' + rate + ' ' + code);
        } catch (err) {
            console.error('No se pudo obtener la tasa live.', err);
            toast.showError('No se pudo actualizar la tasa. Se mantiene la manual.');
        } finally {
            btnFetch.textContent = originalText;
            updateRateControls(); // restaura disabled según moneda
        }
    }

    btnFetch.addEventListener('click', handleFetchLiveRate);

    // Guardar: valida rate > 0 antes de persistir y re-renderizar.
    async function handleSaveCurrencySettings() {
        const displayCurrency = currencySelect.value;
        if (displayCurrency === 'EUR') {
            // EUR es la base: tasa implícita 1, sin necesidad de input.
            await saveAndApply({ displayCurrency, rate: 1 });
            return;
        }

        const rate = Number(rateInput.value);
        if (!(rate > 0)) {
            toast.showError('La tasa tiene que ser mayor a 0.');
            return; // modal permanece abierto, nada se persiste
        }
        await saveAndApply({ displayCurrency, rate });
    }

    btnSave.addEventListener('click', handleSaveCurrencySettings);

    async function saveAndApply({ displayCurrency, rate }) {
        const record = {
            baseCurrency: 'EUR',
            displayCurrency,
            rates: { ...savedRates, [displayCurrency]: rate }
        };
        try {
            await storage.saveCurrencySettings(record);
        } catch (err) {
            console.error('No se pudieron guardar las configuraciones de moneda.', err);
            toast.showError('No se pudo guardar la moneda.');
            return;
        }
        setDisplayConfig({ displayCurrency, rate });
        lastRates = record.rates;
        savedRates = record.rates;
        render();
        bootstrap.Modal.getInstance(modalEl).hide();
        toast.showSuccess('Moneda de visualización actualizada.');
    }
}

// --- Boot: gate de cifrado (passphrase) ------------------------------
// El arranque queda tras la clave (DE4): nada se carga ni se escribe hasta
// que cryptoGate() resuelve. checkAndGenerateRecurring() (escribe en boot)
// corre solo post-clave, así que no hay escrituras en claro.

// Resuelve la promesa de cryptoGate() cuando el usuario desbloquea.
let gateResolve = null;
// Modo del modal de contraseña (true = setup, false = unlock); lo fija cryptoGate().
let passphraseModeIsSetup = false;

async function cryptoGate() {
    // (1) Contexto seguro (DE3): sin crypto.subtle el boot se rechaza con
    //     panel de bloqueo; cero cargas y cero escrituras (ni migración).
    try {
        window.fpCrypto.assertSecureContext();
    } catch {
        document.getElementById('secureContextError').classList.remove('d-none');
        return false;
    }

    // (2) Decide setup vs unlock según la clave persistida (DE4).
    const state = window.FPBoot.determineBootState({
        hasKey: await window.storage.hasEncryptionKey(),
        isReady: window.fpCrypto.isEncryptionReady(),
        secureContext: true
    });
    if (state === 'ready') return true; // ya desbloqueada en este arranque

    const isSetup = state === 'setup';
    passphraseModeIsSetup = isSetup;
    document.getElementById('passphraseError').textContent = '';
    document.getElementById('passphraseModalTitle').textContent = isSetup ? 'Configurar contraseña' : 'Desbloquear';
    document.getElementById('passphraseSetupFields').classList.toggle('d-none', !isSetup);
    document.getElementById('passphraseUnlockFields').classList.toggle('d-none', isSetup);
    document.getElementById('btnSetPassphrase').classList.toggle('d-none', !isSetup);
    document.getElementById('btnUnlock').classList.toggle('d-none', isSetup);
    document.getElementById('btnOpenChangePassphrase').classList.toggle('d-none', isSetup);
    document.getElementById('btnForgotPassphrase').classList.toggle('d-none', isSetup);
    hidePassphraseResetPanel();
    bootstrap.Modal.getOrCreateInstance(document.getElementById('passphraseModal')).show();

    // (3) Espera el submit; initKey resuelve esta promesa con true.
    return new Promise((resolve) => { gateResolve = resolve; });
}

let passphraseBusy = false; // evita doble submit (Enter + click) mientras corre initKey

async function submitPassphrase() {
    if (passphraseBusy) return;
    passphraseBusy = true;
    try {
        await submitPassphraseInner();
    } finally {
        passphraseBusy = false;
    }
}

async function submitPassphraseInner() {
    const errorEl = document.getElementById('passphraseError');
    errorEl.textContent = '';
    const isSetup = passphraseModeIsSetup;
    const pass = isSetup
        ? document.getElementById('newPassphrase').value
        : document.getElementById('unlockPassphrase').value;

    if (isSetup) {
        if (pass.length < MIN_PASSPHRASE_LENGTH) {
            errorEl.textContent = `La contraseña debe tener mínimo ${MIN_PASSPHRASE_LENGTH} caracteres.`;
            return;
        }
        const confirmation = document.getElementById('confirmPassphrase').value;
        if (pass !== confirmation) {
            errorEl.textContent = 'Las contraseñas no coinciden.';
            return;
        }
    }

    try {
        await window.storage.initKey(pass);
    } catch (err) {
        // DE5: error inline, modal permanece, datos intactos, retry infinito
        // (el reinicio destructivo solo ocurre vía "Olvidé mi contraseña", con confirmación explícita).
        errorEl.textContent = window.FPBoot.errorToInlineMessage(err);
        return;
    }

    // Éxito: ocultar modal, limpiar campos y resolver el gate.
    bootstrap.Modal.getInstance(document.getElementById('passphraseModal')).hide();
    ['newPassphrase', 'confirmPassphrase', 'unlockPassphrase'].forEach(id => {
        document.getElementById(id).value = '';
    });
    if (isSetup) showRecoveryWarningOnce(); // aviso DE10 único tras el primer setup
    const resolve = gateResolve;
    gateResolve = null;
    if (resolve) resolve(true);
}

// Aviso DE10 one-time (flag de metadata en claro, fuera del cifrado igual
// que finanzas:dark-mode/finanzas:migrated): la passphrase es irrecuperable.
function showRecoveryWarningOnce() {
    if (localStorage.getItem('finanzas:recovery-warned')) return;
    localStorage.setItem('finanzas:recovery-warned', '1');
    toast.showWarning('Si perdés la contraseña, tus datos son irrecuperables. Exportá regularmente a Excel (📥 Exportar) como respaldo.');
}

// --- Reinicio por contraseña olvidada -------------------------------
// Texto exacto que el usuario debe escribir para habilitar el borrado.
const RESET_CONFIRM_WORD = 'BORRAR';

// Etiquetas legibles de cada tipo de movimiento (la usan la exportación y la importación a Excel).
const TIPO_LABELS = { expense: 'Gasto', income: 'Ingreso', savings: 'Ahorro' };

// Texto del badge de un tipo (ícono + etiqueta); un tipo desconocido se muestra como gasto.
function formatTipoBadge(tipo) {
    const key = TIPO_LABELS[tipo] ? tipo : 'expense';
    return `${TIPO_EMOJI[key]} ${TIPO_LABELS[key]}`;
}
// Largo mínimo de la contraseña (el mismo que exige la capa criptográfica).
const MIN_PASSPHRASE_LENGTH = 8;

function hidePassphraseResetPanel() {
    document.getElementById('passphraseResetPanel').classList.add('d-none');
    document.getElementById('resetConfirmText').value = '';
    document.getElementById('btnConfirmReset').disabled = true;
}

async function confirmPassphraseReset() {
    const errorEl = document.getElementById('passphraseError');
    errorEl.textContent = '';
    if (document.getElementById('resetConfirmText').value.trim() !== RESET_CONFIRM_WORD) return;
    try {
        await window.storage.wipeAll();
    } catch (err) {
        console.error('No se pudo reiniciar la aplicación.', err);
        errorEl.textContent = err && err.message ? err.message : 'No se pudo borrar los datos.';
        return;
    }
    // Recarga limpia: arranca en setup con memoria y DOM sin datos previos.
    window.location.reload();
}

function setupPassphraseModal() {
    const modalEl = document.getElementById('passphraseModal');
    if (!modalEl) return;

    // Envío de setup y unlock (mismo flujo: valida → initKey vía cryptoGate).
    document.getElementById('btnSetPassphrase').addEventListener('click', submitPassphrase);
    document.getElementById('btnUnlock').addEventListener('click', submitPassphrase);
    function handlePassphraseKeydown(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            submitPassphrase();
        }
    }

    ['newPassphrase', 'confirmPassphrase', 'unlockPassphrase'].forEach(id => {
        document.getElementById(id).addEventListener('keydown', handlePassphraseKeydown);
    });

    // Escape "cambiar contraseña" desde el unlock (el navbar ahora Bloquea).
    function handleBtnOpenChangePassphraseClick() {
        bootstrap.Modal.getInstance(modalEl).hide();
        bootstrap.Modal.getOrCreateInstance(document.getElementById('changePassphraseModal')).show();
    }

    document.getElementById('btnOpenChangePassphrase').addEventListener('click', handleBtnOpenChangePassphraseClick);

    function handleBtnForgotPassphraseClick() {
        document.getElementById('passphraseResetPanel').classList.remove('d-none');
        document.getElementById('resetConfirmText').focus();
    }

    document.getElementById('btnForgotPassphrase').addEventListener('click', handleBtnForgotPassphraseClick);
    document.getElementById('btnCancelReset').addEventListener('click', hidePassphraseResetPanel);
    function handleResetConfirmTextInput(e) {
        document.getElementById('btnConfirmReset').disabled = e.target.value.trim() !== RESET_CONFIRM_WORD;
    }

    document.getElementById('resetConfirmText').addEventListener('input', handleResetConfirmTextInput);
    document.getElementById('btnConfirmReset').addEventListener('click', confirmPassphraseReset);

    // Al reabrir, el foco va al input de contraseña del modo activo.
    function handlePassphraseModalShown() {
        const target = passphraseModeIsSetup
            ? document.getElementById('newPassphrase')
            : document.getElementById('unlockPassphrase');
        if (target) target.focus();
    }

    modalEl.addEventListener('shown.bs.modal', handlePassphraseModalShown);
}

function setupChangePassphraseModal() {
    const modalEl = document.getElementById('changePassphraseModal');
    if (!modalEl) return;

    async function submitChange() {
        const errorEl = document.getElementById('changePassphraseError');
        errorEl.textContent = '';
        const cur = document.getElementById('changeCurrent').value;
        const next = document.getElementById('changeNew').value;
        const confirmation = document.getElementById('changeConfirm').value;

        if (next.length < MIN_PASSPHRASE_LENGTH) {
            errorEl.textContent = `La contraseña debe tener mínimo ${MIN_PASSPHRASE_LENGTH} caracteres.`;
            return;
        }
        if (next !== confirmation) {
            errorEl.textContent = 'Las contraseñas nuevas no coinciden.';
            return;
        }

        try {
            // DE6: re-autentica y re-envuelve la DEK; los payloads nunca se re-cifran.
            // crypto.js exige sesión activa (state.ready); si venimos del flujo
            // bloqueado (🔐 Bloquear → unlock → "Cambiar contraseña"), primero
            // desbloqueamos con `cur` — si es incorrecta, WrongPassphraseError
            // cae al catch y el modal permanece (DE5, retry infinito).
            if (!window.fpCrypto.isEncryptionReady()) {
                await window.storage.initKey(cur); // no persiste nada: solo activa estado
            }
            await window.storage.changePassphrase(cur, next);
        } catch (err) {
            errorEl.textContent = window.FPBoot.errorToInlineMessage(err);
            return; // modal permanece abierto; datos intactos
        }

        ['changeCurrent', 'changeNew', 'changeConfirm'].forEach(id => {
            document.getElementById(id).value = '';
        });
        bootstrap.Modal.getInstance(modalEl).hide();
        toast.showSuccess('Contraseña actualizada');
    }

    document.getElementById('btnChangePassphrase').addEventListener('click', submitChange);
    function handleChangePassphraseKeydown(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            submitChange();
        }
    }

    ['changeCurrent', 'changeNew', 'changeConfirm'].forEach(id => {
        document.getElementById(id).addEventListener('keydown', handleChangePassphraseKeydown);
    });
}

// --- Auto-categorización con IA --------------------------------------

function getActiveModelName() {
    if (aiSettings && aiSettings.model) return aiSettings.model;
    return 'IA';
}

async function autoCategorize() {
    const desc = document.getElementById('description').value.trim();
    if (!desc) {
        toast.showWarning('Escribí una descripción primero.');
        return;
    }

    const btn = document.getElementById('btnAutoCat');
    btn.disabled = true;
    btn.textContent = '🤔 Pensando...';

    const categories = getMergedCategories().map(c => `"${c}"`).join(', ');

    try {
        const response = await aiProviders.chatCompletion([
            {
                role: 'system',
                content: 'Sos un asistente financiero. Respondé SOLO con el nombre exacto de la categoría, sin puntos ni explicaciones.'
            },
            {
                role: 'user',
                content: `Clasificá este gasto o ingreso en UNA de estas categorías: ${categories}.\nDescripción: "${desc}"`
            }
        ], { temperature: 0.1, max_tokens: 20 });

        const suggestion = response.text.trim()
            .replace(/^["'*]+|["'*.]+$/g, '')    // saca comillas/asteriscos al inicio/fin
            .replace(/[.,;:!?]+$/, '');            // saca puntuación al final

        if (!suggestion) {
            toast.showWarning('La IA no devolvió una categoría.');
            return;
        }

        // Buscar coincidencia exacta (case insensitive)
        const allCats = getMergedCategories();
        const match = allCats.find(
            c => c.toLowerCase() === suggestion.toLowerCase()
        );

        if (match) {
            document.getElementById('category').value = match;
        } else {
            // Coincidencia parcial
            const partial = allCats.find(
                c => suggestion.toLowerCase().includes(c.toLowerCase()) || c.toLowerCase().includes(suggestion.toLowerCase())
            );
            if (partial) {
                document.getElementById('category').value = partial;
            } else {
                toast.showWarning(`La IA sugirió "${suggestion}" pero no coincide con ninguna categoría. Categorías: ${allCats.join(', ')}`);
            }
        }
    } catch (err) {
        const msg = err.name === 'AbortError'
            ? `La IA tardó demasiado. Verificá la conexión al proveedor.`
            : `No se pudo conectar con la IA. Verificá la configuración del proveedor.`;
        toast.showError(msg);
    } finally {
        btn.disabled = false;
        btn.textContent = '🧠 Auto';
    }
}

// --- Alta, edición y baja ---------------------------------------------------------

async function addEntry({ tipo, monto, categoria, subcategoria, descripcion, fecha, recurringId, metodoPago }) {
    // El método de pago es opcional: solo se guarda si es 'efectivo' o 'banco'.
    const metodo = normalizeMetodoPago(metodoPago);
    const newEntry = {
        id: generateId(),
        tipo,
        monto: parseAmount(monto),
        categoria,
        subcategoria: subcategoria || '',
        descripcion: descripcion.trim(),
        fecha,
        ...(recurringId ? { recurringId } : {}),
        ...(metodo ? { metodoPago: metodo } : {})
    };
    // Persist-first: el array nuevo se persiste ANTES de elegirse en memoria.
    return enqueueWrite(async () => {
        const next = [...entries, newEntry];
        try {
            await saveToStorage(next);
            entries = next;
            render();
            return true;
        } catch (err) {
            console.error('No se pudo guardar el movimiento.', err);
            toast.showError('No se pudo guardar el movimiento. Tu cambio NO se guardó.');
            return false;
        }
    });
}

async function deleteEntry(id) {
    if (!confirm('¿Borrar este movimiento?')) return;
    await enqueueWrite(async () => {
        const next = entries.filter(e => e.id !== id);
        try {
            await saveToStorage(next);
            entries = next;
            render();
        } catch (err) {
            console.error('No se pudo borrar el movimiento.', err);
            toast.showError('No se pudo borrar el movimiento. Tu borrado NO se guardó.');
        }
    });
}

// --- Método de pago -------------------------------------------------

// Opciones del select de método de pago ("Sin indicar" + METODOS_PAGO), con la elegida marcada.
function renderMetodoPagoOptions(selected) {
    const actual = normalizeMetodoPago(selected);
    const sinIndicar = `<option value=""${actual ? '' : ' selected'}>Sin indicar</option>`;
    return sinIndicar + METODOS_PAGO.map(m =>
        `<option value="${escapeHTML(m.value)}"${m.value === actual ? ' selected' : ''}>${escapeHTML(m.emoji)} ${escapeHTML(m.label)}</option>`
    ).join('');
}

// Guarda al instante el método de pago elegido en la tabla (persist-first, como el resto).
async function saveEntryMetodoPago(entryId, metodoPago) {
    const metodo = normalizeMetodoPago(metodoPago);
    await enqueueWrite(async () => {
        const next = entries.map(e => (e.id === entryId ? setMetodoPago(e, metodo) : e));
        try {
            await saveToStorage(next);
            entries = next;
            render();
        } catch (err) {
            // entries conserva el valor previo; el re-render devuelve el select a lo guardado.
            console.error('No se pudo guardar el método de pago.', err);
            toast.showError('No se pudo guardar el movimiento. Tu cambio NO se guardó.');
            render();
        }
    });
}

// --- Emoji por categoría --------------------------------------------

// Texto visible de una categoría con su emoji delante (ya escapado para HTML).
function formatCategoryWithEmoji(categoria, tipo) {
    return `${escapeHTML(getCategoryEmoji(categoria, tipo, customCategories))} ${escapeHTML(categoria)}`;
}

// --- Filtros ------------------------------------------------------

function getFilteredEntries() {
    return filterEntries(entries, {
        type: filterType,
        category: filterCategory,
        monthFrom: filterMonthFrom,
        monthTo: filterMonthTo,
        search: filterSearch
    });
}

// --- Render: Formulario -------------------------------------------

function renderCategories() {
    const datalist = document.getElementById('categoryList');
    const filterSelect = document.getElementById('filterCategory');
    const cats = getMergedCategories();
    // El value queda con el nombre plano (filtros y storage no cambian); el texto lleva el emoji.
    const options = cats.map(c => `<option value="${escapeHTML(c)}">${formatCategoryWithEmoji(c, getCategoryTipo(c, customCategories))}</option>`).join('');
    datalist.innerHTML = options;
    // El filtro de categoría arranca con la opción "Todas"
    filterSelect.innerHTML = '<option value="">Todas</option>' + options;
}

// --- Edición inline en la tabla ------------------------------------

// Cancela la edición inline y re-renderiza la tabla
function cancelInlineEdit() {
    inlineEditingId = null;
    inlineEditField = null;
    renderTable();
}

// Guarda los valores de los inputs inline en la entry correspondiente
async function saveInlineEdit(entryId) {
    const row = document.querySelector(`tr[data-entry-id="${entryId}"]`);
    if (!row) return;

    const entry = entries.find(e => e.id === entryId);
    if (!entry) return;

    // Extraer valores de los inputs de la fila
    const fechaInput = row.querySelector('.inline-edit-fecha');
    const tipoInput = row.querySelector('.inline-edit-tipo');
    const catInput = row.querySelector('.inline-edit-categoria');
    const subInput = row.querySelector('.inline-edit-subcategoria');
    const descInput = row.querySelector('.inline-edit-descripcion');
    const montoInput = row.querySelector('.inline-edit-monto');

    const values = {
        fecha: fechaInput ? fechaInput.value : entry.fecha,
        tipo: tipoInput ? tipoInput.value : entry.tipo,
        categoria: catInput ? catInput.value : entry.categoria,
        subcategoria: subInput ? subInput.value : entry.subcategoria,
        descripcion: descInput ? descInput.value : entry.descripcion,
        monto: montoInput ? montoInput.value : entry.monto
    };

    const result = parseEntryFromRow(values);

    if (result.errors) {
        toast.showError(result.errors[0]);
        return;
    }

    inlineEditingId = null;
    inlineEditField = null;

    // Persist-first: la entry se actualiza en memoria solo si el save tiene éxito.
    await enqueueWrite(async () => {
        const next = entries.map(e =>
            e.id === entryId
                ? { ...e, fecha: result.fecha, tipo: result.tipo, categoria: result.categoria, subcategoria: result.subcategoria, descripcion: result.descripcion, monto: result.monto }
                : e
        );
        try {
            await saveToStorage(next);
            entries = next;
            render();
        } catch (err) {
            // entries conserva la entry original; el re-render no pinta lo no guardado.
            console.error('No se pudo guardar el movimiento.', err);
            toast.showError('No se pudo guardar el movimiento. Tu cambio NO se guardó.');
            render();
        }
    });
}

// Genera el HTML para una celda editable (input inline)
// Nombres accesibles de cada campo editable en línea.
const INLINE_FIELD_LABELS = {
    fecha: 'Fecha',
    tipo: 'Tipo',
    categoria: 'Categoría',
    subcategoria: 'Subcategoría',
    descripcion: 'Descripción',
    monto: 'Monto'
};

function renderEditableCell(entry, field, value) {
    const inputClass = 'form-control form-control-sm';
    const ariaLabel = INLINE_FIELD_LABELS[field];

    if (field === 'tipo') {
        const options = Object.keys(TIPO_LABELS).map(val => ({
            val,
            label: formatTipoBadge(val),
            sel: entry.tipo === val ? ' selected' : ''
        }));
        const opts = options.map(o => `<option value="${o.val}"${o.sel}>${o.label}</option>`).join('');
        return `<select aria-label="${ariaLabel}" class="${inputClass} inline-edit-${field}" data-field="${field}" data-entry-id="${escapeHTML(String(entry.id))}">${opts}</select>`;
    }

    if (field === 'categoria') {
        const cats = getMergedCategories().map(c => `<option value="${escapeHTML(c)}">`).join('');
        return `<input type="text" aria-label="${ariaLabel}" class="${inputClass} inline-edit-${field}" value="${escapeHTML(value || '')}" list="inlineCatList-${escapeHTML(String(entry.id))}" data-field="${field}" data-entry-id="${escapeHTML(String(entry.id))}"><datalist id="inlineCatList-${escapeHTML(String(entry.id))}">${cats}</datalist>`;
    }

    if (field === 'subcategoria') {
        return `<input type="text" aria-label="${ariaLabel}" class="${inputClass} inline-edit-${field}" value="${escapeHTML(value || '')}" data-field="${field}" data-entry-id="${escapeHTML(String(entry.id))}">`;
    }

    const inputType = field === 'fecha' ? 'date' : field === 'monto' ? 'number' : 'text';
    const stepAttr = field === 'monto' ? ' step="0.01" min="0"' : '';
    const maxlengthAttr = field === 'descripcion' ? ' maxlength="100"' : '';
    const inputTypeClass = field === 'monto' ? 'form-control form-control-sm text-end' : inputClass;
    return `<input type="${inputType}" aria-label="${ariaLabel}" class="${inputTypeClass} inline-edit-${field}" value="${field === 'monto' ? escapeHTML(String(entry.monto)) : escapeHTML(value || '')}"${stepAttr}${maxlengthAttr} data-field="${field}" data-entry-id="${escapeHTML(String(entry.id))}">`;
}

// Inicia edición inline de una celda individual
function startInlineCellEdit(entryId, field) {
    inlineEditingId = entryId;
    inlineEditField = field;
    renderTable();
    // Enfocar el input recién creado
    const input = document.querySelector(`.inline-edit-${field}[data-entry-id="${entryId}"]`);
    if (input) {
        input.focus();
        input.select();
    }
}

// Inicia edición inline de toda la fila
function startInlineRowEdit(entryId) {
    inlineEditingId = entryId;
    inlineEditField = null;
    renderTable();
    // Enfocar el primer input (fecha)
    const firstInput = document.querySelector(`tr[data-entry-id="${entryId}"] .inline-edit-fecha`);
    if (firstInput) firstInput.focus();
}

// --- Render: Tabla ------------------------------------------------

function renderTable() {
    const tbody = document.getElementById('expensesTable');
    const emptyMessage = document.getElementById('emptyMessage');
    const filtered = getFilteredEntries();

    if (filtered.length === 0) {
        tbody.innerHTML = '';
        emptyMessage.classList.remove('d-none');
        return;
    }

    emptyMessage.classList.add('d-none');

    // Ordenamos por fecha descendente (más reciente arriba)
    const sorted = [...filtered].sort((a, b) => b.fecha.localeCompare(a.fecha));

    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const budgetProgress = calculateBudgetProgress(entries, budgets, currentMonth);
    const budgetMap = Object.fromEntries(budgetProgress.map(p => [p.categoria, p]));

    tbody.innerHTML = sorted.map(e => {
        const isIncome = e.tipo === 'income';
        const badgeClass = isIncome ? 'bg-success' : e.tipo === 'savings' ? 'bg-warning text-dark' : 'bg-danger';
        const badgeText = formatTipoBadge(e.tipo);
        const montoClass = isIncome ? 'text-success fw-bold' : 'monto';

        // Determinar si esta fila está en modo edición inline
        const isInlineEditing = inlineEditingId === e.id;
        const isSingleField = isInlineEditing && inlineEditField !== null;
        const isRowEdit = isInlineEditing && inlineEditField === null;

        // Badge de presupuesto para gastos
        const catText = formatCategoryWithEmoji(e.categoria, e.tipo);
        let catBadge = `<span class="badge bg-secondary">${catText}</span>`;
        if (!isIncome && budgetMap[e.categoria]) {
            const bp = budgetMap[e.categoria];
            let badgeCls = 'bg-success';
            if (bp.estado === 'advertencia') badgeCls = 'bg-warning text-dark';
            else if (bp.estado === 'excedido') badgeCls = 'bg-danger';
            catBadge = `<span class="badge ${badgeCls}" title="${bp.porcentaje}% usado">${catText}</span>`;
        }

        // Subcategoría badge
        const subBadge = e.subcategoria ? `<span class="badge bg-info text-dark ms-1">${escapeHTML(e.subcategoria)}</span>` : '';

        // Celda de fecha: editable si edición inline activa
        const fechaCell = isRowEdit || (isSingleField && inlineEditField === 'fecha')
            ? renderEditableCell(e, 'fecha', e.fecha)
            : escapeHTML(e.fecha);

        // Celda de tipo: editable si edición inline activa
        const tipoCell = isRowEdit || (isSingleField && inlineEditField === 'tipo')
            ? renderEditableCell(e, 'tipo', e.tipo)
            : `<span class="badge ${badgeClass}">${badgeText}</span>`;

        // Celda de categoría: editable si edición inline activa
        const catCell = isRowEdit || (isSingleField && inlineEditField === 'categoria')
            ? renderEditableCell(e, 'categoria', e.categoria)
            : `${catBadge}${subBadge}`;

        // Celda de subcategoría: editable solo en edición de fila completa
        const subCell = isRowEdit
            ? renderEditableCell(e, 'subcategoria', e.subcategoria)
            : '';

        // Celda de descripción: editable si edición inline activa
        const descCell = isRowEdit || (isSingleField && inlineEditField === 'descripcion')
            ? renderEditableCell(e, 'descripcion', e.descripcion)
            : (e.descripcion ? escapeHTML(e.descripcion) : '<span class="text-muted">—</span>');

        // Celda de monto: editable si edición inline activa
        const montoCell = isRowEdit || (isSingleField && inlineEditField === 'monto')
            ? renderEditableCell(e, 'monto', e.monto)
            : `${isIncome ? '+' : '-'}${fmt(e.monto)}`;

        // Clases para celdas en modo edición inline
        const editCls = isInlineEditing ? ' inline-editing' : '';

        // Celda de método de pago: select que guarda al cambiar, con fondo pastel según el método
        const metodo = normalizeMetodoPago(e.metodoPago);
        const metodoCls = metodo ? ` metodo-pago-${metodo}` : '';
        const pagoCell = `<select class="form-select form-select-sm metodo-pago-select${metodoCls}" data-entry-id="${escapeHTML(e.id)}" aria-label="Método de pago de ${escapeHTML(e.descripcion || e.categoria || e.fecha)}">${renderMetodoPagoOptions(metodo)}</select>`;

        return `
        <tr data-entry-id="${escapeHTML(e.id)}">
            <td class="${isInlineEditing ? 'inline-editing' : ''}">${fechaCell}</td>
            <td>${tipoCell}</td>
            <td>${catCell}${subCell ? ' ' + subCell : ''}</td>
            <td>${descCell}</td>
            <td class="text-end ${montoClass}${editCls}">${montoCell}</td>
            <td>${pagoCell}</td>
            <td class="text-end">
                <button class="btn btn-sm btn-outline-primary me-1" data-id="${escapeHTML(e.id)}" data-action="edit" aria-label="Editar movimiento">
                    ✏️
                </button>
                <button class="btn btn-sm btn-outline-danger" data-id="${escapeHTML(e.id)}" data-action="delete" aria-label="Eliminar movimiento">
                    🗑️
                </button>
            </td>
        </tr>`;
    }).join('');
}

// --- Render: Resumen ----------------------------------------------

function renderSummary() {
    const filtered = getFilteredEntries();
    const { totalIncome, totalExpenses, totalSavings, balance } = calculateBalance(filtered);

    document.getElementById('totalIncome').textContent = fmt(totalIncome);
    document.getElementById('totalExpenses').textContent = fmt(totalExpenses);
    document.getElementById('totalSavings').textContent = fmt(totalSavings);

    const balanceEl = document.getElementById('totalBalance');
    balanceEl.textContent = fmt(Math.abs(balance));
    balanceEl.parentElement.className = 'card text-bg-' + (balance >= 0 ? 'success' : 'danger') + ' shadow-sm';

    document.getElementById('totalHeader').textContent =
        'Balance: ' + (balance >= 0 ? '' : '-') + fmt(Math.abs(balance));
}

// --- Render: Gráficos ---------------------------------------------

let chartExpenses = null;
let chartIncome = null;

function renderCharts() {
    const chartEmpty = document.getElementById('chartEmpty');
    const hasExpenses = entries.some(e => e.tipo === 'expense');
    const hasIncome = entries.some(e => e.tipo === 'income');

    if (entries.length === 0) {
        chartEmpty.classList.remove('d-none');
        document.getElementById('chartExpenses').classList.add('d-none');
        document.getElementById('chartIncome').classList.add('d-none');
        // Destruir también las instancias previas: si quedaban charts con
        // datos de antes del bloqueo, deben liberarse (no dejar datos en
        // memoria inspeccionables por DevTools).
        if (chartExpenses) { chartExpenses.destroy(); chartExpenses = null; }
        if (chartIncome) { chartIncome.destroy(); chartIncome = null; }
        return;
    }

    chartEmpty.classList.add('d-none');
    document.getElementById('chartExpenses').classList.remove('d-none');
    document.getElementById('chartIncome').classList.remove('d-none');

    // Destruir charts anteriores
    if (chartExpenses) { chartExpenses.destroy(); chartExpenses = null; }
    if (chartIncome) { chartIncome.destroy(); chartIncome = null; }

    const gridColor = getComputedStyle(document.documentElement).getPropertyValue('--bs-border-color').trim() || '#dee2e6';

    function buildPieData(entries, tipo) {
        const filtered = entries.filter(e => e.tipo === tipo);
        const map = filtered.reduce((acc, e) => ({ ...acc, [e.categoria]: (acc[e.categoria] || 0) + e.monto }), {});
        const labels = Object.keys(map);
        const data = Object.values(map);
        const colors = generateColors(labels.length, tipo);
        return {
            labels,
            datasets: [{ data, backgroundColor: colors, borderWidth: 1, borderColor: gridColor }]
        };
    }

    function generateColors(count, tipo) {
        // Ángulo dorado (~137.5°) — distribuye colores con máxima distancia visual
        const hueStart = tipo === 'income' ? 140 : 0;
        const goldenAngle = 137.508;
        return Array.from({ length: count }, (_, i) => {
            const hue = (hueStart + i * goldenAngle) % 360;
            const sat = 65 + (i % 2) * 12;
            const light = 43 + (i % 3) * 7;
            return `hsl(${Math.round(hue)}, ${sat}%, ${light}%)`;
        });
    }

    const ctxExpenses = document.getElementById('chartExpenses').getContext('2d');
    const ctxIncome = document.getElementById('chartIncome').getContext('2d');

    if (hasExpenses) {
        chartExpenses = new Chart(ctxExpenses, {
            type: 'doughnut',
            data: buildPieData(entries, 'expense'),
            options: {
                responsive: true,
                plugins: {
                    legend: { position: 'bottom', labels: { color: getComputedStyle(document.documentElement).getPropertyValue('--bs-body-color').trim() || '#212529' } }
                }
            }
        });
    }

    if (hasIncome) {
        chartIncome = new Chart(ctxIncome, {
            type: 'doughnut',
            data: buildPieData(entries, 'income'),
            options: {
                responsive: true,
                plugins: {
                    legend: { position: 'bottom', labels: { color: getComputedStyle(document.documentElement).getPropertyValue('--bs-body-color').trim() || '#212529' } }
                }
            }
        });
    }
}

// --- Modo oscuro --------------------------------------------------

function loadDarkMode() {
    const saved = localStorage.getItem(DARK_MODE_KEY);
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    return saved !== null ? saved === 'dark' : prefersDark;
}

function applyDarkMode(dark) {
    document.documentElement.setAttribute('data-bs-theme', dark ? 'dark' : 'light');
    const btnDark = document.getElementById('btnDarkMode');
    btnDark.textContent = dark ? '☀️' : '🌙';
    btnDark.setAttribute('aria-pressed', String(dark));
    localStorage.setItem(DARK_MODE_KEY, dark ? 'dark' : 'light');
}

function toggleDarkMode() {
    const current = document.documentElement.getAttribute('data-bs-theme');
    const dark = current !== 'dark';
    applyDarkMode(dark);
    // Re-render charts con nuevos colores
    renderCharts();
    renderFamilyBudget();
}

// --- Render: Dashboard ----------------------------------------------

function renderDashboard() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const currentMonth = `${year}-${String(month).padStart(2, '0')}`;
    const daysLeft = getDaysInMonth(year, month) - now.getDate();

    const avg = calculateDailyAverage(entries, currentMonth);
    const projection = calculateProjection(entries, currentMonth);
    const comparison = calculateComparison(entries, currentMonth);

    document.getElementById('dashAvgDaily').textContent = fmt(avg);
    document.getElementById('dashProjection').textContent = fmt(projection);

    // Comparativa
    const compEl = document.getElementById('dashComparison');
    if (comparison.prevExpenses === 0 && comparison.currentExpenses === 0) {
        compEl.textContent = '—';
        compEl.className = 'h4 mb-0 text-muted';
    } else if (comparison.prevExpenses === 0) {
        compEl.textContent = fmt(comparison.currentExpenses);
        compEl.className = 'h4 mb-0 text-danger';
    } else {
        const sign = comparison.delta >= 0 ? '+' : '';
        const pct = comparison.percent.toFixed(1);
        compEl.textContent = `${sign}${pct}%`;
        compEl.className = 'h4 mb-0 ' + (comparison.delta <= 0 ? 'text-success' : 'text-danger');
    }

    document.getElementById('dashDaysLeft').textContent = daysLeft;
}

// --- Recomendaciones financieras (IA) --------------------------------

async function renderRecommendations() {
    const emptyEl = document.getElementById('recommendationsEmpty');
    const loadingEl = document.getElementById('recommendationsLoading');
    const noDataEl = document.getElementById('recommendationsNoData');
    const resultEl = document.getElementById('recommendationsResult');
    const listEl = document.getElementById('recommendationsList');
    const btn = document.getElementById('btnAnalyzeFinance');
    const btnCancel = document.getElementById('btnCancelAnalyze');

    // Verificar si hay datos
    if (entries.length === 0) {
        emptyEl.classList.add('d-none');
        loadingEl.classList.add('d-none');
        noDataEl.classList.remove('d-none');
        resultEl.classList.add('d-none');
        return;
    }

    // Mostrar loading, ocultar otros
    emptyEl.classList.add('d-none');
    noDataEl.classList.add('d-none');
    resultEl.classList.add('d-none');
    loadingEl.classList.remove('d-none');
    document.getElementById('recommendationsLoadingText').textContent =
        `Analizando tus finanzas con ${getActiveModelName()}...`;
    btn.disabled = true;
    btnCancel.disabled = false;
    btnCancel.textContent = '✋ Cancelar análisis';
    btnCancel.classList.remove('d-none');
    // La cancelación del usuario aborta la petición en vuelo (ver fetchWithTimeout).
    analyzeController = new AbortController();

    // Calcular datos financieros del mes actual
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const monthEntries = entries.filter(e => e.fecha.startsWith(currentMonth));
    const { totalIncome, totalExpenses, balance } = calculateBalance(monthEntries);
    const dailyAvg = calculateDailyAverage(entries, currentMonth);
    const comparison = calculateComparison(entries, currentMonth);
    const budgetProgress = calculateBudgetProgress(entries, budgets, currentMonth);

    // Top 5 categorías de gasto (con subcategorías)
    const expensesByCategory = monthEntries
        .filter(e => e.tipo === 'expense')
        .reduce((acc, e) => {
            const current = acc[e.categoria] || { total: 0, subs: {} };
            const subs = e.subcategoria
                ? { ...current.subs, [e.subcategoria]: (current.subs[e.subcategoria] || 0) + e.monto }
                : current.subs;
            return { ...acc, [e.categoria]: { total: current.total + e.monto, subs } };
        }, {});
    const topCategories = Object.entries(expensesByCategory)
        .sort(([, a], [, b]) => b.total - a.total)
        .slice(0, 5)
        .map(([cat, data]) => {
            const subList = Object.entries(data.subs)
                .sort(([, a], [, b]) => b - a)
                .map(([sub, amt]) => `${sub}: ${formatAmount(amt, { currency: 'EUR' })}`)
                .join('; ');
            return subList
                ? `${cat} (${formatAmount(data.total, { currency: 'EUR' })}): ${subList}`
                : `${cat}: ${formatAmount(data.total, { currency: 'EUR' })}`;
        }).join('\n  ') || 'Sin datos';

    // Estado de presupuestos
    const budgetStatus = budgetProgress.length > 0
        ? budgetProgress.map(p => {
            const icon = p.estado === 'excedido' ? '❌' : p.estado === 'advertencia' ? '⚠️' : '✅';
            return `${p.categoria}: ${p.porcentaje}% (${icon} ${p.estado})`;
        }).join(', ')
        : 'Sin presupuestos configurados';

    // Comparativa mes anterior
    const comparisonText = comparison.prevExpenses > 0
        ? `Gastos actuales: ${formatAmount(comparison.currentExpenses, { currency: 'EUR' })}, mes anterior: ${formatAmount(comparison.prevExpenses, { currency: 'EUR' })} (${comparison.delta >= 0 ? '+' : ''}${comparison.percent.toFixed(1)}%)`
        : 'Sin datos del mes anterior';

    // Construir prompt
    const prompt = `Sos un asistente financiero personal. Analizá estos datos y dale 3-5 consejos concretos y accionables para mejorar las finanzas del usuario. Sé directo, usa números reales, y priorizá el consejo más impactante primero.

Datos del mes:
- Ingresos: ${formatAmount(totalIncome, { currency: 'EUR' })}
- Gastos: ${formatAmount(totalExpenses, { currency: 'EUR' })}
- Balance: ${formatAmount(balance, { currency: 'EUR' })}
- Promedio diario: ${formatAmount(dailyAvg, { currency: 'EUR' })}
- Top categorías de gasto (con desglose por subcategoría):
  ${topCategories}
- Presupuestos: ${budgetStatus}
- ${comparisonText}

Respondé en español, formato:
1. [Consejo concreto con número]
2. [Consejo concreto con número]
...`;

    try {
        const response = await aiProviders.chatCompletion([
            { role: 'system', content: 'Sos un asistente financiero personal experto.' },
            { role: 'user', content: prompt }
        ], { temperature: 0.3, max_tokens: 500, signal: analyzeController.signal });

        const text = response.text;

        // Parsear consejos numerados (1. ... 2. ... etc.)
        const recommendations = text
            .split(/\n/)
            .map(line => line.replace(/^\d+[\.\)]\s*/, '').trim())
            .filter(line => line.length > 0);

        if (recommendations.length === 0) {
            toast.showWarning('La IA no devolvió recomendaciones. Intentá de nuevo.');
            loadingEl.classList.add('d-none');
            emptyEl.classList.remove('d-none');
            return;
        }

        // Renderizar recomendaciones
        listEl.innerHTML = recommendations
            .map(rec => `<li class="mb-2">${escapeHTML(rec)}</li>`)
            .join('');

        loadingEl.classList.add('d-none');
        resultEl.classList.remove('d-none');
        toast.showSuccess('Recomendaciones generadas correctamente.');
    } catch (err) {
        console.error('Error con IA:', err);
        let msg;
        if (err && err.name === 'AbortError') {
            msg = 'Análisis cancelado.';
        } else if (err && /tardó más de/.test(err.message)) {
            msg = 'La IA tardó demasiado. Verificá la conexión al proveedor.';
        } else {
            msg = 'No se pudo conectar con la IA. Verificá la configuración del proveedor.';
        }
        toast.showError(msg);
        loadingEl.classList.add('d-none');
        emptyEl.classList.remove('d-none');
    } finally {
        btn.disabled = false;
        btnCancel.classList.add('d-none');
        analyzeController = null;
    }
}

// --- Render: Gráfico de tendencia -----------------------------------

let chartTrend = null;
let analyzeController = null; // AbortController del análisis en curso (cancelación por usuario)

function renderTrendChart() {
    const canvas = document.getElementById('chartTrend');
    const emptyEl = document.getElementById('trendEmpty');
    const trend = calculateMonthlyTrend(entries, 12);

    const hasData = trend.some(t => t.gastos > 0 || t.ingresos > 0);

    if (!hasData) {
        canvas.classList.add('d-none');
        emptyEl.classList.remove('d-none');
        if (chartTrend) { chartTrend.destroy(); chartTrend = null; }
        return;
    }

    emptyEl.classList.add('d-none');
    canvas.classList.remove('d-none');

    const gridColor = getComputedStyle(document.documentElement).getPropertyValue('--bs-border-color').trim() || '#dee2e6';
    const textColor = getComputedStyle(document.documentElement).getPropertyValue('--bs-body-color').trim() || '#212529';

    const labels = trend.map(t => t.label);
    const gastos = trend.map(t => t.gastos);
    const ingresos = trend.map(t => t.ingresos);

    if (chartTrend) { chartTrend.destroy(); chartTrend = null; }

    const ctx = canvas.getContext('2d');
    chartTrend = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets: [
                {
                    label: 'Gastos',
                    data: gastos,
                    borderColor: '#dc3545',
                    backgroundColor: 'rgba(220, 53, 69, 0.1)',
                    fill: true,
                    tension: 0.3,
                    pointRadius: 4,
                    pointHoverRadius: 6
                },
                {
                    label: 'Ingresos',
                    data: ingresos,
                    borderColor: '#198754',
                    backgroundColor: 'rgba(25, 135, 84, 0.1)',
                    fill: true,
                    tension: 0.3,
                    pointRadius: 4,
                    pointHoverRadius: 6
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { position: 'bottom', labels: { color: textColor } },
                tooltip: {
                    callbacks: {
                        label: (context) => `${context.dataset.label}: ${fmt(context.raw)}`
                    }
                }
            },
            scales: {
                x: { grid: { color: gridColor }, ticks: { color: textColor } },
                y: {
                    grid: { color: gridColor },
                    ticks: { color: textColor, callback: v => fmt(v) },
                    beginAtZero: true
                }
            }
        }
    });
}

let budgets = {}; // { categoria: monto }

async function loadBudgets() {
    try {
        budgets = await storage.loadBudgets() || {};
    } catch (err) {
        if (isEncryptedStorageReadError(err)) throw err;
        budgets = {};
    }
}

function renderBudgets() {
    const container = document.getElementById('budgetsContainer');
    const emptyEl = document.getElementById('budgetsEmpty');
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const progress = calculateBudgetProgress(entries, budgets, currentMonth);

    if (progress.length === 0) {
        container.innerHTML = '';
        emptyEl.classList.remove('d-none');
        return;
    }

    emptyEl.classList.add('d-none');
    container.innerHTML = progress.map(p => {
        const pct = p.porcentaje;
        let badgeClass = 'bg-success';
        if (p.estado === 'advertencia') badgeClass = 'bg-warning text-dark';
        else if (p.estado === 'excedido') badgeClass = 'bg-danger';
        return `
        <div class="col-md-4 col-6">
            <div class="card">
                <div class="card-body">
                    <div class="d-flex justify-content-between align-items-center mb-1">
                        <span class="badge bg-secondary">${escapeHTML(p.categoria)}</span>
                        <span class="badge ${badgeClass}">${p.estado.toUpperCase()}</span>
                    </div>
                    <div class="progress progress-thin mb-1">
                        <div class="progress-bar ${badgeClass}" role="progressbar" aria-label="Uso del presupuesto de ${escapeHTML(p.categoria)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(pct, 100)}" data-width="${Math.min(pct, 100)}"></div>
                    </div>
                    <small class="text-muted">${fmt(p.actual)} / ${fmt(p.presupuesto)} (${pct}%)</small>
                </div>
            </div>
        </div>`;
    }).join('');

    // El ancho se asigna por CSSOM (no por atributo style) para no depender de style-src 'unsafe-inline'.
    container.querySelectorAll('[data-width]').forEach(bar => {
        bar.style.width = `${bar.dataset.width}%`;
    });
}

function setupBudgetModal() {
    const formFields = document.getElementById('budgetFormFields');
    const saveBtn = document.getElementById('btnSaveBudgets');

    // Input del presupuesto de una categoría (el id budget-<índice> sigue el orden de getMergedCategories).
    function renderBudgetInput(cat, index) {
        const value = budgets[cat] || '';
        return `
            <div class="col-md-6">
                <label class="form-label" for="budget-${index}">${formatCategoryWithEmoji(cat, getCategoryTipo(cat, customCategories))}</label>
                <div class="input-group">
                    <span class="input-group-text">€</span>
                    <input type="number" id="budget-${index}" class="form-control budget-input" data-category="${escapeHTML(cat)}" step="0.01" min="0" value="${value}" placeholder="Sin límite">
                </div>
            </div>`;
    }

    // Un fondo anual no lleva input: su ahorro se planifica con la cuota mensual del fondo.
    function renderBudgetFundHint(fondo) {
        return `
            <div class="col-md-6">
                <p class="small mb-0 fondo-detalle">${escapeHTML(fondo.emoji)} ${escapeHTML(fondo.nombre)}: se planifica con su cuota de ${fmt(calculateFundQuota(fondo.montoAnual))}/mes (pestaña Fondos anuales).</p>
            </div>`;
    }

    // Llenar formulario con todas las categorías vigentes (se reconstruye al abrir
    // el modal para reflejar categorías creadas o borradas y presupuestos actuales),
    // agrupadas bajo Fijos / Variables / Ahorro / Ingresos.
    function fillBudgetForm() {
        const allCats = getMergedCategories();
        const fondos = listFunds(customCategories);
        const grupos = groupCategoriesForPlan(allCats, customCategories);
        const secciones = [
            { clave: 'fijo', titulo: '🏠 Fijos' },
            { clave: 'variable', titulo: '🛒 Variables' },
            { clave: 'ahorro', titulo: '🐷 Ahorro' },
            { clave: 'ingresos', titulo: '💰 Ingresos' }
        ];
        formFields.innerHTML = secciones.map(({ clave, titulo }) => {
            const campos = grupos[clave].map(cat => {
                const fondo = fondos.find(f => f.nombre === cat);
                return fondo ? renderBudgetFundHint(fondo) : renderBudgetInput(cat, allCats.indexOf(cat));
            }).join('');
            const vacio = '<p class="small text-muted mb-0">Sin categorías en este grupo (podés crearlas en 🏷️ Categorías).</p>';
            return `
            <div class="col-12"><h6 class="budget-group-title grupo-${clave} mb-0">${titulo}</h6></div>
            ${campos || `<div class="col-12">${vacio}</div>`}`;
        }).join('');
    }
    document.getElementById('budgetModal').addEventListener('show.bs.modal', fillBudgetForm);

    // Guardar
    async function saveBudgets() {
        const inputs = [...document.querySelectorAll('.budget-input')];
        // Los fondos no tienen input: se conserva su presupuesto previo para no perderlo al guardar.
        const nombresFondos = listFunds(customCategories).map(fondo => fondo.nombre);
        const presupuestosFondos = Object.entries(budgets).filter(([cat]) => nombresFondos.includes(cat));
        const newBudgets = Object.fromEntries([
            ...presupuestosFondos,
            ...inputs
                .filter(input => input.value && parseAmount(input.value) > 0)
                .map(input => [input.dataset.category, parseAmount(input.value)])
        ]);
        try {
            await storage.saveBudgets(newBudgets);
            budgets = newBudgets;
            renderBudgets();
            render(); // actualiza badges en tabla
            bootstrap.Modal.getInstance(document.getElementById('budgetModal')).hide();
        } catch (err) {
            console.error('No se pudieron guardar los presupuestos.', err);
            toast.showError('No se pudieron guardar los presupuestos.');
        }
    }

    saveBtn.onclick = saveBudgets;
}

// --- Recurrentes ----------------------------------------------------

let recurring = []; // array de { id, tipo, monto, categoria, descripcion, diaMes, fechaInicio, activo }

async function loadRecurring() {
    try {
        recurring = await storage.loadRecurring() || [];
    } catch (err) {
        if (isEncryptedStorageReadError(err)) throw err;
        recurring = [];
    }
}

// Verificar y generar recurrentes para el mes actual
// Mes anterior a 'YYYY-MM' (marcador de "generado hasta" de un recurrente nuevo).
function previousMonth(month) {
    const [year, mon] = month.split('-').map(Number);
    return mon > 1 ? `${year}-${String(mon - 1).padStart(2, '0')}` : `${year - 1}-12`;
}

// Genera los movimientos recurrentes pendientes. Cada recurrente guarda
// `generadoHasta` (último mes ya procesado): así un mes sin abrir la app se
// completa al volver, y una entry generada que el usuario borró o editó no se
// vuelve a crear. Un recurrente sin marcador (creado antes de este cambio)
// arranca desde el mes actual para no regenerar historial viejo.
async function checkAndGenerateRecurring() {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const today = now.getDate();
    let markersChanged = false;

    // Se usa push a propósito: los await del bucle obligan a procesar cada recurrente en orden.
    const updated = [];
    for (const r of recurring) {
        let allSaved = true;
        const from = r.generadoHasta ? listMonths(r.generadoHasta, currentMonth)[1] : currentMonth;
        // generadoHasta === currentMonth => listMonths(...)[1] es undefined: nada pendiente.
        if (from) {
            if (r.activo) {
                for (const month of listMonths(from, currentMonth)) {
                    for (const entry of generateRecurringEntries([r], entries, month)) {
                        if (!(await addEntry(entry))) allSaved = false;
                    }
                }
            }
            // Si el día del mes actual aún no llegó, ese mes queda pendiente.
            // Si falló algún alta, el marcador no avanza: se reintenta al próximo arranque.
            const processedUpTo = r.diaMes <= today ? currentMonth : previousMonth(currentMonth);
            if (allSaved && processedUpTo !== r.generadoHasta) {
                markersChanged = true;
                updated.push({ ...r, generadoHasta: processedUpTo });
                continue;
            }
        }
        updated.push(r);
    }

    if (!markersChanged) return;
    try {
        await storage.saveRecurring(updated);
        recurring = updated;
    } catch (err) {
        console.error('No se pudo actualizar el estado de los recurrentes.', err);
    }
}

function renderRecurring() {
    const container = document.getElementById('recurringContainer');
    const emptyEl = document.getElementById('recurringEmpty');

    if (recurring.length === 0) {
        container.innerHTML = '';
        emptyEl.classList.remove('d-none');
        return;
    }

    emptyEl.classList.add('d-none');
    container.innerHTML = recurring.map(r => {
        const tipoBadge = r.tipo === 'income' ? 'bg-success' : 'bg-danger';
        const tipoText = formatTipoBadge(r.tipo);
        const activoBadge = r.activo ? 'bg-success' : 'bg-secondary';
        const activoText = r.activo ? 'Activo' : 'Inactivo';

        return `
        <div class="col-md-6 col-lg-4">
            <div class="card">
                <div class="card-body">
                    <div class="d-flex justify-content-between align-items-center mb-2">
                        <span class="badge ${tipoBadge}">${tipoText}</span>
                        <span class="badge ${activoBadge}">${activoText}</span>
                    </div>
                    <h6 class="mb-1">${escapeHTML(r.descripcion)}</h6>
                    <small class="text-muted">${escapeHTML(r.categoria)} • Día ${escapeHTML(String(r.diaMes))} • ${fmt(r.monto)}</small>
                    <div class="btn-group btn-group-sm mt-2 w-100">
                        <button type="button" class="btn btn-outline-secondary toggle-recurring" data-id="${escapeHTML(r.id)}" data-activo="${r.activo}">
                            ${r.activo ? 'Pausar' : 'Activar'}
                        </button>
                        <button type="button" class="btn btn-outline-danger delete-recurring" data-id="${escapeHTML(r.id)}">
                            Eliminar
                        </button>
                    </div>
                </div>
            </div>
        </div>`;
    }).join('');
}

function setupRecurringModal() {
    const addBtn = document.getElementById('btnAddRecurring');
    const list = document.getElementById('recurringList');

    function addRecurring() {
        const div = document.getElementById('recurringFormTemplate').content.firstElementChild.cloneNode(true);
        const formId = generateId();
        div.querySelectorAll('[data-control]').forEach(control => {
            control.id = `${formId}-${control.dataset.control}`;
        });
        div.querySelectorAll('[data-for]').forEach(label => {
            label.htmlFor = `${formId}-${label.dataset.for}`;
        });
        div.querySelector('.rec-categoria').insertAdjacentHTML('beforeend',
            getMergedCategories().map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join(''));
        div.querySelector('.rec-fechaInicio').value = todayISO().slice(0, 7);
        list.prepend(div);

        async function saveRecurring() {
            const tipo = div.querySelector('.rec-tipo').value;
            const monto = parseAmount(div.querySelector('.rec-monto').value);
            const categoria = div.querySelector('.rec-categoria').value;
            const descripcion = div.querySelector('.rec-descripcion').value.trim();
            const diaMes = Number(div.querySelector('.rec-diaMes').value);
            const fechaInicio = div.querySelector('.rec-fechaInicio').value;

            if (!categoria || !descripcion || !fechaInicio) {
                toast.showWarning('Completá todos los campos.');
                return;
            }
            if (!(monto > 0)) {
                toast.showWarning('El monto debe ser mayor a 0.');
                return;
            }
            if (!Number.isInteger(diaMes) || diaMes < 1 || diaMes > 31) {
                toast.showWarning('El día debe ser un número entero entre 1 y 31.');
                return;
            }

            const newRecurring = {
                id: generateId(),
                tipo,
                monto,
                categoria,
                descripcion,
                diaMes,
                fechaInicio,
                activo: true,
                generadoHasta: previousMonth(fechaInicio)
            };

            const next = [...recurring, newRecurring];
            try {
                await storage.saveRecurring(next);
                recurring = next;
                renderRecurring();
                div.remove();
            } catch (err) {
                console.error('No se pudo guardar el recurrente.', err);
                toast.showError('No se pudo guardar el recurrente.');
            }
        }

        function cancelRecurring() {
            div.remove();
        }

        div.querySelector('.save-recurring').onclick = saveRecurring;
        div.querySelector('.cancel-recurring').onclick = cancelRecurring;
    }

    addBtn.onclick = addRecurring;

    renderRecurring();
}

// --- Render principal ---------------------------------------------

// Presupuesto familiar (src/family-budget-ui.js): recibe el estado en memoria y los helpers por argumento.
function renderFamilyBudget() {
    familyBudgetUI.render(
        { entries, customCategories, budgets },
        {
            fmt,
            Chart: window.Chart,
            finance: {
                GRUPOS, METODOS_PAGO, NOMBRES_MESES,
                calculateFamilyMonth, calculateAnnualPlan, calculateFundStatus, calculateProgressPercent,
                listFunds, getCategoryEmoji, validateEntry, escapeHTML, todayISO
            },
            addEntry,
            showError: toast.showError,
            showSuccess: toast.showSuccess
        }
    );
}

function render() {
    renderTable();
    renderSummary();
    renderDashboard();
    renderBudgets();
    renderTrendChart();
    renderRecurring();
    renderCharts();
    renderFamilyBudget();
}

// --- Exportar a Excel (XLSX) ----------------------------------------------

function exportXLSX() {
    if (entries.length === 0) {
        toast.showWarning('No hay movimientos para exportar.');
        return;
    }
    if (typeof XLSX === 'undefined') {
        toast.showError('No se pudo cargar la librería de Excel. Recargá la página.');
        return;
    }

    // Sanitizar: prefijar caracteres peligrosos para evitar inyección de fórmulas
    const sanitize = (val) => {
        if (typeof val !== 'string') return val;
        return /^[=+\-@\t\r]/.test(val) ? "'" + val : val;
    };

    const sorted = [...entries].sort((a, b) => a.fecha.localeCompare(b.fecha));

    // Preparar datos para la hoja
    const rows = sorted.map(e => ({
        'Fecha': e.fecha,
        'Tipo': TIPO_LABELS[e.tipo] || e.tipo,
        'Categoría': sanitize(e.categoria),
        'Subcategoría': sanitize(e.subcategoria || ''),
        'Descripción': sanitize(e.descripcion),
        'Monto': Number(e.monto),
        // Columna nueva al final: los Excel viejos (sin ella) se siguen importando igual.
        'Método de pago': getMetodoPagoLabel(e.metodoPago)
    }));

    // Agregar fila de totales
    const totals = calculateBalance(sorted);
    const totalsRow = {
        'Fecha': '',
        'Tipo': '',
        'Categoría': 'TOTALES',
        'Subcategoría': '',
        'Descripción': `Ingresos: ${formatAmount(totals.totalIncome, { currency: 'EUR' })} | Gastos: ${formatAmount(totals.totalExpenses, { currency: 'EUR' })} | Ahorros: ${formatAmount(totals.totalSavings, { currency: 'EUR' })}`,
        'Monto': totals.balance,
        'Método de pago': ''
    };

    const ws = XLSX.utils.json_to_sheet([...rows, {}, totalsRow]);

    // Anchos de columna
    ws['!cols'] = [
        { wch: 12 },  // Fecha
        { wch: 10 },  // Tipo
        { wch: 18 },  // Categoría
        { wch: 18 },  // Subcategoría
        { wch: 30 },  // Descripción
        { wch: 14 },  // Monto
        { wch: 14 }   // Método de pago
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Movimientos');

    XLSX.writeFile(wb, `finanzas-${todayISO()}.xlsx`);
}

// --- Importar desde Excel (XLSX) ------------------------------------

const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // tope antes de parsear el .xlsx

function importXLSX(file) {
    if (file.size > MAX_IMPORT_FILE_BYTES) {
        toast.showError('El archivo es demasiado grande (máximo 5 MB).');
        return;
    }
    if (typeof XLSX === 'undefined') {
        toast.showError('No se pudo cargar la librería de Excel. Recargá la página.');
        return;
    }

    const reader = new FileReader();
    async function handleImportFileLoad(e) {
        try {
            const wb = XLSX.read(e.target.result, { type: 'array' });
            const ws = wb.Sheets[wb.SheetNames[0]];
            const rows = XLSX.utils.sheet_to_json(ws);

            if (rows.length === 0) {
                toast.showWarning('El archivo no contiene datos.');
                return;
            }

            if (rows.length > 10000) {
                toast.showError('El archivo contiene demasiados movimientos (máximo 10.000).');
                return;
            }

            // Mapear tipo legible a código
            const tipoMap = Object.fromEntries(Object.entries(TIPO_LABELS).map(([code, label]) => [label, code]));

            const candidates = rows
                // Saltar filas vacías o de totales
                .filter(row => row.Fecha || row.Tipo)
                .map(row => {
                    // Columna opcional: si no existe (Excel viejo) la entry queda igual que antes.
                    const metodo = parseMetodoPagoLabel(row['Método de pago'] || row['Metodo de pago']);
                    return {
                        id: generateId(),
                        fecha: String(row.Fecha || ''),
                        tipo: tipoMap[row.Tipo] || row.Tipo || 'expense',
                        categoria: String(row['Categoría'] || row.Categoria || ''),
                        subcategoria: String(row['Subcategoría'] || row.Subcategoria || ''),
                        descripcion: String(row['Descripción'] || row.Descripcion || ''),
                        monto: parseAmount(row.Monto || row.monto || 0),
                        ...(metodo ? { metodoPago: metodo } : {})
                    };
                });

            const incoming = candidates.filter(normalized => validateEntry({
                tipo: normalized.tipo,
                monto: normalized.monto,
                categoria: normalized.categoria,
                descripcion: normalized.descripcion,
                fecha: normalized.fecha
            }).length === 0);
            const skipped = candidates.length - incoming.length;

            if (incoming.length === 0) {
                toast.showWarning('El archivo no contiene movimientos válidos.');
                return;
            }

            const skipNote = skipped > 0 ? ` Se descartaron ${skipped} fila(s) inválida(s).` : '';
            const msg = `¿Reemplazar todos los datos actuales (${entries.length} movimientos) con los del archivo (${incoming.length} movimientos)?${skipNote}`;
            if (!confirm(msg)) return;

            try {
                // El commit en memoria ocurre dentro del turno de la cola: ninguna
                // otra mutación puede calcularse sobre `entries` previos a la importación.
                await enqueueWrite(async () => {
                    await saveToStorage(incoming);
                    entries = incoming;
                    render();
                });
            } catch (err) {
                // Persist-first: la importación no se commiteó; `entries` queda intacto.
                console.error('No se pudo guardar la importación.', err);
                toast.showError('No se pudo guardar la importación. Tus datos actuales quedan intactos.');
                return;
            }
            toast.showSuccess(`Importados ${incoming.length} movimientos correctamente.${skipNote}`);
        } catch (err) {
            toast.showError('Error al leer el archivo. Asegurate de que sea un .xlsx válido.');
            console.error('Import error:', err);
        }
    }

    reader.onload = handleImportFileLoad;
    function handleImportFileError() {
        toast.showError('No se pudo leer el archivo seleccionado.');
    }
    reader.onerror = handleImportFileError;
    reader.readAsArrayBuffer(file);
}

// --- Eventos ------------------------------------------------------

async function init() {
    // Wiring temprano de los modales de boot: DEBE correr ANTES del gate.
    // Si se registrara después (junto a setupBudgetModal y amigos), el setup
    // del primer arranque quedaría detrás del propio gate que tiene que
    // resolver → deadlock (btnSetPassphrase sin handler).
    setupPassphraseModal();
    setupChangePassphraseModal();

    // 🔐 Bloquear (decisión de producto 2): dropea la DEK en memoria y vuelve
    // a correr cryptoGate() → re-prompt de unlock; los datos persistidos NO
    // se tocan (fpCrypto.reset() solo revierte la clave activa).
    async function lockApplication() {
        window.fpCrypto.reset();

        // Limpiar datos sensibles de memoria y DOM pintado (tabla, gráficos,
        // resumen, dashboard, budgets, recurrentes): al bloquear la clave ya
        // no se puede usar, así que no debe quedar NADA en pantalla ni en
        // memoria inspeccionable desde DevTools ni visible tras el backdrop.
        if (analyzeController) analyzeController.abort();
        entries = [];
        budgets = {};
        recurring = [];
        customCategories = [];
        aiSettings = null;
        document.getElementById('aiApiKey').value = '';
        document.getElementById('budgetFormFields').innerHTML = '';
        document.getElementById('categoryList').innerHTML = '';
        document.getElementById('filterCategory').innerHTML = '<option value="">Todas</option>';
        document.getElementById('recommendationsList').innerHTML = '';
        render();
        // Presupuesto familiar: sin montos ni nombres en pantalla y sin gráficos vivos.
        familyBudgetUI.clear();

        // Re-prompt de unlock (DE4): recién tras desbloquear se recargan los
        // datos, replicando la carga del boot inicial.
        if (!(await cryptoGate())) return;

        if (!(await loadApplicationState())) return;
        render();
    }
    document.getElementById('btnPassphrase').addEventListener('click', lockApplication);

    // Gate de cifrado: sin passphrase resuelta nada se carga ni se escribe
    // (DE4). checkAndGenerateRecurring() corre después → solo post-clave.
    if (!(await cryptoGate())) return;

    if (!(await loadApplicationState())) return;
    await checkAndGenerateRecurring();

    // Fecha de hoy por defecto
    document.getElementById('date').value = todayISO();

    // Cargar categorías en los <select>
    renderCategories();

    // Opciones del select de método de pago del formulario (desde METODOS_PAGO)
    document.getElementById('metodoPago').innerHTML = renderMetodoPagoOptions('');

    // Modo oscuro inicial
    applyDarkMode(loadDarkMode());

    // Render inicial
    render();

    // Modal de presupuestos
    setupBudgetModal();
    setupRecurringModal();
    setupManageCategoriesModal();
    setupAiSettingsModal();
    setupCurrencySettingsModal();

    // Submit del formulario (alta)
    async function handleEntryFormSubmit(e) {
        e.preventDefault();
        const form = e.target;
        const tipo = document.querySelector('input[name="tipo"]:checked').value;
        const monto = document.getElementById('amount').value;
        const categoria = document.getElementById('category').value;
        const subcategoria = document.getElementById('subcategory').value;
        const descripcion = document.getElementById('description').value;
        const fecha = document.getElementById('date').value;
        const metodoPago = document.getElementById('metodoPago').value;

        const errors = validateEntry({ tipo, monto, categoria, descripcion, fecha });
        if (errors.length > 0) {
            toast.showError(errors[0]);
            return;
        }

        // Solo se limpia el formulario si el guardado tuvo éxito: ante un fallo se conserva lo escrito.
        const saved = await addEntry({ tipo, monto, categoria, subcategoria, descripcion, fecha, metodoPago });
        if (!saved) return;

        form.reset();
        document.getElementById('date').value = todayISO();
        document.getElementById('metodoPago').value = '';
        document.getElementById('tipoExpense').checked = true;
    }

    document.getElementById('expenseForm').addEventListener('submit', handleEntryFormSubmit);

    // Auto-categorizar con IA
    document.getElementById('btnAutoCat').addEventListener('click', autoCategorize);

    // Recomendaciones financieras
    document.getElementById('btnAnalyzeFinance').addEventListener('click', renderRecommendations);
    document.getElementById('btnReAnalyze').addEventListener('click', renderRecommendations);
    const btnCancelAnalyze = document.getElementById('btnCancelAnalyze');
    if (btnCancelAnalyze) {
        function handleBtnCancelAnalyzeClick() {
            if (analyzeController) {
                analyzeController.abort();
                btnCancelAnalyze.disabled = true;
                btnCancelAnalyze.textContent = 'Cancelando...';
            }
        }

        btnCancelAnalyze.addEventListener('click', handleBtnCancelAnalyzeClick);
    }

    // Filtros
    function handleFilterTypeChange(e) {
        filterType = e.target.value;
        render();
    }

    document.getElementById('filterType').addEventListener('change', handleFilterTypeChange);
    function handleFilterCategoryChange(e) {
        filterCategory = e.target.value;
        render();
    }

    document.getElementById('filterCategory').addEventListener('change', handleFilterCategoryChange);
    function handleFilterMonthFromChange(e) {
        filterMonthFrom = e.target.value;
        render();
    }

    document.getElementById('filterMonthFrom').addEventListener('change', handleFilterMonthFromChange);
    function handleFilterMonthToChange(e) {
        filterMonthTo = e.target.value;
        render();
    }

    document.getElementById('filterMonthTo').addEventListener('change', handleFilterMonthToChange);

    // Búsqueda con debounce
    function handleFilterSearchInput(e) {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => {
            filterSearch = e.target.value;
            render();
        }, 300);
    }

    document.getElementById('filterSearch').addEventListener('input', handleFilterSearchInput);

    function handleBtnClearSearchClick() {
        filterSearch = '';
        document.getElementById('filterSearch').value = '';
        render();
    }

    document.getElementById('btnClearSearch').addEventListener('click', handleBtnClearSearchClick);

    function handleBtnClearFiltersClick() {
        filterType = '';
        filterCategory = '';
        filterMonthFrom = '';
        filterMonthTo = '';
        filterSearch = '';
        document.getElementById('filterType').value = '';
        document.getElementById('filterCategory').value = '';
        document.getElementById('filterMonthFrom').value = '';
        document.getElementById('filterMonthTo').value = '';
        document.getElementById('filterSearch').value = '';
        render();
    }

    document.getElementById('btnClearFilters').addEventListener('click', handleBtnClearFiltersClick);

    // Acciones en la tabla (editar, borrar)
    function handleTableClick(e) {
        const editBtn = e.target.closest('button[data-action="edit"]');
        const deleteBtn = e.target.closest('button[data-action="delete"]');
        const inlineInput = e.target.closest('.inline-edit-fecha, .inline-edit-tipo, .inline-edit-categoria, .inline-edit-subcategoria, .inline-edit-descripcion, .inline-edit-monto');

        if (inlineInput) return; // no procesar clicks en inputs inline

        if (editBtn) {
            const entryId = editBtn.dataset.id;
            // Si ya estamos editando esta fila, cancelar
            if (inlineEditingId === entryId) {
                cancelInlineEdit();
            } else {
                startInlineRowEdit(entryId);
            }
        }
        if (deleteBtn) {
            deleteEntry(deleteBtn.dataset.id);
        }
    }

    document.getElementById('expensesTable').addEventListener('click', handleTableClick);

    // Acciones en gastos recurrentes (delegación — un solo listener)
    async function handleRecurringListClick(e) {
        const toggleBtn = e.target.closest('.toggle-recurring');
        const deleteBtn = e.target.closest('.delete-recurring');

        if (toggleBtn) {
            const id = toggleBtn.dataset.id;
            const r = recurring.find(x => x.id === id);
            if (r) {
                const next = recurring.map(x =>
                    x.id === id ? { ...x, activo: !x.activo } : x
                );
                try {
                    await storage.saveRecurring(next);
                    recurring = next;
                    renderRecurring();
                } catch (err) {
                    // recurring conserva el estado previo; re-render no pinta lo no guardado.
                    console.error('No se pudo guardar el recurrente.', err);
                    toast.showError('No se pudo guardar el recurrente.');
                    renderRecurring();
                }
            }
        }

        if (deleteBtn) {
            const id = deleteBtn.dataset.id;
            if (confirm('¿Eliminar este recurrente?')) {
                const next = recurring.filter(x => x.id !== id);
                try {
                    await storage.saveRecurring(next);
                    recurring = next;
                    renderRecurring();
                } catch (err) {
                    // recurring conserva el estado previo; re-render no pinta lo no guardado.
                    console.error('No se pudo borrar el recurrente.', err);
                    toast.showError('No se pudo borrar el recurrente.');
                    renderRecurring();
                }
            }
        }
    }

    document.getElementById('recurringList').addEventListener('click', handleRecurringListClick);

    // Doble clic en celdas para edición individual
    function handleExpensesTableDblclick(e) {
        const td = e.target.closest('td');
        if (!td) return;

        const tr = td.closest('tr');
        if (!tr || !tr.dataset.entryId) return;

        const entryId = tr.dataset.entryId;
        const entry = entries.find(en => en.id === entryId);
        if (!entry) return;

        // Determinar qué campo se hizo doble clic
        const cellIndex = Array.from(tr.children).indexOf(td);
        // Índices: 0=fecha, 1=tipo, 2=categoría, 3=descripción, 4=monto, 5=pago (select propio), 6=acción
        const fieldMap = { 0: 'fecha', 1: 'tipo', 2: 'categoria', 3: 'descripcion', 4: 'monto' };
        const field = fieldMap[cellIndex];

        if (field) {
            startInlineCellEdit(entryId, field);
        }
    }

    document.getElementById('expensesTable').addEventListener('dblclick', handleExpensesTableDblclick);

    // Eventos de teclado y blur en inputs inline (delegación en tbody)
    const inlineSelector = '.inline-edit-fecha, .inline-edit-tipo, .inline-edit-categoria, .inline-edit-subcategoria, .inline-edit-descripcion, .inline-edit-monto';

    function handleExpensesTableKeydown(e) {
        const input = e.target.closest(inlineSelector);
        if (!input) return;

        const entryId = input.dataset.entryId;

        if (e.key === 'Enter') {
            e.preventDefault();
            saveInlineEdit(entryId);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            cancelInlineEdit();
        } else if (e.key === 'Tab') {
            // Tab mueve al siguiente campo editable de la misma fila
            const field = input.dataset.field;
            const tr = input.closest('tr');
            if (!tr) return;

            const nextFieldOrder = ['fecha', 'tipo', 'categoria', 'subcategoria', 'descripcion', 'monto'];
            const currentIdx = nextFieldOrder.indexOf(field);
            const nextIdx = e.shiftKey ? currentIdx - 1 : currentIdx + 1;

            if (nextIdx >= 0 && nextIdx < nextFieldOrder.length) {
                const nextField = nextFieldOrder[nextIdx];
                const nextInput = tr.querySelector(`.inline-edit-${nextField}`);
                if (nextInput) {
                    e.preventDefault();
                    nextInput.focus();
                    if (nextInput.select) nextInput.select();
                }
            }
        }
    }

    document.getElementById('expensesTable').addEventListener('keydown', handleExpensesTableKeydown);

    // Guardar al perder foco (blur) en inputs inline
    function handleExpensesTableFocusout(e) {
        const input = e.target.closest(inlineSelector);
        if (!input) return;

        const entryId = input.dataset.entryId;
        // Usar setTimeout para permitir que otros eventos se procesen y detectar adónde fue el foco
        setTimeout(() => {
            // Si el foco se movió a otro input inline de la misma fila, no guardar (el usuario está navegando)
            const tr = document.querySelector(`tr[data-entry-id="${entryId}"]`);
            if (tr && tr.contains(document.activeElement)) return;
            // Solo guardar si seguimos en modo edición inline para esta fila
            if (inlineEditingId === entryId) {
                saveInlineEdit(entryId);
            }
        }, 150);
    }

    document.getElementById('expensesTable').addEventListener('focusout', handleExpensesTableFocusout);

    // Guardar al cambiar select inline (tipo)
    function handleExpensesTableChange(e) {
        const input = e.target.closest('.inline-edit-tipo');
        if (!input) return;
        saveInlineEdit(input.dataset.entryId);
    }

    document.getElementById('expensesTable').addEventListener('change', handleExpensesTableChange);

    // Guardar al instante el método de pago elegido en una fila
    function handleMetodoPagoSelectChange(e) {
        const select = e.target.closest('.metodo-pago-select');
        if (!select) return;
        saveEntryMetodoPago(select.dataset.entryId, select.value);
    }

    document.getElementById('expensesTable').addEventListener('change', handleMetodoPagoSelectChange);

    // Modo oscuro
    document.getElementById('btnDarkMode').addEventListener('click', toggleDarkMode);

    // Exportar Excel
    document.getElementById('btnExportCSV').addEventListener('click', exportXLSX);

    // Importar Excel
    function handleBtnImportXLSXClick() {
        document.getElementById('fileInputXLSX').click();
    }

    document.getElementById('btnImportXLSX').addEventListener('click', handleBtnImportXLSXClick);
    function handleFileInputXLSXChange(e) {
        if (e.target.files.length > 0) {
            importXLSX(e.target.files[0]);
            e.target.value = '';
        }
    }

    document.getElementById('fileInputXLSX').addEventListener('change', handleFileInputXLSXChange);

    // Los handlers de backup mantienen los errores visibles al usuario aunque el
    // módulo de orquestación no pueda inicializarse. La importación bloquea la
    // página antes de que cambie el estado criptográfico y solo recarga desde
    // ese estado no interactivo.
    async function handleBtnExportBackupClick() {
        try {
            await window.fpCloudSync.downloadPackage();
        } catch {
            toast.showError('No se pudo crear el archivo de backup.');
        }
    }

    document.getElementById('btnExportBackup').addEventListener('click', handleBtnExportBackupClick);
    async function handleBtnImportBackupClick() {
        try {
            await window.fpCloudSync.uploadPackage();
        } catch {
            toast.showError('No se pudo leer el archivo de backup.');
        }
    }

    document.getElementById('btnImportBackup').addEventListener('click', handleBtnImportBackupClick);

    // Prompt de instalación PWA
    let deferredPrompt = null;
    const btnInstall = document.getElementById('btnInstallPWA');

    function handleWindowBeforeinstallprompt(e) {
        e.preventDefault();
        deferredPrompt = e;
        btnInstall.classList.remove('d-none');
    }

    window.addEventListener('beforeinstallprompt', handleWindowBeforeinstallprompt);

    async function handleBtnInstallClick() {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
            toast.showSuccess('¡App instalada! La encontrás en tu escritorio o menú de apps.');
        }
        deferredPrompt = null;
        btnInstall.classList.add('d-none');
    }

    btnInstall.addEventListener('click', handleBtnInstallClick);

    function handleWindowAppinstalled() {
        deferredPrompt = null;
        btnInstall.classList.add('d-none');
    }

    window.addEventListener('appinstalled', handleWindowAppinstalled);
}

// Arranca cuando el DOM está listo
function handleDomReady() {
    init().catch(err => {
        console.error('Error al iniciar la app.', err);
        toast.showError('No se pudo iniciar la aplicación. Recargá la página.');
    });
}
document.addEventListener('DOMContentLoaded', handleDomReady);
