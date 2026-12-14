import { createRequire } from "node:module"
import { chromium } from "playwright"
import type { Browser, BrowserContext, Page } from "playwright"

const require = createRequire(import.meta.url)

export type ScreenshotFormat = "png" | "webp" | "jpeg"
export type ScreenshotCrop = "viewport" | "component"

export type RenderStoryOptions = {
  viewerUrl: string
  storyId: string
  theme: "light" | "dark"
  width?: number | undefined
  height?: number | undefined
  scale?: number | undefined
  format?: ScreenshotFormat | undefined
  quality?: number | undefined
  crop?: ScreenshotCrop | undefined
  includeScreenshot?: boolean | undefined
  includeA11y?: boolean | undefined
  includeAria?: boolean | undefined
}

export type AxeViolationSummary = {
  id: string
  impact: string | null
  help: string
  helpUrl: string
  nodes: number
  examples: ReadonlyArray<{ target: string; html: string; summary: string }>
}

export type StoryLayoutMetrics = {
  viewportWidth: number
  viewportHeight: number
  scrollWidth: number
  scrollHeight: number
  overflowX: boolean
  overflowY: boolean
}

export type RenderComponentPageOptions = {
  viewerUrl: string
  slug: string
  theme: "light" | "dark"
  width?: number | undefined
  height?: number | undefined
  scale?: number | undefined
  format?: ScreenshotFormat | undefined
  quality?: number | undefined
  fullPage?: boolean | undefined
  includeScreenshot?: boolean | undefined
}

export type RenderComponentPageResult = {
  slug: string
  theme: "light" | "dark"
  url: string
  ok: boolean
  playgroundEmpty: boolean
  emptyNotices: ReadonlyArray<string>
  errorAlerts: ReadonlyArray<string>
  consoleErrors: ReadonlyArray<string>
  pageErrors: ReadonlyArray<string>
  metrics: StoryLayoutMetrics
  screenshotBase64?: string
  screenshotFormat?: ScreenshotFormat
  screenshotMimeType?: string
}

export type RenderStoryResult = {
  storyId: string
  theme: "light" | "dark"
  url: string
  ok: boolean
  runtimeError?: string
  consoleErrors: ReadonlyArray<string>
  pageErrors: ReadonlyArray<string>
  metrics: StoryLayoutMetrics
  screenshotBase64?: string
  screenshotFormat?: ScreenshotFormat
  screenshotMimeType?: string
  scale?: number
  ariaSnapshot?: string
  a11yViolations?: ReadonlyArray<AxeViolationSummary>
  pinIssues: ReadonlyArray<string>
  clippedContent: ReadonlyArray<string>
  emptyRender?: string
}

async function detectEmptyRender(page: Page): Promise<string | undefined> {
  return page.evaluate(() => {
    const root = document.querySelector<HTMLElement>("[data-bench-story-root]")
    if (!root) {
      return "Story root container was not mounted."
    }
    const text = (root.textContent ?? "").trim()
    if (root.childElementCount === 0 && text.length === 0) {
      return "Story rendered empty DOM (returned null or no children)."
    }
    const isTransparent = (color: string): boolean =>
      !color || color === "transparent" || color === "rgba(0, 0, 0, 0)" || color === "rgb(0 0 0 / 0)"

    const elements = [...root.querySelectorAll<HTMLElement>("*")]
    let hasVisibleBox = false
    let hasVisiblePaint = text.length > 0

    for (const el of elements) {
      const style = getComputedStyle(el)
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
        continue
      }
      const rect = el.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) {
        continue
      }
      hasVisibleBox = true
      const tag = el.tagName.toLowerCase()
      if (
        tag === "svg" ||
        tag === "img" ||
        tag === "canvas" ||
        tag === "video" ||
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        tag === "hr"
      ) {
        hasVisiblePaint = true
        break
      }
      const hasBg = !isTransparent(style.backgroundColor) || style.backgroundImage !== "none"
      const hasBorder =
        (parseFloat(style.borderTopWidth) > 0 && !isTransparent(style.borderTopColor)) ||
        (parseFloat(style.borderRightWidth) > 0 && !isTransparent(style.borderRightColor)) ||
        (parseFloat(style.borderBottomWidth) > 0 && !isTransparent(style.borderBottomColor)) ||
        (parseFloat(style.borderLeftWidth) > 0 && !isTransparent(style.borderLeftColor))
      const hasShadow = style.boxShadow !== "none"
      if (hasBg || hasBorder || hasShadow) {
        hasVisiblePaint = true
        break
      }
    }

    if (!hasVisibleBox) {
      return "Story rendered only zero-size or hidden elements (0×0)."
    }
    if (!hasVisiblePaint) {
      return "Story rendered no visible content (transparent/blank box — check meta.args or required icon/children)."
    }
    return undefined
  })
}

