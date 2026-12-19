using System.ComponentModel.DataAnnotations;

namespace MediCap.Web.Models.ViewModels;

public sealed class LoginViewModel
{
    [Required(ErrorMessage = "Enter your username or email.")]
    public string Identifier { get; set; } = string.Empty;

    [Required(ErrorMessage = "Enter your password.")]
    public string Password { get; set; } = string.Empty;

    public string? ErrorMessage { get; set; }
    public string? ReturnUrl { get; set; }
}
