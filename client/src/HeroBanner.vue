<script setup lang="ts">
// Shared frame for section pages. The landing film has its own scroll timeline.
defineProps<{
  src: string
  alt?: string
  srcset?: string
  sizes?: string
  title: string
  description: string
  headingId?: string
}>()
</script>

<template>
  <div class="hero">
    <img class="hero-img edition-photo" :src="src" :srcset="srcset" :sizes="sizes"
      :alt="alt ?? ''" fetchpriority="high" decoding="async" />
    <div class="hero-shade" aria-hidden="true"></div>
    <div class="hero-content">
      <span class="hero-location"><slot name="label" /></span>
      <h1 :id="headingId">{{ title }}</h1>
      <p>{{ description }}</p>
      <div class="hero-actions"><slot /></div>
    </div>
    <slot name="controls" />
  </div>
</template>
