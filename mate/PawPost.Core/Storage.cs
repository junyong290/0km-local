using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Security.Cryptography;
using System.ComponentModel;
using MimeKit;

namespace PawPost.Core;

public record AccountSettings
{
    public string Provider { get; init; } = "네이버";
    public string Host { get; init; } = "smtp.naver.com";
    public int Port { get; init; } = 587;
    public bool ImplicitTls { get; init; } = false;
    public string Sender { get; init; } = "";
    public string Recipient { get; init; } = "";
    public int LimitMiB { get; init; } = 10;
    public bool Connected { get; init; }
    public string CredentialKey => "0kmMate/SMTP/" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Host.ToLowerInvariant()+"|"+Sender.ToLowerInvariant())));
    public void Validate()
    {
        if (!MailboxAddress.TryParse(Sender, out var sender) || sender.Address != Sender.Trim() || Sender.Contains('\r') || Sender.Contains('\n'))
            throw new UserError("보내는 이메일 주소를 확인해 주세요.");
        if (!MailboxAddress.TryParse(Recipient, out var recipient) || recipient.Address != Recipient.Trim() || Recipient.Contains('\r') || Recipient.Contains('\n'))
            throw new UserError("받는 이메일 주소를 확인해 주세요.");
        if (Uri.CheckHostName(Host) == UriHostNameType.Unknown || Port is < 1 or > 65535)
            throw new UserError("SMTP 서버와 포트를 확인해 주세요.");
        if (LimitMiB is < 1 or > 100) throw new UserError("첨부 제한은 1~100 MB로 설정해 주세요.");
    }
}

public class UserError(string message) : Exception(message);
public static class Disk
{
    public static readonly JsonSerializerOptions Json = new() { WriteIndented=true, Converters={new System.Text.Json.Serialization.JsonStringEnumConverter()} };
    public static void Write<T>(string path,T value)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        string tmp=path+".tmp";
        using(var file=new FileStream(tmp,FileMode.Create,FileAccess.Write,FileShare.None,4096,FileOptions.WriteThrough))
        { JsonSerializer.Serialize(file,value,Json); file.Flush(true); }
        File.Move(tmp,path,true);
    }
    public static T? Read<T>(string path) => File.Exists(path)?JsonSerializer.Deserialize<T>(File.ReadAllText(path),Json):default;
}

public sealed class SettingsStore(string root)
{
    public string PathName => Path.Combine(root,"settings.json");
    public AccountSettings Load() => Disk.Read<AccountSettings>(PathName) ?? new();
    public void Save(AccountSettings settings) { settings.Validate();Disk.Write(PathName,settings); }
}

public interface ISecretStore
{
    void Write(string target,string username,string secret);
    string? Read(string target);
    void Delete(string target);
}

