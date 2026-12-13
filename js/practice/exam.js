function jumpToQuestion(i) {
  if (i < 0 || i >= currentQuestions.length) return;
  currentIndex = i;
  renderQuestion();
}

function renderExamCard() {
  return `
    <div class="exam-card">
      <div class="exam-card-title">📋 答题卡（点击题号跳转）</div>
      <div class="exam-card-grid">
        ${currentQuestions.map((qq, i) => {
          const ans = examState.answers[qq.id];
          const done = Array.isArray(ans) ? ans.length > 0 : ans !== undefined;
          return `<span class="exam-card-item${done ? ' done' : ''}${i === currentIndex ? ' current' : ''}" onclick="jumpToQuestion(${i})">${i + 1}</span>`;
        }).join('')}
      </div>
    </div>`;
}

// ===== EXAM MODE =====
function inExamSession() {
  return practiceMode === 'exam' && !!examState && !examState.submitted;
}

function startExam() {
  stopExam();
  examSeconds = 0;
  updateExamTimer();
  examTimer = setInterval(() => {
    examSeconds++;
    updateExamTimer();
    if (examSeconds >= EXAM_LIMIT_SECONDS && inExamSession()) {
      toast('⏱ 考试时间到，已自动交卷');
      submitExam();
    }
  }, 1000);
  renderQuestion();
}

function stopExam() {
  if (examTimer) {
    clearInterval(examTimer);
    examTimer = null;
  }
}

function updateExamTimer() {
  const el = document.getElementById('examTimer');
  if (el) {
    const remain = Math.max(0, EXAM_LIMIT_SECONDS - examSeconds);
    const m = Math.floor(remain / 60);
    const s = remain % 60;
    el.textContent = `⏱ 剩余 ${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  }
}

function submitExam() {
  if (!examState || examState.submitted) return;
  stopExam();
  examState.submitted = true;

  // 客观题（有标准答案）计分并合并进练习进度（错题本/统计生效）；主观题、无标准答案题不计分
  let correct = 0, wrong = 0, scored = 0, answered = 0, subjective = 0, noKnown = 0;
  const rows = [];
  const secMap = {};
  for (const s of allSections) for (const qq of s.questions) secMap[qq.id] = s.title;
  const secScore = {};   // 按分组/题型汇总得分（仅计分题）
  currentQuestions.forEach((q, i) => {
    const ua = examState.answers[q.id];
    const hasUa = Array.isArray(ua) ? ua.length > 0 : ua !== undefined;
    if (hasUa) answered++;
    if (q.options.length === 0) {
      subjective++;
      rows.push(`<div class="review-row"><span class="review-no">第${i + 1}题</span><span class="review-tag">✍️ 主观题·不计分</span><span class="review-q">${escapeHtml(q.question)}</span></div>`);
      return;
    }
    const hasAns = isMulti(q) ? q.answer.length > 0 : (q.answer >= 0 && q.answer < q.options.length);
    if (!hasAns) {
      noKnown++;
      rows.push(`<div class="review-row"><span class="review-no">第${i + 1}题</span><span class="review-tag">⚠️ 无标准答案·不计分</span><span class="review-q">${escapeHtml(q.question)}</span></div>`);
      return;
    }
    scored++;
    const ok = judgeAnswer(q, ua);
    const t = secMap[q.id] || '其他';
    if (!secScore[t]) secScore[t] = { c: 0, n: 0 };
    secScore[t].n++;
    if (ok) { correct++; secScore[t].c++; }
    else if (hasUa) wrong++;
    if (hasUa) {
      appState.answers[q.id] = ua;
      appState.correct[q.id] = ok;
    }
    rows.push(`<div class="review-row ${ok ? 'ok' : 'bad'}"><span class="review-no">第${i + 1}题</span><span class="review-tag">${ok ? '✅' : hasUa ? '❌' : '⬜ 未作答'}</span><span class="review-q">${escapeHtml(q.question)}</span><span class="review-ans">你的答案：${hasUa ? answerToLetters(ua) : '—'} · 正确答案：${answerToLetters(q.answer)}</span></div>`);
  });
  const score = scored > 0 ? Math.round(correct / scored * 100) : 0;

  appState.examHistory = appState.examHistory || [];
  appState.examHistory.push({
    date: new Date().toISOString(),
    score, correct, total: scored, time: examSeconds
  });
  persist();
  updateStats();
  renderSidebar();

  const m = Math.floor(examSeconds / 60);
  const s = examSeconds % 60;
  const notAnswered = scored - correct - wrong;
  const secSummary = Object.entries(secScore).map(([t, v]) => escapeHtml(t) + ' ' + v.c + '/' + v.n).join(' · ');

  document.getElementById('questionContent').innerHTML = `
    <div class="exam-result">
      <div class="exam-score">${score}</div>
      <div class="exam-grade" style="color:${score >= 60 ? 'var(--success)' : 'var(--danger)'};font-size:24px;font-weight:700">
        ${score >= 90 ? '🏆 优秀！' : score >= 60 ? '👍 及格' : '💪 继续努力'}
      </div>
      <div style="margin-top:20px;color:var(--text-secondary);line-height:2">
        <p>⏱ 用时: ${m}分${s}秒</p>
        <p>✅ 计分题正确: ${correct} / ${scored}${wrong ? `（❌ 错 ${wrong} 题）` : ''}${notAnswered ? `（⬜ 未答 ${notAnswered} 题）` : ''}</p>
        <p>📝 已答: ${answered} / ${currentQuestions.length}</p>
        <p>✍️ 不计分: 主观题 ${subjective} 题${noKnown ? ` · 无标准答案 ${noKnown} 题` : ''}</p>
        <p>📊 分组得分：${secSummary || '—'}</p>
      </div>
      <div style="margin-top:24px;display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
        <button class="btn primary" onclick="setPracticeMode('sequential')">返回练习</button>
        ${wrong ? `<button class="btn danger" onclick="setPracticeMode('wrong')">❌ 错题重做（${wrong}）</button>` : ''}
        <button class="btn" onclick="setPracticeMode('exam')">再来一次</button>
      </div>
      <div class="exam-review">
        <div class="exam-review-title">📋 逐题回顾</div>
        ${rows.join('')}
      </div>
    </div>`;
}

// ===== 考试成绩单 =====
function openHistoryModal() {
  renderExamHistory();
  openModal('historyModal');
}

function renderExamHistory() {
  const list = document.getElementById('historyList');
  const h = (appState.examHistory || []).slice().reverse();
  if (!h.length) {
    list.innerHTML = '<div style="color:var(--text-secondary);padding:16px;text-align:center">暂无考试记录，去「📝 模拟考试」考一场吧</div>';
    return;
  }
  list.innerHTML = h.map(e => {
    const d = new Date(e.date);
    const mm = Math.floor((e.time || 0) / 60);
    const ss = (e.time || 0) % 60;
    return `
      <div class="history-row">
        <span class="history-score" style="color:${e.score >= 60 ? 'var(--success)' : 'var(--danger)'}">${e.score}</span>
        <div class="history-info">
          <div>${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</div>
          <div class="history-meta">✅ ${e.correct}/${e.total} · ⏱ ${mm}分${ss}秒</div>
        </div>
      </div>`;
  }).join('');
}

function clearExamHistory() {
  if (!confirm('确定清空全部考试记录吗？')) return;
  appState.examHistory = [];
  persist();
  renderExamHistory();
  toast('考试记录已清空');
}
