using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;

namespace PawPost.Core;
public enum TransferPhase {Scanning,Compressing,Preparing,Connecting,Uploading,AwaitingAcceptance,Complete,Failed,CloudUploading,Sharing}
public record TransferProgress(TransferPhase Phase,string Text,long Done=0,long? Total=null);
public record SourceItem(string Name,long Size,string Sha256);
// Optional policy keeps the existing Windows single-file behavior unchanged.
public sealed record PackagingOptions(bool ForceZip=false,long? ZipSingleFileAtBytes=null,bool SkipCompressedSingle=true);
public static class CompressionPolicy
{
    // Keep known archives, disk images and compressed media intact unless ZIP is explicitly
    // requested. Extensions are a CPU/packaging hint only, never a security or size guarantee.
    static readonly HashSet<string> Compressed=new(StringComparer.OrdinalIgnoreCase)
    {".zip",".7z",".rar",".gz",".bz2",".xz",".zst",".dmg",".iso",".mp4",".m4v",".mov",".mkv",".webm",".mp3",".aac",".m4a",".ogg",".jpg",".jpeg",".png",".webp",".heic",".avif"};
    public static bool AlreadyCompressed(string path)=>Compressed.Contains(Path.GetExtension(path));
}
public sealed class PackageDraft : IDisposable
{
    internal PackageDraft(string directory){DirectoryPath=directory;}
    public string DirectoryPath {get;}
    public string PayloadPath=>Path.Combine(DirectoryPath,"payload.bin");
    public string[] SourcePaths {get;internal set;}=[];
    public List<SourceItem> Contents {get;}=[];
    public string AttachmentName {get;set;}="";
    public string PayloadSha256 {get;internal set;}="";
    public bool IsZip {get;internal set;}
    public bool Consumed {get;internal set;}
    public long OriginalBytes {get;internal set;}
    public long PackedBytes {get;internal set;}
    public string ContentDigest=>string.Join("|",Contents.Select(f=>f.Name+":"+f.Sha256).Order(StringComparer.Ordinal));
    public void Dispose(){if(Directory.Exists(DirectoryPath))Directory.Delete(DirectoryPath,true);}
    public static string ZipName(string value)
    {
        string name=value.Trim();if(!name.EndsWith(".zip",StringComparison.OrdinalIgnoreCase))name+=".zip";
        if(name.Length is <5 or >120||name.IndexOfAny(Path.GetInvalidFileNameChars())>=0||Path.GetFileName(name)!=name||name.Contains('\r')||name.Contains('\n'))throw new UserError("ZIP 이름은 경로 기호 없이 120자 이내로 입력해 주세요.");
        return name;
    }
}

public enum DeliveryRoute {EmailAttachment,ExternalLinkRequired}
public record DeliveryAssessment(DeliveryRoute Route,string Explanation){public bool CanSend=>Route==DeliveryRoute.EmailAttachment;}
public interface IAttachmentPolicy {DeliveryAssessment Assess(PackageDraft draft,AccountSettings account);}
public sealed class EmailAttachmentPolicy : IAttachmentPolicy
{
    public DeliveryAssessment Assess(PackageDraft draft,AccountSettings account)=>draft.PackedBytes>AttachmentLimits.For(account).RawBytes
        ?new(DeliveryRoute.ExternalLinkRequired,$"{(draft.IsZip?"압축 후에도 ":"")}메일 첨부 용량 한도를 넘습니다. {Sizes.Format(draft.PackedBytes)} / {AttachmentLimits.For(account).Name} 한도 {Sizes.Format(AttachmentLimits.For(account).RawBytes)}. Google Drive에 올린 뒤 받는 사람에게만 공유하고 링크를 메일로 보낼 수 있어요.")
        :new(DeliveryRoute.EmailAttachment,"메일 첨부로 보낼 수 있어요.");
}
public static class Sizes
{
    public static string Format(long value)=>value>=1024L*1024*1024?$"{value/(1024d*1024*1024):0.##} GB":value>=1024*1024?$"{value/(1024d*1024):0.##} MB":value>=1024?$"{value/1024d:0.#} KB":$"{value} B";
}

