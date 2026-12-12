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
    public HoduMotion Motion {get;}
    Point? pressed; Point? lastStroke; double strokeLength;  bool wasFull; DateTime? goalNotice,workNotice;TimeSpan? lastWork;
    readonly DispatcherTimer visibilityMonitor=new(){Interval=TimeSpan.FromSeconds(2)};
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr GetShellWindow();
    [System.Runtime.InteropServices.DllImport("user32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)] static extern int GetClassName(IntPtr h,System.Text.StringBuilder name,int n);
    void Fullscreen(){
        bool hide=false;var h=GetForegroundWindow();
        if(app.Pref.HideFullscreen&&h!=IntPtr.Zero&&h!=GetShellWindow()&&GetWindowRect(h,out var r)){
            var name=new System.Text.StringBuilder(128);GetClassName(h,name,128);
            var b=Forms.Screen.FromHandle(h).Bounds;
            hide=name.ToString() is not ("WorkerW" or "Progman")&&r.left<=b.Left&&r.right>=b.Right&&r.top<=b.Top&&r.bottom>=b.Bottom&&Forms.Screen.FromHandle(new WindowInteropHelper(this).Handle).Bounds==b;
        }
        if(hide&&IsVisible){wasFull=true;Hide();}else if(!hide&&wasFull){wasFull=false;Show();}
    }
    public Pet(){
        Title="0km MATE · 호두";WindowStyle=WindowStyle.None;AllowsTransparency=true;Background=Brushes.Transparent;Topmost=true;ShowInTaskbar=false;ResizeMode=ResizeMode.NoResize;SizeToContent=SizeToContent.Height;AllowDrop=true;Content=column;
        var bitmap=new BitmapImage(new Uri("pack://application:,,,/hodu-approved.png"));bitmap.Freeze();
        Image Layer(string? clip=null){var i=new Image{Source=bitmap,Width=100,Height=100,Stretch=Stretch.Uniform};if(clip!=null)i.Clip=Geometry.Parse(clip);return i;}
        original=Layer();mouth=Layer("M41,35.5 L54.5,37 55,39.7 48.6,38.9 43,39.6 40,38 Z");bag=Layer("M55.1,69.3 L69.4,64.8 72.7,72.2 74.3,80.6 69.5,84.7 60,82.3 56,75.5 Z");
        stage.Children.Add(new System.Windows.Shapes.Ellipse{Width=51,Height=5,Fill=Ui.Color("#40232329"),Margin=new(0,0,0,5),VerticalAlignment=VerticalAlignment.Bottom});
        Motion=new(original,bitmap,app.Pref,()=>app.Pref.Focus.HasValue||app.Pair?.Focusing==true);stage.Children.Add(original);stage.Children.Add(paper);stage.Children.Add(mouth);stage.Children.Add(bag);paper.RenderTransform=move;
        stage.RenderTransformOrigin=new Point(.5,.85);stage.RenderTransform=tilt;view.Child=stage;column.Children.Add(view);strip.Child=label;column.Children.Add(strip);strip.Cursor=Cursors.Hand;strip.ToolTip="클릭하여 파일 가방 열기 · 오른쪽 클릭하여 설정";
        strip.MouseLeftButtonUp+=(_,_)=>{if(folded)Fold();else app.OpenBag();};
        view.MouseLeftButtonDown+=(_,e)=>{pressed=e.GetPosition(view);};
        view.MouseMove+=(_,e)=>{var pos=e.GetPosition(view);
            if(pressed is Point start&&e.LeftButton==MouseButtonState.Pressed&&(pos-start).Length>SystemParameters.MinimumHorizontalDragDistance){
                pressed=null;DragMove();app.Pref.Anchor="free";RecordPosition();if(app.Pref.SnapEdges)Snap();app.Save();return;}
            if(e.LeftButton!=MouseButtonState.Pressed){
                var x=pos.X/view.ActualWidth;var y=pos.Y/view.ActualHeight;
                if(y>.12&&y<.48&&x>.22&&x<.78){if(lastStroke.HasValue)strokeLength+=(pos-lastStroke.Value).Length;lastStroke=pos;
                    if(strokeLength>35){Motion.Look(x,true);strokeLength=0;}else Motion.Look(x);}
            }};
        view.MouseLeave+=(_,_)=>{lastStroke=null;strokeLength=0;};
        view.MouseLeftButtonUp+=(_,_)=>{if(pressed.HasValue){pressed=null;OpenMenu();}};
        var menu=new ContextMenu();
        void Item(string s,Action f){var i=new MenuItem{Header=s};i.Click+=(_,_)=>f();menu.Items.Add(i);}
        Item("크기 조절",()=>app.Settings(1));Item("위치 변경",()=>app.Settings(1));Item("움직임 설정",()=>app.Settings(1));
        var top=new MenuItem{Header="항상 위에 표시",IsCheckable=true};menu.Opened+=(_,_)=>top.IsChecked=app.Pref.AlwaysTop;
        top.Click+=(_,_)=>{app.Pref.AlwaysTop=top.IsChecked;Refresh();app.Save();};menu.Items.Add(top);
        Item("잠시 숨기기",Hide);Item("프로그램 종료",app.ExitApp);ContextMenu=menu;
        var glow=new System.Windows.Shapes.Ellipse{Width=19,Height=5,Margin=new(55,64,0,0),HorizontalAlignment=HorizontalAlignment.Left,VerticalAlignment=VerticalAlignment.Top,Fill=Ui.Apricot,Opacity=.65,Visibility=Visibility.Hidden,IsHitTestVisible=false};stage.Children.Add(glow);
        DragOver+=(_,e)=>{bool valid=e.Data.GetDataPresent(DataFormats.FileDrop,false);glow.Visibility=valid?Visibility.Visible:Visibility.Hidden;
            if(valid)Motion.Look(Math.Clamp(e.GetPosition(stage).X/100,0,1));e.Effects=valid?DragDropEffects.Copy:DragDropEffects.None;e.Handled=true;};
        DragLeave+=(_,_)=>glow.Visibility=Visibility.Hidden;
        Drop+=(_,e)=>{glow.Visibility=Visibility.Hidden;e.Handled=true;if(e.Data.GetData(DataFormats.FileDrop,false) is string[] files&&files.Length>0)app.Give(files,e.GetPosition(stage));};
        dragProbe.Tick+=(_,_)=>Probe();IsVisibleChanged+=(_,_)=>{if(IsVisible)dragProbe.Start();else dragProbe.Stop();};Closed+=(_,_)=>dragProbe.Stop();
        visibilityMonitor.Tick+=(_,_)=>Fullscreen();ContentRendered+=(_,_)=>{Clamp();if(!app.Pref.Onboarded){app.Pref.Onboarded=true;app.Save();Dispatcher.BeginInvoke(()=>app.Settings(4));}};
        IsVisibleChanged+=(_,_)=>Motion.Enable(IsVisible&&!folded);Closed+=(_,_)=>visibilityMonitor.Stop();
        SystemEvents.DisplaySettingsChanged+=DisplayChanged;DpiChanged+=(_,_)=>Dispatcher.BeginInvoke(Clamp);
        Closed+=(_,_)=>{minute.Stop();SystemEvents.DisplaySettingsChanged-=DisplayChanged;};minute.Tick+=(_,_)=>Refresh();IsVisibleChanged+=(_,_)=>{if(IsVisible&&!folded)minute.Start();else minute.Stop();};Refresh();
    }
    [System.Runtime.InteropServices.DllImport("user32.dll")]static extern short GetAsyncKeyState(int key);
    readonly DispatcherTimer dragProbe=new(){Interval=TimeSpan.FromMilliseconds(120)};
    readonly Brush dragSurface=Ui.Color("#01000000");
    void Probe(){
        bool pressed=(GetAsyncKeyState(1)&0x8000)!=0;
        var brush=pressed||!app.Pref.ClickThrough?dragSurface:Brushes.Transparent;
        if(!ReferenceEquals(Background,brush))Background=brush;
    }
    void DisplayChanged(object? s,EventArgs e)=>Dispatcher.BeginInvoke(Clamp);
    public void RecordPosition(){if(GetWindowRect(new WindowInteropHelper(this).Handle,out var r)){app.Pref.X=r.left;app.Pref.Y=r.top;}}
    void Clamp(){
        var screen=app.Pref.X is int x && app.Pref.Y is int y?Forms.Screen.FromPoint(new(x,y)):Forms.Screen.PrimaryScreen!;
        var a=screen.WorkingArea;var dpi=VisualTreeHelper.GetDpi(this);var w=(int)Math.Ceiling(ActualWidth*dpi.DpiScaleX);var h=(int)Math.Ceiling(ActualHeight*dpi.DpiScaleY);
        int left=Math.Clamp(app.Pref.X??a.Right-w-28,a.Left,Math.Max(a.Left,a.Right-w));int top=Math.Clamp(app.Pref.Y??a.Bottom-h-16,a.Top,Math.Max(a.Top,a.Bottom-h));
        if(app.Pref.Anchor is "left" or "right"){left=Math.Clamp(app.Pref.Anchor=="left"?a.Left+16:a.Right-w-16,a.Left,Math.Max(a.Left,a.Right-w));top=Math.Max(a.Top,a.Bottom-h-16);}
        SetWindowPos(new WindowInteropHelper(this).Handle,IntPtr.Zero,left,top,0,0,0x15);
    }
    void OpenMenu(){
        var menu=new ContextMenu{Background=Ui.Color("#F7F3F0EA"),Foreground=Ui.Ink,Padding=new(8),MinWidth=154,FontSize=14,PlacementTarget=view,Placement=System.Windows.Controls.Primitives.PlacementMode.Left};
        void Entry(string title,Action action){var item=new MenuItem{Header=title,Padding=new(12,6,12,6)};item.Click+=(_,_)=>action();menu.Items.Add(item);}
        Entry("홈",app.Settings);Entry("호두에게 파일 주기",()=>Ui.Pick(app));Entry("0km AI로 작성",()=>Ui.Pick(app,true));
        Entry("예제로 바로 체험",()=>app.WriteForm(null));Entry("가방 · 기록",()=>app.Settings(7));Entry("호두 · 집중",()=>app.Settings(1));Entry("설정",()=>app.Settings(0));
        menu.Opened+=(_,_)=>menu.BeginAnimation(OpacityProperty,new DoubleAnimation(.75,1,TimeSpan.FromMilliseconds(120)));
        var area=Forms.Screen.FromHandle(new WindowInteropHelper(this).Handle).WorkingArea;
        if(GetWindowRect(new WindowInteropHelper(this).Handle,out var rect)&&rect.left-area.Left<200)menu.Placement=System.Windows.Controls.Primitives.PlacementMode.Right;
        menu.IsOpen=true;
    }
    public void Place(bool right){app.Pref.Anchor=right?"right":"left";var a=Forms.Screen.FromHandle(new WindowInteropHelper(this).Handle).WorkingArea;
        var dpi=VisualTreeHelper.GetDpi(this);app.Pref.X=right?a.Right-(int)(ActualWidth*dpi.DpiScaleX)-16:a.Left+16;app.Pref.Y=a.Bottom-(int)(ActualHeight*dpi.DpiScaleY)-16;Clamp();RecordPosition();app.Save();}
    void Snap(){var a=Forms.Screen.FromHandle(new WindowInteropHelper(this).Handle).WorkingArea;
        if(GetWindowRect(new WindowInteropHelper(this).Handle,out var r)){if(Math.Abs(r.left-a.Left)<20)app.Pref.X=a.Left;if(Math.Abs(r.right-a.Right)<20)app.Pref.X=a.Right-(r.right-r.left);if(Math.Abs(r.bottom-a.Bottom)<20)app.Pref.Y=a.Bottom-(r.bottom-r.top);if(Math.Abs(r.top-a.Top)<20)app.Pref.Y=a.Top;}Clamp();}
    public void SetScale(double percent){app.Pref.Size=Math.Clamp(percent,50,150)*1.82;Refresh();UpdateLayout();Clamp();}
    void Resize(int delta){app.Pref.Size=Math.Clamp(app.Pref.Size+delta,91,273);app.Save();Refresh();UpdateLayout();Clamp();}
    void Fold(){folded=!folded;Refresh();if(folded)minute.Stop();else minute.Start();UpdateLayout();Clamp();}
    public void Restore(){Show();if(folded)Fold();Clamp();Activate();}
    public void Refresh(){
        view.Visibility=folded?Visibility.Collapsed:Visibility.Visible;Width=folded?55:app.Pref.Size;view.Height=app.Pref.Size;
        var p=app.Pref;Topmost=p.AlwaysTop;Motion.Enable(IsVisible&&!folded&&paper.Visibility!=Visibility.Visible);if(p.HideFullscreen)visibilityMonitor.Start();else{visibilityMonitor.Stop();if(wasFull){wasFull=false;Show();}}
        var now=DateTime.Now;var remaining=now.Date.AddMinutes(p.End)-now;
        string study=app.Pair?.StudyLine??(p.Focus.HasValue?"집중 "+(int)(DateTimeOffset.Now-p.Focus.Value).TotalMinutes+"분":"공부 대기");
        if(p.Mode=="공부"&&p.Focus.HasValue&&Workday.TodayFocus(p,DateTimeOffset.Now)>=p.Goal*60&&goalNotice!=now.Date){goalNotice=now.Date;strip.ToolTip="오늘 집중 목표를 달성했어요!";Motion.Celebrate();}
        if(p.Mode=="업무"&&remaining.TotalSeconds<=0&&lastWork?.TotalSeconds>0&&workNotice!=now.Date){workNotice=now.Date;strip.ToolTip="퇴근 시간이에요.";Motion.Celebrate();}
        lastWork=remaining;
        if(p.Pomodoro&&p.Focus.HasValue){var left=TimeSpan.FromMinutes(25)-(DateTimeOffset.Now-p.Focus.Value);
            if(left.TotalSeconds<=0){p.FocusSeconds=Workday.TodayFocus(p,p.Focus.Value.AddMinutes(25));p.FocusDay=DateTime.Now.ToString("yyyy-MM-dd");p.Focus=null;p.Pomodoro=false;app.Save();Motion.Cue("happy");study="집중 25분 완료";}
            else study="집중 "+left.ToString(@"mm\:ss");}
        strip.Visibility=!folded&&p.Mode=="일반"?Visibility.Collapsed:Visibility.Visible;
        label.Text=folded?"호두":p.Mode=="일반"?"호두  ·  가방":(p.Mode=="업무"?(remaining.TotalSeconds>0?"퇴근까지 "+remaining.ToString(@"hh\:mm\:ss"):"오늘 업무 종료"):study)+"  ·  가방";
    }
    public async Task Animate(bool flight,bool zipped=false,Point? origin=null){
        int id=++serial;Motion.Enable(false);paper.Visibility=Visibility.Hidden;if(app.Pref.Still||app.Pref.Motion=="끄기"||!IsVisible||folded)return;
        paper.Width=flight?15:13;paper.Height=flight?12:9;paper.Background=zipped?Ui.Apricot:Brushes.White;
        paper.BorderThickness=new(flight?0:1);paper.Background=flight?Brushes.Transparent:zipped?Ui.Apricot:Brushes.White;
        var zipLine=new TextBlock{Text="⌁ ZIP",FontSize=4,HorizontalAlignment=HorizontalAlignment.Center};
        if(flight){
            var wings=new Grid();wings.Children.Add(new System.Windows.Shapes.Path{Data=Geometry.Parse("M0,0 L15,5 5,7 Z"),Fill=Brushes.White});
            wings.Children.Add(new System.Windows.Shapes.Path{Data=Geometry.Parse("M1,12 L15,5 5,7 Z"),Fill=Ui.Apricot});paper.Child=wings;
        }else paper.Child=zipped?zipLine:new TextBlock{Text="≡",FontSize=5,HorizontalAlignment=HorizontalAlignment.Center};paper.Visibility=Visibility.Visible;
        var from=origin??new Point(8,22);
        var watch=System.Diagnostics.Stopwatch.StartNew();
        while(id==serial&&IsVisible){double t=watch.Elapsed.TotalSeconds;double x,y;
            if(flight){double u=Math.Min(1,t/1.25);x=64-75*u;y=68-55*u-10*Math.Sin(Math.PI*u);if(u>=1)break;}
            else if(t<.62){double u=t/.62;x=from.X+(48-from.X)*u;y=from.Y+(39-from.Y)*u-3*Math.Sin(Math.PI*u);}else if(t<1){x=48;y=39;}else if(t<1.7){double u=(t-1)/.7;x=48+16.6*u;y=39+25.5*u-7*Math.Sin(u*Math.PI);}else{double u=Math.Min(1,(t-1.7)/.42);x=64.6;y=64.5+12*u;if(u>=1)break;}
            tilt.Angle=flight?-Math.Sin(Math.Min(1,t/1.25)*Math.PI):1.5*Math.Sin(t*3);if(zipped&&t>1.5)zipLine.Text="━━ ZIP";move.X=x-6;move.Y=y-4;await Task.Delay(25);
        }
        if(id==serial){paper.Visibility=Visibility.Hidden;tilt.Angle=0;Motion.Enable(IsVisible&&!folded);if(flight){Motion.Cue("happy");if(app.Pref.Sound)System.Media.SystemSounds.Asterisk.Play();}}
    }
}
