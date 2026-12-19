namespace MediCap.Web.Configuration;

public sealed class MediCapOptions
{
    public const string SectionName = "MediCap";

    public string ApiBaseUrl { get; set; } = "http://localhost:4000/api";
    public bool UseMocks { get; set; } = false;
}
