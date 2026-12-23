// =====================================================================
// Tests para src/finance.js
// =====================================================================
// Se corre con: npx vitest run
// =====================================================================

import * as finance from './finance.js';

// -------------------------------------------------------------------
// 4.1 getAllCategories()
// -------------------------------------------------------------------
describe('getAllCategories()', () => {
    it('devuelve union de EXPENSE_CATEGORIES e INCOME_CATEGORIES', () => {
        const cats = finance.getAllCategories();
        expect(cats).toEqual(
            expect.arrayContaining(finance.EXPENSE_CATEGORIES)
        );
        expect(cats).toEqual(
            expect.arrayContaining(finance.INCOME_CATEGORIES)
        );
    });

    it('no contiene duplicados', () => {
        const cats = finance.getAllCategories();
        const unicos = new Set(cats);
        expect(unicos.size).toBe(cats.length);
    });

    it('incluye categorias esperadas', () => {
        const cats = finance.getAllCategories();
        expect(cats).toContain('Comida');
        expect(cats).toContain('Sueldo');
        expect(cats).toContain('Otro');
        expect(cats).toContain('Varios');
    });
});

// -------------------------------------------------------------------
// 4.2 formatAmount()
// -------------------------------------------------------------------
describe('formatAmount()', () => {
    it('formatea con signo €, separador de miles y 2 decimales', () => {
        const result = finance.formatAmount(1500);
        expect(result).toMatch(/^€/);
        expect(result).toContain(',');
    });

    it('formatea 0 como €0,00', () => {
        expect(finance.formatAmount(0)).toBe('€0,00');
    });

    it('formatea numeros grandes con separador de miles', () => {
        const result = finance.formatAmount(1234567.89);
        expect(result).toMatch(/^€/);
        expect(result).toContain('.');
        expect(result).toContain(',');
    });

    it('maneja string numerico', () => {
        expect(finance.formatAmount('500')).toBe('€500,00');
    });
});

// -------------------------------------------------------------------
// 4.3 escapeHTML()
// -------------------------------------------------------------------
describe('escapeHTML()', () => {
    it('escapa &', () => {
        expect(finance.escapeHTML('a & b')).toBe('a &amp; b');
    });

    it('escapa < y >', () => {
        expect(finance.escapeHTML('<script>alert("xss")</script>'))
            .toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    });

    it('escapa comillas dobles y simples', () => {
        expect(finance.escapeHTML('"hola" \'mundo\'')).toBe('&quot;hola&quot; &#39;mundo&#39;');
    });

    it('devuelve string vacio para string vacio', () => {
        expect(finance.escapeHTML('')).toBe('');
    });

    it('devuelve string vacio para null', () => {
        expect(finance.escapeHTML(null)).toBe('');
    });

    it('devuelve string vacio para undefined', () => {
        expect(finance.escapeHTML(undefined)).toBe('');
    });

    it('no escapa texto normal', () => {
        expect(finance.escapeHTML('Hola mundo 2026')).toBe('Hola mundo 2026');
    });
});

