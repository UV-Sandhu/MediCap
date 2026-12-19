using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace MediCap.Web.Controllers;

[Authorize]
public sealed class TransfersController : Controller
{
    [HttpGet("/transfers")]
    public IActionResult Index() => View();

    [HttpGet("/transfers/new")]
    public IActionResult New() => View();

    [HttpGet("/transfers/{id}")]
    public IActionResult Detail(string id)
    {
        ViewData["TransferId"] = id;
        return View();
    }
}
