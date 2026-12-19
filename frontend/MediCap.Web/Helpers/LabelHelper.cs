namespace MediCap.Web.Helpers;

public static class LabelHelper
{
    public static string AlertTitle(string? alertType) => alertType switch
    {
        "Temperature_Deviation" => "Temperature breach",
        "Low_Stock" => "Low stock",
        "Near_Expiry" => "Near expiry",
        "Pending_Transfer" => "Pending transfer",
        _ => string.IsNullOrWhiteSpace(alertType) ? "Alert" : alertType.Replace('_', ' ')
    };

    public static string ShortStation(string? name)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            return string.Empty;
        }

        var idx = name.IndexOf('-');
        return idx > 0 ? name[..idx].Trim() : name.Trim();
    }

    public static string StockStatusLabel(string? status) => status switch
    {
        "NearExpiry" => "Near expiry",
        "OK" => "OK",
        "Low" => "Low",
        "Expired" => "Expired",
        "Quarantined" => "Quarantined",
        "Damaged" => "Damaged",
        _ => string.IsNullOrWhiteSpace(status) ? "Unknown" : status
    };

    public static string RoleLabel(string? role, string? stationName)
    {
        if (string.Equals(role, "Admin", StringComparison.OrdinalIgnoreCase))
        {
            return "Master Control";
        }

        var shortName = ShortStation(stationName);
        return string.IsNullOrWhiteSpace(shortName) ? "Operator" : $"{shortName} Operator";
    }
}
