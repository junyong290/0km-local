using Microsoft.Win32;
namespace Hodu;
public sealed class Settings:Window {
    readonly MateApp app;readonly TextBlock feedback;readonly TabControl tabs=new();bool busy;
    public Settings(MateApp app){
        this.app=app;Ui.Style(this,"0km MATE · 설정",465,620);var layout=new DockPanel{Margin=new(18)};Content=layout;
        var foot=new StackPanel();DockPanel.SetDock(foot,Dock.Bottom);layout.Children.Add(foot);feedback=Ui.Text(foot,"");Ui.Button(foot,"닫기",Close);
        layout.Children.Add(tabs);MailTab();StudyTab();WebTab();Closing+=(_,e)=>{if(busy)e.Cancel=true;};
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
    void StudyTab(){
        var p=Page("공부 · 업무");var prefs=app.Pref;Ui.Text(p,"바탕화면 한 줄",22);var mode=new ComboBox{ItemsSource=new[]{"공부","업무"},SelectedItem=prefs.Mode};p.Children.Add(mode);
        var goal=Field(p,"오늘 집중 목표 (분)",prefs.Goal.ToString());
        Ui.Button(p,prefs.Focus.HasValue?"로컬 집중 종료":"로컬 집중 시작",()=>{if(prefs.Token!=""){feedback.Text="연결한 웹의 집중 세션을 사용해요.";return;}prefs.Focus=prefs.Focus.HasValue?null:DateTimeOffset.Now;app.Save();app.Pet.Refresh();Close();});
        var elapsed=prefs.Focus.HasValue?(int)(DateTimeOffset.Now-prefs.Focus.Value).TotalMinutes:0;
        Ui.Text(p,app.Pair?.StudyDetail??$"오늘 목표 {prefs.Goal}분 · 남은 시간 {Math.Max(0,prefs.Goal-elapsed)}분",13);
        Ui.Text(p,"예상 급여",18);Ui.Text(p,"월급 ÷ 기준 근무일수 × 오늘 근무시간 비율. 주말·등록 휴일과 휴식 한 시간을 제외해요.",12);
        var work=new StackPanel();var exp=new Expander{Header="금액 보기 · 업무 일정 설정",Content=work,IsExpanded=false};p.Children.Add(exp);
        var salary=Field(work,"월급 (원)",prefs.Salary.ToString("0"));var days=Field(work,"월 기준 근무일수",prefs.Days.ToString());var start=Field(work,"출근 (HH:mm)",Workday.Time(prefs.Start));var end=Field(work,"퇴근 (HH:mm)",Workday.Time(prefs.End));var pause=Field(work,"1시간 휴식 시작 (HH:mm)",Workday.Time(prefs.Break));var holidays=Field(work,"휴일 (yyyy-MM-dd, 쉼표로 구분)",prefs.Holidays);
        var amount=Ui.Text(work,"",14);
        void UpdateAmount()=>amount.Text=prefs.Salary>0?$"오늘 예상 누적액 {Workday.Income(prefs,DateTime.Now):N0}원":"월급을 입력해 주세요.";
        var ticker=new System.Windows.Threading.DispatcherTimer{Interval=TimeSpan.FromSeconds(1)};
        ticker.Tick+=(_,_)=>UpdateAmount();exp.Expanded+=(_,_)=>{UpdateAmount();ticker.Start();};exp.Collapsed+=(_,_)=>ticker.Stop();Closed+=(_,_)=>ticker.Stop();
        var still=new CheckBox{Content="캐릭터 동작 줄이기",IsChecked=prefs.Still,Margin=new(0,10,0,8)};p.Children.Add(still);
        string startup=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup),"0km MATE.lnk");
        var auto=new CheckBox{Content="Windows 로그인 시 실행",IsChecked=File.Exists(startup)};p.Children.Add(auto);
        Ui.Button(p,"위젯 설정 저장",()=>{if(!int.TryParse(goal.Text,out int g)||g<1||g>1440||!decimal.TryParse(salary.Text,out decimal pay)||pay<0||pay>1000000000||!decimal.TryParse(days.Text,out decimal n)||n<1||n>31||!Workday.Minutes(start.Text,out int s)||!Workday.Minutes(end.Text,out int e)||!Workday.Minutes(pause.Text,out int rest)||e<=s||e-s<=Math.Max(0,Math.Min(e,rest+60)-Math.Max(s,rest))||holidays.Text.Split(',',StringSplitOptions.RemoveEmptyEntries).Any(x=>!DateOnly.TryParseExact(x.Trim(),"yyyy-MM-dd",out _))){feedback.Text="목표·근무일·시간·휴일 형식을 확인하세요.";return;}prefs.Goal=g;prefs.Mode=(string)mode.SelectedItem;prefs.Salary=pay;prefs.Days=n;prefs.Start=s;prefs.End=e;prefs.Break=rest;prefs.Holidays=holidays.Text;prefs.Still=still.IsChecked==true;app.Save();if(auto.IsChecked==true){dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")!)!;dynamic shortcut=shell.CreateShortcut(startup);shortcut.TargetPath=Environment.ProcessPath;shortcut.Arguments="--background";shortcut.Save();}else File.Delete(startup);app.Pet.Refresh();Close();},true);
        Ui.Button(p,"급여 정보 삭제",()=>{app.Pref.Salary=0;app.Save();Close();});
    }
    void WebTab(){var p=Page("PC 연결");Ui.Text(p,"개인 0km와 연결",22);Ui.Text(p,"이 PC에서 0km 마이페이지를 열고 일회용 코드를 입력하세요. 웹의 기존 집중 시간만 읽어와요.");
        Ui.Button(p,"2분 연결 코드 표시",()=>{feedback.Text=app.Pair?.NewCode()??"연결 서비스를 열 수 없어요.";});
        Ui.Button(p,"PC 연결 해제",()=>{app.Pair?.Forget();feedback.Text="연결을 해제했어요.";});
        Ui.Button(p,"저장한 문서 프로필 · 서명 삭제",()=>{if(MessageBox.Show("저장된 서명·프로필·양식 매핑을 삭제할까요?","내 정보",MessageBoxButton.YesNo)==MessageBoxResult.Yes){File.Delete(Path.Combine(MateApp.Root,"document-profile.bin"));feedback.Text="서류 작성 정보를 삭제했어요.";}});
    }
}
