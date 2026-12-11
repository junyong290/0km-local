namespace PawPost.Core;

/// Used only after an explicit in-app erase action. Uninstall never calls this.
public static class ProfileCleanup
{
    static readonly string[] Files=["desktop.json","sent-fingerprints.json","settings.json","settings.json.tmp","jobs.json","jobs.json.tmp","recipients.json","recipients.json.tmp","interaction.json","interaction.json.tmp","cloud-deliveries.json","cloud-deliveries.json.tmp"];
    public static void Erase(string root,WindowsCredentials credentials,string credentialPrefix="0kmMate/SMTP/")
    {
        string full=Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar);
        if(full==Path.GetPathRoot(full)?.TrimEnd(Path.DirectorySeparatorChar))throw new ArgumentException("Profile cannot be a drive root");
        if(!Directory.Exists(full))return;
        var paths=Files.Select(x=>Path.Combine(full,x)).Concat(new[]{Path.Combine(full,"drafts"),Path.Combine(full,"spool"),Path.Combine(full,"cloud-spool"),Path.Combine(full,"cloud")}).ToArray();
        if((File.GetAttributes(full)&FileAttributes.ReparsePoint)!=0)throw new UserError("연결된 설정 폴더는 지울 수 없습니다.");
        void Validate(string path)
        {
            if(!Path.GetFullPath(path).StartsWith(full+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new InvalidOperationException("Profile path escaped");
            if(!File.Exists(path)&&!Directory.Exists(path))return;
            if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new UserError("연결된 항목이 있어 데이터 삭제를 중단했습니다.");
            if(Directory.Exists(path))foreach(var child in Directory.EnumerateFileSystemEntries(path))Validate(child);
        }
        foreach(var path in paths)Validate(path);
        foreach(var target in credentials.OwnedTargets(credentialPrefix))credentials.Delete(target);
        if(credentialPrefix=="0kmMate/SMTP/")foreach(var target in credentials.OwnedTargets("0kmMate/GoogleDrive/"))credentials.Delete(target);
        foreach(var path in paths){if(Directory.Exists(path))Directory.Delete(path,true);else if(File.Exists(path))File.Delete(path);}
    }
}
