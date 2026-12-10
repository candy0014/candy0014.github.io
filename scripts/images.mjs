import { createHash, randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'
import sharp from 'sharp'

const raster = new Set(['.avif', '.gif', '.jpeg', '.jpg', '.png', '.webp'])
const widths = [480, 800, 1200, 1600]
const withOutline = '(max-width: 850px) calc(100vw - 268px), min(calc(100vw - 346px), 784px)'
const withoutOutline = 'min(calc(100vw - 64px), 784px)'

export function createImageOptimizer(publicDir, output, cache, assetUrl) {
  const processed = new Map()

  async function renderVariant(image, width, key, quality) {
    const file = `${key}-${width}.webp`
    const cached = join(cache, file)
    try {
      return { width, file, bytes: (await stat(cached)).size, cached }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    const bytes = await image.clone().autoOrient().resize({ width }).webp({ quality }).toBuffer()
    await mkdir(cache, { recursive: true })
    const temporary = `${cached}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, bytes)
      await rename(temporary, cached)
    } finally {
      await rm(temporary, { force: true })
    }
    return { width, file, bytes: bytes.length, cached }
  }

  async function optimize(path) {
    const source = join(publicDir, path)
    const inside = relative(publicDir, source)
    if (inside === '..' || inside.startsWith('../') || inside.startsWith('..\\')) return
    const input = await readFile(source).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!input) return
    const image = sharp(input, { animated: true })
    const info = await image.metadata()
    const { width, height } = info.autoOrient
    const imageHeight = info.pages > 1 ? info.pageHeight : height
    const attributes = { width, height: imageHeight }
    const quality = info.pages > 1 ? 75 : 82
    const key = createHash('sha256').update(`webp-${quality}-v1:${sharp.versions.vips}:`).update(input).digest('hex').slice(0, 20)
    const sizes = [...widths.filter(size => size < width), Math.min(width, widths.at(-1))]
    const candidates = await Promise.all(sizes.map(size => renderVariant(image, size, key, quality)))
    const variants = candidates.filter(candidate => candidate.bytes < input.length)
    if (!variants.length) return attributes
    const largest = variants.at(-1)
    const folder = join(output, 'assets', 'images')
    await mkdir(folder, { recursive: true })
    await Promise.all(variants.map(variant => copyFile(variant.cached, join(folder, variant.file))))
    return {
      ...attributes,
      src: assetUrl(`assets/images/${largest.file}`),
      ...(variants.length > 1 && { srcset: variants.map(variant => `${assetUrl(`assets/images/${variant.file}`)} ${variant.width}w`).join(', ') }),
    }
  }

  return async (url, hasOutline) => {
    if (!url?.startsWith('/media/') || /[?#]/.test(url)) return
    const path = decodeURIComponent(url)
    if (!raster.has(extname(path).toLowerCase())) return
    if (!processed.has(path)) processed.set(path, optimize(path))
    const attributes = await processed.get(path)
    if (!attributes?.srcset) return attributes
    return { ...attributes, sizes: `auto, (max-width: 680px) calc(100vw - 36px), ${hasOutline ? withOutline : withoutOutline}` }
  }
}
