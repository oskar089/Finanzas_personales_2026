# Delta for data-encryption (boot/UX — PR4)

## Purpose

Especificar el gating de boot, la UX de passphrase (setup, unlock, cambio, bloqueo de sesión) y el precache offline que completan el cifrado E2E. `src/boot.js` es división interna de implementación, no un contrato de spec nuevo.

---

## ADDED Requirements

### Requirement: DE3 — Secure-context guard

The system MUST verify `crypto.subtle` availability before any encryption flow. If absent (e.g. `file://`, LAN HTTP), the system MUST refuse to boot, MUST show the `#secureContextError` overlay, and MUST NOT load or write plaintext financial data.

#### Scenario: crypto.subtle missing refuses boot

- GIVEN the app is opened in an insecure context where `crypto.subtle` is undefined
- WHEN `cryptoGate()` runs `assertSecureContext()`
- THEN the system shows the `#secureContextError` overlay and returns false
- AND no data loads from storage and no plaintext is written

### Requirement: DE4 — Boot gating and re-prompt

The system MUST prompt for the passphrase (setup or unlock) BEFORE any data load on every boot. `checkAndGenerateRecurring()` and all writes MUST run only after the passphrase resolves. The passphrase is NEVER remembered between sessions.

#### Scenario: Passphrase gate blocks all data access

- GIVEN the app starts on any boot (first or returning)
- WHEN `cryptoGate()` resolves before `loadFromStorage()`
- THEN `#passphraseModal` appears (setup if no key, unlock if key exists)
- AND no data loads or renders until the passphrase resolves
- AND `checkAndGenerateRecurring()` runs only after successful key init
### Requirement: DE5 — Wrong passphrase clean failure

The system MUST detect an incorrect passphrase and fail cleanly: inline error, modal stays open, data untouched, infinite retry. Error mapping MUST use `err.name` and MUST NOT leak raw error details.

#### Scenario: Incorrect passphrase shows inline error

- GIVEN the unlock modal is displayed and the user enters an incorrect passphrase
- WHEN the passphrase is submitted and KEK unwrap fails
- THEN the inline error shows the mapped message (e.g. "Contraseña incorrecta")
- AND the modal remains open and no stored data is modified
- AND the user can retry indefinitely

### Requirement: DE6 — Passphrase change re-wraps DEK only

The system MUST support changing the passphrase by re-wrapping the existing DEK with a new KEK, WITHOUT re-encrypting payload data. The change modal MUST validate minimum length (8 chars) and confirmation match before calling `storage.changePassphrase()`.

#### Scenario: Passphrase change preserves payload ciphertext

- GIVEN the user is authenticated and there is persisted encrypted data
- WHEN the user changes the passphrase via `#changePassphraseModal`
- THEN a new salt and KEK are derived and the existing DEK is re-wrapped
- AND all existing payload ciphertext remains byte-identical
- AND the new passphrase unlocks all data

### Requirement: DE10 — No-recovery warning

The system MUST show a no-recovery warning in both the setup and change-passphrase modals. On first successful setup, the system MUST show a one-time recovery toast (via `finanzas:recovery-warned` flag). The system MUST NOT provide any recovery or reset mechanism.

#### Scenario: DE10 warning on setup modal and one-time toast

- GIVEN the user is setting a passphrase for the first time
- WHEN the passphrase is accepted and the modal closes
- THEN the setup modal displays a visible DE10 warning (lost passphrase = permanent loss)
- AND a one-time toast recommends regular Excel export
- AND subsequent boots do NOT repeat the toast (gated by `finanzas:recovery-warned`)

### Requirement: NFR — Offline precache

The system MUST include `src/crypto.js` and `src/boot.js` in the service worker precache (`sw.js` ASSETS array). Offline boot MUST allow passphrase entry and decryption without a network connection.

#### Scenario: Offline boot decrypts from SW cache

- GIVEN the SW has cached `src/crypto.js` and `src/boot.js`
- WHEN the device goes offline and the app is reloaded
- THEN `crypto.js` and `boot.js` are served from the SW precache
- AND `cryptoGate()` runs correctly and the passphrase flow works
- AND encrypted data can be decrypted without a network request
