// ============================================================
// 配置 & 存储
// ============================================================
const SETTINGS_KEY = 'quiz_settings_v2';
const BANKS_KEY = 'quiz_banks_v2';
const STATE_KEY = 'quiz_app_state';

const DEFAULT_SETTINGS = {
  apiBase: 'https://token-plan-cn.xiaomimimo.com/v1',
  apiKey: '',   // 不随应用分发：使用者在「设置」里自行填写自己的 Key
  model: 'mimo-v2.6-flash',
  autoNext: true,   // 驾考宝典式：答对自动进入下一题（可在设置中关闭；考试中不生效）
  shufflePractice: false,   // 练习时打乱选项顺序
  shuffleExam: false,       // 考试时打乱选项顺序
  mathRender: false,        // LaTeX 公式渲染（首次启用需联网加载 KaTeX）
  supabaseUrl: 'https://flvododpgebzmbrwrqwx.supabase.co', // 进度同步云端（部署者配置一次，全班共用）
  supabaseAnonKey: 'sb_publishable_hJ0j76MC_vIjq1qJs6kG5w_ZIHK0PXe'
};

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

function saveJSON(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { console.warn('存储失败', e); toast('本机保存失败，请导出备份并检查浏览器可用空间'); }
}

let settings = { ...DEFAULT_SETTINGS, ...loadJSON(SETTINGS_KEY, {}) };
// 回退保护：旧版本可能在 localStorage 里存了空的云端配置，空值一律回到内置默认
if (!settings.supabaseUrl) settings.supabaseUrl = DEFAULT_SETTINGS.supabaseUrl;
if (!settings.supabaseAnonKey) settings.supabaseAnonKey = DEFAULT_SETTINGS.supabaseAnonKey;

// 题库存储: { banks: [{id, name, builtin, sections:[{title, type, questions:[...]}]}] }
let bankStore = loadJSON(BANKS_KEY, { banks: [] });

function persistBanks() { saveJSON(BANKS_KEY, bankStore); }

// 练习状态
function getDefaultState() {
  return {
    answers: {},     // { questionId: userAnswerIndex | -2=主观题自评已作答 }
    correct: {},     // { questionId: true/false }
    starred: {},     // { questionId: true }
    drafts: {},      // { questionId: 主观题草稿文本 }（仅本机保存，不参与云同步）
    theme: 'light',
    currentBankId: '',
    examHistory: [],
    updatedAt: 0     // 最后一次本地修改时间（用于云端合并时的新旧判断）
  };
}
let appState = { ...getDefaultState(), ...loadJSON(STATE_KEY, {}) };
function persist() {
  appState.updatedAt = Date.now();
  saveJSON(STATE_KEY, appState);
  scheduleSyncPush();
}

// ============================================================
// 全局运行态
// ============================================================
let allSections = [];          // 当前题库的 sections
let currentBank = null;
let currentMode = 'all';
let currentSectionIdx = -1;   // 当前分组下标（同名分组靠下标区分）       // 'all' | section title | 'wrong' | 'starred'
let practiceMode = 'sequential';
let currentQuestions = [];
let currentIndex = 0;
let examTimer = null;
let examSeconds = 0;
let examState = null;   // 考试会话 { answers:{}, submitted:false }：与练习进度隔离，交卷才合并
const EXAM_LIMIT_SECONDS = 45 * 60;   // 模拟考试限时：倒计时结束自动交卷（驾考宝典式）
let autoNextTimer = null;   // 答对自动跳下一题的延迟定时器

const revealedSet = new Set();   // 本次会话中已查看参考答案的主观题（仅内存，不持久化）
const attemptAnswered = new Set();   // 本次练习中已作答的题：只展示本次反馈，重新进入练习一律干净卷面
const draftMap = {};                 // 主观题草稿（本次练习的内存态）
const multiDraft = {};               // 多选题勾选草稿（本次练习的内存态）
const optionOrderCache = {};         // 选项打乱顺序缓存（每题一份，随新练习清空）
function startNewAttempt() {
  // 新的一次练习：不展示任何历史作答（进度仍保存在 appState，仅不主动带出）
  attemptAnswered.clear();
  revealedSet.clear();
  for (const k of Object.keys(draftMap)) delete draftMap[k];
  for (const k of Object.keys(multiDraft)) delete multiDraft[k];
  for (const k of Object.keys(optionOrderCache)) delete optionOrderCache[k];
}
