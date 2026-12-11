using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using System.Runtime.InteropServices;
using System.Diagnostics;
namespace Hodu;

static class NativeWindow
{
    [DllImport("user32.dll",EntryPoint="GetWindowLongW")]internal static extern int GetWindowLong(IntPtr h,int n);
    [DllImport("user32.dll",EntryPoint="SetWindowLongW")]static extern int SetWindowLong(IntPtr h,int n,int v);
    [DllImport("user32.dll")]static extern bool GetCursorPos(out NativePoint p);
    [DllImport("user32.dll")]static extern short GetAsyncKeyState(int key);
    [StructLayout(LayoutKind.Sequential)]struct NativePoint {public int X,Y;}
    public static bool LeftDown=>(GetAsyncKeyState(1)&0x8000)!=0;
    public static bool EscapeDown=>(GetAsyncKeyState(0x1b)&0x8000)!=0;
    public static Point Cursor(){GetCursorPos(out var p);return new(p.X,p.Y);}
    public static void Configure(Window w,bool passThrough)
    {
        var h=new WindowInteropHelper(w).Handle;if(h==IntPtr.Zero)return;
        int style=GetWindowLong(h,-20)|0x08000000|0x80;
        SetWindowLong(h,-20,passThrough?style|0x20:style&~0x20);
    }
}

