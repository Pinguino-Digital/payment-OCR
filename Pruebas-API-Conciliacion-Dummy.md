# Pruebas — API Conciliación Dummy (BDV, ambiente CALIDAD/QA)

- **Fecha de las pruebas:** 2026-07-31
- **Fuente:** `Doc- API Conciliación Dummy.pdf` (Banco de Venezuela)
- **Endpoint:** `POST https://bdvconciliacionqa.banvenez.com:444/getMovement/v2`
- **Headers:** `X-API-Key: 96R7T1T5J2134T5YFC2GF15SDFG4BD1Z` · `Content-Type: application/json`
- **Herramienta:** curl (Git Bash) — cada llamada captura cuerpo, código HTTP y tiempo.

> **Conclusión rápida:** ✅ El entorno de prueba **SÍ funciona y es alcanzable desde internet** (no requiere VPN). El API key de prueba del manual **es válido**. Todos los escenarios principales responden. Hay algunas **diferencias menores** entre lo que devuelve el servicio real y lo documentado en el PDF (detalladas abajo).

---

## TEST 1 — Conectividad

**Objetivo:** confirmar si el host QA (`banvenez.com:444`) es alcanzable desde fuera de la red del banco.

| Resultado | Valor |
|---|---|
| HTTP | `200` |
| Tiempo | ~1.02 s (primera conexión, incluye handshake TLS) |
| Estado | ✅ Alcanzable. No requiere VPN ni red interna. |

---

## TEST 2 — Caso feliz (body base del PDF)

**Comando:**
```bash
curl -X POST "https://bdvconciliacionqa.banvenez.com:444/getMovement/v2" \
  -H "X-API-Key: 96R7T1T5J2134T5YFC2GF15SDFG4BD1Z" \
  -H "Content-Type: application/json" \
  -d '{"cedulaPagador":"V27037606","telefonoPagador":"04127141363","telefonoDestino":"04127141363","referencia":"12345678","fechaPago":"2023-02-12","importe":"120.00","bancoOrigen":"0102","reqCed":false}'
```

**Request:**
```json
{"cedulaPagador":"V27037606","telefonoPagador":"04127141363","telefonoDestino":"04127141363","referencia":"12345678","fechaPago":"2023-02-12","importe":"120.00","bancoOrigen":"0102","reqCed":false}
```

**Respuesta (HTTP 200, ~0.45 s):**
```json
{"code":1000,"message":"Monto: 120.00 - estatus : Transaccion realizada","data":{"status":"1000","amount":"120.00","reason":"Transaccion realizada","referencia":"12345678"},"status":200}
```

**¿Coincide con el manual?** ✅ **Sí.** Devuelve `code 1000` con `data` poblado, como el ejemplo de respuesta exitosa. Diferencia cosmética: el servicio real escribe `"estatus :"` (con espacio) y sin tildes (`Transaccion`), mientras el PDF muestra `"estatus:"` y `Transacción`.

---

## TEST 3 — Repetición inmediata (mismo body, dentro de 30 s)

**Objetivo:** el manual dice que reconsultar el mismo pago dentro de 30 s debe devolver *"Pago Móvil procesado exitosamente… ya fue conciliado anteriormente"*.

**Respuesta (HTTP 200, ~0.46 s):**
```json
{"code":1000,"message":"Monto: 120.00 - estatus : Transaccion realizada","data":{"status":"1000","amount":"120.00","reason":"Transaccion realizada","referencia":"12345678"},"status":200}
```

**¿Coincide con el manual?** ⚠️ **No.** El dummy devuelve **de nuevo `code 1000`** (transacción realizada), no el mensaje de "ya conciliado anteriormente". El entorno de prueba **no reproduce la regla de los 30 segundos / doble conciliación**; siempre responde éxito para datos válidos. A tener en cuenta al desarrollar contra QA: no se puede probar ese escenario aquí.

---

## TEST 4 — Datos errados (referencia y cédula inválidas, monto correcto)

**Request:** `referencia:"00000000"`, `cedulaPagador:"V99999999"`, resto igual.

**Respuesta (HTTP 200, ~0.42 s):**
```json
{"code":1010,"message":"No se pudo validar el movimiento : Registro solicitado no existe","data":null,"status":200}
```

**¿Coincide con el manual?** ✅ **Sí.** Exactamente el escenario documentado "Datos errados → Registro solicitado no existe" (`code 1010`, `data:null`).

---

## TEST 5 — Monto/importe errado (resto correcto)

**Request:** igual al caso feliz pero `importe:"999.99"`.

**Respuesta (HTTP 200, ~0.43 s):**
```json
{"code":1010,"message":"El importe no coincide con la operación.","data":null,"status":200}
```

**¿Coincide con el manual?** ⚠️ **Parcial.** El código es el correcto (`1010`, `data:null`), pero el **mensaje difiere**: el servicio real dice `"El importe no coincide con la operación."`, mientras el PDF mostraba `"monto : 120.00 - estatus : Transacción realizada"`. El mensaje real es en realidad **más claro y correcto** que el del manual. **No hay que hacer matching por texto de mensaje: usar siempre `code`.**

