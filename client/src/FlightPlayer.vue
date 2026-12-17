<script setup lang="ts">
import AirborneView from './AirborneView.vue'
import StudyTasks from './StudyTasks.vue'
import BreakDoor from './break/BreakDoor.vue'
import LeaveFlight from './LeaveFlight.vue'
const exiting=ref(false)
const exitDialog=ref<InstanceType<typeof LeaveFlight>>()
import FlightCompanions from "./FlightCompanions.vue";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  Eye,
  EyeOff,
  Focus as Sight,
  Map as MapIcon,
  Maximize,
  Minimize,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  Ratio,
  Timer,
} from "lucide-vue-next";
import type { Focus } from "./types";
import RouteMap from "./RouteMap.vue";
import SoundMixer from "./FlightMix.vue";
import {prepareSound,presentSound,stopSound,blockedSound,sound,toggleSound,warmCue} from './flightSound'
import { instrument } from "./flightCues";
import type { RouteAtlasData } from "./routeGeometry";
import { defaults } from "./cabinWorld";
import { guestRoom } from "./guest";
import { premiumVersion, premiumAsset } from "./cabinLayout";
import { setEngineScale } from "./soundMix";
import { chartRoute } from "./routeGeometry";
import ModelView from "./ModelView.vue";
import type { WalkState } from './cabinWalk';
import { flightClips, type FlightPhase, type MediaAsset } from "./flightMedia";
interface Journey {
  partyId?: string;
  boardingClock?: number;
  partyName?: string;
  id: string;
  phase: FlightPhase | "ARRIVED" | "CANCELLED";
  state: string;
  seatId: string;
  layoutVersion?: string;
  startedMs: number;
  endsMs: number;
  serverNow: string;
  destinationId: string;
}
const props = defineProps<{
  trip: Journey;
  route?: RouteAtlasData | null;
  focus: Focus | null;
  focusReceived: number;
  city: string;
  origin: string;
  arrival: string;
  flightNumber: string;
  recover: boolean;
  liveBoarding: boolean;
  warmed?: HTMLVideoElement;
  passenger?: string;
  pauseForWalk:()=>Promise<boolean>;
}>();
const emit = defineEmits<{
  exited: [id:string];
  focus: [];
  landingFinished: [];
  visualReady: [];
}>();
const panel = ref<HTMLElement>(),
  clip = ref<HTMLVideoElement>();
const library = ref<Record<FlightPhase, MediaAsset[]>>({
  DEPARTURE: [],
  CRUISE: [],
  LANDING: [],
});
const now = ref(Date.parse(props.trip.serverNow) || Date.now()),
  phase = ref<FlightPhase>(
    props.trip.phase === "ARRIVED"
      ? "LANDING"
      : props.trip.phase === "CANCELLED"
        ? "DEPARTURE"
        : props.trip.phase,
  ),
  selected = ref(""),
  cabin = ref(false),
  visited = ref(false), gameOpen = ref(false),
  angle = ref<'profile'|'chase'>('profile'),
  exteriorReady = ref(false), exteriorFailed = ref(false),
  show = ref(true),
  mapOpen = ref(false),
  settings = ref(false),
  audioOpen = ref(false);
const fullscreen = ref(false),
  immersive = ref(false),
  fit = ref<"contain" | "cover">("cover");
const problem = ref(""),
  waiting = ref(false),
  blocked = ref(false),
  paused = ref(false),
  mediaEnded = ref(false),
  loaded = ref(false);
const longWait = ref(false);
// Composite just the two full-size surfaces during the dissolve. The parent
// clears liveBoarding at the real animation end (also on blocked playback).
// Keep recovery controls independent so a missing frame never traps the user.
const instrumentsReady = computed(() => !props.liveBoarding)
let standbyTimer = 0
watch(instrumentsReady, ready => {
  clearTimeout(standbyTimer)
  if (ready) standbyTimer = window.setTimeout(() => {
    if (!disposed && phase.value === 'DEPARTURE' && loaded.value && !standby) preload()
  }, 350)
})
// A restored flight skips only its current boundary. A subsequent live
// landing must still ring, including when the passenger stays in the cabin.
// A lost API reply can be recovered while the same freshly torn pass is
// still on screen. Keep media recovery independent of that live sound cue.
const restoredPhase=props.recover && !props.liveBoarding ? phase.value : undefined
let presented: FlightPhase | undefined
let cabinReady=false
const aerial = computed(()=>loaded.value && (!active.value || selected.value==='profile' || selected.value==='chase'))
function outsideReady(){exteriorReady.value=true;presentScene()}
function firstFrame(){
  const v=clip.value
  if(presented===phase.value || disposed || cabin.value || !v || v.paused || v.readyState<2)return
  // A callback from the previous film can arrive while the source changes.
  if(!source.value || v.currentSrc!==new URL(source.value,document.baseURI).href)return
  presentScene()
}
function presentScene(){
  if(presented===phase.value||disposed)return
  presented=phase.value
  // Let the active decoder render before sharing the connection with cruise.
  if(phase.value==='DEPARTURE' && instrumentsReady.value && !standby)preload()
  visualReady()
  presentSound(props.trip.id,phase.value,phase.value!==restoredPhase && phase.value!=='CRUISE')
  if(phase.value==='CRUISE' && restoredPhase!=='CRUISE'){
    // Start the media clock on the first decoded playing event or frame,
    // whichever arrives first. A busy compositor can delay the frame callback.
    cruiseProgress=0
    lastCueTick=performance.now()
    lastCueMedia=cabin.value ? -1 : (clip.value?.currentTime ?? -1)
    if(!cabin.value && lastCueMedia>=0)cruiseProgress=Math.min(1000,lastCueMedia*1000)
  }
}
// Count only time actually presented, excluding stalls, seeks and pauses.
let cruiseProgress = -1, lastCueTick = 0, lastCueMedia = -1

