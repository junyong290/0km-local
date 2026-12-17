<script setup lang="ts">
import StudyTasks from './StudyTasks.vue'
import PassportNotice from './PassportNotice.vue'
import { ref, shallowRef, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ArrowLeft,
  Armchair,
  Expand,
  Eye,
  EyeOff,
  MessageCircle,
  UsersRound,
  Timer,
  RotateCcw,
  Volume2,
  Box,
  Map as MapIcon,
  Play,
  X,
} from 'lucide-vue-next';
import { api, tabId, errorText, ApiError } from './api';
import { useStudio } from './store';
import { concepts } from './catalog';
import type { Layout, Vec3, Membership, Seat, Snapshot, Chat, Focus } from './types';
import {traveler,invite,profile,panel as travelPanel} from './social'
import Traveler from './Traveler.vue'
import SpaceChat from './SpaceChat.vue'
import SpeechLayer from './SpeechLayer.vue'
import { useSpatialChat, type Activity, type Line } from './spatialChat'
import BreakDoor from './break/BreakDoor.vue';
import SoundMixer from './SoundMixer.vue';
import { useInteractionAudio } from './interactionAudio';
import LookSettings from './LookSettings.vue';
import { roomSocket, type EventFrame } from './socket';
import { slide, findWalk, distance, passable } from './walk';
import { readPlan, warmRoom, warmFigure } from './roomAssets'
import { avatarAsset } from './wardrobe'
import { createRoomScene } from './scene';
import { TravelFrame } from './roomHeading';
const route = useRoute(),
  router = useRouter(),
  store = useStudio();
const ambient = ref<InstanceType<typeof SoundMixer>>();
const effects = useInteractionAudio();
let previewOutfit: string | undefined;
const slug = String(route.params.slug),
  concept = concepts.find((x) => x.slug === slug),
  preview = route.query.preview === '1';
const host = ref<HTMLElement>(),
  stage = ref<HTMLElement>(),
  fullActive = ref(false),
  expanded = ref(false),
  // Layout is replaced as a unit. Avoid Vue proxy reads inside each collision
  // substep, seat proximity check and camera update on touch devices.
  layout = shallowRef<Layout>(),
  actors = ref<Membership[]>([]),
  labels = ref<InstanceType<typeof SpeechLayer>>(),
  message = ref(''),
  loading = ref(true),
  fallback = ref(route.query.mode === '2d'),
  panel = ref(''),
  hud = ref(true),
  busy = ref(false),
  online = ref(false),
  position = shallowRef<Vec3>([0, 0, 0]),
  previewSeat = ref(''),
  clock = ref(Date.now()),
  target = ref(25),
  angle = ref(0);
const chat = useSpatialChat()
const speakers = computed(() => actors.value.map(m => ({
  id: m.userId, anchor: m.userId, nickname:m.nickname || '참석자',
  studyState: m.userId===store.me?.id ? store.focus?.state : m.studyState,
})))
const current = computed(() =>
  layout.value?.seats.find(
    (s) => s.seatId === (preview ? previewSeat.value : store.membership?.seatId),
  ),
);
const nearest = computed(
  () =>
    layout.value?.seats
      .filter((s) => distance(s.interact, position.value) <= 1.02)
      .sort(
        (a, b) => distance(a.interact, position.value) - distance(b.interact, position.value),
      )[0],
);
const readonly = computed(
  () => !preview && !!store.membership?.tabId && store.membership.tabId !== tabId,
);
const duration = computed(() => {
  const s = store.focus;
  if (!s) return '00:00';
  const n = Math.max(
    0,
    Math.floor(
      s.focusedSeconds + (s.state === 'FOCUS' ? (clock.value - store.focusReceived) / 1000 : 0),
    ),
  );
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':');
});
let scene: Awaited<ReturnType<typeof createRoomScene>> | undefined,
  socket: ReturnType<typeof roomSocket> | undefined,
  tick = 0,
  previewFrame = 0,
  poll = 0,
  seq = 0,
  version = 0,
  lastMove = false,
  snapshotSeq = 0;
const highQuality = ref(localStorage.getItem('0km:room:quality') !== 'low');
const seatVersions = new Map<string, number>();
const travel = new TravelFrame();
const aborter = new AbortController(),
  keys = new Set<string>(),
  memberSeq = new Map<string, number>();
let roomSync: Promise<void> | undefined,
  lastFocusSync = 0;
let path: Vec3[] = [],
  goal: Seat | undefined,
  pad: [number, number] = [0, 0],
  pendingCommand: { signature: string; key: string } | undefined;
