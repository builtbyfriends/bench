import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import pixelmatch from "pixelmatch"
import { PNG } from "pngjs"

export type PixelDiffOptions = {
  threshold?: number
  includeAA?: boolean
}

export type PngDiffResult = {
  identical: boolean
  width: number
  height: number
  beforeWidth: number
  beforeHeight: number
  afterWidth: number
  afterHeight: number
  diffPixels: number
  totalPixels: number
  diffRatio: number
  diffPng?: Buffer
}

export type VisualDiffStatus = "changed" | "unchanged" | "added" | "removed"

export type VisualDiffEntry = {
  key: string
  storyId: string
  theme: string
  status: VisualDiffStatus
  diffPixels: number
  totalPixels: number
  diffRatio: number
  width?: number
  height?: number
  beforePath?: string
  afterPath?: string
  diffPath?: string
}

export type PixelDiffReport = {
  generatedAt: string
  durationMs: number
  totalChecked: number
  changedCount: number
  addedCount: number
  removedCount: number
  unchangedCount: number
  entries: ReadonlyArray<VisualDiffEntry>
}

function padImageData(png: PNG, targetWidth: number, targetHeight: number): Uint8Array {
  if (png.width === targetWidth && png.height === targetHeight) {
    return new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.byteLength)
  }
  const padded = new Uint8Array(targetWidth * targetHeight * 4)
  for (let y = 0; y < png.height; y += 1) {
    const srcStart = y * png.width * 4
    const srcEnd = srcStart + png.width * 4
    const dstStart = y * targetWidth * 4
    padded.set(png.data.subarray(srcStart, srcEnd), dstStart)
  }
  return padded
}

function readPngDimensions(png: Buffer): { width: number; height: number } | null {
  // Standard PNG signature (8 bytes) + IHDR length/type (8 bytes) + width (4 bytes) + height (4 bytes).
  if (png.length >= 24 && png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47) {
    return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
  }
  return null
}

export function diffPngBuffers(
  beforePng: Buffer,
  afterPng: Buffer,
  options: PixelDiffOptions = {}
): PngDiffResult {
  if (Buffer.compare(beforePng, afterPng) === 0) {
    const dims = readPngDimensions(beforePng) ?? PNG.sync.read(beforePng)
    const totalPixels = dims.width * dims.height
    return {
      identical: true,
      width: dims.width,
      height: dims.height,
      beforeWidth: dims.width,
      beforeHeight: dims.height,
      afterWidth: dims.width,
      afterHeight: dims.height,
      diffPixels: 0,
      totalPixels,
      diffRatio: 0
    }
  }

  const before = PNG.sync.read(beforePng)
  const after = PNG.sync.read(afterPng)
  const width = Math.max(before.width, after.width)
  const height = Math.max(before.height, after.height)
  const totalPixels = width * height

  const beforeData = padImageData(before, width, height)
  const afterData = padImageData(after, width, height)
  const diff = new PNG({ width, height })

  const diffPixels = pixelmatch(beforeData, afterData, diff.data, width, height, {
    threshold: options.threshold ?? 0.1,
    includeAA: options.includeAA ?? false,
    alpha: 0.15,
    diffColor: [239, 68, 68],
    diffColorAlt: [59, 130, 246]
  })

  const diffRatio = totalPixels > 0 ? Number((diffPixels / totalPixels).toFixed(6)) : 0

  const result: PngDiffResult = {
    identical: diffPixels === 0,
    width,
    height,
    beforeWidth: before.width,
    beforeHeight: before.height,
    afterWidth: after.width,
    afterHeight: after.height,
    diffPixels,
    totalPixels,
    diffRatio
  }
  if (diffPixels > 0) {
    result.diffPng = PNG.sync.write(diff)
  }
  return result
}

type ShotKey = {
  key: string
  storyId: string
  theme: "light" | "dark"
}

function parseShotKey(fileName: string): ShotKey {
  const stem = basename(fileName, ".png")
  const dotIdx = stem.lastIndexOf(".")
  if (dotIdx !== -1) {
    const maybeTheme = stem.slice(dotIdx + 1)
    if (maybeTheme === "light" || maybeTheme === "dark") {
      return { key: stem, storyId: stem.slice(0, dotIdx), theme: maybeTheme }
    }
  }
  return { key: stem, storyId: stem, theme: "light" }
}

function listPngFiles(dir: string): Map<string, string> {
  const files = new Map<string, string>()
  if (!existsSync(dir)) {
    return files
  }
  for (const name of readdirSync(dir)) {
    if (name.endsWith(".png")) {
      files.set(name, resolve(dir, name))
    }
  }
  return files
}