function sampleBells(){
  const tick=performance.now(), delta=Math.min(350,tick-lastCueTick)
  lastCueTick=tick
  if(disposed || phase.value!=='CRUISE' || presented!=='CRUISE')return
  const v=clip.value
  const inside=cabin.value ? cabinReady : aerial.value && exteriorReady.value && !paused.value
  if(!inside && (!v || v.paused || v.seeking || v.readyState<2 || !source.value ||
    v.currentSrc!==new URL(source.value,document.baseURI).href))return
  if(cruiseProgress>=0){
    if(inside){cruiseProgress+=delta;lastCueMedia=-1}
    else if(v){
      if(lastCueMedia>=0)cruiseProgress+=Math.max(0,Math.min(delta+60,(v.currentTime-lastCueMedia)*1000))
      lastCueMedia=v.currentTime
    }
    if(cruiseProgress>=1000){
      cruiseProgress=-1
      presentSound(props.trip.id,'CRUISE',true)
    }
  }
}
function cabinStatus(status:string){
  cabinReady=status==='ready'
  if(cabin.value && cabinReady)presentScene()
}
watch(cabin,inside=>{
  if(inside){visited.value=true;exteriorReady.value=false}
  if(inside && cabinReady)presentScene()
},{immediate:true})
watch(phase,()=>{if(cabin.value ? cabinReady : aerial.value && exteriorReady.value)presentScene()},{flush:'post'})
let visuallyReady = false;
function visualReady() {
  if (!visuallyReady) {
    visuallyReady = true;
    emit("visualReady");
  }
}
watch(
  () => Boolean(problem.value || blocked.value || longWait.value || (loaded.value && !active.value)),
  (ready) => {
    if (ready) void nextTick(visualReady);
  },
  { flush: "post" },
);
const localNow = ref(Date.now()),
  // The immersive player fills the viewport. Starting at 0 × 0 used to
  // rasterize a full-screen blurred poster just before ResizeObserver ran.
  size = ref({ w: window.innerWidth, h: window.innerHeight });
const frameStyle = computed(() => ({
  objectFit: fit.value==='cover' && size.value.h>0 &&
    Math.abs(size.value.w/size.value.h-16/9)<.27 ? 'cover' as const : 'contain' as const
}));
const seatPreferences = ref(defaults());
const duration = computed(() => Math.max(1, props.trip.endsMs - props.trip.startedMs));
const progress = computed(() =>
  Math.min(1, Math.max(0, (now.value - props.trip.startedMs) / duration.value)),
);
const remainder = computed(() => Math.max(0, Math.ceil((props.trip.endsMs - now.value) / 60000)));
const focusSeconds = computed(() =>
  Math.max(
    0,
    Math.floor(
      (props.focus?.focusedSeconds ?? 0) +
        (props.focus?.state === "FOCUS" ? (localNow.value - props.focusReceived) / 1000 : 0),
    ),
  ),
);
function durationText(seconds: number) {
  return Math.floor(seconds / 3600)
    ? Math.floor(seconds / 3600) + "시간 " + Math.floor((seconds % 3600) / 60) + "분"
    : Math.floor(seconds / 60) + "분";
}
const names = { DEPARTURE: "이륙", CRUISE: "순항", LANDING: "착륙" };
const active = computed(
  () =>
    library.value[phase.value]?.find((x) => x.id === selected.value) ??
    library.value[phase.value]?.[0],
);
const quality = ref<"web" | "original">("web");
const source = computed(() =>
  aerial.value ? undefined : quality.value === "web" && active.value?.webPath ? active.value.webPath : active.value?.path,
);

let waitingTimer = 0,
  resumePosition: number | undefined;
watch(waiting, (v) => {
  clearTimeout(waitingTimer);
  longWait.value = false;
  if (v)
    waitingTimer = window.setTimeout(() => {
      longWait.value = true;
    }, 4500);
});
const mediaTime = ref(0),
  landingPending = ref(false);
