# payment-ocr-service

Microservicio de OCR de comprobantes de pago, **reutilizable** entre proyectos (Node.js + TypeScript). Dada la imagen de un comprobante, devuelve datos de pago **estructurados** (`{ referencia, monto, fecha, banco, … }`) usando un **Vision LLM**, detrás de una API estable y **agnóstica de proveedor**.

> Estado: **plan / diseño**. Este documento es la especificación para construirlo. Hermano de `bank_scraping-main`, `ocr-col`, `lottery-scrapper`.

---

## Contexto y motivación

La queja #1 de soporte de Torneo Mental VE (~35% de las conversaciones) es **"pagué y no se refleja / queda pendiente"**. El mecanismo lo explica: el usuario **tipea a mano los últimos 6 dígitos** de la referencia del pago móvil, y el scraper bancario (`bank_scraping-main`) hace **match por sufijo** (`referencia LIKE '%123456'` + fecha). **Un dígito mal ⇒ no hay match ⇒ `bank_api_error_404` ⇒ revisión manual.**

Evidencia (30 días, prod VE): **3.012 auto-aprobadas** vs **~517 a manual**, de las cuales `bank_api_error_404` = **355** (69 nunca recuperadas ni por un humano). Leer la referencia directo de la **captura que el usuario ya sube** elimina esa clase de error.

En vez de incrustar el OCR en cada proyecto, se crea un **microservicio reutilizable**.

**Por qué un servicio aparte:**
- **Reutilizable** entre proyectos: Torneo Mental **VE** (pago móvil), **CO** (hoy usa un webhook n8n de Forttu), y futuros proyectos/países.
- **Un solo lugar** para gestionar proveedor LLM, claves, prompts, versiones y costo.
- **Agnóstico de proveedor**: cambiar Claude Haiku ↔ Gemini Flash-Lite ↔ Tesseract detrás de un único endpoint, por configuración.
- Ya existe precedente in-house en NestJS/TypeScript (`ocr-col`, hoy Tesseract + parser por-recibo) — este servicio lo generaliza con un proveedor Vision-LLM **sin parser por banco**.

**El scraper bancario sigue siendo la validación autoritativa.** Si el OCR lee mal, el match falla ⇒ cae a manual, **igual que hoy** — nunca peor.

---

## Stack

- **Node.js 20 + TypeScript**, framework **NestJS** (consistente con `ocr-col`; guards, throttler y DI listos). Alternativa ligera: Fastify — se elige NestJS por reutilizar patrón in-house.
- **`sharp`** para reescalar/normalizar la imagen antes de mandarla al LLM (baja tokens/latencia/costo).
- **SDKs**: `@anthropic-ai/sdk` (Claude), `@google/genai` (Gemini). Providers detrás de una interfaz común.
- **Docker** + deploy en **Railway** (igual que `bank_scraping-main`). Stateless, escalable horizontalmente.
- Opcional: **Prisma** para auditar extracciones (como `ocr-col`).

---

## Motor y costo (con volumen real de VE)

VE lleva **3.532 comprobantes en ~19 días** (~186/día ⇒ **~5.600 imágenes/mes** hoy; el proyecto no tiene ni un mes y crece). Cada extracción ≈ **~1.900 tokens de entrada** (imagen ~1.500-1.600 + prompt ~300) y **~150 de salida**:

| Modelo | Precio in/out (por 1M) | Costo/imagen | ~5.600/mes (hoy) | ~20k/mes (crecimiento) |
|---|---|---|---|---|
| Claude Haiku 4.5 (`claude-haiku-4-5`) | $1 / $5 | ~$0,0027 | **~$15/mes** | ~$53/mes |
| Gemini 2.5 Flash-Lite | $0,10 / $0,40 | ~$0,0003 | **~$1,5/mes** | ~$5/mes |
| GPT-4o-mini | $0,15 / $0,60 | ~$0,0004 | **~$2/mes** | ~$7,5/mes |

**El costo es trivial** ($2-15/mes hoy). El criterio de elección es **precisión sobre capturas de bancos VE**, no dinero. El servicio soporta ambos y se elige por config; se recomienda un **bake-off** con 15-20 capturas reales (BDV, Banesco, Mercantil, wallets) antes de fijar el default.

