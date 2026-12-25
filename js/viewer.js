const $ = s => document.querySelector(s)
const view = $('#view')
const id = new URLSearchParams(location.search).get('id')
const key = 'my-book:' + id
let state = {}
let opened = false, initialSync = true, refreshing = false
function readSaved() {
  try { return JSON.parse(localStorage.getItem(key)) || {} } catch { return {} }
}
function save() {
  const saved = readSaved()
  // Background layout events must not overwrite a newer remote position.
  if (opened && saved.lastRead > (state.lastRead || 0)) return
  const moved = state.offset == null ? state.page !== saved.page : state.offset !== saved.offset
  // Do not promote an old cached page just because the initial GET failed.
  if (!opened && (!initialSync || refreshing)) {
    opened = true
    return
  }
  if (!opened || moved) state.lastRead = Date.now()
  try {
    localStorage.setItem(key, JSON.stringify(state))
    if (!opened || moved) readingSync.changed()
  } catch {
    $('#position').title = '端末に保存できません。ブラウザの設定をご確認ください。'
  }
  opened = true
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
    turn(dx > 0 ? 1 : -1)
  })
  // A browser may send a compatibility click after a drag.
  view.addEventListener('click', e => {
    if (suppressClick && e.detail) {
      e.stopImmediatePropagation()
      suppressClick = false
    }
  }, true)
}

function askToContinue(next) {
  const dialog = $('#continueDialog')
  if (!next || dialog.open) return
  const chapter = !!next.parentId
  const label = chapter ? '次の話' : '次の巻'
  $('#continueTitle').textContent = label + 'を読みますか？'
  $('#continueBook').textContent = chapter ? next.title : next.series
  $('#continueName').textContent = chapter
    ? '第' + next.number + '話　' + next.subtitle
    : '第' + next.volume + '巻　' + next.title
  const button = $('#continueRead')
  button.textContent = label + 'を読む'
  button.onclick = () => {
    dialog.close()
    location.href = viewerLink(next.id)
  }
  dialog.showModal()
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
    const last = p + step() > n
    $('#next').disabled = last && !w.next
    $('#next').textContent = last && w.next ? '‹ 次巻' : '‹ 次へ'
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
    if (dir > 0 && state.page + step() > n) {
      if (vertical() && view.scrollTop + view.clientHeight < view.scrollHeight - 1) {
        return go(n)
      }
      return askToContinue(w.next)
    }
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
    if (document.querySelector('dialog[open]') || e.target.matches('select,input')) return
    if (['ArrowLeft','ArrowRight'].includes(e.key)) {
      e.preventDefault()
      turn(e.key === 'ArrowLeft' ? 1 : -1)
    }
  }
  draw()
}

