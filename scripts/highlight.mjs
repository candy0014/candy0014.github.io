import { escapeHtml } from './html.mjs'

const langAliases = {
  cpp: 'cpp', 'c++': 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', h: 'c', c: 'c',
  js: 'js', javascript: 'js', mjs: 'js', cjs: 'js', ts: 'js', typescript: 'js',
  py: 'py', python: 'py',
  sh: 'sh', bash: 'sh', zsh: 'sh', shell: 'sh',
  md: 'md', markdown: 'md',
  yaml: 'yaml', yml: 'yaml',
  json: 'json',
  css: 'css',
  html: 'html', xml: 'html', svg: 'html',
}

const keywords = {
  cpp: new Set([
    'alignas', 'alignof', 'and', 'and_eq', 'asm', 'auto', 'bitand', 'bitor', 'bool', 'break',
    'case', 'catch', 'char', 'char8_t', 'char16_t', 'char32_t', 'class', 'compl', 'concept',
    'const', 'consteval', 'constexpr', 'constinit', 'const_cast', 'continue', 'co_await',
    'co_return', 'co_yield', 'decltype', 'default', 'delete', 'do', 'double', 'dynamic_cast',
    'else', 'enum', 'explicit', 'export', 'extern', 'false', 'float', 'for', 'friend', 'goto',
    'if', 'inline', 'int', 'long', 'mutable', 'namespace', 'new', 'noexcept', 'not', 'not_eq',
    'nullptr', 'operator', 'or', 'or_eq', 'private', 'protected', 'public', 'register',
    'reinterpret_cast', 'requires', 'return', 'short', 'signed', 'sizeof', 'static',
    'static_assert', 'static_cast', 'struct', 'switch', 'template', 'this', 'thread_local',
    'throw', 'true', 'try', 'typedef', 'typeid', 'typename', 'union', 'unsigned', 'using',
    'virtual', 'void', 'volatile', 'wchar_t', 'while', 'xor', 'xor_eq',
    'int8_t', 'int16_t', 'int32_t', 'int64_t', 'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t',
    'size_t', 'll', 'ull', 'std', 'vector', 'string', 'pair', 'map', 'set', 'queue', 'stack',
    'deque', 'array', 'tuple', 'bitset', 'cin', 'cout', 'endl', 'printf', 'scanf', 'define',
  ]),
  c: new Set([
    'auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double', 'else',
    'enum', 'extern', 'float', 'for', 'goto', 'if', 'inline', 'int', 'long', 'register',
    'restrict', 'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'switch', 'typedef',
    'union', 'unsigned', 'void', 'volatile', 'while', 'size_t', 'printf', 'scanf', 'NULL',
  ]),
  js: new Set([
    'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
    'default', 'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for',
    'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'of', 'return',
    'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined',
    'var', 'void', 'while', 'with', 'yield', 'from', 'as', 'type', 'interface',
  ]),
  py: new Set([
    'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
    'elif', 'else', 'except', 'False', 'finally', 'for', 'from', 'global', 'if', 'import',
    'in', 'is', 'lambda', 'None', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return',
    'True', 'try', 'while', 'with', 'yield',
  ]),
  sh: new Set([
    'if', 'then', 'elif', 'else', 'fi', 'case', 'esac', 'for', 'select', 'while', 'until',
    'do', 'done', 'in', 'function', 'time', 'export', 'local', 'readonly', 'return', 'exit',
    'true', 'false', 'npm', 'npx', 'node', 'git', 'cd', 'ls', 'echo', 'cat', 'mkdir', 'rm',
  ]),
  css: new Set([
    'important', 'media', 'supports', 'keyframes', 'import', 'from', 'to', 'inherit',
    'initial', 'unset', 'none', 'auto', 'block', 'inline', 'flex', 'grid', 'solid',
  ]),
}

const span = (cls, text) => `<span class="tok-${cls}">${escapeHtml(text)}</span>`

function highlightLineWithRules(line, rules) {
  let out = ''
  let pos = 0
  while (pos < line.length) {
    let best = null
    for (const [cls, regex] of rules) {
      regex.lastIndex = pos
      const m = regex.exec(line)
      if (m && (!best || m.index < best.index)) {
        best = { cls, index: m.index, text: m[0] }
        if (m.index === pos) break
      }
    }
    if (!best) {
      out += escapeHtml(line.slice(pos))
      break
    }
    if (best.index > pos) out += escapeHtml(line.slice(pos, best.index))
    out += best.cls ? span(best.cls, best.text) : escapeHtml(best.text)
    pos = best.index + best.text.length
  }
  return out
}

