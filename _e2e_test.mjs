// 临时端到端测试：验证 解析提示词 -> LLM -> JSON提取 -> 归一化 链路
import { readFileSync } from 'fs';

const html = readFileSync('index.html', 'utf-8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

// 提取需要的纯函数（不依赖 DOM 的部分）
const grab = (name) => {
  const re = new RegExp(`(async\\s+)?function ${name}\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}`, 'm');
  const m = script.match(re);
  if (!m) throw new Error('function not found: ' + name);
  return m[0];
};

const PARSE_SYSTEM_PROMPT = script.match(/const PARSE_SYSTEM_PROMPT = `([\s\S]*?)`;/)[1];
const settings = { apiBase: 'https://token-plan-cn.xiaomimimo.com/v1', apiKey: 'tp-REDACTED-REPLACE-WITH-YOUR-OWN-KEY', model: 'mimo-v2.6-flash' };

const code = `
${PARSE_SYSTEM_PROMPT ? 'const PARSE_SYSTEM_PROMPT = ' + JSON.stringify(PARSE_SYSTEM_PROMPT) + ';' : ''}
${grab('callLLM')}
${grab('extractJSON')}
${grab('normalizeAnswer')}
${grab('normalizeSections')}
${grab('chunkText')}
${grab('mergeSections')}
globalThis.__api = { callLLM, extractJSON, normalizeAnswer, normalizeSections, chunkText, mergeSections, PARSE_SYSTEM_PROMPT };
`;
eval(code);
const { callLLM, extractJSON, normalizeSections, chunkText, mergeSections } = globalThis.__api;

const sample = `一、单选题
1. 下列哪个城市是中国的首都？
A. 上海
B. 北京
C. 广州
D. 深圳
答案：B

2. 2 + 3 = ?
A. 4
B. 5
C. 6
D. 7

二、判断题
3. 地球是太阳系的行星。
（对 / 错）
答案：对

4. Which of the following is the least likely place you would find this article?
A. Business magazine.
B. College newspaper.
C. Management textbook.
D. Online blog.
答案：C
解析：文章属于管理学教材类内容。`;

const chunks = chunkText(sample);
console.log('chunks:', chunks.length);
const merged = [];
for (const c of chunks) {
  const content = await callLLM(c);
  const parsed = extractJSON(content);
  if (!parsed) { console.error('JSON 提取失败, content=', content.slice(0, 200)); process.exit(1); }
  const secs = normalizeSections(parsed);
  mergeSections(merged, secs);
}
console.log(JSON.stringify(merged, null, 2));
const total = merged.reduce((a, s) => a + s.questions.length, 0);
console.log('TOTAL QUESTIONS:', total, '| SECTIONS:', merged.map(s => s.title + '(' + s.questions.length + ')').join(', '));
