# Angular CLI MCP Server

Run with `npx -y @angular/cli mcp`. Gives the assistant docs search, best-practice guides and project tooling; the server describes its tools itself.

## Setup

Add the server block to the client's MCP config. If the file exists, merge: never overwrite other servers.

```json
{
  "mcpServers": {
    "angular-cli": { "command": "npx", "args": ["-y", "@angular/cli", "mcp"] }
  }
}
```

`ng new --ai-config <client>` writes this block for the client (`.mcp.json` for `claude-code`); the merge rule above applies to a file that exists.

## Client config files

One table for every MCP server of this package (Angular CLI above, `ag-mcp` below).

| Client            | File                        | Root key                          |
| ----------------- | --------------------------- | --------------------------------- |
| VS Code + Copilot | `.vscode/mcp.json`          | `servers` (add `"type": "stdio"`) |
| Claude Code       | `.mcp.json` in project root | `mcpServers`                      |
| Cursor            | `.cursor/mcp.json`          | `mcpServers`                      |
| Gemini            | `.gemini/settings.json`     | `mcpServers`                      |

## AG Grid server (`ag-mcp`)

Block for the same files, with the root key of the table: `{ "mcpServers": { "ag-mcp": { "command": "npx", "args": ["-y", "ag-mcp@1.0.0"] } } }`. The version is pinned: without one, npx runs whatever npm serves at each client start. Usage, prompts and moving the pin: skill `ng-ag-grid`.

## Options

- `--root <dir>` — allowed root directory for filesystem access and workspace discovery; repeat for more roots
- `--read-only` — only tools that do not modify the project
- `--local-only` — only tools that work offline
