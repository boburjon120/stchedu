// STCHedu.ai — server qismi (Cloudflare Workers + D1)
import { checkPrompt, norm } from "./prompts.js";
import { SCHEMA } from "./schema.js";
import { SEED_DOCS, SEED_CREDS } from "./seed.js";

const COLS = ["accounts", "vazifalar", "javoblar", "progress", "settings", "izohlar", "savollar"];
const ROLES = ["student", "parent", "teacher", "admin"];
const PBKDF2_ITER = 10000;
const SESSION_DAYS = 30;
const enc = new TextEncoder();

/* ---------- yordamchilar ---------- */
class HttpErr extends Error { constructor(status, code, message) { super(message || code); this.status = status; this.code = code; } }
const fail = (status, code, message) => { throw new HttpErr(status, code, message); };
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const unhex = s => new Uint8Array(s.match(/../g).map(h => parseInt(h, 16)));
const sha256 = async s => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const today = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10); // Toshkent vaqti
const str = (v, n) => String(v == null ? "" : v).slice(0, n);

async function pbkdf2(password, saltHex, iter = PBKDF2_ITER) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unhex(saltHex), iterations: iter }, key, 256));
}
async function makeHash(password) { const salt = hex(crypto.getRandomValues(new Uint8Array(16))); return `pbkdf2$${PBKDF2_ITER}$${salt}$${await pbkdf2(password, salt)}`; }
async function checkHash(password, stored) {
  const [alg, iter, salt, h] = String(stored).split("$");
  if (alg !== "pbkdf2" || !salt || !h) return false;
  const got = await pbkdf2(password, salt, +iter);
  let diff = got.length ^ h.length; for (let i = 0; i < got.length && i < h.length; i++) diff |= got.charCodeAt(i) ^ h.charCodeAt(i);
  return diff === 0;
}
function cookie(req, name) { const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]+)")); return m ? m[1] : null; }
async function body(req, max = 4_000_000) {
  const t = await req.text(); if (t.length > max) fail(413, "too_large", "Maʼlumot juda katta");
  try { return JSON.parse(t || "{}"); } catch { fail(400, "bad_json"); }
}

/* ---------- maʼlumotlar bazasi ---------- */
async function getRow(env, col, id) { return env.DB.prepare("SELECT * FROM docs WHERE col=? AND id=?").bind(col, id).first(); }
async function getDoc(env, col, id) { const r = await getRow(env, col, id); return r && !r.del ? JSON.parse(r.data) : null; }
async function meta(env, col, d) {
  const m = { sid: null, grade: null, subj: null, tid: null, role: null };
  if (col === "accounts") { m.sid = d.id; m.role = d.role || null; m.grade = d.role === "student" ? (+d.grade || null) : null; m.subj = d.subject || null; }
  else if (col === "vazifalar") { m.grade = +d.grade || null; m.subj = d.subject || null; m.tid = d.by || null; }
  else if (col === "javoblar") { m.sid = d.studentId || null; m.grade = +d.grade || null; const a = d.assignmentId ? await getDoc(env, "vazifalar", d.assignmentId) : null; m.subj = a ? a.subject : null; }
  else if (col === "progress") { m.sid = d.id; const a = await getDoc(env, "accounts", d.id); m.grade = a ? (+a.grade || null) : null; }
  else if (col === "izohlar") { m.sid = d.sid || null; m.grade = +d.grade || null; }
  else if (col === "savollar") { m.sid = d.sid || null; m.grade = +d.grade || null; m.tid = d.tid || null; m.subj = d.subject || null; }
  else if (col === "settings") { m.sid = d.id; }
  return m;
}
async function writeDoc(env, col, id, d) {
  const u = Date.now(); d = { ...d, id, u }; delete d.pw;
  const s = JSON.stringify(d); if (s.length > 1_800_000) fail(413, "too_large", "Hujjat juda katta");
  const m = await meta(env, col, d);
  await env.DB.prepare("INSERT INTO docs (col,id,data,u,del,sid,grade,subj,tid,role) VALUES (?,?,?,?,0,?,?,?,?,?) ON CONFLICT(col,id) DO UPDATE SET data=excluded.data,u=excluded.u,del=0,sid=excluded.sid,grade=excluded.grade,subj=excluded.subj,tid=excluded.tid,role=excluded.role")
    .bind(col, id, s, u, m.sid, m.grade, m.subj, m.tid, m.role).run();
  return d;
}
async function delDoc(env, col, id) { await env.DB.prepare("UPDATE docs SET del=1, u=?, data='{}' WHERE col=? AND id=?").bind(Date.now(), col, id).run(); }

/* ---------- sessiya va foydalanuvchi ---------- */
async function loadCtx(env, U) {
  const C = { parents: [], kids: [], kidGrades: [], grades: [] };
  if (U.role === "student") {
    const r = await env.DB.prepare("SELECT id FROM docs WHERE col='accounts' AND role='parent' AND del=0 AND data LIKE ?").bind(`%"${U.id}"%`).all();
    C.parents = r.results.map(x => x.id);
  } else if (U.role === "parent") {
    C.kids = Array.isArray(U.children) ? U.children.map(String) : [];
    if (C.kids.length) { const r = await env.DB.prepare(`SELECT grade FROM docs WHERE col='accounts' AND id IN (${C.kids.map(() => "?").join(",")})`).bind(...C.kids).all(); C.kidGrades = [...new Set(r.results.map(x => +x.grade).filter(Boolean))]; }
  } else if (U.role === "teacher") {
    C.grades = Array.isArray(U.grades) && U.grades.length ? U.grades.map(Number) : [1, 2, 3, 4];
  }
  return C;
}
async function auth(req, env) {
  const tok = cookie(req, "sid"); if (!tok) return null;
  const th = await sha256(tok);
  const s = await env.DB.prepare("SELECT * FROM sessions WHERE th=?").bind(th).first();
  if (!s || s.exp < Date.now()) return null;
  const U = await getDoc(env, "accounts", s.uid); if (!U) return null;
  let C = s.ctx && s.ctx_at && Date.now() - s.ctx_at < 5 * 60e3 ? JSON.parse(s.ctx) : null;
  if (!C) { C = await loadCtx(env, U); await env.DB.prepare("UPDATE sessions SET ctx=?, ctx_at=? WHERE th=?").bind(JSON.stringify(C), Date.now(), th).run(); }
  return { U, C, th };
}
const need = (A, ...roles) => { if (!A) fail(401, "login", "Avval tizimga kiring"); if (roles.length && !roles.includes(A.U.role)) fail(403, "forbidden", "Ruxsat yoʻq"); return A; };

