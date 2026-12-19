using Microsoft.AspNetCore.Authentication.Cookies;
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

builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "medicap_auth";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Lax;
        options.ExpireTimeSpan = TimeSpan.FromHours(8);
        options.SlidingExpiration = true;
        options.LoginPath = "/login";
        options.AccessDeniedPath = "/dashboard";
    });

builder.Services.AddAuthorization();
builder.Services.AddControllersWithViews();

var app = builder.Build();

if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/error/500");
}

app.UseWhen(
    ctx => !ctx.Request.Path.StartsWithSegments("/api-proxy"),
    branch => branch.UseStatusCodePagesWithReExecute("/error/{0}"));
app.UseStaticFiles();
app.UseRouting();

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();

app.Run();
