# Task 2 — Auditoría de readiness y detección de contexto

Auditoría de sólo lectura. Sin cambios de código, tests, manifest ni datos.
Sin despliegue. Sin Task 2.7. Sin Task 3.

Fecha: 10 de diciembre de 2026.
Caso de referencia: CI-1 / CI-2, datos observados por el usuario en su
sitio Atlassian. Este informe **no** reproduce el caso en producción.
No hay acceso directo a esa instancia.

Clasificación usada en todo el informe:

- **Defecto demostrado:** el código actual contradice su especificación
  aprobada o su propio contrato, y la evidencia es una línea concreta.
- **Posible defecto:** el código permite el resultado, pero falta un dato
  de producción para decidir la causa.
- **Comportamiento previsto:** el código hace lo que la especificación
  aprobada (TASK_2_APPROVED_SPEC.md + TASK_2_IMPLEMENTATION_SPEC.md
  Sección 11) manda. Puede ser discutible como producto, pero no es un
  error de implementación.
- **Información insuficiente:** con los datos disponibles no se puede
  concluir.

## 1. Resumen ejecutivo

Context Intelligence muestra `Ready` en CI-1 por una razón simple y
demostrable en el código: **`Ready` significa "ninguna de las cinco
reglas produjo un gap visible en esta petición", no "el contexto es
suficiente"**.

Las cinco reglas de v1 son `outdatedDocument`, `missingDocument`,
`brokenLink`, `closedDependency` y `noOwner`
(`src/core/rules.ts:253-259`). Ninguna lee la descripción de la
incidencia, ninguna avisa de una dependencia abierta, ninguna mira la
prioridad y ninguna comprueba que una página vinculada tenga contenido
útil. Por tanto, una incidencia con descripción vacía, una Epic
pendiente vinculada y una página plantilla pueden dar `Ready` sin que
ninguna regla se rompa.

Tres hechos del caso encajan con ese diseño, no con un fallo:

1. La descripción vacía no dispara `staleDescription`, porque esa regla
   no existe en v1, aunque el tipo `staleDescription` sí existe en
   `src/core/types.ts:90-96` y nunca se emite.
2. CI-2 en estado "Por hacer" no dispara `closedDependency`, porque esa
   regla sólo actúa cuando la dependencia está **hecha** (`done`) y
   cambió después de la incidencia (`src/core/rules.ts:196-230`).
   Una dependencia abierta y bloqueante no tiene regla en v1.
3. "Sources read: 1, Not readable: 0" encaja con que en esa petición
   sólo se leyó la incidencia: si una página referenciada se hubiera
   leído, el contador sería 2 o más
   (`src/adapters/forgeContext.ts:205`). Ver §5.

Además hay dos defectos demostrados frente a la especificación aprobada:

- **R19 incompleta.** La spec aprobada exige que una página
  `bodyUnavailable` fuerce cobertura `unknown`
  (TASK_2_APPROVED_SPEC.md:98). El código excluye el gap
  `outdatedDocument` (`src/core/rules.ts:117`), pero la página cuenta
  como leída y no fuerza `unknown` (§3.4, §6 D-01).
- **El control de contenido no existe.** Una página con cuerpo presente
  pero vacío o plantilla cuenta como fuente leída siempre que el
  almacenamiento devuelva value no nula (`src/core/ingest.ts:288`).
  Ninguna regla exige texto útil. El motor puede declarar suficiencia
  sin evidencia de contenido (§4.3, §6 D-02).

Y dos huecos de ingesta demostrados en el código:

- El enlace de Epic/padre **no se solicita**: la petición Jira no pide
  `parent` (`src/adapters/forgeContext.ts:116`) y
  `edgeFromIssueLink` nunca produce `memberOf` ni `parentOf`
  (`src/core/graph.ts:50-72`), aunque el modelo prevé `memberOf`
  (`src/core/types.ts:76`) y la spec de implementación preveía
  `parentOf`. Si CI-2 llega a CI-1 por el campo padre/Epic, el código
  no lo ve (§3.1, §6 D-03).
- La prioridad **no se solicita ni se usa** en ninguna regla. En v1 es
  comportamiento previsto (§6, fila de prioridad).

Conclusión: el síntoma "Ready con carencias visibles" es
**mayoritariamente comportamiento previsto de un contrato de readiness
débil**, con dos defectos demostrados (R19 y ausencia de control de
contenido) y una causa de producción sin confirmar (por qué la página
"Plan del proyecto" no entró en el contador). No se recomienda
implementar correcciones sin autorización explícita del propietario,
y cualquier corrección seria exige cambiar el contrato del estado
`ready` (§7).

