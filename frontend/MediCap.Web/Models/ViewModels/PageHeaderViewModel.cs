using Microsoft.AspNetCore.Html;

namespace MediCap.Web.Models.ViewModels;

public sealed class PageHeaderViewModel
{
    public string Title { get; init; } = string.Empty;
    public string? Subtitle { get; init; }
    public string? SubtitleId { get; init; }
    public IHtmlContent? RightContent { get; init; }
}
