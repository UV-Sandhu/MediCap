using MediCap.Web.Models.Api;

namespace MediCap.Web.Mocks.Fixtures;

public static class StationFixtures
{
    public static List<StationDto> CreateStations()
    {
        return new List<StationDto>
        {
            new(1, "Station A - Bengaluru Central", "Bengaluru", 12.971600, 77.594600, "+91-80-5550-0101", "Active"),
            new(2, "Station B - Tumakuru", "Tumakuru", 13.339200, 77.114000, "+91-816-555-0102", "Active"),
            new(3, "Station C - Chitradurga", "Chitradurga", 14.222600, 76.398000, "+91-8194-55-0103", "Active"),
            new(4, "Station D - Mysuru", "Mysuru", 12.295800, 76.639400, "+91-821-555-0104", "Active"),
            new(5, "Station E - Mangaluru", "Mangaluru", 12.914100, 74.856000, "+91-824-555-0105", "Active")
        };
    }
}
