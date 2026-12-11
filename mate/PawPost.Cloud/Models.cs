namespace PawPost.Cloud;

public sealed record GoogleConnectionInfo(bool Configured, bool Connected, string ClientId, string AccountEmail);
// Display-only metadata. A saved account is not proof that its credentials remain usable.
public sealed record GoogleSavedAccount(bool Configured, bool HasSavedAccount, string ClientId, string AccountEmail, bool RequiresReconnect = false);
public sealed record DriveQuota(long? LimitBytes, long UsageBytes, long MaxUploadBytes, string AccountEmail)
{
    public long? FreeBytes => LimitBytes is long limit ? Math.Max(0, limit - UsageBytes) : null;
}
public sealed record CloudUploadRequest(string TransferId, string FilePath, string FileName, string Sha256);
public sealed record DriveUploadedFile(string FileId, string Name, long SizeBytes, string Md5Checksum,
    string DownloadUrl, string TransferId, string AccountId);
public enum CloudPhase { Preparing, CheckingQuota, Uploading, Verifying, Sharing, Complete }
public sealed record CloudProgress(CloudPhase Phase, string Text, long Done = 0, long? Total = null);

// Only identifiers/expiry are serialized here. OAuth tokens, optional client secret, and
// resumable session URLs are separate OS-vault entries, never fields in these records.
internal sealed record GoogleProfile
{
    public string ClientId { get; set; } = "";
    public string AccountId { get; set; } = "";
    public string AccountEmail { get; set; } = "";
    public DateTimeOffset ExpiresAt { get; set; }
    public bool RequiresReconnect { get; set; }
}
internal sealed record UploadCheckpoint
{
    public string TransferId { get; init; } = "";
    public string ClientId { get; init; } = "";
    public string AccountId { get; init; } = "";
    public string FileId { get; set; } = "";
    public string Name { get; init; } = "";
    public long Size { get; init; }
    public string Sha256 { get; init; } = "";
    public string Md5 { get; init; } = "";
    public long ConfirmedBytes { get; set; }
    public bool Complete { get; set; }
    public Dictionary<string, DateTimeOffset> ConsentedReaders { get; init; } = new(StringComparer.OrdinalIgnoreCase);
    public List<string> ConsentedPermissionIds { get; init; } = [];
    public Dictionary<string, string> ReaderPermissionIds { get; init; } = new(StringComparer.OrdinalIgnoreCase);
}
