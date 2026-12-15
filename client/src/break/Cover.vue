<script setup lang="ts">
import PieceArt from './PieceArt.vue'
defineProps<{game:string}>()
const bricks=['#7de5d4','#ffb16b','#ffa0ae','#b6a1ff','#82c6ff']
</script>
<template>
<svg viewBox="0 0 224 100" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <circle cx="110" cy="66" r="62" fill="#ffffff24"/>
  <path d="M14 68h10m-5-5v10M196 22h11m-5-5v10" stroke="#fff9" stroke-width="3"/>
  <g v-if="game==='mole'">
    <ellipse cx="112" cy="84" rx="68" ry="12" fill="#422738" stroke="#c5dd8a" stroke-width="4"/>
    <PieceArt kind="bag" x="118" y="22" width="67" height="67" transform="rotate(12 152 55)"/>
    <PieceArt kind="mole" x="48" width="91" height="91"/>
  </g>
  <g v-else-if="game==='gate'" transform="rotate(-8 112 50)">
    <rect x="31" y="19" width="162" height="67" rx="10" fill="#192443" opacity=".3"/>
    <rect x="31" y="14" width="162" height="67" rx="10" fill="#fff6e1"/>
    <path d="M31 34V24Q31 14 41 14H183Q193 14 193 24V34Z" fill="#ff9868"/>
    <path d="M124 14V81" stroke="#b99173" stroke-dasharray="3 3" stroke-width="2"/>
    <path d="M43 63L53 57L51 41L56 40L64 53L76 50Q84 51 78 55L66 60L63 74L59 75L57 62L45 67Z" fill="#224570"/>
    <path d="M87 48h24M87 56h18M87 65h22" stroke="#4b6894" stroke-width="4"/>
    <text x="134" y="67" fill="#212839" font-size="26" font-weight="900">B12</text>
  </g>
  <g v-else-if="game==='signal'">
    <path d="M13 90L90 55M210 90L139 55" stroke="#fff8" stroke-width="3" stroke-dasharray="10 9"/>
    <rect x="27" y="17" width="170" height="66" rx="24" fill="#202236" stroke="#53546c" stroke-width="4"/>
    <g v-for="(v,j) in ['#804040','#755437','#4bffc1']" :key="j">
      <circle :cx="61+51*j" cy="50" r="21" :fill="v" stroke="#151426" stroke-width="5"/>
      <path :d="'M'+(50+51*j)+' 47q3-9 12-9'" stroke="#fff6" stroke-width="4"/>
    </g>
    <circle cx="163" cy="50" r="26" stroke="#43ffc6" stroke-width="3"/>
  </g>
  <g v-else-if="game==='shop'">
    <ellipse cx="110" cy="86" rx="82" ry="7" fill="#76232c50"/>
    <PieceArt kind="coffee" x="25" width="85" height="85" transform="rotate(-11 70 45)"/>
    <PieceArt kind="juice" x="124" width="82" height="82" transform="rotate(12 165 45)"/>
    <PieceArt kind="sandwich" x="67" y="15" width="91" height="91"/>
  </g>
  <g v-else-if="game==='tower'">
    <circle cx="166" cy="36" r="20" fill="#fff0b2"/>
    <path d="M0 100V78h29V50h21V84h115V62h29V80h30v20" fill="#272b592e"/>
    <g v-for="i in 3" :key="i" :transform="'translate('+(i===3?85:58)+' '+(111-i*31)+')'">
      <rect width="102" height="28" rx="4" :fill="i===3?'#a8eff1':'#ffca89'" stroke="#3a375c" stroke-width="3"/>
      <rect v-for="j in 5" :key="j" :x="j*19-13" y="6" width="13" height="16" rx="3" fill="#414367"/>
    </g>
  </g>
  <g v-else-if="game==='blocks'">
    <g v-for="(row,y) in ['  33  ','  33  ','1   24','112224','155544']" :key="y">
      <g v-for="(n,x) in row" :key="x" :transform="'translate('+(55+x*19)+' '+(2+y*19)+')'">
        <template v-if="n.trim()"><rect y="3" width="18" height="18" rx="4" fill="#1c193f"/>
          <rect width="18" height="17" rx="4" :fill="bricks[+n-1]"/><path d="M4 4h10" stroke="#fff8" stroke-width="2"/></template>
      </g>
    </g>
  </g>
  <g v-else>
    <g transform="rotate(-7 112 50)">
      <rect x="47" y="10" width="122" height="81" rx="9" fill="#fff7e9"/>
      <path d="M63 19v62M81 19v62M99 19v62M117 19v62M135 19v62M153 19v62M56 30h105M56 48h105M56 66h105" stroke="#dfd9ec"/>
      <g v-if="game==='circle'">
        <circle cx="104" cy="51" r="32" stroke="#ef8757" stroke-width="3" stroke-dasharray="4 5"/>
        <path d="M128 32C92 -6 47 68 96 79C122 88 149 54 128 34" stroke="#455ace" stroke-width="5"/>
      </g>
      <g v-else stroke="#c64b43" stroke-width="4">
        <path d="M80 45L83 23L100 35L117 33L132 23L131 45C155 84 59 84 80 45Z" fill="#ffc787"/>
        <path d="M95 47v3m21-3v3m-16 7q5 7 10 0M71 53l13 2m-13 9l12-4m55-6l-11 2m12 8l-12-4" stroke="#593045"/>
      </g>
    </g>
    <g transform="translate(178 10) rotate(32)"><rect width="16" height="63" rx="5" fill="#ffad34" stroke="#9e4c3c" stroke-width="2"/>
      <path d="M0 13h16M3 62l5 13l5-13" stroke="#7e4738" stroke-width="3" fill="#ffeab3"/></g>
  </g>
</svg>
</template>
