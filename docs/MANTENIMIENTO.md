# Mantenimiento y recuperación

Guía para respaldar, recuperar y revisar los datos del bot. Para instalarlo y usarlo, empieza por el [README](../README.md).

**Reglas para todas las herramientas**

1. Detén el bot antes de usarlas.
2. Haz un respaldo antes de cambiar algo.
3. No borres ni recrees archivos vacíos para ocultar un error.
4. Los respaldos, paquetes y recibos contienen datos personales: no los subas a Git.

Los comandos usan `pnpm`. Sin él, cambia `pnpm recovery backup …` por `npm run recovery -- backup …`.

| Necesito… | Sección |
|---|---|
| Hacer o restaurar una copia | [Respaldo y recuperación](#respaldo-y-recuperación) |
| Usar datos de una instalación anterior | [Inicialización de datos](#inicialización-de-datos) |
| Resolver un arranque bloqueado | [Bloqueo de instancia](#bloqueo-de-instancia) |
| Revisar un mensaje sin respuesta confirmada | [Recibos de mensajes](#recibos-de-mensajes) |
| Unir dos registros de la misma persona | [Conflictos de identidad](#conflictos-de-identidad) |
| Saber qué garantiza el almacenamiento | [Cómo se guardan los datos](#cómo-se-guardan-los-datos) |

## Respaldo y recuperación

Con el bot detenido, crea primero la carpeta padre `data/respaldos` y usa nombres de carpeta que todavía no existan:

```bash
pnpm recovery backup --output data/respaldos/copia-01
pnpm recovery verify --snapshot data/respaldos/copia-01
pnpm recovery restore --snapshot data/respaldos/copia-01 --output data/respaldos/recuperado-01
```

### Qué incluye el respaldo

- El respaldo incluye contactos, desconocidos, conversaciones, asociaciones e IDs de ecos. Si el registro de ecos está distribuido, el respaldo conserva sus 256 particiones y verifica cada una; hay que conservar toda la carpeta del respaldo.
- La recuperación combina una partición a la vez cuando tanto el respaldo como el registro actual están distribuidos, o al usar `--snapshot-only`. La memoria depende de la partición más grande y de los demás datos; no hay un límite absoluto de memoria.
- Los respaldos JSON anteriores siguen siendo compatibles, pero las operaciones con registros o respaldos JSON antiguos pueden cargar todos los IDs en memoria. Los datos deben existir y tener estructura válida; la herramienta no crea archivos faltantes.
- Verifica su estructura e integridad, pero **no incluye `auth/` ni `.env`**. Guarda y protege las credenciales y la configuración por separado; si se pierde la sesión puede ser necesario volver a vincular WhatsApp. Los respaldos contienen datos personales y no deben subirse a Git.

Los hashes del respaldo detectan diferencias frente al manifiesto, pero no autentican el origen: si se alteran juntos los datos y el manifiesto, un cambio válido puede pasar la verificación. Protege el respaldo y compara con una copia confiable cuando necesites confirmar su procedencia.

### Qué hace `restore`

- `restore` verifica el respaldo, crea un conjunto nuevo y cambia la referencia activa; no sobrescribe los JSON previos. Si ya había una referencia, guarda su contenido en `referencia-anterior.txt` dentro del conjunto nuevo.
- Para reconocer ecos tardíos, combina los IDs del respaldo con los del registro actual cuando este es válido; `RECUPERACION.json` informa los conteos. Los demás datos vuelven al estado de la copia: los cambios posteriores permanecen en los archivos anteriores, pero no se incorporan automáticamente.
- No borres esos archivos ni los respaldos antes de revisar el resultado. El bot y la herramienta deben compartir el bloqueo y la referencia; el bloqueo no sustituye un almacenamiento transaccional ni garantiza durabilidad ante pérdida de energía.

### Si el registro de ecos o la referencia están dañados

- Si el registro actual de ecos o la referencia activa están dañados o faltan, la recuperación normal se detiene.
- Solo después de revisar y conservar los datos disponibles, puedes añadir `--snapshot-only` al comando `restore` para usar únicamente los IDs del respaldo; los IDs posteriores a esa copia que no estén disponibles no podrán recuperarse con esta opción.
- Si la referencia no existe, se crea de forma exclusiva y una interrupción durante esa escritura puede dejarla incompleta; en ese caso revisa los datos y recupera la referencia antes de arrancar.

### Si cambiaron las identidades o los recibos

- Antes de restaurar, se comparan también las identidades actuales con las del respaldo. Si difieren, o si `--snapshot-only` impide verificar la referencia de identidades, la recuperación se detiene: conserva ambos conjuntos y revisa las asociaciones.
- Si decides volver explícitamente a las identidades del respaldo, añade `--accept-identity-rollback` a `restore`; la decisión queda registrada en `RECUPERACION.json`. Las asociaciones posteriores permanecen en los archivos anteriores, pero dejan de estar activas y no se combinan automáticamente.
- El bloqueo compartido no impide que programas ajenos modifiquen los archivos.

La recuperación también compara los recibos de mensajes de las conversaciones activas con los del respaldo. Si difieren o no se pueden verificar, se detiene incluso con `--snapshot-only`. Solo tras conservar y revisar ambos conjuntos, `--accept-message-rollback` permite volver a los recibos del respaldo y registra la decisión en `RECUPERACION.json`; los mensajes posteriores podrían procesarse nuevamente.

### Marcador y referencia

- Conserva también el marcador y la referencia en almacenamiento persistente. El respaldo contiene los cinco JSON, no el marcador ni la sesión. Tras restaurar en una instalación sin marcador, revisa el conjunto restaurado y usa `pnpm init-data --adopt` antes de arrancar.
- El sistema no puede impedir todas las carreras con programas externos que modifiquen los archivos fuera del bloqueo compartido.

## Inicialización de datos

Para una instalación nueva usa `pnpm init-data --new`, como indica el README.

- Este comando solo sirve para una instalación nueva: se niega a sobrescribir datos o una referencia existente. El registro de ecos nuevo usa un descriptor y 256 archivos de partición en un directorio `.echo-ids-*` contiguo; conserva ambos en almacenamiento persistente.
- Para una instalación anterior, respalda y revisa primero sus archivos y ejecuta `pnpm init-data --adopt`. Si faltan archivos, el comando se detiene; usa `pnpm init-data --adopt --create-missing` únicamente después de confirmar que los faltantes no contienen información que deba recuperarse.
- Esa opción crea los faltantes vacíos, sin sobrescribir los existentes. Si ya usabas una referencia activa y esta desapareció, recupérala antes de adoptar: los archivos configurados originalmente podrían pertenecer a un conjunto antiguo.

- La inicialización crea un marcador y una referencia a los cinco JSON. Si después falta cualquiera de ellos, el arranque falla; mientras el bot está activo, deja de procesar y enviar mensajes al detectar la ausencia.
- No borres el marcador ni recrees archivos vacíos para ocultar un fallo: revisa y recupera el respaldo correspondiente. Si se pierden todos los datos y también el marcador, no es posible distinguir automáticamente una pérdida total de una instalación nueva.

## Bloqueo de instancia

`INSTANCE_LOCK_FILE` impide que dos bots, o el bot y una herramienta, usen los datos a la vez. El bot lo renueva cada 30 segundos y lo quita al cerrarse con normalidad.

- **Tras un cierre forzado**, el siguiente arranque lo reemplaza solo si lleva 5 minutos sin renovarse y sigue igual durante otros 45 segundos. Antes de ese plazo el arranque se rechaza: vuelve a intentarlo. En Azure los reinicios automáticos lo resuelven, siempre que App Service siga reintentando.
- Si el bot descubre que perdió el bloqueo, o no puede renovarlo durante 3 minutos, se detiene para que no haya dos respondiendo.
- **Revisión manual**: los bloqueos que dejan las herramientas, los de versiones anteriores y los archivos ilegibles no se retiran solos. Comprueba que no haya procesos activos antes de borrarlos. Lo mismo aplica a un archivo terminado en `.relevo`, que solo queda si el proceso se interrumpe justo durante el reemplazo.

## Recibos de mensajes

- Cada conversación guarda en `messageReceipts` los mensajes procesados o pendientes, incluidos su texto y selección; protege este archivo como dato personal. Un recibo `pending` indica que el proceso terminó con resultado incierto, no que se haya entregado la respuesta.
- `conflict` señala contenido distinto para un mismo ID y `missing-id` un mensaje sin ID estable. Estos casos requieren revisar la conversación y WhatsApp manualmente; no se reenvían de forma automática. Los recibos crecen sin límite y editarlos o recuperar una copia anterior puede permitir duplicados.
- La deduplicación solo se aplica a eventos recibidos después de instalar este cambio, no a mensajes procesados anteriormente.

### Revisar un recibo

- Para revisar recibos, detén el bot y conserva un respaldo. `pnpm review-messages list` muestra referencias seudónimas, estado, fecha y una versión del recibo. Las referencias derivan de datos personales y no son anónimas: evita publicarlas.
- Para consultar el contenido sensible de un recibo concreto, usa `pnpm review-messages show --conversation <referencia> --receipt <recibo>`; la salida contiene la identidad y el mensaje y debe protegerse.
- Tras revisar WhatsApp, registra la decisión con `pnpm review-messages review --conversation <referencia> --receipt <recibo> --revision <versión> --decision <decisión>`, usando los valores de `list` o `show`. Las decisiones son `delivered` (entregado), `not-delivered` (no entregado), `uncertain` (incierto) y `not-applicable` (no aplica).
- La herramienta conserva el recibo y su estado anterior; no envía ni reintenta mensajes. Un cambio posterior invalida la versión y exige volver a listar. Con `missing-id`, repetir el evento seguirá sin poder identificarse con certeza.
- La herramienta necesita el conjunto operativo íntegro y el bloqueo de instancia; no coordina programas ajenos que omiten el bloqueo.

El estado `reviewed` requiere la versión del bot que incluye esta herramienta; una versión anterior rechazará el archivo de conversaciones en lugar de entenderlo. No reviertas el código sin planificar antes la compatibilidad de los datos.

### Posibles duplicados

- Si un ID entrante aparece tanto bajo un LID como bajo un teléfono aún no asociado, la segunda entrega queda como `possible-duplicate` para revisión, aunque su contenido difiera. Esto no demuestra que sean la misma persona:
- IDs iguales de contactos diferentes también pueden bloquearse y requerir atención manual. Un mapeo verificado puede dar lugar a una conciliación que conserva los recibos; si sus contenidos difieren, requiere revisión del conflicto.
- Las coincidencias anteriores a esta versión, los mensajes sin ID y otras combinaciones de identidades no quedan cubiertos por esta comprobación.

### Tamaño del archivo

Con el bot detenido, `pnpm review-messages stats` muestra la cantidad de recibos por estado y el tamaño total del archivo de conversaciones, sin mostrar mensajes ni identidades. El tamaño incluye historial y otras propiedades, no solo recibos. La consulta carga el JSON completo; medir su crecimiento no impone límites ni sustituye un almacenamiento escalable.

- Las nuevas escrituras operativas de conversaciones utilizan JSON compacto para reducir el espacio sin borrar campos; no es necesario migrar el archivo anterior.
- Cuando el servicio de conversaciones lee un archivo que supera `CONVERSATIONS_WARNING_BYTES`, registra un aviso por ruta y proceso sin incluir mensajes ni identidades. El aviso es informativo: no limita el crecimiento ni garantiza que quede suficiente memoria o disco.
- Los respaldos, restauraciones y conciliaciones pueden conservar el formato anterior hasta la siguiente escritura operativa.

## Conflictos de identidad

WhatsApp puede identificar a la misma persona con su teléfono o con un código interno llamado LID.

- Cuando Baileys facilita un par LID y teléfono, el bot lo registra y reutiliza la clave de conversación existente.
- Si ya hay registros para ambos o se recibe una asociación contradictoria, bloquea esa identidad y registra un error para revisión; no fusiona ni elimina datos automáticamente. Los identificadores sin un par confirmado permanecen separados.
- Guarda `IDENTITIES_FILE` en almacenamiento persistente y respáldalo junto a los demás JSON.

### Unir los registros

Con el bot detenido y después de confirmar que ambos identificadores corresponden a la misma persona, crea la carpeta padre `data/reconciliaciones` y genera una propuesta en una **carpeta que aún no exista**:

```bash
pnpm reconcile --lid 123456@lid --phone 5215551234567 --canonical phone --output data/reconciliaciones/revision-01
pnpm reconcile --verify data/reconciliaciones/revision-01
```

- La opción `--canonical` admite `phone` o `lid`. El paquete contiene los cuatro JSON originales en `original/`, la propuesta en `conciliado/` y `LISTO.json` con las decisiones y los campos de contacto, lead y primer mensaje que difieren.
- Prevalece el registro seleccionado para duplicados o, si no los hay, la clave canónica; se conservan los campos adicionales, ambos historiales y la pausa humana activa más larga. Los valores alternativos completos quedan en `original/`.
- La verificación comprueba que los archivos activos no cambiaron y que la propuesta no fue alterada; no aprueba sus decisiones ni impide cambios posteriores.

La generación no cambia los archivos activos. Revisa las diferencias y, con el bot detenido, verifica y aplica la propuesta:

```bash
pnpm reconcile --verify data/reconciliaciones/revision-01
pnpm reconcile --apply data/reconciliaciones/revision-01
```

- La aplicación vuelve a comprobar las fuentes, los cuatro archivos preparados, la referencia y el registro de ecos antes de activar el conjunto nuevo.
- Una referencia existente se reemplaza mediante renombrado si conserva la versión revisada; cuando no existe, se crea de forma exclusiva sin sobrescribir una que aparezca mientras tanto.
- Esa primera creación puede quedar incompleta si el proceso se interrumpe durante la escritura: conserva los originales y recupera o revisa la referencia antes de arrancar. Los cuatro originales y las copias del paquete permanecen intactos; el próximo arranque carga el conjunto nuevo.
- El bot y la herramienta deben usar el mismo `INSTANCE_LOCK_FILE` y `DATASET_POINTER_FILE`. El bloqueo evita la ejecución concurrente de versiones que respeten esta regla; no coordina versiones antiguas, otros programas ni rutas de bloqueo diferentes.
- Un cierre forzoso de la herramienta deja el bloqueo, que no se retira automáticamente: antes de borrarlo, verifica que ningún proceso del bot o de conciliación esté activo. La referencia y todos sus archivos deben estar en almacenamiento persistente y respaldarse juntos.
- No se garantiza durabilidad ante fallos de energía o almacenamiento.

### Pares contradictorios

Para pares contradictorios, revisa el archivo de identidades y crea un JSON de decisiones con índices **empezando en cero**. Debe señalar la asociación elegida y enumerar todas las demás asociaciones que comparten el LID o teléfono:

```json
{ "selectedIndex": 0, "rejectedIndices": [1], "preferredContactIndex": 3 }
```

- `preferredContactIndex` se exige solo si hay contactos duplicados bajo una misma clave; para desconocidos se usa `preferredUnknownIndex`. Los índices corresponden a las posiciones originales de sus respectivos JSON. Luego añade `--decisions ruta/decisiones.json` al comando de generación.
- Las asociaciones rechazadas y los valores alternativos quedan en las copias originales; verifica que tu selección sea correcta antes de aplicar. Si los orígenes o la propuesta cambian, genera un paquete nuevo. Los paquetes contienen datos personales; no los subas a Git.

## Registro de ecos

El bot recuerda los identificadores de lo que envía para distinguirlo de lo que tú escribes a mano.

- El bot guarda cada ID antes de enviar el mensaje para reconocer su eco después de un reinicio. En instalaciones nuevas agrega cada ID a una de 256 particiones; conserva en caché hasta ocho y consulta en flujo las que superan `BOT_SENT_SHARD_CACHE_BYTES`.
- Si una partición está dañada o falta, se detiene la operación afectada. Los IDs no se eliminan automáticamente y el almacenamiento continúa creciendo. El aviso `BOT_SENT_WARNING_COUNT` estima el crecimiento a partir de cada partición; los IDs anteriores a este registro no pueden reconstruirse automáticamente.

- Las instalaciones antiguas conservan el JSON original hasta migrarlo explícitamente. Con el bot detenido, crea y verifica primero un respaldo como se indica arriba; después ejecuta `pnpm migrate-ids`.
- La herramienta conserva una copia del JSON con sufijo `.antes-*.json`, crea las particiones y cambia el descriptor al terminar. Conserva esa copia y el respaldo hasta verificar el resultado. Una interrupción puede dejar archivos de preparación que requieren revisión.
- La sincronización de archivos no garantiza por sí sola la durabilidad ante cortes de energía ni las propiedades de un almacenamiento de red; valida el volumen real antes de usarlo en Azure.

## Cómo se guardan los datos

### Comprobaciones de cambios

- Contactos y conversaciones se vuelven a cargar si cambian sus archivos; antes de guardar, el bot comprueba que la versión leída siga vigente. Las asociaciones LID/teléfono se serializan y comprueban los archivos consultados.
- Estas verificaciones detectan cambios habituales, pero no constituyen una transacción entre archivos ni coordinan aplicaciones externas: detén el bot y usa el bloqueo compartido antes de editar o recuperar datos.

### Escritura en disco

- Las escrituras JSON mediante reemplazo sincronizan el contenido temporal antes del renombrado; también se sincronizan los archivos preparados para respaldo, recuperación y conciliación antes de confirmar la operación.
- Esto añade operaciones de disco, especialmente con las 256 particiones de ecos, pero no sincroniza necesariamente las entradas de directorio ni garantiza lo que haga el volumen físico o de red ante un corte de energía.
- Valida el rendimiento y la durabilidad del almacenamiento real y conserva respaldos independientes.

### Operaciones interrumpidas

- El alta de un contacto nuevo usa un diario junto a `DATASET_POINTER_FILE` para completar las listas de conocidos y desconocidos tras una interrupción.
- El mismo mecanismo registra el historial entrante y los datos extraídos del contacto como una operación recuperable cuando cambian ambos archivos; si solo cambia uno, se reemplaza ese archivo.
- Los archivos se escriben por separado y pueden quedar temporalmente a medio actualizar; los servicios del bot y las herramientas cooperantes se bloquean hasta completar la recuperación. Al arrancar, el bot intenta recuperarla antes de conectarse; también puedes detenerlo y ejecutar `pnpm recover-operation`.
- Si quedó un bloqueo, consulta «Bloqueo de instancia». Si el diario está incompleto o los datos o identidades cambiaron, la recuperación se detiene: conserva todos los archivos y revísalos antes de actuar.
- El diario contiene copias de los datos operativos y las identidades: requiere memoria y espacio proporcionales a esos archivos, contiene datos personales, debe permanecer en almacenamiento persistente y no debe subirse a Git.
- El mecanismo no cubre todas las operaciones ni el envío a WhatsApp y no evita duplicados si WhatsApp vuelve a entregar un mismo mensaje; tampoco garantiza durabilidad ante fallos de energía o comportamientos del almacenamiento de red.

### Sesión y reconexión

- **Locking por archivo**: `src/utils/mutex.js` implementa un mutex async por clave; `fileUtils.js` lo usa para serializar lecturas/escrituras del mismo JSON, y los servicios (`contactService`, `conversationService`) lo usan a nivel de operación de negocio para evitar pisar cambios cuando llegan dos mensajes simultáneos del mismo contacto.
- **Reconexión con backoff exponencial**: `connectionHandler.js` calcula el siguiente delay como `min(60s, 1s * 2^n)` + jitter aleatorio, e incrementa `n` en cada caída. Al abrirse la conexión correctamente, el contador se resetea a 0.
- **Retiro del socket**: un cierre repetido solo programa una reconexión; se retiran los manejadores de mensajes y mapeos del socket cerrado. Los eventos que ya estaban esperando se descartan, pero una operación que ya empezó no se cancela. Los fallos al crear el socket mantienen un solo reintento programado.
- **Persistencia de sesión**: los guardados explícitos de credenciales se serializan con la creación del siguiente socket; la reconexión espera los guardados pendientes. Una actualización del socket anterior una vez iniciada la creación del nuevo se rechaza y detiene el proceso para revisión, sin escribir el estado anterior sobre el nuevo. El bloqueo caduca como tras cualquier cierre forzado; no elimines `auth/` para ocultar el error. Baileys gestiona otros archivos de sesión por su cuenta: este control no demuestra que todas sus operaciones estén coordinadas ni sustituye una prueba del volumen real de Azure.
