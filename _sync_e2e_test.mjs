// 集成测试：模拟两台设备通过云端同步进度（核心用户故事）
// 设备A做题 → push 到"云端" → 设备B（全新空状态）→ pull → 应恢复出A的进度
// 网络层用假 Supabase 桩替换，其余全部复用 应用脚本的真实实现。

import { script, grab } from './tests/source.mjs';
const SYNC_SALT = script.match(/const SYNC_SALT = '([^']+)'/)[1];

// ---- 假 Supabase 云端（内存表） ----
const cloud = new Map(); // code_hash -> { payload, updated_at }
let fetchLog = [];
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  fetchLog.push((opts && opts.method || 'GET') + ' ' + u);
  const body = opts && opts.body ? JSON.parse(opts.body) : {};
  if (u.endsWith('/rest/v1/rpc/pull_progress')) {
    const row = cloud.get(body.p_hash);
    const text = JSON.stringify(row ? [{ payload: row.payload, updated_at: row.updated_at }] : []);
    return { ok: true, status: 200, text: async () => text };
  }
  if (u.endsWith('/rest/v1/rpc/push_progress')) {
    if (typeof body.p_payload !== 'string' || body.p_payload.length > 1200000) {
      return { ok: false, status: 400, text: async () => '{"message":"payload too large"}' };
    }
    cloud.set(body.p_hash, { payload: body.p_payload, updated_at: new Date().toISOString() });
    return { ok: true, status: 204, text: async () => '' };
  }
  return { ok: false, status: 404, text: async () => '{"message":"not found: ' + u + '"}' };
};

// ---- DOM / 应用环境桩 ----
const fakeEl = () => ({ value: '', textContent: '', style: {}, innerHTML: '', classList: { add(){}, remove(){} } });
const domEls = { syncCodeInput: fakeEl(), syncStatus: fakeEl() };
globalThis.document = {
  getElementById: (id) => domEls[id] || fakeEl(),
  documentElement: { getAttribute: () => null, setAttribute(){}, removeAttribute(){} },
  createElement: () => fakeEl(),
  querySelectorAll: () => [],
  addEventListener(){}
};

const settings = { supabaseUrl: 'https://fake.supabase.co', supabaseAnonKey: 'fake-anon-key' };
const noop = () => {};
function makeState(answers) {
  return {
    answers, correct: {}, starred: {}, theme: 'light',
    currentBankId: 'bank_a', examHistory: [], updatedAt: 0
  };
}
const bankA = { id: 'bank_a', name: '题库A', builtin: false, sections: [{ title: 'S1', questions: [] }] };

const code = `
const SETTINGS_KEY = 'quiz_settings_v2';
const SYNC_SALT = ${JSON.stringify(SYNC_SALT)};
const settings = ${JSON.stringify(settings)};
let _syncKeyCache = { code: '', key: null };
let syncCfg = { code: '', lastSyncAt: 0, lastError: '' };
let syncing = false;
let syncTimer = null;
let appState = null;
let bankStore = null;
let currentBank = null;
let allSections = [];

function loadJSON(k, f) { return f; }
function saveJSON() {}
function persistSyncCfg() {}
function toast() {}
function persistBanks() {}
function persist() { appState.updatedAt = Date.now(); scheduleSyncPush(); }
function renderBankSelect() {}
${grab('copySyncStatus')}
function renderSidebar() {}
function updateModeTabs() {}
function renderQuestion() {}
function updateStats() {}
function switchBank(id) { currentBank = bankStore.banks.find(b => b.id === id) || null; allSections = currentBank ? currentBank.sections : []; }

${grab('normalizeSyncCode')}
${grab('formatSyncCode')}
${grab('currentSyncCode')}
${grab('syncSupported')}
${grab('refreshSyncStatus')}
${grab('getSyncKey')}
${grab('bytesToB64')}
${grab('b64ToBytes')}
${grab('hashSyncCode')}
${grab('encryptSyncPayload')}
${grab('decryptSyncPayload')}
${grab('supabaseHeaders')}
${grab('supabaseFetch')}
${grab('buildSettingsPayload')}
${grab('applySettingsPayload')}
${grab('buildSyncPayload')}
${grab('mergeMaps')}
${grab('mergeHistory')}
${grab('mergeBanks')}
${grab('applySyncData')}
${grab('doPush')}
${grab('doPull')}
${grab('syncDo')}
${grab('scheduleSyncPush')}

globalThis.__t = {
  syncDo,
  loadDevice(s, b) { appState = s; bankStore = b; currentBank = null; allSections = []; _syncKeyCache = { code: '', key: null }; },
  getState: () => appState,
  getBanks: () => bankStore,
  setCode(c) { syncCfg.code = normalizeSyncCode(c); },
  getSyncCfg: () => syncCfg,
  cleanup() { if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; } }
};
`;
eval(code);
const T = globalThis.__t;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}

const SYNC_CODE = 'XK3M-9F2A-77QP-22ZZ';