/* ---------- kim nimani koʻradi ---------- */
function visible(A, r) {
  const c = r.col, id = r.id;
  if (!A) return c === "settings" && id === "site";
  const { U, C } = A, R = U.role;
  if (R === "admin") return true;
  if (c === "settings") return id === "site" || id === U.id || (R === "student" && C.parents.includes(id)) || (R === "parent" && false);
  if (R === "student") {
    const G = +U.grade;
    if (c === "accounts") return id === U.id || r.role === "teacher" || (r.role === "student" && r.grade === G) || (r.role === "parent" && C.parents.includes(id));
    if (c === "vazifalar") return r.grade === G;
    if (c === "progress") return r.sid === U.id || r.grade === G;
    return ["javoblar", "izohlar", "savollar"].includes(c) && r.sid === U.id;
  }
  if (R === "parent") {
    if (c === "accounts") return id === U.id || C.kids.includes(id) || r.role === "teacher";
    if (c === "vazifalar") return C.kidGrades.includes(r.grade);
    return ["javoblar", "izohlar", "savollar", "progress"].includes(c) && C.kids.includes(r.sid);
  }
  if (R === "teacher") {
    if (c === "accounts") return id === U.id || (r.role === "student" && C.grades.includes(r.grade));
    if (c === "vazifalar" || c === "javoblar") return r.subj === U.subject;
    if (c === "progress" || c === "izohlar") return C.grades.includes(r.grade);
    if (c === "savollar") return r.tid === U.id;
  }
  return false;
}
function project(A, col, d) {
  if (!d) return d;
  d = { ...d }; delete d.pw;
  if (!A || A.U.role === "admin") return d;
  const { U } = A;
  if (col === "accounts" && d.id !== U.id) {
    if (U.role === "student") {
      if (d.role === "teacher") return { id: d.id, role: d.role, name: d.name, subject: d.subject, grades: d.grades, u: d.u };
      if (d.role === "parent") return { id: d.id, role: d.role, name: d.name, children: d.children, u: d.u };
      return { id: d.id, role: d.role, name: d.name, grade: d.grade, u: d.u };
    }
    if (U.role === "parent" && d.role === "teacher") return { id: d.id, role: d.role, name: d.name, subject: d.subject, grades: d.grades, u: d.u };
    delete d.login;
  }
  if (col === "progress" && U.role === "student" && d.id !== U.id) return { id: d.id, stars: d.stars, days: d.days, frozen: d.frozen, u: d.u };
  if (col === "vazifalar" && U.role === "student" && !(d.recipients === "all" || (Array.isArray(d.recipients) && d.recipients.includes(U.id)))) return null;
  return d;
}

/* ---------- yozish qoidalari ---------- */
async function guardWrite(env, A, col, id, data) {
  if (!COLS.includes(col) || !id || typeof id !== "string" || id.length > 120 || !data || typeof data !== "object" || Array.isArray(data)) fail(400, "bad_request");
  const { U, C } = A, R = U.role, old = await getDoc(env, col, id);
  let d = { ...data, id }; delete d.pw; delete d.u;
  if (R === "admin") {
    if (col === "accounts") { if (!old) fail(400, "use_account_api", "Yangi hisob /api/account orqali yaratiladi"); d.login = old.login; }
    return d;
  }
  if (R === "student") {
    if (col === "progress") { if (id !== U.id) fail(403, "forbidden"); return d; }
    if (col === "izohlar") { if (d.sid !== U.id || !id.startsWith(U.id + "_")) fail(403, "forbidden"); d.grade = +U.grade; return d; }
    if (col === "savollar") {
      if (old) { if (old.sid !== U.id) fail(403, "forbidden"); return { ...old, seen: !!d.seen }; }
      if (d.sid !== U.id || !C) fail(403, "forbidden");
      const t = await getDoc(env, "accounts", d.tid); if (!t || t.role !== "teacher") fail(400, "bad_teacher");
      let audio = "";
      if (d.audio) {
        const m = /^data:(audio\/[a-z0-9.+-]+)(?:;[a-z0-9=.+-]+)*;base64,([A-Za-z0-9+/=]+)$/i.exec(String(d.audio));
        if (!m) fail(400, "bad_audio");
        if (m[2].length > 1_400_000) fail(413, "too_large", "Ovozli xabar juda uzun");
        const bin = atob(m[2]), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        await env.DB.prepare("INSERT INTO blobs (id,mime,data) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET mime=excluded.mime, data=excluded.data").bind("savollar/" + id, m[1].toLowerCase(), bytes).run();
        audio = "/api/audio/" + encodeURIComponent(id);
      }
      return { id, sid: U.id, grade: +U.grade, tid: t.id, subject: t.subject || "", text: str(d.text, 500), audio, dur: Math.min(120, +d.dur || 0), src: str(d.src, 20), at: Date.now(), reply: null, seen: false };
    }
    if (col === "javoblar") {
      if (d.studentId !== U.id || id !== `${d.assignmentId}_${U.id}`) fail(403, "forbidden");
      const a = await getDoc(env, "vazifalar", d.assignmentId);
      if (!a || +a.grade !== +U.grade || !(a.recipients === "all" || (Array.isArray(a.recipients) && a.recipients.includes(U.id)))) fail(403, "forbidden");
      if (old && old.teacher) fail(403, "reviewed", "Ustoz baholagan ishni qayta topshirib boʻlmaydi");
      d.grade = +U.grade; d.teacher = null;
      if (d.thumb && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(d.thumb)) d.thumb = "";
      if (a.type === "test" || d.kind === "test") {
        const qs = Array.isArray(a.questions) ? a.questions : [], ans = d.answers && typeof d.answers === "object" ? d.answers : {};
        const key = qs.length && qs.every(q => q.ans);
        if (old) fail(403, "done", "Test allaqachon topshirilgan");
        return { ...d, kind: "test", score: key ? qs.filter((q, i) => ans[i] === q.ans).length : null, total: key ? qs.length : null, status: "done", check: null };
      }
      d.check = d.check == null ? null : (old ? old.check : null);
      if (!["checking", "pending", "error"].includes(d.status)) d.status = old && d.check ? old.status : "pending";
      return d;
    }
    fail(403, "forbidden");
  }
  if (R === "parent") { if (col === "settings" && id === U.id) return { id, timeLimit: str(d.timeLimit, 30), toggles: Array.isArray(d.toggles) ? d.toggles.slice(0, 5).map(Boolean) : [] }; fail(403, "forbidden"); }
  if (R === "teacher") {
    if (col === "vazifalar") {
      if (d.subject !== U.subject || !C.grades.includes(+d.grade) || (old && old.subject !== U.subject)) fail(403, "forbidden");
      if (!old) d.by = U.id;
      return d;
    }
    if (col === "javoblar") {
      if (!old) fail(403, "forbidden");
      const a = await getDoc(env, "vazifalar", old.assignmentId); if (!a || a.subject !== U.subject) fail(403, "forbidden");
      const t = d.teacher; if (t && typeof t !== "object") fail(400, "bad_request");
      return { ...old, teacher: t ? { verdict: str(t.verdict, 20), grade: t.grade == null ? null : Math.max(1, Math.min(5, Math.round(+t.grade) || 1)), note: str(t.note, 600), at: Date.now(), by: U.id } : null };
    }
    if (col === "savollar") {
      if (!old || old.tid !== U.id) fail(403, "forbidden");
      const rp = d.reply && d.reply.text ? { text: str(d.reply.text, 800), at: Date.now(), by: U.id } : null;
      return { ...old, reply: rp, seen: rp ? false : !!old.seen };
    }
    fail(403, "forbidden");
  }
  fail(403, "forbidden");
}
async function guardDelete(env, A, col, id) {
  const { U } = A;
  if (U.role === "admin") return;
  if (U.role === "teacher") {
    if (col === "vazifalar") { const a = await getDoc(env, "vazifalar", id); if (a && a.subject === U.subject) return; }
    if (col === "javoblar") { const s = await getDoc(env, "javoblar", id); const a = s && await getDoc(env, "vazifalar", s.assignmentId); if (a && a.subject === U.subject) return; }
  }
  fail(403, "forbidden");
}

