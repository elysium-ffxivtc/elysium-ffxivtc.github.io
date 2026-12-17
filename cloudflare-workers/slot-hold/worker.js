/**
 * Elysium 預約「暫時鎖定」Worker
 *
 * 目的：registry.html 的訪客端無法直接修改/刪除 Firebase bookedSlots（規則只允許新增），
 * 所以用這個 Worker 搭配 Firebase Realtime Database 的舊版「資料庫密鑰」（Admin 權限，
 * 可繞過所有安全規則）當中介，讓訪客端可以真的「鎖定→之後可釋放」一個時段＋使徒的組合，
 * 而不會像直接寫 bookedSlots 一樣永久卡住、無法復原。
 *
 * 資料結構（另開一個節點，不動原本的 bookedSlots）：
 *   slotHolds/{date}/{slotKey}/{apostleUid} = { token, expiresAt }
 *
 * 端點：
 *   POST /hold    { date, time, apostleUid }               → { ok, token, expiresAt } | 409 已被佔用
 *   POST /release { date, time, apostleUid, token }         → { ok }
 *
 * 部署方式見本資料夾的 README.md。
 */

const DB_URL = 'https://elysiumpos-default-rtdb.asia-southeast1.firebasedatabase.app';
const HOLD_TTL_MS = 10 * 60 * 1000; // 暫留 10 分鐘，過期視為失效（下次有人要鎖同一格時會自動蓋掉）
const ALLOWED_ORIGIN = 'https://elysium-ffxivtc.github.io';

function sKey(time) { return time.replace(':', ''); }

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  });
}

async function dbGet(env, path) {
  const res = await fetch(`${DB_URL}/${path}.json?auth=${env.FB_DB_SECRET}`);
  if (!res.ok) throw new Error('db get failed: ' + await res.text());
  return res.json();
}

async function dbPut(env, path, value) {
  const res = await fetch(`${DB_URL}/${path}.json?auth=${env.FB_DB_SECRET}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
  if (!res.ok) throw new Error('db put failed: ' + await res.text());
}

async function dbDelete(env, path) {
  const res = await fetch(`${DB_URL}/${path}.json?auth=${env.FB_DB_SECRET}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('db delete failed: ' + await res.text());
}

function randomToken() {
  return crypto.randomUUID();
}

async function handleHold(req, env) {
  const { date, time, apostleUid } = await req.json();
  if (!date || !time || !apostleUid) return json({ ok: false, error: 'missing fields' }, 400);
  const slotKey = sKey(time);
  const holdPath   = `slotHolds/${date}/${slotKey}/${apostleUid}`;
  const bookedPath = `bookedSlots/${date}/${slotKey}/${apostleUid}`;

  const [existingHold, existingBooked] = await Promise.all([dbGet(env, holdPath), dbGet(env, bookedPath)]);
  if (existingBooked) return json({ ok: false, error: 'already booked' }, 409);
  if (existingHold && existingHold.expiresAt > Date.now()) return json({ ok: false, error: 'already held' }, 409);

  const token = randomToken();
  const expiresAt = Date.now() + HOLD_TTL_MS;
  await dbPut(env, holdPath, { token, expiresAt });
  return json({ ok: true, token, expiresAt });
}

async function handleRelease(req, env) {
  const { date, time, apostleUid, token } = await req.json();
  if (!date || !time || !apostleUid || !token) return json({ ok: false, error: 'missing fields' }, 400);
  const slotKey = sKey(time);
  const holdPath = `slotHolds/${date}/${slotKey}/${apostleUid}`;

  const existing = await dbGet(env, holdPath);
  if (!existing) return json({ ok: true }); // 已經不存在，視為成功
  if (existing.token !== token) return json({ ok: false, error: 'token mismatch' }, 403);

  await dbDelete(env, holdPath);
  return json({ ok: true });
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders() });
    try {
      const url = new URL(req.url);
      if (req.method === 'POST' && url.pathname === '/hold')    return await handleHold(req, env);
      if (req.method === 'POST' && url.pathname === '/release') return await handleRelease(req, env);
      return json({ ok: false, error: 'not found' }, 404);
    } catch (e) {
      return json({ ok: false, error: e.message }, 500);
    }
  },
};
