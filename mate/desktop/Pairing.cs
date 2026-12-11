using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
namespace Hodu;
public sealed class Pairing(MateApp app):IDisposable {
    const string Local="http://127.0.0.1:18469/";
    readonly HttpListener listener=new();string code="";DateTime expires;int tries;DateTimeOffset last;
    string place="";int seconds,goal;bool counting;
    public string? StudyLine=>app.Pref.Token==""?null:last==default||DateTimeOffset.Now-last>TimeSpan.FromSeconds(65)?"웹 동기화 대기":$"집중 {Elapsed/60}분";
    public bool Focusing=>app.Pref.Token!=""&&counting&&(DateTimeOffset.Now-last).TotalSeconds<=65;
    int Elapsed=>seconds+(counting?(int)Math.Clamp((DateTimeOffset.Now-last).TotalSeconds,0,65):0);
    public string? StudyDetail=>app.Pref.Token==""?null:StudyLine+" · "+place+" · 목표 "+goal+"분 · 남은 시간 "+Math.Max(0,goal-Elapsed/60)+"분";
    public void Start(){try{listener.Prefixes.Add(Local);listener.Start();_=Serve();}catch(HttpListenerException){}}
    public string NewCode(){if(!listener.IsListening)return "PC 연결 포트를 열 수 없어요. 다른 0km MATE가 실행 중인지 확인하세요.";code=RandomNumberGenerator.GetInt32(100000,1000000).ToString();tries=0;expires=DateTime.UtcNow.AddMinutes(2);return "연결 코드  "+code;}
    public void Forget(){app.Pref.Token=app.Pref.WebUser=code="";last=default;place="";counting=false;app.Save();app.Pet.Refresh();}
    async Task Serve(){while(listener.IsListening){try{var c=await listener.GetContextAsync();_=Handle(c);}catch(HttpListenerException){break;}catch(ObjectDisposedException){break;}}}
    async Task Handle(HttpListenerContext c){
        var req=c.Request;var res=c.Response;
        try{string? origin=req.Headers["Origin"];if(origin!="http://127.0.0.1:18388"&&origin!="http://localhost:18388"){res.StatusCode=403;return;}
            res.Headers["Access-Control-Allow-Origin"]=origin;res.Headers["Vary"]="Origin";res.Headers["Cache-Control"]="no-store";
            res.Headers["Access-Control-Allow-Headers"]="Content-Type, Authorization";res.Headers["Access-Control-Allow-Methods"]="POST, OPTIONS";res.Headers["Access-Control-Allow-Private-Network"]="true";
            if(req.HttpMethod=="OPTIONS"){res.StatusCode=204;return;}
            if(req.HttpMethod!="POST"||req.ContentType?.StartsWith("application/json",StringComparison.OrdinalIgnoreCase)!=true||req.ContentLength64 is <0 or >4096){res.StatusCode=400;return;}
            using var reader=new StreamReader(req.InputStream,Encoding.UTF8);using var doc=JsonDocument.Parse(await reader.ReadToEndAsync().WaitAsync(TimeSpan.FromSeconds(3)));var data=doc.RootElement;
            var reply=await app.Dispatcher.InvokeAsync<object?>(()=>{string user=data.GetProperty("user").GetString()??"";if(user.Length is 0 or >100)return null;
                if(req.RawUrl=="/pair"){if(code==""||DateTime.UtcNow>expires||++tries>5||data.GetProperty("code").GetString()!=code)return null;
                    code="";app.Pref.WebUser=user;app.Pref.Token=Convert.ToHexString(RandomNumberGenerator.GetBytes(32));app.Pref.Focus=null;app.Save();last=default;return new{token=app.Pref.Token};}
                if(app.Pref.Token==""||user!=app.Pref.WebUser||req.Headers["Authorization"]!="Bearer "+app.Pref.Token)return null;
                if(req.RawUrl=="/forget"){Forget();return new{ok=true};}
                if(req.RawUrl!="/sync")return null;
                string name=data.GetProperty("place").GetString()??"";if(name.Length>80)return null;
                seconds=Math.Clamp(data.GetProperty("seconds").GetInt32(),0,864000);goal=Math.Clamp(data.GetProperty("goal").GetInt32(),0,1440);counting=data.GetProperty("running").GetBoolean();place=name;last=DateTimeOffset.UtcNow;app.Pet.Refresh();return new{device=Environment.MachineName,last};
            });
            if(reply==null){res.StatusCode=403;return;}byte[] bytes=JsonSerializer.SerializeToUtf8Bytes(reply);res.ContentType="application/json";res.ContentLength64=bytes.Length;await res.OutputStream.WriteAsync(bytes);
        }catch{try{res.StatusCode=400;}catch{}}finally{res.Close();}
    }
    public void Dispose()=>listener.Close();
}
