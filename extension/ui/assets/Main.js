/**
 * skillhub-search —— WorkBuddy 侧边栏 SkillHub 技能检索入口（federation 暴露模块 ./Main）
 *
 * 与宿主契约对齐的设计约束：
 *   1. 宿主以 React.createElement(default, componentProps) 渲染 ./Main 的 default 导出，
 *      因此 default 必须是函数组件；本模块不引入任何裸模块（react 等），
 *      组件返回 null，UI 用原生 DOM 挂载到宿主为该扩展创建的 route slot 容器内。
 *   2. 宿主 route slot 形如：
 *      <div class="wb-ext-route-slot wb-ext-route-slot--active|hidden"
 *           data-extension-id="skillhub-search" style="position:absolute; inset:0">…</div>
 *      组件函数执行时 slot 还未 commit 到 DOM，所以用 requestAnimationFrame 轮询定位后幂等挂载。
 *   3. 不搬动、不包裹宿主 React 管理的任何节点，只往 slot 里 append 自己的 root。
 *
 * 数据来源：本机检索台 http://127.0.0.1:18760（server.py 同源代理 skillhub.cn API，
 * 响应头已放开 CORS；宿主主窗口 CSP 的 connect-src 包含 http://127.0.0.1:*）。
 */

const API_BASE = 'http://127.0.0.1:18760';
const ROOT_ID = 'wb-skh-root';
const STYLE_ID = 'wb-skh-style';
const SLOT_SELECTOR = '.wb-ext-route-slot[data-extension-id="skillhub-search"]';
const PAGE_SIZE = 24;

/* 跨挂载保留的轻量 UI 状态（slot 被宿主销毁重建后可恢复） */
const state = {
  kind: 'hot',
  query: '',
  seq: 0,
  timer: 0,
  controller: null,
};

let mounting = false;

/* ------------------------------------------------------------------ *
 * 样式（全部用宿主 --wb-* 主题变量 + 兜底，深/浅色自动跟随）
 * ------------------------------------------------------------------ */
