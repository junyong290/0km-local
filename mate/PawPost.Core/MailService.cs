using System.Security.Cryptography;
using System.Text;
using System.Net.Sockets;
using MailKit.Net.Smtp;
using MailKit.Security;
using MimeKit;

namespace PawPost.Core;

public sealed class MailService(JobStore store,ISecretStore secrets,Func<SmtpClient>? clientFactory=null)
{
    readonly SemaphoreSlim gate=new(1,1);
    public event Action<MailJob>? Changed;
    public bool Busy => gate.CurrentCount==0;
    void State(MailJob j,JobState s,string text){store.Change(j,s,text);Changed?.Invoke(j);}
    public static async Task CheckConnection(AccountSettings account,string secret,CancellationToken ct=default)
    {
        account.Validate();
        using var client=new SmtpClient { Timeout=20000 };
        await client.ConnectAsync(account.Host,account.Port,account.ImplicitTls?SecureSocketOptions.SslOnConnect:SecureSocketOptions.StartTls,ct);
        await client.AuthenticateAsync(account.Sender,secret,ct);
        await client.DisconnectAsync(true,ct); // Deliberately no test email.
    }
    public event Action<TransferProgress>? Progress;
    public static string Fingerprint(PackageDraft draft,AccountSettings account)=>Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(account.Sender.ToLowerInvariant()+"|"+account.Recipient.ToLowerInvariant()+"|"+draft.ContentDigest)));
    public void EnsureCanStart(string fingerprint,string? repeatOfId=null)
    {
        var matches=store.Jobs.Where(j=>j.Fingerprint==fingerprint).ToArray();
        if(matches.Length==0&&store.Duplicate(fingerprint)?.State==JobState.Sent)throw new UserError("이미 전송한 파일입니다. 완료 기록은 삭제되었지만 중복 발송 방지 정보는 유지됩니다.");
        if(matches.Any(j=>j.State==JobState.Unknown))throw new UserError("같은 파일의 전송 여부가 불확실합니다. 중복 방지를 위해 다시 보내지 않았어요. 메일함을 확인해 주세요.");
        bool intentional=repeatOfId!=null&&store.Jobs.Any(j=>j.Id==repeatOfId&&j.State==JobState.Sent);
        if(repeatOfId!=null&&!intentional)throw new UserError("완료된 전송 기록에서만 다시 보내기를 시작할 수 있어요.");
        if(matches.Any(j=>j.State==JobState.Failed))throw new UserError("같은 파일의 실패 기록이 있어요. ‘전송 기록’에서 재시도해 주세요.");
        if(matches.Length>0&&!intentional)throw new UserError("중복으로 보내지 않았어요. 다시 보내려면 ‘전송 기록’에서 선택해 주세요.");
    }
    public async Task<DeliveryAssessment> AssessAsync(PackageDraft draft,AccountSettings account,CancellationToken ct=default)
    {
        account.Validate();
        var assessment=new EmailAttachmentPolicy().Assess(draft,account);
        if(!assessment.CanSend)return assessment;
        string secret=secrets.Read(account.CredentialKey)??throw new UserError("먼저 설정에서 메일 계정을 연결해 주세요.");
        using var client=clientFactory?.Invoke()??new SmtpClient();client.Timeout=20000;
        await client.ConnectAsync(account.Host,account.Port,account.ImplicitTls?SecureSocketOptions.SslOnConnect:SecureSocketOptions.StartTls,ct).ConfigureAwait(false);
        await client.AuthenticateAsync(account.Sender,secret,ct).ConfigureAwait(false);
        if(client.MaxSize>0)
        {
            // Raw files within the provider cap can still exceed the advertised encoded MIME limit.
            var preview=new MailJob {Account=account};
            preview.Files.Add(new(draft.AttachmentName,draft.PayloadPath,draft.PackedBytes,draft.PayloadSha256));
            using var message=await CreateMessage(preview,ct).ConfigureAwait(false);
            using var counter=new CountingStream();await message.WriteToAsync(counter,ct).ConfigureAwait(false);
            if(counter.Length>client.MaxSize)assessment=new(DeliveryRoute.ExternalLinkRequired,$"메일 인코딩 후 {Sizes.Format(counter.Length)}로 서버 한도 {Sizes.Format(client.MaxSize)}를 넘습니다. Google Drive 링크로 보낼 수 있어요.");
        }
        try{await client.DisconnectAsync(true,ct).ConfigureAwait(false);}catch{ /* No mail was submitted. */ }
        return assessment;
    }
    public async Task<MailJob> SendLinkAsync(CloudLinkInfo link,AccountSettings account,string fingerprint,string[] sourcePaths,IReadOnlyList<SourceItem> contents,long originalBytes,bool isZip,string? repeatOfId=null,CancellationToken ct=default)
    {
        if(!await gate.WaitAsync(0,ct))throw new UserError("다른 파일을 보내고 있습니다.");
        try
        {
            account.Validate();ValidateLink(link);
            if(!account.Connected||string.IsNullOrEmpty(secrets.Read(account.CredentialKey)))throw new UserError("먼저 설정에서 메일 계정을 연결해 주세요.");
            // A committed mail journal is authoritative even if the cloud journal update failed.
            var existing=store.Jobs.SingleOrDefault(x=>x.CloudLink?.TransferId==link.TransferId);
            if(existing!=null)return existing;
            EnsureCanStart(fingerprint,repeatOfId);
            var job=new MailJob{Account=account,Fingerprint=fingerprint,CloudLink=link,SourcePaths=sourcePaths,Contents=contents.ToList(),OriginalBytes=originalBytes,PackedBytes=link.SizeBytes,IsZip=isZip,RepeatOfId=repeatOfId};
            job.Files.Add(new(link.Name,"",link.SizeBytes,link.PayloadSha256));
            ct.ThrowIfCancellationRequested();store.Add(job);
            await Send(job,ct).ConfigureAwait(false);return job;
        }
        finally{gate.Release();}
    }
    static void ValidateLink(CloudLinkInfo link)
    {
        if(string.IsNullOrWhiteSpace(link.FileId)||link.FileId.Any(c=>!char.IsAsciiLetterOrDigit(c)&&c!='_'&&c!='-')||link.Url!="https://drive.google.com/file/d/"+link.FileId+"/view")throw new UserError("안전한 Google Drive 파일 링크가 아닙니다.");
    }
    public async Task<MailJob> DropAsync(string[] paths,AccountSettings account,CancellationToken ct=default)
    {
        if(!await gate.WaitAsync(0,ct))throw new UserError("앞 파일을 보내고 있어요. 잠시 후 놓아 주세요.");
        try
        {
            using var draft=await new PackagingService(store.Root).PrepareAsync(paths,null,ct).ConfigureAwait(false);
            return await Task.Run(()=>CommitAndSend(draft,account,null,ct),ct).ConfigureAwait(false);
        }
        finally{gate.Release();}
    }
    public async Task<MailJob> SendDraftAsync(PackageDraft draft,AccountSettings account,string? repeatOfId=null,CancellationToken ct=default)
    {
        if(!await gate.WaitAsync(0,ct))throw new UserError("다른 파일을 보내고 있습니다.");
        try{return await Task.Run(()=>CommitAndSend(draft,account,repeatOfId,ct),ct).ConfigureAwait(false);}
        finally{gate.Release();}
    }
    async Task<MailJob> CommitAndSend(PackageDraft draft,AccountSettings account,string? repeatOfId,CancellationToken ct)
    {
        account.Validate();ct.ThrowIfCancellationRequested();
        if(draft.Consumed)throw new UserError("이미 접수한 꾸러미입니다. 중복으로 보내지 않았어요.");
        if(!account.Connected||string.IsNullOrEmpty(secrets.Read(account.CredentialKey)))throw new UserError("먼저 설정에서 메일 계정을 연결해 주세요.");
        var assessment=new EmailAttachmentPolicy().Assess(draft,account);if(!assessment.CanSend)throw new UserError(assessment.Explanation);
        string name=draft.IsZip?PackageDraft.ZipName(draft.AttachmentName):Path.GetFileName(draft.AttachmentName);
        string fingerprint=Fingerprint(draft,account);EnsureCanStart(fingerprint,repeatOfId);
        var job=new MailJob{Account=account,Fingerprint=fingerprint,SourcePaths=draft.SourcePaths,Contents=draft.Contents.ToList(),OriginalBytes=draft.OriginalBytes,PackedBytes=draft.PackedBytes,IsZip=draft.IsZip,RepeatOfId=repeatOfId};
        string dir=Path.Combine(store.Spool,job.Id);Directory.CreateDirectory(dir);
        try
        {
            string staged=Path.Combine(dir,"00.attachment");File.Copy(draft.PayloadPath,staged);
            using(var stream=File.OpenRead(staged))
            {
                string hash=Convert.ToHexString(SHA256.HashData(stream));
                if(hash!=draft.PayloadSha256||stream.Length!=draft.PackedBytes)throw new UserError("준비된 꾸러미가 변경되었습니다. 다시 파일을 놓아 주세요.");
                job.Files.Add(new(name,staged,stream.Length,hash));
            }
            ct.ThrowIfCancellationRequested();store.Add(job);draft.Consumed=true;
            await Send(job,ct).ConfigureAwait(false);return job;
        }
        catch{if(!store.Jobs.Contains(job))store.Cleanup(job);throw;}
    }
    sealed class UploadProgress(Action<TransferProgress> report):MailKit.ITransferProgress
    {
        readonly System.Diagnostics.Stopwatch clock=System.Diagnostics.Stopwatch.StartNew();
        public void Report(long bytesTransferred)=>Report(bytesTransferred,0);
        public void Report(long bytesTransferred,long totalSize)
        {
            bool done=totalSize>0&&bytesTransferred>=totalSize;
            if(!done&&clock.ElapsedMilliseconds<80)return;clock.Restart();
            report(new(done?TransferPhase.AwaitingAcceptance:TransferPhase.Uploading,done?"메일 서버의 접수를 확인 중":"첨부파일 업로드 중",bytesTransferred,totalSize>0?totalSize:null));
        }
    }
    public async Task RetryAsync(MailJob j,CancellationToken ct=default)
    {
        if(!await gate.WaitAsync(0,ct))throw new UserError("다른 파일을 보내고 있습니다.");
        try
        {
            if(j.State!=JobState.Failed)throw new UserError("확실히 실패한 전송만 재시도할 수 있습니다.");
            await Task.Run(()=>Send(j,ct),ct).ConfigureAwait(false);
        }
        finally{gate.Release();}
    }
    async Task Send(MailJob j,CancellationToken ct)
    {
        bool sendStarted=false,accepted=false;
        try
        {
            j.Attempts++;
            State(j,JobState.Connecting,"전송 중 · 보안 연결 확인");Progress?.Invoke(new(TransferPhase.Connecting,"메일 서버에 안전하게 연결 중"));
            string secret=secrets.Read(j.Account.CredentialKey)??throw new UserError("저장된 앱 비밀번호가 없습니다. 같은 발송 계정을 다시 연결해 주세요.");
            using var message=await CreateMessage(j,ct).ConfigureAwait(false);
            // Count the real MIME bytes, including base64 overhead, before issuing DATA.
            using var encoded=new CountingStream();await message.WriteToAsync(encoded,ct);
            using var client=clientFactory?.Invoke()??new SmtpClient();client.Timeout=30000;
            using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);timeout.CancelAfter(TimeSpan.FromMinutes(3));
            var token=timeout.Token;
            await client.ConnectAsync(j.Account.Host,j.Account.Port,j.Account.ImplicitTls?SecureSocketOptions.SslOnConnect:SecureSocketOptions.StartTls,token);
            await client.AuthenticateAsync(j.Account.Sender,secret,token);
            if(client.MaxSize>0&&encoded.Length>client.MaxSize)throw new UserError("메일 서버의 첨부 용량 제한을 넘습니다. 더 작은 파일로 보내 주세요.");
            // Journal must reach disk BEFORE any potentially accepted message bytes.
            State(j,JobState.Sending,j.CloudLink==null?"전송 중 · 첨부파일 전달":"전송 중 · 다운로드 링크 메일 전달");sendStarted=true;
            Progress?.Invoke(new(TransferPhase.Uploading,j.CloudLink==null?"첨부파일 업로드 중":"다운로드 링크 메일 전송 중"));
            await client.SendAsync(message,token,new UploadProgress(p=>Progress?.Invoke(p)));
            accepted=true;
            State(j,JobState.Sent,"전송 완료 · 메일 서버 접수");Progress?.Invoke(new(TransferPhase.Complete,"전송 완료 · 메일 서버가 파일을 받았어요"));
            store.Cleanup(j);
            try{await client.DisconnectAsync(true,CancellationToken.None);}catch{ /* QUIT failure cannot undo SMTP 250. */ }
        }
        catch(Exception ex)
        {
            bool rejected=ex is SmtpCommandException c && (int)c.StatusCode>=400 && (int)c.StatusCode<600;
            var state=accepted||sendStarted&&!rejected?JobState.Unknown:JobState.Failed;
            var detail=state==JobState.Unknown?"전송 여부 확인 필요 · 중복 방지를 위해 재발송하지 않습니다. 받는 메일함을 확인해 주세요.":Explain(ex);
            Progress?.Invoke(new(TransferPhase.Failed,detail));
            // Failure to persist cannot be converted into a safe retry. Preserve Sending on disk.
            try{State(j,state,detail);}catch{j.State=JobState.Unknown;j.Detail="전송 기록 저장 실패 · 중복 방지를 위해 재발송을 중단했습니다.";Changed?.Invoke(j);}
        }
    }
    static async Task<MimeMessage> CreateMessage(MailJob j,CancellationToken ct)
    {
        var message=new MimeMessage();
        try
        {
            message.From.Add(MailboxAddress.Parse(j.Account.Sender));message.To.Add(MailboxAddress.Parse(j.Account.Recipient));
            message.Subject="[0km MATE] "+(j.Files.Count==1?j.Files[0].Name:$"고양이가 가져온 파일 {j.Files.Count}개");
            message.MessageId=j.MessageId;message.Date=j.Created;
            string body="고양이가 파일을 가져왔어요.\r\n원본 파일은 컴퓨터에 그대로 보관되어 있습니다.\r\n";
            if(j.CloudLink is {} link)
            {
                ValidateLink(link);
                body+=$"\r\n파일: {link.Name}\r\n크기: {Sizes.Format(link.SizeBytes)}\r\n다운로드: {link.Url}\r\n\r\n파일 접근용 Google 계정: {link.AccessEmail??j.Account.Recipient}. 이 계정으로 로그인해 주세요. 링크를 받은 메일 주소와 파일을 여는 계정은 다를 수 있습니다. 접근이 안 되면 보낸 사람에게 문의해 주세요.\r\n";
            }
            var builder=new BodyBuilder{TextBody=body+"\r\n0km MATE • "+j.Id};
            if(j.CloudLink==null)foreach(var f in j.Files)
            {
                var bytes=await File.ReadAllBytesAsync(f.StagedPath,ct).ConfigureAwait(false);
                if(Convert.ToHexString(SHA256.HashData(bytes))!=f.Sha256)throw new UserError("준비된 첨부파일이 변경되었습니다. 전송을 중단했습니다.");
                builder.Attachments.Add(f.Name,bytes,ContentType.Parse(MimeTypes.GetMimeType(f.Name)));
            }
            message.Body=builder.ToMessageBody();return message;
        }
        catch{message.Dispose();throw;}
    }
    sealed class CountingStream:Stream
    {
        long count;
        public override bool CanRead=>false;public override bool CanSeek=>false;public override bool CanWrite=>true;
        public override long Length=>count;public override long Position{get=>count;set=>throw new NotSupportedException();}
        public override void Write(byte[] buffer,int offset,int length)=>count+=length;
        public override void Write(ReadOnlySpan<byte> buffer)=>count+=buffer.Length;
        public override Task WriteAsync(byte[] buffer,int offset,int length,CancellationToken ct){ct.ThrowIfCancellationRequested();count+=length;return Task.CompletedTask;}
        public override ValueTask WriteAsync(ReadOnlyMemory<byte> buffer,CancellationToken ct=default){ct.ThrowIfCancellationRequested();count+=buffer.Length;return ValueTask.CompletedTask;}
        public override void Flush(){}public override int Read(byte[] b,int o,int c)=>throw new NotSupportedException();public override long Seek(long o,SeekOrigin s)=>throw new NotSupportedException();public override void SetLength(long v)=>throw new NotSupportedException();
    }
    public static string Explain(Exception ex)=>ex switch
    {
        UserError=>ex.Message,
        MailKit.Security.AuthenticationException=>"로그인 실패 · 이메일과 앱 비밀번호를 확인해 주세요.",
        SslHandshakeException=>"보안 연결 실패 · 서버 주소, 포트와 PC 시간을 확인해 주세요.",
        SmtpCommandException c when (int)c.StatusCode==552=>"첨부 용량 초과 · 더 작은 파일로 보내 주세요.",
        SmtpCommandException c=>$"메일 서버가 전송을 거절했습니다 (SMTP {(int)c.StatusCode}). 주소와 서버 설정을 확인해 주세요.",
        OperationCanceledException=>"연결 시간이 초과되었거나 작업이 중단되었습니다.",
        SocketException=>"연결 실패 · 인터넷과 메일 서버 설정을 확인해 주세요.",
        FileNotFoundException=>"준비된 첨부파일을 찾을 수 없습니다.",
        UnauthorizedAccessException=>"파일이나 저장 폴더에 접근할 수 없습니다.",
        IOException=>"파일을 읽거나 연결을 유지하지 못했습니다. 잠시 후 다시 시도해 주세요.",
        _=>"작업에 실패했습니다. 설정과 연결 상태를 확인해 주세요. ("+ex.GetType().Name+")"
    };
}
