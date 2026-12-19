using System.Text;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Mvc;
using MediCap.Web.Services;

namespace MediCap.Web.Controllers;

[ApiController]
[Route("api-proxy")]
public sealed class ApiProxyController : ControllerBase
{
    private readonly IMediCapApiClient _apiClient;

    public ApiProxyController(IMediCapApiClient apiClient)
    {
        _apiClient = apiClient;
    }

    [HttpGet("{**path}")]
    [HttpPost("{**path}")]
    [HttpPut("{**path}")]
    [HttpPatch("{**path}")]
    [HttpDelete("{**path}")]
    public async Task<IActionResult> Proxy(string? path, CancellationToken ct)
    {
        var apiPath = "/" + (path ?? string.Empty).TrimStart('/');
        var queryString = Request.QueryString.HasValue ? Request.QueryString.Value : string.Empty;
        var pathAndQuery = apiPath + queryString;

        string? jsonBody = null;
        if (Request.ContentLength is > 0 || Request.Method is "POST" or "PUT" or "PATCH")
        {
            using var reader = new StreamReader(Request.Body, Encoding.UTF8, leaveOpen: false);
            var rawBody = await reader.ReadToEndAsync(ct);
            jsonBody = string.IsNullOrWhiteSpace(rawBody) ? null : rawBody;
        }

        var token = User.Identity?.IsAuthenticated == true
            ? User.FindFirst("access_token")?.Value
            : null;

        try
        {
            var raw = await _apiClient.SendRawAsync(new HttpMethod(Request.Method), pathAndQuery, jsonBody, token, ct);

            if (raw.StatusCode == 401 && IsUnauthenticatedError(raw.Body))
            {
                await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            }

            if (!string.IsNullOrWhiteSpace(raw.ContentDisposition))
            {
                Response.Headers.ContentDisposition = raw.ContentDisposition;
            }

            Response.StatusCode = raw.StatusCode;
            return new FileContentResult(raw.Body, raw.ContentType);
        }
        catch (ApiException ex)
        {
            var status = ex.Status is >= 100 and < 600 ? ex.Status : StatusCodes.Status503ServiceUnavailable;
            return StatusCode(status, new
            {
                error = new
                {
                    code = ex.Code,
                    message = ex.Message,
                    details = ex.Details
                }
            });
        }
    }

    private static bool IsUnauthenticatedError(byte[] body)
    {
        try
        {
            var parsed = MediCapApiClient.ParseError(401, body);
            return string.Equals(parsed.Code, "UNAUTHENTICATED", StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }
}
