// =====================================================================
// Smoke test E2E — ciclo real del usuario:
// setup de passphrase → alta de gasto → persistencia tras recargar
// =====================================================================
const { test, expect } = require('@playwright/test');

const PASSPHRASE = 'e2e-passphrase-2026';

test('setup cifrado, alta de gasto y persistencia tras recargar', async ({ page }) => {
    // Diagnóstico: capturar errores de consola/página para el CI
    const errors = [];
    page.on('console', msg => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));

    // 1) Primer uso: el gate de cifrado pide configurar la contraseña
    await page.goto('/');
    // El foco llega con shown.bs.modal: antes de eso Bootstrap ignora un hide() (modal en transición)
    await expect(page.locator('#newPassphrase')).toBeFocused();
    await page.locator('#newPassphrase').fill(PASSPHRASE);
    await page.locator('#confirmPassphrase').fill(PASSPHRASE);
    await page.locator('#btnSetPassphrase').click();

    // El modal se cierra y la app termina de bootear. El submit listener se
    // registra al final del arranque; `#date` se llena con todayISO() justo
    // antes — su valor no vacío garantiza que la app está lista para aceptar
    // el formulario (si el click llegara antes, el submit nativo recargaría).
    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.locator('#date')).not.toHaveValue('');

    // 2) Alta de un gasto
    await page.locator('#amount').fill('123.50');
    await page.locator('#category').fill('E2E');
    await page.locator('#description').fill('Movimiento E2E');
    await page.locator('#date').fill('2026-08-15');
    await page.locator('#btnSubmit').click();

    // 3) La fila aparece en la tabla
    await expect(page.locator('#expensesTable')).toContainText('Movimiento E2E');

    // 4) Recarga: vuelve a pedir la contraseña y los datos persisten
    await page.reload();
    await expect(page.locator('#passphraseModal')).toBeVisible();
    await expect(page.locator('#passphraseUnlockFields')).toBeVisible();
    await page.locator('#unlockPassphrase').fill(PASSPHRASE);
    await page.locator('#btnUnlock').click();

    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.locator('#date')).not.toHaveValue('');
    await expect(page.locator('#expensesTable')).toContainText('Movimiento E2E');

    expect(errors, errors.join('\n')).toEqual([]);
});
test('contraseña olvidada: reinicio con confirmación vuelve al setup sin datos', async ({ page }) => {
    await page.goto('/');
    // El foco llega con shown.bs.modal: antes de eso Bootstrap ignora un hide() (modal en transición)
    await expect(page.locator('#newPassphrase')).toBeFocused();
    await page.locator('#newPassphrase').fill(PASSPHRASE);
    await page.locator('#confirmPassphrase').fill(PASSPHRASE);
    await page.locator('#btnSetPassphrase').click();
    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.locator('#date')).not.toHaveValue('');
    await page.locator('#amount').fill('50');
    await page.locator('#category').fill('E2E');
    await page.locator('#description').fill('Dato a borrar');
    await page.locator('#date').fill('2026-08-15');
    await page.locator('#btnSubmit').click();
    await expect(page.locator('#expensesTable')).toContainText('Dato a borrar');

    await page.reload();
    await expect(page.locator('#passphraseUnlockFields')).toBeVisible();
    await page.locator('#btnForgotPassphrase').click();

    // Sin escribir la palabra de confirmación el borrado queda deshabilitado
    await expect(page.locator('#btnConfirmReset')).toBeDisabled();
    await page.locator('#resetConfirmText').fill('borrar mal');
    await expect(page.locator('#btnConfirmReset')).toBeDisabled();
    await page.locator('#resetConfirmText').fill('BORRAR');
    await page.locator('#btnConfirmReset').click();

    // Tras la recarga vuelve al setup y no queda ningún dato anterior
    await expect(page.locator('#passphraseSetupFields')).toBeVisible();
    await page.locator('#newPassphrase').fill('otra-clave-2026');
    await page.locator('#confirmPassphrase').fill('otra-clave-2026');
    await page.locator('#btnSetPassphrase').click();
    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.locator('#date')).not.toHaveValue('');
    await expect(page.locator('#expensesTable')).not.toContainText('Dato a borrar');
});

