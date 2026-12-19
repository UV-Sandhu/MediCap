using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace MediCap.Web.Controllers;

[Authorize(Roles = "Admin")]
public sealed class UsersController : Controller
{
    [HttpGet("/users")]
    public IActionResult Index() => View();
}