> Nota: Gemini Flash-Lite factura imágenes por *tiles* (suele salir aún más barato); GPT-4o-mini aplica un multiplicador de tokens de imagen más alto (suele salir algo más caro). Reescalar con `sharp` baja el costo en todos.

---

## Arquitectura

```
Proyecto consumidor (Torneo Mental VE/CO, otros)
        │  POST /v1/extract  (imagen + x-api-key + país/template)
        ▼
payment-ocr-service (NestJS)
  ├─ ApiKeyGuard (x-api-key por cliente)  + Throttler (rate limit)
  ├─ ImagePipe: sharp → normaliza/reescala/valida (mime, tamaño)
  ├─ ExtractionService
  │     └─ OcrProvider (interfaz)  ── config OCR_PROVIDER ──▶
  │           ├─ ClaudeVisionProvider   (Haiku 4.5, tool_use/JSON estricto)
  │           ├─ GeminiVisionProvider   (2.5 Flash-Lite, responseSchema)
  │           └─ TesseractProvider      (reusa ocr-col; fallback offline)
  ├─ PromptRegistry: plantilla por `template` (ve_pago_movil, co_nequi, generic)
  └─ (opcional) AuditRepo (Prisma): request meta, tokens, costo, confidence
```

### API

- `POST /v1/extract`
  - **Body**: `multipart/form-data` con `image`, o JSON `{ imageBase64, mimeType }`.
  - **Query/campos**: `template` (`ve_pago_movil` | `co_nequi` | `generic`), `refDigits` (opcional, ej. 6 → recorta el sufijo).
  - **Header**: `x-api-key`.
  - **200**: contrato normalizado (abajo). **422** si `legible=false`. **4xx** auth/validación.
- `GET /health` → `{ status, provider, model }`.

### Contrato de salida (normalizado, agnóstico de banco)

```jsonc
{
  "legible": true,
  "reference": "083606",          // recorte de refDigits (últimos N)
  "full_reference": "0677222083606",
  "amount": 742.81,
  "currency": "VES",              // o COP, etc.
  "date": "2026-07-28",          // ISO; el comprobante se lee DD/MM/YYYY (día primero), parseado en el servidor
  "bank": "BDV",                 // banco del comprobante (la app que lo generó)
  "bank_code": "0102",           // código oficial 4 díg. derivado de bank/origin_bank (o null)
  "phone": null,                 // teléfono DESTINO
  "origin": "0102****8335",      // ORIGEN: cuenta/teléfono, o nombre si origin_type="name"
  "origin_type": "account",      // "account" | "phone" | "name" | null
  "origin_bank": null,           // banco emisor/origen de fondos → bancoOrigen (o null)
  "confidence": 0.98,
  "provider": "claude",
  "model": "claude-haiku-4-5",
  "raw": { /* respuesta cruda del modelo para depurar */ }
}
```

Regla clave: el modelo devuelve la **referencia completa**; el servicio recorta los **últimos N** (`refDigits`) para casar con el match por sufijo del scraper. Validar `^\d{N}$` antes de devolver `legible:true`.

Sobre el origen (para conciliación):
- `origin` es el "quién paga" unificado entre bancos. Bancos como Provincial no muestran cuenta/teléfono de origen, solo el **nombre** del emisor: en ese caso `origin` es el nombre y `origin_type="name"`.
- Distinguir `bank` (banco del comprobante) de `origin_bank` (banco de los fondos). Para el `bancoOrigen` de la conciliación usar `origin_bank ?? bank`. El servicio ya devuelve el código oficial del banco en `bank_code` (derivado de `bank`, con fallback a `origin_bank`), así que el cliente puede usarlo directo en vez de mapear el nombre él mismo.
- Mapear `origin → telefonoPagador` **solo** si `origin_type === "phone"`; nunca meter un `origin` de tipo `"name"` en un campo numérico.

### Interfaz de proveedor

```ts
interface OcrProvider {
  extract(image: Buffer, opts: { template: string; mimeType: string }): Promise<Extraction>;
}
```

`ClaudeVisionProvider` usa salida estructurada (tool_use con schema o JSON estricto) y `sharp` ya normalizó la imagen. `GeminiVisionProvider` usa `responseSchema`. Selección por `OCR_PROVIDER`; se puede A/B por `?provider=`.

