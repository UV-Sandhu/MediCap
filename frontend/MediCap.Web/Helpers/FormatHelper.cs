using System.Globalization;

namespace MediCap.Web.Helpers;

public static class FormatHelper
{
    private static readonly CultureInfo Invariant = CultureInfo.InvariantCulture;

    public static string FormatNumber(long value)
        => value.ToString("#,##0", Invariant);

    public static string FormatNumber(int value)
        => value.ToString("#,##0", Invariant);

    public static string FormatDate(string? isoOrDate)
    {
        if (!TryParseDate(isoOrDate, out var dt))
        {
            return "—";
        }
        return dt.ToString("d MMM yyyy", Invariant);
    }

    public static string FormatTime(string? iso)
    {
        if (!TryParseDateTime(iso, out var dt))
        {
            return "—";
        }
        return dt.ToLocalTime().ToString("h:mm tt", Invariant);
    }

    public static string FormatDateTime(string? iso)
    {
        if (!TryParseDateTime(iso, out var dt))
        {
            return "—";
        }
        var local = dt.ToLocalTime();
        return $"{local.ToString("d MMM yyyy", Invariant)}, {local.ToString("h:mm tt", Invariant)}";
    }

    public static string FormatRelative(string? iso)
    {
        if (!TryParseDateTime(iso, out var dt))
        {
            return "—";
        }

        var diff = DateTimeOffset.UtcNow - dt.ToUniversalTime();
        var seconds = Math.Max(0, (int)diff.TotalSeconds);
        if (seconds < 60) return "Just now";
        var mins = seconds / 60;
        if (mins < 60) return $"{mins} min ago";
        var hrs = mins / 60;
        if (hrs < 24) return hrs == 1 ? "1 hr ago" : $"{hrs} hr ago";
        var days = hrs / 24;
        return days == 1 ? "1 day ago" : $"{days} days ago";
    }

    public static string FormatEta(string? iso)
    {
        if (string.IsNullOrWhiteSpace(iso))
        {
            return "Pending";
        }
        if (!TryParseDateTime(iso, out var dt))
        {
            return "Pending";
        }

        var local = dt.ToLocalTime();
        var today = DateTime.Now.Date;
        if (local.Date == today) return local.ToString("h:mm tt", Invariant);
        if (local.Date == today.AddDays(1)) return $"Tomorrow {local.ToString("h:mm tt", Invariant)}";
        return local.ToString("d MMM, h:mm tt", Invariant);
    }

    public static string FormatExpiry(int daysToExpiry)
    {
        if (daysToExpiry < 0) return $"Expired {Math.Abs(daysToExpiry)}d ago";
        if (daysToExpiry == 0) return "Expires today";
        if (daysToExpiry == 1) return "Expires tomorrow";
        return $"In {daysToExpiry} days";
    }

    public static string FormatDuration(double minutes)
    {
        if (double.IsNaN(minutes) || minutes < 0) return "—";
        var total = (int)Math.Round(minutes);
        var hrs = total / 60;
        var mins = total % 60;
        if (hrs <= 0) return $"{mins}m";
        if (mins == 0) return $"{hrs}h";
        return $"{hrs}h {mins}m";
    }

    public static string FormatTemp(double? tempC)
        => tempC.HasValue ? $"{tempC.Value.ToString("0.0", Invariant)} °C" : "—";

    public static string FormatKm(double? km)
        => km.HasValue ? $"{km.Value.ToString("#,##0.0", Invariant)} km" : "—";

    private static bool TryParseDate(string? raw, out DateTime dt)
    {
        dt = default;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        return DateTime.TryParse(raw, Invariant, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out dt);
    }

    private static bool TryParseDateTime(string? raw, out DateTimeOffset dto)
    {
        dto = default;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        return DateTimeOffset.TryParse(raw, Invariant, DateTimeStyles.AssumeUniversal, out dto);
    }
}
