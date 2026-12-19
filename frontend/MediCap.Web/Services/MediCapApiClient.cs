using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using MediCap.Web.Configuration;
using MediCap.Web.Mocks;
using MediCap.Web.Models.Api;

namespace MediCap.Web.Services;

public sealed class MediCapApiClient : IMediCapApiClient
{
    public static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IOptionsMonitor<MediCapOptions> _options;
    private readonly MockRouter _mockRouter;

    public MediCapApiClient(
        IHttpClientFactory httpClientFactory,
        IOptionsMonitor<MediCapOptions> options,
        MockRouter mockRouter)
    {
        _httpClientFactory = httpClientFactory;
        _options = options;
        _mockRouter = mockRouter;
    }

    public Task<T> GetAsync<T>(string path, IDictionary<string, string?>? query = null, string? token = null, CancellationToken ct = default)
        => SendTypedAsync<T>(HttpMethod.Get, AppendQuery(path, query), null, token, ct);

    public Task<T> PostAsync<T>(string path, object? body = null, string? token = null, CancellationToken ct = default)
        => SendTypedAsync<T>(HttpMethod.Post, path, body, token, ct);

    public Task<T> PatchAsync<T>(string path, object? body = null, string? token = null, CancellationToken ct = default)
        => SendTypedAsync<T>(HttpMethod.Patch, path, body, token, ct);

    public Task<T> PutAsync<T>(string path, object? body = null, string? token = null, CancellationToken ct = default)
        => SendTypedAsync<T>(HttpMethod.Put, path, body, token, ct);

    public Task<T> DeleteAsync<T>(string path, string? token = null, CancellationToken ct = default)
        => SendTypedAsync<T>(HttpMethod.Delete, path, null, token, ct);

    public async Task<RawApiResponse> SendRawAsync(
        HttpMethod method,
        string pathAndQuery,
        string? jsonBody = null,
        string? token = null,
        CancellationToken ct = default)
    {
        var normalized = pathAndQuery.StartsWith('/') ? pathAndQuery : "/" + pathAndQuery;

        if (_options.CurrentValue.UseMocks)
        {
            await Task.Delay(150, ct);
            return await _mockRouter.HandleAsync(method, normalized, jsonBody, token, ct);
        }

        var client = _httpClientFactory.CreateClient("MediCapApi");
        var relative = normalized.TrimStart('/');
        using var request = new HttpRequestMessage(method, relative);

        if (!string.IsNullOrWhiteSpace(token))
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        if (!string.IsNullOrEmpty(jsonBody))
        {
            request.Content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
        }

        try
        {
            using var response = await client.SendAsync(request, ct);
            var bytes = await response.Content.ReadAsByteArrayAsync(ct);
            var contentType = response.Content.Headers.ContentType?.ToString() ?? "application/json; charset=utf-8";
            var contentDisposition = response.Content.Headers.ContentDisposition?.ToString();
            return new RawApiResponse((int)response.StatusCode, contentType, bytes, contentDisposition);
        }
        catch (OperationCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new ApiException(0, "NETWORK_ERROR", "Cannot reach the server", innerException: ex);
        }
        catch (HttpRequestException ex)
        {
            throw new ApiException(0, "NETWORK_ERROR", "Cannot reach the server", innerException: ex);
        }
    }

    private async Task<T> SendTypedAsync<T>(
        HttpMethod method,
        string pathAndQuery,
        object? body,
        string? token,
        CancellationToken ct)
    {
        string? jsonBody = body is null ? null : JsonSerializer.Serialize(body, JsonOptions);
        var raw = await SendRawAsync(method, pathAndQuery, jsonBody, token, ct);

        if (raw.StatusCode is >= 200 and < 300)
        {
            var envelope = JsonSerializer.Deserialize<ApiEnvelope<T>>(raw.Body, JsonOptions);
            if (envelope is null)
            {
                throw new ApiException(raw.StatusCode, "INTERNAL_ERROR", "Empty response from server");
            }
            return envelope.Data;
        }

        throw ParseError(raw.StatusCode, raw.Body);
    }

    public static ApiException ParseError(int statusCode, byte[] body)
    {
        try
        {
            var err = JsonSerializer.Deserialize<ApiErrorEnvelope>(body, JsonOptions);
            if (err?.Error is not null && !string.IsNullOrWhiteSpace(err.Error.Code))
            {
                return new ApiException(statusCode, err.Error.Code, err.Error.Message, err.Error.Details);
            }
        }
        catch (JsonException)
        {
            // Fall through to generic error below.
        }

        return new ApiException(statusCode, "INTERNAL_ERROR", "Unexpected server error");
    }

    private static string AppendQuery(string path, IDictionary<string, string?>? query)
    {
        if (query is null || query.Count == 0)
        {
            return path;
        }

        var parts = query
            .Where(kv => !string.IsNullOrWhiteSpace(kv.Value))
            .Select(kv => $"{Uri.EscapeDataString(kv.Key)}={Uri.EscapeDataString(kv.Value!)}")
            .ToList();

        if (parts.Count == 0)
        {
            return path;
        }

        return path.Contains('?')
            ? $"{path}&{string.Join('&', parts)}"
            : $"{path}?{string.Join('&', parts)}";
    }
}
