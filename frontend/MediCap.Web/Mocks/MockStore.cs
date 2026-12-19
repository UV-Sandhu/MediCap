using MediCap.Web.Mocks.Fixtures;
using MediCap.Web.Models.Api;

namespace MediCap.Web.Mocks;

public sealed class MockStore
{
    public object Gate { get; } = new();

    public List<MockUserRecord> Users { get; }
    public List<StationDto> Stations { get; }
    public int NextStationId { get; set; }

    public MockStore()
    {
        Stations = StationFixtures.CreateStations();
        Users = AuthFixtures.CreateUsers(Stations);
        NextStationId = Stations.Max(s => s.StationId) + 1;
    }

    public UserDto? FindUserById(int userId)
    {
        lock (Gate)
        {
            var match = Users.FirstOrDefault(u => u.UserId == userId);
            return match is null ? null : ToUserDto(match);
        }
    }

    public UserDto ToUserDto(MockUserRecord record)
    {
        string? stationName = record.StationId is int sid
            ? Stations.FirstOrDefault(s => s.StationId == sid)?.StationName
            : null;
        return new UserDto(record.UserId, record.FullName, record.Email, record.Role, record.StationId, stationName);
    }
}

public sealed record MockUserRecord(
    int UserId,
    string FullName,
    string Email,
    string Password,
    string Role,
    int? StationId);
