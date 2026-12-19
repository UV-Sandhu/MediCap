using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace MediCap.Web.Controllers;

[Authorize]
public sealed class InventoryController : Controller
{
    [HttpGet("/inventory")]
    public IActionResult Index() => View();
}
