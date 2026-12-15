<script setup lang="ts">
import { useId } from 'vue'
defineProps<{kind:string}>()
const uid=useId()
const fill=(k:string)=>'url(#'+uid+k+')'
</script>
<template>
<svg viewBox="0 0 100 100" aria-hidden="true" stroke-linejoin="round" stroke-linecap="round">
  <defs>
    <linearGradient :id="uid+'fur'" x2=".25" y2="1"><stop stop-color="#da8950"/><stop offset="1" stop-color="#733729"/></linearGradient>
    <linearGradient :id="uid+'box'" x2=".2" y2="1"><stop stop-color="#ff8659"/><stop offset="1" stop-color="#cd3731"/></linearGradient>
  </defs>
  <g v-if="kind==='mole'">
    <path d="M15 95V53a35 39 0 0 1 70 0v42" :fill="fill('fur')" stroke="#643527" stroke-width="3"/>
    <path d="M32 27Q22 8 45 17Q38 4 60 15" fill="#ae5d34"/>
    <ellipse cx="50" cy="82" rx="26" ry="21" fill="#ffbc7e"/>
    <g v-for="x in [31,69]" :key="x">
      <ellipse :cx="x" cy="49" rx="6" ry="8" fill="#311c25"/><circle :cx="x-1" cy="46" r="2.5" fill="#fff"/>
      <ellipse :cx="x" cy="61" rx="7" ry="4" fill="#f38062"/>
    </g>
    <path d="M43 70h14v12H43z" fill="white"/><ellipse cx="50" cy="63" rx="17" ry="11" fill="#ffdbac"/>
    <ellipse cx="50" cy="57" rx="12" ry="8" fill="#43232b"/><ellipse cx="47" cy="54" rx="5" ry="2" fill="#fff8"/>
    <g v-for="x in [18,82]" :key="x" :transform="'translate('+x+',85)'">
      <ellipse rx="15" ry="11" fill="#ffcca1" stroke="#7e4332" stroke-width="2"/>
      <path d="M-5 0v8M5 0v8" stroke="#c78457" stroke-width="3"/>
    </g>
  </g>
  <g v-else-if="kind==='bag'">
    <path d="M35 33V15H65V33M20 83v10m60-10v10" stroke="#2a2437" stroke-width="10" fill="none"/>
    <rect x="4" y="28" width="92" height="59" rx="10" :fill="fill('box')" stroke="#652338" stroke-width="4"/>
    <path d="M21 29v57M79 29v57" stroke="#ffdc8b" stroke-width="8"/>
    <path d="M8 39h84" stroke="#fff6" stroke-width="3"/>
    <circle cx="50" cy="58" r="17" fill="#fff8e1"/><path d="M42 50l16 16m0-16L42 66" stroke="#b62728" stroke-width="6"/>
  </g>
  <g v-else-if="kind==='coffee'">
    <path d="M18 28h64l-9 63H27" fill="#fff2d6" stroke="#894730" stroke-width="3"/>
    <path d="M20 44H80L76 76H24" fill="#bc6336"/>
    <path d="M12 30v-8h5v-9h66v9h5v8" fill="#392840"/><path d="M21 21h58" stroke="#906767" stroke-width="2"/>
    <ellipse cx="50" cy="60" rx="8" ry="12" fill="#573329" transform="rotate(33 50 60)"/><path d="M56 51Q48 54 51 61T44 69" fill="none" stroke="#e9ab79" stroke-width="2"/>
  </g>
  <g v-else-if="kind==='water'">
    <path d="M37 15h26v8Q76 31 76 43v42Q76 92 69 92H31Q24 92 24 85V43Q24 31 37 23Z" fill="#acf1ff" stroke="#3176aa" stroke-width="3"/>
    <path d="M25 44H75V74H25" fill="#277dc5"/><path d="M50 49q-14 19 0 20q14-1 0-20" fill="white"/>
    <rect x="34" y="6" width="32" height="13" rx="4" fill="#3455a3"/><path d="M34 39l4-7m-3 48h19" stroke="#fff" stroke-width="5"/>
  </g>
  <g v-else-if="kind==='juice'">
    <path d="M53 35L61 8H77" stroke="#37866c" stroke-width="6" fill="none"/>
    <path d="M16 26H84L75 90H25Z" fill="#ffb52e" stroke="#bc5517" stroke-width="3"/>
    <path d="M13 27h74" stroke="#fff7da" stroke-width="9"/><circle cx="50" cy="60" r="18" fill="#fff1c8"/>
    <circle cx="50" cy="62" r="11" fill="#f18120"/><path d="M48 51Q52 42 61 47Q58 54 48 51" fill="#35884e"/>
  </g>
  <g v-else>
    <path d="M8 61L70 30L92 55L85 83H15Z" fill="#d47031" stroke="#894730" stroke-width="3"/>
    <path d="M14 69L30 66L36 74L53 65L67 74L86 65" fill="none" stroke="#72ad4a" stroke-width="10"/>
    <path d="M13 58H90L73 70L62 61L48 69Z" fill="#ffbd35"/>
    <path d="M10 55L68 18Q75 15 79 25L92 57Z" fill="#fff1bf" stroke="#d58a3a" stroke-width="6"/>
    <path d="M47 45l6-4m12-8l3-1m1 12h4" stroke="#d79047" stroke-width="4"/>
  </g>
</svg>
</template>
