using System.Text.Json;

namespace MediCap.Web.Services;

public class ApiException : Exception
{
    public int Status { get; }
    public string Code { get; }
    public JsonElement? Details { get; }

    public ApiException(int status, string code, string message, JsonElement? details = null, Exception? innerException = null)
        : base(message, innerException)
    {
        Status = status;
        Code = code;
        Details = details;
    }
}
