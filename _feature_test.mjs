// P1 功能测试：随机优先未做题 / 公式渲染 / 考试分组汇总 / AI 存回题库
// 运行：node _feature_test.mjs
import { readFileSync } from 'fs';

const html = readFileSync('index.html', 'utf-8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const grab = (name) => {
  const re = new RegExp(`(async\\s+)?function ${name}\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}`, 'm');
  const m = script.match(re);
  if (!m) throw new Error('function not found: ' + name);
  return m[0];
};

const els = {};
const mkEl = () => ({ innerHTML: '', textContent: '', style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false } });
globalThis.window = globalThis;
globalThis.document = {
  getElementById: (id) => els[id] || (els[id] = mkEl()),
  createElement: () => ({ _t: '', set textContent(v) { this._t = v == null ? '' : String(v); }, get innerHTML() { return this._t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, appendChild() {} }),
  head: { appendChild() {} }
};
globalThis.appState = { answers: {}, correct: {}, starred: {}, drafts: {}, examHistory: [] };
globalThis.currentMode = 'all';
globalThis.practiceMode = 'sequential';
globalThis.revealedSet = new Set();
globalThis.attemptAnswered = new Set();
globalThis.draftMap = {};
globalThis.multiDraft = {};
globalThis.optionOrderCache = {};
globalThis.autoNextTimer = null;
globalThis.settings = { autoNext: false, mathRender: false };
globalThis.examState = null;
globalThis.examSeconds = 0;
globalThis.currentQuestions = [];
globalThis.currentIndex = 0;
globalThis.currentBank = null;
globalThis.allSections = [];
globalThis.persist = () => {};
globalThis.updateStats = () => {};
globalThis.renderSidebar = () => {};
globalThis.renderQuestion = () => {};
globalThis.updateModeTabs = () => {};
globalThis.stopExam = () => {};
globalThis.toast = () => {};
globalThis.closeModal = () => {};
globalThis.persistBanks = () => { globalThis.pb = (globalThis.pb || 0) + 1; };

const code = `
${grab('escapeHtml')}
${grab('renderRich')}
${grab('isMulti')}
${grab('judgeAnswer')}
${grab('answerToLetters')}
${grab('shuffle')}
${grab('shufflePreferUndone')}
${grab('submitExam')}
${grab('aiSaveToBank')}
globalThis.__api = { renderRich, shufflePreferUndone, submitExam, aiSaveToBank };
`;
eval(code);
const api = globalThis.__api;

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};
const view = () => els.questionContent.innerHTML;

// ===== 1. 随机优先未做题 =====
const qs = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, question: id, options: ['x'], answer: 0, explanation: '' }));
globalThis.appState.answers = { a: 0, c: 0 };   // a、c 已做
const shuffled = api.shufflePreferUndone(qs);
check('随机优先：未做的排在前面', JSON.stringify(shuffled.slice(0, 3).map(q => q.id).sort()) === '["b","d","e"]', JSON.stringify(shuffled.map(q => q.id)));
check('随机优先：做过的排在后面', JSON.stringify(shuffled.slice(3).map(q => q.id).sort()) === '["a","c"]');
check('随机优先：一题不丢', shuffled.length === 5);

// ===== 2. 公式渲染 =====
delete globalThis.katex;
globalThis.__katexReady = false;
check('公式：未启用时仅转义', api.renderRich('a<b> $x^2$') === 'a&lt;b&gt; $x^2$', api.renderRich('a<b> $x^2$'));
globalThis.katex = { renderToString: (s, o) => { const d = (o && o.displayMode) ? 'D' : ''; return '<K' + d + '>' + s + '</K' + d + '>'; } };
globalThis.__katexReady = true;
check('公式：行内 $..$ 渲染', api.renderRich('前置 $x^2+1$ 后置') === '前置 <K>x^2+1</K> 后置', api.renderRich('前置 $x^2+1$ 后置'));
check('公式：块级 $$..$$ 渲染', api.renderRich('$$y=1$$') === '<KD>y=1</KD>');
check('公式：非公式文本仍转义', api.renderRich('<b>$x$</b>').includes('&lt;b&gt;') && api.renderRich('<b>$x$</b>').includes('<K>x</K>'));
globalThis.__katexReady = false;

// ===== 3. 考试分组汇总 =====
globalThis.practiceMode = 'exam';
const q1 = { id: 'g1', question: '单选一', options: ['甲', '乙'], answer: 0, explanation: '' };
const q2 = { id: 'g2', question: '单选二', options: ['甲', '乙'], answer: 0, explanation: '' };
const q3 = { id: 'g3', question: '判断一', options: ['正确', '错误'], answer: 0, explanation: '' };
globalThis.allSections = [
  { title: '一、单选题', type: 'custom', questions: [q1, q2] },
  { title: '二、判断题', type: 'custom', questions: [q3] }
];
globalThis.currentQuestions = [q1, q2, q3];
globalThis.examState = { answers: { g1: 0, g2: 1, g3: 0 }, submitted: false };
globalThis.examSeconds = 30;
api.submitExam();
check('分组汇总：按分组统计得分', view().includes('分组得分') && view().includes('一、单选题 1/2') && view().includes('二、判断题 1/1'), (view().match(/分组得分[^<]*/) || [''])[0]);
check('分组汇总：总分正确（2/3）', view().includes('计分题正确: 2 / 3'));

// ===== 4. AI 讲解存回题库 =====
globalThis.aiChat = { qid: 'g1', q: q1, messages: [{ role: 'user', content: 'q' }, { role: 'assistant', content: '这是一段讲解' }] };
globalThis.pb = 0;
api.aiSaveToBank();
check('AI 存回：解析追加【AI 讲解】', q1.explanation.includes('【AI 讲解】') && q1.explanation.includes('这是一段讲解'), q1.explanation);
check('AI 存回：持久化题库', globalThis.pb === 1);

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
