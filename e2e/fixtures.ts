import { test as base } from '@playwright/test'

export { expect } from '@playwright/test'

export const test = base.extend({
  /**
   * Every page links stylesheets on Google Fonts and jsDelivr, and `page.goto` waits for the
   * `load` event, which a stylesheet that never answers holds back until the test times out.
   * Blocking every other host keeps the suite's result about this site.
   */
  context: async ({ context }, use) => {
    await context.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort())
    await use(context)
  },

  /**
   * The pages are prerendered, so a button is visible before Vue has attached its handler, and
   * a click in between does nothing. `goto` therefore also waits for hydration to end.
   */
  page: async ({ page }, use) => {
    const goto = page.goto.bind(page)
    page.goto = async (url, options) => {
      const response = await goto(url, options)
      await page.waitForFunction(() => {
        const { useNuxtApp } = window as { useNuxtApp?: () => { isHydrating?: boolean } }
        return useNuxtApp?.().isHydrating === false
      })
      return response
    }
    await use(page)
  }
})
