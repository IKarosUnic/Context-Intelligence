# Task 2 — Plan de revisión del contrato de readiness

Plan técnico. **Sin implementación.** Sin cambios de código, tests,
manifest, scopes ni datos. Sin despliegue. Sin Task 2.7. Sin Task 3.

Base: `TASK_2_READINESS_AUDIT.md`, `TASK_2_APPROVED_SPEC.md`,
`DATA_MODEL.md`, tipos y reglas actuales en
`context-intelligence/src/`.

Fecha: 10 de diciembre de 2026.

Decisiones del propietario pendientes antes de implementar (§10).
El plan no las sustituye.

---

## 1. Contrato actual

### 1.1. Dependencias del estado `Ready`

| Pieza | Archivo | Hecho actual |
|---|---|---|
| Estados | `src/core/types.ts:135` | `ready \| gapsFound \| unknown` |
| Cobertura | `src/core/types.ts:137-140` | `sourcesRead`, `sourcesUnreadable`, `truncated` |
| Fórmula | `src/core/rules.ts:291-320` | `unknown` si `sourcesUnreadable > 0` o `sourcesRead === 0`. Si no: `gapsFound` si hay gaps visibles; si no, `ready`. La puntuación vale 1.0 sin gaps visibles. |
| Panel | `src/core/panel.ts:133-138` | Evalúa **sólo los gaps visibles** (P11). `ready` es posible con `hiddenGapCount > 0`. |
| Reglas | `src/core/rules.ts:253-259` | `outdatedDocument`, `missingDocument`, `brokenLink`, `closedDependency`, `noOwner`. Ninguna lee la descripción; ninguna mira dependencia abierta; ninguna exige contenido útil en una página. |
| R19 | `src/core/rules.ts:117` | Una página `bodyUnavailable` no produce `outdatedDocument`. Pero sí cuenta como leída y **no** fuerza `unknown`. Incumple la segunda mitad de R19 (`TASK_2_APPROVED_SPEC.md:98`). |
| Contenido | `src/core/ingest.ts:287-301` | Con storage presente, `bodyState = "present"` aunque el texto convertido sea vacío. Sin campo "tiene contenido". |
| Descubrimiento | `src/adapters/forgeContext.ts:124-131, 205` | Un fallo de remote links se sustituye por lista vacía, sin sumar no legibles. `sourcesRead` incluye 404 y páginas sin cuerpo. |
| Truncado | `src/core/rules.ts:304` | `truncated` se muestra en UI pero **no** interviene en `assess`. |
| Dependencias | `src/core/rules.ts:196-230`; `src/core/graph.ts:50-72` | Sólo actúa una dependencia **cerrada** que cambió después. El vínculo no es visible en el panel: su evidencia `jira:<clave>` nunca entra en el conjunto verificado (`forgeContext.ts:220-222`; prueba P11 en `test/panel.test.ts:75-85`). |
| Padre/Epic | `src/adapters/forgeContext.ts:116`; `src/core/graph.ts:50-72` | El campo `parent` no se solicita. `memberOf` existe en el tipo pero ningún código lo produce. |
| UI | `static/main-custom-ui/src/shared/ContextPanel.tsx:15-19, 105-107`; `context.ts:10` | Etiqueta `Ready — no gaps found`. El parser de UI acepta sólo los tres estados actuales. |
| Persistencia | `src/adapters/repositories.ts:assessments` | Una fila `asm:<workItemId>` por incidencia, sobrescrita en cada petición del panel. |

### 1.2. Defecto central del contrato

El contrato actual mezcla dos preguntas distintas en un solo estado:

1. *¿Qué encontró la detección?* (gaps, ninguno, incompleta).
2. *¿Qué conclusión de evaluación permitía la evidencia?* (`ready`, atención, `unknown`).

Por eso "sin gaps visibles" se lee como "contexto suficiente"
(audit D-02), y una evaluación truncada o con una página vacía puede
declarar `ready` (D-01, D-05).

---

## 2. Contrato propuesto

### 2.1. Separación en dos resultados

**A. Resultado de evaluación** (`Assessment.state`) — qué debe leer el
usuario:

- `ready`
- `needs_attention` (sustituye a `gapsFound`; ver §2.5)
- `unknown`

**B. Resultado de detección** (campo nuevo `Assessment.detection`) —
qué hizo el motor en esta petición:

