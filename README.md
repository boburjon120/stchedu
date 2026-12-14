# STCHedu.ai — serverga joylash yoʻriqnomasi

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/boburjon120/stchedu)

Bu papkada STCHedu.ai saytining **Cloudflare** versiyasi bor. Unda server qismi, maʼlumotlar bazasi va xavfsiz kirish tizimi tayyor. AI uchun **Claude** yoki **Gemini** kalitidan birini ulaysiz.

Natijada sayt `https://stchedu.<sizning-nomingiz>.workers.dev` manzilida ishlaydi. Keyinchalik oʻz domeningizni ham ulashingiz mumkin.

---

## Nimalar kerak

| Nima | Qayerdan | Narxi |
|---|---|---|
| Cloudflare hisobi | https://dash.cloudflare.com/sign-up | Bepul |
| GitHub hisobi | https://github.com/signup | Bepul |
| AI kaliti — **bittasi yetarli:** | | |
| · Google (Gemini) | https://aistudio.google.com → Get API key | Bepul tarifi bor (pastda shartlari) |
| · Anthropic (Claude) | https://console.anthropic.com → API Keys | Ishlatganingizcha toʻlanadi |
| Azure Speech kaliti (ovoz uchun) | https://portal.azure.com → Speech service | Ixtiyoriy: Gemini kaliti boʻlsa, ovoz u bilan ishlaydi |

> AI kalitisiz ham sayt ishlaydi: darsliklardagi tayyor multfilmlar, testlar, streak, ustozga ovozli savol, hordiq — hammasi ishlaydi. Faqat erkin savolga javob, uy vazifasini AI bilan tekshirish va mavzuni AI bilan tushuntirish oʻchiq turadi.

---

## A. Telefondan oʻrnatish (eng oson yoʻl)

Kompyuter va terminal kerak emas. Bazani, jadvallarni va namuna maʼlumotlarni Cloudflare oʻzi yaratadi.

1. Ushbu tugmani bosing: **[Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/boburjon120/stchedu)**
2. Cloudflare hisobingizga kiring (yoki roʻyxatdan oʻting).
3. **GitHub**ni ulang. Cloudflare kodning nusxasini sizning GitHub hisobingizda yangi repozitoriyga joylaydi. Nomini `stchedu-app` kabi qoldiring. Xohlasangiz, **Private** qilib belgilang.
4. Soʻralgan ikkita maxfiy qiymatni yozing:
   - **ADMIN_PASSWORD** — admin paroli (login: `admin`), kamida 8 belgi;
   - **AI_API_KEY** — Gemini (`AQ.` yoki `AIza` bilan boshlanadi) yoki Claude (`sk-ant-...`) kaliti. Qaysi biri ekanini sayt oʻzi aniqlaydi.
5. **DEMO_DATA** qiymati: `1` — namuna oʻquvchilar va vazifalar bilan, `0` — boʻsh baza.
6. **Deploy** tugmasini bosing. 1–2 daqiqadan keyin sayt manzili chiqadi: `https://stchedu.<nom>.workers.dev`

**Keyinchalik telefondan oʻzgartirish** (Cloudflare paneli → Workers & Pages → stchedu → Settings → Variables and Secrets):
- admin parolini unutsangiz — `ADMIN_PASSWORD`ni yangi parolga almashtiring;
- AI kalitini almashtirish — `AI_API_KEY`;
- ovoz: Gemini kaliti qoʻshilgan boʻlsa, qahramonlar Gemini ovozida oʻzi gapiradi. Azure ovozini afzal koʻrsangiz, `AZURE_SPEECH_KEY` va `AZURE_REGION` (masalan, `westeurope`) qoʻshing. Ikkalasini ham **Secret** turida qoʻshing: oddiy «Text» oʻzgaruvchilar keyingi avtomatik yangilanishda oʻchib ketadi.

GitHub'dagi nusxangizga oʻzgarish kiritilsa, Cloudflare saytni avtomatik qayta joylaydi.

---

## B. Kompyuterdan oʻrnatish

Node.js (20 yoki undan yangi) kerak: https://nodejs.org → **LTS**.

1. Zip faylni oching va `stchedu-server` papkasida terminalni oching. Windows'da papka manzil qatoriga `cmd` deb yozib, Enter bosing.
2. Kerakli dasturlarni oʻrnating:
   ```
   npm install
   ```
3. Cloudflare hisobingizga kiring. Brauzer ochiladi, **Allow** tugmasini bosing:
   ```
   npx wrangler login
   ```
