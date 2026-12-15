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

  // Videos whose slide is current and should start once they are in the page.
  const pendingPlay = new WeakSet<HTMLVideoElement>()
  const startIfReady = (video: HTMLVideoElement) => {
    if (!pendingPlay.has(video) || !video.isConnected) return
    pendingPlay.delete(video)
    // Autoplay with sound can be refused (Safari, a policy); the controls stay up.
    video.play().catch(() => {})
  }

  lightbox.on('contentLoad', (e) => {
    const { content } = e
    if (content.type !== 'video') return
    e.preventDefault()
    const video = document.createElement('video')
    video.className = 'pswp__video'
    video.controls = true
    video.playsInline = true
    video.preload = 'metadata'
    // Neighbour slides sit off-screen with aria-hidden; keep their video out of the tab order.
    video.tabIndex = -1
    if (content.data.alt) video.setAttribute('aria-label', String(content.data.alt))
    if (content.data.msrc) video.poster = content.data.msrc
    video.src = String(content.data.videoSrc ?? '')
    content.element = video
  })

  lightbox.on('contentActivate', ({ content }) => {
    if (content.type !== 'video') return
    const video = content.element as HTMLVideoElement | undefined
    if (!video) return
    video.tabIndex = 0
    if (prefersReducedMotion()) return
    pendingPlay.add(video)
    // The first slide activates before the lightbox appends it; contentAppend retries.
    startIfReady(video)
  })

  lightbox.on('contentAppend', ({ content }) => {
    const video = content.element
    if (content.type !== 'video' || !(video instanceof HTMLVideoElement)) return
    // contentAppend fires just before the element is inserted.
    requestAnimationFrame(() => startIfReady(video))
  })

  lightbox.on('contentDeactivate', ({ content }) => {
    const video = content.element
    if (content.type !== 'video' || !(video instanceof HTMLVideoElement)) return
    pendingPlay.delete(video)
    video.tabIndex = -1
    video.pause()
  })

  lightbox.on('close', () => {
    lightbox.pswp?.element?.querySelectorAll('video').forEach((v) => {
      // A start queued for the next frame must not fire during the close animation.
      pendingPlay.delete(v)
      v.pause()
    })
  })

  lightbox.on('pointerDown', (e) => {
    const target = e.originalEvent.target as HTMLElement | null
    if (!(target instanceof HTMLVideoElement)) return
    const rect = target.getBoundingClientRect()
    if (e.originalEvent.clientY >= rect.bottom - CONTROLS_BAND_PX) e.preventDefault()
  })
}
