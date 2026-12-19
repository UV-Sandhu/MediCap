using MediCap.Web.Models.Api;
using MediCap.Web.Services;

namespace MediCap.Web.Mocks.Handlers;

public static class AuthHandlers
{
    public static void Register(MockRouter router)
    {
        router.Add("POST", @"^/auth/login$", req =>
        {
            var body = req.ReadBody<LoginRequest>();
            var identifier = body.Identifier?.Trim() ?? string.Empty;
            var password = body.Password ?? string.Empty;

            if (string.IsNullOrWhiteSpace(identifier) || string.IsNullOrWhiteSpace(password))
            {
                throw new ApiException(400, "VALIDATION_ERROR", "Identifier and password are required");
            }

            lock (req.Store.Gate)
            {
                var user = req.Store.Users.FirstOrDefault(u =>
                    string.Equals(u.Email, identifier, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(u.Email.Split('@')[0], identifier, StringComparison.OrdinalIgnoreCase));

                if (user is null || !string.Equals(user.Password, password, StringComparison.Ordinal))
                {
                    throw new ApiException(401, "INVALID_CREDENTIALS", "Invalid username/email or password");
                }

                var dto = req.Store.ToUserDto(user);
                return new MockResult(200, new LoginResponse($"mock-{user.UserId}", dto));
            }
        });

        router.Add("POST", @"^/auth/logout$", req =>
        {
            req.RequireUser();
            return new MockResult(200, new OkResponse(true));
        });

        router.Add("GET", @"^/auth/me$", req =>
        {
            var user = req.RequireUser();
            return new MockResult(200, user);
        });
    }
}
