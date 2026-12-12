using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using PawPost.Core;

namespace PawPost.Cloud;

/// <summary>Drive-created files only, private first, with resumable uploads and OS-vault secrets.</summary>
public sealed partial class GoogleDriveService : IDisposable
{
    public const string Scope = "https://www.googleapis.com/auth/drive.file";
    public const int ChunkBytes = 8 * 1024 * 1024;
    private const string Api = "https://www.googleapis.com/drive/v3/";
    private readonly string root;
    private readonly ISecretStore secrets;
    private readonly HttpClient http;
    private readonly string publisherId,publisherParameter;
    private readonly SemaphoreSlim gate = new(1, 1);
    private readonly SemaphoreSlim tokenGate = new(1, 1);
    private bool disposed;

    // Tests inject a handler that intercepts the same HTTPS URLs as production. There is no
    // configurable OAuth/API host or insecure-endpoint switch to leak real bearer tokens.
    public GoogleDriveService(string root, ISecretStore secrets, HttpMessageHandler? handler = null, string? publisherClientId = null,string? publisherDesktopParameter=null)
    {
        this.root = Path.Combine(root, "cloud");
        this.secrets = secrets;
        publisherId=publisherClientId??PublisherConfiguration.GoogleDesktopClientId;
        publisherParameter=publisherDesktopParameter??PublisherConfiguration.GoogleDesktopClientParameter;
        // Initialize only an unconfigured profile. Updates must never switch a user's account
        // or replace an explicitly configured OAuth client, including during pending transfers.
        string publishedId = publisherClientId ?? PublisherConfiguration.GoogleDesktopClientId;
        if (!string.IsNullOrEmpty(publishedId) && Profile().ClientId.Length == 0)
            ConfigurePublicClient(publishedId);
        if (handler is HttpClientHandler supplied) supplied.AllowAutoRedirect = false;
        if (handler is SocketsHttpHandler sockets) sockets.AllowAutoRedirect = false;
        http = new HttpClient(handler ?? new SocketsHttpHandler
        {
            AllowAutoRedirect = false, ConnectTimeout = TimeSpan.FromSeconds(20),
            PooledConnectionLifetime = TimeSpan.FromMinutes(5)
        }, true) { Timeout = TimeSpan.FromMinutes(3) };
    }

