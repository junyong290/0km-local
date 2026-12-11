using System.Security.Cryptography;
using PawPost.Core;
using PawPost.Cloud;

namespace PawPost.Delivery;

// Created by the UI only when the user checks the recipient-specific sharing box and presses Send.
public sealed record CloudShareConsent(string RecipientEmail,string PayloadSha256,string? AccessEmail=null);
public enum CloudDeliveryState {Prepared,Uploading,Sharing,Mailing,Failed,Sent,Unknown}
public sealed class CloudDeliveryJob
{
    public string Id {get;set;}=Guid.NewGuid().ToString("N");
    public DateTimeOffset Created {get;set;}=DateTimeOffset.UtcNow;
    public string Name {get;set;}="";
    public string Recipient=>Account.Recipient;
    public AccountSettings Account {get;set;}=new();
    public CloudDeliveryState State {get;set;}=CloudDeliveryState.Prepared;
    public string Detail {get;set;}="업로드 준비";
    public string? MailJobId {get;set;}
    public long SizeBytes {get;set;}
    public long OriginalBytes {get;set;}
    public bool IsZip {get;set;}
    public string PayloadSha256 {get;set;}="";
    public string Fingerprint {get;set;}="";
    public string? RepeatOfId {get;set;}
    public string DraftId {get;set;}="";
    public string[] SourcePaths {get;set;}=[];
    public List<SourceItem> Contents {get;set;}=[];
    public CloudShareConsent? Consent {get;set;}
    public DriveUploadedFile? RemoteFile {get;set;}
}

