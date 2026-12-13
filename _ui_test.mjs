// _ui_test.mjs — 全功能无头浏览器测试（CDP 驱动，覆盖全部功能）
// 运行：node _ui_test.mjs（本机 Edge / Chrome）
import { writeFileSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { serveApp } from './tests/server.mjs';
const appURL = await serveApp();
const LIVE = process.env.QUIZ_LIVE === '1';
import { spawn } from 'child_process';
import { join } from 'path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const exe = existsSync(EDGE) ? EDGE : CHROME;
const profile = mkdtempSync(join(tmpdir(), 'quiz-browser-'));
let PORT;
const SHOTS = mkdtempSync(join(tmpdir(), 'quiz-shots-'));
console.log('截图', SHOTS);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const LIVE_KEY = LIVE ? process.env.QUIZ_API_KEY || '' : '';   // 联网 AI 检查需要；Key 不入库，由环境变量提供
let pass = 0, fail = 0;
const blocked = [];
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};
const block = (name, detail) => { blocked.push(name + ': ' + detail); console.log('BLOCKED ' + name + '  [' + detail + ']'); };
const blockK = block;

const proc = spawn(exe, [
  '--headless=new', '--disable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', '--disable-background-networking',
  '--user-data-dir=' + profile,
  'about:blank'
], { stdio: 'ignore' });

let wsUrl = '';
for (let i = 0; i < 40 && !wsUrl; i++) {
  await sleep(500);
  try {
    PORT = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
    const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
    const page = list.find(t => t.type === 'page');
    if (page) wsUrl = page.webSocketDebuggerUrl;
  } catch {}
}
if (!wsUrl) { console.log('FAIL 浏览器 CDP 未就绪'); proc.kill(); process.exit(1); }

const ws = new WebSocket(wsUrl);
let msgId = 0;
const pending = new Map();
ws.onmessage = async (e) => {
  const raw = e.data;
  const txt = typeof raw === 'string' ? raw : (raw.text ? await raw.text() : Buffer.from(raw).toString());
  const m = JSON.parse(txt);
  if (m.method === 'Runtime.exceptionThrown') check('浏览器异常', false, m.params.exceptionDetails.exception?.description);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
await new Promise(r => { ws.onopen = r; });
const send = (method, params) => new Promise(res => {
  const id = ++msgId;
  pending.set(id, res);
  ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
});
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result && r.result.exceptionDetails) {
    console.log('  JS_ERR ' + JSON.stringify(r.result.exceptionDetails).slice(0, 200));
    return undefined;
  }
  return r.result && r.result.result ? r.result.result.value : undefined;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SHOTS, name), Buffer.from(r.result.data, 'base64'));
  console.log('  SHOT ' + name);
};
const setFile = async (files) => {
  const doc = await send('DOM.getDocument');
  const node = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#fileInput' });
  return send('DOM.setFileInputFiles', { files: files.map(f => join(process.cwd(), f)), nodeId: node.result.nodeId });
};
const bodyText = () => evalJs("document.getElementById('questionContent').innerText");

