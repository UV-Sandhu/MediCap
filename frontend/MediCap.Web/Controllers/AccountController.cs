using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using MediCap.Web.Models.Api;
using MediCap.Web.Models.ViewModels;
using MediCap.Web.Services;

namespace MediCap.Web.Controllers;

public sealed class AccountController : Controller
{
    private readonly IMediCapApiClient _apiClient;

    public AccountController(IMediCapApiClient apiClient)
    {
        _apiClient = apiClient;
    }

    [AllowAnonymous]
    [HttpGet("/")]
    public IActionResult Root() => Redirect("/dashboard");

    [AllowAnonymous]
    [HttpGet("/login")]
    public IActionResult Login(string? returnUrl = null)
    {
        if (User.Identity?.IsAuthenticated == true)
        {
            return Redirect("/dashboard");
        }

        return View(new LoginViewModel { ReturnUrl = returnUrl });
    }

    [AllowAnonymous]
    [HttpPost("/login")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Login(LoginViewModel model, CancellationToken ct)
    {
        if (!ModelState.IsValid)
        {
            model.ErrorMessage = "Please enter both your username or email and your password.";
            return View(model);
        }

        try
        {
            var login = await _apiClient.PostAsync<LoginResponse>(
                "/auth/login",
                new LoginRequest(model.Identifier.Trim(), model.Password),
                ct: ct);

            var claims = new List<Claim>
            {
                new(ClaimTypes.NameIdentifier, login.User.UserId.ToString()),
                new(ClaimTypes.Name, login.User.FullName),
                new(ClaimTypes.Email, login.User.Email),
                new(ClaimTypes.Role, login.User.Role),
                new("station_id", login.User.StationId?.ToString() ?? string.Empty),
                new("station_name", login.User.StationName ?? string.Empty),
                new("access_token", login.Token)
            };

            var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
            var principal = new ClaimsPrincipal(identity);

            await HttpContext.SignInAsync(
                CookieAuthenticationDefaults.AuthenticationScheme,
                principal,
                new AuthenticationProperties
                {
                    IsPersistent = true,
                    ExpiresUtc = DateTimeOffset.UtcNow.AddHours(8)
                });

            if (!string.IsNullOrWhiteSpace(model.ReturnUrl) && Url.IsLocalUrl(model.ReturnUrl))
            {
                return Redirect(model.ReturnUrl);
            }

            return Redirect("/dashboard");
        }
        catch (ApiException ex)
        {
            model.ErrorMessage = ex.Message;
            return View(model);
        }
    }

    [Authorize]
    [HttpPost("/logout")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Logout(CancellationToken ct)
    {
        var token = User.FindFirst("access_token")?.Value;
        try
        {
            await _apiClient.PostAsync<OkResponse>("/auth/logout", token: token, ct: ct);
        }
        catch
        {
            // Clear cookie even if API logout fails.
        }

        await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return Redirect("/login");
    }

    [AllowAnonymous]
    [HttpGet("/error/404")]
    public IActionResult NotFoundPage()
    {
        Response.StatusCode = StatusCodes.Status404NotFound;
        return View("~/Views/Shared/NotFound.cshtml");
    }

    [AllowAnonymous]
    [HttpGet("/error/500")]
    public IActionResult ServerErrorPage()
    {
        Response.StatusCode = StatusCodes.Status500InternalServerError;
        return View("~/Views/Shared/Error.cshtml", new Models.ErrorViewModel { RequestId = HttpContext.TraceIdentifier });
    }
}
