// 测试 docx 本地文本提取（复用 应用脚本中的 extractDocxText 实现）
import { readFileSync } from 'fs';

import { grab } from './tests/source.mjs';
const fnSrc = grab('extractDocxText');
eval(fnSrc.replace('async function extractDocxText', 'globalThis.extractDocxText = async function'));

for (const f of ['阅读.docx', '听力.docx']) {
  try {
    const buf = readFileSync(f);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const text = await globalThis.extractDocxText(ab);
    console.log(`--- ${f}: OK, ${text.length} chars ---`);
    console.log(text.slice(0, 300).replace(/\n/g, ' | '));
    console.log();
  } catch (e) {
    console.log(`--- ${f}: FAIL - ${e.message} ---`);
    process.exitCode = 1;
  }
}