    private string ProfilePath => Path.Combine(root, "google.json");
    private GoogleProfile Profile() => Disk.Read<GoogleProfile>(ProfilePath) ?? new();
    private void SaveProfile(GoogleProfile profile) => Disk.Write(ProfilePath, profile);
    private static string HashKey(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    private static string SecretKey(string clientId, string kind) => "0kmMate/GoogleDrive/" + HashKey(clientId) + "/" + kind;
    private string? ReadSecret(GoogleProfile profile, string kind)
    {
        string key = SecretKey(profile.ClientId, kind);
        string? value = secrets.Read(key);
        if (value is null || !value.StartsWith("PawPostParts/v1/", StringComparison.Ordinal)) return value;
        string[] parts = value.Split('/');
        if (parts.Length != 4 || !Guid.TryParseExact(parts[2], "N", out _) || !int.TryParse(parts[3], out int count) || count is < 1 or > 128)
            throw new UserError("보안 저장소의 Google 연결 정보가 올바르지 않습니다. 다시 연결해 주세요.");
        var result = new StringBuilder();
        for (int i = 0; i < count; i++) result.Append(secrets.Read(key + "/" + parts[2] + "/" + i) ?? throw new UserError("보안 저장소의 Google 연결 정보가 일부 없습니다. 다시 연결해 주세요."));
        return result.ToString();
    }
    private void SaveSecret(GoogleProfile profile, string kind, string value)
    {
        string key = SecretKey(profile.ClientId, kind), generation = Guid.NewGuid().ToString("N");
        string? old = secrets.Read(key);
        if (value.Length > 900 * 128) throw new UserError("Google 인증 정보가 보안 저장소 한도를 넘었습니다.");
        int count = (value.Length + 899) / 900;
        try
        {
            // Windows Credential Manager limits each UTF-16 blob; manifest publication is last.
            for (int i = 0; i < count; i++) secrets.Write(key + "/" + generation + "/" + i, "PawPost Google Drive", value.Substring(i * 900, Math.Min(900, value.Length - i * 900)));
            secrets.Write(key, "PawPost Google Drive", $"PawPostParts/v1/{generation}/{count}");
        }
        catch
        {
            for (int i = 0; i < count; i++) secrets.Delete(key + "/" + generation + "/" + i);
            throw;
        }
        DeleteSecretParts(key, old);
    }
    private void DeleteSecret(GoogleProfile profile, string kind)
    {
        string key = SecretKey(profile.ClientId, kind); string? value = secrets.Read(key);
        secrets.Delete(key); DeleteSecretParts(key, value);
    }
    private void DeleteSecretParts(string key, string? manifest)
    {
        if (manifest is null || !manifest.StartsWith("PawPostParts/v1/", StringComparison.Ordinal)) return;
        string[] parts = manifest.Split('/');
        if (parts.Length != 4 || !Guid.TryParseExact(parts[2], "N", out _) || !int.TryParse(parts[3], out int count) || count is < 1 or > 128) return;
        for (int i = 0; i < count; i++) secrets.Delete(key + "/" + parts[2] + "/" + i);
    }

    /// <summary>Reads non-secret profile metadata for UI only, without prompting for vault access.
    /// Sending and account operations must still use GetConnection and authenticated API checks.</summary>
    public GoogleSavedAccount GetSavedAccount()
    {
        var profile = Profile();
        bool configured = profile.ClientId.Length > 0;
        return new(configured, configured && profile.AccountId.Length > 0, profile.ClientId, profile.AccountEmail, profile.RequiresReconnect);
    }

    public GoogleConnectionInfo GetConnection()
    {
        var profile = Profile();
        bool configured = profile.ClientId.Length > 0;
        bool connected = configured && !profile.RequiresReconnect && profile.AccountId.Length > 0 &&
            (!string.IsNullOrEmpty(ReadSecret(profile, "refresh")) ||
             (profile.ExpiresAt > DateTimeOffset.UtcNow && !string.IsNullOrEmpty(ReadSecret(profile, "access"))));
        return new(configured, connected, profile.ClientId, profile.AccountEmail);
    }

    public void ConfigurePublicClient(string clientId)
    {
        clientId = ValidateClientId(clientId);
        if (!gate.Wait(0)) throw new UserError("진행 중인 Google Drive 작업이 끝난 뒤 설정해 주세요.");
        try
        {
            if (!tokenGate.Wait(0)) throw new UserError("Google 인증 갱신이 끝난 뒤 설정해 주세요.");
            try
            {
            var profile = Profile();
            if (profile.ClientId == clientId) return;
            if (profile.AccountId.Length > 0) throw new UserError("먼저 Google Drive 연결을 해제한 뒤 OAuth 앱을 바꿔 주세요.");
            SaveProfile(new GoogleProfile { ClientId = clientId });
            if (profile.ClientId.Length > 0)
            { DeleteSecret(profile, "client"); DeleteSecret(profile, "access"); DeleteSecret(profile, "refresh"); }
            }
            finally { tokenGate.Release(); }
        }
        finally { gate.Release(); }
    }

    public void ImportClientJson(string path,string? expectedClientId=null)
    {
        if (!File.Exists(path) || new FileInfo(path).Length > 64 * 1024)
            throw new UserError("Google Cloud에서 내려받은 데스크톱 앱 OAuth JSON 파일을 선택해 주세요.");
        try
        {
            using var document = JsonDocument.Parse(File.ReadAllText(path));
            if (!document.RootElement.TryGetProperty("installed", out var installed))
                throw new UserError("‘데스크톱 앱’ 유형의 OAuth JSON이 필요합니다. 웹 앱이나 서비스 계정 키는 사용할 수 없습니다.");
            var clientId = ValidateClientId(GetText(installed, "client_id"));
            if(expectedClientId!=null&&clientId!=expectedClientId)
                throw new UserError("선택한 JSON은 0km MATE에 설정된 기존 데스크톱 클라이언트와 다릅니다. 파일을 확인해 주세요.");
            var secret = GetText(installed, "client_secret");
            if (secret.Length > 1000 || secret.Any(char.IsControl)) throw new UserError("OAuth JSON의 앱 인증 정보가 올바르지 않습니다.");
            // Imported endpoint fields are never used. All destinations are pinned below.
            if (!gate.Wait(0)) throw new UserError("진행 중인 Google Drive 작업이 끝난 뒤 설정해 주세요.");
            try
            {
                if (!tokenGate.Wait(0)) throw new UserError("Google 인증 갱신이 끝난 뒤 설정해 주세요.");
                try
                {
                var previous = Profile();
                if (previous.ClientId != clientId && previous.AccountId.Length > 0)
                    throw new UserError("먼저 Google Drive 연결을 해제한 뒤 OAuth 앱을 바꿔 주세요.");
                var profile = previous.ClientId == clientId ? previous : new GoogleProfile { ClientId = clientId };
                // Serialize import with authentication/refresh configuration mutations. Imported
                // endpoint fields never become HTTP destinations, even for a malicious JSON file.
                if (secret.Length > 0) SaveSecret(profile, "client", secret);
                SaveProfile(profile);
                if (previous.ClientId.Length > 0 && previous.ClientId != clientId)
                { DeleteSecret(previous, "client"); DeleteSecret(previous, "access"); DeleteSecret(previous, "refresh"); }
                }
                finally { tokenGate.Release(); }
            }
            finally { gate.Release(); }
        }
        catch (JsonException) { throw new UserError("올바른 Google 데스크톱 앱 OAuth JSON 파일이 아닙니다."); }
    }

    private static string ValidateClientId(string clientId)
    {
        clientId = clientId.Trim();
        if (clientId.Length is < 25 or > 250 || !clientId.EndsWith(".apps.googleusercontent.com", StringComparison.Ordinal) ||
            clientId.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not '-' and not '.'))
            throw new UserError("Google Cloud의 데스크톱 앱 OAuth 클라이언트 ID를 확인해 주세요.");
        return clientId;
    }

