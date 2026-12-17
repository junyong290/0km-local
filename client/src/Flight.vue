<script setup lang="ts">
import PassportNotice from './PassportNotice.vue'
import { ref, onMounted, computed, watch, onBeforeUnmount } from "vue";
import { Plane, ArrowRight, Ticket, ArrowLeft, Maximize, Minimize } from "lucide-vue-next";
import { useRouter, useRoute } from "vue-router";
import { api, ApiError, errorText } from "./api";
import { useStudio } from "./store";
import type { Focus, Space } from "./types";
import {prepareSound,unlockSound,stopSound,sound,blockedSound} from './flightSound'
import BoardingLounge from './BoardingLounge.vue'
import FlightMix from './FlightMix.vue'
import { TearGesture, tearFinish } from "./tear";
import { usePaperFoley } from "./paperFoley";
import { useInteractionAudio } from "./interactionAudio";
import EffectControls from "./EffectControls.vue";
import { cabins, classOf, type CabinName } from './cabinLayout'
import ModelView from "./ModelView.vue";
import {guestRoom} from './guest'
import FlightPlayer from "./FlightPlayer.vue";
import { flightClips } from "./flightMedia";
import DestinationPicker from "./components/DestinationPicker.vue";
import { change, enter, takeAdmission, explain, path as partyPath, type Party } from "./studyFlights";
import { issueSeat, seatProblem, transient } from './seatSync'
import "./study-flights.css";
import RouteMap from "./RouteMap.vue";
import { routeLand } from "./routeLand";
import type { FlightRoute } from "./components/destinations";
import type { PassDetails } from "./boardingTicket";
import type { BoardingView } from "./boardingScene";
import {
  describeSeat,
  premiumAsset,
  premiumRows,
  premiumVersion,
  standardRows,
} from "./cabinLayout";
import { warmAircraftAsset } from "./aircraftAssets";
type Route = FlightRoute & { active?: boolean };
const effects = useInteractionAudio();

const store = useStudio(),
  router = useRouter(),
  route = useRoute(),
  routes = ref<Route[]>([]),
  selectedRoute = ref<Route>(),
  step = ref<"routes" | "exterior" | "cabin" | "ticket" | "waiting" | "flying">("routes"),
  sample = ref(false),
  seat = ref(""),
  draft = ref<any>(),
  ticket = ref<any>(),
  journey = ref<any>(),
  error = ref(""),
  busy = ref(false),
  version = ref(premiumVersion),
  leaveIntent = ref(false),
  count = ref(0),
  rowCount = ref(12),
  routesLoaded = ref(false),
  restoredTrip = ref(false);
const seatMapOpen = ref(false),
  planOpen = ref(false),
  sceneMode = ref<BoardingView | "transition">("exterior");
const partyId = String(route.query.party || "");
const party = ref<Party>();
const walking=ref(false);
const bookedSeats=computed(()=>party.value?.people?.flatMap(p=>!p.mine && p.seat?[p.seat]:[])??[])
const occupied = (id: string) => !!party.value?.people?.some(p => !p.mine && p.seat === id);
const seatPreview=(id:string)=>party.value?.people?.find(p=>!p.mine&&p.candidate===id)
function seatLabel(id:string){
  const owner=party.value?.people?.find(p=>p.seat===id)
  if(owner)return owner.mine?'내 좌석':owner.nickname+' · 확정'
  return seatPreview(id)?.nickname?seatPreview(id)!.nickname+' · 선택 중':seat.value===id?'내가 선택 중':'선택 가능'
}
const failure = ref<ReturnType<typeof seatProblem>>()
const reconnecting = ref(false), copyStatus = ref('')
let stopSeats=()=>{}
function stopWithError(e:unknown, stage:Parameters<typeof seatProblem>[1]) {
  stopSeats()
  reconnecting.value=false
  failure.value=seatProblem(e,stage)
  copyStatus.value=''
  error.value=''
}
async function retrySeats(){
  if(busy.value || !failure.value)return
  if(failure.value.code==='SEAT_OCCUPIED'){
    failure.value=undefined
    seatMapOpen.value=true
    followSeats()
    return
  }
  if(failure.value.reconnect){location.reload();return}
  busy.value=true
  failure.value=undefined
  try { await recover() } finally { busy.value=false }
}
async function copyProblem(){
  if(!failure.value)return
  try {
    await navigator.clipboard.writeText(failure.value.details)
    copyStatus.value='복사했어요'
  }catch{copyStatus.value='복사할 수 없어요. 확인 번호를 이용해 주세요.'}
}
function followSeats(){
  stopSeats()
  reconnecting.value=false
  let misses=0, nextTry=0
  let closed=false, running=false, dirty=false, retry=0, socket:WebSocket|undefined
  const pump=async()=>{
    if(closed||!party.value||!choosing()||document.hidden||Date.now()<nextTry)return
    if(running||busy.value){dirty=true;return}
    running=true;dirty=false
    const old=party.value
    try{
      const fresh=await change(old,'presence',{
        stage:step.value==='ticket'?'ticket':'seat',layoutVersion:version.value,
        candidate:step.value==='cabin'&&seat.value&&seat.value!==old.mine?.seat?seat.value:undefined
      })
      if(closed||busy.value||party.value!==old)return
      misses=0;reconnecting.value=false
      if(!fresh.mine||fresh.revision!==old.revision||fresh.phase==='CANCELLED'||fresh.phase==='ARRIVED'||
          (!fresh.mine.readyMs&&fresh.serverMs>fresh.cutoff)){
        stopSeats()
        await router.replace(partyPath(partyId))
        return
      }
      party.value=fresh
      if(fresh.mine.readyMs){waitForParty(fresh,true);return}
      if(fresh.mine.ticket!==old.mine?.ticket){await recover();return}
      if(occupied(seat.value)&&seat.value){
        seat.value=''
        error.value='방금 다른 여행자가 선택한 좌석이에요. 다른 좌석을 선택해 주세요.'
        seatMapOpen.value=true
      }
    }catch(e){
      if(closed||busy.value||party.value!==old)return
      if(transient(e)&&++misses<=2){
        nextTry=Date.now()+1500
        reconnecting.value=true
      }else stopWithError(e,'presence')
    }
    finally{running=false;if(dirty&&!closed&&!busy.value)void pump()}
  }
  const sync=()=>{void pump()}
  function connect(){
    if(closed)return
    socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws/study/'+partyId)
    socket.onmessage=e=>{if(e.data==='joined'||e.data==='refresh')sync()}
    socket.onclose=()=>{if(!closed)retry=window.setTimeout(connect,3000)}
  }
  const unwatch=watch([step,seat,busy],sync)
  const poll=window.setInterval(sync,3500)
  document.addEventListener('visibilitychange',sync)
  stopSeats=()=>{
    closed=true;unwatch();clearInterval(poll);clearTimeout(retry);socket?.close()
    document.removeEventListener('visibilitychange',sync)
  }
  connect();sync()
}
async function prepareParty(generation: number) {
  const admitted=takeAdmission(partyId)
  let r=admitted||await api<Party>(partyPath(partyId));
  if (destroyed || generation !== recovery) return;
  if(!admitted && r.mine && !r.mine.journeyId && (r.phase==='SCHEDULED'||r.phase==='FLYING'&&(r.mine.readyMs||r.serverMs<=r.cutoff))){
    const check=await enter(r)
    if(destroyed||generation!==recovery)return
    if(check.conflict){
      await router.replace({path:partyPath(partyId),query:{action:'enter'}})
      return
    }
    r=check.room
  }
  if(r.mine && (r.mine.readyMs || route.query.lounge==='1') && (r.phase==='SCHEDULED'||r.phase==='FLYING')){
    waitForParty(r,r.phase==='FLYING')
    return
  }
  if (!r.mine || r.mine.readyMs || r.phase === "CANCELLED" || r.serverMs > r.cutoff) {
    await router.replace(partyPath(partyId));
    return;
  }
  autoOpen.value=!route.query.view && !r.mine.seat
  party.value = r;
  selectedRoute.value = r.route;
  targetMinutes.value = r.route.durationMinutes;
  sample.value = false;
  const candidate=r.people?.find(p=>p.mine)?.candidate
  seat.value = r.mine.seat || (candidate && !occupied(candidate) ? candidate : "");
  if (r.mine.ticket) {
    setTicket({ ticketId:r.mine.ticket, ticketIssuedMs:r.departure });
    key = crypto.randomUUID();
  }
  step.value = r.mine.ticket ? "ticket" : "exterior";
  if(route.query.change==='1'&&!route.query.view){
    seat.value=''
    step.value='cabin'
  }else if(!r.mine.ticket || route.query.view==='cutaway'||route.query.view==='seated'||route.query.view==='exterior'){
    queryView(route.query)
  }
  followSeats()
}
const waitPoster=ref('')
function waitForParty(room:Party, restored=false){
  stopSeats()
  party.value=room
  restoredTrip.value=restored
  step.value='waiting'
  taking.value=false
}
async function selectPartySeat(){
  await router.replace({path:'/flight',query:{party:partyId,change:'1'}})
  if(!destroyed)await recover()
}
const boardingModel = ref<InstanceType<typeof ModelView>>(),
  handoff = ref(false),
  handoffFading = ref(false),
  ticketAt = ref(0);
