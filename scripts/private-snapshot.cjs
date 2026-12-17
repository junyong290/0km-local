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
// The single licensed perforation edit is fingerprinted below. No local chime or video.
const paperFile='client/src/perforated-ticket.mp3'
const included=entries.filter(({f})=>(f===paperFile||!banned.test(f))&&!unsafe.test(f)&&!/^docs\/.*\.(pdf|docx|zip)$/i.test(f))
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
 if(f===paperFile)assert.equal(hash(b),'334b2338e182ad3f25ad7b23455e4cddc3203ce5431d50fc71ef47fb3af0551a','unreviewed ticket audio')
 if(b.length>95e6)errors.push([f,'large'])
 // This is an append-only Blender data library. Never publish raw editing
 // sessions. A new library must be separately audited before updating the pin.
 if(/\.blend\.gz$/i.test(f)){
  const approved = new Map(Object.entries({
    "assets/atelier/figures/fashion-1.blend.gz": "4283c2acd302cefeab486c4b1e7f07876a3ece8f6f9b7539847a582931f5da0d",
    "assets/atelier/figures/fashion-2.blend.gz": "405c289677f2c42f1829ffd9c404d8d07d1e95b05e72b71b65c68364e3becf40",
    "assets/atelier/figures/fashion-3.blend.gz": "049a6e6456b3c1cbe7cb2c9bbeaf6bc170f67e3f9c6c1cf0b4e1a3e4d2a06329",
    "assets/atelier/figures/fashion-4.blend.gz": "ae6ce892a6cac7bd3d095b2b2a6147912c42c56b077f12c8224ddfffd5aa167c",
    "assets/atelier/figures/fashion-bottom.blend.gz": "54b1531ca0c2f93b0d3e56a500df2c86eda5927e39f03857f92f4f432876488b",
    "assets/atelier/figures/fashion-foot.blend.gz": "e7e4d868ce9e07af87ac2b5d34b4ab05079e03e685460c4b0603446337e8e486",
    "assets/atelier/collection.blend.gz": "6c739311f418e0ecb15fe67805f254e6c44a3b3458277ded4f19239c2c4e1aee",
    "assets/atelier/figures/croc.blend.gz": "4d2fab1aeac0d1a3a675fb2c19252e943bd69c750c228f922cf55db21da89ee7",
    "assets/atelier/figures/leopard.blend.gz": "c6f4341ab3fc36af6f477b4e9d5abb51ad438a1a7d244c3f9d95f34443262c47",
    "assets/atelier/figures/hamster.blend.gz": "74ed72fa110c7ebd6914d34eeff7a92e8d4eb4070c59b44aa59456bd8acae9b6",
    "assets/atelier/figures/siam.blend.gz": "9791fb3ecc02d559731d77deb363403567792d55d8b5346338914ec0a3b04663",
    "assets/atelier/figures/beagle.blend.gz": "b7c8285fd8a2caae913ecd7cb20c6fa24620af1c91a6b7eb76cf6ecc894afdb8",
    "assets/atelier/figures/gecko.blend.gz": "2cd14410a4405cd318fb6b9639468c99aef0fb245496b445409129aaeadd13a0",
    "assets/atelier/figures/snow.blend.gz": "49fb60c166f58036fc853ceea0b4783d6a773cb3bf2fa06bff36e9ed5843f4ab",
    "assets/atelier/figures/sheep.blend.gz": "b300d5938bd776dbd7d60c77b7c05f540f3b43bf5af68708a40ecdc3683dad56",
    "assets/atelier/figures/girl.blend.gz": "e38d12b8e6ca2b206355d266aedd4de4d3a130c74b41a41d7b8857bd591c3ced",
    "assets/atelier/figures/boy.blend.gz": "b1a5343ed6433cc969a0945f4a4e77223e81a10fbc4dcc5cfe8fcf05e8da6218",
    "assets/atelier/figures/giraffe.blend.gz": "b175de746cd3a703497014ee4c1e53cd5b62e113c7b44203acede621746f56cd"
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
