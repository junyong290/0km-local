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
public sealed class Preferences {
    public AccountSettings Account {get;set;}=new();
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
    public bool Still {get;set;}
    public string Token {get;set;}="";
    public string WebUser {get;set;}="";
    public string[] Pending {get;set;}=[];
}
public sealed class MateApp : Application {
    public static new MateApp Current=>(MateApp)Application.Current;
    public static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"0kmMate");
    public Preferences Pref=new();
    public readonly WindowsCredentials Secrets=new();
    public JobStore Jobs=null!;
    public MailService Mail=null!;
    public DeliveryCoordinator Delivery=null!;
    public PackagingService Pack=new(Root);
    public Pet Pet=null!;
    public Bag? Bag;
    public Pairing? Pair;
    Forms.NotifyIcon? tray;
    Mutex? single,legacy;
    EventWaitHandle? open;
    RegisteredWaitHandle? wait;
    bool owner,legacyOwner;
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
        legacy=new Mutex(false,@"Local\PawPost.Desktop.v1");legacyOwner=Claim(legacy);
        if(!legacyOwner){MessageBox.Show("기존 PawPost 트레이 메뉴에서 종료한 뒤 0km MATE를 열어 주세요.","호두의 항공 우편");Shutdown();return;}
        try{
            Directory.CreateDirectory(Root);
            var path=Path.Combine(Root,"preferences.bin");
            if(File.Exists(path)) Pref=JsonSerializer.Deserialize<Preferences>(ProtectedData.Unprotect(File.ReadAllBytes(path),null,DataProtectionScope.CurrentUser))??throw new IOException();
            Jobs=new(Root);Mail=new(Jobs,Secrets);Delivery=new(Root,Mail,Jobs,Secrets);Pack.CleanupAbandoned();
            Pet=new Pet();MainWindow=Pet;Pet.Show();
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
    public void OpenBag(string[]? paths=null){
        if(Bag==null){Bag=new Bag(this);Bag.Closed+=(_,_)=>Bag=null;}
        Bag.Show();Bag.Activate();if(paths?.Length>0)Bag.Add(paths);
    }
    public void Settings(){if(Bag?.Locked==true){Bag.Activate();return;}Bag?.InvalidateApproval();new Settings(this){Owner=Pet}.ShowDialog();Bag?.RefreshPlan();Pet.Refresh();}
    public void ExitApp(){if(Bag?.Locked==true){MessageBox.Show("파일 준비 또는 전송이 끝난 뒤 종료해 주세요.");return;}Pet.RecordPosition();Save();Shutdown();}
    protected override void OnExit(ExitEventArgs e){Pair?.Dispose();wait?.Unregister(null);open?.Dispose();tray?.Dispose();Delivery?.Dispose();if(owner)single?.ReleaseMutex();if(legacyOwner)legacy?.ReleaseMutex();single?.Dispose();legacy?.Dispose();base.OnExit(e);}
}
public static class Ui {
    public static SolidColorBrush Color(string hex)=>new((Color)ColorConverter.ConvertFromString(hex));
    public static readonly Brush Ink=Color("#232329"),Cloud=Color("#F3F0EA"),Apricot=Color("#FFB08A");
    public static void Style(Window w,string title,int width,int height){w.Title=title;w.Width=width;w.Height=height;w.MaxHeight=SystemParameters.WorkArea.Height;w.Background=Cloud;w.Foreground=Ink;w.FontFamily=new("Malgun Gothic");w.WindowStartupLocation=WindowStartupLocation.CenterScreen;}
    public static TextBlock Text(Panel p,string s,double size=14){var t=new TextBlock{Text=s,FontSize=size,TextWrapping=TextWrapping.Wrap,Margin=new(0,4,0,6)};p.Children.Add(t);return t;}
    public static Button Button(Panel p,string s,Action fn,bool primary=false){var b=new Button{Content=s,Padding=new(12,7,12,7),Margin=new(0,3,7,3),Background=primary?Apricot:Brushes.White,Foreground=Ink,BorderBrush=Color("#D4CEC4")};b.Click+=(_,_)=>fn();p.Children.Add(b);return b;}
    public static void Error(Exception e)=>MessageBox.Show(e is UserError?e.Message:MailService.Explain(e),"호두의 항공 우편");
    public static void Pick(MateApp app){var d=new Microsoft.Win32.OpenFileDialog{Multiselect=true,Title="호두에게 맡길 파일"};if(d.ShowDialog()==true)app.OpenBag(d.FileNames);}
}
