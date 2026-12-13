// ============================================================
// 大模型调用
// ============================================================
const PARSE_SYSTEM_PROMPT = `你是题目解析引擎。把用户提供的题库文本解析为严格的 JSON，只输出 JSON，不要输出任何解释或代码块标记。

输出格式：
{
  "sections": [
    {
      "title": "章节/分组标题",
      "questions": [
        {
          "question": "题干（不含题号）",
          "options": ["选项A文本", "选项B文本", "选项C文本", "选项D文本"],
          "answer": 0,
          "explanation": "答案解析，没有则为空字符串"
        }
      ]
    }
  ]
}

规则：
1. answer 是正确选项的下标：0=A, 1=B, 2=C, 3=D；无法判断答案时填 -1；多选题填正确下标的数组（如 [0, 2]）。
2. options 是纯文本数组，不要带 "A." "B." 等字母前缀。
3. 判断题 options 填 ["正确","错误"]（或 ["对","错"] 对应原文），answer 为 0 或 1。
4. 填空题、简答题、论述题、计算题等没有选项的主观题：options 填空数组 []，answer 填 -1，把答案或参考答案写进 explanation，尽量分点、完整。
5. 题干中保留原文语言，不要翻译。
6. 若文本中含 "答案：X" / "Answer: X" / "【答案】X" 等，以它为准填 answer。
7. 按试卷上的分组（如 Passage 1、Unit 3、一、单选题）划分 sections，title 用原文分组名；没有分组就放在 title 为 "题目" 的一个 section 里。
8. 多选题（题干含【多选】/（多选）或分组名含“多选”）：answer 填正确选项下标的数组（如 [0, 2]），不要只给一个下标。
9. 必须输出合法 JSON，字段名严格使用 question / options / answer / explanation / sections / title。`;

async function callLLM(userContent, signal) {
  const base = settings.apiBase.replace(/\/+$/, '');
  const resp = await fetch(base + '/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + settings.apiKey
    },
    body: JSON.stringify({
      model: settings.model,
      temperature: 0,
      messages: [
        { role: 'system', content: PARSE_SYSTEM_PROMPT },
        { role: 'user', content: userContent }
      ]
    }),
    signal
  });
  if (!resp.ok) {
    let detail = '';
    try { detail = (await resp.text()).slice(0, 300); } catch {}
    throw new Error('API 请求失败 HTTP ' + resp.status + ' ' + detail);
  }
  const data = await resp.json();
  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content : '';
  if (!content) throw new Error('模型返回为空');
  return content;
}

function extractJSON(content) {
  if (!content) return null;
  let text = String(content).trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  try { return JSON.parse(text); } catch {}
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch {}
  }
  // 有时模型只输出数组
  const aStart = text.indexOf('[');
  const aEnd = text.lastIndexOf(']');
  if (aStart >= 0 && aEnd > aStart) {
    try { return JSON.parse(text.slice(aStart, aEnd + 1)); } catch {}
  }
  return null;
}

// ============================================================
// 解析流程
// ============================================================
function chunkText(text, maxLen = 3500) {
  const rawLines = text.split(/\r?\n/);
  const lines = [];
  for (const line of rawLines) {
    if (line.length <= maxLen) { lines.push(line); continue; }
    for (let i = 0; i < line.length; i += maxLen) lines.push(line.slice(i, i + maxLen));
  }
  const chunks = [];
  let cur = '';
  for (const line of lines) {
    if (cur.length + line.length + 1 > maxLen && cur.trim()) {
      chunks.push(cur);
      cur = line;
    } else {
      cur += (cur ? '\n' : '') + line;
    }
  }
  if (cur.trim()) chunks.push(cur);
  return chunks.filter(c => c.trim().length > 0);
}