// ---- 设备A：全新状态，做3题，上传 ----
console.log('\n[设备A] 做题并上传');
T.loadDevice(makeState({ q1: 0, q2: 1, q3: 2 }), { banks: [bankA] });
T.setCode(SYNC_CODE);
const rA = await T.syncDo('push', { silent: true });
check('push 成功', T.getSyncCfg().lastError === '', T.getSyncCfg().lastError);
check('云端已有1行', cloud.size === 1, 'size=' + cloud.size);
const stored = [...cloud.values()][0];
check('云端存的是密文(v1.)', stored.payload.startsWith('v1.'));
check('云端无明文题号', !Buffer.from(stored.payload.split('.')[2], 'base64').includes('"q1":0'));

// ---- 设备B：全新空状态，同码拉取 ----
console.log('\n[设备B] 空进度拉取恢复');
T.loadDevice(makeState({}), { banks: [bankA] });
T.setCode(SYNC_CODE);
const rB = await T.syncDo('pull', { silent: true });
const stB = T.getState();
check('恢复出3题作答', Object.keys(stB.answers).length === 3, JSON.stringify(stB.answers));
check('答案值一致', stB.answers.q1 === 0 && stB.answers.q2 === 1 && stB.answers.q3 === 2, JSON.stringify(stB.answers));
check('拉取报告已合并', /恢复并合并/.test(rB), rB);
check('拉取后 updatedAt 已刷新(本地为最新)', stB.updatedAt > 0);

// ---- 设备B继续做2题再上传；设备A再拉取应看到B的新增 ----
console.log('\n[设备B] 继续做题 → [设备A] 拉取');
stB.answers.q4 = 3;
stB.answers.q5 = 0;
stB.updatedAt = Date.now() + 1000; // B 的修改更新
await T.syncDo('push', { silent: true });

T.loadDevice(makeState({ q1: 0, q2: 1, q3: 2 }), { banks: [bankA] }); // A 本地仍是旧3题
T.setCode(SYNC_CODE);
await T.syncDo('pull', { silent: true });
const stA = T.getState();
check('A 看到 B 新增的2题', stA.answers.q4 === 3 && stA.answers.q5 === 0, JSON.stringify(stA.answers));
check('A 原有3题未丢', stA.answers.q1 === 0 && stA.answers.q3 === 2, JSON.stringify(stA.answers));

// ---- 输错码：查不到记录，提示可能码错，且不污染本地 ----
console.log('\n[输错同步码] 提示核对且不污染');
T.loadDevice(makeState({ q9: 1 }), { banks: [bankA] });
T.setCode('WRONG-CODE-WRONG-CODE-99');
const rWrong = await T.syncDo('pull', { silent: true });
check('返回"没有记录"并警示码可能错', /没有记录.*同步码输错|同步码输错.*没有记录/.test(rWrong), rWrong);
check('未标记为解密错误', !T.getSyncCfg().lastError, 'lastError=' + T.getSyncCfg().lastError);
check('本地进度未被清空', T.getState().answers.q9 === 1, JSON.stringify(T.getState().answers));

// ---- 数据损坏：哈希能查到但密文被破坏 → 报解密错误 ----
console.log('\n[云端数据损坏] 报解密错误');
const goodRow = [...cloud.entries()][0];
cloud.set(goodRow[0], { payload: 'v1.' + Buffer.from('123456789012').toString('base64') + '.' + Buffer.from('corrupted-cipher').toString('base64'), updated_at: new Date().toISOString() });
T.loadDevice(makeState({ q9: 1 }), { banks: [bankA] });
T.setCode(SYNC_CODE);
await T.syncDo('pull', { silent: true });
check('损坏数据报解密错误', /无法解密/.test(T.getSyncCfg().lastError || ''), 'lastError=' + T.getSyncCfg().lastError);
check('本地进度仍完好', T.getState().answers.q9 === 1, JSON.stringify(T.getState().answers));
// 恢复云端正常数据供后续用例使用
cloud.set(goodRow[0], { payload: stored.payload, updated_at: new Date().toISOString() });

// 超出云端密文上限时，禁止抛弃题库后报告同步成功。
T.loadDevice(makeState({}), {banks:[{...bankA, name:'题'.repeat(310000)}]});
T.setCode('LARGE-TEST-CODE-1234');
const beforeSize = cloud.size;
await T.syncDo('push', {silent:true});
check('按实际密文长度拦截过大备份', /超过云端容量/.test(T.getSyncCfg().lastError));
check('不会上传缺题库的备份', cloud.size === beforeSize);

// ---- 云端不可达：保留已有云端备份 ----
let requests = 0;
globalThis.fetch = async () => { requests++; throw new Error('network down'); };
T.loadDevice(makeState({ q1: 0 }), { banks: [bankA] });
T.setCode(SYNC_CODE);
await T.syncDo('push', { silent: true });
check('读取失败后不会继续写入', requests === 1);
check('记录了错误', /network down/.test(T.getSyncCfg().lastError || ''), T.getSyncCfg().lastError);
check('本地状态完好', T.getState().answers.q1 === 0);

T.cleanup();
console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
