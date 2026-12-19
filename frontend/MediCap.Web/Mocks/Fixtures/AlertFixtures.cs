using MediCap.Web.Models.Api;

namespace MediCap.Web.Mocks.Fixtures;

public static class AlertFixtures
{
    public static List<AlertDto> CreateAlerts(IReadOnlyList<StationDto> stations)
    {
        string? StationName(int? sid) => sid is int id
            ? stations.FirstOrDefault(s => s.StationId == id)?.StationName
            : null;

        var now = DateTimeOffset.UtcNow;

        // Exact 7 alerts from database/seed.sql with live relative timestamps
        return new List<AlertDto>
        {
            new(1, "Low_Stock", "Warning",
                "Oxytocin Injection at Station B: 12 units, minimum is 20",
                2, StationName(2), 9, null, null, false, now.AddHours(-3).ToString("o")),
            new(2, "Low_Stock", "Warning",
                "Paracetamol 500mg at Station C: 20 units, minimum is 50",
                3, StationName(3), 1, null, null, false, now.AddHours(-5).ToString("o")),
            new(3, "Near_Expiry", "Warning",
                "Insulin Glargine batch INS-2512 at Station B expires in 21 days",
                2, StationName(2), 5, null, null, false, now.AddHours(-4).ToString("o")),
            new(4, "Near_Expiry", "Critical",
                "Paracetamol batch PCM-2402 at Station B has EXPIRED",
                2, StationName(2), 2, null, null, false, now.AddHours(-2).ToString("o")),
            new(5, "Pending_Transfer", "Info",
                "Transfer TR-1004 (Station A to Station E) is waiting for approval",
                1, StationName(1), null, 4, null, false, now.AddMinutes(-25).ToString("o")),
            new(6, "Temperature_Deviation", "Critical",
                "Insulin batch INS-2512 at Station B read 9.4 °C (allowed 2.0 to 8.0 °C)",
                2, StationName(2), 5, null, null, false, now.AddMinutes(-18).ToString("o")),
            new(7, "Temperature_Deviation", "Critical",
                "Shipment 1 ambient reading 31.2 °C is above the refrigerated range 2.0 to 8.0 °C",
                null, null, 4, null, 1, false, now.AddMinutes(-2).ToString("o"))
        };
    }
}
