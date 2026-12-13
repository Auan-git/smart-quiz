// ============================================================
// Toast
// ============================================================
function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

// ============================================================
// Modal 通用
// ============================================================
const modalOrigins = new WeakMap();
function openModal(id) {
  const modal = document.getElementById(id);
  modalOrigins.set(modal, document.activeElement);
  modal.setAttribute('aria-label', modal.querySelector('h2')?.textContent.replace('✕','').trim() || '对话框');
  modal.classList.add('show');
  modal.querySelector('.modal-close')?.focus({preventScroll:true});
}
function closeModal(id) {
  const modal = document.getElementById(id);
  modal.classList.remove('show');
  modalOrigins.get(modal)?.focus({preventScroll:true});
  modalOrigins.delete(modal);
  if (id === 'uploadModal') resetUploadModal();
}
function openUploadModal() {
  resetUploadModal();
  openModal('uploadModal');
}

// ===== 富文本渲染（HTML 转义 + 可选 LaTeX 公式） =====
function renderRich(text) {
  const s = String(text == null ? '' : text);
  if (typeof katex === 'undefined' || !window.__katexReady) return escapeHtml(s);
  const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
  let out = '', last = 0, m;
  while ((m = re.exec(s))) {
    out += escapeHtml(s.slice(last, m.index));
    const math = m[1] || m[2] || m[3] || m[4] || '';
    try {
      out += katex.renderToString(math, { throwOnError: false, displayMode: !!(m[1] || m[4]) });
    } catch { out += escapeHtml(m[0]); }
    last = m.index + m[0].length;
  }
  return out + escapeHtml(s.slice(last));
}

let katexLoader = null;
function ensureKatex() {
  if (!settings.mathRender || window.__katexReady || katexLoader) return;
  katexLoader = new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css';
    document.head.appendChild(link);
    const sc = document.createElement('script');
    sc.src = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js';
    sc.onload = () => { window.__katexReady = true; toast('∑ 公式渲染已启用'); renderQuestion(); resolve(true); };
    sc.onerror = () => { toast('公式库加载失败（需联网），保持纯文本显示'); katexLoader = null; resolve(false); };
    document.head.appendChild(sc);
  });
}

// ===== HTML ESCAPING =====
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text == null ? '' : String(text);
  // innerHTML 序列化不转义引号，属性上下文会逃逸——显式补齐
  return div.innerHTML
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ===== THEME =====
function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  appState.theme = next;
  persist();
}

function applyTheme() {
  if (appState.theme === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
}

// ===== SIDEBAR TOGGLE (Mobile) =====
function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('overlay');
  if (window.innerWidth <= 820) {
    // 移动端：抽屉 + 遮罩
    sidebar.classList.remove('collapsed');
    sidebar.classList.toggle('open');
    overlay.classList.toggle('show');
  } else {
    // 桌面端：折叠/展开侧栏（此前按钮没有任何视觉效果）
    sidebar.classList.remove('open');
    overlay.classList.remove('show');
    sidebar.classList.toggle('collapsed');
  }
}
