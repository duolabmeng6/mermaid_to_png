// Used directly for the preview and serialized for the standalone HTML file.
// Keep it independent of imports and any module-level variables.
export function mountViewer(document) {
  const $ = id => document.getElementById(id)
  const chart = JSON.parse($('diagram').textContent)
  const { width, height, nodes, edges, starts, kind } = chart
  const view = $('viewport'), sheet = $('paper'), panel = document.querySelector('aside')
  document.title = $('name').textContent = chart.title
  sheet.style.width = width + 'px'
  sheet.style.height = height + 'px'
  const source = document.querySelector('meta[name="mermaid-studio-document"]')
  if (source) {
    $('save').hidden = false
    $('save').onclick = () => {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([Uint8Array.from(atob(source.content), c => c.charCodeAt(0))], {type:'application/json'}))
      link.download = chart.title + '.mermaid-studio.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    }
  }

  let scale = 1, x = 0, y = 0, drag, moved = false, overview = false
  function transform() {
    sheet.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')'
    sheet.style.setProperty('--ring', 2.5 / scale + 'px')
    $('percent').textContent = Math.round(scale * 100) + '%'
  }
  function setOverview(on) {
    if (overview === on) return
    overview = on
    $('fit').textContent = on ? '跟随步骤' : '查看全图'
  }
  function fit() {
    scale = Math.max(.002, Math.min(1.5, (view.clientWidth-32)/width, (view.clientHeight-88)/height))
    x = (view.clientWidth-width*scale)/2
    y = (view.clientHeight-height*scale-46)/2
    transform()
  }
  function zoom(ratio, cx = view.clientWidth/2, cy = view.clientHeight/2) {
    setOverview(false)
    const next = Math.max(.002, Math.min(8, scale*ratio))
    x = cx + (x-cx)*next/scale
    y = cy + (y-cy)*next/scale
    scale = next
    transform()
  }
  function locate(n) {
    if (!n) return
    // Frame the next choices above the zoom bar on narrow screens. A long return
    // edge can span the entire chart, so keep the current step readable first.
    if (walking && view.clientWidth <= 640 && children[selected].length) {
      let left = n.x, right = n.x+n.width, top = n.y, bottom = n.y+n.height
      for (const { to } of children[selected]) {
        const target = nodes[to]
        left = Math.min(left,target.x); right = Math.max(right,target.x+target.width)
        top = Math.min(top,target.y); bottom = Math.max(bottom,target.y+target.height)
      }
      const groupScale = Math.min((view.clientWidth-24)/(right-left),(view.clientHeight-72)/(bottom-top))
      if (groupScale >= .6) {
        scale = Math.min(Math.max(.95,scale),groupScale)
        x = (view.clientWidth-(left+right)*scale)/2
        y = (view.clientHeight-46-(top+bottom)*scale)/2
        transform()
        return
      }
    }
    const reasonable = Math.min((view.clientWidth-50)/n.width,(view.clientHeight-122)/n.height)
    scale = Math.max(.01, Math.min(Math.max(.95, scale),reasonable))
    const cx = (n.x+n.width/2)*scale, cy = (n.y+n.height/2)*scale
    if (width*scale > view.clientWidth-48) x = view.clientWidth/2-cx
    else x = (view.clientWidth-width*scale)/2
    y = height*scale > view.clientHeight-86 ? (view.clientHeight-46)/2-cy : (view.clientHeight-46-height*scale)/2
    transform()
  }
  $('minus').onclick = () => zoom(.8)
  $('plus').onclick = () => zoom(1.25)
  $('percent').onclick = () => zoom(1/scale)
  const frame = () => walking && !overview && selected >= 0 ? locate(nodes[selected]) : fit()
  $('fit').onclick = () => { setOverview(walking && !overview); frame() }
  const size = new ResizeObserver(frame)
  size.observe(view)
  view.onwheel = e => {
    e.preventDefault()
    const box = view.getBoundingClientRect()
    zoom(e.deltaY < 0 ? 1.12 : 1/1.12,e.clientX-box.x,e.clientY-box.y)
  }
  view.onpointerdown = e => {
    if (e.button !== 0) return
    moved = false
    drag = { x:e.clientX, y:e.clientY, id:e.pointerId }
  }
  view.onpointermove = e => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX-drag.x, dy = e.clientY-drag.y
    if (!moved && Math.abs(dx)+Math.abs(dy) < 4) return
    setOverview(false)
    moved = true
    view.setPointerCapture(e.pointerId)
    x += dx; y += dy; drag.x = e.clientX; drag.y = e.clientY
    transform()
  }
  view.onpointerup = view.onpointercancel = () => { drag = null }
  function sidebar(open) {
    panel.hidden = !open
    $('sidebar').textContent = open ? '收起侧栏' : '显示侧栏'
    $('sidebar').setAttribute('aria-expanded',String(open))
  }
  $('sidebar').onclick = () => sidebar(panel.hidden)

  const children = nodes.map(() => [])
  edges.forEach((edge, index) => children[edge.from].push({ ...edge, index }))
  const folded = new Set()
  let selected = -1, walking = false, path = [], steps = [], hidden = new Set(), graphicUrl = ''
  const points = nodes.map((n, i) => {
    const el = document.createElement('button')
    el.title = n.label
    el.setAttribute('aria-label', n.label)
    el.className = 'hot'
    for (const prop of ['width','height','left','top']) el.style[prop] = n[{left:'x', top:'y'}[prop] || prop] + 'px'
    el.onclick = e => {
      if (moved && e.detail) return
      if (!walking) choose(i, false)
      else if (selected < 0 && starts.includes(i)) advance(i)
      else if (selected >= 0) {
        const options = children[selected].filter(edge => edge.to === i)
        if (options.length === 1) advance(i,options[0].index)
        else if (options.length) { sidebar(true); $('choices').firstChild?.focus() }
      }
    }
    sheet.append(el)
    return el
  })

  // The SVG stays in image mode. It can never add active elements to this page.
  let previousStyle
  function paintImage() {
    let style = ''
    if (hidden.size) style += [...hidden].map(i => '[data-item="' + i + '"]').join(',') + '{display:none!important}'
    if (walking && path.length) style += [...new Set(path)].map(i => '[data-route="' + i + '"] path:not(.marker)').join(',') +
      '{stroke:#15956f!important;stroke-width:3px!important}'
    if (previousStyle === style) return
    previousStyle = style
    const markup = chart.svg.replace(/<\/svg>\s*$/, () => '<style>' + style + '</style></svg>')
    const previous = graphicUrl
    graphicUrl = URL.createObjectURL(new Blob([markup],{ type:'image/svg+xml' }))
    $('graphic').src = graphicUrl
    if (previous) URL.revokeObjectURL(previous)
  }
  function button(label, fn, hint) {
    const el = document.createElement('button')
    if (hint) {
      const b = document.createElement('b')
      b.textContent = hint
      el.append(b)
    }
    el.append(document.createTextNode(label))
    el.onclick = fn
    return el
  }
  function search() {
    const term = $('query').value.trim().toLocaleLowerCase()
    const results = $('results')
    results.replaceChildren()
    nodes.forEach((node, i) => {
      if (hidden.has(i) && !term) return
      if (!(node.label + '\n' + (node.note || '')).toLocaleLowerCase().includes(term)) return
      const entry = button(node.label, () => choose(i, true), String(i+1))
      entry.setAttribute('aria-current',String(i === selected))
      results.append(entry)
    })
    $('count').textContent = results.childElementCount + ' / ' + nodes.length + (kind === 'other' ? ' 处文字' : ' 个节点')
  }
  function fold() {
    hidden.clear()
    for (const [i,n] of nodes.entries()) {
      if (folded.has(i) || hidden.has(i)) children[i].forEach(c => hidden.add(c.to))
    }
    paintImage()
  }
  function choose(i,center) {
    if (hidden.has(i)) {
      for (let n = i; n >= 0;) {
        n = edges.find(edge => edge.to === n)?.from ?? -1
        folded.delete(n)
      }
      fold()
    }
    selected = i
    sidebar(true)
    const node = nodes[i]
    $('detail').hidden = !node
    if (node) {
      $('current').textContent = walking ? '第 ' + steps.length + ' 步' : '已选中'
      document.querySelector('h2').textContent = node.label
      $('note').textContent = node.note || ''
      $('note').hidden = !node.note
      $('toggle').hidden = kind !== 'mind' || !children[i].length
      $('toggle').textContent = folded.has(i) ? '展开下级分支' : '折叠下级分支'
    }
    const next = new Set(!walking ? [] : i < 0 ? starts : children[i].map(e => e.to))
    const visited = new Set(walking ? steps : [])
    points.forEach((el,index) => {
      el.hidden = hidden.has(index)
      el.className = 'hot ' + (index === i ? 'active' : next.has(index) ? 'next' : visited.has(index) ? 'visited' : '')
      el.classList.toggle('folded',folded.has(index))
      el.classList.toggle('hasNote',!!nodes[index].note)
      el.setAttribute('aria-disabled',String(walking && !next.has(index)))
    })
    if (!walking) search()
    if (center && node && !overview) locate(node)
  }
  $('query').oninput = search
  $('query').onkeydown = e => { if (e.key === 'Enter') $('results').firstChild?.click() }
  $('toggle').onclick = () => {
    if (folded.has(selected)) folded.delete(selected)
    else folded.add(selected)
    fold()
    choose(selected,false)
  }
  function showSteps() {
    const current = steps.at(-1) ?? -1
    choose(current,true)
    paintImage()
    const options = $('choices')
    const refocus = options.contains(document.activeElement)
    options.replaceChildren()
    if (current < 0) {
      $('progress').textContent = '请选择起点'
      starts.forEach(i => options.append(button(nodes[i].label, () => advance(i))))
    } else {
      const branches = children[current]
      $('progress').textContent = !branches.length ? '演练完成 · 共 ' + steps.length + ' 步'
        : branches.length === 1 ? '' : '请选择分支'
      branches.forEach((edge,i) => {
        const item = button(nodes[edge.to].label, () => advance(edge.to,edge.index),
          (branches.length === 1 ? '' : (i + 1) + ' · ') + (edge.label || '下一步'))
        if (branches.length === 1) item.className = 'primary'
        options.append(item)
      })
    }
    if (refocus) (options.firstChild ?? $('restart')).focus()
    $('trail').textContent = steps.map(n => nodes[n].label).join(' → ')
    $('trail').scrollTop = $('trail').scrollHeight
    $('back').disabled = steps.length < (starts.length > 1 ? 1 : 2)
  }
  function advance(node,edge) {
    steps.push(node)
    if (edge !== undefined) path.push(edge)
    showSteps()
  }
  $('back').onclick = () => { steps.pop(); path.pop(); showSteps() }
  $('restart').onclick = () => { path = []; steps = starts.length === 1 ? [...starts] : []; showSteps() }
  // Pause only in this viewer. Searching must not change the saved path,
  // and restarting or reloading a downloaded file clears it completely.
  function setWalking(active) {
    walking = active
    $('launch').hidden = active || !starts.length
    $('search').hidden = active
    $('walk').hidden = !active
  }
  function begin(resume) {
    setWalking(true)
    if (resume && steps.length) showSteps()
    else $('restart').click()
  }
  function leave() {
    setOverview(false)
    setWalking(false)
    const paused = steps.length > 0
    $('run').textContent = paused ? '从上次继续' : '流程演练'
    $('again').hidden = $('last').hidden = !paused
    $('last').textContent = paused ? '上次 · 第 ' + steps.length + ' 步 · ' + nodes[steps.at(-1)].label : ''
    choose(-1,false)
    paintImage()
    fit()
    $('run').focus({ preventScroll:true })
  }
  $('launch').hidden = !starts.length
  $('run').onclick = () => begin(true)
  $('again').onclick = () => begin(false)
  $('leave').onclick = leave
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      if (walking) leave()
      sidebar(true); $('query').select()
    }
    if (e.target === $('query') || e.altKey || e.ctrlKey || e.metaKey) return
    if (walking && e.key === 'Escape') leave()
    if (walking && e.key === 'ArrowLeft') $('back').click()
    if (walking && e.key === 'ArrowRight' && $('choices').childElementCount === 1) $('choices').firstChild.click()
    if (walking && /^[1-9]$/.test(e.key)) $('choices').children[Number(e.key)-1]?.click()
  })
  paintImage()
  choose(-1,false)
  fit()
  return () => { size.disconnect(); URL.revokeObjectURL(graphicUrl) }
}