const CSS = `
#${ROOT_ID} {
  --skh-bg: var(--wb-bg-primary, var(--wb-color-bg-primary, #ffffff));
  --skh-panel: var(--wb-bg-card, var(--wb-color-bg-card-default, #ffffff));
  --skh-line: var(--wb-border-default, var(--wb-border, rgba(128, 128, 128, .26)));
  --skh-line-soft: var(--wb-border-subtle, var(--wb-border-faint, rgba(128, 128, 128, .16)));
  --skh-text: var(--wb-color-text-primary, var(--wb-text-primary, #191919));
  --skh-muted: var(--wb-color-text-tertiary, var(--wb-text-tertiary, #6b7280));
  --skh-code: var(--wb-bg-tertiary, var(--wb-color-bg-secondary, rgba(128, 128, 128, .12)));
  --skh-inv-bg: var(--wb-color-text-primary, var(--wb-text-primary, #191919));
  --skh-inv-fg: var(--wb-bg-primary, #ffffff);
  --skh-ok: var(--wb-color-text-success, var(--wb-color-success, #047857));
  --skh-err: var(--wb-color-text-error, var(--wb-color-danger, #b91c1c));
  position: absolute;
  inset: 0;
  overflow: auto;
  box-sizing: border-box;
  background: var(--skh-bg);
  color: var(--skh-text);
  font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif;
  text-align: left;
  -webkit-font-smoothing: antialiased;
}
#${ROOT_ID} *,
#${ROOT_ID} *::before,
#${ROOT_ID} *::after { box-sizing: border-box; }
#${ROOT_ID} .skh-wrap { max-width: 960px; margin: 0 auto; padding: 28px 28px 48px; }
#${ROOT_ID} .skh-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
#${ROOT_ID} .skh-title { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
#${ROOT_ID} .skh-title h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: .3px; color: var(--skh-text); }
#${ROOT_ID} .skh-title small { color: var(--skh-muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#${ROOT_ID} .skh-link { flex: none; color: var(--skh-muted); text-decoration: none; font-size: 12px; border-bottom: 1px dashed var(--skh-line); padding-bottom: 1px; }
#${ROOT_ID} .skh-link:hover { color: var(--skh-text); border-color: var(--skh-muted); }

#${ROOT_ID} .skh-searchbox {
  display: flex; align-items: center; gap: 8px;
  background: var(--skh-panel);
  border: 1px solid var(--skh-line);
  border-radius: 12px;
  padding: 6px 6px 6px 14px;
}
#${ROOT_ID} .skh-searchbox:focus-within { border-color: var(--skh-muted); }
#${ROOT_ID} .skh-searchbox > svg { flex: none; opacity: .55; color: var(--skh-text); }
#${ROOT_ID} .skh-q {
  flex: 1; min-width: 0; border: 0; outline: 0; background: transparent;
  color: var(--skh-text); font: inherit; font-size: 15px; padding: 10px 4px;
  -webkit-appearance: none; appearance: none;
}
#${ROOT_ID} .skh-q::placeholder { color: var(--skh-muted); }
#${ROOT_ID} .skh-q::-webkit-search-cancel-button { display: none; }
#${ROOT_ID} .skh-clear { display: none; border: 0; background: transparent; color: var(--skh-muted); cursor: pointer; font-size: 14px; padding: 8px 10px; line-height: 1; }
#${ROOT_ID} .skh-clear:hover { color: var(--skh-text); }
#${ROOT_ID} .skh-go {
  flex: none; border: 0; border-radius: 9px; cursor: pointer;
  background: var(--skh-inv-bg); color: var(--skh-inv-fg);
  padding: 10px 20px; font: inherit; font-size: 14px; font-weight: 600;
}
#${ROOT_ID} .skh-go:active { transform: translateY(1px); }

#${ROOT_ID} .skh-tabs { display: flex; gap: 6px; margin: 16px 0 6px; flex-wrap: wrap; }
#${ROOT_ID} .skh-tab {
  border: 1px solid var(--skh-line); background: transparent; color: var(--skh-muted);
  padding: 5px 14px; border-radius: 999px; font: inherit; font-size: 12px; cursor: pointer; line-height: 1.6;
}
#${ROOT_ID} .skh-tab:hover { color: var(--skh-text); }
#${ROOT_ID} .skh-tab.is-on { background: var(--skh-inv-bg); color: var(--skh-inv-fg); border-color: var(--skh-inv-bg); }

#${ROOT_ID} .skh-meta { display: flex; justify-content: space-between; align-items: center; margin: 14px 2px 8px; color: var(--skh-muted); font-size: 12px; min-height: 18px; }

#${ROOT_ID} .skh-list { display: flex; flex-direction: column; gap: 10px; }
#${ROOT_ID} .skh-card {
  background: var(--skh-panel); border: 1px solid var(--skh-line);
  border-radius: 12px; padding: 16px 18px; transition: border-color .15s ease;
}
#${ROOT_ID} .skh-card:hover { border-color: var(--skh-muted); }
#${ROOT_ID} .skh-card-top { display: flex; align-items: flex-start; gap: 12px; }
#${ROOT_ID} .skh-rank { flex: none; width: 24px; text-align: center; color: var(--skh-muted); font-size: 12px; padding-top: 5px; font-variant-numeric: tabular-nums; }
#${ROOT_ID} .skh-avatar {
  flex: none; width: 38px; height: 38px; border-radius: 9px; display: grid; place-items: center;
  background: var(--skh-code); color: var(--skh-text); font-weight: 700; font-size: 16px;
  border: 1px solid var(--skh-line-soft);
}
#${ROOT_ID} .skh-heading { flex: 1; min-width: 0; }
#${ROOT_ID} .skh-name-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
#${ROOT_ID} .skh-name { font-size: 15px; font-weight: 650; color: var(--skh-text); overflow-wrap: anywhere; }
#${ROOT_ID} .skh-badge { font-size: 11px; color: var(--skh-muted); background: var(--skh-code); border-radius: 6px; padding: 1px 7px; }
#${ROOT_ID} .skh-ns { color: var(--skh-muted); font-size: 12px; margin-top: 1px; overflow-wrap: anywhere; }
#${ROOT_ID} .skh-stats { flex: none; text-align: right; color: var(--skh-muted); font-size: 12px; white-space: nowrap; line-height: 1.5; }
#${ROOT_ID} .skh-stats b { color: var(--skh-text); font-weight: 600; }
#${ROOT_ID} .skh-summary { margin: 10px 0 0 74px; color: var(--skh-muted); font-size: 13px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
#${ROOT_ID} .skh-cmd-row { margin: 12px 0 0 74px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
#${ROOT_ID} .skh-cmd {
  flex: 1; min-width: 0; font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
  font-size: 12px; background: var(--skh-code); color: var(--skh-text); padding: 7px 10px; border-radius: 8px;
  overflow-x: auto; white-space: nowrap;
}
#${ROOT_ID} .skh-copy {
  flex: none; border: 1px solid var(--skh-line); background: transparent; color: var(--skh-text);
  border-radius: 8px; padding: 6px 12px; font: inherit; font-size: 12px; cursor: pointer;
}
#${ROOT_ID} .skh-copy:hover { border-color: var(--skh-muted); }
#${ROOT_ID} .skh-copy.is-done { color: var(--skh-ok); border-color: var(--skh-ok); }

#${ROOT_ID} .skh-state { text-align: center; color: var(--skh-muted); padding: 40px 10px; font-size: 13px; white-space: pre-line; }
#${ROOT_ID} .skh-state.is-err { color: var(--skh-err); }
#${ROOT_ID} .skh-state button {
  margin-top: 10px; border: 1px solid var(--skh-line); background: transparent; color: var(--skh-text);
  border-radius: 8px; padding: 6px 16px; font: inherit; font-size: 12px; cursor: pointer;
}
#${ROOT_ID} .skh-state button:hover { border-color: var(--skh-muted); }

#${ROOT_ID} .skh-foot { margin-top: 26px; color: var(--skh-muted); font-size: 12px; text-align: center; line-height: 2; }
#${ROOT_ID} .skh-foot code { background: var(--skh-code); padding: 1px 6px; border-radius: 5px; font-family: ui-monospace, Consolas, monospace; }

@media (max-width: 720px) {
  #${ROOT_ID} .skh-wrap { padding: 18px 14px 36px; }
  #${ROOT_ID} .skh-summary, #${ROOT_ID} .skh-cmd-row { margin-left: 0; }
}
`;

