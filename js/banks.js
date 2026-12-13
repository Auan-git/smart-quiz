// ============================================================
// 题库管理弹窗
// ============================================================
function openBankModal() {
  renderBankManageList();
  openModal('bankModal');
}

function renderBankManageList() {
  const box = document.getElementById('bankManageList');
  if (!bankStore.banks.length) {
    box.innerHTML = '<div style="color:var(--text-secondary);padding:16px;text-align:center">还没有题库，点下方「导入新题库」开始</div>';
    return;
  }
  box.innerHTML = bankStore.banks.map(b => {
    const {answered, total} = summarizeProgress(b.sections.flatMap(s => s.questions), appState);
    const cur = currentBank && currentBank.id === b.id;
    return `
      <div class="history-row" style="${cur ? 'background:var(--primary-soft);border-radius:12px;' : ''}">
        <div class="history-info">
          <div style="font-weight:800">${escapeHtml(b.name)} ${b.builtin ? '🔒' : ''} ${cur ? '· 当前' : ''}</div>
          <div class="history-meta">${b.sections.length} 个章节 · 已练习 ${answered} / ${total} 题</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
          ${cur ? '' : `<button class="btn small" onclick="chooseBank('${b.id}')">切换</button>`}
          ${b.builtin ? '' : `<button class="btn small" onclick="renameBank('${b.id}'); renderBankManageList()">改名</button>
          <button class="btn small" onclick="exportBank('${b.id}')">导出</button>
          <button class="btn small danger" onclick="deleteBank('${b.id}'); renderBankManageList()">删除</button>`}
          ${b.builtin ? `<button class="btn small" onclick="exportBank('${b.id}')">导出</button>` : ''}
        </div>
      </div>`;
  }).join('');
}

// ============================================================
// 题库管理
// ============================================================
function ensureBuiltinBank() {
  if (bankStore.banks.some(b => b.builtin)) return;
  if (window.QUESTIONS_DATA && Array.isArray(window.QUESTIONS_DATA.sections)) {
    const bank = {
      id: 'builtin',
      name: 'CET 英语真题（内置示例）',
      builtin: true,
      sections: window.QUESTIONS_DATA.sections.map(s => ({
        title: s.title,
        type: s.type || 'reading',
        questions: s.questions.map(q => ({
          id: q.id,
          question: q.question,
          options: q.options.map(o => String(o).replace(/^\s*\(?[A-Ha-h]\)?[\.\、\)\:：]\s*/, '').trim()),
          answer: typeof q.answer === 'number' ? q.answer : -1,
          explanation: q.explanation || ''
        }))
      }))
    };
    bankStore.banks.unshift(bank);
    persistBanks();
  }
}

function renderBankSelect() {
  const sel = document.getElementById('bankSelect');
  sel.innerHTML = bankStore.banks.map(b =>
    `<option value="${escapeHtml(b.id)}" ${b.id === (currentBank && currentBank.id) ? 'selected' : ''}>${escapeHtml(b.name)}</option>`
  ).join('') || '<option value="">（暂无题库）</option>';
}

function switchBank(bankId, { home = false, initial = false } = {}) {
  stopExam();
  examState = null;
  currentBank = bankStore.banks.find(b => b.id === bankId) || null;
  allSections = currentBank?.sections || [];
  appState.currentBankId = currentBank?.id || '';
  // 启动读取不能改写本地时间戳，否则会干扰启动时的云端合并。
  if (!initial) persist();
  renderBankSelect();
  currentSectionIdx = -1;
  currentIndex = 0;
  currentMode = 'all';
  practiceMode = 'sequential';
  if (home || !currentBank) {
    currentQuestions = [];
    showHome();
  } else {
    selectMode('all', 'sequential');
  }
}

function renameBank(bankId) {
  const bank = bankId ? bankStore.banks.find(b => b.id === bankId) : currentBank;
  if (!bank) { toast('暂无题库'); return; }
  const name = prompt('题库新名称：', bank.name);
  if (name && name.trim()) {
    bank.name = name.trim();
    persistBanks();
    renderBankSelect();
    updateStats();
    toast('已重命名');
  }
}

function deleteBank(bankId) {
  const bank = bankId ? bankStore.banks.find(b => b.id === bankId) : currentBank;
  if (!bank) { toast('暂无题库'); return; }
  if (bank.builtin) { toast('内置示例题库不可删除'); return; }
  if (!confirm(`确定删除题库「${bank.name}」？该题库的做题记录也会一并清除。`)) return;
  bankStore.banks = bankStore.banks.filter(b => b.id !== bank.id);
  persistBanks();
  // 清理状态
  for (const sec of bank.sections) {
    for (const q of sec.questions) {
      delete appState.answers[q.id];
      delete appState.correct[q.id];
      delete appState.starred[q.id];
      if (appState.drafts) delete appState.drafts[q.id];
    }
  }
  persist();
  if (bank === currentBank) {
    switchBank(bankStore.banks[0]?.id || '', { home: document.body.dataset.view === 'home' });
  } else {
    renderBankSelect();
  }
  toast('题库已删除');
}

function exportBank(bankId) {
  const bank = bankId ? bankStore.banks.find(b => b.id === bankId) : currentBank;
  if (!bank) { toast('暂无题库'); return; }
  const data = {
    name: bank.name,
    sections: bank.sections.map(s => ({
      title: s.title,
      type: s.type,
      questions: s.questions.map(q => ({
        question: q.question,
        options: q.options,
        answer: q.answer,
        explanation: q.explanation
      }))
    }))
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = bank.name.replace(/[\\/:*?"<>|]/g, '_') + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
  toast('已导出 JSON');
}

function chooseBank(id) {
  const home = document.body.dataset.view === 'home';
  switchBank(id, { home });
  closeModal('bankModal');
}
