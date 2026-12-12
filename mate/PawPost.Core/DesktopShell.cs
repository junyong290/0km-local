using System.IO.Pipes;
using System.Security.Cryptography;
using System.Text;

namespace PawPost.Core;

/// Local activation carries only a fixed verb, never files, passwords or a send command.
public sealed class InstanceActivation : IDisposable
{
    readonly CancellationTokenSource stop=new();
    readonly string name;
    public InstanceActivation(string profileRoot,Action opened)
    {
        name=Name(profileRoot); _=Task.Run(()=>Listen(opened));
    }
    static string Name(string root)=>"PawPost.Open."+Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Path.GetFullPath(root)+"|"+Environment.UserName)))[..24];
    public static bool Signal(string root)
    {
        try { using var pipe=new NamedPipeClientStream(".",Name(root),PipeDirection.Out,PipeOptions.Asynchronous);pipe.Connect(1800);pipe.WriteByte(1);pipe.Flush();return true; }
        catch(IOException){return false;}catch(TimeoutException){return false;}
    }
    async Task Listen(Action opened)
    {
        while(!stop.IsCancellationRequested)
        {
            try
            {
                using var pipe=new NamedPipeServerStream(name,PipeDirection.In,1,PipeTransmissionMode.Byte,PipeOptions.Asynchronous|PipeOptions.CurrentUserOnly);
                await pipe.WaitForConnectionAsync(stop.Token).ConfigureAwait(false);
                var value=new byte[1];using var timeout=CancellationTokenSource.CreateLinkedTokenSource(stop.Token);timeout.CancelAfter(2000);
                if(await pipe.ReadAsync(value,timeout.Token).ConfigureAwait(false)==1&&value[0]==1)opened();
            }
            catch(OperationCanceledException){}catch(IOException){await Task.Delay(100);}
        }
    }
    public void Dispose()=>stop.Cancel();
}

/// Only abandoned drafts are removed. Failed-send snapshots and journals remain retryable.
public static class LocalMaintenance
{
    public static int ClearAbandonedDrafts(string root)
    {
        string folder=Path.Combine(Path.GetFullPath(root),"drafts");if(!Directory.Exists(folder))return 0;
        Validate(folder);var paths=Directory.GetDirectories(folder);foreach(var p in paths)Validate(p);
        foreach(var p in paths)Directory.Delete(p,true);return paths.Length;
    }
    static void Validate(string path)
    {
        if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new UserError("연결된 폴더는 정리하지 않습니다.");
        if(Directory.Exists(path))foreach(var p in Directory.EnumerateFileSystemEntries(path))Validate(p);
    }
}
