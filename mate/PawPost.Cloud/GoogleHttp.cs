using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using PawPost.Core;

namespace PawPost.Cloud;

public sealed partial class GoogleDriveService
{
    private static void ValidateApiUri(Uri uri, bool session = false)
    {
        if (!uri.IsAbsoluteUri || uri.Scheme != "https" || uri.Host != "www.googleapis.com" || uri.Port != 443 || uri.UserInfo.Length > 0 ||
            uri.Fragment.Length > 0 || !(session ? uri.AbsolutePath.StartsWith("/upload/drive/v3/files", StringComparison.Ordinal) :
                uri.AbsolutePath.StartsWith("/drive/v3/", StringComparison.Ordinal) || uri.AbsolutePath.StartsWith("/upload/drive/v3/", StringComparison.Ordinal)))
            throw new UserError("Google Drive가 예상하지 않은 서버 주소를 반환했습니다. 인증 정보 보호를 위해 요청을 중단했습니다.");
    }

    private async Task<HttpResponseMessage> SendAuthorizedAsync(Func<HttpRequestMessage> create, CancellationToken ct, bool retry = true)
    {
        bool refreshed = false; int attempt = 0;
        while (true)
        {
            using var request = create();
            ValidateApiUri(request.RequestUri!);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await AccessTokenAsync(false, ct).ConfigureAwait(false));
            HttpResponseMessage response;
            try { response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false); }
            catch (TaskCanceledException) when (!ct.IsCancellationRequested)
            {
                if (!retry) throw new HttpRequestException("Google Drive request timed out.");
                if (++attempt >= 4) throw new UserError("Google Drive 연결 시간이 지났습니다. 인터넷 연결을 확인한 뒤 재시도해 주세요.");
                await Task.Delay(TimeSpan.FromSeconds(Math.Pow(2, attempt - 1)), ct).ConfigureAwait(false); continue;
            }
            catch (HttpRequestException) when (retry)
            {
                if (++attempt >= 4) throw new UserError("Google Drive에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 재시도해 주세요.");
                await Task.Delay(TimeSpan.FromSeconds(Math.Pow(2, attempt - 1)), ct).ConfigureAwait(false); continue;
            }
            if (response.StatusCode == HttpStatusCode.Unauthorized && !refreshed)
            {
                response.Dispose(); await AccessTokenAsync(true, ct).ConfigureAwait(false); refreshed = true; continue;
            }
            bool temporary = response.StatusCode == HttpStatusCode.TooManyRequests || (int)response.StatusCode >= 500;
            if (response.StatusCode == HttpStatusCode.Forbidden)
                temporary = (await ErrorReasonAsync(response, ct).ConfigureAwait(false)) is "rateLimitExceeded" or "userRateLimitExceeded";
            if (retry && temporary && ++attempt < 4)
            {
                TimeSpan delay = RetryDelay(response, attempt); response.Dispose();
                await Task.Delay(delay, ct).ConfigureAwait(false); continue;
            }
            return response;
        }
    }

    private static TimeSpan RetryDelay(HttpResponseMessage response, int attempt)
    {
        TimeSpan? suggested = response.Headers.RetryAfter?.Delta;
        if (suggested is null && response.Headers.RetryAfter?.Date is DateTimeOffset at) suggested = at - DateTimeOffset.UtcNow;
        return TimeSpan.FromSeconds(Math.Clamp(suggested?.TotalSeconds ?? Math.Pow(2, attempt - 1), 0.1, 30));
    }

    private static async Task<string> ErrorReasonAsync(HttpResponseMessage response, CancellationToken ct)
    {
        try
        {
            using var json = await ReadJsonAsync(response, ct).ConfigureAwait(false);
            if (json.RootElement.TryGetProperty("error", out var error) && error.ValueKind == JsonValueKind.Object &&
                error.TryGetProperty("errors", out var errors) && errors.ValueKind == JsonValueKind.Array && errors.GetArrayLength() > 0)
                return GetText(errors[0], "reason");
        }
        catch (JsonException) { }
        return "";
    }

    private static async Task EnsureSuccessAsync(HttpResponseMessage response, CancellationToken ct, bool sharing = false)
    {
        if (response.IsSuccessStatusCode) return;
        var reason = await ErrorReasonAsync(response, ct).ConfigureAwait(false);
        if ((int)response.StatusCode is >= 300 and < 400)
            throw new UserError("예상하지 않은 Google 서버 리디렉션을 차단했습니다. 잠시 뒤 재시도해 주세요.");
        if (reason == "storageQuotaExceeded") throw new UserError("Google Drive 저장 공간이 부족합니다. Drive·Gmail·Google 포토의 저장 공간을 확보한 뒤 재시도해 주세요.");
        if (reason is "dailyLimitExceeded" or "downloadQuotaExceeded") throw new UserError("Google Drive의 일일 사용 한도에 도달했습니다. Google Cloud의 API 할당량과 계정 업로드 한도를 확인한 뒤 나중에 재시도해 주세요.");
        if (response.StatusCode == HttpStatusCode.TooManyRequests || reason is "rateLimitExceeded" or "userRateLimitExceeded" or "sharingRateLimitExceeded")
            throw new UserError("Google Drive 요청이 잠시 제한되었습니다. 잠시 기다린 뒤 재시도하면 기존 업로드를 확인하여 이어갑니다.");
        if (response.StatusCode == HttpStatusCode.Unauthorized) throw new UserError("Google 연결이 만료되었습니다. 설정에서 다시 연결해 주세요.");
        if (sharing && response.StatusCode is HttpStatusCode.BadRequest or HttpStatusCode.Forbidden)
            throw new UserError("이 수신자에게 Drive 접근 권한을 줄 수 없습니다. 받는 주소가 Google 계정인지, 회사·학교 계정의 외부 공유가 허용되는지 확인해 주세요. 파일은 비공개로 보관되며 메일은 보내지 않았습니다.");
        if (response.StatusCode == HttpStatusCode.Forbidden)
            throw new UserError("Google Drive에서 요청을 허용하지 않았습니다. Drive API 사용 설정·OAuth 권한·계정 저장 공간·회사 계정 정책을 확인해 주세요.");
        if ((int)response.StatusCode >= 500) throw new UserError("Google Drive 서버에 일시적인 문제가 있습니다. 잠시 뒤 재시도해 주세요.");
        throw new UserError($"Google Drive 작업을 완료하지 못했습니다 (HTTP {(int)response.StatusCode}). 연결 설정을 확인한 뒤 재시도해 주세요.");
    }
}
