using System.Security.Cryptography;
namespace Hodu;
public record StoredFile(string Id,string Name,long Bytes,string Session);
public sealed class Shelf {
    readonly MateApp app;
    readonly string store=Path.Combine(MateApp.Root,"bag-store");
    readonly string open=Path.Combine(MateApp.Root,"bag-open");
    public Shelf(MateApp app){this.app=app;Directory.CreateDirectory(store);Directory.CreateDirectory(open);foreach(var d in Directory.EnumerateDirectories(open)){if(Guid.TryParseExact(Path.GetFileName(d),"N",out _))Directory.Delete(d,true);}}
    static void Transform(string src,string dest,bool seal){
        using var input=File.OpenRead(src);using var output=new FileStream(dest,FileMode.CreateNew,FileAccess.Write,FileShare.None);
        if(seal){var buf=new byte[1024*1024];using var writer=new BinaryWriter(output);int n;while((n=input.Read(buf,0,buf.Length))>0){var blob=ProtectedData.Protect(buf.AsSpan(0,n).ToArray(),null,DataProtectionScope.CurrentUser);writer.Write(blob.Length);writer.Write(blob);}writer.Write(0);}
        else{using var reader=new BinaryReader(input);while(true){int n=reader.ReadInt32();if(n==0){if(input.Position!=input.Length)throw new InvalidDataException();break;}if(n<1||n>2*1024*1024)throw new InvalidDataException();var blob=reader.ReadBytes(n);if(blob.Length!=n)throw new EndOfStreamException();output.Write(ProtectedData.Unprotect(blob,null,DataProtectionScope.CurrentUser));}}
    }
    public async Task Hold(string[] paths){
        var session=app.Pref.Focus?.ToLocalTime().ToString("yyyy-MM-dd HH:mm")??(app.Pair?.Focusing==true?"웹 공부 · "+DateTime.Today.ToString("MM-dd"):"일반");
        var added=new List<StoredFile>();var created=new List<string>();
        try{foreach(string p in paths){var id=Guid.NewGuid().ToString("N");var dest=Path.Combine(store,id);created.Add(dest);await Task.Run(()=>Transform(p,dest,true));added.Add(new(id,Path.GetFileName(p),new FileInfo(p).Length,session));}
            app.Pref.Shelf.AddRange(added);app.Save();}
        catch{foreach(var item in added)app.Pref.Shelf.Remove(item);foreach(var f in created)File.Delete(f);throw;}
    }
    public void Show(){
        var w=new Window();Ui.Style(w,"0km MATE · 우편 가방",575,500);
        var p=new StackPanel{Margin=new(22)};w.Content=p;Ui.Text(p,"보관한 우편",23);var stats=Ui.Text(p,"");
        var list=new ListBox{Height=218,SelectionMode=SelectionMode.Extended};p.Children.Add(list);var buttons=new WrapPanel();p.Children.Add(buttons);
        void Refresh(){list.Items.Clear();foreach(var f in app.Pref.Shelf)list.Items.Add(new ListBoxItem{Content=$"{f.Name}   ·   {Sizes.Format(f.Bytes)}   ·   {f.Session}",Tag=f});stats.Text=$"{list.Items.Count}개   ·   {Sizes.Format(app.Pref.Shelf.Sum(i=>i.Bytes))}";}
        StoredFile[] Selected()=>list.SelectedItems.Cast<ListBoxItem>().Select(i=>(StoredFile)i.Tag).ToArray();
        async Task Prepare(StoredFile[] chosen){if(chosen.Length==0)return;w.IsEnabled=false;
            try{var paths=new List<string>();foreach(var f in chosen){var d=Path.Combine(open,Guid.NewGuid().ToString("N"));Directory.CreateDirectory(d);var dest=Path.Combine(d,Path.GetFileName(f.Name));await Task.Run(()=>Transform(Path.Combine(store,f.Id),dest,false));paths.Add(dest);}w.Close();app.OpenBag(paths.ToArray());}
            catch(Exception e){Ui.Error(e);w.IsEnabled=true;}}
        Ui.Button(buttons,"선택 전송 준비",()=>_=Prepare(Selected()),true);Ui.Button(buttons,"전체 준비",()=>_=Prepare(app.Pref.Shelf.ToArray()));
        Ui.Button(buttons,"보관 해제",()=>{var picked=Selected();if(picked.Length==0||MessageBox.Show($"보관 사본 {picked.Length}개를 삭제할까요?","우편 가방",MessageBoxButton.YesNo)!=MessageBoxResult.Yes)return;
            foreach(var f in picked)app.Pref.Shelf.Remove(f);app.Save();foreach(var f in picked)File.Delete(Path.Combine(store,f.Id));Refresh();});Ui.Button(buttons,"파일 추가",()=>{w.Close();Ui.Pick(app);});
        Ui.Button(buttons,"미리보기",async()=>{
            var files=Selected();if(files.Length!=1){MessageBox.Show("미리볼 파일을 한 개 선택하세요.");return;}var f=files[0];
            if(!Path.GetExtension(f.Name).Equals(".pdf",StringComparison.OrdinalIgnoreCase)){MessageBox.Show($"{f.Name}\\n{Path.GetExtension(f.Name)} · {Sizes.Format(f.Bytes)} · {f.Session}","파일 정보");return;}
            var folder=Path.Combine(open,Guid.NewGuid().ToString("N"));var dest=Path.Combine(folder,"preview.pdf");w.IsEnabled=false;
            try{Directory.CreateDirectory(folder);await Task.Run(()=>Transform(Path.Combine(store,f.Id),dest,false));await Bag.Pdf("view",dest);}
            catch(Exception ex){Ui.Error(ex);}finally{File.Delete(dest);if(Directory.Exists(folder))Directory.Delete(folder);w.IsEnabled=true;}
        });Ui.Text(p,"Ctrl로 여러 파일을 선택할 수 있어요. 보관 해제는 가방 속 사본에 적용돼요.",12);Refresh();w.ShowDialog();
    }
}
