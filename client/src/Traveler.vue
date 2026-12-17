<script setup lang="ts">
import {guestRoom} from './guest'
import {traveler} from './social'
import {portrait} from './break/games'
import {useStudio} from './store'
defineProps<{id?:string;name?:string;avatar?:string;flight?:string}>()
const store=useStudio()
</script>
<template>
  <button v-if="id && store.me && !guestRoom" class="traveler-link" type="button" :aria-label="(name||'여행자')+' 프로필'" @click.stop="traveler(id,$event,flight)">
    <img v-if="avatar" :src="portrait(avatar)" alt=""><slot>{{name}}</slot>
  </button>
  <span v-else class="traveler-link"><img v-if="avatar" :src="portrait(avatar)" alt=""><slot>{{name}}</slot></span>
</template>