// Content a story hides by accident: an element that clips vertically (overflow hidden or clip) while its content
// runs more than 24px past its bottom, such as a board drawn at a fixed height that is too short for its rows.
async function findClippedContent(page: Page): Promise<Array<string>> {
  return page.evaluate(() => {
    const root = document.querySelector("[data-bench-story-root]") ?? document.body
    const clipped: Array<string> = []
    for (const element of root.querySelectorAll<HTMLElement>("*")) {
      const { overflowY } = getComputedStyle(element)
      if (
        (overflowY === "hidden" || overflowY === "clip") &&
        element.clientHeight > 0 &&
        element.scrollHeight > element.clientHeight + 24
      ) {
        const name = [element.localName, ...element.classList].join(".")
        clipped.push(
          `${name}: ${element.scrollHeight - element.clientHeight}px of content hidden below its ${element.clientHeight}px height`
        )
      }
    }
    return clipped
  })
}

export function blockingA11yViolations(result: RenderStoryResult): ReadonlyArray<AxeViolationSummary> {
  return (result.a11yViolations ?? []).filter(
    (violation) => violation.impact === "critical" || violation.impact === "serious"
  )
}

function screenshotMimeTypeFor(format: ScreenshotFormat): string {
  if (format === "webp") {
    return "image/webp"
  }
  if (format === "jpeg") {
    return "image/jpeg"
  }
  return "image/png"
}

export function screenshotExtensionFor(format: ScreenshotFormat): string {
  return format === "jpeg" ? "jpg" : format
}

export async function encodeScreenshotBuffer(
  pngBuffer: Buffer,
  format: ScreenshotFormat = "png",
  quality = 90
): Promise<Buffer> {
  if (format === "png") {
    return pngBuffer
  }
  const { default: sharp } = await import("sharp")
  const clampedQuality = Math.min(Math.max(Math.round(quality), 1), 100)
  if (format === "webp") {
    return sharp(pngBuffer).webp({ quality: clampedQuality, effort: 4 }).toBuffer()
  }
  return sharp(pngBuffer).jpeg({ quality: clampedQuality, mozjpeg: true }).toBuffer()
}

declare global {
  interface Window {
    axe?: {
      run: () => Promise<{
        violations: Array<{
          id: string
          impact: string | null
          help: string
          helpUrl: string
          nodes: Array<{ target: Array<unknown>; html: string; failureSummary?: string }>
        }>
      }>
    }
  }
}

type WarmPage = {
  context: BrowserContext
  page: Page
  consoleErrors: Array<string>
  pageErrors: Array<string>
  axeLoaded: boolean
  currentStoryId: string
}

export class ViewerBrowserPool {
  private browserPromise: Promise<Browser> | null = null
  private readonly warmPages = new Map<string, Array<WarmPage>>()
  private readonly primedOrigins = new Map<string, Promise<void>>()

