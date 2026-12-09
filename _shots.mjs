// UI 视觉走查截图
import { writeFileSync, mkdirSync, rmSync } from 'fs';
import { spawn } from 'child_process';
rmSync('E:/work/_ui_shots_profile', { recursive: true, force: true });
mkdirSync('E:/work/_ui_shots', { recursive: true });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const proc = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new','--disable-gpu','--remote-debugging-port=9341','--user-data-dir=E:/work/_ui_shots_profile','about:blank'], { stdio: 'ignore' });
let wsUrl = '';
for (let i = 0; i < 40 && !wsUrl; i++) { await sleep(500); try { const l = await (await fetch('http://127.0.0.1:9341/json/list')).json(); const p = l.find(t => t.type === 'page'); if (p) wsUrl = p.webSocketDebuggerUrl; } catch {} }
const ws = new WebSocket(wsUrl);
let id = 0; const pend = new Map();
ws.onmessage = async (e) => { const raw = e.data; const txt = typeof raw === 'string' ? raw : (raw.text ? await raw.text() : Buffer.from(raw).toString()); const m = JSON.parse(txt); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
await new Promise(r => { ws.onopen = r; });
const send = (method, params) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) return 'JSERR'; return r.result.result ? r.result.result.value : undefined; };
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync('E:/work/_ui_shots/' + name, Buffer.from(r.result.data, 'base64')); console.log('SHOT', name); };
const setFile = async (p) => { const doc = await send('DOM.getDocument'); const node = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#fileInput' }); return send('DOM.setFileInputFiles', { files: [p], nodeId: node.result.nodeId }); };
await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'http://127.0.0.1:8123/' });
await sleep(2500);
await ev('settings.autoNext = false');
await shot('v3-00-home.png');
await ev('startPractice()');
await sleep(300);

// 导入题库
await ev('openUploadModal()');
await setFile('E:/work/测试题库-10题.json');
for (let i = 0; i < 20; i++) { await sleep(400); if (await ev("document.getElementById('previewBox').classList.contains('show')")) break; }
await ev("document.getElementById('btnSaveBank').click()");
await sleep(600);
await shot('v2-01-practice.png');

// 答题反馈
await ev("document.querySelectorAll('.option-item')[1].click()");
await sleep(300);
await shot('v2-02-feedback.png');

// 主观题
await ev("selectMode('四、简答与论述')");
await sleep(300);
await shot('v2-03-subjective.png');

// 考试 + 答题卡
await ev("document.querySelector('[data-mode=\"exam\"]').click()");
await sleep(400);
await ev("currentIndex = currentQuestions.findIndex(q => q.options.length > 0); renderQuestion()");
await ev("document.querySelectorAll('.option-item')[1].click()");
await sleep(200);
await shot('v2-04-exam.png');

// 交卷结果
await ev("document.querySelector('[onclick=\"submitExam()\"]').click()");
await sleep(400);
await shot('v2-05-result.png');

// 上传弹窗
await ev("openUploadModal()");
await sleep(200);
await shot('v2-06-upload.png');
await ev("closeModal('uploadModal')");

// 设置弹窗
await ev("openSettingsModal()");
await sleep(200);
await shot('v2-07-settings.png');
await ev("closeModal('settingsModal')");

// 暗色
await ev("toggleTheme(); selectMode('all')");
await sleep(300);
await shot('v2-08-dark.png');
await ev("toggleTheme()");

// 移动端
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await sleep(300);
await shot('v2-09-mobile.png');

proc.kill(); ws.close(); process.exit(0);