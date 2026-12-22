# Asistente personal de WhatsApp

Bot que atiende por ti a quien te escribe por WhatsApp. Pregunta qué necesita la persona, reúne los datos y te avisa para que respondas tú.

- Atiende vacantes, proyectos, soporte técnico y asuntos personales.
- Funciona con reglas y palabras clave, sin IA.
- Se queda callado cuando tú contestas a mano.
- Ignora grupos, estados y canales.

Está hecho con Node.js y [Baileys](https://github.com/WhiskeySockets/Baileys), una biblioteca **no oficial**: WhatsApp podría limitar o bloquear el número. No lo uses para mensajes masivos.

> **Estado:** probado con mensajes simulados. Falta comprobar los botones y una conversación completa con teléfonos reales, y el despliegue en Azure.

## Contenido

1. [Ejemplo de conversación](#ejemplo-de-conversación)
2. [Instalar y arrancar](#instalar-y-arrancar)
3. [Configuración](#configuración)
4. [Uso diario](#uso-diario)
5. [Problemas comunes](#problemas-comunes)
6. [Desplegar en Azure](#desplegar-en-azure)
7. [Para desarrolladores](#para-desarrolladores)

Respaldos, recuperación y detalles de los datos: [docs/MANTENIMIENTO.md](docs/MANTENIMIENTO.md).

---

## Ejemplo de conversación

> **Ana:** Hola
>
> **Bot:** Hola, Ana 👋 Soy el asistente virtual de **Gustavo**. […] ¿En qué te puedo ayudar?
> `Vacante` `Proyecto` `Soporte` `Personal` `Hablar con Gustavo`
>
> **Ana:** *toca* `Proyecto`
>
> **Bot:** Paso 1 de 4. ¿Qué necesitas?
> `Sitio web` `Aplicación` `Automatización` `Otro`
>
> *… descripción, plazo y presupuesto …*
>
> **Bot:** Esto es lo que anoté: […] ¿Es correcto?
> `Confirmar` `Corregir`
>
> **Ana:** *toca* `Confirmar`
>
> **Bot:** ¡Listo! Registré tu solicitud (proyecto). Gustavo la revisará y te responderá personalmente.

En ese momento recibes un aviso con el resumen y un enlace para abrir el chat de Ana.

---

## Instalar y arrancar

Necesitas [Node.js](https://nodejs.org) 22.18 o superior (se recomienda 24) y pnpm 11. Con pnpm 9 la instalación falla.

**1. Instala pnpm y descarga el proyecto**

```bash
npm install -g pnpm@11
git clone https://github.com/GusLV12/wp-bot.git
cd wp-bot
pnpm install
```

**2. Crea tu configuración**

```bash
cp .env.example .env
```

Edita `.env`. Antes de encender el bot, llena al menos `OWNER_NAME`; consulta [Configuración](#configuración). Para que el bot no les responda a tus conocidos, agrega también [tu agenda](#no-responder-a-tus-contactos-guardados).

**3. Crea los archivos de datos** (solo la primera vez)

```bash
pnpm init-data --new
```

Si ya tenías datos de una versión anterior, consulta [Inicialización de datos](docs/MANTENIMIENTO.md#inicialización-de-datos).

**4. Arranca el bot**

```bash
pnpm start
```

**5. Vincula tu WhatsApp**

En el teléfono abre **Dispositivos vinculados → Vincular un dispositivo** y escanea el QR de la terminal. Solo se hace una vez. No compartas el QR: da acceso a tu cuenta.

Para comprobar que funciona, escribe `estado` en tu propio chat ("Mensaje a ti mismo"). Detén el bot con `Ctrl+C`.

> Si las dependencias ya están instaladas, puedes arrancar sin pnpm: `node src/index.js`.

---

## Configuración

Todo se configura en `.env`. Reinicia el bot después de cambiarlo.

### Lo que conviene llenar

| Variable | Para qué sirve | Ejemplo |
|---|---|---|
| `OWNER_NAME` | Tu nombre en los mensajes | `Gustavo` |
| `IGNORED_CONTACTS` | Números sueltos a los que el bot nunca responde. Para toda tu agenda, usa [`contactos.vcf`](#no-responder-a-tus-contactos-guardados) | `5215512345678,5215587654321` |
| `OWNER_PHONE` | Otro número tuyo para recibir avisos y enviar comandos. Vacío: se usa el chat contigo mismo, donde WhatsApp puede no notificar | `5215511112222` |
| `CV_URL`, `GITHUB_URL`, `LINKEDIN_URL` | Enlaces para quien ofrece una vacante. Se omiten si están vacíos o tienen el valor de ejemplo | `https://…` |
| `ENABLE_INTERACTIVE_MENU` | `true`: botones. `false` (predeterminado): solo texto numerado | `true` |
| `BUSINESS_HOURS` | Horario en que contestas. Vacío: sin aviso | `9-18` o `9:30-19:00` |
| `BUSINESS_DAYS` | Días de ese horario: 1 = lunes, 7 = domingo | `1-5` |
| `HUMAN_MODE_MINUTES` | Minutos de silencio cuando contestas tú (30) | `30` |
| `MESSAGE_GROUP_SECONDS` | Segundos que espera por si la persona sigue escribiendo (4). `0`: responde a cada mensaje | `4` |
| `DAILY_SUMMARY_HOUR` | Hora del resumen diario (21). `-1` lo desactiva | `21` |

Escribe los teléfonos con código de país y sin `+`. En México se aceptan 52 y 521.

<details>
<summary><strong>Variables avanzadas</strong> (normalmente no hay que tocarlas)</summary>

| Variable | Descripción |
|---|---|
| `LOG_LEVEL` | Detalle de los logs: `info`, `debug`, etc. |
| `PORT` | Puerto del servidor de estado (3000) |
| `TZ` | Zona horaria del resumen y del horario; por defecto, la del sistema |
| `AUTH_FOLDER` | Carpeta de la sesión de WhatsApp (`auth`) |
| `CONTACTS_FILE`, `UNKNOWN_CONTACTS_FILE`, `CONVERSATIONS_FILE` | Rutas de contactos y conversaciones |
| `IDENTITIES_FILE` | Relación entre teléfonos y códigos internos de WhatsApp (LID) |
| `BOT_SENT_FILE` | Identificadores de los mensajes enviados por el bot |
| `SAVED_CONTACTS_FILE` | Agenda exportada (`.vcf`). Vacío: `contactos.vcf` junto a los datos |
| `BOT_CONTROL_FILE` | Estado de la pausa general |
| `DATASET_POINTER_FILE`, `INIT_MARKER_FILE`, `INSTANCE_LOCK_FILE` | Referencia a los datos activos, marcador de inicialización y bloqueo |
| `CONVERSATIONS_WARNING_BYTES` | Tamaño del archivo de conversaciones que genera un aviso (64 MiB) |
| `BOT_SENT_WARNING_COUNT` | Cantidad aproximada de identificadores que genera un aviso (100000) |
| `BOT_SENT_SHARD_CACHE_BYTES` | Tamaño desde el que una partición se lee sin cargarla completa (4 MiB) |
| `AI_PROVIDER`, `OPENAI_API_KEY`, `AZURE_OPENAI_KEY`, `AZURE_OPENAI_ENDPOINT`, `GEMINI_API_KEY`, `OLLAMA_BASE_URL` | Reservadas para IA; hoy no se usan |

Los archivos sin ruta propia se guardan junto a `CONVERSATIONS_FILE`.

</details>

---

## Uso diario

### Comandos desde tu WhatsApp

Escríbelos en tu propio chat o desde `OWNER_PHONE`. Cualquier otro texto se ignora, así que puedes seguir usando ese chat para notas.

| Comando | Qué hace |
|---|---|
| `pendientes` | Muestra a quién no has contestado |
| `listo 2` | Quita el número 2 de la última lista mostrada |
| `pausar` | Deja de responder a todos |
| `activar` | Vuelve a responder |
| `estado` | Dice si está activo y cuántos pendientes hay |
| `probar` | Empieza una [prueba](#probar-el-bot-tú-mismo) |
| `ayuda` | Muestra los comandos |

La pausa se conserva aunque reinicies el bot. Mientras dura, los mensajes se guardan y quien escribe queda como pendiente.

### Probar el bot tú mismo

Escribe `probar` en tu propio chat. Desde ese momento el bot te trata como a alguien que te escribe por primera vez, aunque esté en pausa:

1. Escribe `Hola` y sigue la conversación con números, texto, botones o imágenes.
2. `contestar` simula que tú le respondes a esa persona.
3. `probar` empieza de cero.
4. `terminar` sale y borra los datos de la prueba.

La prueba termina sola tras 30 minutos sin uso. Para que nadie más reciba respuestas mientras pruebas, escribe antes `pausar`. En ese chat todos los mensajes son tuyos, así que WhatsApp puede no dejarte tocar los botones: responde con el número.

### Cuándo se calla el bot

- **Contestas tú a alguien:** no le responde durante `HUMAN_MODE_MINUTES`.
- **Alguien pide hablar contigo:** te avisa y guarda el mismo silencio con esa persona.
- **Escribes `pausar`:** no responde a nadie hasta que escribas `activar`.
- **La persona está en tu agenda o en `IGNORED_CONTACTS`:** no le responde ni guarda sus mensajes.

### No responder a tus contactos guardados

WhatsApp solo le comparte al bot una parte de tus contactos, así que la agenda se le da en un archivo:

1. En tu teléfono, exporta los contactos como vCard (`.vcf`). En Android: Contactos → Exportar. También sirve [contacts.google.com](https://contacts.google.com) → Exportar → vCard.
2. Guarda el archivo como `data/contactos.vcf`.
3. Escribe `estado` en tu propio chat: dirá a cuántos números no responde.

No hace falta reiniciar. Cuando guardes a alguien nuevo, vuelve a exportar y reemplaza el archivo. Sin él, el bot les responde a todos. El archivo queda fuera de Git.

### Avisos y pendientes

Recibes un aviso cuando alguien confirma una solicitud o pide hablar contigo. Esa persona queda en `pendientes` hasta que le contestas.

El bot solo ve tu respuesta si está encendido. Si contestaste con el bot apagado, usa `listo` y el número.

### Resumen diario

A la hora de `DAILY_SUMMARY_HOUR` recibes los contactos nuevos, las conversaciones del día por tema y a quienes llevan más de 24 horas sin respuesta. Si no hay nada que contar, no se envía. Tampoco se envía si el bot está desconectado a esa hora.

### Qué puede hacer la persona que escribe

- Tocar un botón, o responder con el número o el nombre de la opción.
- Escribir `menú`, `inicio`, `volver` o `cancelar` para empezar de nuevo.
- Agregar una nota antes de confirmar, o tocar **Corregir** para repetir las preguntas.
- Enviar imágenes, audios o documentos: el bot los anota y pide seguir por escrito. No los descarga; quedan en el chat.

Si deja las preguntas a medias más de 24 horas, el bot vuelve a mostrar el menú.

### Limitaciones

- Los mensajes seguidos se toman como uno solo si llegan con menos de `MESSAGE_GROUP_SECONDS` de diferencia; con pausas más largas, cada uno cuenta como una respuesta.
- El horario no contempla días festivos ni turnos que crucen la medianoche.
- Si WhatsApp solo entrega el código interno (LID) de alguien, el bot puede no reconocerlo como ignorado.

---

## Problemas comunes

| Qué ves | Qué hacer |
|---|---|
| `pnpm` no se reconoce | Instálalo con `npm install -g pnpm@11`, o arranca con `node src/index.js` |
| `INITIALIZATION_REQUIRED` | Falta crear los datos: `pnpm init-data --new`. Si ya tenías datos, **no** lo uses y revisa [Inicialización de datos](docs/MANTENIMIENTO.md#inicialización-de-datos) |
| "Ya hay un bot o una herramienta en uso" | Cierra el otro bot. Si se cerró de golpe, espera 5 minutos y arráncalo otra vez; tardará unos 45 segundos más. Si continúa, consulta [Bloqueo de instancia](docs/MANTENIMIENTO.md#bloqueo-de-instancia) |
| "Sesión cerrada (logout)" | Detén el bot, borra la carpeta `auth/`, arráncalo y escanea el QR nuevo |
| Está encendido, pero no responde | Escribe `estado`. Si está en pausa, escribe `activar`. Revisa también si contestaste tú hace poco o si el número está ignorado |
| No aparecen los botones | Revisa `ENABLE_INTERACTIVE_MENU=true`. Mientras tanto se puede responder con el número |
| No llegan los avisos | Si `OWNER_PHONE` está vacío, búscalos en el chat contigo mismo |
| Un mensaje quedó sin respuesta tras un fallo | El bot no lo reintenta, para no responder dos veces. Consulta [Recibos de mensajes](docs/MANTENIMIENTO.md#recibos-de-mensajes) |

---

## Desplegar en Azure

> Preparado, pero sin probar en Azure. Un push a `main` despliega automáticamente: completa antes la prueba local con otra cuenta.

El pipeline usa Node 24 y pnpm 11, e incluye las dependencias en el paquete. Confirma que tu región ofrece esa versión con `az webapp list-runtimes --os linux`.

**1. Configura el App Service**

- Activa **Always On**; sin él, el bot puede detenerse por inactividad.
- Usa **una sola instancia**, sin escalado automático.
- Si usas **Health check**, apunta a `/`. No uses `/ready`: responde 503 mientras se vincula la cuenta y Azure podría reiniciar el bot.

**2. Agrega las variables** en Application Settings, además de las de tu `.env`. Los datos deben quedar fuera de `/home/site/wwwroot`, porque un despliegue puede reemplazar esa carpeta:

```
AUTH_FOLDER=/home/wp-bot/auth
CONTACTS_FILE=/home/wp-bot/data/contacts.json
UNKNOWN_CONTACTS_FILE=/home/wp-bot/data/unknownContacts.json
CONVERSATIONS_FILE=/home/wp-bot/data/conversations.json
TZ=America/Mexico_City
```

Sin `TZ`, el resumen y el horario usan UTC.

**3. Crea los datos una sola vez**, por SSH y con esas variables:

```bash
node src/tools/initializeData.js --new
```

**4. Vincula la cuenta** con el QR que aparece en los logs. Trátalo como información sensible. No copies `auth/` a Azure mientras el bot local use la misma sesión.

Si una versión nueva arranca antes de que termine la anterior, se rechaza y Azure debe reintentarla. Tras un cierre forzado, el bloqueo se reemplaza después de 5 minutos.

---

## Para desarrolladores

### Comandos

| Comando | Uso |
|---|---|
| `pnpm dev` | Reinicia el bot al cambiar el código |
| `pnpm test` | Ejecuta las pruebas locales, sin conectar a WhatsApp (la carpeta `test/` puede no estar publicada) |
| `pnpm recovery` | Respalda, verifica y restaura los datos |
| `pnpm review-messages` | Revisa mensajes con resultado incierto |
| `pnpm reconcile` | Une dos registros de la misma persona |
| `pnpm recover-operation` | Completa una escritura interrumpida |
| `pnpm migrate-ids` | Actualiza el registro de mensajes enviados de una versión antigua |

Las herramientas de datos se usan con el bot detenido; consulta [docs/MANTENIMIENTO.md](docs/MANTENIMIENTO.md).

### Qué editar para…

| Cambio | Archivo |
|---|---|
| Preguntas y opciones de cada tema | `src/templates/flowTemplates.js` |
| Menú, saludo y despedidas | `src/templates/menuTemplates.js` |
| Palabras clave de cada tema | `src/services/intentService.js` |
| Comandos del propietario | `src/services/ownerCommands.js` |
| Contenido del resumen diario | `src/services/summaryService.js` |

Cada botón admite 20 caracteres y cada mensaje, 10 botones.

### Recorrido de un mensaje

```
WhatsApp
  ↓
messageHandler      descarta grupos, estados, canales e ignorados
  ↓                 detecta tus comandos y tus respuestas manuales
responseService     ¿contestaste tú hace poco o hay pausa? → guarda y calla
  ↓                 ¿es su primer mensaje?                 → muestra el menú
  ↓                 ¿pide hablar contigo?                  → te avisa y calla
  ↓                 ¿hay una pregunta pendiente?           → toma la respuesta
intentService       si no, detecta el tema y empieza sus preguntas
```

### Carpetas

```
src/
├── index.js       arranque y reconexión
├── bot/           conexión con WhatsApp, recepción y envío de mensajes
├── services/      lógica: conversaciones, preguntas, avisos, comandos, resumen
├── templates/     textos y preguntas
├── tools/         herramientas de mantenimiento (pnpm recovery, reconcile…)
├── config/        variables de entorno y comprobación de los datos
└── utils/         archivos, bloqueos, fechas, teléfonos y logs
docs/              guía de mantenimiento
data/              contactos y conversaciones (no se sube a Git)
auth/              sesión de WhatsApp (no se sube a Git)
```

### Estados de una conversación

Se guardan en `data/conversations.json`:

| Estado | Significado |
|---|---|
| `NEW_CONTACT` | Todavía no ha recibido el menú |
| `WAITING_REASON` | Recibió el menú y falta que elija |
| `WORK_LEAD`, `PROJECT_LEAD`, `TECH_SUPPORT`, `PERSONAL`, `OTHER` | Eligió un tema; el campo `flow` guarda el avance de las preguntas |
| `HUMAN_MODE` | El bot está callado con esa persona |

Las respuestas confirmadas se guardan en el campo `leadData` de `data/contacts.json`. Además, `leadCaptureService.js` busca en los mensajes modalidad, salario, presupuesto, tecnologías y plazos:

```json
{
  "phone": "5215551111111",
  "name": "Reclutadora ACME",
  "leadData": {
    "company": "ACME, desarrollador backend",
    "modality": "Remoto",
    "salary": "USD 80k",
    "stack": ["node", "react"],
    "category": "WORK_LEAD"
  }
}
```

### Estado del proceso y logs

- `/` responde si el proceso está vivo. `/ready` responde 200 si WhatsApp está conectado y los datos están íntegros, o 503 si no. Ninguno demuestra que los mensajes se estén entregando.
- Los logs de la aplicación omiten teléfonos, nombres y textos, y los de Baileys están desactivados. El QR y las herramientas de mantenimiento sí muestran información sensible.
- Al arrancar se consulta la versión actual de WhatsApp Web. Si falla, se usa la incluida en Baileys, que podría estar desactualizada.

### Ampliaciones

- **IA:** `src/services/aiService.js` está preparado, pero vacío. Conviene usarla solo cuando `detectIntentFromText()` devuelva `UNKNOWN`, y mantener las reglas como base. Enviaría mensajes de tus contactos a otro servicio.
- **Base de datos:** el acceso a contactos y conversaciones está en `contactService.js`, `conversationService.js` y `contactTransaction.js`. También habría que adaptar la validación de `src/config/` y las herramientas de `src/tools/`, que trabajan con los archivos JSON.
