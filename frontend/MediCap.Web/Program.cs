using MediCap.Web.Configuration;
using MediCap.Web.Mocks;
using MediCap.Web.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.Configure<MediCapOptions>(
    builder.Configuration.GetSection(MediCapOptions.SectionName));

builder.Services.AddHttpClient("MediCapApi", (sp, client) =>
{
    var opts = sp.GetRequiredService<Microsoft.Extensions.Options.IOptions<MediCapOptions>>().Value;
    var baseUrl = string.IsNullOrWhiteSpace(opts.ApiBaseUrl) ? "http://localhost:4000/api" : opts.ApiBaseUrl.TrimEnd('/');
    client.BaseAddress = new Uri(baseUrl + "/");
    client.Timeout = TimeSpan.FromSeconds(15);
});

builder.Services.AddSingleton<MockStore>();
builder.Services.AddSingleton<MockRouter>();
builder.Services.AddScoped<IMediCapApiClient, MediCapApiClient>();

builder.Services.AddControllersWithViews();

var app = builder.Build();

if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Home/Error");
}

app.UseStaticFiles();
app.UseRouting();

app.MapControllers();
app.MapControllerRoute(
    name: "default",
    pattern: "{controller=Home}/{action=Index}/{id?}");

app.Run();
