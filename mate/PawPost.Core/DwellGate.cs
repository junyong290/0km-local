namespace PawPost.Core;

/// Monotonic, session-scoped dwell. Reaching Ready does not authorize a send.
public sealed class DwellGate(double requiredSeconds=1.0)
{
    double? entered;bool consumed;
    public bool Ready {get;private set;}
    public double Progress {get;private set;}
    public bool Observe(bool fileDrag,bool inside,double now)
    {
        if(!fileDrag||!inside){Reset();return false;}
        if(consumed)return false;
        entered??=now;Progress=Math.Clamp((now-entered.Value)/requiredSeconds,0,1);
        bool began=!Ready&&Progress>=1;Ready=Progress>=1;return began;
    }
    public bool TryDrop(bool fileDrag,bool inside,double now)
    {
        if(consumed)return false;Observe(fileDrag,inside,now);
        if(!Ready)return false;consumed=true;Ready=false;return true;
    }
    public void Reset(){entered=null;consumed=false;Ready=false;Progress=0;}
}
public record InteractionSettings {public bool SoundEnabled {get;init;}}
