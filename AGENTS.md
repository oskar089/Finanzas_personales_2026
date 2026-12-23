# Code Review Rules

## JavaScript
- Usar `const` / `let`, nunca `var`.
- Preferir funciones arrow para callbacks, funciones nombradas para handlers.
- Evitar mutación directa; preferir métodos inmutables (`map`, `filter`, `spread`).
- Validar inputs del usuario (formularios) antes de procesar.

## HTML / CSS
- Mantener separación: estructura en HTML, estilos en CSS, comportamiento en JS.
- Accesibilidad: usar etiquetas semánticas y `label` asociado a `input`.

## Git
- Mensajes de commit en conventional commits.
- No agregar Co-Authored-By ni atribución de AI.
- Commits atómicos: un cambio lógico por commit.

## General
- Comentarios en español (este proyecto es personal y en español).
- Nombres de variables y funciones en español o inglés, pero ser consistente.
- Convención de nombres: las funciones llevan verbo en inglés (`getCategoryGrupo`, `renderMetodoPagoOptions`); los términos del dominio (`tipo`, `grupo`, `monto`, `fondo`, `cuota`, `datos`, `metodoPago`) van en español, tanto en los campos de datos como en variables locales y parámetros.
- Una sola fuente de verdad en el estado de la app.

## Testing
- Tests con Vitest + jsdom en `src/**/*.test.js`.
- Las funciones puras de `src/finance.js` son la superficie de prueba.
- No se testea UI ni DOM — solo lógica de negocio. Excepción: los módulos de orquestación con dependencias inyectadas (`src/cloud-sync.js`) se prueban con jsdom.
- Test runner: `npx vitest run`.
