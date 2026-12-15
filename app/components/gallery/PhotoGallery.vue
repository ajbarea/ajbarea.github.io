<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import type { GalleryImage } from '~/types'
import PhotoSwipeLightbox from 'photoswipe/lightbox'
import PhotoSwipeDynamicCaption from 'photoswipe-dynamic-caption-plugin'
import { formatDuration, registerVideoSlides } from '~/utils/gallery-video'
import 'photoswipe/style.css'
import 'photoswipe-dynamic-caption-plugin/photoswipe-dynamic-caption-plugin.css'

interface Props {
  images: GalleryImage[]
  galleryId?: string
}

const props = withDefaults(defineProps<Props>(), {
  galleryId: 'photo-gallery'
})

const emit = defineEmits<{
  imageLoad: [id: string]
  imageError: [id: string]
}>()

/**
 * Fisher-Yates shuffle algorithm - O(n) in-place shuffle
 * Research: https://en.wikipedia.org/wiki/Fisher%E2%80%93Yates_shuffle
 * Preferred over sort(() => Math.random() - 0.5) which has O(n log n) complexity
 * and produces biased results in some JS engines
 */
function shuffleArray<T>(array: T[]): T[] {
  const shuffled = [...array]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const temp = shuffled[i]!
    shuffled[i] = shuffled[j]!
    shuffled[j] = temp
  }
  return shuffled
}

// Client-side shuffle state - triggers re-shuffle when incremented
const shuffleSeed = ref(0)

// Shuffle images on client to avoid SSR hydration mismatch
// Server renders original order, client shuffles after mount
const shuffledImages = computed(() => {
  // Dependency on shuffleSeed allows re-shuffle via incrementing seed
  void shuffleSeed.value
  return shuffleArray(props.images)
})

let lightbox: PhotoSwipeLightbox | null = null
const loadedImages = ref<Set<string>>(new Set())
const errorImages = ref<Set<string>>(new Set())

// Track which images are loaded for skeleton display
const isImageLoaded = (id: string) => loadedImages.value.has(id)
const hasImageError = (id: string) => errorImages.value.has(id)

const handleImageLoad = (id: string) => {
  loadedImages.value.add(id)
  emit('imageLoad', id)
}

const handleImageError = (id: string, event: Event) => {
  errorImages.value.add(id)
  const img = event.target as HTMLImageElement
  img.src = '/images/placeholder.svg'
  emit('imageError', id)
}

/**
 * Build HTML caption with optional location tag
 * Location displayed as muted text with pin icon below caption
 */
const buildCaptionHtml = (image: GalleryImage): string => {
  const caption = image.caption || image.alt
  if (!image.location) {
    return caption
  }

  const pinIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline;vertical-align:-1px;margin-right:4px;"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`

  return `<span class="pswp-caption-text">${caption}</span><span class="pswp-caption-location">${pinIcon}${image.location}</span>`
}

// A video tile has visible text (its length), so it takes its name from its
// content ("Play video:", the poster alt, the length) instead of an aria-label,
// keeping the visible label inside the name (WCAG 2.5.3).
const linkLabel = (image: GalleryImage): string | undefined =>
  image.video ? undefined : `View full size: ${image.alt}`

onMounted(() => {
  // Trigger initial shuffle on client mount
  shuffleSeed.value++

  // Initialize PhotoSwipe lightbox
  lightbox = new PhotoSwipeLightbox({
    gallery: `#${props.galleryId}`,
    children: 'a',
    pswpModule: () => import('photoswipe'),
    bgOpacity: 1,
    wheelToZoom: true,
    closeTitle: 'Close (Esc)',
    zoomTitle: 'Zoom',
    arrowPrevTitle: 'Previous (Arrow Left)',
    arrowNextTitle: 'Next (Arrow Right)',
    // Responsive padding
    paddingFn: (viewportSize) => {
      const isMobile = viewportSize.x < 640
      return {
        top: isMobile ? 10 : 30,
        bottom: isMobile ? 60 : 30,
        left: isMobile ? 10 : 70,
        right: isMobile ? 10 : 70
      }
    }
  })

  // Fallback: use domItemData filter for any images without predefined dimensions
  lightbox.addFilter('domItemData', (itemData, element, linkEl) => {
    if (!itemData.width || !itemData.height) {
      const img = linkEl.querySelector('img')
      if (img && img.complete && img.naturalWidth > 0) {
        itemData.width = img.naturalWidth
        itemData.height = img.naturalHeight
      }
    }
    return itemData
  })

  registerVideoSlides(lightbox)

  // Initialize dynamic caption plugin
  new PhotoSwipeDynamicCaption(lightbox, {
    type: 'auto',
    captionContent: (slide) => {
      const el = slide.data.element
      if (el) {
        const caption = el.getAttribute('data-pswp-caption')
        return caption || ''
      }
      return ''
    }
  })

  lightbox.init()
})

