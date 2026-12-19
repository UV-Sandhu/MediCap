using MediCap.Web.Models.Api;
using MediCap.Web.Services;

namespace MediCap.Web.Mocks.Handlers;

public static class StationHandlers
{
    public static void Register(MockRouter router)
    {
        router.Add("GET", @"^/stations$", req =>
        {
            req.RequireUser();
            var status = req.Query.TryGetValue("status", out var s) && !string.IsNullOrWhiteSpace(s)
                ? s.Trim()
                : "Active";

            lock (req.Store.Gate)
            {
                var list = status.Equals("all", StringComparison.OrdinalIgnoreCase)
                    ? req.Store.Stations.ToList()
                    : req.Store.Stations.Where(st => st.Status.Equals(status, StringComparison.OrdinalIgnoreCase)).ToList();
                return new MockResult(200, list);
            }
        });

        router.Add("POST", @"^/stations$", req =>
        {
            req.RequireAdmin();
            var body = req.ReadBody<CreateStationRequest>();

            if (string.IsNullOrWhiteSpace(body.StationName))
            {
                throw new ApiException(400, "VALIDATION_ERROR", "Station name is required");
            }
            if (body.Latitude is < -90 or > 90 || body.Longitude is < -180 or > 180)
            {
                throw new ApiException(400, "VALIDATION_ERROR", "Latitude or longitude is out of range");
            }

            lock (req.Store.Gate)
            {
                if (req.Store.Stations.Any(st => st.StationName.Equals(body.StationName.Trim(), StringComparison.OrdinalIgnoreCase)))
                {
                    throw new ApiException(409, "DUPLICATE_VALUE", "A station with that name already exists");
                }

                var created = new StationDto(
                    req.Store.NextStationId++,
                    body.StationName.Trim(),
                    string.IsNullOrWhiteSpace(body.LocationText) ? null : body.LocationText.Trim(),
                    body.Latitude,
                    body.Longitude,
                    string.IsNullOrWhiteSpace(body.Contact) ? null : body.Contact.Trim(),
                    "Active");
                req.Store.Stations.Add(created);
                return new MockResult(201, created);
            }
        });

        router.Add("PATCH", @"^/stations/(\d+)$", req =>
        {
            req.RequireAdmin();
            var id = int.Parse(req.RouteMatch.Groups[1].Value);
            var body = req.ReadBody<UpdateStationRequest>();

            lock (req.Store.Gate)
            {
                var idx = req.Store.Stations.FindIndex(st => st.StationId == id);
                if (idx < 0)
                {
                    throw new ApiException(404, "NOT_FOUND", $"Station {id} not found");
                }

                var cur = req.Store.Stations[idx];
                var updated = cur with
                {
                    StationName = !string.IsNullOrWhiteSpace(body.StationName) ? body.StationName.Trim() : cur.StationName,
                    LocationText = body.LocationText is not null ? body.LocationText.Trim() : cur.LocationText,
                    Latitude = body.Latitude ?? cur.Latitude,
                    Longitude = body.Longitude ?? cur.Longitude,
                    Contact = body.Contact is not null ? body.Contact.Trim() : cur.Contact,
                    Status = !string.IsNullOrWhiteSpace(body.Status) ? body.Status.Trim() : cur.Status
                };
                req.Store.Stations[idx] = updated;
                return new MockResult(200, updated);
            }
        });

        router.Add("DELETE", @"^/stations/(\d+)$", req =>
        {
            req.RequireAdmin();
            var id = int.Parse(req.RouteMatch.Groups[1].Value);

            lock (req.Store.Gate)
            {
                var idx = req.Store.Stations.FindIndex(st => st.StationId == id);
                if (idx < 0)
                {
                    throw new ApiException(404, "NOT_FOUND", $"Station {id} not found");
                }

                req.Store.Stations[idx] = req.Store.Stations[idx] with { Status = "Inactive" };
                return new MockResult(200, new OkResponse(true));
            }
        });
    }
}
