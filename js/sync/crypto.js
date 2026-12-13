const SYNC_SALT = 'dsh-sync-v1';

let _syncKeyCache = { code: '', key: null };

// ---- 密钥派生与加解密 ----
async function getSyncKey(code) {
  const nc = normalizeSyncCode(code); // 底层也规范化，保证同一把码无论怎么输入都派生同一密钥
  if (_syncKeyCache.code === nc && _syncKeyCache.key) return _syncKeyCache.key;
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(nc), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: enc.encode(SYNC_SALT), iterations: 120000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  _syncKeyCache = { code: nc, key };
  return key;
}

function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}
function b64ToBytes(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hashSyncCode(code) {
  const nc = normalizeSyncCode(code);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nc));
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function encryptSyncPayload(obj, code) {
  const key = await getSyncKey(code);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return 'v1.' + bytesToB64(iv) + '.' + bytesToB64(new Uint8Array(ct));
}

async function decryptSyncPayload(str, code) {
  const parts = String(str || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') throw new Error('云端数据版本不兼容');
  const key = await getSyncKey(code);
  let pt;
  try {
    pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(parts[1]) }, key, b64ToBytes(parts[2]));
  } catch {
    throw new Error('同步码错误或数据损坏（无法解密）');
  }
  return JSON.parse(new TextDecoder().decode(pt));
}
