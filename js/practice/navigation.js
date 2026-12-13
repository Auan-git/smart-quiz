// ============================================================
// 侧栏分区折叠（题库 / 章节 / 快捷），状态记住
// ============================================================
function toggleSidePanel(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const nowHidden = el.style.display === 'none';
  el.style.display = nowHidden ? '' : 'none';
  const title = el.previousElementSibling;
  if (title && title.classList.contains('sidebar-title')) title.classList.toggle('collapsed', !nowHidden);
  const st = loadJSON('quiz_ui_v1', {});
  st[id] = !nowHidden;
  saveJSON('quiz_ui_v1', st);
}

function restoreSidePanelState() {
  const st = loadJSON('quiz_ui_v1', {});
  for (const id of ['sideBank', 'sectionList', 'sideQuick']) {
    if (st[id]) {
      const el = document.getElementById(id);
      const title = el ? el.previousElementSibling : null;
      if (el) el.style.display = 'none';
      if (title && title.classList.contains('sidebar-title')) title.classList.add('collapsed');
    }
  }
}

// ============================================================
// 视图切换：首页 / 刷题
// ============================================================
function setView(view) {
  if (document.body && document.body.dataset.view !== view) {
    document.body.dataset.view = view;
    window.scrollTo(0, 0);
  }
  const home = document.getElementById('homeView');
  const practice = ['statsBar', 'modeTabs', 'questionCard'];
  if (view === 'home') {
    home.style.display = 'block';
    practice.forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
  } else {
    home.style.display = 'none';
    practice.forEach(id => { const el = document.getElementById(id); if (el) el.style.display = ''; });
  }
}

function showHome() {
  if (inExamSession() && !confirm('返回首页会结束本场考试，确定离开吗？')) return;
  stopExam();
  examState = null;
  clearTimeout(autoNextTimer);
  setView('home');
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('overlay').classList.remove('show');
  window.scrollTo(0, 0);
  updateStats();
  refreshSyncStatus();
  copySyncStatus();
}

function startPractice(mode) {
  if (!bankStore.banks.length) { toast('请先导入一个题库'); openUploadModal(); return; }
  selectMode('all', mode === 'random' ? 'random' : 'sequential');
}

// ============================================================
// 练习引擎
// ============================================================
function loadQuestions() {
  ensureBuiltinBank();
  pruneOrphanDrafts();   // 清理已删除/重导题目遗留的孤儿草稿
  if (settings.mathRender) ensureKatex();
  restoreSidePanelState();   // 恢复侧栏折叠状态
  const saved = bankStore.banks.find(b => b.id === appState.currentBankId);
  switchBank((saved || bankStore.banks[0])?.id, {home:true, initial:true});
}

function pruneOrphanDrafts() {
  if (!appState.drafts) return;
  const valid = new Set();
  for (const b of bankStore.banks) {
    for (const s of b.sections) {
      for (const q of s.questions) valid.add(q.id);
    }
  }
  for (const k of Object.keys(appState.drafts)) {
    if (!valid.has(k)) delete appState.drafts[k];
  }
}

function renderSidebar() {
  const list = document.getElementById('sectionList');
  list.innerHTML = '';
  allSections.forEach((s, i) => {
    const done = countDone(s.questions);
    const total = s.questions.length;
    const progressClass = done === total && total > 0 ? 'done' : '';
    const icon = s.type === 'reading' ? '阅读 ·' : s.type === 'listening' ? '听力 ·' : '';

    const el = document.createElement('button');
    el.className = 'section-item' + (currentSectionIdx === i ? ' active' : '');
    el.innerHTML = `
      <div class="section-info">
        <span class="section-name" title="${escapeHtml(s.title)}">${escapeHtml(s.title)}</span>
        <span class="section-meta">${icon} ${total}题</span>
      </div>
      <span class="section-progress ${progressClass}">${done}/${total}</span>`;
    el.onclick = () => selectMode(s.title, undefined, i);
    list.appendChild(el);
  });
  if (allSections.length === 0) {
    list.innerHTML = '<div style="font-size:12px;color:var(--text-secondary);padding:4px">暂无章节</div>';
  }
}

function countDone(questions) {
  return questions.filter(q => appState.answers[q.id] !== undefined).length;
}

