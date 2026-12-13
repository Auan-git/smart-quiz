// ===== QUESTION RENDERING =====
function renderQuestion() {
  clearTimeout(autoNextTimer);   // 手动导航/切换时取消待触发的自动跳题
  const container = document.getElementById('questionContent');

  if (currentQuestions.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🎉</div>
        <h3>${currentMode === 'wrong' ? '没有错题！' : currentMode === 'starred' ? '还没有收藏题目' : '暂无题目'}</h3>
        <p style="margin-top:8px;color:var(--text-secondary)">
          ${currentMode === 'wrong' ? '答错的题和自评不会的题会出现在这里。' :
            currentMode === 'starred' ? '点击题目旁的星形按钮收藏题目。' :
            '点击右上角「导入题库」，用本地规则或 AI 解析后开始刷题。'}
        </p>
        ${currentMode !== 'wrong' && currentMode !== 'starred' ? `
        <button class="btn primary" style="margin:20px auto 0" onclick="openUploadModal()">导入题库</button>` : ''}
      </div>`;
    return;
  }

  if (currentIndex >= currentQuestions.length) {
    showCompletion();
    return;
  }

  const q = currentQuestions[currentIndex];
  const inExam = inExamSession();
  const inAttempt = attemptAnswered.has(q.id);   // 本次练习作答过才展示反馈；重新打开题目一律干净卷面
  const multi = isMulti(q);
  const userAnswer = inExam ? examState.answers[q.id] : (inAttempt ? appState.answers[q.id] : undefined);
  const isAnswered = multi ? (Array.isArray(userAnswer) && userAnswer.length > 0) : userAnswer !== undefined;
  const isCorrect = (inExam || !inAttempt) ? undefined : appState.correct[q.id];
  const total = currentQuestions.length;
  const hasAnswer = multi ? (Array.isArray(q.answer) && q.answer.length > 0) : (q.answer >= 0 && q.answer < q.options.length);
  const isSubjective = q.options.length === 0;   // 无选项题：填空 / 简答 / 论述等大题
  const revealed = !inExam && revealedSet.has(q.id);
  const optOrder = isSubjective ? [] : getOptionOrder(q);   // 选项打乱后的显示顺序（真实下标数组）
  const letterOf = (real) => String.fromCharCode(65 + Math.max(0, optOrder.indexOf(real)));
  const draftSel = multi
    ? (inExam ? (examState.answers[q.id] || []) : (inAttempt ? (userAnswer || []) : (multiDraft[q.id] || [])))
    : [];

  // 主观题：草稿作答 + 自评 + 参考答案；客观题：点选项作答（原逻辑）；考试中一律不显示对错与答案
  const bodyHtml = isSubjective ? (inExam ? `
    <div class="answer-draft">
      <div class="answer-draft-label">✍️ 草稿<span>主观题不计分；交卷后可在练习模式对照参考答案自评</span></div>
      <textarea placeholder="可在草稿区写下作答要点……" oninput="saveDraft('${q.id}', this.value)">${escapeHtml(draftMap[q.id] || '')}</textarea>
    </div>
  ` : `
    <div class="answer-draft">
      <div class="answer-draft-label">✍️ 我的作答 / 草稿<span>仅保存在本机，不会上传</span>${(appState.drafts && appState.drafts[q.id] && !draftMap[q.id] && !inAttempt) ? `<button class="btn small" onclick="restoreDraft('${q.id}')" style="margin-left:8px">📂 载入上次草稿</button>` : ''}</div>
      <textarea placeholder="先自己作答或写下要点，再对照参考答案自评……" oninput="saveDraft('${q.id}', this.value)">${escapeHtml(draftMap[q.id] || '')}</textarea>
    </div>
    <div class="self-grade">
      ${revealed ? '' : `<button class="btn primary" onclick="revealAnswer('${q.id}')">📖 显示参考答案</button>`}
      <button class="btn ${isAnswered && isCorrect ? 'success' : ''}" onclick="selfGrade('${q.id}', true)">✅ 会了</button>
      <button class="btn ${isAnswered && !isCorrect ? 'danger' : ''}" onclick="selfGrade('${q.id}', false)">❌ 不会</button>
      ${isAnswered ? `<span class="self-grade-status">已自评：${isCorrect ? '✅ 会了' : '❌ 不会'}（可点上面按钮修改）</span>` : ''}
    </div>
    ${revealed ? `
      <div class="explanation-box show">
        📖 参考答案${q.explanation ? '\n' + renderRich(q.explanation) : '\n（本题未提供参考答案）'}
      </div>
    ` : ''}
  `) : `
    <div class="options-list">
      ${optOrder.map((real, disp) => {
        const opt = q.options[real];
        const chosen = multi ? draftSel.includes(real) : userAnswer === real;
        const isRightOne = hasAnswer && (multi ? q.answer.includes(real) : real === q.answer);
        let cls = 'option-item' + (multi ? ' multi' : '');
        if (isAnswered && !inExam) {
          if (isRightOne) {
            cls += ' correct';
          } else if (chosen && !isCorrect) {
            cls += ' wrong';
          }
        }
        if (chosen) cls += ' selected';
        const mark = (isAnswered && !inExam && hasAnswer)
          ? (isRightOne ? '<span class="opt-mark ok">✓</span>' : (chosen ? '<span class="opt-mark no">✗</span>' : ''))
          : '';
        return `
          <button class="${cls}" aria-pressed="${chosen}" onclick="${multi ? `toggleMulti(${currentIndex}, ${real})` : `selectAnswer(${currentIndex}, ${real})`}">
            <span class="option-letter">${String.fromCharCode(65 + disp)}</span>
            <span style="white-space:pre-wrap">${renderRich(opt)}</span>
            ${mark}
          </button>`;
      }).join('')}
    </div>

    ${multi ? `
      <div class="self-grade">
        ${!inExam && !isAnswered ? `<button class="btn primary" onclick="submitMulti(${currentIndex})">✅ 提交答案</button>` : ''}
        ${!inExam && isAnswered ? `<button class="btn" onclick="retryQuestion(${currentIndex})">🔄 重新作答</button>` : ''}
        ${!inExam && !isAnswered ? `<span class="self-grade-status">多选题：勾选所有正确选项后点提交</span>` : ''}
      </div>
    ` : ''}

    ${!inExam && isAnswered && hasAnswer ? `
      <div class="explanation-box show">
        ${isCorrect ? '✅ 回答正确！' : '❌ 回答错误。'}
        ${q.explanation ? '\n💡 ' + renderRich(q.explanation) : ''}
        <br>📌 正确答案：${(multi ? q.answer : [q.answer]).map(i => letterOf(i) + '. ' + renderRich(q.options[i] || '')).join('；')}
      </div>
    ` : ''}

    ${!inExam && isAnswered && !hasAnswer ? `
      <div class="explanation-box show">
        ⚠️ 此题暂无标准答案。
        ${q.explanation ? '\n💡 ' + escapeHtml(q.explanation) : ''}
      </div>
    ` : ''}
  `;

  container.innerHTML = `
    <div class="question-header">
      <span class="question-badge">${currentIndex + 1} / ${total}</span>
      <div class="question-tools">
        <span class="question-source">${escapeHtml(getQuestionSource(q))}</span>
        <button class="btn small" onclick="toggleStar('${q.id}', event)" aria-label="收藏本题" aria-pressed="${!!appState.starred[q.id]}">
          <svg class="icon"><use href="#i-star"/></svg>
        </button>
        ${inExam ? '' : `<button class="btn small" onclick="openEditModal('${q.id}')" title="编辑本题"><svg class="icon"><use href="#i-edit"/></svg></button>`}
        ${inExam ? '' : `<button class="btn small" onclick="openAiModal()" title="AI 解析本题 / 追问"><svg class="icon"><use href="#i-ai"/></svg> AI 解析</button>`}
      </div>
    </div>
    <div class="question-text">${renderRich(q.question)}</div>
    ${bodyHtml}
    ${inExam ? renderExamCard() : ''}

    <div class="question-nav">
      <button class="btn" onclick="prevQuestion()" ${currentIndex === 0 ? 'disabled' : ''}>上一题</button>
      <div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:6px">
        <div class="progress-bar-wrap" style="width:100%">
          <div class="progress-bar-fill" style="width:${((currentIndex+1)/total*100).toFixed(1)}%"></div>
        </div>
        <span style="font-size:11px;color:var(--text-secondary)">${currentIndex+1} / ${total}</span>
      </div>
      <button class="btn primary" onclick="nextQuestion()">下一题</button>
    </div>

    ${inExam ? `
      <div style="text-align:center;margin-top:16px">
        <button class="btn danger" onclick="submitExam()">📝 交卷</button>
        <span class="exam-timer" id="examTimer" style="margin-left:16px"></span>
      </div>
    ` : ''}
  `;
  if (inExam) updateExamTimer();
}

function getQuestionSource(q) {
  if (!currentBank) return '';
  for (const s of currentBank.sections) {
    if (s.questions.some(sq => sq.id === q.id)) {
      return currentBank.name + ' · ' + s.title;
    }
  }
  return currentBank.name;
}

// ===== COMPLETION =====
function showCompletion() {
  const { total, answered, accuracy, correct, wrong } = summarizeProgress(currentQuestions, appState);

  document.getElementById('questionContent').innerHTML = `
    <div class="exam-result">
      <div class="exam-score">${accuracy}</div>
      <div class="exam-grade" style="font-size:24px;font-weight:700">
        🎉 已完成全部 ${total} 题！
      </div>
      <div style="margin-top:20px;color:var(--text-secondary);line-height:2">
        <p>✅ 已练习 ${answered} / ${total}</p>
        <p>📊 答对 ${correct} 题 · 答错 ${wrong} 题</p>
      </div>
      <div style="margin-top:24px;display:flex;gap:12px;justify-content:center">
        <button class="btn primary" onclick="resetAndRetry()">🔄 重新开始</button>
        <button class="btn" onclick="selectMode('all')">📋 全部题目</button>
      </div>
    </div>`;
}

function resetAndRetry() {
  startNewAttempt();
  currentIndex = 0;
  if (practiceMode === 'random') {
    currentQuestions = shuffle([...currentQuestions]);
  }
  renderQuestion();
}
