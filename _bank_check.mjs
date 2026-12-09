// 测试题库导入检查：验证 测试题库-10题.json 能被 index.html 的导入逻辑正常规范化
// 运行：node _bank_check.mjs
import { readFileSync } from 'fs';

const html = readFileSync('index.html', 'utf-8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const grab = (name) => {
  const re = new RegExp(`(async\\s+)?function ${name}\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}`, 'm');
  const m = script.match(re);
  if (!m) throw new Error('function not found: ' + name);
  return m[0];
};
eval(`${grab('normalizeAnswer')}
${grab('normalizeSections')}
globalThis.__api = { normalizeSections };`);
const { normalizeSections } = globalThis.__api;

const raw = JSON.parse(readFileSync('测试题库-10题.json', 'utf-8'));
const sections = normalizeSections(raw);

let pass = 0, fail = 0;
const check = (name, cond) => {
  if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name); }
};

const all = sections.flatMap(s => s.questions);
check('导入：分组数为 4', sections.length === 4);
check('导入：总题数为 10', all.length === 10);
check('导入：分组标题保留', sections.map(s => s.title).join('|') === '一、单选题|二、判断题|三、填空题|四、简答与论述');
check('客观题：5 题（单选3+判断2）均有合法选项与答案下标',
  all.filter(q => q.options.length > 0).length === 5 &&
  all.filter(q => q.options.length > 0).every(q => q.answer >= 0 && q.answer < q.options.length));
check('主观题：5 题（填空2+简答2+论述1）均为 options=[]、answer=-1 且有参考答案',
  all.filter(q => q.options.length === 0).length === 5 &&
  all.filter(q => q.options.length === 0).every(q => q.answer === -1 && q.explanation.length > 0));
check('填空题答案已入解析字段', all.find(q => q.question.includes('红楼梦')).explanation.includes('曹雪芹'));
check('判断题选项为 正确/错误', all.find(q => q.question.includes('公转')).options.join(',') === '正确,错误');

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