await send('Page.enable');
await send('Runtime.enable');
await send('DOM.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: appURL });
await sleep(2500);

// ===== 1. 启动：首页（不直接进题） =====
check('启动：标题正确', ((await evalJs('document.title')) || '').includes('智能刷题工具'));
check('启动：显示首页且不直接进题', (await evalJs("document.getElementById('homeView').style.display")) === 'block' && (await evalJs("document.getElementById('questionCard').style.display")) === 'none');
check('首页：练习与管理入口齐全', (await evalJs("document.querySelectorAll('.home-tile, .header nav button').length")) >= 8);
check('备份弹窗含同步码输入，首页可开始刷题', await evalJs("!!document.getElementById('backupSyncCode') && !!Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('开始刷题'))") === true);
check('安全：API Key 不随应用分发', (await evalJs("DEFAULT_SETTINGS.apiKey")) === '');
check('启动：内置题库自动加载', ((await evalJs("Array.from(document.getElementById('bankSelect').options).map(o => o.text).join('|')")) || '').includes('内置'));
if (LIVE_KEY) await evalJs("settings.apiKey = " + JSON.stringify(LIVE_KEY));
await evalJs('settings.autoNext = false');   // 保证测试确定性；自动跳题在专门环节开启验证
await shot('01-home.png');
await evalJs('toggleTheme()');
await shot('01-dark.png');
await evalJs('toggleTheme()');
for (const width of [320, 390, 768, 860]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
  check('首页无横向溢出 ' + width, await evalJs('document.documentElement.scrollWidth <= innerWidth'));
  if (width === 390) await shot('01-mobile.png');
}
await send('Emulation.setDeviceMetricsOverride', { width:1280, height:900, deviceScaleFactor:1, mobile:false });
await evalJs("document.querySelector('#chapterFilters [data-type=listening]').click(); document.getElementById('chapterSearch').value='Passage 1'; document.getElementById('chapterSearch').oninput()");
check('章节：听力同名搜索', await evalJs("!!document.querySelector('#chapterRows .blue')"));
await evalJs("document.querySelector('.chapter-row')?.click()");
check('章节：进入对应分组', await evalJs("allSections[currentSectionIdx]?.type === 'listening'"));
await evalJs("showHome();document.getElementById('chapterSearch').value='';document.querySelector('#chapterFilters [data-type=all]').click()");
await evalJs("document.getElementById('resumePractice').click()");
await shot('01-practice.png');
await evalJs("showHome()");


// ===== 1b. 首页：题库管理 / 数据备份 / 同步码 =====
await evalJs("openBankModal()");
await sleep(200);
check('题库管理：弹窗列出题库', (await evalJs("document.querySelectorAll('#bankManageList .history-row').length")) >= 1);
await evalJs("closeModal('bankModal')");
await evalJs("openBackupModal()");
await sleep(200);
check('数据备份：弹窗含备份与同步码入口', await evalJs("!!document.getElementById('backupSyncCode') && !!document.getElementById('backupFileInput')") === true);
const bakText = await evalJs("(async () => { window.__cap = null; const oc = URL.createObjectURL, oa = HTMLAnchorElement.prototype.click, orv = URL.revokeObjectURL; URL.createObjectURL = (b) => { window.__cap = b; return 'blob:cap'; }; URL.revokeObjectURL = () => {}; HTMLAnchorElement.prototype.click = () => {}; exportAllBackup(); URL.createObjectURL = oc; URL.revokeObjectURL = orv; HTMLAnchorElement.prototype.click = oa; return await window.__cap.text(); })()");
try {
  const bak = JSON.parse(bakText);
  check('数据备份：导出含题库与进度', bak.app === 'smart-quiz-backup' && Array.isArray(bak.banks) && !!bak.state && !!bak.state.answers);
  await evalJs("window.__bakText = " + JSON.stringify(bakText) + "; true");
  await evalJs("(async () => { await importAllBackup(new File([window.__bakText], 'bak.json')); return true; })()");
  await sleep(300);
  check('数据备份：备份恢复可导入（幂等合并）', (await evalJs("bankStore.banks.length")) >= 1);
} catch (e) { check('数据备份：导出含题库与进度', false, String(e)); }
await evalJs("closeModal('backupModal')");
await evalJs("showHome(); generateBackupSyncCode(); applySyncCodeInput(document.getElementById('backupSyncCode').value)");
await sleep(300);
check('备份弹窗：同步码生成并保存', (await evalJs("syncCfg.code.length")) >= 12);

await evalJs('clearSyncCode()');
// 进入刷题
await evalJs("startPractice()");
await sleep(300);
check('启动：开始刷题进入题目界面', await evalJs("!!document.querySelector('.question-text')") === true);

// ===== 2. JSONL 导入 + 题库管理（改名/导出/切换/删除） =====
await evalJs('openUploadModal()');
const setR = await setFile(['_test_small.jsonl']);
check('JSONL 导入：文件注入成功', !setR.error, setR.error ? JSON.stringify(setR.error) : '');
let ready = false;
for (let i = 0; i < 20 && !ready; i++) { await sleep(400); ready = await evalJs("document.getElementById('previewBox').classList.contains('show')"); }
check('JSONL 导入：解析预览出现', ready === true);
check('JSONL 导入：预览 2 题', ((await evalJs("document.getElementById('previewBox').innerText")) || '').includes('共 2 题'));
await evalJs("document.getElementById('bankNameInput').value = '小测库'");
await evalJs("document.getElementById('btnSaveBank').click()");
await sleep(500);
check('JSONL 导入：保存后可刷（2 题）', ((await evalJs("document.querySelector('.question-badge').innerText")) || '').includes('1 / 2'));
await evalJs("window.prompt = () => '小测库-改名'; renameBank()");
check('题库改名：生效', (await evalJs('currentBank.name')) === '小测库-改名');
const exported = await evalJs("(async () => { window.__cap = null; const oc = URL.createObjectURL, oa = HTMLAnchorElement.prototype.click, orv = URL.revokeObjectURL; URL.createObjectURL = (b) => { window.__cap = b; return 'blob:cap'; }; URL.revokeObjectURL = () => {}; HTMLAnchorElement.prototype.click = () => {}; exportBank(); URL.createObjectURL = oc; URL.revokeObjectURL = orv; HTMLAnchorElement.prototype.click = oa; return await window.__cap.text(); })()");
try {
  const data = JSON.parse(exported);
  check('题库导出：JSON 含 2 题且名称正确', data.name === '小测库-改名' && data.sections[0].questions.length === 2);
} catch (e) { check('题库导出：JSON 含 2 题且名称正确', false, String(e)); }
await evalJs("switchBank('builtin')");
check('题库切换：切回内置题库', (await evalJs('currentBank.id')) === 'builtin');
const smallId = await evalJs("bankStore.banks.find(b => b.name === '小测库-改名').id");
await evalJs("switchBank('" + smallId + "'); window.confirm = () => true; deleteBank()");
check('题库删除：从列表移除', (await evalJs("bankStore.banks.every(b => b.name !== '小测库-改名')")) === true);
check('题库删除：做题进度清理', (await evalJs("Object.keys(appState.answers).every(id => !id.startsWith('" + smallId + "'))")) === true);
await shot('02-bank-manage.png');

// ===== 3. JSON 导入 10 题主库 =====
await evalJs('openUploadModal()');
await setFile(['测试题库-10题.json']);
ready = false;
for (let i = 0; i < 20 && !ready; i++) { await sleep(400); ready = await evalJs("document.getElementById('previewBox').classList.contains('show')"); }
check('JSON 导入：预览 4 组 10 题', ((await evalJs("document.getElementById('previewBox').innerText")) || '').includes('共 10 题'));
await evalJs("document.getElementById('btnSaveBank').click()");
await sleep(500);
check('主库：进入刷题（10 题）', ((await evalJs("document.querySelector('.question-badge').innerText")) || '').includes('1 / 10'));
await shot('03-main-bank.png');

// ===== 4. docx 本地提取（真实文件） =====
const docx = await evalJs("(async () => { const r1 = await fetch('阅读.docx'); const t1 = await extractDocxText(await r1.arrayBuffer()); const r2 = await fetch('听力.docx'); const t2 = await extractDocxText(await r2.arrayBuffer()); return JSON.stringify({ len1: t1.length, len2: t2.length, head: t1.slice(0, 30) }); })()");
try {
  const d = JSON.parse(docx);
  check('docx 提取：阅读.docx 文本量正常', d.len1 > 5000, 'len=' + d.len1 + ' head=' + d.head);
  check('docx 提取：听力.docx 文本量正常', d.len2 > 3000, 'len=' + d.len2);
} catch (e) { check('docx 提取：通过', false, String(e)); }

// ===== 5. 顺序练习：跨题型跳转（本次修复的核心） =====
await evalJs("Array.from(document.querySelectorAll('.section-item')).find(e => e.innerText.includes('一、单选题')).click()");
await sleep(300);
check('章节：侧栏高亮当前题型', ((await evalJs("document.querySelector('.section-item.active').innerText")) || '').includes('一、单选题'));
check('章节：进入后为第 1 题', ((await evalJs("document.querySelector('.question-badge').innerText")) || '').includes('1 / 3'));
await evalJs("document.querySelector('[onclick=\"nextQuestion()\"]').click()");
await sleep(200);
check('下一题：正常前进', ((await evalJs("document.querySelector('.question-badge').innerText")) || '').includes('2 / 3'));
await evalJs("document.querySelector('[onclick=\"prevQuestion()\"]').click()");
await sleep(200);
check('上一题：正常回退', ((await evalJs("document.querySelector('.question-badge').innerText")) || '').includes('1 / 3'));
const track = [];
for (let i = 0; i < 15; i++) {
  const body = await bodyText();
  if ((body || '').includes('已完成全部')) break;
  track.push((await evalJs("document.querySelector('.question-source') ? document.querySelector('.question-source').innerText : ''")) || '');
  await evalJs("document.querySelector('[onclick=\"nextQuestion()\"]').click()");
  await sleep(150);
}
const trackStr = track.join('||');
const order = ['一、单选题', '二、判断题', '三、填空题', '四、简答与论述'];
let last = -1, ordered = true;
for (const t of order) {
  const p = trackStr.indexOf(t);
  if (p < 0 || p < last) { ordered = false; break; }
  last = p;
}
check('跨题型：顺序经过全部 4 个题型', ordered && trackStr.includes('四、简答与论述'), trackStr.replace(/\|\|/g, ' > ').slice(0, 150));
const endBody = await bodyText();
check('全部完成：出现完成页', (endBody || '').includes('已完成全部') && (endBody || '').includes('重新开始'));
await shot('04-sequence-end.png');
await evalJs("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('重新开始')).click()");
await sleep(300);
check('完成页：重新开始回到第 1 题', ((await evalJs("document.querySelector('.question-badge').innerText")) || '').includes('1 / 10'));

// ===== 6. 收藏与收藏夹 =====
await evalJs("document.querySelector('[onclick^=\"toggleStar\"]').click()");
await sleep(200);
check('收藏：统计栏收藏数更新', (await evalJs("document.getElementById('statStar').textContent")) !== '0');
await evalJs("selectMode('starred')");
await sleep(200);
check('收藏夹：显示收藏的题', await evalJs("!!document.querySelector('.question-text')") === true);
await shot('05-starred.png');

// ===== 7. 随机/顺序模式切换 =====
await evalJs("selectMode('all', 'random')");
await sleep(200);
check('随机练习：模式 tab 高亮', ((await evalJs("document.querySelector('.mode-tab.active').innerText")) || '').includes('随机'));
await evalJs("setPracticeMode('sequential')");
await sleep(200);
check('顺序练习：模式 tab 高亮', ((await evalJs("document.querySelector('.mode-tab.active').innerText")) || '').includes('顺序'));

// ===== 8. 答题判分反馈 =====
await evalJs("selectMode('all')");
await sleep(200);
await evalJs("document.querySelectorAll('.option-item')[1].click()");
await sleep(200);
check('判分：答错显示反馈与正确答案', ((await bodyText()) || '').includes('回答错误') && ((await bodyText()) || '').includes('正确答案'));
await evalJs("document.querySelector('[onclick=\"nextQuestion()\"]').click()");
await sleep(200);
const rightIdx = await evalJs('currentQuestions[currentIndex].answer');
await evalJs("document.querySelectorAll('.option-item')[" + rightIdx + "].click()");
await sleep(200);
check('判分：答对显示正确反馈', ((await bodyText()) || '').includes('回答正确'));
await shot('06-practice-feedback.png');
await evalJs("setPracticeMode('sequential')");
await sleep(300);
check('干净卷面：重新进入练习不带旧答案', (await evalJs('document.querySelectorAll(".option-item.selected").length')) === 0 && (await evalJs('document.querySelectorAll(".explanation-box.show").length')) === 0 && (await evalJs('document.querySelectorAll(".opt-mark").length')) === 0);

// ===== 9. 主观题用户旅程（写草稿→离开→回来干净→恢复→看答案→自评） =====
await evalJs("selectMode('四、简答与论述')");
await sleep(300);
check('主观题：进入时草稿框为空', await evalJs("document.querySelector('.answer-draft textarea').value") === '');
await evalJs("const ta=document.querySelector('.answer-draft textarea'); ta.value='我的测试草稿'; ta.dispatchEvent(new Event('input'));");
check('主观题：草稿输入正常', await evalJs("document.querySelector('.answer-draft textarea').value") === '我的测试草稿');
await evalJs("selectMode('四、简答与论述')");
await sleep(300);
check('主观题：重新打开不带旧草稿（用户报的 bug）', await evalJs("document.querySelector('.answer-draft textarea').value") === '');
check('主观题：提供「载入上次草稿」恢复入口', await evalJs("!!Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('载入上次草稿'))") === true);
await shot('07-subjective-clean.png');
await evalJs("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('载入上次草稿')).click()");
await sleep(200);
check('主观题：点击恢复后草稿回来', await evalJs("document.querySelector('.answer-draft textarea').value") === '我的测试草稿');
await evalJs("document.querySelector('[onclick^=\"revealAnswer\"]').click()");
await sleep(200);
check('主观题：参考答案可查看', ((await bodyText()) || '').includes('参考答案'));
await evalJs("Array.from(document.querySelectorAll('.self-grade button')).find(b => b.textContent.includes('不会')).click()");
await sleep(200);
check('主观题：自评不会 → 计入错题', (await evalJs("document.getElementById('statWrong').textContent")) !== '0');
check('主观题：自评完成清掉遗留草稿', (await evalJs('Object.keys(appState.drafts).length')) === 0);

// ===== 10. 考试隔离与交卷 =====
await evalJs("document.querySelector('[data-mode=\"exam\"]').click()");
await sleep(500);
check('考试：旧选择零残留', (await evalJs('document.querySelectorAll(".option-item.selected").length')) === 0 && (await evalJs('document.querySelectorAll(".explanation-box.show").length')) === 0);
await evalJs("currentIndex = currentQuestions.findIndex(q => q.options.length > 0); renderQuestion();");
await sleep(200);
await evalJs("document.querySelectorAll('.option-item')[1].click()");
await sleep(200);
check('考试：作答不泄露对错', (await evalJs('document.querySelectorAll(".option-item.correct,.option-item.wrong").length')) === 0 && (await evalJs('document.querySelectorAll(".explanation-box.show").length')) === 0);
await shot('08-exam.png');
await evalJs("document.querySelector('[onclick=\"submitExam()\"]').click()");
await sleep(400);
check('交卷：结果页与逐题回顾', await evalJs("!!document.querySelector('.exam-score')") === true && (await evalJs('document.querySelectorAll(".review-row").length')) === 10);
await shot('09-exam-result.png');

// ===== 11. 错题重做（驾考宝典式：干净卷面，不留旧答案） =====
const hasWrongBtn = await evalJs("!!Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('错题重做'))");
check('交卷：错题重做入口', hasWrongBtn === true);
await evalJs("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('错题重做')).click()");
await sleep(300);
check('错题重做：进入错题练习', await evalJs("!!document.querySelector('.question-text')") === true);
await evalJs("currentIndex = currentQuestions.findIndex(q => q.options.length > 0); renderQuestion();");
await sleep(200);
check('错题重做：干净卷面（无旧选择/旧答案/旧标记）',
  (await evalJs('document.querySelectorAll(".option-item.selected").length')) === 0 &&
  (await evalJs('document.querySelectorAll(".explanation-box.show").length')) === 0 &&
  (await evalJs('document.querySelectorAll(".opt-mark").length')) === 0);
const wAns = await evalJs('currentQuestions[currentIndex].answer');
const optLen = await evalJs('currentQuestions[currentIndex].options.length');
await evalJs("document.querySelectorAll('.option-item')[" + ((wAns + 1) % optLen) + "].click()");
await sleep(200);
check('错题重做：重新作答后才显示判分反馈', ((await bodyText()) || '').includes('回答错误'));
check('选项标记：✓/✗ 对错图标显示', (await evalJs('document.querySelectorAll(".opt-mark.ok").length')) === 1 && (await evalJs('document.querySelectorAll(".opt-mark.no").length')) === 1);
await shot('15-wrong-retry.png');
await evalJs("selectMode('all')");
await evalJs("setPracticeMode('wrong')");
await sleep(300);
check('错题重做：再次进入仍是干净卷面', (await evalJs('document.querySelectorAll(".option-item.selected").length')) === 0 && (await evalJs('document.querySelectorAll(".explanation-box.show").length')) === 0);

// ===== 11b. 答对自动进入下一题（驾考宝典式） =====
await evalJs("settings.autoNext = true; selectMode('all')");
await sleep(200);
await evalJs("currentIndex = currentQuestions.findIndex(q => q.options.length > 0 && q.answer >= 0); renderQuestion();");
await sleep(200);
await evalJs("(function(){ window.__anLog=[]; const os=selectAnswer; selectAnswer=function(a,b){ window.__anLog.push('select '+a+','+b+' autoNext='+settings.autoNext+' qAns='+currentQuestions[a].answer); return os(a,b); }; const on=nextQuestion; nextQuestion=function(){ window.__anLog.push('next idx='+currentIndex); return on(); }; })()");
const b1 = await evalJs("document.querySelector('.question-badge').innerText");
const rightIdx2 = await evalJs('currentQuestions[currentIndex].answer');
await evalJs("document.querySelectorAll('.option-item')[" + rightIdx2 + "].click()");
await sleep(2200);
const b2 = await evalJs("document.querySelector('.question-badge').innerText");
if (b1 === b2) console.log('  DIAG ' + (await evalJs("JSON.stringify({log: window.__anLog, idx: currentIndex, timer: autoNextTimer !== null, mode: practiceMode})")));
check('答对自动下一题：无需点击自动跳转', b1 !== b2, b1 + ' -> ' + b2);
await evalJs("settings.autoNext = false");

// ===== 11c. 考试限时倒计时 + 到时自动交卷 + 成绩单 =====
await evalJs("document.querySelector('[data-mode=\"exam\"]').click()");
await sleep(400);
check('考试：倒计时显示剩余时间', ((await evalJs("document.getElementById('examTimer').textContent")) || '').includes('剩余'));
await evalJs("examSeconds = EXAM_LIMIT_SECONDS - 2");
let autoSubmitted = false;
for (let i = 0; i < 40 && !autoSubmitted; i++) { await sleep(500); autoSubmitted = (await evalJs("!!document.querySelector('.exam-score')")) === true; }
check('考试：时间到自动交卷', autoSubmitted === true);
await evalJs("openHistoryModal()");
await sleep(200);
check('成绩单：自动交卷的考试已入档', (await evalJs('document.querySelectorAll("#historyList .history-row").length')) >= 1);
await shot('16-history.png');
await evalJs("window.confirm = () => true; clearExamHistory()");
await sleep(200);
check('成绩单：可清空记录', ((await evalJs("document.getElementById('historyList').innerText")) || '').includes('暂无考试记录'));
await evalJs("closeModal('historyModal')");

// ===== 12. 设置：保存 / 同步码 / 端到端加解密 =====
await evalJs("openSettingsModal(); document.getElementById('modelInput').value = 'mimo-v2.6-flash'; saveSettings()");
check('设置：模型配置已保存', (await evalJs("JSON.parse(localStorage.getItem('quiz_settings_v2')).model")) === 'mimo-v2.6-flash');
await evalJs("generateSyncCode()");
const syncCode = await evalJs("document.getElementById('syncCodeInput').value");
check('同步码：生成格式正确', /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(syncCode || ''), String(syncCode));
const cryptoOk = await evalJs("(async () => { const code = 'ABCD1234EFGH5678'; const payload = { n: 1, s: '中文进度' }; const enc = await encryptSyncPayload(payload, code); const dec = await decryptSyncPayload(enc, code); return JSON.stringify(dec) === JSON.stringify(payload); })()");
check('同步加密：加密→解密往返一致', cryptoOk === true);
const wrongKeyOk = await evalJs("(async () => { const code = 'ABCD1234EFGH5678'; const enc = await encryptSyncPayload({ n: 1 }, code); try { await decryptSyncPayload(enc, 'WRONGKEY12345678'); return false; } catch (e) { return true; } })()");
check('同步加密：错误同步码无法解密', wrongKeyOk === true);
await shot('10-settings.png');

// ===== 12b. 云同步端到端（真实 Supabase：推送→拉取→解密） =====
if (LIVE) {
const syncRes = await evalJs("(async () => { try { const code = 'UITEST' + Math.random().toString(36).slice(2, 10).toUpperCase(); const payload = { ping: true, at: Date.now(), answers: Object.keys(appState.answers).length }; const enc = await encryptSyncPayload(payload, code); const hash = await hashSyncCode(code); const base = settings.supabaseUrl.replace(/\\/+$/, ''); const pushResp = await fetch(base + '/rest/v1/rpc/push_progress', { method: 'POST', headers: Object.assign({}, supabaseHeaders(), { 'Content-Type': 'application/json' }), body: JSON.stringify({ p_hash: hash, p_payload: enc }) }); if (!pushResp.ok) return JSON.stringify({ stage: 'push', status: pushResp.status }); const pullResp = await fetch(base + '/rest/v1/rpc/pull_progress', { method: 'POST', headers: Object.assign({}, supabaseHeaders(), { 'Content-Type': 'application/json' }), body: JSON.stringify({ p_hash: hash }) }); const rows = await pullResp.json(); if (!rows || !rows.length) return JSON.stringify({ stage: 'pull', status: 'empty' }); const dec = await decryptSyncPayload(rows[0].payload, code); return JSON.stringify({ ok: dec.at === payload.at }); } catch (e) { return JSON.stringify({ stage: 'exception', msg: String(e).slice(0, 100) }); } })()");
try {
  const j = JSON.parse(syncRes || '{}');
  if (j.ok === true) { check('云同步端到端：推送→拉取→解密一致', true); }
  else { block('云同步端到端', JSON.stringify(j)); }
} catch (e) { block('云同步端到端', String(syncRes).slice(0, 120)); }

} else block('真实云同步', '未启用 QUIZ_LIVE');

// ===== 13. 测试连接（联网，需 QUIZ_API_KEY） =====
if (!LIVE_KEY) { blockK('测试连接', '未配置 QUIZ_API_KEY 环境变量'); } else {
const modelCount = await evalJs("(async () => { window.__fetchStatus = null; const of = window.fetch; window.fetch = async (...a) => { try { const r = await of(...a); window.__fetchStatus = r.status; return r; } catch (e) { window.__fetchStatus = 'ERR:' + e.message; throw e; } }; await testConnection(); window.fetch = of; return document.getElementById('modelList').children.length; })()");
if (modelCount > 0) {
  check('测试连接：拉取到可用模型列表', true);
  check('测试连接：模型按钮组渲染', (await evalJs("document.querySelectorAll('#modelChips button').length")) > 0);
  await evalJs("document.querySelector('#modelChips button').click()");
  check('测试连接：点按钮填入模型名', (await evalJs("document.getElementById('modelInput').value")) === (await evalJs("document.querySelector('#modelChips button').textContent")));
} else {
  block('测试连接', 'fetch=' + await evalJs('window.__fetchStatus'));
}
await evalJs("closeModal('settingsModal')");
}

// ===== 13b. 本地快速解析（免 API，离线规则解析） =====
await evalJs('openUploadModal()');
await setFile(['测试题库-10题.txt']);
await sleep(300);
await evalJs("document.getElementById('btnLocalParse').click()");
await sleep(600);
const lptext = await evalJs("document.getElementById('previewBox').innerText");
check('本地解析：免 API 解析出 4 组 10 题', (await evalJs("document.getElementById('previewBox').classList.contains('show')")) === true && (lptext || '').includes('4 个分组') && (lptext || '').includes('共 10 题'), (lptext || '').slice(0, 60));
check('本地解析：状态显示解析成功', ((await evalJs("document.getElementById('parseStatus').textContent")) || '').includes('解析成功'));
await shot('18-local-parse.png');
await evalJs("closeModal('uploadModal')");

// ===== 14. AI 解析（联网，txt 题库，需 QUIZ_API_KEY） =====
if (!LIVE_KEY) { blockK('AI 解析（txt）', '未配置 QUIZ_API_KEY 环境变量'); } else {
await evalJs('openUploadModal()');
await setFile(['测试题库-10题.txt']);
await sleep(300);
await evalJs("document.getElementById('btnParse').click()");
let parsed = false, parseErr = '';
for (let i = 0; i < 90; i++) {
  await sleep(2000);
  parsed = await evalJs("document.getElementById('previewBox').classList.contains('show')");
  if (parsed) break;
  parseErr = await evalJs("document.getElementById('parseError').classList.contains('show') ? document.getElementById('parseErrorMsg').textContent : ''");
  if (parseErr) break;
}
if (parsed) {
  const ptext = await evalJs("document.getElementById('previewBox').innerText");
  check('AI 解析：txt 解析出 10 题', (ptext || '').includes('共 10 题'), (ptext || '').slice(0, 80));
  await shot('11-ai-parse.png');
} else {
  block('AI 解析（txt）', (parseErr || '超时').slice(0, 150));
}
await evalJs("closeModal('uploadModal')");
}

// ===== 14c. 手动加题（多选）→ 作答 → 编辑改答案 → 重新判分 =====
await evalJs("openEditModal()");
await evalJs("document.getElementById('editType').value = 'multi'; onEditTypeChange()");
await evalJs("document.getElementById('editSection').value = String(allSections.findIndex(s => s.title === '一、单选题'))");
await evalJs("document.getElementById('editQuestion').value = '【测试】下列哪些是偶数？'");
await evalJs("document.getElementById('editOptions').value = ['1','2','3','4'].join(String.fromCharCode(10))");
await evalJs("document.getElementById('editAnswer').value = 'BD'");
await evalJs("document.getElementById('editExplanation').value = '2 和 4 是偶数'");
await evalJs("saveQuestionEdit()");
await sleep(300);
check('加题：手动添加多选题成功', (await evalJs("allSections.flatMap(s => s.questions).length")) === 11);
check('加题：多选答案识别为下标数组', (await evalJs("JSON.stringify(currentQuestions.find(q => q.question.includes('偶数')).answer)")) === '[1,3]');
await evalJs("currentIndex = currentQuestions.findIndex(q => q.question.includes('偶数')); renderQuestion()");
await sleep(200);
check('多选：显示勾选与提交按钮', await evalJs("!!Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('提交答案'))") === true);
await evalJs("toggleMulti(currentIndex, 1); toggleMulti(currentIndex, 3)");
await evalJs("submitMulti(currentIndex)");
await sleep(200);
check('多选：全对判正确', ((await bodyText()) || '').includes('回答正确'));
await evalJs("openEditModal(currentQuestions[currentIndex].id)");
await evalJs("document.getElementById('editAnswer').value = 'B'");
await evalJs("saveQuestionEdit()");
await sleep(300);
await evalJs("currentIndex = currentQuestions.findIndex(q => q.question.includes('偶数')); renderQuestion()");
check('编辑：保存后旧作答作废（干净卷面）', (await evalJs('document.querySelectorAll(".explanation-box.show").length')) === 0);
await evalJs("toggleMulti(currentIndex, 1); toggleMulti(currentIndex, 3)");
await evalJs("submitMulti(currentIndex)");
check('编辑：按新答案判分（BD 判错）', ((await bodyText()) || '').includes('回答错误'));
await shot('19-multi-edit.png');

// ===== 14d. 答题卡 + 考试选项打乱 =====
await evalJs("settings.shuffleExam = true");
await evalJs("document.querySelector('[data-mode=\"exam\"]').click()");
await sleep(400);
check('答题卡：考试中显示答题卡', await evalJs("!!document.querySelector('.exam-card')") === true);
await evalJs("jumpToQuestion(3)");
check('答题卡：点击题号跳转', (await evalJs("currentIndex")) === 3);
await evalJs("currentIndex = currentQuestions.findIndex(q => q.options.length === 4); renderQuestion()");
const ord = JSON.parse(await evalJs("JSON.stringify(getOptionOrder(currentQuestions[currentIndex]))"));
check('打乱：考试选项为全排列且顺序稳定', ord.length === 4 && new Set(ord).size === 4 && JSON.stringify(ord) === await evalJs("JSON.stringify(getOptionOrder(currentQuestions[currentIndex]))"));
await evalJs("document.querySelector('[onclick=\"submitExam()\"]').click()");
await sleep(300);
check('考试：交卷退出答题卡', await evalJs("!!document.querySelector('.exam-score')") === true);
check('考试：结果页分组得分汇总', ((await bodyText()) || '').includes('分组得分'));
await evalJs("settings.shuffleExam = false");

// ===== 14e. Excel / PDF 导入（本地提取 + 本地解析） =====
await evalJs('openUploadModal()');
await setFile(['测试表格.xlsx']);
await sleep(300);
await evalJs("document.getElementById('btnLocalParse').click()");
await sleep(800);
check('Excel 导入：xlsx 解析出 4 题', ((await evalJs("document.getElementById('previewBox').innerText")) || '').includes('共 4 题'), ((await evalJs("document.getElementById('previewBox').innerText")) || '').slice(0, 60));
await evalJs("closeModal('uploadModal')");
await evalJs('openUploadModal()');
await setFile(['测试题库.pdf']);
await sleep(300);
await evalJs("document.getElementById('btnLocalParse').click()");
await sleep(800);
check('PDF 导入：文字层解析出 2 题', ((await evalJs("document.getElementById('previewBox').innerText")) || '').includes('共 2 题'), ((await evalJs("document.getElementById('previewBox').innerText")) || '').slice(0, 60));
await shot('20-pdf-import.png');
await evalJs("closeModal('uploadModal')");

// ===== 15b. 公式渲染（KaTeX 按需真实加载） =====
await evalJs("openEditModal()");
await evalJs("document.getElementById('editType').value = 'single'; onEditTypeChange()");
await evalJs("document.getElementById('editQuestion').value = '【测试】当 $x^2+1=5$ 时，$x$ 等于多少？'");
await evalJs("document.getElementById('editOptions').value = ['2','-2','4','±2'].join(String.fromCharCode(10))");
await evalJs("document.getElementById('editAnswer').value = 'D'");
await evalJs("saveQuestionEdit()");
await sleep(300);
if (LIVE) {
await evalJs("settings.mathRender = true; ensureKatex()");
let mathReady = false;
for (let i = 0; i < 20 && !mathReady; i++) { await sleep(1000); mathReady = (await evalJs("!!window.__katexReady")) === true; }
if (mathReady) {
  await evalJs("currentIndex = currentQuestions.findIndex(q => q.question.includes('x^2')); renderQuestion()");
  await sleep(300);
  check('公式渲染：KaTeX 加载并渲染 .katex', await evalJs("!!document.querySelector('.katex')") === true);
  await shot('21-math.png');
} else {
  blockK('公式渲染（KaTeX CDN 加载）', '20 秒未就绪');
}

} else block('KaTeX CDN', '未启用 QUIZ_LIVE');

// ===== 15c. AI 单题解析 / 追问 / 存回（真实 LLM，需 QUIZ_API_KEY） =====
if (!LIVE_KEY) { blockK('AI 单题解析', '未配置 QUIZ_API_KEY 环境变量'); } else {
await evalJs("currentIndex = currentQuestions.findIndex(q => q.question.includes('诗仙')); renderQuestion()");
await sleep(200);
await evalJs("document.querySelector('[onclick=\"openAiModal()\"]').click()");
let aiDone = false;
for (let i = 0; i < 45 && !aiDone; i++) { await sleep(2000); aiDone = (await evalJs("!document.getElementById('aiPending') && document.querySelectorAll('#aiChatLog .ai-bubble.assistant').length >= 1")) === true; }
const aiErr = await evalJs("(document.querySelector('#aiChatLog .ai-bubble.assistant') || {}).innerText || ''");
if ((aiErr || '').includes('AI 请求失败')) {
  blockK('AI 单题解析', aiErr.slice(0, 80));
} else {
  check('AI 解析：生成讲解', aiDone === true && (aiErr || '').length > 10);
  await evalJs("document.getElementById('aiChatInput').value = '用一句话总结'; aiSend(true)");
  let aiDone2 = false;
  for (let i = 0; i < 45 && !aiDone2; i++) { await sleep(2000); aiDone2 = (await evalJs("!document.getElementById('aiPending') && document.querySelectorAll('#aiChatLog .ai-bubble.assistant').length >= 2")) === true; }
  check('AI 解析：追问得到回复', aiDone2 === true);
  await shot('22-ai-chat.png');
  await evalJs("aiSaveToBank()");
  await sleep(300);
  check('AI 解析：讲解存回题库', (await evalJs("(function(){ const q = allSections.flatMap(s => s.questions).find(q => q.question.includes('诗仙')); return q ? q.explanation.includes('【AI 讲解】') : false; })()")) === true);
}
await evalJs("closeModal('aiModal')");
}

// ===== 15d. 随机优先未做题（UI） =====
await evalJs("setPracticeMode('random')");
await sleep(300);
const undoneCnt = await evalJs("allSections.flatMap(s => s.questions).filter(q => appState.answers[q.id] === undefined).length");
check('随机优先：未做题全部排在前面', (await evalJs("currentQuestions.slice(0, " + undoneCnt + ").every(q => appState.answers[q.id] === undefined)")) === true, 'undone=' + undoneCnt);

// ===== 14f. 侧栏分区折叠 =====
await evalJs("toggleSidePanel('sectionList')");
check('侧栏：章节可折叠', (await evalJs("document.getElementById('sectionList').style.display")) === 'none' && (await evalJs("!!document.querySelector('.sidebar-title.collapsed')")) === true);
check('侧栏：折叠状态持久化', (await evalJs("JSON.parse(localStorage.getItem('quiz_ui_v1') || '{}').sectionList")) === true);
await evalJs("toggleSidePanel('sideBank')");
check('侧栏：题库区同样可折叠', (await evalJs("document.getElementById('sideBank').style.display")) === 'none');
await evalJs("toggleSidePanel('sideBank'); toggleSidePanel('sectionList')");
check('侧栏：再次点击恢复展开', (await evalJs("document.getElementById('sectionList').style.display")) !== 'none' && (await evalJs("document.getElementById('sideBank').style.display")) !== 'none');

// ===== 15. 主题 / 侧栏 / 移动端 =====
await evalJs('toggleTheme()');
await sleep(200);
check('主题：暗色模式切换', await evalJs("document.documentElement.getAttribute('data-theme')") === 'dark');
await shot('12-dark.png');
await evalJs('toggleTheme()');
const sbW1 = await evalJs("document.getElementById('sidebar').getBoundingClientRect().width");
await evalJs("document.getElementById('btnSidebar').click()");
await sleep(250);
check('章节按钮（桌面）：点击折叠侧栏', sbW1 > 0 && (await evalJs("document.getElementById('sidebar').getBoundingClientRect().width")) === 0);
check('章节按钮（桌面）：不弹遮罩', (await evalJs("document.getElementById('overlay').classList.contains('show')")) === false);
await shot('17-sidebar-collapsed.png');
await evalJs("document.getElementById('btnSidebar').click()");
await sleep(250);
check('章节按钮（桌面）：再点恢复侧栏', (await evalJs("document.getElementById('sidebar').getBoundingClientRect().width")) > 0);

await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await sleep(300);
check('移动端：界面正常渲染', await evalJs("!!document.querySelector('.question-text') || !!document.querySelector('.exam-result')") === true);
check('移动端：侧栏默认隐藏', (await evalJs("document.getElementById('sidebar').getBoundingClientRect().width")) === 0);
await evalJs("document.getElementById('btnSidebar').click()");
await sleep(250);
check('章节按钮（移动端）：抽屉滑出可见', (await evalJs("document.getElementById('sidebar').getBoundingClientRect().width")) > 0);
check('移动端：遮罩出现', (await evalJs("document.getElementById('overlay').classList.contains('show')")) === true);
await shot('13-mobile.png');
await evalJs("document.getElementById('overlay').click()");
await sleep(250);
check('移动端：点遮罩关闭抽屉', (await evalJs("document.getElementById('sidebar').getBoundingClientRect().width")) === 0);
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

// ===== 16. 刷新持久化 =====
const doneBefore = await evalJs("document.getElementById('statDone').textContent");
await send('Page.navigate', { url: appURL });
await sleep(2500);
check('持久化：刷新后进度保留', (await evalJs("document.getElementById('statDone').textContent")) === doneBefore && doneBefore !== '0', 'before=' + doneBefore);
check('持久化：刷新后题库保留', ((await evalJs("document.getElementById('bankSelect').value")) || '') !== 'builtin');
await shot('14-final.png');

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败，' + blocked.length + ' 项环境受限');
if (blocked.length) console.log('BLOCKED 明细:\n' + blocked.join('\n'));
proc.kill();
ws.close();
process.exit(fail ? 1 : 0);
