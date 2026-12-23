// =====================================================================
// FINANZAS PERSONALES 2026 - Funciones puras
// =====================================================================
// Este archivo contiene TODA la lógica de negocio como funciones puras.
// Se usa desde:
//   1. El navegador (via <script src="src/finance.js">) → window.*
//   2. Los tests (via vitest) → module.exports
// =====================================================================

// --- Constantes ---------------------------------------------------

const EXPENSE_CATEGORIES = [
    'Comida',
    'Transporte',
    'Hogar',
    'Ocio',
    'Salud',
    'Otro',
    // Presupuesto familiar: categorías nuevas agregadas al final (no se quita ninguna)
    'Servicios',
    'Educación',
    'Seguros',
    'Impuestos',
    'Mascotas',
    'Ropa',
    'Vacaciones',
    'Regalos y cumpleaños'
];

const INCOME_CATEGORIES = [
    'Sueldo',
    'Freelance',
    'Inversiones',
    'Varios'
];

// --- Presupuesto familiar: catálogos -------------------------------

// Grupos de planificación del presupuesto familiar.
const GRUPOS = ['fijo', 'variable', 'ahorro'];

// Métodos de pago opcionales de un movimiento (campo `metodoPago`).
const METODOS_PAGO = [
    { value: 'efectivo', label: 'Efectivo', emoji: '💵' },
    { value: 'banco', label: 'Banco', emoji: '🏦' }
];

// Emoji y grupo de cada categoría por defecto. Los ingresos no tienen grupo.
const CATEGORY_META = {
    Comida: { emoji: '🍽️', grupo: 'variable' },
    Transporte: { emoji: '🚌', grupo: 'variable' },
    Hogar: { emoji: '🏠', grupo: 'fijo' },
    Ocio: { emoji: '🎉', grupo: 'variable' },
    Salud: { emoji: '💊', grupo: 'variable' },
    Otro: { emoji: '📦', grupo: 'variable' },
    Servicios: { emoji: '💡', grupo: 'fijo' },
    'Educación': { emoji: '🎓', grupo: 'fijo' },
    Seguros: { emoji: '🛡️', grupo: 'fijo' },
    Impuestos: { emoji: '🧾', grupo: 'fijo' },
    Mascotas: { emoji: '🐾', grupo: 'variable' },
    Ropa: { emoji: '👕', grupo: 'variable' },
    Vacaciones: { emoji: '✈️', grupo: 'variable' },
    'Regalos y cumpleaños': { emoji: '🎂', grupo: 'variable' },
    Sueldo: { emoji: '💼', grupo: '' },
    Freelance: { emoji: '💻', grupo: '' },
    Inversiones: { emoji: '📈', grupo: '' },
    Varios: { emoji: '✨', grupo: '' }
};

// Emoji de respaldo según el tipo de movimiento.
const TIPO_EMOJI = { expense: '💸', income: '💰', savings: '🏦' };

// Nombres de los meses (índice 0 = Enero); el mes de pago de un fondo va de 1 a 12.
const NOMBRES_MESES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

// Tipos permitidos para una categoría personalizada.
const CUSTOM_CATEGORY_TIPOS = ['expense', 'income'];

// Campos opcionales de una categoría personalizada (emoji, grupo y fondo anual).
const CUSTOM_CATEGORY_EXTRAS = ['emoji', 'grupo', 'fondo'];

// --- Catálogo de monedas -------------------------------------------

const CURRENCIES = {
    EUR: { locale: 'es-ES', decimals: 2 },
    USD: { locale: 'en-US', decimals: 2 },
    GBP: { locale: 'en-GB', decimals: 2 },
    ARS: { locale: 'es-AR', decimals: 2 },
    MXN: { locale: 'es-MX', decimals: 2 },
    BRL: { locale: 'pt-BR', decimals: 2 },
    JPY: { locale: 'ja-JP', decimals: 0 },
    CHF: { locale: 'de-CH', decimals: 2 },
};

const BASE_CURRENCY = 'EUR';

// Config por defecto: sin ajustes ⇒ salida € + es-ES idéntica al legacy.
const DEFAULT_FORMAT = { displayCurrency: 'EUR', rate: 1, locale: 'es-ES', decimals: 2 };

// Cache de la config activa en memoria (lector síncrono para el formateador síncrono).
let activeFormat = { ...DEFAULT_FORMAT };

function setDisplayConfig(config) {
    // Normaliza contra el catálogo: código desconocido ⇒ EUR, rate ≤ 0 ⇒ 1.
    const cur = CURRENCIES[config?.displayCurrency] || CURRENCIES.EUR;
    activeFormat = {
        displayCurrency: CURRENCIES[config?.displayCurrency] ? config.displayCurrency : 'EUR',
        rate: Number(config?.rate) > 0 ? Number(config.rate) : 1,
        locale: cur.locale,
        decimals: cur.decimals,
    };
}

function getActiveFormat() {
    return activeFormat;
}

