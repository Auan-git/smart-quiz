// ============================================================
// 本地快速解析（免 API）：纯规则识别标准试卷格式
// 支持：题号（1. / 1、/ 1) / （1））、选项行（A. / A) / A．，同行多选项亦可）、
//      答案行（答案：X / 【答案】X / Answer: X）、解析行（解析：…）、
//      分组标题（一、单选题 / Part A / Unit 1 / Passage 2 等）
// ============================================================
function localParse(text) {
  const lines = String(text).split(/\r?\n/);
  const qNumRe = /^\s*(?:[（(]\s*)?(\d{1,3})\s*[.、．)）]\s*(.*)$/;
  const optMarker = /(?<![A-Za-z0-9])([A-Ha-h])\s*[.、．)）:：]\s*/g;   // 允许 A. 紧贴中文标点/句读
  const optLineRe = /^\s*([A-Ha-h])\s*[.、．)）:：]\s*(.*)$/;
  const ansRe = /^\s*(?:【\s*答案\s*】|答案|参考答案|Answer)\s*[:：]?\s*(.*)$/i;
  const expRe = /^\s*(?:【\s*(?:解析|分析|详解)\s*】|解析|分析|详解|解释|Analysis|Explain(?:ation)?)\s*[:：]?\s*(.*)$/i;
  const secRe = /^\s*(?:[一二三四五六七八九十]{1,3}[、.．]\s*\S|[壹贰叁肆伍陆柒捌玖拾]+[、.]\s*\S|(?:Part|Section|Unit|Passage|Chapter)\s*[A-Z0-9]+).*$/i;
  const secTypeRe = /^\s*\S{0,12}(?:单选题|多选题|选择题|判断题|填空题|简答题|简述题|论述题|计算题|名词解释|问答题)\s*$/;
  const judgeYes = /^(?:正确|对|是|√|✓|T|True|YES|Y)$/i;
  const judgeNo = /^(?:错误|错|否|×|✗|F|False|NO|N)$/i;

  const sections = [];
  let sec = { title: '题目', questions: [] };
  let q = null;
  let mode = 'stem';   // stem | options | exp

  function saveQuestion() {
    if (!q) return;
    const stem = q.stemLines.join('\n').trim();
    const rawOptions = q.options.map(o => o.trim()).filter(o => o.length > 0);
    const parsedAns = parseAnswerText(q.answerText.trim(), rawOptions);
    const options = parsedAns.options;
    const answer = parsedAns.answer;

    // 无标准答案的题：把答案文本并入解析（主观题参考答案）
    const expLines = q.expLines.slice();
    if (answer < 0 && parsedAns.note) {
      expLines.unshift('答案：' + parsedAns.note);
    }

    if (stem || options.length > 0) {
      sec.questions.push({
        question: stem || '（题干缺失）',
        options,
        answer,
        explanation: expLines.join('\n').trim()
      });
    }
    q = null;
    mode = 'stem';
  }

  function saveSection() {
    saveQuestion();
    if (sec.questions.length > 0) sections.push(sec);
    sec = null;
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    // 分组标题（在两题之间出现；不与题号行冲突）
    if ((secRe.test(line) || secTypeRe.test(line)) && !qNumRe.test(line) && line.length <= 40) {
      saveSection();
      sec = { title: line.replace(/[：:]+$/, ''), questions: [] };
      continue;
    }

    // 新题号 → 保存上一题
    const qm = line.match(qNumRe);
    if (qm && !optLineRe.test(qm[2]) ) {
      saveQuestion();
      q = { stemLines: [qm[2].trim()], options: [], answerText: '', expLines: [] };
      mode = 'stem';
      // 题干同行内联选项：1. 题干 A. 甲 B. 乙 …
      splitInlineOptions(q);
      continue;
    }

    if (!q) continue;   // 题目开始前的杂行忽略

    // 选项行（支持一行多个选项）
    if (optLineRe.test(line)) {
      const parts = splitOptionsLine(line);
      if (parts.length) {
        q.options.push(...parts);
        mode = 'options';
        continue;
      }
    }

    // 答案行
    const am = line.match(ansRe);
    if (am) {
      q.answerText = am[1] || '';
      mode = 'ans';
      continue;
    }

    // 解析行
    const em = line.match(expRe);
    if (em) {
      q.expLines.push(em[1] || '');
      mode = 'exp';
      continue;
    }

    // 续行：归入当前字段
    if (mode === 'ans') {
      q.answerText += '\n' + line;   // 答案续行并入答案
    } else if (mode === 'exp') {
      q.expLines.push(line);
    } else if (mode === 'options') {
      q.expLines.push(line);   // 选项后的无标记文字按解析处理
      mode = 'exp';
    } else {
      q.stemLines.push(line);
      splitInlineOptions(q);
    }
  }
  saveSection();

  function splitOptionsLine(line) {
    const out = [];
    optMarker.lastIndex = 0;
    let last = null, m;
    while ((m = optMarker.exec(line))) {
      if (last !== null) out.push(line.slice((last.index + last[0].length), m.index).trim());
      last = m;
    }
    if (last !== null) out.push(line.slice((last.index + last[0].length)).trim());
    // 至少两个标记才认为是“同行多选项”，单个标记按普通选项行处理
    return out.length >= 2 ? out : (optLineRe.test(line) ? [line.replace(optLineRe, '$2').trim()] : out);
  }

  function splitInlineOptions(q) {
    // 题干行里混有多个选项标记时拆出来
    const lastLine = q.stemLines[q.stemLines.length - 1] || '';
    optMarker.lastIndex = 0;
    const marks = lastLine.match(optMarker);
    if (marks && marks.length >= 2) {
      optMarker.lastIndex = 0;
      const parts = [];
      let last = null, m;
      while ((m = optMarker.exec(lastLine))) {
        if (last !== null) parts.push(lastLine.slice((last.index + last[0].length), m.index).trim());
        else q.stemLines[q.stemLines.length - 1] = lastLine.slice(0, m.index).trim();
        last = m;
      }
      if (last !== null) parts.push(lastLine.slice((last.index + last[0].length)).trim());
      q.options.push(...parts.filter(p => p.length > 0));
    }
  }

  if (sections.length === 0) return [];
  return sections;
}
