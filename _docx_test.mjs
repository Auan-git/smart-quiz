// 测试 docx 本地文本提取（复用 index.html 中的 extractDocxText 实现）
import { readFileSync } from 'fs';

const html = readFileSync('index.html', 'utf-8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const re = /async function extractDocxText\([^)]*\)\s*\{[\s\S]*?\n\}/m;
const fnSrc = script.match(re)[0];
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
