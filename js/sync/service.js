// ============================================================
// 进度同步（同步码 + 端到端加密 + Supabase，无后端）
// 原理：进度 JSON 用同步码派生的密钥 AES-GCM 加密后上传；
//       云端只存密文 + SHA-256(同步码) 作为行键，服务器无法解密。
//       换设备输入同一同步码 → 解密 → 与本地按新旧合并。
// ============================================================
const SYNC_KEY = 'quiz_sync_v1';

let syncCfg = { ...{ code: '', lastSyncAt: 0, lastError: '' }, ...loadJSON(SYNC_KEY, {}) };
let syncing = false;
let syncTimer = null;

function persistSyncCfg() { saveJSON(SYNC_KEY, syncCfg); }

function normalizeSyncCode(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function formatSyncCode(s) {
  return (String(s || '').match(/.{1,4}/g) || []).join('-');
}
function currentSyncCode() {
  return normalizeSyncCode(syncCfg.code);
}
function syncSupported() {
  return typeof crypto !== 'undefined' && !!crypto.subtle;
}

function makeSyncCode() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const alph = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 去掉易混的 I/O/0/1
  let raw = '';
  for (const b of bytes) raw += alph[b % alph.length];
  return raw;
}

function generateSyncCode() {
  if (!syncSupported()) { toast('当前环境不支持加密同步'); return; }
  const input = document.getElementById('syncCodeInput');
  input.value = formatSyncCode(makeSyncCode());
  toast('已生成同步码！点「💾 保存」生效，并请立刻记下这串码');
}

function clearSyncCode() {
  syncCfg = { code: '', lastSyncAt: 0, lastError: '' };
  persistSyncCfg();
  const input = document.getElementById('syncCodeInput');
  if (input) input.value = '';
  refreshSyncStatus();
  copySyncStatus();
  toast('已清除本机同步码（云端数据仍保留）');
}

function refreshSyncStatus() {
  const el = document.getElementById('syncStatus');
  if (!el) return;
  if (!settings.supabaseUrl || !settings.supabaseAnonKey) {
    el.textContent = '⚠️ 云端同步暂不可用，请联系部署者';
    el.style.color = 'var(--text-secondary)';
    return;
  }
  if (!syncCfg.code) {
    el.textContent = '未设置同步码：点「🎲 生成」新建，或粘贴已有同步码后保存';
    el.style.color = 'var(--text-secondary)';
    return;
  }
  if (syncCfg.lastError) {
    el.textContent = '❌ 上次同步失败: ' + syncCfg.lastError;
    el.style.color = 'var(--danger)';
    return;
  }
  const t = syncCfg.lastSyncAt ? new Date(syncCfg.lastSyncAt).toLocaleString() : '尚未同步';
  el.textContent = '✅ 已配置 · 上次同步: ' + t + '（本地改动 4 秒后自动上传）';
  el.style.color = 'var(--success)';
}

function supabaseHeaders() {
  return {
    'apikey': settings.supabaseAnonKey,
    'Authorization': 'Bearer ' + settings.supabaseAnonKey,
    'Content-Type': 'application/json'
  };
}
async function supabaseFetch(pathname, opts) {
  // 兼容用户粘贴两种格式：'https://xxx.supabase.co' 或 'https://xxx.supabase.co/rest/v1/'
  let base = String(settings.supabaseUrl || '').trim().replace(/\/+$/, '');
  base = base.replace(/\/rest\/v1$/i, '');
  if (!base) throw new Error('云端地址未配置');
  const resp = await fetch(base + pathname, {
    method: (opts && opts.method) || 'GET',
    headers: { ...supabaseHeaders(), ...((opts && opts.headers) || {}) },
    body: opts && opts.body
  });
  if (!resp.ok) {
    let detail = '';
    try { detail = (await resp.text()).slice(0, 200); } catch {}
    throw new Error('HTTP ' + resp.status + ' ' + detail);
  }
  const text = await resp.text();
  return text ? JSON.parse(text) : null;
}

// ---- 上传和恢复 ----

async function doPush(code) {
  const hash = await hashSyncCode(code);
  // 首次同步返回空数组。网络错误时停止，避免用未合并的本地数据覆盖云备份。
  const rows = await supabaseFetch('/rest/v1/rpc/pull_progress', {
    method: 'POST',
    body: JSON.stringify({ p_hash: hash })
  });
  if (rows?.[0]?.payload) {
    const remote = await decryptSyncPayload(rows[0].payload, code);
    applySyncData(remote, false);
  }

  const payload = buildSyncPayload();
  const enc = await encryptSyncPayload(payload, code);
  // 与 supabase_setup.sql 对齐，超限时保留上一次完整云备份。
  if (enc.length > 1200000) throw new Error('同步数据超过云端容量，请先导出本地备份并精简题库');
  await supabaseFetch('/rest/v1/rpc/push_progress', {
    method: 'POST',
    body: JSON.stringify({ p_hash: hash, p_payload: enc })
  });
  syncCfg.lastSyncAt = Date.now();
  syncCfg.lastError = '';
  persistSyncCfg();
}

