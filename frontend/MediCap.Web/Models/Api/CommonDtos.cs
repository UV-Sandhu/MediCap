using System.Text.Json;

namespace MediCap.Web.Models.Api;

public sealed record ApiEnvelope<T>(T Data);

public sealed record ApiErrorEnvelope(ApiErrorBody Error);

public sealed record ApiErrorBody(string Code, string Message, JsonElement? Details = null);

public sealed record OkResponse(bool Ok);

public sealed record HealthDto(
    string Status,
    string Db,
    string Time,
    bool SimRunning);

public sealed record UserDto(
    int UserId,
    string FullName,
    string Email,
    string Role,
    int? StationId,
    string? StationName);

public sealed record LoginRequest(
    string Identifier,
    string Password);

public sealed record LoginResponse(
    string Token,
    UserDto User);

public sealed record StationDto(
    int StationId,
    string StationName,
    string? LocationText,
    double Latitude,
    double Longitude,
    string? Contact,
    string Status);

public sealed record CreateStationRequest(
    string StationName,
    string? LocationText,
    double Latitude,
    double Longitude,
    string? Contact);

public sealed record UpdateStationRequest(
    string? StationName,
    string? LocationText,
    double? Latitude,
    double? Longitude,
    string? Contact,
    string? Status);

public sealed record AlertCountDto(
    int Open,
    int Critical);
