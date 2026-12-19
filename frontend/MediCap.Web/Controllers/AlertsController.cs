using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace MediCap.Web.Controllers;

[Authorize]
public sealed class AlertsController : Controller
{
    [HttpGet("/alerts")]
    public IActionResult Index() => View();
}
