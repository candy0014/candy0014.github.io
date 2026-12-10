import MarkdownIt from 'markdown-it'
import { tex } from '@mdit/plugin-tex'
import { renderToString } from 'katex'
import { escapeHtml, withBase } from './html.mjs'
import { tableSpans } from './table-spans.mjs'
import { renderCodeBlock } from './highlight.mjs'

const md = new MarkdownIt({ html: true, linkify: true })
  .use(tableSpans)
  .use(tex, {
    render(source, displayMode, env) {
      const options = { displayMode, strict: 'ignore', throwOnError: true }
      const html = renderToString(source, options)
      env.needsKatex = true
      return displayMode ? `<div class="math-display">${html}</div>\n` : html
    },
  })
const boxStart = /^:::\s+box\s+(always|open|closed)(?:\s+(.+))?$/

md.block.ruler.before('fence', 'textbox', (state, line, endLine, silent) => {
  if (state.sCount[line] - state.blkIndent >= 4) return false
  const text = state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]).trimEnd()
  const opening = text.match(boxStart)
  if (!opening && text !== ':::') return false
  if (silent) return true

  const token = state.push(opening ? 'textbox_open' : 'textbox_close', '', 0)
  token.map = [line, line + 1]
  token.meta = opening ? { mode: opening[1], title: opening[2] ?? '说明' } : {}
  state.line = line + 1
  return true
}, { alt: ['paragraph', 'reference', 'blockquote', 'list', 'table'] })

md.core.ruler.before('inline', 'match_textboxes', ({ tokens, env }) => {
  const open = []
  function unclosed(token) {
    throw new Error(`第 ${token.map[0] + (env.lineOffset ?? 0) + 1} 行的文本框缺少结束标记 :::`)
  }
  for (const token of tokens) {
    const active = open.at(-1)
    if (active && token.level < active.level) unclosed(active)
    if (token.type === 'textbox_open') open.push(token)
    if (token.type === 'textbox_close' && active?.level === token.level) token.meta = open.pop().meta
  }
  if (open.length) unclosed(open.at(-1))
})

md.renderer.rules.textbox_open = (tokens, index) => {
  const { mode, title } = tokens[index].meta
  const safeTitle = escapeHtml(title)
  return mode === 'always'
    ? `<div class="textbox"><div class="textbox-title">${safeTitle}</div>\n`
    : `<details class="textbox"${mode === 'open' ? ' open' : ''}><summary>${safeTitle}</summary>\n`
}
md.renderer.rules.textbox_close = (tokens, index) => {
  const { mode } = tokens[index].meta
  if (!mode) return '<p>:::</p>\n'
  return mode === 'always' ? '</div>\n' : '</details>\n'
}

md.renderer.rules.fence = (tokens, index) => renderCodeBlock(tokens[index].content, tokens[index].info)
md.renderer.rules.code_block = (tokens, index) => renderCodeBlock(tokens[index].content, '')

function plainText(tokens) {
  return tokens.map(token => {
    if (token.type === 'image') return plainText(token.children ?? [])
    if (token.type === 'text' || token.type === 'code_inline' || token.type === 'math_inline') return token.content
    if (token.type === 'softbreak' || token.type === 'hardbreak') return ' '
    return ''
  }).join('')
}

function readingMinutes(tokens) {
  let units = 0
  const countText = text => {
    const cjk = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0
    const words = text.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, ' ').trim().split(/\s+/).filter(Boolean).length
    return cjk + words
  }
  for (const token of tokens) {
    if (token.type === 'inline') units += countText(plainText(token.children))
    else if (token.type === 'fence' || token.type === 'code_block') units += Math.ceil(token.content.split('\n').length * 6)
  }
  return Math.max(1, Math.round(units / 320))
}

function searchableText(tokens) {
  return tokens.map(token => {
    if (token.type === 'inline') return plainText(token.children)
    if (token.type === 'textbox_open') return token.meta.title
    if (token.type === 'fence' || token.type === 'code_block') return token.content
    if (token.type === 'math_block') return token.content
    return ''
  }).filter(Boolean).join('\n')
}

function addHeading(token, inline, headings, used) {
  const title = plainText(inline.children).trim() || '小节'
  const slug = title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'section'
  let id = slug
  for (let suffix = 2; used.has(id); suffix++) id = `${slug}-${suffix}`
  used.add(id)
  token.attrSet('id', id)
  headings.push({ title, id, level: Number(token.tag.slice(1)) })
}

function rewriteLink(token, attribute, base) {
  const value = token.attrGet(attribute)
  if (value?.startsWith('/') && !value.startsWith('//')) token.attrSet(attribute, withBase(base, value))
}

export async function renderMarkdown(source, { base = '', lineOffset = 0, optimizeImage, outline = true, breaks = false } = {}) {
  const env = { lineOffset }
  const tokens = md.parse(source, env)
  const headings = []
  const hasOutline = outline && tokens.some(token => token.type === 'heading_open')
  const usedIds = new Set(['page-top', 'main', 'article-title'])
  for (const [index, token] of tokens.entries()) {
    if (hasOutline && token.type === 'heading_open') addHeading(token, tokens[index + 1], headings, usedIds)
    for (const child of token.children ?? []) {
      if (child.type === 'link_open') rewriteLink(child, 'href', base)
      if (child.type === 'image') {
        rewriteLink(child, 'src', base)
        child.attrSet('loading', 'lazy')
        child.attrSet('decoding', 'async')
        const original = child.attrGet('src')
        const mediaUrl = original?.startsWith(`${base}/media/`) ? original.slice(base.length) : null
        const attributes = mediaUrl && await optimizeImage?.(mediaUrl, hasOutline)
        for (const [name, value] of Object.entries(attributes || {})) child.attrSet(name, String(value))
      }
    }
  }
  const html = md.renderer.render(tokens, { ...md.options, breaks }, env)
  return { html, headings, needsKatex: Boolean(env.needsKatex), searchText: searchableText(tokens), readingMinutes: readingMinutes(tokens) }
}

export async function renderArticle(post, { base = '', optimizeImage } = {}) {
  const body = await renderMarkdown(post.source, { base, lineOffset: post.lineOffset, optimizeImage })
  let needsKatex = body.needsKatex
  const logs = []
  for (const entry of post.logs) {
    try {
      const rendered = await renderMarkdown(entry.text, { base, outline: false, breaks: true })
      logs.push({ ...entry, html: rendered.html })
      needsKatex ||= rendered.needsKatex
    } catch (error) {
      throw new Error(`文章日志（${entry.date}）${error.message}`, { cause: error })
    }
  }
  return { ...body, logs, needsKatex }
}
