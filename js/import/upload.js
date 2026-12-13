let pendingSections = null;    // 解析完成待保存的题库
let pendingRawFile = null;     // 上传的文件（供命名参考）
let parsing = false;

function logParse(msg, cls) {
  const log = document.getElementById('parseLog');
  const line = document.createElement('div');
  if (cls) line.className = cls;
  line.textContent = msg;
  log.appendChild(line);
  log.scrollTop = log.scrollHeight;
}

function setParseProgress(done, total, statusText) {
  const pct = total > 0 ? Math.round(done / total * 100) : 0;
  document.getElementById('parseBar').style.width = pct + '%';
  document.getElementById('parsePercent').textContent = pct + '%';
  if (statusText) document.getElementById('parseStatus').textContent = statusText;
}

function setParseStatus(text, cls) {
  const st = document.getElementById('parseStatus');
  st.textContent = text;
  st.className = cls || '';
}

function showParseError(msg) {
  document.getElementById('parseErrorMsg').textContent = msg;
  const box = document.getElementById('parseError');
  box.classList.add('show');
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function hideParseError() {
  document.getElementById('parseError').classList.remove('show');
}

async function startLocalParse() {
  if (parsing) return;
  hideParseError();
  const paste = document.getElementById('pasteArea').value.trim();
  const file = pendingRawFile;
  let text = '';
  if (file) {
    if (/\.jsonl?$/i.test(file.name)) { startParse(); return; }   // JSON/JSONL 走原导入
    try { text = await readFileAsText(file); }
    catch (e) { showParseError('读取文件失败：' + e.message); return; }
  }
  if (paste) text = text ? text + '\n\n' + paste : paste;
  if (!text.trim()) {
    if (file) {
      showParseError('文件「' + file.name + '」没有读到文本内容。\n· .docx 需要是文字版（扫描图片无法识别）\n· 也可以把题目文本直接粘贴到下方文本框');
    } else {
      toast('请先选择文件或粘贴题目文本');
    }
    return;
  }

  document.getElementById('parseProgress').classList.add('show');
  document.getElementById('previewBox').classList.remove('show');
  document.getElementById('parseLog').innerHTML = '';
  setParseProgress(1, 1, '⚡ 本地规则解析…');
  logParse('⚡ 本地快速解析：纯规则识别，不调用大模型、不需要 API', 'ok');

  const parsed = normalizeSections({ sections: localParse(text) });
  const total = parsed.reduce((a, s) => a + s.questions.length, 0);
  if (!total) {
    setParseStatus('❌ 本地解析没有识别出题目', 'err');
    showParseError('本地规则解析未识别出题目。要求格式：\n· 题号行：1. / 1、/ 1) 开头\n· 选项行：A. / A) 开头（一行一个或一行多个均可）\n· 答案行：答案：A / 【答案】A（填空简答可直接写答案文字）\n· 解析行：解析：…（可选）\n格式较乱时请用「🤖 开始 AI 解析」。');
    return;
  }
  logParse('✅ 识别出 ' + parsed.length + ' 个分组、共 ' + total + ' 题', 'ok');
  const noAns = parsed.reduce((a, s) => a + s.questions.filter(q => q.answer < 0 && q.options.length > 0).length, 0);
  if (noAns) logParse('ℹ️ ' + noAns + ' 道选择题未识别出标准答案，将标记为「无标准答案」', '');
  setParseProgress(1, 1, '解析完成');
  finishParseSuccess(parsed, 0);
}

async function startParse() {
  if (parsing) return;
  const paste = document.getElementById('pasteArea').value.trim();
  const file = pendingRawFile;

  let text = '';
  let isJsonImport = false;

  hideParseError();

  if (file && /\.jsonl?$/i.test(file.name)) {
    try {
      const raw = await file.text();
      if (/\.jsonl$/i.test(file.name)) {
        const questions = raw.split(/\r?\n/).filter(l => l.trim()).map(l => JSON.parse(l));
        pendingSections = normalizeSections({ questions });
      } else {
        pendingSections = normalizeSections(JSON.parse(raw));
      }
      if (!pendingSections.length) throw new Error('未解析到题目');
      isJsonImport = true;
    } catch (e) {
      showParseError('JSON 导入失败：' + e.message + '\n请确认文件是本工具导出的题库 JSON 格式。');
      return;
    }
  } else {
    if (file) {
      try { text = await readFileAsText(file); }
      catch (e) {
        showParseError('读取文件失败：' + e.message);
        return;
      }
    }
    if (paste) text = text ? text + '\n\n' + paste : paste;

    if (!text.trim()) {
      if (file) {
        showParseError(`文件「${file.name}」没有读到文本内容。\n· .docx 需要是文字版（扫描图片无法识别）\n· 也可以把题目文本直接粘贴到下方文本框`);
      } else {
        toast('请先选择文件或粘贴题目文本');
      }
      return;
    }
    if (!settings.apiKey || !settings.apiBase) {
      toast('请先在「设置」中配置大模型 API');
      openSettingsModal();
      return;
    }
  }

  // JSON 导入直接进入结果
  if (isJsonImport) {
    finishParseSuccess(null, 0);
    return;
  }

  parsing = true;
  const btn = document.getElementById('btnParse');
  btn.disabled = true;
  btn.textContent = '⏳ 解析中…';
  document.getElementById('parseProgress').classList.add('show');
  document.getElementById('previewBox').classList.remove('show');
  document.getElementById('parseLog').innerHTML = '';
  setParseStatus('准备解析…', '');
  pendingSections = null;

  const chunks = chunkText(text);
  logParse(`文本共 ${text.length} 字符，分为 ${chunks.length} 段调用大模型解析（模型: ${settings.model}）`);
  // 滚动到进度区，避免"看起来没反应"
  document.getElementById('parseProgress').scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  const merged = [];
  let failed = 0;
  const t0 = Date.now();
  let cur = 0;
  const elapsedTimer = setInterval(() => {
    const st = document.getElementById('parseStatus');
    if (st && parsing) {
      st.textContent = `正在解析第 ${cur + 1}/${chunks.length} 段…（已用 ${Math.round((Date.now() - t0) / 1000)} 秒）`;
    }
  }, 1000);

  try {
    for (let i = 0; i < chunks.length; i++) {
      cur = i;
      setParseProgress(i, chunks.length, `正在解析第 ${i + 1}/${chunks.length} 段…`);
      let parsed = null;
      for (let attempt = 1; attempt <= 2 && !parsed; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 120000);
        try {
          const content = await callLLM(chunks[i], controller.signal);
          parsed = extractJSON(content);
          if (!parsed) logParse(`第 ${i + 1} 段：模型输出无法解析为 JSON（第${attempt}次尝试）`, 'err');
        } catch (e) {
          const msg = e.name === 'AbortError' ? '请求超时（120秒）' : e.message;
          logParse(`第 ${i + 1} 段：${msg}（第${attempt}次尝试）`, 'err');
        } finally {
          clearTimeout(timer);
        }
      }
      if (parsed) {
        const secs = normalizeSections(parsed);
        if (secs.length) {
          mergeSections(merged, secs);
          const n = secs.reduce((a, s) => a + s.questions.length, 0);
          logParse(`第 ${i + 1} 段：解析出 ${n} 题`, 'ok');
        } else {
          logParse(`第 ${i + 1} 段：没有有效题目`, 'err');
          failed++;
        }
      } else {
        failed++;
      }
    }
  } finally {
    // 无论成功失败，按钮状态必须恢复
    clearInterval(elapsedTimer);
    parsing = false;
    btn.disabled = false;
    btn.textContent = '🔄 重新解析';
  }

  setParseProgress(chunks.length, chunks.length, '');

  if (merged.length === 0) {
    setParseStatus('❌ 解析失败：没有得到任何题目', 'err');
    logParse('没有得到任何题目。', 'err');
    showParseError(
      '没有解析出任何题目，可能的原因：\n' +
      '· API 配置有误或额度不足 —— 点下方「检查 API 设置」\n' +
      '· 题目文本格式过于特殊 —— 试试更常规的格式（题号 + 选项 + 答案）\n' +
      '· 网络不稳定 —— 稍后点「重试解析」'
    );
    return;
  }

  finishParseSuccess(merged, failed);
}