public sealed class PackagingService(string dataRoot)
{
    const int MaxEntries=10000;
    const long MaxOriginal=2L*1024*1024*1024;
    readonly string drafts=Path.Combine(dataRoot,"drafts");
    record Entry(string Path,string Name,bool Directory);
    public Task<PackageDraft> PrepareAsync(string[] paths,IProgress<TransferProgress>? progress=null,CancellationToken ct=default,PackagingOptions? options=null)=>Task.Run(()=>Prepare(paths,progress,ct,options),ct);
    PackageDraft Prepare(string[] selected,IProgress<TransferProgress>? progress,CancellationToken ct,PackagingOptions? options)
    {
        if(options?.ZipSingleFileAtBytes is <0)throw new ArgumentOutOfRangeException(nameof(options));
        // Case-sensitive APFS volumes can contain two distinct paths differing only by case.
        var pathComparer=OperatingSystem.IsWindows()?StringComparer.OrdinalIgnoreCase:StringComparer.Ordinal;
        var roots=selected.Select(Path.GetFullPath).Distinct(pathComparer).Order(pathComparer).ToArray();
        if(roots.Length is <1 or >100)throw new UserError("한 번에 파일이나 폴더 1~100개를 놓아 주세요.");
        progress?.Report(new(TransferPhase.Scanning,"파일과 폴더를 확인하고 있어요"));
        var entries=new List<Entry>();var occupied=new HashSet<string>(StringComparer.OrdinalIgnoreCase);long expected=0;
        string Unique(string name)
        {
            string result=name;int n=2;while(!occupied.Add(result))result=Path.GetFileNameWithoutExtension(name)+$" ({n++})"+Path.GetExtension(name);return result;
        }
        void Walk(string path,string relative)
        {
            ct.ThrowIfCancellationRequested();if(entries.Count>=MaxEntries)throw new UserError("한 꾸러미는 최대 10,000개 항목까지 담을 수 있어요. 폴더를 나눠 주세요.");
            var attr=File.GetAttributes(path);
            if((attr&FileAttributes.ReparsePoint)!=0)throw new UserError("바로가기·연결된 폴더나 온라인 전용 파일은 압축할 수 없어요. 실제 파일을 내려받아 다시 놓아 주세요.");
            bool dir=(attr&FileAttributes.Directory)!=0;entries.Add(new(path,(OperatingSystem.IsWindows()?relative.Replace('\\','/'):relative)+(dir?"/":""),dir));
            if(dir){foreach(var child in Directory.EnumerateFileSystemEntries(path).Order(pathComparer))Walk(child,relative+"/"+Path.GetFileName(child));}
            else{expected=checked(expected+new FileInfo(path).Length);if(expected>MaxOriginal)throw new UserError("원본 합계가 2 GB를 넘습니다. 파일을 나눠 준비해 주세요.");}
        }
        foreach(var path in roots)
        {
            if(!File.Exists(path)&&!Directory.Exists(path))throw new UserError("파일이나 폴더를 찾을 수 없습니다. 이동하거나 삭제되었는지 확인해 주세요.");
            string name=Path.GetFileName(Path.TrimEndingDirectorySeparator(path));if(string.IsNullOrWhiteSpace(name)||(OperatingSystem.IsWindows()&&name.Contains(':')))throw new UserError("드라이브 전체 대신 안쪽 파일이나 폴더를 선택해 주세요.");
            Walk(path,Unique(name));
        }
        string directory=Path.Combine(drafts,Guid.NewGuid().ToString("N"));Directory.CreateDirectory(directory);
        bool autoZip=options?.ZipSingleFileAtBytes is long threshold&&expected>=threshold&&
            (options.SkipCompressedSingle==false||!CompressionPolicy.AlreadyCompressed(roots[0]));
        var draft=new PackageDraft(directory){SourcePaths=roots,IsZip=roots.Length>1||entries.Any(x=>x.Directory)||options?.ForceZip==true||autoZip};
        draft.AttachmentName=draft.IsZip?$"PawPost_{DateTime.Now:yyyyMMdd_HHmmss}.zip":Path.GetFileName(roots[0]);
        var phase=draft.IsZip?TransferPhase.Compressing:TransferPhase.Preparing;long total=0;var tick=System.Diagnostics.Stopwatch.StartNew();
        void Copy(Entry entry,Stream target)
        {
            using var input=new FileStream(entry.Path,FileMode.Open,FileAccess.Read,FileShare.Read);using var hash=IncrementalHash.CreateHash(HashAlgorithmName.SHA256);byte[] buffer=new byte[65536];int n;long size=0;
            while((n=input.Read(buffer))>0){ct.ThrowIfCancellationRequested();size+=n;total+=n;if(total>MaxOriginal)throw new UserError("준비 중 원본 합계가 2 GB를 넘었습니다.");target.Write(buffer,0,n);hash.AppendData(buffer,0,n);if(tick.ElapsedMilliseconds>80){progress?.Report(new(phase,draft.IsZip?"파일을 한 꾸러미로 압축 중":"첨부파일 준비 중",total,expected));tick.Restart();}}
            draft.Contents.Add(new(entry.Name,size,Convert.ToHexString(hash.GetHashAndReset())));
        }
        try
        {
            // macOS permits backslashes/colons in file names. A Windows extractor may
            // interpret these as traversal or drive prefixes; never create such a ZIP.
            if(draft.IsZip && entries.Any(e=>e.Name.Replace('\\','/').StartsWith('/')||e.Name.Replace('\\','/').Split('/').Any(part=>part is "." or ".."||part.Contains(':'))))
                throw new UserError("ZIP을 풀 때 안전한 경로로 표현할 수 없는 파일 이름이 있습니다. 상위 폴더(..) 경로나 콜론(:)이 포함된 이름을 확인해 주세요. 원본은 변경하지 않았습니다.");
            progress?.Report(new(phase,draft.IsZip?"파일을 한 꾸러미로 압축 중":"첨부파일 준비 중",0,expected));
            using(var output=new FileStream(draft.PayloadPath,FileMode.CreateNew,FileAccess.Write,FileShare.None))
            {
                if(draft.IsZip)
                {
                    using(var zip=new ZipArchive(output,ZipArchiveMode.Create,true,Encoding.UTF8))
                    foreach(var entry in entries){ct.ThrowIfCancellationRequested();var z=zip.CreateEntry(entry.Name,CompressionPolicy.AlreadyCompressed(entry.Name)?CompressionLevel.NoCompression:CompressionLevel.Optimal);z.LastWriteTime=new DateTimeOffset(2000,1,1,0,0,0,TimeSpan.Zero);if(entry.Directory){draft.Contents.Add(new(entry.Name,0,"DIRECTORY"));continue;}using var stream=z.Open();Copy(entry,stream);}
                }
                else Copy(entries.Single(),output);
                output.Flush(true);
            }
            ct.ThrowIfCancellationRequested();draft.OriginalBytes=total;draft.PackedBytes=new FileInfo(draft.PayloadPath).Length;
            using(var stream=File.OpenRead(draft.PayloadPath))draft.PayloadSha256=Convert.ToHexString(SHA256.HashData(stream));
            progress?.Report(new(TransferPhase.Preparing,"꾸러미 준비 완료",total,total));return draft;
        }
        catch{draft.Dispose();throw;}
    }
    public void CleanupAbandoned()
    {
        if(!Directory.Exists(drafts))return;
        foreach(var path in Directory.GetDirectories(drafts))if(Guid.TryParseExact(Path.GetFileName(path),"N",out _)&&(File.GetAttributes(path)&FileAttributes.ReparsePoint)==0)Directory.Delete(path,true);
    }
}
