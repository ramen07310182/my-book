// The only remote write is a conditional update of this file on progress.
const readingSync = (() => {
  const owner = 'ramen07310182'
  const endpoint = 'https://api.github.com/repos/' + owner + '/my-book/contents/reading-progress.json'
  const allowed = location.origin === 'https://ramen07310182.github.io' && location.pathname.startsWith('/my-book/')
  const sessionKey = 'my-book-sync-session'
  const button = document.querySelector('#syncButton')
  if (allowed) document.body.insertAdjacentHTML('beforeend', `<dialog id="syncPanel" aria-labelledby="syncTitle">
  <div class="row"><h2 id="syncTitle">読書履歴の同期</h2><form method="dialog"><button>閉じる</button></form></div>
  <p id="syncNote" role="status">現在はこのブラウザにだけ保存しています。</p>
  <p>漫画のページ、小説の読書位置、最終閲覧日時と「続きを読む」3件を GitHub で共有します。</p>
  <p class="notice">同期すると、これまでの履歴も含めて <b>誰でも閲覧できます。</b> 同期解除後も公開済みの履歴は GitHub に残ります。</p>
  <form id="syncLogin">
    <p>GitHub の <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Fine-grained token を作成</a>し、対象は my-book のみ、Contents は Read and write に設定してください。</p>
    <label>トークン<input id="syncToken" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" required placeholder="github_pat_…"></label>
    <label><input id="syncRemember" type="checkbox"> この端末にトークンを保存する</label>
    <small>オフの場合はこのタブのみ。トークンは main にも書き込み可能です。共有端末では保存しないでください。同じドメインのスクリプトから利用される可能性があります。</small>
    <button class="primary">履歴を公開して同期する</button>
  </form>
  <div id="syncActions" hidden>
    <button id="syncNow" class="primary">今すぐ同期</button>
    <button id="syncOff">この端末の同期を解除</button>
  </div>
</dialog>`)
  const dialog = document.querySelector('#syncPanel')
  const note = document.querySelector('#syncNote')
  const encoder = new TextEncoder()
  const decoder = new TextDecoder('utf-8', {fatal:true})
  let verified = false, works = [], token = '', running, timer, deadline, pending = false
  let onUpdate = () => {}
  const error = message => { throw new Error(message) }
  function status(short, detail = '') {
    button.textContent = short
    button.title = detail || short
    note.textContent = detail || short
  }

  // Only an explicit opt-in persists an encrypted token in this browser.
  // Same-origin scripts can still use the key, so this requires a trusted site.
  async function vault(action, value) {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('my-book-github-v1', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('settings')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => resolve(req.result)
    })
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('settings', action === 'get' ? 'readonly' : 'readwrite')
        const store = tx.objectStore('settings')
        const req = action === 'put' ? store.put(value, 'login') : store[action]('login')
        tx.oncomplete = () => resolve(req.result)
        tx.onabort = () => reject(tx.error)
      })
    } finally { db.close() }
  }
  async function remember(value) {
    const key = await crypto.subtle.generateKey({name:'AES-GCM',length:256}, false, ['encrypt','decrypt'])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const data = await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, encoder.encode(value))
    await vault('put', {key,iv,data})
  }
  async function login() {
    const temporary = sessionStorage.getItem(sessionKey)
    if (temporary) return temporary
    if (!localStorage.getItem('my-book-sync-remember')) return ''
    const saved = await vault('get')
    if (!saved) return ''
    return decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:saved.iv}, saved.key, saved.data))
  }

  const bytes = base64 => Uint8Array.from(atob(base64), ch => ch.charCodeAt(0))
  function encode(data) {
    const utf8 = encoder.encode(JSON.stringify(data,null,2) + '\n')
    let binary = ''
    for (const byte of utf8) binary += String.fromCharCode(byte)
    return btoa(binary)
  }
  async function request(url, body) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 9000)
    try {
      const response = await fetch(url, {
        method: body ? 'PUT' : 'GET', cache:'no-store', redirect:'error', credentials:'omit',
        headers:{Accept:'application/vnd.github+json', Authorization:'Bearer ' + token,
          ...(body ? {'Content-Type':'application/json'} : {})},
        signal:controller.signal, body:body && JSON.stringify(body),
        keepalive: !!body && body.content.length < 60000
      })
      if (!response.ok) {
        const reason = {401:'トークンの期限・入力を確認してください。',403:'Contents の書き込み権限と利用制限を確認してください。',
          404:'progress ブランチと reading-progress.json の公開状態・権限を確認してください。'}[response.status]
        throw Object.assign(new Error(reason || 'GitHub 応答 ' + response.status), {code:response.status})
      }
      return await response.json()
    } finally { clearTimeout(timeout) }
  }

  // Only reading positions and timestamps leave the device, never preferences.
  function position(p) {
    const result = {lastRead:p.lastRead ?? 0}
    if (!Number.isSafeInteger(result.lastRead) || result.lastRead < 0) error('閲覧日時が不正です。')
    for (const key of ['page','offset']) {
      if (p[key] == null) continue
      if (!Number.isSafeInteger(p[key]) || p[key] < (key === 'page' ? 1 : 0)) error('読書位置が不正です。')
      result[key] = p[key]
    }
    if (p.ratio != null) {
      if (!Number.isFinite(p.ratio) || p.ratio < 0 || p.ratio > 1) error('進捗率が不正です。')
      result.ratio = p.ratio
    }
    if (result.page == null && result.ratio == null) error('読書位置がありません。')
    return result
  }
  function merge(file) {
    if (!file.sha || file.encoding !== 'base64') error('履歴ファイルの形式を確認してください。')
    const data = JSON.parse(decoder.decode(bytes(file.content)))
    if (data?.version !== 1 || !data.books || typeof data.books !== 'object' || Array.isArray(data.books) ||
        !Array.isArray(data.recent)) error('未対応の履歴形式です。上書きしません。')
    const books = Object.create(null)
    for (const [id,p] of Object.entries(data.books)) books[id] = position(p)
    let changed = false
    const imports = []
    for (const w of works) {
      const key = 'my-book:' + w.id
      const local = JSON.parse(localStorage.getItem(key) || 'null')
      const cloud = books[w.id]
      if (cloud && (w.type === 'manga' ? !cloud.page : cloud.ratio == null)) error('作品の読書位置が不正です。')
      if (local && (!cloud || (local.lastRead || 0) > cloud.lastRead)) {
        books[w.id] = position(local)
        changed = true
      } else if (cloud && (!local || cloud.lastRead > (local.lastRead || 0))) {
        const next = {...local}
        for (const field of ['page','offset','ratio','lastRead']) delete next[field]
        imports.push([key, JSON.stringify({...next,...cloud})])
      }
    }
    for (const [key,value] of imports) localStorage.setItem(key,value)
    if (imports.length) onUpdate()
    const seen = new Set()
    const recent = works.filter(w => books[w.id])
      .sort((a,b) => books[b.id].lastRead - books[a.id].lastRead)
      .filter(w => {
        const group = w.parentId || w.id
        if (seen.has(group)) return false
        seen.add(group)
        return true
      }).slice(0,3).map(w => w.id)
    return changed ? {version:1,books,recent} : null
  }
  async function exchange() {
    for (let attempt = 0; attempt < 3; attempt++) {
      const file = await request(endpoint + '?ref=progress')
      const data = merge(file)
      if (!data) return
      try {
        await request(endpoint, {branch:'progress', sha:file.sha, message:'Update reading progress', content:encode(data)})
        return
      } catch (e) {
        if (attempt === 2 || ![409,422].includes(e.code)) throw e
      }
    }
  }
  function flush() {
    if (!token || !verified) return Promise.resolve(false)
    if (running) return running
    clearTimeout(timer)
    deadline = 0
    pending = false
    status('同期中…')
    running = exchange().then(() => {
      if (!pending) status('同期済み', '最終同期 ' + new Date().toLocaleString('ja-JP'))
      return true
    }).catch(e => {
      pending = true
      status('同期失敗', '端末の履歴は残っています。' + (e.code || e.constructor === Error ? e.message : '通信環境と履歴ファイルを確認してください。'))
      return false
    }).finally(() => { running = null })
    return running
  }
  function changed() {
    if (!token) return
    pending = true
    status('同期待ち')
    clearTimeout(timer)
    if (!deadline) deadline = Date.now() + 60000
    timer = setTimeout(flush, Math.max(0, Math.min(15000, deadline - Date.now())))
  }
  function controls() {
    document.querySelector('#syncLogin').hidden = !!token
    document.querySelector('#syncActions').hidden = !token
  }
  async function start(catalog, refresh) {
    works = catalog
    onUpdate = refresh
    if (!allowed) return true
    const reader = !!document.querySelector("#view")
    button.onclick = () => { controls(); dialog.showModal() }
    dialog.onclose = () => { document.querySelector('#syncToken').value = '' }
    document.querySelector('#syncNow').onclick = flush
    document.querySelector('#syncOff').onclick = async () => {
      if (running) await running
      clearTimeout(timer)
      token = ''
      sessionStorage.removeItem(sessionKey)
      localStorage.removeItem('my-book-sync-remember')
      try { await vault('delete') } catch { status('同期オフ','端末の保存情報を消せませんでした。GitHubでトークンを失効させてください。'); controls(); return }
      status('履歴同期','同期を解除しました。保存済みの読書位置は残ります。')
      controls()
    }
    document.querySelector('#syncLogin').onsubmit = async e => {
      e.preventDefault()
      const form = e.currentTarget
      const input = document.querySelector('#syncToken')
      const value = input.value.trim()
      if (!value.startsWith('github_pat_')) return status('未接続','Fine-grained token を入力してください。')
      form.querySelector('button').disabled = true
      input.value = ''
      verified = false
      token = value
      try {
        status('確認中…')
        const account = await request('https://api.github.com/user')
        if (account.login !== owner) error('リポジトリ所有者のトークンを使用してください。')
        verified = true
        if (!await flush()) { token = ''; return }
        if (document.querySelector('#syncRemember').checked) {
          await remember(token)
          localStorage.setItem('my-book-sync-remember','1')
        } else sessionStorage.setItem(sessionKey,token)
      } catch (err) {
        token = ''
        status('未接続', err.code || err.constructor === Error ? err.message : '認証または端末への保存に失敗しました。')
      } finally {
        form.querySelector('button').disabled = false
        controls()
      }
    }
    try { token = await login() } catch { status('未接続','端末の保存設定を確認してください。') }
    verified = !!token
    button.hidden = reader && !token
    if (reader) {
      const back = document.querySelector('header a')
      back.addEventListener('click', async e => {
        if (!token || (!pending && !running) || e.ctrlKey || e.metaKey || e.shiftKey) return
        e.preventDefault()
        // The shelf also retries from local storage if navigation interrupts a save.
        await Promise.race([flush(), new Promise(resolve => setTimeout(resolve, 1500))])
        location.href = back.href
      })
    }
    window.addEventListener('online', flush)
    window.addEventListener('pagehide', () => { if (pending) flush() })
    window.addEventListener('pageshow', async e => {
      if (!e.persisted) return
      try { token = await login() } catch { token = '' }
      button.hidden = reader && !token
      verified = !!token
      if (token) flush()
      else status('履歴同期')
    })
    window.addEventListener('storage', e => {
      if ((e.key === null || e.key === 'my-book-sync-remember') && !e.newValue && !sessionStorage.getItem(sessionKey)) {
        token = ''
        clearTimeout(timer)
        status('履歴同期')
      }
    })
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden || pending) flush()
    })
    if (token) return flush()
    return true
  }
  return {start,changed,flush}
})()