- `gaps_found` — al menos un gap **visible y verificado** (P11).
- `no_gaps` — cero gaps visibles **y** detección completa (§2.2–2.3).
- `incomplete` — la detección no pudo completarse o la evidencia no
  basta para concluir (§2.3).

**Razones de cobertura** (campo nuevo `Assessment.coverageReasons:
string[]`, códigos cerrados, nunca texto de fuentes):

```text
issue_not_read            issue_unreadable
page_body_unavailable     page_empty
page_forbidden            page_unavailable
page_not_checked          discovery_remote_links_failed
truncated_links           truncated_pages
hidden_gaps_present       insufficient_evidence
```

### 2.2. Cuándo se puede declarar `ready`

`ready` exige **las cinco** condiciones. Si falta una, no hay `ready`.

1. **Detección completa.** Descubrimiento terminado sin fallo:
   descripción leída, remote links leídos con éxito, enlaces de
   incidencia leídos, y ningún límite de enumeración alcanzado
   (enlaces, páginas, remotos). Un canal fallido invalida la
   detección aunque devuelva cero referencias.
2. **Cero gaps visibles.** Ninguna regla produjo un gap cuya
   evidencia se verificó por completo en esta petición (P11).
3. **Cero fuentes esperadas sin contenido útil.** Toda página
   referenciada está en una de estas situaciones:
   - leída **con contenido** (§2.4), o
   - confirmada inexistente (404 ⇒ `brokenLink`, que ya es
     `needs_attention`, no `ready`).
   Una página referenciada vacía, sin cuerpo, sin permiso o con
   error impide `ready`.
4. **Cero truncado.** `truncated === false` en enlaces, páginas y
   descubrimiento. Un resultado truncado nunca es `ready`.
5. **Evidencia esperada presente, sólo cuando una política la exige.**
   La única exigencia automática vigente es la existente:
   la etiqueta `ci:needs-spec` exige una página. Con esa etiqueta,
   `ready` exige además al menos una página referenciada **leída con
   contenido**. Sin la etiqueta no se exige documento alguno, y una
   descripción vacía por sí sola no bloquea `ready` ni crea un gap
   (salvo decisión contraria del propietario, §10).

### 2.3. Cuándo se usa `unknown` y precedencias

Orden de decisión (determinista):

1. Si hubo al menos un gap visible verificado ⇒ `needs_attention`,
   `detection = gaps_found`, aunque otra parte de la detección
   quedara incompleta. Las razones de cobertura se informan igual.
   Justificación: un gap verificado es un hecho probado; la
   incompletitud restante no lo borra.
2. Si no hubo gap visible y la detección está completa y la
   evidencia esperada está presente ⇒ `ready`,
   `detection = no_gaps`.
3. En cualquier otro caso (sin gap visible pero detección
   incompleta, truncada, con fuentes sin contenido, con gaps
   ocultos, o con evidencia esperada ausente) ⇒ `unknown`,
   `detection = incomplete`, con la lista de razones.

Consecuencias buscadas:

- Ausencia de hallazgos **no** es suficiencia: `ready` pasa a
  significar "detección completa, evidencia esperada presente y
  cero gaps".
- Un gap oculto por P11 ya no puede coexistir con `ready`: con
  `hiddenGapCount > 0` y cero gaps visibles, el resultado es
  `unknown` con razón `hidden_gaps_present`. El contador se
  mantiene; no se muestra ningún dato del gap oculto.
- Ninguna fuente nueva se revela: la razón `page_forbidden` lleva
  sólo un código, sin id, título ni URL (P5/P11 intactos).

### 2.4. Representación de fuentes

Estado por fuente dentro de la petición (no se guarda el cuerpo):

