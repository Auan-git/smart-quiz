// 真实网络端到端：真实同步码 → 加密 → 上传真实 Supabase → 下载 → 解密 → 错码拒绝
import { readFileSync } from 'fs';

const html = readFileSync('index.html', 'utf-8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const grab = (n) => {
  const m = script.match(new RegExp('(async\\s+)?function ' + n + '\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}', 'm'));
  if (!m) throw new Error('not found: ' + n);
  return m[0];
};
const SYNC_SALT = script.match(/const SYNC_SALT = '([^']+)'/)[1];
const settings = {
  supabaseUrl: 'https://flvododpgebzmbrwrqwx.supabase.co',
  supabaseAnonKey: 'sb_publishable_hJ0j76MC_vIjq1qJs6kG5w_ZIHK0PXe'
};

const code = `
const SYNC_SALT = ${JSON.stringify(SYNC_SALT)};
const settings = ${JSON.stringify(settings)};
let _syncKeyCache = { code: '', key: null };
${grab('normalizeSyncCode')}
${grab('getSyncKey')}
${grab('bytesToB64')}
${grab('b64ToBytes')}
${grab('hashSyncCode')}
${grab('encryptSyncPayload')}
${grab('decryptSyncPayload')}
${grab('supabaseHeaders')}
${grab('supabaseFetch')}
globalThis.__x = { normalizeSyncCode, hashSyncCode, encryptSyncPayload, decryptSyncPayload, supabaseFetch };
`;
eval(code);
const X = globalThis.__x;

const CODE = 'REAL-TEST-' + Math.random().toString(36).slice(2, 10).toUpperCase();
const payload = {
  v: 1, updatedAt: Date.now(),
  state: {
    answers: { q1: 0, q2: 3 }, correct: { q1: true }, starred: {},
    theme: 'dark', currentBankId: 'b1',
    examHistory: [{ date: '2026-12-08', score: 88 }]
  },
  banks: [{ id: 'b1', name: '测试题库', sections: [] }]
};
console.log('同步码:', CODE);

let fail = 0;
const check = (n, ok, extra) => { console.log((ok ? '  ✓ ' : '  ✗ ') + n + (ok || !extra ? '' : ' — ' + extra)); if (!ok) fail++; };

const hash = await X.hashSyncCode(CODE);
const enc = await X.encryptSyncPayload(payload, CODE);
check('密文不含明文字段', !enc.includes('q1') && !enc.includes('88'));

await X.supabaseFetch('/rest/v1/rpc/push_progress', { method: 'POST', body: JSON.stringify({ p_hash: hash, p_payload: enc }) });
check('真实上传 HTTP 成功', true);

const rows = await X.supabaseFetch('/rest/v1/rpc/pull_progress', { method: 'POST', body: JSON.stringify({ p_hash: hash }) });
check('真实下载到1行', Array.isArray(rows) && rows.length === 1, JSON.stringify(rows));

const dec = await X.decryptSyncPayload(rows[0].payload, CODE);
check('下载+解密与原文完全一致', JSON.stringify(dec) === JSON.stringify(payload));

let rejected = false;
try { await X.decryptSyncPayload(rows[0].payload, 'WRONG-CODE-XXXXXXX'); } catch { rejected = true; }
check('错码被拒绝', rejected);

// 同一把码换个写法（小写无分隔符）也应解得开
const dec2 = await X.decryptSyncPayload(rows[0].payload, CODE.toLowerCase().replace(/-/g, ''));
check('同码不同写法可解', JSON.stringify(dec2) === JSON.stringify(payload));

console.log(fail ? `\n失败 ${fail} 项` : '\n真实网络端到端全部通过');
process.exit(fail ? 1 : 0);
