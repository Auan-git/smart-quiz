// 本地快速解析测试：规则解析标准试卷格式，与 AI 解析产物等价
// 运行：node _local_parse_test.mjs
import { readFileSync } from 'fs';

const html = readFileSync('index.html', 'utf-8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const grab = (name) => {
  const re = new RegExp(`(async\\s+)?function ${name}\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}`, 'm');
  const m = script.match(re);
  if (!m) throw new Error('function not found: ' + name);
  return m[0];
};
const code = `
${grab('normalizeAnswer')}
${grab('normalizeSections')}
${grab('localParse')}
${grab('parseAnswerText')}
globalThis.__api = { localParse, normalizeSections };
`;
eval(code);
const { localParse, normalizeSections } = globalThis.__api;
const parse = (t) => normalizeSections({ sections: localParse(t) });

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};

// 1. 真实题库 txt 与 AI 解析产物（json）等价
const txt = readFileSync('测试题库-10题.txt', 'utf-8');
const ref = JSON.parse(readFileSync('测试题库-10题.json', 'utf-8'));
const parsed = parse(txt);
const all = parsed.flatMap(s => s.questions);
const refAll = ref.sections.flatMap(s => s.questions);
check('真实题库：4 个分组', parsed.length === 4, parsed.map(s => s.title).join('|'));
check('真实题库：分组标题一致', parsed.map(s => s.title).join('|') === ref.sections.map(s => s.title).join('|'));
check('真实题库：10 道题', all.length === 10, 'got ' + all.length);
check('真实题库：题干一致', all.every((q, i) => q.question.replace(/\s+/g, '') === refAll[i].question.replace(/\s+/g, '')));
check('真实题库：选项一致', all.every((q, i) => JSON.stringify(q.options) === JSON.stringify(refAll[i].options)), JSON.stringify(all.map(q => q.options)));
check('真实题库：答案一致（与 AI 解析相同）', all.every((q, i) => q.answer === refAll[i].answer), all.map(q => q.answer).join(',') + ' vs ' + refAll.map(q => q.answer).join(','));
const subjQs = all.filter(q => q.options.length === 0);
check('真实题库：主观题参考答案进解析', subjQs.length === 5 && subjQs.every(q => q.explanation.length > 0) && subjQs.some(q => q.explanation.includes('曹雪芹')) && subjQs.some(q => q.explanation.includes('光反应')));

// 2. 同行多选项
const inline = parse('1. 2+2 等于几？A. 3 B. 4 C. 5\n答案：B\n解析：因为 2+2=4。');
check('同行内联选项：识别 3 个选项', inline.length === 1 && inline[0].questions[0].options.join(',') === '3,4,5', JSON.stringify(inline));
check('同行内联选项：答案 B→下标1', inline[0].questions[0].answer === 1);
check('同行内联选项：解析保留', inline[0].questions[0].explanation.includes('2+2=4'));

// 3. 判断题
const judge = parse('1、地球是圆的。\n答案：对');
check('判断题：自动构造选项', judge[0].questions[0].options.join(',') === '正确,错误' && judge[0].questions[0].answer === 0);
const judge2 = parse('2. 声音在真空中最快。\n答案：错误');
check('判断题：错误→下标1', judge2[0].questions[0].answer === 1);

// 4. 填空/简答：答案进解析
const subj = parse('3.《红楼梦》的作者是____。\n答案：曹雪芹\n解析：前八十回为曹雪芹所著。');
check('填空题：无选项、无标准答案', subj[0].questions[0].options.length === 0 && subj[0].questions[0].answer === -1);
check('填空题：答案并入参考答案', subj[0].questions[0].explanation.includes('答案：曹雪芹') && subj[0].questions[0].explanation.includes('前八十回'));

// 5. 多选答案不误判为单选
const multi = parse('4. 下列哪些正确？\nA. 甲\nB. 乙\nC. 丙\n答案：AB');
check('多选题：识别为多选下标数组', JSON.stringify(multi[0].questions[0].answer) === '[0,1]', JSON.stringify(multi[0].questions[0].answer));

// 6. 分组标题
const secs = parse('一、单选题\n1. 题一？\nA. 甲\nB. 乙\n答案：A\n二、判断题\n1、题二。\n答案：对');
check('分组标题：识别多个分组', secs.length === 2 && secs[0].title === '一、单选题' && secs[1].title === '二、判断题', JSON.stringify(secs.map(s => s.title)));

// 7. 无题目文本
check('无题目：返回空', parse('只是一段说明文字\n没有题号也没有选项').length === 0);

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