| Situación | Representación propuesta | ¿Suma "con contenido"? | Efecto en `ready` |
|---|---|---|---|
| Página leída, texto convertido no vacío | `present` + `hasContent: true` | Sí | Ninguno |
| Página leída, storage presente, texto vacío tras convertir | `present` + `hasContent: false` (o estado `empty`) | No | Bloquea `ready` si está referenciada (`page_empty`) |
| Página leída, sin storage en la respuesta (200) | `bodyUnavailable` | No | Bloquea `ready` (`page_body_unavailable`); completa R19 |
| Página 403 / sin permiso | Sin registro; contador interno | No | Bloquea `ready` (`page_forbidden`), sin revelar la página |
| Página 404 confirmado | Placeholder `missingPageRecord` (actual) | No | Produce `brokenLink` ⇒ `needs_attention` |
| Página timeout / respuesta inválida | Sin registro; contador interno | No | Bloquea `ready` (`page_unavailable`) |
| Página referenciada y no comprobada (límite, fallo previo) | Referencia pendiente | No | Bloquea `ready` (`page_not_checked`) |
| Canal de descubrimiento fallido (remote links) | Razón de cobertura | — | Bloquea `ready` (`discovery_remote_links_failed`); completa D-04 |
| Descripción de incidencia vacía | `descriptionState: empty` en `IssueIngest` (no persistir texto) | No aplica | Sin efecto salvo política `ci:needs-spec` (§2.2.5) |
| Plantilla de Confluence | **No detectable de forma fiable con la API v2 sin verificar en vivo** | — | Se trata como cualquier página: vale sólo su texto. Una plantilla con texto no vacío cuenta como contenido; una vacía o de pura estructura cae en `page_empty`. Prohibido decidir por título. |

Notas:

- `hasContent` se deriva del texto ya convertido
  (`xhtmlToText` devuelve `""` ⇒ vacío). No se guarda el cuerpo ni
  una longitud arbitraria mínima: el umbral propuesto es
  "texto no vacío tras normalizar", sin número mágico nuevo.
- Los contadores de cobertura se separan por tipo para diagnosticar:
  `issueRead`, `pagesWithContent`, `pagesEmpty`,
  `pagesBodyUnavailable`, `pagesNotFound`, `pagesUnreadable`
  (403+error), `pagesNotChecked`. Se retira el `sourcesRead`
  agregado actual, que mezcla 404 y páginas sin cuerpo con lecturas
  reales (D-07).
- Relaciones **confirmadas** frente a **inferidas**:
  - Confirmada: un `issuelink` presente en el payload leído como
    usuario, con su tipo literal y su dirección literal
    (salida por `outwardIssue`, entrada por `inwardIssue`).
  - Confirmada de pertenencia, no de bloqueo: el campo padre/Epic,
    si se ingiere, produce `memberOf`. Nunca se convierte en
    dependencia bloqueante.
  - Inferida (prohibida como base de gap): deducir bloqueo desde
    `linksTo` ("relates"), desde pertenencia a Epic, desde
    prioridad o desde estado abierto.
  - La clasificación por subcadena en inglés (`blocks`, `depends`)
    es hoy una heurística no contrastada con la instancia. Antes de
    tocar reglas hay que capturar los nombres reales de tipos de
    enlace de la instancia (§6, paso 0). Si no casan, la ingesta los
    cuenta como `linksTo` sin evidencia y se deja razón de
    cobertura, no un silencio.

### 2.5. Nombre del estado y puntuación

- **Estado:** se propone renombrar `gapsFound` → `needs_attention`
  en el contrato v2, con lectura dual (el parser acepta ambos
  valores; se escribe sólo el nuevo). Las filas almacenadas son una
  por incidencia y se sobrescriben en cada petición: la "migración"
  es de lectura, sin reescritura. Coste bajo; lo decide el
  propietario (§10). Alternativa conservadora: mantener el valor
  interno y cambiar sólo la etiqueta de UI.
- **Puntuación:** con detección incompleta, un número sugiere una
  medida que no existe. Propuesta: `score: number | null`; `null`
  cuando `detection = incomplete`; penalización por severidad
  (sin cambios) cuando es `gaps_found`; `1` sólo en `ready`.
  Es un cambio de contrato que hay que aprobar (§10).

---

## 3. Matriz de estados y transiciones

Entradas por petición. Salida: detección + evaluación.

| # | Gaps visibles | Detección completa | Evidencia esperada (§2.2.5) | Truncado/fallo descubrimiento | Detección | Evaluación |
|---|---|---|---|---|---|---|
| 1 | ≥1 | cualquiera | cualquiera | cualquiera | `gaps_found` | `needs_attention` |
| 2 | 0 | sí | presente | no | `no_gaps` | `ready` |
| 3 | 0 | no (página vacía/sin cuerpo/403/error/no comprobada) | — | — | `incomplete` | `unknown` |
| 4 | 0 | sí en lecturas, pero canal de descubrimiento fallido | — | sí | `incomplete` | `unknown` |
| 5 | 0 | completa en lo leído, pero truncada | — | sí | `incomplete` | `unknown` |
| 6 | 0 | sí | ausente (`ci:needs-spec` sin página con contenido) | no | `incomplete` salvo que ya exista `missingDocument` | `unknown` (o `needs_attention` si la regla de documento ausente dispara, fila 1) |
| 7 | 0 visibles, ≥1 oculto (P11) | cualquiera | — | — | `incomplete` | `unknown` |
| 8 | Incidencia no legible | — | — | — | `incomplete` | Respuesta degradada sin assessment (actual, sin cambio) |

