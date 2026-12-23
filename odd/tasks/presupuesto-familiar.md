# Presupuesto familiar (anual y mensual)

Ampliar la app SIN quitar nada de lo existente. Aditivo, sin tocar DB_VERSION ni BACKUP_STORES (los .fpkg viejos siguen validos).
Decision de diseno: se reutilizan `budgets` (plan mensual por categoria), `customCategories` (categorias nuevas + fondos anuales) y `entries` (campo opcional `metodoPago`).

## Specs

- S1: "presupuesto familiar anual y mensual colocando por separado los gastos fijos y aparte gastos variable y aparte ahorro"
- S2: "casillas con lista para escoger el metodo de pago en efectivo o por banco"
- S3: "que sea de colores pasteles y tenga graficos de gastos y de ahorros"
- S4: "en cada pago por favor adicionar una casilla donde tenga un plegable para seleccionar cada gasto si fue pago en efectivo o en banco"
- S5: "adicionale emoji segun categoria o tipo de gasto"
- S6: "explicame si necesito cambiar la descripcion de algun gasto o adicionar uno nuevo como lo puedo hacer sin afectar las formulas en que pestana lo debo hacer"
- S7: "CUANDO EL GASTO ES ANUAL DEBO IR AHORRANDO MES A MES PARA ESE GASTO EN DONDE DEBO IR APUNTANDO ESE DINERO QUE GUARDO PARA ESE PAGO,y si quiero agregar otros gastos anuales como cumpleanos de la familia"
- S8: "por ultimo hazme un manual claro de como usar la plantilla"
- S9: "sin quitar nada de lo que ya tenemos"

## Tasks

- T1 | S1,S5,S7 | inline/worker | logica pura en `src/finance.js` + tests: catalogo emoji+grupo (fijo/variable/ahorro) por categoria, `getCategoryEmoji`, `getCategoryGrupo`, `calculateFamilyMonth`, `calculateAnnualPlan`, `calculateFundStatus` | commit: f5475bb | estado: hecho y verificado
- T2 | S2,S4,S5,S9 | inline/worker | campo opcional `metodoPago` ('efectivo'|'banco'): form (select), tabla (columna con select que guarda al cambiar), emoji por categoria, Excel export/import retrocompatible, `addEntry`/`saveInlineEdit` | commit: 80510f6 | estado: hecho y verificado
- T3 | S1,S3,S9 | inline/worker | seccion "Presupuesto familiar" con tabs Mensual / Anual / Fondos anuales; plan = `budgets` agrupado por fijo/variable/ahorro; graficos Chart.js en paleta pastel (sin estilos inline: CSP) | commit: 617ee8a | estado: hecho y verificado
- T4 | S6,S7,S9 | inline/worker | modal de categorias: emoji + grupo + "fondo anual" (monto anual + mes de pago) guardados en `customCategories` (campos opcionales) | commit: d5926ab | estado: hecho y verificado
- T5 | S6,S7,S8 | inline | `docs/MANUAL.md` en espanol (paso a paso: cambiar descripcion, agregar gasto/categoria, fondos anuales, metodo de pago, graficos) + enlace en README + pestana "Guia" breve en la app | commit: 45495bf (+ confirmacion al borrar categoria en el commit siguiente) | estado: hecho y verificado

## Design (contrato de API de src/finance.js, T1; lo consumen T2-T4)

Todo puro, exportado en module.exports Y en window.* (como el resto de finance.js). Comentarios en espanol. Funciones con nombre (no arrows anonimas) salvo callbacks. Sin mutar argumentos.