const boardingView = computed<BoardingView>(() =>
  step.value === "exterior"
    ? "exterior"
    : step.value === "ticket" || handoff.value
      ? "ticket"
      : seat.value
        ? "seated"
        : "cutaway",
);
const modern = computed(
  () =>
    rowCount.value === 12 &&
    (sample.value || !draft.value?.layoutVersion || draft.value.layoutVersion === premiumVersion),
);
const seatRows = computed(() =>
  modern.value ? premiumRows : standardRows.slice(0, rowCount.value),
);
// Don't construct a hidden WebGL scene when the timetable arrives. Warm it
// on preview intent and retain an existing scene on the way back to routes.
const restingPreview = ref(false)
let previewExpiry = 0
function primePreview() {
  if (step.value !== 'routes' || partyId || restingPreview.value) return
  restingPreview.value = true
  previewExpiry = window.setTimeout(() => { restingPreview.value = false }, 90000)
}
watch(step, (next, previous) => {
  window.clearTimeout(previewExpiry)
  restingPreview.value = false
  if (next !== 'routes' || partyId) return
  sceneImmersive.value = false
  if (document.fullscreenElement === studio.value) void document.exitFullscreen().catch(() => {})
  if (previous === 'exterior' || previous === 'cabin' || previous === 'ticket') primePreview()
})
const choosing = () =>
  step.value === "exterior" || step.value === "cabin" || step.value === "ticket";
let navigation = false,
  handoffTimer = 0;
function queryView(q: typeof route.query) {
  if (
    !String(q.view || "") ||
    !["exterior", "cutaway", "seated", "ticket"].includes(String(q.view))
  )
    return false;
  const code = String(q.seat || "");
  if (!partyId && q.preview === "1" && !journey.value) {
    sample.value = true;
    rowCount.value = q.rows === "3" ? 3 : 12;
  }
  if (!sample.value && !draft.value && !party.value) return false;
  const validSeat =
    /^(0[1-9]|1[0-2])[A-F]$/.test(code) && Number(code.slice(0, 2)) <= rowCount.value;
  if (
    q.view === "ticket" &&
    (sample.value || ticket.value) &&
    validSeat &&
    (sample.value || code === draft.value?.confirmedSeatId || code === party.value?.mine?.seat)
  ) {
    seat.value = code;
    step.value = "ticket";
  } else if (q.view === "seated" && validSeat && !occupied(code)) {
    seat.value = code;
    step.value = "cabin";
  } else {
    seat.value = "";
    step.value = q.view === "exterior" ? "exterior" : "cabin";
  }
  seatMapOpen.value = false;
  return true;
}
watch(
  () => route.fullPath,
  () => {
    if (route.path !== "/flight" || navigation || journey.value || busy.value || step.value==="waiting") return;
    if (!queryView(route.query) && choosing() && !route.query.view) {
      if (partyId) { step.value = "exterior"; seat.value = ""; return; }
      step.value = "routes";
      seat.value = "";
      seatMapOpen.value = false;
    }
  },
);
watch(
  () => [step.value, seat.value, rowCount.value] as const,
  async () => {
    if (route.path !== "/flight" || destroyed) return;
    const current = route.query,
      q = { ...current };
    for (const k of ["view", "seat", "preview", "rows"]) delete q[k];
    if (!choosing() || boardingView.value!=="cutaway") delete q.zone;
    if (choosing()) {
      q.view = boardingView.value;
      if (seat.value) q.seat = seat.value;
      if (sample.value) q.preview = "1";
      if (rowCount.value === 3) q.rows = "3";
    }
    if (
      ["view", "seat", "preview", "rows"].every(
        (k) => String(q[k] || "") === String(current[k] || ""),
      )
    )
      return;
    navigation = true;
    try {
      await (q.view === current.view || step.value === "flying" || step.value === "waiting"
        ? router.replace({ query: q })
        : router.push({ query: q }));
    } finally {
      navigation = false;
    }
  },
);
function pickSeat(id: string) {
  if (occupied(id)) { error.value = "동행이 이미 선택한 좌석입니다."; return; }
  if (partyId) {
    error.value = ""
    if(failure.value?.code==='SEAT_OCCUPIED'){failure.value=undefined;followSeats()}
  }
  if (step.value !== "cabin" || busy.value) return;
  const changed = seat.value !== id;
  seat.value = id;
  if (changed) void effects.play("ui", () => !destroyed && seat.value === id);
  seatMapOpen.value = false;
  void warmAircraftAsset("boarding-pass").catch(() => {});
}
function planPick(r: Route, goal: number, pause: number) {
  targetMinutes.value = goal;
  breakMinutes.value = pause;
  void begin(r);
}
function backToRoutes() {
  if (partyId) { void router.push(partyPath(partyId)); return; }
  if (busy.value) return;
  step.value = "routes";
  seat.value = "";
  sample.value = false;
  seatMapOpen.value = false;
  planOpen.value = false;
}
function finishHandoff() {
  if (!handoffFading.value) return;
  clearTimeout(handoffTimer);
  handoff.value = false;
  handoffFading.value = false;
}
function visualReady() {
  if (!handoff.value || handoffFading.value) return;
  handoffFading.value = true;
  clearTimeout(handoffTimer);
  // A busy first paint may start the CSS fade late. Retire the WebGL scene
  // when the compositor finishes, with a fallback for disabled animations.
  if(matchMedia("(prefers-reduced-motion: reduce)").matches ||
     document.documentElement.hasAttribute('data-still') || !sceneShell.value)finishHandoff()
  else handoffTimer=window.setTimeout(finishHandoff,900)
}
const studio=ref<HTMLElement>(), taking=ref(false)
const sceneShell = ref<HTMLElement>(),
  sceneFull = ref(false),
  sceneImmersive = ref(false);
let readyDeparture: HTMLVideoElement | undefined,
  preloadEpoch = 0,
  destroyed = false,
  recovery = 0;