function pose() {
  scene?.pose(position.value, current.value);
  scene?.rotate(angle.value);
  scene?.actors(
    preview
      ? [
          {
            id: 'preview',
            roomId: '',
            userId: 'preview',
            outfit: previewOutfit,
            controllerVersion: 0,
            version: 0,
            seatId: previewSeat.value || null,
            position: position.value,
            assetVersion: layout.value?.assetVersion ?? '',
          },
        ]
      : actors.value,
    preview ? 'preview' : (store.me?.id ?? ''),
  );
}
function stop() {
  path = [];
  goal = undefined;
  keys.clear();
  travel.release();
  velocity = [0, 0];
  cancelAnimationFrame(previewFrame);
  previewFrame = 0;
  pad = [0, 0];
  scene?.stopLook();
  scene?.input(0, 0);
  resetStick();
  if (lastMove && online.value) {
    socket?.send('move', { dx: 0, dz: 0, seq: ++seq });
    lastMove = false;
  }
}
function acceptMovement(id: string, update: Pick<Membership, 'movementVersion' | 'seq'>) {
  // Input seq can restart on a new socket. The server revision spans that reconnect.
  const next = update.movementVersion ?? update.seq;
  if (next == null) return true;
  if (next < (memberSeq.get(id) ?? -1)) return false;
  memberSeq.set(id, next);
  return true;
}
async function snapshot() {
  if (preview || !store.membership) return;
  const order = ++snapshotSeq;
  try {
    const s = await api<Snapshot>('/rooms/' + store.membership.roomId + '/snapshot');
    if (aborter.signal.aborted || order !== snapshotSeq || s.roomVersion < version) return;
    version = s.roomVersion;
    const previous = new Map(actors.value.map((member) => [member.id, member]));
    for (const member of s.members) {
      const current = previous.get(member.id);
      if (current) {
        member.jumpStart=current.jumpStart
        member.run=current.run
      }
      if (!acceptMovement(member.id, member) && current) member.position = current.position;
      seatVersions.set(member.id, s.roomVersion);
      previous.delete(member.id);
    }
    for (const [removed, member] of previous) {
      chat.forget(member.userId);
      memberSeq.delete(removed);
      seatVersions.delete(removed);
    }
    actors.value = s.members;
    if (s.self) {
      s.self.position =
        s.members.find((member) => member.id === s.self?.id)?.position ?? s.self.position;
      store.membership = s.self;
      position.value = s.self.position;
    }
    pose();
  } catch (e) {
    message.value = errorText(e);
  }
}
function queueSnapshot() {
  if (!roomSync)
    roomSync = snapshot().finally(() => {
      roomSync = undefined;
    });
  return roomSync;
}
function event(e: EventFrame) {
  if (e.type === 'BREAK') { window.dispatchEvent(new Event('0km-break')); return; }
  if (e.type === 'OUTFIT_CHANGED') {
    void queueSnapshot();
    return;
  }
  if (e.type === 'CHAT' || e.type === 'ACTIVITY') {
    const msg = e.payload as unknown as Chat & {activity:Activity;senderMembership?:string}
    if(!msg.userId)return
    const member=actors.value.find(m=>m.userId===msg.userId)
    if(!member)void queueSnapshot()
    const live=!member || !msg.senderMembership || member.id===msg.senderMembership
    if(e.type==='CHAT'){
      acknowledge(msg)
      chat.add({...msg,nickname:msg.nickname || member?.nickname},live,store.me?.id??'',panel.value==='chat')
    }else if(live && msg.userId!==store.me?.id){
      chat.activityFrom(msg.userId,msg.activity)
    }
    return
  }
  if (e.type === 'SEAT_CHANGED') {
    const u = e.payload?.member as
      | {
          userId?: string;
          membershipId?: string;
          seatId?: string | null;
          position?: Vec3;
          seq?: number;
          movementVersion?: number;
        }
      | undefined;
    const actor = actors.value.find((a) => a.id === u?.membershipId && a.userId === u?.userId);
    if (!u || !actor || typeof e.roomVersion !== 'number' || e.roomVersion > version + 1) {
      void queueSnapshot();
      return;
    }
    if (e.roomVersion < version || e.roomVersion <= (seatVersions.get(actor.id) ?? -1)) return;
    if (u.seatId !== null && typeof u.seatId !== 'string') {
      void queueSnapshot();
      return;
    }
    actor.seatId = u.seatId;
    if (u.position && acceptMovement(actor.id, u)) {
      actor.position = u.position;
    }
    seatVersions.set(actor.id, e.roomVersion);
    version = Math.max(version, e.roomVersion);
    if (actor.userId === store.me?.id) {
      position.value = actor.position;
      if (store.membership?.id === actor.id) store.membership.seatId = actor.seatId;
    }
    pose();
    return;
  }
  const batch = (e.payload?.members ?? e.payload?.positions ?? e.payload?.moves) as
    | Array<Membership & { seq?: number; membershipId?: string; seatVersion?: number }>
    | undefined;
  if (Array.isArray(batch)) {
    if (e.roomVersion > version) void queueSnapshot();
    for (const update of batch) {
      const actor = actors.value.find((a) => a.userId === update.userId);
      if (!actor || (update.membershipId && actor.id !== update.membershipId)) continue;
      if (
        update.seatVersion != null &&
        update.seatVersion > (seatVersions.get(actor.id) ?? -1) &&
        (update.seatId === null || typeof update.seatId === 'string')
      ) {
        actor.seatId = update.seatId;
        seatVersions.set(actor.id, update.seatVersion);
        if (store.membership?.id === actor.id) store.membership.seatId = actor.seatId;
      }
      if (Array.isArray(update.position) && acceptMovement(actor.id, update)) {
        actor.position = update.position;
        actor.yaw = update.yaw;
        actor.run=update.run;
        if(update.jump!=null && update.jump>=0){
          const start=performance.now()-update.jump*1000
          if(!actor.jumpStart || start-actor.jumpStart>440)actor.jumpStart=start
        }
        if (actor.userId === store.me?.id) position.value = update.position;
      }
    }
    pose();
  } else if (e.roomVersion >= version || !e.roomVersion) void queueSnapshot();
}
let serial=0
function signal(){
  if(online.value && !readonly.value)
    socket?.send('activity',{activity:chat.activity,serial:++serial})
}
watch([()=>chat.activity,online],([activity,connected],_,cleanup)=>{
  if(!connected)return
  signal()
  if(activity==='CLEAR')return
  const heartbeat=window.setInterval(signal,activity==='TYPING'?1200:10000)
  cleanup(()=>clearInterval(heartbeat))
})
// A successful websocket write is not a server acknowledgement. Keep the
// command until its own echo, or reconcile against the room log on reconnect.
let receiptTimer=0
function acknowledge(row:Chat) {
  if(!row.clientMessageId || row.userId!==store.me?.id)return
  if(chat.pending?.clientMessageId===row.clientMessageId){
    clearTimeout(receiptTimer)
    chat.pending=undefined
  }
  if(chat.failed?.clientMessageId===row.clientMessageId)chat.failed=undefined
}
async function recent(room:string, membership:string){
  const rows=await api<Chat[]>('/rooms/'+room+'/messages')
  if(aborter.signal.aborted || membership!==store.membership?.id)return
  for(const row of rows)acknowledge(row)
  chat.history(rows)
}
function sendLine(line:Line){
  const m=store.membership
  if(!m||chat.pending||readonly.value||!socket?.send('chat',line))return false
  chat.pending=line
  chat.failed=undefined
  receiptTimer=window.setTimeout(async()=>{
    try{ if(online.value)await recent(m.roomId,m.id) }
    catch{ /* The retained command is safe to retry with the same id. */ }
    if(!aborter.signal.aborted && chat.pending?.clientMessageId===line.clientMessageId){
      chat.failed=line
      chat.pending=undefined
    }
  },4200)
  return true
}
function connect() {
  socket?.close();
  const m = store.membership;
  if (!m) return;
  socket = roomSocket(m, event, (state) => {
    online.value = state;
    if (state) {
      memberSeq.clear();
      void queueSnapshot();
      void recent(m.roomId,m.id).catch(()=>{chat.error='대화 기록을 가져오지 못했어요.'})
    } else chat.reset()
  });
}
async function build() {
  if (!layout.value || !host.value) return;
  try {
    scene?.dispose();
    scene = await createRoomScene(host.value, layout.value, aborter.signal, {
      enabled: () => !panel.value && !fallback.value,
      preview,
      project: (camera,find,blocked)=>labels.value?.paint(camera,find,blocked),
    });
    if (aborter.signal.aborted) {
      scene.dispose();
      return;
    }
    if(!preview) {
      let start:PointerEvent|undefined
      const canvas=host.value.querySelector('canvas')!
      canvas.addEventListener('pointerdown',e=>{start=e.isPrimary&&e.button===0?e:undefined},{signal:aborter.signal})
      canvas.addEventListener('pointermove',e=>{
        if(start&&Math.hypot(start.clientX-e.clientX,start.clientY-e.clientY)>6)start=undefined
      },{signal:aborter.signal})
      canvas.addEventListener('pointerup',e=>{
        if(!start||start.pointerId!==e.pointerId||e.timeStamp-start.timeStamp>430||panel.value||profile.value)return
        start=undefined
        const id=scene?.pickTraveler(e)
        if(id){stop();traveler(id,e)}
      },{signal:aborter.signal})
    }
    host.value.querySelector('canvas')?.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault();
        fallback.value = true;
        message.value = '3D 연결이 끊겨 평면도로 전환했습니다.';
      },
      { signal: aborter.signal },
    );
    pose();
  } catch (e) {
    if (!aborter.signal.aborted) {
      fallback.value = true;
      message.value = '3D를 열 수 없어 좌석 평면도를 표시합니다.';
    }
  }
}
onMounted(async () => {
  try {
    if(!concept) throw Error()
    if(!fallback.value)warmRoom(slug)
    const plan=readPlan(slug)
    void plan.catch(()=>{})
    if(store.identity==='loading')await store.init()
    if(store.catalogStatus==='loading')await store.loadSpaces()
    if(aborter.signal.aborted)return
    if (preview && store.me)
      previewOutfit = await api<{ outfit: unknown }>('/me/wardrobe')
        .then((r) => JSON.stringify(r.outfit))
        .catch(() => undefined);
    if (preview && store.catalogStatus === 'ready' && !store.spaces.some((s) => s.slug === slug)) {
      message.value = '공개되지 않은 공간입니다.';
      return;
    }
    layout.value = structuredClone(await plan)
    if(aborter.signal.aborted)return
    // Built-in shelving and planters are part of the merged architectural mesh.
    layout.value.colliders.push(...(layout.value.fixtureBounds ?? []));
    position.value = layout.value.spawn;
    angle.value = Math.atan2(position.value[0], position.value[2]);
    if (!preview) {
      if(store.me&&!store.membership)await store.restore()
      if(aborter.signal.aborted)return
      const s = store.spaces.find((x) => x.slug === slug);
      if (!s || !store.membership || store.membership.roomId !== s.roomId) {
        message.value = '공간 상세에서 먼저 입장해 주세요.';
        return;
      }
      await queueSnapshot()
      if(aborter.signal.aborted)return
      const own=actors.value.find(m=>m.userId===store.me?.id)
      if(!fallback.value&&own){
        try{warmFigure(avatarAsset(JSON.parse(own.outfit||'{}').kind||'boy'))}catch{ /* default outfit */ }
      }
      connect()
      poll = window.setInterval(queueSnapshot, 8000);
    }
    await nextTick();
    if (!fallback.value && !aborter.signal.aborted) await build();
  } catch {
    if (!aborter.signal.aborted)
      message.value = '공간 자산을 불러올 수 없습니다. 파일 준비 상태를 확인해 주세요.';
  } finally {
    loading.value = false;
  }
  if (aborter.signal.aborted) return;
  window.addEventListener('studio.outfit', refreshAppearance);
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', stop);
  document.addEventListener(
    'focusin',
    (e) => {
      if ((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true]'))
        stop();
    },
    { signal: aborter.signal },
  );
  document.addEventListener('fullscreenchange', syncFull, { signal: aborter.signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) stop();
    },
    { signal: aborter.signal },
  );
  tick = window.setInterval(step, 100);
});
onBeforeUnmount(() => {
  clearTimeout(receiptTimer)
  aborter.abort();
  stop();
  socket?.close();
  scene?.dispose();
  clearInterval(tick);
  cancelAnimationFrame(previewFrame);
  clearInterval(poll);
  window.removeEventListener('studio.outfit', refreshAppearance);
  window.removeEventListener('keydown', down);
  window.removeEventListener('keyup', up);
  window.removeEventListener('blur', stop);
});
watch(current, (seat, previous) => {
  if (seat?.seatId !== previous?.seatId) {
    stop();
    angle.value = (seat ?? previous)!.yaw;
  }
  pose();
});
watch(angle, (a) => scene?.rotate(a), { flush: 'sync' });
watch(panel, () => stop(), { flush: 'sync' });
watch([hud, fallback, online, readonly], () => stop(), { flush: 'sync' });
function controlKey(e: KeyboardEvent) {
  // Physical movement keys also work while a Korean input method is selected.
  return /^Key[WASDE]$/.test(e.code) ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
}
function refreshAppearance(){if(!preview)void queueSnapshot()}
function down(e: KeyboardEvent) {
  if(profile.value||travelPanel.value||stage.value?.closest('[inert]') || document.documentElement.classList.contains('break-open') ||
     document.querySelector('dialog[open]')){stop();return}
  if(e.defaultPrevented || e.isComposing)return
  const k = controlKey(e);
  if (k === 'escape') {
    stop();
    panel.value = '';
    expanded.value = false;
    return;
  }
  if (
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    panel.value ||
    (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')
  )
    return;
  if(!preview && k==='enter' && !(e.target instanceof HTMLElement && e.target.matches('button:focus-visible'))){
    e.preventDefault()
    if(!e.repeat){hud.value=true;panel.value='chat'}
    return
  }
  if(e.code==='Space' && !current.value){
    e.preventDefault()
    if(!e.repeat)jump()
    return
  }
  if (['shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
    if(k!=='shift')e.preventDefault();
    if (e.repeat || current.value) return;
    goal = undefined;
    path = [];
    keys.add(k);
    if (!e.repeat) driveNow();
  }
  if (k === 'e' && !e.repeat) {
    e.preventDefault();
    current.value ? void stand() : nearest.value && void sit(nearest.value);
  }
}
function up(e: KeyboardEvent) {
  if (keys.delete(controlKey(e))) driveNow();
}
let lastJump=-Infinity
function sprint(){return !goal && keys.has('shift')}
function touchRun(event:PointerEvent) {
  if(event.type==='pointerdown'){
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    keys.add('shift')
  }else keys.delete('shift')
  driveNow()
}
function jump(){
  const now=performance.now()
  if(now-lastJump<660 || current.value || busy.value || panel.value || goal || !scene ||
    readonly.value || (!preview && !online.value) || document.querySelector('dialog[open]') ||
    document.documentElement.classList.contains('break-open'))return
  const [dx,dz]=velocity
  if(!preview && !socket?.send('move',{dx,dz,yaw:Math.atan2(Math.sin(angle.value),Math.cos(angle.value)),seq:++seq,run:sprint(),jump:true}))return
  scene.jump()
  lastJump=now
}
let velocity: [number, number] = [0, 0];
let sentYaw = NaN;
let lastFrame = 0;
function axes(): [number, number] {
  const pressed = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
  return [
    pressed('a', 'arrowleft') - pressed('d', 'arrowright') - pad[0],
    pressed('w', 'arrowup') - pressed('s', 'arrowdown') - pad[1],
  ];
}
function driveNow() {
  if (previewFrame || current.value || panel.value || readonly.value || (!preview && !online.value))
    return;
  lastFrame = performance.now();
  previewFrame = requestAnimationFrame(driveFrame);
}
function driveFrame(now: number) {
  previewFrame = 0;
  if (
    !layout.value ||
    goal ||
    current.value ||
    panel.value ||
    readonly.value ||
    (!preview && !online.value)
  )
    return;
  const [turn, throttle] = axes();
  let remaining = Math.min(0.15, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  let heading = angle.value,
    p = position.value;
  while (remaining > 0) {
    const dt = Math.min(remaining, 1 / 120);
    remaining -= dt;
    const m = travel.advance(heading, turn, throttle, dt);
    heading = m.yaw;
    velocity = scene?.manualStep(p,m.dx,m.dz) ?? [m.dx, m.dz];
    if (preview && travel.speed) {
      const step=dt*(sprint()?4.08:2.4)
      p = slide(p, velocity[0] * step, velocity[1] * step, layout.value);
    }
  }
  angle.value = heading;
  if (preview && p !== position.value) {
    position.value = p;
    scene?.pose(p);
  }
  scene?.input(...velocity,sprint());
  if (turn || throttle || travel.speed) previewFrame = requestAnimationFrame(driveFrame);
}
let routeStarted = 0,
  lastRouteCheck = 0;
function step() {
  if (preview) return;
  if ((keys.size || goal || lastMove) && (document.documentElement.classList.contains('break-open') ||
    document.querySelector('dialog[open]') || stage.value?.closest('[inert]')))stop()
  clock.value = Date.now();
  const f = store.focus;
  if (f && !preview) {
    const n =
        f.focusedSeconds + (f.state === 'FOCUS' ? (clock.value - store.focusReceived) / 1000 : 0),
      noticeKey = 'zerokm-goal-' + f.id;
    if ((f.goalReachedAt || n >= f.targetMinutes * 60) && !sessionStorage.getItem(noticeKey)) {
      sessionStorage.setItem(noticeKey, '1');
      message.value = '집중 목표를 달성했습니다. 기록은 계속됩니다.';
    }
    if (clock.value - lastFocusSync > 60000) {
      lastFocusSync = clock.value;
      api<Focus>('/focus-sessions/' + f.id)
        .then((v) => {
          if (store.focus?.id === v.id) store.setFocus(v.state === 'ENDED' ? null : v);
        })
        .catch(() => {});
    }
  }
  if (
    !layout.value ||
    current.value ||
    panel.value ||
    readonly.value ||
    (!preview && !online.value)
  )
    return;
  let [dx, dz] = velocity;
  if (goal && path.length) {
    // A delayed snapshot can leave us beyond the next corner. Replan from
    // the authoritative position rather than driving into a chair forever.
    const now = performance.now();
    if (now - routeStarted > 60000) {
      stop();
      message.value = '좌석까지 이동이 지연되어 멈췄습니다. 좌석을 다시 선택해 주세요.';
      return;
    }
    if (
      now - lastRouteCheck > 600 &&
      ((path.length > 1 && distance(position.value, path[0]) < 0.3) ||
        !passable(position.value, path[0], layout.value))
    ) {
      lastRouteCheck = now;
      path = findWalk(position.value, goal.interact, layout.value);
      if (!path.length) {
        stop();
        message.value = '통로에서 좌석을 다시 선택해 주세요.';
        return;
      }
    }
    while (path.length > 1 && passable(position.value, path[1], layout.value)) path.shift();
    if (path.length === 1 && distance(position.value, path[0]) < 0.32) path.shift();
    if (path.length) {
      dx = path[0][0] - position.value[0];
      dz = path[0][2] - position.value[2];
    } else {
      const s = goal;
      goal = undefined;
      void sit(s);
    }
  }
  const size = Math.hypot(dx, dz);
  if (size) {
    // Ease off near the destination so several queued 100 ms ticks cannot
    // keep overshooting it. Preserve analogue speed for manual movement.
    const scale = goal ? Math.min(1, size / 1.12) / size : 1 / Math.max(1, size);
    dx *= scale;
    dz *= scale;
  }
  if (goal && size) angle.value = Math.atan2(-dx, -dz);
  scene?.input(dx, dz, sprint());
  if (size || lastMove || angle.value !== sentYaw) {
    const yaw = Math.atan2(Math.sin(angle.value), Math.cos(angle.value));
    if (socket?.send('move', { dx, dz, yaw, seq: ++seq, run:sprint() })) sentYaw = angle.value;
    lastMove = !!size;
  }
}
function plan(s: Seat) {
  if (!layout.value || current.value || readonly.value) return;
  panel.value = '';
  message.value = '';
  if (preview) {
    previewEnter(s);
    pose();
    return;
  }
  stop();
  const route = findWalk(position.value, s.interact, layout.value);
  if (!route.length) {
    message.value = '도달 가능한 경로를 찾지 못했습니다. 통로에서 다시 시도해 주세요.';
    return;
  }
  goal = s;
  routeStarted = lastRouteCheck = performance.now();
  path = route;
  message.value = s.seatId.slice(-2) + '번 좌석으로 이동 중입니다. Esc로 취소할 수 있습니다.';
}
async function perform<T>(path: string, method: string, body: object) {
  const signature = JSON.stringify([path, method, body]);
  if (pendingCommand?.signature !== signature)
    pendingCommand = { signature, key: crypto.randomUUID() };
  try {
    const key=pendingCommand.key
    const res=await api<T>(path,method,body,key).catch(e=>{
      // Loading a 3D room can delay the first timer response. Replay only
      // commands backed by the server's idempotency key, using the same payload.
      const clock=method==='POST' && path.startsWith('/focus-sessions')
      const seat=method==='PUT' && path.endsWith('/seat')
      if(!(e instanceof ApiError)||e.code!=='TIMEOUT'||!(seat||clock)||aborter.signal.aborted)throw e
      return api<T>(path,method,body,key,clock?30000:12000)
    })
    pendingCommand = undefined;
    return res;
  } catch (e) {
    if (e instanceof ApiError && e.status > 0 && e.status < 500) pendingCommand = undefined;
    throw e;
  }
}
async function sit(s: Seat) {
  if (busy.value || performance.now()-lastJump<660) return;
  if (preview) {
    previewEnter(s);
    return;
  }
  const m = store.membership;
  if (!m || readonly.value) return;
  const previousSeat = m.seatId;
  busy.value = true;
  try {
    store.membership = await perform<Membership>('/rooms/' + m.roomId + '/seat', 'PUT', {
      ...store.control(),
      assetVersion: layout.value?.assetVersion,
      seatId: s.seatId,
    });
    if (previousSeat !== s.seatId) localDoor(s, s.seatId, m);
    message.value = '';
    await snapshot();
  } catch (e) {
    message.value = errorText(e);
    await snapshot();
    if(store.membership?.seatId===s.seatId)message.value=''
  } finally {
    busy.value = false;
  }
}
async function stand() {
  const previous = current.value;
  if (preview) {
    const s = current.value;
    if (s) position.value = s.exit;
    previewSeat.value = '';
    localDoor(previous, null);
    return;
  }
  const m = store.membership;
  if (!m || busy.value) return;
  busy.value = true;
  try {
    store.membership = await perform<Membership>('/rooms/' + m.roomId + '/seat', 'DELETE', {
      ...store.control(),
      assetVersion: layout.value?.assetVersion,
    });
    localDoor(previous, null, m);
    await snapshot();
  } catch (e) {
    message.value = errorText(e);
  } finally {
    busy.value = false;
  }
}
function previewEnter(seat: Seat) {
  if (previewSeat.value === seat.seatId) return;
  previewSeat.value = seat.seatId;
  localDoor(seat, seat.seatId);
}
function localDoor(seat: Seat | undefined, expected: string | null, request?: Membership) {
  if (!seat?.doorNode) return;
  const valid = () => {
    if (aborter.signal.aborted || readonly.value) return false;
    if (preview) return (previewSeat.value || null) === expected;
    const self = store.membership;
    return (
      !!request &&
      self?.id === request.id &&
      self.controllerVersion === request.controllerVersion &&
      self.userId === store.me?.id &&
      self.seatId === expected
    );
  };
  if (valid()) void effects.play('door', valid);
}
async function leave() {
  if (busy.value) return;
  busy.value = true;
  try {
    if (
      !preview &&
      store.membership &&
      store.membership.roomId === store.spaces.find((s) => s.slug === slug)?.roomId &&
      !readonly.value
    ) {
      await perform('/rooms/' + store.membership.roomId + '/leave', 'POST', store.control());
      store.membership = null;
    }
    await router.replace('/spaces/' + slug);
  } catch (e) {
    message.value = errorText(e);
  } finally {
    busy.value = false;
  }
}
const passportId = ref('')
async function focusAction(action: string) {
  if (busy.value) return;
  busy.value = true;
  try {
    const f = store.focus;
    const result = await perform<Focus>(
      f ? '/focus-sessions/' + f.id + '/' + action : '/focus-sessions',
      'POST',
      f
        ? { expectedVersion: f.version }
        : {
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            targetMinutes: target.value,
          },
    );
    passportId.value = result?.state === 'ENDED' ? result.id : ''
    store.setFocus(result?.state === 'ENDED' ? null : result);
    message.value = '';
  } catch (e) {
    if(e instanceof ApiError && !e.status && !aborter.signal.aborted)await store.restore().catch(()=>{});
    message.value = errorText(e);
  } finally {
    busy.value = false;
  }
}
async function takeover() {
  try {
    await api(
      '/session-control/takeover',
      'POST',
      { roomId: store.membership?.roomId, tabId, expectedVersion: store.membership?.version },
      crypto.randomUUID(),
    );
    await snapshot();
    connect();
  } catch (e) {
    message.value = errorText(e);
  }
}
async function toggleView() {
  fallback.value = !fallback.value;
  if (!fallback.value && !scene) {
    await nextTick();
    await build();
  }
}
function syncFull() {
  fullActive.value = document.fullscreenElement === stage.value;
}
async function full() {
  if (document.fullscreenElement) {
    await document.exitFullscreen().catch(() => {});
    return;
  }
  if (expanded.value) {
    expanded.value = false;
    return;
  }
  try {
    if (!stage.value?.requestFullscreen) throw Error();
    await stage.value.requestFullscreen();
  } catch {
    expanded.value = true;
    message.value = '브라우저 몰입 모드로 열었습니다.';
  }
}
const joystick = ref<HTMLElement>();
let stickPointer = -1;
function resetStick() {
  const element = joystick.value,
    p = stickPointer;
  stickPointer = -1;
  pad = [0, 0];
  if (element && p >= 0 && element.hasPointerCapture(p)) element.releasePointerCapture(p);
  element?.style.setProperty('--stick-x', '0px');
  element?.style.setProperty('--stick-y', '0px');
}
function stick(e: PointerEvent, start = false) {
  const root = joystick.value;
  if (!root) return;
  if (start) {
    if (stickPointer >= 0) return;
    stickPointer = e.pointerId;
    root.setPointerCapture(stickPointer);
    goal = undefined;
    path = [];
  }
  if (e.pointerId !== stickPointer) return;
  const r = root.getBoundingClientRect(),
    dx = e.clientX - r.left - r.width / 2,
    dz = e.clientY - r.top - r.height / 2;
  const max = r.width * 0.32,
    scale = Math.max(max, Math.hypot(dx, dz));
  pad = [dx / scale, dz / scale];
  root.style.setProperty('--stick-x', pad[0] * max + 'px');
  root.style.setProperty('--stick-y', pad[1] * max + 'px');
  driveNow();
}
function releaseStick(e: PointerEvent) {
  if (e.pointerId === stickPointer) {
    resetStick();
    driveNow();
  }
}
</script>
<template>
  <section ref="stage" class="room" :class="{ 'room-expanded': expanded }">
    <div ref="host" v-show="!fallback" class="viewport"></div>
    <SpeechLayer v-if="!preview && !fallback && hud && online" ref="labels"
      :people="speakers" :chat="chat" :self="store.me?.id ?? ''"/>
    <SpaceChat v-if="!preview" :open="panel==='chat' && hud" :online="online && !readonly"
      :chat="chat" :self="store.me?.id ?? ''" :send="sendLine" @close="panel=''"/>
    <div v-if="fallback && layout" class="map-stage">
      <svg
        :viewBox="
          [
            layout.walkBounds.minX - 1,
            layout.walkBounds.minZ - 1,
            layout.walkBounds.maxX - layout.walkBounds.minX + 2,
            layout.walkBounds.maxZ - layout.walkBounds.minZ + 2,
          ].join(' ')
        "
        aria-label="공간 좌석 평면도"
        role="img"
      >
        <rect
          :x="layout.walkBounds.minX"
          :y="layout.walkBounds.minZ"
          :width="layout.walkBounds.maxX - layout.walkBounds.minX"
          :height="layout.walkBounds.maxZ - layout.walkBounds.minZ"
          fill="#e2d6bd"
        />
        <rect
          v-for="(c, i) in layout.colliders"
          :key="i"
          :x="c.minX"
          :y="c.minZ"
          :width="c.maxX - c.minX"
          :height="c.maxZ - c.minZ"
          fill="#8c7b67"
        />
        <circle
          v-for="s in layout.seats"
          :key="s.seatId"
          :cx="s.sit[0]"
          :cy="s.sit[2]"
          r=".28"
          fill="#635037"
        />
        <circle :cx="position[0]" :cy="position[2]" r=".38" fill="#277e71" />
      </svg>
    </div>
    <div v-if="loading" class="room-loading" role="status">
      <span>0km · STUDY ATLAS</span>{{concept?.name ?? '공간'}}에 도착하고 있어요.
    </div>
    <div v-if="hud" class="hud hud-tl">
      <a v-if="!preview && store.me" href="0kmmate://open" class="room-atelier" @click.stop>호두에게 맡기기</a>
      <RouterLink v-if="!preview && store.me" class="room-atelier" to="/avatar-studio" @click="stop" aria-label="아바타 스튜디오">옷장</RouterLink>
      <button aria-label="공간 나가기" :disabled="busy" @click="leave">
        <ArrowLeft :size="19" />
      </button>
      <div>
        <small>{{
          preview
            ? '3D 공간 미리보기'
            : readonly
              ? '읽기 전용'
              : online
                ? '공동 공부 공간'
                : '연결 복구 중'
        }}</small>
        <h1>{{ concept?.name }}</h1>
      </div>
    </div>
    <div v-if="hud" class="hud hud-tr">
      <LookSettings />
      <button
        v-if="!fallback"
        aria-label="그림자 품질"
        :aria-pressed="highQuality"
        @click="
          highQuality = !highQuality;
          scene?.setQuality(highQuality);
        "
      >
        {{ highQuality ? '고품질' : '절전' }}
      </button>
      <button v-if="!preview" title="참여자 · 친구 초대 · 알림" @click="panel = panel === 'members' ? '' : 'members'">
        <UsersRound :size="16" />{{ actors.length }} / 30</button
      ><button aria-label="좌석 목록" @click="panel = panel === 'seats' ? '' : 'seats'">
        <Armchair :size="17" /> 좌석
      </button>
    </div>
    <div v-if="hud && passportId && !message" class="room-note" role="status">
      <PassportNotice :id="passportId"/>
      <button aria-label="기록 안내 닫기" @click="passportId = ''"><X :size="14"/></button>
    </div>
    <div v-if="hud && message" class="room-note" role="status">
      {{ message }} <button aria-label="메시지 닫기" @click="message = ''"><X :size="14" /></button>
    </div>
    <div v-if="hud" class="hud hud-bl">
      <template v-if="preview"
        ><Box :size="17" /><span>{{
          current ? '좌석 ' + current.seatId.slice(-2) + ' 시점' : '미리보기 · 자유 이동'
        }}</span></template
      ><template v-else-if="store.membership"
        ><Timer :size="17" /><strong class="clock">{{ duration }}</strong
        ><button v-if="readonly" @click="takeover">제어권 인수</button
        ><template v-else
          ><button v-if="!store.focus" @click="focusAction('start')">
            <Play :size="14" /> 집중 시작</button
          ><button v-else @click="focusAction(store.focus.state === 'PAUSED' ? 'resume' : 'pause')">
            {{ store.focus.state === 'PAUSED' ? '재개' : '일시정지' }}</button
          ><button v-if="store.focus" @click="focusAction('end')">종료</button></template
        ></template
      >
      <StudyTasks v-if="!preview && !readonly && store.me && store.membership" @open="panel='';stop()" />
      <BreakDoor v-if="!preview && !readonly && store.membership" :source="{key:store.membership.id,tab:tabId}"
        :volume="ambient?.enabled && effects.prefs.value.enabled ? ambient.mix.master * effects.prefs.value.volume : 0"
        @open="panel='';stop()" @playing="chat.setPlaying($event)" />
    </div>
    <div class="hud hud-br">
      <template v-if="hud"
        ><button v-if="current" @click="stand" :disabled="busy || readonly">
          {{ preview ? '시점 나가기' : '일어나기' }}</button
        ><button v-else-if="nearest" @click="sit(nearest)" :disabled="busy || readonly">
          {{ preview ? '좌석 시점' : '앉기' }} {{ nearest.seatId.slice(-2) }}
        </button>
        <button v-if="current" aria-label="시선 정면으로" @click="scene?.resetLook()">
          <RotateCcw :size="17" />
        </button>
        <button
          v-if="!current"
          aria-label="보는 방향 회전"
          title="몸과 카메라를 왼쪽으로 45도 회전"
          @click="
            stop();
            angle = (angle + Math.PI / 4) % (Math.PI * 2);
          "
        >
          <RotateCcw :size="17" /></button
        ><button v-if="!preview" aria-label="채팅" @click="panel = panel === 'chat' ? '' : 'chat'">
          <MessageCircle :size="17" /><i v-if="chat.unread && !chat.quiet" class="chat-indicator"/></button
        ><button aria-label="환경음 음량" @click="panel = panel === 'audio' ? '' : 'audio'">
          <Volume2 :size="17" /></button
        ><button aria-label="평면도 전환" @click="toggleView"><MapIcon :size="17" /></button
        ><button
          :aria-label="fullActive ? '전체 화면 종료' : expanded ? '몰입 모드 종료' : '전체 화면'"
          @click="full"
        >
          <Expand :size="17" /></button></template
      ><button
        :aria-label="hud ? '조작 숨기기' : '조작 보이기'"
        @click="
          hud = !hud;
          panel = '';
        "
      >
        <component :is="hud ? EyeOff : Eye" :size="17" />
      </button>
    </div>
    <div
      v-if="hud && !panel && !current && layout"
      ref="joystick"
      class="joystick"
      role="group"
      aria-label="이동 조이스틱"
      @pointerdown.prevent="stick($event, true)"
      @pointermove="stick($event)"
      @pointerup="releaseStick"
      @pointercancel="releaseStick"
      @lostpointercapture="releaseStick"
    >
      <span aria-hidden="true"></span>
    </div>
    <div v-if="hud && !fallback && !panel && !current && layout && !loading" class="room-motion">
      <button @pointerdown.prevent="touchRun" @lostpointercapture="touchRun" @contextmenu.prevent>달리기</button>
      <button @click="jump" @contextmenu.prevent>점프</button>
    </div>
    <aside v-show="panel && panel!=='chat' && hud" class="room-panel">
      <div class="panel-heading">
        <h2>
          {{
            panel === 'seats'
              ? '좌석 목록'
              : panel === 'audio'
                  ? '환경음'
                  : '참석자'
          }}
        </h2>
        <button aria-label="패널 닫기" @click="panel = ''"><X :size="17" /></button>
      </div>
      <template v-if="panel === 'seats'"
        ><p>
          {{
            preview
              ? '좌석별 시점을 미리 볼 수 있습니다.'
              : '좌석을 선택하면 해당 자리까지 걸어갑니다.'
          }}
        </p>
        <div class="seat-grid">
          <button
            v-for="s in layout?.seats"
            :key="s.seatId"
            :disabled="
              !preview && (!!current || readonly || actors.some((m) => m.seatId === s.seatId))
            "
            @click="plan(s)"
            :aria-label="s.seatId + ' 좌석'"
          >
            {{ s.seatId.slice(-2) }}<small v-if="s.seatPoseType === 'SQUAT'">쪼그림</small>
          </button>
        </div></template
      >
      <SoundMixer ref="ambient" v-show="panel === 'audio'" :scene="slug" />
      <template v-if="panel === 'members'"
        ><button v-if="store.membership" @click="invite('SPACE',store.membership.roomId)">0km 친구 초대</button>
          <button @click="travelPanel='notices'">알림</button>
          <p v-for="m in actors" :key="m.id">
          <Traveler :id="m.userId" :name="m.nickname||'참석자'"/> ·
          {{
            m.studyState === 'FOCUS'
              ? '공부 중'
              : m.studyState === 'PAUSED'
                ? '휴식 중'
                : m.seatId
                  ? '착석'
                  : '공간 탐색'
          }}
        </p></template
      >
    </aside>
  </section>
</template>
