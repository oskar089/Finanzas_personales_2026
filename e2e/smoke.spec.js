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
    await modal.getByLabel('Grupo', { exact: true }).selectOption('ahorro');
    await modal.getByLabel('Es un gasto anual (fondo de ahorro)').check();
    await modal.getByLabel('Monto anual').fill('1200');
    await modal.getByLabel('Mes de pago').selectOption({ label: 'Diciembre' });
    await expect(page.locator('#newCatCuota')).toHaveText('Cuota mensual sugerida: €100,00');
    await page.locator('#btnAddCustomCat').click();

    // La lista muestra emoji, nombre, grupo y el detalle del fondo; el formulario queda limpio
    const lista = page.locator('#customExpenseCats');
    await expect(lista).toContainText('🎂 Cumpleaños familia');
    await expect(lista).toContainText('Ahorro');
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
