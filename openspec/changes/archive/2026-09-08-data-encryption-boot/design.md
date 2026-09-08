# Design: Boot + UX de cifrado con passphrase (PR4)

## Technical Approach

Completa el cifrado E2E (PR1–PR3) con gating de boot y UX de passphrase. Un módulo puro `src/boot.js` (dual export `window.FPBoot` + `module.exports`) encapsula la lógica de decisión de estado y el mapeo de errores a mensajes inline. `cryptoGate()` en `app.js` consume `window.FPBoot` para decidir si la app puede arrancar (secure context), si necesita setup o unlock, y para traducir errores del dominio de cifrado a UX legible. Modales estáticos en `index.html` + service worker precache cierran el ciclo. Mapea a las 6 requirements del spec: DE3, DE4, DE5, DE6, DE10, NFR-offline.

## Architecture Decisions

| Decision | Options | Tradeoff | Choice |
|----------|---------|----------|--------|
| Boot logic placement | Inline en `app.js` vs módulo extraído `src/boot.js` | Inline: sin archivo adicional, pero `app.js` no exporta nada (script de navegador) — no testeable por unidad. Extraído: un archivo + suite, pero lógica de ramificación queda probada automáticamente. | **`src/boot.js`** — lógica pura extraída para TDD estricto; `app.js` queda como pegamento fino de DOM |
| Mapeo de errores | Mensajes hardcodeados en `app.js` vs función pura en `boot.js` | Hardcodeado: dos puntos de duplicación (setup + change). Función pura: un solo punto de verdad, testeable. | **`errorToInlineMessage` en `boot.js`** — función pura, 5 tests |
| Decisión de seguridad: `shouldBlockOnStorageReadError` | Agregar a `boot.js` vs dejar en `app.js` | En `app.js`: no testeable puramente. En `boot.js`: pure function, testeable, separación clara de lógica de bloqueo vs UI. | **En `boot.js`** — amplía el módulo puro con lógica de bloqueo ante errores de lectura cifrada |

## Data Flow

```
init()
  ├── setupPassphraseModal()          ← wiring ANTES del gate (sin deadlock)
  ├── setupChangePassphraseModal()
  └── cryptoGate()
        │
        ├─ fpCrypto.assertSecureContext()
        │    └─ falla → #secureContextError overlay → return false (DE3)
        │
        ├─ storage.hasEncryptionKey() + fpCrypto.isEncryptionReady()
        │    └─ determineBootState({hasKey, isReady, secureContext: true})
        │         ├─ 'ready'        → return true (ya desbloqueada)
        │         ├─ 'setup'        → show #passphraseModal (setup mode)
        │         └─ 'unlock'       → show #passphraseModal (unlock mode)
        │
        └─ submitPassphrase()
             ├─ storage.initKey(pass) → success → hide modal
             │    └─ isSetup → showRecoveryWarningOnce() (DE10, finanzas:recovery-warned)
             └─ catch(err) → errorToInlineMessage(err) → inline (DE5, retry infinito)

🔐 Bloquear (navbar):
  fpCrypto.reset() → limpia memoria/DOM → cryptoGate() → re-prompt unlock
```

## File Changes

| File | Action | Description |
|------|--------|-------------|
| `src/boot.js` | Create | Módulo puro: `determineBootState` (función pura, 4 estados, precedencia secure-context-error → ready → hasKey ? unlock : setup), `errorToInlineMessage` (mapea por `err.name`: WrongPassphraseError→"Contraseña incorrecta", PassphraseTooShortError→/mínimo 8/, SecureContextError→/contexto seguro/, KeyMaterialMissingError + genérico→rechazo sin leak), `shouldBlockOnStorageReadError` (fail-closed para EncryptedStorageReadError/StorageReadError/MigrationVerifyError). Dual export: `window.FPBoot` + `module.exports` via `bootApi` |
| `src/boot.test.js` | Create | Suite TDD jsdom: 7 tests `determineBootState` (3 setup/unlock, 2 ready, 3 secure-context-error), 5 tests `errorToInlineMessage` (3 mapeos + 2 leak-prevention), 3 tests `shouldBlockOnStorageReadError` (fail-closed + no-falso-positivo) |
| `app.js` | Modify | `cryptoGate()`: try/catch `fpCrypto.assertSecureContext()` → panel `#secureContextError` (DE3); `determineBootState` → modal setup/unlock; submit → `storage.initKey(pass)` → `errorToInlineMessage(err)` (DE5); success → hide modal + `showRecoveryWarningOnce()` (DE10, flag `finanzas:recovery-warned`). Modal wiring: `setupPassphraseModal()` + `setupChangePassphraseModal()` ANTES del gate en `init()`. `btnPassphrase` → `fpCrypto.reset()` + limpiar memoria → `cryptoGate()` (session lock). `isEncryptedStorageReadError` delega a `FPBoot.shouldBlockOnStorageReadError` |
| `index.html` | Modify | `#secureContextError` overlay (d-none, z-index 2080); `#passphraseModal` (backdrop static, keyboard false, setup+unlock fields, btnOpenChangePassphrase con d-none toggle); `#changePassphraseModal`; botón navbar `🔐 Bloquear` (id=btnPassphrase); script order: finance → crypto → storage → ... → boot → app |
| `sw.js` | Modify | `'/src/crypto.js'` + `'/src/boot.js'` en precache ASSETS (NFR offline) |

