const spanPrefix = /^\.([wh])=([+-]?\d+)(?:\s+|$)/

function readCell(cell, fail) {
  let content = cell.inline.content.trim()
  const dimensions = {}
  let prefix = content.match(spanPrefix)
  while (prefix) {
    const [, axis, rawSize] = prefix
    const size = Number(rawSize)
    if (dimensions[axis] !== undefined || !Number.isSafeInteger(size) || size < 1) {
      fail(`合并尺寸无效（${prefix[0].trim()}）`)
    }
    dimensions[axis] = size
    content = content.slice(prefix[0].length)
    prefix = content.match(spanPrefix)
  }
  const explicit = Object.keys(dimensions).length > 0
  const marker = !explicit && (content === '<' || content === '^') ? content : null
  return { content, marker, explicit, width: dimensions.w ?? 1, height: dimensions.h ?? 1 }
}

function mergeTable(tokens, start, end, env) {
  const rows = []
  for (let index = start; index < end; index++) {
    const token = tokens[index]
    if (token.type === 'tr_open') rows.push([])
    if (token.type === 'td_open' || token.type === 'th_open') {
      rows.at(-1).push({ index, open: token, inline: tokens[index + 1] })
    }
  }

  const width = rows[0].length
  const owners = rows.map(() => Array(width).fill(null))
  let crossesHeader = false
  for (const [row, cells] of rows.entries()) {
    for (const [col, cell] of cells.entries()) {
      const fail = message => {
        const line = tokens[start].map[0] + (env.lineOffset ?? 0) + 1
        throw new Error(`第 ${line} 行的表格（第 ${row + 1} 行，第 ${col + 1} 列）${message}`)
      }
      const spec = readCell(cell, fail)
      const occupied = owners[row][col]
      const neighbor = spec.marker === '<' ? owners[row][col - 1] : owners[row - 1]?.[col]

      if (occupied || spec.marker) {
        const owner = spec.marker ? neighbor : occupied
        if (!owner || (occupied && (owner !== occupied || (!spec.marker && (spec.content || spec.explicit))))) {
          fail('合并标记没有有效目标，或覆盖了已有内容')
        }
        owners[row][col] = owner
        if (!occupied) {
          owner.count++
          owner.lastRow = Math.max(owner.lastRow, row)
          owner.lastCol = Math.max(owner.lastCol, col)
          owner.firstCol = Math.min(owner.firstCol, col)
        }
        cell.covered = true
        continue
      }

      if (row + spec.height > rows.length || col + spec.width > width) fail('合并尺寸超出了表格范围')
      const owner = {
        row, col, firstCol: col,
        lastRow: row + spec.height - 1,
        lastCol: col + spec.width - 1,
        count: spec.height * spec.width,
        fail,
      }
      for (let y = row; y <= owner.lastRow; y++) {
        for (let x = col; x <= owner.lastCol; x++) {
          if (owners[y][x]) fail('合并区域重叠')
          owners[y][x] = owner
        }
      }
      cell.inline.content = spec.content
    }
  }

  for (const [row, cells] of rows.entries()) {
    for (const [col, cell] of cells.entries()) {
      if (cell.covered) continue
      const owner = owners[row][col]
      const rowspan = owner.lastRow - row + 1
      const colspan = owner.lastCol - col + 1
      if (owner.firstCol !== col || owner.count !== rowspan * colspan) owner.fail('合并区域必须为矩形')
      if (rowspan > 1) cell.open.attrSet('rowspan', String(rowspan))
      if (colspan > 1) cell.open.attrSet('colspan', String(colspan))
      if (row === 0) {
        cell.open.attrSet('scope', 'col')
        crossesHeader ||= rowspan > 1
      }
    }
  }

  // HTML cells can only span rows within a single row group.
  const omitted = new Set(rows.flat().filter(cell => cell.covered).flatMap(cell => [cell.index, cell.index + 1, cell.index + 2]))
  return tokens.slice(start, end).filter((token, index) => {
    return !omitted.has(start + index) && !(crossesHeader && /^(thead|tbody)_/.test(token.type))
  })
}

export function tableSpans(md) {
  md.core.ruler.before('inline', 'table_spans', state => {
    const { tokens } = state
    const result = []
    for (let index = 0; index < tokens.length; index++) {
      if (tokens[index].type !== 'table_open') {
        result.push(tokens[index])
        continue
      }
      let end = index + 1
      while (tokens[end].type !== 'table_close') end++
      result.push(...mergeTable(tokens, index, end + 1, state.env))
      index = end
    }
    state.tokens = result
  })
  md.renderer.rules.table_open = () => '<div class="table-scroll" tabindex="0" role="region" aria-label="表格"><table>\n'
  md.renderer.rules.table_close = () => '</table></div>\n'
}
