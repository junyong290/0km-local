using System.Windows.Media.Imaging;
using System.Windows.Threading;
namespace Hodu;

// Localized inverse warps keep the portrait's transparent silhouette and painted features.
public sealed class HoduMotion {
    static readonly (double,double)[] Eyes=[(.431,.258),(.577,.302)];
    readonly Image image;
    readonly BitmapSource portrait;
    readonly byte[] pixels;
    readonly int n=320;
    readonly Dictionary<(string,int),BitmapSource> cache=new();
    readonly DispatcherTimer timer=new(DispatcherPriority.Background){Interval=TimeSpan.FromMilliseconds(120)};
    readonly Random random=new();
    readonly ScaleTransform breath=new(1,1);
    readonly Func<bool> quiet;
    readonly Preferences pref;
    double blink,gesture,started,lastTouch,attention;
    string pose="";
    int direction;
    bool running;
    double Now=>Environment.TickCount64/1000.0;
    public HoduMotion(Image image,BitmapSource src,Preferences prefs,Func<bool> quiet){
        this.image=image;pref=prefs;this.quiet=quiet;portrait=src;
        var small=new TransformedBitmap(src,new ScaleTransform((double)n/src.PixelWidth,(double)n/src.PixelHeight));
        var rgba=new FormatConvertedBitmap(small,PixelFormats.Pbgra32,null,0);
        pixels=new byte[n*n*4];rgba.CopyPixels(pixels,n*4,0);
        image.RenderTransformOrigin=new(.5,.94);image.RenderTransform=breath;
        timer.Tick+=(_,_)=>Tick();lastTouch=Now;
    }
    public void Enable(bool visible){
        bool on=visible&&!pref.Still&&pref.Motion!="끄기";
        if(on==running)return;
        running=on;pose="";image.Source=portrait;breath.ScaleY=1;
        if(on){blink=Now+random.Next(4,10);gesture=Now+random.Next(20,45);timer.Start();}
        else timer.Stop();
    }
    public void Look(double x,bool stroke=false){
        lastTouch=Now;
        if(!running||quiet()||pref.Motion=="조용히"||(!stroke&&!pref.MouseReaction)||(stroke&&!pref.Petting)||Now<attention)return;
        attention=Now+(stroke?1.2:.8);Start(stroke?"pet":"look",x<.5?-1:1);
    }
    public void Celebrate(){if(running&&pref.Motion!="조용히")Start("happy",1);}
    public void Cue(string gesture){if(running&&!quiet()&&pref.Motion!="조용히")Start(gesture,1);}
    void Start(string name,int sign){pose=name;direction=sign;started=Now;timer.Interval=TimeSpan.FromMilliseconds(45);}
    void Tick(){
        double now=Now;
        bool calm=quiet()||pref.Motion=="조용히";
        breath.ScaleY=1+(calm?.0014:.003)*Math.Sin(now*1.65);
        if(pose==""){
            if(now>=blink){blink=now+4+random.NextDouble()*6;Start(!calm&&now-lastTouch>180?"doze":"blink",1);}
            else if(!calm&&now>=gesture){gesture=now+20+random.NextDouble()*25;Start(new[]{"head","ear","tail"}[random.Next(3)],random.Next(2)==0?-1:1);}
            return;
        }
        double duration=pose switch{"blink"=>.28,"doze"=>2.4,"pet"=>.85,"look"=>.72,_=>1.3};
        double t=(now-started)/duration;
        if(t>=1){pose="";image.Source=portrait;timer.Interval=TimeSpan.FromMilliseconds(120);return;}
        int step=(int)Math.Round(4*Math.Sin(Math.PI*t))*direction;
        if(step==0){image.Source=portrait;return;}
        string key=pose is "doze" or "pet"?"blink":pose;
        if(!cache.TryGetValue((key,step),out var frame)){frame=Frame(key,step/4.0);cache[(key,step)]=frame;}
        image.Source=frame;
    }
    static double Bell(double x,double y,double cx,double cy,double rx,double ry){
        double u=(x-cx)/rx,v=(y-cy)/ry,k=1-u*u-v*v;return k>0?k*k:0;
    }
    BitmapSource Frame(string key,double a){
        var outp=(byte[])pixels.Clone();
        for(int y=1;y<n-1;y++)for(int x=1;x<n-1;x++){
            double u=(double)x/n,v=(double)y/n,dx=0,dy=0;
            if(key=="blink"||key=="look"){
                foreach(var (cx,cy) in Eyes){
                    double b=Bell(u,v,cx,cy,.040,.039);
                    if(key=="look")dx-=a*.004*b;
                    else if(b>0){
                        double d=v-cy;
                        // Move upper and lower fur into the eye while retaining its narrow lash line.
                        dy+=Math.Abs(a)*.032*b*Math.Tanh(d/.002);
                    }
                }
            }
            if(key is "head" or "look" or "happy" or "analyze"){
                double b=Math.Clamp((.59-v)/.14,0,1);double rad=a*(pref.Motion=="활발하게"?1.35:1)*(key=="look"?.012:.028)*b;
                dx+=(v-.48)*rad;dy-=(u-.49)*rad;
            }
            if(key is "ear" or "look")dy-=a*(key=="look"?.003:.012)*(Bell(u,v,.296,.227,.12,.16)+Bell(u,v,.703,.339,.12,.16));
            if(key=="tail")dx+=a*.016*Bell(u,v,.20,.831,.10,.14);
            if(dx==0&&dy==0)continue;
            double sx=Math.Clamp(x+dx*n,0,n-1.001),sy=Math.Clamp(y+dy*n,0,n-1.001);
            int ix=(int)sx,iy=(int)sy,idx=(iy*n+ix)*4,dst=(y*n+x)*4;
            double fx=sx-ix,fy=sy-iy;
            for(int c=0;c<4;c++)outp[dst+c]=(byte)((pixels[idx+c]*(1-fx)+pixels[idx+4+c]*fx)*(1-fy)+(pixels[idx+4*n+c]*(1-fx)+pixels[idx+4*n+4+c]*fx)*fy);
        }
        var bmap=BitmapSource.Create(n,n,96,96,PixelFormats.Pbgra32,null,outp,4*n);bmap.Freeze();return bmap;
    }
}
