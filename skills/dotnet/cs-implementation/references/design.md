# Design rules for C#

Loaded by `SKILL.md` `## Design`. They add to `implementation` `references/design.md`; its order when rules collide applies.

## Border and cut

- A type is `internal` unless another project needs it (`internal sealed class OrderRepository`, registered by an extension method of its own project); `InternalsVisibleTo` serves tests.
- The domain project has no `PackageReference`, `FrameworkReference` or `using` of EF Core, ASP.NET Core or a client library; `<App>.Infrastructure` references it and holds the mapping and the repositories.
- Code of one use case stands together (`Orders/Cancel/CancelOrderHandler.cs` next to its request and validator), not in a folder per technical kind (`Services/`, `Helpers/`).
- An endpoint or controller calls a handler and maps its answer (`TypedResults.Conflict()`); it calls no repository. The rule is a method of the domain type that takes values, the time included, and returns a value (`order.Cancel(now)`).
- Unit tests call that method directly and cover the cases of the rule, without a database or a host, also in a project whose tests all start one. Integration tests are clearly fewer and do not repeat these cases.
- More than about five constructor parameters: split the class; a parameter object only hides it.

## Database

For new and changed code; an existing project is not rebuilt for it, and one whose `AGENTS.md` or ADR says otherwise keeps its way.

- **One repository per aggregate** (`IOrderRepository`), declared with the domain or the use case, implemented with EF Core in infrastructure. Its methods are named for what the use case needs and return domain objects or read models. The `DbContext` implements `IUnitOfWork` (`SaveChangesAsync`), which the handler calls once to save the changes of all repositories together.

  ```csharp
  internal sealed class CancelOrderHandler(IOrderRepository orders, IUnitOfWork unitOfWork, TimeProvider time)
  {
      public async Task<bool> HandleAsync(int id, CancellationToken cancellationToken = default)
      {
          if (await orders.FindAsync(id, cancellationToken) is not { } order || !order.Cancel(time.GetUtcNow())) return false;
          await unitOfWork.SaveChangesAsync(cancellationToken);
          return true;
      }
  }
  ```

- **Not wanted:** an `IRepository<T>` of your own, `IQueryable` or `DbSet` in the interface, `SaveChanges` inside a repository method.
- **A read that only shows data** may use its own query interface that returns read models (`IOrderOverviewQuery`).
- **Ardalis.Specification is an option** for an aggregate whose repository would get a new method with every query; with few queries, named methods and no library. Never add the package by yourself: a new dependency is a decision of the plan.
  - A query is a named class (`OrdersDueForReminderSpec`) that the repository takes; the read interface of the library (`IReadRepositoryBase<T>`) is fine. It lives with the use case or the domain, which may reference `Ardalis.Specification`, never `Ardalis.Specification.EntityFrameworkCore`.
  - Its filter is unit tested in memory (`Evaluate`, `IsSatisfiedBy`); that EF Core translates it, by a test of the repository on the real database.
  - `RepositoryBase<T>` of the library calls `SaveChanges` in every `Add`, `Update` and `Delete`: only for a flow that changes one aggregate. A flow that changes more than one aggregate uses a repository without that (own class, `db.Orders.WithSpecification(spec)`), and `IUnitOfWork` saves.

## A check that holds it

Only for a repository that wants one; this skill installs nothing by itself.

- Architecture tests with ArchUnitNET (`TngTech.ArchUnitNET`) or NetArchTest (`NetArchTest.Rules`): one test per forbidden reference between layers.
- Analyzers CA1502 (cyclomatic complexity) and CA1506 (class coupling). Both are off by default: severity in `.editorconfig`, limits in a `CodeMetricsConfig.txt` added as `AdditionalFiles`.
