// 模型评测实验：对比 mimo-v2.6-flash 与 mimo-v2.6-pro 的题库识别效果
// 语料：阅读.docx 前4篇 Passage（与 questions.json 中人工校对的答案对照）
import { readFileSync } from 'fs';

const API = 'https://token-plan-cn.xiaomimimo.com/v1/chat/completions';
const KEY = process.env.QUIZ_API_KEY || '';   // API Key 不入库：由环境变量注入

// ---- 复用 index.html 中的实现 ----
const html = readFileSync('index.html', 'utf-8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const grab = (name) => {
  const re = new RegExp(`(async\\s+)?function ${name}\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}`, 'm');
  return script.match(re)[0];
};
const PARSE_SYSTEM_PROMPT = script.match(/const PARSE_SYSTEM_PROMPT = `([\s\S]*?)`;/)[1];
const settings = { apiBase: 'https://token-plan-cn.xiaomimimo.com/v1', apiKey: KEY, model: '' };
const code = `
const PARSE_SYSTEM_PROMPT = ${JSON.stringify(PARSE_SYSTEM_PROMPT)};
${grab('callLLM')}
${grab('extractJSON')}
${grab('normalizeAnswer')}
${grab('normalizeSections')}
${grab('extractDocxText')}
globalThis.__api = { callLLM, extractJSON, normalizeAnswer, normalizeSections, extractDocxText, PARSE_SYSTEM_PROMPT };
`;
eval(code);
const { callLLM, extractJSON, normalizeSections, extractDocxText } = globalThis.__api;

// ---- 准备语料与标准答案 ----
const buf = readFileSync('阅读.docx');
const full = await extractDocxText(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
// 截取 Passage1 ~ Passage5 之前的文本（4 篇阅读）
const p1 = full.indexOf('Passage1');
const p5 = full.indexOf('Passage5') > 0 ? full.indexOf('Passage5') : full.indexOf('Passage 5');
const corpus = full.slice(p1, p5 > 0 ? p5 : undefined);
console.log('语料长度:', corpus.length, '字符');

const gt = JSON.parse(readFileSync('questions.json', 'utf-8'));
const gtQuestions = gt.sections.slice(0, 4).flatMap(s => s.questions); // Passage 1-4
const known = gtQuestions.filter(q => q.answer >= 0);
console.log('标准答案题目:', gtQuestions.length, '题，其中有明确答案', known.length, '题');

// ---- 评测函数 ----
async function evaluate(model) {
  settings.model = model;
  const t0 = Date.now();
  let parsed = null, retries = 0;
  while (!parsed && retries < 3) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    try {
      const content = await callLLM(corpus, controller.signal);
      parsed = extractJSON(content);
    } catch (e) {
      console.log(`  [${model}] 第${retries + 1}次失败: ${e.name === 'AbortError' ? '超时' : e.message}`);
    } finally { clearTimeout(timer); }
    retries++;
  }
  const latency = ((Date.now() - t0) / 1000).toFixed(1);
  if (!parsed) return { model, ok: false, latency };

  const secs = normalizeSections(parsed);
  const qs = secs.flatMap(s => s.questions);

  // 题目结构指标
  const structOK = qs.filter(q => q.question && q.options.length >= 2).length;

  // 答案对齐：按题干相似度（前40字符）匹配标准答案
  let matched = 0, correct = 0;
  for (const q of qs) {
    const key = q.question.replace(/\s+/g, ' ').slice(0, 40).toLowerCase();
    const g = gtQuestions.find(gq => gq.question.replace(/\s+/g, ' ').slice(0, 40).toLowerCase().startsWith(key.slice(0, 25)) || key.startsWith(gq.question.replace(/\s+/g, ' ').slice(0, 25).toLowerCase()));
    if (g && g.answer >= 0) {
      matched++;
      if (q.answer === g.answer) correct++;
    }
  }
  return {
    model, ok: true, latency,
    total: qs.length, structOK,
    sections: secs.length,
    matched, correct,
    withAnswer: qs.filter(q => q.answer >= 0).length
  };
}

// ---- 运行评测 ----
const results = [];
for (const m of ['mimo-v2.6-flash', 'mimo-v2.6-pro']) {
  console.log(`\n=== 评测 ${m} ===`);
  const r = await evaluate(m);
  results.push(r);
  console.log(JSON.stringify(r, null, 2));
}

console.log('\n===== 评测汇总 =====');
console.log(JSON.stringify(results, null, 2));
readFileSync; // keep import used
import('fs').then(fs => fs.writeFileSync('_model_eval_result.json', JSON.stringify(results, null, 2)));
