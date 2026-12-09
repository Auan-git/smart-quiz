// 安全与同名分组测试：XSS 注入面 / id 消毒 / 同名分组按下标选中
// 运行：node _injection_test.mjs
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
const mkEl = () => ({
  innerHTML: '', textContent: '', className: '', style: {}, children: [],
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  appendChild(c) { this.children.push(c); },
  onclick: null
});
globalThis.window = globalThis;
globalThis.document = {
  getElementById: (id) => els[id] || (els[id] = mkEl()),
  createElement: () => ({
    _t: '',
    set textContent(v) { this._t = v == null ? '' : String(v); },
    get innerHTML() { return this._t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); },
    set innerHTML(v) { this._t = v; },
    className: '', onclick: null,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild() {}
  }),
  documentElement: { getAttribute: () => null, setAttribute() {}, removeAttribute() {} }
};
globalThis.appState = { answers: {}, correct: {}, starred: {}, drafts: {}, examHistory: [] };
globalThis.currentMode = 'all';
globalThis.currentSectionIdx = -1;
globalThis.practiceMode = 'sequential';
globalThis.revealedSet = new Set();
globalThis.attemptAnswered = new Set();
globalThis.draftMap = {};
globalThis.multiDraft = {};
globalThis.optionOrderCache = {};
globalThis.autoNextTimer = null;
globalThis.settings = { autoNext: false, shufflePractice: false, shuffleExam: false };
globalThis.examState = null;
globalThis.examSeconds = 0;
globalThis.currentQuestions = [];
globalThis.currentIndex = 0;
globalThis.currentBank = null;
globalThis.allSections = [];
globalThis.bankStore = { banks: [] };
globalThis.persist = () => {};
globalThis.persistBanks = () => {};
globalThis.updateStats = () => {};
globalThis.updateModeTabs = () => {};
globalThis.renderQuestion = () => {};
globalThis.stopExam = () => {};
globalThis.toast = () => {};
globalThis.closeModal = () => {};
globalThis.switchBank = () => {};
globalThis.setView = () => {};
globalThis.SETTINGS_KEY = 'k';
globalThis.saveJSON = () => {};

const code = `
${grab('escapeHtml')}
${grab('isMulti')}
${grab('judgeAnswer')}
${grab('answerToLetters')}
${grab('startNewAttempt')}
${grab('countDone')}
${grab('renderSidebar')}
${grab('selectMode')}
${grab('submitExam')}
${grab('renderBankSelect')}
${grab('sanitizeObjId')}
${grab('mergeHistory')}
${grab('importAllBackup')}
globalThis.__api = { escapeHtml, renderSidebar, selectMode, submitExam, renderBankSelect, importAllBackup };
`;
eval(code);
const api = globalThis.__api;

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};

// ===== 1. escapeHtml 引号转义 =====
check('escapeHtml：双引号转义', api.escapeHtml('a"b') === 'a&quot;b');
check('escapeHtml：单引号转义', api.escapeHtml("a'b") === 'a&#39;b');

// ===== 2. 侧栏标题属性逃逸 =====
const evilTitle = 'HACK" onmouseover="window.__pwnedAttr=1';
globalThis.allSections = [{ title: evilTitle, type: 'custom', questions: [{ id: 'x1', question: 'q', options: ['a'], answer: 0, explanation: '' }] }];
globalThis.currentSectionIdx = 0;
els.sectionList = mkEl();
api.renderSidebar();
const sideHtml = els.sectionList.children.map(c => c._t !== undefined ? c._t : c.innerHTML).join('');
check('XSS 属性：引号逃逸被拦截', !sideHtml.includes('onmouseover="window') && sideHtml.includes('onmouseover=&quot;window'), sideHtml.slice(0, 120));

// ===== 3. 交卷分组汇总 HTML 注入 =====
const evilSec = '<img src=x onerror="window.__pwnedHtml=1">';
const q1 = { id: 'i1', question: '题', options: ['甲', '乙'], answer: 0, explanation: '' };
globalThis.allSections = [{ title: evilSec, type: 'custom', questions: [q1] }];
globalThis.currentQuestions = [q1];
globalThis.practiceMode = 'exam';
globalThis.examState = { answers: { i1: 0 }, submitted: false };
globalThis.examSeconds = 5;
api.submitExam();
const resultHtml = els.questionContent.innerHTML;
check('XSS 脚本：交卷分组汇总转义', !resultHtml.includes('<img src=x') && resultHtml.includes('&lt;img src=x'), resultHtml.slice(0, 120));

// ===== 4. 题库下拉名称注入 =====
globalThis.bankStore = { banks: [{ id: 'b1', name: '<img src=x onerror=1>', builtin: true, sections: [] }] };
globalThis.currentBank = globalThis.bankStore.banks[0];
els.bankSelect = mkEl();
api.renderBankSelect();
check('XSS 脚本：题库名转义', !els.bankSelect.innerHTML.includes('<img src=x') && els.bankSelect.innerHTML.includes('&lt;img'));

// ===== 5. 备份导入 id 消毒 =====
await api.importAllBackup({ text: async () => JSON.stringify({
  app: 'smart-quiz-backup',
  banks: [{ id: "bad');alert(1);//", name: '毒库', sections: [{ title: 't', questions: [{ id: '<img>', question: 'q', options: [], answer: -1, explanation: '' }] }] }]
}) });
const imported = globalThis.bankStore.banks.find(b => b.name === '毒库');
check('id 消毒：恶意题库 id 被替换', !!imported && /^[A-Za-z0-9_-]+$/.test(imported.id), imported && imported.id);
check('id 消毒：恶意题目 id 被替换', !!imported && /^[A-Za-z0-9_-]+$/.test(imported.sections[0].questions[0].id), imported && imported.sections[0].questions[0].id);

// ===== 6. 同名分组按下标选中 =====
const a1 = { id: 'r1', question: 'a', options: ['x'], answer: 0, explanation: '' };
const b1 = { id: 'r2', question: 'b', options: ['x'], answer: 0, explanation: '' };
const secs = [
  { title: 'Passage 1', type: 'reading', questions: [a1, { id: 'r3', question: 'c', options: ['x'], answer: 0, explanation: '' }, { id: 'r4', question: 'd', options: ['x'], answer: 0, explanation: '' }, b1] },
  { title: 'Passage 1', type: 'listening', questions: [1, 2, 3, 4, 5].map(n => ({ id: 'l' + n, question: 'L' + n, options: ['x'], answer: 0, explanation: '' })) }
];
globalThis.allSections = secs;
globalThis.practiceMode = 'sequential';
api.selectMode('Passage 1', undefined, 1);
check('同名分组：按下标选中第二组（5 题）', globalThis.currentQuestions.length === 5 && globalThis.currentQuestions[0].id === 'l1', String(globalThis.currentQuestions.length));
els.sectionList = mkEl();
api.renderSidebar();
const activeCount = els.sectionList.children.filter(c => (c.className || '').includes('active')).length;
check('同名分组：侧栏只高亮一项', activeCount === 1, String(activeCount));
api.selectMode('Passage 1', undefined, 0);
check('同名分组：按下标选中第一组（4 题）', globalThis.currentQuestions.length === 4 && globalThis.currentQuestions[0].id === 'r1', String(globalThis.currentQuestions.length));

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
