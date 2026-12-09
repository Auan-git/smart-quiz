// 多选题 / 选项打乱 / 统一判分 测试
// 运行：node _multi_test.mjs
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
globalThis.appState = { answers: {}, correct: {}, starred: {}, drafts: {}, examHistory: [] };
globalThis.currentMode = 'all';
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
globalThis.persist = () => {};
globalThis.updateStats = () => {};
globalThis.renderSidebar = () => {};
globalThis.updateModeTabs = () => {};
globalThis.stopExam = () => {};
globalThis.updateExamTimer = () => {};
globalThis.toast = () => {};
globalThis.showCompletion = () => {};

const code = `
${grab('escapeHtml')}
${grab('getQuestionSource')}
${grab('inExamSession')}
${grab('isMulti')}
${grab('renderRich')}
${grab('judgeAnswer')}
${grab('answerToLetters')}
${grab('normalizeAnswer')}
${grab('parseAnswerText')}
${grab('needShuffleOptions')}
${grab('getOptionOrder')}
${grab('renderQuestion')}
${grab('toggleMulti')}
${grab('submitMulti')}
${grab('retryQuestion')}
${grab('renderExamCard')}
${grab('submitExam')}
globalThis.__api = { renderQuestion, toggleMulti, submitMulti, retryQuestion, submitExam, getOptionOrder, judgeAnswer, answerToLetters, normalizeAnswer, parseAnswerText };
`;
eval(code);
const api = globalThis.__api;

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};
const view = () => els.questionContent.innerHTML;

// ===== 1. 模型层 =====
check('模型：多选下标数组归一化', JSON.stringify(api.normalizeAnswer([2, 0, 2, 9], 3)) === '[0,2]', JSON.stringify(api.normalizeAnswer([2, 0, 2, 9], 3)));
check('模型：judgeAnswer 多选集合判定', api.judgeAnswer({ answer: [0, 2] }, [2, 0]) === true && api.judgeAnswer({ answer: [0, 2] }, [0]) === false);
check('模型：judgeAnswer 单选判定', api.judgeAnswer({ answer: 1 }, 1) === true && api.judgeAnswer({ answer: 1 }, 0) === false);
check('模型：答案字母格式化', api.answerToLetters([0, 2]) === 'A、C' && api.answerToLetters(1) === 'B' && api.answerToLetters(-1) === '—');
check('模型：答案文本解析多选', JSON.stringify(api.parseAnswerText('AC', ['甲', '乙', '丙', '丁']).answer) === '[0,2]');
check('模型：答案文本解析判断词', api.parseAnswerText('对', ['正确', '错误']).answer === 0 && api.parseAnswerText('错', ['正确', '错误']).answer === 1);

// ===== 2. 多选渲染/提交/重做 =====
const mq = { id: 'm_q0', question: '下列哪些正确？', options: ['甲', '乙', '丙'], answer: [0, 2], explanation: '甲和丙' };
globalThis.currentQuestions = [mq];
globalThis.currentIndex = 0;
api.renderQuestion();
check('多选：渲染勾选样式与提交按钮', view().includes('option-item multi') && view().includes('提交答案'));
api.toggleMulti(0, 0);
api.toggleMulti(0, 2);
check('多选：勾选两项高亮', (view().match(/option-item multi selected/g) || []).length === 2, String((view().match(/selected/g) || []).length));
api.submitMulti(0);
check('多选：全对判 true', globalThis.appState.correct['m_q0'] === true && JSON.stringify(globalThis.appState.answers['m_q0']) === '[0,2]');
check('多选：显示正确与答案字母', view().includes('回答正确') && view().includes('A.') && view().includes('C.'));
api.retryQuestion(0);
check('多选：重新作答清空状态', !view().includes('explanation-box') && (view().match(/selected/g) || []).length === 0 && globalThis.appState.answers['m_q0'] === undefined);
api.toggleMulti(0, 0);
api.toggleMulti(0, 1);
api.submitMulti(0);
check('多选：少选/错选判 false 并标 ✗', globalThis.appState.correct['m_q0'] === false && view().includes('回答错误') && view().includes('opt-mark no'));
check('多选：自动跳题被关闭时不跳', globalThis.currentIndex === 0);

// ===== 3. 考试中的多选与答题卡 =====
globalThis.practiceMode = 'exam';
globalThis.examState = { answers: { m_q0: [0, 2] }, submitted: false };
globalThis.currentQuestions = [mq, { id: 'm_q1', question: '第二题', options: ['一', '二'], answer: 0, explanation: '' }];
api.renderQuestion();
check('考试：答题卡渲染并标记已答', view().includes('exam-card') && view().includes('exam-card-item done'));
api.toggleMulti(0, 1);
check('考试：多选勾选写入考试会话', JSON.stringify(globalThis.examState.answers['m_q0']) === '[0,1,2]');
globalThis.currentIndex = 1;
api.renderQuestion();
api.toggleMulti(99, 0); // 防御性：越界调用不崩溃
globalThis.examState.answers['m_q1'] = 0;   // 第二题答对（单选直接写入考试会话）
globalThis.examSeconds = 10;
api.submitExam();
check('考试：多选判分正确（改后错）', view().includes('计分题正确: 1 / 2'), (view().match(/计分题正确[^（<]*/) || [''])[0]);
check('考试：回顾显示多选答案字母', view().includes('你的答案：A、B、C') && view().includes('正确答案：A、C'));

// ===== 4. 选项打乱 =====
globalThis.practiceMode = 'sequential';
globalThis.examState = null;
const sq = { id: 's_q0', question: '打乱测试', options: ['甲', '乙', '丙', '丁'], answer: 1, explanation: '' };
globalThis.currentQuestions = [sq];
globalThis.currentIndex = 0;
let order1 = api.getOptionOrder(sq);
check('打乱：关闭时顺序不变', JSON.stringify(order1) === '[0,1,2,3]');
globalThis.settings.shufflePractice = true;
for (const k of Object.keys(globalThis.optionOrderCache)) delete globalThis.optionOrderCache[k];
order1 = api.getOptionOrder(sq);
const order2 = api.getOptionOrder(sq);
check('打乱：开启后是全排列', order1.length === 4 && new Set(order1).size === 4 && order1.every(i => i >= 0 && i < 4), JSON.stringify(order1));
check('打乱：同题顺序稳定（缓存）', JSON.stringify(order1) === JSON.stringify(order2));
api.renderQuestion();
check('打乱：选项字母按显示顺序', view().includes('option-letter'));
globalThis.settings.shufflePractice = false;

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