function syncFull() {
  sceneFull.value = !!studio.value && document.fullscreenElement === studio.value;
}
async function sceneFullscreen() {
  if (sceneImmersive.value) {
    sceneImmersive.value = false;
    return;
  }
  try {
    if (sceneFull.value) await document.exitFullscreen();
    else if (document.fullscreenEnabled) await studio.value?.requestFullscreen();
    else sceneImmersive.value = true;
  } catch {
    sceneImmersive.value = true;
  }
}
function sceneKey(e: KeyboardEvent) {
  if (e.key === "Escape") sceneImmersive.value = false;
}
function finishPreload() {
  if (readyDeparture) {
    readyDeparture.pause();
    readyDeparture.removeAttribute("src");
    readyDeparture.load();
    readyDeparture = undefined;
  }
}
watch(step, async (state) => {
  const requestEpoch = ++preloadEpoch;
  stopTear()
  if(state==='flying')return
  if(state!=='waiting'||!readyDeparture)finishPreload()
  if (state === 'ticket' && sample.value) {
    key = crypto.randomUUID()
    paper.warm()
  }
  if ((state !== "ticket" && state!=='waiting') || sample.value) return;
  prepareSound(String(store.me?.id||'guest'))
  if (state === 'ticket') paper.warm()
  if(readyDeparture || (guestRoom && state==="waiting" && !party.value?.mine?.ticket))return
  void routeLand(ticketRoute.value?.origin==='GMP').catch(()=>{})
  try {
    const clips = await flightClips(partyId);
    if (
      !destroyed &&
      requestEpoch === preloadEpoch &&
      (step.value === "ticket" || step.value==="waiting") &&
      clips.DEPARTURE[0]?.path
    ) {
      readyDeparture = document.createElement("video");
      readyDeparture.preload = "auto";
      readyDeparture.playsInline=true
      readyDeparture.defaultMuted=readyDeparture.muted = true;
      waitPoster.value=clips.DEPARTURE[0].posterPath||''
      if(waitPoster.value){
        readyDeparture.poster=waitPoster.value
        const image=new Image()
        image.src=waitPoster.value
        void image.decode().catch(()=>{})
      }
      readyDeparture.src = clips.DEPARTURE[0].webPath || clips.DEPARTURE[0].path;
    }
  } catch {}
});
const needsNewTicket = ref(false);
const targetMinutes = ref(25),
  breakMinutes = ref(0),
  preferredSpace = ref("");
const destinationOptions = ref<Space[]>([]);
const ticketRoute = computed(
  () => selectedRoute.value || routes.value.find((r) => r.id === draft.value?.routeId),
);
async function readPlan() {
  targetMinutes.value = draft.value.targetMinutes ?? 25;
  breakMinutes.value = draft.value.plannedBreakMinutes ?? 0;
  preferredSpace.value = draft.value.destinationSpaceId ?? "";
  destinationOptions.value = !guestRoom && draft.value.destinationId
    ? await api<Space[]>(
        "/destinations/" + encodeURIComponent(draft.value.destinationId) + "/spaces",
      )
    : [];
}
async function confirmPlan() {
  if (partyId) { step.value = "cabin"; return; }
  if (sample.value) {
    step.value = "cabin";
    return;
  }
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    draft.value = await api(
      "/trip-drafts/" + draft.value.id,
      "PATCH",
      {
        expectedVersion: draft.value.version,
        targetMinutes: targetMinutes.value,
        plannedBreakMinutes: breakMinutes.value,
        destinationSpaceId: preferredSpace.value || null,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      crypto.randomUUID(),
    );
    step.value = "cabin";
  } catch (e) {
    error.value = errorText(e);
  } finally {
    busy.value = false;
  }
}
const ticketNotice = computed(() => {
  if (partyId) return "탑승권을 찢으면 라운지에서 출발을 기다려요.";
  if (sample.value) return "점선을 따라 종이를 절취해 보세요.";
  const state = ticket.value?.focusMode ? ticket.value.focusState : store.focus?.state;
  if (state === "PAUSED")
    return "절취하면 비행이 출발합니다. 기존 집중의 일시정지 상태를 유지합니다.";
  if (state === "FOCUS") return "절취하면 비행이 출발합니다. 진행 중인 집중 기록을 이어갑니다.";
  return "절취하면 비행과 새 집중 세션을 함께 시작합니다.";
});
function setTicket(record: {
  ticketId: string;
  focusMode?: string;
  focusSessionId?: string | null;
  focusState?: string | null;
  ticketIssuedMs?: number;
}) {
  ticket.value = {
    id: record.ticketId,
    focusMode: record.focusMode,
    focusSessionId: record.focusSessionId,
    focusState: record.focusState,
  };
  needsNewTicket.value = false;
  const issuedKey = "zerokm-pass-time-" + store.me?.id + "-" + record.ticketId;
  let issued = record.ticketIssuedMs;
  try {
    issued = issued || Number(localStorage.getItem(issuedKey)) || undefined;
  } catch {}
  ticketAt.value = issued || Date.now();
  try {
    localStorage.setItem(issuedKey, String(ticketAt.value));
  } catch {}
}
const printedPass = computed<PassDetails | undefined>(() => {
  if ((step.value !== "ticket" && !handoff.value) || !seat.value) return undefined;
  const r = ticketRoute.value;
  const fmt = (ms: number, zone: string) =>
    new Intl.DateTimeFormat("ko-KR", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: zone,
    }).format(ms);
  const duration = (r?.representativeDurationSeconds ?? (r?.durationMinutes ?? 0) * 60) * 1000,
    at = party.value?.departure ?? ticketAt.value;
  return {
    origin: r?.origin || "ICN",
    arrival: r?.arrivalAirport || "—",
    city: r?.name || (sample.value ? "미리보기" : "—"),
    seat: seat.value,
    flight: r?.flightNumber || "0km",
    passenger: party.value?.people?.find(p=>p.mine)?.nickname,
    departure: sample.value ? "미리보기" : fmt(at, r?.originAirportInfo?.timeZone || "Asia/Seoul"),
    arrivalTime: sample.value
      ? "미리보기"
      : duration && r?.arrivalAirportInfo?.timeZone
        ? fmt(at + duration, r.arrivalAirportInfo.timeZone)
        : "—",
    goal: draft.value?.targetMinutes ?? targetMinutes.value,
    preview: sample.value,
  };
});
const track = ref<{ left: number; top: number; slope:number; height: number }>();
const autoOpen=ref(false)
const cameraZone=ref<CabinName>(), hoverZone=ref<CabinName>(), take=ref(0)
const requested=computed(()=>modern.value && step.value==='cabin' && !seat.value
  ? cabins.find(k=>k.id===route.query.zone) : undefined)
const intro=ref<typeof cabins[number]>()
const arrived=computed(()=>!!requested.value && !intro.value && cameraZone.value===requested.value.id && sceneMode.value==='cutaway')
const visibleRows=computed(()=>seatRows.value.filter(row=>!requested.value || classOf(row[0])===requested.value.id))
function selectClass(zone?:CabinName){
  if(zone===requested.value?.id)return
  seatMapOpen.value=false
  const query={...route.query,zone}
  void (requested.value?router.replace({query}):router.push({query}))
}
function pickFromModel(id:string){
  const zone=modern.value && classOf(id)
  if(zone && zone!==requested.value?.id){selectClass(zone);return}
  if(!zone || arrived.value)pickSeat(id)
}
const availability=ref<'loading'|'ready'|'failed'>('loading');
watch([requested,availability],([zone,status],old,cleanup)=>{
  intro.value=undefined
  hoverZone.value=undefined
  if(!zone || status!=='ready'){
    cameraZone.value=undefined
    if(old[0])take.value++
    return
  }
  boardingModel.value?.interrupt()
  intro.value=zone
  const travel=setTimeout(()=>{cameraZone.value=zone.id;take.value++},900)
  const hide=setTimeout(()=>{intro.value=undefined},1190)
  cleanup(()=>{clearTimeout(travel);clearTimeout(hide)})
},{immediate:true})
watch([step,availability,autoOpen,busy],([page,status,play,locked],_,cleanup)=>{
  if(page!=='exterior'){if(page==='cabin')autoOpen.value=false;return}
  if(!play || locked || status!=='ready')return
  const timer=setTimeout(()=>{autoOpen.value=false;step.value='cabin'},2600)
  cleanup(()=>clearTimeout(timer))
})
const preparingDeparture=computed(()=>step.value==='exterior' && !partyId && autoOpen.value && availability.value==='loading')
const seatReady=computed(()=>availability.value==='failed' ||
  (availability.value==='ready' && sceneMode.value==='seated'));
