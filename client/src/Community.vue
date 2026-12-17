<script setup lang="ts">
import AtlasCover from './AtlasCover.vue'
import Traveler from './Traveler.vue'
import StoryEditor from './StoryEditor.vue'
import Departures from './Departures.vue'
import {computed,ref,watch,nextTick,onBeforeUnmount} from 'vue'
import {Heart,MessageCircle,PenLine,Search,ArrowLeft,ArrowRight,Link2,Camera,Flag} from 'lucide-vue-next'
import {RouterLink,useRoute,useRouter} from 'vue-router'
import {api,errorText} from './api'
import {useStudio} from './store'
import {ago} from './social'
import {duration,type Page} from './passport'
type Stamp=Pick<Page,'spaceName'|'slug'|'destination'|'airport'|'date'|'focusedSeconds'>
type Comment={id:string;userId:string;nickname:string;avatar:string;createdAt:string;body:string}
type Story=Comment&{category:string;title:string;image:boolean;facts?:string;stamp?:Stamp;hearts:number;liked:boolean;replies:number}
const props=defineProps<{peek?:{post:string;comment?:string}}>()
const route=useRoute(),router=useRouter(),store=useStudio()
const selectedPost=computed(()=>props.peek?.post||route.query.post)
const selectedComment=computed(()=>props.peek?.comment||route.query.comment)
const list=ref<Story[]>([]),detail=ref<Story>(),comments=ref<Comment[]>([]),editing=ref<Story>()
const category=ref(''),popular=ref(false),query=ref(''),writing=ref(false),busy=ref(false),loading=ref(true)
const tabs=[['','전체'],['STUDY_PROOF','오늘의 한 컷'],['STORIES','자유 이야기']]
const error=ref(''),feedback=ref(''),reply=ref(''),edit=ref(''),draft=ref(''),page=ref(0),more=ref(false)
const url=(id:string)=>({path:'/community',query:{post:id}})
const signed=()=>{if(store.me)return true;void router.push({path:'/auth',query:{next:route.fullPath}});return false}
function compose(s?:Story){if(!signed())return;editing.value=s;writing.value=true}
function withStamp(s:Story){
  if(s.facts){
    const stamp:Stamp=JSON.parse(s.facts)
    if(Number.isFinite(stamp?.focusedSeconds))s.stamp=stamp
  }
  return s
}
const picture=(s:Story)=>'/api/v1/posts/'+s.id+'/art'
let seq=0,delay=0,ticker=0
async function load(append=false){
  const epoch=++seq,id=selectedPost.value
  error.value=feedback.value='';loading.value=true
  try{
    if(id){
      const [row,replies]=await Promise.all([api<Story>('/posts/'+id),api<Comment[]>('/posts/'+id+'/comments')])
      if(epoch!==seq)return
      detail.value=withStamp(row);comments.value=replies
      await nextTick()
      const focus=document.getElementById('comment-'+selectedComment.value)||document.getElementById('story')
      focus?.scrollIntoView({block:'center',behavior:'instant'})
    }else{
      detail.value=undefined
      const next=append?page.value+1:0
      const rows=await api<Story[]>('/posts?category='+category.value+'&popular='+popular.value+'&q='+encodeURIComponent(query.value)+'&page='+next)
      if(epoch!==seq)return
      rows.forEach(withStamp)
      more.value=rows.length===30;page.value=next
      list.value=append?[...list.value,...rows.filter(x=>!list.value.some(y=>y.id===x.id))]:rows
    }
  }catch(e){if(epoch===seq)error.value=id?'삭제됐거나 볼 수 없는 글이에요.':errorText(e)}
  finally{if(epoch===seq)loading.value=false}
}
watch(()=>route.fullPath,()=>{edit.value=reply.value='';detail.value=undefined;clearTimeout(delay);void load()},{immediate:true})
watch([category,popular,query],()=>{clearTimeout(delay);delay=window.setTimeout(()=>load(),230)})
onBeforeUnmount(()=>{seq++;clearTimeout(delay);clearTimeout(ticker)})
function note(s:string){feedback.value=s;clearTimeout(ticker);ticker=window.setTimeout(()=>feedback.value='',2600)}
async function act(f:()=>Promise<void>){
  if(busy.value||!signed())return
  busy.value=true;error.value=''
  try{await f()}catch(e){error.value=errorText(e)}finally{busy.value=false}
}
function like(s:Story){return act(async()=>{Object.assign(s,await api<Story>('/posts/'+s.id+'/heart','POST',{liked:!s.liked}))})}
async function copy(id:string){
  const link=location.origin+location.pathname+router.resolve(url(id)).href.replace(/^.*#/,'#')
  try{await navigator.clipboard.writeText(link);note('링크를 복사했어요.')}catch{prompt('이 링크를 복사해 주세요.',link)}
}
function flag(id:string){
  return act(async()=>{const reason=prompt('신고 사유를 적어주세요.');if(reason?.trim()){await api('/community/flags','POST',{id,reason});note('신고를 접수했어요.')}})
}
function remove(s:Story){
  return act(async()=>{
    if(!confirm('이 글과 댓글을 삭제할까요? 원본 공부 기록은 그대로 남아요.'))return
    await api('/posts/'+s.id,'DELETE')
    await router.replace('/community')
  })
}
let key=crypto.randomUUID(),previous=''
function comment(c?:Comment,del=false){
  return act(async()=>{
    const s=detail.value!
    if(c){
      if(del&&!confirm('이 댓글을 삭제할까요?'))return
      await api('/comments/'+c.id,del?'DELETE':'PATCH',del?undefined:{body:draft.value})
      edit.value=''
    }else{
      if(previous!==s.id+reply.value){previous=s.id+reply.value;key=crypto.randomUUID()}
      await api('/posts/'+s.id+'/comments','POST',{body:reply.value},key)
      reply.value='';key=crypto.randomUUID()
    }
    if(detail.value!==s)return
    comments.value=await api<Comment[]>('/posts/'+s.id+'/comments')
    s.replies=comments.value.length
  })
}
</script>
<template>
<section :class="peek?'reading':'wrap subpage column-edition hero-page'">
  <AtlasCover v-if="!peek" view="salon"/>
  <div class="salon">
    <template v-if="!selectedPost">
      <Departures/>
      <header><h2>여행자들의 이야기</h2><button class="accent" @click="compose()"><PenLine/>글쓰기</button></header>
      <div class="story-tools">
        <nav aria-label="이야기 분류"><button v-for="[value,name] in tabs" :key="name" :aria-pressed="category===value" @click="category=value">{{name}}</button></nav>
        <label><Search/><input type="search" placeholder="제목, 내용, 닉네임" v-model="query"></label>
        <select aria-label="정렬" v-model="popular"><option :value="false">최신순</option><option :value="true">인기순</option></select>
      </div>
      <div v-if="!loading&&!error&&!list.length" class="salon-empty">
        <h3>{{query?'검색 결과가 없어요.':'첫 번째 이야기를 들려주세요.'}}</h3>
        <p>{{query?'다른 검색어로 찾아보세요.':'오늘 공부한 이야기부터 함께 떠날 여행까지, 무엇이든 자유롭게 나눠보세요.'}}</p>
        <button @click="query?query='':compose()">{{query?'검색 초기화':'첫 게시글 작성하기'}}</button>
      </div>
    </template>
    <button v-else-if="!peek" @click="router.push('/community')"><ArrowLeft/> 이야기 목록</button>
    <p v-if="error" role="alert">{{error}} <button @click="load()">다시 시도</button></p>
    <p v-if="feedback" role="status" class="travel-layer hub-toast">{{feedback}}</p>
    <div :class="detail?'story-view':'stories'" v-if="!selectedPost||detail">
      <article class="story" v-for="s in detail?[detail]:list" :key="s.id" :id="detail?'story':undefined">
        <header><Traveler :id="s.userId" :avatar="s.avatar" :name="s.nickname"/><small>{{ago(Date.parse(s.createdAt))}}</small>
          <small class="kind"><Camera v-if="s.category==='STUDY_PROOF'"/>{{s.category==='STUDY_PROOF'?'오늘의 한 컷':'자유 이야기'}}</small>
        </header>
        <component :is="detail?'div':RouterLink" :to="detail?undefined:url(s.id)" class="story-copy"><img v-if="s.image" :src="picture(s)" :alt="s.title" loading="lazy"><div><h3>{{s.title}}</h3><p>{{s.body}}</p></div></component>
        <RouterLink class="stamp-link" v-if="s.stamp&&!peek" :to="s.stamp.slug?'/spaces/'+s.stamp.slug:'/flight?airport='+(s.stamp.airport||'')">
          {{s.stamp.spaceName||s.stamp.destination||'공부 기록'}} · {{s.stamp.date}} · {{duration(s.stamp)}} <ArrowRight/>
        </RouterLink>
        <footer>
          <button :aria-pressed="!!s.liked" aria-label="좋아요" :disabled="busy" @click="like(s)"><Heart :fill="s.liked?'currentColor':'none'"/>{{s.hearts}}</button>
          <button v-if="!detail" @click="router.push(url(s.id))"><MessageCircle/>댓글 {{s.replies}}</button>
          <button @click="copy(s.id)" aria-label="링크 복사"><Link2/></button>
          <template v-if="store.me?.id===s.userId&&!peek"><button @click="compose(s)">수정</button><button @click="remove(s)">삭제</button></template>
          <button v-else-if="store.me?.id!==s.userId" aria-label="게시글 신고" @click="flag(s.id)"><Flag/></button>
        </footer>
      </article>
    </div>
    <p v-if="loading" role="status">이야기를 불러오고 있어요…</p>
    <button v-if="!detail&&more&&!selectedPost" :disabled="loading" @click="load(true)">이야기 더 보기</button>
    <section class="responses" v-if="detail">
      <h3>댓글 {{comments.length}}</h3>
      <article v-for="c in comments" :key="c.id" :id="'comment-'+c.id" :class="{highlighted:selectedComment===c.id}">
        <header><Traveler :id="c.userId" :name="c.nickname" :avatar="c.avatar"/><small>{{ago(Date.parse(c.createdAt))}}</small>
          <template v-if="store.me?.id===c.userId"><button @click="edit=c.id;draft=c.body">수정</button><button @click="comment(c,true)">삭제</button></template>
          <button v-else @click="flag(c.id)" aria-label="댓글 신고"><Flag/></button>
        </header>
        <form v-if="edit===c.id" @submit.prevent="comment(c)"><textarea v-model="draft" maxlength="3000" required/><button>저장</button><button type="button" @click="edit=''">취소</button></form>
        <p v-else>{{c.body}}</p>
      </article>
      <form @submit.prevent="comment()"><textarea v-model="reply" required maxlength="3000" placeholder="댓글을 남겨 주세요."/><button class="accent" :disabled="busy||!reply.trim()">등록</button></form>
    </section>
    <StoryEditor v-if="writing" :post="editing" @close="writing=false" @saved="id=>{if(id===detail?.id)load()}"/>
  </div>
</section>
</template>
<style src="./salon.css"></style>
