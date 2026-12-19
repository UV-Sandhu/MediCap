namespace MediCap.Web.Models.ViewModels;

public sealed record StatCardViewModel(
    string Label,
    string Value,
    string? Hint = null,
    bool Warn = false,
    string? ValueId = null,
    string? HintId = null);

public sealed record StatusPillViewModel(string Status);

public sealed record DirectionTagViewModel(string Direction);

public sealed record CountPillViewModel(
    string Label,
    string Tone = "neutral",
    string? Id = null);

public sealed record LivePillViewModel(
    bool IsLive = true,
    string Text = "Live",
    string? Id = null);

public sealed record AlertCardViewModel(
    string AlertType,
    string Severity,
    string Message,
    string TimeLabel,
    string? Href = null);

public sealed record EmptyStateViewModel(
    string Title,
    string? Message = null,
    string Icon = "box");

public sealed record ErrorStateViewModel(
    string Title,
    string Message,
    string? RetryHref = null,
    string? RetryId = null);
