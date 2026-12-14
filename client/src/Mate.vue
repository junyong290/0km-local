<script setup lang="ts">
import AtlasCover from './AtlasCover.vue'
import {onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {Download,ArrowUpRight,Copy,FilePenLine,PackageOpen,Timer,ArrowRight} from 'lucide-vue-next'
import { night } from './appearance'
import stageStyle from './mate-stage.css?inline'
import MateConnection from './MateConnection.vue'
const release=ref<{url:string,bytes:number,version:string,sha256:string}|null>(null)
const downloadPage='https://junyong290.github.io/0km-mate-download/'
const copied=ref('')
const mobile=matchMedia('(pointer:coarse)').matches&&(/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)||matchMedia('(max-width:680px)').matches)
onMounted(async()=>{try{const r=await fetch('/mate/release.json',{cache:'no-store'});if(!r.ok)return;const v=await r.json();if(!/^\/mate\/[\w.-]+\.msi$/.test(v.url))return;const h=await fetch(v.url,{method:'HEAD'});if(h.ok&&Number(h.headers.get('content-length'))===v.bytes)release.value=v}catch{}})
const demoFrame=ref<HTMLIFrameElement|null>(null)
let demoObserver:ResizeObserver|undefined
// The downloadable product's public demo also consumes experience.html.
// Apply studio-only styles before first layout without changing that distribution.
const demoHtml = ref('')
const fallbackDemo = ref(false)
onMounted(async () => {
  try {
    const response = await fetch('/mate/experience.html')
    if (!response.ok) throw Error('demo')
    const html = await response.text()
    if (!html.includes('id="hodu-faithful"')) throw Error('unexpected demo')
    demoHtml.value = html.replace('<html lang="ko">',
      `<html lang="ko" data-theme="${night.value ? 'dark' : 'light'}">`)
      .replace(/(src|href)="(?=[\w.-]+")/g, '$1="/mate/')
      .replace('<main ', `<style>${stageStyle}</style><main `)
  } catch { fallbackDemo.value = true }
})
function syncTheme(){
  const doc=demoFrame.value?.contentDocument
  if (doc) doc.documentElement.dataset.theme=night.value?'dark':'light'
}
// Include the demo's new palette in the same frame without reloading srcdoc.
watch(night,syncTheme,{flush:'sync'})
function fitDemo(){
  syncTheme()
  demoObserver?.disconnect()
  const frame=demoFrame.value
  const scene=frame?.contentDocument?.getElementById('hodu-faithful')
  if(!frame||!scene)return
  const fit=()=>{frame.style.height=Math.ceil(scene.getBoundingClientRect().height)+'px'}
  fit()
  demoObserver=new ResizeObserver(fit)
  demoObserver.observe(scene)
}
onBeforeUnmount(()=>demoObserver?.disconnect())
async function copy(){try{await navigator.clipboard.writeText(downloadPage);copied.value='주소를 복사했어요.'}catch{copied.value=downloadPage}}
</script>
<template>
  <article class="mate-wrap hero-page">
    <AtlasCover view="mate">
      <a v-if="!mobile && release" class="btn paper mate-primary" :href="release.url" download><Download :size="18"/> Windows 앱 다운로드</a>
      <button v-else-if="mobile" class="btn paper mate-primary" @click="copy"><Copy :size="17"/>{{ copied || 'PC 설치 주소 복사' }}</button>
      <a v-else class="btn paper mate-primary" :href="downloadPage" target="_blank" rel="noopener noreferrer">PC 설치 페이지 <ArrowUpRight :size="15"/></a>
    </AtlasCover>
    <ul class="mail-tools" aria-label="호두가 도와주는 일">
      <li><FilePenLine/><div><strong>AI 서류 작성</strong><span>PDF 빈칸을 채우고 서명해요.</span></div></li>
      <li><PackageOpen/><div><strong>파일 전달</strong><span>자료는 ZIP으로, 큰 영상은 링크로 보내요.</span></div></li>
      <li><Timer/><div><strong>공부와 근무</strong><span>위젯에서 집중 시간을 확인해요.</span></div></li>
    </ul>
    <div class="mail-stage">
      <iframe v-if="demoHtml || fallbackDemo" ref="demoFrame" @load="fitDemo"
        :srcdoc="demoHtml || undefined" :src="fallbackDemo ? '/mate/experience.html' : undefined"
        title="호두에게 샘플 파일을 건네는 체험"></iframe>
    </div>
    <section class="mail-proof" aria-labelledby="pdf-example">
      <div class="mail-copy">
        <h2 id="pdf-example">원본은 그대로, <br>작성한 내용은 사본에</h2>
        <p>앱에서 연습용 PDF에 예시 정보를 채운 결과예요. 내용을 확인한 뒤 서명을 넣고 내 PC에 저장하세요.</p>
      </div>
      <figure><figcaption>작성 전 · 원본</figcaption><img src="/art/atlas/form-before.webp" alt="대학 연합 교류 신청서의 비어 있는 성명, 재학 대학교, 소속 학과" width="1368" height="747" loading="lazy"></figure>
      <ArrowRight class="mail-direction" :size="20" aria-hidden="true"/>
      <figure><figcaption>작성 후 · 사본</figcaption><img src="/art/atlas/form-after.webp" alt="같은 신청서에 김호두, 예제대학교, 시각디자인학과가 입력된 사본" width="1368" height="747" loading="lazy"></figure>
    </section>
    <div class="mail-setup">
      <section class="mate-install" id="install">
        <h2>바탕화면에서 만나기</h2>
        <p>설치 파일을 열고 Windows 시작 메뉴에서 0km MATE를 실행하세요. ‘예제로 바로 체험’은 계정 없이 쓸 수 있어요. 메일과 Drive는 나중에 연결해도 돼요.</p>
        <p>한글 신청서와 스캔 PDF는 이 PC에서 읽어요. 모호한 칸은 직접 지정하거나 초대 코드로 0km AI에 물어보세요.</p>
        <div class="mail-links">
          <a v-if="!mobile" href="0kmmate://open">설치한 앱 열기 <ArrowUpRight :size="15"/></a>
          <a :href="downloadPage" rel="noopener noreferrer" target="_blank">다운로드 페이지와 QR 코드 <ArrowUpRight :size="15"/></a>
          <button @click="copy"><Copy :size="14"/> PC 설치 주소 복사</button>
        </div>
        <small role="status">{{copied}}</small>
        <p v-if="release" class="mail-meta">버전 {{release.version}} · Windows 10/11 x64 · {{(release.bytes/1048576).toFixed(1)}} MiB · 코드 서명 없음</p>
        <p v-else>이 사이트의 설치 파일을 준비 중이에요.</p>
        <details v-if="release"><summary>설치 파일 SHA-256</summary><code>{{release.sha256}}</code></details>
      </section>
      <MateConnection/>
    </div>
  </article>