/* ------------------------------------------------------------------ *
 * 小工具
 * ------------------------------------------------------------------ */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtNum(n) {
  n = Number(n) || 0;
  if (n >= 1e8) return (n / 1e8).toFixed(1).replace(/\.0$/, '') + '亿';
  if (n >= 1e4) return (n / 1e4).toFixed(1).replace(/\.0$/, '') + '万';
  return String(n);
}

function installCmd(it) {
  const ns = it.namespace && (it.namespace.handle || it.namespace.publicSlug) ? it.namespace.handle || '' : '';
  let cmd = 'skillhub install ' + (it.slug || '');
  if (ns) cmd += ' --namespace ' + ns;
  cmd += ' --dir ~/.workbuddy/skills/';
  return cmd;
}

function normalize(it) {
  const name = it.displayName || it.display_name || it.name || it.slug || '';
  const desc = it.summary || it.description_zh || it.description || '';
  return {
    slug: it.slug || '',
    name: name,
    desc: desc,
    ns: (it.namespace && (it.namespace.canonicalName || it.namespace.handle)) || '',
    ver: it.version || '',
    dl: it.downloads || 0,
    inst: it.installs || 0,
    cat: it.category || '',
  };
}

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

/* ------------------------------------------------------------------ *
 * UI 构建 / 绑定
 * ------------------------------------------------------------------ */
