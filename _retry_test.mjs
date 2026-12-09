// 干净卷面测试：任何练习入口都不带出历史作答；本次作答的反馈在本次练习内保留
// 运行：node _retry_test.mjs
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
  createElement: () => ({
    _t: '',
    set textContent(v) { this._t = v == null ? '' : String(v); },
    get innerHTML() { return this._t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); },
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    onclick: null, appendChild() {}
  })
};
globalThis.appState = {
  answers: { 'bank_r_q0': 1, 'bank_r_q2': -2 },   // 历史：q0 答错过(正确=0)，q2 自评过「不会」
  correct: { 'bank_r_q0': false, 'bank_r_q2': false },
  starred: {}, drafts: { 'bank_r_q2': '上次没写完的草稿' }, examHistory: []
};
globalThis.currentMode = 'wrong';
globalThis.currentSectionIdx = -1;
globalThis.practiceMode = 'wrong';
globalThis.revealedSet = new Set();
globalThis.attemptAnswered = new Set();
globalThis.draftMap = {};
globalThis.multiDraft = {};
globalThis.optionOrderCache = {};
globalThis.autoNextTimer = null;
globalThis.settings = { autoNext: false };
globalThis.examState = null;
globalThis.currentQuestions = [];
globalThis.currentIndex = 0;
globalThis.currentBank = null;
globalThis.allSections = [];
globalThis.persist = () => {};
globalThis.updateStats = () => {};
globalThis.renderSidebar = () => {};
globalThis.updateModeTabs = () => {};
globalThis.stopExam = () => {};
globalThis.toast = () => {};
globalThis.showCompletion = () => { throw new Error('unexpected showCompletion'); };

const code = `
${grab('escapeHtml')}
${grab('getQuestionSource')}
${grab('inExamSession')}
${grab('isMulti')}
${grab('renderRich')}
${grab('needShuffleOptions')}
${grab('getOptionOrder')}
${grab('getAllWrongQuestions')}
${grab('getAllStarredQuestions')}
${grab('startNewAttempt')}
${grab('renderQuestion')}
${grab('selectAnswer')}
${grab('selfGrade')}
${grab('revealAnswer')}
${grab('saveDraft')}
${grab('restoreDraft')}
${grab('setView')}
${grab('selectMode')}
globalThis.__api = { renderQuestion, selectAnswer, selfGrade, revealAnswer, saveDraft, restoreDraft, selectMode };
`;
eval(code);
const api = globalThis.__api;

const obj = { id: 'bank_r_q0', question: '1+1 等于几？', options: ['一', '二', '三'], answer: 0, explanation: '一加一等于二' };
const subj = { id: 'bank_r_q2', question: '简述题：光合作用。', options: [], answer: -1, explanation: '参考答案要点' };
globalThis.allSections = [{ title: '一、混合', type: 'custom', questions: [obj, subj] }];

const view = () => els.questionContent.innerHTML;
let pass = 0, fail = 0;
const check = (name, cond) => {
  if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name); }
};

// 1. 进入练习：干净卷面（历史作答、旧草稿都不带出）
api.selectMode('wrong');
check('干净卷面：无旧选择/旧对错/旧标记', !view().includes('selected') && !view().includes('option-item wrong') && !view().includes('option-item correct') && !view().includes('opt-mark'));
check('干净卷面：无旧解析', !view().includes('explanation-box'));
globalThis.currentIndex = globalThis.currentQuestions.findIndex(q => q.options.length === 0);
api.renderQuestion();
check('干净卷面：主观题旧草稿不带出（只给恢复入口）', !view().includes('上次没写完的草稿') && view().includes('载入上次草稿'));
check('干净卷面：旧自评状态不展示', !view().includes('已自评'));

// 2. 恢复入口：点击可载入未完成草稿
api.restoreDraft('bank_r_q2');
globalThis.currentIndex = globalThis.currentQuestions.findIndex(q => q.options.length === 0);
api.renderQuestion();
check('草稿恢复：载入后显示上次草稿', view().includes('上次没写完的草稿'));

// 3. 本次作答的反馈在本次练习内保留（翻回来还能看）
globalThis.currentIndex = 0;
api.renderQuestion();
api.selectAnswer(0, 0);
check('本次作答：答对显示反馈', view().includes('回答正确'));
globalThis.currentIndex = 1;
api.renderQuestion();
globalThis.currentIndex = 0;
api.renderQuestion();
check('同次练习内翻回：反馈仍在', view().includes('回答正确'));

// 4. 重新进入练习：又是干净卷面
api.selectMode('all');
check('重新进入：历史作答不再带出', !view().includes('回答正确') && !view().includes('selected'));

// 5. 主观题：自评后显示本次状态；自评完成清掉遗留草稿
globalThis.currentIndex = globalThis.currentQuestions.findIndex(q => q.options.length === 0);
api.renderQuestion();
api.selfGrade('bank_r_q2', true);
check('自评：显示本次自评状态', view().includes('已自评：✅ 会了'));
check('自评：完成后清掉遗留草稿', !globalThis.appState.drafts['bank_r_q2']);

// 6. 参考答案记忆同样随新练习清空
globalThis.revealedSet.add('bank_r_q2');
api.selectMode('wrong');
globalThis.currentIndex = globalThis.currentQuestions.findIndex(q => q.options.length === 0);
api.renderQuestion();
check('重新进入：不剧透参考答案', !view().includes('explanation-box'));

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
