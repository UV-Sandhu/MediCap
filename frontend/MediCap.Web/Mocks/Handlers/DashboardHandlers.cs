using MediCap.Web.Models.Api;

namespace MediCap.Web.Mocks.Handlers;

public static class DashboardHandlers
{
    private static readonly HashSet<string> ActiveStatuses = new(StringComparer.OrdinalIgnoreCase)
    {
        "Requested", "Approved", "Dispatched", "In Transit"
    };

    public static void Register(MockRouter router)
    {
        router.Add("GET", @"^/alerts/count$", req =>
        {
            var scopedStationId = req.ResolveStationScope(req.Query.TryGetValue("stationId", out var s) ? s : null);

            lock (req.Store.Gate)
            {
                var openAlerts = FilterAlertsForScope(req.Store, scopedStationId)
                    .Where(a => !a.IsAcknowledged)
                    .ToList();
                var criticalCount = openAlerts.Count(a => a.Severity.Equals("Critical", StringComparison.OrdinalIgnoreCase));
                return new MockResult(200, new AlertCountDto(openAlerts.Count, criticalCount));
            }
        });

        router.Add("GET", @"^/dashboard/summary$", req =>
        {
            var requestedRaw = req.Query.TryGetValue("stationId", out var s) ? s : null;
            var scopedStationId = req.ResolveStationScope(requestedRaw);
            var today = DateOnly.FromDateTime(DateTime.UtcNow);

            lock (req.Store.Gate)
            {
                var batchMap = req.Store.Batches.ToDictionary(b => b.BatchId);
                var scopedInv = scopedStationId.HasValue
                    ? req.Store.Inventory.Where(i => i.StationId == scopedStationId.Value).ToList()
                    : req.Store.Inventory.ToList();

                int UsableAvailable(Fixtures.MockInventoryRecord row)
                {
                    if (!row.ConditionStatus.Equals("Usable", StringComparison.OrdinalIgnoreCase))
                        return 0;
                    var batch = batchMap[row.BatchId];
                    if (batch.ExpiryDate < today)
                        return 0;
                    return Math.Max(0, row.Quantity - row.ReservedQuantity);
                }

                var unitsAvailable = scopedInv.Sum(UsableAvailable);

                var medicineTypes = scopedInv
                    .Where(row => UsableAvailable(row) > 0)
                    .Select(row => batchMap[row.BatchId].MedicineId)
                    .Distinct()
                    .Count();

                var scopedSettings = scopedStationId.HasValue
                    ? req.Store.MinStockSettings.Where(ms => ms.StationId == scopedStationId.Value)
                    : req.Store.MinStockSettings;

                var lowStockItems = scopedSettings.Count(ms =>
                {
                    var totalUsableForMed = req.Store.Inventory
                        .Where(row => row.StationId == ms.StationId && batchMap[row.BatchId].MedicineId == ms.MedicineId)
                        .Sum(UsableAvailable);
                    return totalUsableForMed < ms.MinimumStock;
                });

                var nearExpiryBatches = scopedInv
                    .Where(row => UsableAvailable(row) > 0)
                    .Select(row => batchMap[row.BatchId])
                    .Where(b =>
                    {
                        var days = b.ExpiryDate.DayNumber - today.DayNumber;
                        return days >= 0 && days <= MockStore.NearExpiryDays;
                    })
                    .Select(b => b.BatchId)
                    .Distinct()
                    .Count();

                var activeTransferQuery = req.Store.Transfers
                    .Where(t => ActiveStatuses.Contains(t.Status));

                if (scopedStationId.HasValue)
                {
                    activeTransferQuery = activeTransferQuery.Where(t =>
                        t.SourceStationId == scopedStationId.Value ||
                        t.DestinationStationId == scopedStationId.Value);
                }

                var activeList = activeTransferQuery
                    .OrderByDescending(t => DateTimeOffset.Parse(t.RequestedAt))
                    .ToList();

                var activeSummaries = activeList.Take(5).Select(t =>
                {
                    string? direction = null;
                    if (scopedStationId.HasValue)
                    {
                        direction = t.DestinationStationId == scopedStationId.Value ? "Inbound" : "Outbound";
                    }

                    string? etaAt = null;
                    if (t.ShipmentId is int shId)
                    {
                        etaAt = req.Store.ShipmentStops
                            .FirstOrDefault(st => st.ShipmentId == shId && st.StationId == t.DestinationStationId)
                            ?.PlannedArrivalIso;
                    }

                    return new TransferSummaryDto(
                        t.TransferId,
                        $"TR-{1000 + t.TransferId}",
                        t.SourceStationId,
                        req.Store.StationName(t.SourceStationId),
                        t.DestinationStationId,
                        req.Store.StationName(t.DestinationStationId),
                        t.Status,
                        direction,
                        t.RequestedAt,
                        t.DispatchedAt,
                        t.ReceivedAt,
                        t.ShipmentId,
                        etaAt,
                        t.ItemCount,
                        t.TotalUnits);
                }).ToList();

                var openAlerts = FilterAlertsForScope(req.Store, scopedStationId)
                    .Where(a => !a.IsAcknowledged)
                    .ToList();

                var criticalAlerts = openAlerts
                    .OrderBy(a => a.Severity switch
                    {
                        "Critical" => 0,
                        "Warning" => 1,
                        _ => 2
                    })
                    .ThenByDescending(a => DateTimeOffset.Parse(a.CreatedAt))
                    .Take(4)
                    .ToList();

                var activeStationsCount = req.Store.Stations.Count(st => st.Status.Equals("Active", StringComparison.OrdinalIgnoreCase));
                var scopeLabel = scopedStationId.HasValue
                    ? req.Store.StationName(scopedStationId.Value)
                    : $"All active stations ({activeStationsCount})";

                var summary = new DashboardSummaryDto(
                    Scope: new DashboardScopeDto(scopedStationId, scopeLabel),
                    MedicineTypes: medicineTypes,
                    UnitsAvailable: unitsAvailable,
                    LowStockItems: lowStockItems,
                    NearExpiryBatches: nearExpiryBatches,
                    NearExpiryDays: MockStore.NearExpiryDays,
                    ActiveTransferCount: activeList.Count,
                    ActiveTransfers: activeSummaries,
                    OpenAlertCount: openAlerts.Count,
                    CriticalAlerts: criticalAlerts,
                    GeneratedAt: DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"));

                return new MockResult(200, summary);
            }
        });
    }

    private static IEnumerable<AlertDto> FilterAlertsForScope(MockStore store, int? scopedStationId)
    {
        if (!scopedStationId.HasValue)
        {
            return store.Alerts;
        }

        var sid = scopedStationId.Value;
        return store.Alerts.Where(a =>
            a.StationId == sid ||
            (a.ShipmentId is int shId && store.ShipmentStops.Any(st => st.ShipmentId == shId && st.StationId == sid)));
    }
}