Transiciones de una petición a la siguiente: ninguna fila guardada
gobierna la nueva. Cada petición del panel recalcula desde lecturas
`asUser` actuales; las filas almacenadas son historial y puntos de
comparación (`lastCheckedAt`), nunca prueba de acceso (P11).

---

## 4. Correcciones técnicas prioritarias (orden del plan)

| Orden | Corrección | Cierra | Tipo |
|---|---|---|---|
| 0 | Capturar payload real de la instancia (sólo lectura, sin código): tipos de enlace y frases direccionales, campo padre/Epic disponible, qué devuelve la API v2 para la página plantilla y para una página sin cuerpo | D-03, D-04 causales; §2.4 heurística | Investigación, puerta previa |
| 1 | **Completar R19:** página `bodyUnavailable` ⇒ cobertura degradada con razón `page_body_unavailable`; nunca dejar `ready` | D-01 | Correctivo dentro de la spec aprobada |
| 2 | **Contenido útil:** `hasContent` al ingerir; página presente-pero-vacía ⇒ `page_empty`, bloquea `ready`. Distingue "existe" de "aporta contenido" sin detectar plantillas por título | D-02 (parte de contenido) | Correctivo + campo nuevo opcional |
| 3 | **Truncado y descubrimiento:** `truncated`, fallo de remote links y referencias no comprobadas bloquean `ready` (§2.3 filas 4–5); separar contadores por tipo | D-04, D-05, D-07 | Correctivo |
| 4 | **Separar detección/evaluación** en `assess` y panel (§2.1–2.3), incluida la precedencia y el bloqueo por gaps ocultos | D-02, D-06 | **Cambio de contrato** (§10) |
| 5 | **Dependencia cerrada visible:** decidir la evidencia de `closedDependency`. Opción A (recomendada): evidencia `[issue]` — la propia incidencia leída contiene el enlace y su estado resumido ya viajó en el payload del usuario; la explicación cita la clave vinculada desde ese payload verificado. Opción B: leer la incidencia vinculada `asUser` de forma acotada y verificarla (más peticiones). Con A, el gap deja de ser oculto permanente | D-06 | Correctivo con cambio de ids de gap (§5) |
| 6 | **Padre/Epic:** pedir `parent` en la misma petición Jira (mismo scope `read:jira-work`) y mapear a `memberOf`. Sólo grafo/navegación; jamás bloqueo | D-03 | Ampliación sin scopes nuevos; confirmar en paso 0 que el campo viaja con el scope actual |
| 7 | **Dependencia abierta:** NO se incluye en esta revisión salvo aprobación expresa. Si se aprueba: regla separada, sólo para dependencia confirmada entrante (`dependsOn` entrante o `blocks` inward), destino no `done`, incidencia no `done`; nunca para `linksTo`, `memberOf`, prioridad ni parentesco. Requiere su propia decisión (§10) y prueba con payload real | — (regla nueva) | Cambio de spec, fuera del núcleo correctivo |
| 8 | **Descripción vacía:** sin regla nueva por defecto. Sólo bloquea `ready` vía §2.2.5 cuando exista política explícita. La prioridad nunca crea un gap; a lo sumo, decisión futura de severidad | §2.2.5 | Decisión de producto (§10) |

Seguridad y procedencia se preservan en todo el plan: lecturas
`asUser` únicamente, P5 (sin texto de `asApp`), P11 (nada visible sin
verificación en la petición), razones de cobertura como códigos sin
identificadores de fuentes no legibles, y evidencia obligatoria por
gap (invariante actual, sin cambios).

---

## 5. Cambios por archivo (cuando se autorice)

