import { test, expect } from './fixtures'

/**
 * E2E Navigation Test
 * The main routes and the 404 page load, the nav links work, and /blog stays withdrawn.
 */

test.describe('Navigation', () => {
  test('should navigate to Home page', async ({ page }) => {
    await page.goto('/')

    await expect(page).toHaveTitle(/AJ Barea/)

    await expect(page.locator('#main-content')).toBeVisible()
  })

  test('should navigate to Projects page', async ({ page }) => {
    await page.goto('/projects')

    await expect(page).toHaveTitle(/Projects.*AJ Barea/)

    await expect(page.locator('#main-content')).toBeVisible()
  })

  test('should navigate to Resume page', async ({ page }) => {
    await page.goto('/resume')

    await expect(page).toHaveTitle(/Resume.*AJ Barea/)

    await expect(page.locator('#main-content')).toBeVisible()
  })

  test('the hero Resume link opens the resume page, never a download', async ({ page }) => {
    await page.goto('/')
    const link = page.getByRole('link', { name: "View AJ Barea's resume" })
    await expect(link).toHaveAttribute('href', '/resume')
    await expect(link).not.toHaveAttribute('download')
    await link.click()
    await expect(page).toHaveURL(/\/resume/)
  })

  test('withdraws /blog: no nav link, and the route lands on home', async ({ page }) => {
    // The articles were placeholder drafts, so the section is unpublished
    // rather than merely hidden. Both halves matter: a nav link that is gone
    // while the route still serves would leave the content indexable.
    await page.goto('/blog')
    await expect(page).toHaveURL(/\/$/)

    await expect(page.locator('nav a[href="/projects"]').first()).toBeVisible()
    await expect(page.locator('nav a[href="/blog"]')).toHaveCount(0)
  })

  test('should navigate between routes using navigation links', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveTitle(/AJ Barea/)

    await page.click('nav a[href="/projects"]')
    await expect(page).toHaveURL(/\/projects/)
    await expect(page).toHaveTitle(/Projects/)

    await page.click('nav a[href="/resume"]')
    await expect(page).toHaveURL(/\/resume/)
    await expect(page).toHaveTitle(/Resume/)

    await page.click('nav a[href="/"]')
    await expect(page).toHaveURL(/\/$/)
  })

  test('should show 404 page for non-existent routes', async ({ page }) => {
    await page.goto('/non-existent-page')

    await expect(page).toHaveTitle(/404/)

    await expect(page.locator('#main-content')).toBeVisible()
  })
})
