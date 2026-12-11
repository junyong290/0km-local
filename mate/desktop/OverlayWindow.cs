using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;
using System.Diagnostics;
namespace Hodu;

public enum PawPhase {Hidden,Approach,Reveal,Holding,Reaching,Snatch,Retreat}
public readonly record struct PawFrame(PawPhase Phase,double Seconds,Point PawContact,Point FileTopLeft,bool FileVisible);
public sealed class OverlayWindow : Window
{
    const double Centre=520,PawSize=270,AnchorX=PawSize*.495,AnchorY=PawSize*.825,CardWidth=176,CardHeight=56;
    readonly Border stackBack=new(){Width=176,Height=56,CornerRadius=new(11),Background=new SolidColorBrush(Color.FromRgb(232,216,193)),Visibility=Visibility.Hidden};
    readonly Border stackFront=new(){Width=176,Height=56,CornerRadius=new(11),Background=new SolidColorBrush(Color.FromRgb(244,234,219)),Visibility=Visibility.Hidden};
    bool bundle;
    readonly Canvas canvas=new(){ClipToBounds=true,IsHitTestVisible=false};
    readonly Image paw=new(){Width=PawSize,Height=PawSize,Visibility=Visibility.Hidden,
        Effect=new DropShadowEffect{Color=Color.FromRgb(60,43,31),BlurRadius=8,ShadowDepth=2,Direction=270,Opacity=.13}};
    readonly Ellipse shadow=new(){Width=150,Height=18,Opacity=0,Effect=new BlurEffect{Radius=10},Fill=new SolidColorBrush(Color.FromRgb(85,58,41))};
    readonly Border preview=new(){Width=CardWidth,Height=CardHeight,CornerRadius=new(11),Background=new SolidColorBrush(Color.FromRgb(255,253,248)),BorderBrush=new SolidColorBrush(Color.FromRgb(230,218,199)),BorderThickness=new(1),Padding=new(10,8,10,8),Visibility=Visibility.Hidden,Effect=new DropShadowEffect{BlurRadius=10,ShadowDepth=3,Opacity=.16}};
    readonly TextBlock fileName=new(){FontSize=11,TextTrimming=TextTrimming.CharacterEllipsis,Foreground=new SolidColorBrush(Color.FromRgb(63,52,43))};
    readonly TextBlock fileMeta=new(){FontSize=9,Margin=new(0,4,0,0),Foreground=new SolidColorBrush(Color.FromRgb(150,114,82))};
    readonly TextBlock fileType=new(){FontSize=9,FontWeight=FontWeights.SemiBold,TextAlignment=TextAlignment.Center,VerticalAlignment=VerticalAlignment.Center,Foreground=new SolidColorBrush(Color.FromRgb(148,90,52))};
    readonly Border status=new(){Width=242,CornerRadius=new(11),Background=new SolidColorBrush(Color.FromArgb(244,255,251,244)),Padding=new(12,9,12,9),Visibility=Visibility.Hidden};
    readonly TextBlock statusText=new(){FontSize=12,TextWrapping=TextWrapping.Wrap,TextAlignment=TextAlignment.Center};
    readonly PawTracking tracking=new();
    readonly SpringAxis reachBlend=new(14);
    readonly ScaleTransform pawScale=new(1,1,AnchorX,AnchorY),fileScale=new(1,1,88,28);
    readonly RotateTransform pawRotation=new(0,AnchorX,AnchorY),fileRotation=new(0,88,28);
    readonly DispatcherTimer timer=new(DispatcherPriority.Render){Interval=TimeSpan.FromMilliseconds(1000.0/60)};
    readonly Stopwatch phaseClock=new(),statusClock=new(),renderClock=Stopwatch.StartNew();