function novel(text, work) {
  const sections = text.replace(/\r\n?/g, '\n').trimEnd().split(/\n［改ページ］\n/)
  const source = sections.join('')
  if (!source.trim()) throw Error('Empty novel')
  if (!state.direction) state.direction = work.direction || 'v'
  // Preserve the start of each existing manual page when upgrading old saves.
  let anchor = state.offset ?? (sections.length > 1
    ? sections.slice(0, (state.page || 1) - 1).join('').length
    : Math.floor((state.ratio || 0) * source.length))
  const slider = $('#page')
  $('footer').hidden = false
  view.className = 'prose'
  const article = document.createElement('article')
  view.replaceChildren(article)
  let pages = []
  option('size','文字サイズ',['18','14','16','20','24','28','32'].map(v=>[v,v+'px']),layout)
  option('spacing','行間',['1.9','1.5','2.3','2.7'].map(v=>[v,'行間 '+v]),layout)
  option('theme','背景',[['dark','ダーク'],['sepia','セピア'],['light','ライト']],theme)
  option('direction','組み方向',[['v','縦書き'],['h','横書き']],layout)
  function theme() { view.dataset.theme = state.theme }

  // Store offsets into the original text, never splitting a grapheme.
  const segmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('ja', {granularity:'grapheme'}) : null
  let base = 0
  const boundaries = sections.map(section => {
    const offsets = [base]
    for (const part of segmenter ? segmenter.segment(section) : section) {
      base += (part.segment ?? part).length
      offsets.push(base)
    }
    return offsets
  })

  function layout() {
    const vertical = state.direction === 'v'
    const width = view.clientWidth, height = view.clientHeight
    if (!width || !height) return
    const font = Number(state.size)
    const limit = Math.min((vertical ? width : height) - 32, font * 39)
    const inline = Math.min((vertical ? height : width) - 36, font * 38)
    article.style.writingMode = vertical ? 'vertical-rl' : 'horizontal-tb'
    article.style.fontSize = font + 'px'
    article.style.lineHeight = state.spacing
    article.style.inlineSize = Math.max(font * 2, inline) + 'px'
    const dimension = vertical ? 'width' : 'height'
    pages = []
    // Measure in the reader itself so line wrapping follows the device font.
    const estimate = Math.max(8, Math.ceil(limit * inline / (font * font * state.spacing)))
    for (const cuts of boundaries) {
      let i = 0
      const end = cuts.length - 1
      while (i < end) {
        const fits = j => {
          article.textContent = source.slice(cuts[i], cuts[j])
          return article.getBoundingClientRect()[dimension] <= limit + 0.1
        }
        let lo = i + 1, hi = Math.min(end, i + estimate)
        while (hi < end && fits(hi)) {
          lo = hi
          hi = Math.min(end, hi + estimate)
        }
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2)
          if (fits(mid)) lo = mid
          else hi = mid - 1
        }
        // Avoid leaving opening brackets or starting a page with punctuation.
        while (lo > i + 1 && lo < end &&
          (/[「『（【〈《]/.test(source[cuts[lo-1]]) ||
           /[、。！？）」』】〉》…ーっゃゅょ]/.test(source[cuts[lo]]))) lo--
        const body = source.slice(cuts[i], cuts[lo])
        if (body.trim()) pages.push({start:cuts[i], body})
        i = lo
        while (i < end && source[cuts[i]] === '\n') i++
      }
    }
    slider.max = pages.length
    const after = pages.findIndex(p => p.start > anchor)
    show(after < 0 ? pages.length : Math.max(1, after), true)
  }

  function show(number, keepAnchor = false) {
    const page = pages[number - 1]
    if (!page) return
    if (!keepAnchor) anchor = page.start
    state.offset = anchor
    state.page = number
    state.ratio = number / pages.length
    article.textContent = page.body
    slider.value = number
    $('#position').textContent = number + ' / ' + pages.length
    $('#prev').disabled = number === 1 && !work.previous
    $('#prev').textContent = number === 1 && work.previous ? '前話 ›' : '前へ ›'
    $('#next').textContent = number === pages.length && work.next ? '‹ 次話' : '‹ 次へ'
    $('#next').disabled = number === pages.length && !work.next
    save()
  }
  function turn(dir) {
    const target = state.page + dir
    if (pages[target - 1]) return show(target)
    if (dir > 0) return askToContinue(work.next)
    if (work.previous) location.href = viewerLink(work.previous.id)
  }
  slider.oninput = () => show(Number(slider.value))
  $('#next').onclick = () => turn(1)
  $('#prev').onclick = () => turn(-1)
  enableSwipe(turn)
  window.onkeydown = e => {
    if (document.querySelector('dialog[open]') || e.target.matches('select,input')) return
    if (['ArrowLeft','ArrowRight'].includes(e.key)) {
      e.preventDefault()
      turn(e.key === 'ArrowLeft' ? 1 : -1)
    }
  }
  let wheelTime = 0
  view.onwheel = e => {
    if (e.ctrlKey || Math.abs(e.deltaY) < 1) return
    e.preventDefault()
    if (Date.now() - wheelTime > 220) turn(Math.sign(e.deltaY))
    wheelTime = Date.now()
  }
  let timer
  window.onresize = () => {
    clearTimeout(timer)
    timer = setTimeout(layout, 150)
  }
  theme()
  layout()
}

async function init() {
  try {
    const {works, readable:catalog} = await bookCatalog()
    const w = catalog.find(item=>item.id===id)
    if (!w) throw Error()
    function checkPosition() {
      if (opened && readSaved().lastRead > (state.lastRead || 0)) {
        sessionStorage.setItem('my-book-refresh', id)
        location.reload()
      }
    }
    initialSync = await readingSync.start(catalog, checkPosition)
    state = readSaved()
    try {
      refreshing = sessionStorage.getItem('my-book-refresh') === id
      sessionStorage.removeItem('my-book-refresh')
    } catch {}
    window.addEventListener('pageshow', e => { if (e.persisted) checkPosition() })
    window.addEventListener('storage', e => {
      if (e.key === key && !document.hidden) checkPosition()
    })
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkPosition() })
    if (w.parentId) {
      const parent = works.find(book => book.id === w.parentId)
      w.next = parent.chapters[w.number]
      w.previous = parent.chapters[w.number - 2]
      const back = $('header a')
      back.href = contentsLink(w.parentId)
      back.textContent = '‹ 目次'
    } else if (w.series) {
      if (w.type === 'manga' && Number.isInteger(w.volume)) {
        const next = works.find(item => item.type === 'manga' &&
          item.series === w.series && item.volume === w.volume + 1)
        if ((next?.pages?.length ?? next?.pageCount) > 0) w.next = next
      }
      const back = $('header a')
      back.href = './index.html?series=' + encodeURIComponent(w.series) +
        (w.group ? '&group=' + encodeURIComponent(w.group) : '')
      back.textContent = w.type === 'novel' ? '‹ 作品一覧' : '‹ 巻一覧'
    }
    document.title = $('#title').textContent = w.number ? '第' + w.number + '話　' + w.subtitle : w.title
    const base = workBase(w)
    if (w.type === 'manga') manga(w, base)
    else novel(await readBookFile(base + (w.body || 'body.txt')), w)
  } catch { view.textContent = '作品を読み込めません。作品IDとファイルの配置を確認してください。' }
}
init()