| Archivo | Cambio previsto |
|---|---|
| `context-intelligence/src/core/types.ts` | `AssessmentState` v2 (`needs_attention`); `Assessment.detection`; `Assessment.coverageReasons`; cobertura con contadores por tipo; `score: number \| null`; `SourceRecord.hasContent?` opcional. Sin tipos de entidad nuevos. |
| `src/core/policy.ts` | Sin umbrales nuevos salvo que el propietario apruebe un mínimo de contenido (no recomendado, §2.4). Posible `ruleVersion: "v2"`. |
| `src/core/ingest.ts` | Calcular `hasContent` del texto convertido; `descriptionState` en `IssueIngest`; `parentRef` desde `fields.parent` si el paso 0 lo confirma; propagar el resultado de remote links (éxito/fallo) en vez de lista vacía silenciosa. |
| `src/core/rules.ts` | `assess` nuevo con precedencia §2.3; `missingDocument` no se satisface con páginas vacías/sin cuerpo cuando hay `ci:needs-spec`; evidencia de `closedDependency` según decisión de §4.5. Las cinco reglas restantes sin cambios de criterio. |
| `src/core/panel.ts` | Pasar detección y razones ya calculadas; `ready` imposible con gaps ocultos; respuesta degrada a `unknown` con razones. |
| `src/core/graph.ts` | Edge `memberOf` desde `parentRef`. Sin cambio en el resto del mapeo ni en la semántica de `linksTo`. Si el paso 0 revela nombres de enlace no ingleses, ajustar el mapeo con los literales reales y su prueba. |
| `src/adapters/forgeContext.ts` | Contadores por tipo (§2.4); resultado de remote links a la cobertura; referencias no comprobadas contadas; pedir `parent` en `fields`. Sin scopes ni llamadas nuevas salvo la Opción B de §4.5 (sin recomendar). |
| `src/core/versioning.ts` | `applySourceVersion`: los campos nuevos provienen siempre de la lectura entrante (como `bodyState`); una fila antigua sin `hasContent` no se trata como "con contenido". |
| `src/adapters/repositories.ts` | Sin cambios de repositorio: las filas `ci-assessment` y `ci-source` aceptan campos aditivos. Confirmar el límite de 240 KiB por valor tras añadir campos (los valores actuales están muy por debajo). |
| `static/main-custom-ui/src/shared/context.ts` | Parser v2: acepta `needs_attention` y `gapsFound`; lee `detection`, `coverageReasons` y los contadores nuevos; ante un valor desconocido degrada a `unknown`, nunca a `ready`. |
| `static/main-custom-ui/src/shared/ContextPanel.tsx` | Etiquetas: `ready` → "Ready — checked, no gaps found" (sólo con detección completa); `needs_attention` → "Needs attention"; `unknown` → "Not enough evidence to check" + razones en texto llano. Nunca mostrar códigos crudos como si fueran fuentes. |
| `src/resolvers/context.ts` | Sin cambio de petición. La respuesta gana campos aditivos: **cambio de contrato de resolver aditivo**, compatible con clientes tolerantes. |
| Docs miembras del cambio | Enmienda a `TASK_2_APPROVED_SPEC.md` (R19 completada, contrato v2), `DATA_MODEL.md` (Assessment), `PRODUCT_SPECIFICATION.md` (jornada 1). Mantener los informes históricos; añadir nota de corrección, no reescribirlos. |

**Manifest y scopes:** sin cambios. El campo `parent` viaja en la
misma petición `read:jira-work` ya aprobada; el paso 0 debe
confirmarlo en vivo antes de codificar. Ningún evento, webhook,
scope `write:*`, relay ni fallback `asApp` entra en este plan.

---

## 6. Compatibilidad y migración

| Aspecto | Conclusión |
|---|---|
| Tipos/modelos | Aditivos salvo dos rupturas controladas: nombre `gapsFound → needs_attention` y `score` nulo en incompleto. Ambas con lectura dual en la UI. |
| Datos históricos | `ci-source` antiguas sin `hasContent`: se tratan como contenido desconocido (no cuentan como con contenido) hasta la siguiente lectura, que ocurre en cada petición del panel. `ci-assessment` antiguas: lectura dual; se sobrescriben por uso normal. No hace falta migración por lotes ni reescritura. |
| Gaps históricos | Si cambia la evidencia de `closedDependency` (§4.5), cambian sus ids (hash de evidencia). La reconciliación actual ya resuelve los ids ausentes al recalcular (`forgeContext.ts`); los viejos quedan resueltos, los nuevos se crean. Sin borrado. |
| KVS / almacenamiento | Mismas entidades y claves. Sin migración. Verificar tamaño por valor tras los campos nuevos. |
| Contrato de resolver | Aditivo en la respuesta; la petición no cambia. Un cliente antiguo con parser estricto fallaría ante `needs_attention`: por eso la UI propia se actualiza en el mismo cambio y el parser degrada lo desconocido a `unknown`. |
| UI | Obligatoria en el mismo cambio: etiquetas y parser (§5). |
| Especificación aprobada | Sí cambia: enmienda expresa (no editar en silencio). R19 se **completa** (eso devuelve el código a la spec), pero §2.2–2.3 y el estado nuevo son contrato nuevo que necesita aprobación del propietario. |
| Rollback | Volver al binario anterior deja filas con campos extra ignorados por el código viejo al leer (salvo el valor `needs_attention`, que el parser viejo trataría como desconocido). Como las filas de assessment se recalculan por petición, el efecto se autocorrige al volver a desplegar v1 si hiciera falta. |

