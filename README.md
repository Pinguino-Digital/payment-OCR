# payment-ocr-service

A reusable microservice that reads **Venezuelan payment receipts** (screenshots of *pago móvil* and bank
transfers) and turns them into **structured, machine-verifiable payment data**: reference number, amount,
date, paying bank (with its official 4-digit code), payer account/phone/ID, and more.

It is built with **Node.js + TypeScript (NestJS)** and uses a **Vision LLM** (Google Gemini today) behind a
stable, **provider-agnostic** HTTP API. No per-bank parsers: one endpoint handles any bank's receipt layout.

---

## Table of contents

- [The problem](#the-problem)
- [How this project solves it](#how-this-project-solves-it)
- [What it does — and what it does not](#what-it-does--and-what-it-does-not)
- [Architecture](#architecture)
- [API](#api)
- [Output contract](#output-contract)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Evaluation and regression testing](#evaluation-and-regression-testing)
- [Cost](#cost)
- [Security and privacy](#security-and-privacy)
- [Integrating it in a client project](#integrating-it-in-a-client-project)
- [Roadmap](#roadmap)

---

## The problem

### Payments in Venezuela are proven with a screenshot

In Venezuela most everyday digital payments go through **pago móvil** (instant interbank mobile payments)
and bank transfers in bolívares (VES). Whenever someone pays a business — an online store, a delivery
service, a subscription, a game top-up — the standard "proof of payment" is the same: **the payer takes a
screenshot of the receipt in their banking app and sends it** (over WhatsApp, an upload form, email…).

The business then has to answer one question: *did this payment really arrive?*

### There is no tool to validate those receipts

There is no product, public API or common standard in Venezuela that takes a payment receipt and tells
you whether it is real and what it contains:

- **Every bank formats its receipt differently.** Banco de Venezuela, Banesco, Mercantil, Provincial, BNC,
  Bancamiga, Banco del Tesoro, Banco Digital de los Trabajadores, wallets such as Ubii… each one has its own
  layout, its own labels ("Referencia", "Número de operación", "Nro. de confirmación"…), its own way of
  writing dates and amounts, and its own way of masking accounts and phone numbers. Layouts also change
  whenever a bank ships a new app version.
- **Banks don't offer a "verify this receipt" service.** At best, a business can query *its own* account
  movements (through online-banking scraping or, for a few banks, a conciliation API), and then has to match
  a movement against the receipt **by hand**.
- **Generic OCR is not enough.** Classic OCR returns a blob of text; it does not know which of the many
  numbers on the screen is the reference, which is the amount, whether `01/10/2026` is October 1st or
  January 10th (Venezuela writes dates **day first**), or whether a phone number belongs to the payer or to
  the recipient. Writing and maintaining a hand-made parser per bank does not scale.
- **Screenshots are easy to fake or reuse.** An edited image or a receipt sent twice looks exactly like a
  legitimate one to the human reviewing it.

### The result: manual, error-prone verification

So in practice businesses verify payments **manually**: someone opens the screenshot, reads the reference
and the amount, logs into the bank, and looks for a matching movement. Or they ask the customer to **type**
the reference number themselves, which moves the error to the customer's side.

We measured this in production on a real-money platform in Venezuela (Torneo Mental VE). The #1 support
complaint — about **35% of all conversations** — was *"I paid and it's not showing up / it's stuck as
pending."* The cause was mechanical: users typed the last 6 digits of their *pago móvil* reference by hand,
and the bank-reconciliation backend matched them by suffix (`reference LIKE '%123456'` + date). **One wrong
digit ⇒ no match ⇒ manual review.**

Over 30 days: **3,012 top-ups were auto-approved** while **~517 fell to manual review**; **355** of those
were "reference not found at the bank" errors, and **69 were never resolved, not even by a human**.

---

## How this project solves it

**payment-ocr-service turns the receipt the customer already uploads into structured data that can be
matched automatically against the bank.**

```
  Customer's receipt screenshot                Structured data                    Validation
 ┌──────────────────────────────┐        ┌─────────────────────────┐      ┌──────────────────────────┐
 │  Pago Móvil exitoso          │        │ reference:  "083606"     │      │ Bank scraper / BDV       │
 │  Ref: 0677222083606          │  OCR   │ amount:     742.81 VES   │ ───▶ │ conciliation API looks   │
 │  Monto: Bs. 742,81           │ ─────▶ │ date:       2026-07-28   │      │ up the movement: matched │
 │  Fecha: 28/07/2026           │        │ bank_code:  "0102"       │      │ ⇒ auto-approve           │
 │  Origen: 0102****8335  ...   │        │ origin:     0102****8335 │      │ not found ⇒ manual review│
 └──────────────────────────────┘        └─────────────────────────┘      └──────────────────────────┘
```

Concretely:

1. **No more typing.** The reference is read directly from the image, so the "one wrong digit" class of
   errors disappears. The customer just uploads the screenshot they already have.
2. **Any bank, no per-bank parser.** A Vision LLM reads the receipt the way a human would, guided by a
   Venezuela-specific prompt that encodes the domain rules (origin vs. destination side of the receipt,
   masked accounts, the Ubii wallet, day-first dates…). New layouts usually work without code changes.
3. **Data ready for reconciliation.** The service returns exactly what a bank lookup needs: the reference
   (full and trimmed to the last *N* digits for suffix matching), amount, date, paying bank with its
   **official 4-digit bank code** (`0102`, `0134`, `0191`…), and the payer's account / phone / national ID.
4. **Deterministic guardrails around the LLM.** The model only *reads*; the server *decides*:
   - the reference must match `^\d{N}$` or the response is `legible: false` — the model is told never to
     invent or complete digits;
   - the date is re-parsed on the server from the literal text, **always day-first**, and discarded if it
     is in the future or older than a configurable window (catches day/month swaps);
   - the bank code is derived from a fixed catalog of the 25 active Venezuelan banks, never generated by the
     model, so it can't hallucinate a code.
5. **Safe failure.** If the receipt is unreadable the service answers **422** with `legible: false`, and the
   client falls back to its existing manual flow. If the OCR misreads a digit, the bank lookup simply finds
   no match and the payment goes to manual review — **exactly as before, never worse**.
6. **Reusable across projects.** One service, one place to manage the provider, API keys, prompts and cost,
   shared by every app that needs to accept Venezuelan payments.

---

## What it does — and what it does not

| It does | It does not |
|---|---|
| Read any Venezuelan bank receipt and extract its data | Prove on its own that a payment happened |
| Normalize the data (digits-only reference, ISO date, official bank code) | Talk to banks or move money |
| Flag unreadable receipts so the client can fall back to manual input | Store images or payment data (it is stateless) |
| Give you everything needed to look the payment up at the bank | Detect a doctored screenshot by itself |

**The bank remains the source of truth.** This service removes the manual reading/typing step and feeds a
reconciliation backend (e.g. a bank scraper or the Banco de Venezuela conciliation API) with clean data. An
edited or reused screenshot will still fail the bank lookup (no matching movement, or a reference that was
already used), which is exactly where fraud must be caught.

---

## Architecture

```
Client project (any app that accepts Venezuelan payments)
        │  POST /v1/extract   multipart "file" + x-api-key + ?template=&refDigits=
        ▼
payment-ocr-service (NestJS)
  ├─ ApiKeyGuard ............ x-api-key header, constant-time comparison
  ├─ ImageService ........... sharp: auto-rotate (EXIF), downscale, re-encode to JPEG
  │                           tolerates truncated JPEGs; HEIC/HEVC fallback via heic-convert
  ├─ ExtractService
  │     ├─ OcrProvider (interface) ── GeminiVisionProvider (JSON schema, temperature 0,
  │     │                              per-attempt hard timeout, retries on timeout/429/5xx)
  │     ├─ PromptRegistry ............ prompt per template (ve_pago_movil, generic)
  │     └─ normalize()
  │           ├─ reference trimming + ^\d{N}$ validation  → legible
  │           ├─ venezuela-date.ts ...... day-first parsing + plausibility window
  │           └─ venezuela-banks.ts ..... bank name → official 4-digit code
  └─ Swagger UI at /api/docs
```

### Project layout

```
src/
  main.ts                          bootstrap: helmet, CORS, validation, Swagger; refuses to start without API_KEY
  config/configuration.ts          typed env configuration
  common/guards/api-key.guard.ts   x-api-key auth
  extract/
    extract.controller.ts          GET /health, POST /v1/extract
    extract.service.ts             orchestration + normalization of the model output
    image.service.ts               image normalization (sharp / heic-convert)
    providers/
      ocr-provider.interface.ts    provider-agnostic contract
      gemini.provider.ts           Gemini Vision implementation
    prompt/prompt.registry.ts      prompts per template
    banks/venezuela-banks.ts       official bank catalog + name → code mapper
    dates/venezuela-date.ts        day-first date parser + plausibility check
    dto/                           request/response DTOs
scripts/                           dev tooling: eval harnesses, unit checks, cost from logs
```

### Provider interface

```ts
interface OcrProvider {
  readonly name: string;
  readonly model: string;
  extract(image: Buffer, opts: { template: string; mimeType: string }): Promise<OcrProviderResult>;
}
```

Gemini is the only implementation today. Adding another provider (Claude, OpenAI, an offline Tesseract
fallback…) means implementing this interface and switching the `OCR_PROVIDER` binding in
`extract.module.ts` — clients don't change.

---

## API

Interactive documentation (Swagger UI) is served at **`/api/docs`**.

### `POST /v1/extract`

Extracts structured data from a payment receipt image.

- **Auth:** header `x-api-key: <API_KEY>`
- **Body:** `multipart/form-data` with a single field **`file`** (JPEG, PNG, WebP, GIF, AVIF, HEIC/HEIF —
  the format is detected from the content, not from the declared MIME type). Max size: `MAX_IMAGE_MB`.
- **Query parameters:**

  | Param | Default | Description |
  |---|---|---|
  | `template` | `ve_pago_movil` | Prompt template: `ve_pago_movil` (Venezuelan receipts) or `generic` |
  | `refDigits` | `6` | How many trailing digits of the reference to return in `reference` (4–20) |

- **Responses:**

  | Status | Meaning |
  |---|---|
  | `200` | Receipt read; body is the [output contract](#output-contract) with `legible: true` |
  | `400` | Invalid request, file larger than `MAX_IMAGE_MB`, or image could not be decoded (corrupt file) |
  | `401` | Missing or invalid `x-api-key` |
  | `422` | Receipt unreadable: same body with `legible: false` — fall back to manual input |
  | `503` | OCR provider error (or `GEMINI_API_KEY` not configured) |
  | `504` | OCR provider timed out after all retry attempts |

```bash
curl -X POST "http://localhost:3000/v1/extract?template=ve_pago_movil&refDigits=6" \
  -H "x-api-key: $API_KEY" \
  -F "file=@receipt.jpg"
```

### `GET /health`

```json
{ "status": "ok", "provider": "gemini", "model": "gemini-flash-lite-latest" }
```

---

## Output contract

Normalized and bank-agnostic:

```jsonc
{
  "legible": true,
  "reference": "083606",             // last refDigits digits of full_reference (suffix matching)
  "full_reference": "0677222083606", // full reference / operation number, digits only
  "amount": 742.81,
  "currency": "VES",
  "date": "2026-07-28",              // ISO date, parsed server-side day-first; null if implausible
  "bank": "BDV",                     // payer's bank (the app that issued the receipt), NOT the recipient's
  "bank_code": "0102",               // official 4-digit code derived from bank (fallback: origin_bank)
  "phone": null,                     // DESTINATION phone, if shown
  "origin": "0102****8335",          // who PAID: account or phone as shown (masked), or a name
  "origin_type": "account",          // "account" | "phone" | "name" | null
  "origin_bank": "BANCO DE VENEZUELA", // bank the funds came from, when labeled on the receipt
  "origin_cedula": "V-20923864",     // payer's national ID (never the recipient's)
  "is_ubii": false,                  // true if the payment was made from the Ubii wallet
  "confidence": 0.98,                // model's confidence in the reference (0–1)
  "provider": "gemini",
  "model": "gemini-flash-lite-latest",
  "raw": { /* raw model output, for debugging */ }
}
```

### Field notes

- **`reference` vs `full_reference`.** The model returns the full reference; the server keeps only digits
  and trims the last `refDigits`. `legible` is `true` only if the model marked the receipt as legible **and**
  the trimmed reference matches `^\d{refDigits}$`. When `legible` is `false`, `reference` is `null`.
- **`date`.** Venezuelan receipts write dates as `DD/MM/YYYY`. Models tend to read `01/10/2026` as
  January 10th, so the server ignores the model's own conversion: it asks for the literal text
  (`date_text`) and parses it **day-first** (numeric formats, 2-digit years, and Spanish month names such
  as `1 oct. 2026`). Dates in the future or older than `OCR_DATE_MAX_AGE_DAYS` (Caracas time) become `null` —
  a missing date is better than a wrong one.
- **`bank` vs `origin_bank`.** `bank` is the bank whose app produced the receipt (the payer's bank);
  `origin_bank` is the bank of the funds when the receipt labels it explicitly ("Banco Emisor", "Banco
  Origen"…). For a conciliation `bancoOrigen` field, use `bank_code` directly, or `origin_bank ?? bank`.
- **`bank_code`.** Never requested from the model. It is mapped deterministically from the 25 active banks
  in Venezuela's official catalog, accepting common abbreviations (`BDV`, `BNC`, `BDT`, `BFC`, `BBVA`,
  `Provincial`). `null` if the bank cannot be identified.
- **`origin` / `origin_type`.** A receipt has an origin side (payer) and a destination side (recipient);
  `origin` is only ever the payer. Some banks (e.g. Provincial) show neither the payer's account nor phone,
  only their name: then `origin` is the name and `origin_type` is `"name"`. Map `origin` to a numeric field
  such as `telefonoPagador` **only** when `origin_type === "phone"`.
- **`origin_cedula` / `is_ubii`.** The Ubii wallet "lends" the *pago móvil*, so the origin phone/account it
  shows changes between payments. In that case the payer's national ID (`origin_cedula`) is the stable
  identity anchor.

---

## Getting started

Requirements: **Node.js ≥ 20** and a **Google Gemini API key**.

```bash
npm install
cp .env.example .env
# fill in GEMINI_API_KEY and API_KEY; generate an API_KEY with:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

npm run start:dev      # watch mode
# or
npm run build && npm run start:prod
```

Then open `http://localhost:3000/api/docs`, authorize with your `API_KEY`, and try `POST /v1/extract`.

The service is stateless and scales horizontally. It is meant to be deployed as a container (e.g. on
Railway) with `GET /health` as the healthcheck.

### Scripts

| Command | What it does |
|---|---|
| `npm run start:dev` | Run with hot reload |
| `npm run build` / `npm run start:prod` | Compile and run the production build |
| `npm run lint` / `npm run format` | ESLint (with `--fix`) / Prettier |
| `npm run test:dates` | Unit checks for the day-first date parser (no network) |
| `npm run test:banks` | Unit checks for the bank name → code mapper (no network) |
| `npm run eval` | Field-level evaluation against real receipts (local, see below) |
| `npm run eval:origin` | Origin-detection smoke test against real receipts |
| `npm run eval:add -- <file>` | Register a misread receipt as a regression case |
| `npx ts-node scripts/cost-from-logs.ts <logs.txt>` | Compute real OCR cost from service logs |

---

## Configuration

All configuration comes from environment variables (see `.env.example`).

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `API_KEY` | — | **Required.** Clients must send it as `x-api-key`. The server refuses to start without it |
| `OCR_PROVIDER` | `gemini` | OCR provider (only `gemini` is implemented) |
| `OCR_MODEL` | `gemini-flash-lite-latest` | Model id. Flash-Lite is the cheapest and fastest (~1 s) |
| `GEMINI_API_KEY` | — | Google Gemini API key. Without it `/v1/extract` returns 503 |
| `OCR_TIMEOUT_MS` | `30000` | Hard timeout **per attempt** for the model call |
| `OCR_MAX_ATTEMPTS` | `2` | Total attempts on transient errors (timeout, 429, 5xx). `1` = no retry |
| `OCR_RETRY_BACKOFF_MS` | `400` | Base backoff between retries (grows linearly per attempt) |
| `OCR_THINKING_LEVEL` | — | Only for Gemini 3 models (`low` \| `high`); leave empty for Flash-Lite |
| `OCR_DATE_MAX_AGE_DAYS` | `30` | Receipt dates in the future or older than this become `null`. `0` disables the check |
| `MAX_IMAGE_MB` | `10` | Maximum upload size |
| `IMAGE_MAX_EDGE_PX` | `1500` | Longest image edge after downscaling (fewer tokens, same legibility) |

---

## Evaluation and regression testing

There is no self-learning model here: continuous fine-tuning on payment data is expensive, hard to audit
and prone to silent regressions. Instead, quality improves through a **data loop**: every misread receipt
becomes a regression case, per-field accuracy is measured, and the **prompt**
(`src/extract/prompt/prompt.registry.ts`) is iterated against it.

Real receipts (`bancos/`) and their expected values (`scripts/eval-expected.json`) contain personal data
(names, national IDs, phone numbers), so **both are git-ignored** and live only on the developer's machine.
The scripts themselves are versioned.

Two harnesses, at different depths:

- **`npm run eval:origin`** — versioned smoke test with **no PII**: checks only origin flags
  (`origin_type`, presence of `origin` / `origin_bank`) with expectations hard-coded in the script.
- **`npm run eval`** — **field-level** evaluation: compares reference, amount, date, national ID, `is_ubii`,
  etc. against `scripts/eval-expected.json`, with normalization and tolerances (ID without dots/dashes,
  amount ±0.01). It prints **accuracy per field, worst first**, showing where the prompt needs work.

### Capturing a failed case

1. Save the misread screenshot in `bancos/` (e.g. `bancos/banesco-new.jpeg`).
2. `npm run eval:add -- banesco-new.jpeg` — runs the real extraction and seeds an entry in
   `scripts/eval-expected.json` with today's output, marked `"_verify"`.
3. Open the JSON, **fix the wrong fields by hand** (that is the ground truth) and remove `_verify`.
4. `npm run eval` — the case is now a permanent regression test.

Only the fields you declare are evaluated. The ground truth for `reference` can also be confirmed
downstream: the bank conciliation confirms (or not) the suffix match.

---

## Cost

Each extraction sends one downscaled image plus a prompt (≈2k input tokens) and receives a short JSON
response. With Gemini Flash-Lite that is **a fraction of a US cent per receipt** — a few dollars a month for
thousands of receipts. The deciding factor when choosing a model is **accuracy on Venezuelan receipts**, not
price. Downscaling with `sharp` keeps token usage low regardless of the provider.

Every request logs provider, model, template, latency, legibility and the provider's token usage;
`scripts/cost-from-logs.ts` turns those logs into the actual cost (update the prices in the script to the
provider's current rates).

---

## Security and privacy

- **Mandatory auth.** `POST /v1/extract` requires `x-api-key`, compared in constant time. The server does
  not start without `API_KEY`, so it can never be deployed open by accident.
- **Hardened HTTP.** `helmet` headers and strict DTO validation (unknown query params are rejected).
- **No image logging.** Only metadata is logged (provider, model, latency, legibility, token usage).
- **Stateless.** Images and extracted data are not stored by this service.
- **Third-party processing.** The image is sent to the LLM provider (Google Gemini) for OCR. Make sure this is
  acceptable under your privacy policy.
- **Secrets** live only in environment variables / a secrets manager. Test receipts with real personal data
  are git-ignored.

---

## Integrating it in a client project

The service is a thin dependency: the money path of the client does not change.

1. When the customer selects their receipt, the client (ideally a server-side function, so the API key is
   never exposed to the browser) uploads it to `POST /v1/extract`.
2. **`legible: true`** ⇒ use `reference` (and optionally `amount`, `date`, `bank_code`, `origin`…) to query
   the bank — the customer doesn't type anything. Show a subtle "Receipt read ✓".
3. **`legible: false` or an error** ⇒ show the manual reference input as a safety net, so the customer can
   still complete the payment.
4. Either way, the payment is submitted to the **same** validation flow as before (bank scraper /
   conciliation API). If the lookup fails, it goes to manual review as it always did.

Success metric: the drop in "reference not found at the bank" errors over total payments after rollout.

---

## Roadmap

- [x] `POST /v1/extract` + `GET /health`, API-key auth, image normalization, Swagger
- [x] Gemini Vision provider with structured output, timeouts and retries
- [x] Venezuelan *pago móvil* template: payer origin, national ID, Ubii detection
- [x] Official bank code mapping and day-first date parsing
- [x] Evaluation harnesses and regression-case capture
- [ ] Additional providers (Claude, OpenAI, offline Tesseract fallback) selectable via `OCR_PROVIDER`
- [ ] Rate limiting (NestJS Throttler) and multiple client API keys
- [ ] Dockerfile + Railway deployment config
- [ ] Templates for other countries (e.g. Colombia: Nequi, Bancolombia)
- [ ] Optional audit log of extractions (metadata, tokens, cost, confidence)
