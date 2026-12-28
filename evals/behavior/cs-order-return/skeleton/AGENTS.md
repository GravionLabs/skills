# Shop

- .NET 10 service with minimal APIs, EF Core and a PostgreSQL database. NUnit, NSubstitute and Shouldly are installed.
- `src/Shop.Domain` holds the entities, `src/Shop.Infrastructure` the `ShopDbContext`, `src/Shop.Api` the endpoints. `Shop.Infrastructure` references `Shop.Domain`, `Shop.Api` references both.
- `dotnet run --project checks` starts PostgreSQL in a container and runs every class in `checks/`.
- `ShopApp`, the base class of every check, comes from a package of the team: it hosts the API on an empty PostgreSQL database and has `Client` (an `HttpClient`), `AddCustomerAsync(id, isGold)` and `WithDbAsync(Func<ShopDbContext, Task>)`.