export function compareShotDirectories(
  beforeDir: string,
  afterDir: string,
  outDir: string,
  options: PixelDiffOptions = {}
): PixelDiffReport {
  const started = performance.now()
  const beforeFiles = listPngFiles(beforeDir)
  const afterFiles = listPngFiles(afterDir)
  const allNames = [...new Set([...beforeFiles.keys(), ...afterFiles.keys()])].toSorted()

  const resolvedOut = resolve(outDir)
  mkdirSync(resolvedOut, { recursive: true })

  const entries: Array<VisualDiffEntry> = []

  for (const fileName of allNames) {
    const { key, storyId, theme } = parseShotKey(fileName)
    const beforePath = beforeFiles.get(fileName)
    const afterPath = afterFiles.get(fileName)

    if (!beforePath && afterPath) {
      entries.push({
        key,
        storyId,
        theme,
        status: "added",
        diffPixels: 0,
        totalPixels: 0,
        diffRatio: 1,
        afterPath
      })
      continue
    }

    if (beforePath && !afterPath) {
      entries.push({
        key,
        storyId,
        theme,
        status: "removed",
        diffPixels: 0,
        totalPixels: 0,
        diffRatio: 1,
        beforePath
      })
      continue
    }

    if (!beforePath || !afterPath) {
      continue
    }

    const result = diffPngBuffers(readFileSync(beforePath), readFileSync(afterPath), options)
    const entry: VisualDiffEntry = {
      key,
      storyId,
      theme,
      status: result.identical ? "unchanged" : "changed",
      diffPixels: result.diffPixels,
      totalPixels: result.totalPixels,
      diffRatio: result.diffRatio,
      width: result.width,
      height: result.height,
      beforePath,
      afterPath
    }

    if (result.diffPng) {
      const diffPath = join(resolvedOut, `${key}.diff.png`)
      writeFileSync(diffPath, result.diffPng)
      entry.diffPath = diffPath
    }

    entries.push(entry)
  }

  entries.sort((a, b) => b.diffRatio - a.diffRatio || a.key.localeCompare(b.key))

  return {
    generatedAt: new Date().toISOString(),
    durationMs: Math.round(performance.now() - started),
    totalChecked: entries.length,
    changedCount: entries.filter((item) => item.status === "changed").length,
    addedCount: entries.filter((item) => item.status === "added").length,
    removedCount: entries.filter((item) => item.status === "removed").length,
    unchangedCount: entries.filter((item) => item.status === "unchanged").length,
    entries
  }
}

/** Native SIMD (sharp) + parallel directory diff for `bench pixel-diff`. */
export async function compareShotDirectoriesAsync(
  beforeDir: string,
  afterDir: string,
  outDir: string,
  options: PixelDiffOptions = {}
): Promise<PixelDiffReport> {
  const started = performance.now()
  const beforeFiles = listPngFiles(beforeDir)
  const afterFiles = listPngFiles(afterDir)
  const allNames = [...new Set([...beforeFiles.keys(), ...afterFiles.keys()])].toSorted()

  const resolvedOut = resolve(outDir)
  mkdirSync(resolvedOut, { recursive: true })
  const { default: sharp } = await import("sharp")

  const entries = (
    await Promise.all(
      allNames.map(async (fileName): Promise<VisualDiffEntry | null> => {
        const { key, storyId, theme } = parseShotKey(fileName)
        const beforePath = beforeFiles.get(fileName)
        const afterPath = afterFiles.get(fileName)

        if (!beforePath && afterPath) {
          return { key, storyId, theme, status: "added", diffPixels: 0, totalPixels: 0, diffRatio: 1, afterPath }
        }
        if (beforePath && !afterPath) {
          return { key, storyId, theme, status: "removed", diffPixels: 0, totalPixels: 0, diffRatio: 1, beforePath }
        }
        if (!beforePath || !afterPath) {
          return null
        }

        const beforeBuf = readFileSync(beforePath)
        const afterBuf = readFileSync(afterPath)
        if (Buffer.compare(beforeBuf, afterBuf) === 0) {
          const dims = readPngDimensions(beforeBuf) ?? PNG.sync.read(beforeBuf)
          return {
            key,
            storyId,
            theme,
            status: "unchanged",
            diffPixels: 0,
            totalPixels: dims.width * dims.height,
            diffRatio: 0,
            width: dims.width,
            height: dims.height,
            beforePath,
            afterPath
          }
        }

        const [beforeRaw, afterRaw] = await Promise.all([
          sharp(beforeBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
          sharp(afterBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
        ])
        const width = Math.max(beforeRaw.info.width, afterRaw.info.width)
        const height = Math.max(beforeRaw.info.height, afterRaw.info.height)
        const padRaw = (data: Buffer, w: number, h: number): Uint8Array => {
          if (w === width && h === height) {
            return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          }
          const padded = new Uint8Array(width * height * 4)
          for (let y = 0; y < h; y += 1) {
            padded.set(data.subarray(y * w * 4, (y + 1) * w * 4), y * width * 4)
          }
          return padded
        }
        const diffData = new Uint8Array(width * height * 4)
        const diffPixels = pixelmatch(
          padRaw(beforeRaw.data, beforeRaw.info.width, beforeRaw.info.height),
          padRaw(afterRaw.data, afterRaw.info.width, afterRaw.info.height),
          diffData,
          width,
          height,
          { threshold: options.threshold ?? 0.1, includeAA: options.includeAA ?? false }
        )
        const totalPixels = width * height
        const diffRatio = totalPixels > 0 ? diffPixels / totalPixels : 0
        const entry: VisualDiffEntry = {
          key,
          storyId,
          theme,
          status: diffPixels === 0 ? "unchanged" : "changed",
          diffPixels,
          totalPixels,
          diffRatio,
          width,
          height,
          beforePath,
          afterPath
        }
        if (diffPixels > 0) {
          const diffPath = join(resolvedOut, `${key}.diff.png`)
          const encoded = await sharp(diffData, { raw: { width, height, channels: 4 } }).png().toBuffer()
          writeFileSync(diffPath, encoded)
          entry.diffPath = diffPath
        }
        return entry
      })
    )
  ).filter((entry): entry is VisualDiffEntry => entry !== null)

  entries.sort((a, b) => b.diffRatio - a.diffRatio || a.key.localeCompare(b.key))

  return {
    generatedAt: new Date().toISOString(),
    durationMs: Math.round(performance.now() - started),
    totalChecked: entries.length,
    changedCount: entries.filter((item) => item.status === "changed").length,
    addedCount: entries.filter((item) => item.status === "added").length,
    removedCount: entries.filter((item) => item.status === "removed").length,
    unchangedCount: entries.filter((item) => item.status === "unchanged").length,
    entries
  }
}
