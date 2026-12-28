# Design rules for C#

Loaded by `SKILL.md` `## Design`. They say how the rules of `implementation` `references/design.md` look in C#; its order when rules collide applies.

## Border and layers

- **The project (assembly) is the border.** A type is `internal` unless another project needs it; `InternalsVisibleTo` serves tests.
  Bad: `public class PriceRounder` used only by its own project. Good: `internal sealed class PriceRounder`.
- **References point to the domain.** It knows no EF Core, ASP.NET Core or client library: no `ProjectReference`, `PackageReference`, `FrameworkReference` or `using` of them.
  Bad: `Shop.Domain.csproj` references `Microsoft.EntityFrameworkCore`. Good: `Shop.Infrastructure` references `Shop.Domain` and holds the mapping and the repositories.

## How code is cut

- **Code of one use case stands together** (feature folder). A folder per technical kind (`Services/`, `Helpers/`, `Managers/`) is no cut.
  Bad: `Services/OrderService.cs`, `Helpers/OrderHelper.cs`. Good: `Orders/Cancel/CancelOrderHandler.cs` next to its request and validator.
- **An endpoint or controller maps** request to call to response; the rule is in a handler or the domain type.
  Bad: `if (order.Status == OrderStatus.Shipped) return TypedResults.Conflict();` in the endpoint. Good: `order.Cancel()` decides, the endpoint maps its answer.
- **More than about five constructor parameters** is a sign of a second responsibility: split the class. Bundling them into one parameter object hides the sign, it does not fix it.

## Abstractions and configuration

- **An interface needs a second implementation or a real seam to the outside** (database, network, clock, file system, another process).
  Bad: `IOrderCalculator` with the one `OrderCalculator`. Good: the class alone; `IPaymentGateway` in front of the provider's API.
- **Options, not `IConfiguration`, reach a service**; binding stays where the app is composed.
  Bad: `class Mailer(IConfiguration config)` reading `config["Smtp:Host"]`. Good: `class Mailer(IOptions<SmtpOptions> options)`.

## Database

For new and changed code; an existing project is not rebuilt for it, and one whose `AGENTS.md` or ADR says otherwise keeps its way.

- **One repository per aggregate**, declared with the domain or the use case, implemented with EF Core in infrastructure. Its methods are named for what the use case needs and return domain objects or read models. `ShopDbContext` implements `IUnitOfWork`, which saves the changes of all repositories together.

  ```csharp
  public interface IOrderRepository { Task<Order?> FindAsync(int id, CancellationToken cancellationToken = default); }
  public interface IUnitOfWork { Task<int> SaveChangesAsync(CancellationToken cancellationToken = default); }
  internal sealed class CancelOrderHandler(IOrderRepository orders, IUnitOfWork unitOfWork)
  {
      public async Task<bool> HandleAsync(int id, CancellationToken cancellationToken = default)
      {
          if (await orders.FindAsync(id, cancellationToken) is not { } order || !order.Cancel()) return false;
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
