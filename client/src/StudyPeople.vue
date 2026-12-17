<script setup lang="ts">
import Traveler from './Traveler.vue'
import type { Party } from './studyFlights'
defineProps<{room:Party}>()
</script>
<template>
  <ul class="sf-people">
    <li v-for="p in room.people" :key="p.nickname">
      <span><Traveler :avatar="p.outfit?.kind||p.avatar" :name="p.nickname" :id="p.speaker" :flight="room.id"/> {{p.mine?'· 나':''}} {{p.host?'· 방장':''}}<small>{{room.serverMs-p.seen<16000?'접속 중':'자리 비움'}} · {{p.seat||'좌석 미선택'}}</small></span>
      <b>{{p.journeyState==='ARRIVED'?'도착':p.journeyState==='CANCELLED'?'하차':p.journeyState?'탑승 중':p.readyMs?'준비 완료':'참여 수락'}}</b>
    </li>
  </ul>
</template>
<style scoped>
.sf-people{list-style:none;padding:0;margin:1rem 0;max-height:min(46vh,28rem);overflow:auto;color:inherit;text-align:left}
.sf-people li{display:flex;align-items:center;gap:.65rem;padding:.8rem 0;border-bottom:1px solid #8d9e9652;font-size:.94rem}
.sf-people small{display:block;opacity:.85;font-size:.77rem;margin-top:.18rem}
.sf-people b{margin-left:auto;font-size:.78rem;white-space:nowrap}
.sf-avatar{display:grid;place-items:center;width:2.1rem;height:2.1rem;flex:none;border-radius:50%;color:#203c3c;background:#e7c899;font-weight:750}
.sf-avatar[data-avatar=sky]{background:#b8e1fa}.sf-avatar[data-avatar=forest],.sf-avatar[data-avatar=mint]{background:#a8d8bd}
</style>
