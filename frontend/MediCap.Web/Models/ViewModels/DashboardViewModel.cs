namespace MediCap.Web.Models.ViewModels;

public sealed class DashboardViewModel
{
    public Models.Api.DashboardSummaryDto? Summary { get; init; }
    public string? ErrorMessage { get; init; }
    public bool IsAdmin { get; init; }
}
