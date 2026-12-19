using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.WebUtilities;
using MediCap.Web.Mocks.Handlers;
using MediCap.Web.Models.Api;
using MediCap.Web.Services;

namespace MediCap.Web.Mocks;

public sealed record MockRequest(
    string Method,
    string Path,
    IReadOnlyDictionary<string, string> Query,
    string? JsonBody,
    Match RouteMatch,
    UserDto? CurrentUser,
    MockStore Store)
{
    public T ReadBody<T>()
    {
        if (string.IsNullOrWhiteSpace(JsonBody))
        {
            throw new ApiException(400, "VALIDATION_ERROR", "Request body is required");
        }

        try
        {
            var value = JsonSerializer.Deserialize<T>(JsonBody, MediCapApiClient.JsonOptions);
            if (value is null)
            {
                throw new ApiException(400, "VALIDATION_ERROR", "Request body is invalid");
            }
            return value;
        }
        catch (JsonException ex)
        {
            throw new ApiException(400, "VALIDATION_ERROR", "Invalid JSON body", innerException: ex);
        }
    }

    public UserDto RequireUser()
        => CurrentUser ?? throw new ApiException(401, "UNAUTHENTICATED", "Authentication required");

    public UserDto RequireAdmin()
    {
        var user = RequireUser();
        if (!string.Equals(user.Role, "Admin", StringComparison.OrdinalIgnoreCase))
        {
            throw new ApiException(403, "FORBIDDEN", "Admin access required");
        }
        return user;
    }

    public int? ResolveStationScope(string? requestedStationIdRaw)
    {
        var user = RequireUser();
        int? requested = int.TryParse(requestedStationIdRaw, out var parsed) ? parsed : null;

        if (string.Equals(user.Role, "Operator", StringComparison.OrdinalIgnoreCase))
        {
            if (requested.HasValue && requested.Value != user.StationId)
            {
                throw new ApiException(403, "FORBIDDEN", "Operators can only access their own station");
            }
            return user.StationId;
        }

        return requested;
    }
}

public sealed record MockHandlerEntry(
    string Method,
    Regex Pattern,
    Func<MockRequest, Task<MockResult>> HandleAsync);

public sealed record MockResult(int StatusCode, object Body);

public sealed class MockRouter
{
    private readonly MockStore _store;
    private readonly List<MockHandlerEntry> _handlers = new();

    public MockRouter(MockStore store)
    {
        _store = store;

        HealthHandlers.Register(this);
        AuthHandlers.Register(this);
        StationHandlers.Register(this);
        DashboardHandlers.Register(this);
    }

    public void Add(string method, string regexPattern, Func<MockRequest, Task<MockResult>> handler)
    {
        _handlers.Add(new MockHandlerEntry(
            method.ToUpperInvariant(),
            new Regex(regexPattern, RegexOptions.Compiled | RegexOptions.IgnoreCase),
            handler));
    }

    public void Add(string method, string regexPattern, Func<MockRequest, MockResult> handler)
        => Add(method, regexPattern, req => Task.FromResult(handler(req)));

    public async Task<RawApiResponse> HandleAsync(
        HttpMethod method,
        string pathAndQuery,
        string? jsonBody,
        string? token,
        CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();

        var splitIdx = pathAndQuery.IndexOf('?');
        var path = splitIdx >= 0 ? pathAndQuery[..splitIdx] : pathAndQuery;
        if (!path.StartsWith('/'))
        {
            path = "/" + path;
        }
        if (path.Length > 1 && path.EndsWith('/'))
        {
            path = path.TrimEnd('/');
        }

        var queryDict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (splitIdx >= 0)
        {
            var parsed = QueryHelpers.ParseQuery(pathAndQuery[(splitIdx + 1)..]);
            foreach (var kv in parsed)
            {
                queryDict[kv.Key] = kv.Value.ToString();
            }
        }

        var currentUser = ResolveTokenUser(token);
        var upperMethod = method.Method.ToUpperInvariant();

        foreach (var entry in _handlers)
        {
            if (entry.Method != upperMethod)
            {
                continue;
            }

            var match = entry.Pattern.Match(path);
            if (!match.Success)
            {
                continue;
            }

            try
            {
                var req = new MockRequest(upperMethod, path, queryDict, jsonBody, match, currentUser, _store);
                var result = await entry.HandleAsync(req);
                var json = JsonSerializer.Serialize(new { data = result.Body }, MediCapApiClient.JsonOptions);
                return new RawApiResponse(result.StatusCode, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
            }
            catch (ApiException ex)
            {
                var errJson = JsonSerializer.Serialize(
                    new
                    {
                        error = new
                        {
                            code = ex.Code,
                            message = ex.Message,
                            details = ex.Details
                        }
                    },
                    MediCapApiClient.JsonOptions);
                return new RawApiResponse(ex.Status, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(errJson));
            }
        }

        var notFoundJson = JsonSerializer.Serialize(
            new { error = new { code = "NOT_FOUND", message = $"No mock route for {upperMethod} {path}" } },
            MediCapApiClient.JsonOptions);
        return new RawApiResponse(404, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(notFoundJson));
    }

    private UserDto? ResolveTokenUser(string? token)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            return null;
        }

        if (!token.StartsWith("mock-", StringComparison.Ordinal))
        {
            return null;
        }

        if (!int.TryParse(token["mock-".Length..], out var userId))
        {
            return null;
        }

        return _store.FindUserById(userId);
    }
}