    TaskCompletionSource? completion;
    Point captureStart,captureTarget,fileOrigin,retreatStart,lastCursor;
    double lastTick,revealStartY=-40,retreatAngle,shadowStart,captureAngle;bool soundPlayed,dragActive,reachRequested,deliveryActive;
    public bool AnimationsEnabled {get;set;}=true;
    public PawPhase Phase {get;private set;}=PawPhase.Hidden;
    public Point PawContact {get;private set;}=new(Centre,-40);
    public double PawAngle=>pawRotation.Angle;
    public int LoadedPawImages=>1;
    public bool AnimationTimerRunning=>timer.IsEnabled;
    public bool IsCommitted=>Phase==PawPhase.Snatch;
    public bool Playing=>Phase is PawPhase.Reveal or PawPhase.Holding or PawPhase.Reaching or PawPhase.Snatch or PawPhase.Retreat;
    public bool PreviewVisible=>preview.Visibility==Visibility.Visible&&preview.Opacity>0;
    public string PreviewLabel=>fileName.Text;
    public Point PreviewTopLeft=>new(Canvas.GetLeft(preview),Canvas.GetTop(preview));
    public Point FileGrip=>new(PreviewTopLeft.X+CardWidth/2,PreviewTopLeft.Y+6);
    public int PreviewIdentity=>System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(preview);
    public double ReachAmount=>reachBlend.Position;
    public double PhaseSeconds=>phaseClock.Elapsed.TotalSeconds;
    public event Action<PawFrame>? FrameUpdated;
    public bool IsVisuallyClear=>paw.Visibility!=Visibility.Visible&&!PreviewVisible&&shadow.Opacity==0&&status.Visibility!=Visibility.Visible;
    public OverlayWindow()
    {
        Title="PawPost 파일을 노리는 고양이";Width=1040;Height=360;WindowStyle=WindowStyle.None;ResizeMode=ResizeMode.NoResize;
        AllowsTransparency=true;Background=Brushes.Transparent;ShowInTaskbar=false;Topmost=true;ShowActivated=false;IsHitTestVisible=false;
        SourceInitialized+=(_,_)=>NativeWindow.Configure(this,true);Content=canvas;
        paw.Source=Load(MateApp.Asset("paw-dorsal.png"));
        RenderOptions.SetBitmapScalingMode(paw,BitmapScalingMode.HighQuality);
        var pawTransform=new TransformGroup();pawTransform.Children.Add(pawScale);pawTransform.Children.Add(pawRotation);paw.RenderTransform=pawTransform;
        var fileTransform=new TransformGroup();fileTransform.Children.Add(fileScale);fileTransform.Children.Add(fileRotation);preview.RenderTransform=fileTransform;
        canvas.Children.Add(shadow);Canvas.SetLeft(shadow,Centre-75);Canvas.SetTop(shadow,-12);
        var layout=new Grid();layout.ColumnDefinitions.Add(new(){Width=new GridLength(36)});layout.ColumnDefinitions.Add(new(){Width=new GridLength(1,GridUnitType.Star)});
        var badge=new Border{Width=29,Height=34,CornerRadius=new(5),Background=new SolidColorBrush(Color.FromRgb(242,228,210)),Child=fileType,HorizontalAlignment=HorizontalAlignment.Left};layout.Children.Add(badge);
        var labels=new StackPanel{VerticalAlignment=VerticalAlignment.Center};labels.Children.Add(fileName);labels.Children.Add(fileMeta);Grid.SetColumn(labels,1);layout.Children.Add(labels);preview.Child=layout;
        canvas.Children.Add(stackBack);canvas.Children.Add(stackFront);canvas.Children.Add(preview);canvas.Children.Add(paw);
        status.Child=statusText;canvas.Children.Add(status);Canvas.SetLeft(status,Centre-121);Canvas.SetTop(status,288);

        timer.Tick+=Tick;Closed+=(_,_)=>{timer.Stop();};
    }
    public static BitmapImage Load(string path,int decodeWidth=640){var b=new BitmapImage();b.BeginInit();b.CacheOption=BitmapCacheOption.OnLoad;b.DecodePixelWidth=decodeWidth;b.UriSource=new Uri(System.IO.Path.GetFullPath(path));b.EndInit();b.Freeze();return b;}
    public void Position(){Left=SystemParameters.WorkArea.Left+(SystemParameters.WorkArea.Width-Width)/2;Top=SystemParameters.WorkArea.Top;}
    static double Smooth(double x){x=Math.Clamp(x,0,1);return x*x*(3-2*x);}
    static double RevealEase(double t){double x=Math.Clamp(t,0,1)-1;return 1+1.65*x*x*x+.65*x*x;}
    static double Mix(double a,double b,double t)=>a+(b-a)*t;
    void Start(PawPhase phase){Phase=phase;phaseClock.Restart();lastTick=renderClock.Elapsed.TotalSeconds;timer.Interval=TimeSpan.FromMilliseconds(1000.0/60);timer.Start();}
    void DrawPose(double x,double y,double angle=0,double sx=1,double sy=1)
    {
        PawContact=new(x,y);Canvas.SetLeft(paw,x-AnchorX);Canvas.SetTop(paw,y-AnchorY);
        pawScale.ScaleX=sx;pawScale.ScaleY=sy;pawRotation.Angle=angle;paw.Visibility=Visibility.Visible;Canvas.SetLeft(shadow,x-75);
    }
    public void BeginDrag(string[] files)
    {
        if(IsCommitted)return;if(Phase==PawPhase.Retreat)ResetVisual(false);
        dragActive=true;bundle=files.Length>1||Directory.Exists(files[0]);string name=System.IO.Path.GetFileName(files[0]);
        fileName.Text=files.Length>1?$"{name} 외 {files.Length-1}개":name;
        string extension=System.IO.Path.GetExtension(name).TrimStart('.').ToUpperInvariant();fileType.Text=files.Length>1||Directory.Exists(files[0])?"ZIP":extension.Length is >0 and <=5?extension:"FILE";
        fileMeta.Text="조금만 기다려 주세요";preview.Visibility=Visibility.Visible;preview.Opacity=1;
        fileScale.ScaleX=fileScale.ScaleY=1;fileRotation.Angle=0;
    }
    public void UpdateDrag(Point cursor)
    {
        if(!dragActive||IsCommitted)return;lastCursor=cursor;
        Canvas.SetLeft(preview,Math.Clamp(cursor.X-78,12,Width-CardWidth-12));Canvas.SetTop(preview,Math.Clamp(cursor.Y+20,12,Height-CardHeight-12));
        tracking.Aim(FileGrip.X,FileGrip.Y);preview.Visibility=Visibility.Visible;preview.Opacity=1;DrawBundle(0);
    }
    void DrawBundle(double gather)
    {
        stackBack.Visibility=stackFront.Visibility=bundle&&PreviewVisible?Visibility.Visible:Visibility.Hidden;
        double spread=1-Math.Clamp(gather,0,1);
        Canvas.SetLeft(stackBack,PreviewTopLeft.X+9*spread);Canvas.SetTop(stackBack,PreviewTopLeft.Y+9*spread);
        Canvas.SetLeft(stackFront,PreviewTopLeft.X+4*spread);Canvas.SetTop(stackFront,PreviewTopLeft.Y+4*spread);
        stackBack.Opacity=stackFront.Opacity=preview.Opacity;
    }
    public void Approach(double proximity,double dwellProgress)
    {
        if(Playing)return;if(!AnimationsEnabled){shadow.Opacity=0;return;}Phase=PawPhase.Approach;
        shadow.Opacity=.025+Math.Clamp(proximity,0,1)*.07+Smooth(dwellProgress)*.07;
        Canvas.SetLeft(shadow,Mix(Centre,tracking.TargetX,.45)-75);paw.Visibility=Visibility.Hidden;
    }
    public void Reveal()
    {
        if(Phase is PawPhase.Reveal or PawPhase.Holding or PawPhase.Reaching or PawPhase.Snatch)return;
        status.Visibility=Visibility.Hidden;statusClock.Reset();revealStartY=paw.Visibility==Visibility.Visible?PawContact.Y:-40;
        if(!AnimationsEnabled){Phase=PawPhase.Holding;fileMeta.Text="놓으면 가져갈게요";paw.Visibility=Visibility.Hidden;shadow.Opacity=0;timer.Stop();return;}
        shadow.Opacity=.17;fileMeta.Text="놓으면 가져갈게요";DrawPose(tracking.X,revealStartY);Start(PawPhase.Reveal);
    }
    public void SetReaching(bool value)
    {
        reachRequested=value;
        if(Phase is PawPhase.Holding or PawPhase.Reaching){var next=value?PawPhase.Reaching:PawPhase.Holding;if(Phase!=next){if(AnimationsEnabled)Start(next);else Phase=next;}}
        if(Playing&&!IsCommitted)fileMeta.Text=value?"조금만 가까이 와요":"놓으면 가져갈게요";
    }
    public void CancelHover()
    {
        if(IsCommitted)return;if(!AnimationsEnabled){ResetVisual(false);return;}dragActive=false;preview.Visibility=stackBack.Visibility=stackFront.Visibility=Visibility.Hidden;reachRequested=false;
        if(Phase is PawPhase.Hidden or PawPhase.Retreat)return;
        retreatStart=PawContact;retreatAngle=PawAngle;shadowStart=shadow.Opacity;Start(PawPhase.Retreat);
    }
    public Task Snatch(string name,int count,Point dropPoint)
    {
        if(IsCommitted)return completion?.Task??Task.CompletedTask;
        if(!AnimationsEnabled){ResetVisual(false);return Task.CompletedTask;}
        if(!dragActive)BeginDrag(Enumerable.Repeat(name,count).ToArray());
        UpdateDrag(dropPoint);completion=new();captureStart=PawContact;captureTarget=FileGrip;captureAngle=PawAngle;
        // Keep the exact same card, label and position from DragOver. No hide/recreate on Drop.
        fileOrigin=PreviewTopLeft;reachRequested=false;fileMeta.Text=count>1?"한 꾸러미로 모으는 중":"가져가는 중";soundPlayed=false;Start(PawPhase.Snatch);return completion.Task;
    }
    public async Task PlayPreview()
    {
        if(!AnimationsEnabled){Status("애니메이션이 꺼져 있어요. 파일 전송과 미리보기 카드는 계속 사용할 수 있어요.",JobState.Prepared);return;}
        ResetVisual();BeginDrag(["미리보기 파일.pdf"]);var point=new Point(Centre,66);
        for(int i=0;i<25;i++){UpdateDrag(point);Approach(1,i/25.0);await Task.Delay(40);}Reveal();await Task.Delay(670);
        var session=new CatDragSession();session.Observe(true,0,66,0);session.Observe(true,0,66,1);
        async Task Sweep(Point target,double seconds)
        {
            Point start=point;var clock=Stopwatch.StartNew();
            while(clock.Elapsed.TotalSeconds<seconds){double k=Smooth(clock.Elapsed.TotalSeconds/seconds);point=new(Mix(start.X,target.X,k),Mix(start.Y,target.Y,k));UpdateDrag(point);session.Observe(true,point.X-Centre,point.Y,2+clock.Elapsed.TotalSeconds);SetReaching(session.Mode==CatDragMode.Reaching);await Task.Delay(33);}
            point=target;UpdateDrag(point);session.Observe(true,point.X-Centre,point.Y,10);SetReaching(session.Mode==CatDragMode.Reaching);
        }
        await Sweep(new(Centre+360,110),.8);await Sweep(new(Centre+415,125),.6);await Task.Delay(650);
        await Sweep(new(Centre-360,96),1.25);await Sweep(new(Centre-415,120),.6);await Task.Delay(650);
        await Sweep(new(Centre+40,78),1.1);await Task.Delay(180);await Snatch("미리보기 파일.pdf",1,point);
    }
    void Tick(object? sender,EventArgs e)
    {
        double now=renderClock.Elapsed.TotalSeconds,dt=now-lastTick;lastTick=now;double t=phaseClock.Elapsed.TotalSeconds;var drawnPhase=Phase;reachBlend.Step(reachRequested?1:0,dt);
        switch(Phase)
        {
            case PawPhase.Hidden when deliveryActive&&AnimationsEnabled:
                // Reuse the same fur asset. A tiny waiting gesture never implies SMTP success.
                double pulse=renderClock.Elapsed.TotalSeconds;
                DrawPose(Centre+Math.Sin(pulse*1.4)*3,16+Math.Sin(pulse*2.2)*2,Math.Sin(pulse*1.7)*1.1,1+.006*Math.Sin(pulse*3),1-.008*Math.Sin(pulse*3));
                shadow.Opacity=.07;break;
            case PawPhase.Reveal:
                tracking.Step(dt);DrawPose(tracking.X,Mix(revealStartY,tracking.Y,RevealEase(t/.62)),tracking.Angle);
                if(t>=.62)Start(reachRequested?PawPhase.Reaching:PawPhase.Holding);break;
            case PawPhase.Holding:
            case PawPhase.Reaching:
                tracking.Step(dt);double b=Math.Clamp(reachBlend.Position,0,1);
                DrawPose(tracking.X,tracking.Y+Math.Sin(t*3.3)*1.4+b*2,tracking.Angle+Math.Sin(t*2.1)*.45,1+.009*Math.Sin(t*5.2),1-.012*Math.Sin(t*5.2));break;
            case PawPhase.Snatch:
                double reach=Smooth(t/.20),lift=Smooth((t-.42)/.68);
                double contactX=Mix(captureStart.X,captureTarget.X,reach),contactY=Mix(captureStart.Y,captureTarget.Y,reach);
                double bounce=t>.20&&t<.44?4.6*Math.Sin((t-.20)/.24*Math.PI)*Math.Exp(-2*(t-.20)):0;
                double grip=Math.Sin(Math.PI*Math.Clamp((t-.20)/.32,0,1));
                double px=Mix(contactX,Mix(contactX,Centre,.10),lift),py=Mix(contactY,-70,lift)+bounce;
                DrawPose(px,py,Mix(captureAngle,-2.5,lift),1+.025*grip,1-.035*grip);
                // It remains stationary until contact, then the card and paw share displacement.
                Canvas.SetLeft(preview,fileOrigin.X+(t<.20?0:px-captureTarget.X));Canvas.SetTop(preview,fileOrigin.Y+(t<.20?0:py-captureTarget.Y));
                fileScale.ScaleX=fileScale.ScaleY=1-.025*grip;fileRotation.Angle=-5*lift;preview.Opacity=1-Smooth((t-1.02)/.08);
                shadow.Opacity=.17*(1-lift);
                if(t>=.21&&!soundPlayed){soundPlayed=true;if(MateApp.Current.Pref.Sound)try{System.Media.SystemSounds.Asterisk.Play();}catch{}}
                if(t>=1.10){ResetVisual(false);completion?.TrySetResult();}break;
            case PawPhase.Retreat:
                double k=Smooth(t/.32);
                if(paw.Visibility==Visibility.Visible)DrawPose(Mix(retreatStart.X,Centre,.06*k),Mix(retreatStart.Y,-70,k),retreatAngle*(1-k));
                shadow.Opacity=shadowStart*(1-k);if(t>=.32)ResetVisual(false);break;
        }
        if(status.Visibility==Visibility.Visible&&statusClock.IsRunning)
        {double elapsed=statusClock.Elapsed.TotalSeconds;status.Opacity=AnimationsEnabled?1-Smooth((elapsed-2.5)/.45):1;if(elapsed>=2.95){status.Visibility=Visibility.Hidden;statusClock.Reset();}}
        DrawBundle(Phase==PawPhase.Snatch?Smooth((t-.16)/.2):0);
        FrameUpdated?.Invoke(new(drawnPhase,t,PawContact,PreviewTopLeft,PreviewVisible));
        if((Phase is PawPhase.Hidden or PawPhase.Approach)&&!statusClock.IsRunning&&!deliveryActive)timer.Stop();
    }
    public void ResetVisual(bool clearStatus=true)
    {
        Phase=PawPhase.Hidden;paw.Visibility=preview.Visibility=stackBack.Visibility=stackFront.Visibility=Visibility.Hidden;shadow.Opacity=0;dragActive=false;reachRequested=false;
        tracking.Reset();reachBlend.Reset(0);PawContact=new(Centre,-40);pawScale.ScaleX=pawScale.ScaleY=1;pawRotation.Angle=0;
        if(clearStatus){deliveryActive=false;status.Visibility=Visibility.Hidden;statusClock.Reset();}if(!statusClock.IsRunning&&!deliveryActive)timer.Stop();
    }
    public void DeliveryProgress(TransferProgress progress)
    {
        if(progress.Phase is TransferPhase.Complete or TransferPhase.Failed){StopDelivery();return;}
        deliveryActive=true;
        string percent=progress.Total is >0?$" · {Math.Clamp(100d*progress.Done/progress.Total.Value,0,100):0}%":"";
        Status(progress.Text+percent,JobState.Sending);
    }
    public void StopDelivery()
    {
        bool wasActive=deliveryActive;deliveryActive=false;
        if(wasActive&&Phase==PawPhase.Hidden){paw.Visibility=Visibility.Hidden;shadow.Opacity=0;}
        if(wasActive&&status.Visibility==Visibility.Visible&&!statusClock.IsRunning)statusClock.Restart();
    }
    public void Status(string message,JobState state)
    {
        if(state is JobState.Sent or JobState.Failed or JobState.Unknown)StopDelivery();
        statusText.Text=message;statusText.Foreground=new SolidColorBrush(state==JobState.Sent?Color.FromRgb(48,116,81):state is JobState.Unknown or JobState.Failed?Color.FromRgb(159,77,42):Color.FromRgb(74,62,53));
        status.Visibility=Visibility.Visible;status.Opacity=1;
        if(state is JobState.Connecting or JobState.Sending)statusClock.Reset();else statusClock.Restart();lastTick=renderClock.Elapsed.TotalSeconds;timer.Interval=TimeSpan.FromMilliseconds(AnimationsEnabled?1000.0/60:250);if(AnimationsEnabled||statusClock.IsRunning)timer.Start();else timer.Stop();
    }
}
