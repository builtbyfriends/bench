import { createRequire } from "node:module";
import { chromium } from "playwright";
import sharp from "sharp";
const require = createRequire(import.meta.url);
// Content a story hides by accident: an element that clips vertically (overflow hidden or clip) while its content
// runs more than 24px past its bottom, such as a board drawn at a fixed height that is too short for its rows.
async function findClippedContent(page) {
    return page.evaluate(() => {
        const root = document.querySelector("[data-bench-story-root]") ?? document.body;
        const clipped = [];
        for (const element of root.querySelectorAll("*")) {
            const { overflowY } = getComputedStyle(element);
            if ((overflowY === "hidden" || overflowY === "clip") &&
                element.clientHeight > 0 &&
                element.scrollHeight > element.clientHeight + 24) {
                const name = [element.localName, ...element.classList].join(".");
                clipped.push(`${name}: ${element.scrollHeight - element.clientHeight}px of content hidden below its ${element.clientHeight}px height`);
            }
        }
        return clipped;
    });
}
// Speccer anatomy pins: each visible part marked data-speccer="pin <side>" inside a pin-area needs its numbered pin
// on that side, centered on the part within 2px, inside the drawing's frame and clear of the other pins. Pins are matched to parts by their number, in the order Speccer gives them.
async function checkSpeccerPins(page) {
    const hasAreas = await page.locator('[data-speccer="pin-area"]').count();
    if (hasAreas === 0) {
        return [];
    }
    // Wait until every visible part has a pin and the pins have stopped moving.
    const snapshot = () => page.evaluate(() => {
        const parts = [...document.querySelectorAll('[data-speccer="pin-area"]')].flatMap((area) => [...area.querySelectorAll('[data-speccer^="pin "]')].filter((part) => part.checkVisibility({ opacityProperty: true, checkVisibilityCSS: true })));
        const placed = [...document.querySelectorAll(".ph-speccer.pin")].every((pin) => pin.style.left !== "");
        const pins = [...document.querySelectorAll(".ph-speccer.pin")].map((pin) => {
            const box = pin.getBoundingClientRect();
            return `${Math.round(box.left)},${Math.round(box.top)}`;
        });
        return { ready: placed && parts.length > 0 && pins.length >= parts.length, where: pins.join(" ") };
    });
    const deadline = Date.now() + 8_000;
    let last = "";
    while (Date.now() < deadline) {
        const now = await snapshot();
        if (now.ready && now.where === last) {
            break;
        }
        last = now.ready ? now.where : "";
        await page.waitForTimeout(250);
    }
    return page.evaluate(() => {
        const issues = [];
        const pins = [...document.querySelectorAll(".ph-speccer.pin")];
        const placed = [];
        for (const area of document.querySelectorAll('[data-speccer="pin-area"]')) {
            const literals = [...(area.dataset.speccerLiterals ?? "ABCDEFGHIJKLMNOPQRSTUVWXYZ")];
            const parts = [...area.querySelectorAll('[data-speccer^="pin "]')].filter((part) => part.checkVisibility({ opacityProperty: true, checkVisibilityCSS: true }));
            parts.forEach((part, index) => {
                const label = literals[index % literals.length] ?? "";
                const side = (part.dataset.speccer ?? "").split(/\s+/)[1] ?? "top";
                const name = `${part.localName} (pin ${label}, ${side})`;
                const box = part.getBoundingClientRect();
                const candidates = pins.filter((pin) => pin.textContent?.trim() === label && pin.classList.contains(side));
                if (candidates.length === 0) {
                    issues.push(`${name}: no pin drawn`);
                    return;
                }
                const offsets = candidates.map((pin) => {
                    const mark = pin.getBoundingClientRect();
                    const vertical = side === "top" || side === "bottom";
                    const offset = vertical
                        ? Math.abs(mark.left + mark.width / 2 - (box.left + box.width / 2))
                        : Math.abs(mark.top + mark.height / 2 - (box.top + box.height / 2));
                    const outside = (side === "top" && mark.bottom > box.top) ||
                        (side === "bottom" && mark.top < box.bottom) ||
                        (side === "left" && mark.right > box.left) ||
                        (side === "right" && mark.left < box.right);
                    return outside ? Number.POSITIVE_INFINITY : offset;
                });
                const best = Math.min(...offsets);
                const pin = candidates[offsets.indexOf(best)];
                const stage = area.parentElement?.getBoundingClientRect();
                if (pin && stage) {
                    const mark = pin.getBoundingClientRect();
                    if (mark.left < stage.left ||
                        mark.right > stage.right ||
                        mark.top < stage.top ||
                        mark.bottom > stage.bottom) {
                        issues.push(`${name}: pin falls outside the drawing's frame`);
                    }
                    placed.push({ name, box: mark });
                }
                if (best > 2) {
                    issues.push(Number.isFinite(best)
                        ? `${name}: pin is ${Math.round(best)}px off the part's center`
                        : `${name}: pin is not on the ${side} of the part`);
                }
            });
        }
        placed.forEach((one, index) => {
            for (const other of placed.slice(index + 1)) {
                const overlap = one.box.left < other.box.right &&
                    other.box.left < one.box.right &&
                    one.box.top < other.box.bottom &&
                    other.box.top < one.box.bottom;
                if (overlap) {
                    issues.push(`${one.name} and ${other.name}: pins overlap`);
                }
            }
        });
        return issues;
    });
}
export function blockingA11yViolations(result) {
    return (result.a11yViolations ?? []).filter((violation) => violation.impact === "critical" || violation.impact === "serious");
}
function screenshotMimeTypeFor(format) {
    if (format === "webp") {
        return "image/webp";
    }
    if (format === "jpeg") {
        return "image/jpeg";
    }
    return "image/png";
}
export function screenshotExtensionFor(format) {
    return format === "jpeg" ? "jpg" : format;
}
export async function encodeScreenshotBuffer(pngBuffer, format = "png", quality = 90) {
    const clampedQuality = Math.min(Math.max(Math.round(quality), 1), 100);
    if (format === "webp") {
        return sharp(pngBuffer).webp({ quality: clampedQuality, effort: 4 }).toBuffer();
    }
    if (format === "jpeg") {
        return sharp(pngBuffer).jpeg({ quality: clampedQuality, mozjpeg: true }).toBuffer();
    }
    if (clampedQuality >= 100) {
        return pngBuffer;
    }
    return sharp(pngBuffer).png({ compressionLevel: 6, quality: clampedQuality }).toBuffer();
}
export class ViewerBrowserPool {
    browserPromise = null;
    async getBrowser() {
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
                        this.browserPromise = null;
                    }
                });
                return browser;
            })
                .catch((cause) => {
                if (this.browserPromise === pending) {
                    this.browserPromise = null;
                }
                throw cause;
            });
            this.browserPromise = pending;
        }
        return this.browserPromise;
    }
    async renderStory(options) {
        const width = options.width ?? 1280;
        const height = options.height ?? 800;
        const scale = options.scale ?? 2;
        const format = options.format ?? "png";
        const quality = options.quality ?? 90;
        const crop = options.crop ?? "viewport";
        const base = options.viewerUrl.replace(/\/+$/, "");
        const url = `${base}/story/${encodeURIComponent(options.storyId)}?theme=${options.theme}`;
        const browser = await this.getBrowser();
        const context = await browser.newContext({
            viewport: { width, height },
            deviceScaleFactor: scale,
            colorScheme: options.theme,
            reducedMotion: "reduce"
        });
        const consoleErrors = [];
        const pageErrors = [];
        try {
            const page = await context.newPage();
            page.on("console", (message) => {
                if (message.type() === "error") {
                    consoleErrors.push(message.text());
                }
            });
            page.on("pageerror", (error) => {
                pageErrors.push(error.message);
            });
            await page.goto(url, { waitUntil: "networkidle" });
            await page.waitForFunction(() => {
                const state = window.__BENCH_STATE__;
                return state?.status === "ready" || state?.status === "error";
            }, null, { timeout: 15_000 });
            await page.evaluate(() => document.fonts.ready);
            const viewerState = await page.evaluate(() => {
                const state = window.__BENCH_STATE__;
                return {
                    status: state?.status ?? "error",
                    error: state?.error
                };
            });
            const metrics = await page.evaluate(({ vw, vh }) => {
                const doc = document.documentElement;
                return {
                    viewportWidth: vw,
                    viewportHeight: vh,
                    scrollWidth: doc.scrollWidth,
                    scrollHeight: doc.scrollHeight,
                    overflowX: doc.scrollWidth > vw,
                    overflowY: doc.scrollHeight > vh
                };
            }, { vw: width, vh: height });
            const pinIssues = await checkSpeccerPins(page);
            const clippedContent = await findClippedContent(page);
            const ok = viewerState.status === "ready" &&
                consoleErrors.length === 0 &&
                pageErrors.length === 0 &&
                pinIssues.length === 0 &&
                clippedContent.length === 0;
            const result = {
                storyId: options.storyId,
                theme: options.theme,
                url,
                ok,
                consoleErrors,
                pageErrors,
                metrics,
                scale,
                pinIssues,
                clippedContent
            };
            if (viewerState.error) {
                result.runtimeError = viewerState.error;
            }
            if (options.includeScreenshot) {
                const rootLocator = page.locator("[data-bench-story-root]");
                const rawPng = crop === "component" && (await rootLocator.count()) > 0
                    ? await rootLocator.first().screenshot({ type: "png" })
                    : await page.screenshot({ type: "png", fullPage: false });
                const encoded = await encodeScreenshotBuffer(rawPng, format, quality);
                result.screenshotBase64 = encoded.toString("base64");
                result.screenshotFormat = format;
                result.screenshotMimeType = screenshotMimeTypeFor(format);
            }
            if (options.includeAria) {
                result.ariaSnapshot = await page.locator("body").ariaSnapshot();
            }
            if (options.includeA11y) {
                const axePath = require.resolve("axe-core");
                await page.addScriptTag({ path: axePath });
                result.a11yViolations = await page.evaluate(async () => {
                    const report = await window.axe?.run();
                    if (!report) {
                        return [];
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
                    }));
                });
            }
            return result;
        }
        finally {
            await context.close();
        }
    }
    async close() {
        const pending = this.browserPromise;
        if (!pending) {
            return;
        }
        this.browserPromise = null;
        try {
            const browser = await pending;
            await browser.close();
        }
        catch {
            // Browser launch already failed; nothing to close.
        }
    }
}
//# sourceMappingURL=browser.js.map