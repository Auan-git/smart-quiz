// ===== 题目编辑 / 手动加题 =====
let editingQuestionId = null;

function findQuestion(qid) {
  for (const s of allSections) {
    const q = s.questions.find(x => x.id === qid);
    if (q) return q;
  }
  return null;
}

function openEditModal(qid) {
  if (!allSections.length) { toast('请先创建或导入题库'); return; }
  editingQuestionId = qid || null;
  const sel = document.getElementById('editSection');
  sel.innerHTML = allSections.map((s, i) => '<option value="' + i + '">' + escapeHtml(s.title) + '</option>').join('') + '<option value="-1">➕ 新分组…</option>';
  const q = qid ? findQuestion(qid) : null;
  document.getElementById('editModalTitle').innerHTML = (q ? '✏️ 编辑题目' : '➕ 手动加题') +
    ' <button class="modal-close" onclick="closeModal(\'editModal\')">✕</button>';
  const judgePair = (q) => q.options.length === 2 && q.options[0] === '正确' && q.options[1] === '错误';
  if (q) {
    const secIdx = allSections.findIndex(s => s.questions.includes(q));
    sel.value = String(secIdx >= 0 ? secIdx : 0);
    document.getElementById('editQuestion').value = q.question;
    document.getElementById('editOptions').value = q.options.join('\n');
    document.getElementById('editAnswer').value = isMulti(q)
      ? answerToLetters(q.answer)
      : judgePair(q) ? (q.answer === 0 ? '对' : q.answer === 1 ? '错' : '')
      : q.answer >= 0 ? String.fromCharCode(65 + q.answer)
      : (q.explanation || '');
    document.getElementById('editExplanation').value = (isMulti(q) || (!judgePair(q) && q.answer >= 0)) ? q.explanation : '';
    document.getElementById('editType').value = isMulti(q) ? 'multi'
      : q.options.length === 0 ? 'subject'
      : judgePair(q) ? 'judge' : 'single';
  } else {
    const curIdx = currentSectionIdx >= 0 ? currentSectionIdx : allSections.findIndex(s => s.title === currentMode);
    sel.value = String(curIdx >= 0 ? curIdx : 0);
    document.getElementById('editQuestion').value = '';
    document.getElementById('editOptions').value = '';
    document.getElementById('editAnswer').value = '';
    document.getElementById('editExplanation').value = '';
    document.getElementById('editType').value = 'single';
  }
  onEditTypeChange();
  openModal('editModal');
}

function onEditTypeChange() {
  const t = document.getElementById('editType').value;
  const optRow = document.getElementById('editOptionsRow');
  const optBox = document.getElementById('editOptions');
  optRow.style.display = (t === 'subject') ? 'none' : '';
  if (t === 'judge') {
    optBox.value = '正确\n错误';
    optBox.disabled = true;
  } else {
    optBox.disabled = false;
    if (optBox.value === '正确\n错误') optBox.value = '';
  }
}

function saveQuestionEdit() {
  const type = document.getElementById('editType').value;
  const stem = document.getElementById('editQuestion').value.trim();
  if (!stem) { toast('题干不能为空'); return; }
  let options = type === 'subject' ? []
    : document.getElementById('editOptions').value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (type === 'judge') options = ['正确', '错误'];
  if ((type === 'single' || type === 'multi') && options.length < 2) { toast('选择题至少需要两个选项'); return; }
  const ansText = document.getElementById('editAnswer').value.trim();
  const expText = document.getElementById('editExplanation').value.trim();

  let answer;
  let explanation = expText;
  if (type === 'subject') {
    answer = -1;
    if (ansText) explanation = '答案：' + ansText + (expText ? '\n' + expText : '');
    if (!ansText && !expText) { toast('请填写参考答案或解析'); return; }
  } else {
    const parsed = parseAnswerText(ansText, options);
    if (type === 'multi') {
      answer = Array.isArray(parsed.answer) ? parsed.answer : (typeof parsed.answer === 'number' && parsed.answer >= 0 ? [parsed.answer] : null);
      if (!answer) { toast('多选题答案请填正确选项字母（如 AC）'); return; }
    } else if (type === 'judge') {
      if (parsed.answer < 0 || Array.isArray(parsed.answer)) { toast('判断题答案请填 对 / 错'); return; }
      answer = parsed.answer;
    } else {
      answer = Array.isArray(parsed.answer) ? parsed.answer[0] : parsed.answer;
    }
    if (parsed.note) explanation = explanation ? '答案：' + parsed.note + '\n' + explanation : '答案：' + parsed.note;
  }

  // 分组定位（支持新建分组）
  let secIdx = parseInt(document.getElementById('editSection').value, 10);
  if (secIdx === -1 || isNaN(secIdx)) {
    const title = prompt('新分组名称：', '新增分组');
    if (!title || !title.trim()) return;
    allSections.push({ title: title.trim(), type: 'custom', questions: [] });
    secIdx = allSections.length - 1;
  }
  const sec = allSections[secIdx];

  if (editingQuestionId) {
    const q = findQuestion(editingQuestionId);
    if (!q) { toast('题目不存在'); return; }
    for (const s of allSections) {
      const idx = s.questions.indexOf(q);
      if (idx >= 0 && s !== sec) s.questions.splice(idx, 1);
    }
    if (!sec.questions.includes(q)) sec.questions.push(q);
    q.question = stem;
    q.options = options;
    q.answer = answer;
    q.explanation = explanation;
    // 选项/答案可能已变，旧作答记录作废
    delete appState.answers[q.id];
    delete appState.correct[q.id];
    attemptAnswered.delete(q.id);
    delete multiDraft[q.id];
    toast('题目已保存');
  } else {
    sec.questions.push({
      id: (currentBank ? currentBank.id : 'bank') + '_q' + Date.now().toString(36),
      question: stem,
      options,
      answer,
      explanation
    });
    toast('已添加 1 题');
  }
  persistBanks();
  persist();
  closeModal('editModal');
  selectMode(currentMode === 'exam' || currentMode === 'wrong' || currentMode === 'starred' ? 'all' : currentMode, undefined, currentSectionIdx);
}