## 2. Referencias exactas

| Tema | Archivo | Líneas |
|---|---|---|
| Cinco reglas y `runRules` | `context-intelligence/src/core/rules.ts` | 253-280 |
| `outdatedDocument` | `src/core/rules.ts` | 88-138 |
| `missingDocument` | `src/core/rules.ts` | 140-160 |
| `brokenLink` | `src/core/rules.ts` | 162-194 |
| `closedDependency` | `src/core/rules.ts` | 196-230 |
| `noOwner` | `src/core/rules.ts` | 232-251 |
| `assess` (estado final) | `src/core/rules.ts` | 291-320 |
| Gap sin evidencia no se crea | `src/core/rules.ts` | 70-72 |
| Umbral de página obsoleta (60 s) | `src/core/policy.ts` | 14 |
| Etiqueta `ci:needs-spec` | `src/core/policy.ts` | 54 |
| Evaluación sólo con gaps visibles | `src/core/panel.ts` | 109-138 |
| Petición Jira (campos pedidos) | `src/adapters/forgeContext.ts` | 116 |
| Lectura de páginas y contadores | `src/adapters/forgeContext.ts` | 168-222 |
| `sourcesRead` = incidencia + páginas | `src/adapters/forgeContext.ts` | 205 |
| Set de evidencia verificada | `src/adapters/forgeContext.ts` | 220-222 |
| Texto de descripción (sólo hash/excerpt) | `src/core/ingest.ts` | 155, 240-244 |
| Enlaces Jira ingeridos | `src/core/ingest.ts` | 166-194 |
| Páginas desde ADF y remote links | `src/core/ingest.ts` | 196-221 |
| Extracción de pageId de URL | `src/core/adf.ts` | 96-112, 144-160 |
| `bodyState` de página | `src/core/ingest.ts` | 287-301 |
| Mapeo de enlaces a edges | `src/core/graph.ts` | 50-72 |
| Tipos `GapType` (incl. `staleDescription`) | `src/core/types.ts` | 90-96 |
| Estados de assessment | `src/core/types.ts` | 125 |
| Etiqueta UI "Ready — no gaps found" | `static/main-custom-ui/src/shared/ContextPanel.tsx` | 15-19, 93, 105 |
| Tabla de reglas aprobada | `TASK_2_IMPLEMENTATION_SPEC.md` | 368-372 |
| R18/R19 aprobadas | `TASK_2_APPROVED_SPEC.md` | 98-99 |
| Campos Jira previstos (con `parent`) | `TASK_2_IMPLEMENTATION_SPEC.md` | 197 |

## 3. Reglas actuales y su funcionamiento

El contexto que reciben las reglas no contiene descripción, prioridad
ni tipo de la incidencia vinculada.
`RuleContext` (`src/core/rules.ts:31-41`) sólo lleva: la incidencia,
etiquetas, tipo de incidencia, referencias de página, páginas leídas,
enlaces Jira (`key`, `type`, `direction`, `statusCategory`,
`updatedAt`) y `detectedAt`. Todo lo que una regla no ve ahí, no puede
usarlo.

### 3.1 `outdatedDocument` (severidad media)

Activa cuando **todo** esto es cierto (`src/core/rules.ts:109-138`):

- la página es de Confluence y no está marcada borrada;
- `bodyState === "present"`;
- la página es más nueva que la incidencia en al menos 60 s
  (`POLICY_V1.staleDocumentThresholdMs`, `policy.ts:14`);
- la lectura de esta petición es `readable` (403/404/timeout no cuentan).

Evidencia: `[documento, incidencia]`. Se resuelve en la siguiente
ejecución si la incidencia se edita después de la página (R18,
`millisBetween` ≤ umbral → sin gap).

Nota: la spec de implementación (línea 368) pedía además comparar el
hash de la página con el registrado en la última ingesta de la
incidencia. El código no guarda ese hash por incidencia; usa sólo el
tiempo. Es una simplificación respecto a esa spec, sin efecto en el
caso CI-1.

### 3.2 `missingDocument` (severidad alta)

Activa cuando (`src/core/rules.ts:140-160`):

- la incidencia lleva la etiqueta exacta `ci:needs-spec`
  (`policy.ts:54`), **y**
- no hay ninguna página leída ni ninguna referencia de página.

Sin la etiqueta, no hay gap aunque no exista documentación.
Evidencia: `[incidencia]`.

### 3.3 `brokenLink` (severidad media, tipo `missingDocument`)

Activa cuando (`src/core/rules.ts:162-194`):

