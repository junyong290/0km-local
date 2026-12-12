using System.Security.Cryptography;
using System.Text.Json;
using System.Windows.Media.Imaging;
namespace Hodu;

public sealed class Settings:Window {
    readonly MateApp app;
    readonly TextBlock feedback;
    readonly TabControl tabs=new();
    bool busy;
    public Settings(MateApp app,int tab=0){
        this.app=app;Ui.Style(this,"0km MATE · 호두의 항공 우편",924,682);
        MinWidth=Math.Min(720,SystemParameters.WorkArea.Width);MinHeight=420;
        var layout=new DockPanel{Margin=new(20,14,20,14)};Content=layout;
        var header=new DockPanel();DockPanel.SetDock(header,Dock.Top);layout.Children.Add(header);
        var version=Ui.Text(header,"Windows   /   "+typeof(Settings).Assembly.GetName().Version?.ToString(3),13);
        DockPanel.SetDock(version,Dock.Right);version.VerticalAlignment=VerticalAlignment.Center;
        var logo=Ui.Text(header,"0km    MATE     /     호두의 항공 우편",18);logo.FontWeight=FontWeights.Bold;logo.Margin=new(0,0,0,16);
        feedback=Ui.Text(layout,"");DockPanel.SetDock(feedback,Dock.Bottom);
        feedback.Foreground=Ui.Color("#814322");
        tabs.TabStripPlacement=Dock.Left;layout.Children.Add(tabs);
        Home();Documents();Records();var focus=Page("호두 · 집중");Appearance(focus);StudyTab(focus);
        var config=Page("설정");Profile(config);WebTab(config);MailTab(config);
        tabs.SelectedIndex=tab switch {4 or 5=>0,6=>1,7=>2,1 or 2=>3,_=>4};
        Closing+=(_,e)=>{if(busy)e.Cancel=true;};
    }
    StackPanel Page(string name){
        var p=new StackPanel{Margin=new(21,12,21,18)};
        tabs.Items.Add(new TabItem{Header=name,FontSize=15,MinWidth=130,Content=new ScrollViewer{Content=p,VerticalScrollBarVisibility=ScrollBarVisibility.Auto,HorizontalScrollBarVisibility=ScrollBarVisibility.Disabled}});
        return p;
    }
    static StackPanel Card(Panel p,string bg="#FFFFFF"){
        var area=new StackPanel();
        p.Children.Add(new Border{Background=Ui.Color(bg),BorderBrush=Ui.Color("#E6E1D9"),BorderThickness=new(1),CornerRadius=new(14),Padding=new(16,12,16,12),Child=area,Margin=new(0,4,0,8)});
        return area;
    }
    static StackPanel Expand(Panel p,string title){
        var body=new StackPanel{Margin=new(10)};
        p.Children.Add(new Expander{Header=title,Content=body,Margin=new(0,8,0,5),FontSize=15});
        return body;
    }
    static WrapPanel Row(Panel p){var r=new WrapPanel();p.Children.Add(r);return r;}
    static TextBlock Heading(Panel p,string s,int size=21){var h=Ui.Text(p,s,size);h.FontWeight=FontWeights.SemiBold;return h;}
    Image Portrait(Panel p,double n){
        var source=new BitmapImage(new Uri("pack://application:,,,/hodu-approved.png"));
        var image=new Image{Source=source,Width=n,Height=n,VerticalAlignment=VerticalAlignment.Center};
        var motion=new HoduMotion(image,source,app.Pref,()=>false);
        image.IsVisibleChanged+=(_,_)=>motion.Enable(image.IsVisible);
        image.MouseEnter+=(_,_)=>motion.Cue("head");Closed+=(_,_)=>motion.Enable(false);
        p.Children.Add(image);return image;
    }
    void Start(bool example=false,bool pdf=false){Close();if(example)app.WriteForm(null);else Ui.Pick(app,pdf);}
    void Home(){
        var p=Page("홈");var card=Card(p,"#FFF0E6");
        var grid=new DockPanel();card.Children.Add(grid);
        var image=Portrait(grid,164);DockPanel.SetDock(image,Dock.Right);
        var actions=new StackPanel{VerticalAlignment=VerticalAlignment.Center};grid.Children.Add(actions);
        Heading(actions,"호두에게 서류를 맡겨 보세요",23);
        Ui.Text(actions,"PDF를 건네고, 필요한 정보만 채워 사본으로 저장하세요.");
        var row=Row(actions);Ui.Button(row,"호두에게 파일 주기",()=>Start(),true);
        Ui.Button(row,"예제로 바로 체험",()=>Start(true));
        Ui.Text(actions,"로그인 없이 PC에 저장할 수 있어요.",13);
        var line=new DockPanel();p.Children.Add(line);
        var open=Ui.Button(line,"내 파일로 시작",()=>Start(false,true));DockPanel.SetDock(open,Dock.Right);
        Heading(line,"최근 문서",18);
        Recent(p,3);
        if(app.Pref.Recent.Count==0){
            var tips=Card(p);
            Heading(tips,"처음이라면 예제부터",16);
            Ui.Text(tips,"① 빈 신청서를 열어요.     ② 가상 정보와 서명을 확인해요.     ③ PDF로 저장해요.");
            Ui.Text(tips,"예제는 이 PC에서 처리하며 AI 체험 횟수를 사용하지 않아요.",13);
        }
        Ui.Button(Row(p),"가방 · 기록 보기",()=>tabs.SelectedIndex=2);
    }
    void Recent(Panel p,int n){
        foreach(var f in app.Pref.Recent.Take(n)){
            var row=new DockPanel();p.Children.Add(row);
            var b=Ui.Button(row,"다시 열기",()=>{Close();app.Give([f.Path]);});
            DockPanel.SetDock(b,Dock.Right);b.IsEnabled=File.Exists(f.Path);
            var col=new StackPanel();row.Children.Add(col);
            var label=Ui.Text(col,Path.GetFileName(f.Path)+"   ·   "+(b.IsEnabled?f.Status:"파일 위치 확인 필요"),14);
            label.TextWrapping=TextWrapping.NoWrap;label.TextTrimming=TextTrimming.CharacterEllipsis;
            var path=Ui.Text(col,f.When.ToLocalTime().ToString("MM.dd HH:mm")+"   "+Path.GetDirectoryName(f.Path),13);
            path.Foreground=Ui.Color("#706960");path.TextWrapping=TextWrapping.NoWrap;path.TextTrimming=TextTrimming.CharacterEllipsis;path.ToolTip=f.Path;
        }
    }
    void Documents(){
        var p=Page("서류 작성");Heading(p,"PDF 작성",24);
        Ui.Text(p,"원본을 그대로 두고 새 사본을 만들어요. 작성 화면에서 필요한 칸을 바로 수정할 수 있어요.");
        var action=Row(p);Ui.Button(action,"내 PDF 열기",()=>Start(false,true),true);Ui.Button(action,"예제로 바로 체험",()=>Start(true));
        var sample=Card(p);Heading(sample,"작성 순서",17);
        Ui.Text(sample,"원본 미리보기   →   채울 정보와 확인할 칸   →   본인 서명 선택   →   PC에 저장");
        Ui.Text(sample,"처음 보는 서류의 모호한 항목은 0km AI로 작성할 수 있어요. 초대 코드가 없어도 직접 입력할 수 있어요.",14);
        Profile(p);
        Recent(p,2);
    }
    void Profile(Panel p){
        var box=Card(p);
        var title=Heading(box,"내 정보 · 서명",18);
        var row=new DockPanel();box.Children.Add(row);
        var thumb=new Image{Width=118,Height=46,Stretch=Stretch.Uniform};DockPanel.SetDock(thumb,Dock.Right);row.Children.Add(thumb);
        var note=Ui.Text(row,"");
        void Update(){
            note.Text="저장된 정보가 없어요. 서류를 작성하면서 입력해도 돼요.";thumb.Source=null;
            var file=Path.Combine(MateApp.Root,"document-profile.bin");
            if(!File.Exists(file))return;
            try{
                using var json=JsonDocument.Parse(ProtectedData.Unprotect(File.ReadAllBytes(file),null,DataProtectionScope.CurrentUser));
                var data=json.RootElement;
                string profile=data.GetProperty("active").GetString()!;
                var keys=data.GetProperty("profiles").GetProperty(profile).EnumerateObject().Select(x=>x.Name).Take(5).ToArray();
                var name=data.GetProperty("activeSign").GetString();
                note.Text=profile+"   ·   "+(keys.Length>0?string.Join(" / ",keys):"등록한 항목 없음")+"\n서명   ·   "+(string.IsNullOrEmpty(name)?"선택 안 함":name);
                if(!string.IsNullOrEmpty(name)&&data.GetProperty("signatures").TryGetProperty(name,out var sign)){
                    using var stream=new MemoryStream(sign.GetBytesFromBase64());
                    var img=new BitmapImage();img.BeginInit();img.CacheOption=BitmapCacheOption.OnLoad;img.StreamSource=stream;img.DecodePixelWidth=220;img.EndInit();thumb.Source=img;
                }
            }catch(Exception){note.Text="내 정보에서 저장된 프로필을 확인하세요.";}
        }
        Update();Activated+=(_,_)=>Update();
        var actions=Row(box);Ui.Button(actions,"내 정보 수정",()=>app.Documents("profiles"));
        Ui.Button(actions,"서명 그리기 · 수정",()=>app.Documents("signatures"));Ui.Button(actions,"저장 양식",()=>app.Documents("templates"));
    }
    void Records(){
        var p=Page("가방 · 기록");Heading(p,"호두의 가방",23);
        var actions=Row(p);Ui.Button(actions,"파일 추가",()=>Start(),true);Ui.Button(actions,"보관함 열기",app.Shelf.Show);Ui.Button(actions,"전송 상세",app.History);
        var card=Card(p);
        if(app.Pref.Pending.Length==0&&app.Pref.Shelf.Count==0)Ui.Text(card,"현재 가방이 비어 있어요. 파일을 여러 개 건네면 ZIP으로 묶어요.");
        foreach(var f in app.Pref.Pending)Ui.Text(card,"대기   ·   "+f);
        if(app.Pref.Pending.Length>0)Ui.Button(Row(card),"대기 파일 열기",()=>{Close();app.OpenBag(app.Pref.Pending);});
        foreach(var f in app.Pref.Shelf.AsEnumerable().Reverse().Take(10))Ui.Text(card,"보관   ·   "+f.Name+"   "+Sizes.Format(f.Bytes)+"   "+f.Session);
        Heading(p,"저장 위치 · 원본",17);Recent(p,18);
        if(app.Pref.Recent.Count==0)Ui.Text(p,"저장한 사본과 원본을 여기에 표시해요.");
        Heading(p,"전송 기록",17);
        if(!app.Jobs.Jobs.Any())Ui.Text(p,"아직 전송한 파일이 없어요.");
        foreach(var j in app.Jobs.Jobs.Reverse().Take(10))Ui.Text(p,j.Created.ToLocalTime().ToString("g")+"  ·  "+string.Join(", ",j.Files.Select(f=>f.Name))+"  ·  "+(j.State switch{JobState.Sent=>"접수 완료",JobState.Unknown=>"결과 확인 필요",JobState.Failed=>"실패",_=>"준비 중"}));
    }
    void WebTab(StackPanel parent){
        var p=Expand(parent,"0km 연결   ·   "+(app.Pref.Token==""?"연결 안 됨":"연결됨"));
        Ui.Text(p,"웹 마이페이지에서 2분 동안 유효한 연결 코드를 입력하면 집중 시간이 동기화돼요.");
        var r=Row(p);Ui.Button(r,"연결 코드 표시",()=>feedback.Text=app.Pair?.NewCode()??"연결 서비스를 열 수 없어요.");
        Ui.Button(r,"PC 연결 해제",()=>{app.Pair?.Forget();feedback.Text="연결을 해제했어요.";});
    }
    static TextBox Field(Panel p,string title,string value){Ui.Text(p,title,14);var b=new TextBox{Text=value,Padding=new(7),MinWidth=70};p.Children.Add(b);return b;}
    async Task Act(Func<Task> f){if(busy)return;busy=true;tabs.IsEnabled=false;try{await f();}catch(Exception e){feedback.Text=MailService.Explain(e);}finally{busy=false;tabs.IsEnabled=true;}}
    void MailTab(StackPanel parent){
        var account=app.Pref.Account;Heading(parent,"선택 연결",18);
        Ui.Text(parent,"PC 저장은 연결 없이 이용할 수 있어요. 메일은 본인 주소로만 보내요.");
        var p=Expand(parent,"메일   ·   "+(account.Connected?account.Sender:"연결 안 됨"));Ui.Text(p,"내 메일 연결",22);Ui.Text(p,"인증한 계정의 주소로만 보내요. 메일 서비스에서 발급한 앱 비밀번호를 사용하세요.",13);
        var providers=new ComboBox{ItemsSource=new[]{"Gmail","네이버"},SelectedIndex=account.Host=="smtp.naver.com"?1:0};p.Children.Add(providers);
        var address=Field(p,"내 이메일",account.Sender);Ui.Text(p,"앱 비밀번호",12);var password=new PasswordBox{Padding=new(7)};p.Children.Add(password);
        Ui.Button(p,"인증하고 저장",()=>_=Act(async()=>{bool gmail=providers.SelectedIndex==0;var email=address.Text.Trim();var next=new AccountSettings{Provider=gmail?"Gmail":"네이버",Host=gmail?"smtp.gmail.com":"smtp.naver.com",Port=465,ImplicitTls=true,Sender=email,Recipient=email,Connected=true};string secret=password.Password;
            feedback.Text="메일 서비스에 인증하고 있어요…";await MailService.CheckConnection(next,secret);app.Secrets.Write(next.CredentialKey,email,secret);var old=app.Pref.Account;app.Pref.Account=next;app.Save();if(old.Connected&&old.CredentialKey!=next.CredentialKey)app.Secrets.Delete(old.CredentialKey);password.Clear();feedback.Text="내 메일 연결 완료";}),true);
        Ui.Button(p,"메일 연결 해제",()=>_=Act(()=>{app.Secrets.Delete(app.Pref.Account.CredentialKey);app.Pref.Account=new();app.Save();address.Clear();feedback.Text="메일 인증 정보를 삭제했어요.";return Task.CompletedTask;}));
        var drive=app.Delivery.Drive;var info=drive.GetSavedAccount();p=Expand(parent,"Google Drive   ·   "+(drive.GetConnection().Connected?"연결됨":"연결 안 됨"));Ui.Text(p,info.HasSavedAccount?"저장된 Drive 계정 · "+info.AccountEmail:"큰 첨부 파일을 보낼 때만 연결하세요.",13);
        Ui.Button(p,"Google 계정 연결",()=>_=Act(async()=>{await drive.ConnectAsync();var quota=await drive.GetQuotaAsync();feedback.Text="Drive 연결 완료 · "+quota.AccountEmail;}));
        Ui.Button(p,"Drive 연결 해제",()=>_=Act(async()=>{await drive.DisconnectAsync();feedback.Text="Drive 연결을 해제했어요. 이미 올린 파일은 Drive에서 관리하세요.";}));
    }
    void Appearance(StackPanel p){
        var v=app.Pref;Heading(p,"바탕화면의 호두",22);var preview=Portrait(p,104);
        var line=Ui.Text(p,"",14);var scale=new Slider{Minimum=50,Maximum=150,Value=Math.Clamp(v.Size/1.82,50,150),TickFrequency=5,IsSnapToTickEnabled=true,Margin=new(0,8,0,8)};
        p.Children.Add(scale);void SizeLabel(){line.Text=$"크기  {scale.Value:N0}%";preview.Height=preview.Width=scale.Value*1.04;}SizeLabel();
        scale.ValueChanged+=(_,_)=>{app.Pet.SetScale(scale.Value);SizeLabel();};Closed+=(_,_)=>app.Save();
        var presets=new WrapPanel();p.Children.Add(presets);foreach(int n in new[]{50,75,100,125,150})Ui.Button(presets,n+"%",()=>scale.Value=n);
        var pos=new WrapPanel();p.Children.Add(pos);Ui.Button(pos,"왼쪽 아래",()=>app.Pet.Place(false));Ui.Button(pos,"기본 위치 · 오른쪽 아래",()=>app.Pet.Place(true));
        Ui.Text(p,"움직임",18);var modes=new ComboBox{ItemsSource=new[]{"조용히","자연스럽게","활발하게","끄기"},SelectedItem=v.Still?"끄기":v.Motion};p.Children.Add(modes);
        modes.SelectionChanged+=(_,_)=>{v.Motion=(string)modes.SelectedItem;v.Still=false;app.Pet.Refresh();app.Save();};
        p=Expand(p,"화면 표시 · 반응 설정");void Toggle(string name,bool initial,Action<bool> action){var box=new CheckBox{Content=name,IsChecked=initial,Margin=new(0,7,0,2)};p.Children.Add(box);box.Click+=(_,_)=>{action(box.IsChecked==true);app.Pet.Refresh();app.Save();};}
        Toggle("마우스에 반응",v.MouseReaction,x=>v.MouseReaction=x);Toggle("쓰다듬기",v.Petting,x=>v.Petting=x);
        Toggle("효과음",v.Sound,x=>v.Sound=x);Toggle("항상 위에 표시",v.AlwaysTop,x=>v.AlwaysTop=x);Toggle("투명 영역 클릭 통과",v.ClickThrough,x=>v.ClickThrough=x);
        Toggle("전체화면에서 자동 숨기기",v.HideFullscreen,x=>v.HideFullscreen=x);Toggle("화면 가장자리 정렬",v.SnapEdges,x=>v.SnapEdges=x);
    }
    void StudyTab(StackPanel p){
        var prefs=app.Pref;Ui.Text(p,"바탕화면 한 줄",22);var mode=new ComboBox{ItemsSource=new[]{"공부","업무","일반"},SelectedItem=prefs.Mode};p.Children.Add(mode);
        var goal=Field(p,"오늘 집중 목표 (분)",prefs.Goal.ToString());
        Ui.Button(p,prefs.Focus.HasValue?"로컬 집중 종료":"로컬 집중 시작",()=>{if(prefs.Token!=""){feedback.Text="연결한 웹의 집중 세션을 사용해요.";return;}var now=DateTimeOffset.Now;prefs.Pomodoro=false;if(prefs.Focus.HasValue){prefs.FocusSeconds=Workday.TodayFocus(prefs,now);prefs.FocusDay=now.ToString("yyyy-MM-dd");prefs.Focus=null;}else prefs.Focus=now;app.Save();app.Pet.Refresh();Close();});
        var elapsed=Workday.TodayFocus(prefs,DateTimeOffset.Now)/60;
        Ui.Text(p,app.Pair?.StudyDetail??$"오늘 {elapsed}분 · 목표 {prefs.Goal}분 · 남은 시간 {Math.Max(0,prefs.Goal-elapsed)}분",13);
        Ui.Button(p,"25분 뽀모도로 시작",()=>{if(prefs.Token!=""||prefs.Focus.HasValue){feedback.Text="진행 중인 세션을 사용해 주세요.";return;}prefs.Focus=DateTimeOffset.Now;prefs.Pomodoro=true;app.Save();app.Pet.Refresh();Close();});
        Ui.Text(p,"예상 급여",18);Ui.Text(p,"월급 ÷ 기준 근무일수 × 오늘 근무시간 비율. 주말·등록 휴일과 휴식 한 시간을 제외해요.",12);
        var work=new StackPanel();var exp=new Expander{Header="금액 보기 · 업무 일정 설정",Content=work,IsExpanded=false};p.Children.Add(exp);
        var salary=Field(work,"월급 (원)",prefs.Salary.ToString("0"));var days=Field(work,"월 기준 근무일수",prefs.Days.ToString());var start=Field(work,"출근 (HH:mm)",Workday.Time(prefs.Start));var end=Field(work,"퇴근 (HH:mm)",Workday.Time(prefs.End));var pause=Field(work,"휴식 시작 (HH:mm)",Workday.Time(prefs.Break));var duration=Field(work,"휴식 길이 (분)",prefs.RestMinutes.ToString());var weekdays=Field(work,"근무 요일 (일=0, 월=1 … 토=6)",prefs.WorkDays);var holidays=Field(work,"휴일 (yyyy-MM-dd, 쉼표로 구분)",prefs.Holidays);
        var amount=Ui.Text(work,"",14);
        void UpdateAmount()=>amount.Text=prefs.Salary>0?$"누적 {Workday.Income(prefs,DateTime.Now):N0}원 · 초당 {Workday.Rate(prefs):N2}원 · 오늘 예상 {Workday.Income(prefs,DateTime.Today.AddHours(23.99)):N0}원":"월급을 입력해 주세요.";
        var ticker=new System.Windows.Threading.DispatcherTimer{Interval=TimeSpan.FromSeconds(1)};
        ticker.Tick+=(_,_)=>UpdateAmount();exp.Expanded+=(_,_)=>{UpdateAmount();ticker.Start();};exp.Collapsed+=(_,_)=>ticker.Stop();Closed+=(_,_)=>ticker.Stop();
        var still=new CheckBox{Content="캐릭터 동작 줄이기",IsChecked=prefs.Still,Margin=new(0,10,0,8)};p.Children.Add(still);
        string startup=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup),"0km MATE.lnk");
        var auto=new CheckBox{Content="Windows 로그인 시 실행",IsChecked=File.Exists(startup)};p.Children.Add(auto);
        Ui.Button(p,"위젯 설정 저장",()=>{if(!int.TryParse(goal.Text,out int g)||g<1||g>1440||!decimal.TryParse(salary.Text,out decimal pay)||pay<0||pay>1000000000||!decimal.TryParse(days.Text,out decimal n)||n<1||n>31||!Workday.Minutes(start.Text,out int s)||!Workday.Minutes(end.Text,out int e)||!Workday.Minutes(pause.Text,out int rest)||!int.TryParse(duration.Text,out int length)||length is <0 or >720||weekdays.Text.Split(',').Any(x=>!int.TryParse(x,out int d)||d is <0 or >6)||e<=s||e-s<=Math.Max(0,Math.Min(e,rest+length)-Math.Max(s,rest))||holidays.Text.Split(',',StringSplitOptions.RemoveEmptyEntries).Any(x=>!DateOnly.TryParseExact(x.Trim(),"yyyy-MM-dd",out _))){feedback.Text="목표·근무일·시간·휴일 형식을 확인하세요.";return;}prefs.Goal=g;prefs.Mode=(string)mode.SelectedItem;prefs.Salary=pay;prefs.Days=n;prefs.Start=s;prefs.End=e;prefs.Break=rest;prefs.RestMinutes=length;prefs.WorkDays=string.Join(",",weekdays.Text.Split(',').Select(x=>x.Trim()));prefs.Holidays=holidays.Text;prefs.Still=still.IsChecked==true;app.Save();if(auto.IsChecked==true){dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")!)!;dynamic shortcut=shell.CreateShortcut(startup);shortcut.TargetPath=Environment.ProcessPath;shortcut.Arguments="--background";shortcut.Save();}else File.Delete(startup);app.Pet.Refresh();Close();},true);
        Ui.Button(p,"급여 정보 삭제",()=>{app.Pref.Salary=0;app.Save();Close();});
    }
}
