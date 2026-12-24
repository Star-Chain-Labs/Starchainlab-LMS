# Strict Runtime & Page Stability Rules (Starchain LMS)

1. **Zero Undefined Variables / Broken Renames**:
   - Whenever renaming or removing a variable/state/prop (e.g., `existingDoc` -> `editableDoc`), immediately grep all occurrences in the file and run `npm run lint` (`eslint components/ app/ lib/`).
   - Never leave stale identifiers inside JSX ternary expressions, modal buttons, or callbacks.

2. **Mandatory Pre-Commit Gate**:
   - `npm test` runs `eslint components/ app/ lib/` (`no-undef`, `no-dupe-keys`, `no-duplicate-case`, `no-unreachable`) followed by all unit tests.
   - Never commit or push if `npm test` or `npm run lint` fails.

3. **Zero Side Effects on Working Pages**:
   - Do not modify shared components (`Modals.js`, `ui.js`, `LeadDetail.js`, `store.js`) without verifying all callers and running `npm run lint`.
   - When adding or editing a modal or page, verify every prop, state variable, and import is declared in the same scope.
