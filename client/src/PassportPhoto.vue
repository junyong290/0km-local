<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import type { Page } from './passport'
import { decode, savedShot, source, spaceShot } from './keepsake'

const props=defineProps<{page:Page}>()
const emit=defineEmits<{ready:[src:string,shot?:Blob]}>()
const image=ref(''),failed=ref(false)
const stop=new AbortController()
onBeforeUnmount(()=>stop.abort())
async function load(){
  failed.value=false
  const page=props.page
  try{
    const shot=page.photoRevision ? undefined : await spaceShot(page,stop.signal)
    const src=await source(shot?.blob || await savedShot(page,stop.signal))
    await decode(src)
    if(stop.signal.aborted)return
    image.value=src
    emit('ready',src,shot?.included?shot.blob:undefined)
  }catch{failed.value=true}
}
void load()
</script>
<template>
  <img v-if="image" class="traveller" :src="image" alt="이 공부 기록의 기념사진"/>
  <div v-else class="preparing" role="status">
    <button v-if="failed" type="button" class="btn" @click="load">사진 다시 불러오기</button>
    <span v-else>기념사진을 준비하고 있어요.</span>
  </div>
</template>
<style scoped>
.traveller,.preparing {width:100%;height:100%;position:absolute;inset:0;display:block;border-radius:7px}
.preparing {display:grid;place-content:center;font-size:13px;background:linear-gradient(130deg,#504551,#97604e);color:white}
</style>