// A saved reservation can arrive well before the first WebGL frame.
// Projecting the perforation confirms both the seat camera and paper entrance.
const ticketReady=computed(()=>step.value==='ticket' && availability.value==='ready' &&
  sceneMode.value==='ticket' && !!track.value);
const canTear=computed(()=>step.value==='ticket' && !!printedPass.value &&
  (ticketReady.value || availability.value==='failed'));
const gesture = new TearGesture();
const paper = usePaperFoley(() => {
  const prefs = effects.prefs.value
  if (sample.value) return prefs.enabled ? prefs.volume : 0
  if (!sound.enabled || (prefs.explicit && (!prefs.enabled || !prefs.volume))) return 0
  return sound.mix.master * sound.fx
});
let key = "",
  interval = 0;
const stage = computed(() =>
  String(journey.value?.stage || journey.value?.phase || "").toUpperCase(),
);
const arrivalSpaces = ref<Space[]>([]);
const flightPlayer = ref<InstanceType<typeof FlightPlayer>>();
const finishLanding = ref(false);
watch([stage,finishLanding],([phase,finishing])=>{
  if(phase==='ARRIVED'&&!finishing&&document.fullscreenElement===studio.value)
    void document.exitFullscreen().catch(()=>{})
})
const syncError = ref("");
const arrivalMapOpen = ref(false);
const activeRoute = computed<Route | undefined>(() => {
  const trip = journey.value;
  if (!trip) return ticketRoute.value;
  if (trip.routeSnapshot) return trip.routeSnapshot;
  const matchingDraft = trip.draftId === draft.value?.id ? draft.value : undefined;
  const id = trip.routeId ?? matchingDraft?.routeId,
    version = trip.routeVersion ?? matchingDraft?.routeVersion;
  return id && version
    ? routes.value.find((r) => r.id === id && r.routeVersion === version)
    : undefined;
});
const lastJourneyKey = computed(() => "zerokm-v5-last-journey-" + store.me?.id);
const routeError = ref("");
async function loadRoutes() {
  routeError.value = "";
  routesLoaded.value = false;
  try {
    routes.value = (await api<Route[]>("/routes")).filter((r) => r.active !== false);
  } catch (e) {
    routeError.value = errorText(e);
  } finally {
    routesLoaded.value = true;
  }
}
onMounted(() => {
  if (route.query.preview === "1" && !store.me) queryView(route.query);
  void loadRoutes();
});
async function recover() {
  const generation = ++recovery;
  if (!store.me) return;
  try {
    if (partyId) { stopSeats(); failure.value=undefined; await prepareParty(generation); return; }
    const st = await api<any>("/me/active-state");
    if (destroyed || generation !== recovery) return;
    if (st.journey) {
      store.setFocus(st.focus);
      store.journey = st.journey;
      restoredTrip.value = true;
      const trip = st.journey.routeSnapshot
        ? st.journey
        : await api("/journeys/" + encodeURIComponent(st.journey.id));
      if (destroyed || generation !== recovery) return;
      journey.value = trip;
      sessionStorage.setItem(lastJourneyKey.value, st.journey.id);
      step.value = "flying";
      startClock();
    } else if (st.draft) {
      draft.value = st.draft;
      seat.value = st.draft.confirmedSeatId || st.draft.previewSeatId || "";
      await readPlan();
      selectedRoute.value = routes.value.find((r) => r.id === st.draft.routeId);
      if (st.draft.ticketId) {
        setTicket(await api("/tickets/" + st.draft.ticketId));
        key = sessionStorage.getItem("zerokm-ticket-" + ticket.value.id) || crypto.randomUUID();
        sessionStorage.setItem("zerokm-ticket-" + ticket.value.id, key);
        step.value = "ticket";
      } else if (!queryView(route.query)) step.value = seat.value ? "cabin" : "exterior";
    } else {
      const last = sessionStorage.getItem(lastJourneyKey.value);
      if (!last) return;
      const trip = await api<{
        id: string;
        state: string;
        phase: string;
        destinationId: string;
      }>("/journeys/" + encodeURIComponent(last));
      if(trip.state==='LEFT'){void showExit(last,false);return}
      if (trip.state === "ARRIVED") {
        journey.value = trip;
        step.value = "flying";
        if(!guestRoom)arrivalSpaces.value = await api("/destinations/" + trip.destinationId + "/spaces");
      } else sessionStorage.removeItem(lastJourneyKey.value);
    }
  } catch (e) {
    if(partyId){
      if(!destroyed && generation===recovery)stopWithError(e,'read')
    }else error.value = errorText(e);
  }
}
watch(() => store.me?.id, recover, { immediate: true });
onMounted(() => {
  document.addEventListener("fullscreenchange", syncFull);
  window.addEventListener("keydown", sceneKey);
  window.addEventListener("pointerdown", interruptOther, true)
  document.addEventListener("visibilitychange", stopTear)
  window.addEventListener("blur", stopTear);
  window.addEventListener("resize", stopTear);
});
onBeforeUnmount(() => {
  window.clearTimeout(previewExpiry);
  stopSeats();
  destroyed = true;
  recovery++;
  clearTimeout(handoffTimer);
  finishPreload();
  document.removeEventListener("fullscreenchange", syncFull);
  window.removeEventListener("keydown", sceneKey);
  clearInterval(interval);
  stopTear()
  paper.stop()
  stopSound()
  window.removeEventListener("pointerdown",interruptOther,true)
  document.removeEventListener("visibilitychange",stopTear)
  window.removeEventListener("blur", stopTear);
  window.removeEventListener("resize", stopTear);
});
function dismissArrival() {
  arrivalMapOpen.value = false;
  sessionStorage.removeItem(lastJourneyKey.value);
  journey.value = null;
  step.value = "routes";
  seat.value = "";
}
let stroke:{id:number,el:HTMLElement,box:DOMRect,slope:number}|undefined
function interruptOther(e:PointerEvent){if(stroke&&stroke.id!==e.pointerId)stopTear()}
function stopTear(e?:Event){
  const old=stroke
  if(e instanceof PointerEvent&&old?.id!==e.pointerId)return
  stroke=undefined
  gesture.stop()
  if(old)count.value=Math.min(31,gesture.count)
  if(old?.el.hasPointerCapture(old.id))old.el.releasePointerCapture(old.id)
}
function startClock() {
  clearInterval(interval);
  syncError.value = "";
  let pending = false;
  const journeyId = journey.value?.id;
  interval = window.setInterval(async () => {
    if (pending || destroyed || !journeyId || journey.value?.id !== journeyId) return;
    pending = true;
    try {
      const next = await api<any>("/journeys/" + journeyId);
      if (destroyed || journey.value?.id !== journeyId) return;
      if(next.state==='LEFT'){void showExit(journeyId);return}
      if (next.state === "ARRIVED" && journey.value.state !== "ARRIVED")
        finishLanding.value = flightPlayer.value?.landingIsPlaying(true) ?? false;
      journey.value = next;
      if (next.state === "ARRIVED") {
        clearInterval(interval);
        await store.restore();
        if(!guestRoom)arrivalSpaces.value = await api("/destinations/" + next.destinationId + "/spaces");
      }
      syncError.value = "";
    } catch (e) {
      if (!destroyed) syncError.value = errorText(e);
    } finally {
      pending = false;
    }
  }, 1250);
}
const guestExited=ref(false)
let leaving=false
async function showExit(id:string,animate=true){
  if(leaving || destroyed)return
  leaving=true
  clearInterval(interval)
  sessionStorage.removeItem(lastJourneyKey.value)
  if(store.journey?.id===id)store.journey=null
  if(store.focus?.id===journey.value?.focusId)store.setFocus(null)
  if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{})
  if(guestRoom){guestExited.value=true;return}
  await router.replace({path:'/flight-summary/'+encodeURIComponent(id),state:{descent:animate?id:null}})
}
let focusBusy=false;
async function focusControl(pauseOnly=false) {
  const f = store.focus;
  if(focusBusy)return false;
  if(!f || (pauseOnly && f.state!=='FOCUS'))return true;
  focusBusy=true;
  error.value='';
  try {
    store.setFocus(
      await api<Focus>(
        "/focus-sessions/" + f.id + "/" + (f.state === "PAUSED" ? "resume" : "pause"),
        "POST",
        { expectedVersion: f.version },
        crypto.randomUUID(),
      ),
    );
    return !pauseOnly || store.focus?.state==='PAUSED';
  } catch (e) {
    error.value = errorText(e);
    return false;
  } finally {
    focusBusy=false;
  }
}
async function begin(r?: Route) {
  autoOpen.value=true
  if (busy.value) return;
  error.value = "";
  if (!r) {
    sample.value = true;
    seat.value = "";
    ticket.value = undefined;
    draft.value = undefined;
    selectedRoute.value = undefined;
    seatMapOpen.value = false;
    rowCount.value = 12;
    step.value = "exterior";
    return;
  }
  rowCount.value = 12;
  if (!store.me) {
    router.push({ path: "/auth", query: { next: "/flight" } });
    return;
  }
  selectedRoute.value = r;
  if (store.membership && !leaveIntent.value) {
    leaveIntent.value = true;
    return;
  }
  busy.value = true;
  try {
    if (store.membership) {
      await api(
        "/rooms/" + store.membership.roomId + "/leave",
        "POST",
        store.control(),
        crypto.randomUUID(),
      );
      store.membership = null;
    }
    draft.value = await api(
      "/trip-drafts",
      "POST",
      {
        routeId: r.id,
        destinationId: r.destinationId,
        routeVersion: r.routeVersion,
        targetMinutes: targetMinutes.value,
        plannedBreakMinutes: breakMinutes.value,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      crypto.randomUUID(),
    );
    step.value = "exterior";
    sample.value = false;
    await readPlan();
  } catch (e) {
    error.value = errorText(e);
  } finally {
    busy.value = false;
    leaveIntent.value = false;
  }
}
async function issue() {
  if (failure.value || !seat.value || busy.value || walking.value || (step.value==='cabin'&&!seatReady.value)) return;
  if(party.value?.mine?.ticket && party.value.mine.seat===seat.value && party.value.mine.ticket===ticket.value?.id){
    gesture.count=count.value=0;
    step.value='ticket';
    return;
  }
  error.value = "";
  busy.value = true;
  try {
    if (party.value) {
      const r = await issueSeat(party.value,seat.value,version.value);
      if (destroyed || !r.mine?.ticket) return;
      party.value = r;
      seat.value = r.mine.seat!
      reconnecting.value=false
      if(r.mine.readyMs){waitForParty(r,true);return}
      setTicket({ ticketId:r.mine.ticket, ticketIssuedMs:r.departure });
    } else if (!sample.value) {
      draft.value = await api(
        "/trip-drafts/" + draft.value.id + "/seat",
        "PUT",
        {
          confirmedSeatId: seat.value,
          layoutVersion: modern.value ? version.value : draft.value.layoutVersion,
          expectedVersion: draft.value.version,
        },
        crypto.randomUUID(),
      );
      draft.value = await api(
        "/trip-drafts/" + draft.value.id + "/ticket",
        "POST",
        { expectedVersion: draft.value.version },
        crypto.randomUUID(),
      );
      setTicket(draft.value);
    }
    gesture.count = 0;
    count.value = 0;
    key = crypto.randomUUID();
    if (ticket.value?.id) sessionStorage.setItem("zerokm-ticket-" + ticket.value.id, key);
    step.value = "ticket";
  } catch (e) {
    if(destroyed)return
    if(partyId)stopWithError(e,'seat')
    else error.value=errorText(e)
    if(partyId && e instanceof ApiError && e.code==='SEAT_OCCUPIED'){
      seat.value=''
      seatMapOpen.value=false
    }
  } finally {
    busy.value = false;
  }
}
let releaseAt=0
function beginFilm(result:any,restored:boolean,overlay:boolean){
  if(destroyed)return
  restoredTrip.value=restored
  journey.value=store.journey=result
  handoff.value=overlay
  handoffFading.value=false
  step.value='flying'
  taking.value=false
  try{sessionStorage.setItem(lastJourneyKey.value,result.id)}catch{}
  startClock()
  void store.restore().catch(()=>{if(!destroyed)syncError.value='집중 기록을 다시 확인하고 있습니다.'})
}
function frameReady(){
  clearTimeout(handoffTimer)
  handoffTimer=window.setTimeout(visualReady,Math.max(0,releaseAt-performance.now()))
}
function requestSoloBoarding() {
  return api<any>(
      "/trip-drafts/" + draft.value.id + "/board-and-start",
      "POST",
      {
        ticketId: ticket.value.id,
        ...(ticket.value.focusMode
          ? {
              focusMode: ticket.value.focusMode,
              focusSessionId: ticket.value.focusSessionId ?? null,
            }
          : {}),
        expectedVersion: draft.value.version,
        targetMinutes: draft.value.targetMinutes ?? targetMinutes.value,
        timezone: draft.value.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      key,
    );
}
async function board(event:Event) {
  if (failure.value || busy.value || needsNewTicket.value || !canTear.value) return;
  error.value = "";
  busy.value = true;
  stopTear()
  // Send only after a valid tear, before fullscreen/graphics work can delay
  // dispatch. Stay in the same trusted event for audio and fullscreen.
  const approval = !sample.value && !party.value ? requestSoloBoarding() : undefined
  if(!sample.value){
    taking.value=true
    unlockSound()
    if(event.isTrusted && !document.fullscreenElement && document.fullscreenEnabled &&
       navigator.userActivation?.isActive)void studio.value?.requestFullscreen?.().catch(()=>{})
  }
  releaseAt=performance.now()+320
  gesture.count=count.value=32
  boardingModel.value?.tearTo(1)
  paper.finish(key)
  try {
    if (party.value) {
      const ready=await change(party.value,"ready",{ticket:ticket.value.id})
      if(!destroyed){
        await new Promise(resolve=>setTimeout(resolve,Math.max(0,releaseAt-performance.now())))
        if(!destroyed)waitForParty(ready)
      }
      return;
    }
    if (sample.value) {
      gesture.count = 32;
      count.value = 32;
      return;
    }
    const result = await approval!
    beginFilm(result,false,true)
  } catch (e) {
    // A lost reply may follow a committed transaction. Match the exact booking.
    try{
      if(partyId){
        const fresh=await api<Party>(partyPath(partyId))
        if(!destroyed&&fresh.mine?.ticket===ticket.value?.id&&fresh.mine?.readyMs){waitForParty(fresh,true);return}
      }else{
        const state=await api<any>('/me/active-state')
        if(state.journey?.draftId===draft.value?.id && state.journey){beginFilm(state.journey,true,true);return}
      }
    }catch{/* keep the same ticket and idempotency key for manual retry */}
    taking.value=false
    if(document.fullscreenElement===studio.value)void document.exitFullscreen().catch(()=>{})
    if(partyId)stopWithError(e,'ready')
    else error.value=errorText(e)
    gesture.count=count.value=0
    if(edge.value)edge.value.style.transform=''
    boardingModel.value?.tearTo(0)
    if (!partyId && e instanceof ApiError && e.status === 409) needsNewTicket.value = true;
  } finally {
    busy.value = false;
  }
}
async function reviewTicket() {
  if (!draft.value?.id || busy.value) return;
  try {
    await store.restore();
    if (store.journey) {
      await recover();
      return;
    }
    draft.value = await api("/trip-drafts/" + draft.value.id);
    seat.value = draft.value.confirmedSeatId;
    await issue();
  } catch (e) {
    error.value = errorText(e);
  }
}
function drag(e:PointerEvent,start=false){
  if(failure.value||!canTear.value||busy.value||!e.isPrimary||(sample.value&&count.value===32))return
  const el=e.currentTarget as HTMLElement
  if(start){
    if(stroke||e.button!==0)return
    const box=el.getBoundingClientRect(),slope=track.value?.slope||0
    const y=e.clientY-box.top-22,len=box.height-44
    if(!gesture.start(e.clientX-box.left-box.width/2-slope*(y/len-.5),y,len))return
    stroke={id:e.pointerId,el,box,slope}
    try { el.setPointerCapture(e.pointerId) } catch { stopTear(); return }
    paper.begin(gesture.progress)
    if(!sample.value)unlockSound()
    return
  }
  if(!stroke||stroke.id!==e.pointerId)return
  const {box,slope}=stroke,len=box.height-44
  const before=gesture.progress
  const advance=(p:PointerEvent)=>{
    const y=p.clientY-box.top-22
    gesture.move(p.clientX-box.left-box.width/2-slope*(y/len-.5),y,len)
  }
  e.getCoalescedEvents?.().forEach(advance)
  advance(e)
  // Direct scene target and DOM meter. Pointer frequency never drives page rendering.
  if (gesture.progress>before) paper.move(gesture.progress)
  const p=Math.min(tearFinish,gesture.progress)
  boardingModel.value?.tearTo(p)
  if(edge.value)edge.value.style.transform='translate3d(0,'+(p*100)+'%,0)'
  const label=Math.min(31,gesture.count)+' / 32'
  if(meter.value && meter.value.textContent!==label)meter.value.textContent=label
  if(e.type==='pointerup'){
    stopTear()
    if(gesture.progress>=tearFinish)void board(e)
    else count.value=gesture.count
  }
}
const meter=ref<HTMLElement>()
const edge=ref<HTMLElement>()
</script>
<template>
  <section v-if="guestExited" class="wrap subpage"><p class="surface" role="status">비행에서 나왔어요. 이 창을 닫아도 됩니다.</p></section>
  <section v-else ref="studio" class="wrap subpage journey-studio" :class="{ 'hero-page': !partyId && (step === 'routes' || preparingDeparture), 'is-flying': step === 'flying', 'flight-edge':taking||step==='waiting'||(step==='flying'&&(stage!=='ARRIVED'||finishLanding)), 'departing':taking }">
      <div v-if="failure" class="boarding-error seat-failure" role="alert">
        <span>{{failure.message}}</span>
        <small v-if="failure.id">오류 확인 번호 {{ failure.id }}</small>
        <div>
          <button type="button" :disabled="busy" @click="retrySeats">{{ failure.code==='SEAT_OCCUPIED' ? '다른 좌석 선택' : '다시 시도' }}</button>
          <button type="button" @click="copyProblem">오류 정보 복사</button>
        </div>
        <small v-if="copyStatus" role="status">{{copyStatus}}</small>
      </div>
    <BoardingLounge v-if="step==='waiting' && party" :initial="party" :full="sceneFull"
      @fullscreen="sceneFullscreen" @seats="selectPartySeat"
      @fly="trip=>beginFilm(trip,restoredTrip || trip.phase!=='DEPARTURE',false)" />
    <div v-if="partyId && step === 'routes'" class="surface">
      <p v-if="!failure" role="status">{{error || '좌석 정보를 불러오고 있어요.'}}</p>
      <RouterLink :to="partyPath(partyId)">대기실로 돌아가기</RouterLink>
    </div>
    <div v-else-if="step === 'routes' || preparingDeparture" class="route-chooser" :inert="preparingDeparture">

      <DestinationPicker
        :routes="routes"
        :loading="!routesLoaded"
        @choose="planPick"
        @prime="primePreview"
        @preview="begin()"
      >
        <template #notice>
          <p v-if="routeError" class="notice" role="alert">
            {{ routeError }}
            <button type="button" class="btn outline" @click="loadRoutes">노선 다시 불러오기</button>
          </p>
        </template>
      </DestinationPicker>
    </div>
    <div v-if="preparingDeparture" class="air-preparing" role="status">기체와 객실 조명을 준비하고 있어요
      <button type="button" @click="backToRoutes">돌아가기</button>
    </div>
    <div
      v-if="choosing() || handoff || restingPreview"
      @pointerdown.capture="autoOpen=false" @keydown.capture="autoOpen=false"
      :data-zone="requested?.id" :data-arrived="arrived"
      ref="sceneShell"
      class="journey-prep"
      @animationend.self="finishHandoff"
      :inert="handoff || restingPreview"
      :class="{ 'warming-aircraft':restingPreview || preparingDeparture,'scene-immersive': sceneImmersive && !handoff, 'boarding-handoff': handoff, 'is-ready': handoffFading }"
      :data-stage="boardingView"
      :data-camera="sceneMode"
      :data-ticket-ready="ticketReady"
      :data-scene-status="availability"
    >
      <ModelView
        :zone="cameraZone" :take="take" :accent="hoverZone" :reserved="bookedSeats" :seat-label="partyId?seatLabel:undefined"
        :overview="modern && !requested" @hover="hoverZone=requested || !$event ? undefined : classOf($event)"
        ref="boardingModel"
        :asset="restingPreview ? premiumAsset : rowCount === 3 ? 'aircraft-cabin-18' : modern ? premiumAsset : 'aircraft-cabin'"
        :resting="restingPreview"
        :stage="restingPreview ? 'exterior' : boardingView"
        :seat="seat"
        :party-id="party?.mine?.seat===seat ? partyId : undefined"
        :can-walk="!busy && (!partyId || party?.mine?.seat===seat)"
        @walk="walking=$event !== 'seated'"
        :pass="printedPass"
        :progress="count===32?1:0"
        @view-mode="sceneMode = $event"
        @availability="availability=$event"
        @pick="pickFromModel"
        @tear-path="track = $event"
      />
      <div v-if="modern && step==='cabin' && !seat" class="class-strip" role="group" aria-label="객실 등급">
        <button v-for="k in cabins" :key="k.id" type="button" :data-class="k.id"
          :aria-pressed="requested===k" @pointerenter="hoverZone=k.id" @pointerleave="hoverZone=undefined"
          @focus="hoverZone=k.id" @blur="hoverZone=undefined" @click="selectClass(k.id)">
          {{k.id}} <small>{{k.name}}</small>
        </button>
      </div>
      <div v-if="intro" :key="intro.id" role="status" class="class-intro">
        <strong>{{intro.id}}</strong><span>{{intro.name}} · {{intro.line}}</span>
      </div>
      <div class="boarding-bar">
        <button
          type="button"
          class="glass-icon"
          aria-label="노선 목록"
          :disabled="busy"
          @click="backToRoutes"
        >
          <ArrowLeft :size="18" />
        </button>
        <div class="boarding-route">
          <b class="flight-wordmark">0km</b><span>{{
            sample
              ? "기체 미리보기"
              : (ticketRoute?.origin || "ICN") + " → " + (ticketRoute?.arrivalAirport || "…")
          }}</span
          ><small v-if="!sample">{{ ticketRoute?.name }} · {{ ticketRoute?.flightNumber }}</small>
        </div>
        <details class="boarding-effects">
          <summary aria-label="효과음 설정">효과음</summary>
          <EffectControls>
            <small>절취음 · <a href="https://freesound.org/people/everythingsounds/sounds/198233/" target="_blank" rel="noopener noreferrer">Perforated Tear — everythingsounds</a>
              (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>, 발췌·편집)</small>
          </EffectControls>
        </details>
        <button
          type="button"
          class="glass-icon scene-full"
          :aria-label="sceneFull ? '전체화면 종료' : sceneImmersive ? '몰입 모드 종료' : '전체화면'"
          @click="sceneFullscreen"
        >
          <Minimize v-if="sceneFull || sceneImmersive" :size="18" /><Maximize v-else :size="18" />
        </button>
      </div>
      <div
        v-if="ticketReady && track"
        class="tear-track"
        role="presentation"
        :style="{
          left: track.left + 'px',
          top: track.top + 'px',
          height: track.height + 'px',
        }"
        @pointerdown.stop="drag($event, true)"
        @pointermove.stop="drag($event)"
        @pointerup.stop="drag($event)"
        @pointercancel.stop="stopTear"
        @lostpointercapture="stopTear"
      >
        <i></i><small>↓</small><span ref="edge" class="tear-edge" aria-hidden="true"></span>
      </div>
      <div class="boarding-dock" v-if="!walking">
        <div class="boarding-caption">
          <span class="boarding-mark"
            ><span></span
            >{{
              step === "ticket"
                ? "BOARDING PASS"
                : seat
                  ? "SEAT " + seat
                  : step === "exterior"
                    ? "AIRCRAFT"
                    : "CABIN"
            }}</span
          >
          <h1>
            {{
              step === "ticket"
                ? "탑승권을 절취하세요"
                : seat
                  ? seat + " " + describeSeat(seat, modern).position + " 좌석"
                  : step === "exterior"
                    ? "비행 준비"
                    : modern && !requested ? "객실을 선택하세요" : "좌석을 선택하세요"
            }}
          </h1>
          <p v-if="step==='ticket' && availability==='failed' && printedPass">
            텍스트 탑승권 · {{printedPass.origin}} → {{printedPass.arrival}} · {{printedPass.departure}} · 좌석 {{printedPass.seat}}
          </p>
          <p v-else-if="step==='ticket' && !ticketReady" role="status">객실과 탑승권을 준비하고 있어요. 표시되면 절취할 수 있습니다.</p>
          <p v-else>
            {{
              step === "ticket"
                ? ticketNotice
                : seat
                  ? describeSeat(seat, modern).name +
                    " · " +
                    describeSeat(seat, modern).position +
                    "   /   드래그로 둘러보기"
                  : step === "exterior"
                    ? sample
                      ? "여행 기록 없이 객실을 둘러봅니다."
                      : "탑승 전 계획을 확인하고 객실을 열어 주세요."
                    : modern
                      ? requested ? requested.name+" · "+requested.line : "기체 위의 좌석 구역이나 등급을 선택하세요."
                      : "좌석을 눌러 앉아 보세요."
            }}
          </p>
        </div>
        <div class="boarding-actions" v-if="step === 'exterior'">
          <button
            class="stage-secondary"
            v-if="!sample && !partyId"
            @click="planOpen = !planOpen"
            :aria-expanded="planOpen"
          >
            집중 계획 · {{ targetMinutes }}분
          </button>
          <button
            class="stage-secondary"
            v-if="sample"
            @click="
              rowCount = 3;
              step = 'cabin';
            "
          >
            18석 시제품 둘러보기
          </button>
          <button class="stage-primary" :disabled="busy" @click="confirmPlan">
            객실 단면 보기 <ArrowRight :size="16" />
          </button>
        </div>
        <div class="boarding-actions" v-else-if="step === 'cabin'">
          <button v-if="!partyId && !sample && !seat" class="stage-secondary" :aria-expanded="planOpen" @click="planOpen=!planOpen">집중 계획 · {{targetMinutes}}분</button>
          <button v-if="requested" class="stage-secondary" @click="selectClass()">객실 전체 보기</button>
          <button v-else-if="!seat" class="stage-secondary" @click="step = 'exterior'">기체 외관</button>
          <button
            v-else
            class="stage-secondary"
            @click="
              seat = '';
              seatMapOpen = false;
            "
          >
            객실 전체 보기
          </button>
          <button
            class="stage-secondary"
            :aria-expanded="seatMapOpen"
            @click="seatMapOpen = !seatMapOpen"
          >
            좌석표
          </button>
          <button
            v-if="seat"
            class="stage-primary"
            :disabled="busy || !!failure || !seatReady"
            @click="issue"
          >
            {{ party && busy ? '좌석 확인 중…' : party?.mine?.seat===seat ? seat+' 탑승권 보기' : seat+' 좌석 확정' }} <Ticket :size="15" />
          </button>
        </div>
        <div class="boarding-actions" v-else>
          <details v-if="!sample" class="ticket-mix"><summary>{{sound.enabled&&!blockedSound?'비행 음량 '+Math.round(sound.mix.master*100)+'%':'비행 사운드'}}</summary><FlightMix/></details>
          <span ref="meter" class="tear-count" aria-live="off">{{ count }} / 32</span>
          <button
            class="stage-secondary"
            :disabled="busy"
            @click="
              step = 'cabin';
              count = 0;
              gesture.count = 0;
            "
          >
            {{partyId ? '좌석으로 · 기내 둘러보기' : '좌석으로'}}
          </button>
          <button
            class="stage-primary"
            :disabled="busy || !!failure || !canTear || needsNewTicket || (sample && count === 32)"
            @click="board"
          >
            {{
              busy
                ? "탑승 확인 중…"
                : partyId ? "탑승권 절취 · 준비 완료" : sample
                  ? count === 32
                    ? "절취 완료"
                    : "한 번에 절취"
                  : count === 32
                    ? "출발 다시 시도"
                    : "탑승권 절취 · 출발"
            }}
            <ArrowRight :size="16" />
          </button>
          <button v-if="needsNewTicket" class="stage-secondary" @click="reviewTicket">
            현재 상태 확인 · 탑승권 다시 발행
          </button>
        </div>
      </div>
      <div
        v-if="(step==='exterior' || (step==='cabin' && !seat)) && planOpen && !sample"
        class="boarding-popover plan-popup theme-popup"
        @keydown.esc="planOpen = false"
      >
        <div class="popup-title">
          <strong>집중 계획</strong
          ><button aria-label="계획 닫기" @click="planOpen = false">×</button>
        </div>
        <form
          class="flight-plan"
          @submit.prevent="
            planOpen = false;
            confirmPlan();
          "
        >
          <label
            >목표 집중 시간 (분)<input
              type="number"
              v-model.number="targetMinutes"
              min="1"
              max="1440"
              required
          /></label>
          <label
            >예정 휴식 시간 (분)<input
              type="number"
              v-model.number="breakMinutes"
              min="0"
              max="1440"
              required
          /></label>
          <label class="full"
            >도착 후 선호 공간<select v-model="preferredSpace">
              <option value="">도착 후 선택</option>
              <option v-for="s in destinationOptions" :key="s.id" :value="s.id">
                {{ s.name }}
              </option>
            </select></label
          >
          <button class="stage-primary full">계획 저장 · 객실 열기</button>
        </form>
      </div>
      <div
        v-if="step === 'cabin' && seatMapOpen"
        class="boarding-popover seat-popup theme-popup"
        @keydown.esc="seatMapOpen = false"
      >
        <div class="popup-title">
          <strong>좌석표</strong
          ><button aria-label="좌석표 닫기" @click="seatMapOpen = false">×</button>
        </div>
        <div class="plane-seats">
          <template v-for="(row, i) in visibleRows" :key="row[0]">
            <small class="cabin-zone" v-if="i === 0 || row.length !== visibleRows[i - 1]?.length"
              >{{ describeSeat(row[0], modern).name }} ·
              {{ describeSeat(row[0], modern).detail }}</small
            >
            <div
              class="plane-row"
              :style="{
                gridTemplateColumns:
                  'repeat(' + row.length / 2 + ',1fr) 12px repeat(' + row.length / 2 + ',1fr)',
              }"
            >
              <button
                v-for="(id, j) in row"
                :key="id"
                :style="{ gridColumn: String(j + 1 + Number(j >= row.length / 2)) }"
                :title="partyId?seatLabel(id):describeSeat(id, modern).position"
                :data-availability="!partyId?undefined:occupied(id)?'taken':party?.mine?.seat===id?'mine':seatPreview(id)?'preview':'free'"
                @pointerenter="boardingModel?.focusSeat(id)"
                @pointerleave="boardingModel?.focusSeat('')"
                :aria-pressed="seat === id"
                :class="{ selected: seat === id }"
                @focus="boardingModel?.focusSeat(id)"
                @blur="boardingModel?.focusSeat('')"
                :disabled="occupied(id)"
                @click="pickSeat(id)"
              >
                {{ id }}<small v-if="occupied(id)">확정</small><small v-else-if="party?.mine?.seat===id">내 좌석</small><small v-else-if="seatPreview(id)">선택 중</small>
              </button>
            </div>
          </template>
        </div>
      </div>
      <p v-if="!failure && (error || reconnecting)" class="boarding-error" role="status">{{ error || '연결이 잠시 끊겼어요. 다시 연결하고 있어요.' }}</p>
    </div>
    <div v-if="step === 'flying' && stage === 'ARRIVED' && !finishLanding" class="surface">
      <h2>도착 라운지</h2>
      <div class="arrival-route" v-if="activeRoute">
        <p>{{ activeRoute.name }} · {{ activeRoute.flightNumber }}</p>
        <RouteMap
          :route="activeRoute"
          :origin="activeRoute.origin"
          :arrival="activeRoute.arrivalAirport"
          :progress="1"
          :expanded="arrivalMapOpen"
          @expand="arrivalMapOpen = !arrivalMapOpen"
        />
      </div>
      <template v-if="!guestRoom">
      <p>
        {{
          arrivalSpaces.length
            ? "도착한 도시의 공개 공간을 선택하세요."
            : "이 목적지에는 아직 연결된 공부 공간이 없습니다."
        }}
      </p>
      <RouterLink v-for="s in arrivalSpaces" :key="s.id" class="post-row" :to="'/spaces/' + s.slug"
        >{{ s.name }} · {{ s.occupancy }} / {{ s.capacity
        }}{{ s.id === journey?.destinationSpaceId ? " · 선호 공간" : "" }}</RouterLink
      ><RouterLink class="btn outline" to="/explore">다른 공간 탐색</RouterLink>
      <RouterLink v-if="store.focus" class="btn outline" to="/journal">집중 계속</RouterLink>
      <PassportNotice v-if="journey?.focusId && store.focus?.id !== journey.focusId" :id="journey.focusId"/>
      </template>
      <RouterLink v-if="journey?.partyId" class="btn outline" :to="partyPath(journey.partyId)">동행과 도착 요약 보기</RouterLink>
      <button v-if="!guestRoom" class="btn outline" @click="dismissArrival">새 비행 찾기</button>
    </div>
    <div v-if="taking" class="boarding-pending" role="status">탑승을 확인하고 있어요</div>
    <FlightPlayer
      v-if="step === 'flying' && journey && (stage !== 'ARRIVED' || finishLanding)"
      ref="flightPlayer"
      :key="journey.id"
      :trip="journey"
      :route="activeRoute"
      :focus="store.focus"
      :pause-for-walk="()=>focusControl(true)"
      :focus-received="store.focusReceived"
      :city="activeRoute?.name || ''"
      :origin="activeRoute?.origin || 'ICN'"
      :arrival="activeRoute?.arrivalAirport || ''"
      :flight-number="activeRoute?.flightNumber || ''"
      :recover="restoredTrip"
      :live-boarding="handoff"
      :warmed="readyDeparture"
      :passenger="String(store.me?.id||'guest')"
      @exited="showExit"
      @focus="focusControl"
      @visual-ready="frameReady"
      @landing-finished="finishLanding = false"
    />
    <div v-if="leaveIntent" class="notice">
      현재 방을 명시적으로 퇴장한 뒤 여행을 준비합니다.<button @click="begin(selectedRoute)">
        퇴장하고 계속</button
      ><button @click="leaveIntent = false">취소</button>
    </div>
    <p
      v-if="(!choosing() && error) || (step === 'flying' && syncError)"
      class="notice"
      role="alert"
    >
      {{ error || syncError }}
    </p>
  </section>
