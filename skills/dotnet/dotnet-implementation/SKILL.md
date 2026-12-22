---
name: dotnet-implementation
description: 'C#/.NET implementation and test rules extending `implementation`. Use when writing or changing C# code.'
metadata:
  requires: implementation
---

The official `dotnet` plugin skills (dependency `dotnet/skills`) cover general C#/.NET style. Only project conventions follow.

## Conventions

- `dotnet build` with Central Package Management; nullable enabled
- Naming: `_camelCase` fields; files `{ClassName}.cs`
- File-scoped namespaces; global usings for `System.*` in one file
- DI: constructor injection only, prefer primary constructors
- `record` types for DTOs, `init` setters for models
- Solution: code in `src/`, versions in `Directory.Packages.props`
- Library code: `ConfigureAwait(false)` on every `await`; app code: optional
- I/O methods accept `CancellationToken cancellationToken = default` and pass it through
- Logging: `ILogger<T>` with structured templates, never `Console.WriteLine`
- XML docs on public API; `<summary>` is one sentence starting with a third-person verb
- Upgrades: bump versions centrally in `Directory.Build.props` / `Directory.Packages.props`; no prerelease unless requested; build and test after each step
- **Aspire**: only when `detect-techstack` reports `frameworks: ["aspire"]`, load `dotnet-aspire`

## Format

Run after green tests, before the commit: `pwsh <implementation dir>/scripts/Format-Changed.ps1 -Language dotnet` (`-Check` for the check commands; not-configured, override: references/format.md of `implementation`); `<implementation dir>` is the folder of the shared skill `implementation`, not of this skill: `../implementation` from this skill's folder, `../../shared/implementation` in a checkout of the skills repository

## EF Core

- Fluent API in `IEntityTypeConfiguration<T>`, not data annotations
- Always configure string max length
- Never edit a generated migration; add a new one

## Tests

Runner, layout, naming, structure and mocking live in `dotnet-test`.

## Gate

`just check-changed`, once when done: `../../shared/implementation/references/gate.md`.

## Review rules

- 🔴 Lint run (`Format-Changed.ps1 -Lint -Language dotnet` of the shared skill `implementation`, see `## Format`; analyzer) exits non-zero: error-level findings; 🟡 warning-level findings
- No `.Result`, `.Wait()`, or `async void` (except event handlers)
- `CancellationToken` propagated through async call chains
- Nullable reference types respected; no swallowed exceptions
- `record` for DTOs; dependencies injected via interfaces
- Tests follow `dotnet-test` conventions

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

- Typed request/response records; OpenAPI metadata (`.WithSummary()`, `.Produces<T>()`, `.ProducesProblem()`)
- Return `TypedResults`, not `Results.Ok(...)`; validate input (FluentValidation or Data Annotations)