async function doPull(code) {
  const hash = await hashSyncCode(code);
  const rows = await supabaseFetch('/rest/v1/rpc/pull_progress', {
    method: 'POST',
    body: JSON.stringify({ p_hash: hash })
  });
  if (!Array.isArray(rows) || !rows.length || !rows[0].payload) {
    syncCfg.lastSyncAt = Date.now();
    syncCfg.lastError = '';
    persistSyncCfg();
    return '云端还没有记录。若你已有备份，多半是同步码输错了（请核对后重试）；新设备首次同步则点「⬆️ 立即上传」';
  }
  const remote = await decryptSyncPayload(rows[0].payload, code);
  const changed = applySyncData(remote, true);
  if (changed) {
    await doPush(code); // 把合并结果写回，多端收敛
  } else {
    syncCfg.lastSyncAt = Date.now();
    syncCfg.lastError = '';
    persistSyncCfg();
  }
  return changed ? '✅ 已恢复并合并云端进度' : '云端进度与本地一致';
}

async function syncDo(op, opts) {
  opts = opts || {};
  if (syncing) { if (!opts.silent) toast('同步进行中…'); return; }
  if (!syncSupported()) { if (!opts.silent) toast('当前环境不支持加密同步（需 https 或本地文件打开）'); return; }
  const code = opts.code || currentSyncCode();
  if (!code || code.length < 12) {
    if (!opts.silent) toast('请先生成或输入同步码（至少12位）');
    return;
  }
  if (!settings.supabaseUrl || !settings.supabaseAnonKey) {
    if (!opts.silent) toast('云端同步暂不可用，请联系部署者');
    return;
  }
  syncing = true;
  if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
  try {
    const msg = op === 'push' ? (await doPush(code), '✅ 进度已上传云端') : await doPull(code);
    if (!opts.silent) toast(msg);
    return msg;
  } catch (e) {
    console.warn('同步失败', e);
    syncCfg.lastError = e.message || String(e);
    persistSyncCfg();
    if (!opts.silent) toast('同步失败: ' + (e.message || e));
  } finally {
    syncing = false;
    refreshSyncStatus();
    copySyncStatus();
  }
}

// 本地改动后的自动上传（防抖 4 秒）
function scheduleSyncPush() {
  if (!syncCfg.code || !settings.supabaseUrl || !settings.supabaseAnonKey) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    if (syncing) return;
    syncDo('push', { silent: true });
  }, 4000);
}

// 启动时静默拉取（配置了同步码才拉）
function initSync() {
  refreshSyncStatus();
  if (syncCfg.code && settings.supabaseUrl && settings.supabaseAnonKey) {
    syncDo('pull', { silent: true });
  }
}

// ============================================================
// 设置 / 备份弹窗 · 同步码
// ============================================================
function generateBackupSyncCode() {
  if (!syncSupported()) { toast('当前环境不支持加密同步'); return; }
  const input = document.getElementById('backupSyncCode');
  if (input) input.value = formatSyncCode(makeSyncCode());
  toast('已生成同步码，点「保存并同步」生效');
}

// 设置弹窗中未保存的同步码只供本次手动操作，后台同步始终使用已保存的码。
function syncFromSettings(op) {
  const code = normalizeSyncCode(document.getElementById('syncCodeInput').value);
  if (code.length < 12) { toast('请先输入同步码（至少 12 位）'); return; }
  return syncDo(op, {code});
}

async function saveBackupSyncCode(op = 'push') {
  const input = document.getElementById('backupSyncCode');
  const code = normalizeSyncCode(input.value);
  if (code.length < 12) { toast('同步码至少需要 12 位'); return; }
  if (!applySyncCodeInput(code)) return;
  document.getElementById('syncCodeInput').value = formatSyncCode(code);
  await syncDo(op);
}

function applySyncCodeInput(value) {
  const codeInput = normalizeSyncCode(value);
  if (!codeInput) { toast('请输入或生成同步码'); return false; }
  if (codeInput !== syncCfg.code) {
    syncCfg.code = codeInput;
    syncCfg.lastSyncAt = 0;
    syncCfg.lastError = '';
    persistSyncCfg();
    _syncKeyCache = { code: '', key: null };
    refreshSyncStatus();
    return true;
  }
  return true;
}
