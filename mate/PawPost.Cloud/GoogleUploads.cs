using System.Buffers;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using PawPost.Core;

namespace PawPost.Cloud;

public sealed partial class GoogleDriveService
{
    private const string FileFields = "id,name,size,md5Checksum,ownedByMe,trashed,appProperties";
    private static string SessionKind(string transferId) => "session/" + HashKey(transferId);
    private string CheckpointPath(string transferId) => Path.Combine(root, "uploads", HashKey(transferId) + ".json");
    private void SaveCheckpoint(UploadCheckpoint job) => Disk.Write(CheckpointPath(job.TransferId), job);
    private static bool SafeFileId(string value) => value.Length is >= 1 and <= 200 && value.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_');

    public async Task<DriveUploadedFile> UploadPrivateAsync(CloudUploadRequest request, IProgress<CloudProgress>? progress = null, CancellationToken ct = default)
    {
        await gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var profile = Profile(); RequireConfigured(profile);
            if (!GetConnection().Connected) throw new UserError("Google Drive를 먼저 연결해 주세요.");
            if (request.TransferId.Length is < 1 or > 200 || request.Sha256.Length != 64 || request.Sha256.Any(c => !char.IsAsciiHexDigit(c)))
                throw new UserError("전송 준비 정보가 올바르지 않습니다. 파일을 다시 놓아 주세요.");
            if (request.FileName.Length is < 1 or > 200 || request.FileName.IndexOfAny(['/', '\\', '\r', '\n', '\0']) >= 0)
                throw new UserError("업로드할 파일 이름을 확인해 주세요.");
            if (!File.Exists(request.FilePath)) throw new UserError("준비한 파일을 찾을 수 없습니다. 원본 파일을 다시 놓아 주세요.");
            await using var file = new FileStream(request.FilePath, FileMode.Open, FileAccess.Read, FileShare.Read, 1024 * 1024,
                FileOptions.Asynchronous | FileOptions.SequentialScan);
            long size = file.Length;
            progress?.Report(new(CloudPhase.Preparing, "꾸러미가 바뀌지 않았는지 확인하고 있어요", 0, size));
            var (sha, md5) = await HashFileAsync(file, ct).ConfigureAwait(false);
            if (!sha.Equals(request.Sha256, StringComparison.OrdinalIgnoreCase))
                throw new UserError("준비한 파일 내용이 바뀌었습니다. 원본을 다시 놓아 새로 전송해 주세요.");
            var job = Disk.Read<UploadCheckpoint>(CheckpointPath(request.TransferId));
            if (job is null)
            {
                job = new UploadCheckpoint
                {
                    TransferId = request.TransferId, ClientId = profile.ClientId, AccountId = profile.AccountId,
                    Name = request.FileName, Size = size, Sha256 = sha, Md5 = md5
                };
                SaveCheckpoint(job);
            }
            if (job.ClientId != profile.ClientId || job.AccountId != profile.AccountId)
                throw new UserError("이 업로드를 시작한 Google 계정으로 다시 연결해 주세요. 다른 계정에 같은 파일을 자동 복제하지 않습니다.");
            if (job.Size != size || !job.Sha256.Equals(sha, StringComparison.OrdinalIgnoreCase) || job.Name != request.FileName)
                throw new UserError("이전 업로드와 파일 내용 또는 이름이 다릅니다. 새 전송으로 시작해 주세요.");

            // A timeout after the final chunk must not create a second remote file on retry.
            if (job.FileId.Length > 0)
            {
                var existing = await GetRemoteAsync(job.FileId, ct).ConfigureAwait(false);
                if (existing is not null) return await FinishUploadAsync(job, existing, progress, ct).ConfigureAwait(false);
                if (job.Complete) throw new UserError("이전에 업로드한 Drive 파일이 삭제되었거나 접근할 수 없습니다. 새 전송을 시작해 주세요.");
            }
            progress?.Report(new(CloudPhase.CheckingQuota, "Google Drive 저장 공간을 확인하고 있어요", 0, size));
            var quota = await GetQuotaAsync(ct).ConfigureAwait(false);
            if (size > quota.MaxUploadBytes)
                throw new UserError($"파일 크기가 Google Drive의 파일당 업로드 한도({FormatBytes(quota.MaxUploadBytes)})를 넘습니다.");
            if (quota.FreeBytes is long free && size > free)
                throw new UserError($"Google Drive 저장 공간이 부족합니다. 필요한 공간 {FormatBytes(size)}, 남은 공간 {FormatBytes(free)}입니다. 공간을 확보한 뒤 재시도해 주세요.");
            if (job.FileId.Length == 0)
            {
                using var response = await SendAuthorizedAsync(() => new HttpRequestMessage(HttpMethod.Get, Api + "files/generateIds?count=1&space=drive&type=files"), ct).ConfigureAwait(false);
                await EnsureSuccessAsync(response, ct).ConfigureAwait(false);
                using var json = await ReadJsonAsync(response, ct).ConfigureAwait(false);
                string id = json.RootElement.GetProperty("ids")[0].GetString() ?? "";
                if (!SafeFileId(id)) throw new UserError("Google Drive 파일 ID를 확인하지 못했습니다.");
                job.FileId = id; SaveCheckpoint(job); // Durable before any create request.
            }

            string? session = ReadSecret(profile, SessionKind(job.TransferId));
            bool probe = session is not null;
            int recoveries = 0, stalled = 0;
            while (true)
            {
                ct.ThrowIfCancellationRequested();
                if (session is null)
                {
                    var started = await StartUploadAsync(job, ct).ConfigureAwait(false);
                    if (started.Existing is not null) return await FinishUploadAsync(job, started.Existing, progress, ct).ConfigureAwait(false);
                    session = started.Session!;
                    // The URL is a bearer capability; it is never written to the JSON journal.
                    SaveSecret(profile, SessionKind(job.TransferId), session);
                    job.ConfirmedBytes = 0; SaveCheckpoint(job); probe = false;
                }
                ValidateApiUri(new Uri(session), session: true);
                HttpResponseMessage response;
                bool wasProbe = probe;
                try
                {
                    if (probe)
                    {
                        response = await SendAuthorizedAsync(() => StatusRequest(session, size), ct, retry: false).ConfigureAwait(false);
                    }
                    else
                    {
                        long offset = job.ConfirmedBytes;
                        if (offset < 0 || offset > size) throw new UserError("업로드 진행 위치가 올바르지 않습니다. 다시 전송해 주세요.");
                        int count = (int)Math.Min(ChunkBytes, size - offset);
                        byte[] chunk = new byte[count];
                        file.Position = offset;
                        await file.ReadExactlyAsync(chunk, ct).ConfigureAwait(false);
                        progress?.Report(new(CloudPhase.Uploading, "고양이가 Drive로 꾸러미를 올리고 있어요", offset, size));
                        response = await SendAuthorizedAsync(() => ChunkRequest(session, chunk, offset, size), ct, retry: false).ConfigureAwait(false);
                    }
                }
                catch (HttpRequestException)
                {
                    if (++recoveries > 4) throw new UserError("업로드 연결이 끊겼습니다. 인터넷 연결을 확인한 뒤 재시도하면 확인된 위치부터 이어갑니다.");
                    progress?.Report(new(CloudPhase.Uploading, "연결을 확인한 뒤 이어 올리고 있어요", job.ConfirmedBytes, size));
                    await Task.Delay(TimeSpan.FromSeconds(Math.Pow(2, recoveries - 1)), ct).ConfigureAwait(false);
                    probe = true; continue;
                }
                using (response)
                {
                    if (response.IsSuccessStatusCode)
                    {
                        using var json = await ReadJsonAsync(response, ct).ConfigureAwait(false);
                        var remote = ParseRemote(json.RootElement);
                        // Fetch metadata separately if the completion response omits requested fields.
                        if (remote.Sha256.Length == 0 || remote.Md5.Length == 0)
                            remote = await GetRemoteAsync(job.FileId, ct).ConfigureAwait(false) ?? throw new UserError("업로드 결과 확인이 늦어지고 있습니다. 재시도하면 같은 파일을 확인합니다.");
                        return await FinishUploadAsync(job, remote, progress, ct).ConfigureAwait(false);
                    }
                    if ((int)response.StatusCode == 308)
                    {
                        long next = ConfirmedOffset(response, size);
                        if (!wasProbe && next <= job.ConfirmedBytes && ++stalled > 3)
                            throw new UserError("Google Drive가 업로드 진행을 확인하지 못했습니다. 잠시 뒤 재시도해 주세요.");
                        if (next > job.ConfirmedBytes) { stalled = 0; recoveries = 0; }
                        job.ConfirmedBytes = next; SaveCheckpoint(job);
                        progress?.Report(new(CloudPhase.Uploading, "고양이가 Drive로 꾸러미를 올리고 있어요", next, size));
                        // A 308 with all bytes acknowledged still needs a final completion result.
                        probe = next == size;
                        if (probe && ++stalled > 3) throw new UserError("업로드 완료를 Google Drive에서 확인 중입니다. 잠시 뒤 재시도해 주세요.");
                        continue;
                    }
                    if (response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Gone)
                    {
                        var existing = await GetRemoteAsync(job.FileId, ct).ConfigureAwait(false);
                        if (existing is not null) return await FinishUploadAsync(job, existing, progress, ct).ConfigureAwait(false);
                        if (++recoveries > 4) throw new UserError("업로드 세션이 만료되었습니다. 연결을 확인한 뒤 재시도해 주세요.");
                        DeleteSecret(profile, SessionKind(job.TransferId)); session = null; probe = false; continue;
                    }
                    bool temporary = (int)response.StatusCode >= 500 || response.StatusCode == HttpStatusCode.TooManyRequests;
                    if (response.StatusCode == HttpStatusCode.Forbidden)
                        temporary = (await ErrorReasonAsync(response, ct).ConfigureAwait(false)) is "rateLimitExceeded" or "userRateLimitExceeded";
                    if (temporary && ++recoveries <= 4)
                    {
                        progress?.Report(new(CloudPhase.Uploading, "Google Drive 응답을 기다린 뒤 이어 올려요", job.ConfirmedBytes, size));
                        await Task.Delay(RetryDelay(response, recoveries), ct).ConfigureAwait(false);
                        probe = true; continue;
                    }
                    await EnsureSuccessAsync(response, ct).ConfigureAwait(false);
                }
            }
        }
        catch (IOException) { throw new UserError("업로드할 파일을 읽거나 진행 정보를 저장하지 못했습니다. 파일 접근 권한과 디스크 공간을 확인해 주세요."); }
        finally { gate.Release(); }
    }

    private async Task<(string? Session, RemoteFile? Existing)> StartUploadAsync(UploadCheckpoint job, CancellationToken ct)
    {
        string uri = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=" + Uri.EscapeDataString(FileFields);
        using var response = await SendAuthorizedAsync(() =>
        {
            var message = new HttpRequestMessage(HttpMethod.Post, uri)
            {
                Content = JsonContent.Create(new
                {
                    id = job.FileId, name = job.Name, mimeType = MimeType(job.Name), parents = new[] { "root" },
                    appProperties = new Dictionary<string, string> { ["pawpostTransfer"] = HashKey(job.TransferId), ["pawpostSha256"] = job.Sha256 }
                })
            };
            message.Headers.TryAddWithoutValidation("X-Upload-Content-Type", MimeType(job.Name));
            message.Headers.TryAddWithoutValidation("X-Upload-Content-Length", job.Size.ToString(System.Globalization.CultureInfo.InvariantCulture));
            return message;
        }, ct).ConfigureAwait(false);
        if (response.StatusCode == HttpStatusCode.Conflict)
        {
            var existing = await GetRemoteAsync(job.FileId, ct).ConfigureAwait(false);
            if (existing is not null) return (null, existing);
            throw new UserError("이전 업로드 결과를 아직 확인하지 못했습니다. 잠시 뒤 재시도하세요. 중복 파일은 새로 만들지 않았습니다.");
        }
        await EnsureSuccessAsync(response, ct).ConfigureAwait(false);
        var location = response.Headers.Location;
        if (location is null || !location.IsAbsoluteUri) throw new UserError("Google Drive 업로드 주소를 받지 못했습니다. 다시 시도해 주세요.");
        ValidateApiUri(location, session: true);
        return (location.AbsoluteUri, null);
    }

    private static HttpRequestMessage StatusRequest(string session, long size)
    {
        var message = new HttpRequestMessage(HttpMethod.Put, session) { Content = new ByteArrayContent([]) };
        message.Content.Headers.TryAddWithoutValidation("Content-Range", "bytes */" + size.ToString(System.Globalization.CultureInfo.InvariantCulture));
        return message;
    }
    private static HttpRequestMessage ChunkRequest(string session, byte[] bytes, long offset, long size)
    {
        var message = new HttpRequestMessage(HttpMethod.Put, session) { Content = new ByteArrayContent(bytes) };
        message.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        message.Content.Headers.TryAddWithoutValidation("Content-Range", bytes.Length == 0 ? $"bytes */{size}" : $"bytes {offset}-{offset + bytes.Length - 1}/{size}");
        return message;
    }
    private static long ConfirmedOffset(HttpResponseMessage response, long size)
    {
        if (!response.Headers.TryGetValues("Range", out var values)) return 0;
        string range = values.Single();
        if (!range.StartsWith("bytes=0-", StringComparison.OrdinalIgnoreCase) || !long.TryParse(range[8..], out long last) || last < 0 || last >= size)
            throw new UserError("Google Drive의 업로드 진행 응답이 올바르지 않습니다. 전송을 중단했습니다.");
        return last + 1;
    }
    private static string MimeType(string name) => name.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) ? "application/zip" : "application/octet-stream";
    private static string FormatBytes(long bytes) => $"{bytes / 1048576d:N1} MB";

    private static async Task<(string Sha256, string Md5)> HashFileAsync(FileStream file, CancellationToken ct)
    {
        using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        using var md5 = IncrementalHash.CreateHash(HashAlgorithmName.MD5);
        byte[] buffer = ArrayPool<byte>.Shared.Rent(1024 * 1024);
        try
        {
            int count;
            while ((count = await file.ReadAsync(buffer, ct).ConfigureAwait(false)) != 0)
            { sha.AppendData(buffer, 0, count); md5.AppendData(buffer, 0, count); }
            return (Convert.ToHexString(sha.GetHashAndReset()), Convert.ToHexString(md5.GetHashAndReset()).ToLowerInvariant());
        }
        finally { ArrayPool<byte>.Shared.Return(buffer); file.Position = 0; }
    }

    private sealed record RemoteFile(string Id, string Name, long Size, string Md5, bool OwnedByMe, bool Trashed, string TransferHash, string Sha256);
    private static RemoteFile ParseRemote(JsonElement json)
    {
        var props = json.TryGetProperty("appProperties", out var properties) ? properties : default;
        return new(GetText(json, "id"), GetText(json, "name"), json.TryGetProperty("size", out var size) ? LongValue(size) : -1,
            GetText(json, "md5Checksum"), json.TryGetProperty("ownedByMe", out var owned) && owned.GetBoolean(),
            json.TryGetProperty("trashed", out var trashed) && trashed.GetBoolean(),
            props.ValueKind == JsonValueKind.Object ? GetText(props, "pawpostTransfer") : "",
            props.ValueKind == JsonValueKind.Object ? GetText(props, "pawpostSha256") : "");
    }
    private async Task<RemoteFile?> GetRemoteAsync(string id, CancellationToken ct)
    {
        if (!SafeFileId(id)) throw new UserError("저장된 Google Drive 파일 ID가 올바르지 않습니다.");
        using var response = await SendAuthorizedAsync(() => new HttpRequestMessage(HttpMethod.Get, Api + "files/" + id + "?fields=" + Uri.EscapeDataString(FileFields)), ct).ConfigureAwait(false);
        if (response.StatusCode == HttpStatusCode.NotFound) return null;
        await EnsureSuccessAsync(response, ct).ConfigureAwait(false);
        using var json = await ReadJsonAsync(response, ct).ConfigureAwait(false);
        return ParseRemote(json.RootElement);
    }
    private static void VerifyRemote(UploadCheckpoint job, RemoteFile remote)
    {
        if (remote.Id != job.FileId || remote.Size != job.Size || !remote.Md5.Equals(job.Md5, StringComparison.OrdinalIgnoreCase) ||
            !remote.OwnedByMe || remote.Trashed || remote.TransferHash != HashKey(job.TransferId) ||
            !remote.Sha256.Equals(job.Sha256, StringComparison.OrdinalIgnoreCase))
            throw new UserError("Drive 파일의 소유권·크기·내용 검증이 일치하지 않아 공유와 메일 발송을 중단했습니다. Drive에서 파일을 확인한 뒤 새 전송을 시작해 주세요.");
    }
    private async Task<DriveUploadedFile> FinishUploadAsync(UploadCheckpoint job, RemoteFile remote, IProgress<CloudProgress>? progress, CancellationToken ct)
    {
        progress?.Report(new(CloudPhase.Verifying, "Drive에 올라간 파일의 크기와 내용을 확인하고 있어요", job.Size, job.Size));
        VerifyRemote(job, remote);
        await VerifyAllowedPermissionsAsync(job, ct).ConfigureAwait(false);
        job.Complete = true; job.ConfirmedBytes = job.Size; SaveCheckpoint(job);
        DeleteSecret(Profile(), SessionKind(job.TransferId));
        progress?.Report(new(CloudPhase.Complete, "Drive 업로드 확인 완료 · 아직 메일을 보낸 것은 아니에요", job.Size, job.Size));
        return Result(job);
    }
    private static DriveUploadedFile Result(UploadCheckpoint job) => new(job.FileId, job.Name, job.Size, job.Md5,
        "https://drive.google.com/file/d/" + job.FileId + "/view", job.TransferId, job.AccountId);
}
