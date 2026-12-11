using System.Net.Http.Json;
using System.Text.Json;
using MimeKit;
using PawPost.Core;

namespace PawPost.Cloud;

public sealed partial class GoogleDriveService
{
    /// <summary>Shares only a verified PawPost upload with one explicitly approved reader.</summary>
    public async Task<DriveUploadedFile> ShareReaderAsync(DriveUploadedFile file, string recipient, bool explicitConsent, CancellationToken ct = default)
    {
        if (!explicitConsent) throw new UserError("Drive 파일을 이 수신자에게 공유하려면 전송 창에서 읽기 권한 부여에 직접 동의해 주세요.");
        recipient = recipient.Trim();
        if (recipient.Contains('\r') || recipient.Contains('\n') || !MailboxAddress.TryParse(recipient, out var address) || address.Address != recipient)
            throw new UserError("Drive 파일을 공유할 수신 이메일 주소를 확인해 주세요.");
        await gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var profile = Profile();
            var job = Disk.Read<UploadCheckpoint>(CheckpointPath(file.TransferId)) ?? throw new UserError("이 앱에서 업로드한 파일만 공유할 수 있습니다.");
            if (!job.Complete || job.FileId != file.FileId || job.AccountId != profile.AccountId || job.ClientId != profile.ClientId ||
                file.AccountId != job.AccountId || file.SizeBytes != job.Size || !file.Md5Checksum.Equals(job.Md5, StringComparison.OrdinalIgnoreCase))
                throw new UserError("현재 Google 계정으로 올린 전송 파일인지 확인하지 못했습니다. 공유를 중단했습니다.");
            var remote = await GetRemoteAsync(job.FileId, ct).ConfigureAwait(false) ?? throw new UserError("Drive 파일을 찾지 못했습니다. Drive에서 파일이 삭제되었는지 확인해 주세요.");
            VerifyRemote(job, remote);
            var permissions = await VerifyAllowedPermissionsAsync(job, ct).ConfigureAwait(false);
            // Record consent before the mutation, so a response timeout can be reconciled safely.
            if (!job.ConsentedReaders.Keys.Any(x => x.Equals(recipient, StringComparison.OrdinalIgnoreCase)))
            { job.ConsentedReaders[recipient] = DateTimeOffset.UtcNow; SaveCheckpoint(job); }
            string? previouslyApproved = job.ReaderPermissionIds.FirstOrDefault(p => p.Key.Equals(recipient, StringComparison.OrdinalIgnoreCase)).Value;
            if (permissions.Any(p => p.Type == "user" && (p.Role is "reader" or "owner") &&
                (p.Email.Equals(recipient, StringComparison.OrdinalIgnoreCase) || p.Id == previouslyApproved)))
                return Result(job);
            if (recipient.Equals(profile.AccountEmail, StringComparison.OrdinalIgnoreCase) && permissions.Any(p => p.Role == "owner" && p.Id == profile.AccountId))
                return Result(job);

            HttpResponseMessage response; string? approvedPermissionId = null;
            try
            {
                response = await SendAuthorizedAsync(() => new HttpRequestMessage(HttpMethod.Post,
                    Api + "files/" + job.FileId + "/permissions?sendNotificationEmail=false&fields=id,type,role,emailAddress")
                { Content = JsonContent.Create(new { type = "user", role = "reader", emailAddress = recipient }) }, ct, retry: false).ConfigureAwait(false);
            }
            catch (HttpRequestException)
            {
                var after = await ReadPermissionsAsync(job.FileId, ct).ConfigureAwait(false);
                var found = after.FirstOrDefault(p => p.Type == "user" && p.Role == "reader" && p.Email.Equals(recipient, StringComparison.OrdinalIgnoreCase));
                if (found is null) throw new UserError("공유 요청의 결과를 아직 확인하지 못했습니다. 메일은 보내지 않았습니다. 잠시 뒤 재시도하면 기존 권한을 먼저 확인합니다.");
                if (!job.ConsentedPermissionIds.Contains(found.Id)) job.ConsentedPermissionIds.Add(found.Id);
                job.ReaderPermissionIds[recipient] = found.Id;
                SaveCheckpoint(job);
                await VerifyAllowedPermissionsAsync(job, ct).ConfigureAwait(false);
                return Result(job);
            }
            using (response)
            {
                await EnsureSuccessAsync(response, ct, sharing: true).ConfigureAwait(false);
                using var json = await ReadJsonAsync(response, ct).ConfigureAwait(false);
                var permission = ParsePermission(json.RootElement);
                if (permission.Type != "user" || permission.Role != "reader" || permission.Id.Length == 0)
                    throw new UserError("Google Drive의 읽기 권한 응답을 확인하지 못했습니다. 메일 발송을 중단했습니다.");
                if (!job.ConsentedPermissionIds.Contains(permission.Id)) job.ConsentedPermissionIds.Add(permission.Id);
                approvedPermissionId = permission.Id;
                job.ReaderPermissionIds[recipient] = permission.Id;
                SaveCheckpoint(job);
            }
            permissions = await VerifyAllowedPermissionsAsync(job, ct).ConfigureAwait(false);
            if (!permissions.Any(p => p.Type == "user" && p.Role == "reader" &&
                p.Id == approvedPermissionId))
                throw new UserError("수신자의 Drive 읽기 권한을 확인하지 못했습니다. 잠시 뒤 재시도해 주세요.");
            return Result(job);
        }
        finally { gate.Release(); }
    }

    private sealed record DrivePermission(string Id, string Type, string Role, string Email);
    private static DrivePermission ParsePermission(JsonElement item) => new(GetText(item, "id"), GetText(item, "type"), GetText(item, "role"), GetText(item, "emailAddress"));
    private async Task<List<DrivePermission>> ReadPermissionsAsync(string fileId, CancellationToken ct)
    {
        if (!SafeFileId(fileId)) throw new UserError("Google Drive 파일 ID가 올바르지 않습니다.");
        var result = new List<DrivePermission>(); string page = "";
        for (int i = 0; i < 20; i++)
        {
            string uri = Api + "files/" + fileId + "/permissions?fields=nextPageToken,permissions(id,type,role,emailAddress,deleted)&pageSize=100" +
                (page.Length == 0 ? "" : "&pageToken=" + Uri.EscapeDataString(page));
            using var response = await SendAuthorizedAsync(() => new HttpRequestMessage(HttpMethod.Get, uri), ct).ConfigureAwait(false);
            await EnsureSuccessAsync(response, ct).ConfigureAwait(false);
            using var json = await ReadJsonAsync(response, ct).ConfigureAwait(false);
            if (!json.RootElement.TryGetProperty("permissions", out var permissions)) throw new UserError("Google Drive 공유 상태를 확인하지 못했습니다.");
            foreach (var permission in permissions.EnumerateArray())
            {
                if (permission.TryGetProperty("deleted", out var deleted) && deleted.GetBoolean()) continue;
                result.Add(ParsePermission(permission));
            }
            page = GetText(json.RootElement, "nextPageToken");
            if (page.Length == 0) return result;
        }
        throw new UserError("파일의 공유 권한이 너무 많아 안전하게 확인할 수 없습니다. 새 전송을 시작해 주세요.");
    }
    private async Task<List<DrivePermission>> VerifyAllowedPermissionsAsync(UploadCheckpoint job, CancellationToken ct)
    {
        var permissions = await ReadPermissionsAsync(job.FileId, ct).ConfigureAwait(false);
        if (!permissions.Any(p => p.Type == "user" && p.Role == "owner" && p.Id == job.AccountId))
            throw new UserError("Drive 파일 소유자를 확인하지 못해 공유와 메일 전송을 중단했습니다.");
        foreach (var permission in permissions)
        {
            if (permission.Type == "user" && permission.Role == "owner" && permission.Id == job.AccountId) continue;
            if (permission.Type == "user" && permission.Role == "reader" &&
                (job.ConsentedReaders.Keys.Any(x => x.Equals(permission.Email, StringComparison.OrdinalIgnoreCase)) || job.ConsentedPermissionIds.Contains(permission.Id))) continue;
            throw new UserError("Drive 파일에 승인하지 않은 공유 권한이 있어 메일 발송을 중단했습니다. 파일의 공유 설정을 ‘제한됨’으로 확인한 뒤 재시도해 주세요.");
        }
        return permissions;
    }
}