---

## TEST 6 — API Key errada

**Request:** body base con `X-API-Key: CLAVE_INVALIDA_123`.

**Respuesta (HTTP 401, ~0.44 s):**
```json
{"code":1010,"message":"Cliente no afiliado al producto","data":null,"status":401}
```

**¿Coincide con el manual?** ⚠️ **Casi.** El mensaje coincide (`"Cliente no afiliado al producto"`), pero el **HTTP real es `401`** (y el campo `status` interno también `401`), mientras el PDF documentaba `status: 200`. **Importante para la integración:** manejar `401` como "credenciales inválidas / no autorizado", no como un 200.

---

## TEST 7 — reqCed = true (validación de cédula BDV–BDV)

**Request:** body base pero `reqCed:true`.

**Respuesta (HTTP 200, ~0.39 s):**
```json
{"code":1010,"message":"No se pudo validar el movimiento : Registro solicitado no existe","data":null,"status":200}
```

**¿Coincide con el manual?** ✅ **Coherente.** Con `reqCed:false` los mismos datos concilian (TEST 2), pero al activar `reqCed:true` la validación adicional de cédula se aplica y **falla** contra el dummy → `1010 Registro solicitado no existe`. Confirma que el flag `reqCed` **sí cambia el comportamiento** del servicio. (Para probar un caso `reqCed:true` exitoso harían falta datos de cédula que el dummy reconozca).

---

## TEST 8 — Robustez (fuera de lo documentado, informativo)

### 8a — Campo faltante (sin `referencia`)
**Respuesta (HTTP 200):**
```json
{"code":1010,"message":"No se pudo validar el movimiento : Registro solicitado no existe","data":null,"status":200}
```
**Observación:** no rompe; trata el campo faltante como no-coincidencia (`1010`).

### 8b — JSON malformado
**Request:** `{"cedulaPagador":"V27037606",,,}`

**Respuesta (HTTP 400):**
```json
{"timestamp":"2026-07-31T20:37:32.127+00:00","path":"/getMovement/v2","status":400,"error":"Bad Request","requestId":"58bee5b9-1334532"}
```
**Observación:** JSON inválido → `HTTP 400 Bad Request` con formato de error tipo Spring Boot (distinto del envelope `{code,message,data,status}`). La integración debe contemplar este formato alterno para errores de parseo.

---

## Resumen y recomendaciones

### ¿El API de prueba funciona?
**Sí.** Responde de forma rápida y consistente (~0.4–0.5 s por llamada), es **accesible desde internet** (no necesita VPN) y el **API key del manual es válido**.

### ¿Qué da y qué no da?

| Escenario | ¿Funciona? | Nota |
|---|---|---|
| Conciliación exitosa (`1000`) | ✅ | Igual al manual (texto sin tildes) |
| Datos errados → `1010` no existe | ✅ | Idéntico al manual |
| Monto errado → `1010` | ✅ | Mensaje distinto (mejor): "El importe no coincide con la operación." |
| API key errada | ✅ | Mensaje OK pero **HTTP 401**, no 200 |
| Flag `reqCed:true` | ✅ | Cambia el comportamiento; el dummy no valida el ejemplo |
| Campo faltante | ✅ | Se maneja como `1010` |
| JSON malformado | ✅ | **HTTP 400** con formato de error distinto |
| "Ya conciliado" / regla de 30 s | ❌ | **No reproducible en el dummy**: siempre devuelve `1000` |

### Diferencias clave vs. el PDF (a tener en cuenta al integrar)
1. **No confiar en el texto de `message`** — varía respecto al manual. Ramificar la lógica por **`code`** (`1000` / `1010`) y por el **HTTP status**.
2. **HTTP status importa:** éxito y errores de negocio → `200`; API key inválida → `401`; JSON inválido → `400` (con envelope diferente).
3. El escenario **"pago ya conciliado anteriormente" no se puede probar en QA** (el dummy no lo simula).
4. El dummy siempre concilia datos válidos → sirve para el *happy path* y para validar formato de request/response, no para probar idempotencia/duplicados.

### Recomendación para el servicio OCR (`payment-ocr-service`)
- El API **sí sirve** como backend de conciliación tras el OCR: el flujo natural es *OCR extrae → mapea a los 8 campos → POST a `/getMovement/v2` → interpreta `code`*.
- Al integrar, mapear: `1000` = conciliado; `1010` = no conciliado (mostrar el `message` real al usuario); `HTTP 401` = revisar API key; `HTTP 400` = error de formato en el request.
- Mover el endpoint y el API key a variables de entorno (no hardcodear); el API key actual es la de QA del manual.
- Para producción se necesitará la URL/host productivo y un API key propio (el actual es de calidad/dummy).
