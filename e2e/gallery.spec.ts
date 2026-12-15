import { test, expect } from '@playwright/test'

/**
 * E2E — gallery paint
 * With `animation-fill-mode: forwards` on the fade-in, Chromium left loaded
 * images in the CSS-columns grid unpainted after a jump scroll (measured
 * 12 of 27 in view). The fill mode is the cause, so it is what this checks.
 */
test.describe('gallery', () => {
  test('loaded images do not keep a forwards-filled animation', async ({ page }) => {
    await page.goto('/gallery')
    const images = page.locator('img.gallery-image')
    await expect(images.first()).toBeVisible()
    await images
      .first()
      .evaluate((img: HTMLImageElement) =>
        img.complete ? undefined : new Promise((resolve) => img.addEventListener('load', resolve))
      )
    await expect(images.first()).toHaveClass(/animate-fade-in/)
    const fill = await images.first().evaluate((img) => getComputedStyle(img).animationFillMode)
    expect(fill).toBe('backwards')
  })

  test('a video tile shows its length and plays in the lightbox', async ({ page }) => {
    await page.goto('/gallery')
    const tile = page.locator('a[data-pswp-type="video"]').first()
    await tile.scrollIntoViewIfNeeded()
    await expect(tile).toHaveAccessibleName(/^Play video: .+ \d+:\d\d$/)
    await expect(tile.locator('.video-duration')).toHaveText(/^\d+:\d\d$/)
    await tile.click()

    const video = page.locator('.pswp video.pswp__video').first()
    await expect(video).toBeVisible()
    expect(await video.getAttribute('src')).toMatch(/^\/videos\/gallery\/.+\.mp4$/)
    await expect(video).toHaveAccessibleName(/.+/)
    const opened = await video.elementHandle()
    await expect
      .poll(() => opened!.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0))
      .toBe(true)

    // Moving on pauses it and takes it out of the tab order: an off-screen
    // neighbour must never take focus (it scrolls the lightbox off its controls).
    const counter = page.locator('.pswp__counter')
    const onVideo = await counter.innerText()
    await page.keyboard.press('ArrowRight')
    await expect(counter).not.toHaveText(onVideo)
    await expect.poll(() => opened!.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
    expect(await opened!.evaluate((v: HTMLVideoElement) => v.tabIndex)).toBe(-1)
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab')
      const inHidden = await page.evaluate(
        () => !!document.activeElement?.closest('[aria-hidden="true"]')
      )
      expect(inHidden).toBe(false)
    }

    // Back on the video (the Previous button: the Tabs above may have moved
    // keyboard focus), then close: it is paused the moment the lightbox starts closing.
    await page.locator('.pswp__button--arrow--prev').click()
    await expect(counter).toHaveText(onVideo)
    await expect
      .poll(() => opened!.evaluate((v: HTMLVideoElement) => !v.paused), { timeout: 10_000 })
      .toBe(true)
    await page.keyboard.press('Escape')
    expect(await opened!.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
    await expect(page.locator('.pswp')).toHaveCount(0)
  })

  test('under reduced motion a video waits for the viewer', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/gallery')
    const tile = page.locator('a[data-pswp-type="video"]').first()
    await tile.scrollIntoViewIfNeeded()
    await tile.click()
    const video = page.locator('.pswp video.pswp__video').first()
    await expect(video).toBeVisible()
    await page.waitForTimeout(1000)
    expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  })
})
