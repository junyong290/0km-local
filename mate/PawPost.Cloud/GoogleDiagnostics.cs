using System.ComponentModel;
using PawPost.Core;

namespace PawPost.Cloud;

public sealed record GoogleDiagnostic(DateTimeOffset AtUtc,string Stage,string Result,int? HttpStatus=null,string? Code=null,string? ErrorType=null,int? NativeError=null);

public sealed partial class GoogleDriveService
{
    public string DiagnosticPath => Path.Combine(root,"oauth-diagnostics.json");
    readonly object diagnosticLock=new();
    // Never accepts exception messages, URLs, bodies, account names, secrets or OAuth codes.
    void TraceGoogle(string stage,string result,int? httpStatus=null,string? code=null,Exception? exception=null)
    {
        string? safeCode=code is "invalid_request" or "invalid_grant" or "invalid_client" or "unauthorized_client" or "access_denied" or "client_secret_required" ? code : null;
        try
        {
            lock(diagnosticLock)
            {
                List<GoogleDiagnostic> rows;
                try{rows=Disk.Read<List<GoogleDiagnostic>>(DiagnosticPath)??[];}catch{rows=[];}
                rows.Add(new(DateTimeOffset.UtcNow,stage,result,httpStatus,safeCode,exception?.GetType().Name,exception is Win32Exception native?native.NativeErrorCode:null));
                Disk.Write(DiagnosticPath,rows.TakeLast(64).ToArray());
            }
        }
        catch{ /* Diagnostic I/O must never replace the real authentication outcome. */ }
    }
}
