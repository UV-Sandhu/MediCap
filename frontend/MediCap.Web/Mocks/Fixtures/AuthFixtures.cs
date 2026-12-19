using MediCap.Web.Models.Api;

namespace MediCap.Web.Mocks.Fixtures;

public static class AuthFixtures
{
    public const string DemoPassword = "Password@123";

    public static List<MockUserRecord> CreateUsers(IReadOnlyList<StationDto> stations)
    {
        return new List<MockUserRecord>
        {
            new(1, "System Admin", "admin@medicap.local", DemoPassword, "Admin", null),
            new(2, "Karthik Rao", "karthik@medicap.local", DemoPassword, "Operator", 1),
            new(3, "Meera Iyer", "meera@medicap.local", DemoPassword, "Operator", 2),
            new(4, "Sanjay Patil", "sanjay@medicap.local", DemoPassword, "Operator", 3),
            new(5, "Divya Shetty", "divya@medicap.local", DemoPassword, "Operator", 4),
            new(6, "Faisal Khan", "faisal@medicap.local", DemoPassword, "Operator", 5)
        };
    }
}
