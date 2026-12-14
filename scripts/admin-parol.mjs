// Admin parolini o'rnatish: npm run admin -- "YangiParol123"   (sinov uchun oxiriga --local qo'shing)
import { webcrypto as crypto } from "node:crypto";
import { writeFileSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2), local = args.includes("--local");
const pw = args.filter(a => a !== "--local")[0] || "";
if (pw.length < 8) { console.error("\nParol kamida 8 belgidan iborat bo'lsin. Masalan:\n  npm run admin -- \"Maktab2026!\"\n"); process.exit(1); }

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 10000 }, key, 256);
const hash = `pbkdf2$10000$${hex(salt)}$${hex(bits)}`, now = Date.now();
const acc = JSON.stringify({ id: "u-admin", role: "admin", name: "STCHedu administratori", login: "admin", at: now, u: now });
const sql = `INSERT INTO docs (col,id,data,u,del,sid,role) VALUES ('accounts','u-admin','${acc}',${now},0,'u-admin','admin') ON CONFLICT(col,id) DO UPDATE SET del=0, u=excluded.u, data=CASE WHEN docs.del=1 THEN excluded.data ELSE docs.data END;
INSERT INTO creds (uid,login,hash,weak) VALUES ('u-admin','admin','${hash}',0) ON CONFLICT(uid) DO UPDATE SET hash=excluded.hash, weak=0;
DELETE FROM sessions WHERE uid='u-admin';
`;
const file = "seed/.admin.sql";
writeFileSync(file, sql);
try {
  execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["wrangler", "d1", "execute", "stchedu", local ? "--local" : "--remote", "--file", file, "-y"], { stdio: "inherit", shell: process.platform === "win32" });
  console.log("\n✅ Admin paroli o'rnatildi. Login: admin\n");
} finally { unlinkSync(file); }
