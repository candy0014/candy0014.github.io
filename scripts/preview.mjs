import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readdir, readFile, stat } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = join(root, 'dist')
const base = (process.env.BLOG_BASE_PATH ?? '').replace(/\/+$/, '')
const port = Number(process.env.BLOG_PORT ?? 4173)
const watching = process.argv.includes('--watch')
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.avif': 'image/avif', '.gif': 'image/gif', '.woff2': 'font/woff2',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
}

function rebuild() {
  const child = spawn(process.execPath, ['scripts/build.mjs'], { cwd: root, stdio: 'inherit' })
  return new Promise(resolve => {
    child.once('error', error => {
      console.error(error.message)
      resolve(false)
    })
    child.once('exit', code => resolve(code === 0))
  })
}

async function sourceSnapshot() {
  const folders = await Promise.all(['content', 'public'].map(folder => readdir(join(root, folder), { recursive: true, withFileTypes: true })))
  const paths = [join(root, 'site.config.mjs')]
  for (const entry of folders.flat()) {
    if (entry.isFile() || entry.isSymbolicLink()) paths.push(join(entry.parentPath, entry.name))
  }
  paths.sort()
  const files = await Promise.all(paths.map(async path => {
    try {
      const { mtimeNs, ctimeNs, ino, size } = await stat(path, { bigint: true })
      return [path, `${mtimeNs}:${ctimeNs}:${ino}:${size}`]
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      return [path, null]
    }
  }))
  return JSON.stringify(files)
}

let build = Promise.resolve(true)
let checkTimer
if (watching) {
  let previous = await sourceSnapshot()
  let checking = false
  async function checkSources() {
    if (checking) return
    checking = true
    try {
      const current = await sourceSnapshot()
      if (current !== previous) {
        previous = current
        build = rebuild()
        await build
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.error(error.message)
    } finally {
      checking = false
    }
  }

  build = rebuild()
  if (!await build) console.error('修正构建错误后保存文件，预览会自动重试。')
  checkTimer = setInterval(checkSources, 350)
  checkTimer.unref()
} else {
  try {
    await stat(join(dist, 'index.html'))
  } catch {
    console.error('请先运行 npm run build，或使用 npm run dev 自动构建。')
    process.exit(1)
  }
}

const server = createServer(async (req, res) => {
  if (watching) {
    res.setHeader('Cache-Control', 'no-store')
    await build
  }
  const request = new URL(req.url, 'http://localhost')
  try {
    if (!request.pathname.startsWith(`${base}/`)) throw new Error('Unknown base path')
    let file = join(dist, decodeURIComponent(request.pathname.slice(base.length)))
    const path = relative(dist, file)
    if (path === '..' || path.startsWith('../')) throw new Error('Path outside dist')
    if ((await stat(file)).isDirectory()) {
      if (!request.pathname.endsWith('/')) {
        res.writeHead(308, { Location: `${request.pathname}/${request.search}` }).end()
        return
      }
      file = join(file, 'index.html')
    }
    const data = await readFile(file)
    const headers = { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream' }
    if (/^assets\/(?:images\/[\da-f]{20}-\d+\.webp|navigation\.[\da-f]{12}\.js)$/.test(relative(dist, file).replaceAll('\\', '/'))) {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable'
    }
    res.writeHead(200, headers)
    res.end(req.method === 'HEAD' ? undefined : data)
  } catch {
    const notFound = await readFile(join(dist, '404.html')).catch(() => null)
    res.writeHead(notFound ? 404 : 503, { 'Content-Type': notFound ? mime['.html'] : 'text/plain; charset=utf-8' })
    res.end(req.method === 'HEAD' ? undefined : notFound ?? '构建尚未成功，请查看终端中的构建日志。')
  }
})

server.on('error', error => {
  clearInterval(checkTimer)
  console.error(error.code === 'EADDRINUSE' ? `端口 ${port} 已被占用，请通过 BLOG_PORT 选择其他端口。` : error.message)
  process.exitCode = 1
})
server.on('close', () => clearInterval(checkTimer))
server.listen(port, '127.0.0.1', () => console.log(`预览地址 http://127.0.0.1:${server.address().port}${base}/`))
