using System.Security.Cryptography;
using PawPost.Core;

namespace PawPost.Cloud;
public sealed partial class GoogleDriveService
{
    /// Explicit diagnostic for an app-created upload; streams bytes without exposing tokens or saving a second user file.
    public async Task<(long Bytes,string Sha256)> VerifyDownloadAsync(DriveUploadedFile file,CancellationToken ct=default)
    {
        await gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var profile=Profile();var job=Disk.Read<UploadCheckpoint>(CheckpointPath(file.TransferId))??throw new UserError("업로드 기록이 없습니다.");
            if(!job.Complete||job.FileId!=file.FileId||job.AccountId!=profile.AccountId||job.ClientId!=profile.ClientId)throw new UserError("현재 계정으로 올린 파일만 확인할 수 있습니다.");
            await VerifyAllowedPermissionsAsync(job,ct).ConfigureAwait(false);
            using var response=await SendAuthorizedAsync(()=>new HttpRequestMessage(HttpMethod.Get,Api+"files/"+job.FileId+"?alt=media"),ct).ConfigureAwait(false);
            await EnsureSuccessAsync(response,ct).ConfigureAwait(false);
            await using var stream=await response.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);using var hash=IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            var buffer=new byte[65536];long bytes=0;int read;
            while((read=await stream.ReadAsync(buffer,ct).ConfigureAwait(false))>0){bytes+=read;if(bytes>job.Size)throw new UserError("다운로드 크기가 원본과 다릅니다.");hash.AppendData(buffer,0,read);}
            string digest=Convert.ToHexString(hash.GetHashAndReset());
            if(bytes!=job.Size||digest!=job.Sha256)throw new UserError("다운로드 파일의 SHA-256이 원본과 다릅니다.");return(bytes,digest);
        }
        finally{gate.Release();}
    }
}