function buildRoot() {
  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'SkillHub 技能检索');
  root.innerHTML =
    '<div class="skh-wrap">' +
      '<header class="skh-head">' +
        '<div class="skh-title"><h1>SkillHub</h1><small>skillhub.cn · 技能检索台</small></div>' +
        '<a class="skh-link" href="https://skillhub.cn/skills" target="_blank" rel="noopener noreferrer">打开 skillhub.cn ↗</a>' +
      '</header>' +
      '<div class="skh-searchbox">' +
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' +
        '<input class="skh-q" type="search" autocomplete="off" spellcheck="false" placeholder="搜索技能，例如：pdf、ppt、数据分析、web 抓取…（按 / 聚焦）" />' +
        '<button class="skh-clear" type="button" title="清空" aria-label="清空">✕</button>' +
        '<button class="skh-go" type="button">检索</button>' +
      '</div>' +
      '<div class="skh-tabs" role="tablist">' +
        '<button class="skh-tab is-on" type="button" data-kind="hot">热门</button>' +
        '<button class="skh-tab" type="button" data-kind="trending">飙升</button>' +
        '<button class="skh-tab" type="button" data-kind="newest">新上架</button>' +
        '<button class="skh-tab" type="button" data-kind="featured">精选</button>' +
      '</div>' +
      '<div class="skh-meta"><span class="skh-meta-left"></span><span class="skh-meta-right"></span></div>' +
      '<div class="skh-list"></div>' +
      '<div class="skh-state" hidden></div>' +
      '<footer class="skh-foot">终端也可用：<code>skillhub search "关键词"</code>　·　安装：复制卡片里的命令，或对 WorkBuddy 说「用 skillhub 搜 xxx」<br>数据来自 api.skillhub.cn，经本机 127.0.0.1:18760 本地服务转发</footer>' +
    '</div>';

  root.__skh = {
    q: root.querySelector('.skh-q'),
    clear: root.querySelector('.skh-clear'),
    go: root.querySelector('.skh-go'),
    tabs: root.querySelector('.skh-tabs'),
    tabBtns: Array.prototype.slice.call(root.querySelectorAll('.skh-tab')),
    metaLeft: root.querySelector('.skh-meta-left'),
    metaRight: root.querySelector('.skh-meta-right'),
    list: root.querySelector('.skh-list'),
    state: root.querySelector('.skh-state'),
  };
  return root;
}

function bind(root) {
  const r = root.__skh;

  r.q.addEventListener('input', () => {
    r.clear.style.display = r.q.value ? 'block' : 'none';
    schedule(root);
  });
  r.q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      clearTimeout(state.timer);
      run(root);
    }
    if (e.key === 'Escape') {
      r.q.value = '';
      r.clear.style.display = 'none';
      run(root);
    }
  });
  r.clear.addEventListener('click', () => {
    r.q.value = '';
    r.clear.style.display = 'none';
    r.q.focus();
    run(root);
  });
  r.go.addEventListener('click', () => {
    clearTimeout(state.timer);
    run(root);
  });
  r.tabs.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('.skh-tab') : null;
    if (!btn) return;
    r.tabBtns.forEach((b) => b.classList.remove('is-on'));
    btn.classList.add('is-on');
    state.kind = btn.getAttribute('data-kind') || 'hot';
    if (!r.q.value.trim()) run(root);
  });
  r.list.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('.skh-copy') : null;
    if (!btn) return;
    copyText(btn.__cmd || '', btn);
  });

  /* 全局「/」快捷键：只在当前扩展页面可见时生效（只注册一次） */
  if (!state.keyHandler) {
    state.keyHandler = (e) => {
      if (e.key !== '/' || e.defaultPrevented) return;
      const cur = document.querySelector(SLOT_SELECTOR + ' #' + ROOT_ID);
      if (!cur) return;
      const slot = cur.closest('.wb-ext-route-slot');
      if (!slot || !slot.classList.contains('wb-ext-route-slot--active')) return;
      const q = cur.__skh && cur.__skh.q;
      if (!q || document.activeElement === q) return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (document.activeElement && document.activeElement.isContentEditable)) return;
      e.preventDefault();
      q.focus();
    };
    document.addEventListener('keydown', state.keyHandler);
  }
}

