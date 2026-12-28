---
name: cs-implementation
description: 'C#/.NET implementation and test rules extending `implementation`. Use when writing or changing C# code.'
metadata:
  requires: implementation
---

The official `dotnet` plugin skills (dependency `dotnet/skills`) cover general C#/.NET style. Only project conventions follow.

## Conventions

- Code in `src/`; Central Package Management, versions only in `Directory.Packages.props`; no prerelease unless requested
- Nullable enabled; global usings for `System.*` in one file; primary constructors for injected dependencies
- Library code: `ConfigureAwait(false)` on every `await`; app code: optional
- XML docs on public API; `<summary>` is one sentence starting with a third-person verb
- **Aspire**: only when `detect-techstack` reports `frameworks: ["aspire"]`, load `dotnet-aspire`

## Design

Before a change that adds a project, a type, a dependency or an endpoint, read `references/design.md`; it builds on `implementation` `references/design.md`, which it does not repeat.

## EF Core

- Fluent API in `IEntityTypeConfiguration<T>`, not data annotations
- Always configure string max length
- Never edit a generated migration; add a new one

## Minimal APIs

Follow the endpoint structure of the project. When there is none yet, group routes with `MapGroup` in an extension method:

```csharp
public static IEndpointRouteBuilder Map<Feature>Endpoints(this IEndpointRouteBuilder app)
{
    var group = app.MapGroup("/api/<feature>").WithTags("<Feature>");
    group.MapGet("/", Handle).WithName("<Name>");
    return app;
}
```

- Handlers return `TypedResults`, not `Results.Ok(...)`; OpenAPI metadata (`.WithSummary()`, `.ProducesProblem()`)

## Review rules

- No `.Result`, `.Wait()`, or `async void` (except event handlers)
- `CancellationToken` propagated through async call chains
- Nullable reference types respected
- `record` for DTOs; dependencies injected through the constructor
- Tests follow `cs-test` conventions
- A reference from the domain to infrastructure (EF Core, ASP.NET Core, a client library): 🔴 where the project states the layers, else 🟡
- A business rule in an endpoint or controller: 🔴 where the project states the layers, else 🟡
- 🟡 A generic repository around `DbContext` without a reason
- 🟡 `DbContext` used directly in a new handler or endpoint (repositories: `references/design.md`)
