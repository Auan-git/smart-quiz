// PDF / Excel 导入测试：readFileAsText → 文本 → 本地解析 全链路
// 运行：node _import_test.mjs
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
${grab('parseAnswerText')}
${grab('normalizeSections')}
${grab('localParse')}
${grab('decodeXml')}
${grab('parseCsv')}
${grab('rowsToQuestionText')}
${grab('readZipEntry')}
${grab('colLetterToIndex')}
${grab('extractSpreadsheetText')}
${grab('pdfHexToStr')}
${grab('decodePdfLiteral')}
${grab('mapPdfChars')}
${grab('extractPdfText')}
${grab('readFileAsText')}
globalThis.__api = { readFileAsText, extractSpreadsheetText, extractPdfText, rowsToQuestionText, parseCsv, localParse, normalizeSections };
`;
eval(code);
const api = globalThis.__api;
const parse = (t) => api.normalizeSections({ sections: api.localParse(t) });

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};

// 1. CSV（表头 + 多选/判断/主观）
const csvBytes = readFileSync('测试表格.csv');
const csvFile = new File([csvBytes], '测试表格.csv');
const csvText = await api.readFileAsText(csvFile);
const csvQs = parse(csvText).flatMap(s => s.questions);
check('CSV：识别 4 题', csvQs.length === 4, csvText.slice(0, 80));
check('CSV：单选答案 B→1', csvQs[0].answer === 1 && csvQs[0].options.join(',') === '2,3,4');
check('CSV：多选答案 BD→[1,3]', JSON.stringify(csvQs[1].answer) === '[1,3]', JSON.stringify(csvQs[1].answer));
check('CSV：判断题构造选项', csvQs[2].options.join(',') === '正确,错误' && csvQs[2].answer === 0);
check('CSV：主观题答案进参考答案', csvQs[3].options.length === 0 && csvQs[3].explanation.includes('光反应'));

// 2. XLSX（sharedStrings 路径）
const xlsxBuf = readFileSync('测试表格.xlsx');
const xlsxFile = new File([xlsxBuf], '测试表格.xlsx');
const xlsxText = await api.readFileAsText(xlsxFile);
const xlsxQs = parse(xlsxText).flatMap(s => s.questions);
check('XLSX：识别 4 题', xlsxQs.length === 4, xlsxText.slice(0, 80));
check('XLSX：与 CSV 结果一致', JSON.stringify(xlsxQs.map(q => q.answer)) === JSON.stringify(csvQs.map(q => q.answer)), JSON.stringify(xlsxQs.map(q => q.answer)));
check('XLSX：题干/解析保留', xlsxQs[0].question.includes('1+1') && xlsxQs[0].explanation.includes('因为'));

// 3. 无表头 CSV（序号列 + 启发式列识别）
const noHeader = '1,中国的首都是？,上海,北京,广州,,B,北京是首都\n2,下列哪些是偶数？,1,2,3,4,BD,2 和 4\n';
const nhQs = parse(api.rowsToQuestionText(api.parseCsv(noHeader))).flatMap(s => s.questions);
check('无表头：序号列跳过、识别 2 题', nhQs.length === 2 && nhQs[0].question.includes('首都'), JSON.stringify(nhQs.map(q => q.question)));
check('无表头：答案列启发式命中', nhQs[0].answer === 1 && JSON.stringify(nhQs[1].answer) === '[1,3]');

// 4. PDF（手写文字层 + Answer/Analysis 标记 + 多选）
const pdfBytes = readFileSync('测试题库.pdf');
const pdfFile = new File([pdfBytes], '测试题库.pdf');
const pdfText = await api.readFileAsText(pdfFile);
check('PDF：提取文字层', pdfText.includes('What is 1+1') && pdfText.includes('even numbers'), pdfText.slice(0, 100));
const pdfQs = parse(pdfText).flatMap(s => s.questions);
check('PDF：识别 2 题', pdfQs.length === 2, JSON.stringify(pdfQs.map(q => q.question)));
check('PDF：单选 Answer: A → 0', pdfQs[0].answer === 0 && pdfQs[0].explanation.includes('1+1=2'));
check('PDF：多选 Answer: BD → [1,3]', JSON.stringify(pdfQs[1].answer) === '[1,3]');

// 5. .xls 明确报错
const xlsErr = await api.readFileAsText(new File([new Uint8Array([1])], '旧版.xls')).then(() => null, e => e.message);
check('XLS：明确提示转存', (xlsErr || '').includes('.csv'), String(xlsErr));

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
