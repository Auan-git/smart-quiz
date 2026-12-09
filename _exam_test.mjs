// 考试模式隔离测试：考试与练习进度互不污染、考试中不泄露答案、交卷判分正确
// 运行：node _exam_test.mjs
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
globalThis.window = globalThis;
globalThis.document = {
  getElementById: (id) => els[id] || (els[id] = { innerHTML: '' }),
  createElement: () => ({
    _t: '',
    set textContent(v) { this._t = v == null ? '' : String(v); },
    get innerHTML() {
      return this._t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
  })
};
globalThis.appState = {
  answers: { bank_e_q0: 1, bank_e_q2: -2 },   // 练习时已答：q0 选过、q2 主观题自评过
  correct: { bank_e_q0: true, bank_e_q2: true },
  starred: {}, drafts: {}, examHistory: []
};
globalThis.currentMode = 'exam';
globalThis.practiceMode = 'exam';
globalThis.revealedSet = new Set();
globalThis.attemptAnswered = new Set();
globalThis.draftMap = {};
globalThis.multiDraft = {};
globalThis.optionOrderCache = {};
globalThis.currentIndex = 0;
globalThis.currentBank = null;
globalThis.examSeconds = 0;
globalThis.examState = { answers: {}, submitted: false };
globalThis.settings = { autoNext: false };
globalThis.autoNextTimer = null;
globalThis.persistCount = 0;
globalThis.persist = () => { globalThis.persistCount++; };
globalThis.updateStats = () => {};
globalThis.renderSidebar = () => {};
globalThis.updateExamTimer = () => {};
globalThis.stopExam = () => {};
globalThis.showCompletion = () => { throw new Error('unexpected showCompletion'); };

const code = `
${grab('escapeHtml')}
${grab('getQuestionSource')}
${grab('inExamSession')}
${grab('isMulti')}
${grab('renderRich')}
${grab('needShuffleOptions')}
${grab('getOptionOrder')}
${grab('judgeAnswer')}
${grab('answerToLetters')}
${grab('renderExamCard')}
${grab('renderQuestion')}
${grab('selectAnswer')}
${grab('saveDraft')}
${grab('revealAnswer')}
${grab('selfGrade')}
${grab('submitExam')}
globalThis.__api = { renderQuestion, selectAnswer, revealAnswer, selfGrade, submitExam, inExamSession };
`;
eval(code);
const api = globalThis.__api;

const obj1 = { id: 'bank_e_q0', question: '1 + 1 等于几？', options: ['一', '二', '三'], answer: 1, explanation: '一加一等于二' };
const obj2 = { id: 'bank_e_q1', question: '下列哪座城市是法国首都？', options: ['巴黎', '伦敦', '柏林'], answer: 0, explanation: '巴黎' };
const subj = { id: 'bank_e_q2', question: '简述题：请说明光合作用。', options: [], answer: -1, explanation: '参考答案要点' };
const obj3 = { id: 'bank_e_q3', question: '水的化学式是什么？', options: ['CO2', 'O2', 'H2O'], answer: 2, explanation: 'H2O' };
globalThis.allSections = [];
globalThis.currentQuestions = [obj1, obj2, subj, obj3];

const view = () => els.questionContent.innerHTML;
let pass = 0, fail = 0;
const check = (name, cond) => {
  if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name); }
};

// 1. 进考试：旧作答不残留（用户报的核心 bug）
globalThis.currentIndex = 0;
api.renderQuestion();
check('进考试：旧选择不高亮（无 selected 残留）', !view().includes('selected'));
check('进考试：无对错高亮与解析', !view().includes('option-item correct') && !view().includes('option-item wrong') && !view().includes('explanation-box'));
check('进考试：显示交卷按钮与计时器', view().includes('submitExam') && view().includes('examTimer'));

// 2. 考试中作答：只记考试会话，不写进度、不判对错
const before = JSON.stringify(globalThis.appState);
api.selectAnswer(0, 2);   // q0 选错（正确是下标 1）
api.selectAnswer(1, 0);   // q1 选对
check('考试作答：记入考试会话', globalThis.examState.answers['bank_e_q0'] === 2 && globalThis.examState.answers['bank_e_q1'] === 0);
check('考试作答：练习进度未被改写', JSON.stringify(globalThis.appState) === before);
check('考试作答：只高亮所选，不显示对错', view().includes('selected') && !view().includes('option-item correct') && !view().includes('option-item wrong'));
check('考试作答：不显示解析与答案', !view().includes('回答正确') && !view().includes('回答错误') && !view().includes('📌'));

// 3. 考试中主观题：不可看答案、不可自评
globalThis.currentIndex = 2;
api.renderQuestion();
check('考试主观题：无参考答案按钮/自评按钮', !view().includes('显示参考答案') && !view().includes('selfGrade'));
check('考试主观题：保留草稿区', view().includes('answer-draft'));
api.revealAnswer('bank_e_q2');
check('考试主观题：revealAnswer 被拦截', !globalThis.revealedSet.has('bank_e_q2') && !view().includes('explanation-box'));
api.selfGrade('bank_e_q2', true);
check('考试主观题：selfGrade 被拦截', JSON.stringify(globalThis.appState) === before);

// 4. 交卷：判分正确、合并进度、逐题回顾
globalThis.examSeconds = 125;
api.submitExam();
check('交卷：得分按计分题计算 1/3=33', view().includes('<div class="exam-score">33</div>'));
check('交卷：统计正确（错1 未答1）', view().includes('计分题正确: 1 / 3') && view().includes('❌ 错 1 题') && view().includes('⬜ 未答 1 题'));
check('交卷：主观题不计分标注', view().includes('主观题·不计分'));
check('交卷：逐题回顾渲染', view().includes('逐题回顾') && view().includes('你的答案：C · 正确答案：B'));
check('交卷：未作答显示 ⬜', view().includes('⬜ 未作答'));
check('交卷：错题重做入口只计答错的', view().includes('错题重做（1）'));
check('交卷：答错的合入进度进错题本', globalThis.appState.correct['bank_e_q0'] === false && globalThis.appState.answers['bank_e_q0'] === 2);
check('交卷：答对的记为正确', globalThis.appState.correct['bank_e_q1'] === true && globalThis.appState.answers['bank_e_q1'] === 0);
check('交卷：未作答不写入进度', globalThis.appState.answers['bank_e_q3'] === undefined);
check('交卷：记录考试历史', globalThis.appState.examHistory.length === 1 && globalThis.appState.examHistory[0].score === 33 && globalThis.appState.examHistory[0].correct === 1 && globalThis.appState.examHistory[0].total === 3 && globalThis.appState.examHistory[0].time === 125);
check('交卷后：考试会话结束', api.inExamSession() === false);

// 5. 新一场考试：上一场的考试作答不残留
globalThis.examState = { answers: {}, submitted: false };
globalThis.currentIndex = 0;
api.renderQuestion();
check('新考试：上一场作答不残留', !view().includes('selected'));

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
