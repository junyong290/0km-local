using MimeKit;
namespace PawPost.Core;
public record Recipient(string Name,string Email,bool Favorite=false,DateTimeOffset? LastUsed=null)
{
    public string Display=>(Favorite?"★ ":LastUsed!=null?"최근 · ":"")+ToString();
    public override string ToString()=>string.IsNullOrWhiteSpace(Name)?Email:$"{Name} · {Email}";
}
public sealed class RecipientStore
{
    readonly string path;readonly List<Recipient> items;
    public RecipientStore(string root){path=Path.Combine(root,"recipients.json");items=Disk.Read<List<Recipient>>(path)??[];}
    public IReadOnlyList<Recipient> Favorites=>items.Where(x=>x.Favorite).OrderBy(x=>x.Name).ToArray();
    public IReadOnlyList<Recipient> Recent=>items.Where(x=>x.LastUsed!=null).OrderByDescending(x=>x.LastUsed).Take(12).ToArray();
    public IReadOnlyList<Recipient> All=>items.ToArray();
    public static string Validate(string email)
    {
        email=email.Trim();if(email.Contains('\r')||email.Contains('\n')||!MailboxAddress.TryParse(email,out var m)||m.Address!=email)throw new UserError("받는 이메일 주소를 확인해 주세요.");return email;
    }
    public void Save(string name,string email,bool favorite)
    {
        email=Validate(email);var old=items.FirstOrDefault(x=>x.Email.Equals(email,StringComparison.OrdinalIgnoreCase));
        items.RemoveAll(x=>x.Email.Equals(email,StringComparison.OrdinalIgnoreCase));items.Add(new(name.Trim(),email,favorite,old?.LastUsed));Persist();
    }
    public void Remember(string email)
    {
        email=Validate(email);var old=items.FirstOrDefault(x=>x.Email.Equals(email,StringComparison.OrdinalIgnoreCase));items.RemoveAll(x=>x.Email.Equals(email,StringComparison.OrdinalIgnoreCase));items.Add((old??new("",email)) with{LastUsed=DateTimeOffset.UtcNow});Persist();
    }
    public void Remove(string email){items.RemoveAll(x=>x.Email.Equals(email,StringComparison.OrdinalIgnoreCase));Persist();}
    void Persist()=>Disk.Write(path,items);
}
