// 无标准答案的客观题只算进度，兼容旧版本已经写入 correct=true 的记录。
function summarizeProgress(questions, state) {
  let answered = 0, correct = 0, wrong = 0, starred = 0;
  for (const q of questions) {
    if (state.starred[q.id]) starred++;
    if (state.answers[q.id] === undefined) continue;
    answered++;
    if (q.options.length && !(Array.isArray(q.answer) ? q.answer.length : q.answer >= 0 && q.answer < q.options.length)) continue;
    if (state.correct[q.id] === true) correct++;
    if (state.correct[q.id] === false) wrong++;
  }
  const scored = correct + wrong;
  return {
    total: questions.length, answered, correct, wrong, starred,
    unscored: answered - scored,
    accuracy: scored ? Math.round(correct * 100 / scored) + '%' : '—',
    percent: questions.length ? Math.round(answered * 100 / questions.length) : 0
  };
}

function updateStats() {
  const stats = summarizeProgress(allSections.flatMap(s => s.questions), appState);
  const {total, answered, accuracy, wrong, starred} = stats;
  const values = {
    statTotal: total, statDone: answered, statAccuracy: accuracy, statWrong: wrong,
    statStar: starred, wrongCount: wrong + '题', starCount: starred + '题'
  };
  for (const [id, value] of Object.entries(values)) document.getElementById(id).textContent = value;
  if (document.body.dataset.view === 'home') Home.render(stats);
}
