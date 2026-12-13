// Build an independent, inspectable Git tree without touching the worktree or real index.
// No network writes. Only the reviewed publication ref may leave this checkout.
const cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path')
const crypto=require('node:crypto'),assert=require('node:assert/strict')
const run=(args,input,env=process.env)=>cp.execFileSync('git',args,{input,env,maxBuffer:128*1024*1024})
const git=(...a)=>run(a).toString().trim(),hash=b=>crypto.createHash('sha256').update(b).digest('hex')
const ref='refs/heads/private-publish',repo='https://github.com/junyong290/0km-local.git'
assert.equal(git('branch','--show-current'),'codex/independent-studio')
assert.equal(git('remote','get-url','--push','personal'),repo)
if(process.argv[2])assert.equal(git('status','--porcelain'),'','Commit or review local changes first')
else console.log('Inspection of committed HEAD only. Uncommitted files are excluded.')
const source=git('rev-parse','HEAD')
const prev=git('for-each-ref','--format=%(objectname)',ref)
if(prev)assert.notEqual(cp.spawnSync('git',['merge-base',source,prev]).status,0,'unsafe shared ancestry')
const entries=git('ls-tree','-rz','HEAD').split('\0').filter(Boolean).map(row=>{
 const [h,f]=row.split('\t'),[mode,type,id]=h.split(' ')
 assert(type==='blob'&&/^100(644|755)$/.test(mode))
 return {mode,id,f}
})
const banned=/^(?:tests\/evidence\/|assets\/(?:source-media|blender)\/|docs\/.*\.(?:png|jpe?g)|client\/public\/media\/(?:departure|landing|cruise|intro-flight)\.jpg$)|\.(?:mp3|mp4|mov|wav|webm|m4a|blend\d*|pem|key|token|pass|pfx|p12|jks|sqlite3?|db|dump|log|bak|jar|class)$/i
const unsafe=/(?:^|\/)(?:\.env(?!\.example$)|\.runtime|node_modules|dist|target|__pycache__|secrets|credentials|kakao-login\.properties|invite-origin\.properties)(?:\/|$)/i
const included=entries.filter(({f})=>!banned.test(f)&&!unsafe.test(f)&&!/^docs\/.*\.(pdf|docx|zip)$/i.test(f))
const errors=[],rewrites={},output=[],omitted=entries.length-included.length
const blob=b=>run(['hash-object','-w','--stdin'],b).toString().trim()
const cleanHtml=s=>s.replace(/;jsessionid=[a-z0-9._-]+/gi,'').replace(/AIza[\w-]{35}/g,'REMOVED_PUBLIC_MAP_KEY')
for(const {f,id} of included.filter(e=>/\/(busan|lotte)\.html$/.test(e.f))){
 const b=run(['cat-file','blob',id]);rewrites[hash(b)]=hash(cleanHtml(b.toString()))
}
const privatePattern=/tskey-[a-z]+-|gh[pousr]_[\w-]{25}|github_pat_[a-z0-9_]{18,}|sk-[a-z0-9_-]{32}|-----BEGIN [A-Z ]*PRIVATE KEY-----|AIza[\w-]{30}|AKIA[A-Z0-9]{16}|eyJ[\w-]{20,}\.eyJ[\w-]+\.|xox[baprs]-|jsessionid=[a-z0-9]{12}|(?:client_secret|api_key|password|access_token|VITE_KAKAO_JS_KEY)\s*[:=]\s*["']?[\w-]{18}|[?&](?:serviceKey|access_token)=[\w%.-]{14}|[a-z0-9._+-]{1,64}@(?:gmail|naver|kakao|daum|hotmail|outlook)\.(?:com|net)/i
const ownedAudio=/^client\/public\/audio\/(engine|forest|rain|typing|water|waves|white|wind)\.ogg$/
// Matching upstream notices contain public contributor email attribution. Only these exact texts qualify.
const attributionHashes=new Map([
  ['mate/licenses/DotNet-Runtime-10.0.14-THIRD-PARTY-NOTICES.txt', '66f1d4e44973185519bb4aa8a9718eb22fc7af2cc532e3ae9cfc4c127ee7fc54'],
  ['mate/licenses/Pkcs-10.0.14-THIRD-PARTY-NOTICES.txt', '66f1d4e44973185519bb4aa8a9718eb22fc7af2cc532e3ae9cfc4c127ee7fc54']
])
function include(e,b){
 let {f,id,mode}=e
 if(b.length>95e6)errors.push([f,'large'])
 // This is an append-only Blender data library. Never publish raw editing
 // sessions. A new library must be separately audited before updating the pin.
 if(/\.blend\.gz$/i.test(f)){
  const approved = new Map(Object.entries({
    "assets/atelier/collection.blend.gz": "6c739311f418e0ecb15fe67805f254e6c44a3b3458277ded4f19239c2c4e1aee",
    "assets/atelier/figures/hamster.blend.gz": "c440f8cb46957da35f3955e5b9ec1a9690e12602dd7780cc48125dd6ed491ea9",
    "assets/atelier/figures/siam.blend.gz": "af92848da679ef231657e270c149ae121350ab29e7d1631bb1a0bba78e73d6d5",
    "assets/atelier/figures/beagle.blend.gz": "073ebcf06e0a8cd49b5b679d8990f7c9258a88ff9ed790f67cf5de1011808e32",
    "assets/atelier/figures/gecko.blend.gz": "4c5031c5be17390bd84b529dbb01f035eb482be8f694818c4f42be75edb6f42e",
    "assets/atelier/figures/snow.blend.gz": "be54ed320c9ee659c3a5954ad50b59d00e02540e6d76fb1da2e64a4983fd7ed2",
    "assets/atelier/figures/sheep.blend.gz": "019ffe552c3587c0d601f2ef295209652736f00ad72a3dd756edbd9baaa77fbd",
    "assets/atelier/figures/girl.blend.gz": "bdf0a877f9d3c63d1ec39fea423a1eb1ac2e313e20bffc27561a70ec0034c95f",
    "assets/atelier/figures/boy.blend.gz": "6b24d5ceda05d02448b2d4853bb24c3babe29d5838ae13e6c8554baddff278fd",
    "assets/atelier/figures/giraffe.blend.gz": "a11f80998f6d3239bf2f5221a9487987b790d96470b142a56d4fde8dab193637"
  }))
  assert.ok(approved.has(f),'unreviewed Blender library')
  const raw=require('node:zlib').gunzipSync(b,{maxOutputLength:95e6})
  assert.equal(hash(raw),approved.get(f))
  const content=raw.toString('latin1')
  if(!content.startsWith('BLENDER') || privatePattern.test(content) ||
     /[a-z]:[\\/]users[\\/]|\.ts\.net\b|https?:\/\//i.test(content) ||
     (process.env.USERNAME && content.toLowerCase().includes(process.env.USERNAME.toLowerCase())))
     errors.push([f,'Blender library needs review'])
 }
 if(/\.ogg$/i.test(f)&&!ownedAudio.test(f))errors.push([f,'unknown audio'])
 if(/\.zip$/i.test(f)&&!f.endsWith('/seoul-121.zip'))errors.push([f,'archive'])
 if(/\.jpe?g$/i.test(f)){
  // Remove authoring paths in APP1, Photoshop and comment metadata. Preserve compressed pixels.
  const parts=[b.subarray(0,2)]
  let i=2
  while(i<b.length && b[i]===255 && b[i+1]!==218){
   const end=i+2+b.readUInt16BE(i+2)
   if(![225,237,254].includes(b[i+1]))parts.push(b.subarray(i,end))
   i=end
  }
  parts.push(b.subarray(i))
  const clean=Buffer.concat(parts)
  if(!clean.equals(b)){b=clean;id=blob(b)}
 }
 if(!b.includes(0)){
  let s=b.toString()
  if(/\/(busan|lotte)\.html$/.test(f))s=cleanHtml(s)
  if(f.startsWith('data/')&&f.endsWith('.json'))for(const [old,next] of Object.entries(rewrites))s=s.replaceAll(old,next)
  if(f==='README.md')s='# 0km(로컬) · 박준용 개인 독립 개발\n\n[비공개 백업 범위와 복원 방법](docs/private-versioning.md)을 먼저 확인하세요. 원본 영상과 차임은 별도로 보관합니다.\n\n'+s
  // Strip machine paths, private host names and expiring public invite origins.
  s=s.replace(/([a-z]:[\\/]Users[\\/])[^\\/\s"']+/gi,'$1USER')
    .replace(/\b[a-z0-9.-]+\.ts\.net\b/gi,'invite.example.org')
    .replace(/\b[a-z0-9-]+\.trycloudflare\.com\b/gi,'invite.example.org')
  if(!b.equals(Buffer.from(s))){b=Buffer.from(s);id=blob(b)}
 }
 const text=b.toString('latin1')
 const knownNotice=attributionHashes.has(f)&&attributionHashes.get(f)===hash(Buffer.from(b.toString("utf8").replace(/\r\n/g,"\n")))
 const scanned=knownNotice?text.replace(/[a-z0-9._+-]+@(?:gmail|naver|kakao|daum|hotmail|outlook)\.(?:com|net)/gi,"UPSTREAM_ATTRIBUTION"):text
 if(privatePattern.test(scanned)||[process.env.USERNAME].some(v=>v&&text.toLowerCase().includes(v.toLowerCase())))errors.push([f,'review'])
 output.push(mode+' '+id+'\t'+f+'\0')
}
// Large Windows installers are individually scanned to keep Git's batch output bounded.
for(let i=0;i<included.length;){
 let end=i+1
 if(!included[i].f.endsWith('.msi'))while(end<included.length&&end<i+8&&!included[end].f.endsWith('.msi'))end++
 const batch=included.slice(i,end)
 i=end
 const bytes=run(['cat-file','--batch'],batch.map(e=>e.id).join('\n')+'\n')
 let p=0
 for(const e of batch){
  const j=bytes.indexOf(10,p),[id,type,n]=bytes.toString('ascii',p,j).split(' ')
  assert.equal(id,e.id);assert.equal(type,'blob');p=j+1
  include(e,bytes.subarray(p,p+Number(n)));p+=Number(n)+1
 }
}
if(errors.length){console.error(errors);process.exit(1)}
const dir=fs.mkdtempSync(path.join(git('rev-parse','--absolute-git-dir'),'private-index-'))
const env={...process.env,GIT_INDEX_FILE:path.join(dir,'index')}
run(['read-tree','--empty'],undefined,env)
run(['update-index','-z','--index-info'],output.join(''),env)
const tree=run(['write-tree'],undefined,env).toString().trim()
fs.unlinkSync(env.GIT_INDEX_FILE);fs.rmdirSync(dir)
console.log({source,tree,prev,omitted,files:output.length})
if(!process.argv[2])process.exit(0)
assert.equal(process.argv[2],tree,'Inspect the exact tree before creating a private commit')
const msg=process.argv[3]||git('log','-1','--format=%s')
const next=git('-c','user.name=junyong290','-c','user.email=233406933+junyong290@users.noreply.github.com','commit-tree',tree,...(prev?['-p',prev]:[]),'-m',msg,'-m','Independent source revision '+source)
git('update-ref',ref,next,prev||'0'.repeat(40))
console.log('Local publication commit',next)
