<script setup lang="ts">
import {onMounted,ref} from 'vue'
import {useRouter} from 'vue-router'
import {X} from 'lucide-vue-next'
import {api,errorText} from './api'
const props=defineProps<{page?:{id:string;title:string;jpeg:string;hand?:string};post?:{id:string;title:string;body:string;category:string}}>()
const emit=defineEmits<{close:[];saved:[id:string]}>()
const router=useRouter(),dialog=ref<HTMLDialogElement>()
const title=ref(props.page?.title||props.post?.title||''),body=ref(props.post?.body||''),jpeg=ref(props.page?.jpeg)
const includeHand=ref(false)
const busy=ref(false),error=ref(''),category=ref(props.post?.category||(props.page?'STUDY_PROOF':'FREE'))
let key=crypto.randomUUID(),last=''
onMounted(()=>dialog.value?.showModal())
async function selectImage(e:Event){
  const file=(e.target as HTMLInputElement).files?.[0]
  if(!file)return
  busy.value=true;error.value=''
  try{
    if(file.size>10000000||!['image/png','image/webp','image/jpeg'].includes(file.type))throw Error()
    const img=await createImageBitmap(file)
    const canvas=document.createElement('canvas'),ratio=Math.min(1,1600/Math.max(img.width,img.height))
    canvas.width=Math.max(1,Math.round(img.width*ratio));canvas.height=Math.max(1,Math.round(img.height*ratio))
    const c=canvas.getContext('2d')!
    c.fillStyle='#f3f0ea';c.fillRect(0,0,canvas.width,canvas.height)
    c.drawImage(img,0,0,canvas.width,canvas.height);img.close()
    jpeg.value=canvas.toDataURL('image/jpeg',.88)
  }catch{error.value='10MB 이하의 JPG, PNG, WebP 사진을 선택해 주세요.'}
  finally{busy.value=false}
}
async function save(){
  if(busy.value)return
  busy.value=true;error.value=''
  const data={title:title.value.trim(),body:body.value.trim(),category:category.value,page:props.page?.id,jpeg:includeHand.value?props.page?.hand:jpeg.value}
  if(JSON.stringify(data)!==last){key=crypto.randomUUID();last=JSON.stringify(data)}
  try{
    const r=await api<{id:string}>('/posts'+(props.post?'/'+props.post.id:''),props.post?'PATCH':'POST',data,key,35000)
    emit('saved',r.id);emit('close')
    await router.push({path:'/community',query:{post:r.id}})
  }catch(e){error.value=errorText(e)}finally{busy.value=false}
}
</script>
<template>
<Teleport to="body">
<dialog ref="dialog" class="travel-layer story-editor" @cancel.prevent="!busy&&emit('close')">
  <header><h2>{{page?'오늘의 한 컷 · 공개 미리보기':post?'이야기 수정':'여행 이야기 쓰기'}}</h2><button aria-label="닫기" :disabled="busy" @click="emit('close')"><X/></button></header>
  <form @submit.prevent="save">
    <p v-if="page">미리 본 이미지와 글, 장소와 공부 시간만 공개돼요. 개인 메모와 할 일은 제외했어요.</p>
    <label v-if="page?.hand"><input v-model="includeHand" type="checkbox"> 저장한 손가락 프레임 합성 사진 공개</label>
    <p v-if="includeHand">얼굴이나 주변 사람이 보일 수 있어요. 미리보기를 확인하고 게시해 주세요.</p>
    <select v-if="!page&&!post" aria-label="이야기 종류" v-model="category"><option value="FREE">자유 이야기</option><option value="STUDY_PROOF">오늘의 한 컷</option></select>
    <img v-if="jpeg" :src="includeHand?page?.hand:jpeg" alt="공개 이미지 미리보기"/>
    <template v-if="!page&&!post">
      <label>사진 첨부 · 선택<input type="file" accept="image/jpeg,image/png,image/webp" @change="selectImage"/></label>
      <button v-if="jpeg" type="button" @click="jpeg=undefined">사진 빼기</button>
    </template>
    <input placeholder="제목" v-model="title" maxlength="160" required>
    <textarea rows="4" v-model="body" placeholder="오늘의 이야기와 #태그를 남겨 보세요." maxlength="10000" required></textarea>
    <p v-if="error" role="alert">{{error}}</p>
    <button class="accent" :disabled="busy||!title.trim()||!body.trim()">{{busy?'준비 중…':post?'수정 저장':'게시글 등록'}}</button>
  </form>
</dialog>
</Teleport>
</template>
<style scoped>
form{display:grid;gap:12px}.story-editor img{width:100%;height:auto;max-height:38dvh;background:transparent;object-fit:contain;border-radius:6px}
</style>
