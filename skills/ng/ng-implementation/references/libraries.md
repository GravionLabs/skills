# Libraries of the workspace

Loaded by `SKILL.md` for work on a library.

- `public-api.ts` is the single export surface; no deep imports
- `@angular/build:library` (generator default, no `ng-package.json`): the `exports` of the library `package.json` point to `src/public-api.ts`; the deprecated `@angular/build:ng-packagr`: `lib.entryFile` of `ng-package.json` does
- Verify with `ng build <lib>` before the task is complete
