import type PhotoSwipeLightbox from 'photoswipe/lightbox'

/** Height of the native control bar: a drag that starts here scrubs, not swipes. */
const CONTROLS_BAND_PX = 56

/**
 * `85` -> `1:25`, the badge on a video tile. The tile's accessible name uses the
 * same text, so the visible label is part of the name (WCAG 2.5.3).
 */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds))
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/**
 * Teach a PhotoSwipe lightbox to show `data-pswp-type="video"` slides as a
 * native <video>: it plays (with sound) when its slide opens, pauses when the
 * user moves away or closes, never advances on its own, and waits for a tap
 * under reduced motion. Drags that start on the control bar go to the video.
 */
export function registerVideoSlides(lightbox: PhotoSwipeLightbox): void {
  lightbox.addFilter('domItemData', (itemData, _element, linkEl) => {
    if (linkEl?.dataset.pswpType === 'video') {
      itemData.type = 'video'
      itemData.videoSrc = linkEl.dataset.pswpVideoSrc
    }
    return itemData
  })

  lightbox.on('contentLoad', (e) => {
    const { content } = e
    if (content.type !== 'video') return
    e.preventDefault()
    const video = document.createElement('video')
    video.className = 'pswp__video'
    video.controls = true
    video.playsInline = true
    video.preload = 'metadata'
    if (content.data.msrc) video.poster = content.data.msrc
    video.src = String(content.data.videoSrc ?? '')
    content.element = video
  })

  lightbox.on('contentActivate', ({ content }) => {
    if (content.type !== 'video' || prefersReducedMotion()) return
    const video = content.element as HTMLVideoElement | undefined
    // Autoplay with sound can be refused (Safari, a policy); the controls stay up.
    video?.play().catch(() => {})
  })

  lightbox.on('contentDeactivate', ({ content }) => {
    if (content.type === 'video') (content.element as HTMLVideoElement | undefined)?.pause()
  })

  lightbox.on('close', () => {
    lightbox.pswp?.element?.querySelectorAll('video').forEach((v) => v.pause())
  })

  lightbox.on('pointerDown', (e) => {
    const target = e.originalEvent.target as HTMLElement | null
    if (!(target instanceof HTMLVideoElement)) return
    const rect = target.getBoundingClientRect()
    if (e.originalEvent.clientY >= rect.bottom - CONTROLS_BAND_PX) e.preventDefault()
  })
}