test('recurrente: se crea desde el formulario y se genera como movimiento al reabrir', async ({ page }) => {
    const errors = [];
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));

    await page.goto('/');
    // El foco llega con shown.bs.modal: antes de eso Bootstrap ignora un hide() (modal en transición)
    await expect(page.locator('#newPassphrase')).toBeFocused();
    await page.locator('#newPassphrase').fill(PASSPHRASE);
    await page.locator('#confirmPassphrase').fill(PASSPHRASE);
    await page.locator('#btnSetPassphrase').click();
    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.locator('#date')).not.toHaveValue('');

    // El formulario sale de la plantilla y sus labels quedan asociados a los controles
    await page.locator('#btnRecurringConfig').click();
    await page.locator('#btnAddRecurring').click();
    const form = page.locator('#recurringList .recurring-form');
    await form.getByLabel('Monto').fill('42');
    await form.getByLabel('Categoría').selectOption({ index: 1 });
    await form.getByLabel('Descripción').fill('Recurrente E2E');
    await form.getByLabel('Día del mes (1-31)').fill('1');
    await page.locator('.save-recurring').click();
    await expect(page.locator('#recurringContainer')).toContainText('Recurrente E2E');

    // Al reabrir, el recurrente del día 1 se genera como movimiento
    await page.reload();
    await page.locator('#unlockPassphrase').fill(PASSPHRASE);
    await page.locator('#btnUnlock').click();
    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.locator('#expensesTable')).toContainText('Recurrente E2E');

    expect(errors, errors.join('\n')).toEqual([]);
});

test('ajustes de IA: defaults por proveedor y rechazo de URL base inválida', async ({ page }) => {
    const errors = [];
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));

    await page.goto('/');
    await expect(page.locator('#newPassphrase')).toBeFocused();
    await page.locator('#newPassphrase').fill(PASSPHRASE);
    await page.locator('#confirmPassphrase').fill(PASSPHRASE);
    await page.locator('#btnSetPassphrase').click();
    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.locator('#date')).not.toHaveValue('');

    await page.locator('#btnAiSettings').click();
    await expect(page.locator('#aiSettingsModal')).toBeVisible();
    // shown.bs.modal repuebla el formulario desde storage: hay que esperarlo antes de editar
    await expect(page.locator('#aiModel')).toHaveValue('gemma3:4b');

    // Al cambiar de proveedor se cargan URL y modelo por defecto desde la config de ai-providers
    await page.locator('#aiProvider').selectOption('claude');
    await expect(page.locator('#aiBaseUrl')).toHaveValue('https://api.anthropic.com');
    await expect(page.locator('#aiModel')).toHaveValue('claude-sonnet-4-20250514');

    // El proveedor local también trae su modelo por defecto (no debe quedar vacío ni 'undefined')
    await page.locator('#aiProvider').selectOption('local');
    await expect(page.locator('#aiBaseUrl')).toHaveValue('http://localhost:11434');
    await expect(page.locator('#aiModel')).toHaveValue('gemma3:4b');

    // Una URL base inválida no se guarda
    await page.locator('#aiBaseUrl').fill('no-es-una-url');
    await page.locator('#btnSaveAiSettings').click();
    await expect(page.locator('#aiSettingsModal')).toBeVisible();
    await expect(page.locator('.toast', { hasText: 'La URL base no es válida' })).toBeVisible();

    expect(errors, errors.join('\n')).toEqual([]);
});

