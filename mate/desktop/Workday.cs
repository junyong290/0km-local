namespace Hodu;
// Port of hodurang.pages.dev/demo.js. Times are minutes since local midnight.
public static class Workday {
    public static decimal Income(Preferences p,DateTime now){
        if(now.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday||p.Holidays.Split(',').Any(d=>d.Trim()==now.ToString("yyyy-MM-dd")))return 0;
        double start=p.Start,end=p.End,clock=Math.Clamp(now.TimeOfDay.TotalMinutes,start,end);
        double Lunch(double at)=>Math.Max(0,Math.Min(at,p.Break+60)-Math.Max(start,p.Break));
        var paid=end-start-Lunch(end);return paid<=0?0:p.Salary/p.Days*(decimal)Math.Clamp((clock-start-Lunch(clock))/paid,0,1);
    }
    public static string Time(int minutes)=>TimeSpan.FromMinutes(minutes).ToString(@"hh\:mm");
    public static bool Minutes(string text,out int value){value=0;if(!TimeOnly.TryParseExact(text,"HH:mm",out var t))return false;value=t.Hour*60+t.Minute;return true;}
}