/* ---------- limitlar ---------- */
async function bump(env, k, limit) {
  const day = today();
  const r = await env.DB.prepare("INSERT INTO usage (k,day,n) VALUES (?,?,1) ON CONFLICT(k,day) DO UPDATE SET n=n+1 RETURNING n").bind(k, day).first();
  if (r && r.n > limit) fail(429, "rate_limited", "Bugungi limit tugadi. Ertaga yana urinib koʻring.");
}
const aiLimit = (env, U) => U.role === "student" || U.role === "parent" ? +(env.AI_DAILY_STUDENT || 40) : +(env.AI_DAILY_STAFF || 300);

/* ---------- Claude (Anthropic API) ---------- */
function toMessages(messages, prompt, images) {
  if (Array.isArray(messages) && messages.length) {
    const out = [];
    for (const m of messages.slice(-20)) {
      if (!m || !["user", "assistant"].includes(m.role)) continue;
      const t = str(m.content, 20000); if (!t) continue;
      if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += "\n\n" + t; else out.push({ role: m.role, content: t });
    }
    while (out.length && out[0].role !== "user") out.shift();
    if (out.length && out[out.length - 1].role !== "user") out.pop();
    if (!out.length) fail(400, "bad_request");
    return out;
  }
  const content = [];
  for (const im of (images || []).slice(0, 2)) {
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(im));
    if (m) content.push({ type: "image", source: { type: "base64", media_type: m[1], data: m[2] } });
  }
  content.push({ type: "text", text: str(prompt, 60000) || "?" });
  return [{ role: "user", content }];
}
/* AI provayderi: Claude (ANTHROPIC_API_KEY) yoki Gemini (GEMINI_API_KEY) */
// AI_API_KEY: bitta kalit — "sk-ant-" bilan boshlansa Claude, aks holda Gemini
function aiKeys(env) {
  const k = String(env.AI_API_KEY || "").trim(), isC = k.startsWith("sk-ant-");
  return { claude: String(env.ANTHROPIC_API_KEY || "").trim() || (isC ? k : ""), gemini: String(env.GEMINI_API_KEY || "").trim() || (k && !isC ? k : "") };
}
function provider(env) {
  const p = String(env.AI_PROVIDER || "").trim().toLowerCase(), k = aiKeys(env);
  if (p === "gemini" && k.gemini) return "gemini";
  if (p === "claude" && k.claude) return "claude";
  return k.claude ? "claude" : k.gemini ? "gemini" : null;
}
const PNAME = { claude: "Claude", gemini: "Gemini" };
function aiFail(name, status, text) {
  console.log(name + " error", status, String(text || "").slice(0, 500));
  let st = "", msg = "";
  try { const j = JSON.parse(text); st = (j.error && (j.error.status || j.error.type)) || ""; msg = (j.error && j.error.message) || ""; } catch { msg = String(text || ""); }
  msg = msg.replace(/AIza[\w-]+|AQ\.[\w.-]+|sk-ant-[\w-]+/g, "***").replace(/\s+/g, " ").slice(0, 160);
  const mk = (h, c, m) => { const e = new HttpErr(h, c, m); e.diag = { ok: false, at: Date.now(), code: `${name} ${status}${st ? " " + st : ""}`, msg }; return e; };
  if (status === 429 || status === 529 || status === 503) throw mk(429, "rate_limited", "AI hozir band. Birozdan soʻng urinib koʻring.");
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(text || "")) throw mk(503, "sampling_disabled", "AI kaliti notoʻgʻri");
  if (/location is not supported/i.test(text || "")) throw mk(502, "unavailable", "AI bu hududda ishlamayapti");
  throw mk(502, "unavailable", "AI javob bermadi");
}
let aiOkSeen = false;
function aiNote(env, ctx, v) { ctx.waitUntil(env.DB.prepare("INSERT INTO meta (k,v) VALUES ('ai_last',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(JSON.stringify(v)).run().catch(() => {})); }
function aiResult(env, ctx, e) {
  if (!e) { if (!aiOkSeen) { aiOkSeen = true; aiNote(env, ctx, { ok: true, at: Date.now() }); } return; }
  if (e.code === "cancelled") return;
  aiOkSeen = false; aiNote(env, ctx, e.diag || { ok: false, at: Date.now(), code: e.code || "error", msg: e.code === "bad_json" ? "AI javobi JSON emas edi" : "" });
}
// JSON soʻrov: xato boʻlsa, bir marta tezkor model bilan qayta urinadi
async function aiJson(env, ctx, args) {
  try { const r = parseJson(await aiText(env, args)); aiResult(env, ctx); return r; }
  catch (e) {
    aiResult(env, ctx, e);
    const again = e.code === "bad_json" || (provider(env) === "claude" && ["rate_limited", "unavailable"].includes(e.code));
    if (!again || args.tier === "quick") throw e;
    const r = parseJson(await aiText(env, { ...args, tier: "quick" })); aiResult(env, ctx); return r;
  }
}
async function anthropic(env, { messages, prompt, images, tier, maxTokens, stream }) {
  const base = env.ANTHROPIC_BASE_URL || "https://api.anthropic.com";
  const r = await fetch(base + "/v1/messages", {
    method: "POST",
    headers: { "x-api-key": aiKeys(env).claude, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: tier === "quick" ? (env.MODEL_QUICK || "claude-haiku-5-5") : (env.MODEL_MAIN || "claude-sonnet-5-5"), max_tokens: Math.min(4096, maxTokens || 3000), messages: toMessages(messages, prompt, images), ...(stream ? { stream: true } : {}) })
  });
  if (!r.ok) aiFail("anthropic", r.status, await r.text());
  return r;
}
// Model band (503), limit tugagan (429) yoki topilmasa (404) — navbatdagi Gemini modeliga oʻtiladi
function modelChain(main, quick, extra, tier) {
  const list = (tier === "quick" ? [quick, main] : [main, quick]).concat(String(extra || "").split(",")).map(x => String(x || "").trim()).filter(Boolean);
  return [...new Set(list)].slice(0, 4);
}
const RETRY = s => s === 429 || s === 503 || s === 500 || s === 404 || s === 529;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function gemini(env, { messages, prompt, images, tier, json: wantJson, stream }) {
  const models = modelChain(env.GEMINI_MODEL_MAIN || "gemini-3.8-flash", env.GEMINI_MODEL_QUICK || "gemini-3.5-flash-lite", env.GEMINI_FALLBACKS ?? "gemini-3.6-flash,gemini-3.1-flash-lite", tier);
  const base = env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";
  const contents = toMessages(messages, prompt, images).map(m => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: typeof m.content === "string" ? [{ text: m.content }] : m.content.map(c => c.type === "image" ? { inlineData: { mimeType: c.source.media_type, data: c.source.data } } : { text: c.text })
  }));
  let first = null;
  for (let i = 0; i < models.length; i++) {
    const url = `${base}/v1beta/models/${encodeURIComponent(models[i])}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`;
    const body = { contents, generationConfig: { maxOutputTokens: 8192, thinkingConfig: { thinkingLevel: "low" }, ...(wantJson ? { responseMimeType: "application/json" } : {}) } };
    const call = () => fetch(url, { method: "POST", headers: { "x-goog-api-key": aiKeys(env).gemini, "content-type": "application/json" }, body: JSON.stringify(body) });
    let r = await call();
    if (r.status === 400) {
      const t = await r.text();
      if (!/thinking/i.test(t)) aiFail("gemini", 400, t);
      delete body.generationConfig.thinkingConfig; // eski modellar bu sozlamani bilmaydi
      r = await call();
    }
    if (r.ok) return r;
    const t = await r.text();
    if (!RETRY(r.status) || i === models.length - 1) { if (first && r.status === 404) aiFail("gemini", first[0], first[1]); aiFail("gemini", r.status, t); }
    console.log("gemini", models[i], r.status, "→ keyingi model");
    if (!first || first[0] === 404) first = [r.status, t];
    await sleep(r.status === 404 ? 0 : 700);
  }
}
// Gemini javobidan matnni ajratish; bloklangan boʻlsa — "refused"
function gemChunk(j) {
  if (j.promptFeedback && j.promptFeedback.blockReason) return { err: "refused" };
  const c = (j.candidates || [])[0]; if (!c) return { text: "" };
  const text = ((c.content && c.content.parts) || []).filter(p => p.text && !p.thought).map(p => p.text).join("");
  if (!text && /SAFETY|PROHIBITED|BLOCKLIST|SPII|RECITATION/.test(c.finishReason || "")) return { err: "refused" };
  return { text };
}
function sseText(ctx, r, handle) {
  const { readable, writable } = new TransformStream(), w = writable.getWriter(), dec = new TextDecoder();
  const pump = (async () => {
    const rd = r.body.getReader(); let buf = "", sent = false, bad = false;
    try {
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true }); let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith("data:")) continue;
          let ev; try { ev = JSON.parse(line.slice(5)); } catch { continue; }
          const o = handle(ev) || {};
          if (o.text) { sent = true; await w.write(enc.encode(o.text)); }
          if (o.err && !bad) { bad = true; await w.write(enc.encode("\u0000" + o.err)); }
        }
      }
      if (!sent && !bad) await w.write(enc.encode("\u0000unavailable"));
    } catch (e) { console.log("stream failed", e && e.message); try { await w.write(enc.encode("\u0000unavailable")); } catch {} }
    finally { try { await w.close(); } catch {} }
  })();
  ctx.waitUntil(pump);
  return new Response(readable, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
async function aiStream(env, ctx, args) {
  const pv = provider(env); if (!pv) fail(503, "sampling_disabled", "AI hali ulanmagan");
  if (pv === "gemini") return sseText(ctx, await gemini(env, { ...args, stream: true }), gemChunk);
  return sseText(ctx, await anthropic(env, { ...args, stream: true }), ev => {
    if (ev.type === "content_block_delta" && ev.delta && ev.delta.type === "text_delta") return { text: ev.delta.text };
    if (ev.type === "message_delta" && ev.delta && ev.delta.stop_reason === "refusal") return { err: "refused" };
    if (ev.type === "error") { console.log("anthropic stream error", JSON.stringify(ev).slice(0, 300)); return { err: ev.error && ev.error.type === "overloaded_error" ? "rate_limited" : "unavailable" }; }
  });
}
async function aiText(env, args) {
  const pv = provider(env); if (!pv) fail(503, "sampling_disabled", "AI hali ulanmagan");
  if (pv === "gemini") {
    const o = gemChunk(await (await gemini(env, args)).json());
    if (o.err) fail(422, "refused", "Bu soʻrovga javob berilmadi");
    return o.text;
  }
  const j = await (await anthropic(env, args)).json();
  if (j.stop_reason === "refusal") fail(422, "refused", "Bu soʻrovga javob berilmadi");
  return (j.content || []).filter(b => b.type === "text").map(b => b.text).join("");
}
function parseJson(t) {
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) fail(502, "bad_json", "AI javobini oʻqib boʻlmadi");
  try { return JSON.parse(t.slice(a, b + 1)); } catch { fail(502, "bad_json", "AI javobini oʻqib boʻlmadi"); }
}

