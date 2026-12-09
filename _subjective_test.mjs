// 主观题（填空/简答/论述大题）作答闭环测试
// 运行：node _subjective_test.mjs
import { readFileSync } from 'fs';

const html = readFileSync('index.html', 'utf-8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

// 0. 语法检查：整个脚本必须能编译
try {
  new Function(script);
  console.log('PASS 语法：index.html 内嵌脚本可编译');
} catch (e) {
  console.log('FAIL 语法：' + e.message);
  process.exit(1);
}

// 0b. _e2e_test.mjs 的提示词提取正则仍需匹配
const prompt = script.match(/const PARSE_SYSTEM_PROMPT = `([\s\S]*?)`;/);
if (prompt && prompt[1].includes('简答题、论述题、计算题')) {
  console.log('PASS 提示词：PARSE_SYSTEM_PROMPT 提取正常，且已含主观题规则');
} else {
  console.log('FAIL 提示词：提取失败或缺少主观题规则');
  process.exit(1);
}

// ---- DOM / 全局桩 ----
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
globalThis.appState = { answers: {}, correct: {}, starred: {}, drafts: {}, examHistory: [] };
globalThis.currentMode = 'all';
globalThis.practiceMode = 'sequential';
globalThis.revealedSet = new Set();
globalThis.attemptAnswered = new Set();
globalThis.draftMap = {};
globalThis.multiDraft = {};
globalThis.optionOrderCache = {};
globalThis.currentIndex = 0;
globalThis.currentBank = null;
globalThis.settings = { autoNext: false };
globalThis.autoNextTimer = null;
globalThis.persistCount = 0;
globalThis.persist = () => { globalThis.persistCount++; };
globalThis.updateStats = () => {};
globalThis.renderSidebar = () => {};
globalThis.updateExamTimer = () => {};
globalThis.showCompletion = () => { throw new Error('unexpected showCompletion'); };

const grab = (name) => {
  const re = new RegExp(`(async\\s+)?function ${name}\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}`, 'm');
  const m = script.match(re);
  if (!m) throw new Error('function not found: ' + name);
  return m[0];
};

const code = `
${grab('escapeHtml')}
${grab('getQuestionSource')}
${grab('inExamSession')}
${grab('isMulti')}
${grab('renderRich')}
${grab('needShuffleOptions')}
${grab('getOptionOrder')}
${grab('renderQuestion')}
${grab('selectAnswer')}
${grab('saveDraft')}
${grab('revealAnswer')}
${grab('selfGrade')}
globalThis.__api = { renderQuestion, selectAnswer, saveDraft, revealAnswer, selfGrade };
`;
eval(code);
const api = globalThis.__api;

const subj = { id: 'bank_x_q0', question: '简述光合作用的过程', options: [], answer: -1, explanation: '光反应和暗反应两个阶段，先吸收光能再固定二氧化碳。' };
const subjNoExp = { id: 'bank_x_q2', question: '论述题：请分析……', options: [], answer: -1, explanation: '' };
const obj = { id: 'bank_x_q1', question: '中国的首都是？', options: ['上海', '北京', '广州'], answer: 1, explanation: '北京是首都。' };
globalThis.examState = null;
globalThis.currentQuestions = [subj, subjNoExp, obj];
globalThis.currentBank = { name: '测试库', sections: [{ title: '第一章', questions: [subj, subjNoExp, obj] }] };

const view = () => els.questionContent.innerHTML;
let pass = 0, fail = 0;
const check = (name, cond) => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name); }
};

// 1. 主观题初始渲染：草稿区 + 显示按钮，答案未暴露
globalThis.currentIndex = 0;
api.renderQuestion();
check('主观题初始：渲染作答草稿区', view().includes('answer-draft') && view().includes('我的作答 / 草稿'));
check('主观题初始：有「显示参考答案」按钮', view().includes('显示参考答案'));
check('主观题初始：参考答案未暴露', !view().includes('explanation-box show'));
check('主观题初始：无选项列表', !view().includes('options-list'));

// 2. 显示参考答案
api.revealAnswer('bank_x_q0');
check('显示参考答案：出现参考答案内容', view().includes('explanation-box show') && view().includes('光反应和暗反应'));
check('显示参考答案：按钮消失', !view().includes('显示参考答案'));

// 3. 自评「不会」→ 进错题本口径
api.selfGrade('bank_x_q0', false);
check('自评不会：answers=-2', globalThis.appState.answers['bank_x_q0'] === -2);
check('自评不会：correct=false', globalThis.appState.correct['bank_x_q0'] === false);
check('自评不会：界面显示自评状态', view().includes('已自评：❌ 不会'));
const wrongCount = globalThis.currentQuestions.filter(q => globalThis.appState.answers[q.id] !== undefined && !globalThis.appState.correct[q.id]).length;
check('自评不会：计入错题统计', wrongCount === 1);

// 4. 改判「会了」
api.selfGrade('bank_x_q0', true);
check('改判会了：correct=true 且状态更新', globalThis.appState.correct['bank_x_q0'] === true && view().includes('已自评：✅ 会了'));

// 5. 草稿保存与回显
api.saveDraft('bank_x_q0', '我的草稿 <b>粗体</b>');
check('草稿：写入 appState.drafts', globalThis.appState.drafts['bank_x_q0'] === '我的草稿 <b>粗体</b>');
api.renderQuestion();
check('草稿：回显且转义 HTML', view().includes('我的草稿 &lt;b&gt;粗体&lt;/b&gt;'));
await new Promise(r => setTimeout(r, 700));
check('草稿：防抖后触发持久化', globalThis.persistCount >= 1);

// 6. 无解析的主观题：显示占位
globalThis.currentIndex = 1;
globalThis.revealedSet.clear();
api.renderQuestion();
api.revealAnswer('bank_x_q2');
check('无参考答案：显示占位提示', view().includes('（本题未提供参考答案）'));

// 7. 客观题回归：选项作答逻辑不变
globalThis.currentIndex = 2;
api.renderQuestion();
check('客观题：渲染选项列表', view().includes('options-list') && view().includes('option-item'));
check('客观题：无草稿区', !view().includes('answer-draft'));
api.selectAnswer(2, 1);
check('客观题：选对判 true', globalThis.appState.answers['bank_x_q1'] === 1 && globalThis.appState.correct['bank_x_q1'] === true);
check('客观题：显示正确反馈与答案', view().includes('✅ 回答正确！') && view().includes('📌 正确答案：B'));
api.selectAnswer(2, 0);
check('客观题：改选判 false 并标红', globalThis.appState.correct['bank_x_q1'] === false && view().includes('❌ 回答错误。'));

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
