using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace MediCap.Web.Controllers;

[Authorize]
public sealed class DashboardController : Controller
{
    [HttpGet("/dashboard")]
    public IActionResult Index() => View();
}
