namespace MediCap.Web.Models.Api;

public sealed record DashboardScopeDto(
    int? StationId,
    string Label);

public sealed record TransferSummaryDto(
    int TransferId,
    string Code,
    int SourceStationId,
    string SourceStationName,
    int DestinationStationId,
    string DestinationStationName,
    string Status,
    string? Direction,
    string RequestedAt,
    string? DispatchedAt,
    string? ReceivedAt,
    int? ShipmentId,
    string? EtaAt,
    int ItemCount,
    int TotalUnits);

public sealed record AlertDto(
    int AlertId,
    string AlertType,
    string Severity,
    string Message,
    int? StationId,
    string? StationName,
    int? BatchId,
    int? TransferId,
    int? ShipmentId,
    bool IsAcknowledged,
    string CreatedAt);

public sealed record DashboardSummaryDto(
    DashboardScopeDto Scope,
    int MedicineTypes,
    int UnitsAvailable,
    int LowStockItems,
    int NearExpiryBatches,
    int NearExpiryDays,
    int ActiveTransferCount,
    List<TransferSummaryDto> ActiveTransfers,
    int OpenAlertCount,
    List<AlertDto> CriticalAlerts,
    string GeneratedAt);
