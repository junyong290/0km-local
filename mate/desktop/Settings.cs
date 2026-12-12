using Microsoft.Win32;
namespace Hodu;
public sealed class Settings:Window {
    readonly MateApp app;readonly TextBlock feedback;readonly TabControl tabs=new();bool busy;
    public Settings(MateApp app,int tab=0){
        this.app=app;Ui.Style(this,"0km MATE · 설정",770,650);var layout=new DockPanel{Margin=new(18)};Content=layout;
        var foot=new StackPanel();DockPanel.SetDock(foot,Dock.Bottom);layout.Children.Add(foot);feedback=Ui.Text(foot,"");Ui.Button(foot,"닫기",Close);
        tabs.TabStripPlacement=Dock.Left;layout.Children.Add(tabs);MailTab();Appearance();StudyTab();WebTab();Welcome();Home();Documents();Records();var home=tabs.Items[5];tabs.Items.RemoveAt(5);tabs.Items.Insert(0,home);tabs.SelectedIndex=tab==5?0:tab<5?tab+1:tab;Closing+=(_,e)=>{if(busy)e.Cancel=true;};
    }
    StackPanel Page(string name){var p=new StackPanel{Margin=new(15)};tabs.Items.Add(new TabItem{Header=name,Content=new ScrollViewer{Content=p,VerticalScrollBarVisibility=ScrollBarVisibility.Auto}});return p;}
    static TextBox Field(Panel p,string title,string value){Ui.Text(p,title,12);var b=new TextBox{Text=value,Padding=new(7),MinWidth=70};p.Children.Add(b);return b;}
    async Task Act(Func<Task> f){if(busy)return;busy=true;tabs.IsEnabled=false;try{await f();}catch(Exception e){feedback.Text=MailService.Explain(e);}finally{busy=false;tabs.IsEnabled=true;}}
    void MailTab(){
        var p=Page("메일 · Drive");var account=app.Pref.Account;Ui.Text(p,"내 메일 연결",22);Ui.Text(p,"인증한 계정의 주소로만 보내요. 메일 서비스에서 발급한 앱 비밀번호를 사용하세요.",13);
        var providers=new ComboBox{ItemsSource=new[]{"Gmail","네이버"},SelectedIndex=account.Host=="smtp.naver.com"?1:0};p.Children.Add(providers);
        var address=Field(p,"내 이메일",account.Sender);Ui.Text(p,"앱 비밀번호",12);var password=new PasswordBox{Padding=new(7)};p.Children.Add(password);
        Ui.Button(p,"인증하고 저장",()=>_=Act(async()=>{bool gmail=providers.SelectedIndex==0;var email=address.Text.Trim();var next=new AccountSettings{Provider=gmail?"Gmail":"네이버",Host=gmail?"smtp.gmail.com":"smtp.naver.com",Port=465,ImplicitTls=true,Sender=email,Recipient=email,Connected=true};string secret=password.Password;
            feedback.Text="메일 서비스에 인증하고 있어요…";await MailService.CheckConnection(next,secret);app.Secrets.Write(next.CredentialKey,email,secret);var old=app.Pref.Account;app.Pref.Account=next;app.Save();if(old.Connected&&old.CredentialKey!=next.CredentialKey)app.Secrets.Delete(old.CredentialKey);password.Clear();feedback.Text="내 메일 연결 완료";}),true);
        Ui.Button(p,"기존 PawPost 내 계정 가져오기",()=>_=Act(async()=>{
            var previous=new SettingsStore(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"PawPost")).Load();
            if(!previous.Connected)previous=app.Secrets.FindLegacySelfAccount()??previous;
            if(!previous.Connected || !previous.Sender.Equals(previous.Recipient,StringComparison.OrdinalIgnoreCase) ||
                previous.Host is not ("smtp.naver.com" or "smtp.gmail.com"))throw new UserError("이 PC에 가져올 수 있는 본인용 PawPost 계정이 없어요. 위에서 인증하세요.");
            string oldKey=previous.CredentialKey.Replace("0kmMate/","PawPost/");
            string secret=app.Secrets.Read(oldKey)??throw new UserError("기존 인증 정보를 확인할 수 없어요. 위에서 다시 연결하세요.");
            await MailService.CheckConnection(previous,secret);
            app.Secrets.Write(previous.CredentialKey,previous.Sender,secret);app.Pref.Account=previous;app.Save();address.Text=previous.Sender;feedback.Text="기존 내 메일 연결을 확인했어요.";
        }));
        Ui.Button(p,"메일 연결 해제",()=>_=Act(()=>{app.Secrets.Delete(app.Pref.Account.CredentialKey);app.Pref.Account=new();app.Save();address.Clear();feedback.Text="메일 인증 정보를 삭제했어요.";return Task.CompletedTask;}));
        Ui.Text(p,"큰 파일 저장소",20);var drive=app.Delivery.Drive;var info=drive.GetSavedAccount();Ui.Text(p,info.HasSavedAccount?"저장된 Drive 계정 · "+info.AccountEmail:"Google Drive 연결 필요",13);
        Ui.Button(p,"데스크톱 OAuth JSON 선택",()=>_=Act(()=>{var picker=new OpenFileDialog{Filter="Google Desktop JSON|*.json"};if(picker.ShowDialog()==true){drive.ImportClientJson(picker.FileName);feedback.Text="설정을 읽었어요. 내 Google 계정을 연결하세요.";}return Task.CompletedTask;}));
        Ui.Button(p,"Google 계정 연결",()=>_=Act(async()=>{await drive.ConnectAsync();var quota=await drive.GetQuotaAsync();feedback.Text="Drive 연결 완료 · "+quota.AccountEmail;}));
        Ui.Button(p,"Drive 연결 해제",()=>_=Act(async()=>{await drive.DisconnectAsync();feedback.Text="Drive 연결을 해제했어요. 이미 올린 파일은 Drive에서 관리하세요.";}));
    }
    void Appearance(){
        var p=Page("호두");var v=app.Pref;Ui.Text(p,"바탕화면의 호두",23);
        var line=Ui.Text(p,"",14);var scale=new Slider{Minimum=50,Maximum=150,Value=Math.Clamp(v.Size/1.82,50,150),TickFrequency=5,IsSnapToTickEnabled=true,Margin=new(0,8,0,8)};
        p.Children.Add(scale);void SizeLabel()=>line.Text=$"크기  {scale.Value:N0}%";SizeLabel();
        scale.ValueChanged+=(_,_)=>{app.Pet.SetScale(scale.Value);SizeLabel();};Closed+=(_,_)=>app.Save();
        var presets=new WrapPanel();p.Children.Add(presets);foreach(int n in new[]{50,75,100,125,150})Ui.Button(presets,n+"%",()=>scale.Value=n);
        var pos=new WrapPanel();p.Children.Add(pos);Ui.Button(pos,"왼쪽 아래",()=>app.Pet.Place(false));Ui.Button(pos,"기본 위치 · 오른쪽 아래",()=>app.Pet.Place(true));
        Ui.Text(p,"움직임",18);var modes=new ComboBox{ItemsSource=new[]{"조용히","자연스럽게","활발하게","끄기"},SelectedItem=v.Still?"끄기":v.Motion};p.Children.Add(modes);
        modes.SelectionChanged+=(_,_)=>{v.Motion=(string)modes.SelectedItem;v.Still=false;app.Pet.Refresh();app.Save();};
        void Toggle(string name,bool initial,Action<bool> action){var box=new CheckBox{Content=name,IsChecked=initial,Margin=new(0,7,0,2)};p.Children.Add(box);box.Click+=(_,_)=>{action(box.IsChecked==true);app.Pet.Refresh();app.Save();};}
        Toggle("마우스에 반응",v.MouseReaction,x=>v.MouseReaction=x);Toggle("쓰다듬기",v.Petting,x=>v.Petting=x);
        Toggle("효과음",v.Sound,x=>v.Sound=x);Toggle("항상 위에 표시",v.AlwaysTop,x=>v.AlwaysTop=x);Toggle("투명 영역 클릭 통과",v.ClickThrough,x=>v.ClickThrough=x);
        Toggle("전체화면에서 자동 숨기기",v.HideFullscreen,x=>v.HideFullscreen=x);Toggle("화면 가장자리 정렬",v.SnapEdges,x=>v.SnapEdges=x);
    }
    void Home(){var p=Page("홈");Ui.Text(p,"호두의 우편함",27);Ui.Text(p,$"보관한 파일 {app.Pref.Shelf.Count}개   ·   보낸 우편 {app.Jobs.Jobs.Count(j=>j.State==JobState.Sent)}건");
        Ui.Button(p,"파일 보내기",()=>{Close();Ui.Pick(app);},true);Ui.Button(p,"AI 서류 작성",()=>{Close();Ui.Pick(app,true);});Ui.Text(p,"연결 상태",18);Ui.Text(p,(app.Pref.Account.Connected?"내 메일 연결됨":"내 메일 연결 필요")+"   ·   "+(app.Delivery.Drive.GetConnection().Connected?"Drive 연결됨":"Drive 미연결"));
        Ui.Text(p,$"0km MATE {typeof(Settings).Assembly.GetName().Version?.ToString(3)}   ·   Windows x64",12);}
    void Documents(){var p=Page("내 정보 · 서명");Ui.Text(p,"문서에 쓸 내 정보",24);Ui.Text(p,"신청서에 사용할 프로필과 본인 서명을 이 PC에 보관해요.");Ui.Button(p,"프로필 관리",()=>app.Documents("profiles"),true);Ui.Button(p,"서명 관리",()=>app.Documents("signatures"));Ui.Button(p,"저장 양식 관리",()=>app.Documents("templates"));}
    void Records(){var p=Page("가방 · 기록");Ui.Text(p,"우편 가방과 전송 기록",24);Ui.Button(p,"우편 가방",()=>app.Shelf.Show(),true);Ui.Button(p,"보낸 기록",app.History);}
    void Welcome(){var p=Page("시작 안내");Ui.Text(p,"호두에게 첫 우편 건네기",23);Ui.Text(p,"탐색기 파일을 호두에게 놓아 보세요. 호두가 가방에 담으면 보낼 방법을 고를 수 있어요.");
        Ui.Button(p,"연습 우편 건네기",async()=>{Close();await app.Pet.Animate(false);MessageBox.Show("연습 우편을 담았어요. 실제 파일을 보내려면 호두를 클릭하고 파일 보내기를 선택하세요.","첫 우편 체험");},true);Ui.Button(p,"내 메일 연결",()=>tabs.SelectedIndex=1);Ui.Button(p,"내 정보 등록",()=>app.Documents("profiles"));Ui.Button(p,"내 서명 등록",()=>app.Documents("signatures"));Ui.Button(p,"사용 시작",Close);}
    void StudyTab(){
        var p=Page("공부 · 업무");var prefs=app.Pref;Ui.Text(p,"바탕화면 한 줄",22);var mode=new ComboBox{ItemsSource=new[]{"공부","업무","일반"},SelectedItem=prefs.Mode};p.Children.Add(mode);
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
    void WebTab(){var p=Page("PC 연결");Ui.Text(p,"개인 0km와 연결",22);Ui.Text(p,"이 PC에서 0km 마이페이지를 열고 일회용 코드를 입력하세요. 웹의 기존 집중 시간만 읽어와요.");
        Ui.Button(p,"AI 연결 설정",()=>app.Documents("api"));Ui.Button(p,"저장 양식 관리",()=>app.Documents("templates"));
        Ui.Button(p,"2분 연결 코드 표시",()=>{feedback.Text=app.Pair?.NewCode()??"연결 서비스를 열 수 없어요.";});
        Ui.Button(p,"PC 연결 해제",()=>{app.Pair?.Forget();feedback.Text="연결을 해제했어요.";});
        Ui.Button(p,"내 정보와 서명 관리",()=>app.Documents("profiles"));
    }
}
