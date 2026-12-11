namespace PawPost.Core;

public sealed record AttachmentLimitProfile(string Name,long RawBytes,string SourceUrl,string Explanation);
public static class AttachmentLimits
{
    // Provider raw-attachment caps are separate from the server's EHLO SIZE (encoded MIME).
    // The latter is checked on a TLS connection before any DATA is sent. Unknown hosts use
    // the administrator/user setting; a display-name change cannot impersonate a provider.
    public static AttachmentLimitProfile For(AccountSettings account)=>account.Host.Trim().ToLowerInvariant() switch
    {
        "smtp.naver.com"=>new("네이버 일반 첨부",10L*1024*1024,"https://help.naver.com/service/30029/contents/21295","네이버 일반 첨부 10 MB 기준. 웹메일의 2 GB 대용량 링크 기능은 SMTP 첨부와 다릅니다. 실제 SMTP SIZE가 더 작으면 그 한도를 적용합니다."),
        "smtp.gmail.com"=>new("Gmail",25L*1024*1024,"https://support.google.com/mail/answer/6584?hl=ko","개인 Gmail 첨부 합계 25 MB 기준. Workspace 조직 정책 및 실제 SMTP SIZE가 더 작으면 그 한도를 적용합니다."),
        _=>new("사용자 지정 SMTP",account.LimitMiB*1024L*1024,"","설정한 한도와 서버가 알리는 SMTP SIZE 중 더 작은 범위를 적용합니다. 수신 서버 정책에 따라 거절될 수 있습니다.")
    };
}