// The two UIs use this same coordinator. A new transport can be added behind this boundary.
// The SMTP journal is authoritative after DATA: a missing cloud-journal update never resends mail.
public sealed class DeliveryCoordinator:IDisposable
{
    readonly string journal,staging;
    readonly MailService mail;
    readonly JobStore jobs;
    readonly SemaphoreSlim gate=new(1,1);
    readonly List<CloudDeliveryJob> cloudJobs;
    volatile CloudDeliveryJob[] published=[];
    public GoogleDriveService Drive {get;}
    public bool IsBusy=>gate.CurrentCount==0||mail.Busy;
    public IReadOnlyList<CloudDeliveryJob> CloudJobs=>published;
    public event Action<TransferProgress>? Progress;
    public void ClearCompletedHistory()
    {
        if(IsBusy)throw new UserError("전송이 끝난 뒤 기록을 정리해 주세요.");
        var removed=cloudJobs.Where(x=>x.State==CloudDeliveryState.Sent).ToArray();cloudJobs.RemoveAll(x=>x.State==CloudDeliveryState.Sent);
        try{Save();}catch{cloudJobs.AddRange(removed);throw;}
    }
    public DeliveryCoordinator(string root,MailService mail,JobStore jobs,ISecretStore secrets,GoogleDriveService? drive=null)
    {
        this.mail=mail;this.jobs=jobs;Drive=drive??new GoogleDriveService(root,secrets);
        journal=Path.Combine(root,"cloud-deliveries.json");staging=Path.Combine(root,"cloud-spool");
        cloudJobs=Disk.Read<List<CloudDeliveryJob>>(journal)??[];
        foreach(var row in cloudJobs)
        {
            var saved=FindMail(row);
            if(saved!=null)ReflectMail(row,saved);
            else if(row.MailJobId!=null||row.State==CloudDeliveryState.Sent)
            {row.State=CloudDeliveryState.Unknown;row.Detail="메일 전송 기록이 일부 없습니다. 중복 방지를 위해 재발송하지 않습니다. 받는 메일함을 확인해 주세요.";}
            else if(row.State is CloudDeliveryState.Prepared or CloudDeliveryState.Uploading or CloudDeliveryState.Sharing or CloudDeliveryState.Mailing)
            {row.State=CloudDeliveryState.Failed;row.Detail="중단된 전송입니다. 재시도하면 저장한 업로드를 확인하고 이어갑니다.";}
        }
        // SMTP is authoritative even if the process stopped before cloud snapshot cleanup.
        // Keep failed/unknown snapshots for explicit recovery; only our GUID-owned folders qualify.
        try
        {
        if(Directory.Exists(staging) && (File.GetAttributes(staging)&FileAttributes.ReparsePoint)==0)
            foreach(string dir in Directory.GetDirectories(staging))
            {
                string id=Path.GetFileName(dir);
                if(!Guid.TryParseExact(id,"N",out _))continue;
                var row=cloudJobs.Find(x=>x.Id==id);
                if(row==null||row.State==CloudDeliveryState.Sent)Cleanup(row??new CloudDeliveryJob{Id=id});
            }
        }
        catch(IOException){}catch(UnauthorizedAccessException){}
        published=cloudJobs.ToArray();
        mail.Progress+=Forward;
    }
    void Forward(TransferProgress p)=>Progress?.Invoke(p);
    void Save(){Disk.Write(journal,cloudJobs);published=cloudJobs.ToArray();}
    void State(CloudDeliveryJob row,CloudDeliveryState state,string detail){row.State=state;row.Detail=detail;Save();}
    public Task<DeliveryAssessment> AssessAsync(PackageDraft draft,AccountSettings account,CancellationToken ct=default)=>mail.AssessAsync(draft,account,ct);
    public async Task<MailJob> SendAsync(PackageDraft draft,AccountSettings account,CloudShareConsent? consent=null,string? repeatOfId=null,CancellationToken ct=default)
    {
        if(!await gate.WaitAsync(0,ct).ConfigureAwait(false))throw new UserError("다른 파일을 보내고 있습니다.");
        try
        {
            account.Validate();
            string fingerprint=MailService.Fingerprint(draft,account);
            string draftId=Path.GetFileName(draft.DirectoryPath);
            var existing=cloudJobs.LastOrDefault(x=>x.Fingerprint==fingerprint&&x.RepeatOfId==repeatOfId&&(repeatOfId==null||x.DraftId==draftId));
            if(existing!=null)
            {
                var saved=FindMail(existing);
                if(saved?.State==JobState.Sent||existing.State==CloudDeliveryState.Sent)throw new UserError("이미 보낸 파일입니다. 다시 보내려면 완료된 전송 기록에서 선택해 주세요.");
                if(consent==null||!ConsentMatches(consent,account.Recipient,draft.PayloadSha256))throw new UserError("받는 사람에게 이 파일을 공유하는 데 동의해 주세요.");
                if(!StringComparer.OrdinalIgnoreCase.Equals(existing.Consent?.AccessEmail??existing.Recipient,consent.AccessEmail??account.Recipient))throw new UserError("이전 전송과 파일 접근 계정이 다릅니다. 기록에서 기존 동의 대상을 확인해 주세요. 공유 범위를 자동으로 늘리지 않습니다.");
                return await Continue(existing,ct).ConfigureAwait(false);
            }
            mail.EnsureCanStart(fingerprint,repeatOfId);
            var assessment=await AssessAsync(draft,account,ct).ConfigureAwait(false);
            if(assessment.CanSend && consent!=null)throw new UserError("첨부로 보낼 수 있게 되었어요. 링크 선택을 해제하고 전송 계획을 다시 확인해 주세요.");
            if(assessment.CanSend)return await mail.SendDraftAsync(draft,account,repeatOfId,ct).ConfigureAwait(false);
            if(consent==null||!ConsentMatches(consent,account.Recipient,draft.PayloadSha256))throw new UserError("첨부 한도를 초과했습니다. Google Drive 연결 후 받는 사람에게 파일을 공유하는 데 동의해 주세요.");
            if(!Drive.GetConnection().Connected)throw new UserError("Google Drive가 연결되어 있지 않아요. 트레이 메뉴의 ‘Google Drive 연결’에서 먼저 연결해 주세요.");
            var row=new CloudDeliveryJob {Name=draft.IsZip?PackageDraft.ZipName(draft.AttachmentName):Path.GetFileName(draft.AttachmentName),Account=account,SizeBytes=draft.PackedBytes,OriginalBytes=draft.OriginalBytes,IsZip=draft.IsZip,PayloadSha256=draft.PayloadSha256,Fingerprint=fingerprint,RepeatOfId=repeatOfId,DraftId=draftId,SourcePaths=draft.SourcePaths,Contents=draft.Contents.ToList(),Consent=consent};
            string payload=Payload(row);Directory.CreateDirectory(Path.GetDirectoryName(payload)!);
            try
            {
                // Keep a private immutable snapshot so manual retries survive closing the review window.
                await using(var source=new FileStream(draft.PayloadPath,FileMode.Open,FileAccess.Read,FileShare.Read))
                await using(var destination=new FileStream(payload,FileMode.CreateNew,FileAccess.Write,FileShare.None,65536,true))
                {await source.CopyToAsync(destination,ct).ConfigureAwait(false);await destination.FlushAsync(ct).ConfigureAwait(false);destination.Flush(true);}
                using(var stream=File.OpenRead(payload))if(stream.Length!=row.SizeBytes||Convert.ToHexString(SHA256.HashData(stream))!=row.PayloadSha256)throw new UserError("꾸러미가 변경되어 전송을 중단했습니다. 파일을 다시 놓아 주세요.");
                cloudJobs.Add(row);try{Save();}catch{cloudJobs.Remove(row);throw;}
            }
            catch{Cleanup(row);throw;}
            return await Continue(row,ct).ConfigureAwait(false);
        }
        finally{gate.Release();}
    }
    public async Task<MailJob> RetryAsync(string id,CancellationToken ct=default)
    {
        if(!await gate.WaitAsync(0,ct).ConfigureAwait(false))throw new UserError("다른 파일을 보내고 있습니다.");
        try
        {
            var row=cloudJobs.SingleOrDefault(x=>x.Id==id)??throw new UserError("전송 기록을 찾을 수 없습니다.");
            return await Continue(row,ct).ConfigureAwait(false);
        }
        finally{gate.Release();}
    }
    async Task<MailJob> Continue(CloudDeliveryJob row,CancellationToken ct)
    {
        try
        {
            if(row.Consent==null||!ConsentMatches(row.Consent,row.Recipient,row.PayloadSha256))throw new UserError("저장된 공유 동의가 이 수신자·파일과 일치하지 않습니다. 파일을 다시 놓아 주세요.");
            RecipientStore.Validate(row.Consent.AccessEmail??row.Recipient);
            var saved=FindMail(row);
            if(saved==null&&(row.MailJobId!=null||row.State==CloudDeliveryState.Sent))
            {row.State=CloudDeliveryState.Unknown;throw new UserError("메일 전송 기록이 일부 없습니다. 중복 방지를 위해 다시 보내지 않습니다. 받는 메일함을 확인해 주세요.");}
            if(saved!=null)
            {
                if(saved.State==JobState.Unknown)throw new UserError("메일 접수 여부가 불확실합니다. 중복 발송 방지를 위해 재시도하지 않습니다. 받는 메일함을 확인해 주세요.");
                if(saved.State==JobState.Failed)
                {
                    if(row.RemoteFile==null)throw new UserError("업로드한 파일을 확인할 수 없어 메일을 재시도하지 않습니다.");
                    await Drive.ShareReaderAsync(row.RemoteFile,row.Consent.AccessEmail??row.Recipient,true,ct).ConfigureAwait(false);
                    await mail.RetryAsync(saved,ct).ConfigureAwait(false);
                }
                else if(saved.State!=JobState.Sent)throw new UserError("메일 전송이 진행 중이거나 상태 확인이 필요합니다.");
                Finish(row,saved);return saved;
            }
            if(row.State==CloudDeliveryState.Unknown)throw new UserError("이 전송의 상태 확인이 필요합니다. 자동으로 다시 보내지 않습니다.");
            mail.EnsureCanStart(row.Fingerprint,row.RepeatOfId);
            if(!Drive.GetConnection().Connected)throw new UserError("Google Drive 연결이 필요합니다. 연결 후 이 기록에서 재시도해 주세요.");
            State(row,CloudDeliveryState.Uploading,"Google Drive에 비공개 업로드 중");
            var progress=new InlineProgress<CloudProgress>(p=>Forward(new(TransferPhase.CloudUploading,p.Text,p.Done,p.Total)));
            // Cloud service checks live quota, ownership, byte count and hashes; it reuses the generated ID.
            row.RemoteFile=await Drive.UploadPrivateAsync(new(row.Id,Payload(row),row.Name,row.PayloadSha256),progress,ct).ConfigureAwait(false);Save();
            State(row,CloudDeliveryState.Sharing,"동의한 받는 사람의 접근 권한을 확인 중");Forward(new(TransferPhase.Sharing,"받는 사람에게만 파일 읽기 권한 설정 중"));
            string access=RecipientStore.Validate(row.Consent.AccessEmail??row.Recipient);
            row.RemoteFile=await Drive.ShareReaderAsync(row.RemoteFile,access,true,ct).ConfigureAwait(false);Save();
            State(row,CloudDeliveryState.Mailing,"다운로드 링크 메일 전송 중");
            var remote=row.RemoteFile;
            var link=new CloudLinkInfo(row.Id,remote.FileId,"https://drive.google.com/file/d/"+remote.FileId+"/view",row.Name,row.SizeBytes,row.PayloadSha256){AccessEmail=access};
            var result=await mail.SendLinkAsync(link,row.Account,row.Fingerprint,row.SourcePaths,row.Contents,row.OriginalBytes,row.IsZip,row.RepeatOfId,ct).ConfigureAwait(false);
            Finish(row,result);return result;
        }
        catch(Exception ex)
        {
            // A cloud metadata write error after SMTP acceptance is never a new send opportunity.
            var saved=FindMail(row);
            if(saved?.State==JobState.Sent){ReflectMail(row,saved);try{Save();}catch{}Cleanup(row);return saved;}
            bool uncertain=saved?.State==JobState.Unknown||row.State==CloudDeliveryState.Unknown;
            string detail=uncertain?"메일함 확인 필요 · 중복 방지를 위해 재발송하지 않습니다.":MailService.Explain(ex);
            if(row.RemoteFile!=null&&!uncertain)detail+=" 업로드한 파일은 Drive에 보관됩니다. 이 기록에서 재시도할 수 있어요.";
            try{State(row,uncertain?CloudDeliveryState.Unknown:CloudDeliveryState.Failed,detail);}catch{row.State=CloudDeliveryState.Unknown;row.Detail="기록 저장 실패 · 재시도 전에 상태 확인이 필요합니다.";}
            Forward(new(TransferPhase.Failed,row.Detail));throw new UserError(row.Detail);
        }
    }
    static bool ConsentMatches(CloudShareConsent consent,string recipient,string hash)=>StringComparer.OrdinalIgnoreCase.Equals(consent.RecipientEmail.Trim(),recipient.Trim())&&StringComparer.Ordinal.Equals(consent.PayloadSha256,hash);
    MailJob? FindMail(CloudDeliveryJob row)=>jobs.Jobs.SingleOrDefault(j=>j.CloudLink?.TransferId==row.Id);
    static void ReflectMail(CloudDeliveryJob row,MailJob result)
    {
        row.MailJobId=result.Id;row.Detail=result.Detail;
        row.State=result.State switch {JobState.Sent=>CloudDeliveryState.Sent,JobState.Unknown=>CloudDeliveryState.Unknown,JobState.Failed=>CloudDeliveryState.Failed,_=>CloudDeliveryState.Mailing};
    }
    void Finish(CloudDeliveryJob row,MailJob result)
    {
        ReflectMail(row,result);Save();
        if(result.State==JobState.Sent)Cleanup(row);
    }
    string Payload(CloudDeliveryJob row)
    {
        if(!Guid.TryParseExact(row.Id,"N",out _))throw new UserError("전송 기록의 파일 경로가 올바르지 않습니다.");
        return Path.Combine(staging,row.Id,"payload.bin");
    }
    void Cleanup(CloudDeliveryJob row)
    {
        try
        {
            string dir=Path.GetDirectoryName(Payload(row))!;
            if(!Directory.Exists(dir)||(File.GetAttributes(staging)&FileAttributes.ReparsePoint)!=0||(File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0)return;
            // A cloud snapshot contains exactly one owned file. Preserve anything unexpected.
            var entries=Directory.GetFileSystemEntries(dir);
            if(entries.Any(p=>Path.GetFileName(p)!="payload.bin"||(File.GetAttributes(p)&(FileAttributes.ReparsePoint|FileAttributes.Directory))!=0))return;
            foreach(string path in entries)File.Delete(path);
            Directory.Delete(dir);
        }
        catch(IOException){}catch(UnauthorizedAccessException){}
    }
    public void Dispose(){mail.Progress-=Forward;Drive.Dispose();}
    sealed class InlineProgress<T>(Action<T> action):IProgress<T>{public void Report(T value)=>action(value);}
}