// Pura: amount * rate. rate ≤ 0 o NaN ⇒ passthrough (rate 1, equivale a EUR).
// Redondea a 9 decimales para eliminar el ruido de coma flotante (p. ej. 1500 * 1.1),
// sin afectar fracciones legítimas (nunca hay más de ~4 decimales en montos reales).
function convertAmount(amount, rate) {
    const r = Number(rate);
    return Math.round(Number(amount) * (r > 0 ? r : 1) * 1e9) / 1e9;
}

// Pura: valida el envoltorio JSON de Frankfurter ({ rates: { CAD: 1.5 } })
// para una moneda destino dada. Retorna la tasa como número si es finita y
// > 0; retorna null si el envoltorio es inválido o la tasa falta/es inválida.
function parseRateResponse(json, code) {
    if (!json || typeof json !== 'object' || !json.rates || typeof json.rates !== 'object') {
        return null;
    }
    const rate = Number(json.rates[code]);
    return (isFinite(rate) && rate > 0) ? rate : null;
}

// --- Funciones puras ----------------------------------------------

function getAllCategories() {
    // Unifica categorías de gasto e ingreso, sin duplicar 'Otro' y 'Varios'
    const set = new Set([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES]);
    return [...set];
}

function mergeCategories(baseList, customList) {
    // Unión deduplicada de categorías base y personalizadas del usuario.
    // Orden: base primero, luego personalizadas en orden de inserción.
    // Dedupe case-insensitive conservando el casing de la primera aparición.
    const all = [...(baseList || []), ...(customList || [])];
    const keyOf = cat => String(cat).toLowerCase();
    return all.filter((cat, index) => all.findIndex(other => keyOf(other) === keyOf(cat)) === index);
}