const cabinView=ref<InstanceType<typeof ModelView>>(),walk=ref<WalkState>('seated');
const canWalk=computed(()=>props.trip.phase==='CRUISE' && phase.value==='CRUISE' &&
  !landingPending.value && now.value<props.trip.endsMs-(library.value.LANDING[0]?.durationMs??14051)-18000);
function walkChanged(state:WalkState){
  walk.value=state;
  if(state!=='seated')mapOpen.value=false;
}
const routeKm = computed(() => chartRoute(props.route).km);
const remainingKm = computed(() =>
  routeKm.value === null ? null : Math.round(routeKm.value * (1 - progress.value)),
);
const zoneClock = computed(() => {
  try {
    const zone = props.route?.arrivalAirportInfo?.timeZone;
    return zone
      ? new Intl.DateTimeFormat("ko-KR", {
          timeZone: zone,
          hourCycle: "h23",
          hour: "2-digit",
          minute: "2-digit",
        })
      : null;
  } catch {
    return null;
  }
});
const cabinSeconds = computed(() =>
  phase.value === "LANDING"
    ? ((active.value?.durationMs ?? 14051) + now.value - props.trip.endsMs) / 1000
    : (now.value - props.trip.startedMs) / 1000,
);
const exteriorSeconds=computed(()=>Math.max(0,cabinSeconds.value-
  (phase.value==='CRUISE'?(library.value.DEPARTURE[0]?.durationMs??19274)/1000:0)))
const gauges = computed(() =>
  instrument(
    phase.value,
    cabin.value || aerial.value
      ? phase.value === "CRUISE"
        ? exteriorSeconds.value % 63.874
        : cabinSeconds.value
      : mediaTime.value,
    phase.value === "LANDING"
      ? props.route?.arrivalAirportInfo?.elevationFt
      : props.route?.originAirportInfo?.elevationFt,
  ),
);
watch(
  () => (phase.value === "CRUISE" ? 0.57 : 0.4 + 0.6 * Math.min(1, gauges.value.speed / 260)),
  setEngineScale,
  { immediate: true },
);
let frameHandle = 0,
  frameElement: HTMLVideoElement | undefined;
function followFrames() {
  if (frameElement && frameHandle) frameElement.cancelVideoFrameCallback?.(frameHandle);
  const el = clip.value;
  frameElement = el;
  frameHandle = 0;
  if (!el) return;
  mediaTime.value = el.currentTime;
  if (typeof el.requestVideoFrameCallback !== "function") return;
  function sample(_now: number, data: VideoFrameCallbackMetadata) {
    if (disposed || el !== clip.value) return;
    mediaTime.value = data.mediaTime;
    firstFrame();
    if (phase.value==='CRUISE') sampleBells();
    frameHandle = el!.requestVideoFrameCallback(sample);
  }
  frameHandle = el.requestVideoFrameCallback(sample);
}
function fallbackTime() {
  const el = clip.value;
  if (el && typeof el.requestVideoFrameCallback !== "function") mediaTime.value = el.currentTime;
}
let clockBase = Math.max(now.value,(props.trip.boardingClock ?? -Infinity)+performance.now()),
  clockTick = performance.now(),
  timer = 0,
  standby: HTMLVideoElement | undefined,
  observer: ResizeObserver | undefined;
let restoreOnce = props.recover || !!props.trip.partyId,
  disposed = false,
  playSerial = 0;
