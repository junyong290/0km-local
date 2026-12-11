using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Net.Security;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using PawPost.Core;
using MimeKit;
using MailKit.Net.Smtp;

namespace PawPost.Tests;

// A real loopback TLS SMTP server. It never forwards or delivers mail outside this machine.
sealed class TestSmtp : IAsyncDisposable
{
    readonly TcpListener listener=new(IPAddress.Loopback,0);
    readonly CancellationTokenSource stop=new();
    readonly Task loop;
    readonly X509Certificate2 certificate;
    public string Mode {get;set;}="success";
    public long MaxSize {get;set;}=30000000;
    public int DataCount {get;private set;}
    public int ConnectionCount {get;private set;}
    public List<byte[]> Messages {get;}=[];
    public int Port=>((IPEndPoint)listener.LocalEndpoint).Port;
    public TestSmtp()
    {
        using var rsa=RSA.Create(2048);
        var request=new CertificateRequest("CN=localhost",rsa,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);
        using var generated=request.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-1),DateTimeOffset.UtcNow.AddDays(1));
        certificate=X509CertificateLoader.LoadPkcs12(generated.Export(X509ContentType.Pfx),null);
        listener.Start();loop=Task.Run(Accept);
    }
    async Task Accept()
    {
        while(!stop.IsCancellationRequested)
        {
            try{var c=await listener.AcceptTcpClientAsync(stop.Token);ConnectionCount++;await Session(c);}
            catch(OperationCanceledException){break;}catch(IOException ex){Console.WriteLine("TEST SERVER IO: "+ex.Message);}catch(System.Security.Authentication.AuthenticationException ex){Console.WriteLine("TEST SERVER TLS: "+ex.Message);}
        }
    }
    async Task Session(TcpClient tcp)
    {
        using(tcp)
        using(var ssl=new SslStream(tcp.GetStream()))
        {
            await ssl.AuthenticateAsServerAsync(certificate,false,System.Security.Authentication.SslProtocols.Tls12,false);
            using var r=new StreamReader(ssl,Encoding.ASCII,false,8192,true);
            using var w=new StreamWriter(ssl,Encoding.ASCII,8192,true){NewLine="\r\n",AutoFlush=true};
            await w.WriteLineAsync("220 localhost PawPost test SMTP");
            while(await r.ReadLineAsync() is string line)
            {
                string op=line.Split(' ')[0].ToUpperInvariant();
                if(op is "EHLO" or "HELO")await w.WriteLineAsync($"250-localhost\r\n250-SIZE {MaxSize}\r\n250 AUTH PLAIN LOGIN");
                else if(op=="AUTH")await w.WriteLineAsync(Mode=="auth"?"535 5.7.8 Authentication rejected":"235 2.7.0 Authenticated");
                else if(op is "MAIL" or "RCPT" or "RSET")await w.WriteLineAsync("250 2.1.0 OK");
                else if(op=="DATA")
                {
                    if(Mode=="reject"){await w.WriteLineAsync("552 5.3.4 Too large");continue;}
                    await w.WriteLineAsync("354 End data with dot");var content=new StringBuilder();
                    while(await r.ReadLineAsync() is string data&&data!=".")content.Append(data.StartsWith("..")?data[1..]:data).Append("\r\n");
                    DataCount++;Messages.Add(Encoding.ASCII.GetBytes(content.ToString()));
                    if(Mode=="disconnect")return;
                    if(Mode=="delay")await Task.Delay(1200);
                    await w.WriteLineAsync("250 2.0.0 Accepted");
                    if(Mode=="quitdisconnect")return;
                }
                else if(op=="QUIT"){await w.WriteLineAsync("221 Bye");return;}
                else await w.WriteLineAsync("500 Unknown");
            }
        }
    }
    public async ValueTask DisposeAsync(){stop.Cancel();listener.Stop();try{await loop;}catch{}certificate.Dispose();stop.Dispose();}
}
sealed class MemorySecrets : ISecretStore
{
    readonly Dictionary<string,string> values=[];
    public void Write(string key,string user,string secret)=>values[key]=secret;
    public string? Read(string key)=>values.GetValueOrDefault(key);
    public void Delete(string key)=>values.Remove(key);
}
static class Program
{
    static readonly List<object> results=[];
    static string root="";
    static void Assert(bool value,string message){if(!value)throw new Exception(message);}
    static async Task Check(string name,Func<Task> action)
    {try{await action();results.Add(new{name,passed=true});Console.WriteLine("PASS "+name);}catch(Exception ex){results.Add(new{name,passed=false,error=ex.ToString()});Console.WriteLine("FAIL "+name+" "+ex.Message);}}
    static async Task Throws(Func<Task> action,string contains)
    {try{await action();}catch(UserError ex){Assert(ex.Message.Contains(contains),ex.Message);return;}throw new Exception("Expected rejection");}
    static SmtpClient TestClient()=>new(){ServerCertificateValidationCallback=(s,c,h,e)=>true}; // Loopback only; production uses normal certificate validation.
    static AccountSettings Account(int port)=>new(){Host="127.0.0.1",Port=port,ImplicitTls=true,Sender="sender@example.test",Recipient="recipient@example.test",Connected=true,LimitMiB=1};
    static (JobStore,MailService) Service(string suffix,AccountSettings a)
    {var st=new JobStore(Path.Combine(root,suffix));var sec=new MemorySecrets();sec.Write(a.CredentialKey,a.Sender,"test-secret-not-real");return(st,new MailService(st,sec,TestClient));}
    static async Task Main(string[] args)
    {
        if(args.FirstOrDefault()=="--probe")
        {
            try
            {
                using var client=new SmtpClient{Timeout=15000};using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(20));
                await client.ConnectAsync("smtp.naver.com",587,MailKit.Security.SecureSocketOptions.StartTls,timeout.Token);
                var probe=new{host="smtp.naver.com",port=587,mandatoryStartTls=true,connected=client.IsConnected,encrypted=client.IsEncrypted,secure=client.IsSecure,maxSize=client.MaxSize,authenticated=false,emailsSent=0};
                await File.WriteAllTextAsync(args[1],JsonSerializer.Serialize(probe,Disk.Json));await client.DisconnectAsync(true,timeout.Token);Console.WriteLine("NAVER TLS OK");
            }
            catch(Exception ex){await File.WriteAllTextAsync(args[1],JsonSerializer.Serialize(new{connected=false,detail=MailService.Explain(ex)},Disk.Json));Console.WriteLine("NAVER TLS FAILED: "+MailService.Explain(ex));Environment.ExitCode=1;}
            return;
        }
        root=Path.Combine(Path.GetTempPath(),"PawPost-tests-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(root);
        await Check("Detection width remains bounded, preserves dwell and migrates old preferences",()=>
        {
            var old=JsonSerializer.Deserialize<DesktopPreferences>("{\"AutoSendOwnMail\":true}",Disk.Json)!;
            Assert(old.AutoSendOwnMail&&old.AnimationsEnabled&&old.EffectiveTriggerWidth==240,"legacy settings changed defaults");
            var session=new CatDragSession();session.SetTriggerWidth(160);session.Observe(true,100,40,0);session.Observe(true,100,40,2);Assert(!session.Activated,"narrow trigger too wide");
            session.SetTriggerWidth(320);session.Observe(true,150,40,3);Assert(!session.TryDrop(true,150,40,3.9),"width setting skipped dwell");session.Observe(true,150,40,4.1);Assert(session.Activated,"wide trigger missing");
            session.SetTriggerWidth(99999);Assert(!session.Activated,"changed preference retained ready state");session.Observe(true,170,40,5);session.Observe(true,170,40,7);Assert(!session.Activated,"invalid setting enlarged trigger");return Task.CompletedTask;
        });
        await Check("Dwell exact boundary, early release, leave/reenter, non-file cancellation and one accepted drop",()=>
        {
            var gate=new DwellGate();gate.Observe(true,true,10);
            Assert(!gate.Observe(true,true,10.999)&&!gate.Ready,"triggered before one second");
            Assert(!gate.TryDrop(true,true,10.999),"early release accepted");
            Assert(gate.Observe(true,true,11)&&gate.Ready,"one-second threshold missed");
            Assert(gate.TryDrop(true,true,11.01)&&!gate.TryDrop(true,true,11.02),"drop not single use");
            gate.Reset();gate.Observe(true,true,20);gate.Observe(true,false,20.8);gate.Observe(true,true,20.9);
            Assert(!gate.Ready&&!gate.Observe(true,true,21.8),"dwell accumulated across leave");
            Assert(gate.Observe(true,true,21.901),"fresh dwell did not activate");gate.Observe(false,true,22);
            Assert(!gate.Ready&&!gate.TryDrop(false,true,24),"non-file or canceled drag accepted");return Task.CompletedTask;
        });
        await Check("Tracking lags, converges, reverses smoothly and ignores subpixel jitter",()=>
        {
            var p=new PawTracking();p.Aim(820,120);p.Step(1.0/60);
            Assert(p.X>520&&p.X<535,"target snapped instead of easing");
            for(int i=0;i<60;i++)p.Step(1.0/60);Assert(Math.Abs(p.X-820)<.1,"tracking did not converge");
            p.Aim(220,62);double before=p.X;p.Step(1.0/60);Assert(p.X<before&&p.X>before-25,"direction reversal jumped");
            for(int i=0;i<90;i++)p.Step(1.0/60);Assert(Math.Abs(p.X-220)<.1,"left tracking failed");
            p.Reset();p.Aim(520.2,90.2);for(int i=0;i<60;i++)p.Step(1.0/60);Assert(p.X==520&&p.Y==90,"subpixel jitter moved paw");return Task.CompletedTask;
        });
        await Check("Tracking is frame-rate independent, bounded during shaking and safe after a stall",()=>
        {
            double At(int fps){var p=new PawTracking();p.Aim(760,160);for(int i=0;i<fps;i++)p.Step(1.0/fps);return p.X;}
            Assert(Math.Abs(At(30)-At(144))<.0001,"refresh rate changes motion");
            var p=new PawTracking();for(int i=0;i<500;i++){p.Aim(i%8<4?900:-900,i%11<5?400:-400);double old=p.X;p.Step(1.0/60);Assert(p.X>=120&&p.X<=920&&p.Y>=62&&p.Y<=216&&Math.Abs(p.Angle)<=3.5&&Math.Abs(p.X-old)<50,"unstable rapid tracking");}
            p.Step(30);Assert(double.IsFinite(p.X)&&double.IsFinite(p.Angle),"stall produced invalid motion");return Task.CompletedTask;
        });
        await Check("Small dwell unlocks wide follow; reach hysteresis and return preserve readiness",()=>
        {
            var s=new CatDragSession();s.Observe(true,250,50,0);s.Observe(true,250,50,3);Assert(!s.Activated,"outer range woke cat");
            s.Observe(true,0,50,4);s.Observe(true,0,50,4.999);Assert(!s.Activated,"early activation");Assert(s.Observe(true,0,50,5),"one second missed");
            s.Observe(true,290,150,5.1);Assert(s.CanDrop,"wide tracking lost activation");
            s.Observe(true,420,150,5.2);Assert(s.Mode==CatDragMode.Reaching&&!s.CanDrop,"outer range did not reach");
            s.Observe(true,390,150,5.3);Assert(s.Mode==CatDragMode.Reaching,"boundary flutter");
            s.Observe(true,370,150,5.4);Assert(s.CanDrop,"return required a fresh dwell");return Task.CompletedTask;
        });
        await Check("Outer exit/cancel resets activation; reaching cannot send; wide drop consumed once",()=>
        {
            var s=new CatDragSession();s.Observe(true,0,50,0);s.Observe(true,0,50,1);s.Observe(true,430,90,1.1);
            Assert(!s.TryDrop(true,430,90,1.2),"reach drop accepted");s.Observe(true,461,90,1.3);Assert(!s.Activated,"outer exit remained active");
            s.Observe(true,0,50,2);Assert(!s.TryDrop(true,0,50,2.9),"exit retained dwell");s.Observe(true,0,50,3);
            Assert(s.TryDrop(true,290,160,3.1)&&!s.TryDrop(true,290,160,3.2),"wide drop not single use");
            s.Reset();s.Observe(true,0,50,4);s.Observe(false,0,50,5);Assert(!s.Activated,"cancel activated cat");return Task.CompletedTask;
        });
        string file=Path.Combine(root,"고양이 테스트.txt");await File.WriteAllTextAsync(file,"PawPost original data\n한글 첨부파일 확인");var original=await File.ReadAllBytesAsync(file);
        await using var server=new TestSmtp();var a=Account(server.Port);
        await Check("Loopback TLS handshake",async()=>{using var c=TestClient();await c.ConnectAsync(a.Host,a.Port,MailKit.Security.SecureSocketOptions.SslOnConnect);await c.DisconnectAsync(true);});
        await Check("SMTP TLS success, original preserved, real MIME attachment, durable journal, duplicate suppression",async()=>
        {
            var(st,svc)=Service("success",a);var j=await svc.DropAsync([file],a);
            Assert(j.State==JobState.Sent,"must receive final SMTP acceptance");Assert(j.Attempts==1,"one attempt");var after=await File.ReadAllBytesAsync(file);Assert(original.SequenceEqual(after),"original changed");
            using var msg=MimeMessage.Load(new MemoryStream(server.Messages.Last()));
            Assert(msg.To.Mailboxes.Single().Address==a.Recipient,"wrong recipient");Assert(msg.MessageId==j.MessageId,"message ID changed");
            var att=(MimePart)msg.Attachments.Single();using var bytes=new MemoryStream();att.Content!.DecodeTo(bytes);
            Assert(att.FileName==Path.GetFileName(file)&&bytes.ToArray().SequenceEqual(original),"MIME attachment corrupted");
            Assert(new JobStore(Path.Combine(root,"success")).Jobs.Single().State==JobState.Sent,"sent not persisted");
            int count=server.DataCount;await Throws(()=>svc.DropAsync([file],a),"중복");Assert(server.DataCount==count,"duplicate sent");Assert(!Directory.Exists(Path.Combine(st.Spool,j.Id)),"sent snapshot retained");
        });
        await Check("Authentication failure never submits DATA; manual retry sends once",async()=>
        {
            server.Mode="auth";var(st,svc)=Service("auth",a);int count=server.DataCount;var j=await svc.DropAsync([file],a);
            Assert(j.State==JobState.Failed&&server.DataCount==count,"auth failure unsafe");server.Mode="success";await svc.RetryAsync(j);
            Assert(j.State==JobState.Sent&&server.DataCount==count+1&&j.Attempts==2,"retry failed");await Throws(()=>svc.RetryAsync(j),"확실히 실패");
        });
        await Check("Lost final SMTP reply becomes Unknown; retry and repeat drop blocked, restart keeps lock",async()=>
        {
            server.Mode="disconnect";var(st,svc)=Service("unknown",a);var j=await svc.DropAsync([file],a);int count=server.DataCount;
            Assert(j.State==JobState.Unknown,"ambiguous acceptance classified as retryable");await Throws(()=>svc.RetryAsync(j),"확실히 실패");await Throws(()=>svc.DropAsync([file],a),"불확실");
            Assert(server.DataCount==count,"ambiguous message resent");Assert(new JobStore(Path.Combine(root,"unknown")).Jobs.Single().State==JobState.Unknown,"restart unlocks ambiguous");server.Mode="success";
        });
        await Check("SMTP rejection is a safe failure, no auto retry",async()=>
        {server.Mode="reject";var(st,svc)=Service("reject",a);int count=server.DataCount;var j=await svc.DropAsync([file],a);Assert(j.State==JobState.Failed&&server.DataCount==count,"rejection state wrong");server.Mode="success";});
        await Check("QUIT disconnect after SMTP acceptance remains Sent",async()=>
        {server.Mode="quitdisconnect";var(st,svc)=Service("quit",a);var j=await svc.DropAsync([file],a);Assert(j.State==JobState.Sent,"QUIT lost successful result");server.Mode="success";});
        await Check("Local attachment limit and empty drops rejected before network",async()=>
        {
            var(st,svc)=Service("size",a);string large=Path.Combine(root,"large.bin");using(var s=File.Create(large))s.SetLength(1024*1024+1);int count=server.ConnectionCount;
            await Throws(()=>svc.DropAsync([large],a),"용량");await Throws(()=>svc.DropAsync([],a),"1~100");Assert(server.ConnectionCount==count,"invalid drop opened network");
        });
        await Check("Advertised server SIZE checks full MIME before DATA",async()=>
        {server.MaxSize=100;var(st,svc)=Service("serverlimit",a);int count=server.DataCount;var j=await svc.DropAsync([file],a);Assert(j.State==JobState.Failed&&server.DataCount==count&&j.Detail.Contains("용량"),"SIZE ignored");server.MaxSize=30000000;});
        await Check("Socket failure remains safely retryable",async()=>
        {
            var listener=new TcpListener(IPAddress.Loopback,0);listener.Start();int port=((IPEndPoint)listener.LocalEndpoint).Port;listener.Stop();
            var offline=Account(port);var(st,svc)=Service("offline",offline);var j=await svc.DropAsync([file],offline);Assert(j.State==JobState.Failed,"offline not failed");
        });
        await Check("Sending is durable before DATA, restart recovers Unknown; Connecting recovers Failed",()=>
        {
            string dir=Path.Combine(root,"crash");var st=new JobStore(dir);st.Add(new(){State=JobState.Sending});st.Add(new(){State=JobState.Connecting});
            var fresh=new JobStore(dir);Assert(fresh.Jobs[0].State==JobState.Unknown&&fresh.Jobs[1].State==JobState.Failed,"crash recovery unsafe");return Task.CompletedTask;
        });
        await Check("Concurrent drops rejected; Sent only follows actual server response",async()=>
        {
            server.Mode="delay";var(st,svc)=Service("concurrent",a);bool sawSending=false;svc.Changed+=j=>{if(j.State==JobState.Sending){sawSending=true;Assert(Disk.Read<List<MailJob>>(Path.Combine(root,"concurrent","jobs.json"))!.Single().State==JobState.Sending,"Sending not durable");}};
            var pending=svc.DropAsync([file],a);await Task.Delay(100);await Throws(()=>svc.DropAsync([file],a),"앞 파일");var j=await pending;Assert(sawSending&&j.State==JobState.Sent,"premature completion");server.Mode="success";
        });
        await Check("Spool tampering rejected before network retry",async()=>
        {
            server.Mode="auth";var(st,svc)=Service("tamper",a);var j=await svc.DropAsync([file],a);server.Mode="success";
            await File.WriteAllTextAsync(j.Files[0].StagedPath,"tampered");int count=server.DataCount;await svc.RetryAsync(j);Assert(j.State==JobState.Failed&&j.Detail.Contains("변경")&&count==server.DataCount,"tampered file sent");
        });
        await Check("Settings persist with no secret material",()=>
        {var st=new SettingsStore(Path.Combine(root,"settings"));st.Save(a);Assert(st.Load()==a,"settings mismatch");Assert(!File.ReadAllText(st.PathName).Contains("test-secret-not-real"),"secret leaked");return Task.CompletedTask;});
#if WINDOWS
        await Check("Windows Credential Manager write/read/delete round trip",()=>
        {
            var sec=new WindowsCredentials();string key="PawPost/SELFTEST/"+Guid.NewGuid().ToString("N");
            try{sec.Write(key,"synthetic-test","dummy-한글-secret");Assert(sec.Read(key)=="dummy-한글-secret","credential mismatch");}finally{sec.Delete(key);}Assert(sec.Read(key)==null,"credential not deleted");return Task.CompletedTask;
        });
#endif
        await Check("Corrupt journal fails closed",async()=>
        {string dir=Path.Combine(root,"corrupt");Directory.CreateDirectory(dir);await File.WriteAllTextAsync(Path.Combine(dir,"jobs.json"),"{broken");try{_=new JobStore(dir);}catch(JsonException){return;}throw new Exception("corrupt journal silently discarded");});
        await Check("ZIP nested folder, empty folder, unicode contents and originals preserved",async()=>
        {
            string folder=Path.Combine(root,"자료"),sub=Path.Combine(folder,"하위");Directory.CreateDirectory(sub);Directory.CreateDirectory(Path.Combine(folder,"빈 폴더"));
            File.WriteAllText(Path.Combine(sub,"내용.txt"),"원본 한글 데이터");
            using var d=await new PackagingService(Path.Combine(root,"zipdraft")).PrepareAsync([folder,file]);
            Assert(d.IsZip&&d.OriginalBytes>0&&d.PackedBytes>0,"zip metadata missing");
            using var zip=ZipFile.OpenRead(d.PayloadPath);Assert(zip.Entries.Any(e=>e.FullName=="자료/빈 폴더/"),"empty directory lost");
            using var r=new StreamReader(zip.GetEntry("자료/하위/내용.txt")!.Open());Assert(await r.ReadToEndAsync()=="원본 한글 데이터","nested data corrupted");
            Assert(File.ReadAllText(Path.Combine(sub,"내용.txt"))=="원본 한글 데이터"&&File.ReadAllBytes(file).SequenceEqual(original),"original mutated");
        });
        if(!OperatingSystem.IsWindows())await Check("Mac ZIP rejects Windows traversal names without changing originals",async()=>
        {
            int caseIndex=0;
            foreach(string name in new[]{"..\\outside.txt","C:outside.txt","file:stream.txt"})
            {
                string folder=Path.Combine(root,"unsafe-names-"+caseIndex++);Directory.CreateDirectory(folder);
                string path=Path.Combine(folder,name);File.WriteAllText(path,"keep original");
                await Throws(()=>new PackagingService(Path.Combine(root,"unsafe-draft")).PrepareAsync([folder]),"안전한 경로");
                Assert(File.ReadAllText(path)=="keep original","rejected ZIP changed original");
            }
        });
        await Check("ZIP root-name collisions remain distinct",async()=>
        {
            string l=Path.Combine(root,"left"),r=Path.Combine(root,"right");Directory.CreateDirectory(l);Directory.CreateDirectory(r);File.WriteAllText(Path.Combine(l,"same.txt"),"left");File.WriteAllText(Path.Combine(r,"same.txt"),"right");
            using var d=await new PackagingService(Path.Combine(root,"collision")).PrepareAsync([Path.Combine(l,"same.txt"),Path.Combine(r,"same.txt")]);
            using var z=ZipFile.OpenRead(d.PayloadPath);Assert(z.Entries.Count==2&&z.Entries.Select(e=>e.FullName).Distinct().Count()==2,"overwritten root filename");
        });
        await Check("ZIP policy evaluates compressed size; large incompressible data blocked before SMTP",async()=>
        {
            string folder=Path.Combine(root,"compressible");Directory.CreateDirectory(folder);File.WriteAllBytes(Path.Combine(folder,"large.txt"),new byte[2*1024*1024]);
            using var d=await new PackagingService(Path.Combine(root,"compressed")).PrepareAsync([folder]);Assert(d.OriginalBytes>a.LimitMiB*1024*1024&&new EmailAttachmentPolicy().Assess(d,a).CanSend,"raw size rejected compressible folder");
            string random=Path.Combine(root,"random.bin");File.WriteAllBytes(random,RandomNumberGenerator.GetBytes(1200000));
            var(st,svc)=Service("ziplimit",a);int count=server.DataCount;await Throws(()=>svc.DropAsync([random,file],a),"압축 후에도");Assert(server.DataCount==count,"oversize zip submitted");
        });
        await Check("Edited ZIP name, real MIME ZIP bytes, content-based duplicates and explicit resend",async()=>
        {
            var(st,svc)=Service("zipmail",a);var pack=new PackagingService(st.Root);string second=Path.Combine(root,"second.txt");File.WriteAllText(second,"second");
            using var d=await pack.PrepareAsync([file,second]);d.AttachmentName="내 꾸러미";var phases=new List<TransferPhase>();svc.Progress+=p=>phases.Add(p.Phase);
            var j=await svc.SendDraftAsync(d,a);Assert(j.State==JobState.Sent&&j.Files.Single().Name=="내 꾸러미.zip","zip send/name failed");
            using var msg=MimeMessage.Load(new MemoryStream(server.Messages.Last()));using var bytes=new MemoryStream();((MimePart)msg.Attachments.Single()).Content!.DecodeTo(bytes);bytes.Position=0;
            using var z=new ZipArchive(bytes,ZipArchiveMode.Read);Assert(z.Entries.Count==2,"MIME ZIP wrong");
            using var same=await pack.PrepareAsync([second,file]);same.AttachmentName="다른 이름.zip";await Throws(()=>svc.SendDraftAsync(same,a),"중복");
            int count=server.DataCount;var again=await svc.SendDraftAsync(same,a,j.Id);Assert(again.State==JobState.Sent&&again.RepeatOfId==j.Id&&server.DataCount==count+1&&again.MessageId!=j.MessageId,"intentional resend failed");
            await Throws(()=>svc.SendDraftAsync(same,a,j.Id),"이미 접수");Assert(phases.Contains(TransferPhase.Uploading)&&phases.Contains(TransferPhase.AwaitingAcceptance)&&phases.Contains(TransferPhase.Complete),"actual progress missing");
        });
        await Check("Unknown blocks even explicit resend from a prior Sent history item",async()=>
        {
            var(st,svc)=Service("repeatunknown",a);var first=await svc.DropAsync([file],a);using var d=await new PackagingService(st.Root).PrepareAsync([file]);server.Mode="disconnect";
            var next=await svc.SendDraftAsync(d,a,first.Id);Assert(next.State==JobState.Unknown,"lost reply not unknown");server.Mode="success";
            using var retry=await new PackagingService(st.Root).PrepareAsync([file]);await Throws(()=>svc.SendDraftAsync(retry,a,first.Id),"불확실");
        });
        await Check("Prepared draft tamper and cancellation never reach SMTP",async()=>
        {
            var(st,svc)=Service("drafttamper",a);using var d=await new PackagingService(st.Root).PrepareAsync([file]);File.WriteAllText(d.PayloadPath,"tampered");int count=server.DataCount;await Throws(()=>svc.SendDraftAsync(d,a),"변경");Assert(server.DataCount==count&&st.Jobs.Count==0,"tampered draft committed");
            using var cancel=new CancellationTokenSource();cancel.Cancel();try{using var unused=await new PackagingService(st.Root).PrepareAsync([file],null,cancel.Token);throw new Exception("cancel ignored");}catch(OperationCanceledException){}
            Assert(server.DataCount==count,"cancellation sent mail");
        });
        await Check("Favorite and recent recipients persist separately and reject injection",()=>
        {
            string dir=Path.Combine(root,"recipients");var r=new RecipientStore(dir);r.Save("내 메일","me@example.test",true);r.Save("팀원","team@example.test",false);r.Remember("team@example.test");r=new(dir);
            Assert(r.Favorites.Single().Email=="me@example.test"&&r.Recent.Single().Email=="team@example.test","recipient persistence");
            try{r.Save("bad","a@example.test\r\nBcc: victim@example.test",true);throw new Exception("header injection accepted");}catch(UserError){}
            r.Remove("me@example.test");Assert(new RecipientStore(dir).Favorites.Count==0,"remove not persisted");return Task.CompletedTask;
        });
#if WINDOWS
        await Check("Explicit profile erase removes only owned data and selected credential namespace",()=>
        {
            string dir=Path.Combine(root,"erase-profile");Directory.CreateDirectory(Path.Combine(dir,"spool","owned"));Directory.CreateDirectory(Path.Combine(dir,"drafts","owned"));
            foreach(string name in new[]{"settings.json","jobs.json","recipients.json","interaction.json"})File.WriteAllText(Path.Combine(dir,name),"{}");
            File.WriteAllText(Path.Combine(dir,"spool","owned","00.attachment"),"copy");File.WriteAllText(Path.Combine(dir,"drafts","owned","payload.bin"),"copy");
            File.WriteAllText(Path.Combine(dir,"unrelated.txt"),"keep");var sec=new WindowsCredentials();string prefix="PawPost/SELFTEST/erase-"+Guid.NewGuid().ToString("N")+"/",other="PawPost/SELFTEST/keep-"+Guid.NewGuid().ToString("N")+"/key";
            try
            {
                sec.Write(prefix+"key","synthetic","synthetic-erase-secret");sec.Write(other,"synthetic","synthetic-keep-secret");
                Assert(sec.OwnedTargets(prefix).SequenceEqual(new[]{prefix+"key"}),"credential filter crossed namespace");ProfileCleanup.Erase(dir,sec,prefix);
                Assert(sec.Read(prefix+"key")==null&&sec.Read(other)=="synthetic-keep-secret","credential ownership violated");
                Assert(!File.Exists(Path.Combine(dir,"settings.json"))&&!Directory.Exists(Path.Combine(dir,"spool"))&&!Directory.Exists(Path.Combine(dir,"drafts")),"owned data retained");
                Assert(File.ReadAllText(Path.Combine(dir,"unrelated.txt"))=="keep"&&File.ReadAllBytes(file).SequenceEqual(original),"unrelated/original data changed");
            }
            finally{sec.Delete(prefix+"key");sec.Delete(other);}
            return Task.CompletedTask;
        });
#endif
        await Check("Mac large-file ZIP policy preserves Windows default and originals",async()=>
        {
            string source=Path.Combine(root,"큰 파일 한글.txt");await File.WriteAllTextAsync(source,new string('가',8192));var before=await File.ReadAllBytesAsync(source);
            var pack=new PackagingService(Path.Combine(root,"policy"));
            using var normal=await pack.PrepareAsync([source]);Assert(!normal.IsZip,"Windows default single-file behavior changed");
            using var zipped=await pack.PrepareAsync([source],options:new(ZipSingleFileAtBytes:1024));
            Assert(zipped.IsZip&&zipped.PackedBytes<zipped.OriginalBytes,"large single file was not compressed");
            using var zip=ZipFile.OpenRead(zipped.PayloadPath);using var bytes=new MemoryStream();await zip.Entries.Single().Open().CopyToAsync(bytes);
            Assert(zip.Entries.Single().FullName==Path.GetFileName(source)&&bytes.ToArray().SequenceEqual(before),"compressed content/name changed");
            Assert((await File.ReadAllBytesAsync(source)).SequenceEqual(before),"source was modified");
            using var forced=await pack.PrepareAsync([file],options:new(ForceZip:true));Assert(forced.IsZip,"force ZIP ignored");
        });
        await Check("Compression limit assesses final bytes and oversized ZIP never connects",async()=>
        {
            string source=Path.Combine(root,"random.bin");await File.WriteAllBytesAsync(source,RandomNumberGenerator.GetBytes(1024*1024+4096));
            var(st,svc)=Service("zipoversize",a);using var draft=await new PackagingService(st.Root).PrepareAsync([source],options:new(ForceZip:true));
            var assessment=new EmailAttachmentPolicy().Assess(draft,a);Assert(!assessment.CanSend&&assessment.Explanation.Contains("압축 후에도"),"oversized ZIP assessment missing");
            int count=server.ConnectionCount;await Throws(()=>svc.SendDraftAsync(draft,a),"용량");Assert(server.ConnectionCount==count,"oversize reached SMTP");
        });
        await Check("Provider limits use SMTP host and preserve custom caps",()=>
        {
            Assert(AttachmentLimits.For(a with{Host="smtp.gmail.com",LimitMiB=10}).RawBytes==25L*1024*1024,"legacy 10MB Gmail cap retained");
            Assert(AttachmentLimits.For(a with{Host="SMTP.NAVER.COM",LimitMiB=100}).RawBytes==10L*1024*1024,"Naver policy bypassed");
            Assert(AttachmentLimits.For(a with{Provider="Gmail",Host="127.0.0.1",LimitMiB=7}).RawBytes==7L*1024*1024,"display label impersonated provider");
            return Task.CompletedTask;
        });
        await Check("Preflight checks encoded MIME SIZE without DATA or mail journal",async()=>
        {
            var(st,svc)=Service("preflight",a);using var draft=await new PackagingService(st.Root).PrepareAsync([file]);
            int count=server.DataCount;server.MaxSize=100;
            var result=await svc.AssessAsync(draft,a);Assert(!result.CanSend&&st.Jobs.Count==0&&server.DataCount==count,"preflight submitted mail");
            server.MaxSize=30000000;result=await svc.AssessAsync(draft,a);Assert(result.CanSend&&server.DataCount==count,"preflight incorrectly rejected small attachment");
        });
        await Check("Drive link mail has no attachment, remains durable and rejects arbitrary URL",async()=>
        {
            var(st,svc)=Service("linkmail",a);using var draft=await new PackagingService(st.Root).PrepareAsync([file]);
            var link=new CloudLinkInfo(Guid.NewGuid().ToString("N"),"fake_file_1","https://drive.google.com/file/d/fake_file_1/view","큰 꾸러미.zip",128L*1024*1024,draft.PayloadSha256);
            await Throws(()=>svc.SendLinkAsync(link with{Url="https://evil.invalid/download"},a,MailService.Fingerprint(draft,a),draft.SourcePaths,draft.Contents,draft.OriginalBytes,true),"안전한");
            int count=server.DataCount;var sent=await svc.SendLinkAsync(link,a,MailService.Fingerprint(draft,a),draft.SourcePaths,draft.Contents,draft.OriginalBytes,true);
            Assert(sent.State==JobState.Sent&&server.DataCount==count+1,"link SMTP not accepted");
            using var message=MimeMessage.Load(new MemoryStream(server.Messages.Last()));
            Assert(!message.Attachments.Any()&&message.TextBody?.Contains(link.Url)==true&&message.TextBody.Contains(a.Recipient),"link MIME attached payload or missing restricted recipient");
            var again=await svc.SendLinkAsync(link,a,MailService.Fingerprint(draft,a),draft.SourcePaths,draft.Contents,draft.OriginalBytes,true);
            Assert(again.Id==sent.Id&&server.DataCount==count+1,"committed cloud transfer duplicated mail");
            Assert(new JobStore(st.Root).Jobs.Single().CloudLink?.FileId==link.FileId,"cloud link not journaled");
        });
        if(!OperatingSystem.IsWindows())await Check("Unix case-distinct names and literal backslash survive ZIP",async()=>
        {
            string folder=Path.Combine(root,"case-sensitive");Directory.CreateDirectory(folder);
            string upper=Path.Combine(folder,"Alpha.txt"),lower=Path.Combine(folder,"alpha.txt"),literal=Path.Combine(folder,"name\\literal-한글.txt");
            File.WriteAllText(upper,"upper");File.WriteAllText(lower,"lower");File.WriteAllText(literal,"literal");
            // Some macOS volumes are case-insensitive. Test two files only where supported.
            bool distinct=File.ReadAllText(upper)=="upper";
            using var draft=await new PackagingService(Path.Combine(root,"unixnames")).PrepareAsync([folder]);using var zip=ZipFile.OpenRead(draft.PayloadPath);
            Assert(zip.Entries.Any(e=>e.FullName.EndsWith("name\\literal-한글.txt")),"valid Unix filename changed");
            if(distinct)Assert(zip.Entries.Any(e=>e.FullName.EndsWith("/Alpha.txt"))&&zip.Entries.Any(e=>e.FullName.EndsWith("/alpha.txt")),"case-distinct files lost");
        });
        string report=args.FirstOrDefault()??Path.Combine(root,"test-results.json");Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(report))!);
        await File.WriteAllTextAsync(report,JsonSerializer.Serialize(new{timestamp=DateTimeOffset.UtcNow,externalEmailsSent=0,results},Disk.Json));
        bool failed=results.Any(r=>JsonSerializer.Serialize(r).Contains("\"passed\":false"));
        if(!failed)Directory.Delete(root,true);
        Environment.ExitCode=failed?1:0;
    }
}
