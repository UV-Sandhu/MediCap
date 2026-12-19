namespace MediCap.Web.Mocks.Fixtures;

public sealed record MockBatchRecord(
    int BatchId,
    int MedicineId,
    string BatchNumber,
    DateOnly ManufacturingDate,
    DateOnly ExpiryDate);

public sealed record MockInventoryRecord(
    int InventoryId,
    int StationId,
    int BatchId,
    string ConditionStatus,
    int Quantity,
    int ReservedQuantity);

public sealed record MockMinStockRecord(
    int StationId,
    int MedicineId,
    int MinimumStock);

public sealed record MockShipmentStopRecord(
    int ShipmentId,
    int Sequence,
    int StationId,
    string? PlannedArrivalIso,
    string StopStatus);

public sealed record MockTransferRecord(
    int TransferId,
    int SourceStationId,
    int DestinationStationId,
    int? ShipmentId,
    int RequestedBy,
    int? ApprovedBy,
    string Status,
    string RequestedAt,
    string? DispatchedAt,
    string? ReceivedAt,
    int ItemCount,
    int TotalUnits);

public static class TransferFixtures
{
    public static List<MockBatchRecord> CreateBatches()
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        return new List<MockBatchRecord>
        {
            new(1, 1, "PCM-2501", today.AddDays(-280), today.AddDays(105)),
            new(2, 1, "PCM-2402", today.AddDays(-650), today.AddDays(-14)), // Expired
            new(3, 2, "AMX-2509", today.AddDays(-240), today.AddDays(295)),
            new(4, 3, "INS-2606", today.AddDays(-160), today.AddDays(195)),
            new(5, 3, "INS-2512", today.AddDays(-340), today.AddDays(21)),  // NearExpiry (<=30d)
            new(6, 4, "HBV-2607", today.AddDays(-130), today.AddDays(595)),
            new(7, 5, "MMR-2605", today.AddDays(-190), today.AddDays(350)),
            new(8, 6, "MRN-2608", today.AddDays(-90), today.AddDays(92)),
            new(9, 7, "OXY-2604", today.AddDays(-220), today.AddDays(140)),
            new(10, 8, "ORS-2603", today.AddDays(-250), today.AddDays(470)),
            new(11, 9, "RAT-2602", today.AddDays(-280), today.AddDays(260)),
            new(12, 10, "TTX-2606", today.AddDays(-150), today.AddDays(395))
        };
    }

    public static List<MockInventoryRecord> CreateInventory()
    {
        // Exact 30 rows from database/seed.sql
        return new List<MockInventoryRecord>
        {
            new(1, 1, 1, "Usable", 500, 0),
            new(2, 1, 3, "Usable", 300, 50),
            new(3, 1, 4, "Usable", 120, 20),
            new(4, 1, 6, "Usable", 200, 30),
            new(5, 1, 8, "Usable", 60, 0),
            new(6, 1, 11, "Usable", 80, 0),
            new(7, 1, 12, "Usable", 150, 0),
            new(8, 1, 7, "Usable", 20, 0),
            new(9, 2, 1, "Usable", 150, 0),
            new(10, 2, 2, "Usable", 40, 0),
            new(11, 2, 4, "Usable", 30, 0),
            new(12, 2, 5, "Usable", 25, 0),
            new(13, 2, 7, "Usable", 90, 0),
            new(14, 2, 9, "Usable", 12, 0),
            new(15, 3, 1, "Usable", 20, 0),
            new(16, 3, 3, "Usable", 80, 0),
            new(17, 3, 6, "Usable", 45, 0),
            new(18, 3, 6, "Quarantined", 5, 0),
            new(19, 3, 10, "Usable", 400, 0),
            new(20, 4, 4, "Usable", 70, 0),
            new(21, 4, 5, "Usable", 10, 0),
            new(22, 4, 5, "Damaged", 4, 0),
            new(23, 4, 7, "Usable", 40, 0),
            new(24, 4, 8, "Usable", 25, 0),
            new(25, 4, 11, "Usable", 30, 0),
            new(26, 4, 12, "Usable", 40, 0),
            new(27, 5, 3, "Usable", 10, 0),
            new(28, 5, 10, "Usable", 120, 0),
            new(29, 5, 6, "Usable", 30, 0),
            new(30, 5, 9, "Quarantined", 5, 0)
        };
    }

    public static List<MockMinStockRecord> CreateMinStockSettings()
    {
        // Exact 18 rows from database/seed.sql
        return new List<MockMinStockRecord>
        {
            new(1, 1, 100), new(1, 2, 100), new(1, 3, 50), new(1, 4, 40),
            new(2, 1, 50), new(2, 3, 20), new(2, 5, 40), new(2, 7, 20),
            new(3, 1, 50), new(3, 2, 30), new(3, 4, 20), new(3, 8, 100),
            new(4, 3, 30), new(4, 5, 30), new(4, 6, 20),
            new(5, 2, 30), new(5, 4, 20), new(5, 8, 60)
        };
    }

    public static List<MockShipmentStopRecord> CreateShipmentStops()
    {
        var now = DateTimeOffset.UtcNow;
        var tomorrow10 = new DateTimeOffset(now.UtcDateTime.Date.AddDays(1).AddHours(4).AddMinutes(30), TimeSpan.Zero);

        return new List<MockShipmentStopRecord>
        {
            new(1, 1, 1, now.AddMinutes(-45).ToString("o"), "Completed"),
            new(1, 2, 2, now.AddMinutes(95).ToString("o"), "Pending"),
            new(1, 3, 3, now.AddMinutes(280).ToString("o"), "Pending"),
            new(2, 1, 4, now.AddDays(-5).ToString("o"), "Completed"),
            new(2, 2, 1, now.AddDays(-5).AddHours(5).ToString("o"), "Completed"),
            new(3, 1, 1, tomorrow10.AddHours(-4).ToString("o"), "Pending"),
            new(3, 2, 4, tomorrow10.ToString("o"), "Pending")
        };
    }

    public static List<MockTransferRecord> CreateTransfers()
    {
        var now = DateTimeOffset.UtcNow;
        return new List<MockTransferRecord>
        {
            new(1, 1, 2, 1, 2, 2, "In Transit", now.AddHours(-6).ToString("o"), now.AddMinutes(-45).ToString("o"), null, 1, 20),
            new(2, 1, 3, 1, 2, 2, "In Transit", now.AddHours(-5).ToString("o"), now.AddMinutes(-45).ToString("o"), null, 2, 80),
            new(3, 4, 1, 2, 5, 5, "Received", now.AddDays(-6).ToString("o"), now.AddDays(-5).ToString("o"), now.AddDays(-5).AddHours(5).ToString("o"), 1, 20),
            new(4, 1, 5, null, 2, null, "Requested", now.AddMinutes(-25).ToString("o"), null, null, 1, 100),
            new(5, 1, 4, 3, 2, 2, "Approved", now.AddHours(-2).ToString("o"), null, null, 1, 20),
            new(6, 2, 3, null, 3, null, "Cancelled", now.AddDays(-4).ToString("o"), null, null, 1, 30)
        };
    }
}
