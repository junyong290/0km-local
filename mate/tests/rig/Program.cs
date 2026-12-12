using System.IO;
using System.Reflection;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Hodu;
static class Check {
 [STAThread] static void Main(string[] args){
  Directory.CreateDirectory(args[1]);
  var original=new BitmapImage(new Uri(Path.GetFullPath(args[0])));original.Freeze();
  var motion=new HoduMotion(new Image(),original,new Preferences(),()=>false);
  var frame=typeof(HoduMotion).GetMethod("Frame",BindingFlags.NonPublic|BindingFlags.Instance);
  var src=(byte[])typeof(HoduMotion).GetField("pixels",BindingFlags.NonPublic|BindingFlags.Instance)!.GetValue(motion)!;
  foreach(var pose in new[]{"blink","head","ear","tail","look"}){
   var b=(BitmapSource)frame!.Invoke(motion,new object[]{pose,1d})!;var pixels=new byte[src.Length];b.CopyPixels(pixels,b.PixelWidth*4,0);
   int diff=0;for(int i=0;i<src.Length;i+=4)if(!src.AsSpan(i,4).SequenceEqual(pixels.AsSpan(i,4)))diff++;
   if(diff==0)throw new Exception("Empty motion "+pose);
   var encoder=new PngBitmapEncoder();encoder.Frames.Add(BitmapFrame.Create(b));using var f=File.Create(Path.Combine(args[1],pose+".png"));encoder.Save(f);
   Console.WriteLine(pose+" changed pixels "+diff+" / "+(src.Length/4));
  }
  bool focus=true;var active=new HoduMotion(new Image(),original,new Preferences(),()=>focus);
  var flags=BindingFlags.NonPublic|BindingFlags.Instance;
  var poseState=typeof(HoduMotion).GetField("pose",flags);
  var timer=(System.Windows.Threading.DispatcherTimer)typeof(HoduMotion).GetField("timer",flags)!.GetValue(active)!;
  active.Enable(true);active.Look(.3);active.Cue("analyze");
  if(!timer.IsEnabled||(string)poseState!.GetValue(active)!="")throw new Exception("Focus");
  focus=false;active.Look(.3);
  if((string)poseState.GetValue(active)!="look")throw new Exception("Pointer");
  active.Enable(false);if(timer.IsEnabled)throw new Exception("Hidden render timer");
  Console.WriteLine("PASS focus suppresses mouse and task gestures; hidden timer stopped");
  var p=new Preferences{Salary=2000000,Days=20,Start=540,End=1080,Break=720,RestMinutes=60};
  var day=new DateTime(2026,12,11);
  if(Workday.Income(p,day.AddHours(18))!=100000||Workday.Income(p,day.AddHours(12))!=Workday.Income(p,day.AddHours(13))||Workday.Income(p,day.AddDays(1).AddHours(18))!=0)throw new Exception("Workday regression");
  p.Holidays="2026-12-11";if(Workday.Income(p,day.AddHours(18))!=0)throw new Exception("Holiday");
  var now=new DateTimeOffset(day.AddHours(10));
  p.FocusDay=now.ToString("yyyy-MM-dd");p.FocusSeconds=75;p.Focus=now.AddMinutes(-25);
  if(Workday.TodayFocus(p,now)!=1575)throw new Exception("Focus elapsed");
  p.Focus=now.Date.AddMinutes(-20);p.FocusDay=now.AddDays(-1).ToString("yyyy-MM-dd");
  if(Workday.TodayFocus(p,now)!=(int)now.TimeOfDay.TotalSeconds)throw new Exception("Midnight");
  Console.WriteLine("PASS estimate, break, weekend, holiday and focus day boundary");
 }
}