</template>
<style scoped>
.boarding-error.seat-failure{position:fixed;top:max(76px,env(safe-area-inset-top));z-index:1150;display:grid;gap:8px;max-width:min(92vw,410px);width:max-content;text-align:center;line-height:1.5}
.seat-failure div{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}
.seat-failure button{background:transparent;border:1px solid currentColor;border-radius:16px;color:inherit;padding:8px 13px;font:inherit;cursor:pointer}
.seat-failure small{font-variant-numeric:tabular-nums}
.plane-seats button[data-availability="mine"]{box-shadow:inset 0 0 0 2px var(--focus)}
.plane-seats button[data-availability="preview"]{outline:1px dashed currentColor;outline-offset:-2px}
.plane-seats button[data-availability] small{white-space:nowrap;font-size:10px}

.boarding-effects {
  position: relative;
  margin-left: auto;
  color: #fff;
}
.boarding-effects small { flex-basis: 100%; font-size: .72rem; }
.boarding-effects small a { color: inherit; text-decoration: underline; }
.boarding-effects summary {
  display: grid;
  place-items: center;
  background: #232329e6;
  border: 1px solid #fff6;
  border-radius: 12px;
  cursor: pointer;
  min-height: 44px;
  padding: 0 10px;
  white-space: nowrap;
  font-size: 13px;
}
.boarding-effects .effect-controls {
  position: absolute;
  z-index: 4;
  top: calc(100% + 5px);
  right: 0;
  width: 225px;
  padding: 10px;
  background: #232329f5;
  border-radius: 10px;
}
.boarding-bar .boarding-effects + .scene-full {
  margin-left: 0;
}
</style>
<style src="./flight-prep.css"></style>
<style scoped>
.flight-plan {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.8rem;
  margin-bottom: 0.7rem;
}
.flight-plan label {
  display: grid;
  gap: 0.4rem;
  font-size: 0.8rem;
}
.flight-plan .full {
  grid-column: 1/-1;
}
.flight-plan input,
.flight-plan select {
  width: 100%;
  padding: 0.6rem;
  color: var(--field-ink);
  background: var(--field);
  border: 1px solid var(--field-line);
  border-radius: 0.5rem;
  font: inherit;
}
</style>