// Secrets never enter the settings file, job journal, diagnostic output, or command line.
#if WINDOWS
public sealed class WindowsCredentials : ISecretStore
{
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct Credential
    {
        public uint Flags,Type;
        public string TargetName;
        public string? Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public uint CredentialBlobSize;
        public IntPtr CredentialBlob;
        public uint Persist,AttributeCount;
        public IntPtr Attributes;
        public string? TargetAlias;
        public string UserName;
    }
    [DllImport("advapi32.dll",EntryPoint="CredWriteW",CharSet=CharSet.Unicode,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)] static extern bool CredWrite(ref Credential credential,uint flags);
    [DllImport("advapi32.dll",EntryPoint="CredReadW",CharSet=CharSet.Unicode,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)] static extern bool CredRead(string target,uint type,uint flags,out IntPtr p);
    [DllImport("advapi32.dll",EntryPoint="CredDeleteW",CharSet=CharSet.Unicode,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)] static extern bool CredDelete(string target,uint type,uint flags);
    [DllImport("advapi32.dll")] static extern void CredFree(IntPtr p);
    [DllImport("advapi32.dll",EntryPoint="CredEnumerateW",CharSet=CharSet.Unicode,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)] static extern bool CredEnumerate(string filter,uint flags,out uint count,out IntPtr credentials);
    // Enumerate only target identifiers. Never decode or return credential blobs here.
    public string[] OwnedTargets(string prefix="0kmMate/SMTP/")
    {
        if(!prefix.StartsWith("0kmMate/",StringComparison.Ordinal)||!prefix.EndsWith('/'))throw new ArgumentException("PawPost credential namespace required");
        if(!CredEnumerate(prefix+"*",0,out var count,out var items))
        {if(Marshal.GetLastWin32Error()==1168)return [];throw new Win32Exception(Marshal.GetLastWin32Error());}
        try
        {
            var names=new List<string>();
            for(int i=0;i<count;i++){var c=Marshal.PtrToStructure<Credential>(Marshal.ReadIntPtr(items,i*IntPtr.Size));if(c.Type==1&&c.TargetName.StartsWith(prefix,StringComparison.Ordinal))names.Add(c.TargetName);}
            return names.ToArray();
        }
        finally{CredFree(items);}
    }
    // Older installations can retain the SMTP credential after removing settings.json.
    // Only recover an unambiguous account whose vault target matches the known host + user.
    public AccountSettings? FindLegacySelfAccount()
    {
        if(!CredEnumerate("PawPost/SMTP/*",0,out var count,out var items))return null;
        try
        {
            if(count!=1)return null;
            var c=Marshal.PtrToStructure<Credential>(Marshal.ReadIntPtr(items));
            if(c.Type!=1||string.IsNullOrWhiteSpace(c.UserName))return null;
            foreach(string host in new[]{"smtp.naver.com","smtp.gmail.com"})
            {
                var candidate=new AccountSettings{Host=host,Provider=host=="smtp.gmail.com"?"Gmail":"네이버",
                    Sender=c.UserName,Recipient=c.UserName,Port=465,ImplicitTls=true,Connected=true};
                candidate.Validate();
                if(candidate.CredentialKey.Replace("0kmMate/","PawPost/")==c.TargetName)return candidate;
            }
            return null;
        }
        finally{CredFree(items);}
    }
    public void Write(string target,string username,string secret)
    {
        var bytes=Encoding.Unicode.GetBytes(secret);
        if(bytes.Length>2560) throw new UserError("앱 비밀번호가 너무 깁니다.");
        var p=Marshal.AllocHGlobal(bytes.Length);
        try
        {
            Marshal.Copy(bytes,0,p,bytes.Length);
            var c=new Credential { Type=1,TargetName=target,UserName=username,CredentialBlobSize=(uint)bytes.Length,CredentialBlob=p,Persist=2,Comment="PawPost mail account" };
            if(!CredWrite(ref c,0))throw new Win32Exception(Marshal.GetLastWin32Error());
        }
        finally { for(int i=0;i<bytes.Length;i++)Marshal.WriteByte(p,i,0);Marshal.FreeHGlobal(p);CryptographicOperations.ZeroMemory(bytes); }
    }
    public string? Read(string target)
    {
        if(!CredRead(target,1,0,out var p))
        { if(Marshal.GetLastWin32Error()==1168)return null;throw new Win32Exception(Marshal.GetLastWin32Error()); }
        try { var c=Marshal.PtrToStructure<Credential>(p);return Marshal.PtrToStringUni(c.CredentialBlob,(int)c.CredentialBlobSize/2); }
        finally { CredFree(p); }
    }
    public void Delete(string target) { if(!CredDelete(target,1,0)&&Marshal.GetLastWin32Error()!=1168)throw new Win32Exception(Marshal.GetLastWin32Error()); }
}
#endif