    public async Task<DriveQuota> GetQuotaAsync(CancellationToken ct = default)
    {
        var profile = Profile();
        RequireConfigured(profile);
        var (quota, accountId) = await ReadAboutAsync(ct).ConfigureAwait(false);
        if (profile.AccountId.Length > 0 && profile.AccountId != accountId)
            throw new UserError("연결한 Google 계정이 바뀌었습니다. 다시 연결한 뒤 새 전송을 시작해 주세요.");
        return quota;
    }

    private async Task<(DriveQuota Quota, string AccountId)> ReadAboutAsync(CancellationToken ct)
    {
        using var response = await SendAuthorizedAsync(() => new HttpRequestMessage(HttpMethod.Get,
            Api + "about?fields=user(emailAddress,permissionId),storageQuota(limit,usage),maxUploadSize"), ct).ConfigureAwait(false);
        TraceGoogle("drive-account","response",(int)response.StatusCode);
        await EnsureSuccessAsync(response, ct).ConfigureAwait(false);
        using var json = await ReadJsonAsync(response, ct).ConfigureAwait(false);
        var value = json.RootElement;
        var user = value.GetProperty("user");
        var accountId = GetText(user, "permissionId");
        if (accountId.Length == 0) throw new UserError("Google 계정 소유자를 확인하지 못했습니다. 다시 연결해 주세요.");
        var quota = value.GetProperty("storageQuota");
        long? limit = quota.TryGetProperty("limit", out var limitValue) ? LongValue(limitValue) : null;
        long maximum = value.TryGetProperty("maxUploadSize", out var maximumValue) ? LongValue(maximumValue) : 0;
        if (maximum <= 0) throw new UserError("Google Drive 업로드 한도를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
        return (new(limit, quota.TryGetProperty("usage", out var usage) ? LongValue(usage) : 0,
            maximum, GetText(user, "emailAddress")), accountId);
    }

    private static void RequireConfigured(GoogleProfile profile)
    {
        if (profile.ClientId.Length == 0)
            throw new UserError("이 빌드에는 Google 연결 설정이 없습니다. 배포자에게 최신 0km MATE를 요청해 주세요.");
    }

    private static string GetText(JsonElement value, string name) => value.TryGetProperty(name, out var item) && item.ValueKind == JsonValueKind.String ? item.GetString() ?? "" : "";
    private static long LongValue(JsonElement value) => value.ValueKind == JsonValueKind.String ? long.Parse(value.GetString()!, System.Globalization.CultureInfo.InvariantCulture) : value.GetInt64();
    private static async Task<JsonDocument> ReadJsonAsync(HttpResponseMessage response, CancellationToken ct)
    {
        // API metadata/token/error responses must stay small; upload bodies are streamed separately.
        await response.Content.LoadIntoBufferAsync(1024 * 1024, ct).ConfigureAwait(false);
        return JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(ct).ConfigureAwait(false));
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed = true; http.Dispose(); gate.Dispose(); tokenGate.Dispose();
    }
}
