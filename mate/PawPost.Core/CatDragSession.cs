namespace PawPost.Core;

public enum CatDragMode {Idle,Dwelling,Following,Reaching,Consumed}

/// A small activation zone unlocks a larger session. Returning from reach never restarts dwell.
public sealed class CatDragSession
{
    readonly DwellGate dwell=new();
    int triggerWidth=240;
    public void SetTriggerWidth(int width)
    {
        int next=width is 160 or 240 or 320?width:240;
        if(next==triggerWidth)return;
        Reset();triggerWidth=next;
    }
    public CatDragMode Mode {get;private set;}
    public bool Activated=>Mode is CatDragMode.Following or CatDragMode.Reaching;
    public bool CanDrop=>Mode==CatDragMode.Following;
    public double Progress=>dwell.Progress;
    public static bool InTrigger(double x,double y)=>Math.Abs(x)<=120&&y>=0&&y<=96;
    public static bool InOuter(double x,double y)=>Math.Abs(x)<=460&&y>=0&&y<=250;
    public bool Observe(bool fileDrag,double x,double y,double now)
    {
        if(!fileDrag){Reset();return false;}
        if(Mode==CatDragMode.Consumed)return false;
        if(Activated)
        {
            if(!InOuter(x,y)){Reset();return false;}
            // Hysteresis avoids flicker when the pointer wobbles on the follow/reach boundary.
            if(Mode==CatDragMode.Following&&(Math.Abs(x)>400||y>210))Mode=CatDragMode.Reaching;
            else if(Mode==CatDragMode.Reaching&&Math.Abs(x)<375&&y<190)Mode=CatDragMode.Following;
            return false;
        }
        bool inside=Math.Abs(x)<=triggerWidth/2.0&&y>=0&&y<=96;bool began=dwell.Observe(true,inside,now);
        Mode=began||dwell.Ready?CatDragMode.Following:inside?CatDragMode.Dwelling:CatDragMode.Idle;
        return began;
    }
    public bool TryDrop(bool fileDrag,double x,double y,double now)
    {
        if(!fileDrag||Mode==CatDragMode.Consumed)return false;
        Observe(true,x,y,now);
        if(!CanDrop)return false;Mode=CatDragMode.Consumed;return true;
    }
    public void Reset(){dwell.Reset();Mode=CatDragMode.Idle;}
}
