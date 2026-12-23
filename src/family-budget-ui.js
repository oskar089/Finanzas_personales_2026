// =====================================================================
// FINANZAS PERSONALES 2026 - Vista "Presupuesto familiar"
// =====================================================================
// Pinta las pestañas Mensual, Anual y Fondos anuales a partir del estado
// en memoria que le pasa app.js. No guarda datos ni lee globales ocultos:
// el estado (entries, customCategories, budgets) y los helpers (fmt, Chart,
// funciones puras de finance.js, addEntry, toasts) llegan por argumento.
// Se expone solo window.familyBudgetUI = { render, clear }.
// =====================================================================

(function createFamilyBudgetUI() {
    'use strict';

    // --- Paleta pastel (una sola definición para los gráficos de la sección) ---

    // Relleno por grupo: azul suave (fijo), durazno suave (variable), menta suave (ahorro), lila suave (ingresos).
    const COLORES_GRUPO = Object.freeze({
        fijo: '#9ec5f8',
        variable: '#f9c6a3',
        ahorro: '#a8e6c9',
        ingresos: '#c9b6f2'
    });

    // Bordes un tono más intenso del mismo color, para que se lean en tema claro y oscuro.
    const BORDES_GRUPO = Object.freeze({
        fijo: '#5f9be6',
        variable: '#ec9a63',
        ahorro: '#5cc795',
        ingresos: '#9f85dd'
    });

    // Serie pastel para las porciones por categoría (se repite cíclicamente).
    const SERIE_PASTEL = Object.freeze([
        '#9ec5f8', '#f9c6a3', '#a8e6c9', '#c9b6f2', '#f8e3a1',
        '#f5b5c8', '#b3e5ef', '#d7e8a9', '#f2c4e9', '#c6cdf5'
    ]);

    // Transparencia (hex de 2 dígitos) de las barras "Planificado" frente a las de "Real".
    const ALFA_PLANIFICADO = '66';

    const ETIQUETAS_GRUPO = Object.freeze({ fijo: 'Fijos', variable: 'Variables', ahorro: 'Ahorro' });

    // Prefijo de los ids de cada grupo en el HTML (familyFijoReal, familyVariableBar, ...).
    const IDS_GRUPO = Object.freeze({ fijo: 'familyFijo', variable: 'familyVariable', ahorro: 'familyAhorro' });

    const ANIO_MINIMO = 2000;
    const ANIO_MAXIMO = 2100;

    // Textos que se vacían al bloquear (no debe quedar ningún monto en pantalla).
    const IDS_TEXTO = Object.freeze([
        'familyIngresos', 'familyGastos', 'familyAhorro', 'familyBalance',
        'familyFijoReal', 'familyFijoPlan', 'familyVariableReal', 'familyVariablePlan',
        'familyAhorroReal', 'familyAhorroPlan',
        'familyPagoEfectivo', 'familyPagoBanco', 'familyPagoSinDefinir'
    ]);

    // Contenedores con HTML generado que se vacían al bloquear.
    const IDS_CONTENEDOR = Object.freeze([
        'familyFijoList', 'familyVariableList', 'familyAhorroList',
        'familyAnnualBody', 'familyAnnualFoot', 'familyFundsBody', 'familyFundSelect'
    ]);

    // --- Estado interno de la vista ---------------------------------------

    let graficos = { gastos: null, ahorro: null, plan: null, anual: null };
    let ultimoRender = null; // { state, helpers } del último render (para cambios de mes/año y el formulario)
    let listenersListos = false;

    // --- Utilidades de DOM ------------------------------------------------

    function byId(id) {
        return document.getElementById(id);
    }

    function setText(id, texto) {
        const el = byId(id);
        if (el) el.textContent = texto;
    }

    // Monto con signo delante ("-€5,00"), igual que el balance de la cabecera.
    function formatSigned(fmt, valor) {
        return valor < 0 ? `-${fmt(Math.abs(valor))}` : fmt(valor);
    }

    // Ancho de una barra por CSSOM (nunca atributo style: la CSP no permite estilos inline).
    function setBarWidth(bar, porcentaje) {
        bar.style.width = `${porcentaje}%`;
        bar.setAttribute('aria-valuenow', String(porcentaje));
    }

    // Colores de texto y grilla del tema activo (claro u oscuro) para los gráficos.
    function readThemeColors() {
        const estilos = getComputedStyle(document.documentElement);
        return {
            texto: estilos.getPropertyValue('--bs-body-color').trim() || '#212529',
            grilla: estilos.getPropertyValue('--bs-border-color').trim() || '#dee2e6'
        };
    }

    // --- Gráficos ---------------------------------------------------------

    function destroyChart(clave) {
        if (graficos[clave]) graficos[clave].destroy();
        graficos = { ...graficos, [clave]: null };
    }

    function destroyCharts() {
        Object.keys(graficos).forEach(destroyChart);
    }

    // Destruye el gráfico anterior y crea el nuevo (mismo patrón que los gráficos de app.js).
    function replaceChart(clave, canvas, ChartLib, config) {
        destroyChart(clave);
        if (typeof ChartLib !== 'function' || !canvas) return;
        graficos = { ...graficos, [clave]: new ChartLib(canvas.getContext('2d'), config) };
    }

    // Al mostrar una pestaña, los gráficos que se crearon ocultos toman su tamaño real.
    function handleFamilyTabShown() {
        Object.values(graficos).filter(Boolean).forEach(grafico => grafico.resize());
    }

    // Opciones comunes: leyenda abajo con el color del tema y montos formateados en el tooltip.
    function buildBaseOptions(fmt, colores) {
        return {
            responsive: true,
            plugins: {
                legend: { position: 'bottom', labels: { color: colores.texto } },
                tooltip: {
                    callbacks: {
                        label: context => `${context.dataset.label || context.label}: ${fmt(context.raw)}`
                    }
                }
            }
        };
    }

    // Dona por categoría; si no hay datos oculta el canvas y muestra el mensaje vacío.
    function renderDoughnut({ clave, canvasId, emptyId, items, tipo }, state, helpers) {
        const canvas = byId(canvasId);
        const vacio = items.length === 0;
        canvas.classList.toggle('d-none', vacio);
        byId(emptyId).classList.toggle('d-none', !vacio);
        if (vacio) {
            destroyChart(clave);
            return;
        }
        const { finance, fmt } = helpers;
        const colores = readThemeColors();
        replaceChart(clave, canvas, helpers.Chart, {
            type: 'doughnut',
            data: {
                labels: items.map(item => `${finance.getCategoryEmoji(item.categoria, tipo, state.customCategories)} ${item.categoria}`),
                datasets: [{
                    data: items.map(item => item.total),
                    backgroundColor: items.map((_, index) => SERIE_PASTEL[index % SERIE_PASTEL.length]),
                    borderColor: colores.grilla,
                    borderWidth: 1
                }]
            },
            options: buildBaseOptions(fmt, colores)
        });
    }

    // Barras Planificado vs Real de fijo, variable y ahorro.
    function renderPlanChart(resumen, helpers) {
        const { finance, fmt } = helpers;
        const colores = readThemeColors();
        const grupos = finance.GRUPOS;
        replaceChart('plan', byId('familyChartPlan'), helpers.Chart, {
            type: 'bar',
            data: {
                labels: grupos.map(grupo => ETIQUETAS_GRUPO[grupo]),
                datasets: [
                    {
                        label: 'Planificado',
                        data: grupos.map(grupo => resumen.planificado[grupo]),
                        backgroundColor: grupos.map(grupo => `${COLORES_GRUPO[grupo]}${ALFA_PLANIFICADO}`),
                        borderColor: grupos.map(grupo => BORDES_GRUPO[grupo]),
                        borderWidth: 2
                    },
                    {
                        label: 'Real',
                        data: grupos.map(grupo => resumen[grupo]),
                        backgroundColor: grupos.map(grupo => COLORES_GRUPO[grupo]),
                        borderColor: grupos.map(grupo => BORDES_GRUPO[grupo]),
                        borderWidth: 1
                    }
                ]
            },
            options: {
                ...buildBaseOptions(fmt, colores),
                scales: {
                    x: { grid: { color: colores.grilla }, ticks: { color: colores.texto } },
                    y: { beginAtZero: true, grid: { color: colores.grilla }, ticks: { color: colores.texto, callback: valor => fmt(valor) } }
                }
            }
        });
    }

    // Barras apiladas por mes (fijo/variable/ahorro) más la línea de ingresos.
    function renderAnnualChart(plan, helpers) {
        const { finance, fmt } = helpers;
        const colores = readThemeColors();
        const barras = finance.GRUPOS.map(grupo => ({
            type: 'bar',
            label: ETIQUETAS_GRUPO[grupo],
            data: plan.meses.map(mes => mes[grupo]),
            backgroundColor: COLORES_GRUPO[grupo],
            borderColor: BORDES_GRUPO[grupo],
            borderWidth: 1,
            stack: 'salidas'
        }));
        const lineaIngresos = {
            type: 'line',
            label: 'Ingresos',
            data: plan.meses.map(mes => mes.ingresos),
            borderColor: BORDES_GRUPO.ingresos,
            backgroundColor: COLORES_GRUPO.ingresos,
            tension: 0.3,
            pointRadius: 3,
            stack: 'ingresos'
        };
        replaceChart('anual', byId('familyChartAnual'), helpers.Chart, {
            type: 'bar',
            data: {
                labels: finance.NOMBRES_MESES.map(nombre => nombre.slice(0, 3)),
                datasets: [...barras, lineaIngresos]
            },
            options: {
                ...buildBaseOptions(fmt, colores),
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                scales: {
                    x: { stacked: true, grid: { color: colores.grilla }, ticks: { color: colores.texto } },
                    y: { stacked: true, beginAtZero: true, grid: { color: colores.grilla }, ticks: { color: colores.texto, callback: valor => fmt(valor) } }
                }
            }
        });
    }

    // --- Pestaña Mensual --------------------------------------------------

    // Mes elegido ('YYYY-MM'); si el input está vacío o inválido, el mes actual.
    function readSelectedMonth(hoyISO) {
        const valor = byId('familyMonth').value;
        return /^\d{4}-\d{2}$/.test(valor) ? valor : hoyISO.slice(0, 7);
    }

    // Lista de categorías del grupo con su emoji y total.
    function renderCategoryList(items, tipo, state, helpers) {
        const { finance, fmt } = helpers;
        if (items.length === 0) return '<li class="text-muted">Sin movimientos este mes.</li>';
        return items.map(item => {
            const emoji = finance.getCategoryEmoji(item.categoria, tipo, state.customCategories);
            return `<li class="d-flex justify-content-between gap-2">
                <span>${finance.escapeHTML(emoji)} ${finance.escapeHTML(item.categoria)}</span>
                <span class="monto">${finance.escapeHTML(fmt(item.total))}</span>
            </li>`;
        }).join('');
    }

    // Tarjeta de un grupo: real vs planificado, barra de progreso y desglose por categoría.
    function renderGroupCard(grupo, resumen, state, helpers) {
        const { finance, fmt } = helpers;
        const prefijo = IDS_GRUPO[grupo];
        const real = resumen[grupo];
        const planificado = resumen.planificado[grupo];
        setText(`${prefijo}Real`, fmt(real));
        setText(`${prefijo}Plan`, fmt(planificado));
        const barra = byId(`${prefijo}Bar`);
        setBarWidth(barra, finance.calculateProgressPercent(real, planificado));
        barra.classList.toggle('family-bar-excedido', grupo !== 'ahorro' && planificado > 0 && real > planificado);
        const tipo = grupo === 'ahorro' ? 'savings' : 'expense';
        byId(`${prefijo}List`).innerHTML = renderCategoryList(resumen.porCategoria[grupo], tipo, state, helpers);
    }

    function renderMonthlyTab(state, helpers) {
        const { finance, fmt } = helpers;
        const mes = readSelectedMonth(finance.todayISO());
        const resumen = finance.calculateFamilyMonth(state.entries, mes, state.customCategories, state.budgets);

        setText('familyIngresos', fmt(resumen.ingresos));
        setText('familyGastos', fmt(resumen.gastos));
        setText('familyAhorro', fmt(resumen.ahorro));
        setText('familyBalance', formatSigned(fmt, resumen.balance));
        byId('familyBalance').classList.toggle('family-negativo', resumen.balance < 0);

        finance.GRUPOS.forEach(grupo => renderGroupCard(grupo, resumen, state, helpers));

        setText('familyPagoEfectivo', fmt(resumen.porMetodo.efectivo));
        setText('familyPagoBanco', fmt(resumen.porMetodo.banco));
        setText('familyPagoSinDefinir', fmt(resumen.porMetodo.sinDefinir));

        renderDoughnut({
            clave: 'gastos',
            canvasId: 'familyChartGastos',
            emptyId: 'familyChartGastosEmpty',
            items: [...resumen.porCategoria.fijo, ...resumen.porCategoria.variable],
            tipo: 'expense'
        }, state, helpers);
        renderDoughnut({
            clave: 'ahorro',
            canvasId: 'familyChartAhorro',
            emptyId: 'familyChartAhorroEmpty',
            items: resumen.porCategoria.ahorro,
            tipo: 'savings'
        }, state, helpers);
        renderPlanChart(resumen, helpers);
    }

    // --- Pestaña Anual ----------------------------------------------------

    // Año elegido; si el input está vacío o fuera de rango, el año actual.
    function readSelectedYear(hoyISO) {
        const anio = Number(byId('familyYear').value);
        return Number.isInteger(anio) && anio >= ANIO_MINIMO && anio <= ANIO_MAXIMO ? anio : Number(hoyISO.slice(0, 4));
    }

    // Celda de monto alineada a la derecha (en rojo suave si es negativo).
    function renderAmountCell(fmt, escapeHTML, valor) {
        const clase = valor < 0 ? ' family-negativo' : '';
        return `<td class="text-end monto${clase}">${escapeHTML(formatSigned(fmt, valor))}</td>`;
    }

    // Diferencia real - plan con signo explícito ("+€10,00" / "-€10,00").
    function renderDifferenceCell(fmt, escapeHTML, valor) {
        const texto = valor > 0 ? `+${fmt(valor)}` : formatSigned(fmt, valor);
        return `<td class="text-end monto">${escapeHTML(texto)}</td>`;
    }

    function renderAnnualTab(state, helpers) {
        const { finance, fmt } = helpers;
        const { escapeHTML } = finance;
        const anio = readSelectedYear(finance.todayISO());
        const plan = finance.calculateAnnualPlan(state.entries, anio, state.customCategories, state.budgets);
        const celda = valor => renderAmountCell(fmt, escapeHTML, valor);

        byId('familyAnnualBody').innerHTML = plan.meses.map((mes, index) => `
            <tr>
                <th scope="row">${escapeHTML(finance.NOMBRES_MESES[index])}</th>
                ${celda(mes.ingresos)}${celda(mes.fijo)}${celda(mes.variable)}${celda(mes.ahorro)}${celda(mes.balance)}
            </tr>`).join('');

        const sinPlan = '<td class="text-end text-muted">—</td>';
        const diferencia = grupo => renderDifferenceCell(fmt, escapeHTML, plan.totales[grupo] - plan.planAnual[grupo]);
        byId('familyAnnualFoot').innerHTML = `
            <tr class="fw-semibold">
                <th scope="row">Total ${plan.anio}</th>
                ${celda(plan.totales.ingresos)}${celda(plan.totales.fijo)}${celda(plan.totales.variable)}${celda(plan.totales.ahorro)}${celda(plan.totales.balance)}
            </tr>
            <tr class="family-plan-row">
                <th scope="row">Plan anual</th>
                ${sinPlan}${celda(plan.planAnual.fijo)}${celda(plan.planAnual.variable)}${celda(plan.planAnual.ahorro)}${sinPlan}
            </tr>
            <tr>
                <th scope="row">Diferencia (real − plan)</th>
                ${sinPlan}${diferencia('fijo')}${diferencia('variable')}${diferencia('ahorro')}${sinPlan}
            </tr>`;

        renderAnnualChart(plan, helpers);
    }

    // --- Pestaña Fondos anuales -------------------------------------------

    function renderFundRow(estado, helpers) {
        const { finance, fmt } = helpers;
        const { escapeHTML } = finance;
        const monto = valor => `<td class="text-end monto">${escapeHTML(fmt(valor))}</td>`;
        const saldoClase = estado.saldo < 0 ? ' family-negativo' : '';
        return `
            <tr data-fund="${escapeHTML(estado.nombre)}">
                <th scope="row">${escapeHTML(estado.emoji)} ${escapeHTML(estado.nombre)}</th>
                ${monto(estado.montoAnual)}
                <td>${escapeHTML(finance.NOMBRES_MESES[estado.mesPago - 1])}</td>
                ${monto(estado.cuotaMensual)}
                <td class="text-end monto fund-ahorrado">${escapeHTML(fmt(estado.ahorrado))}</td>
                ${monto(estado.pagado)}
                <td class="text-end monto fund-saldo${saldoClase}">${escapeHTML(formatSigned(fmt, estado.saldo))}</td>
                ${monto(estado.faltante)}
                <td class="text-end monto">${escapeHTML(fmt(estado.cuotaSugerida))}</td>
                <td class="family-fund-progress-cell">
                    <div class="progress progress-thin">
                        <div class="progress-bar family-bar family-bar-ahorro" role="progressbar"
                            aria-label="Progreso del fondo ${escapeHTML(estado.nombre)}" aria-valuemin="0" aria-valuemax="100"
                            aria-valuenow="0" data-width="${estado.porcentaje}"></div>
                    </div>
                    <small class="text-muted">${estado.porcentaje}%</small>
                </td>
            </tr>`;
    }

    // Opciones del select de fondos conservando el fondo elegido si sigue existiendo.
    function renderFundOptions(fondos, escapeHTML) {
        const select = byId('familyFundSelect');
        const elegido = select.value;
        select.innerHTML = fondos.map(fondo =>
            `<option value="${escapeHTML(fondo.nombre)}">${escapeHTML(fondo.emoji)} ${escapeHTML(fondo.nombre)}</option>`
        ).join('');
        if (fondos.some(fondo => fondo.nombre === elegido)) select.value = elegido;
    }

    function renderFundsTab(state, helpers) {
        const { finance } = helpers;
        const fondos = finance.listFunds(state.customCategories);
        const hayFondos = fondos.length > 0;
        byId('familyFundsEmpty').classList.toggle('d-none', hayFondos);
        byId('familyFundsContent').classList.toggle('d-none', !hayFondos);

        const cuerpo = byId('familyFundsBody');
        cuerpo.innerHTML = fondos
            .map(fondo => renderFundRow(finance.calculateFundStatus(fondo, state.entries), helpers))
            .join('');
        cuerpo.querySelectorAll('[data-width]').forEach(barra => setBarWidth(barra, Number(barra.dataset.width)));
        renderFundOptions(fondos, finance.escapeHTML);
    }

    // "Apuntar ahorro": crea un movimiento de ahorro normal con la categoría del fondo
    // (lo guarda addEntry de app.js: persist-first por la cola de escrituras).
    async function handleFundSavingSubmit(event) {
        event.preventDefault();
        if (!ultimoRender) return;
        const { state, helpers } = ultimoRender;
        const categoria = byId('familyFundSelect').value;
        const monto = byId('familyFundAmount').value;
        const fecha = byId('familyFundDate').value;
        const metodoPago = byId('familyFundMetodo').value;
        const descripcion = `Ahorro para ${categoria}`;

        if (!helpers.finance.listFunds(state.customCategories).some(fondo => fondo.nombre === categoria)) {
            helpers.showError('Elegí un fondo anual.');
            return;
        }
        const errores = helpers.finance.validateEntry({ tipo: 'savings', monto, categoria, descripcion, fecha });
        if (errores.length > 0) {
            helpers.showError(errores[0]);
            return;
        }

        const boton = byId('btnFamilyFundSave');
        boton.disabled = true;
        try {
            const guardado = await helpers.addEntry({ tipo: 'savings', monto, categoria, subcategoria: '', descripcion, fecha, metodoPago });
            if (guardado) {
                byId('familyFundAmount').value = '';
                helpers.showSuccess(`Ahorro apuntado en "${categoria}".`);
            }
        } finally {
            boton.disabled = false;
        }
    }

    // --- Eventos y valores por defecto ---------------------------------------

    function handleFamilyMonthChange() {
        if (ultimoRender) renderMonthlyTab(ultimoRender.state, ultimoRender.helpers);
    }

    function handleFamilyYearChange() {
        if (ultimoRender) renderAnnualTab(ultimoRender.state, ultimoRender.helpers);
    }

    // Registra los listeners una sola vez (en el primer render).
    function ensureListeners() {
        if (listenersListos) return;
        listenersListos = true;
        byId('familyMonth').addEventListener('change', handleFamilyMonthChange);
        byId('familyYear').addEventListener('change', handleFamilyYearChange);
        byId('familyFundSavingForm').addEventListener('submit', handleFundSavingSubmit);
        byId('familyTabs').addEventListener('shown.bs.tab', handleFamilyTabShown);
    }

    // Mes y año actuales, fecha de hoy y opciones de método de pago (METODOS_PAGO) si faltan.
    function ensureDefaults(finance) {
        const hoyISO = finance.todayISO();
        const mes = byId('familyMonth');
        const anio = byId('familyYear');
        const fecha = byId('familyFundDate');
        const metodo = byId('familyFundMetodo');
        if (!mes.value) mes.value = hoyISO.slice(0, 7);
        if (!anio.value) anio.value = hoyISO.slice(0, 4);
        if (!fecha.value) fecha.value = hoyISO;
        if (metodo.options.length === 0) {
            metodo.innerHTML = '<option value="">Sin indicar</option>' + finance.METODOS_PAGO.map(m =>
                `<option value="${finance.escapeHTML(m.value)}">${finance.escapeHTML(m.emoji)} ${finance.escapeHTML(m.label)}</option>`
            ).join('');
        }
    }

    // --- API pública --------------------------------------------------------

    // Re-pinta las tres pestañas. state: { entries, customCategories, budgets };
    // helpers: { fmt, Chart, finance: {funciones puras y catálogos}, addEntry, showError, showSuccess }.
    function render(state, helpers) {
        if (!byId('familyBudgetSection')) return;
        ultimoRender = { state, helpers };
        ensureListeners();
        ensureDefaults(helpers.finance);
        renderMonthlyTab(state, helpers);
        renderAnnualTab(state, helpers);
        renderFundsTab(state, helpers);
    }

    // Al bloquear: destruye los gráficos y vacía todo monto o nombre pintado.
    function clear() {
        destroyCharts();
        ultimoRender = null;
        if (!byId('familyBudgetSection')) return;
        IDS_TEXTO.forEach(id => setText(id, ''));
        IDS_CONTENEDOR.forEach(id => { byId(id).innerHTML = ''; });
        Object.values(IDS_GRUPO).forEach(prefijo => setBarWidth(byId(`${prefijo}Bar`), 0));
        byId('familyFundAmount').value = '';
    }

    window.familyBudgetUI = Object.freeze({ render, clear });
})();
