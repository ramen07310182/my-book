const $ = s => document.querySelector(s)
const view = $('#view')
const id = new URLSearchParams(location.search).get('id')
const key = 'my-book:' + id
let state = {}
try { state = JSON.parse(localStorage.getItem(key)) || {} } catch {}
function save() {
  state.lastRead = Date.now()
  try { localStorage.setItem(key, JSON.stringify(state)) } catch {}
}
function option(name, label, choices, update) {
  const el = document.createElement('select')
  el.setAttribute('aria-label', label)
  for (const [value, text] of choices) el.add(new Option(text, value))
  if (choices.some(([v]) => v === state[name])) el.value = state[name]
  state[name] = el.value
  el.onchange = () => {
    state[name] = el.value
    update()
    save()
  }
  $('#controls').append(el)
}

function enableSwipe(turn) {
  let start = null
  let suppressClick = false
  const reset = () => { start = null }
  view.addEventListener('pointerdown', e => {
    suppressClick = false
    if (e.pointerType === 'mouse' || !e.isPrimary) return reset()
    start = {id:e.pointerId, x:e.clientX, y:e.clientY}
    view.setPointerCapture(e.pointerId)
  })
  view.addEventListener('pointercancel', reset)
  view.addEventListener('lostpointercapture', e => {
    if (start?.id === e.pointerId) reset()
  })
  view.addEventListener('pointerup', e => {
    if (!start || e.pointerId !== start.id) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    reset()
    suppressClick = Math.hypot(dx,dy) > 12
    if (Math.abs(dx) < 24 || Math.abs(dx) < Math.abs(dy) * 1.25) return
    if (view.classList.contains('prose') && window.getSelection()?.isCollapsed === false) return
    turn(dx < 0 ? 1 : -1)
  })
  // A browser may send a compatibility click after a drag.
  view.addEventListener('click', e => {
    if (suppressClick && e.detail) {
      e.stopImmediatePropagation()
      suppressClick = false
    }
  }, true)
}

function manga(w, base) {
  const files = w.pages || Array.from({length:w.pageCount}, (_,i) =>
    'pages/' + String(i + 1).padStart(3,'0') + '.jpg')
  const n = files.length
  if (!n) throw Error()
  const slider = $('#page')
  $('footer').hidden = false
  slider.max = n
  const clamp = p => Math.min(n, Math.max(1,p))
  state.page = clamp(state.page || 1)
  const vertical = () => state.mode === 'scroll'
  const step = () => !vertical() && state.layout === 'pair' ? 2 : 1
  option('layout','ページ表示',[['single','単ページ'],['pair','見開き']],draw)
  option('mode','読み方',[['rtl','右綴じ'],['scroll','縦スクロール']],draw)
  function status() {
    const p = state.page
    slider.value = p
    $('#position').textContent = p + (step() === 2 && p < n ? '–' + (p+1) : '') + ' / ' + n
    $('#next').disabled = p + step() > n
    $('#prev').disabled = p === 1
    save()
  }
  function draw() {
    $('#controls select').disabled = vertical()
    view.className = vertical() ? 'strip' : 'spread'
    view.replaceChildren()
    const start = vertical() ? 1 : state.page
    const end = vertical() ? n : clamp(start + step()-1)
    for (let i=start; i<=end; i++) {
      const img = new Image()
      img.src = base + files[i-1]
      img.alt = i + 'ページ'
      if (vertical()) img.loading = 'lazy'
      view.append(img)
    }
    if (vertical()) view.scrollTop = (state.page-1)*view.clientHeight
    status()
  }
  function go(p) {
    state.page = clamp(p)
    if (vertical()) {
      view.scrollTop = (state.page-1)*view.clientHeight
      status()
    } else draw()
  }
  function turn(dir) {
    if (dir > 0 && state.page + step() > n) return
    go(state.page + dir*step())
  }
  view.onscroll = () => {
    if (!vertical()) return
    state.page = clamp(1 + Math.round(view.scrollTop/view.clientHeight))
    status()
  }
  window.onresize = () => { if (vertical()) go(state.page) }
  slider.oninput = () => go(Number(slider.value))
  $('#next').onclick = () => turn(1)
  $('#prev').onclick = () => turn(-1)
  enableSwipe(turn)
  view.onclick = e => turn(e.clientX < innerWidth/2 ? 1 : -1)
  window.onkeydown = e => {
    if (e.target.matches('select,input')) return
    if (['ArrowLeft','ArrowRight'].includes(e.key)) {
      e.preventDefault()
      turn(e.key === 'ArrowLeft' ? 1 : -1)
    }
  }
  draw()
}

function novel(text) {
  view.className = 'prose'
  const article = document.createElement('article')
  article.textContent = text
  view.replaceChildren(article)
  state.ratio = state.ratio || 0
  option('size','文字サイズ',['18','14','16','20','24','28','32'].map(v=>[v,v+'px']),apply)
  option('spacing','行間',['1.9','1.5','2.3','2.7'].map(v=>[v,'行間 '+v]),apply)
  option('theme','背景',[['dark','ダーク'],['sepia','セピア'],['light','ライト']],apply)
  option('direction','組み方向',[['h','横書き'],['v','縦書き']],apply)
  const vertical = () => state.direction === 'v'
  const length = () => vertical() ? view.scrollWidth-view.clientWidth : view.scrollHeight-view.clientHeight
  function status() {
    $('#position').textContent = Math.round(state.ratio*100) + '%'
    save()
  }
  function apply() {
    view.dataset.theme = state.theme
    view.style.fontSize = state.size+'px'
    view.style.lineHeight = state.spacing
    view.style.writingMode = vertical() ? 'vertical-rl' : 'horizontal-tb'
    const offset = length()*state.ratio
    view.scrollTo(vertical() ? -offset : 0, vertical() ? 0 : offset)
    status()
  }
  view.onscroll = () => {
    if (!length()) return
    const offset = vertical() ? -view.scrollLeft : view.scrollTop
    state.ratio = Math.max(0,Math.min(1,offset/length()))
    status()
  }
  enableSwipe(dir => {
    // Keep one line visible across turns, even after changing the font size.
    const extent = vertical() ? view.clientWidth : view.clientHeight
    const line = parseFloat(getComputedStyle(article).lineHeight)
    const distance = Math.max(1, Math.floor(extent / line) - 1) * line
    if (vertical()) view.scrollLeft -= dir * distance
    else view.scrollTop += dir * distance
  })
  view.onwheel = e => {
    if (vertical() && !e.ctrlKey && Math.abs(e.deltaY)>Math.abs(e.deltaX)) {
      e.preventDefault()
      view.scrollLeft -= e.deltaY * (e.deltaMode ? 20 : 1)
    }
  }
  window.onresize = apply
  apply()
}
async function init() {
  try {
    const w = JSON.parse(await readBookFile('./works/catalog.json')).works.find(item=>item.id===id)
    if (!w) throw Error()
    if (w.series) {
      const back = $('header a')
      back.href = './index.html?series=' + encodeURIComponent(w.series)
      back.textContent = '‹ 巻一覧'
    }
    document.title = $('#title').textContent = w.title
    const base = './works/' + id + '/'
    if (w.type === 'manga') manga(w, base)
    else novel(await readBookFile(base + (w.body || 'body.txt')))
  } catch { view.textContent = '作品を読み込めません。作品IDとファイルの配置を確認してください。' }
}
init()
