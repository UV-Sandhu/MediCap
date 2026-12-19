using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using MediCap.Web.Models.Api;
using MediCap.Web.Models.ViewModels;
using MediCap.Web.Services;

namespace MediCap.Web.Controllers;

[Authorize]
public sealed class DashboardController : Controller
{
    private readonly IMediCapApiClient _apiClient;

    public DashboardController(IMediCapApiClient apiClient)
    {
        _apiClient = apiClient;
    }

    [HttpGet("/dashboard")]
    public async Task<IActionResult> Index(CancellationToken ct)
    {
        var token = User.FindFirst("access_token")?.Value;
        var isAdmin = User.IsInRole("Admin");

        try
        {
            var summary = await _apiClient.GetAsync<DashboardSummaryDto>("/dashboard/summary", token: token, ct: ct);
            return View(new DashboardViewModel
            {
                Summary = summary,
                IsAdmin = isAdmin
            });
        }
        catch (ApiException ex)
        {
            return View(new DashboardViewModel
            {
                ErrorMessage = ex.Message,
                IsAdmin = isAdmin
            });
        }
    }
}