4. Saytni internetga chiqaring (maʼlumotlar bazasi shu paytda oʻzi yaratiladi):
   ```
   npm run deploy
   ```
   Birinchi marta Cloudflare `workers.dev` uchun nom soʻrashi mumkin.
5. Admin paroli va AI kalitini qoʻshing (har biridan keyin qiymatni joylab, Enter bosing):
   ```
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put AI_API_KEY
   ```
6. Ovoz (ixtiyoriy): `npx wrangler secret put AZURE_SPEECH_KEY` va `npx wrangler secret put AZURE_REGION` (masalan, `westeurope`).

Jadvallar va namuna maʼlumotlar birinchi ochilishda oʻzi yaratiladi.

---

## Tekshiring

1. Saytni oching, **Admin** rolini tanlang va `admin` login hamda oʻz parolingiz bilan kiring.
2. «Ulashishga tayyorgarlik» boʻlimida **3. Server sozlamalari** qatorida «AI (Gemini): ulangan ✓» yoki «AI (Claude): ulangan ✓» yozuvi chiqishi kerak.

Ovoz: «Ovoz (Gemini): ulangan ✓» yoki «Ovoz (Azure): ulangan ✓» yozuvi chiqadi. Biror multfilmni oching va qahramonlar gapirayotganini tekshiring.
- Gemini ovozlari: Ayiqcha — Puck, Quyoncha — Zephyr, Toshbaqa — Charon (sekinroq). Model: `gemini-3.8-flash-lite-tts`.
- Azure ovozlari: Ayiqcha va Toshbaqa — `uz-UZ-SardorNeural`, Quyoncha — `uz-UZ-MadinaNeural`.
- Ovoz ketma-ket 3 marta yaratilmasa (masalan, kalitning tarifi ovoz modeliga ruxsat bermasa), sayt ovozni oʻzi oʻchiradi va multfilmlarni yozuv bilan koʻrsatadi.
- Ovozni butunlay oʻchirish: `wrangler.jsonc` faylida `"TTS_PROVIDER": "off"`.

---

## Telefonga ilova qilib oʻrnatish (bepul)

Sayt telefonga ilova boʻlib oʻrnatiladi (PWA). Bosh ekranda Ayiqcha belgisi paydo boʻladi, sayt toʻliq ekranda ochiladi.

- **Android (Chrome):** saytni oching → **📲 Telefonga oʻrnatish** tugmasi yoki brauzer menyusidagi (⋮) **«Ilovani oʻrnatish»**.
- **iPhone (Safari):** **Ulashish ⬆︎** → **«Bosh ekranga qoʻshish»** → **«Qoʻshish»**.
- Kompyuterda ham (Chrome, Edge) manzil satridagi oʻrnatish belgisi orqali oʻrnatsa boʻladi.

Internet yoʻqligida ilova ochiladi va «Internet aloqasi yoʻq» deb koʻrsatadi. Internet qaytganda maʼlumotlar oʻzi yuklanadi.

---

## Havolani bolalarga berishdan oldin

Agar `db:demo` ishlatgan boʻlsangiz, namuna hisoblarning parollari ochiq. Ular kirish oynasida koʻrinib turadi.

- Admin panelida har bir namuna hisob yonidagi **↻** tugmasini bosing. Tizim yangi parol yaratadi.
- Yoki «Kirish oynasidagi namuna hisoblar» tugmasini oʻchiring.
- Haqiqiy foydalanish uchun `DEMO_DATA` = `0` (boʻsh baza) bilan oʻrnatib, hisoblarni **+ Yangi hisob** orqali yaratish eng toʻgʻri yoʻl.

---

## Keyinchalik

| Nima qilish | Buyruq |
|---|---|
| Kodni oʻzgartirgandan keyin qayta joylash | `npm run deploy` |
| Admin parolini almashtirish | `npx wrangler secret put ADMIN_PASSWORD` (yoki panelda) |
| Serverda nima boʻlayotganini koʻrish | `npx wrangler tail` |
| Bazani namuna holatiga qaytarish (hamma maʼlumot oʻchadi!) | `npm run db:demo` |
| Bazani tozalash (hamma maʼlumot oʻchadi!) | `npm run db:clean` |

**Oʻz domeningizni ulash.** Domen Cloudflare'da boʻlishi kerak. Keyin Cloudflare paneli → Workers & Pages → stchedu → Settings → Domains & Routes → Add → Custom domain.