</template>

<style scoped>
.mate-wrap{margin:auto;color:var(--ink);word-break:keep-all;letter-spacing:-.022em}
.mate-primary,.mate-install code,.mate-install small{max-width:100%;overflow-wrap:anywhere}
.mail-tools{display:grid;grid-template-columns:repeat(3,1fr);list-style:none;padding:0;margin:0 auto clamp(24px,2.3vw,38px)}
.mail-tools li{display:flex;gap:clamp(10px,1vw,18px);align-items:center;justify-content:center;padding:0 10px}
.mail-tools li+li{border-left:1px solid var(--line)}
.mail-tools svg{flex:none;color:var(--copper);stroke-width:1.55}
.mail-tools strong{display:block;font-size:clamp(16px,1.2vw,19px)}
.mail-tools span,.mate-wrap p,.mail-proof figcaption{display:block;color:var(--muted);font-size:clamp(14px,1vw,16px);line-height:1.6;margin:4px 0 0}
.mail-stage,.mail-stage iframe{width:100%;display:block;border-radius:24px;border:0}
.mail-stage{min-height:476px;background:var(--subtle)}
.mail-stage iframe{height:476px}
.mate-wrap h2{font-size:clamp(21px,2vw,30px);line-height:1.32;margin:0 0 12px;letter-spacing:-.05em}
.mail-proof{display:grid;grid-template-columns:.88fr 1fr auto 1fr;align-items:center;gap:clamp(12px,1.7vw,32px);margin:clamp(34px,4vw,64px) 0}
.mail-copy p{max-width:23em}
.mail-proof figure{margin:0}
.mail-proof figcaption{margin:0 0 10px;font-weight:650;color:var(--ink)}
.mail-proof img{width:100%;height:auto;display:block;border:1px solid #23232921;border-radius:14px;box-shadow:var(--atlas-shadow)}
.mail-direction{margin-top:32px;color:var(--copper)}
.mail-setup{display:grid;grid-template-columns:1.8fr 1fr;gap:18px;align-items:start}
.mail-setup .mate-install,.mail-setup .mate-connect{margin:0;border-radius:var(--atlas-radius);padding:clamp(20px,2.1vw,30px);min-width:0}
.mail-setup .mate-connect :deep(h2),.mate-install h2{font-size:21px;margin:0 0 10px}
.mail-setup .mate-connect :deep(p){color:var(--muted);font-size:15px;line-height:1.6}
.mail-links{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0}
.mate-install button,.mate-install a{display:inline-flex;align-items:center;gap:7px;padding:10px 14px;min-height:42px;font:inherit;font-size:14px;font-weight:600;border:1px solid var(--line);background:var(--tile);border-radius:24px;cursor:pointer;text-decoration:none;color:var(--ink)}
.mate-install button:hover,.mate-install a:hover{border-color:var(--copper)}
.mate-install details,.mate-install .mail-meta{font-size:13px;line-height:1.7;color:var(--muted)}
.mate-install summary{cursor:pointer}
@media(max-width:980px){
  .mail-proof{grid-template-columns:1fr auto 1fr}
  .mail-copy{grid-column:1/-1}
  .mail-copy br{display:none}
  .mail-copy p{max-width:none}
  .mail-setup{grid-template-columns:1fr}
}
@media(max-width:760px){
  .mail-tools{gap:14px;grid-template-columns:1fr;padding-inline:6px}
  .mail-tools li{padding:0;justify-content:start;gap:14px}
  .mail-tools li+li{border-left:none}
  .mail-tools span{font-size:13px;margin:0}
  .mail-proof{grid-template-columns:1fr;gap:16px}
  .mail-direction{display:none}
  .mail-proof figcaption{font-size:13px;margin-bottom:6px}
  .mail-stage,.mail-stage iframe{border-radius:18px}
}
</style>
