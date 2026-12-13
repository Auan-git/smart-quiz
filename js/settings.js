// ============================================================
// 设置
// ============================================================
function openSettingsModal() {
  document.getElementById('apiBaseInput').value = settings.apiBase;
  document.getElementById('apiKeyInput').value = settings.apiKey;
  document.getElementById('modelInput').value = settings.model;
  document.getElementById('autoNextInput').checked = settings.autoNext !== false;
  document.getElementById('shufflePracticeInput').checked = !!settings.shufflePractice;
  document.getElementById('shuffleExamInput').checked = !!settings.shuffleExam;
  document.getElementById('mathRenderInput').checked = !!settings.mathRender;
  document.getElementById('syncCodeInput').value = formatSyncCode(syncCfg.code || '');
  refreshSyncStatus();
  openModal('settingsModal');
}

function saveSettings() {
  settings.apiBase = document.getElementById('apiBaseInput').value.trim() || DEFAULT_SETTINGS.apiBase;
  settings.apiKey = document.getElementById('apiKeyInput').value.trim();
  settings.model = document.getElementById('modelInput').value.trim() || DEFAULT_SETTINGS.model;
  settings.autoNext = document.getElementById('autoNextInput').checked;
  settings.shufflePractice = document.getElementById('shufflePracticeInput').checked;
  settings.shuffleExam = document.getElementById('shuffleExamInput').checked;
  settings.mathRender = document.getElementById('mathRenderInput').checked;
  if (settings.mathRender) ensureKatex();
  saveJSON(SETTINGS_KEY, settings);

  // 同步码：输入框有内容则更新（空则保留原值，清除要用「清除同步码」按钮）
  const codeInput = normalizeSyncCode(document.getElementById('syncCodeInput').value);
  if (codeInput && codeInput !== syncCfg.code) {
    syncCfg.code = codeInput;
    syncCfg.lastError = '';
    persistSyncCfg();
  }
  _syncKeyCache = { code: '', key: null }; // 配置可能变化，重置密钥缓存
  refreshSyncStatus();
  copySyncStatus();

  closeModal('settingsModal');
  toast('设置已保存');
  // 配置齐全时：先拉取合并（新设备输入同步码后保存即可恢复进度），
  // 再排一次自动上传，保证"云端还没有记录"时也能立刻建立备份
  if (syncCfg.code && settings.supabaseUrl && settings.supabaseAnonKey) {
    syncDo('pull', { silent: true }).finally(() => scheduleSyncPush());
  }
}

// 兼容各家 OpenAI 兼容接口的 /models 返回结构
function extractModelIds(data) {
  const pick = (arr) => (Array.isArray(arr) ? arr : []).map(m => {
    if (typeof m === 'string') return m;
    if (m && typeof m === 'object') return m.id || m.name || m.model || m.model_name || '';
    return '';
  }).map(s => String(s).trim()).filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const s of [...pick(data && data.data), ...pick(data && data.data && data.data.models), ...pick(data && data.models), ...pick(Array.isArray(data) ? data : null)]) {
    if (!seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out;
}

function pickModel(id) {
  const input = document.getElementById('modelInput');
  if (input) { input.value = id; toast('已选择模型：' + id); }
}

function renderModelChips(models) {
  const box = document.getElementById('modelChips');
  if (!box) return;
  if (!models.length) { box.innerHTML = '<span class="form-hint">接口未返回模型列表，可直接手动输入模型名</span>'; return; }
  box.innerHTML = models.slice(0, 24).map(id =>
    '<button type="button" class="btn small" onclick="pickModel(this.textContent)" style="margin:2px">' + escapeHtml(id) + '</button>'
  ).join('');
}

async function testConnection() {
  const apiBase = document.getElementById('apiBaseInput').value.trim().replace(/\/+$/, '');
  const apiKey = document.getElementById('apiKeyInput').value.trim();
  const modelInput = document.getElementById('modelInput');
  if (!apiBase || !apiKey) { toast('请填写 API 地址和 Key'); return; }
  toast('正在测试连接…');
  const list = document.getElementById('modelList');
  const chips = document.getElementById('modelChips');
  if (list) list.innerHTML = '';
  if (chips) chips.innerHTML = '<span class="form-hint">正在获取模型列表……</span>';
  try {
    const resp = await fetch(apiBase + '/models', {
      headers: { 'Authorization': 'Bearer ' + apiKey }
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    const models = extractModelIds(data);
    if (list) list.innerHTML = models.map(id => `<option value="${escapeHtml(id)}">`).join('');
    renderModelChips(models);
    if (!models.length) {
      toast('连接成功，但接口未返回模型列表，请手动输入模型名');
    } else {
      if (!modelInput.value.trim()) modelInput.value = models[0];
      toast(`连接成功！共 ${models.length} 个可用模型（点下方按钮可直接选用）`);
    }
  } catch (e) {
    if (chips) chips.innerHTML = '';
    toast('连接失败: ' + e.message);
  }
}