function escapeHTML(str) {
    // Escapa caracteres que rompen innerHTML cuando vienen de input del usuario.
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatAmount(n, opts = {}) {
    // Formatea un monto en la moneda de visualización activa.
    // - Sin opts: usa la config cacheada (activeFormat). Sin ajustes guardados
    //   la salida es byte-idéntica al legacy '€' + es-ES.
    // - Con opts.currency: override explícito { currency, rate } (para tests / usos puntuales).
    const cfg = opts.currency
        ? { displayCurrency: opts.currency, rate: Number(opts.rate) > 0 ? Number(opts.rate) : 1, ...CURRENCIES[opts.currency] }
        : activeFormat;

    const num = Number(n);

    // Ruta legacy byte-idéntica: EUR + es-ES (fijada al string builder original).
    if (cfg.displayCurrency === 'EUR' && cfg.locale === 'es-ES') {
        if (isNaN(num)) return '€0,00';
        return '€' + num.toLocaleString('es-ES', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    }

    // Ruta Intl para monedas no-EUR: convierte desde base (EUR) y aplica locale.
    const converted = convertAmount(isNaN(num) ? 0 : num, cfg.rate);
    return converted.toLocaleString(cfg.locale, {
        style: 'currency',
        currency: cfg.displayCurrency,
        minimumFractionDigits: cfg.decimals,
        maximumFractionDigits: cfg.decimals
    });
}

function todayISO() {
    // Devuelve la fecha de hoy en formato YYYY-MM-DD para el input date.
    // Usa hora local para que coincida con la zona horaria del usuario.
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function generateId() {
    // Suficiente para una app personal: timestamp + random.
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function calculateBalance(entries) {
    const totalIncome = entries
        .filter(e => e.tipo === 'income')
        .reduce((acc, e) => acc + e.monto, 0);
    const totalExpenses = entries
        .filter(e => e.tipo === 'expense')
        .reduce((acc, e) => acc + e.monto, 0);
    const totalSavings = entries
        .filter(e => e.tipo === 'savings')
        .reduce((acc, e) => acc + e.monto, 0);
    const balance = totalIncome - totalExpenses - totalSavings;
    return { totalIncome, totalExpenses, totalSavings, balance };
}

function filterEntries(entries, { type, category, monthFrom, monthTo, search } = {}) {
    const searchLower = search ? search.toLowerCase() : '';
    return entries.filter(e => {
        const passesType = !type || e.tipo === type;
        const passesCategory = !category || e.categoria === category;
        const passesMonthFrom = !monthFrom || e.fecha.substring(0, 7) >= monthFrom;
        const passesMonthTo = !monthTo || e.fecha.substring(0, 7) <= monthTo;
        const passesSearch = !searchLower ||
            (e.descripcion && e.descripcion.toLowerCase().includes(searchLower)) ||
            (e.categoria && e.categoria.toLowerCase().includes(searchLower));
        return passesType && passesCategory && passesMonthFrom && passesMonthTo && passesSearch;
    });
}

// Pura: convierte un string de monto con coma decimal (es-ES) a número.
// Normaliza ',' -> '.', trimea, y retorna Number(). Nunca lanza: retorna NaN si es inválido.
// Para string vacío retorna 0 (Number('') === 0), manteniendo el contrato actual de
// validateEntry/parseEntryFromRow que rechazan montos <= 0.
function parseAmount(value) {
    if (value === null || value === undefined) return NaN;
    const s = String(value).trim().replace(/,/g, '.');
    return Number(s);
}

function validateEntry({ tipo, monto, categoria, descripcion, fecha } = {}) {
    const errors = [];
    if (!tipo || (tipo !== 'expense' && tipo !== 'income' && tipo !== 'savings')) {
        errors.push('Seleccioná un tipo válido.');
    }
    const parsedAmount = monto === undefined || monto === null ? NaN : parseAmount(monto);
    if (monto === undefined || monto === null || monto === '' || !isFinite(parsedAmount) || parsedAmount <= 0) {
        errors.push('El monto tiene que ser mayor a 0.');
    }
    if (!categoria || !categoria.trim()) {
        errors.push('Ingresá una categoría.');
    }
    if (!descripcion || !descripcion.trim()) {
        errors.push('Agregá una descripción.');
    }
    if (!isValidDateString(fecha)) {
        errors.push('Ingresá una fecha válida (YYYY-MM-DD).');
    }
    return errors;
}

// Pura: valida una fecha en formato YYYY-MM-DD. Rechaza vacío, formatos raros
// ('15/08/2026') y fechas imposibles ('2026-02-31').
function isValidDateString(fecha) {
    if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
    const [y, m, d] = fecha.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

// --- Dashboard: funciones de métricas --------------------------------

function getDaysInMonth(year, month) {
    // month es 1-12
    return new Date(year, month, 0).getDate();
}

function getDaysElapsedInMonth(year, month) {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;
    if (year !== currentYear || month !== currentMonth) {
        return getDaysInMonth(year, month);
    }
    return now.getDate();
}

function calculateDailyAverage(entries, month) {
    // month formato "YYYY-MM"
    if (!month) return 0;
    const [year, mon] = month.split('-').map(Number);
    const expenses = entries
        .filter(e => e.tipo === 'expense' && e.fecha.startsWith(month))
        .reduce((acc, e) => acc + e.monto, 0);
    const days = getDaysElapsedInMonth(year, mon);
    return days > 0 ? expenses / days : 0;
}

function calculateProjection(entries, month) {
    if (!month) return 0;
    const [year, mon] = month.split('-').map(Number);
    const avg = calculateDailyAverage(entries, month);
    const totalDays = getDaysInMonth(year, mon);
    return avg * totalDays;
}

function calculateComparison(entries, month) {
    // month formato "YYYY-MM"
    if (!month) return { delta: 0, percent: 0, prevMonth: null };
    const [year, mon] = month.split('-').map(Number);

    // Mes anterior
    const prevDate = new Date(year, mon - 2, 1);
    const prevYear = prevDate.getFullYear();
    const prevMonth = String(prevDate.getMonth() + 1).padStart(2, '0');
    const prevKey = `${prevYear}-${prevMonth}`;

    const currentExpenses = entries
        .filter(e => e.tipo === 'expense' && e.fecha.startsWith(month))
        .reduce((acc, e) => acc + e.monto, 0);

    const prevExpenses = entries
        .filter(e => e.tipo === 'expense' && e.fecha.startsWith(prevKey))
        .reduce((acc, e) => acc + e.monto, 0);

    const delta = currentExpenses - prevExpenses;
    const percent = prevExpenses > 0 ? ((delta / prevExpenses) * 100) : 0;

    return { delta, percent, prevMonth: prevKey, prevExpenses, currentExpenses };
}

// --- Presupuestos ----------------------------------------------------

function calculateBudgetProgress(entries, budgets, month) {
    // budgets: { categoria: montoPresupuesto }
    // Devuelve array de { categoria, actual, presupuesto, porcentaje, estado }
    if (!month || !budgets || Object.keys(budgets).length === 0) {
        return [];
    }

    const spentByCategory = entries
        .filter(e => e.tipo === 'expense' && e.fecha.startsWith(month))
        .reduce((acc, e) => ({ ...acc, [e.categoria]: (acc[e.categoria] || 0) + e.monto }), {});

    return Object.keys(budgets).map(categoria => {
        const presupuesto = budgets[categoria];
        const actual = spentByCategory[categoria] || 0;
        const porcentaje = presupuesto > 0 ? (actual / presupuesto) * 100 : 0;
        let estado = 'ok';
        if (porcentaje >= 100) estado = 'excedido';
        else if (porcentaje >= 80) estado = 'advertencia';
        return { categoria, actual, presupuesto, porcentaje: Math.round(porcentaje * 10) / 10, estado };
    });
}

// --- Gráfico de tendencia ------------------------------------------

function calculateMonthlyTrend(entries, months = 12) {
    // Devuelve array de { mes: 'YYYY-MM', gastos, ingresos, balance } para los últimos N meses
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;

    return Array.from({ length: months }, (_, index) => {
        // Date normaliza el desborde de meses (enero - 1 = diciembre del año anterior).
        const target = new Date(currentYear, currentMonth - 1 - (months - 1 - index), 1);
        const y = target.getFullYear();
        const m = target.getMonth() + 1;
        const key = `${y}-${String(m).padStart(2, '0')}`;
        const label = `${String(m).padStart(2, '0')}/${y}`;

        const monthEntries = entries.filter(e => e.fecha.startsWith(key));
        const gastos = monthEntries
            .filter(e => e.tipo === 'expense')
            .reduce((acc, e) => acc + e.monto, 0);
        const ingresos = monthEntries
            .filter(e => e.tipo === 'income')
            .reduce((acc, e) => acc + e.monto, 0);

        return { mes: key, label, gastos, ingresos, balance: ingresos - gastos };
    });
}

// --- Gastos recurrentes --------------------------------------------

function generateRecurringEntries(recurring, entries, month) {
    // recurring: array de { id, tipo, monto, categoria, descripcion, diaMes, fechaInicio, activo }
    // entries: array de entries existentes
    // month: 'YYYY-MM'
    // Devuelve array de entries a crear (sin id, se generan al guardar)

    if (!month || !recurring || recurring.length === 0) {
        return [];
    }

    const [year, mon] = month.split('-').map(Number);
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;
    const today = now.getDate();

    // Solo generar para mes actual o pasado
    const isCurrentMonth = (year === currentYear && mon === currentMonth);
    const isPastMonth = (year < currentYear) || (year === currentYear && mon < currentMonth);
    if (!isCurrentMonth && !isPastMonth) {
        return [];
    }

    return recurring.flatMap(r => {
        if (!r.activo) return [];
        if (r.diaMes < 1 || r.diaMes > 31) return []; // día del mes imposible como dato

        // Verificar fecha inicio
        const [startYear, startMon] = r.fechaInicio.split('-').map(Number);
        if (year < startYear || (year === startYear && mon < startMon)) {
            return []; // aún no empezó
        }

        // El día debe EXISTIR en el mes objetivo: 29/30/31 solo se generan en
        // meses que los tienen (enero 31 sí, febrero 31 no). El recurrente
        // sigue vivo para los meses donde el día sí existe.
        if (r.diaMes > getDaysInMonth(year, mon)) {
            return [];
        }

        // En el MES ACTUAL, no generar si el día del recurrente aún no llegó:
        // un entry con fecha futura dentro del mes rompe filtros y órdenes.
        // En meses pasados sí se genera (completa el historial si faltó).
        if (isCurrentMonth && r.diaMes > today) {
            return [];
        }

        // Verificar si ya existe entry para este recurrente en este mes.
        // Una entry generada se reconoce por su recurringId (aunque el usuario la
        // haya editado: monto, categoría o día). Las entries legacy, sin
        // recurringId, se reconocen por tipo + categoría + descripción en el mes.
        const monthPrefix = `${year}-${String(mon).padStart(2, '0')}`;
        const targetDate = `${monthPrefix}-${String(r.diaMes).padStart(2, '0')}`;
        const exists = entries.some(e => {
            if (typeof e.fecha !== 'string' || !e.fecha.startsWith(monthPrefix)) return false;
            if (e.recurringId) return e.recurringId === r.id;
            return e.tipo === r.tipo && e.categoria === r.categoria && e.descripcion === r.descripcion;
        });

        return exists ? [] : [{
            recurringId: r.id,
            tipo: r.tipo,
            monto: r.monto,
            categoria: r.categoria,
            descripcion: r.descripcion,
            fecha: targetDate
        }];
    });
}

// Lista los meses 'YYYY-MM' del rango inclusivo [from, to]; vacío si from > to.
function listMonths(from, to) {
    const [fromYear, fromMon] = from.split('-').map(Number);
    const [toYear, toMon] = to.split('-').map(Number);
    const count = Math.max(0, (toYear - fromYear) * 12 + (toMon - fromMon) + 1);
    return Array.from({ length: count }, (_, i) => {
        const index = fromMon - 1 + i;
        const year = fromYear + Math.floor(index / 12);
        return `${year}-${String((index % 12) + 1).padStart(2, '0')}`;
    });
}

// --- Presupuesto familiar: funciones puras --------------------------

// Normaliza el método de pago: solo 'efectivo' o 'banco'; cualquier otro valor => ''.
function normalizeMetodoPago(value) {
    return METODOS_PAGO.some(metodo => metodo.value === value) ? value : '';
}

// Convierte la etiqueta de método de pago de un Excel ('Efectivo', 'BANCO', ...)
// a su valor; ignora mayúsculas, tildes y espacios. Desconocido o vacío => ''.
function parseMetodoPagoLabel(label) {
    if (typeof label !== 'string') return '';
    const clave = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    const metodo = METODOS_PAGO.find(m => m.label.toLowerCase() === clave || m.value === clave);
    return normalizeMetodoPago(metodo ? metodo.value : '');
}

// Busca una categoría personalizada por nombre exacto (o undefined).
function findCustomCategory(categoria, customCategories) {
    return (customCategories || []).find(custom => custom && custom.nombre === categoria);
}

// Redondea un monto a 2 decimales.
function roundMoney(monto) {
    return Math.round(Number(monto) * 100) / 100;
}

// Suma los montos de los movimientos de un tipo y una categoría dados.
function sumByTypeAndCategory(entries, tipo, categoria) {
    return (entries || [])
        .filter(e => e.tipo === tipo && e.categoria === categoria)
        .reduce((acc, e) => acc + Number(e.monto), 0);
}

// Emoji de una categoría: personalizado -> catálogo -> emoji del tipo.
function getCategoryEmoji(categoria, tipo, customCategories = []) {
    const custom = findCustomCategory(categoria, customCategories);
    if (custom && typeof custom.emoji === 'string' && custom.emoji.trim()) return custom.emoji;
    const meta = CATEGORY_META[categoria];
    if (meta && meta.emoji) return meta.emoji;
    return TIPO_EMOJI[tipo] || TIPO_EMOJI.expense;
}

// Grupo de una categoría: ahorro para savings, '' para income y, para gastos,
// grupo personalizado válido -> grupo del catálogo -> 'variable'.
function getCategoryGrupo(categoria, tipo, customCategories = []) {
    if (tipo === 'savings') return 'ahorro';
    if (tipo === 'income') return '';
    const custom = findCustomCategory(categoria, customCategories);
    if (custom && GRUPOS.includes(custom.grupo)) {
        // El pago real de un fondo anual es un gasto: el ahorro ya se contó al apuntarlo.
        return custom.grupo === 'ahorro' && hasValidFund(custom) ? 'variable' : custom.grupo;
    }
    const meta = CATEGORY_META[categoria];
    if (meta && GRUPOS.includes(meta.grupo)) return meta.grupo;
    return 'variable';
}

// Indica si una categoría personalizada define un fondo anual válido.
function hasValidFund(custom) {
    if (!custom || !custom.fondo) return false;
    const montoAnual = Number(custom.fondo.montoAnual);
    const mesPago = Number(custom.fondo.mesPago);
    return isFinite(montoAnual) && montoAnual > 0 && Number.isInteger(mesPago) && mesPago >= 1 && mesPago <= 12;
}

// Fondos anuales: categorías personalizadas con `fondo` válido.
function listFunds(customCategories) {
    return (customCategories || [])
        .filter(hasValidFund)
        .map(custom => ({
            nombre: custom.nombre,
            emoji: getCategoryEmoji(custom.nombre, 'expense', customCategories),
            montoAnual: Number(custom.fondo.montoAnual),
            mesPago: Number(custom.fondo.mesPago)
        }));
}

// Grupo de un presupuesto al planificar: una categoría con fondo anual cuenta como ahorro.
function getPlanGroup(categoria, customCategories) {
    const custom = findCustomCategory(categoria, customCategories);
    if (hasValidFund(custom)) return 'ahorro';
    return getCategoryGrupo(categoria, 'expense', customCategories);
}

// Cuota mensual de un fondo anual: montoAnual / 12 con 2 decimales (0 si el monto no es válido).
function calculateFundQuota(montoAnual) {
    const monto = Number(montoAnual);
    return isFinite(monto) && monto > 0 ? roundMoney(monto / 12) : 0;
}

const MAX_EMOJI_SYMBOLS = 4;
const EMOJI_SYMBOL_PATTERN = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\u200D\uFE0F\u20E3])+$/u;

// Un emoji válido: solo símbolos pictográficos (sin letras ni números), hasta MAX_EMOJI_SYMBOLS.
function isValidEmoji(texto) {
    const limpio = String(texto ?? '').trim();
    if (limpio === '') return true;
    const simbolos = typeof Intl.Segmenter === 'function'
        ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(limpio), parte => parte.segment)
        : Array.from(limpio);
    return simbolos.length <= MAX_EMOJI_SYMBOLS && simbolos.every(simbolo => EMOJI_SYMBOL_PATTERN.test(simbolo));
}

// Valida una categoría personalizada antes de guardarla. `existingNames` son los
// nombres con los que no puede coincidir (sin distinguir mayúsculas).
// Devuelve la lista de errores en español (vacía si es válida).
function validateCustomCategory({ nombre, tipo, grupo, fondo, emoji } = {}, existingNames = []) {
    const errors = [];
    const nombreLimpio = String(nombre ?? '').trim();
    if (!nombreLimpio) {
        errors.push('Escribí el nombre de la categoría.');
    } else if ((existingNames || []).some(existente => String(existente).trim().toLowerCase() === nombreLimpio.toLowerCase())) {
        errors.push(`La categoría "${nombreLimpio}" ya existe.`);
    }
    if (!CUSTOM_CATEGORY_TIPOS.includes(tipo)) {
        errors.push('Seleccioná un tipo válido (gasto o ingreso).');
    }
    if (!isValidEmoji(emoji)) {
        errors.push(`El emoji debe ser solo un emoji (sin letras ni números) de hasta ${MAX_EMOJI_SYMBOLS} símbolos.`);
    }
    if (grupo !== undefined && grupo !== '' && !GRUPOS.includes(grupo)) {
        errors.push('El grupo tiene que ser fijo, variable o ahorro.');
    }
    if (fondo) {
        if (tipo !== 'expense') {
            errors.push('El fondo anual solo se permite en categorías de gasto.');
        }
        const montoAnual = Number(fondo.montoAnual);
        if (!isFinite(montoAnual) || montoAnual <= 0) {
            errors.push('El monto anual del fondo tiene que ser mayor a 0.');
        }
        const mesPago = Number(fondo.mesPago);
        if (!Number.isInteger(mesPago) || mesPago < 1 || mesPago > 12) {
            errors.push('El mes de pago tiene que ser un mes entre 1 y 12.');
        }
    }
    return errors;
}

// Copia de la categoría con los campos opcionales indicados: los vacíos se quitan
// (no se guardan vacíos) y el resto de los campos se conserva tal cual.
function applyCustomCategoryExtras(categoria, { emoji, grupo, fondo } = {}) {
    const sinExtras = Object.fromEntries(
        Object.entries(categoria).filter(([key]) => !CUSTOM_CATEGORY_EXTRAS.includes(key))
    );
    return {
        ...sinExtras,
        ...(emoji ? { emoji } : {}),
        ...(grupo ? { grupo } : {}),
        ...(fondo ? { fondo } : {})
    };
}

// Estado de un fondo anual: lo ahorrado (savings) menos lo pagado (expense) de su categoría,
// cuánto falta y la cuota sugerida hasta el mes de pago.
function calculateFundStatus(fondo, entries, todayDate = new Date()) {
    const montoAnual = Number(fondo.montoAnual) || 0;
    const mesPago = Number(fondo.mesPago);
    const ahorrado = sumByTypeAndCategory(entries, 'savings', fondo.nombre);
    const pagado = sumByTypeAndCategory(entries, 'expense', fondo.nombre);
    const saldo = ahorrado - pagado;
    const faltante = Math.max(0, montoAnual - saldo);
    const porcentaje = montoAnual > 0
        ? Math.min(100, Math.max(0, Math.round((saldo / montoAnual) * 100)))
        : 0;
    // Meses desde el actual (incluido) hasta el de pago (incluido); si ya pasó, el del año siguiente.
    const mesActual = todayDate.getMonth() + 1;
    const mesesRestantes = Math.max(1, mesPago >= mesActual
        ? mesPago - mesActual + 1
        : 12 - mesActual + mesPago + 1);
    return {
        nombre: fondo.nombre,
        emoji: fondo.emoji,
        montoAnual,
        mesPago,
        cuotaMensual: calculateFundQuota(montoAnual),
        ahorrado,
        pagado,
        saldo,
        faltante,
        porcentaje,
        mesesRestantes,
        cuotaSugerida: roundMoney(faltante / mesesRestantes)
    };
}

// Plan mensual por grupo: budgets agrupados + la cuota mensual de cada fondo en ahorro.
function calculatePlannedTotals(customCategories, budgets) {
    // Si una categoría es un fondo anual, su cuota mensual reemplaza al budget
    // (evita contar dos veces el mismo ahorro).
    const fondos = listFunds(customCategories);
    const nombresFondos = new Set(fondos.map(fondo => fondo.nombre));
    const desdeBudgets = Object.keys(budgets || {}).reduce((acc, categoria) => {
        // Los presupuestos de ingreso no son gasto ni ahorro: no entran al plan por grupo.
        if (nombresFondos.has(categoria) || getCategoryTipo(categoria, customCategories) === 'income') return acc;
        const monto = Number(budgets[categoria]);
        const grupo = getPlanGroup(categoria, customCategories);
        return isFinite(monto) ? { ...acc, [grupo]: acc[grupo] + monto } : acc;
    }, { fijo: 0, variable: 0, ahorro: 0 });
    const cuotasFondos = fondos.reduce((acc, fondo) => acc + calculateFundQuota(fondo.montoAnual), 0);
    return { ...desdeBudgets, ahorro: desdeBudgets.ahorro + cuotasFondos };
}

// Agrupa categorías para planificar (modal de presupuestos): 'ingresos' para las de ingreso;
// el resto por grupo de plan (un fondo anual cuenta como ahorro). Conserva el orden recibido.
function groupCategoriesForPlan(categorias, customCategories = []) {
    return (categorias || []).reduce((acc, categoria) => {
        const grupo = getCategoryTipo(categoria, customCategories) === 'income'
            ? 'ingresos'
            : getPlanGroup(categoria, customCategories);
        return { ...acc, [grupo]: [...acc[grupo], categoria] };
    }, { fijo: [], variable: [], ahorro: [], ingresos: [] });
}

// Porcentaje (0-100, redondeado) de lo real sobre lo planificado para barras de progreso;
// 0 si no hay plan positivo o los valores no son válidos.
function calculateProgressPercent(real, planificado) {
    const actual = Number(real);
    const plan = Number(planificado);
    if (!isFinite(actual) || !isFinite(plan) || plan <= 0 || actual <= 0) return 0;
    return Math.min(100, Math.round((actual / plan) * 100));
}

// Convierte un mapa { categoria: total } en lista ordenada por total desc (empate: por nombre).
function sortCategoryTotals(totals) {
    return Object.keys(totals)
        .map(categoria => ({ categoria, total: totals[categoria] }))
        .sort((a, b) => b.total - a.total || a.categoria.localeCompare(b.categoria));
}

// Tipo de una categoría para elegir su emoji: personalizada -> ingreso por defecto -> gasto.
function getCategoryTipo(nombre, customCategories = []) {
    const custom = findCustomCategory(nombre, customCategories);
    if (custom) return custom.tipo;
    return INCOME_CATEGORIES.includes(nombre) ? 'income' : 'expense';
}

// Resumen del mes 'YYYY-MM': ingresos, fijo, variable y ahorro por separado,
// desglose por categoría y método de pago, y el plan (budgets + fondos).
function calculateFamilyMonth(entries, month, customCategories = [], budgets = {}) {
    const monthEntries = (entries || []).filter(e => typeof e.fecha === 'string' && e.fecha.startsWith(month));
    const inicial = {
        ingresos: 0,
        totales: { fijo: 0, variable: 0, ahorro: 0 },
        categorias: { fijo: {}, variable: {}, ahorro: {} },
        porMetodo: { efectivo: 0, banco: 0, sinDefinir: 0 }
    };
    const resumen = monthEntries.reduce((acc, e) => {
        const monto = Number(e.monto);
        if (e.tipo === 'income') return { ...acc, ingresos: acc.ingresos + monto };
        if (e.tipo !== 'expense' && e.tipo !== 'savings') return acc;
        const grupo = getCategoryGrupo(e.categoria, e.tipo, customCategories);
        const delGrupo = acc.categorias[grupo];
        const metodo = normalizeMetodoPago(e.metodoPago) || 'sinDefinir';
        return {
            ...acc,
            totales: { ...acc.totales, [grupo]: acc.totales[grupo] + monto },
            categorias: {
                ...acc.categorias,
                [grupo]: { ...delGrupo, [e.categoria]: (delGrupo[e.categoria] || 0) + monto }
            },
            porMetodo: e.tipo === 'expense'
                ? { ...acc.porMetodo, [metodo]: acc.porMetodo[metodo] + monto }
                : acc.porMetodo
        };
    }, inicial);
    const { fijo, variable, ahorro } = resumen.totales;
    const gastos = fijo + variable;
    return {
        mes: month,
        ingresos: resumen.ingresos,
        fijo,
        variable,
        ahorro,
        gastos,
        balance: resumen.ingresos - gastos - ahorro,
        porCategoria: {
            fijo: sortCategoryTotals(resumen.categorias.fijo),
            variable: sortCategoryTotals(resumen.categorias.variable),
            ahorro: sortCategoryTotals(resumen.categorias.ahorro)
        },
        porMetodo: resumen.porMetodo,
        planificado: calculatePlannedTotals(customCategories, budgets)
    };
}

// Plan anual: los 12 meses del año (siempre presentes), sus totales y el plan x 12.
function calculateAnnualPlan(entries, year, customCategories = [], budgets = {}) {
    const months = listMonths(`${year}-01`, `${year}-12`).map(month => {
        const resumen = calculateFamilyMonth(entries, month, customCategories, {});
        return {
            mes: month,
            ingresos: resumen.ingresos,
            fijo: resumen.fijo,
            variable: resumen.variable,
            ahorro: resumen.ahorro,
            balance: resumen.balance
        };
    });
    const totales = months.reduce((acc, m) => ({
        ingresos: acc.ingresos + m.ingresos,
        fijo: acc.fijo + m.fijo,
        variable: acc.variable + m.variable,
        ahorro: acc.ahorro + m.ahorro,
        balance: acc.balance + m.balance
    }), { ingresos: 0, fijo: 0, variable: 0, ahorro: 0, balance: 0 });
    const planificado = calculatePlannedTotals(customCategories, budgets);
    return {
        anio: Number(year),
        meses: months,
        totales,
        planAnual: {
            fijo: planificado.fijo * 12,
            variable: planificado.variable * 12,
            ahorro: planificado.ahorro * 12
        }
    };
}

// Etiqueta legible de un método de pago ('' si no está indicado); la usa la exportación a Excel.
function getMetodoPagoLabel(metodoPago) {
    const metodo = METODOS_PAGO.find(m => m.value === normalizeMetodoPago(metodoPago));
    return metodo ? metodo.label : '';
}

// Copia de la entry con el método de pago indicado; con '' se quita el campo (no se guarda vacío).
function setMetodoPago(entry, metodoPago) {
    const sinMetodo = Object.fromEntries(Object.entries(entry).filter(([key]) => key !== 'metodoPago'));
    return metodoPago ? { ...sinMetodo, metodoPago } : sinMetodo;
}

// --- Inline editing: parseo de datos desde inputs de fila -----------

function parseEntryFromRow(values) {
    // Extrae y valida los campos editables de una fila de la tabla.
    // values: { fecha, tipo, categoria, subcategoria, descripcion, monto }
    // Devuelve los campos procesados o array de errores.
    const errors = [];
    const fecha = (values.fecha || '').trim();
    const tipo = (values.tipo || '').trim();
    const categoria = (values.categoria || '').trim();
    const subcategoria = (values.subcategoria || '').trim();
    const descripcion = (values.descripcion || '').trim();
    const monto = values.monto;

    if (!isValidDateString(fecha)) {
        errors.push('Fecha no válida.');
    }
    if (!tipo || (tipo !== 'expense' && tipo !== 'income' && tipo !== 'savings')) {
        errors.push('Tipo no válido.');
    }
    if (!categoria) {
        errors.push('La categoría no puede estar vacía.');
    }
    const montoParsed = parseAmount(monto);
    if (monto === undefined || monto === null || monto === '' || montoParsed <= 0 || !isFinite(montoParsed)) {
        errors.push('El monto tiene que ser mayor a 0.');
    }
    if (!descripcion) {
        errors.push('La descripción no puede estar vacía.');
    }

    if (errors.length > 0) {
        return { errors };
    }
    return { fecha, tipo, categoria, subcategoria, descripcion, monto: montoParsed };
}

// --- Exports para vitest / Node.js --------------------------------

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        EXPENSE_CATEGORIES,
        INCOME_CATEGORIES,
        getAllCategories,
        mergeCategories,
        escapeHTML,
        formatAmount,
        todayISO,
        generateId,
        calculateBalance,
        filterEntries,
        validateEntry,
        isValidDateString,
        parseAmount,
        getDaysInMonth,
        getDaysElapsedInMonth,
        calculateDailyAverage,
        calculateProjection,
        calculateComparison,
        calculateBudgetProgress,
        calculateMonthlyTrend,
        generateRecurringEntries,
        listMonths,
        parseEntryFromRow,
        CURRENCIES,
        BASE_CURRENCY,
        DEFAULT_FORMAT,
        convertAmount,
        setDisplayConfig,
        getActiveFormat,
        parseRateResponse,
        GRUPOS,
        METODOS_PAGO,
        CATEGORY_META,
        normalizeMetodoPago,
        parseMetodoPagoLabel,
        getMetodoPagoLabel,
        getCategoryTipo,
        setMetodoPago,
        TIPO_EMOJI,
        getCategoryEmoji,
        getCategoryGrupo,
        listFunds,
        calculateFundStatus,
        calculateFamilyMonth,
        calculateAnnualPlan,
        NOMBRES_MESES,
        calculateFundQuota,
        validateCustomCategory,
        applyCustomCategoryExtras,
        groupCategoriesForPlan,
        calculateProgressPercent
    };
}

