using MediCap.Web.Models.Api;

namespace MediCap.Web.Mocks.Handlers;

public static class HealthHandlers
{
    public static void Register(MockRouter router)
    {
        router.Add("GET", @"^/health$", _ =>
        {
            var payload = new HealthDto(
                Status: "ok",
                Db: "up",
                Time: DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"),
                SimRunning: true);
            return new MockResult(200, payload);
        });
    }
}
