// STCHedu.ai — service worker: ilova qobigʻini saqlaydi, maʼlumotlar har doim serverdan olinadi
const V = "stchedu-ae824b34ce";
const SHELL = ["/", "/manifest.json", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png", "/icons/favicon-32.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("stchedu-") && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const OFFLINE = `<!DOCTYPE html><html lang="uz"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>STCHedu.ai</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0a1020;color:#eaf2ff;font-family:system-ui,sans-serif;text-align:center;padding:24px">
<div><img src="/icons/icon-192.png" width="96" height="96" style="border-radius:22px" alt=""><h1 style="font-size:22px">Internet aloqasi yoʻq</h1>
<p style="color:#9fb0cc">Internetga ulaning va qayta urinib koʻring.</p><button onclick="location.reload()" style="font:inherit;font-weight:700;padding:12px 22px;border:0;border-radius:14px;background:#38e1c8;color:#08201c">Qayta urinish</button></div></body></html>`;
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin === location.origin && u.pathname.startsWith("/api/")) return; // maʼlumotlar — faqat serverdan
  if (r.mode === "navigate") {
    e.respondWith(fetch(r).then(res => { if (res.ok) { const c = res.clone(); caches.open(V).then(x => x.put("/", c)); } return res; })
      .catch(() => caches.match("/").then(m => m || new Response(OFFLINE, { headers: { "content-type": "text/html; charset=utf-8" } }))));
    return;
  }
  if (u.origin === location.origin || /(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) {
    e.respondWith(caches.match(r).then(m => {
      const net = fetch(r).then(res => { if (res.ok || res.type === "opaque") { const c = res.clone(); caches.open(V).then(x => x.put(r, c)); } return res; }).catch(() => m);
      return m || net;
    }));
  }
});
