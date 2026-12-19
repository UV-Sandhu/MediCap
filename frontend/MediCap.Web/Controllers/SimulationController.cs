using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace MediCap.Web.Controllers;

[Authorize]
public sealed class SimulationController : Controller
{
    [HttpGet("/simulation")]
    public IActionResult Index() => View();
}