- `METODOS_PAGO` = [{value:'efectivo',label:'Efectivo',emoji:'💵'},{value:'banco',label:'Banco',emoji:'🏦'}]; `normalizeMetodoPago(v)` -> 'efectivo'|'banco'|'' (cualquier otro valor => '').
- `GRUPOS` = ['fijo','variable','ahorro'].
- `CATEGORY_META`: nombre -> {emoji, grupo}. Gastos existentes: Comida 🍽️ variable, Transporte 🚌 variable, Hogar 🏠 fijo, Ocio 🎉 variable, Salud 💊 variable, Otro 📦 variable. Ingresos: Sueldo 💼, Freelance 💻, Inversiones 📈, Varios ✨ (sin grupo). NUEVAS categorias de gasto por defecto (se AGREGAN al final de EXPENSE_CATEGORIES, sin quitar ninguna): Servicios 💡 fijo, Educación 🎓 fijo, Seguros 🛡️ fijo, Impuestos 🧾 fijo, Mascotas 🐾 variable, Ropa 👕 variable, Vacaciones ✈️ variable, Regalos y cumpleaños 🎂 variable.
- `getCategoryEmoji(categoria, tipo, customCategories = [])`: custom.emoji -> CATEGORY_META -> por tipo (expense '💸', income '💰', savings '🏦').
- `getCategoryGrupo(categoria, tipo, customCategories = [])`: tipo 'savings' => 'ahorro'; tipo 'income' => ''; expense: custom.grupo (si es fijo|variable|ahorro) -> CATEGORY_META.grupo -> 'variable'. Una categoria custom con grupo 'ahorro' o con `fondo` cuenta como 'ahorro' al planificar.
- `listFunds(customCategories)`: las custom con `fondo: {montoAnual > 0, mesPago 1..12}` -> [{nombre, emoji, montoAnual, mesPago}].
- `calculateFundStatus(fund, entries, todayDate = new Date())` -> {nombre, emoji, montoAnual, mesPago, cuotaMensual (montoAnual/12, 2 decimales), ahorrado (suma movimientos tipo savings con categoria=nombre), pagado (suma gastos expense con categoria=nombre), saldo (ahorrado - pagado, puede ser negativo), faltante (max(0, montoAnual - saldo)), porcentaje (0-100 redondeado, tope 100, 0 si monto 0), mesesRestantes (meses desde el mes actual INCLUIDO hasta mesPago INCLUIDO; si mesPago ya paso este ano cuenta hasta el del ano siguiente; minimo 1), cuotaSugerida (faltante / mesesRestantes, 2 decimales)}.
- `calculateFamilyMonth(entries, month, customCategories = [], budgets = {})` (month 'YYYY-MM') -> {mes, ingresos, fijo, variable, ahorro (totales numericos), gastos (fijo+variable), balance (ingresos - gastos - ahorro), porCategoria: {fijo:[{categoria,total}], variable:[...], ahorro:[...]} ordenado por total desc, porMetodo: {efectivo, banco, sinDefinir} (solo gastos expense), planificado: {fijo, variable, ahorro} (budgets agrupados con getCategoryGrupo; ahorro suma ademas la cuotaMensual de cada fondo)}. Entries legacy sin metodoPago => sinDefinir.
- `calculateAnnualPlan(entries, year, customCategories = [], budgets = {})` -> {anio, meses: [12 x {mes:'YYYY-MM', ingresos, fijo, variable, ahorro, balance}], totales: {ingresos, fijo, variable, ahorro, balance}, planAnual: {fijo, variable, ahorro} (= planificado mensual x 12)}.

Los campos nuevos de entry son OPCIONALES: `metodoPago`. validateEntry NO debe exigirlo (los datos y el Excel viejos siguen validos).

## Log

- L1: "sin quitar nada de lo que ya tenemos capo quiero mejorarlo para poder hacer un presupuesto familiar anual y mensual colocando por separado los gastos fijos y aparte gastos variable y aparte ahorro que tambien se incluya casillas con lista para escoger el metodo de pago en efectivo o por banco que sea de colores pasteles y tenga graficos de gastos y de ahorros,en  cada pago por favor adicionar una casilla donde tenga un plegable para seleccionar cada gasto si fue pago en efectivo o en banco,adicionale emoji segun categoria o tipo de gasto, explicame si necesito cambiar la descripcion de algun gasto o adicionar uno nuevo como lo puedo hacer sin afectar las formulas en que pestana lo debo hacer,CUANDO EL GASTO ES ANUAL DEBO IR AHORRANDO MES A MES PARA ESE GASTO EN DONDE DEBO IR APUNTANDO ESE DINERO QUE GUARDO PARA ESE PAGO,y si quiero agregar otros gastos anuales como cumpleanos de la familia,por ultimo hazme un manual claro de como usar la plantilla"
- L2: Asuncion del parent: el usuario habla de "plantilla/pestanas/formulas" en lenguaje de planilla; se implementa dentro de la app web (pestanas = tabs de la seccion nueva; "formulas" = calculos automaticos que no se rompen al editar descripciones o agregar categorias).
- L3: Modelo de fondo anual: un fondo = categoria personalizada con `fondo:{montoAnual,mesPago}`. Se "apunta" el dinero ahorrado registrando un movimiento tipo Ahorro con esa categoria; el pago real es un Gasto de esa misma categoria. Saldo del fondo = ahorros - gastos de esa categoria. Cuota mensual sugerida = montoAnual / 12.
- L4: Cierre: 412 tests unitarios + e2e verdes. Decisiones tomadas al implementar: el grupo de un fondo es el de su pago real (fijo o variable); lo apartado cuenta siempre como Ahorro; los presupuestos de categorias de ingreso no entran al plan; borrar una categoria propia pide confirmacion.