**AI limitlari.** `wrangler.jsonc` faylida sozlanadi:
- `AI_DAILY_STUDENT` — bitta oʻquvchi yoki ota-ona uchun kunlik AI soʻrovlar soni (hozir 40 ta);
- `AI_DAILY_STAFF` — ustoz va admin uchun (hozir 300 ta);
- `AI_PROVIDER` — ikkala kalit ham boʻlsa, qaysi biri ishlatiladi (`gemini` yoki `claude`);
- `MODEL_MAIN` va `MODEL_QUICK` — qaysi Claude modeli ishlatiladi;
- `GEMINI_MODEL_MAIN` va `GEMINI_MODEL_QUICK` — qaysi Gemini modeli ishlatiladi (hozir `gemini-3.8-flash` va `gemini-3.5-flash-lite`).

Oʻzgartirgandan keyin `npm run deploy` qiling.

---

## Bepul tarif nimaga yetadi

Cloudflare bepul tarifida kuniga 100 000 ta soʻrov, maʼlumotlar bazasida esa kuniga 5 million qator oʻqish bor. Sayt har 15 soniyada yangilanishlarni tekshiradi. Bir sinf (30 nafar oʻquvchi) uchun bu bemalol yetadi. Butun maktab kun boʻyi ishlatsa, oyiga 5 dollarlik **Workers Paid** tarifiga oʻtish kerak boʻladi.

Anthropic API'ga toʻlov ishlatilgan matn hajmiga qarab olinadi. Narxlarni console.anthropic.com saytidan kuzatib boring va u yerda oylik limit qoʻying.

**Gemini bepul tarifi haqida ikki muhim gap:**
1. Bepul tarifda yuborilgan matnlar va rasmlar Google mahsulotlarini yaxshilash uchun ishlatiladi. Bu yerda bolalarning uy vazifalari va savollari yuboriladi. Shuning uchun haqiqiy maktabda Google AI Studio'da toʻlov hisobini (billing) ulash tavsiya etiladi. Pullik tarifda maʼlumotlar bunday ishlatilmaydi.
2. Bepul tarifda daqiqasiga soʻrovlar soni kam. Butun sinf bir vaqtda savol bersa, ayrim bolalarga «AI hozir band» degan xabar chiqishi mumkin. Aniq limitlarni AI Studio'dagi «Rate limit» sahifasida koʻrasiz.

---

## Ichida nima bor

```
public/index.html        sayt (oʻquvchi, ota-ona, ustoz va admin kabinetlari)
src/worker.js            server: kirish, ruxsatlar, baza, AI (Claude yoki Gemini), ovoz
src/prompts.js           uy vazifasini AI bilan tekshirish qoidalari
src/schema.js, seed.js   jadvallar va namuna maʼlumotlar (birinchi ishga tushishda yoziladi)
migrations/              baza jadvallari
seed/demo.sql            namuna maʼlumotlar
seed/clean.sql           boʻsh baza
scripts/admin-parol.mjs  admin parolini terminaldan oʻrnatish (ixtiyoriy)
wrangler.jsonc           Cloudflare sozlamalari
```

## Xavfsizlik

- Parollar serverda PBKDF2 usulida shifrlangan holda saqlanadi va brauzerga hech qachon yuborilmaydi.
- Kirgandan keyin hisob 30 kunlik maxfiy cookie bilan ochiq turadi. «Chiqish» tugmasi sessiyani serverdan oʻchiradi.
- Har bir rol faqat oʻziga tegishli maʼlumotni koʻradi. Oʻquvchi faqat oʻz ishlari, savollari va natijalarini koʻradi. Ota-ona faqat oʻz farzandini, ustoz esa faqat oʻz fani va oʻziga yuborilgan savollarni koʻradi.
- AI bahosini faqat server yozadi: oʻquvchi oʻziga baho qoʻya olmaydi.
- AI kaliti (Claude yoki Gemini) faqat serverda turadi, brauzerga chiqmaydi.
- Bitta joydan kuniga 30 martadan koʻp notoʻgʻri parol kiritilsa, oʻsha kun uchun kirish yopiladi.

## Mikrofon haqida

Serverdagi versiyada bola ovozini toʻgʻridan-toʻgʻri yozib yuboradi. Bunda Chrome, Edge, Safari va telefon brauzerlari mikrofonga ruxsat soʻraydi. «Ovozni matnga aylantirish» tugmasi esa Chrome va Edge brauzerlarida ishlaydi.
