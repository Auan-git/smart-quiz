function selectAnswer(qIndex, optionIndex) {
  if (qIndex < 0 || qIndex >= currentQuestions.length) return;
  const q = currentQuestions[qIndex];
  if (isMulti(q)) return;   // 多选题走 toggleMulti + submitMulti
  if (optionIndex < 0 || optionIndex >= q.options.length) return;

  if (inExamSession()) {
    examState.answers[q.id] = optionIndex;   // 考试中只记会话：不判对错、不写进度、不显示解析
    renderQuestion();
    return;
  }

  attemptAnswered.add(q.id);   // 本次练习已作答 → 展示本次判分反馈
  appState.answers[q.id] = optionIndex;
  appState.correct[q.id] = (q.answer >= 0) ? (optionIndex === q.answer) : null;

  persist();
  updateStats();
  renderSidebar();
  renderQuestion();

  // 驾考宝典式：答对自动进入下一题（设置可关；考试中不自动跳）
  if (settings.autoNext !== false && q.answer >= 0 && optionIndex === q.answer) {
    clearTimeout(autoNextTimer);
    autoNextTimer = setTimeout(() => { if (!inExamSession()) nextQuestion(); }, 800);
  }
}

function toggleStar(qid, evt) {
  if (evt) evt.stopPropagation();
  appState.starred[qid] = !appState.starred[qid];
  persist();
  updateStats();
  renderQuestion();
}

// ===== SUBJECTIVE HANDLING（填空 / 简答 / 论述等无选项大题） =====
function saveDraft(qid, text) {
  draftMap[qid] = text;
  if (!appState.drafts) appState.drafts = {};
  appState.drafts[qid] = text;
  clearTimeout(saveDraft._timer);
  saveDraft._timer = setTimeout(() => persist(), 600);
}

function restoreDraft(qid) {
  draftMap[qid] = (appState.drafts && appState.drafts[qid]) || '';
  renderQuestion();
}

function revealAnswer(qid) {
  if (inExamSession()) return;   // 考试中不可查看参考答案
  revealedSet.add(qid);
  renderQuestion();
}

function selfGrade(qid, known) {
  if (inExamSession()) return;   // 考试中不自评，交卷后在练习模式进行
  attemptAnswered.add(qid);   // 本次练习已自评 → 展示本次自评状态
  if (appState.drafts) delete appState.drafts[qid];   // 作答完成，清掉遗留草稿
  appState.answers[qid] = -2;   // -2：主观题已作答（自评，非选项）
  appState.correct[qid] = known;
  persist();
  updateStats();
  renderSidebar();
  renderQuestion();
}

// ===== 选项打乱 / 多选作答 / 答题卡 =====
function needShuffleOptions() {
  return inExamSession() ? !!settings.shuffleExam : !!settings.shufflePractice;
}

function getOptionOrder(q) {
  if (!needShuffleOptions() || q.options.length < 2) return q.options.map((_, i) => i);
  const key = (inExamSession() ? 'e' : 'p') + q.id;
  if (!optionOrderCache[key]) {
    const arr = q.options.map((_, i) => i);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    optionOrderCache[key] = arr;
  }
  return optionOrderCache[key];
}

function toggleMulti(qIndex, realIdx) {
  if (qIndex < 0 || qIndex >= currentQuestions.length) return;
  const q = currentQuestions[qIndex];
  if (!isMulti(q)) return;
  if (inExamSession()) {
    const cur = examState.answers[q.id] || [];
    examState.answers[q.id] = cur.includes(realIdx) ? cur.filter(i => i !== realIdx) : [...cur, realIdx].sort((a, b) => a - b);
  } else {
    if (attemptAnswered.has(q.id)) return;   // 已判分请用「重新作答」
    const cur = multiDraft[q.id] || [];
    multiDraft[q.id] = cur.includes(realIdx) ? cur.filter(i => i !== realIdx) : [...cur, realIdx].sort((a, b) => a - b);
  }
  renderQuestion();
}

function submitMulti(qIndex) {
  if (qIndex < 0 || qIndex >= currentQuestions.length) return;
  const q = currentQuestions[qIndex];
  if (!isMulti(q) || inExamSession()) return;
  const sel = multiDraft[q.id] || [];
  if (!sel.length) { toast('请先勾选选项'); return; }
  attemptAnswered.add(q.id);
  appState.answers[q.id] = [...sel];
  appState.correct[q.id] = judgeAnswer(q, sel);
  persist();
  updateStats();
  renderSidebar();
  renderQuestion();
  if (settings.autoNext !== false && appState.correct[q.id]) {
    clearTimeout(autoNextTimer);
    autoNextTimer = setTimeout(() => { if (!inExamSession()) nextQuestion(); }, 800);
  }
}

function retryQuestion(qIndex) {
  if (qIndex < 0 || qIndex >= currentQuestions.length) return;
  const q = currentQuestions[qIndex];
  attemptAnswered.delete(q.id);
  delete multiDraft[q.id];
  if (!inExamSession()) {
    delete appState.answers[q.id];
    delete appState.correct[q.id];
    persist();
    updateStats();
    renderSidebar();
  }
  renderQuestion();
}