- la incidencia referencia una página por id numérico, **y**
- la lectura de esta petición devolvió 404 confirmado.

Un 403 (sin permiso) o un timeout **no** producen gap: se cuentan como
no legibles en silencio (`src/adapters/forgeContext.ts:185-189`).
Evidencia: `[incidencia]` (nunca el id de la página).

### 3.4 `closedDependency` (severidad media, tipo `brokenDependency`)

Activa cuando (`src/core/rules.ts:196-230`):

- la incidencia no está hecha;
- el enlace es de dependencia: el tipo contiene `depends`, o contiene
  `blocks` con dirección `inward` (es decir, "esta incidencia está
  bloqueada por la otra");
- la incidencia vinculada está **hecha** (`statusCategory === "done"`);
- la vinculada se actualizó **después** de esta incidencia.

Mensaje: re-comprobar los criterios de aceptación. Es decir, avisa de
"tu dependencia terminó y cambió; revisa si tu trabajo sigue válido".
**No** avisa de "tu dependencia sigue abierta y te bloquea". No existe
regla de dependencia abierta en v1.

Evidencia: `[incidencia, jira:<clave vinculada>]`. Esta segunda
evidencia tiene una consecuencia importante en el panel (§3.6).

### 3.5 `noOwner` (severidad baja)

Activa cuando (`src/core/rules.ts:232-251`):

- no hay assignee, **y**
- la incidencia no está hecha, **y**
- el tipo de incidencia no es `Epic`.

Evidencia: `[incidencia]`.

### 3.6 Cálculo del estado final y significado de `Ready`

`assess` (`src/core/rules.ts:291-320`):

```text
score = 1 − penalización por gap visible (high 0.35, medium 0.20, low 0.10), suelo 0
unknown si sourcesUnreadable > 0 o sourcesRead === 0
state = unknown | gapsFound (hay gaps visibles) | ready (sin gaps visibles)
```

Y el panel evalúa **sólo los gaps visibles** en esta petición:
un gap almacenado o calculado cuya evidencia no se verificó completa
en la petición se cuenta como oculto y **no entra** en el estado
(`src/core/panel.ts:109-138`, filtro en la línea 136). La UI lo
distingue con el contador de hallazgos no visibles, pero el estado
puede ser `ready` con `hiddenGapCount > 0`.

Consecuencias demostradas en código:

1. `Ready` = "ninguna regla produjo un gap **visible** en esta
   petición". No significa suficiencia de contexto. La propia
   etiqueta de UI dice "Ready — no gaps found"
   (`ContextPanel.tsx:16`), pero el estado interno se llama `ready`
   y la puntuación es 1.0 sin gaps, así que cualquier consumidor
   posterior (global page, Rovo) heredará la sobreinterpretación.
2. `closedDependency` es invisible siempre en el panel: su evidencia
   incluye `jira:<vinculada>`, pero el conjunto verificado de la
   petición sólo contiene la incidencia y las páginas leídas
   (`forgeContext.ts:220-222`). La prueba P11 lo confirma y lo espera
   (`test/panel.test.ts:75-85`). El gap puede existir almacenado y el
   panel seguir en `Ready` con un contador de ocultos.
3. La puntuación 1.0 no mide cobertura: con una sola fuente leída
   (la incidencia) y cero gaps, el resultado es 1.0.

### 3.7 Fuente vacía, incompleta, inaccesible o no disponible

| Situación | Comportamiento actual |
|---|---|
| Descripción vacía | `descriptionText = ""` (`ingest.ts:155`). Sólo entra en el hash y en el excerpt. Ninguna regla lo recibe. Sin efecto en el estado. |
| Página referenciada, cuerpo ausente en la respuesta | `bodyUnavailable` (`ingest.ts:288`). No produce `outdatedDocument` (R19, primera parte). Pero cuenta como leída si la respuesta fue 200, así que **no** fuerza `unknown`. Contradice R19 completa (defecto D-01). |
| Página con cuerpo presente pero vacío o con plantilla | `bodyState = "present"` si el value no es nulo, aunque el texto sea vacío (`ingest.ts:287-289`). Cuenta como leída y puede sostener `Ready`. Sin control de contenido (defecto D-02). |
| Página sin permiso (403) | No cuenta como leída; suma `sourcesUnreadable`. Estado `unknown`. Sin id, título ni gap (§3.3). Correcto por P5/P11. |
| Página inexistente (404) | Cuenta como leída en `sourcesRead` (`forgeContext.ts:205` incluye `unreadablePages`) y produce `brokenLink`. El contador "Sources read" incluye, por tanto, páginas que no existen. |
| Timeout o respuesta no válida | `unavailable` → `sourcesUnreadable` → `unknown`. Correcto. |
| Lectura de remote links fallida | Se sustituye por lista vacía sin sumar no legibles (`forgeContext.ts:127-131` aprox.: `remoteLinks` vacío si no hay `ok`). Las páginas de esa vía desaparecen en silencio. Posible defecto D-04. |
| Límite de páginas/enlaces superado (`truncated`) | Se muestra en UI ("Some links were not checked") pero `assess` no lo usa: el estado puede ser `ready` con cobertura truncada. Posible defecto D-05. |
| Incidencia no legible | Respuesta degradada sin assessment (`panel.ts`, `degradedResponse`, `sourcesUnreadable: 1`). Correcto: nunca `Ready` falso. |

## 4. Dependencias Jira y fuentes documentales

### 4.1 Cómo se ingieren los vínculos

- La petición pide `fields=summary,description,status,assignee,issuetype,labels,updated,issuelinks`
  (`forgeContext.ts:116`). **No pide `parent`, ni `priority`, ni el
  campo de enlace a Epic.**
- Cada `issuelink` se normaliza a `IssueLinkRef`
  (`ingest.ts:166-194`): clave destino, nombre de tipo en minúsculas,
  dirección (`outward` si viene `outwardIssue`, `inward` si viene
  `inwardIssue`) y, si el payload lo trae, `statusCategory` y
  `updatedAt` del destino. No se ingiere el tipo de incidencia ni la
  prioridad del destino.
- Normalización a edges (`graph.ts:50-72`): el nombre contiene
  `blocks`/`blocked` → `blocks` si outward, `dependsOn` si inward;
  contiene `depends` → `dependsOn`; contiene `relates`/`relate`/
  `cloners` → `linksTo`; cualquier otro tipo → sin edge.
  `memberOf` existe en el tipo (`types.ts:76`) pero **ningún código lo
  produce**. `parentOf` ni siquiera existe en el tipo actual.
- Sentido de la regla: `closedDependency` acepta `depends` en
  cualquier dirección o `blocks` inward (`rules.ts:203-204`). Un
  enlace genérico ("relates to") nunca cuenta como dependencia.

### 4.2 La Epic pendiente y el vínculo tarea–Epic

No se debe suponer que una Epic pendiente bloquea una tarea. En el
código actual hay tres vías posibles y ninguna produce un gap en el
caso CI-2:

1. **Vínculo por issuelink "blocked by" / "depends on":** se ingiere,
   pero `closedDependency` exige destino `done`. CI-2 está "Por
   hacer" → sin gap. Comportamiento previsto de la regla aprobada.
2. **Vínculo por campo padre/Epic:** no se solicita el campo y no hay
   mapeo a edge. El código no ve la relación. Divergencia con la spec
   de implementación (que pedía `parent` en la línea 197 y un edge
   `parentOf`), aunque la spec aprobada no lo menciona. Posible
   defecto D-03.
3. **Vínculo genérico ("relates"):** edge `linksTo`, ignorado por
   todas las reglas de readiness. Correcto por diseño.

Además, aunque existiera una regla de "dependencia abierta", el
código no podría aplicarla a este caso sin más datos: no ingiere si
el destino es Epic, ni su prioridad, ni la semántica del enlace
exacto en la instancia del usuario.

### 4.3 Fuentes documentales: qué cuenta "Sources read"

`Sources read = 1 + páginas leídas OK + páginas 404`
(`forgeContext.ts:205`). Es decir:

- cuenta la incidencia misma (el `1`);
- cuenta cada página referenciada leída con éxito, incluida una
  página `bodyUnavailable` (respuesta 200 sin cuerpo);
- cuenta las páginas 404 como leídas;
- **no** cuenta incidencias vinculadas (nunca se leen por separado;
  sólo viajan resumidas dentro de `issuelinks`);
- **no** cuenta páginas no descubiertas: no suman ni como leídas ni
  como no legibles.

Descubrimiento de páginas, sólo dos vías exactas (sin búsqueda):

1. Enlaces wiki dentro de la descripción ADF (`adf.ts:144-160`,
   patrones de URL en `adf.ts:96-101`: `/wiki/spaces/.../pages/{id}`,
   `/wiki/pages/{id}`, `?pageId={id}`).
2. Remote links de Jira cuyo `object.url` casa con esos patrones
   (`ingest.ts:202-221`).

Con la descripción vacía no hay vía 1. Si la página "Plan del
proyecto" aparece en la sección Confluence de la instancia pero no
llega como remote link con URL casable, o la lectura de remote links
falló, el motor no la descubre y el contador queda en 1. La causa
exacta en producción es **información insuficiente** sin el payload
real (ver §5).

Página real frente a plantilla: el código **no distingue**. Ingiere
`id`, título, `spaceId`, versión y cuerpo en storage
(`ingest.ts:287-301`). Ignora el `status` de la página (borrador,
actual, papelera) y cualquier marca de plantilla. Una página cuyo
cuerpo presente es sólo la estructura de una plantilla se trata como
fuente válida y leída. No hay comprobación de texto no vacío tras
convertir (`xhtmlToText` puede devolver `""` y aun así
`bodyState = "present"`).

¿Puede el motor considerar suficiente una fuente sin contenido útil?
Sí, demostrado: basta `sourcesRead ≥ 1`, `sourcesUnreadable = 0` y
cero gaps visibles para `ready` con score 1.0 (`rules.ts:304-311`).

## 5. Caso CI-1/CI-2 contra el código

Datos del usuario (no verificados aquí): CI-1 sin descripción; CI-2
Epic, "Crítica", "Por hacer", actividad vinculada; página "Plan del
proyecto" en la sección Confluence, identificada por el usuario como
plantilla; panel `Ready — no gaps found`, Sources read 1, Not
readable 0.

Deducción aritmética desde el código: `sourcesRead = 1` y
`sourcesUnreadable = 0` implican que en esa petición no hubo ninguna
página referenciada leída (sería ≥2), ni 404 (sería ≥2), ni 403/timeout
(sería `unknown` y unreadable ≥1). Conclusión local: **el motor no
descubrió ninguna página en esa petición**, o las referencias
descubiertas eran cero. La causa (remote link ausente, URL no casable,
fallo de remote links, sección Confluence alimentada por otro
mecanismo) no se puede fijar sin el payload real. Es información
insuficiente, no un defecto confirmado.

| Observación | Comportamiento esperado según especificación | Comportamiento implementado | Evidencia | Clasificación |
|---|---|---|---|---|
| Descripción de CI-1 vacía | Ninguna de las 5 reglas v1 cubre descripción vacía. `staleDescription` es sólo un tipo en el modelo (`types.ts:95`), sin regla en la tabla aprobada (spec impl. 368-372). | `descriptionText=""` entra en hash/excerpt; `RuleContext` ni siquiera lleva la descripción. Sin gap. | `ingest.ts:155`; `rules.ts:31-41` | **Comportamiento previsto** (hueco de producto, no de implementación) |
| CI-2 vinculada, Epic, "Por hacer" | `closedDependency` exige destino `done` cambiado después. Una dependencia abierta no es gap en v1. | Si el enlace es `depends`/`blocks inward`, la regla pasa por estado ≠ `done` y no actúa. Si es genérico, se ignora. | `rules.ts:196-230`; `graph.ts:57-68` | **Comportamiento previsto** |
| CI-2 vinculada por padre/Epic (si así fuera) | La spec de implementación preveía pedir `parent` y edge `parentOf` (líneas 197 y 345). La aprobada no lo menciona. | No se pide `parent`; no hay edge `memberOf`/`parentOf` producido. La relación es invisible. | `forgeContext.ts:116`; `graph.ts:50-72` | **Posible defecto** (divergencia con spec de implementación; falta confirmar cómo está vinculada CI-2 en la instancia) |
| Prioridad "Crítica" de CI-2 | Sin regla de prioridad en v1. | El campo ni se solicita; `IssueLinkRef` no lo contiene. Sin efecto. | `forgeContext.ts:116`; `ingest.ts:166-194` | **Comportamiento previsto** |
| Página "Plan del proyecto" (plantilla según usuario) | La spec sólo admite páginas descubiertas por ADF o remote link con id numérico. Sin búsqueda. | Con "Sources read: 1" no entró ninguna página en esa petición. Causa no fijable sin payload. | `forgeContext.ts:205`; `ingest.ts:196-221`; `adf.ts:96-112` | **Información insuficiente** |
| Página plantilla/vacía tratada como fuente válida | R19 aprobada: `bodyUnavailable` → sin gap y cobertura `unknown`. Nada sobre plantillas, pero "fuente leída" debería implicar cuerpo presente con contenido. | Cuerpo presente ⇒ `bodyState=present` aunque el texto sea vacío; cuenta leída; no fuerza `unknown` ni bloquea `Ready`. | `ingest.ts:287-301`; `rules.ts:117`; `forgeContext.ts:205` | **Defecto demostrado** frente a R19 (parte de cobertura) y hueco de diseño (sin control de contenido) |
| Estado final `Ready`, Sources 1, Not readable 0 | `ready` si no hay gaps visibles y cobertura completa según `sourcesRead/unreadable`. | Con sólo la incidencia leída y cero gaps, `ready` y score 1.0. La UI lo rotula "Ready — no gaps found". | `rules.ts:291-315`; `panel.ts:133-138`; `ContextPanel.tsx:16` | **Comportamiento previsto** según la fórmula aprobada; **riesgo de contrato** al llamarlo readiness (ver D-02) |
| (general) `closedDependency` nunca visible en panel | P11 exige verificar toda la evidencia en la petición. | La evidencia incluye la vinculada, que nunca entra en el set verificado de la petición. Gap oculto siempre; no afecta al estado del panel. | `forgeContext.ts:220-222`; `test/panel.test.ts:75-85` | **Comportamiento previsto** por P11, con riesgo semántico (posible defecto D-06) |

Sin inventar el comportamiento esperado: donde la tabla aprobada no
define una regla (descripción vacía, dependencia abierta, prioridad,
plantilla), el código se marca previsto o hueco, nunca defecto
confirmado, salvo R19, que sí está aprobada y sí se incumple en su
parte de cobertura.

## 6. Matriz de defectos y riesgos

| ID | Hallazgo | Tipo | Riesgo |
|---|---|---|---|
| D-01 | R19 incompleta: página `bodyUnavailable` no fuerza cobertura `unknown`; cuenta como leída. | **Defecto demostrado** (spec aprobada línea 98 vs `forgeContext.ts:205` e `ingest.ts:288`) | Una página sin cuerpo puede sostener `Ready` tras un 200 vacío de almacenamiento. |
| D-02 | Contrato `ready`: significa "sin gaps visibles", no suficiencia. Score 1.0 con una sola fuente. Sin distinción plantilla/vacía. | Defecto de diseño demostrado en código; conforme a la fórmula v1 | Falsa confianza: el usuario (y futuros consumidores como Rovo/global page) leen suficiencia donde sólo hubo ausencia de detección. Es el núcleo del caso CI-1. |
| D-03 | Vínculo padre/Epic no ingerido (`parent` no pedido; sin `memberOf`/`parentOf`). | Posible defecto (diverge de spec de implementación; causa en CI-1 sin confirmar) | Dependencias reales por estructura Epic quedan invisibles para grafo y reglas. |
| D-04 | Fallo de remote links → lista vacía silenciosa, sin `sourcesUnreadable`. | Posible defecto (el comentario del código promete "coverage gap" y no lo suma) | Páginas existentes desaparecen del análisis y el contador no lo revela; `Ready` posible con evidencia perdida. |
| D-05 | `truncated` no degrada el estado: `ready` con enlaces sin comprobar. | Posible defecto | Cobertura parcial presentada como completa salvo por una nota en la UI. |
| D-06 | `closedDependency` siempre oculto en el panel y excluido del estado visible (P11 + evidencia no verificable en la petición). | Comportamiento previsto con riesgo semántico | El panel puede decir `Ready` con un gap almacenado; sólo avisa el contador de ocultos. |
| D-07 | `Sources read` incluye 404 y páginas sin cuerpo; no distingue tipos de fuente. | Comportamiento del código, riesgo de interpretación | "Sources read: 1" no dice qué se leyó. Dificulta diagnosticar casos como CI-1. |
| D-08 | Tipos `staleDescription` y `contradictionFlag` existen sin reglas. | Comportamiento previsto (MVP) | Lectores del modelo pueden suponer capacidades que v1 no tiene. |

## 7. Cobertura de pruebas

Pruebas existentes relevantes (fixtures, sin HTTP):

| Escenario | Prueba | Resultado |
|---|---|---|
| Descripción presente en ingesta | `ingest.test.ts:30` "issue ingest fills every evidence field" | Cubre extracción/hash, no regla de descripción |
| Descripción vacía como gap | — | **Sin cobertura.** `jira-issue-needs-spec.json` tiene `content: []`, pero la prueba (`rules.test.ts:121`) sólo comprueba `missingDocument`+`noOwner` por etiqueta/assignee. Ningún test afirma el estado con descripción vacía. |
| Dependencia cerrada que dispara | `rules.test.ts:46` R2/R10 (incluye `closedDependency`) | Cubre destino `done` más nuevo. |
| Dependencia abierta (sin gap) | — | **Sin cobertura explícita.** Ningún test afirma "destino no-done ⇒ sin `closedDependency`". |
| Dependencia crítica/prioridad | — | **Sin cobertura.** La prioridad no existe en el modelo de ingesta. |
| Tipos de enlace y dirección | `graph.test.ts:46` G1/G4; fixture básica con `Blocks` outward e inward | Cubre mapeo `blocks`/`dependsOn`. Sin casos de nombre de tipo en español de la instancia, ni `is blocked by` como inflación separada. |
| Vínculo Epic/padre | `rules.test.ts:149` R14 (Epic sin owner) | Sólo cubre que una Epic sin assignee no es `noOwner`. **Sin cobertura** de `parent`/`memberOf`. |
| Página sin cuerpo (`bodyUnavailable`) | `ingest.test.ts:110`; `rules.test.ts:110` R19 | Cubre "sin gap outdated". **No** cubre que la cobertura sea `unknown` (D-01). |
| Página vacía/plantilla con storage presente | — | **Sin cobertura.** Ninguna fixture tiene value presente con texto vacío. |
| Permisos: página 403 silenciosa | `rules.test.ts:64` R9; `panel.test.ts:98,111,148,160` | Buena cobertura P5/P11. |
| 404 ⇒ `brokenLink` | `rules.test.ts:54` R8; `panel.test.ts:132` | Cubre. |
| Falso positivo de readiness | `panel.test.ts:170` "a ready issue..."; `rules.test.ts:207` S1-S5 | Cubren el camino feliz feliz (fuentes completas) y `unknown` por unreadable. **Sin cobertura** de: ready con `hiddenGapCount>0`, ready con `truncated`, ready con sólo la incidencia leída, ready con página de cuerpo vacío, ready con remote links fallidos. Es decir, los cuatro caminos que este caso sugiere. |
| `closedDependency` invisible en panel | `panel.test.ts:75` P11 | Documenta el comportamiento (D-06), no lo cuestiona. |

Huecos principales: descripción vacía, dependencia abierta, prioridad,
padre/Epic como relación, cuerpo de página presente-pero-vacío,
plantilla, fallo de remote links, truncado con `Ready`, y readiness
con gaps ocultos.

## 8. Correcciones recomendadas (propuesta, sin implementar)

Orden mínimo y priorizado. Ninguna requiere LLM ni scopes nuevos.
Todas preservan `asUser`, P5/P11 y evidencia obligatoria.

**Requiere cambio de contrato de estados:** R-1 (y opcionalmente
R-6). El resto entra en las reglas/cobertura actuales.

### P0 — R-1. Dejar de llamar suficiencia a la ausencia de detección

Cambiar el contrato de `ready` para exigir evidencia mínima, además
de cero gaps visibles:

- `sourcesUnreadable === 0` (ya existe);
- `truncated === false` (corrige D-05);
- ninguna página esperada en `bodyUnavailable` (corrige D-01);
- al menos una fuente con contenido cuando la incidencia referencia
  páginas o lleva `ci:needs-spec` (corrige el núcleo de D-02).

Si no se cumple, el estado pasa a `unknown` con razón de cobertura, o
a un nuevo estado `insufficient` si el propietario acepta cambiar el
contrato de tres estados. Como mínimo, la etiqueta de UI debe pasar
de "Ready — no gaps found" a un texto que nombre el alcance
("No gaps found in the sources checked"), y añadir la razón cuando
el estado no sea `ready` por evidencia insuficiente.
*El propietario debe aprobar este cambio de contrato antes de tocar
código.*

### P0 — R-2. Completar R19 y el control de contenido de página

- Página con respuesta 200 pero sin valor de storage, o con texto
  convertido vacío: tratarla como `bodyUnavailable` a efectos de
  cobertura (sumar no legible o marcar cobertura degradada), nunca
  como fuente con contenido. Corríge D-01 y la parte vacía de D-02.
- Registrar en el record si el cuerpo tiene texto (`hasContent`)
  derivado del texto convertido, sin guardar el cuerpo.
- Plantillas: **antes de codificar**, verificar en vivo qué devuelve
  el API v2 para una página plantilla (campos disponibles sin scopes
  nuevos). Si el API no distingue plantilla de página real, no
  inventar detección por título: la regla debe ser "sin texto útil ⇒
  cobertura degradada", aplicable a plantilla y a página vacía por
  igual.

### P1 — R-3. Regla separada de dependencia abierta, sólo con semántica real

Nueva regla determinista, distinta de `closedDependency`:
sólo para enlaces `dependsOn` entrantes o `blocks` inward (los que ya
identifica `rules.ts:203-204`), destino **no** `done`, incidencia no
hecha. Nunca para `linksTo` ni para parentesco Epic.
Evidencia: `[incidencia]` (misma información que ya leyó el usuario
en el payload), para no repetir el problema de visibilidad de D-06; o
verificar la vinculada con una lectura `asUser` acotada si se quiere
citarla. Severidad media. Esto es una **regla nueva**: requiere
aprobación de spec, no es un arreglo silencioso.

### P1 — R-4. Ingerir la relación padre/Epic sin convertirla en bloqueo

Pedir `parent` en la petición Jira (ya previsto en la spec de
implementación) y mapearlo a `memberOf` (tipo ya existente). La
relación se usa para grafo y navegación, **no** como dependencia
bloqueante salvo que además exista enlace de dependencia real.
Confirma o descarta D-03 en el caso CI-1 con datos, no con supuestos.

### P1 — R-5. Hacer visible el fallo de descubrimiento

Si la lectura de remote links falla, sumar cobertura no legible y
dejar rastro en la respuesta (sin ids de página). Separar en la
cobertura los contadores por tipo: incidencia leída, páginas con
contenido, páginas sin cuerpo, 404, sin permiso, no descubiertas por
fallo. Corrige D-04 y D-07 y hace diagnosticable el próximo caso.

### P2 — R-6. Descripción vacía sólo bajo política explícita

No convertir todo campo vacío en gap arbitrario (muchas incidencias
son legítimamente breves). Opciones deterministas, a aprobar:
(a) reutilizar `staleDescription` **sólo** con etiqueta de política
explícita (símil `ci:needs-spec`), o (b) tratar "descripción vacía +
sin página con contenido + sin dependencia verificable" como
evidencia insuficiente para `ready` (cae en R-1), sin crear gap.
La prioridad puede escalar la severidad de un gap existente, nunca
crear uno por sí sola.

Pruebas de regresión propuestas (para cuando se autorice):

1. Incidencia con descripción vacía, sin etiqueta de política → no
   `ready` si R-1/R-6 aplican; en cualquier caso, estado explícito.
2. Dependencia abierta `blocked by` → gap nuevo visible en panel.
3. Dependencia cerrada → `closedDependency` visible o evidencia
   corregida (decidir con R-3).
4. Enlace `relates`/padre Epic sin dependencia → sin gap de bloqueo.
5. Página con storage presente y texto vacío → cobertura degradada,
   no `ready`.
6. Página plantilla real (fixture de payload vivo) → mismo resultado
   que 5, sin depender del título.
7. Fallo de remote links → `unknown`/degradado, nunca `ready` mudo.
8. `truncated=true` → no `ready`.
9. `ready` imposible con sólo la incidencia leída cuando hay páginas
   referenciadas sin contenido.
10. No-regresión: 403 sigue mudo, 404 sigue `brokenLink`, P5/P11
    intactos, cero gaps sin evidencia.

## 9. Limitaciones de verificación en producción

- No se ha reproducido CI-1 en la instancia del usuario. Todo lo
  relativo a esa incidencia es observación del usuario más deducción
  del código.
- Se desconoce el payload real de CI-1: cómo está vinculada CI-2
  (issuelink, padre/Epic u otro mecanismo), si la lectura de remote
  links devolvió la página "Plan del proyecto", con qué URL, y qué
  devuelve el API v2 para esa página (¿`bodyUnavailable`, storage
  presente con texto de plantilla, o ni siquiera referenciada?).
  Por eso la causa del contador "Sources read: 1" queda como
  información insuficiente y D-03/D-04 como posibles defectos.
- "Plantilla" es identificación del usuario. El código no tiene medio
  de confirmarla ni refutarla sin el payload.
- Las pruebas citadas son fixtures locales; la auditoría no ejecutó
  la suite en esta tarea (trabajo de sólo lectura sobre código y
  tests), así que los conteos de cobertura describen el contenido de
  los tests, no una ejecución nueva.
- Los nombres de tipos de enlace en la instancia (posible español u
  otros) no se han contrastado: el mapeo por subcadena
  (`blocks`, `depends`, `relates`) es en inglés. Si la instancia usa
  otros nombres, la ingesta de dependencias podría perder enlaces
  sin dejar rastro. Riesgo adicional no confirmado — debería
  verificarse con un payload real antes de cualquier corrección.

## 10. Confirmación de restricciones

- Sin cambios de código, tests, manifest ni scopes en esta tarea.
- Sin despliegue ni instalación. Sin datos de Atlassian tocados.
- Sin Task 2.7. Sin Task 3. Sin correcciones implementadas.
- Las hipótesis de producción están marcadas como posibles defectos o
  información insuficiente, nunca como defectos confirmados.

**Se requiere autorización explícita del propietario antes de
implementar cualquier corrección de la sección 8.**
