using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace MediCap.Web.Controllers;

[Authorize]
public sealed class KitController : Controller
{
    [HttpGet("/kit")]
    public IActionResult Index() => View();
}