## Interfaces / Contracts

```js
// src/boot.js — window.FPBoot + module.exports
function determineBootState({ hasKey, isReady, secureContext } = {}) → 'setup'|'unlock'|'ready'|'secure-context-error'
function errorToInlineMessage(err) → string  // err.name → mensaje español, nunca err.message
function shouldBlockOnStorageReadError(err) → boolean  // fail-closed: EncryptedStorageReadError | StorageReadError | MigrationVerifyError
```

```js
// app.js — flujo de cryptoGate (consumidor)
async function cryptoGate() → Promise<boolean>  // true = app puede arrancar
async function submitPassphrase()                 // initKey + modal management
function showRecoveryWarningOnce()                // DE10 one-time toast (localStorage flag)
```

## Testing Strategy

| Layer | What to Test | Approach |
|-------|-------------|----------|
| Unit | `determineBootState`: 7 combinaciones de inputs → 4 estados con precedencia correcta | jsdom, imports ESM, exact-value asserts |
| Unit | `errorToInlineMessage`: 3 mapeos de nombre + 2 leak-prevention (KeyMaterialMissingError + genérico) | jsdom, regex match + `not.toContain(err.message)` |
| Unit | `shouldBlockOnStorageReadError`: 3 errores fail-closed + 1 no-falso-positivo | jsdom, exact-value asserts |
| Manual | Modal gate, wrong-passphrase retry, change-passphrase, session lock, secure-context block, offline boot | Checklist 4.6 en navegador real |

## Drift Items (documentados y aceptables)

1. `src/boot.js` **no aparece** en la tabla File Changes del design.md del padre `data-encryption` — es una división interna de implementación de PR4, justificada explícitamente en la propuesta para testabilidad TDD.
2. `#btnOpenChangePassphrase` en el unlock modal **alterna `d-none`** según el modo (setup vs unlock), controlado por `cryptoGate()` — el padre solo lo menciona como existente.
3. **Modal wiring antes del gate**: `setupPassphraseModal()` + `setupChangePassphraseModal()` se ejecutan ANTES de `await cryptoGate()` en `init()` para evitar deadlock — el padre lo documenta como decisión de wiring pero no como item explícito de diseño.

## Threat Matrix

N/A — no routing, shell, subprocess, VCS/PR automation, executable-file classification, or process-integration boundary. This is a purely client-side UI/boot change over Web Crypto.

## Migration / Rollout

No migration required. Este slice consume las primitivas de PR1–PR3 (ya fusionadas) y solo agrega gating + UX. El `sw.js` precache es aditivo. Rollback: revertir `index.html` (quitar modales/botones/scripts), `app.js` (restaurar `init()` legacy sin `cryptoGate()`), `sw.js` (quitar precache), eliminar `src/boot.js` + test. Cautión: los datos ya cifrados son irrecuperables sin la passphrase — el rollback restaura solo el código.

## Open Questions

- [ ] La función `shouldBlockOnStorageReadError` está en `boot.js` pero no en la spec ni en el parent design.md como contrato formal — aceptada como internal implementation detail.
- [ ] `fpCrypto.reset()` se invoca desde el botón Bloquear pero su implementación no está en el alcance de este slice (PR1) — se asume el contrato `reset()` → `isEncryptionReady()` false.