> Antes de escribir el llamado a la API de Claude, invocar la skill `claude-api` para confirmar el id de modelo vigente y la forma exacta del request de visión (Messages API, imagen como bloque `image` base64, salida estructurada).

### Prompt (por plantilla)

Prompt genérico "extrae los campos de un comprobante de pago" + variante por país. Ej. VE:

> *"Comprobante de **pago móvil venezolano**. Devuelve referencia/operación completa (dígitos), monto en Bs, fecha, banco emisor. Si no puedes leer la referencia con claridad, `legible:false`."*

Sin parser por banco: el LLM maneja cualquier layout (BDV, Banesco, Mercantil, Provincial, BNC, wallets…).

---

## Configuración (env)

| Var | Descripción |
|---|---|
| `PORT` | Puerto HTTP |
| `OCR_PROVIDER` | `claude` \| `gemini` \| `tesseract` |
| `OCR_MODEL` | id de modelo (ej. `claude-haiku-4-5`) |
| `ANTHROPIC_API_KEY` | clave Claude |
| `GEMINI_API_KEY` | clave Gemini |
| `API_KEYS` | lista de claves de clientes (auth `x-api-key`) |
| `MAX_IMAGE_MB` | tamaño máximo de imagen |
| `IMAGE_MAX_EDGE_PX` | borde largo máximo tras reescalado |
| `THROTTLE_TTL` / `THROTTLE_LIMIT` | rate limit |
| `DATABASE_URL` | opcional (auditoría Prisma) |

---

## Seguridad y operación

- **Auth por `x-api-key`** por cliente (patrón de `ocr-col`), **rate limit** (NestJS Throttler).
- **No loguear imágenes**; sí loguear meta (proveedor, tokens, costo estimado, confidence, latencia).
- Secrets solo en env / secrets manager. CORS restringido a orígenes conocidos.
- Privacidad: la imagen se envía al proveedor del LLM para OCR (mismo modelo de confianza que CO ya usa hoy con el webhook n8n de Forttu).

---

## Relación con servicios existentes

- **`bank_scraping-main`** (FastAPI): valida por scraping — **verdad autoritativa**. No cambia; sigue recibiendo la referencia (ahora leída por OCR en vez de tipeada).
- **`ocr-col`** (NestJS + Tesseract): OCR de Colombia con parser por-recibo. Este servicio lo **generaliza** con proveedor Vision-LLM. Decisión: **(a)** servicio nuevo (elegido) y migrar CO luego, o **(b)** evolucionar `ocr-col`. Se reutilizan `ApiKeyGuard`/Throttler/parsers de `ocr-col` como referencia.
- **Torneo Mental** (Next.js + Supabase): cliente delgado. La edge function sube la imagen a `recharge-proofs`, llama `POST /v1/extract`, toma `reference` y la mete al flujo existente (`enqueue_recharge_validation` → scraper). **El money-path no se toca.**

---

## Integración en Torneo Mental VE (flujo automático, como CO)

- Al **elegir la captura** (rama `bank-automation`/VE), el cliente la sube y llama a la edge function `extract-payment-reference`, que reenvía al microservicio.
- `legible:true` ⇒ se envía **sin tipear** (se prellenan los 6 dígitos internamente); confirmación sutil "Comprobante leído ✓".
- `legible:false`/error ⇒ **red de seguridad**: se revela el input manual de 6 dígitos (para no dejar al usuario sin poder recargar).
- Submit llama al **mismo** `enqueue_recharge_validation` de hoy. Antes de tocar el front, **leer `node_modules/next/dist/docs/`** (regla de AGENTS.md del repo Torneo Mental).

---

## Fases

1. **Scaffold del servicio**: NestJS + TS, `POST /v1/extract`, `GET /health`, `ApiKeyGuard`, Throttler, `ImagePipe` (sharp), `OcrProvider` + `ClaudeVisionProvider` + `GeminiVisionProvider`, PromptRegistry (`ve_pago_movil`), Dockerfile, deploy Railway.
2. **Bake-off de precisión**: harness con 15-20 capturas reales por banco → comparar `reference` (últimos 6) vs verdad conocida (usar `payment_info->bank->referencia` de recargas auto-aprobadas históricas) → fijar `OCR_PROVIDER` default.
3. **Integrar VE**: edge function `extract-payment-reference` (cliente del servicio) + cambio de UX en `recharge-request-dialog.tsx` (automático + fallback). Money-path intacto.
4. **Extender**: CO (reemplazar/complementar Forttu) y futuros proyectos, agregando plantillas.

