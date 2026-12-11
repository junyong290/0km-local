using System.Reflection;

namespace PawPost.Cloud;

/// <summary>Public application identity only; user credentials always belong in the OS vault.</summary>
public static class PublisherConfiguration
{
    public static string GoogleDesktopClientParameter => typeof(PublisherConfiguration).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>().SingleOrDefault(a=>a.Key=="PawPost.GoogleDesktopClientParameter")?.Value??"";
    public static string GoogleDesktopClientId => typeof(PublisherConfiguration).Assembly
        .GetCustomAttributes<AssemblyMetadataAttribute>()
        .SingleOrDefault(attribute => attribute.Key == "PawPost.GoogleDesktopClientId")?.Value ?? "";
}
