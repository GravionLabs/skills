namespace Shop.Domain.Orders;

public sealed class Order
{
    public int Id { get; init; }
    public required Customer Customer { get; init; }
    public required decimal Total { get; init; }
    public DateTimeOffset? DeliveredAt { get; set; }
}

public sealed class Customer
{
    public required string Id { get; init; }
    public bool IsGold { get; init; }
}
