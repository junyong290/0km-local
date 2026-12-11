namespace PawPost.Core;

/// Analytic critically damped springs: stable across frame rates, with no per-frame allocation.
public sealed class SpringAxis(double frequency)
{
    public double Position {get;private set;}
    public double Velocity {get;private set;}
    public void Reset(double value){Position=value;Velocity=0;}
    public void Step(double target,double seconds)
    {
        double dt=Math.Clamp(seconds,0,.05),offset=Position-target,j=Velocity+frequency*offset,e=Math.Exp(-frequency*dt);
        Position=target+(offset+j*dt)*e;Velocity=(Velocity-frequency*j*dt)*e;
    }
    public void Limit(double min,double max){double x=Math.Clamp(Position,min,max);if(x!=Position){Position=x;Velocity=0;}}
}

public sealed class PawTracking
{
    readonly SpringAxis x=new(16),y=new(13),angle=new(12);
    public double X=>x.Position;
    public double Y=>y.Position;
    public double Angle=>angle.Position;
    public double TargetX {get;private set;}=520;
    public double TargetY {get;private set;}=90;
    public double VelocityX=>x.Velocity;
    public PawTracking(){Reset();}
    public void Reset(double centre=520){TargetX=centre;TargetY=90;x.Reset(centre);y.Reset(90);angle.Reset(0);}
    public void Aim(double fileGripX,double fileGripY)
    {
        // The app owns the visible card, so this is its actual top-centre grip point.
        double tx=Math.Clamp(fileGripX,120,920),ty=Math.Clamp(fileGripY,62,216);
        if(Math.Abs(tx-TargetX)>.7)TargetX=tx;
        if(Math.Abs(ty-TargetY)>.7)TargetY=ty;
    }
    public void Step(double seconds)
    {
        x.Step(TargetX,seconds);y.Step(TargetY,seconds);x.Limit(120,920);y.Limit(62,216);
        angle.Step(Math.Clamp(-x.Velocity*.012,-3.5,3.5),seconds);
    }
}