public enum JobState { Prepared, Connecting, Sending, Sent, Failed, Unknown }
public record AttachmentInfo(string Name,string StagedPath,long Size,string Sha256);
public record CloudLinkInfo(string TransferId,string FileId,string Url,string Name,long SizeBytes,string PayloadSha256)
{ public string? AccessEmail {get;init;} }
public sealed class MailJob
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public DateTimeOffset Created { get; set; } = DateTimeOffset.UtcNow;
    public AccountSettings Account { get; set; } = new();
    public List<AttachmentInfo> Files { get; set; } = [];
    public CloudLinkInfo? CloudLink {get;set;}
    public string[] SourcePaths {get;set;}=[];
    public List<SourceItem> Contents {get;set;}=[];
    public long OriginalBytes {get;set;}
    public long PackedBytes {get;set;}
    public bool IsZip {get;set;}
    public string? RepeatOfId {get;set;}
    public string Fingerprint { get; set; } = "";
    public string MessageId { get; set; } = MimeKit.Utils.MimeUtils.GenerateMessageId("pawpost.local");
    public JobState State { get; set; } = JobState.Prepared;
    public string Detail { get; set; } = "파일 준비 완료";
    public int Attempts { get; set; }
}

public sealed class JobStore
{
    readonly string journal;
    public string Spool { get; }
    public string Root=>Path.GetDirectoryName(Spool)!;
    readonly List<MailJob> jobs;
    readonly HashSet<string> completed;
    volatile MailJob[] published=[];
    // Structural snapshots let UI/history enumerate without blocking on durable disk writes.
    // MailService serializes all writers with its send semaphore.
    public IReadOnlyList<MailJob> Jobs=>published;
    public JobStore(string root)
    {
        Directory.CreateDirectory(root); Spool=Path.Combine(root,"spool");journal=Path.Combine(root,"jobs.json");
        // A malformed journal must fail closed; never silently discard duplicate protection.
        jobs=Disk.Read<List<MailJob>>(journal)??[];
        completed=Disk.Read<HashSet<string>>(Path.Combine(root,"sent-fingerprints.json"))??[];
        bool changed=false;
        foreach(var j in jobs)
        {
            if(j.State==JobState.Sending){j.State=JobState.Unknown;j.Detail="전송 중 앱이 종료되었습니다. 메일함 확인이 필요합니다.";changed=true;}
            else if(j.State is JobState.Prepared or JobState.Connecting){j.State=JobState.Failed;j.Detail="전송 전에 중단되었습니다. 재시도할 수 있습니다.";changed=true;}
        }
        if(changed)Save();
        // Remove only our orphan/sent snapshots. The original files are never stored as deletion targets.
        if(Directory.Exists(Spool))foreach(var d in Directory.GetDirectories(Spool))
        { var job=jobs.Find(j=>j.Id==Path.GetFileName(d)); if(job==null||job.State==JobState.Sent)TryDeleteStage(d); }
        published=jobs.ToArray();
    }
    public void Save()=>Disk.Write(journal,jobs);
    public void Change(MailJob job,JobState state,string detail) {job.State=state;job.Detail=detail;Save();}
    public MailJob? Duplicate(string fingerprint)=>jobs.LastOrDefault(j=>j.Fingerprint==fingerprint)??(completed.Contains(fingerprint)?new MailJob{Fingerprint=fingerprint,State=JobState.Sent}:null);
    public void ClearCompletedHistory()
    {
        foreach(var j in jobs.Where(j=>j.State==JobState.Sent))completed.Add(j.Fingerprint);
        Disk.Write(Path.Combine(Root,"sent-fingerprints.json"),completed);
        var removed=jobs.Where(j=>j.State==JobState.Sent).ToArray();jobs.RemoveAll(j=>j.State==JobState.Sent);
        try{Save();published=jobs.ToArray();}catch{jobs.AddRange(removed);throw;}
    }
    public void Add(MailJob job){jobs.Add(job);try{Save();published=jobs.ToArray();}catch{jobs.Remove(job);throw;}}
    public void Cleanup(MailJob job)=>TryDeleteStage(Path.Combine(Spool,job.Id));
    void TryDeleteStage(string path)
    {
        string full=Path.GetFullPath(path),parent=Path.GetFullPath(Spool)+Path.DirectorySeparatorChar;
        if(!full.StartsWith(parent,StringComparison.OrdinalIgnoreCase))throw new InvalidOperationException("Spool path escaped");
        try{if(Directory.Exists(full))Directory.Delete(full,true);}catch(IOException){}catch(UnauthorizedAccessException){}
    }
}
