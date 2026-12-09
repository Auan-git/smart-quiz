// 题目导航测试：顺序练习跨题型跳转、完成页触发、考试停卷
// 运行：node _nav_test.mjs
import { readFileSync } from 'fs';

const html = readFileSync('index.html', 'utf-8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const grab = (name) => {
  const re = new RegExp(`(async\\s+)?function ${name}\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}`, 'm');
  const m = script.match(re);
  if (!m) throw new Error('function not found: ' + name);
  return m[0];
};

globalThis.practiceMode = 'sequential';
globalThis.currentMode = 'all';
globalThis.currentSectionIdx = -1;
globalThis.currentIndex = 0;
globalThis.currentQuestions = [];
globalThis.allSections = [];
globalThis.examState = null;
globalThis.__toasts = [];
globalThis.toast = (m) => { globalThis.__toasts.push(m); };
globalThis.__renders = 0;
globalThis.renderQuestion = () => { globalThis.__renders++; };
globalThis.renderSidebar = () => {};

const code = `
${grab('inExamSession')}
${grab('nextQuestion')}
globalThis.__api = { nextQuestion, inExamSession };
`;
eval(code);
const api = globalThis.__api;

let pass = 0, fail = 0;
const check = (name, cond) => {
  if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name); }
};

const A = { id: 'a', question: 'A', options: ['1'], answer: 0, explanation: '' };
const B = { id: 'b', question: 'B', options: ['1'], answer: 0, explanation: '' };
const C = { id: 'c', question: 'C', options: ['1'], answer: 0, explanation: '' };
globalThis.allSections = [
  { title: '一、单选题', type: 'custom', questions: [A, B] },
  { title: '二、判断题', type: 'custom', questions: [C] }
];

// 1. 列表中间：正常前进
globalThis.currentMode = '一、单选题';
globalThis.currentQuestions = [A, B];
globalThis.currentIndex = 0;
api.nextQuestion();
check('中间：正常下一题', globalThis.currentIndex === 1);

// 2. 章节末尾：自动跳到下一个题型
api.nextQuestion();
check('跨题型：进入下一个题型', globalThis.currentMode === '二、判断题' && globalThis.currentIndex === 0);
check('跨题型：题目列表切换', globalThis.currentQuestions.length === 1 && globalThis.currentQuestions[0].id === 'c');
check('跨题型：提示用户', globalThis.__toasts.some(t => t.includes('二、判断题')));

// 3. 最后一个题型做完：进入完成页（全库视图）
api.nextQuestion();
check('全部完成：切到全库视图并触发完成页', globalThis.currentMode === 'all' && globalThis.currentIndex === 3 && globalThis.currentQuestions.length === 3);

// 4. all 模式末尾：显示完成页而不是卡住
globalThis.currentMode = 'all';
globalThis.currentSectionIdx = -1;
globalThis.currentQuestions = [A, B, C];
globalThis.currentIndex = 2;
api.nextQuestion();
check('all 模式：末尾进入完成页', globalThis.currentIndex === 3);

// 5. 考试中末尾：停在最后一题等待交卷
globalThis.practiceMode = 'exam';
globalThis.examState = { answers: {}, submitted: false };
globalThis.currentQuestions = [A, B, C];
globalThis.currentIndex = 2;
api.nextQuestion();
check('考试：末尾停卷不越界', globalThis.currentIndex === 2);

// 6. 错题模式末尾：显示完成页
globalThis.practiceMode = 'wrong';
globalThis.examState = null;
globalThis.currentMode = 'wrong';
globalThis.currentQuestions = [A];
globalThis.currentIndex = 0;
api.nextQuestion();
check('错题模式：末尾进入完成页', globalThis.currentIndex === 1);

// 7. 空列表不崩溃
globalThis.currentQuestions = [];
globalThis.currentIndex = 0;
const rendersBefore = globalThis.__renders;
api.nextQuestion();
check('空列表：不崩溃不渲染', globalThis.__renders === rendersBefore && globalThis.currentIndex === 0);

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
