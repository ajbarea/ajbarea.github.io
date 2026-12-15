import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import { galleryImages } from '../gallery'

const inPublic = (path: string) =>
  existsSync(resolve(process.cwd(), 'public', path.replace(/^\//, '')))

// A mistyped path still builds; the tile or the lightbox just shows nothing.
describe('gallery media', () => {
  it('every image and poster path names a file under public/', () => {
    for (const item of galleryImages) expect(inPublic(item.src), item.src).toBe(true)
  })

  it('every video is an mp4 under public/videos/gallery/ with a positive length', () => {
    for (const { id, video } of galleryImages) {
      if (!video) continue
      expect(video.src, id).toMatch(/^\/videos\/gallery\/[\w-]+\.mp4$/)
      expect(inPublic(video.src), video.src).toBe(true)
      expect(video.duration, id).toBeGreaterThan(0)
    }
  })

  it('ids are unique', () => {
    const ids = galleryImages.map((i) => i.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
