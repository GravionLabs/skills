# Group `ng`

The group targets Angular 22.3+.

- `ng-implementation` holds no Helix rule: it loads `ng-helix` and applies its review rules when the project depends on `@gravionlabs/helix-ui`. Its `references/version-notes.md` is reviewed at each Angular major.
- `ng-ag-grid` and `ng-helix` never copy API or token tables: details are read in the docs of the installed version (`ag-mcp`, the Helix pages).
- TestBed basics belong to `ng-test`, the harnesses of Helix to `ng-helix`.
