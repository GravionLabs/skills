---
name: cs-test
description: >
  .NET / C# test rules using NUnit with NSubstitute and Shouldly (structure, mocking,
  assertions). Use when writing or running tests in a .NET project.
---

## Test Runner

Defaults below; override: `implementation`.

- **Framework**: NUnit · **Mocking**: NSubstitute or a hand-written fake · **Assertions**: Shouldly
- **Targeted run** (per commit): `dotnet test --filter "FullyQualifiedName~<Name>"` for the test classes of the changed code (`--no-build` after an own build); unknown mapping: the unit group (`--filter "TestCategory=UnitTest"`)

## Conventions

- `{ClassName}Tests.cs` in the project `test/<Project>.Tests`, mirroring `src/`; method names follow the tests of the project
- Every test has a category, the filters depend on it: `[Category("UnitTest")]`, `[Category("IntegrationTest")]`, or `[Category("ManualTest")]` + `[Explicit]`
- A handler is a `UnitTest` with its repositories and `IUnitOfWork` replaced (`cs-implementation` `references/design.md`)
- A repository is an `IntegrationTest` on the database engine of production. No EF Core in-memory provider and no substituted `DbSet`: they prove no query and no transaction
