using System.Diagnostics;
using System.Security.Cryptography;
using Microsoft.Win32;
using System.Windows.Threading;
namespace Hodu;
public sealed class Bag : Window {
    readonly MateApp app; readonly StackPanel body=new(){Margin=new(24)};
    readonly ListBox list=new(){MinHeight=70,MaxHeight=170};
    readonly List<string> sources=[];readonly Dictionary<string,string> edits=new(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<string,string> originalHashes=new(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<string,string> editedFrom=new(StringComparer.OrdinalIgnoreCase);
    readonly string job=Guid.NewGuid().ToString("N");
    readonly TextBlock detail,status;readonly Button send,cancel,preview,save,edit,sign,remove,add,settings;
    readonly CheckBox link=new(){Content="내 Google Drive에 비공개 업로드하고 내 주소에 읽기 링크 보내기",Margin=new(0,8,0,8)};
    PackageDraft? draft;int version;CancellationTokenSource? prepare,grace;bool sending,editing,requiresLink,closed;
    public bool ClosedAlready=>closed;
    public bool Locked=>sending||editing;
    public Bag(MateApp app){
        this.app=app;Ui.Style(this,"0km MATE · 호두의 파일 가방",540,670);Content=new ScrollViewer{Content=body,VerticalScrollBarVisibility=ScrollBarVisibility.Auto};Ui.Text(body,"호두의 항공 우편",13);Ui.Text(body,"호두의 파일 가방",26);
        status=Ui.Text(body,"보낼 파일을 선택하거나 호두에게 놓아 주세요.");var fileDetails=new Expander{Header="파일별 작업",IsExpanded=true,Margin=new(0,9,0,9)};
        var filePanel=new StackPanel();fileDetails.Content=filePanel;filePanel.Children.Add(list);
        var actions=new WrapPanel();body.Children.Add(actions);
        var tools=new WrapPanel();filePanel.Children.Add(tools);
        add=Ui.Button(tools,"파일 추가",()=>Ui.Pick(app));remove=Ui.Button(tools,"선택 빼기",()=>{if(list.SelectedIndex>=0){var p=sources[list.SelectedIndex];sources.RemoveAt(list.SelectedIndex);edits.Remove(p);_=Prepare();}});
        edit=Ui.Button(actions,"0km AI로 작성",()=>_=Edit(false));sign=Ui.Button(tools,"본인 서명 넣기",()=>_=Edit(true));
        Ui.Button(tools,"선택 파일 원본 사용",()=>{if(!Locked&&list.SelectedIndex>=0){edits.Remove(sources[list.SelectedIndex]);_=Prepare();}});
        Ui.Button(actions,"가방에 보관하기",()=>{_=Hold();});
        Ui.Button(tools,"선택한 파일만 준비",()=>{int i=list.SelectedIndex;if(Locked||i<0)return;var chosen=sources[i];sources.Clear();sources.Add(chosen);_=Prepare();});
        detail=Ui.Text(body,"");body.Children.Add(link);link.Visibility=Visibility.Collapsed;link.Click+=(_,_)=>{InvalidateApproval();RefreshPlan();};
        var review=new WrapPanel();body.Children.Add(review);preview=Ui.Button(review,"결과물 확인",()=>_=Preview());save=Ui.Button(review,"PC에 저장",()=>_=Export());
        settings=Ui.Button(review,"메일 · Drive 연결",()=>app.Settings(0));body.Children.Add(fileDetails);
        send=Ui.Button(body,"내 메일로 보내기",()=>_=Send(),true);cancel=Ui.Button(body,"전송 취소",()=>{InvalidateApproval();status.Text="전송을 취소했어요.";RefreshPlan();});

        Closing+=(_,e)=>{if(Locked){e.Cancel=true;return;}closed=true;InvalidateApproval();prepare?.Cancel();draft?.Dispose();CleanupEdits();};
        list.SelectionChanged+=(_,_)=>{if(send!=null)RefreshPlan();};RefreshPlan();
        if(app.Pref.Pending.Length>0){var pending=app.Pref.Pending.ToArray();var recover=Ui.Button(body,"이전 작업 원본 다시 열기",()=>Add(pending));recover.Click+=(_,_)=>recover.Visibility=Visibility.Collapsed;}
    }
    string EditDir=>Path.Combine(MateApp.Root,"editing",job);
    void CleanupEdits(){if(!Directory.Exists(EditDir))return;foreach(var p in Directory.GetFiles(EditDir))File.Delete(p);foreach(var d in Directory.GetDirectories(EditDir)){foreach(var p in Directory.GetFiles(d))File.Delete(p);Directory.Delete(d);}Directory.Delete(EditDir);}
    async Task Hold(){if(Locked||draft==null)return;InvalidateApproval();editing=true;RefreshPlan();try{await app.Shelf.Hold(sources.Select(p=>edits.GetValueOrDefault(p,p)).ToArray());app.Pref.Pending=[];app.Save();editing=false;Close();}
        catch(Exception ex){Ui.Error(ex);}finally{editing=false;if(!closed)RefreshPlan();}}
    static string Hash(string p){using var f=File.OpenRead(p);return Convert.ToHexString(SHA256.HashData(f));}
    void Add(string[] paths)=>_=Receive(paths,null);
    public async Task<bool> Receive(string[] paths,Point? origin){
        if(Locked){MessageBox.Show("현재 작업이 끝난 뒤 추가해 주세요.");return false;}
        try{
            foreach(var p in paths){if(!Path.IsPathFullyQualified(p)||!File.Exists(p)||Path.GetExtension(p).ToLowerInvariant() is ".lnk" or ".url" or ".website" ||(File.GetAttributes(p)&(FileAttributes.ReparsePoint|FileAttributes.Directory|FileAttributes.Offline))!=0)throw new UserError("PC에 저장된 일반 파일을 선택해 주세요. 폴더·링크·온라인 전용 파일은 지원하지 않아요.");}
            if(sources.Count>0&&paths.Any(p=>!sources.Contains(p,StringComparer.OrdinalIgnoreCase))&&MessageBox.Show("현재 가방에 파일을 추가할까요?","호두의 가방",MessageBoxButton.YesNo)!=MessageBoxResult.Yes)return false;
            foreach(var p in paths)if(!sources.Contains(p,StringComparer.OrdinalIgnoreCase))sources.Add(p);
            var receive=origin.HasValue?app.Pet.Animate(false,sources.Count>1,origin):Task.CompletedTask;
            var expected=version+1;
            await Prepare();
            if(closed||version!=expected||draft==null)return false;
            await receive;
            return !closed&&version==expected&&draft!=null;
        }catch(Exception e){Ui.Error(e);return false;}
    }
    public void InvalidateApproval(){grace?.Cancel();}
    async Task Prepare(){
        int rev=++version;InvalidateApproval();prepare?.Cancel();var tokenSource=new CancellationTokenSource();prepare=tokenSource;var ct=tokenSource.Token;
        draft?.Dispose();draft=null;requiresLink=false;link.IsChecked=false;
        app.Pref.Pending=sources.ToArray();app.Save();var paths=sources.ToArray();var outputs=paths.Select(p=>edits.GetValueOrDefault(p,p)).ToArray();list.ItemsSource=outputs.Select(Path.GetFileName).ToArray();list.SelectedIndex=paths.Length-1;originalHashes.Clear();
        status.Text=paths.Length>1?"ZIP 압축 중 · 완료하면 실제 크기를 표시해요…":paths.Length==1?"가방에 담고 있어요…":"가방이 비었어요.";RefreshPlan();
        try{if(paths.Length==0)return;
            var hashes=await Task.Run(()=>paths.ToDictionary(p=>p,Hash,StringComparer.OrdinalIgnoreCase),ct);
            if(rev!=version||closed)return;
            foreach(var p in paths)if(edits.ContainsKey(p)&&editedFrom.GetValueOrDefault(p)!=hashes[p])throw new UserError("원본 PDF가 바뀌었어요. 원본 사용을 선택하고 다시 작성해 주세요.");
            var fresh=await app.Pack.PrepareAsync(outputs,ct:ct);
            if(closed||rev!=version){fresh.Dispose();return;}
            draft=fresh;if(fresh.IsZip)fresh.AttachmentName="호두의 우편.zip";
            foreach(var pair in hashes)originalHashes[pair.Key]=pair.Value;
            status.Text=fresh.IsZip?"ZIP 꾸러미를 닫았어요. 보낼 내용을 확인해 주세요.":"파일을 가방에 담았어요. 원본 또는 작성할 PDF를 선택하세요.";
            RefreshPlan();
        }catch(OperationCanceledException){}catch(Exception e){if(!closed&&rev==version)status.Text=MailService.Explain(e);}
        finally{if(prepare==tokenSource)prepare=null;tokenSource.Dispose();}
    }
    public void RefreshPlan(){
        bool ready=draft!=null&&!Locked;bool waiting=grace!=null;var a=app.Pref.Account;
        bool large=draft!=null&&(requiresLink||!new EmailAttachmentPolicy().Assess(draft,a).CanSend);
        link.Visibility=large?Visibility.Visible:Visibility.Collapsed;
        detail.Text=draft==null?"":$"{draft.Contents.Count}개 파일 · {draft.AttachmentName}  ·  {Sizes.Format(draft.OriginalBytes)} → {Sizes.Format(draft.PackedBytes)}\n{string.Join("  ·  ",draft.Contents.Select(x=>x.Name))}\n받는 사람  {(a.Connected?a.Sender:"메일 미연결 · PC 저장 가능")}"+
          (large?"\n"+(app.Delivery.Drive.GetConnection().Connected?"Google Drive · 내 계정에만 읽기 공유. 직접 삭제할 때까지 보관됩니다.":"저장소 연결 필요 · 지금 PC에 저장할 수 있어요."):"");
        send.Content=large?"비공개 링크 보내기":draft?.IsZip==true?"ZIP으로 묶어 보내기":edits.Count>0?"작성한 사본 보내기":"원본 보내기";
        cancel.Visibility=waiting?Visibility.Visible:Visibility.Collapsed;send.IsEnabled=ready&&!waiting&&a.Connected&&(!large||(link.IsChecked==true&&app.Delivery.Drive.GetConnection().Connected));
        preview.IsEnabled=save.IsEnabled=ready&&!waiting;cancel.IsEnabled=waiting&&!sending;settings.IsEnabled=!Locked;
        bool pdf=list.SelectedIndex<sources.Count&&list.SelectedIndex>=0&&Path.GetExtension(sources[list.SelectedIndex]).Equals(".pdf",StringComparison.OrdinalIgnoreCase);edit.Visibility=sign.Visibility=pdf?Visibility.Visible:Visibility.Collapsed;edit.IsEnabled=sign.IsEnabled=ready&&pdf;add.IsEnabled=remove.IsEnabled=!Locked;link.IsEnabled=!Locked;
    }
    public async Task Edit(bool signed){
        int i=list.SelectedIndex;if(i<0||Path.GetExtension(sources[i]).ToLowerInvariant()!=".pdf"){MessageBox.Show("목록에서 작성할 PDF 한 개를 선택하세요.");return;}
        InvalidateApproval();var p=sources[i];int rev=version;editing=true;RefreshPlan();var dir=Path.Combine(EditDir,Guid.NewGuid().ToString("N"));Directory.CreateDirectory(dir);
        var output=Path.Combine(dir,Path.GetFileNameWithoutExtension(p)+(signed?"_서명본":"_작성본")+".pdf");
        try{var before=await Task.Run(()=>Hash(p));app.Pet.Motion.Cue("analyze");var result=await Pdf(signed?"sign":"fill",p,output);if(result==0&&rev==version&&File.Exists(output)){edits[p]=output;editedFrom[p]=before;await Prepare();}}
        catch(Exception ex){Ui.Error(ex);}finally{editing=false;RefreshPlan();}
    }
    internal static async Task<int> Pdf(params string[] args){
        var start=new ProcessStartInfo(Path.Combine(AppContext.BaseDirectory,"pdf","MatePdf.exe")){UseShellExecute=false};
        foreach(var arg in args)start.ArgumentList.Add(arg);using var proc=Process.Start(start)??throw new IOException("PDF 도구를 열 수 없어요.");await proc.WaitForExitAsync();return proc.ExitCode;
    }
    async Task Preview(){
        if(draft==null)return;var d=draft;editing=true;RefreshPlan();
        try{if(Path.GetExtension(d.AttachmentName).Equals(".pdf",StringComparison.OrdinalIgnoreCase))await Pdf("view",d.PayloadPath);
            else MessageBox.Show(d.AttachmentName+"\n\n"+string.Join("\n",d.Contents.Select(x=>x.Name+"   "+Sizes.Format(x.Size)))+"\n\nSHA-256\n"+d.PayloadSha256,"실제 보낼 파일");}
        catch(Exception ex){Ui.Error(ex);}finally{editing=false;RefreshPlan();}
    }
    async Task Export(){
        if(draft==null)return;var d=draft;var dialog=new SaveFileDialog{FileName=d.AttachmentName,OverwritePrompt=true};if(dialog.ShowDialog()!=true)return;
        if(sources.Contains(dialog.FileName,StringComparer.OrdinalIgnoreCase)){MessageBox.Show("원본과 다른 이름으로 저장하세요.");return;}
        editing=true;RefreshPlan();try{await Task.Run(()=>File.Copy(d.PayloadPath,dialog.FileName,true));app.Record(dialog.FileName,"PC 저장 완료");app.Pet.Motion.Cue("happy");status.Text="PC에 저장했어요. "+dialog.FileName;}catch(Exception e){Ui.Error(e);}finally{editing=false;RefreshPlan();}
    }
    async Task Send(){
        if(draft==null||grace!=null||Locked)return;
        var d=draft;int rev=version;var a=app.Pref.Account;var useLink=link.Visibility==Visibility.Visible&&link.IsChecked==true;
        var target=app.Delivery.Drive.GetConnection();var hashes=originalHashes.ToArray();var wait=new CancellationTokenSource();grace=wait;RefreshPlan();
        try{
            for(int i=5;i>0;i--){status.Text=$"{i}초 뒤 {(useLink?"Drive 업로드":"메일 전송")} · 지금 취소할 수 있어요.";await Task.Delay(1000,wait.Token);}
            await Task.Run(()=>{foreach(var p in hashes){wait.Token.ThrowIfCancellationRequested();if(Hash(p.Key)!=p.Value)throw new UserError("원본이 변경됐어요. 가방에서 빼고 다시 추가해 주세요.");}if(Hash(d.PayloadPath)!=d.PayloadSha256)throw new UserError("결과물이 변경됐어요. 다시 준비해 주세요.");},wait.Token);
            wait.Token.ThrowIfCancellationRequested();if(closed||rev!=version||a!=app.Pref.Account||useLink&&!Equals(target,app.Delivery.Drive.GetConnection()))return;
            sending=true;RefreshPlan();status.Text="전송 계획과 서버 한도를 확인하고 있어요…";
            var assessed=await app.Delivery.AssessAsync(d,a);
            if(assessed.CanSend==useLink){requiresLink=!assessed.CanSend;link.IsChecked=false;status.Text="전송 방식이 바뀌었어요. 다시 확인하고 보내 주세요.";return;}
            status.Text=useLink?"내 Google Drive에 올리고 있어요…":"메일 서비스에 접수 중…";
            var failed=app.Jobs.Jobs.LastOrDefault(j=>j.Fingerprint==MailService.Fingerprint(d,a)&&j.State==JobState.Failed&&j.CloudLink==null);
            MailJob sent;
            if(failed!=null&&!useLink&&failed.Files.SingleOrDefault()?.Sha256==d.PayloadSha256){await app.Mail.RetryAsync(failed);sent=failed;}
            else sent=await app.Delivery.SendAsync(d,a,useLink?new(a.Recipient,d.PayloadSha256):null);
            if(sent.State!=JobState.Sent){app.Pet.Motion.Cue("head");status.Text=sent.Detail+" · 연결과 보낸 편지함을 확인한 뒤 다시 시도하세요.";return;}
            status.Text="발송 접수 완료 · 메일 서버가 우편을 받았어요.";_=app.Pet.Animate(true);app.Pref.Pending=[];app.Save();draft=null;d.Dispose();sources.Clear();edits.Clear();list.ItemsSource=null;
        }catch(OperationCanceledException){}catch(Exception e){status.Text=MailService.Explain(e);}
        finally{sending=false;if(grace==wait)grace=null;wait.Dispose();if(!closed)RefreshPlan();}
    }
}
