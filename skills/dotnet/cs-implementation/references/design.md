# Design rules for C#

Loaded by `SKILL.md` `## Design`. They say how the rules of `implementation` `references/design.md` look in C#; its order when rules collide applies.

## Border and layers

- **The project (assembly) is the border.** A type is `internal` unless another project needs it; `InternalsVisibleTo` serves tests.
  Bad: `public class PriceRounder` used only by its own project. Good: `internal sealed class PriceRounder`.
- **References point to the domain.** It knows no EF Core, ASP.NET Core or client library: no `ProjectReference`, `PackageReference`, `FrameworkReference` or `using` of them.
  Bad: `Shop.Domain.csproj` references `Microsoft.EntityFrameworkCore`. Good: `Shop.Infrastructure` references `Shop.Domain` and holds the mapping.

## How code is cut

- **Code of one use case stands together** (feature folder). A folder per technical kind (`Services/`, `Helpers/`, `Managers/`) is no cut.
  Bad: `Services/OrderService.cs`, `Helpers/OrderHelper.cs`. Good: `Orders/Cancel/CancelOrderHandler.cs` next to its request and validator.
- **An endpoint or controller maps** request to call to response; the rule is in a handler or the domain type.

  ```csharp
  // Bad: the rule lives in the endpoint
  if (order.Status == OrderStatus.Shipped) return TypedResults.Conflict();
  order.Status = OrderStatus.Cancelled;

  // Good: the domain type decides, the endpoint maps the answer
  return order.Cancel() ? TypedResults.NoContent() : TypedResults.Conflict();
  ```

- **More than about five constructor parameters** is a sign of a second responsibility: split the class. Bundling them into one parameter object hides the sign, it does not fix it.

## Abstractions and configuration

- **An interface needs a second implementation or a real seam to the outside** (network, clock, file system, another process).
  Bad: `IOrderCalculator` with the one `OrderCalculator`. Good: the class alone; `IPaymentGateway` in front of the provider's API.
- **`DbContext` is already a unit of work** and `DbSet<T>` a repository: a generic repository around them needs a written reason.
  Bad: `IRepository<T>` with `GetById`, `Add`, `SaveChanges`. Good: the handler uses the `DbContext`; a named query that repeats gets its own method.
  This differs from `implementation` on purpose: LINQ translation, change tracking and the transaction of `SaveChanges` are what such a handler relies on, and an interface in front would hide them. The decision is in the domain type, so its test needs no fake; the flow around it is tested on the real database. A flow with many branches of its own may declare a small interface with only the methods it calls.
- **Options, not `IConfiguration`, reach a service**; binding stays where the app is composed.
  Bad: `class Mailer(IConfiguration config)` reading `config["Smtp:Host"]`. Good: `class Mailer(IOptions<SmtpOptions> options)`.

## A check that holds it

Only for a repository that wants one; this skill installs nothing by itself.

- Architecture tests with ArchUnitNET (`TngTech.ArchUnitNET`) or NetArchTest (`NetArchTest.Rules`): one test per forbidden reference between layers.
- Analyzers CA1502 (cyclomatic complexity) and CA1506 (class coupling). Both are off by default: severity in `.editorconfig`, limits in a `CodeMetricsConfig.txt` added as `AdditionalFiles`.