function selectMode(mode, newPracticeMode, sectionIdx, resume = false) {
  setView('practice');
  stopExam();
  examState = null;
  startNewAttempt();   // 新的一次练习：干净卷面
  currentMode = mode;
  currentSectionIdx = (Number.isInteger(sectionIdx) && sectionIdx >= 0)
    ? sectionIdx
    : (mode === 'all' || mode === 'wrong' || mode === 'starred' ? -1 : allSections.findIndex(s => s.title === mode));
  currentIndex = 0;

  if (newPracticeMode) {
    practiceMode = newPracticeMode;
  } else if (mode === 'wrong') {
    practiceMode = 'wrong';
  } else if (mode === 'starred') {
    practiceMode = 'starred';
  } else if (['wrong', 'starred', 'exam'].includes(practiceMode)) {
    practiceMode = 'sequential';
  }

  let questions = [];
  if (mode === 'all') {
    questions = allSections.flatMap(s => s.questions);
  } else if (mode === 'wrong') {
    questions = getAllWrongQuestions();
  } else if (mode === 'starred') {
    questions = getAllStarredQuestions();
  } else {
    const section = currentSectionIdx >= 0 ? allSections[currentSectionIdx] : allSections.find(s => s.title === mode);
    if (section) {
      questions = section.questions;
      currentSectionIdx = allSections.indexOf(section);
    }
  }

  if (practiceMode === 'random') {
    questions = shufflePreferUndone(questions);
  }

  currentQuestions = questions;
  if (resume) currentIndex = Math.max(0, questions.findIndex(q => appState.answers[q.id] === undefined));
  renderSidebar();
  updateModeTabs();
  renderQuestion();
  updateStats();

  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('overlay').classList.remove('show');
}

function getAllWrongQuestions() {
  return allSections.flatMap(s => s.questions)
    .filter(q => appState.answers[q.id] !== undefined && appState.correct[q.id] === false);
}

function getAllStarredQuestions() {
  return allSections.flatMap(s => s.questions)
    .filter(q => appState.starred[q.id]);
}

function setPracticeMode(mode) {
  if (inExamSession() && Object.keys(examState.answers).length &&
      !confirm('考试尚未交卷，确定放弃当前考试吗？')) return;
  if (mode === 'wrong' || mode === 'starred') return selectMode(mode);
  if (mode !== 'exam') {
    const section = allSections[currentSectionIdx];
    return section ? selectMode(section.title, mode, currentSectionIdx) : selectMode('all', mode);
  }
  const all = allSections.flatMap(s => s.questions);
  if (!all.length) { toast('题库为空'); return; }
  startNewAttempt();
  setView('practice');
  practiceMode = currentMode = 'exam';
  currentSectionIdx = -1;
  currentQuestions = shuffle(all).slice(0, 50);
  currentIndex = 0;
  examState = { answers: {}, submitted: false };
  updateModeTabs();
  renderSidebar();
  startExam();
}

function updateModeTabs() {
  document.querySelectorAll('.mode-tab').forEach(tab => {
    tab.classList.toggle('active', tab.dataset.mode === practiceMode);
  });
}

function prevQuestion() {
  if (currentIndex > 0) {
    currentIndex--;
    renderQuestion();
  }
}

function nextQuestion() {
  if (currentIndex < currentQuestions.length - 1) {
    currentIndex++;
    renderQuestion();
    return;
  }
  // 已到当前列表末尾
  if (inExamSession()) return;   // 考试停在最后一题，等待交卷

  // 顺序练习中，章节/题型做完自动进入下一个题型
  if (practiceMode === 'sequential' && currentMode !== 'all' && currentMode !== 'wrong' && currentMode !== 'starred') {
    const idx = currentSectionIdx >= 0 ? currentSectionIdx : allSections.findIndex(s => s.title === currentMode);
    if (idx >= 0 && idx < allSections.length - 1) {
      const nextSec = allSections[idx + 1];
      currentMode = nextSec.title;
      currentSectionIdx = idx + 1;
      currentQuestions = [...nextSec.questions];
      currentIndex = 0;
      renderSidebar();
      renderQuestion();
      toast('已进入下一题型：' + nextSec.title);
      return;
    }
    // 最后一个题型也做完：切到全库视图进入完成页（显示全库统计）
    currentMode = 'all';
    currentSectionIdx = -1;
    currentQuestions = allSections.flatMap(s => s.questions);
    currentIndex = currentQuestions.length;
    renderSidebar();
    renderQuestion();
    return;
  }

  // 其他模式做完当前列表 → 显示完成页（此前会卡在最后一题）
  if (currentQuestions.length > 0) {
    currentIndex = currentQuestions.length;
    renderQuestion();
  }
}