onUnmounted(() => {
  if (lightbox) {
    lightbox.destroy()
    lightbox = null
  }
})
</script>

<template>
  <div
    :id="galleryId"
    class="columns-2 lg:columns-3 xl:columns-4 gap-3 sm:gap-4 space-y-3 sm:space-y-4"
    role="list"
    aria-label="Photo gallery - open any photo or video to view it full size"
  >
    <figure
      v-for="(image, index) in shuffledImages"
      :key="image.id"
      class="gallery-item break-inside-avoid mb-3 sm:mb-4"
      role="listitem"
      :style="{ '--stagger-delay': `${Math.min(index * 30, 600)}ms` }"
    >
      <a
        :href="image.video ? image.video.src : image.src"
        :data-pswp-width="image.width"
        :data-pswp-height="image.height"
        :data-pswp-caption="buildCaptionHtml(image)"
        :data-pswp-type="image.video ? 'video' : undefined"
        :data-pswp-video-src="image.video?.src"
        target="_blank"
        rel="noreferrer"
        class="block relative overflow-hidden rounded-lg group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900 min-h-[44px]"
        :aria-label="linkLabel(image)"
      >
        <!-- Skeleton placeholder -->
        <div
          v-if="!isImageLoaded(image.id) && !hasImageError(image.id)"
          class="absolute inset-0 bg-gray-200 dark:bg-gray-700 animate-pulse rounded-lg"
          :style="{ aspectRatio: `${image.width}/${image.height}` }"
          aria-hidden="true"
        />

        <span v-if="image.video" class="sr-only">Play video:</span>

        <!-- Thumbnail: pre-optimized WebP served directly. Static hosting (GitHub
             Pages) has no IPX server, so a plain <img> avoids /_ipx/ 404s. -->
        <img
          :src="image.src"
          :alt="image.alt"
          :width="image.width"
          :height="image.height"
          loading="lazy"
          decoding="async"
          class="gallery-image w-full h-auto rounded-lg transition-transform duration-300 group-hover:scale-105"
          :class="{
            'opacity-0': !isImageLoaded(image.id) && !hasImageError(image.id),
            'animate-fade-in': isImageLoaded(image.id)
          }"
          @load="handleImageLoad(image.id)"
          @error="handleImageError(image.id, $event)"
        />

        <!-- Hover overlay -->
        <div
          class="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors duration-300 rounded-lg"
          aria-hidden="true"
        />

        <!-- Video badge, as in a phone's Photos grid: play glyph + length -->
        <template v-if="image.video">
          <!-- Heroicons v2.2.0 play-circle (24/solid), MIT, Tailwind Labs: its circle and
               triangle kept as designed, recoloured to a shaded disc with a white triangle -->
          <svg
            class="video-play absolute inset-0 m-auto h-14 w-14 drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)] transition-transform duration-300 motion-safe:group-hover:scale-110"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
          >
            <circle
              cx="12"
              cy="12"
              r="9.75"
              fill="rgb(0 0 0 / 0.55)"
              stroke="rgb(255 255 255 / 0.85)"
              stroke-width="0.85"
            />
            <path
              fill="#fff"
              d="M16.274 11.017a1.125 1.125 0 0 1 0 1.966l-5.603 3.113A1.125 1.125 0 0 1 9 15.113V8.887c0-.857.921-1.4 1.671-.983l5.603 3.113Z"
            />
          </svg>
          <span
            class="video-duration absolute bottom-2 right-2 rounded bg-black/65 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-white"
            >{{ formatDuration(image.video.duration) }}</span
          >
        </template>
      </a>
    </figure>
  </div>
</template>

<style scoped>
/**
 * Staggered fade-in animation for gallery images
 * Research: https://gist.github.com/gregnb/a81d07c1900295df6af91b694742419
 * Uses CSS custom property for per-item delay, capped at 600ms to prevent
 * excessive wait times for images further down the page
 */
.gallery-item {
  --stagger-delay: 0ms;
}

/* backwards, not forwards: a forwards fill keeps the finished animation applied,
   and Chromium then leaves some images in the CSS columns unpainted after a long
   scroll. backwards holds the first keyframe through the stagger delay, then the
   image's own opacity takes over. */
.animate-fade-in {
  animation: fadeInUp 0.4s ease-out backwards;
  animation-delay: var(--stagger-delay);
}

@keyframes fadeInUp {
  from {
    opacity: 0;
    transform: translateY(12px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* Respect reduced motion preferences */
@media (prefers-reduced-motion: reduce) {
  .animate-fade-in {
    animation: none;
    opacity: 1;
  }
}
</style>

<style>
/* The lightbox renders outside this component, so its video slide is styled globally. */
.pswp__video {
  background: #000;
  object-fit: contain;
}
</style>