function finishParseSuccess(merged, failed) {
  if (merged) pendingSections = merged;
  const total = pendingSections.reduce((a, s) => a + s.questions.length, 0);
  document.getElementById('parseProgress').classList.add('show');
  if (failed > 0) {
    setParseStatus(`⚠️ 解析完成（${failed} 段失败，结果可能不完整）：共 ${total} 题`, 'err');
    toast(`解析完成，但有 ${failed} 段失败`);
  } else {
    setParseStatus(`✅ 解析成功：${pendingSections.length} 个分组，共 ${total} 题`, 'ok');
    toast('解析成功！');
  }
  renderPreview(failed);
  const btn = document.getElementById('btnParse');
  btn.style.display = '';
  btn.disabled = false;
  btn.textContent = '🔄 重新解析';
  document.getElementById('btnSaveBank').style.display = '';
  // 结果区自动滚动到可见位置
  document.getElementById('previewBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function renderPreview(failed) {
  const box = document.getElementById('previewBox');
  const total = pendingSections.reduce((a, s) => a + s.questions.length, 0);
  let html = `<div class="preview-sec-title">✅ 解析结果：${pendingSections.length} 个分组，共 ${total} 题（点下方「保存并开始刷题」）</div>`;
  if (failed > 0) {
    html += `<div class="preview-q" style="color:var(--danger)">⚠️ 有 ${failed} 段解析失败，结果可能不完整，可点「重新解析」重试</div>`;
  }
  for (const sec of pendingSections) {
    html += `<div class="preview-sec-title">${escapeHtml(sec.title)} · ${sec.questions.length}题</div>`;
    for (const q of sec.questions.slice(0, 5)) {
      const hasAns = isMulti(q) ? q.answer.length > 0 : (q.answer >= 0 && q.options.length > 0);
      const ansText = hasAns
        ? (isMulti(q)
            ? answerToLetters(q.answer) + '. ' + escapeHtml(q.answer.map(i => q.options[i]).join(' / '))
            : String.fromCharCode(65 + q.answer) + '. ' + escapeHtml(q.options[q.answer] || ''))
        : '（无标准答案）';
      html += `<div class="preview-q">${escapeHtml(q.question.slice(0, 120))}${q.question.length > 120 ? '…' : ''}<br><span class="pq-ans">答案: ${ansText}</span></div>`;
    }
    if (sec.questions.length > 5) {
      html += `<div class="preview-q" style="color:var(--text-secondary)">… 其余 ${sec.questions.length - 5} 题</div>`;
    }
  }
  box.innerHTML = html;
  box.classList.add('show');
}

function saveNewBank() {
  if (!pendingSections || !pendingSections.length) { toast('没有可保存的解析结果'); return; }
  let name = document.getElementById('bankNameInput').value.trim();
  if (!name) {
    name = pendingRawFile ? pendingRawFile.name.replace(/\.[^.]+$/, '') : ('新题库 ' + new Date().toLocaleDateString());
  }
  const bank = {
    id: 'bank_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name,
    builtin: false,
    sections: []
  };
  // 深拷贝 + 全局唯一 id
  let qid = 0;
  for (const sec of pendingSections) {
    const newSec = { title: sec.title, type: sec.type || 'custom', questions: [] };
    for (const q of sec.questions) {
      newSec.questions.push({
        id: bank.id + '_q' + (qid++),
        question: q.question,
        options: q.options,
        answer: q.answer,
        explanation: q.explanation
      });
    }
    bank.sections.push(newSec);
  }
  bankStore.banks.push(bank);
  persistBanks();
  closeModal('uploadModal');
  resetUploadModal();
  switchBank(bank.id);
  toast(`题库「${name}」已保存，共 ${qid} 题`);
}

function resetUploadModal() {
  pendingSections = null;
  pendingRawFile = null;
  document.getElementById('bankNameInput').value = '';
  document.getElementById('pasteArea').value = '';
  document.getElementById('fileInput').value = '';   // 必须清空：浏览器对“重复选择同一文件”不触发 change，残留值会导致解析按钮静默失效
  document.getElementById('fileChipWrap').innerHTML = '';
  document.getElementById('parseProgress').classList.remove('show');
  document.getElementById('previewBox').classList.remove('show');
  hideParseError();
  setParseStatus('准备解析…', '');
  document.getElementById('btnSaveBank').style.display = 'none';
  document.getElementById('btnParse').style.display = '';
  document.getElementById('btnParse').disabled = false;
  document.getElementById('btnParse').textContent = '🤖 开始 AI 解析';
  document.getElementById('parseBar').style.width = '0%';
  document.getElementById('parsePercent').textContent = '0%';
  document.getElementById('parseLog').innerHTML = '';
}

function handleFiles(files) {
  if (!files || !files.length) return;
  const file = files[0];
  pendingRawFile = file;
  document.getElementById('fileChipWrap').innerHTML =
    `<span class="file-chip">📎 ${escapeHtml(file.name)}（${(file.size / 1024).toFixed(1)} KB）</span>`;
  if (!document.getElementById('bankNameInput').value.trim()) {
    document.getElementById('bankNameInput').value = file.name.replace(/\.[^.]+$/, '');
  }
  // JSON 文件直接预览导入结果
  if (/\.jsonl?$/i.test(file.name)) {
    startParse();
  }
}

// ===== UPLOAD EVENTS =====
(function initUploadEvents() {
  const zone = document.getElementById('uploadZone');
  const input = document.getElementById('fileInput');
  zone.addEventListener('click', () => input.click());
  input.addEventListener('change', () => handleFiles(input.files));
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('dragover'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
  zone.addEventListener('drop', e => {
    e.preventDefault();
    zone.classList.remove('dragover');
    if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
  });
  // 粘贴图片/文件到弹窗
  document.getElementById('uploadModal').addEventListener('paste', e => {
    if (e.clipboardData.files && e.clipboardData.files.length) {
      handleFiles(e.clipboardData.files);
    }
  });
})();
