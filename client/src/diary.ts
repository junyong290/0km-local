import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { api, ApiError, errorText } from './api'
import { wall } from './departure'
import { useStudio } from './store'

export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
export const today = () => wall(Date.now(), zone).slice(0,10)
export const timeLabel = (s:number) =>
  (s>=3600 ? Math.floor(s/3600)+'시간 ' : '') +
  (s>=60 ? Math.floor(s%3600/60)+'분 ' : '') + (s%60 || !s ? s%60+'초' : '')

export type Task = {
  id:string; planId:string; planTitle:string; title:string; done:boolean
  scheduled:string|null; completedOn:string|null; linked:string|null; pending:string|null
}
export type Plan = {id:string;title:string;goalMinutes:number;focusedSeconds:number;items:Task[]}
export type Visit = {
  id:string; state:string; focusedSeconds:number; itemIds:string[]
  spaceName?:string; destination?:string; airport?:string; origin?:string
}
export type Entry = { title:string; body:string; revision:number }
export type DayData = {
  days:Array<{date:string; focusedSeconds:number}>; entry:Entry|null; written:string[]; visits:Visit[]
}
const syncKey='studio.diary.changed'
export function invalidate(){
  try {localStorage.setItem(syncKey,crypto.randomUUID())} catch { /* private storage */ }
}
export function onOtherTab(fn:()=>void){
  const refresh=(e:StorageEvent)=>{if(e.key===syncKey)fn()}
  onMounted(()=>window.addEventListener('storage',refresh))
  onBeforeUnmount(()=>window.removeEventListener('storage',refresh))
}

// Both the journal and the compact room panel read the same plan items.
// Wait for the API before reflecting a checkmark. No mirrored completion flags.
export function useTasks() {
  const store=useStudio(), rows=ref<Task[]>([]), busy=ref(false), issue=ref(''), changed=ref(0)
  const active=computed(()=>rows.value.filter(t=>t.linked && t.linked===store.focus?.id))
  const pending=computed(()=>rows.value.find(t=>t.pending))
  let seq=0
  async function refresh(){
    const n=++seq
    if(!store.me){rows.value=[];return}
    try {
      const result=await api<Task[]>('/me/diary/tasks')
      if(n===seq){rows.value=result;issue.value=''}
    }catch(e){if(n===seq)issue.value=errorText(e)}
  }
  onOtherTab(()=>{void refresh();changed.value++})
  watch(()=>store.me?.id,()=>{
    rows.value=[]
    issue.value=''
    void refresh()
  },{immediate:true})
  watch(()=>store.focus?.id,()=>void refresh())
  async function change(action:()=>Promise<unknown>){
    if(busy.value)return false
    busy.value=true
    issue.value=''
    try{
      await action()
      await refresh()
      changed.value++
      invalidate()
      return true
    }catch(e){
      await refresh()
      issue.value=errorText(e)
      return false
    }finally{busy.value=false}
  }
  const edit=(t:Task,body:object)=>change(()=>api('/me/plan-items/'+t.id,'PATCH',body))
  const check=(t:Task,here=false)=>edit(t,{done:!t.done,timezone:zone,
    ...(here && !t.done && store.focus ? {sessionId:store.focus.id} : {})})
  const choose=(t:Task)=>change(()=>api('/me/diary/selection','PUT',{itemId:t.id,sessionId:store.focus?.id}))
  const clear=(t:Task)=>change(()=>api('/me/diary/selection/'+t.id,'DELETE'))
  return reactive({rows,active,pending,busy,issue,changed,refresh,change,check,choose,edit,clear})
}
export type Tasks=ReturnType<typeof useTasks>

// Serialize writes by date. A delayed response must never use the currently selected date.
export function journalDraft(day:string, old:Entry|null){
  const text=reactive({title:old?.title??'',body:old?.body??''})
  const status=ref(''), conflict=ref(false)
  let revision=old?.revision??0, timer=0, serial=0, saved=0
  let writing:Promise<void>|undefined
  let composing=false
  function schedule(){
    clearTimeout(timer)
    if(!composing && saved!==serial)timer=window.setTimeout(flush,620)
  }
  watch(text,()=>{serial++;status.value='';schedule()},{flush:'sync'})
  function composition(active:boolean){
    composing=active
    schedule()
  }
  async function flush():Promise<void>{
    clearTimeout(timer)
    if(writing)return writing
    if(composing || serial===saved)return
    if(Array.from(text.title).length>160 || text.body.length>100000){
      status.value='제목은 160자, 본문은 10만 자까지 쓸 수 있어요.'
      return
    }
    const sent=serial
    writing=write()
    await writing
    writing=undefined
    if(sent!==serial)await flush()
  }
  async function write(){
    const sent=serial
    status.value='저장 중'
    try{
      const result=await api<{revision:number}>('/me/diary/'+day,'PUT',{...text,revision})
      revision=result.revision
      saved=sent
      status.value='저장됨'
      conflict.value=false
      invalidate()
    }catch(e){
      conflict.value=e instanceof ApiError && e.status===409
      status.value='저장 실패'
    }
  }
  async function retry(){
    if(conflict.value){
      if(!window.confirm('다른 창에서 이 날짜의 일기를 수정했어요. 지금 작성한 글로 바꿀까요?'))return
      try{revision=(await api<DayData>('/me/diary?day='+day)).entry?.revision??0}
      catch{return}
    }
    await flush()
  }
  return {text,status,composition,flush,retry,revision:()=>revision,dirty:()=>serial!==saved||!!writing||composing}
}
