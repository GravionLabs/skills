---
name: ng-ag-grid
description: 'Build or modify Angular grids with AG Grid Community and the Helix grid theme. Use when a task mentions ag-grid.'
license: MIT
---

## Basic Rules

- AG Grid Community only: no `ag-grid-enterprise`. Row grouping, pivot, Excel export, the server-side row model and cell ranges are Enterprise features; when a task asks for one, say so
- With Helix, use `@gravionlabs/helix-ag-grid` (theme, formatters, cell styles): [Helix AG Grid](https://github.com/GravionLabs/helix/blob/main/docs/HELIX-AG-GRID.md)
- Type rows: `GridOptions<T>`, `ColDef<T>`; set `getRowId` for stable row identity
- Never write an option, method or module from memory, names change between majors: take the version from `npm ls ag-grid-angular` and open `https://www.ag-grid.com/archive/<version>/angular-data-grid/`

## Gotchas

- Options marked `[Initial]` (e.g. `getRowId`) are read once: a change needs a new grid
- Set `getRowId` before using `applyTransaction`: without it, `update` and `remove` match rows by object reference, so a fresh object from the server matches nothing
- An editable column with a `valueGetter` needs a `valueSetter` that writes the edit to the data and returns `true` if it changed
- `domLayout: 'autoHeight'` renders every row: never for grids > 1 000 rows
- The Theming API (`theme` option) is the default since AG Grid 33: do not also load the theme CSS files
