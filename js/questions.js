const { normalizeSections, parseAnswerText, judgeAnswer, answerToLetters, isMulti, shuffle, shufflePreferUndone, mergeSections } = (() => {
  function normalizeAnswer(a, optCount) {
    // 多选：正确下标数组（去重、排序、剔除非法项）
    if (Array.isArray(a)) {
      const idxs = [...new Set(a.map(x => normalizeAnswer(x, optCount)).filter(x => x >= 0))].sort((p, q) => p - q);
      return idxs.length ? idxs : -1;
    }
    let val = -1;
    if (typeof a === 'number' && Number.isFinite(a)) {
      val = Math.trunc(a);
    } else if (typeof a === 'string') {
      const s = a.trim();
      if (/^[A-Ha-h]$/.test(s)) val = s.toUpperCase().charCodeAt(0) - 65;
      else if (/^-?\d+$/.test(s)) val = parseInt(s, 10);
    }
    if (val < 0) return -1;
    if (optCount > 0 && val >= optCount) {
      // 兼容模型输出 1-based（如 answer:2 表示 B 但只有 2 个选项的情况很少见，仅做越界纠正）
      if (val - 1 >= 0 && val - 1 < optCount && val === optCount) return val - 1;
      return -1;
    }
    return val;
  }

  function isMulti(q) {
    return Array.isArray(q.answer);
  }

  // 统一判定：单选比下标，多选比集合
  function judgeAnswer(q, userAnswer) {
    if (Array.isArray(q.answer)) {
      if (!Array.isArray(userAnswer)) return false;
      const a = [...q.answer].sort((x, y) => x - y).join(',');
      const b = [...new Set(userAnswer)].sort((x, y) => x - y).join(',');
      return a !== '' && a === b;
    }
    return q.answer >= 0 && userAnswer === q.answer;
  }

  // 答案显示：下标 → 字母
  function answerToLetters(val) {
    if (Array.isArray(val)) return val.map(i => String.fromCharCode(65 + i)).join('、');
    if (typeof val === 'number' && val >= 0) return String.fromCharCode(65 + val);
    return '—';
  }

  // 解析答案文本（字母 / 判断词 / 自由文本）；本地解析与手动编辑共用
  function parseAnswerText(ansText, options) {
    const t = String(ansText || '').trim();
    if (!t) return { answer: -1, options, note: '' };
    const judgeYes = /^(?:正确|对|是|√|✓|T|True|YES|Y)$/i;
    const judgeNo = /^(?:错误|错|否|×|✗|F|False|NO|N)$/i;
    if (options.length === 0) {
      if (judgeYes.test(t)) return { answer: 0, options: ['正确', '错误'], note: '' };
      if (judgeNo.test(t)) return { answer: 1, options: ['正确', '错误'], note: '' };
      return { answer: -1, options, note: t };
    }
    const isJudge = options.length === 2 && options[0] === '正确' && options[1] === '错误';
    if (isJudge) {
      if (judgeYes.test(t)) return { answer: 0, options, note: '' };
      if (judgeNo.test(t)) return { answer: 1, options, note: '' };
    }
    if (/^[A-Ha-h](?:[\s,，、/及和与]*[A-Ha-h])*$/.test(t)) {
      const idxs = [...new Set(t.match(/[A-Ha-h]/g).map(c => c.toUpperCase().charCodeAt(0) - 65))].filter(i => i < options.length).sort((x, y) => x - y);
      if (idxs.length) return { answer: idxs.length > 1 ? idxs : idxs[0], options, note: '' };
    }
    const m = t.match(/^\s*(?:选项)?([A-Ha-h])(?:\s|$|[,，.．;；])/);
    if (m) {
      const idx = m[1].toUpperCase().charCodeAt(0) - 65;
      if (idx >= 0 && idx < options.length) return { answer: idx, options, note: '' };
    }
    return { answer: -1, options, note: t };
  }

  function normalizeSections(parsed) {
    let rawSecs = [];
    if (Array.isArray(parsed)) {
      rawSecs = [{ title: '题目', questions: parsed }];
    } else if (parsed && Array.isArray(parsed.sections)) {
      rawSecs = parsed.sections;
    } else if (parsed && Array.isArray(parsed.questions)) {
      rawSecs = [{ title: parsed.title || '题目', questions: parsed.questions }];
    }
    const out = [];
    for (const sec of rawSecs) {
      if (!sec || !Array.isArray(sec.questions)) continue;
      const questions = [];
      for (const q of sec.questions) {
        if (!q) continue;
        const stem = String(q.question ?? q.title ?? q.text ?? '').trim();
        let options = Array.isArray(q.options) ? q.options.map(o => {
          if (typeof o === 'string') return o;
          if (o && typeof o === 'object') return String(o.text ?? o.content ?? '');
          return '';
        }) : [];
        // 去掉 A. / B) 等前缀
        options = options.map(o => String(o).replace(/^\s*\(?[A-Ha-h]\)?[\.\、\)\:：]\s*/, '').trim()).filter(o => o.length > 0);
        if (!stem && options.length === 0) continue;
        questions.push({
          question: stem || '（题干缺失）',
          options,
          answer: normalizeAnswer(q.answer ?? q.correct ?? q.answerIndex, options.length),
          explanation: String(q.explanation ?? q.analysis ?? q.reason ?? '').trim()
        });
      }
      if (questions.length > 0) {
        out.push({ title: String(sec.title || '题目').trim() || '题目', type: 'custom', questions });
      }
    }
    return out;
  }

  function mergeSections(target, incoming) {
    for (const sec of incoming) {
      const exist = target.find(s => s.title === sec.title);
      if (exist) exist.questions.push(...sec.questions);
      else target.push({ ...sec, questions: [...sec.questions] });
    }
  }

  // ===== UTILITIES =====
  function shufflePreferUndone(questions) {
    // 随机练习优先未做题：未做的打乱在前，做过的打乱在后
    const undone = questions.filter(q => appState.answers[q.id] === undefined);
    const done = questions.filter(q => appState.answers[q.id] !== undefined);
    return [...shuffle(undone), ...shuffle(done)];
  }

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  return { normalizeSections, parseAnswerText, judgeAnswer, answerToLetters, isMulti, shuffle, shufflePreferUndone, mergeSections };
})();
