# WhatsApp Personal Developer Assistant

Asistente personal de WhatsApp para un desarrollador de software. Actúa como filtro inteligente de contactos: detecta oportunidades laborales, proyectos, solicitudes de soporte técnico y asuntos personales **antes** de que lleguen al propietario, usando [Baileys](https://github.com/WhiskeySockets/Baileys) sobre Node.js.

Esta versión usa **únicamente** reglas y palabras clave (sin IA) y persistencia en archivos JSON, pero está diseñada para escalar hacia IA real y bases de datos relacionales sin reescribir la arquitectura.

---

## Tabla de contenido

1. [Arquitectura](#arquitectura)
2. [Flujo funcional](#flujo-funcional)
3. [Instalación](#instalación)
4. [Configuración (.env)](#configuración-env)
5. [Ejecución](#ejecución)
6. [Menú interactivo y fallback de texto](#menú-interactivo-y-fallback-de-texto)
7. [Máquina de estados](#máquina-de-estados)
8. [Modo humano](#modo-humano)
9. [Captura estructurada de leads](#captura-estructurada-de-leads)
10. [Resumen diario](#resumen-diario)
11. [Robustez: locking JSON y reconexión con backoff](#robustez-locking-json-y-reconexión-con-backoff)
12. [Cómo agregar IA en el futuro](#cómo-agregar-ia-en-el-futuro)
13. [Cómo migrar a SQLite / PostgreSQL](#cómo-migrar-a-sqlite--postgresql)
14. [Estructura de carpetas](#estructura-de-carpetas)

---

## Arquitectura

El proyecto sigue una arquitectura en capas, pensada para que cada pieza se pueda sustituir de forma aislada:

```
bot/            -> Integración con Baileys (socket, conexión, recepción de mensajes)
services/       -> Lógica de negocio (contactos, conversación, intenciones, menús, IA futura)
templates/      -> Texto y payloads de respuesta, reutilizables y desacoplados de la lógica
utils/          -> Funciones puras (normalización de texto, fechas, teléfonos, archivos, logging)
config/         -> Carga y validación de variables de entorno
data/           -> Persistencia JSON (contactos, contactos desconocidos, conversaciones)
auth/           -> Credenciales de sesión de WhatsApp (generadas por Baileys, no editar a mano)
```

**Por qué esta separación:**

- `bot/` solo sabe hablar con Baileys. No contiene reglas de negocio: recibe un evento, lo normaliza (filtra grupos/canales/estados/mensajes propios/vacíos, extrae teléfono/nombre/texto/fecha) y delega a `services/responseService.js`.
- `services/responseService.js` es el orquestador: decide qué hacer según si el contacto es conocido, en qué estado está su conversación y qué intención se detectó. No sabe nada de Baileys ni de cómo se construye el texto de las respuestas.
- `services/intentService.js` es el "cerebro" de clasificación. Hoy es 100% reglas; el día que se agregue IA, esto es el único lugar que cambia (o se complementa, ver más abajo).
- `templates/` nunca contiene lógica, solo construye strings u objetos de mensaje. Esto permite cambiar el copy sin tocar lógica, y reusar las mismas plantillas desde distintos flujos.
- `services/interactiveMenuService.js` es la única pieza que sabe que existen "menús interactivos" vs "fallback de texto". El resto del sistema solo pide `sendHybridMenu(sock, jid, 'main')` y no le importa cuál de los dos modos terminó usándose.

---

## Flujo funcional

```
Mensaje entrante (Baileys)
        ↓
messageHandler.js
   - ignora grupos, canales, estados, mensajes propios y vacíos
   - extrae: número, nombre, texto, fecha/hora
        ↓
responseService.handleIncomingMessage()
        ↓
   ¿Modo humano activo para este número?
        → sí: se guarda en historial, no se responde automáticamente
        → no: continúa
        ↓
   ¿Contacto conocido?
        ├── No → se registra en unknownContacts.json y contacts.json
        │        ↓
        │   ¿Conversación en estado NEW_CONTACT?
        │        → sí: enviar menú híbrido (intenta interactivo, si falla usa texto)
        │        → no: procesar intención de la respuesta
        │
        └── Sí → ¿Conversación en estado NEW_CONTACT? (por ejemplo, conocido que
                  nunca había escrito) → enviar menú híbrido
                  → si no, procesar intención directamente (sin mostrar menú)
        ↓
intentService.detectIntent()
   - prioriza la respuesta de menú interactivo (rowId) si existe
   - si no, analiza el texto: número (1-5), palabra clave, o nombre de opción
        ↓
   Según intención detectada:
   - WORK      → estado WORK_LEAD     → responde con CV/GitHub/LinkedIn y pide detalles
   - PROJECT   → estado PROJECT_LEAD  → pide descripción/tecnologías/fecha/presupuesto
   - SUPPORT   → estado TECH_SUPPORT  → pide SO/tecnología/error/pasos
   - PERSONAL  → estado PERSONAL      → pide nombre/motivo
   - OTHER     → estado OTHER         → pide descripción breve
   - HUMAN     → estado HUMAN_MODE    → avisa que se conectará con una persona
   - UNKNOWN / GREETING → reenvía el menú híbrido
```

Todo el historial de mensajes (entrantes y salientes) se guarda en `data/conversations.json`, junto con el estado actual de cada conversación.

---

## Instalación

Requisitos: Node.js 20+ y `pnpm`.

```bash
# Instalar pnpm globalmente si no lo tienes
npm install -g pnpm

# Clonar/entrar al proyecto
cd whatsapp-personal-assistant

# Instalar dependencias
pnpm install

# Crear tu archivo de configuración local
cp .env.example .env
```

Edita `.env` con tus datos reales (nombre, enlaces de CV/GitHub/LinkedIn, etc.).

---

## Configuración (.env)

| Variable | Descripción |
|---|---|
| `OWNER_NAME` | Nombre del propietario, usado en los mensajes del bot |
| `CV_URL`, `GITHUB_URL`, `LINKEDIN_URL` | Enlaces enviados en el flujo de Trabajo/Reclutamiento |
| `AUTH_FOLDER` | Carpeta donde Baileys guarda la sesión (`auth/` por defecto) |
| `LOG_LEVEL` | Nivel de log de Pino (`info`, `debug`, etc.) |
| `HUMAN_MODE_MINUTES` | Minutos que el bot permanece en silencio tras una respuesta manual |
| `OWNER_PHONE` | Número del propietario (sin `+`) destinatario del resumen diario. Si está vacío, se usa el JID propio del bot |
| `DAILY_SUMMARY_HOUR` | Hora local (0–23) en la que se envía el resumen diario. `-1` para deshabilitar |
| `CONTACTS_FILE`, `UNKNOWN_CONTACTS_FILE`, `CONVERSATIONS_FILE` | Rutas de los archivos JSON de persistencia |
| `ENABLE_INTERACTIVE_MENU` | `true`/`false`, habilita o deshabilita el intento de menú interactivo |
| `AI_PROVIDER`, `OPENAI_API_KEY`, `AZURE_OPENAI_KEY`, `AZURE_OPENAI_ENDPOINT`, `GEMINI_API_KEY`, `OLLAMA_BASE_URL` | Reservadas para integraciones de IA futuras, no usadas en esta versión |

---

## Ejecución

```bash
pnpm start
```

1. Se mostrará un código QR en la terminal.
2. Escanéalo desde WhatsApp (Dispositivos vinculados → Vincular un dispositivo).
3. La sesión se guarda en `auth/`, por lo que no necesitarás escanear el QR de nuevo salvo que cierres sesión manualmente.
4. El bot se reconecta automáticamente ante caídas de red. Si el log indica "Sesión cerrada (logout)", borra la carpeta `auth/` y vuelve a ejecutar `pnpm start` para generar un nuevo QR.

Para desarrollo con reinicio automático ante cambios:

```bash
pnpm dev
```

---

## Menú interactivo y fallback de texto

El sistema implementa un **menú híbrido** mediante `src/services/interactiveMenuService.js`:

1. **Intento interactivo**: se construye un mensaje de tipo lista (clickeable) desde `src/templates/interactiveMenuTemplates.js` y se envía con `sock.sendMessage()`. Cada opción tiene un `rowId` estable (ej. `menu_main_1`).
2. **Detección de fallo**: si `ENABLE_INTERACTIVE_MENU=false`, o si `sock.sendMessage()` lanza una excepción (el cliente no soporta listas, error de red, etc.), el servicio lo captura y registra el motivo con Pino.
3. **Fallback automático**: en caso de fallo, se envía inmediatamente el menú en texto plano definido en `src/templates/menuTemplates.js` (la tabla con las 5 opciones).
4. **Procesamiento de la respuesta**: cuando el usuario responde,
   - si la respuesta es una selección de lista (`listResponseMessage`) o de botones (`buttonsResponseMessage`/`templateButtonReplyMessage`), `interactiveMenuService.extractInteractiveRowId()` obtiene el `rowId` directamente.
   - si la respuesta es texto plano (número, palabra clave o nombre de la opción), `intentService.detectIntentFromText()` la interpreta.
   - `intentService.detectIntent()` prioriza la respuesta interactiva, y cae a texto si no hay una.

Esto garantiza que el bot **nunca depende exclusivamente** de que el menú interactivo funcione: cualquier dispositivo, versión de WhatsApp o cliente puede seguir usando el bot respondiendo con texto.

---

## Máquina de estados

Cada conversación (identificada por número de teléfono) tiene un estado persistido en `data/conversations.json`:

- `NEW_CONTACT` — contacto recién creado, aún no se le mostró el menú.
- `WAITING_REASON` — se envió el menú, se espera que elija una opción.
- `WORK_LEAD` — eligió Trabajo/Reclutamiento, se le pidió empresa/modalidad/salario/stack.
- `PROJECT_LEAD` — eligió Proyecto/Cotización, se le pidió descripción/tecnologías/fecha/presupuesto.
- `TECH_SUPPORT` — eligió Soporte Técnico, se le pidió SO/tecnología/error/pasos.
- `PERSONAL` — eligió Asunto Personal, se le pidió nombre/motivo.
- `OTHER` — eligió Otro, se le pidió una descripción breve.
- `HUMAN_MODE` — se detectó intención de hablar con una persona; las respuestas automáticas se suspenden.

La transición de estados vive en `src/services/conversationService.js` (estado) y `src/services/responseService.js` (decide a qué estado pasar según la intención detectada).

---

## Modo humano

Implementado en `src/services/humanModeService.js`. Su propósito: si el propietario responde manualmente a un contacto desde su propio WhatsApp, el bot debe quedarse en silencio para ese número durante `HUMAN_MODE_MINUTES` (30 por defecto), evitando respuestas automáticas duplicadas o contradictorias.

El modo humano se activa de dos formas:

1. **Automática (recomendada)**: cuando el propietario responde manualmente a un contacto desde otro dispositivo vinculado, Baileys emite un evento `messages.upsert` con `key.fromMe = true`. `messageHandler.js` distingue ese mensaje del eco del propio bot consultando `botSentTracker`: si el ID *no* fue enviado por el bot, sabe que es una respuesta manual y llama a `humanModeService.activateHumanMode(phone)`.
2. **Explícita**: cuando el contacto escribe "humano" / "hablar con una persona", `intentService` devuelve la intención `HUMAN` y se pasa a estado `HUMAN_MODE`.

En ambos casos, durante los siguientes `HUMAN_MODE_MINUTES` minutos el bot guarda los mensajes en el historial pero no responde automáticamente a ese contacto.

---

## Captura estructurada de leads

Cuando una conversación está en estado `WORK_LEAD`, `PROJECT_LEAD` o `TECH_SUPPORT`, los mensajes entrantes pasan por `src/services/leadCaptureService.js` antes de la respuesta. Este servicio extrae con regex/heurísticas datos relevantes y los guarda en el campo `leadData` del contacto en `data/contacts.json`:

- **WORK_LEAD**: modalidad (remoto/híbrido/presencial), salario (USD/MXN/EUR, formato "80k"), stack tecnológico mencionado.
- **PROJECT_LEAD**: presupuesto, stack, fecha límite (incluye palabras como "urgente"/"asap").
- **TECH_SUPPORT**: tecnología/lenguaje utilizado.

Ejemplo de `leadData` resultante:

```json
{
  "phone": "5215551111111",
  "name": "Recruiter ACME",
  "leadData": {
    "modality": "remoto",
    "salary": "USD 80k",
    "stack": ["node", "react", "postgres"],
    "category": "WORK_LEAD",
    "updatedAt": "..."
  }
}
```

Esto permite, en el futuro, exportar leads a CSV, ordenarlos por presupuesto/salario, o alimentarlos a un dashboard sin volver a parsear los mensajes originales.

---

## Resumen diario

A la hora configurada en `DAILY_SUMMARY_HOUR` (por defecto 21:00 local), `src/services/summaryService.js` envía un resumen al propietario con:

- Total de contactos nuevos del día.
- Total de conversaciones activas del día.
- Desglose por categoría (Trabajo, Proyecto, Soporte, Personal, Otro, Modo humano).
- Por cada contacto del bucket, sus datos estructurados (modalidad, salario, stack, deadline, etc.).

El resumen se envía al número configurado en `OWNER_PHONE`, o si está vacío, al propio JID del bot (`sock.user.id`). Si `DAILY_SUMMARY_HOUR=-1` el resumen queda deshabilitado. Si no hay actividad relevante del día, el envío se omite silenciosamente.

---

## Robustez: locking JSON y reconexión con backoff

- **Locking por archivo**: `src/utils/mutex.js` implementa un mutex async por clave; `fileUtils.js` lo usa para serializar lecturas/escrituras del mismo JSON, y los servicios (`contactService`, `conversationService`) lo usan a nivel de operación de negocio para evitar pisar cambios cuando llegan dos mensajes simultáneos del mismo contacto.
- **Reconexión con backoff exponencial**: `connectionHandler.js` calcula el siguiente delay como `min(60s, 1s * 2^n)` + jitter aleatorio, e incrementa `n` en cada caída. Al abrirse la conexión correctamente, el contador se resetea a 0.

---

## Cómo agregar IA en el futuro

`src/services/aiService.js` es un placeholder intencional: hoy solo expone `isAiEnabled()`, `classifyIntent()` y `generateReply()`, que no hacen nada (devuelven `null`).

Para integrar IA sin romper la arquitectura actual:

1. Implementa la llamada real al proveedor elegido (Ollama, OpenAI, Azure OpenAI o Gemini) dentro de `classifyIntent()` / `generateReply()`, usando las variables de entorno ya reservadas en `.env.example` (`AI_PROVIDER`, `OPENAI_API_KEY`, etc.).
2. En `src/services/intentService.js`, usa la IA como **capa complementaria**, no como reemplazo: por ejemplo, solo invoca `aiService.classifyIntent()` cuando `detectIntentFromText()` devuelva `UNKNOWN`, y solo confía en el resultado de la IA si supera cierto umbral de confianza.
3. En `src/services/responseService.js`, podrías usar `aiService.generateReply()` para generar una respuesta personalizada según el historial (`conversationService.getConversation()` ya expone `history`), en lugar de las plantillas estáticas, sin tocar la máquina de estados.

Esto mantiene el flujo basado en reglas como base confiable, y la IA como una mejora opcional y aislada.

---

## Cómo migrar a SQLite / PostgreSQL

La persistencia actual vive completamente detrás de tres módulos:

- `src/services/contactService.js` (contactos conocidos y desconocidos)
- `src/services/conversationService.js` (estado y historial de conversación)
- `src/utils/fileUtils.js` (lectura/escritura de JSON)

Para migrar:

1. Crea un nuevo módulo de acceso a datos (por ejemplo `src/services/db/sqliteClient.js` o `src/services/db/postgresClient.js`) que exponga las mismas funciones async que hoy usan `readJson`/`writeJson`: `getContact`, `addKnownContact`, `getConversation`, `setState`, `appendHistory`, etc.
2. Sustituye las llamadas a `readJson`/`writeJson` dentro de `contactService.js` y `conversationService.js` por llamadas SQL equivalentes (`SELECT ... WHERE phone = ?`, `INSERT INTO contacts ...`, `UPDATE conversations SET state = ...`).
3. No es necesario tocar `responseService.js`, `intentService.js`, `interactiveMenuService.js` ni la capa `bot/`: todos consumen los servicios por su contrato (nombres de función y forma de los objetos retornados), no por cómo están implementados.
4. Para PostgreSQL/Azure SQL, se recomienda introducir un pool de conexiones (`pg` o `mssql`) inicializado una sola vez en `src/config/`, y exponerlo a los servicios de datos de la misma forma en que hoy se expone `env`.

Esta separación es la razón por la que `contactService.js` y `conversationService.js` no reciben nunca un objeto `sock` ni saben nada de Baileys: son una capa de datos pura.

---

## Estructura de carpetas

```
whatsapp-personal-assistant/
│
├── package.json
├── pnpm-lock.yaml
├── .env.example
├── .gitignore
├── README.md
│
├── auth/                          # Sesión de WhatsApp (generada por Baileys)
│
├── data/
│   ├── contacts.json
│   ├── unknownContacts.json
│   └── conversations.json
│
└── src/
    ├── index.js
    │
    ├── config/
    │   └── env.js
    │
    ├── bot/
    │   ├── whatsappClient.js
    │   ├── connectionHandler.js
    │   ├── messageHandler.js
    │   └── sendMessage.js
    │
    ├── services/
    │   ├── contactService.js
    │   ├── conversationService.js
    │   ├── intentService.js
    │   ├── responseService.js
    │   ├── interactiveMenuService.js
    │   ├── humanModeService.js
    │   ├── leadCaptureService.js
    │   ├── summaryService.js
    │   ├── botSentTracker.js
    │   └── aiService.js
    │
    ├── templates/
    │   ├── menuTemplates.js
    │   ├── interactiveMenuTemplates.js
    │   ├── workTemplates.js
    │   └── supportTemplates.js
    │
    └── utils/
        ├── logger.js
        ├── normalizeText.js
        ├── phoneUtils.js
        ├── fileUtils.js
        ├── mutex.js
        └── dateUtils.js
```