---

## 7. Pruebas de regresión necesarias

Todas con fixtures, sin HTTP (`node:test`, como la suite actual).
Cada caso afirma detección **y** evaluación, no sólo gaps.

| ID | Escenario | Esperado (contrato propuesto) |
|---|---|---|
| RC-1 | Incidencia sin descripción, sin `ci:needs-spec`, sin páginas, descubrimiento completo | `no_gaps` + `ready`. La descripción vacía no crea gap ni bloquea sola (§2.2.5). |
| RC-2 | Incidencia sin descripción **con** `ci:needs-spec`, sin páginas | `missingDocument` visible ⇒ `gaps_found` + `needs_attention` (comportamiento actual conservado). |
| RC-3 | Incidencia sin documentos, sin etiqueta, sin referencias | `no_gaps` + `ready`. No se inventa un requisito de documento. |
| RC-4 | Página Confluence vacía (storage presente, texto vacío), referenciada | Sin `outdatedDocument`; `incomplete` + `unknown`, razón `page_empty`. **Nunca `ready`.** |
| RC-5 | Página sin cuerpo (`bodyUnavailable`), referenciada | Sin `outdatedDocument`; `incomplete` + `unknown`, razón `page_body_unavailable`. Cierra RC de R19 (hoy sólo se prueba la mitad de la regla). |
| RC-6 | Página inaccesible (403), referenciada | Sin gap, sin id/título/URL en la respuesta; `incomplete` + `unknown`, razón `page_forbidden`. |
| RC-7 | Página con contenido útil y vigente (más nueva que el umbral no se cumple) | `no_gaps` + `ready`, score 1. |
| RC-8 | Página con contenido útil pero reciente frente a la incidencia | `outdatedDocument` ⇒ `gaps_found` + `needs_attention` (sin regresión). |
| RC-9 | Dependencia abierta confirmada (objetivo `new`, enlace entrante `depends`/`blocks`), **si** la regla §4.7 se aprueba | Gap de la regla nueva visible ⇒ `needs_attention`. Si no se aprueba: sin gap, y la prueba fija ese hecho (no se afirma bloqueo). |
| RC-10 | Dependencia cerrada (`done`, cambió después) | `closedDependency` **visible** según §4.5 ⇒ `needs_attention`. Hoy queda oculto (P11 lo documenta). |
| RC-11 | Relación inversa: esta incidencia bloquea a otra (saliente) | Sin gap de dependencia para esta incidencia. |
| RC-12 | Enlace genérico `relates` y/o pertenencia a Epic (`memberOf`), destino abierto | Sin gap de bloqueo. `ready` posible si el resto cumple §2.2. |
| RC-13 | Resultado truncado (enlaces o páginas sobre el límite), cero gaps | `incomplete` + `unknown`, razón `truncated_*`. Nunca `ready`. |
| RC-14 | Error parcial de lectura (1 de 2 páginas con timeout), cero gaps | `incomplete` + `unknown`, razón `page_unavailable`. |
| RC-15 | Error parcial **con** otro gap visible confirmado | `gaps_found` + `needs_attention` (precedencia §2.3.1), con la razón de cobertura presente. |
| RC-16 | Fallo de remote links con página existente no descubierta | `incomplete` + `unknown`, razón `discovery_remote_links_failed`. Nunca `ready` mudo. |
| RC-17 | Usuario sin permisos sobre una fuente referenciada | Igual que RC-6; además, cero texto de esa fuente en la respuesta serializada (P5). |
| RC-18 | Sin gaps visibles pero sin evidencia suficiente (síntesis del caso CI-1): descripción vacía + página referenciada con storage presente y texto de plantilla vacío | `incomplete` + `unknown`. Es la regresión central del audit (D-01/D-02). |
| RC-19 | `ready` con `hiddenGapCount > 0` (gap almacenado no verificado) | Imposible: `incomplete` + `unknown`, razón `hidden_gaps_present`. |
| RC-20 | Plantilla con texto no vacío (forma segura) | Cuenta como contenido; sin heurística por título. Resultado igual que RC-7 si está vigente. |
| RC-21 | Sin regresiones de seguridad | 403 mudo, 404 ⇒ `brokenLink` con evidencia sólo de la incidencia, cero gaps sin evidencia, P5/P11 intactos, ids estables y orden determinista (conserva R16/R17/S7 salvo el id de `closedDependency` si cambia §4.5). |

