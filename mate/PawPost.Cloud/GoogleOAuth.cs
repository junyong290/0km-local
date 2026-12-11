using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using PawPost.Core;

namespace PawPost.Cloud;

public sealed partial class GoogleDriveService
{
    public async Task<GoogleConnectionInfo> ConnectAsync(Action<Uri>? openBrowser = null, CancellationToken ct = default)
    {
        await gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var profile = Profile(); RequireConfigured(profile);
            string stage="browser";
            TraceGoogle(stage,"starting");
            var previous = profile with { };
            string? oldAccess = ReadSecret(profile, "access"), oldRefresh = ReadSecret(profile, "refresh");
            string verifier = Base64Url(RandomNumberGenerator.GetBytes(64));
            string challenge = Base64Url(SHA256.HashData(Encoding.ASCII.GetBytes(verifier)));
            string state = Base64Url(RandomNumberGenerator.GetBytes(32));
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromMinutes(3));
            try
            {
                int port = ((IPEndPoint)listener.LocalEndpoint).Port;
                string redirect = $"http://127.0.0.1:{port}/oauth/callback";
                var authorization = new Uri("https://accounts.google.com/o/oauth2/v2/auth?" + FormQuery(new Dictionary<string, string>
                {
                    ["client_id"] = profile.ClientId, ["redirect_uri"] = redirect, ["response_type"] = "code",
                    ["scope"] = Scope, ["code_challenge"] = challenge, ["code_challenge_method"] = "S256",
                    ["state"] = state, ["access_type"] = "offline", ["prompt"] = "consent select_account"
                }));
                (openBrowser ?? (uri => Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true })))(authorization);
                TraceGoogle(stage,"waiting-for-callback");
                string code = await ReceiveCodeAsync(listener, port, state, timeout.Token).ConfigureAwait(false);
                TraceGoogle("callback","validated");stage="token-exchange";
                var fields = new Dictionary<string, string>
                {
                    ["client_id"] = profile.ClientId, ["code"] = code, ["code_verifier"] = verifier,
                    ["redirect_uri"] = redirect, ["grant_type"] = "authorization_code"
                };
                AddOptionalClientSecret(profile, fields);
                await RequestTokensAsync(profile, fields, timeout.Token).ConfigureAwait(false);
                stage="drive-account";TraceGoogle(stage,"requesting");
                var (quota, accountId) = await ReadAboutAsync(timeout.Token).ConfigureAwait(false);
                stage="connection-state";TraceGoogle(stage,"saving");
                profile = Profile(); profile.AccountId = accountId; profile.AccountEmail = quota.AccountEmail;
                SaveProfile(profile);
                var connected=GetConnection();
                if(!connected.Connected)throw new UserError("Google 인증 정보의 보안 저장을 확인하지 못했습니다. 다시 연결해 주세요.");
                TraceGoogle(stage,"connected");return connected;
            }
            catch(Exception ex)
            {
                TraceGoogle(stage,ex is OperationCanceledException?"cancelled-or-timed-out":"failed",exception:ex);
                // A failed re-connection must not pair a new token with the previous account's jobs.
                if (oldAccess is null) DeleteSecret(previous, "access"); else SaveSecret(previous, "access", oldAccess);
                if (oldRefresh is null) DeleteSecret(previous, "refresh"); else SaveSecret(previous, "refresh", oldRefresh);
                SaveProfile(previous);
                if (timeout.IsCancellationRequested && !ct.IsCancellationRequested)
                    throw new UserError("Google 연결 시간이 지났습니다. ‘Google 계정 연결’을 다시 눌러 주세요.");
                throw;
            }
            finally { listener.Stop(); }
        }
        finally { gate.Release(); }
    }

    public async Task DisconnectAsync(CancellationToken ct = default)
    {
        await gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var profile = Profile();
            if (profile.ClientId.Length == 0) return;
            string? token = ReadSecret(profile, "refresh") ?? ReadSecret(profile, "access");
            bool revoked = token is null;
            try
            {
                if (token is not null)
                {
                    using var request = new HttpRequestMessage(HttpMethod.Post, "https://oauth2.googleapis.com/revoke")
                    { Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["token"] = token }) };
                    using var response = await http.SendAsync(request, ct).ConfigureAwait(false);
                    // invalid_token also means the grant is already unusable.
                    revoked = response.IsSuccessStatusCode || response.StatusCode == HttpStatusCode.BadRequest;
                }
            }
            catch (HttpRequestException) { }
            catch (TaskCanceledException) when (!ct.IsCancellationRequested) { }
            finally
            {
                DeleteSecret(profile, "access"); DeleteSecret(profile, "refresh");
                if (Directory.Exists(Path.Combine(root, "uploads")))
                    foreach (string file in Directory.EnumerateFiles(Path.Combine(root, "uploads"), "*.json"))
                    {
                        var job = Disk.Read<UploadCheckpoint>(file);
                        if (job?.ClientId == profile.ClientId) DeleteSecret(profile, SessionKind(job.TransferId));
                    }
                profile.AccountId = ""; profile.AccountEmail = ""; profile.ExpiresAt = default; profile.RequiresReconnect = false; SaveProfile(profile);
            }
            if (!revoked) throw new UserError("이 기기의 Google 연결 정보는 지웠습니다. 네트워크 문제로 Google의 권한 철회는 확인하지 못했습니다. Google 계정 → 보안 → 타사 앱 연결에서 PawPost 권한을 확인해 주세요.");
        }
        finally { gate.Release(); }
    }

    private async Task<string> AccessTokenAsync(bool forceRefresh, CancellationToken ct)
    {
        await tokenGate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var profile = Profile(); RequireConfigured(profile);
            if (profile.RequiresReconnect) throw new UserError("Google 연결이 만료되거나 취소되었습니다. 설정에서 Google 계정을 다시 연결해 주세요.");
            var access = ReadSecret(profile, "access");
            if (!forceRefresh && access is not null && profile.ExpiresAt > DateTimeOffset.UtcNow.AddSeconds(60)) return access;
            var refresh = ReadSecret(profile, "refresh");
            if (refresh is null) throw new UserError("Google Drive 연결이 필요합니다. 설정에서 ‘Google 계정 연결’을 눌러 주세요.");
            var fields = new Dictionary<string, string>
            { ["client_id"] = profile.ClientId, ["refresh_token"] = refresh, ["grant_type"] = "refresh_token" };
            AddOptionalClientSecret(profile, fields);
            await RequestTokensAsync(profile, fields, ct).ConfigureAwait(false);
            return ReadSecret(profile, "access") ?? throw new UserError("Google 인증 정보를 저장하지 못했습니다.");
        }
        finally { tokenGate.Release(); }
    }

    private void AddOptionalClientSecret(GoogleProfile profile, Dictionary<string, string> fields)
    {
        // Google's current native-app specification calls this optional. Some existing client
        // registrations still require the installed-app parameter. It is public app identity, not a user token.
        var secret = ReadSecret(profile, "client") ?? (profile.ClientId == publisherId ? publisherParameter : null);
        if (!string.IsNullOrEmpty(secret)) fields["client_secret"] = secret;
    }

    private async Task RequestTokensAsync(GoogleProfile profile, Dictionary<string, string> fields, CancellationToken ct)
    {
        string step=fields["grant_type"]=="authorization_code"?"token-exchange":"token-refresh";
        TraceGoogle(step,"requesting");
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://oauth2.googleapis.com/token")
        { Content = new FormUrlEncodedContent(fields) };
        using var response = await http.SendAsync(request, ct).ConfigureAwait(false);
        using var json = await ReadJsonAsync(response, ct).ConfigureAwait(false);
        if (!response.IsSuccessStatusCode)
        {
            var code = GetText(json.RootElement, "error");
            bool needsSecret=code=="invalid_request"&&GetText(json.RootElement,"error_description").Contains("client_secret",StringComparison.OrdinalIgnoreCase);
            TraceGoogle(step,"rejected",(int)response.StatusCode,needsSecret?"client_secret_required":code);
            if(needsSecret)
                throw new UserError("PawPost의 Google 앱 연결 구성이 누락되었습니다 (토큰 교환 단계). 최신 설치 파일로 업데이트하고 계속되면 배포자에게 문의해 주세요. 일반 사용자는 Google Cloud 설정이나 OAuth JSON을 준비할 필요가 없습니다.");
            if (code is "invalid_client" or "unauthorized_client")
                throw new UserError("PawPost의 Google 앱 인증이 거절되었습니다. 최신 버전을 사용 중인지 확인하고 배포자에게 문의해 주세요. 개발자 확인 항목: 기존 데스크톱 OAuth 클라이언트의 상태·ID·인증 방식. 일반 사용자가 Google Cloud에서 새 앱을 만들 필요는 없습니다.");
            if (code == "invalid_grant")
            {
                // A revoked refresh grant is not a temporary network failure. Keep the account
                // identity and transfer journals, but never advertise its tokens as usable.
                if (fields["grant_type"] == "refresh_token")
                { profile.RequiresReconnect = true; SaveProfile(profile); }
                throw new UserError("Google 연결이 만료되거나 취소되었습니다. 설정에서 Google 계정을 다시 연결해 주세요.");
            }
            throw new UserError("Google 계정 연결을 완료하지 못했습니다. 다시 시도하고 계속되면 배포자에게 문의해 주세요. 배포자는 OAuth 게시 상태·Drive API 설정을 확인해야 합니다.");
        }
        TraceGoogle(step,"accepted",(int)response.StatusCode);
        string access = GetText(json.RootElement, "access_token"), refresh = GetText(json.RootElement, "refresh_token");
        string returnedScope = GetText(json.RootElement, "scope");
        if (returnedScope.Length > 0 && !returnedScope.Split(' ', StringSplitOptions.RemoveEmptyEntries).Contains(Scope))
            throw new UserError("파일을 업로드할 Google Drive 권한이 허용되지 않았습니다. 다시 연결해 주세요.");
        if (access.Length == 0 || (GetText(json.RootElement, "token_type") is string tokenType &&
            !tokenType.Equals("Bearer", StringComparison.OrdinalIgnoreCase)))
            throw new UserError("Google 인증 응답을 확인하지 못했습니다. 다시 연결해 주세요.");
        if (fields["grant_type"] == "authorization_code" && refresh.Length == 0)
            throw new UserError("Google의 오프라인 연결 권한을 받지 못했습니다. Google 계정의 PawPost 연결을 해제한 뒤 다시 연결해 주세요.");
        long expires = json.RootElement.TryGetProperty("expires_in", out var seconds) ? LongValue(seconds) : 3600;
        TraceGoogle("token-store","saving");
        try
        {
            SaveSecret(profile, "access", access);
            if (refresh.Length > 0) SaveSecret(profile, "refresh", refresh);
            profile.RequiresReconnect = false;
            profile.ExpiresAt = DateTimeOffset.UtcNow.AddSeconds(Math.Clamp(expires, 1, 86400));
            SaveProfile(profile);
            if(ReadSecret(profile,"access")!=access||(refresh.Length>0&&ReadSecret(profile,"refresh")!=refresh))
                throw new UserError("Google 인증 정보를 보안 저장소에서 확인하지 못했습니다.");
            TraceGoogle("token-store","verified");
        }
        catch(Exception ex){TraceGoogle("token-store","failed",exception:ex);throw;}
    }

    private static string Base64Url(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    private static string FormQuery(Dictionary<string, string> values) => string.Join('&', values.Select(p => Uri.EscapeDataString(p.Key) + "=" + Uri.EscapeDataString(p.Value)));

    private static async Task<string> ReceiveCodeAsync(TcpListener listener, int port, string state, CancellationToken ct)
    {
        while (true)
        {
            using var client = await listener.AcceptTcpClientAsync(ct).ConfigureAwait(false);
            using var requestTimeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            requestTimeout.CancelAfter(TimeSpan.FromSeconds(5));
            using var stream = client.GetStream();
            var bytes = new byte[16 * 1024]; int used = 0; bool headersEnded = false;
            try
            {
                while (used < bytes.Length)
                {
                    int count = await stream.ReadAsync(bytes.AsMemory(used, bytes.Length - used), requestTimeout.Token).ConfigureAwait(false);
                    if (count == 0) break;
                    used += count;
                    if (Encoding.ASCII.GetString(bytes, 0, used).Contains("\r\n\r\n", StringComparison.Ordinal)) { headersEnded = true; break; }
                }
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested) { continue; }
            string request = Encoding.ASCII.GetString(bytes, 0, used);
            var lines = request.Split("\r\n"); var first = lines[0].Split(' ');
            Uri? uri = null;
            bool valid = headersEnded && first.Length == 3 && first[0] == "GET" && first[1].StartsWith("/oauth/callback?", StringComparison.Ordinal) &&
                Uri.TryCreate($"http://127.0.0.1:{port}" + first[1], UriKind.Absolute, out uri) &&
                lines.Any(line => line.Equals($"Host: 127.0.0.1:{port}", StringComparison.OrdinalIgnoreCase));
            Dictionary<string, string> query = new(StringComparer.Ordinal);
            if (valid)
            {
                try
                {
                    foreach (string pair in uri!.Query.TrimStart('?').Split('&'))
                    {
                        var split = pair.Split('=', 2);
                        if (!query.TryAdd(Uri.UnescapeDataString(split[0]), split.Length == 2 ? Uri.UnescapeDataString(split[1].Replace('+', ' ')) : "")) { valid = false; break; }
                    }
                }
                catch (UriFormatException) { valid = false; }
                valid = valid && query.TryGetValue("state", out var received) &&
                    CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(state), Encoding.UTF8.GetBytes(received));
            }
            string message = valid ? (query.ContainsKey("error")?"Google 연결이 승인되지 않았습니다. PawPost로 돌아가 안내를 확인해 주세요.":"인증 응답을 받았습니다. 아직 연결 완료는 아닙니다. 이 창을 닫고 PawPost에서 연결 결과를 확인해 주세요.") : "유효한 PawPost 연결 요청이 아닙니다. 앱에서 다시 연결해 주세요.";
            byte[] html = Encoding.UTF8.GetBytes("<!doctype html><html lang=ko><meta charset=utf-8><meta name=referrer content=no-referrer><title>PawPost</title><body><h2>PawPost</h2><p>" + message + "</p></body></html>");
            byte[] header = Encoding.ASCII.GetBytes($"HTTP/1.1 {(valid ? "200 OK" : "400 Bad Request")}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {html.Length}\r\nCache-Control: no-store\r\nContent-Security-Policy: default-src 'none'\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n");
            await stream.WriteAsync(header, ct).ConfigureAwait(false); await stream.WriteAsync(html, ct).ConfigureAwait(false);
            if (!valid) continue;
            if (query.ContainsKey("error")) throw new UserError("Google 계정 연결이 취소되었거나 허용되지 않았습니다. 다시 연결할 수 있습니다.");
            if (!query.TryGetValue("code", out var code) || code.Length is < 1 or > 4096) throw new UserError("Google 인증 코드를 받지 못했습니다.");
            return code;
        }
    }
}