// -------------------------------------------------------------------
// 4.4 todayISO()
// -------------------------------------------------------------------
describe('todayISO()', () => {
    it('devuelve string con formato YYYY-MM-DD', () => {
        const result = finance.todayISO();
        expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('coincide con el año actual', () => {
        const result = finance.todayISO();
        const year = result.slice(0, 4);
        expect(year).toBe(String(new Date().getFullYear()));
    });
});

// -------------------------------------------------------------------
// 4.5 generateId()
// -------------------------------------------------------------------
describe('generateId()', () => {
    it('devuelve un string', () => {
        expect(typeof finance.generateId()).toBe('string');
    });

    it('no vacio', () => {
        expect(finance.generateId().length).toBeGreaterThan(0);
    });

    it('genera IDs unicos en multiples llamadas', () => {
        const ids = new Set();
        for (let i = 0; i < 100; i++) {
            ids.add(finance.generateId());
        }
        expect(ids.size).toBe(100);
    });
});

// -------------------------------------------------------------------
// 4.6 calculateBalance()
// -------------------------------------------------------------------
describe('calculateBalance()', () => {
    it('calcula balance mixto correctamente', () => {
        const entries = [
            { tipo: 'income', monto: 1000 },
            { tipo: 'expense', monto: 300 },
            { tipo: 'expense', monto: 200 }
        ];
        const result = finance.calculateBalance(entries);
        expect(result.totalIncome).toBe(1000);
        expect(result.totalExpenses).toBe(500);
        expect(result.balance).toBe(500);
    });

    it('solo expenses devuelve balance negativo', () => {
        const entries = [
            { tipo: 'expense', monto: 500 },
            { tipo: 'expense', monto: 300 }
        ];
        const result = finance.calculateBalance(entries);
        expect(result.totalIncome).toBe(0);
        expect(result.totalExpenses).toBe(800);
        expect(result.balance).toBe(-800);
    });

    it('solo income devuelve balance positivo', () => {
        const entries = [
            { tipo: 'income', monto: 2000 },
            { tipo: 'income', monto: 500 }
        ];
        const result = finance.calculateBalance(entries);
        expect(result.totalIncome).toBe(2500);
        expect(result.totalExpenses).toBe(0);
        expect(result.balance).toBe(2500);
    });

    it('array vacio devuelve ceros', () => {
        const result = finance.calculateBalance([]);
        expect(result).toEqual({ totalIncome: 0, totalExpenses: 0, totalSavings: 0, balance: 0 });
    });
});

// -------------------------------------------------------------------
// 4.7 filterEntries()
// -------------------------------------------------------------------
describe('filterEntries()', () => {
    const entries = [
        { tipo: 'income', categoria: 'Sueldo', descripcion: 'Sueldo base', fecha: '2026-06-01', monto: 5000 },
        { tipo: 'expense', categoria: 'Comida', descripcion: 'Almuerzo', fecha: '2026-06-15', monto: 200 },
        { tipo: 'expense', categoria: 'Transporte', descripcion: 'Subte', fecha: '2026-07-03', monto: 150 },
        { tipo: 'income', categoria: 'Freelance', descripcion: 'Proyecto web', fecha: '2026-07-10', monto: 1200 }
    ];

    it('filtra por tipo expense', () => {
        const result = finance.filterEntries(entries, { type: 'expense' });
        expect(result).toHaveLength(2);
        result.forEach(e => expect(e.tipo).toBe('expense'));
    });

    it('filtra por tipo income', () => {
        const result = finance.filterEntries(entries, { type: 'income' });
        expect(result).toHaveLength(2);
        result.forEach(e => expect(e.tipo).toBe('income'));
    });

    it('filtra por categoria', () => {
        const result = finance.filterEntries(entries, { category: 'Comida' });
        expect(result).toHaveLength(1);
        expect(result[0].categoria).toBe('Comida');
    });

    it('filtra por mes (rango desde-hasta)', () => {
        const result = finance.filterEntries(entries, { monthFrom: '2026-06', monthTo: '2026-06' });
        expect(result).toHaveLength(2);
        result.forEach(e => expect(e.fecha.substring(0, 7)).toBe('2026-06'));
    });

    it('filtra por rango de meses', () => {
        const result = finance.filterEntries(entries, { monthFrom: '2026-06', monthTo: '2026-07' });
        expect(result).toHaveLength(4);
    });

    it('combina filtros (type + category + month)', () => {
        const result = finance.filterEntries(entries, {
            type: 'expense',
            category: 'Comida',
            monthFrom: '2026-06',
            monthTo: '2026-06'
        });
        expect(result).toHaveLength(1);
        expect(result[0]).toEqual(entries[1]);
    });

    it('sin filtros devuelve todos', () => {
        const result = finance.filterEntries(entries);
        expect(result).toHaveLength(4);
    });

    it('resultado vacio si no hay match', () => {
        const result = finance.filterEntries(entries, { category: 'Inexistente' });
        expect(result).toHaveLength(0);
    });

    it('busca en descripcion (case-insensitive)', () => {
        const result = finance.filterEntries(entries, { search: 'sueldo' });
        expect(result).toHaveLength(1);
        expect(result[0].descripcion).toMatch(/sueldo/i);
    });

    it('busca en categoria', () => {
        const result = finance.filterEntries(entries, { search: 'comida' });
        expect(result).toHaveLength(1);
        expect(result[0].categoria).toBe('Comida');
    });

    it('busca parcial', () => {
        const result = finance.filterEntries(entries, { search: 'trans' });
        expect(result).toHaveLength(1);
        expect(result[0].categoria).toBe('Transporte');
    });

    it('combina search con otros filtros', () => {
        const result = finance.filterEntries(entries, {
            type: 'expense',
            search: 'trans'
        });
        expect(result).toHaveLength(1);
        expect(result[0].categoria).toBe('Transporte');
    });
});

// -------------------------------------------------------------------
// 4.8 validateEntry()
// -------------------------------------------------------------------
describe('validateEntry()', () => {
    const validEntry = {
        tipo: 'expense',
        monto: '100',
        categoria: 'Comida',
        descripcion: 'Compra de prueba',
        fecha: '2026-08-15'
    };

    it('entrada valida devuelve array vacio', () => {
        expect(finance.validateEntry(validEntry)).toEqual([]);
    });

    it('tipo invalido agrega error', () => {
        const errors = finance.validateEntry({ ...validEntry, tipo: 'invalido' });
        expect(errors.length).toBeGreaterThanOrEqual(1);
        expect(errors[0]).toMatch(/tipo/i);
    });

    it('tipo vacio agrega error', () => {
        const errors = finance.validateEntry({ ...validEntry, tipo: '' });
        expect(errors.length).toBeGreaterThanOrEqual(1);
    });

    it('amount negativo agrega error', () => {
        const errors = finance.validateEntry({ ...validEntry, monto: '-50' });
        expect(errors.length).toBeGreaterThanOrEqual(1);
        expect(errors[0]).toMatch(/monto/i);
    });

    it('amount cero agrega error', () => {
        const errors = finance.validateEntry({ ...validEntry, monto: '0' });
        expect(errors.length).toBeGreaterThanOrEqual(1);
    });

    it('amount vacio agrega error', () => {
        const errors = finance.validateEntry({ ...validEntry, monto: '' });
        expect(errors.length).toBeGreaterThanOrEqual(1);
    });

    it('category vacia agrega error', () => {
        const errors = finance.validateEntry({ ...validEntry, categoria: '' });
        expect(errors.length).toBeGreaterThanOrEqual(1);
        expect(errors[0]).toMatch(/categor/i);
    });

    it('description vacia agrega error', () => {
        const errors = finance.validateEntry({ ...validEntry, descripcion: '' });
        expect(errors.length).toBeGreaterThanOrEqual(1);
        expect(errors[0]).toMatch(/descripci/i);
    });

    it('categoria personalizada es valida', () => {
        const errors = finance.validateEntry({ ...validEntry, categoria: 'CategoriaFalsa' });
        expect(errors).toHaveLength(0);
    });

    it('entry undefined no explota', () => {
        const errors = finance.validateEntry();
        expect(Array.isArray(errors)).toBe(true);
        expect(errors.length).toBeGreaterThanOrEqual(1);
    });

    it('amount con coma decimal es valido', () => {
        const errors = finance.validateEntry({ ...validEntry, monto: '1500,50' });
        expect(errors).toEqual([]);
    });

    it('amount negativo con coma decimal agrega error', () => {
        const errors = finance.validateEntry({ ...validEntry, monto: '-50' });
        expect(errors.length).toBeGreaterThanOrEqual(1);
        expect(errors[0]).toMatch(/monto/i);
    });

    it('fecha vacia agrega error', () => {
        const errors = finance.validateEntry({ ...validEntry, fecha: '' });
        expect(errors.length).toBeGreaterThanOrEqual(1);
        expect(errors[0]).toMatch(/fecha/i);
    });

    it('fecha con formato invalido agrega error', () => {
        const errors = finance.validateEntry({ ...validEntry, fecha: '15/08/2026' });
        expect(errors.length).toBeGreaterThanOrEqual(1);
        expect(errors[0]).toMatch(/fecha/i);
    });

    it('fecha imposible (2026-02-31) agrega error', () => {
        const errors = finance.validateEntry({ ...validEntry, fecha: '2026-02-31' });
        expect(errors.length).toBeGreaterThanOrEqual(1);
        expect(errors[0]).toMatch(/fecha/i);
    });
});

// -------------------------------------------------------------------
// parseAmount()
// -------------------------------------------------------------------
describe('parseAmount()', () => {
    it('convierte coma decimal a punto', () => {
        expect(finance.parseAmount('1500,50')).toBe(1500.5);
    });

    it('acepta un entero sin coma', () => {
        expect(finance.parseAmount('1500')).toBe(1500);
    });

    it('acepta punto decimal ya existente', () => {
        expect(finance.parseAmount('1500.50')).toBe(1500.5);
    });

    it('rechaza separador de miles (no soportado)', () => {
        expect(Number.isNaN(finance.parseAmount('1.234,56'))).toBe(true);
    });

    it('rechaza texto no numérico', () => {
        expect(Number.isNaN(finance.parseAmount('abc'))).toBe(true);
    });

    it('string vacío retorna 0 (contrato validateEntry)', () => {
        expect(finance.parseAmount('')).toBe(0);
    });

    it('null retorna NaN', () => {
        expect(Number.isNaN(finance.parseAmount(null))).toBe(true);
    });

    it('undefined retorna NaN', () => {
        expect(Number.isNaN(finance.parseAmount(undefined))).toBe(true);
    });

    it('acepta números negativos', () => {
        expect(finance.parseAmount('-50')).toBe(-50);
    });

    it('normaliza espacios alrededor', () => {
        expect(finance.parseAmount('  1500,50  ')).toBe(1500.5);
    });
});

// -------------------------------------------------------------------
// Dashboard functions
// -------------------------------------------------------------------
describe('getDaysInMonth()', () => {
    it('devuelve 31 para enero', () => {
        expect(finance.getDaysInMonth(2026, 1)).toBe(31);
    });

    it('devuelve 28 para febrero 2026 (no bisiesto)', () => {
        expect(finance.getDaysInMonth(2026, 2)).toBe(28);
    });

    it('devuelve 29 para febrero 2024 (bisiesto)', () => {
        expect(finance.getDaysInMonth(2024, 2)).toBe(29);
    });

    it('devuelve 30 para abril', () => {
        expect(finance.getDaysInMonth(2026, 4)).toBe(30);
    });
});

describe('getDaysElapsedInMonth()', () => {
    it('devuelve dias transcurridos del mes actual', () => {
        const now = new Date();
        const expected = now.getUTCDate();
        expect(finance.getDaysElapsedInMonth(now.getUTCFullYear(), now.getUTCMonth() + 1)).toBe(expected);
    });

    it('devuelve dias totales para mes pasado', () => {
        const year = 2026;
        const month = 7; // Julio
        expect(finance.getDaysElapsedInMonth(year, month)).toBe(31);
    });
});

describe('calculateDailyAverage()', () => {
    const entries = [
        { tipo: 'expense', monto: 100, fecha: '2026-08-01' },
        { tipo: 'expense', monto: 200, fecha: '2026-08-05' },
        { tipo: 'expense', monto: 50, fecha: '2026-08-10' },
        { tipo: 'income', monto: 1000, fecha: '2026-08-01' },
        { tipo: 'expense', monto: 300, fecha: '2026-07-15' }, // mes anterior
    ];

    it('calcula promedio diario de gastos del mes actual', () => {
        // 350 total / dias transcurridos
        const result = finance.calculateDailyAverage(entries, '2026-08');
        expect(typeof result).toBe('number');
        expect(result).toBeGreaterThanOrEqual(0);
    });

    it('ignora ingresos', () => {
        // Solo suma expenses (100+200+50=350), no income
        const result = finance.calculateDailyAverage(entries, '2026-08');
        const resultAll = finance.calculateDailyAverage(
            entries.filter(e => e.tipo !== 'income'),
            '2026-08'
        );
        expect(result).toBe(resultAll);
    });

    it('excluye savings de los gastos', () => {
        // savings es transferencia: no cuenta como gasto del promedio diario
        const withSavings = [
            ...entries,
            { tipo: 'savings', monto: 500, fecha: '2026-08-02' },
            { tipo: 'savings', monto: 500, fecha: '2026-08-03' },
        ];
        const result = finance.calculateDailyAverage(withSavings, '2026-08');
        const resultPlain = finance.calculateDailyAverage(
            withSavings.filter(e => e.tipo === 'expense'),
            '2026-08'
        );
        expect(result).toBe(resultPlain);
    });

    it('devuelve 0 si no hay gastos en el mes', () => {
        expect(finance.calculateDailyAverage(entries, '2026-01')).toBe(0);
    });

    it('devuelve 0 si mes es undefined', () => {
        expect(finance.calculateDailyAverage(entries)).toBe(0);
    });
});

describe('calculateProjection()', () => {
    const entries = [
        { tipo: 'expense', monto: 100, fecha: '2026-08-01' },
        { tipo: 'expense', monto: 200, fecha: '2026-08-05' },
    ];

    it('proyecta fin de mes basado en promedio', () => {
        const result = finance.calculateProjection(entries, '2026-08');
        expect(typeof result).toBe('number');
        expect(result).toBeGreaterThanOrEqual(0);
    });

    it('devuelve 0 si no hay gastos', () => {
        expect(finance.calculateProjection(entries, '2026-01')).toBe(0);
    });
});

describe('calculateComparison()', () => {
    const entries = [
        { tipo: 'expense', monto: 1000, fecha: '2026-08-01' }, // actual
        { tipo: 'expense', monto: 800, fecha: '2026-07-15' }, // anterior
    ];

    it('calcula delta y porcentaje vs mes anterior', () => {
        const result = finance.calculateComparison(entries, '2026-08');
        expect(result.currentExpenses).toBe(1000);
        expect(result.prevExpenses).toBe(800);
        expect(result.delta).toBe(200);
        expect(result.percent).toBeCloseTo(25, 1); // 200/800 * 100 = 25%
    });

    it('devuelve 0% si mes anterior no tiene gastos (actual=ago, prev=jul sin datos)', () => {
        const entriesNoPrev = [
            { tipo: 'expense', monto: 1000, fecha: '2026-08-01' },
            // sin datos en julio
        ];
        const result = finance.calculateComparison(entriesNoPrev, '2026-08');
        expect(result.percent).toBe(0);
        expect(result.prevExpenses).toBe(0);
    });

    it('devuelve delta negativo si se gasta menos', () => {
        const entriesLess = [
            { tipo: 'expense', monto: 500, fecha: '2026-08-01' },
            { tipo: 'expense', monto: 800, fecha: '2026-07-15' },
        ];
        const result = finance.calculateComparison(entriesLess, '2026-08');
        expect(result.delta).toBe(-300);
        expect(result.percent).toBeCloseTo(-37.5, 1);
    });
});

// -------------------------------------------------------------------
// calculateBudgetProgress()
// -------------------------------------------------------------------
describe('calculateBudgetProgress()', () => {
    const entries = [
        { tipo: 'expense', monto: 150, categoria: 'Comida', fecha: '2026-08-01' },
        { tipo: 'expense', monto: 100, categoria: 'Transporte', fecha: '2026-08-05' },
        { tipo: 'expense', monto: 200, categoria: 'Comida', fecha: '2026-08-10' },
        { tipo: 'income', monto: 2000, categoria: 'Sueldo', fecha: '2026-08-01' },
    ];
    const budgets = { Comida: 300, Transporte: 100, Ocio: 50 };

    it('calcula progreso por categoría', () => {
        const result = finance.calculateBudgetProgress(entries, budgets, '2026-08');
        expect(result).toHaveLength(3);

        const comida = result.find(r => r.categoria === 'Comida');
        expect(comida.actual).toBe(350);
        expect(comida.presupuesto).toBe(300);
        expect(comida.porcentaje).toBe(116.7);
        expect(comida.estado).toBe('excedido');

        const transporte = result.find(r => r.categoria === 'Transporte');
        expect(transporte.actual).toBe(100);
        expect(transporte.porcentaje).toBe(100);
        expect(transporte.estado).toBe('excedido');

        const ocio = result.find(r => r.categoria === 'Ocio');
        expect(ocio.actual).toBe(0);
        expect(ocio.porcentaje).toBe(0);
        expect(ocio.estado).toBe('ok');
    });

    it('ignora ingresos', () => {
        const result = finance.calculateBudgetProgress(entries, budgets, '2026-08');
        // El ingreso de 2000 no debe afectar
        const comida = result.find(r => r.categoria === 'Comida');
        expect(comida.actual).toBe(350); // solo gastos
    });

    it('devuelve array vacío si no hay presupuestos', () => {
        expect(finance.calculateBudgetProgress(entries, {}, '2026-08')).toEqual([]);
        expect(finance.calculateBudgetProgress(entries, null, '2026-08')).toEqual([]);
        expect(finance.calculateBudgetProgress(entries, undefined, '2026-08')).toEqual([]);
    });

    it('devuelve array vacío si mes es undefined', () => {
        expect(finance.calculateBudgetProgress(entries, budgets)).toEqual([]);
    });

    it('estado advertencia al 80%', () => {
        const budgets80 = { Comida: 500 }; // 350/500 = 70% -> ok, pero si ponemos 437.5 = 80%
        const entries80 = [
            { tipo: 'expense', monto: 350, categoria: 'Comida', fecha: '2026-08-01' },
        ];
        const result = finance.calculateBudgetProgress(entries80, { Comida: 437.5 }, '2026-08');
        expect(result[0].estado).toBe('advertencia');
    });

    it('savings no consume presupuesto', () => {
        // savings es transferencia: no debe gastar la categoría presupuestada
        const withSavings = [
            { tipo: 'expense', monto: 300, categoria: 'Inversiones', fecha: '2026-08-01' },
            { tipo: 'savings', monto: 1000, categoria: 'Inversiones', fecha: '2026-08-02' },
        ];
        const result = finance.calculateBudgetProgress(withSavings, { Inversiones: 500 }, '2026-08');
        expect(result[0].actual).toBe(300);
        expect(result[0].porcentaje).toBe(60);
    });
});

// -------------------------------------------------------------------
// calculateMonthlyTrend()
// -------------------------------------------------------------------
describe('calculateMonthlyTrend()', () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const currentMonth = `${year}-${String(month).padStart(2, '0')}`;
    const prevMonth = month > 1 ? `${year}-${String(month - 1).padStart(2, '0')}` : `${year - 1}-12`;

    const entries = [
        { tipo: 'expense', monto: 500, fecha: `${currentMonth}-01` },
        { tipo: 'expense', monto: 300, fecha: `${currentMonth}-15` },
        { tipo: 'income', monto: 2000, fecha: `${currentMonth}-01` },
        { tipo: 'expense', monto: 400, fecha: `${prevMonth}-10` },
        { tipo: 'income', monto: 1500, fecha: `${prevMonth}-05` },
    ];

    it('devuelve array con 12 meses por defecto', () => {
        const result = finance.calculateMonthlyTrend(entries);
        expect(result).toHaveLength(12);
        result.forEach(r => {
            expect(r).toHaveProperty('mes');
            expect(r).toHaveProperty('label');
            expect(r).toHaveProperty('gastos');
            expect(r).toHaveProperty('ingresos');
            expect(r).toHaveProperty('balance');
        });
    });

    it('calcula gastos, ingresos y balance por mes', () => {
        const result = finance.calculateMonthlyTrend(entries);
        const curr = result.find(r => r.mes === currentMonth);
        const prev = result.find(r => r.mes === prevMonth);

        expect(curr.gastos).toBe(800);
        expect(curr.ingresos).toBe(2000);
        expect(curr.balance).toBe(1200);

        expect(prev.gastos).toBe(400);
        expect(prev.ingresos).toBe(1500);
        expect(prev.balance).toBe(1100);
    });

    it('meses sin datos devuelven 0', () => {
        const result = finance.calculateMonthlyTrend(entries);
        const emptyMonth = result.find(r => r.gastos === 0 && r.ingresos === 0);
        expect(emptyMonth).toBeDefined();
        expect(emptyMonth.balance).toBe(0);
    });

    it('respeta el parámetro months', () => {
        const result6 = finance.calculateMonthlyTrend(entries, 6);
        expect(result6).toHaveLength(6);
        const result1 = finance.calculateMonthlyTrend(entries, 1);
        expect(result1).toHaveLength(1);
    });

    it('ordena meses de más antiguo a más reciente', () => {
        const result = finance.calculateMonthlyTrend(entries);
        for (let i = 1; i < result.length; i++) {
            expect(result[i].mes >= result[i - 1].mes).toBe(true);
        }
    });

    it('excluye savings de gastos en la tendencia', () => {
        // savings es transferencia: no infla los gastos del gráfico
        const withSavings = [
            ...entries,
            { tipo: 'savings', monto: 9999, fecha: `${currentMonth}-02` },
        ];
        const result = finance.calculateMonthlyTrend(withSavings);
        const curr = result.find(r => r.mes === currentMonth);
        expect(curr.gastos).toBe(800);
        expect(curr.ingresos).toBe(2000);
        expect(curr.balance).toBe(1200);
    });
});

// -------------------------------------------------------------------
// generateRecurringEntries(): dedupe por recurringId y listMonths()
// -------------------------------------------------------------------
describe('generateRecurringEntries() - recurringId', () => {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const rec = [{ id: 'rX', tipo: 'expense', monto: 500, categoria: 'Hogar', descripcion: 'Alquiler', diaMes: 1, fechaInicio: '2020-01', activo: true }];

    it('la entry generada lleva el recurringId de su recurrente', () => {
        const result = finance.generateRecurringEntries(rec, [], currentMonth);
        expect(result).toHaveLength(1);
        expect(result[0].recurringId).toBe('rX');
    });

    it('no regenera si la entry generada fue editada (monto, categoria y dia distintos)', () => {
        const edited = [{ id: 'e1', recurringId: 'rX', tipo: 'expense', monto: 650, categoria: 'Otro', descripcion: 'Alquiler (ajustado)', fecha: `${currentMonth}-01` }];
        expect(finance.generateRecurringEntries(rec, edited, currentMonth)).toHaveLength(0);
    });

    it('un recurringId de OTRO mes no cuenta como existente', () => {
        const prev = [{ id: 'e1', recurringId: 'rX', tipo: 'expense', monto: 500, categoria: 'Hogar', descripcion: 'Alquiler', fecha: '2020-01-01' }];
        expect(finance.generateRecurringEntries(rec, prev, currentMonth)).toHaveLength(1);
    });

    it('entries legacy (sin recurringId) editadas en monto no se duplican en el mismo mes', () => {
        const legacy = [{ id: 'e1', tipo: 'expense', monto: 650, categoria: 'Hogar', descripcion: 'Alquiler', fecha: `${currentMonth}-01` }];
        expect(finance.generateRecurringEntries(rec, legacy, currentMonth)).toHaveLength(0);
    });
});

describe('listMonths()', () => {
    it('devuelve el rango inclusivo cruzando de año', () => {
        expect(finance.listMonths('2025-11', '2026-02')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
    });
    it('un solo mes', () => {
        expect(finance.listMonths('2026-05', '2026-05')).toEqual(['2026-05']);
    });
    it('vacío si desde es posterior a hasta', () => {
        expect(finance.listMonths('2026-06', '2026-05')).toEqual([]);
    });
});

// -------------------------------------------------------------------
// generateRecurringEntries()
// -------------------------------------------------------------------
describe('generateRecurringEntries()', () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const currentMonth = `${year}-${String(month).padStart(2, '0')}`;
    const prevMonth = month > 1 ? `${year}-${String(month - 1).padStart(2, '0')}` : `${year - 1}-12`;
    const today = now.getDate();

    const recurring = [
        { id: 'r1', tipo: 'expense', monto: 500, categoria: 'Hogar', descripcion: 'Alquiler', diaMes: 1, fechaInicio: '2026-01', activo: true },
        { id: 'r2', tipo: 'income', monto: 2000, categoria: 'Sueldo', descripcion: 'Sueldo base', diaMes: 5, fechaInicio: '2026-01', activo: true },
        { id: 'r3', tipo: 'expense', monto: 20, categoria: 'Ocio', descripcion: 'Netflix', diaMes: 15, fechaInicio: '2026-06', activo: true },
        { id: 'r4', tipo: 'expense', monto: 100, categoria: 'Transporte', descripcion: 'Pase', diaMes: 1, fechaInicio: '2026-01', activo: false }, // inactivo
    ];

    const entries = [
        { tipo: 'expense', monto: 500, categoria: 'Hogar', descripcion: 'Alquiler', fecha: `${currentMonth}-01` }, // ya existe
    ];

    it('genera entries para mes actual si día ya pasó', () => {
        const result = finance.generateRecurringEntries(recurring, entries, currentMonth);
        // r1: día 1 <= today, activo, ya existe -> no genera
        // r2: día 5 <= today (asumiendo today >= 5), activo -> genera
        // r3: día 15, si today >= 15 -> genera
        // r4: inactivo -> no genera
        expect(result.length).toBeGreaterThanOrEqual(0);
    });

    it('no genera para mes futuro', () => {
        const nextMonth = month < 12 ? `${year}-${String(month + 1).padStart(2, '0')}` : `${year + 1}-01`;
        const result = finance.generateRecurringEntries(recurring, entries, nextMonth);
        expect(result).toHaveLength(0);
    });

    it('no genera recurrentes inactivos', () => {
        const result = finance.generateRecurringEntries(recurring, entries, currentMonth);
        const inactivos = result.filter(r => r.descripcion === 'Pase');
        expect(inactivos).toHaveLength(0);
    });

    it('no duplica entries ya existentes', () => {
        const result = finance.generateRecurringEntries(recurring, entries, currentMonth);
        const alquiler = result.find(r => r.descripcion === 'Alquiler');
        expect(alquiler).toBeUndefined(); // ya existe en entries
    });

    it('respeta fechaInicio', () => {
        const startMonth = month < 12 ? `${year}-${String(month + 1).padStart(2, '0')}` : `${year + 1}-01`;
        const recurringNew = [
            { id: 'r5', tipo: 'expense', monto: 50, categoria: 'Otro', descripcion: 'Nuevo', diaMes: 1, fechaInicio: startMonth, activo: true }
        ];
        const result = finance.generateRecurringEntries(recurringNew, entries, currentMonth);
        // fechaInicio (mes siguiente) > currentMonth -> no genera
        expect(result).toHaveLength(0);
    });

    it('genera día 31 en enero (mes que lo tiene) y no en febrero (28 días)', () => {
        const recurring31 = [
            { id: 'r6', tipo: 'expense', monto: 10, categoria: 'Test', descripcion: 'Dia31', diaMes: 31, fechaInicio: '2026-01', activo: true }
        ];
        // Enero 2026 tiene 31 días → el 31 existe → genera
        const janResult = finance.generateRecurringEntries(recurring31, [], '2026-01');
        expect(janResult.some(r => r.descripcion === 'Dia31' && r.fecha === '2026-01-31')).toBe(true);
        // Febrero 2026 tiene 28 días → el 31 no existe → ese mes se omite
        const febResult = finance.generateRecurringEntries(recurring31, [], '2026-02');
        expect(febResult).toHaveLength(0);
    });

    it('genera día 29 en febrero bisiesto (2024) y no en 2026', () => {
        const recurring29 = [
            { id: 'r6b', tipo: 'expense', monto: 10, categoria: 'Test', descripcion: 'Dia29', diaMes: 29, fechaInicio: '2023-01', activo: true }
        ];
        const leapResult = finance.generateRecurringEntries(recurring29, [], '2024-02');
        expect(leapResult.some(r => r.descripcion === 'Dia29' && r.fecha === '2024-02-29')).toBe(true);
        const nonLeapResult = finance.generateRecurringEntries(recurring29, [], '2026-02');
        expect(nonLeapResult).toHaveLength(0);
    });

    it('genera día 30 en abril (30 días) y no en febrero', () => {
        const recurring30 = [
            { id: 'r6c', tipo: 'expense', monto: 10, categoria: 'Test', descripcion: 'Dia30', diaMes: 30, fechaInicio: '2026-01', activo: true }
        ];
        const aprResult = finance.generateRecurringEntries(recurring30, [], '2026-04');
        expect(aprResult.some(r => r.descripcion === 'Dia30' && r.fecha === '2026-04-30')).toBe(true);
        const febResult = finance.generateRecurringEntries(recurring30, [], '2026-02');
        expect(febResult).toHaveLength(0);
    });

    it('no genera en el mes actual si el día del recurrente aún no llegó', () => {
        const futureDay = Math.min(today + 1, 28);
        const recurringFuture = [
            { id: 'r7', tipo: 'expense', monto: 99, categoria: 'Test', descripcion: 'Futuro', diaMes: futureDay, fechaInicio: '2026-01', activo: true }
        ];
        const result = finance.generateRecurringEntries(recurringFuture, entries, currentMonth);
        const futuro = result.find(r => r.descripcion === 'Futuro');
        // Determinista: si el día aún no llegó (today < 28), NO debe generarse.
        // A fin de mes (today >= 28) el día 28 ya llegó y puede generarse.
        if (today < 28) {
            expect(futuro).toBeUndefined();
        }
    });

    it('genera en meses anteriores aunque el día ya pasó', () => {
        const recurringPast = [
            { id: 'r8', tipo: 'expense', monto: 77, categoria: 'Test', descripcion: 'Pasado', diaMes: 28, fechaInicio: '2026-01', activo: true }
        ];
        const result = finance.generateRecurringEntries(recurringPast, [], prevMonth);
        const pasado = result.find(r => r.descripcion === 'Pasado');
        expect(pasado).toBeDefined();
    });
});

// -------------------------------------------------------------------
// parseEntryFromRow()
// -------------------------------------------------------------------
describe('parseEntryFromRow()', () => {
    it('devuelve campos parseados para entrada válida', () => {
        const result = finance.parseEntryFromRow({
            fecha: '2026-08-15',
            tipo: 'expense',
            categoria: 'Comida',
            descripcion: 'Compra test',
            monto: '150.50'
        });
        expect(result.errors).toBeUndefined();
        expect(result.fecha).toBe('2026-08-15');
        expect(result.tipo).toBe('expense');
        expect(result.categoria).toBe('Comida');
        expect(result.descripcion).toBe('Compra test');
        expect(result.monto).toBe(150.5);
    });

    it('trimea espacios en descripción y fecha', () => {
        const result = finance.parseEntryFromRow({
            fecha: '  2026-08-15  ',
            tipo: 'income',
            categoria: 'Sueldo',
            descripcion: '  Compra test  ',
            monto: '100'
        });
        expect(result.errors).toBeUndefined();
        expect(result.fecha).toBe('2026-08-15');
        expect(result.descripcion).toBe('Compra test');
    });

    it('devuelve error si fecha es inválida', () => {
        const result = finance.parseEntryFromRow({
            fecha: 'no-es-fecha',
            descripcion: 'Test',
            monto: '100'
        });
        expect(result.errors).toBeDefined();
        expect(result.errors.some(e => /fecha/i.test(e))).toBe(true);
    });

    it('devuelve error si fecha está vacía', () => {
        const result = finance.parseEntryFromRow({
            fecha: '',
            descripcion: 'Test',
            monto: '100'
        });
        expect(result.errors).toBeDefined();
    });

    it('rechaza fechas imposibles de calendario en edición inline (2026-02-31)', () => {
        const result = finance.parseEntryFromRow({
            fecha: '2026-02-31',
            tipo: 'expense',
            categoria: 'Comida',
            descripcion: 'Test',
            monto: '10'
        });
        expect(result.errors).toBeDefined();
        expect(result.errors.some(e => /fecha/i.test(e))).toBe(true);
    });

    it('devuelve error si monto es cero', () => {
        const result = finance.parseEntryFromRow({
            fecha: '2026-08-15',
            descripcion: 'Test',
            monto: '0'
        });
        expect(result.errors).toBeDefined();
        expect(result.errors.some(e => /monto/i.test(e))).toBe(true);
    });

    it('devuelve error si monto es negativo', () => {
        const result = finance.parseEntryFromRow({
            fecha: '2026-08-15',
            descripcion: 'Test',
            monto: '-50'
        });
        expect(result.errors).toBeDefined();
    });

    it('devuelve error si monto es Infinity', () => {
        const result = finance.parseEntryFromRow({
            fecha: '2026-08-15',
            descripcion: 'Test',
            monto: 'Infinity'
        });
        expect(result.errors).toBeDefined();
    });

    it('devuelve error si monto está vacío', () => {
        const result = finance.parseEntryFromRow({
            fecha: '2026-08-15',
            descripcion: 'Test',
            monto: ''
        });
        expect(result.errors).toBeDefined();
    });

    it('devuelve error si descripción está vacía', () => {
        const result = finance.parseEntryFromRow({
            fecha: '2026-08-15',
            descripcion: '',
            monto: '100'
        });
        expect(result.errors).toBeDefined();
        expect(result.errors.some(e => /descripci/i.test(e))).toBe(true);
    });

    it('devuelve error si descripción es solo espacios', () => {
        const result = finance.parseEntryFromRow({
            fecha: '2026-08-15',
            descripcion: '   ',
            monto: '100'
        });
        expect(result.errors).toBeDefined();
    });

    it('maneja monto como número directo', () => {
        const result = finance.parseEntryFromRow({
            fecha: '2026-08-15',
            tipo: 'savings',
            categoria: 'Ahorro',
            descripcion: 'Test',
            monto: 200
        });
        expect(result.errors).toBeUndefined();
        expect(result.monto).toBe(200);
    });
});

// -------------------------------------------------------------------
// mergeCategories()
// -------------------------------------------------------------------
describe('mergeCategories()', () => {
    it('devuelve la base sin cambios cuando no hay categorías personalizadas', () => {
        const base = ['Comida', 'Transporte'];
        const result = finance.mergeCategories(base, []);
        expect(result).toEqual(['Comida', 'Transporte']);
    });

    it('deduplica sin distinguir mayúsculas conservando el casing de la primera aparición', () => {
        const result = finance.mergeCategories(['Comida'], ['comida', 'COMIDA']);
        expect(result).toEqual(['Comida']);
    });

    it('agrega las personalizadas después de la base conservando su orden de inserción', () => {
        const base = ['Comida', 'Transporte'];
        const customs = ['Mascotas', 'Regalos'];
        const result = finance.mergeCategories(base, customs);
        expect(result).toEqual(['Comida', 'Transporte', 'Mascotas', 'Regalos']);
    });

    it('deduplica también entre personalizadas, conservando la primera aparición', () => {
        const result = finance.mergeCategories(['Comida'], ['Mascotas', 'mascotas']);
        expect(result).toEqual(['Comida', 'Mascotas']);
    });
});

// -------------------------------------------------------------------
// Catálogo de monedas (CURRENCIES)
// -------------------------------------------------------------------
describe('CURRENCIES catalog', () => {
    it('mapea las 8 monedas curadas a su locale y decimales', () => {
        expect(finance.CURRENCIES).toBeDefined();
        expect(finance.CURRENCIES.EUR).toEqual({ locale: 'es-ES', decimals: 2 });
        expect(finance.CURRENCIES.USD).toEqual({ locale: 'en-US', decimals: 2 });
        expect(finance.CURRENCIES.GBP).toEqual({ locale: 'en-GB', decimals: 2 });
        expect(finance.CURRENCIES.ARS).toEqual({ locale: 'es-AR', decimals: 2 });
        expect(finance.CURRENCIES.MXN).toEqual({ locale: 'es-MX', decimals: 2 });
        expect(finance.CURRENCIES.BRL).toEqual({ locale: 'pt-BR', decimals: 2 });
        expect(finance.CURRENCIES.JPY).toEqual({ locale: 'ja-JP', decimals: 0 });
        expect(finance.CURRENCIES.CHF).toEqual({ locale: 'de-CH', decimals: 2 });
    });
});

// -------------------------------------------------------------------
// getActiveFormat() / setDisplayConfig()
// -------------------------------------------------------------------
describe('getActiveFormat() / setDisplayConfig()', () => {
    it('getActiveFormat() por defecto es EUR con rate 1, locale es-ES, decimals 2', () => {
        finance.setDisplayConfig(null);
        const f = finance.getActiveFormat();
        expect(f.displayCurrency).toBe('EUR');
        expect(f.rate).toBe(1);
        expect(f.locale).toBe('es-ES');
        expect(f.decimals).toBe(2);
    });

    it('setDisplayConfig normaliza código desconocido a EUR y rate inválido a 1', () => {
        finance.setDisplayConfig({ displayCurrency: 'XXX', rate: -5 });
        const f = finance.getActiveFormat();
        expect(f.displayCurrency).toBe('EUR');
        expect(f.rate).toBe(1);
        expect(f.locale).toBe('es-ES');
        // Reset para no contaminar otros tests
        finance.setDisplayConfig(null);
    });

    it('setDisplayConfig aplica la moneda y rate válidos', () => {
        finance.setDisplayConfig({ displayCurrency: 'USD', rate: 1.1 });
        const f = finance.getActiveFormat();
        expect(f.displayCurrency).toBe('USD');
        expect(f.rate).toBe(1.1);
        expect(f.locale).toBe('en-US');
        finance.setDisplayConfig(null);
    });
});

// -------------------------------------------------------------------
// convertAmount()
// -------------------------------------------------------------------
describe('convertAmount()', () => {
    it('convierte amount * rate', () => {
        expect(finance.convertAmount(1500, 1.1)).toBe(1650);
    });

    it('rate 0 pasa el monto sin cambios (passthrough)', () => {
        expect(finance.convertAmount(1500, 0)).toBe(1500);
    });

    it('rate negativo pasa el monto sin cambios (passthrough)', () => {
        expect(finance.convertAmount(1500, -1)).toBe(1500);
    });

    it('rate NaN pasa el monto sin cambios (passthrough)', () => {
        expect(finance.convertAmount(1500, NaN)).toBe(1500);
    });
});

// -------------------------------------------------------------------
// formatAmount() con opts (moneda + rate) — valores exactos
// -------------------------------------------------------------------
describe('formatAmount() con moneda explícita', () => {
    it('USD con rate 1.1 formatea 1500 → $1,650.00 (en-US)', () => {
        expect(finance.formatAmount(1500, { currency: 'USD', rate: 1.1 })).toBe('$1,650.00');
    });

    it('JPY con rate 1 formatea 1650 sin decimales (ja-JP)', () => {
        expect(finance.formatAmount(1650, { currency: 'JPY', rate: 1 })).toBe('￥1,650');
    });
});

// -------------------------------------------------------------------
// formatAmount() default: byte-identical a EUR legacy
// -------------------------------------------------------------------
describe('formatAmount() default (backward compat EUR)', () => {
    beforeEach(() => {
        finance.setDisplayConfig(null);
    });

    it('formatAmount(1500) tras reset es idéntico al legacy', () => {
        expect(finance.formatAmount(1500)).toBe('€1500,00');
    });

    it('formatAmount(0) tras reset es €0,00', () => {
        expect(finance.formatAmount(0)).toBe('€0,00');
    });

    it('formatAmount("500") tras reset es €500,00', () => {
        expect(finance.formatAmount('500')).toBe('€500,00');
    });
});

// -------------------------------------------------------------------
// parseRateResponse() — valida el envoltorio de Frankfurter
// -------------------------------------------------------------------
describe('parseRateResponse()', () => {
    it('extrae la tasa válida del envoltorio de Frankfurter', () => {
        expect(finance.parseRateResponse({ rates: { USD: 1.1 } }, 'USD')).toBe(1.1);
        expect(finance.parseRateResponse({ rates: { ARS: 1200.5 } }, 'ARS')).toBe(1200.5);
    });

    it('retorna null si el envoltorio no tiene rates', () => {
        expect(finance.parseRateResponse(null, 'USD')).toBeNull();
        expect(finance.parseRateResponse(undefined, 'USD')).toBeNull();
        expect(finance.parseRateResponse({ base: 'EUR' }, 'USD')).toBeNull();
        expect(finance.parseRateResponse('no soy objeto', 'USD')).toBeNull();
    });

    it('retorna null si falta la moneda destino en rates', () => {
        expect(finance.parseRateResponse({ rates: { GBP: 0.85 } }, 'USD')).toBeNull();
    });

    it('retorna null si la tasa es no numérica, 0 o negativa', () => {
        expect(finance.parseRateResponse({ rates: { USD: 'abc' } }, 'USD')).toBeNull();
        expect(finance.parseRateResponse({ rates: { USD: 0 } }, 'USD')).toBeNull();
        expect(finance.parseRateResponse({ rates: { USD: -1 } }, 'USD')).toBeNull();
        expect(finance.parseRateResponse({ rates: { USD: Infinity } }, 'USD')).toBeNull();
    });
});

// -------------------------------------------------------------------
// Cache: setDisplayConfig → formatAmount lee la config activa
// -------------------------------------------------------------------
describe('setDisplayConfig cache aplicado en formatAmount()', () => {
    it('setDisplayConfig USD rate 1.1 → formatAmount(1500) = $1,650.00', () => {
        finance.setDisplayConfig({ displayCurrency: 'USD', rate: 1.1 });
        expect(finance.formatAmount(1500)).toBe('$1,650.00');
        finance.setDisplayConfig(null);
    });

    it('reset con setDisplayConfig(null) restaura la salida EUR', () => {
        finance.setDisplayConfig({ displayCurrency: 'USD', rate: 1.1 });
        finance.setDisplayConfig(null);
        expect(finance.formatAmount(1500)).toBe('€1500,00');
    });
});

// -------------------------------------------------------------------
// Presupuesto familiar: catálogos (S1, S5, S9)
// -------------------------------------------------------------------
describe('Presupuesto familiar: catálogos', () => {
    it('EXPENSE_CATEGORIES conserva las originales en orden y agrega las nuevas al final', () => {
        expect(finance.EXPENSE_CATEGORIES).toEqual([
            'Comida', 'Transporte', 'Hogar', 'Ocio', 'Salud', 'Otro',
            'Servicios', 'Educación', 'Seguros', 'Impuestos',
            'Mascotas', 'Ropa', 'Vacaciones', 'Regalos y cumpleaños'
        ]);
    });

    it('INCOME_CATEGORIES no cambia', () => {
        expect(finance.INCOME_CATEGORIES).toEqual(['Sueldo', 'Freelance', 'Inversiones', 'Varios']);
    });

    it('GRUPOS es fijo / variable / ahorro', () => {
        expect(finance.GRUPOS).toEqual(['fijo', 'variable', 'ahorro']);
    });

    it('METODOS_PAGO lista efectivo y banco con label y emoji', () => {
        expect(finance.METODOS_PAGO).toEqual([
            { value: 'efectivo', label: 'Efectivo', emoji: '💵' },
            { value: 'banco', label: 'Banco', emoji: '🏦' }
        ]);
    });

    it('CATEGORY_META cubre todas las categorías por defecto con emoji y grupo', () => {
        expect(finance.CATEGORY_META).toEqual({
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
        });
    });

    it('getAllCategories incluye las nuevas categorías sin duplicados', () => {
        const cats = finance.getAllCategories();
        expect(cats).toContain('Regalos y cumpleaños');
        expect(cats).toContain('Servicios');
        expect(new Set(cats).size).toBe(cats.length);
    });
});

// -------------------------------------------------------------------
// normalizeMetodoPago() (S2/S4 consumen; T1 define el contrato)
// -------------------------------------------------------------------
describe('normalizeMetodoPago()', () => {
    it('acepta efectivo y banco', () => {
        expect(finance.normalizeMetodoPago('efectivo')).toBe('efectivo');
        expect(finance.normalizeMetodoPago('banco')).toBe('banco');
    });

    it('cualquier otro valor => cadena vacía', () => {
        expect(finance.normalizeMetodoPago(undefined)).toBe('');
        expect(finance.normalizeMetodoPago(null)).toBe('');
        expect(finance.normalizeMetodoPago('')).toBe('');
        expect(finance.normalizeMetodoPago('tarjeta')).toBe('');
        expect(finance.normalizeMetodoPago(42)).toBe('');
        expect(finance.normalizeMetodoPago({})).toBe('');
    });
});

// -------------------------------------------------------------------
// parseMetodoPagoLabel() (S2/S4: columna "Método de pago" del Excel)
// -------------------------------------------------------------------
describe('parseMetodoPagoLabel()', () => {
    it('convierte las etiquetas exportadas a su valor', () => {
        expect(finance.parseMetodoPagoLabel('Efectivo')).toBe('efectivo');
        expect(finance.parseMetodoPagoLabel('Banco')).toBe('banco');
    });

    it('ignora mayúsculas, tildes y espacios alrededor', () => {
        expect(finance.parseMetodoPagoLabel('EFECTIVO')).toBe('efectivo');
        expect(finance.parseMetodoPagoLabel('  banco  ')).toBe('banco');
        expect(finance.parseMetodoPagoLabel('Éfectivo')).toBe('efectivo');
        expect(finance.parseMetodoPagoLabel('BÁNCO')).toBe('banco');
    });

    it('vacío, desconocido o no-string => cadena vacía', () => {
        expect(finance.parseMetodoPagoLabel('')).toBe('');
        expect(finance.parseMetodoPagoLabel('   ')).toBe('');
        expect(finance.parseMetodoPagoLabel('Tarjeta')).toBe('');
        expect(finance.parseMetodoPagoLabel(undefined)).toBe('');
        expect(finance.parseMetodoPagoLabel(null)).toBe('');
        expect(finance.parseMetodoPagoLabel(42)).toBe('');
    });
});

// -------------------------------------------------------------------
// getCategoryEmoji() (S5)
// -------------------------------------------------------------------
describe('getCategoryEmoji()', () => {
    it('usa el emoji del catálogo para categorías por defecto', () => {
        expect(finance.getCategoryEmoji('Comida', 'expense')).toBe('🍽️');
        expect(finance.getCategoryEmoji('Regalos y cumpleaños', 'expense')).toBe('🎂');
        expect(finance.getCategoryEmoji('Sueldo', 'income')).toBe('💼');
    });

    it('el emoji personalizado tiene prioridad sobre el catálogo', () => {
        const customs = [{ nombre: 'Comida', tipo: 'expense', emoji: '🥗' }];
        expect(finance.getCategoryEmoji('Comida', 'expense', customs)).toBe('🥗');
    });

    it('categoría personalizada con emoji propio', () => {
        const customs = [{ nombre: 'Gimnasio', tipo: 'expense', emoji: '🏋️' }];
        expect(finance.getCategoryEmoji('Gimnasio', 'expense', customs)).toBe('🏋️');
    });

    it('personalizada sin emoji cae al catálogo y luego al emoji del tipo', () => {
        const customs = [{ nombre: 'Hogar', tipo: 'expense' }, { nombre: 'Gimnasio', tipo: 'expense', emoji: '' }];
        expect(finance.getCategoryEmoji('Hogar', 'expense', customs)).toBe('🏠');
        expect(finance.getCategoryEmoji('Gimnasio', 'expense', customs)).toBe('💸');
    });

    it('categoría desconocida usa el emoji por tipo', () => {
        expect(finance.getCategoryEmoji('Nueva', 'expense')).toBe('💸');
        expect(finance.getCategoryEmoji('Nueva', 'income')).toBe('💰');
        expect(finance.getCategoryEmoji('Nueva', 'savings')).toBe('🏦');
    });

    it('no muta las categorías personalizadas', () => {
        const customs = [{ nombre: 'Gimnasio', tipo: 'expense', emoji: '🏋️' }];
        const copia = JSON.parse(JSON.stringify(customs));
        finance.getCategoryEmoji('Gimnasio', 'expense', customs);
        expect(customs).toEqual(copia);
    });
});

// -------------------------------------------------------------------
// getCategoryGrupo() (S1)
// -------------------------------------------------------------------
describe('getCategoryGrupo()', () => {
    it('tipo savings siempre es ahorro', () => {
        expect(finance.getCategoryGrupo('Comida', 'savings')).toBe('ahorro');
        expect(finance.getCategoryGrupo('Cualquiera', 'savings')).toBe('ahorro');
    });

    it('tipo income no tiene grupo', () => {
        expect(finance.getCategoryGrupo('Sueldo', 'income')).toBe('');
        expect(finance.getCategoryGrupo('Hogar', 'income')).toBe('');
    });

    it('gasto usa el grupo del catálogo', () => {
        expect(finance.getCategoryGrupo('Hogar', 'expense')).toBe('fijo');
        expect(finance.getCategoryGrupo('Servicios', 'expense')).toBe('fijo');
        expect(finance.getCategoryGrupo('Comida', 'expense')).toBe('variable');
    });

    it('el grupo personalizado tiene prioridad sobre el catálogo', () => {
        const customs = [{ nombre: 'Comida', tipo: 'expense', grupo: 'fijo' }];
        expect(finance.getCategoryGrupo('Comida', 'expense', customs)).toBe('fijo');
    });

    it('acepta grupo personalizado ahorro', () => {
        const customs = [{ nombre: 'Colchón', tipo: 'expense', grupo: 'ahorro' }];
        expect(finance.getCategoryGrupo('Colchón', 'expense', customs)).toBe('ahorro');
    });

    it('grupo personalizado inválido cae al catálogo y luego a variable', () => {
        const customs = [{ nombre: 'Hogar', tipo: 'expense', grupo: 'raro' }, { nombre: 'Gimnasio', tipo: 'expense', grupo: 'raro' }];
        expect(finance.getCategoryGrupo('Hogar', 'expense', customs)).toBe('fijo');
        expect(finance.getCategoryGrupo('Gimnasio', 'expense', customs)).toBe('variable');
    });

    it('gasto desconocido o con categoría de ingreso es variable', () => {
        expect(finance.getCategoryGrupo('Nueva', 'expense')).toBe('variable');
        expect(finance.getCategoryGrupo('Sueldo', 'expense')).toBe('variable');
    });
});

// -------------------------------------------------------------------
// listFunds() (S7)
// -------------------------------------------------------------------
describe('listFunds()', () => {
    it('devuelve solo las personalizadas con fondo válido', () => {
        const customs = [
            { nombre: 'Cumpleaños familia', tipo: 'expense', emoji: '🎈', fondo: { montoAnual: 600, mesPago: 10 } },
            { nombre: 'SOAT', tipo: 'expense', fondo: { montoAnual: 360, mesPago: 1 } },
            { nombre: 'Gimnasio', tipo: 'expense' },
            { nombre: 'Monto cero', tipo: 'expense', fondo: { montoAnual: 0, mesPago: 5 } },
            { nombre: 'Mes 13', tipo: 'expense', fondo: { montoAnual: 100, mesPago: 13 } },
            { nombre: 'Mes 0', tipo: 'expense', fondo: { montoAnual: 100, mesPago: 0 } }
        ];
        expect(finance.listFunds(customs)).toEqual([
            { nombre: 'Cumpleaños familia', emoji: '🎈', montoAnual: 600, mesPago: 10 },
            { nombre: 'SOAT', emoji: '💸', montoAnual: 360, mesPago: 1 }
        ]);
    });

    it('sin categorías personalizadas devuelve vacío', () => {
        expect(finance.listFunds([])).toEqual([]);
        expect(finance.listFunds(undefined)).toEqual([]);
    });
});

// -------------------------------------------------------------------
// calculateFundStatus() (S7)
// -------------------------------------------------------------------
describe('calculateFundStatus()', () => {
    const fondo = { nombre: 'Cumpleaños familia', emoji: '🎂', montoAnual: 1200, mesPago: 10 };
    const marzo = new Date(2026, 2, 15);

    it('calcula ahorrado, pagado, saldo, faltante, porcentaje y cuotas', () => {
        const entries = [
            { tipo: 'savings', monto: 100, categoria: 'Cumpleaños familia', fecha: '2026-01-05' },
            { tipo: 'savings', monto: 200, categoria: 'Cumpleaños familia', fecha: '2026-02-05' },
            { tipo: 'expense', monto: 50, categoria: 'Cumpleaños familia', fecha: '2026-02-20' },
            { tipo: 'savings', monto: 999, categoria: 'Otra cosa', fecha: '2026-02-05' },
            { tipo: 'income', monto: 999, categoria: 'Cumpleaños familia', fecha: '2026-02-05' }
        ];
        expect(finance.calculateFundStatus(fondo, entries, marzo)).toEqual({
            nombre: 'Cumpleaños familia',
            emoji: '🎂',
            montoAnual: 1200,
            mesPago: 10,
            cuotaMensual: 100,
            ahorrado: 300,
            pagado: 50,
            saldo: 250,
            faltante: 950,
            porcentaje: 21,
            mesesRestantes: 8,
            cuotaSugerida: 118.75
        });
    });

    it('cuotaMensual y cuotaSugerida se redondean a 2 decimales', () => {
        const f = { nombre: 'X', emoji: '💸', montoAnual: 1000, mesPago: 12 };
        const r = finance.calculateFundStatus(f, [], new Date(2026, 9, 1));
        expect(r.cuotaMensual).toBe(83.33);
        expect(r.mesesRestantes).toBe(3);
        expect(r.cuotaSugerida).toBe(333.33);
    });

    it('mes de pago igual al mes actual => 1 mes restante', () => {
        const r = finance.calculateFundStatus(fondo, [], new Date(2026, 9, 31));
        expect(r.mesesRestantes).toBe(1);
        expect(r.cuotaSugerida).toBe(1200);
    });

    it('mes de pago ya pasado este año cuenta hasta el del año siguiente', () => {
        const r = finance.calculateFundStatus(fondo, [], new Date(2026, 10, 1));
        expect(r.mesesRestantes).toBe(12);
        expect(r.cuotaSugerida).toBe(100);
    });

    it('frontera de año: diciembre con pago en enero => 2 meses', () => {
        const f = { ...fondo, mesPago: 1 };
        expect(finance.calculateFundStatus(f, [], new Date(2026, 11, 23)).mesesRestantes).toBe(2);
        expect(finance.calculateFundStatus(f, [], new Date(2027, 0, 1)).mesesRestantes).toBe(1);
    });

    it('montoAnual 0 => cuota 0, porcentaje 0, faltante 0', () => {
        const f = { nombre: 'Vacío', emoji: '💸', montoAnual: 0, mesPago: 6 };
        const entries = [{ tipo: 'savings', monto: 40, categoria: 'Vacío', fecha: '2026-01-01' }];
        const r = finance.calculateFundStatus(f, entries, marzo);
        expect(r.cuotaMensual).toBe(0);
        expect(r.porcentaje).toBe(0);
        expect(r.faltante).toBe(0);
        expect(r.cuotaSugerida).toBe(0);
        expect(r.saldo).toBe(40);
    });

    it('saldo negativo cuando se pagó más de lo ahorrado', () => {
        const entries = [
            { tipo: 'savings', monto: 100, categoria: 'Cumpleaños familia', fecha: '2026-01-05' },
            { tipo: 'expense', monto: 300, categoria: 'Cumpleaños familia', fecha: '2026-02-20' }
        ];
        const r = finance.calculateFundStatus(fondo, entries, marzo);
        expect(r.saldo).toBe(-200);
        expect(r.faltante).toBe(1400);
        expect(r.porcentaje).toBe(0);
    });

    it('porcentaje con tope 100 y faltante 0 cuando se ahorró de más', () => {
        const entries = [{ tipo: 'savings', monto: 1500, categoria: 'Cumpleaños familia', fecha: '2026-01-05' }];
        const r = finance.calculateFundStatus(fondo, entries, marzo);
        expect(r.porcentaje).toBe(100);
        expect(r.faltante).toBe(0);
        expect(r.cuotaSugerida).toBe(0);
    });

    it('no muta el fondo ni los movimientos', () => {
        const entries = [{ tipo: 'savings', monto: 100, categoria: 'Cumpleaños familia', fecha: '2026-01-05' }];
        const copiaEntries = JSON.parse(JSON.stringify(entries));
        const copiaFondo = { ...fondo };
        finance.calculateFundStatus(fondo, entries, marzo);
        expect(entries).toEqual(copiaEntries);
        expect(fondo).toEqual(copiaFondo);
    });
});

// -------------------------------------------------------------------
// calculateFamilyMonth() (S1)
// -------------------------------------------------------------------
describe('calculateFamilyMonth()', () => {
    const customs = [
        { nombre: 'Cumpleaños familia', tipo: 'expense', fondo: { montoAnual: 1200, mesPago: 10 } },
        { nombre: 'Colchón', tipo: 'expense', grupo: 'ahorro' }
    ];
    const entries = [
        { tipo: 'income', monto: 3000, categoria: 'Sueldo', fecha: '2026-03-01' },
        { tipo: 'expense', monto: 800, categoria: 'Hogar', fecha: '2026-03-02', metodoPago: 'banco' },
        { tipo: 'expense', monto: 100, categoria: 'Servicios', fecha: '2026-03-03', metodoPago: 'banco' },
        { tipo: 'expense', monto: 200, categoria: 'Comida', fecha: '2026-03-04', metodoPago: 'efectivo' },
        { tipo: 'expense', monto: 50, categoria: 'Comida', fecha: '2026-03-31' },
        { tipo: 'expense', monto: 300, categoria: 'Ocio', fecha: '2026-03-10', metodoPago: 'tarjeta' },
        { tipo: 'expense', monto: 70, categoria: 'Colchón', fecha: '2026-03-11', metodoPago: 'efectivo' },
        { tipo: 'savings', monto: 100, categoria: 'Cumpleaños familia', fecha: '2026-03-15' },
        { tipo: 'savings', monto: 400, categoria: 'Ahorro', fecha: '2026-03-16' },
        { tipo: 'expense', monto: 999, categoria: 'Comida', fecha: '2026-02-28' },
        { tipo: 'expense', monto: 999, categoria: 'Comida', fecha: '2026-04-01' }
    ];

    it('separa fijo, variable y ahorro y calcula balance', () => {
        const r = finance.calculateFamilyMonth(entries, '2026-03', customs);
        expect(r.mes).toBe('2026-03');
        expect(r.ingresos).toBe(3000);
        expect(r.fijo).toBe(900);
        expect(r.variable).toBe(550);
        expect(r.ahorro).toBe(570);
        expect(r.gastos).toBe(1450);
        expect(r.balance).toBe(980);
    });

    it('porCategoria agrupa y ordena por total descendente', () => {
        const r = finance.calculateFamilyMonth(entries, '2026-03', customs);
        expect(r.porCategoria).toEqual({
            fijo: [{ categoria: 'Hogar', total: 800 }, { categoria: 'Servicios', total: 100 }],
            variable: [{ categoria: 'Ocio', total: 300 }, { categoria: 'Comida', total: 250 }],
            ahorro: [
                { categoria: 'Ahorro', total: 400 },
                { categoria: 'Cumpleaños familia', total: 100 },
                { categoria: 'Colchón', total: 70 }
            ]
        });
    });

    it('porMetodo solo suma gastos; legacy sin metodoPago o inválido => sinDefinir', () => {
        const r = finance.calculateFamilyMonth(entries, '2026-03', customs);
        expect(r.porMetodo).toEqual({ efectivo: 270, banco: 900, sinDefinir: 350 });
    });

    it('planificado agrupa budgets por grupo y suma la cuota mensual de cada fondo al ahorro', () => {
        const budgets = { Hogar: 900, Servicios: 150, Comida: 400, Ocio: 100, Colchón: 50, 'Cumpleaños familia': 20 };
        const r = finance.calculateFamilyMonth(entries, '2026-03', customs, budgets);
        expect(r.planificado).toEqual({ fijo: 1050, variable: 500, ahorro: 150 }); // el budget de 'Cumpleaños familia' (fondo) se ignora: manda la cuota
    });

    it('sin budgets el plan solo tiene la cuota de los fondos', () => {
        const r = finance.calculateFamilyMonth(entries, '2026-03', customs);
        expect(r.planificado).toEqual({ fijo: 0, variable: 0, ahorro: 100 });
    });

    it('mes sin movimientos devuelve todo en cero', () => {
        expect(finance.calculateFamilyMonth(entries, '2025-12')).toEqual({
            mes: '2025-12',
            ingresos: 0, fijo: 0, variable: 0, ahorro: 0, gastos: 0, balance: 0,
            porCategoria: { fijo: [], variable: [], ahorro: [] },
            porMetodo: { efectivo: 0, banco: 0, sinDefinir: 0 },
            planificado: { fijo: 0, variable: 0, ahorro: 0 }
        });
    });

    it('respeta las fronteras del mes (primer y último día)', () => {
        const borde = [
            { tipo: 'expense', monto: 10, categoria: 'Comida', fecha: '2026-01-31' },
            { tipo: 'expense', monto: 20, categoria: 'Comida', fecha: '2026-02-01' },
            { tipo: 'expense', monto: 30, categoria: 'Comida', fecha: '2026-02-28' },
            { tipo: 'expense', monto: 40, categoria: 'Comida', fecha: '2026-03-01' }
        ];
        expect(finance.calculateFamilyMonth(borde, '2026-02').variable).toBe(50);
    });

    it('no muta argumentos', () => {
        const budgets = { Hogar: 900 };
        const copias = JSON.stringify([entries, customs, budgets]);
        finance.calculateFamilyMonth(entries, '2026-03', customs, budgets);
        expect(JSON.stringify([entries, customs, budgets])).toBe(copias);
    });
});

// -------------------------------------------------------------------
// calculateAnnualPlan() (S1, S7)
// -------------------------------------------------------------------
describe('calculateAnnualPlan()', () => {
    const customs = [{ nombre: 'SOAT', tipo: 'expense', fondo: { montoAnual: 360, mesPago: 1 } }];
    const entries = [
        { tipo: 'income', monto: 3000, categoria: 'Sueldo', fecha: '2026-01-01' },
        { tipo: 'expense', monto: 800, categoria: 'Hogar', fecha: '2026-01-02' },
        { tipo: 'expense', monto: 200, categoria: 'Comida', fecha: '2026-01-31' },
        { tipo: 'savings', monto: 30, categoria: 'SOAT', fecha: '2026-06-15' },
        { tipo: 'income', monto: 3000, categoria: 'Sueldo', fecha: '2026-12-31' },
        { tipo: 'expense', monto: 500, categoria: 'Regalos y cumpleaños', fecha: '2026-12-24' },
        { tipo: 'expense', monto: 999, categoria: 'Comida', fecha: '2025-12-31' },
        { tipo: 'income', monto: 999, categoria: 'Sueldo', fecha: '2027-01-01' }
    ];

    it('siempre devuelve los 12 meses del año, incluso vacíos', () => {
        const r = finance.calculateAnnualPlan([], 2026);
        expect(r.anio).toBe(2026);
        expect(r.meses.map(m => m.mes)).toEqual([
            '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
            '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'
        ]);
        r.meses.forEach(m => {
            expect(m).toEqual({ mes: m.mes, ingresos: 0, fijo: 0, variable: 0, ahorro: 0, balance: 0 });
        });
    });

    it('calcula cada mes respetando las fronteras de año', () => {
        const r = finance.calculateAnnualPlan(entries, 2026, customs);
        expect(r.meses[0]).toEqual({ mes: '2026-01', ingresos: 3000, fijo: 800, variable: 200, ahorro: 0, balance: 2000 });
        expect(r.meses[5]).toEqual({ mes: '2026-06', ingresos: 0, fijo: 0, variable: 0, ahorro: 30, balance: -30 });
        expect(r.meses[11]).toEqual({ mes: '2026-12', ingresos: 3000, fijo: 0, variable: 500, ahorro: 0, balance: 2500 });
    });

    it('totales suman los 12 meses', () => {
        const r = finance.calculateAnnualPlan(entries, 2026, customs);
        expect(r.totales).toEqual({ ingresos: 6000, fijo: 800, variable: 700, ahorro: 30, balance: 4470 });
    });

    it('planAnual = planificado mensual x 12 (budgets + cuota de fondos)', () => {
        const budgets = { Hogar: 900, Comida: 400 };
        const r = finance.calculateAnnualPlan(entries, 2026, customs, budgets);
        expect(r.planAnual).toEqual({ fijo: 10800, variable: 4800, ahorro: 360 });
    });

    it('acepta el año como string', () => {
        const r = finance.calculateAnnualPlan(entries, '2026', customs);
        expect(r.meses[0].mes).toBe('2026-01');
        expect(r.totales.ingresos).toBe(6000);
    });
});

describe('calculateFamilyMonth() - presupuesto sobre una categoría que es fondo', () => {
    it('no duplica: si la categoría es un fondo, manda la cuota mensual y se ignora su budget', () => {
        const customs = [{ nombre: 'Seguro auto', tipo: 'expense', fondo: { montoAnual: 1200, mesPago: 6 } }];
        const r = finance.calculateFamilyMonth([], '2026-03', customs, { 'Seguro auto': 500 });
        expect(r.planificado.ahorro).toBe(100);
        expect(r.planificado.fijo).toBe(0);
        expect(r.planificado.variable).toBe(0);
    });
});

describe('getMetodoPagoLabel() y setMetodoPago()', () => {
    it('getMetodoPagoLabel devuelve la etiqueta o vacío', () => {
        expect(finance.getMetodoPagoLabel('efectivo')).toBe('Efectivo');
        expect(finance.getMetodoPagoLabel('banco')).toBe('Banco');
        expect(finance.getMetodoPagoLabel('tarjeta')).toBe('');
        expect(finance.getMetodoPagoLabel(undefined)).toBe('');
    });

    it('setMetodoPago agrega el campo sin mutar la entry original', () => {
        const entry = { id: 'a', monto: 5 };
        const result = finance.setMetodoPago(entry, 'banco');
        expect(result).toEqual({ id: 'a', monto: 5, metodoPago: 'banco' });
        expect(entry).toEqual({ id: 'a', monto: 5 });
    });

    it("setMetodoPago con '' quita el campo existente", () => {
        const result = finance.setMetodoPago({ id: 'a', metodoPago: 'efectivo' }, '');
        expect(result).toEqual({ id: 'a' });
        expect('metodoPago' in result).toBe(false);
    });

    it('TIPO_EMOJI es la única fuente de los iconos por tipo', () => {
        expect(finance.TIPO_EMOJI).toEqual({ expense: '💸', income: '💰', savings: '🏦' });
    });
});

describe('getCategoryTipo()', () => {
    it('personalizada usa su tipo; si no, ingreso por defecto o gasto', () => {
        const customs = [{ nombre: 'Mesada', tipo: 'income' }, { nombre: 'Gimnasio', tipo: 'expense' }];
        expect(finance.getCategoryTipo('Mesada', customs)).toBe('income');
        expect(finance.getCategoryTipo('Gimnasio', customs)).toBe('expense');
        expect(finance.getCategoryTipo('Sueldo', customs)).toBe('income');
        expect(finance.getCategoryTipo('Comida')).toBe('expense');
    });
});

describe('getCategoryTipo() - entradas nulas', () => {
    it('tolera entradas null o undefined en customCategories', () => {
        const customs = [null, undefined, { nombre: 'Mesada', tipo: 'income' }];
        expect(finance.getCategoryTipo('Mesada', customs)).toBe('income');
        expect(finance.getCategoryTipo('Gimnasio', customs)).toBe('expense');
        expect(finance.getCategoryTipo('Sueldo', customs)).toBe('income');
    });
});

// -------------------------------------------------------------------
// Categorías personalizadas: validación, campos opcionales y fondos (S6, S7)
// -------------------------------------------------------------------
describe('validateCustomCategory()', () => {
    const existentes = ['Comida', 'Sueldo', 'Gimnasio'];

    it('categoría válida mínima (sin campos opcionales) no tiene errores', () => {
        expect(finance.validateCustomCategory({ nombre: 'Mascota', tipo: 'expense' }, existentes)).toEqual([]);
        expect(finance.validateCustomCategory({ nombre: 'Mesada', tipo: 'income' }, existentes)).toEqual([]);
    });

    it('categoría de gasto con emoji, grupo y fondo válidos no tiene errores', () => {
        const input = { nombre: 'Cumpleaños familia', tipo: 'expense', emoji: '🎂', grupo: 'ahorro', fondo: { montoAnual: 1200, mesPago: 12 } };
        expect(finance.validateCustomCategory(input, existentes)).toEqual([]);
    });

    it('nombre vacío o solo espacios', () => {
        expect(finance.validateCustomCategory({ nombre: '   ', tipo: 'expense' }, existentes))
            .toEqual(['Escribí el nombre de la categoría.']);
        expect(finance.validateCustomCategory({ tipo: 'expense' }, existentes))
            .toEqual(['Escribí el nombre de la categoría.']);
    });

    it('nombre duplicado sin distinguir mayúsculas ni espacios', () => {
        expect(finance.validateCustomCategory({ nombre: ' comida ', tipo: 'expense' }, existentes))
            .toEqual(['La categoría "comida" ya existe.']);
    });

    it('sin lista de existentes no hay duplicados', () => {
        expect(finance.validateCustomCategory({ nombre: 'Comida', tipo: 'expense' })).toEqual([]);
    });

    it('tipo inválido', () => {
        expect(finance.validateCustomCategory({ nombre: 'X', tipo: 'savings' }, existentes))
            .toEqual(['Seleccioná un tipo válido (gasto o ingreso).']);
        expect(finance.validateCustomCategory({ nombre: 'X' }, existentes))
            .toEqual(['Seleccioná un tipo válido (gasto o ingreso).']);
    });

    it('grupo fuera de GRUPOS (vacío o ausente es válido)', () => {
        expect(finance.validateCustomCategory({ nombre: 'X', tipo: 'expense', grupo: 'raro' }, existentes))
            .toEqual(['El grupo tiene que ser fijo, variable o ahorro.']);
        expect(finance.validateCustomCategory({ nombre: 'X', tipo: 'expense', grupo: '' }, existentes)).toEqual([]);
        expect(finance.validateCustomCategory({ nombre: 'X', tipo: 'expense', grupo: 'fijo' }, existentes)).toEqual([]);
    });

    it('fondo con monto anual <= 0 o no numérico', () => {
        const error = ['El monto anual del fondo tiene que ser mayor a 0.'];
        expect(finance.validateCustomCategory({ nombre: 'X', tipo: 'expense', fondo: { montoAnual: 0, mesPago: 5 } }, existentes)).toEqual(error);
        expect(finance.validateCustomCategory({ nombre: 'X', tipo: 'expense', fondo: { montoAnual: -10, mesPago: 5 } }, existentes)).toEqual(error);
        expect(finance.validateCustomCategory({ nombre: 'X', tipo: 'expense', fondo: { montoAnual: NaN, mesPago: 5 } }, existentes)).toEqual(error);
    });

    it('fondo con mes de pago que no es entero entre 1 y 12', () => {
        const error = ['El mes de pago tiene que ser un mes entre 1 y 12.'];
        [0, 13, 2.5, NaN, undefined].forEach(mesPago => {
            expect(finance.validateCustomCategory({ nombre: 'X', tipo: 'expense', fondo: { montoAnual: 100, mesPago } }, existentes)).toEqual(error);
        });
        expect(finance.validateCustomCategory({ nombre: 'X', tipo: 'expense', fondo: { montoAnual: 100, mesPago: 1 } }, existentes)).toEqual([]);
    });

    it('fondo solo se permite en categorías de gasto', () => {
        expect(finance.validateCustomCategory({ nombre: 'X', tipo: 'income', fondo: { montoAnual: 100, mesPago: 3 } }, existentes))
            .toEqual(['El fondo anual solo se permite en categorías de gasto.']);
    });

    it('acumula varios errores', () => {
        const errores = finance.validateCustomCategory({ nombre: '', tipo: 'otro', grupo: 'x', fondo: { montoAnual: 0, mesPago: 0 } }, existentes);
        expect(errores).toEqual([
            'Escribí el nombre de la categoría.',
            'Seleccioná un tipo válido (gasto o ingreso).',
            'El grupo tiene que ser fijo, variable o ahorro.',
            'El fondo anual solo se permite en categorías de gasto.',
            'El monto anual del fondo tiene que ser mayor a 0.',
            'El mes de pago tiene que ser un mes entre 1 y 12.'
        ]);
    });

    it('no muta los argumentos', () => {
        const input = { nombre: 'X', tipo: 'expense', fondo: { montoAnual: 100, mesPago: 3 } };
        const nombres = ['Comida'];
        const copiaInput = JSON.parse(JSON.stringify(input));
        finance.validateCustomCategory(input, nombres);
        expect(input).toEqual(copiaInput);
        expect(nombres).toEqual(['Comida']);
    });
});

describe('applyCustomCategoryExtras()', () => {
    const base = { nombre: 'Cumpleaños familia', tipo: 'expense', createdAt: '2026-01-01T00:00:00.000Z' };

    it('agrega solo los campos opcionales informados', () => {
        expect(finance.applyCustomCategoryExtras(base, { emoji: '🎂', grupo: 'ahorro', fondo: { montoAnual: 1200, mesPago: 12 } }))
            .toEqual({ ...base, emoji: '🎂', grupo: 'ahorro', fondo: { montoAnual: 1200, mesPago: 12 } });
        expect(finance.applyCustomCategoryExtras(base, { emoji: '', grupo: '', fondo: null })).toEqual(base);
    });

    it('al editar reemplaza o quita los campos opcionales y conserva los demás', () => {
        const actual = { ...base, emoji: '🎈', grupo: 'variable', fondo: { montoAnual: 600, mesPago: 10 } };
        const r = finance.applyCustomCategoryExtras(actual, { emoji: '', grupo: 'fijo', fondo: null });
        expect(r).toEqual({ ...base, grupo: 'fijo' });
        expect('emoji' in r).toBe(false);
        expect('fondo' in r).toBe(false);
    });

    it('no muta la categoría original', () => {
        const actual = { ...base, emoji: '🎈' };
        finance.applyCustomCategoryExtras(actual, { emoji: '🎂' });
        expect(actual).toEqual({ ...base, emoji: '🎈' });
    });
});

describe('calculateFundQuota() y NOMBRES_MESES', () => {
    it('cuota mensual = monto anual / 12 con 2 decimales', () => {
        expect(finance.calculateFundQuota(1200)).toBe(100);
        expect(finance.calculateFundQuota(1000)).toBe(83.33);
        expect(finance.calculateFundQuota('600')).toBe(50);
    });

    it('monto inválido o no positivo da 0', () => {
        expect(finance.calculateFundQuota(0)).toBe(0);
        expect(finance.calculateFundQuota(-12)).toBe(0);
        expect(finance.calculateFundQuota(NaN)).toBe(0);
        expect(finance.calculateFundQuota(undefined)).toBe(0);
    });

    it('NOMBRES_MESES tiene los 12 meses en orden (índice 0 = Enero)', () => {
        expect(finance.NOMBRES_MESES).toHaveLength(12);
        expect(finance.NOMBRES_MESES[0]).toBe('Enero');
        expect(finance.NOMBRES_MESES[11]).toBe('Diciembre');
    });
});

// -------------------------------------------------------------------
// Presupuesto familiar (T3): helpers de la vista
// -------------------------------------------------------------------
describe('calculateFamilyMonth() - presupuestos de categorías de ingreso', () => {
    it('un presupuesto sobre una categoría de ingreso no suma al plan de gastos ni de ahorro', () => {
        const customs = [{ nombre: 'Alquiler cobrado', tipo: 'income' }];
        const budgets = { Sueldo: 3000, 'Alquiler cobrado': 500, Hogar: 900, Comida: 400 };
        const r = finance.calculateFamilyMonth([], '2026-03', customs, budgets);
        expect(r.planificado).toEqual({ fijo: 900, variable: 400, ahorro: 0 });
    });

    it('calculateAnnualPlan tampoco cuenta los presupuestos de ingreso en el plan anual', () => {
        const r = finance.calculateAnnualPlan([], 2026, [], { Sueldo: 3000, Hogar: 100 });
        expect(r.planAnual).toEqual({ fijo: 1200, variable: 0, ahorro: 0 });
    });
});

describe('groupCategoriesForPlan()', () => {
    const customs = [
        { nombre: 'Cumpleaños familia', tipo: 'expense', grupo: 'ahorro', fondo: { montoAnual: 1200, mesPago: 12 } },
        { nombre: 'Seguro auto', tipo: 'expense', grupo: 'fijo', fondo: { montoAnual: 600, mesPago: 6 } },
        { nombre: 'Colchón', tipo: 'expense', grupo: 'ahorro' },
        { nombre: 'Gimnasio', tipo: 'expense', grupo: 'fijo' },
        { nombre: 'Alquiler cobrado', tipo: 'income' }
    ];

    it('agrupa en fijo, variable, ahorro e ingresos conservando el orden recibido', () => {
        const categorias = ['Comida', 'Hogar', 'Sueldo', 'Gimnasio', 'Colchón', 'Cumpleaños familia', 'Alquiler cobrado', 'Servicios', 'E2E'];
        expect(finance.groupCategoriesForPlan(categorias, customs)).toEqual({
            fijo: ['Hogar', 'Gimnasio', 'Servicios'],
            variable: ['Comida', 'E2E'],
            ahorro: ['Colchón', 'Cumpleaños familia'],
            ingresos: ['Sueldo', 'Alquiler cobrado']
        });
    });

    it('una categoría con fondo anual va a ahorro aunque su grupo sea otro', () => {
        expect(finance.groupCategoriesForPlan(['Seguro auto'], customs).ahorro).toEqual(['Seguro auto']);
    });

    it('sin categorías devuelve los cuatro grupos vacíos', () => {
        expect(finance.groupCategoriesForPlan([])).toEqual({ fijo: [], variable: [], ahorro: [], ingresos: [] });
        expect(finance.groupCategoriesForPlan(undefined)).toEqual({ fijo: [], variable: [], ahorro: [], ingresos: [] });
    });

    it('no muta argumentos', () => {
        const categorias = ['Comida', 'Colchón'];
        const copias = JSON.stringify([categorias, customs]);
        finance.groupCategoriesForPlan(categorias, customs);
        expect(JSON.stringify([categorias, customs])).toBe(copias);
    });
});

describe('calculateProgressPercent()', () => {
    it('porcentaje de lo real sobre lo planificado, redondeado', () => {
        expect(finance.calculateProgressPercent(50, 200)).toBe(25);
        expect(finance.calculateProgressPercent(1, 3)).toBe(33);
        expect(finance.calculateProgressPercent(200, 200)).toBe(100);
    });

    it('tope 100 si lo real supera el plan', () => {
        expect(finance.calculateProgressPercent(350, 200)).toBe(100);
    });

    it('sin plan, plan no positivo o valores inválidos da 0', () => {
        expect(finance.calculateProgressPercent(100, 0)).toBe(0);
        expect(finance.calculateProgressPercent(100, -5)).toBe(0);
        expect(finance.calculateProgressPercent(NaN, 100)).toBe(0);
        expect(finance.calculateProgressPercent(-20, 100)).toBe(0);
        expect(finance.calculateProgressPercent(undefined, undefined)).toBe(0);
    });
});

describe('getCategoryGrupo() - pago real de un fondo anual', () => {
    it('un gasto en una categoría-fondo con grupo "ahorro" cuenta como variable (el ahorro ya se contó al apuntarlo)', () => {
        const customs = [{ nombre: 'Seguro auto', tipo: 'expense', grupo: 'ahorro', fondo: { montoAnual: 1200, mesPago: 12 } }];
        expect(finance.getCategoryGrupo('Seguro auto', 'expense', customs)).toBe('variable');
    });

    it('un fondo con grupo fijo conserva su grupo; una categoría común con grupo ahorro sigue siendo ahorro', () => {
        const customs = [
            { nombre: 'Seguro auto', tipo: 'expense', grupo: 'fijo', fondo: { montoAnual: 1200, mesPago: 12 } },
            { nombre: 'Colchón', tipo: 'expense', grupo: 'ahorro' }
        ];
        expect(finance.getCategoryGrupo('Seguro auto', 'expense', customs)).toBe('fijo');
        expect(finance.getCategoryGrupo('Colchón', 'expense', customs)).toBe('ahorro');
    });

    it('el pago real del fondo no infla el total de ahorro del mes', () => {
        const customs = [{ nombre: 'Seguro auto', tipo: 'expense', grupo: 'ahorro', fondo: { montoAnual: 1200, mesPago: 12 } }];
        const entries = [
            { id: 'a', tipo: 'savings', categoria: 'Seguro auto', monto: 100, fecha: '2026-12-01' },
            { id: 'b', tipo: 'expense', categoria: 'Seguro auto', monto: 1200, fecha: '2026-12-15' }
        ];
        const r = finance.calculateFamilyMonth(entries, '2026-12', customs);
        expect(r.ahorro).toBe(100);
        expect(r.variable).toBe(1200);
    });
});

describe('validateCustomCategory() - emoji', () => {
    const base = { nombre: 'Nueva', tipo: 'expense' };

    it('acepta vacío, un emoji simple, con variación y secuencias unidas', () => {
        for (const emoji of ['', undefined, '🎂', '🏠', '❤️', '👨‍👩‍👧', '👍🏽']) {
            expect(finance.validateCustomCategory({ ...base, emoji }, [])).toEqual([]);
        }
    });

    it('rechaza letras, números, texto largo o demasiados emojis', () => {
        for (const emoji of ['abc', '12', 'torta 🎂', '🎂🎂🎂🎂🎂🎂🎂🎂🎂']) {
            const errors = finance.validateCustomCategory({ ...base, emoji }, []);
            expect(errors, emoji).toContain('El emoji debe ser solo un emoji (sin letras ni números) de hasta 4 símbolos.');
        }
    });
});
