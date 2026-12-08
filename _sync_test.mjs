// 测试进度同步：加密往返 / 错码拒绝 / 多端合并语义（复用 index.html 中的实现）
import { readFileSync } from 'fs';

const html = readFileSync('index.html', 'utf-8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

const grab = (name) => {
  const re = new RegExp(`(async\\s+)?function ${name}\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}`, 'm');
  const m = script.match(re);
  if (!m) throw new Error('function not found: ' + name);
  return m[0];
};

const SYNC_SALT = script.match(/const SYNC_SALT = '([^']+)'/)[1];

// 这些函数依赖的全局：给最小桩
const settings = { supabaseUrl: '', supabaseAnonKey: '' };
let appState = {
  answers: {}, correct: {}, starred: {}, theme: 'light',
  currentBankId: '', examHistory: [], updatedAt: 0
};
let bankStore = { banks: [] };

const code = `
const SYNC_SALT = ${JSON.stringify(SYNC_SALT)};
let _syncKeyCache = { code: '', key: null };
${grab('normalizeSyncCode')}
${grab('formatSyncCode')}
${grab('bytesToB64')}
${grab('b64ToBytes')}
${grab('getSyncKey')}
${grab('hashSyncCode')}
${grab('encryptSyncPayload')}
${grab('decryptSyncPayload')}
${grab('buildSyncPayload')}
${grab('mergeMaps')}
${grab('mergeHistory')}
${grab('mergeBanks')}
globalThis.__sync = { normalizeSyncCode, formatSyncCode, hashSyncCode, encryptSyncPayload, decryptSyncPayload, buildSyncPayload, mergeMaps, mergeHistory, mergeBanks };
`;
eval(code);
const S = globalThis.__sync;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}

// ---- 1. 同步码规范化 ----
console.log('\n[1] 同步码规范化');
check('去分隔符转大写', S.normalizeSyncCode('ab-cd ef12') === 'ABCDEF12');
check('生成格式为 4-4-4-4', S.formatSyncCode('ABCDEFGH2345WXYZ') === 'ABCD-EFGH-2345-WXYZ');
check('规范化后仍可往返', S.normalizeSyncCode(S.formatSyncCode('abc123def456')) === 'ABC123DEF456');

// ---- 2. 加密往返 ----
console.log('\n[2] 加密往返 (AES-GCM + PBKDF2)');
const payload = { v: 1, updatedAt: 123, state: { answers: { q1: 0, q2: 3 }, theme: 'dark' }, banks: [] };
const c1 = S.normalizeSyncCode('XK3M-9F2A-77QP-22ZZ');
const enc = await S.encryptSyncPayload(payload, c1);
check('密文格式 v1.iv.ct', /^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/.test(enc));
check('密文不含明文字段', !enc.includes('answers') && !enc.includes('q1'));
const dec = await S.decryptSyncPayload(enc, c1);
check('同码解密还原', JSON.stringify(dec) === JSON.stringify(payload));
check('大小写/分隔符不同的同一码也能解', JSON.stringify(await S.decryptSyncPayload(enc, 'xk3m9f2a77qp22zz')) === JSON.stringify(payload));

let wrongCodeRejected = false;
try { await S.decryptSyncPayload(enc, 'WRONG-CODE-WRONG-CODE-WRONG'); }
catch (e) { wrongCodeRejected = /无法解密|不兼容/.test(e.message); }
check('错码被拒绝', wrongCodeRejected);

let tamperRejected = false;
const parts = enc.split('.');
const tampered = parts[0] + '.' + parts[1] + '.' + Buffer.from('tampered-tampered').toString('base64');
try { await S.decryptSyncPayload(tampered, c1); } catch (e) { tamperRejected = /无法解密|不兼容/.test(e.message); }
check('篡改密文被拒绝', tamperRejected);

// ---- 3. 行键哈希 ----
console.log('\n[3] 行键 SHA-256');
const h1 = await S.hashSyncCode(c1);
check('64位小写hex', /^[0-9a-f]{64}$/.test(h1));
check('同码同哈希', h1 === (await S.hashSyncCode('xk3m9f2a77qp22zz')));
check('异码异哈希', h1 !== (await S.hashSyncCode('AAAAAAAAAAAAAAAAAAAAAAAA')));

// ---- 4. 载荷构建 ----
console.log('\n[4] 载荷构建');
appState = { answers: { q1: 0 }, correct: { q1: true }, starred: {}, theme: 'dark', currentBankId: 'bank_a', examHistory: [], updatedAt: 42 };
bankStore = { banks: [{ id: 'builtin', builtin: true, sections: [] }, { id: 'bank_a', builtin: false, sections: [] }] };
const built = S.buildSyncPayload();
check('v=1', built.v === 1);
check('updatedAt 取自 appState', built.updatedAt === 42);
check('内置题库被排除', built.banks.length === 1 && built.banks[0].id === 'bank_a');

// ---- 5. 合并语义 ----
console.log('\n[5] 多端合并');
// 5a: 本地旧、云端新 → 云端值胜出，但本地独有题目保留
const localOld = { answers: { q1: 0, qLocal: 1 }, correct: { q1: true }, starred: { qS: true }, theme: 'light', currentBankId: 'bank_a', examHistory: [{ date: '2026-01-01', score: 60 }], updatedAt: 100 };
const remoteNew = { answers: { q1: 3, qR: 2 }, correct: { q1: false }, starred: {}, theme: 'dark', currentBankId: 'bank_b', examHistory: [{ date: '2026-01-01', score: 80 }, { date: '2026-02-01', score: 90 }], updatedAt: 200 };
const m1 = S.mergeMaps(localOld.answers, remoteNew.answers, true);
check('云端新值覆盖同题', m1.q1 === 3, JSON.stringify(m1));
check('本地独有题保留', m1.qLocal === 1);
check('云端独有题并入', m1.qR === 2);
const h1m = S.mergeHistory(localOld.examHistory, remoteNew.examHistory, true);
check('同日期取云端', h1m.find(e => e.date === '2026-01-01').score === 80);
check('云端独有记录并入', h1m.length === 2);

// 5b: 本地新、云端旧 → 本地值胜出
const m2 = S.mergeMaps(localOld.answers, { q1: 3, qR: 2 }, false);
check('本地新值保留', m2.q1 === 0, JSON.stringify(m2));
check('云端独有题仍并入', m2.qR === 2);

// 5c: 题库并集
const banksM = S.mergeBanks([{ id: 'a', name: '本地A' }], [{ id: 'a', name: '云端A新名' }, { id: 'b', name: '云端B' }], true);
check('按id并集不重复', banksM.length === 2, JSON.stringify(banksM.map(b => b.id)));
check('云端新名胜出', banksM.find(b => b.id === 'a').name === '云端A新名');
const banksM2 = S.mergeBanks([{ id: 'a', name: '本地A新名' }], [{ id: 'a', name: '云端旧名' }], false);
check('本地新名保留', banksM2.find(b => b.id === 'a').name === '本地A新名');

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