Cobertura actual que se endurece al implementar: extender R19
(`test/rules.test.ts:110`) con la mitad de cobertura; añadir los
casos de `page_empty` y plantilla (hoy sin fixture); añadir
dependencia abierta e inversa, truncado con cero gaps, fallo de
remote links y `ready` con gaps ocultos a `test/panel.test.ts`
(hoy el camino feliz exige fuentes completas pero no prueba los
cuatro caminos de falso `ready` del audit, §7 del audit).

---

## 8. Riesgos

| Riesgo | Impacto | Mitigación en el plan |
|---|---|---|
| Semántica real de enlaces en la instancia (idioma, nombres direccionales) desconocida | Dependencias reales invisibles o reglas nuevas mal fundadas | Paso 0 con payload real antes de cualquier regla; prohibido inferir bloqueo (§2.4). Hasta entonces, RC-9 queda en suspenso. |
| Campo padre/Epic no disponible con el scope actual o con nombre distinto por instalación | `memberOf` vacío pese a pedirse | Confirmar en paso 0; si no viaja, D-03 se documenta como límite, sin scopes nuevos. |
| Más resultados `unknown` en issues reales (páginas 403 frecuentes por diseño P5) | El panel dirá "not enough evidence" a menudo; es honesto pero cambia la percepción | Es el comportamiento ya vigente para 403 en `assess`; el plan sólo deja de maquillarlo como `ready` en los demás casos. Comunicar en la nota de cambio. |
| Plantillas con texto | Una página plantilla con texto cuenta como contenido útil | Límite declarado: sin API que marque plantillas, no se inventa detección (§2.4). El caso vacío/estructural sí queda cubierto. |
| Cambio de contrato visible para consumidores futuros (global page, Rovo) | Nada los consume hoy fuera del panel (búsqueda en `src/`: sólo `panel.ts` llama a `assess`) | Campos aditivos + lectura dual; documentar v2 en la enmienda de spec. |
| Regresión de ids de gap si cambia la evidencia de `closedDependency` | Gaps viejos resueltos y nuevos creados; ruido en historial | La reconciliación actual ya lo soporta (§6); probar RC-10 y la resolución del id viejo. |
| Alcance: tocar tipos, ingest, reglas, panel, UI y docs a la vez | Superficie amplia para un cambio | Orden §4 en pasos verificables por suite; ningún paso exige a la vez el siguiente. El paso 0 puede detener el plan. |

---

## 9. Orden de implementación (cuando se autorice)

1. **Decisiones §10** firmadas. Sin ellas, no empezar.
2. **Paso 0 de evidencia:** captura de payload real (sólo lectura):
   tipos de enlace, `parent`, página plantilla, página sin cuerpo.
   Registrar literales y estructura, nunca secretos.
3. **Tipos e ingest:** `hasContent`, `descriptionState`, contadores
   por tipo, `parentRef`, resultado de remote links (§5). Pruebas
   de ingest y grafo nuevas (RC-4/5 en ingesta, RC-12 en grafo).
4. **Cobertura y `assess`:** detección/evaluación separadas,
   precedencias §2.3, R19 completa, truncado y ocultos bloquean
   `ready` (§2.2). Pruebas RC-1 a RC-8, RC-13 a RC-19.
5. **Evidencia de `closedDependency`** (§4.5, Opción A si se elige)
   y, sólo si se aprobó, regla de dependencia abierta (§4.7).
   Pruebas RC-9 a RC-12.
6. **Panel y UI:** razones en lenguaje llano, etiquetas nuevas,
   parser dual (§5). Pruebas de panel actualizadas.
