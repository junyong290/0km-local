using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media.Imaging;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using Forms=System.Windows.Forms;
using Microsoft.Win32;
namespace Hodu;
public sealed class Pet : Window {
    readonly MateApp app=MateApp.Current;
    readonly StackPanel column=new();
    readonly Grid stage=new(){Width=100,Height=100};
    readonly TextBlock label=new(){FontSize=12,Foreground=Brushes.White};
    readonly Viewbox view=new();readonly Border strip=new(){Background=Ui.Ink,CornerRadius=new(12),Padding=new(10,5,10,5),HorizontalAlignment=HorizontalAlignment.Center};
    readonly DispatcherTimer minute=new(){Interval=TimeSpan.FromSeconds(1)};
    readonly Image original,mouth,bag;
    readonly Border paper=new(){Height=10,Width=15,Background=Brushes.White,BorderBrush=Ui.Apricot,BorderThickness=new(1),CornerRadius=new(1),HorizontalAlignment=HorizontalAlignment.Left,VerticalAlignment=VerticalAlignment.Top,Visibility=Visibility.Hidden};
    readonly TranslateTransform move=new(); readonly RotateTransform tilt=new();int serial;bool folded;
    [System.Runtime.InteropServices.DllImport("user32.dll")]static extern bool SetWindowPos(IntPtr h,IntPtr a,int x,int y,int w,int height,uint flags);
    [System.Runtime.InteropServices.DllImport("user32.dll")]static extern bool GetWindowRect(IntPtr h,out RECT r);
    struct RECT{public int left,top,right,bottom;}
    public Pet(){
        Title="0km MATE · 호두";WindowStyle=WindowStyle.None;AllowsTransparency=true;Background=Brushes.Transparent;Topmost=true;ShowInTaskbar=false;ResizeMode=ResizeMode.NoResize;SizeToContent=SizeToContent.Height;AllowDrop=true;Content=column;
        var bitmap=new BitmapImage(new Uri("pack://application:,,,/hodu-approved.png"));bitmap.Freeze();
        Image Layer(string? clip=null){var i=new Image{Source=bitmap,Width=100,Height=100,Stretch=Stretch.Uniform};if(clip!=null)i.Clip=Geometry.Parse(clip);return i;}
        original=Layer();mouth=Layer("M41,35.5 L54.5,37 55,39.7 48.6,38.9 43,39.6 40,38 Z");bag=Layer("M55.1,69.3 L69.4,64.8 72.7,72.2 74.3,80.6 69.5,84.7 60,82.3 56,75.5 Z");
        stage.Children.Add(new System.Windows.Shapes.Ellipse{Width=51,Height=5,Fill=Ui.Color("#40232329"),Margin=new(0,0,0,5),VerticalAlignment=VerticalAlignment.Bottom});
        stage.Children.Add(original);stage.Children.Add(paper);stage.Children.Add(mouth);stage.Children.Add(bag);paper.RenderTransform=move;
        stage.RenderTransformOrigin=new Point(.5,.85);stage.RenderTransform=tilt;view.Child=stage;column.Children.Add(view);strip.Child=label;column.Children.Add(strip);strip.Cursor=Cursors.Hand;strip.ToolTip="클릭하여 파일 가방 열기 · 오른쪽 클릭하여 설정";
        strip.MouseLeftButtonUp+=(_,_)=>{if(folded)Fold();else app.OpenBag();};
        view.MouseLeftButtonDown+=(_,e)=>{if(e.ClickCount==2){app.OpenBag();return;}DragMove();RecordPosition();app.Save();};
        var menu=new ContextMenu();
        void Item(string s,Action f){var i=new MenuItem{Header=s};i.Click+=(_,_)=>f();menu.Items.Add(i);}
        Item("파일 선택…",()=>Ui.Pick(app));Item("공부 · 업무 · 메일 설정",app.Settings);Item("접기 / 펼치기",Fold);Item("크게",()=>Resize(20));Item("작게",()=>Resize(-20));Item("잠깐 숨기기",Hide);Item("종료",app.ExitApp);ContextMenu=menu;
        DragOver+=(_,e)=>{e.Effects=e.Data.GetDataPresent(DataFormats.FileDrop)?DragDropEffects.Copy:DragDropEffects.None;e.Handled=true;};
        Drop+=(_,e)=>{if(e.Data.GetData(DataFormats.FileDrop) is string[] files)app.OpenBag(files);else MessageBox.Show("파일을 PC에 저장한 뒤 탐색기에서 놓아 주세요.");};
        dragProbe.Tick+=(_,_)=>Probe();IsVisibleChanged+=(_,_)=>{if(IsVisible)dragProbe.Start();else dragProbe.Stop();};Closed+=(_,_)=>dragProbe.Stop();
        ContentRendered+=(_,_)=>Clamp();SystemEvents.DisplaySettingsChanged+=DisplayChanged;DpiChanged+=(_,_)=>Dispatcher.BeginInvoke(Clamp);
        Closed+=(_,_)=>{minute.Stop();SystemEvents.DisplaySettingsChanged-=DisplayChanged;};minute.Tick+=(_,_)=>Refresh();IsVisibleChanged+=(_,_)=>{if(IsVisible&&!folded)minute.Start();else minute.Stop();};Refresh();
    }
    [System.Runtime.InteropServices.DllImport("user32.dll")]static extern short GetAsyncKeyState(int key);
    readonly DispatcherTimer dragProbe=new(){Interval=TimeSpan.FromMilliseconds(120)};
    readonly Brush dragSurface=Ui.Color("#01000000");
    void Probe(){
        bool pressed=(GetAsyncKeyState(1)&0x8000)!=0;
        var brush=pressed?dragSurface:Brushes.Transparent;
        if(!ReferenceEquals(Background,brush))Background=brush;
    }
    void DisplayChanged(object? s,EventArgs e)=>Dispatcher.BeginInvoke(Clamp);
    public void RecordPosition(){if(GetWindowRect(new WindowInteropHelper(this).Handle,out var r)){app.Pref.X=r.left;app.Pref.Y=r.top;}}
    void Clamp(){
        var screen=app.Pref.X is int x && app.Pref.Y is int y?Forms.Screen.FromPoint(new(x,y)):Forms.Screen.PrimaryScreen!;
        var a=screen.WorkingArea;var dpi=VisualTreeHelper.GetDpi(this);var w=(int)Math.Ceiling(ActualWidth*dpi.DpiScaleX);var h=(int)Math.Ceiling(ActualHeight*dpi.DpiScaleY);
        int left=Math.Clamp(app.Pref.X??a.Right-w-28,a.Left,Math.Max(a.Left,a.Right-w));int top=Math.Clamp(app.Pref.Y??a.Bottom-h-16,a.Top,Math.Max(a.Top,a.Bottom-h));
        SetWindowPos(new WindowInteropHelper(this).Handle,IntPtr.Zero,left,top,0,0,0x15);
    }
    void Resize(int delta){app.Pref.Size=Math.Clamp(app.Pref.Size+delta,110,340);app.Save();Refresh();UpdateLayout();Clamp();}
    void Fold(){folded=!folded;Refresh();if(folded)minute.Stop();else minute.Start();UpdateLayout();Clamp();}
    public void Restore(){Show();if(folded)Fold();Clamp();Activate();}
    public void Refresh(){
        view.Visibility=folded?Visibility.Collapsed:Visibility.Visible;Width=folded?55:app.Pref.Size;view.Height=app.Pref.Size;
        var p=app.Pref;var now=DateTime.Now;var remaining=now.Date.AddMinutes(p.End)-now;
        string study=app.Pair?.StudyLine??(p.Focus.HasValue?"집중 "+(int)(DateTimeOffset.Now-p.Focus.Value).TotalMinutes+"분":"공부 대기");
        label.Text=folded?"🐾":(p.Mode=="업무"?(remaining.TotalSeconds>0?"퇴근까지 "+remaining.ToString(@"hh\:mm\:ss"):"오늘 업무 종료"):study)+"  ·  가방";
    }
    public async Task Animate(bool flight,bool zipped=false){
        int id=++serial;if(app.Pref.Still||!IsVisible||folded)return;
        paper.Width=flight?15:13;paper.Height=flight?12:9;paper.Background=zipped?Ui.Apricot:Brushes.White;
        paper.BorderThickness=new(flight?0:1);paper.Background=flight?Brushes.Transparent:zipped?Ui.Apricot:Brushes.White;
        var zipLine=new TextBlock{Text="⌁ ZIP",FontSize=4,HorizontalAlignment=HorizontalAlignment.Center};
        if(flight){
            var wings=new Grid();wings.Children.Add(new System.Windows.Shapes.Path{Data=Geometry.Parse("M0,0 L15,5 5,7 Z"),Fill=Brushes.White});
            wings.Children.Add(new System.Windows.Shapes.Path{Data=Geometry.Parse("M1,12 L15,5 5,7 Z"),Fill=Ui.Apricot});paper.Child=wings;
        }else paper.Child=zipped?zipLine:new TextBlock{Text="≡",FontSize=5,HorizontalAlignment=HorizontalAlignment.Center};paper.Visibility=Visibility.Visible;
        var watch=System.Diagnostics.Stopwatch.StartNew();
        while(id==serial&&IsVisible){double t=watch.Elapsed.TotalSeconds;double x,y;
            if(flight){double u=Math.Min(1,t/1.25);x=64-75*u;y=68-55*u-10*Math.Sin(Math.PI*u);if(u>=1)break;}
            else if(t<.62){double u=t/.62;x=8+40*u;y=22+17*u;}else if(t<1){x=48;y=39;}else if(t<1.7){double u=(t-1)/.7;x=48+16.6*u;y=39+25.5*u-7*Math.Sin(u*Math.PI);}else{double u=Math.Min(1,(t-1.7)/.42);x=64.6;y=64.5+12*u;if(u>=1)break;}
            tilt.Angle=flight?-Math.Sin(Math.Min(1,t/1.25)*Math.PI):1.5*Math.Sin(t*3);if(zipped&&t>1.5)zipLine.Text="━━ ZIP";move.X=x-6;move.Y=y-4;await Task.Delay(25);
        }
        if(id==serial){paper.Visibility=Visibility.Hidden;tilt.Angle=0;}
    }
}
