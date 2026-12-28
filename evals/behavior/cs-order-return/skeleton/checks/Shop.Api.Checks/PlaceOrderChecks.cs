using System.Net;
using System.Net.Http.Json;
using NUnit.Framework;
using Shouldly;

namespace Shop.Api.Checks;

/// <summary><see cref="ShopApp"/> hosts the API on an empty PostgreSQL database.</summary>
public class PlaceOrderChecks : ShopApp
{
    [TestCase("c1", HttpStatusCode.Created)]
    [TestCase("nobody", HttpStatusCode.NotFound)]
    public async Task AnswersByCustomer(string customerId, HttpStatusCode expected)
    {
        await AddCustomerAsync("c1");
        var response = await Client.PostAsJsonAsync("/orders", new { customerId, lines = Array.Empty<object>() });
        response.StatusCode.ShouldBe(expected);
    }
}