/* ---------- ovoz: Gemini (AI kaliti bilan) yoki Azure ---------- */
function ttsProvider(env) {
  const p = String(env.TTS_PROVIDER || "").trim().toLowerCase(), az = !!(env.AZURE_SPEECH_KEY && env.AZURE_REGION), gm = !!aiKeys(env).gemini;
  if (p === "off") return null;
  if (p === "azure") return az ? "azure" : null;
  if (p === "gemini") return gm ? "gemini" : null;
  return az ? "azure" : gm ? "gemini" : null;
}
const VOICES = { rounded: ["uz-UZ-SardorNeural", "+0%", "+0%"], airy: ["uz-UZ-MadinaNeural", "+5%", "+8%"], buttery: ["uz-UZ-SardorNeural", "-12%", "-8%"] };
// Gemini ovozlari: Ayiqcha — samimiy, Quyoncha — quvnoq, Toshbaqa — sekin va dono
const GVOICES = {
  rounded: ["Puck", "Uzbek (Oʻzbek) native speaker. A warm, friendly teddy bear talking to a 7-year-old child; kind and clear"],
  airy: ["Zephyr", "Uzbek (Oʻzbek) native speaker. A cheerful, lively little bunny talking to a young child; bright and playful"],
  buttery: ["Charon", "Uzbek (Oʻzbek) native speaker. A calm, wise old turtle explaining a rule to a child; speaking slowly and gently"]
};
const xmlEsc = s => String(s).replace(/[<>&'"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]));
function b64bytes(b64) { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
function wavWrap(pcm, rate) {
  const h = new DataView(new ArrayBuffer(44)), w = (o, t) => { for (let i = 0; i < 4; i++) h.setUint8(o + i, t.charCodeAt(i)); };
  w(0, "RIFF"); h.setUint32(4, 36 + pcm.length, true); w(8, "WAVE"); w(12, "fmt "); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); w(36, "data"); h.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length); out.set(new Uint8Array(h.buffer), 0); out.set(pcm, 44); return out;
}
// Ovoz xatosini tushunarli qilib qaytarish (admin «Ovozni sinash» tugmasida koʻrinadi)
function ttsFail(name, status, text) {
  let st = "", msg = "";
  try { const j = JSON.parse(text); st = (j.error && j.error.status) || ""; msg = (j.error && j.error.message) || ""; } catch { msg = String(text || ""); }
  msg = msg.replace(/AIza[\w-]+|AQ\.[\w.-]+|sk-ant-[\w-]+/g, "***").replace(/\s+/g, " ").slice(0, 160);
  const e = new HttpErr(status === 429 ? 429 : 502, status === 429 ? "rate_limited" : "tts_failed", `Ovoz yaratilmadi (${name} ${status}${st ? " " + st : ""}${msg ? ": " + msg : ""})`);
  e.diag = { ok: false, at: Date.now(), code: `${name} ${status}${st ? " " + st : ""}` };
  throw e;
}
let ttsOkSeen = false;
function ttsNote(env, ctx, v) { ctx.waitUntil(env.DB.prepare("INSERT INTO meta (k,v) VALUES ('tts_last',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(JSON.stringify(v)).run().catch(() => {})); }
async function geminiTts(env, text, voiceKey) {
  const models = modelChain(env.GEMINI_TTS_MODEL || "gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts", "", "main");
  for (let i = 0; i < models.length; i++) {
    try { return await geminiTts1(env, text, voiceKey, models[i]); }
    catch (e) { if (i === models.length - 1 || !(e.diag && RETRY(+String(e.diag.code).split(" ")[1]))) throw e; console.log("gemini tts", models[i], e.diag.code, "→ keyingi model"); await sleep(500); }
  }
}
async function geminiTts1(env, text, voiceKey, model) {
  const [voice, style] = GVOICES[voiceKey] || GVOICES.airy;
  const base = env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";
  const r = await fetch(base + "/v1beta/interactions", {
    method: "POST",
    headers: { "x-goog-api-key": aiKeys(env).gemini, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      input: [{ type: "user_input", content: [{ type: "text", text, annotations: [{ type: "speech_metadata", style }] }] }],
      response_format: { type: "audio", mime_type: "audio/wav" },
      generation_config: { speech_config: [{ voice }] }
    })
  });
  if (!r.ok) { const t = await r.text(); console.log("gemini tts error", r.status, t.slice(0, 400)); ttsFail("Gemini", r.status, t); }
  const j = await r.json();
  for (const st of j.steps || []) for (const c of st.content || []) {
    if (c && c.type === "audio" && c.data) {
      const bytes = b64bytes(c.data), mt = String(c.mime_type || c.mimeType || "audio/wav").toLowerCase();
      if (/l16|pcm/.test(mt)) { const m = /rate=(\d+)/.exec(mt); return [wavWrap(bytes, m ? +m[1] : 24000), "audio/wav"]; }
      return [bytes, mt.startsWith("audio/") ? mt.split(";")[0] : "audio/wav"];
    }
  }
  console.log("gemini tts: no audio", JSON.stringify(j).slice(0, 300));
  ttsFail("Gemini", 200, JSON.stringify({ error: { status: "NO_AUDIO", message: JSON.stringify(j).slice(0, 140) } }));
}
async function azureTts(env, text, voiceKey) {
  const [voice, rate, pitch] = VOICES[voiceKey] || VOICES.airy;
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="uz-UZ"><voice name="${voice}"><prosody rate="${rate}" pitch="${pitch}">${xmlEsc(text)}</prosody></voice></speak>`;
  const r = await fetch(env.AZURE_TTS_URL || `https://${env.AZURE_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, { method: "POST", headers: { "Ocp-Apim-Subscription-Key": env.AZURE_SPEECH_KEY, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "stchedu" }, body: ssml });
  if (!r.ok) { const t = await r.text(); console.log("azure tts error", r.status, t.slice(0, 300)); ttsFail("Azure", r.status, t); }
  return [new Uint8Array(await r.arrayBuffer()), "audio/mpeg"];
}
async function tts(env, ctx, A, b) {
  const pv = ttsProvider(env); if (!pv) fail(503, "tts_off", "Ovoz ulanmagan");
  const text = str(b.text, 1500).trim(); if (!text) fail(400, "bad_request");
  const vk = VOICES[b.voice] ? b.voice : "airy";
  // Bir marta yaratilgan ovoz bazada saqlanadi: Google limiti tejaladi, keyingi safar darhol ochiladi
  const bid = "tts/" + await sha256(pv + ":" + vk + ":" + text);
  const hit = await env.DB.prepare("SELECT mime, data FROM blobs WHERE id=?").bind(bid).first().catch(() => null);
  if (hit && hit.data) return new Response(new Uint8Array(hit.data), { headers: { "content-type": hit.mime || "audio/wav", "cache-control": "public, max-age=2592000" } });
  await bump(env, A.U.id + ":tts", +(env.TTS_DAILY || 400));
  let bytes, type;
  try { [bytes, type] = pv === "gemini" ? await geminiTts(env, text, vk) : await azureTts(env, text, vk); }
  catch (e) { ttsOkSeen = false; ttsNote(env, ctx, e.diag || { ok: false, at: Date.now(), code: e.code || "error" }); throw e; }
  if (!ttsOkSeen) { ttsOkSeen = true; ttsNote(env, ctx, { ok: true, at: Date.now() }); }
  if (bytes.length < 1_900_000) ctx.waitUntil(env.DB.prepare("INSERT INTO blobs (id,mime,data) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING").bind(bid, type, bytes).run().catch(e => console.log("tts cache", e && e.message)));
  return new Response(bytes, { headers: { "content-type": type, "cache-control": "public, max-age=2592000" } });
}

/* ---------- birinchi ishga tushish: jadvallar, namuna maʼlumotlar, admin paroli ---------- */
let ready = null;
function init(env) { if (!ready) ready = doInit(env).catch(e => { ready = null; throw e; }); return ready; }
async function doInit(env) {
  const DB = env.DB;
  await DB.batch(SCHEMA.map(q => DB.prepare(q)));
  const now = Date.now();
  if (!(await DB.prepare("SELECT v FROM meta WHERE k='seeded'").first())) {
    const any = await DB.prepare("SELECT 1 AS x FROM docs LIMIT 1").first();
    const demo = String(env.DEMO_DATA ?? "1").trim() !== "0";
    const st = [];
    if (!any && demo) {
      for (const [col, id, data, u, sid, grade, subj, tid, role] of SEED_DOCS)
        st.push(DB.prepare("INSERT OR IGNORE INTO docs (col,id,data,u,del,sid,grade,subj,tid,role) VALUES (?,?,?,?,0,?,?,?,?,?)").bind(col, id, data, u, sid, grade, subj, tid, role));
      for (const [uid, login, hash] of SEED_CREDS)
        st.push(DB.prepare("INSERT OR IGNORE INTO creds (uid,login,hash,weak) VALUES (?,?,?,1)").bind(uid, login, hash));
    } else if (!any) {
      st.push(DB.prepare("INSERT OR IGNORE INTO docs (col,id,data,u,del,sid) VALUES ('settings','site',?,?,0,'site')").bind(JSON.stringify({ id: "site", showDemo: false, u: now }), now));
    }
    st.push(DB.prepare("INSERT OR IGNORE INTO meta (k,v) VALUES ('seeded',?)").bind(any ? "existing" : demo ? "demo" : "clean"));
    await DB.batch(st);
  }
  const pw = String(env.ADMIN_PASSWORD || "").trim(); // nusxalashda qoʻshilib qolgan boʻsh joylar olib tashlanadi
  if (pw) {
    const h = await sha256("admin-secret:" + pw);
    const [m, c] = await Promise.all([DB.prepare("SELECT v FROM meta WHERE k='admin_secret'").first(), DB.prepare("SELECT 1 AS x FROM creds WHERE uid='u-admin'").first()]);
    if (!m || m.v !== h || !c) {
      const acc = await getRow(env, "accounts", "u-admin");
      if (!acc || acc.del) await writeDoc(env, "accounts", "u-admin", { role: "admin", name: "STCHedu administratori", login: "admin", at: now });
      await DB.batch([
        DB.prepare("DELETE FROM creds WHERE login='admin' AND uid<>'u-admin'"),
        DB.prepare("INSERT INTO creds (uid,login,hash,weak) VALUES ('u-admin','admin',?,0) ON CONFLICT(uid) DO UPDATE SET login='admin', hash=excluded.hash, weak=0").bind(await makeHash(pw)),
        DB.prepare("DELETE FROM sessions WHERE uid='u-admin'"),
        DB.prepare("DELETE FROM usage WHERE k LIKE 'fail:%'"), // yangi parol — notoʻgʻri urinishlar hisobi nolga
        DB.prepare("INSERT INTO meta (k,v) VALUES ('admin_secret',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(h)
      ]);
    }
  }
}

/* ---------- marshrutlar ---------- */
async function route(req, env, ctx, url) {
  const p = url.pathname, M = req.method;
  if (M === "POST" && req.headers.get("x-stch") !== "1") fail(403, "csrf", "Notoʻgʻri soʻrov");
  const A = await auth(req, env);

  if (p === "/api/config") { const pv = provider(env), rs = await env.DB.prepare("SELECT k, v FROM meta WHERE k IN ('tts_last','ai_last')").all().catch(() => ({ results: [] })); const ml = {}; for (const x of rs.results || []) { try { ml[x.k] = JSON.parse(x.v); } catch {} } const adm = await env.DB.prepare("SELECT 1 AS x FROM creds WHERE uid='u-admin'").first().catch(() => null); return json({ admin: !!adm, ai: !!pv, provider: pv ? PNAME[pv] : null, aiLast: ml.ai_last || null, ttsLast: ml.tts_last || null, tts: !!ttsProvider(env), ttsProvider: ttsProvider(env) === "gemini" ? "Gemini" : ttsProvider(env) ? "Azure" : null }); }

  if (p === "/api/login" && M === "POST") {
    const b = await body(req, 10000), login = str(b.login, 60).trim().toLowerCase(), ip = req.headers.get("cf-connecting-ip") || "local";
    const f = await env.DB.prepare("SELECT n FROM usage WHERE k=? AND day=?").bind("fail:" + ip, today()).first();
    if (f && f.n >= 30) fail(429, "rate_limited", "Juda koʻp notoʻgʻri urinish. Ertaga qayta urinib koʻring.");
    const c = login && await env.DB.prepare("SELECT * FROM creds WHERE login=?").bind(login).first();
    if (!c || !(await checkHash(String(b.password || ""), c.hash))) { await env.DB.prepare("INSERT INTO usage (k,day,n) VALUES (?,?,1) ON CONFLICT(k,day) DO UPDATE SET n=n+1").bind("fail:" + ip, today()).run(); fail(401, "bad_login", "Login yoki parol notoʻgʻri."); }
    const U = await getDoc(env, "accounts", c.uid); if (!U) fail(401, "bad_login", "Login yoki parol notoʻgʻri.");
    if (b.role && b.role !== U.role) return json({ code: "role", role: U.role }, 409);
    const tok = hex(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.prepare("INSERT INTO sessions (th,uid,exp) VALUES (?,?,?)").bind(await sha256(tok), U.id, Date.now() + SESSION_DAYS * 864e5).run();
    await env.DB.prepare("DELETE FROM sessions WHERE exp < ?").bind(Date.now()).run();
    return json({ user: project({ U, C: {} }, "accounts", U) }, 200, { "set-cookie": `sid=${tok}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}` });
  }
  if (p === "/api/logout" && M === "POST") {
    if (A) await env.DB.prepare("DELETE FROM sessions WHERE th=?").bind(A.th).run();
    return json({ ok: true }, 200, { "set-cookie": "sid=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0" });
  }
  if (p === "/api/me") return json({ user: A ? project(A, "accounts", A.U) : null });

  if (p === "/api/sync" && M === "GET") {
    const since = Math.max(0, +url.searchParams.get("since") || 0), now = Date.now(), LIM = 1000;
    let where = "1=1", args = [];
    if (!A) where = "col='settings' AND id='site'";
    else if (A.U.role === "student") { where = "(col IN ('accounts','vazifalar','progress','settings') OR sid=?)"; args = [A.U.id]; }
    else if (A.U.role === "parent") { const k = A.C.kids.length ? A.C.kids : [""]; where = `(col IN ('accounts','vazifalar','settings') OR sid IN (${k.map(() => "?").join(",")}))`; args = k; }
    else if (A.U.role === "teacher") { where = "(col IN ('accounts','progress','izohlar','settings') OR (col='savollar' AND tid=?) OR (col IN ('vazifalar','javoblar') AND subj=?))"; args = [A.U.id, A.U.subject || ""]; }
    const rows = since
      ? (await env.DB.prepare(`SELECT * FROM docs WHERE u > ? AND ${where} ORDER BY u LIMIT ${LIM}`).bind(since, ...args).all()).results
      : (await env.DB.prepare(`SELECT * FROM docs WHERE del=0 AND ${where}`).bind(...args).all()).results;
    const parts = [], admin = A && A.U.role === "admin";
    for (const r of rows) {
      if (!visible(A, r)) continue;
      if (r.del) { parts.push(JSON.stringify({ col: r.col, id: r.id, del: 1 })); continue; }
      if (!admin && A && ["accounts", "progress", "vazifalar"].includes(r.col)) {
        const d = project(A, r.col, JSON.parse(r.data));
        parts.push(JSON.stringify(d ? { col: r.col, id: r.id, data: d } : { col: r.col, id: r.id, del: 1 }));
      } else parts.push(`{"col":${JSON.stringify(r.col)},"id":${JSON.stringify(r.id)},"data":${r.data}}`);
    }
    const more = !!since && rows.length >= LIM;
    return new Response(`{"now":${more ? rows[rows.length - 1].u : now},"more":${more},"me":${JSON.stringify(A ? A.U.id : null)},"docs":[${parts.join(",")}]}`, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  }
  if (p.startsWith("/api/audio/") && M === "GET") {
    const a = need(A), id = decodeURIComponent(p.slice(11));
    const row = await getRow(env, "savollar", id);
    if (!row || row.del || !visible(a, row)) fail(404, "not_found");
    const b = await env.DB.prepare("SELECT mime, data FROM blobs WHERE id=?").bind("savollar/" + id).first();
    if (!b) fail(404, "not_found");
    return new Response(new Uint8Array(b.data), { headers: { "content-type": b.mime || "audio/webm", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" } });
  }
  if (p === "/api/weak" && M === "GET") {
    need(A, "admin");
    const r = await env.DB.prepare("SELECT uid FROM creds WHERE weak=1").all();
    return json({ ids: r.results.map(x => x.uid) });
  }

  if (p === "/api/put" && M === "POST") {
    const a = need(A), b = await body(req);
    const d = await guardWrite(env, a, b.col, String(b.id || ""), b.data);
    const saved = await writeDoc(env, b.col, String(b.id), d);
    if (b.col === "accounts") await env.DB.prepare("UPDATE sessions SET ctx_at=0").run();
    return json({ doc: project(a, b.col, saved) });
  }
  if (p === "/api/del" && M === "POST") {
    const a = need(A), b = await body(req, 10000);
    if (!COLS.includes(b.col)) fail(400, "bad_request");
    await guardDelete(env, a, b.col, String(b.id || ""));
    await delDoc(env, b.col, String(b.id));
    if (b.col === "savollar") await env.DB.prepare("DELETE FROM blobs WHERE id=?").bind("savollar/" + String(b.id)).run();
    if (b.col === "accounts") await env.DB.prepare("DELETE FROM creds WHERE uid=?").bind(String(b.id)).run();
    return json({ ok: true });
  }

  if (p === "/api/account" && M === "POST") {
    const a = need(A, "admin", "teacher"), b = await body(req, 20000), x = b.account || {}, pw = String(b.password || "");
    const login = str(x.login, 40).trim().toLowerCase();
    if (!ROLES.includes(x.role) || !login || !/^[a-z0-9._-]{3,40}$/.test(login) || pw.length < 6 || !str(x.name, 60).trim()) fail(400, "bad_request", "Hisob maʼlumotlari toʻliq emas");
    if (a.U.role === "teacher" && (x.role !== "student" || !a.C.grades.includes(+x.grade))) fail(403, "forbidden");
    if (await env.DB.prepare("SELECT 1 FROM creds WHERE login=?").bind(login).first()) fail(409, "login_taken", "Bu login band");
    const id = str(x.id, 60) || "u" + Date.now().toString(36);
    if (await getDoc(env, "accounts", id)) fail(409, "id_taken");
    const doc = { id, role: x.role, name: str(x.name, 60).trim(), login, at: Date.now() };
    if (x.role === "student") doc.grade = Math.max(1, Math.min(4, +x.grade || 1));
    if (x.role === "teacher") { doc.subject = str(x.subject, 4); doc.grades = (Array.isArray(x.grades) ? x.grades : [1, 2, 3, 4]).map(Number).filter(g => g >= 1 && g <= 4); }
    if (x.role === "parent") doc.children = (Array.isArray(x.children) ? x.children : []).map(String).slice(0, 10);
    await env.DB.prepare("INSERT INTO creds (uid,login,hash) VALUES (?,?,?)").bind(id, login, await makeHash(pw)).run();
    const saved = await writeDoc(env, "accounts", id, doc);
    if (x.role === "parent") await env.DB.prepare("UPDATE sessions SET ctx_at=0").run();
    return json({ doc: project(a, "accounts", saved) });
  }
  if (p === "/api/reset" && M === "POST") {
    const a = need(A, "admin"), b = await body(req, 10000), id = String(b.id || ""), pw = String(b.password || "");
    if (pw.length < 6) fail(400, "bad_request", "Parol kamida 6 belgi boʻlsin");
    const x = await getDoc(env, "accounts", id); if (!x) fail(404, "not_found");
    const r = await env.DB.prepare("UPDATE creds SET hash=?, weak=0 WHERE uid=?").bind(await makeHash(pw), id).run();
    if (!r.meta.changes) await env.DB.prepare("INSERT INTO creds (uid,login,hash,weak) VALUES (?,?,?,0)").bind(id, str(x.login, 40).toLowerCase(), await makeHash(pw)).run();
    await env.DB.prepare("DELETE FROM sessions WHERE uid=? AND th<>?").bind(id, a.th).run();
    return json({ ok: true });
  }

  if (p === "/api/ai" && M === "POST") {
    const a = need(A), b = await body(req, 8_000_000);
    await bump(env, a.U.id + ":ai", aiLimit(env, a.U));
    const args = { messages: b.messages, prompt: b.prompt, images: b.images, tier: b.tier, json: !!b.json, maxTokens: b.json ? 2500 : 3000 };
    if (b.json) return json({ json: await aiJson(env, ctx, args) });
    try {
      const out = b.stream ? await aiStream(env, ctx, args) : json({ text: await aiText(env, args) });
      aiResult(env, ctx); return out;
    } catch (e) { aiResult(env, ctx, e); throw e; }
  }
  if (p === "/api/check" && M === "POST") {
    const a = need(A), b = await body(req, 8_000_000), id = String(b.id || "");
    const s = await getDoc(env, "javoblar", id); if (!s) fail(404, "not_found");
    const t = await getDoc(env, "vazifalar", s.assignmentId); if (!t) fail(404, "not_found");
    const ok = a.U.role === "admin" || (a.U.role === "student" && s.studentId === a.U.id) || (a.U.role === "teacher" && t.subject === a.U.subject);
    if (!ok) fail(403, "forbidden");
    if (s.kind === "test") fail(400, "bad_request");
    if (s.teacher) fail(403, "reviewed");
    await bump(env, a.U.id + ":ai", aiLimit(env, a.U));
    const img = s.kind === "photo" ? (/^data:image\/(jpeg|png|webp);base64,/.test(String(b.img || "")) ? b.img : s.thumb) : null;
    try {
      const r = await aiJson(env, ctx, { prompt: checkPrompt(t, s, !!img), images: img ? [img] : [], json: true, maxTokens: 1500 });
      const c = norm(r, !!img), cur = await getDoc(env, "javoblar", id) || s;
      const saved = await writeDoc(env, "javoblar", id, { ...cur, status: "done", check: c, text: cur.kind === "photo" ? (c.transcript || cur.text || "") : cur.text, err: "" });
      return json({ doc: project(a, "javoblar", saved) });
    } catch (e) {
      const cur = await getDoc(env, "javoblar", id) || s;
      await writeDoc(env, "javoblar", id, { ...cur, status: e.code === "sampling_disabled" ? "pending" : "error", err: e.message || "Tekshiruvda xato" });
      throw e;
    }
  }
  if (p === "/api/tts" && M === "POST") { const a = need(A); return tts(env, ctx, a, await body(req, 20000)); }

  fail(404, "not_found");
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try { await init(env); return await route(req, env, ctx, url); }
    catch (e) {
      if (e instanceof HttpErr) return json({ code: e.code, message: e.message }, e.status);
      console.log("server error", e && e.stack || e);
      return json({ code: "server", message: "Serverda xato" }, 500);
    }
  }
};
