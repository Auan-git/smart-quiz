// ===== 单题 AI 解析 / 追问 / 存回题库 =====
let aiChat = null;   // { qid, q, messages: [{role, content}] }

async function chatLLM(messages) {
  const base = settings.apiBase.replace(/\/+$/, '');
  const resp = await fetch(base + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + settings.apiKey },
    body: JSON.stringify({ model: settings.model, messages, temperature: 0.6 })
  });
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  const data = await resp.json();
  return (data.choices && data.choices[0] && data.choices[0].message) ? String(data.choices[0].message.content || '') : '';
}

function openAiModal() {
  const q = currentQuestions[currentIndex];
  if (!q) return;
  if (!settings.apiKey || !settings.apiBase) { toast('请先在「设置」中配置大模型 API'); openSettingsModal(); return; }
  const stem = '题目：' + q.question +
    (q.options.length ? '\n选项：' + q.options.map((o, i) => String.fromCharCode(65 + i) + '. ' + o).join('\n') : '') +
    (q.options.length === 0 ? '\n（主观题）' : isMulti(q) ? '\n（多选题）' : '') +
    ((isMulti(q) ? q.answer.length > 0 : q.answer >= 0) ? '\n参考答案：' + answerToLetters(q.answer) : '') +
    (q.explanation ? '\n已有解析：' + q.explanation : '');
  aiChat = {
    qid: q.id,
    q,
    messages: [
      { role: 'system', content: '你是一位耐心的老师。针对题目给出清晰讲解：先明确答案（若提供参考答案以它为准），再分步骤解释，最后指出易错点。用中文、简洁分点。' },
      { role: 'user', content: stem + '\n\n请讲解这道题。' }
    ]
  };
  document.getElementById('aiChatLog').innerHTML = '<div class="ai-bubble assistant">🤖 正在生成讲解……</div>';
  document.getElementById('aiSaveBtn').style.display = 'none';
  openModal('aiModal');
  aiSend(false);
}

async function aiSend(isFollowup) {
  if (!aiChat) return;
  const log = document.getElementById('aiChatLog');
  const input = document.getElementById('aiChatInput');
  if (isFollowup) {
    const text = input.value.trim();
    if (!text) return;
    aiChat.messages.push({ role: 'user', content: text });
    log.innerHTML += '<div class="ai-bubble user">' + escapeHtml(text).replace(/\n/g, '<br>') + '</div>';
    input.value = '';
  }
  log.innerHTML += '<div class="ai-bubble assistant" id="aiPending">🤖 思考中……</div>';
  log.scrollTop = log.scrollHeight;
  try {
    const reply = await chatLLM(aiChat.messages);
    aiChat.messages.push({ role: 'assistant', content: reply });
    const pending = document.getElementById('aiPending');
    if (pending) pending.outerHTML = '<div class="ai-bubble assistant">' + escapeHtml(reply).replace(/\n/g, '<br>') + '</div>';
    document.getElementById('aiSaveBtn').style.display = '';
  } catch (e) {
    const pending = document.getElementById('aiPending');
    if (pending) pending.outerHTML = '<div class="ai-bubble assistant" style="color:var(--danger)">AI 请求失败：' + escapeHtml(String(e.message || e)) + '</div>';
  }
  const log2 = document.getElementById('aiChatLog');
  log2.scrollTop = log2.scrollHeight;
}

function aiSaveToBank() {
  if (!aiChat) return;
  const last = [...aiChat.messages].reverse().find(m => m.role === 'assistant');
  if (!last) { toast('还没有可保存的讲解'); return; }
  const q = aiChat.q;
  q.explanation = (q.explanation ? q.explanation + '\n\n' : '') + '【AI 讲解】\n' + last.content;
  persistBanks();
  closeModal('aiModal');
  renderQuestion();
  toast('AI 讲解已存回题库');
}