test('método de pago: se elige en el alta, se cambia en la fila y persiste tras recargar', async ({ page }) => {
    const errors = [];
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));

    await page.goto('/');
    await expect(page.locator('#newPassphrase')).toBeFocused();
    await page.locator('#newPassphrase').fill(PASSPHRASE);
    await page.locator('#confirmPassphrase').fill(PASSPHRASE);
    await page.locator('#btnSetPassphrase').click();
    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.locator('#date')).not.toHaveValue('');

    // Alta de un gasto eligiendo "Banco" en el select del formulario (label asociado)
    await page.locator('#amount').fill('80');
    await page.locator('#category').fill('Comida');
    await page.locator('#description').fill('Pago E2E');
    await page.locator('#date').fill('2026-08-15');
    await page.getByLabel('Método de pago', { exact: true }).selectOption({ label: '🏦 Banco' });
    await page.locator('#btnSubmit').click();

    // La fila muestra "Banco" en su select y el formulario vuelve a "Sin indicar"
    const rowSelect = page.getByLabel('Método de pago de Pago E2E');
    await expect(rowSelect).toHaveValue('banco');
    await expect(rowSelect).toHaveClass(/metodo-pago-banco/);
    await expect(page.locator('#metodoPago')).toHaveValue('');
    // La categoría se muestra con su emoji
    await expect(page.locator('#expensesTable')).toContainText('🍽️ Comida');

    // Cambiar la fila a "Efectivo" guarda al instante
    await rowSelect.selectOption('efectivo');
    await expect(page.getByLabel('Método de pago de Pago E2E')).toHaveClass(/metodo-pago-efectivo/);

    // Recarga + desbloqueo: el cambio persiste
    await page.reload();
    await page.locator('#unlockPassphrase').fill(PASSPHRASE);
    await page.locator('#btnUnlock').click();
    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.getByLabel('Método de pago de Pago E2E')).toHaveValue('efectivo');

    expect(errors, errors.join('\n')).toEqual([]);
});

test('categoría con fondo anual: se crea con emoji y grupo, persiste tras recargar y se edita', async ({ page }) => {
    const errors = [];
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));

    await page.goto('/');
    await expect(page.locator('#newPassphrase')).toBeFocused();
    await page.locator('#newPassphrase').fill(PASSPHRASE);
    await page.locator('#confirmPassphrase').fill(PASSPHRASE);
    await page.locator('#btnSetPassphrase').click();
    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.locator('#date')).not.toHaveValue('');

    // Alta de la categoría de gasto con emoji, grupo Ahorro y fondo anual (labels asociados)
    await page.locator('#btnManageCategories').click();
    const modal = page.locator('#categoriesModal');
    await expect(modal).toBeVisible();
    await expect(modal.getByLabel('Monto anual')).toBeHidden();
    await modal.getByLabel('Nombre de la categoría').fill('Cumpleaños familia');
    await modal.getByLabel('Emoji (opcional)').fill('🎂');
    await modal.getByLabel('Grupo', { exact: true }).selectOption('fijo');
    await modal.getByLabel('Es un gasto anual (fondo de ahorro)').check();
    await modal.getByLabel('Monto anual').fill('1200');
    await modal.getByLabel('Mes de pago').selectOption({ label: 'Diciembre' });
    await expect(page.locator('#newCatCuota')).toHaveText('Cuota mensual sugerida: €100,00');
    await page.locator('#btnAddCustomCat').click();

    // La lista muestra emoji, nombre, grupo y el detalle del fondo; el formulario queda limpio
    const lista = page.locator('#customExpenseCats');
    await expect(lista).toContainText('🎂 Cumpleaños familia');
    await expect(lista).toContainText('Fijo');
    await expect(lista).toContainText('en Diciembre (cuota €100,00/mes)');
    await expect(modal.getByLabel('Nombre de la categoría')).toHaveValue('');

    // Recarga + desbloqueo: la categoría y su fondo persisten
    await page.reload();
    await page.locator('#unlockPassphrase').fill(PASSPHRASE);
    await page.locator('#btnUnlock').click();
    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.locator('#date')).not.toHaveValue('');
    await page.locator('#btnManageCategories').click();
    await expect(modal).toBeVisible();
    await expect(lista).toContainText('🎂 Cumpleaños familia');
    await expect(lista).toContainText('cuota €100,00/mes');

    // Edición: el nombre queda de solo lectura y se cambia el monto anual
    await modal.getByLabel('Editar Cumpleaños familia').click();
    await expect(modal.getByLabel('Nombre de la categoría')).toHaveValue('Cumpleaños familia');
    await expect(modal.getByLabel('Nombre de la categoría')).toHaveJSProperty('readOnly', true);
    await expect(modal.getByLabel('Monto anual')).toHaveValue('1200');
    await modal.getByLabel('Monto anual').fill('2400');
    await page.locator('#btnSaveCustomCatEdit').click();
    await expect(lista).toContainText('cuota €200,00/mes');
    await expect(page.locator('#btnAddCustomCat')).toBeVisible();

    expect(errors, errors.join('\n')).toEqual([]);
});

