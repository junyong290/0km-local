global using System;
global using System.IO;
global using System.Linq;
global using System.Collections.Generic;
global using System.Threading;
global using System.Threading.Tasks;
global using System.Windows;
global using System.Windows.Controls;
global using System.Windows.Media;
global using PawPost.Core;
using System.Security.Cryptography;
using System.Text.Json;
using PawPost.Delivery;
using Forms=System.Windows.Forms;

namespace Hodu;
public sealed record RecentFile(string Path, DateTimeOffset When, string Status);
public sealed class Preferences {
    public List<RecentFile> Recent {get;set;}=[];
    public AccountSettings Account {get;set;}=new();
    public string Anchor {get;set;}="free";
    public double Size {get;set;}=182;
    public int? X {get;set;}
    public int? Y {get;set;}
    public string Mode {get;set;}="공부";
    public DateTimeOffset? Focus {get;set;}
    public int Goal {get;set;}=50;
    public decimal Salary {get;set;}
    public decimal Days {get;set;}=21.73m;
    public int Start {get;set;}=540;
    public int End {get;set;}=1080;
    public int Break {get;set;}=720;
    public string Holidays {get;set;}="";
    public string Motion {get;set;}="자연스럽게";
    public bool MouseReaction {get;set;}=true;
    public bool Petting {get;set;}=true;
    public bool Sound {get;set;}
    public bool AlwaysTop {get;set;}=true;
    public bool ClickThrough {get;set;}=true;
    public bool HideFullscreen {get;set;}
    public bool SnapEdges {get;set;}=true;
    public bool Onboarded {get;set;}
    public int RestMinutes {get;set;}=60;
    public string WorkDays {get;set;}="1,2,3,4,5";
    public string FocusDay {get;set;}="";
    public bool Pomodoro {get;set;}
    public int FocusSeconds {get;set;}
    public bool Still {get;set;}
    public string Token {get;set;}="";
    public string WebUser {get;set;}="";
    public List<StoredFile> Shelf {get;set;}=[];
    public string[] Pending {get;set;}=[];
}
public sealed class MateApp : Application {
    public static new MateApp Current=>(MateApp)Application.Current;
    public static readonly string Root=Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA")??Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"0kmMate");
    public Preferences Pref=new();
    public readonly WindowsCredentials Secrets=new();
    public JobStore Jobs=null!;
    public MailService Mail=null!;
    public DeliveryCoordinator Delivery=null!;
    public PackagingService Pack=new(Root);
    public Pet Pet=null!;
    public Shelf Shelf=null!;
    public Bag? Bag;
    public void Record(string path,string state){
        Pref.Recent.RemoveAll(f=>f.Path.Equals(path,StringComparison.OrdinalIgnoreCase));
        Pref.Recent.Insert(0,new(path,DateTimeOffset.Now,state));
        Pref.Recent=Pref.Recent.Take(18).ToList();Save();
    }
    bool working;
    public async void WriteForm(string? path, Point? origin=null){
        if(working||Bag?.Locked==true||docTool is {HasExited:false}){
            MessageBox.Show("이미 열린 문서 작업을 먼저 마쳐 주세요.");return;
        }
        bool demo=path==null;
        path??=Path.Combine(AppContext.BaseDirectory,"example.pdf");
        string folder=Path.Combine(Root,"review",Guid.NewGuid().ToString("N"));
        string output=Path.Combine(folder,"사본.pdf");
        string receipt=output+".saved";
        working=true;
        try {
            if(!Path.IsPathFullyQualified(path)||!File.Exists(path)||!path.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase)
             ||(File.GetAttributes(path)&(FileAttributes.ReparsePoint|FileAttributes.Offline|FileAttributes.Directory))!=0)
                 throw new UserError("PC에 저장된 PDF 파일을 선택해 주세요.");
            Directory.CreateDirectory(folder);
            await Pet.Animate(false,false,origin);
            Pet.Motion.Cue("analyze");
            if(!demo)Record(path,"원본");
            int result=await Hodu.Bag.Pdf(demo?"example":"direct",path,output);
            if(result==0 && File.Exists(receipt)){
                string saved=File.ReadAllText(receipt);
                if(!Path.IsPathFullyQualified(saved)||!saved.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase)
                  || !File.Exists(saved)||!File.Exists(output))throw new UserError("저장된 사본을 확인할 수 없어요.");
                Record(saved,"PC 저장 완료");
                Pet.Motion.Cue("happy");
                if(File.Exists(output+".bag"))OpenBag([saved]);
            }else if(result!=2)throw new UserError("작성을 마치지 못했어요. 원본을 확인하고 다시 열어 주세요.");
        }catch(Exception e){Pet.Motion.Cue("head");Ui.Error(e);}
        finally{
            working=false;
            try{foreach(var f in new[]{output,receipt,output+".bag"})File.Delete(f);Directory.Delete(folder);}catch(IOException){}catch(UnauthorizedAccessException){}
        }
    }
    public void Give(string[] files, Point? origin=null){
        if(files.Length==1&&files[0].EndsWith(".pdf",StringComparison.OrdinalIgnoreCase)&&Bag==null)WriteForm(files[0],origin);
        else OpenBag(files,origin??new Point(34,47));
    }
    public void Documents(string section){if(working||Bag?.Locked==true)return;try{
        if(docTool is {HasExited:false}){MessageBox.Show("열려 있는 문서 도구를 먼저 닫아 주세요.");return;}
        docTool=System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(Path.Combine(AppContext.BaseDirectory,"pdf","MatePdf.exe")){UseShellExecute=false,ArgumentList={section}});
    }catch(Exception e){Ui.Error(e);}}
    System.Diagnostics.Process? docTool;
    public void History(){var win=new Window();Ui.Style(win,"0km MATE · 보낸 기록",480,480);
        var p=new StackPanel{Margin=new(20)};win.Content=new ScrollViewer{Content=p};Ui.Text(p,"보낸 기록",24);
        var items=Jobs.Jobs.Reverse().ToArray();if(items.Length==0)Ui.Text(p,"아직 보낸 우편이 없어요.");
        foreach(var j in items)Ui.Text(p,j.Created.ToLocalTime().ToString("g")+"  ·  "+string.Join(", ",j.Files.Select(f=>f.Name))+"\n"+(j.State switch {JobState.Sent=>"메일 서버 접수 완료",JobState.Failed=>"전송 실패",JobState.Unknown=>"결과 확인 필요 · 보낸 편지함을 확인하세요",JobState.Prepared=>"준비 완료",_=>"처리 중"})+"  "+j.Detail);
        win.ShowDialog();}

    public Pairing? Pair;
    Forms.NotifyIcon? tray;
    Mutex? single;
    EventWaitHandle? open;
    RegisteredWaitHandle? wait;
    bool owner;
    [STAThread] public static void Main(string[] args) {
        if(args.Length>0 && !(args.Length==1 && args[0] is "0kmmate://open" or "0kmmate://open/" or "--background"))return;
        new MateApp().Run();
    }
    static bool Claim(Mutex m){try{return m.WaitOne(0);}catch(AbandonedMutexException){return true;}}
    protected override void OnStartup(StartupEventArgs e){
        base.OnStartup(e);ShutdownMode=ShutdownMode.OnExplicitShutdown;
        single=new Mutex(false,@"Local\0kmMate.v3");owner=Claim(single);
        open=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\0kmMate.Show.v3");
        if(!owner){open.Set();Shutdown();return;}
        try{
            Resources.MergedDictionaries.Add(new ResourceDictionary{Source=new Uri("pack://application:,,,/Theme.xaml")});
            Directory.CreateDirectory(Root);
            var path=Path.Combine(Root,"preferences.bin");
            if(File.Exists(path)) Pref=JsonSerializer.Deserialize<Preferences>(ProtectedData.Unprotect(File.ReadAllBytes(path),null,DataProtectionScope.CurrentUser))??throw new IOException();
            Jobs=new(Root);Mail=new(Jobs,Secrets);Delivery=new(Root,Mail,Jobs,Secrets);Pack.CleanupAbandoned();
            Shelf=new(this);Pet=new Pet();MainWindow=Pet;Pet.Show();
            Pair=new Pairing(this);Pair.Start();
            wait=ThreadPool.RegisterWaitForSingleObject(open,(_,_)=>Dispatcher.BeginInvoke(()=>Pet.Restore()),null,-1,false);
            var menu=new Forms.ContextMenuStrip();
            void Item(string name,Action action)=>menu.Items.Add(name,null,(_,_)=>action());
            Item("호두 다시 열기",Pet.Restore);Item("파일 가방",()=>OpenBag());Item("공부 · 업무 · 메일 설정",Settings);Item("잠깐 숨기기",Pet.Hide);Item("종료",ExitApp);
            tray=new(){Text="0km MATE · 호두의 항공 우편",Icon=System.Drawing.Icon.ExtractAssociatedIcon(Environment.ProcessPath!)??System.Drawing.SystemIcons.Application,Visible=true,ContextMenuStrip=menu};tray.DoubleClick+=(_,_)=>Pet.Restore();
        }catch(Exception ex){MessageBox.Show("호두를 시작하지 못했어요.\n"+ex.Message);Shutdown(1);}
    }
    public void Save(){
        var path=Path.Combine(Root,"preferences.bin");var bytes=ProtectedData.Protect(JsonSerializer.SerializeToUtf8Bytes(Pref),null,DataProtectionScope.CurrentUser);
        File.WriteAllBytes(path+".new",bytes);File.Move(path+".new",path,true);
    }
    public async void OpenBag(string[]? paths=null,Point? origin=null,bool editPdf=false){
        if(Bag==null){Bag=new Bag(this);Bag.Closed+=(_,_)=>Bag=null;}
        var window=Bag;
        if(paths?.Length>0){
            if(!origin.HasValue){window.Show();window.Activate();}
            bool ready=await window.Receive(paths,origin);
            if(window.ClosedAlready)return;
            window.Show();window.Activate();
            if(ready&&editPdf)await window.Edit(false);
        }else{window.Show();window.Activate();}
    }
    public void Settings()=>Settings(5);
    public void Settings(int tab){if(Bag?.Locked==true){Bag.Activate();return;}Bag?.InvalidateApproval();new Settings(this,tab){Owner=Pet}.ShowDialog();Bag?.RefreshPlan();Pet.Refresh();}
    public void ExitApp(){if(working||Bag?.Locked==true){MessageBox.Show("파일 준비 또는 전송이 끝난 뒤 종료해 주세요.");return;}Pet.RecordPosition();Save();Shutdown();}
    protected override void OnExit(ExitEventArgs e){Pair?.Dispose();wait?.Unregister(null);open?.Dispose();tray?.Dispose();Delivery?.Dispose();if(owner)single?.ReleaseMutex();single?.Dispose();base.OnExit(e);}
}
public static class Ui {
    public static SolidColorBrush Color(string hex)=>new((Color)ColorConverter.ConvertFromString(hex));
    public static readonly Brush Ink=Color("#232329"),Cloud=Color("#F3F0EA"),Apricot=Color("#FFB08A");
    public static void Style(Window w,string title,int width,int height){w.Title=title;w.Width=Math.Min(width,SystemParameters.WorkArea.Width);w.Height=height;w.FontSize=14;w.MaxHeight=SystemParameters.WorkArea.Height;w.Background=Cloud;w.Foreground=Ink;w.FontFamily=new("Inter, Malgun Gothic");w.WindowStartupLocation=WindowStartupLocation.CenterScreen;}
    public static TextBlock Text(Panel p,string s,double size=14){var t=new TextBlock{Text=s,FontSize=size,TextWrapping=TextWrapping.Wrap,Margin=new(0,4,0,6)};p.Children.Add(t);return t;}
    public static Button Button(Panel p,string s,Action fn,bool primary=false){var b=new Button{Content=s,Padding=new(12,7,12,7),Margin=new(0,3,7,3),Background=primary?Apricot:Brushes.White,Foreground=Ink,BorderBrush=Color("#D4CEC4")};b.Click+=(_,_)=>fn();p.Children.Add(b);return b;}
    public static void Error(Exception e)=>MessageBox.Show(e is UserError?e.Message:MailService.Explain(e),"호두의 항공 우편");
    public static void Pick(MateApp app,bool pdf=false){var d=new Microsoft.Win32.OpenFileDialog{Multiselect=!pdf,Filter=pdf?"PDF 문서|*.pdf":"모든 파일|*.*",Title=pdf?"작성할 PDF 선택":"호두에게 맡길 파일"};if(d.ShowDialog()==true)app.Give(d.FileNames);}
}