/* ------------------------------------------------------------------ *
 * 数据渲染
 * ------------------------------------------------------------------ */
function setState(root, text, isErr, retry) {
  const el = root.__skh.state;
  el.hidden = !text;
  el.className = 'skh-state' + (isErr ? ' is-err' : '');
  el.innerHTML = '';
  if (!text) return;
  el.appendChild(document.createTextNode(text));
  if (retry) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = '重试';
    b.addEventListener('click', () => run(root));
    el.appendChild(document.createElement('br'));
    el.appendChild(b);
  }
}

function render(root, items, total, label) {
  const r = root.__skh;
  r.list.innerHTML = '';
  if (!items.length) {
    r.metaLeft.textContent = '';
    r.metaRight.textContent = '';
    setState(root, '没有找到匹配的技能，换个关键词试试。', false, false);
    return;
  }
  setState(root, '', false, false);
  r.metaLeft.textContent = label + ' · 共 ' + (total || items.length) + ' 个技能';
  r.metaRight.textContent = '显示前 ' + items.length + ' 条';

  const frag = document.createDocumentFragment();
  items.forEach((raw, i) => {
    const it = normalize(raw);
    const card = document.createElement('article');
    card.className = 'skh-card';
    const initial = (it.name || it.slug || '?').trim().charAt(0).toUpperCase();
    const statLine = ['<b>' + fmtNum(it.dl) + '</b> 下载', '<b>' + fmtNum(it.inst) + '</b> 安装'];
    card.innerHTML =
      '<div class="skh-card-top">' +
        '<div class="skh-rank">' + (i + 1) + '</div>' +
        '<div class="skh-avatar">' + esc(initial) + '</div>' +
        '<div class="skh-heading">' +
          '<div class="skh-name-row"><span class="skh-name">' + esc(it.name) + '</span>' +
            (it.ver ? '<span class="skh-badge">v' + esc(it.ver) + '</span>' : '') +
            (it.cat ? '<span class="skh-badge">' + esc(it.cat) + '</span>' : '') +
          '</div>' +
          '<div class="skh-ns">' + esc(it.ns || it.slug) + '</div>' +
        '</div>' +
        '<div class="skh-stats">' + statLine.join('<br>') + '</div>' +
      '</div>' +
      (it.desc ? '<div class="skh-summary">' + esc(it.desc) + '</div>' : '') +
      '<div class="skh-cmd-row"><code class="skh-cmd">' + esc(installCmd(it)) + '</code>' +
        '<button class="skh-copy" type="button">复制安装命令</button></div>';
    const btn = card.querySelector('.skh-copy');
    if (btn) btn.__cmd = installCmd(it);
    frag.appendChild(card);
  });
  r.list.appendChild(frag);
}

function copyText(text, btn) {
  const done = () => {
    const old = btn.textContent;
    btn.textContent = '已复制';
    btn.classList.add('is-done');
    setTimeout(() => {
      btn.textContent = old;
      btn.classList.remove('is-done');
    }, 1200);
  };
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      done();
    } catch (e) {
      /* ignore */
    }
    document.body.removeChild(ta);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, fallback);
  } else {
    fallback();
  }
}

function schedule(root) {
  clearTimeout(state.timer);
  state.timer = setTimeout(() => run(root), 320);
}