// --- Presupuesto familiar (T3) ---------------------------------------

// Primer uso: configura la contraseña y espera a que la app termine de bootear.
async function setupPassphrase(page) {
    await page.goto('/');
    await expect(page.locator('#newPassphrase')).toBeFocused();
    await page.locator('#newPassphrase').fill(PASSPHRASE);
    await page.locator('#confirmPassphrase').fill(PASSPHRASE);
    await page.locator('#btnSetPassphrase').click();
    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.locator('#date')).not.toHaveValue('');
}

// Recarga y desbloquea con la contraseña de los tests.
async function reloadAndUnlock(page) {
    await page.reload();
    await page.locator('#unlockPassphrase').fill(PASSPHRASE);
    await page.locator('#btnUnlock').click();
    await expect(page.locator('#passphraseModal')).toBeHidden();
    await expect(page.locator('#date')).not.toHaveValue('');
}

// Alta de un movimiento con la fecha por defecto (hoy). tipoId: 'tipoExpense' | 'tipoAhorro' | 'tipoIncome'.
async function addEntryToday(page, { tipoId, monto, categoria, descripcion }) {
    await page.locator(`label[for="${tipoId}"]`).click();
    await page.locator('#amount').fill(monto);
    await page.locator('#category').fill(categoria);
    await page.locator('#description').fill(descripcion);
    await page.locator('#btnSubmit').click();
    await expect(page.locator('#expensesTable')).toContainText(descripcion);
}

// Crea un fondo anual desde el atajo "Nuevo gasto anual" de la pestaña Fondos.
async function createFundFromShortcut(page, { nombre, montoAnual, mes }) {
    await page.locator('#familyTabFondos').click();
    await page.getByRole('button', { name: '➕ Nuevo gasto anual' }).click();
    const modal = page.locator('#categoriesModal');
    await expect(modal).toBeVisible();
    await modal.getByLabel('Nombre de la categoría').fill(nombre);
    await modal.getByLabel('Es un gasto anual (fondo de ahorro)').check();
    await modal.getByLabel('Monto anual').fill(montoAnual);
    await modal.getByLabel('Mes de pago').selectOption({ label: mes });
    await page.locator('#btnAddCustomCat').click();
    await expect(page.locator('#customExpenseCats')).toContainText(nombre);
    await modal.locator('.modal-footer .btn-secondary').click();
    await expect(modal).toBeHidden();
}