function highlightCodeGeneric(code, lang) {
  const kw = keywords[lang]
  if (!kw && lang !== 'json' && lang !== 'yaml' && lang !== 'md' && lang !== 'html') {
    return code.split('\n').map(escapeHtml)
  }
  if (lang === 'md') {
    return code.split('\n').map(line => {
      if (/^#{1,6}\s/.test(line)) return span('keyword', line)
      if (/^```/.test(line) || /^:::/.test(line)) return span('meta', line)
      if (/^>/.test(line)) return span('comment', line)
      return highlightLineWithRules(line, [
        ['string', /`[^`]+`/g],
        ['keyword', /\*\*[^*]+\*\*|__[^_]+__/g],
        ['number', /^\s*(?:[-*+]|\d+\.)\s+/g],
      ])
    })
  }
  if (lang === 'yaml') {
    return code.split('\n').map(line => {
      if (/^\s*#/.test(line)) return span('comment', line)
      if (/^---\s*$/.test(line)) return span('meta', line)
      const kv = line.match(/^(\s*)([\w.-]+)(\s*:\s*)(.*)$/)
      if (kv) {
        const val = kv[4]
        const hlVal = /^['"]/.test(val) ? span('string', val)
          : /^(?:true|false|null|~)$/i.test(val) ? span('keyword', val)
          : /^-?\d+(?:\.\d+)?$/.test(val) ? span('number', val)
          : escapeHtml(val)
        return `${escapeHtml(kv[1])}${span('attr', kv[2])}${escapeHtml(kv[3])}${hlVal}`
      }
      return escapeHtml(line)
    })
  }
  if (lang === 'json') {
    return code.split('\n').map(line => highlightLineWithRules(line, [
      ['attr', /"(?:\\.|[^"\\])*"(?=\s*:)/g],
      ['string', /"(?:\\.|[^"\\])*"/g],
      ['number', /-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g],
      ['keyword', /\b(?:true|false|null)\b/g],
    ]))
  }
  if (lang === 'html') {
    return code.split('\n').map(line => highlightLineWithRules(line, [
      ['comment', /<!--.*?-->/g],
      ['string', /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g],
      ['keyword', /<\/?[\w:-]+|\/?\s*>/g],
      ['attr', /\b[\w:-]+(?==)/g],
    ]))
  }

  const hasHashComment = lang === 'py' || lang === 'sh'
  const hasBlockComment = lang === 'cpp' || lang === 'c' || lang === 'js' || lang === 'css'
  const lines = code.split('\n')
  let inBlockComment = false
  return lines.map(line => {
    let out = ''
    let i = 0
    if (hasBlockComment && inBlockComment) {
      const end = line.indexOf('*/')
      if (end === -1) return span('comment', line)
      out += span('comment', line.slice(0, end + 2))
      i = end + 2
      inBlockComment = false
    }
    if ((lang === 'cpp' || lang === 'c') && i === 0 && /^\s*#/.test(line)) {
      const commentIdx = line.indexOf('//')
      if (commentIdx >= 0) {
        return span('meta', line.slice(0, commentIdx)) + span('comment', line.slice(commentIdx))
      }
      return span('meta', line)
    }
    while (i < line.length) {
      const ch = line[i]
      if (hasBlockComment && ch === '/' && line[i + 1] === '/') {
        out += span('comment', line.slice(i))
        break
      }
      if (hasHashComment && ch === '#') {
        out += span('comment', line.slice(i))
        break
      }
      if (hasBlockComment && ch === '/' && line[i + 1] === '*') {
        const end = line.indexOf('*/', i + 2)
        if (end === -1) {
          out += span('comment', line.slice(i))
          inBlockComment = true
          break
        }
        out += span('comment', line.slice(i, end + 2))
        i = end + 2
        continue
      }
      if (ch === '"' || ch === "'" || (lang === 'js' && ch === '`')) {
        let j = i + 1
        while (j < line.length) {
          if (line[j] === '\\') j += 2
          else if (line[j] === ch) { j++; break }
          else j++
        }
        out += span('string', line.slice(i, j))
        i = j
        continue
      }
      if (/[0-9]/.test(ch) && (i === 0 || !/[\w$]/.test(line[i - 1]))) {
        const m = line.slice(i).match(/^(?:0x[0-9a-fA-F']+|0b[01']+|[0-9][0-9']*(?:\.[0-9']*)?(?:[eE][+-]?[0-9]+)?[uUlLfF]*)/)
        if (m) {
          out += span('number', m[0])
          i += m[0].length
          continue
        }
      }
      if (/[A-Za-z_$]/.test(ch)) {
        const m = line.slice(i).match(/^[A-Za-z_$][\w$]*/)
        const word = m[0]
        if (kw.has(word)) out += span('keyword', word)
        else if (line[i + word.length] === '(') out += span('fn', word)
        else out += escapeHtml(word)
        i += word.length
        continue
      }
      out += escapeHtml(ch)
      i++
    }
    return out
  })
}

export function renderCodeBlock(content, info) {
  const rawLang = (info || '').trim().split(/\s+/)[0].toLowerCase()
  const lang = langAliases[rawLang] || rawLang
  const trimmed = content.endsWith('\n') ? content.slice(0, -1) : content
  const lines = highlightCodeGeneric(trimmed, lang)
  const langClass = rawLang ? ` class="language-${escapeHtml(rawLang)}"` : ''
  const body = lines.map((html, idx) => `<span class="code-line" data-line="${idx + 1}"><span class="code-line-content">${html}</span></span>`).join('')
  return `<div class="code-block"${rawLang ? ` data-lang="${escapeHtml(rawLang)}"` : ''}><pre><code${langClass}>${body}</code></pre></div>\n`
}