/// Invisible at rest. A mouse gesture arms a temporary transparent OLE probe.
/// Only validated filesystem-file data enables the visual effects and dwell timer.
public sealed class DropWindow : Window
{
    public static readonly Rect Trigger=new(340,0,240,96);
    public static readonly Rect EntryProbe=new(280,0,360,128),ExpandedProbe=new(0,0,920,250);
    readonly CatDragSession session=new();
    readonly System.Windows.Shapes.Rectangle inputSurface=new();
    readonly DispatcherTimer poll=new(DispatcherPriority.Background){Interval=TimeSpan.FromMilliseconds(120)};
    readonly Stopwatch clock=Stopwatch.StartNew();
    readonly bool monitorNative;
    bool enabled=true,previousDown,suppressed,validFileDrag,expandedSurface;
    Point pressedAt,lastPoint;double? releasedAt;
    string[] dragFiles=[];
    public void SetTriggerWidth(int width){session.SetTriggerWidth(width);CancelSession();Arm(false);}
    public bool ProbeArmed {get;private set;}
    public bool Ready=>session.Activated;
    public bool CanDrop=>session.CanDrop;
    public CatDragMode Mode=>session.Mode;
    public Rect InputBounds=>session.Activated?ExpandedProbe:EntryProbe;
    public double DwellProgress=>session.Progress;
    public DropWindow(bool monitorNative=true)
    {
        this.monitorNative=monitorNative;
        Title="PawPost 숨은 파일 감지";Width=920;Height=250;WindowStyle=WindowStyle.None;ResizeMode=ResizeMode.NoResize;
        AllowsTransparency=true;Background=Brushes.Transparent;ShowInTaskbar=false;ShowActivated=false;Topmost=true;AllowDrop=true;
        var inputCanvas=new System.Windows.Controls.Canvas();inputCanvas.Children.Add(inputSurface);Content=inputCanvas;
        SourceInitialized+=(_,_)=>NativeWindow.Configure(this,true);
        DragEnter+=Drag;DragOver+=Drag;DragLeave+=(_,e)=>{e.Handled=true;CancelSession();};Drop+=OnDrop;
        poll.Tick+=Poll;poll.Start();Closed+=(_,_)=>poll.Stop();
    }
    void Arm(bool active)
    {
        bool wide=session.Activated;if(ProbeArmed==active&&expandedSurface==wide)return;ProbeArmed=active;expandedSurface=wide;
        Rect r=InputBounds;inputSurface.Width=r.Width;inputSurface.Height=r.Height;
        System.Windows.Controls.Canvas.SetLeft(inputSurface,r.Left);System.Windows.Controls.Canvas.SetTop(inputSurface,r.Top);
        inputSurface.Fill=active?new SolidColorBrush(Color.FromArgb(1,0,0,0)):Brushes.Transparent;
        NativeWindow.Configure(this,!active);
    }
    public void SetEnabled(bool value){enabled=value;if(!value){CancelSession();Arm(false);}}
    void Poll(object? sender,EventArgs e)
    {
        double now=clock.Elapsed.TotalSeconds;
        if(!enabled||MateApp.Current.WorkflowBusy||MateApp.Current.Previewing||MateApp.Current.Overlay.IsCommitted){CancelSession();Arm(false);return;}
        if(!monitorNative){if(validFileDrag)Hover(lastPoint,now);return;}
        bool down=NativeWindow.LeftDown;poll.Interval=TimeSpan.FromMilliseconds(down?33:120);Point cursor=down?NativeWindow.Cursor():default;
        if(down&&!previousDown){pressedAt=cursor;suppressed=false;releasedAt=null;}
        if(NativeWindow.EscapeDown){suppressed=true;CancelSession();Arm(false);}
        if(!down)
        {
            releasedAt??=now;
            // OLE owns Drop. The short release grace prevents a polling/Drop race.
            if(!validFileDrag||now-releasedAt.Value>=.14){CancelSession();Arm(false);suppressed=false;}
        }
        else if(!suppressed)
        {
            releasedAt=null;var local=PointFromScreen(cursor);
            bool moved=Math.Abs(cursor.X-pressedAt.X)>=SystemParameters.MinimumHorizontalDragDistance||Math.Abs(cursor.Y-pressedAt.Y)>=SystemParameters.MinimumVerticalDragDistance;
            bool near=InputBounds.Contains(local);
            Arm(moved&&near);
            if(!near)CancelSession();else if(validFileDrag)Hover(local,now);
        }
        previousDown=down;
    }
    static string[]? Files(IDataObject data)
    {
        try{return data.GetDataPresent(DataFormats.FileDrop)&&data.GetData(DataFormats.FileDrop) is string[] p&&p.Length is >0 and <=100&&p.All(x=>File.Exists(x))?p:null;}
        catch{return null;}
    }
    void Drag(object sender,DragEventArgs e)
    {
        e.Handled=true;e.Effects=DragDropEffects.None;
        if(!enabled||MateApp.Current.WorkflowBusy||MateApp.Current.Previewing||MateApp.Current.Overlay.IsCommitted)return;
        if(!validFileDrag)
        {
            var paths=Files(e.Data);
            if(paths==null||(e.AllowedEffects&DragDropEffects.Copy)==0){suppressed=true;CancelSession();Arm(false);return;}
            dragFiles=paths;validFileDrag=true;MateApp.Current.Overlay.BeginDrag(paths);
        }
        Hover(e.GetPosition(this),clock.Elapsed.TotalSeconds);
        if(session.CanDrop)e.Effects=DragDropEffects.Copy;
    }
    void Hover(Point p,double now)
    {
        lastPoint=p;bool wasActive=session.Activated;
        MateApp.Current.Overlay.UpdateDrag(ToOverlay(p));
        bool began=session.Observe(validFileDrag,p.X-Width/2,p.Y,now);
        if(wasActive&&!session.Activated){CancelSession();Arm(false);return;}
        if(began){Arm(true);MateApp.Current.Overlay.Reveal();}
        if(session.Activated)MateApp.Current.Overlay.SetReaching(session.Mode==CatDragMode.Reaching);
        else
        {
            double dx=Math.Max(0,Math.Abs(p.X-Width/2)-120),dy=Math.Max(0,p.Y-96);
            MateApp.Current.Overlay.Approach(1-Math.Clamp(Math.Sqrt(dx*dx+dy*dy)/78,0,1),session.Progress);
        }
    }
    async void OnDrop(object sender,DragEventArgs e)
    {
        e.Handled=true;e.Effects=DragDropEffects.None;Point p=e.GetPosition(this);var files=Files(e.Data);
        bool allowed=enabled&&!MateApp.Current.WorkflowBusy&&!MateApp.Current.Previewing&&files!=null&&validFileDrag&&(e.AllowedEffects&DragDropEffects.Copy)!=0&&files.SequenceEqual(dragFiles,StringComparer.OrdinalIgnoreCase);
        if(!session.TryDrop(allowed,p.X-Width/2,p.Y,clock.Elapsed.TotalSeconds)){CancelSession();Arm(false);return;}
        e.Effects=DragDropEffects.Copy;validFileDrag=false;dragFiles=[];suppressed=true;Arm(false);
        await MateApp.Current.HandleDrop(files!,ToOverlay(p));session.Reset();
    }
    Point ToOverlay(Point p)=>new(p.X+(MateApp.Current.Overlay.Width-Width)/2,p.Y);
    public void CancelSession(){session.Reset();validFileDrag=false;dragFiles=[];if(!MateApp.Current.Previewing)MateApp.Current.Overlay.CancelHover();}
    public void Position(){Left=SystemParameters.WorkArea.Left+(SystemParameters.WorkArea.Width-Width)/2;Top=SystemParameters.WorkArea.Top;}
}
