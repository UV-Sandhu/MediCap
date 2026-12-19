namespace MediCap.Web.Services;

public sealed record RawApiResponse(
    int StatusCode,
    string ContentType,
    byte[] Body,
    string? ContentDisposition = null);

public interface IMediCapApiClient
{
    Task<T> GetAsync<T>(string path, IDictionary<string, string?>? query = null, string? token = null, CancellationToken ct = default);
    Task<T> PostAsync<T>(string path, object? body = null, string? token = null, CancellationToken ct = default);
    Task<T> PatchAsync<T>(string path, object? body = null, string? token = null, CancellationToken ct = default);
    Task<T> PutAsync<T>(string path, object? body = null, string? token = null, CancellationToken ct = default);
    Task<T> DeleteAsync<T>(string path, string? token = null, CancellationToken ct = default);

    Task<RawApiResponse> SendRawAsync(
        HttpMethod method,
        string pathAndQuery,
        string? jsonBody = null,
        string? token = null,
        CancellationToken ct = default);
}