const storageKey = "zerokm-v51-flight-" + props.trip.id;
let lastSaved = 0;
function save() {
  const v = clip.value;
  if (!loaded.value) return;
  try {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({
        phase: phase.value,
        asset: aerial.value ? angle.value : active.value?.id,
        time: v?.currentTime,
        fit: fit.value,
        quality: quality.value,
        cabin: cabin.value,
        paused: paused.value,
      }),
    );
  } catch {}
}
let saved: {
  phase?: FlightPhase;
  asset?: string;
  time?: number;
  fit?: "contain" | "cover";
  quality?: "web" | "original";
  volume?: number;
  cabin?: boolean;
  paused?: boolean;
} = {};
try {
  if (props.recover) saved = JSON.parse(sessionStorage.getItem(storageKey) || "{}");
} catch {}
if (saved.fit) fit.value = saved.fit;
if (saved.quality === "original") quality.value = "original";
prepareSound(props.passenger||'guest', saved.volume)
watch(phase,p=>{if(p!==restoredPhase)warmCue(props.trip.id,p)},{immediate:true})
if (saved.phase === props.trip.phase) {
  selected.value = saved.asset ?? "";
  paused.value = !!saved.paused;
  if(saved.asset==='profile' || saved.asset==='chase')angle.value=saved.asset
  cabin.value = !!saved.cabin;
}
let alignedAt=-Infinity
function filmPosition(v:HTMLVideoElement){
  const elapsed=(now.value-props.trip.startedMs)/1000
  if(phase.value==='LANDING')return v.duration-(props.trip.endsMs-now.value)/1000
  if(phase.value==='CRUISE')return Math.max(0,elapsed-(library.value.DEPARTURE[0]?.durationMs??19274)/1000)%v.duration
  return elapsed
}
// Correct material decoder stalls against the shared clock. Do not keep
// seeking a stalled or hidden decoder, or replay phase sound cues.
function alignParty(){
  const v=clip.value
  if(!props.trip.partyId || !v || cabin.value || aerial.value || v.paused || v.seeking ||
    v.readyState<2 || !Number.isFinite(v.duration) || performance.now()-alignedAt<1200)return
  now.value=Math.max(now.value,clockBase+performance.now()-clockTick)
  const t=filmPosition(v)
  if(t>0 && t<v.duration-.25 && Math.abs(v.currentTime-t)>.50){
    // A partially buffered Safari video can have a decoded target while
    // readyState still reports HAVE_CURRENT_DATA. Never seek into a gap.
    if(v.readyState<3){
      let buffered=false
      for(let i=0;i<v.buffered.length;i++)if(v.buffered.start(i)<=t&&v.buffered.end(i)>t+.15)buffered=true
      if(!buffered)return
    }
    alignedAt=performance.now()
    v.currentTime=t
  }
}
function advance() {
  now.value = Math.max(now.value, clockBase + (performance.now() - clockTick));
  localNow.value = Date.now();
  alignParty()
  sampleBells()
  const p = props.trip.phase;
  if(props.trip.partyId && phase.value==='DEPARTURE' &&
     (p==='CRUISE'||now.value-props.trip.startedMs>=(library.value.DEPARTURE[0]?.durationMs??19274)))
    setPhase("CRUISE")
  if (
    props.trip.state === "ARRIVED" ||
    p === "ARRIVED" ||
    p === "LANDING" ||
    (props.trip.state === "ACTIVE" &&
      now.value >= props.trip.endsMs - (library.value.LANDING[0]?.durationMs ?? 14051))
  ) {
    landingPending.value = true;
    if (
      mediaEnded.value ||
      !!props.trip.partyId ||
      cabin.value ||
      blocked.value ||
      !!problem.value ||
      (loaded.value && !active.value)
    )
      setPhase("LANDING");
  } else if (
    p === "CRUISE" &&
    phase.value === "DEPARTURE" &&
    (mediaEnded.value ||
      (paused.value && !!props.trip.partyId) ||
      cabin.value ||
      blocked.value ||
      !!problem.value ||
      (loaded.value && !active.value))
  )
    setPhase("CRUISE");
  if (
    phase.value === "CRUISE" &&
    !standby &&
    (landingPending.value || now.value >= props.trip.endsMs - 60000) &&
    library.value.LANDING[0]
  )
    preload();
  if (performance.now() - lastSaved > 1000) {
    save();
    lastSaved = performance.now();
  }
}
watch(
  () => props.trip.serverNow,
  (v) => {
    const n = Date.parse(v);
    if (Number.isFinite(n)) {
      clockBase = Math.max(n,clockBase+performance.now()-clockTick);
      clockTick = performance.now();
      advance();
    }
  },
);
function setPhase(p: FlightPhase) {
  if (p === phase.value) return;
  playSerial++;
  phase.value = p;
  mediaTime.value = 0;
  if(!aerial.value)selected.value = "";
  resumePosition = undefined;
  restoreOnce = !!props.trip.partyId;
  mediaEnded.value = false;
  problem.value = "";
  blocked.value = false;
  waiting.value = false;
  // Let the post-flush watcher adopt the predecoded film before recycling standby.
  void nextTick(preload);
}
function clearStandby() {
  if (standby) {
    standby.pause();
    standby.removeAttribute("src");
    standby.load();
    standby = undefined;
  }
}
function preload() {
  clearStandby();
  const next =
    phase.value === "DEPARTURE"
      ? library.value.CRUISE[0]
      : phase.value === "CRUISE" && (landingPending.value || now.value >= props.trip.endsMs - 60000)
        ? library.value.LANDING[0]
        : undefined;
  if (next?.path && !("connection" in navigator && (navigator as any).connection?.saveData)) {
    standby = document.createElement("video");
    standby.preload = "auto";
    standby.playsInline = true;
    standby.muted = true;
    standby.src = quality.value === 'original' ? next.path : next.webPath || next.path;
  }
}
async function play() {
  const v = clip.value,
    id = ++playSerial;
  if (!v || cabin.value || aerial.value || paused.value) return;
  v.defaultMuted = v.muted = true;
  try {
    await v.play();
    if (id === playSerial) {
      blocked.value = false;
      problem.value = "";
    }
  } catch (e) {
    if (
      id === playSerial &&
      !disposed &&
      v === clip.value &&
      (e as DOMException).name !== "AbortError"
    )
      blocked.value = true;
  }
}
// Adopt the already buffered element. Reassigning src here would discard decoded frames.
const filmHost=ref<HTMLElement>()
let mediaEvents=new AbortController()
function attach(host:HTMLElement, prepared?:HTMLVideoElement) {
  const v=prepared || props.warmed || document.createElement('video')
  v.playsInline=true
  v.preload='auto'
  v.defaultMuted=v.muted=true
  const handlers:Record<string,()=>void>={
    timeupdate:fallbackTime, loadedmetadata:metadata, ended,
    seeking:()=>{lastCueMedia=-1},
    seeked:()=>{lastCueMedia=v.currentTime},
    loadstart:()=>waiting.value=true, waiting:()=>waiting.value=true,
    stalled:()=>waiting.value=true, canplay:()=>{waiting.value=false;alignParty()},
    error:()=>problem.value='영상에 연결하지 못했어요. 인터넷 연결과 탑승 상태를 확인한 뒤 다시 시도해 주세요.',
    playing:()=>{
      alignParty()
      revealFilm()
      waiting.value=blocked.value=false
      // A playing event also covers delayed compositor callbacks.
      firstFrame()
      if(typeof v.requestVideoFrameCallback!=='function')requestAnimationFrame(firstFrame)
    }
  }
  for(const [event,fn] of Object.entries(handlers))v.addEventListener(event,fn,{signal:mediaEvents.signal})
  host.append(v)
  clip.value=v
}
watch([source,filmHost],([url,host])=>{
  if(!url||!host){clip.value?.pause();return}
  if(standby && standby.src===new URL(url,document.baseURI).href && !standby.error && standby.readyState>=2){
    const next=standby, previous=clip.value
    standby=undefined
    mediaEvents.abort()
    mediaEvents=new AbortController()
    previous?.pause()
    previous?.remove()
    if(previous && previous!==props.warmed){previous.removeAttribute('src');previous.load()}
    attach(host,next)
    followFrames()
  }else if(!clip.value)attach(host)
  const v=clip.value!
  // A decoded takeoff is already covered by the opaque boarding scene.
  // Keep the poster for cold loads and recovery, skip painting over warm video.
  const poster=v===props.warmed && v.readyState>=2 && v.getAttribute('src')===url
    ? '' : active.value?.posterPath||''
  if(!poster)v.removeAttribute('poster')
  else if(v.getAttribute('poster')!==poster)v.poster=poster
  if(v.getAttribute('src')!==url)v.src=url
  if(v.error){problem.value='영상에 연결하지 못했어요. 인터넷 연결과 탑승 상태를 확인한 뒤 다시 시도해 주세요.';return}
  if(v.readyState>=1)metadata()
  else {waiting.value=true;void play()}
},{flush:'post'})
watch([clip,active,mediaTime,frameStyle,()=>gauges.value.stage,cabin],([v,a,t,style,stage,inside])=>{
  if(!v)return
  v.dataset.assetId=a?.id||''
  v.dataset.mediaTime=String(t)
  v.dataset.visualPhase=stage
  v.style.objectFit=style.objectFit
  v.style.display=inside?'none':'block'
})
function metadata() {
  const v = clip.value,
    a = active.value;
  if (!v || !a || !Number.isFinite(v.duration)) return;
  if (resumePosition !== undefined) {
    v.currentTime = Math.min(resumePosition, Math.max(0, v.duration - 0.12));
    resumePosition = undefined;
  } else if (restoreOnce) {
    now.value=Math.max(now.value,clockBase+performance.now()-clockTick)
    const previous = !props.trip.partyId && saved.phase === phase.value && saved.asset === a.id ? saved.time : undefined;
    const t = previous ?? filmPosition(v);
    if (t > 0.2) v.currentTime = Math.min(Math.max(0, t), Math.max(0, v.duration - 0.12));
    restoreOnce = false;
  }
  followFrames();
  void play();
}
// Hold one native-resolution end frame across the seek. A second decoder
// would compete with the cabin on integrated GPUs. Never move the trip clock.
const seam = ref<HTMLCanvasElement>();
let seamFade: Animation | undefined;
function clearSeam() {
  if (seamFade) {seamFade.onfinish=null;seamFade.cancel();seamFade=undefined;}
  if (seam.value) {seam.value.hidden=true;seam.value.width=seam.value.height=1;}
}
function holdSeam(v:HTMLVideoElement) {
  const c=seam.value;
  if (!c || !v.videoWidth || cabin.value) return;
  clearSeam();
  try {
    c.width=v.videoWidth;c.height=v.videoHeight;
    const ctx=c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(v,0,0);
    c.hidden=false;
  } catch {clearSeam();}
}
function revealFilm(){
  const c=seam.value;
  if(!c || c.hidden || seamFade)return;
  seamFade=c.animate([{opacity:1},{opacity:0}],{duration:360,easing:'ease-out'});
  seamFade.onfinish=clearSeam;
}
watch([phase,cabin,source],clearSeam);
onBeforeUnmount(clearSeam);
function ended() {
  mediaEnded.value = true;
  if (phase.value === "LANDING") {
    emit("landingFinished");
    return;
  }
  if (landingPending.value || now.value >= props.trip.endsMs - (library.value.LANDING[0]?.durationMs ?? 14051)) {
    setPhase("LANDING");
    return;
  }
  if (phase.value === "CRUISE" && clip.value) {
    holdSeam(clip.value);
    mediaEnded.value = false;
    clip.value.currentTime = 0;
    void play();
    return;
  }
  if (phase.value === "DEPARTURE" && props.trip.phase === "CRUISE") setPhase("CRUISE");
}
function togglePlay() {
  if(aerial.value){paused.value=!paused.value;return}
  const v = clip.value;
  if (!v) return;
  if (!paused.value && !blocked.value) {
    paused.value = true;
    v.pause();
  } else {
    paused.value = false;
    blocked.value = false;
    void play();
  }
}
async function retry() {
  const v = clip.value;
  problem.value = "";
  blocked.value = false;
  paused.value = false;
  if(exteriorFailed.value){exteriorFailed.value=false;return}
  if (!v) {
    await load();
    return;
  }
  if (v.error || longWait.value) {
    restoreOnce = !!props.trip.partyId;
    resumePosition = props.trip.partyId ? undefined : v.currentTime;
    v.load();
  }
  await play();
}
function switchQuality(q: string) {
  if (q === quality.value || !clip.value) return;
  restoreOnce=!!props.trip.partyId;
  resumePosition = props.trip.partyId ? undefined : clip.value.currentTime;
  quality.value = q === "original" ? "original" : "web";
  problem.value = "";
  blocked.value = false;
}
function switchView(value: string) {
  settings.value=false
  if(value==='cabin'){
    cabin.value=true
    clip.value?.pause()
    return
  }
  const virtual=value==='profile'||value==='chase'
  if(virtual)angle.value=value
  const v=clip.value
  if(!virtual && value!==active.value?.id && !props.trip.partyId && v)resumePosition=v.currentTime
  if(props.trip.partyId && (virtual!==aerial.value||value!==active.value?.id))restoreOnce=true
  selected.value=value
  problem.value=''
  blocked.value=false
  exteriorFailed.value=false
  if(!virtual && cabin.value && !paused.value && v && Number.isFinite(v.duration)){
    v.currentTime=phase.value==='CRUISE'?exteriorSeconds.value%v.duration:
      Math.max(0,Math.min(exteriorSeconds.value,v.duration-.05))
  }
  cabin.value=false
  if(!virtual)void nextTick(play)
}
function fullTarget(){return panel.value?.closest<HTMLElement>('.journey-studio')||panel.value}
function fullChanged() {
  fullscreen.value = !!fullTarget() && document.fullscreenElement === fullTarget();
}
function landingIsPlaying(serverArrived = false) {
  if (serverArrived) landingPending.value = true;
  const v = clip.value;
  return (
    !!v &&
    !cabin.value &&
    !blocked.value &&
    !problem.value &&
    !paused.value &&
    !v.ended &&
    (phase.value === "LANDING" ||
      landingPending.value ||
      props.trip.phase === "LANDING" ||
      now.value >= props.trip.endsMs)
  );
}
defineExpose({ landingIsPlaying });
async function toggleFull() {
  if (immersive.value) {
    immersive.value = false;
    return;
  }
  try {
    if (fullscreen.value) await document.exitFullscreen();
    else if (document.fullscreenEnabled && fullTarget()?.requestFullscreen)
      await fullTarget()!.requestFullscreen();
    else immersive.value = !panel.value?.closest('.flight-edge');
  } catch {
    immersive.value = !panel.value?.closest('.flight-edge');
  }
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") {
    immersive.value = false;
    settings.value = false;
    mapOpen.value = false;
  }
}
function onVisibility() {
  if (document.hidden) {
    save();
    return;
  }
  advance();
}
async function load() {
  try {
    const result = await flightClips(props.trip.partyId,props.trip.id);
    if (!disposed) {
      library.value = result;
      loaded.value = true;
      if(phase.value!=='DEPARTURE')preload();
    }
  } catch {
    problem.value = "영상 목록을 불러오지 못했습니다.";
  }
}
onMounted(() => {
  fullChanged();
  advance();
  timer = window.setInterval(advance, 250);
  document.addEventListener("fullscreenchange", fullChanged);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("keydown", onKey);
  observer = new ResizeObserver((entries) => {
    const r = entries[0].contentRect;
    size.value = { w: r.width, h: r.height };
  });
  if (panel.value) observer.observe(panel.value);
  void load();
});
onBeforeUnmount(() => {
  stopSound()
  clearTimeout(standbyTimer)
  mediaEvents.abort()
  setEngineScale(1);
  save();
  disposed = true;
  playSerial++;
  clearInterval(timer);
  clearTimeout(waitingTimer);
  clearStandby();
  if (frameHandle) frameElement?.cancelVideoFrameCallback?.(frameHandle);
  observer?.disconnect();
  document.removeEventListener("fullscreenchange", fullChanged);
  document.removeEventListener("visibilitychange", onVisibility);
  window.removeEventListener("keydown", onKey);
  clip.value?.pause();
});
</script>
<template>
  <section
    ref="panel"
    class="air-player"
    :class="{
      'air-immersive': immersive,
      'air-filled': fit === 'cover' && !cabin && frameStyle.objectFit !== 'cover',
    }"
    :style="
      active?.posterPath && fit === 'cover' && !cabin
        ? { '--flight-backdrop': 'url(' + active.posterPath + ')' }
        : {}
    "
    aria-label="비행과 집중"
  >
    <LeaveFlight ref="exitDialog" @saving="exiting=$event" :id="trip.id" @confirmed="emit('exited',$event)"/>
    <div ref="filmHost" class="flight-film" v-show="active && source && !cabin"></div>
    <canvas ref="seam" hidden aria-hidden="true" width="1" height="1"
      style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none" :style="frameStyle" />
    <AirborneView v-if="aerial && !cabin && !exteriorFailed" :phase="phase" :seconds="exteriorSeconds"
      :angle="angle" :paused="paused" :suspended="gameOpen" @ready="outsideReady" @failed="exteriorFailed=true;problem='외부 장면을 열 수 없습니다.'"/>
    <ModelView
      v-if="visited || cabin" v-show="cabin" :suspended="!cabin || gameOpen" :menu-open="settings || audioOpen || mapOpen"
      ref="cabinView"
      @availability="cabinStatus"
      :party-id="exiting || trip.state!=='ACTIVE' || now>=trip.endsMs-1000 ? undefined : trip.partyId"
      :can-walk="canWalk"
      :allow-exit="trip.state==='ACTIVE'"
      @exit="exitDialog?.open()"
      :pause-for-walk="pauseForWalk"
      :focusing="focus?.state==='FOCUS'"
      @walk="walkChanged"
      :asset="trip.layoutVersion === premiumVersion ? premiumAsset : 'aircraft-cabin'"
      :seat="trip.seatId"
      :flight-phase="phase"
      :quiet="!show"
      :preferences="seatPreferences"
      @preferences="seatPreferences = $event"
      :instruments="{ ...gauges, route: origin + ' → ' + arrival, focus: focusSeconds }"
    />
    <div v-if="!cabin && (problem || blocked)" class="air-message">
      <p>
        {{
          problem ||
          (blocked
            ? "준비된 영상을 재생하세요."
            : "이 환경에서 재생할 수 있는 비행 영상이 없습니다.")
        }}
      </p>
      <button v-if="active || problem" @click="retry">
        <Play :size="15" /> {{ problem ? "다시 시도" : "직접 재생" }}</button
      ><button v-if="loaded && !aerial" @click="switchView(angle)">3D 외부 시점</button><button @click="switchView('cabin')"><Sight :size="15" />기내 시점</button>
    </div>
    <div v-if="show && audioOpen" class="air-mix-panel"><SoundMixer /></div>
    <button v-if="blockedSound && sound.enabled" class="unlock-flight" @click="toggleSound">소리 켜기</button>
    <template v-if="show && instrumentsReady">
      <div class="air-atlas" v-show="walk==='seated'">
        <RouteMap
          :route="route"
          :origin="origin"
          :arrival="arrival"
          :progress="progress"
          :expanded="mapOpen"
          @expand="mapOpen = !mapOpen"
        />
      </div>
      <div
        v-if="landingPending && (trip.state === 'ARRIVED' || now >= trip.endsMs)"
        class="air-arrived"
      >
        도착 완료 · 연출 마무리 중 <button @click="emit('landingFinished')">연출 건너뛰기</button>
      </div>
      <div class="air-id">
        <span class="air-brand">0km</span
        ><span class="air-idtext"
          >{{ origin }} <span>→</span> {{ arrival }} <b>{{ city }}</b></span
        ><span class="air-phase"><i /> {{ gauges.stage }}</span>
        <span v-if="trip.partyName">{{trip.partyName}}</span>
      </div>
      <div class="air-clock">
        <FlightCompanions v-if="!exiting && trip.state==='ACTIVE' && trip.partyId" :id="trip.partyId"/>
        <span>도착까지 · {{ Math.floor(progress * 100) }}%</span
        ><strong>{{ durationText(remainder * 60) }}</strong>
        <small class="arrival-detail"
          ><span v-if="remainingKm !== null">예상 {{ remainingKm.toLocaleString() }} km</span>
          <span v-if="zoneClock">현지 {{ zoneClock.format(now) }}</span></small
        >
        <div class="air-line">
          <i :style="{ width: progress * 100 + '%' }" />
        </div>
      </div>
      <div class="air-data">
        <small>연출 계기 · {{ gauges.datum }} 고도 / 지상속도</small>
        <div>
          <span
            ><strong>{{ gauges.altitude.toLocaleString() }}</strong> ft</span
          ><span
            ><strong>{{ gauges.speed }}</strong> km/h</span
          ><button
            v-if="focus"
            :disabled="walk!=='seated'"
            :aria-label="focus.state === 'PAUSED' ? '집중 계속하기' : '집중 일시정지'"
            @click="emit('focus')"
          >
            <Timer :size="14" />{{ walk!=='seated' ? '휴식 중' : focus.state === "PAUSED" ? "집중 계속하기" : "집중" }}
            {{ durationText(focusSeconds) }} / 목표 {{ focus.targetMinutes }}분
          </button>
          <StudyTasks v-if="!guestRoom && trip.state==='ACTIVE'" @open="settings=false;audioOpen=false;mapOpen=false;cabinView?.interrupt()"/>
          <BreakDoor v-if="!exiting && trip.state==='ACTIVE'" :source="{key:trip.id}" :party="trip.partyId || undefined"
            :volume="sound.enabled ? sound.mix.master * sound.fx : 0" :can-resume="walk==='seated'"
            @open="gameOpen=true;settings=false;audioOpen=false;mapOpen=false;cabinView?.interrupt()" @close="gameOpen=false" @playing="cabinView?.setPlaying($event)" />
        </div>
      </div>
      <div class="air-nav">
        <small v-if="cabin&&!canWalk&&trip.layoutVersion===premiumVersion" class="air-seat-note">
          {{phase==='DEPARTURE'?'이륙 중이에요. 순항할 때 통로를 걸을 수 있어요.':'착륙을 위해 좌석에 앉아 주세요.'}}
        </small>
        <div v-if="settings" class="air-settings">
          <a v-if="!guestRoom" class="air-wardrobe" href="0kmmate://open" @click.stop>호두에게 맡기기</a>
          <RouterLink v-if="cabin && !guestRoom && walk==='aisle'" to="/avatar-studio"
            class="air-wardrobe">아바타 스튜디오</RouterLink>
          <small class="air-mobile-instruments"
            >연출 계기 · {{ gauges.altitude.toLocaleString() }} ft {{ gauges.datum }} ·
            {{ gauges.speed }} km/h</small
          >
          <label
            >시점<select
              aria-label="시점"
              :value="cabin ? 'cabin' : aerial ? angle : active?.id"
              @change="switchView(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="a in library[phase]" :key="a.id" :value="a.id">
                {{ a.label || names[phase] + " 영상" }}
              </option>
              <option value="profile">외부 · 측면</option>
              <option value="chase">외부 · 후방</option>
              <option value="cabin">내 좌석 · 기내</option>
            </select></label><button v-if="!cabin" @click="fit = fit === 'contain' ? 'cover' : 'contain'">
            <Ratio :size="15" />{{ fit === "contain" ? "화면 채우기" : "원본 전체 보기" }}</button>
        </div>
        <div v-if="settings && active?.webPath && !cabin && !aerial" class="air-settings">
          <label
            >화질<select
              aria-label="화질"
              :value="quality"
              @change="switchQuality(($event.target as HTMLSelectElement).value)"
            >
              <option value="web">720p · 전체 영상</option>
              <option value="original">4K · 원본</option>
            </select></label
          >
        </div>
        <button v-if="!cabin && longWait && !blocked && !problem" class="air-buffer" @click="retry">
          버퍼링 중 · 다시 불러오기
        </button>
        <div class="air-tools">
          <button v-if="trip.state==='ACTIVE'" class="air-exit" @click="exitDialog?.open()">비행 나가기</button>
          <button class="air-switch" @click="switchView(cabin ? (aerial ? angle : active?.id || '') : 'cabin')">
            {{cabin?(aerial?'외부 시점':'비행 영상'):walk==='seated'?'내 좌석 · 기내':'기내 둘러보기'}}
          </button>
          <button
            v-if="!cabin"
            :aria-label="paused || blocked ? '영상 재생' : '영상 일시정지'"
            @click="togglePlay"
          >
            <Play v-if="paused || blocked" :size="16" /><Pause v-else :size="16" /></button
          ><button
            aria-label="개인 환경음"
            :aria-expanded="audioOpen"
            @click="
              audioOpen = !audioOpen;
              settings = false;
            "
          >
            <Music2 :size="15" aria-hidden="true"/></button
          ><button
            aria-label="영상 설정"
            :aria-expanded="settings"
            @click="
              settings = !settings;
              audioOpen = false;
            "
          >
            <MoreHorizontal :size="18" /></button
          ><button
            :aria-label="fullscreen ? '전체화면 종료' : immersive ? '몰입 모드 종료' : '전체화면'"
            @click="toggleFull"
          >
            <Minimize v-if="fullscreen || immersive" :size="16" /><Maximize v-else :size="16" />
          </button>
        </div>
      </div>
    </template>
    <button
      v-if="instrumentsReady"
      class="air-show"
      :aria-label="show ? '조작 숨기기' : '조작 보이기'"
      @click="show = !show"
    >
      <EyeOff v-if="show" :size="15" /><Eye v-else :size="15" />
    </button>
    <span v-if="immersive && show" class="air-mode">브라우저 몰입 모드</span>
  </section>
</template>
<style src="./flight-player.css"></style>
