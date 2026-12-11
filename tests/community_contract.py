"""Real local two-user acceptance. Only touches uniquely named, synthetic QA data."""
import concurrent.futures
import datetime
import http.cookiejar
import json
from pathlib import Path
import secrets
import urllib.error
import urllib.request
import uuid

BASE="http://127.0.0.1:18385/api/v1"
LOG=Path(__file__).resolve().parent/"evidence/server/community-contract.json"


class Browser:
    def __init__(self):
        self.http=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.token=None
        self.refresh()

    def refresh(self):
        self.token=self.call("GET","/auth/csrf")["token"]

    def call(self,verb,path,body=None,status=200):
        headers={"Accept":"application/json"}
        if verb!="GET":
            headers.update({"Content-Type":"application/json","X-CSRF-TOKEN":self.token,"Idempotency-Key":str(uuid.uuid4())})
        req=urllib.request.Request(BASE+path,data=json.dumps(body).encode() if body is not None else None,headers=headers,method=verb)
        try: response=self.http.open(req,timeout=25)
        except urllib.error.HTTPError as exc: response=exc
        with response:
            code=response.status
            raw=response.read()
        if code!=status: raise AssertionError(f"{verb} {path}: expected {status}, got {code}")
        return json.loads(raw) if raw else {}


def credentials(prefix):
    unique=uuid.uuid4().hex[:13]
    return {"nickname":prefix+unique,"email":unique+"@study.invalid","password":secrets.token_hex(22)}


def main():
    health=Browser().call("GET","/health")
    if health.get("database")!="zkm_v5_studio": raise ValueError("Unexpected test target")
    a,b=Browser(),Browser()
    a_info,b_info=credentials("qaA"),credentials("qaB")
    testid=uuid.uuid4().hex[:16]
    checks=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        def attempt(client):
            try: return client.call("POST","/auth/signup",a_info)
            except AssertionError as exc:
                if "got 409" not in str(exc): raise
                return None
        signup=list(pool.map(attempt,(a,b)))
    assert sum(v is not None for v in signup)==1
    if signup[0] is None: a,b=b,a
    a.refresh()
    aid=a.call("GET","/me")["id"]
    b.refresh()
    b.call("POST","/auth/signup",{**b_info,"email":"invalid"},422)
    bid=b.call("POST","/auth/signup",b_info)["id"]
    b.refresh()
    checks.append("AT005: same identity concurrently submitted twice; one success, one 409; malformed email rejected then corrected")
    a.call("POST","/auth/logout",{})
    a.call("GET","/me",status=401)
    a.refresh()
    a.call("POST","/auth/login",{"email":a_info["email"],"password":"wrong-password"},401)
    a.call("GET","/me",status=401)
    a.refresh()
    a.call("POST","/auth/login",{"email":a_info["email"],"password":a_info["password"]})
    a.refresh()
    assert a.call("GET","/me")["id"]==aid
    checks.append("AT006: failed login has no identity, valid login restores same DB profile, logout revokes HTTP session")
    for _ in range(2): a.call("PUT","/members/"+bid+"/follow",{})
    assert [m["id"] for m in a.call("GET","/members/"+aid+"/following")]==[bid]
    assert [m["id"] for m in b.call("GET","/members/"+bid+"/followers")]==[aid]
    assert b.call("GET","/members/"+bid+"/following")==[]
    a.call("PUT","/members/"+aid+"/follow",{},422)
    for _ in range(2): a.call("DELETE","/members/"+bid+"/follow")
    assert b.call("GET","/members/"+bid)["followerCount"]==0
    checks.append("AT011: directed membership, count, duplicate follow, repeated unfollow and self-follow")
    posts=[]
    try:
        for i in range(31):
            p=a.call("POST","/posts",{"title":testid+"-"+str(i),"category":"QUESTION","body":"acceptance check"})
            posts.append(p["id"])
        page0=a.call("GET","/posts?q="+testid+"&category=QUESTION&page=0")
        page1=a.call("GET","/posts?q="+testid+"&category=QUESTION&page=1")
        assert len(page0)==30 and len(page1)==1 and {p["id"] for p in [*page0,*page1]}==set(posts)
        pid=posts[-1]
        b.call("PATCH","/posts/"+pid,{"title":"other user"},403)
        updated=a.call("PATCH","/posts/"+pid,{"title":testid+" edited"})
        assert updated["title"]==a.call("GET","/posts/"+pid)["title"]
        a.call("POST","/posts",{"title":"","body":"note","category":"FREE"},422)
        parent="/posts/"+pid+"/comments"
        comment=b.call("POST",parent,{"body":"first"})
        cid="/comments/"+comment["id"]
        a.call("PATCH",cid,{"body":"other user"},403)
        a.call("DELETE",cid,status=403)
        b.call("PATCH",cid,{"body":"updated"})
        assert a.call("GET",parent)[0]["body"]=="updated"
        b.call("DELETE",cid)
        assert a.call("GET",parent)==[]
        next_id=b.call("POST",parent,{"body":"reply"})["id"]
        a.call("DELETE","/posts/"+pid)
        posts.pop()
        a.call("GET","/posts/"+pid,status=404)
        b.call("POST",parent,{"body":"new"},404)
        b.call("PATCH","/comments/"+next_id,{"body":"stale"},404)
        checks.extend(["AT029: create, authenticated update/delete, DB read-back, search, 31 records over two pages, validation and ownership",
                       "AT030: author-only edit/delete, list and removal, parent deletion removes reply, no new reply on deleted post"])
    finally:
        for pid in posts: a.call("DELETE","/posts/"+pid)
    a.call("POST","/auth/logout",{})
    b.call("POST","/auth/logout",{})
    out={"origin":BASE,"observedAt":datetime.datetime.now(datetime.timezone.utc).isoformat(),"checks":checks}
    LOG.write_text(json.dumps(out,indent=2)+"\n",encoding="utf8")
    print(json.dumps(checks))

if __name__=="__main__": main()