function run(root) {
  const r = root.__skh;
  const query = r.q.value.trim();
  state.query = query;
  state.seq += 1;
  const mySeq = state.seq;

  if (state.controller) {
    try {
      state.controller.abort();
    } catch (e) {
      /* ignore */
    }
  }
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  state.controller = ctrl;

  const isSearch = query.length > 0;
  r.tabs.style.display = isSearch ? 'none' : 'flex';
  const url = isSearch
    ? API_BASE + '/api/search?q=' + encodeURIComponent(query) + '&limit=' + PAGE_SIZE
    : API_BASE + '/api/showcase?kind=' + encodeURIComponent(state.kind) + '&limit=' + PAGE_SIZE;

  setState(root, '检索中…', false, false);
  r.list.innerHTML = '';
  r.metaLeft.textContent = '';
  r.metaRight.textContent = '';

  const opts = ctrl ? { signal: ctrl.signal } : undefined;
  fetch(url, opts)
    .then((res) =>
      res.json().then(
        (j) => ({ ok: res.ok, body: j }),
        () => ({ ok: false, body: { error: 'HTTP ' + res.status } })
      )
    )
    .then((res) => {
      if (mySeq !== state.seq) return;
      if (!res.ok || (res.body && res.body.error)) throw new Error((res.body && res.body.error) || '请求失败');
      const body = res.body || {};
      let items = body.results || body.skills || [];
      const total = body.total || items.length;
      items = items.slice(0, PAGE_SIZE);
      const label = isSearch
        ? '“' + query + '” 的检索结果'
        : { hot: '热门技能', trending: '飙升技能', newest: '新上架', featured: '精选技能' }[state.kind] || '技能';
      render(root, items, total, label);
    })
    .catch((err) => {
      if (mySeq !== state.seq || (err && err.name === 'AbortError')) return;
      r.metaLeft.textContent = '';
      r.metaRight.textContent = '';
      setState(
        root,
        '检索失败：' + (err && err.message ? err.message : err) + '\n请确认本地检索服务已启动（运行 start-skillhub.bat，或 python server.py --no-browser），然后点重试。',
        true,
        true
      );
    });
}

/* ------------------------------------------------------------------ *
 * 挂载：定位宿主 route slot → 幂等 append 自己的 root
 * ------------------------------------------------------------------ */
function findSlot() {
  /* 只认 active 的 route slot：宿主切换页面时旧 slot 会以 --hidden 留在 DOM 里，
     等当前激活容器 commit 出来再挂载，避免挂到已隐藏的旧容器上。 */
  const slots = document.querySelectorAll(SLOT_SELECTOR);
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (s.classList.contains('wb-ext-route-slot--active')) return s;
  }
  return null;
}

function mount(root) {
  const r = root.__skh;
  r.q.value = state.query || '';
  r.clear.style.display = state.query ? 'block' : 'none';
  r.tabBtns.forEach((b) => {
    b.classList.toggle('is-on', b.getAttribute('data-kind') === state.kind);
  });
  run(root);
}

function mountInto(slot) {
  if (slot.querySelector('#' + ROOT_ID)) return;
  ensureStyle();
  const root = buildRoot();
  bind(root);
  slot.appendChild(root);
  mount(root);
}

function scheduleMount() {
  if (mounting) return;
  mounting = true;
  let tries = 0;
  const attempt = () => {
    const slot = findSlot();
    if (slot) {
      mounting = false;
      mountInto(slot);
      return;
    }
    if (++tries > 600) {
      mounting = false;
      return;
    }
    requestAnimationFrame(attempt);
  };
  requestAnimationFrame(attempt);
}

/**
 * 宿主以 React 函数组件方式渲染 ./Main 的 default 导出。
 * 不引入 React：返回 null，UI 由 mountInto() 自行挂到宿主 route slot 里。
 */
export default function SkillHubSearch() {
  try {
    scheduleMount();
  } catch (e) {
    /* 不让异常冒泡破坏宿主渲染 */
    console.error('[skillhub-search] mount failed:', e);
  }
  return null;
}
