<script setup lang="ts">
import AtlasCover from './AtlasCover.vue'
import {onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {Download,ArrowUpRight,Copy} from 'lucide-vue-next'
import { night } from './appearance'
import MateConnection from './MateConnection.vue'
const release=ref<{url:string,bytes:number,version:string,sha256:string}|null>(null)
const downloadPage='https://junyong290.github.io/0km-mate-download/'
const copied=ref('')
const mobile=matchMedia('(pointer:coarse)').matches&&(/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)||matchMedia('(max-width:680px)').matches)
onMounted(async()=>{try{const r=await fetch('/mate/release.json',{cache:'no-store'});if(!r.ok)return;const v=await r.json();if(!/^\/mate\/[\w.-]+\.msi$/.test(v.url))return;const h=await fetch(v.url,{method:'HEAD'});if(h.ok&&Number(h.headers.get('content-length'))===v.bytes)release.value=v}catch{}})
const demoFrame=ref<HTMLIFrameElement|null>(null)
let demoObserver:ResizeObserver|undefined
function syncTheme(){
  const doc=demoFrame.value?.contentDocument
  if (!doc) return
  doc.documentElement.dataset.theme=night.value?'dark':'light'
  if(doc.getElementById('atlas-ink'))return
  const style=doc.createElement('style')
  style.id='atlas-ink'
  style.textContent=`
    [data-theme=dark] .ht-info {background:#202026de;color:#f3f0ea;border-color:#ffffff35}
    [data-theme=dark] .ht-info small {color:#cbc8cc}
    [data-theme=dark] .ht-info button {background:#333339;color:#f3f0ea;border-color:#ffffff30}
    [data-theme=dark] .ht-info nav button[aria-pressed=true]{background:#ffb08a;color:#232329}
    [data-theme=dark] .ht-info .ht-filebutton {color:#232329;background:#fffaf2}
  `
  doc.head.append(style)
}
watch(night,syncTheme)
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
<template><article class="mate-wrap"><AtlasCover view="mate"><a v-if="!mobile && release" class="mate-primary" :href="release.url" download><Download :size="18"/> Windows 앱 다운로드</a><button v-else-if="mobile" class="mate-primary" @click="copy"><Copy :size="17"/>{{ copied || 'PC 설치 주소 복사' }}</button><a v-else class="mate-primary" :href="downloadPage" target="_blank" rel="noopener noreferrer">PC 설치 페이지 <ArrowUpRight :size="15"/></a></AtlasCover>
<iframe ref="demoFrame" @load="fitDemo" src="/mate/experience.html" title="호두에게 샘플 파일을 건네는 체험"></iframe>
<section class="mate-steps"><div><h2>원본 그대로</h2><p>처음엔 예제 신청서로 연습해 보세요. 계정 없이 직접 서명하고 새 PDF로 저장할 수 있어요.</p></div><div><h2>내 정보로 사본 작성</h2><p>한글 신청서와 스캔 PDF를 이 PC에서 읽어요. 모호한 칸은 직접 지정하거나 초대 코드로 0km AI에 물어보세요.</p></div><div><h2>자료를 한 꾸러미로</h2><p>여러 파일은 ZIP으로 묶어요. 큰 파일은 연결한 내 Drive를 선택할 수 있어요.</p></div></section>
<section class="mate-install" id="install"><p><a :href="downloadPage" rel="noopener noreferrer" target="_blank">공개 다운로드 페이지와 QR 코드 ↗</a></p><h2>바탕화면에서 만나기</h2><p>Windows x64 PC에서 설치 파일을 열고 시작 메뉴의 0km MATE를 실행하세요. 첫 화면에서 ‘예제로 바로 체험’을 선택하세요. 메일과 Drive는 나중에 연결할 수 있어요.</p><p v-if="release">버전 {{release.version}} · Windows 10/11 x64 · {{(release.bytes/1048576).toFixed(1)}} MiB · 코드 서명 없음</p><p v-else>이 사이트의 설치 파일을 준비 중이에요.</p><details v-if="release"><summary>설치 파일 SHA-256</summary><code>{{release.sha256}}</code></details><a v-if="!mobile" href="0kmmate://open">설치한 앱 열기 <ArrowUpRight :size="15"/></a><button @click="copy">PC 설치 페이지 주소 복사</button><small role="status">{{copied}}</small></section><MateConnection/></article></template>
<style scoped>.mate-wrap{max-width:1040px;margin:auto;padding:100px 24px 48px;color:var(--ink,#232329)}.mate-intro,.mate-steps{display:flex;gap:24px;align-items:center;justify-content:space-between}.mate-intro h1{margin:4px 0;font-size:clamp(34px,5.5vw,66px);letter-spacing:-.075em}.mate-intro p{margin:7px 0 25px;font-size:18px}.mate-primary{max-width:100%;overflow-wrap:anywhere;display:inline-flex;gap:10px;align-items:center;background:#ffb08a;color:#232329;padding:14px 20px;border-radius:32px;text-decoration:none;font-weight:700;border:0}.mate-wrap iframe{display:block;border:0;width:100%;height:495px;border-radius:22px}.mate-steps{align-items:start;margin:30px 0}.mate-steps div{flex:1}.mate-wrap h2{font-size:22px;letter-spacing:-.04em}.mate-wrap p{line-height:1.65}.mate-install{background:#f3f0ea;color:#232329;border-radius:18px;padding:20px 26px}.mate-install button,.mate-install a{display:inline-flex;align-items:center;margin:12px 10px 0 0;border:0;background:white;color:#232329;border-radius:15px;padding:8px 14px}.mate-install code{overflow-wrap:anywhere}@media(max-width:650px){.mate-intro,.mate-steps{align-items:start;flex-direction:column;gap:6px}.mate-primary{margin-bottom:16px}.mate-wrap{padding:82px 12px 30px}.mate-wrap iframe{height:530px}.mate-steps{gap:0}.mate-steps h2{margin-bottom:3px}}</style>