// --- Backward compat para el navegador (window.*) -----------------

if (typeof window !== 'undefined') {
    window.EXPENSE_CATEGORIES = EXPENSE_CATEGORIES;
    window.INCOME_CATEGORIES = INCOME_CATEGORIES;
    window.getAllCategories = getAllCategories;
    window.mergeCategories = mergeCategories;
    window.escapeHTML = escapeHTML;
    window.formatAmount = formatAmount;
    window.todayISO = todayISO;
    window.generateId = generateId;
    window.calculateBalance = calculateBalance;
    window.filterEntries = filterEntries;
    window.validateEntry = validateEntry;
    window.isValidDateString = isValidDateString;
    window.parseAmount = parseAmount;
    window.getDaysInMonth = getDaysInMonth;
    window.getDaysElapsedInMonth = getDaysElapsedInMonth;
    window.calculateDailyAverage = calculateDailyAverage;
    window.calculateProjection = calculateProjection;
    window.calculateComparison = calculateComparison;
    window.calculateBudgetProgress = calculateBudgetProgress;
    window.calculateMonthlyTrend = calculateMonthlyTrend;
    window.generateRecurringEntries = generateRecurringEntries;
    window.listMonths = listMonths;
    window.parseEntryFromRow = parseEntryFromRow;
    window.CURRENCIES = CURRENCIES;
    window.BASE_CURRENCY = BASE_CURRENCY;
    window.DEFAULT_FORMAT = DEFAULT_FORMAT;
    window.convertAmount = convertAmount;
    window.setDisplayConfig = setDisplayConfig;
    window.getActiveFormat = getActiveFormat;
    window.parseRateResponse = parseRateResponse;
    window.GRUPOS = GRUPOS;
    window.METODOS_PAGO = METODOS_PAGO;
    window.CATEGORY_META = CATEGORY_META;
    window.normalizeMetodoPago = normalizeMetodoPago;
    window.parseMetodoPagoLabel = parseMetodoPagoLabel;
    window.getMetodoPagoLabel = getMetodoPagoLabel;
    window.getCategoryTipo = getCategoryTipo;
    window.setMetodoPago = setMetodoPago;
    window.TIPO_EMOJI = TIPO_EMOJI;
    window.getCategoryEmoji = getCategoryEmoji;
    window.getCategoryGrupo = getCategoryGrupo;
    window.listFunds = listFunds;
    window.calculateFundStatus = calculateFundStatus;
    window.calculateFamilyMonth = calculateFamilyMonth;
    window.calculateAnnualPlan = calculateAnnualPlan;
    window.NOMBRES_MESES = NOMBRES_MESES;
    window.calculateFundQuota = calculateFundQuota;
    window.validateCustomCategory = validateCustomCategory;
    window.applyCustomCategoryExtras = applyCustomCategoryExtras;
    window.groupCategoriesForPlan = groupCategoriesForPlan;
    window.calculateProgressPercent = calculateProgressPercent;
}
