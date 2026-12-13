function openBackupModal() {
  const input = document.getElementById('backupSyncCode');
  if (input) input.value = formatSyncCode(syncCfg.code || '');
  refreshSyncStatus();
  copySyncStatus();
  openModal('backupModal');
}

function copySyncStatus() {
  const src = document.getElementById('syncStatus');
  const text = src ? src.textContent : '';
  document.getElementById('backupSyncStatus').textContent = text;
  document.getElementById('homeSyncStatus').textContent = !syncCfg.code ? '当前仅保存在本机'
    : syncCfg.lastError ? '同步失败，点击查看' : syncCfg.lastSyncAt ? '已开启云端同步' : '等待首次同步';
}

// ============================================================
// 数据备份：导出全部 / 恢复
// ============================================================
function exportAllBackup() {
  const data = {
    app: 'smart-quiz-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    banks: bankStore.banks.filter(b => !b.builtin),
    state: appState,
    settings: buildSettingsPayload()
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '智能刷题-完整备份-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
  toast('已导出完整备份');
}

function sanitizeObjId(id, fallback) {
  return (typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id)) ? id : fallback;
}

async function importAllBackup(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'smart-quiz-backup' || !Array.isArray(data.banks)) throw new Error('不是本工具的备份文件');
    let added = 0;
    for (const b of data.banks) {
      if (!b.id || !Array.isArray(b.sections)) continue;
      b.id = sanitizeObjId(b.id, 'bank_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      let qi = 0;
      for (const s of b.sections) {
        if (!s || !Array.isArray(s.questions)) continue;
        for (const q of s.questions) {
          if (q && q.id !== undefined) q.id = sanitizeObjId(q.id, b.id + '_q' + (qi++));
        }
      }
      const exist = bankStore.banks.find(x => x.id === b.id);
      if (exist) {
        if ((b.updatedAt || 0) >= (exist.updatedAt || 0)) Object.assign(exist, b);
      } else {
        bankStore.banks.push(b);
        added++;
      }
    }
    if (data.state) {
      for (const k of ['answers', 'correct', 'starred', 'drafts']) {
        if (data.state[k]) appState[k] = { ...data.state[k], ...(appState[k] || {}) };
      }
      appState.examHistory = mergeHistory(appState.examHistory || [], data.state.examHistory || [], false);
    }
    applySettingsPayload(data.settings);   // 备份恢复连 API 配置一起还原
    persistBanks();
    persist();
    renderBankSelect();
    switchBank(currentBank ? currentBank.id : (bankStore.banks[0] ? bankStore.banks[0].id : ''), { home: document.body?.dataset.view === 'home' });
    toast('备份已恢复（新增 ' + added + ' 个题库）');
    closeModal('backupModal');
  } catch (e) {
    toast('恢复失败：' + (e.message || e));
  }
}
