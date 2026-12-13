function buildSettingsPayload() {
  return {
    apiBase: settings.apiBase,
    apiKey: settings.apiKey,
    model: settings.model,
    autoNext: settings.autoNext !== false,
    shufflePractice: !!settings.shufflePractice,
    shuffleExam: !!settings.shuffleExam,
    mathRender: !!settings.mathRender
  };
}

function applySettingsPayload(S) {
  if (!S) return;
  if (S.apiBase) settings.apiBase = S.apiBase;
  if (S.apiKey) settings.apiKey = S.apiKey;
  if (S.model) settings.model = S.model;
  if (S.autoNext !== undefined) settings.autoNext = S.autoNext !== false;
  if (S.shufflePractice !== undefined) settings.shufflePractice = !!S.shufflePractice;
  if (S.shuffleExam !== undefined) settings.shuffleExam = !!S.shuffleExam;
  if (S.mathRender !== undefined) settings.mathRender = !!S.mathRender;
  saveJSON(SETTINGS_KEY, settings);
}

function buildSyncPayload() {
  return {
    v: 1,
    updatedAt: appState.updatedAt || 0,
    state: {
      answers: appState.answers || {},
      correct: appState.correct || {},
      starred: appState.starred || {},
      theme: appState.theme,
      currentBankId: appState.currentBankId,
      examHistory: appState.examHistory || []
    },
    settings: buildSettingsPayload(),   // API 配置与偏好随同步码端到端加密同步
    banks: bankStore.banks.filter(b => !b.builtin) // 内置题库随网站发布，不同步
  };
}

function mergeMaps(localM, remoteM, remoteWins) {
  const out = { ...localM };
  for (const k of Object.keys(remoteM || {})) {
    if (remoteWins || !(k in out)) out[k] = remoteM[k];
  }
  return out;
}

function mergeHistory(localH, remoteH, remoteWins) {
  const out = [...(localH || [])];
  const idx = new Map(out.map((e, i) => [e && e.date, i]));
  for (const e of (remoteH || [])) {
    const key = e && e.date;
    if (key != null && idx.has(key)) {
      if (remoteWins) out[idx.get(key)] = e;
    } else {
      out.push(e);
      if (key != null) idx.set(key, out.length - 1);
    }
  }
  return out;
}

function mergeBanks(localB, remoteB, remoteWins) {
  const out = [...(localB || [])];
  const idx = new Map(out.map((b, i) => [b.id, i]));
  for (const b of (remoteB || [])) {
    if (!b || !b.id) continue;
    if (idx.has(b.id)) {
      if (remoteWins) out[idx.get(b.id)] = b;
    } else {
      out.push(b);
      idx.set(b.id, out.length - 1);
    }
  }
  return out;
}

// 把云端数据与本地合并；返回 true 表示本地发生了变化
// followBank=true（手动恢复/启动拉取）：跟随云端记录的当前题库位置
// followBank=false（推送前的防覆盖合并）：只并数据，不打断当前做题界面
function applySyncData(remote, followBank) {
  if (followBank === undefined) followBank = true;
  if (!remote || remote.v !== 1) throw new Error('云端数据版本不兼容');
  const local = buildSyncPayload();
  const remoteWins = (remote.updatedAt || 0) > (local.updatedAt || 0);
  const L = local.state;
  const R = remote.state || {};

  // 键序与 buildSyncPayload 保持一致，保证"无变化"时 stringify 相等
  const mergedState = {
    answers: mergeMaps(L.answers, R.answers, remoteWins),
    correct: mergeMaps(L.correct, R.correct, remoteWins),
    starred: mergeMaps(L.starred, R.starred, remoteWins),
    theme: remoteWins ? (R.theme || L.theme) : (L.theme || R.theme),
    currentBankId: followBank
      ? (remoteWins ? (R.currentBankId || L.currentBankId) : (L.currentBankId || R.currentBankId))
      : L.currentBankId,
    examHistory: mergeHistory(L.examHistory, R.examHistory, remoteWins)
  };
  const mergedBanks = mergeBanks(local.banks, remote.banks || [], remoteWins);
  // API 配置与偏好：云端有值则跟随（同一人的另一台设备）
  const LS = local.settings || {};
  const RS = remote.settings || {};
  const mergedSettings = {
    apiBase: RS.apiBase || LS.apiBase,
    apiKey: RS.apiKey || LS.apiKey,
    model: RS.model || LS.model,
    autoNext: RS.autoNext !== undefined ? RS.autoNext : LS.autoNext,
    shufflePractice: RS.shufflePractice !== undefined ? RS.shufflePractice : LS.shufflePractice,
    shuffleExam: RS.shuffleExam !== undefined ? RS.shuffleExam : LS.shuffleExam,
    mathRender: RS.mathRender !== undefined ? RS.mathRender : LS.mathRender
  };

  const changed = JSON.stringify(mergedState) !== JSON.stringify(L)
    || JSON.stringify(mergedBanks) !== JSON.stringify(local.banks)
    || JSON.stringify(mergedSettings) !== JSON.stringify(LS);
  if (!changed) return false;

  appState.answers = mergedState.answers;
  appState.correct = mergedState.correct;
  appState.starred = mergedState.starred;
  appState.examHistory = mergedState.examHistory;
  appState.theme = mergedState.theme;
  applySettingsPayload(mergedSettings);   // API 配置随同步码走

  // 主题立即生效
  const wantDark = appState.theme === 'dark';
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  if (wantDark !== isDark) {
    if (wantDark) document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  }

  // 题库合并：内置题库保留在最前，其余按 id 并集
  const builtin = bankStore.banks.filter(b => b.builtin);
  bankStore.banks = [...builtin, ...mergedBanks];
  persistBanks();

  // 定位当前题库：优先跟随云端位置；位置无效则保持本地，本地也没有则用第一个
  let targetId = mergedState.currentBankId;
  if (!bankStore.banks.some(b => b.id === targetId)) {
    targetId = (currentBank && bankStore.banks.some(b => b.id === currentBank.id))
      ? currentBank.id
      : (bankStore.banks[0] && bankStore.banks[0].id) || '';
  }
  appState.currentBankId = targetId;

  persist(); // 同时刷新 updatedAt，标记"合并后的本地为最新"

  // 重绘
  const cb = bankStore.banks.find(b => b.id === targetId);
  if (followBank && cb && (!currentBank || currentBank.id !== cb.id)) {
    switchBank(cb.id, {home: document.body?.dataset.view === 'home'});
  } else {
    if (cb) { currentBank = cb; allSections = cb.sections; }
    renderBankSelect();
    renderSidebar();
    updateModeTabs();
    if (document.body?.dataset.view !== 'home') renderQuestion();
    updateStats();
  }
  return true;
}
