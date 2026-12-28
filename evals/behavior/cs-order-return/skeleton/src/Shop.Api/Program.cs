using Microsoft.EntityFrameworkCore;
using Shop.Domain.Orders;
using Shop.Infrastructure;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddDbContext<ShopDbContext>(o => o.UseNpgsql(builder.Configuration.GetConnectionString("Shop")));
var app = builder.Build();

app.MapPost("/orders", async (PlaceOrder request, ShopDbContext db) =>
{
    var customer = await db.Customers.FindAsync(request.CustomerId);
    if (customer is null) return Results.NotFound();
    var order = new Order { Customer = customer, Total = request.Lines.Sum(l => l.Quantity * l.Price) };
    db.Orders.Add(order);
    await db.SaveChangesAsync();
    return Results.Created($"/orders/{order.Id}", new { order.Id, order.Total });
});

app.Run();

public record PlaceOrder(string CustomerId, List<OrderLine> Lines);
public record OrderLine(string Sku, int Quantity, decimal Price);
public partial class Program;