---

## Verificación (end-to-end)

1. **Servicio aislado**: `docker run` local → `curl -F image=@captura.jpg -H "x-api-key: …" .../v1/extract?template=ve_pago_movil` con 4-5 bancos → confirmar `full_reference` y que los **últimos 6 coinciden** con la referencia real del banco; una imagen ilegible ⇒ `legible:false`.
2. **Cruce contra verdad**: para un par de capturas, verificar el match por sufijo contra data bancaria histórica.
3. **Bake-off**: correr el harness de la fase 2 y comparar Haiku vs Gemini Flash-Lite (precisión, latencia, costo).
4. **Integración VE (local)**: app en local, modo VE, seleccionar captura → "leído ✓" → enviar sin tipear → confirmar que `enqueue_recharge_validation` recibe la referencia correcta y entra a `validating`.
5. **Fallback**: forzar `legible:false` (imagen borrosa) → aparece input manual y el envío a mano sigue funcionando.
6. **Métrica objetivo**: tras desplegar, medir la caída de `bank_api_error_404` sobre el total (query de `payment_info->>'fallback_reason'`).

---

## Evaluación y casos fallidos

No hay un "modelo que aprende solo" (fine-tuning continuo): en pagos eso es caro, difícil de
auditar y propenso a regresiones silenciosas. El equivalente que **sí** mejora resultados es un
ciclo de datos: capturar cada lectura equivocada como caso de regresión, medir precisión por
campo y usar eso para iterar el **prompt** (`prompt.registry.ts`), no para reentrenar.

Las capturas reales (`bancos/`) y sus valores esperados (`scripts/eval-expected.json`) contienen
PII → **ambos están gitignoreados**; viven solo en tu disco. Los scripts sí se versionan.

**Dos harness, distinta profundidad:**

- `npm run eval:origin` — smoke test **versionado, sin PII**: solo flags de origen
  (`origin_type`, presencia de `origin`/`origin_bank`) con esperados hardcodeados en el script.
- `npm run eval` — evaluación **field-level, local**: compara campo por campo (reference, amount,
  date, cédula, `is_ubii`…) contra `scripts/eval-expected.json`, con tolerancias y normalización
  (cédula sin puntos/guiones, amount ±0.01). Imprime **precisión por campo** (peores primero) →
  te dice dónde está flojo el modelo y dónde tocar el prompt.

**Loop de captura de un caso fallido** (cuando ves una lectura mala en producción):

1. Guardá la captura en `bancos/` (ej. `bancos/banesco-nuevo.jpeg`).
2. `npm run eval:add -- banesco-nuevo.jpeg` → corre la extracción real y siembra una entrada en
   `scripts/eval-expected.json` con lo que el modelo leyó hoy, marcada `"_verify"`.
3. Abrí el JSON, **corregí a mano** los campos equivocados (esa es la "verdad") y borrá `_verify`.
4. `npm run eval` → el caso queda como test de regresión permanente.

Solo declarás en el JSON los campos que querés asegurar; los ausentes no se evalúan. La verdad de
`reference` además es verificable río abajo: la conciliación (API BDV) confirma el match por sufijo.

---

## Riesgos

- **Mala lectura del OCR**: acotada — degrada a manual como hoy; el scraper es la red real.
- **Latencia** en el select (~1-3s): mostrar "leyendo…", 1 llamada por archivo (debounce).
- **Dependencia de proveedor externo**: la interfaz `OcrProvider` permite cambiar/fallback (incluye Tesseract offline).
- **Costo**: trivial (ver tabla); reescalado con `sharp` lo minimiza.

---

## Fuera de alcance (por ahora)

- Migrar CO fuera de Forttu (fase posterior).
- Ampliar la ventana de reintentos del scraper (plan anterior, revertido) — complementario, no aquí.
- Persistencia/auditoría con Prisma (opcional; se puede añadir en fase 1.5).