test('presupuesto familiar mensual: separa fijos, variables y ahorro y usa el plan de budgets', async ({ page }) => {
    const errors = [];
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
    await setupPassphrase(page);

    await addEntryToday(page, { tipoId: 'tipoExpense', monto: '900', categoria: 'Hogar', descripcion: 'Alquiler E2E' });
    await addEntryToday(page, { tipoId: 'tipoExpense', monto: '150', categoria: 'Comida', descripcion: 'Super E2E' });
    await addEntryToday(page, { tipoId: 'tipoAhorro', monto: '200', categoria: 'Ahorro', descripcion: 'Ahorro E2E' });

    // La pestaña Mensual está activa con el mes actual
    await expect(page.locator('#familyTabMensual')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#familyPaneMensual')).toBeVisible();
    await expect(page.locator('#familyFijoReal')).toHaveText('€900,00');
    await expect(page.locator('#familyVariableReal')).toHaveText('€150,00');
    await expect(page.locator('#familyAhorroReal')).toHaveText('€200,00');
    await expect(page.locator('#familyFijoList')).toContainText('🏠 Hogar');
    await expect(page.locator('#familyVariableList')).toContainText('🍽️ Comida');
    await expect(page.locator('#familyGastos')).toHaveText('€1050,00');
    await expect(page.locator('#familyBalance')).toHaveText('-€1250,00');
    await expect(page.locator('#familyPagoSinDefinir')).toHaveText('€1050,00');

    // "Editar plan" abre el modal de presupuestos agrupado por Fijos / Variables / Ahorro / Ingresos
    await page.locator('#btnFamilyEditPlan').click();
    const modal = page.locator('#budgetModal');
    await expect(modal).toBeVisible();
    await expect(modal.locator('.budget-group-title')).toHaveText(['🏠 Fijos', '🛒 Variables', '🐷 Ahorro', '💰 Ingresos']);
    await modal.getByLabel('🏠 Hogar').fill('950');
    await page.locator('#btnSaveBudgets').click();
    await expect(modal).toBeHidden();
    await expect(page.locator('#familyFijoPlan')).toHaveText('€950,00');
    // El guardado de siempre sigue alimentando "Presupuestos por categoría"
    await expect(page.locator('#budgetsContainer')).toContainText('Hogar');
    await expect(page.locator('#familyVariablePlan')).toHaveText('€0,00');

    expect(errors, errors.join('\n')).toEqual([]);
});

test('fondos anuales: "Apuntar ahorro" suma al fondo y persiste tras recargar', async ({ page }) => {
    const errors = [];
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
    await setupPassphrase(page);

    // Sin fondos se ve el estado vacío con la explicación
    await page.locator('#familyTabFondos').click();
    await expect(page.locator('#familyFundsEmpty')).toBeVisible();
    await expect(page.locator('#familyFundsEmpty')).toContainText('Todavía no tenés fondos anuales');

    await createFundFromShortcut(page, { nombre: 'Seguro auto', montoAnual: '1200', mes: 'Diciembre' });
    const fila = page.locator('#familyFundsBody tr[data-fund="Seguro auto"]');
    await expect(page.locator('#familyFundsEmpty')).toBeHidden();
    await expect(fila).toContainText('Diciembre');
    await expect(fila).toContainText('€100,00');
    await expect(fila.locator('.fund-ahorrado')).toHaveText('€0,00');

    // Apuntar ahorro: crea un movimiento de ahorro con la categoría del fondo
    await page.getByLabel('Fondo', { exact: true }).selectOption('Seguro auto');
    await page.getByLabel('Monto a apartar').fill('300');
    await page.getByLabel('Método de pago del ahorro').selectOption('banco');
    await page.locator('#btnFamilyFundSave').click();
    await expect(fila.locator('.fund-ahorrado')).toHaveText('€300,00');
    await expect(fila.locator('.fund-saldo')).toHaveText('€300,00');
    await expect(page.locator('#expensesTable')).toContainText('Ahorro para Seguro auto');
    await expect(page.getByLabel('Monto a apartar')).toHaveValue('');

    // Recarga + desbloqueo: el ahorro apuntado persiste
    await reloadAndUnlock(page);
    await page.locator('#familyTabFondos').click();
    await expect(fila.locator('.fund-ahorrado')).toHaveText('€300,00');
    await expect(fila.locator('.fund-saldo')).toHaveText('€300,00');

    expect(errors, errors.join('\n')).toEqual([]);
});

test('presupuesto familiar: cambiar de pestaña no genera errores de consola ni de CSP y bloquear limpia la sección', async ({ page }) => {
    const errors = [];
    page.on('console', msg => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
    await setupPassphrase(page);

    await addEntryToday(page, { tipoId: 'tipoIncome', monto: '2000', categoria: 'Sueldo', descripcion: 'Sueldo E2E' });
    await addEntryToday(page, { tipoId: 'tipoExpense', monto: '80', categoria: 'Comida', descripcion: 'Super E2E' });
    await createFundFromShortcut(page, { nombre: 'Cumpleaños familia', montoAnual: '600', mes: 'Junio' });
    // Modo oscuro: los gráficos pastel se vuelven a crear con los colores del tema
    await page.locator('#btnDarkMode').click();
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');

    await page.locator('#familyTabAnual').click();
    await expect(page.locator('#familyTabAnual')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#familyPaneAnual')).toBeVisible();
    await expect(page.locator('#familyAnnualBody tr')).toHaveCount(12);
    await expect(page.locator('#familyAnnualFoot')).toContainText('Plan anual');

    await page.locator('#familyTabFondos').click();
    await expect(page.locator('#familyPaneFondos')).toBeVisible();
    await expect(page.locator('#familyFundsBody')).toContainText('Cumpleaños familia');

    await page.locator('#familyTabMensual').click();
    await expect(page.locator('#familyPaneMensual')).toBeVisible();
    await expect(page.locator('#familyIngresos')).toHaveText('€2000,00');
    await expect(page.locator('#familyChartGastos')).toBeVisible();
    await expect(page.locator('#familyChartGastosEmpty')).toBeHidden();

    // Bloquear: no queda ningún monto ni fondo pintado en la sección
    await page.locator('#btnPassphrase').click();
    await expect(page.locator('#passphraseUnlockFields')).toBeVisible();
    await expect(page.locator('#familyIngresos')).toHaveText('');
    await expect(page.locator('#familyFijoReal')).toHaveText('');
    await expect(page.locator('#familyAnnualBody')).toBeEmpty();
    await expect(page.locator('#familyFundsBody')).toBeEmpty();

    expect(errors, errors.join('\n')).toEqual([]);
});

test('presupuesto familiar: la pestaña Guía muestra los pasos clave y el enlace al manual', async ({ page }) => {
    const errors = [];
    page.on('console', msg => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
    await setupPassphrase(page);

    // Cuarta pestaña con el mismo patrón accesible que las demás
    const tab = page.getByRole('tab', { name: '📖 Guía' });
    await expect(tab).toHaveAttribute('aria-selected', 'false');
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    const panel = page.getByRole('tabpanel', { name: '📖 Guía' });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('heading')).toHaveText([
        '💳 1. Registrar con método de pago',
        '✏️ 2. Editar el plan del mes',
        '🐷 3. Crear un gasto anual y apuntar el ahorro',
        '📝 4. Corregir una descripción'
    ]);

    // Enlace al manual completo: abre en pestaña nueva sin dar acceso a window.opener
    const enlace = panel.getByRole('link', { name: /Abrir el manual completo/ });
    await expect(enlace).toBeVisible();
    await expect(enlace).toHaveAttribute('href', 'docs/MANUAL.md');
    await expect(enlace).toHaveAttribute('target', '_blank');
    await expect(enlace).toHaveAttribute('rel', /noopener/);
    // El manual existe y se sirve junto a la app
    const manual = await page.request.get('/docs/MANUAL.md');
    expect(manual.ok()).toBe(true);

    expect(errors, errors.join('\n')).toEqual([]);
});

test('categoría propia: borrar pide confirmación y respeta el "cancelar"', async ({ page }) => {
    await setupPassphrase(page);
    await page.locator('#btnManageCategories').click();
    const modal = page.locator('#categoriesModal');
    await expect(modal).toBeVisible();
    await modal.getByLabel('Nombre de la categoría').fill('Gimnasio');
    await page.locator('#btnAddCustomCat').click();
    const lista = page.locator('#customExpenseCats');
    await expect(lista).toContainText('Gimnasio');

    // Cancelar el diálogo: la categoría sigue estando
    let mensaje = '';
    page.once('dialog', async dialog => {
        mensaje = dialog.message();
        await dialog.dismiss();
    });
    await modal.getByLabel('Eliminar Gimnasio').click();
    await expect.poll(() => mensaje).toContain('Gimnasio');
    await expect(lista).toContainText('Gimnasio');

    // Aceptar el diálogo: se elimina
    page.once('dialog', dialog => dialog.accept());
    await modal.getByLabel('Eliminar Gimnasio').click();
    await expect(lista).not.toContainText('Gimnasio');
});