  private async getBrowser(): Promise<Browser> {
    if (!this.browserPromise) {
      // BENCH_CHROMIUM points at a Chromium build when Playwright's own download is missing.
      const pending = chromium
        .launch({
          headless: true,
          ...(process.env.BENCH_CHROMIUM ? { executablePath: process.env.BENCH_CHROMIUM } : {})
        })
        .then((browser) => {
          browser.on("disconnected", () => {
            if (this.browserPromise === pending) {
              this.browserPromise = null
              this.warmPages.clear()
            }
          })
          return browser
        })
        .catch((cause: unknown) => {
          if (this.browserPromise === pending) {
            this.browserPromise = null
          }
          throw cause
        })
      this.browserPromise = pending
    }
    return this.browserPromise
  }

  private async acquireWarmPage(
    base: string,
    key: string,
    url: string,
    options: { width: number; height: number; scale: number; theme: "light" | "dark"; storyId: string }
  ): Promise<WarmPage> {
    const bucket = this.warmPages.get(key)
    const reused = bucket?.pop()
    if (reused && !reused.page.isClosed()) {
      reused.consoleErrors.length = 0
      reused.pageErrors.length = 0
      if (reused.currentStoryId !== options.storyId) {
        reused.currentStoryId = options.storyId
        if (options.storyId.startsWith("component:")) {
          await reused.page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 })
        } else {
          await reused.page.evaluate(
            ({ storyId, theme }) => {
              window.__BENCH_STATE__ = { status: "loading", storyId }
              window.postMessage({ type: "bench:select-story", storyId, theme }, window.location.origin)
            },
            { storyId: options.storyId, theme: options.theme }
          )
        }
      }
      return reused
    }

    // Serialize the very first page load per origin so Vite finishes cold-start dep optimization
    // before parallel workers open additional contexts.
    const existingPrime = this.primedOrigins.get(base)
    if (existingPrime) {
      await existingPrime.catch(() => {})
    }

    const openPage = async (): Promise<WarmPage> => {
      const browser = await this.getBrowser()
      const context = await browser.newContext({
        viewport: { width: options.width, height: options.height },
        deviceScaleFactor: options.scale,
        colorScheme: options.theme,
        reducedMotion: "reduce"
      })
      const consoleErrors: Array<string> = []
      const pageErrors: Array<string> = []
      const page = await context.newPage()
      page.on("console", (message) => {
        if (message.type() === "error") {
          consoleErrors.push(message.text())
        }
      })
      page.on("pageerror", (error) => {
        pageErrors.push(error.message)
      })
      await page.goto(url, { waitUntil: "domcontentloaded" })
      return {
        context,
        page,
        consoleErrors,
        pageErrors,
        axeLoaded: false,
        currentStoryId: options.storyId
      }
    }

    if (!existingPrime) {
      let resolvePrime!: () => void
      const primePromise = new Promise<void>((res) => {
        resolvePrime = res
      })
      this.primedOrigins.set(base, primePromise)
      try {
        return await openPage()
      } finally {
        resolvePrime()
      }
    }

    return openPage()
  }

  private releaseWarmPage(key: string, warm: WarmPage): void {
    if (warm.page.isClosed()) {
      void warm.context.close().catch(() => {})
      return
    }
    const bucket = this.warmPages.get(key) ?? []
    bucket.push(warm)
    this.warmPages.set(key, bucket)
  }

  async renderStory(options: RenderStoryOptions): Promise<RenderStoryResult> {
    const width = options.width ?? 1280
    const height = options.height ?? 800
    const scale = options.scale ?? 2
    const format: ScreenshotFormat = options.format ?? "png"
    const quality = options.quality ?? 90
    const crop: ScreenshotCrop = options.crop ?? "viewport"
    const base = options.viewerUrl.replace(/\/+$/, "")
    const url = `${base}/story/${encodeURIComponent(options.storyId)}?theme=${options.theme}`
    const poolKey = `${base}|${width}x${height}@${scale}|${options.theme}`

    const warm = await this.acquireWarmPage(base, poolKey, url, {
      width,
      height,
      scale,
      theme: options.theme,
      storyId: options.storyId
    })
    const { page, consoleErrors, pageErrors } = warm
    let healthy = false

    try {
      await page.waitForFunction(
        (targetStoryId) => {
          const state = window.__BENCH_STATE__
          return (
            state?.storyId === targetStoryId &&
            (state.status === "ready" || state.status === "error")
          )
        },
        options.storyId,
        { timeout: 15_000 }
      )

      await page.evaluate(
        () =>
          document.fonts.ready.then(
            () => new Promise<void>((resolveFrame) => requestAnimationFrame(() => resolveFrame()))
          )
      )

      const viewerState = await page.evaluate(() => {
        const state = window.__BENCH_STATE__
        return {
          status: state?.status ?? "error",
          error: state?.error
        }
      })

      const metrics = await page.evaluate(
        ({ vw, vh }): StoryLayoutMetrics => {
          const doc = document.documentElement
          return {
            viewportWidth: vw,
            viewportHeight: vh,
            scrollWidth: doc.scrollWidth,
            scrollHeight: doc.scrollHeight,
            overflowX: doc.scrollWidth > vw,
            overflowY: doc.scrollHeight > vh
          }
        },
        { vw: width, vh: height }
      )

      const pinIssues: Array<string> = []
      const clippedContent = await findClippedContent(page)
      const emptyRender = viewerState.status === "ready" ? await detectEmptyRender(page) : undefined
      const snapshotConsoleErrors = [...consoleErrors]
      const snapshotPageErrors = [...pageErrors]
      const ok =
        viewerState.status === "ready" &&
        snapshotConsoleErrors.length === 0 &&
        snapshotPageErrors.length === 0 &&
        pinIssues.length === 0 &&
        clippedContent.length === 0 &&
        !emptyRender

      const result: RenderStoryResult = {
        storyId: options.storyId,
        theme: options.theme,
        url,
        ok,
        consoleErrors: snapshotConsoleErrors,
        pageErrors: snapshotPageErrors,
        metrics,
        scale,
        pinIssues,
        clippedContent,
        ...(emptyRender ? { emptyRender } : {})
      }

      if (viewerState.error) {
        result.runtimeError = viewerState.error
      }

      if (options.includeScreenshot) {
        const rootLocator = page.locator("[data-bench-story-root]")
        const rawPng =
          crop === "component" && (await rootLocator.count()) > 0
            ? await rootLocator.first().screenshot({ type: "png" })
            : await page.screenshot({ type: "png", fullPage: false })
        const encoded = await encodeScreenshotBuffer(rawPng, format, quality)
        result.screenshotBase64 = encoded.toString("base64")
        result.screenshotFormat = format
        result.screenshotMimeType = screenshotMimeTypeFor(format)
      }

      if (options.includeAria) {
        result.ariaSnapshot = await page.locator("body").ariaSnapshot()
      }

      if (options.includeA11y) {
        if (!warm.axeLoaded) {
          const axePath = require.resolve("axe-core")
          await page.addScriptTag({ path: axePath })
          warm.axeLoaded = true
        }
        result.a11yViolations = await page.evaluate(async (): Promise<Array<AxeViolationSummary>> => {
          const report = await window.axe?.run()
          if (!report) {
            return []
          }
          return report.violations.map((violation) => ({
            id: violation.id,
            impact: violation.impact,
            help: violation.help,
            helpUrl: violation.helpUrl,
            nodes: violation.nodes.length,
            examples: violation.nodes.slice(0, 3).map((node) => ({
              target: node.target.map(String).join(" "),
              html: node.html.slice(0, 240),
              summary: (node.failureSummary ?? "").slice(0, 240)
            }))
          }))
        })
      }

      healthy = true
      return result
    } finally {
      if (healthy) {
        this.releaseWarmPage(poolKey, warm)
      } else {
        await warm.context.close().catch(() => {})
      }
    }
  }

  /**
   * Render the exact user-facing `/component/<slug>` doc page (including top `<Playground />`,
   * MDX content, `<Story />` embeds, and error boundaries) so agent diagnostics match what the user sees.
   */
  async renderComponentPage(options: RenderComponentPageOptions): Promise<RenderComponentPageResult> {
    const width = options.width ?? 1280
    const height = options.height ?? 900
    const scale = options.scale ?? 2
    const format: ScreenshotFormat = options.format ?? "png"
    const quality = options.quality ?? 90
    const base = options.viewerUrl.replace(/\/+$/, "")
    const url = `${base}/component/${encodeURIComponent(options.slug)}?theme=${options.theme}`
    const poolKey = `${base}|comp|${width}x${height}@${scale}|${options.theme}`

    const warm = await this.acquireWarmPage(base, poolKey, url, {
      width,
      height,
      scale,
      theme: options.theme,
      storyId: `component:${options.slug}`
    })
    const { page, consoleErrors, pageErrors } = warm
    let healthy = false

    try {
      await page.waitForFunction(
        (targetSlug) => {
          if (document.querySelector('[data-bench-loading="true"]')) return false
          return Boolean(
            document.querySelector(
              `[data-bench-component-page="${targetSlug}"], [data-bench-example-page="${targetSlug}"], .bench-error`
            )
          )
        },
        options.slug,
        { timeout: 15_000 }
      )

      // Allow fonts + Playground empty-render ResizeObserver/rAF measurement to settle.
      await page.evaluate(
        () =>
          document.fonts.ready.then(
            () =>
              new Promise<void>((resolveFrame) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolveFrame()))
              )
          )
      )

      const inspection = await page.evaluate(
        ({ vw, vh }) => {
          const doc = document.documentElement
          const emptyNotices = [...document.querySelectorAll('[data-bench-empty-render="true"]')]
            .map((el) => el.textContent?.trim() ?? "Nothing visible rendered")
            .filter(Boolean)
          const errorAlerts = [...document.querySelectorAll('.bench-error, [role="alert"].bench-error')]
            .map((el) => el.textContent?.trim() ?? "Component page error")
            .filter(Boolean)
          return {
            emptyNotices,
            errorAlerts,
            metrics: {
              viewportWidth: vw,
              viewportHeight: vh,
              scrollWidth: doc.scrollWidth,
              scrollHeight: doc.scrollHeight,
              overflowX: doc.scrollWidth > vw,
              overflowY: doc.scrollHeight > vh
            }
          }
        },
        { vw: width, vh: height }
      )

      const snapshotConsoleErrors = [...consoleErrors]
      const snapshotPageErrors = [...pageErrors]
      const playgroundEmpty = inspection.emptyNotices.length > 0
      const ok =
        !playgroundEmpty &&
        inspection.errorAlerts.length === 0 &&
        snapshotConsoleErrors.length === 0 &&
        snapshotPageErrors.length === 0 &&
        !inspection.metrics.overflowX

      const result: RenderComponentPageResult = {
        slug: options.slug,
        theme: options.theme,
        url,
        ok,
        playgroundEmpty,
        emptyNotices: inspection.emptyNotices,
        errorAlerts: inspection.errorAlerts,
        consoleErrors: snapshotConsoleErrors,
        pageErrors: snapshotPageErrors,
        metrics: inspection.metrics
      }

      if (options.includeScreenshot) {
        const rawPng = await page.screenshot({ type: "png", fullPage: options.fullPage ?? false })
        const encoded = await encodeScreenshotBuffer(rawPng, format, quality)
        result.screenshotBase64 = encoded.toString("base64")
        result.screenshotFormat = format
        result.screenshotMimeType = screenshotMimeTypeFor(format)
      }

      healthy = true
      return result
    } finally {
      if (healthy) {
        this.releaseWarmPage(poolKey, warm)
      } else {
        await warm.context.close().catch(() => {})
      }
    }
  }

  async close(): Promise<void> {
    for (const bucket of this.warmPages.values()) {
      for (const warm of bucket) {
        await warm.context.close().catch(() => {})
      }
    }
    this.warmPages.clear()
    const pending = this.browserPromise
    if (!pending) {
      return
    }
    this.browserPromise = null
    try {
      const browser = await pending
      await browser.close()
    } catch {
      // Browser launch already failed; nothing to close.
    }
  }
}
