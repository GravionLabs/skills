---
name: cs-implementation
description: 'C#/.NET implementation rules extending `implementation`. Use when writing or changing C# code.'
metadata:
  requires: implementation
---

The official `dotnet` plugin skills (dependency `dotnet/skills`) cover general C#/.NET style. Only project conventions follow.

## Conventions

- Code in `src/`; no prerelease unless requested
- Primary constructors for injected dependencies
- Library code: `ConfigureAwait(false)` on every `await`; app code: optional
- **Aspire**: only when `detect-techstack` reports `frameworks: ["aspire"]`, load `dotnet-aspire`

## Design

Before a change that adds a project, a type, a dependency or an endpoint, or that touches EF Core, read `references/design.md`; it builds on `implementation` `references/design.md`, which it does not repeat.

## Minimal APIs

Follow the endpoint structure of the project. When there is none yet, group routes with `MapGroup` in an extension method.

- Handlers return `TypedResults`, not `Results.Ok(...)`; OpenAPI metadata (`.WithSummary()`, `.ProducesProblem()`)

## Review rules

- No `.Result`, `.Wait()`, or `async void` (except event handlers)
- Nullable reference types respected
- `CancellationToken` propagated through async call chains
- The rules of `references/design.md` (read it): a break the diff adds is 🟡, and 🔴 where it breaks a layer the project states