7. **Documentación:** enmienda de `TASK_2_APPROVED_SPEC.md`,
   `DATA_MODEL.md` y `PRODUCT_SPECIFICATION.md`; nota en informes
   históricos afectados, sin reescribirlos.
8. **Validación:** suite completa (136 actuales + RC), typecheck,
   build backend y frontend. Ningún despliegue dentro de esta tarea;
   la verificación en vivo requerirá su propia autorización.

---

## 10. Decisiones del propietario (bloqueantes)

| # | Decisión | Opciones | Recomendación del plan |
|---|---|---|---|
| 1 | Separación detección/evaluación y precedencias §2.3 | Aprobar / mantener contrato actual | Aprobar (§2.1–2.3). Es el núcleo del arreglo. |
| 2 | Renombrar `gapsFound` → `needs_attention` | Renombrar con lectura dual / mantener valor interno y cambiar sólo la etiqueta | Renombrar; coste bajo y nombre claro (§2.5). |
| 3 | `score` nulo cuando la detección es incompleta | `number \| null` / mantener número con significado documentado | Nulo en incompleto (§2.5). |
| 4 | Evidencia de `closedDependency` (§4.5) | A: sólo la incidencia / B: leer la vinculada | A. Simple, determinista, sin peticiones extra. |
| 5 | Regla de dependencia abierta (§4.7) | Nueva regla tras paso 0 / no crearla en esta revisión | Decidir **después** del paso 0, con literales reales. No es correctivo: es producto nuevo. |
| 6 | Descripción vacía | Sin efecto salvo política (§2.2.5) / nuevo gap o requisito de descripción | Sin efecto salvo política explícita. No convertir un campo vacío en requisito arbitrario. |
| 7 | Contenido mínimo de página | Texto no vacío / longitud mínima por política | Texto no vacío. Sin número mágico (§2.4). |
| 8 | `parent` → `memberOf` (§4.6) | Ingerir como pertenencia / no ingerir | Ingerir como pertenencia, nunca como bloqueo; confirmar en paso 0. |

## 11. Criterios verificables de aceptación (para la implementación)

1. Ninguna petición devuelve `ready` con: página referenciada vacía,
   sin cuerpo, sin permiso, en error o no comprobada; truncado;
   fallo de remote links; gaps ocultos; o evidencia esperada ausente
   bajo `ci:needs-spec` (RC-4, RC-5, RC-6, RC-13, RC-14, RC-16,
   RC-18, RC-19).
2. Toda respuesta con assessment lleva `detection` y
   `coverageReasons`; en `incomplete`, `score` es nulo (si se aprueba
   la decisión 3).
3. Un gap visible confirmado produce `needs_attention` aunque el
   resto de la detección sea incompleto (RC-15).
4. R19 queda completa: `bodyUnavailable` ⇒ sin `outdatedDocument`
   **y** cobertura degradada (RC-5).
5. `closedDependency` es visible en el panel o queda documentado
   como oculto por decisión expresa (RC-10).
6. Pertenencia a Epic y enlaces genéricos nunca producen un gap de
   bloqueo (RC-12); la dependencia abierta sólo bloquea si la
   decisión 5 la aprueba y el paso 0 confirma la semántica (RC-9).
7. Cero fugas: ningún id, título, URL ni texto de una fuente sin
   permiso aparece en la respuesta (RC-6, RC-17, RC-21).
8. Compatibilidad: el parser de UI acepta filas y respuestas v1
   (`gapsFound`) sin mostrarlas como `ready`; no hay migración por
   lotes (§6).
9. Suite completa verde (136 previas ajustadas sólo donde el
   contrato aprobado cambia, más RC-1 a RC-21), typecheck y ambos
   builds en verde. Sin cambios de manifest ni scopes.
10. Verificación en el sitio Atlassian con los casos RC-4, RC-18 y,
    si aplica, RC-9/RC-10, bajo autorización separada. Hasta
    entonces, lo vivo se declara `NOT VERIFIED` en los informes.

---

## 12. Confirmación de restricciones de esta tarea

- Sin cambios de código, tests, manifest ni scopes.
- Sin despliegue ni instalación. Sin datos de Atlassian alterados.
- Sin Task 2.7. Sin Task 3. Sin correcciones implementadas.
- Las decisiones de §10 quedan para el propietario.

**Se espera autorización explícita antes de implementar cualquier
parte de este plan.**
