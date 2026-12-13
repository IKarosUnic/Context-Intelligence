# PHASE_0_CLOSURE.md — Cierre documental de Phase 0 y siguiente bloque local

Fecha: 11 Dec 2026. Autor: Freebuff/Buffy (revisión independiente).
Coordinador e integrador: Antigravity. Este informe no implementa código.

## 0. Decisión de cierre

Phase 0 se cierra **documentalmente** con la evidencia existente.
La ausencia de evidencia live no bloquea el trabajo local.
La ausencia de evidencia live tampoco se presenta como validación live.

- `PHASE_0_CAPTURE.ps1` queda **archivado como tarea opcional** para una
  única sesión futura del propietario. No se crea ni se prueba de nuevo.
  No se ejecuta ninguna captura en este bloque.
- Ninguna regla nueva de dependencias se implementa en este cierre.
- Phase B no se inicia. Requiere autorización del propietario.
- Manifest, scopes, eventos, instalaciones y despliegues no cambian.

## 1. Etiquetas de evidencia

| Etiqueta | Significado |
|---|---|
| VERIFIED_IN_CODE | Leído directamente en el código fuente de este repo |
| VERIFIED_WITH_SYNTHETIC_TESTS | Probado localmente con fixtures sintéticas o fakes, sin red |
| VERIFIED_IN_OFFICIAL_DOCUMENTATION | Confirmado en documentación oficial de Atlassian, no en este sitio |
| VERIFIED_LIVE | Confirmado contra el sitio real. **Nada tiene esta etiqueta hoy** |
| PENDING_LIVE_EVIDENCE | Necesita payload real de este sitio. No bloquea trabajo local |

## 2. Consolidación de las 7 fuentes de Phase 0 + Phase A

Fuentes: `PHASE_0_ATLASSIAN_EVIDENCE.md`, `PHASE_0_JIRA_FINDINGS.md`,
`PHASE_0_CONFLUENCE_FINDINGS.md`, `PHASE_0_FORGE_VALIDATION.md`,
`PHASE_0_DECISION_RESOLUTION.md`, `PHASE_0_TEST_FIXTURES.md`,
`PHASE_0_IMPLEMENTATION_REQUIREMENTS.md`, más Phase A
(`PROJECT_VALIDATION.md`, `PROJECT_DECISIONS.md`, `PROJECT_STATE.md`).

### 2.1 Inventario técnico

| Afirmación | Etiqueta | Base |
|---|---|---|
| Manifest: 2 superficies Custom UI, 1 resolver, 2 handlers de trigger, 5 eventos (Jira created/updated/deleted; Confluence created/updated) | VERIFIED_IN_CODE | `context-intelligence/manifest.yml` |
| Scopes: `read:jira-work`, `read:confluence-content.summary`, `read:page:confluence`, `storage:app`. Sin scope de escritura ni de búsqueda | VERIFIED_IN_CODE | manifest.yml |
| Evento de borrado de página Confluence ausente a propósito (exige scope de escritura fuera del set aprobado) | VERIFIED_IN_CODE + VERIFIED_IN_OFFICIAL_DOCUMENTATION | `src/events/confluence.ts`, docs de eventos Forge |
| Núcleo determinista puro (ingest, graph, 5 reglas, panel P11, propagation, pageReads, authz, versioning, audit, events) sin `@forge/llm` | VERIFIED_IN_CODE | `src/core/` |
| Contrato Phase A v2: split detection/evaluation, `score: number\|null`, razones de cobertura cerradas, contadores por tipo, `hasContent`, parser UI tolerante con cross-check | VERIFIED_IN_CODE + VERIFIED_WITH_SYNTHETIC_TESTS | `src/core/rules.ts`, `panel.ts`, `types.ts`; 182 tests |
| Adaptadores: panel solo `asUser`, triggers solo `asApp` con relectura e idempotencia, KVS `storage:app`, impact delivery | VERIFIED_IN_CODE + VERIFIED_WITH_SYNTHETIC_TESTS | `src/adapters/forgeContext.ts`, `forgeTrigger.ts`, `eventPipeline.ts` |
| 182/182 tests pasan; typecheck y builds en verde (sesión previa, no re-corrido hoy) | VERIFIED_WITH_SYNTHETIC_TESTS (histórico) | `PROJECT_VALIDATION.md` 11 Dec 2026 |
| Estado de despliegue: Development v3, ambas instalaciones Up-to-date | PENDING_LIVE_EVIDENCE | Reporte del propietario; sin login en esta terminal (`forge whoami` → Not logged in) |
| Aceptación live del scope `read:page:confluence` para `body.storage` | PENDING_LIVE_EVIDENCE | El propio manifest lo marca no confirmado por lint ni por llamada live |
| Entrega real de eventos (frecuencia, errores, latencia) | PENDING_LIVE_EVIDENCE | Sin captura ni edición de prueba del propietario |

### 2.2 Jira

| Afirmación | Etiqueta | Base |
|---|---|---|
| El panel pide solo `summary,description,status,assignee,issuetype,labels,updated,issuelinks` (+ remotelinks aparte); el trigger pide el mismo set | VERIFIED_IN_CODE | `forgeContext.ts`, `forgeTrigger.ts` |
| Nunca se piden `parent`, `priority`, `reporter`, `project`, `components`, `fixVersions`, `created` ni ningún campo custom | VERIFIED_IN_CODE | code_search en `src/`: única coincidencia es el chequeo `issuetype==="epic"` en `rules.ts:271` |
| `ingestJiraIssue` lee de cada enlace: nombre de tipo en minúsculas, dirección por presencia de `outwardIssue`/`inwardIssue`, y —solo si el objetivo trae `fields`— `statusCategory` y `updated` | VERIFIED_IN_CODE | `src/core/ingest.ts:152` |
| El mapeo a grafo es por subcadena (`blocks`/`blocked`/`depends`/`relates`/`cloners`); todo lo demás se descarta | VERIFIED_IN_CODE | `src/core/graph.ts edgeFromIssueLink` |
| Dirección e semántica de enlaces: la API expone etiquetas `inward`/`outward` del tipo; el significado es de la UI, no de los nombres de campo `inwardIssue`/`outwardIssue` | VERIFIED_IN_OFFICIAL_DOCUMENTATION | Guía oficial "Jira issue linking model" (developer.atlassian.com) |
| Literales reales de tipos de enlace en este sitio (p. ej. `Blocks` / `is blocked by` / `blocks`), y si el objetivo incrustado trae `statusCategory`+`updated` | PENDING_LIVE_EVIDENCE | Ningún payload real obtenido |
| Payload de eventos Jira: `issue` con `customFields` espejo de `fields`, scope `read:jira-work`; existen eventos de enlace no suscritos | VERIFIED_IN_OFFICIAL_DOCUMENTATION | Referencia de eventos Forge |

### 2.3 Confluence

| Afirmación | Etiqueta | Base |
|---|---|---|
| Lectura v2 `body-format=storage`; body ausente → `bodyUnavailable`, nunca vacío falso; `hasContent` exige texto convertido no vacío (D7) | VERIFIED_IN_CODE + VERIFIED_WITH_SYNTHETIC_TESTS | `ingest.ts`, fixtures sintéticas |
| El código no lee `status` ni `subtype` de la página; archivada/borrada/plantilla no se distinguen hoy | VERIFIED_IN_CODE | `ingestConfluencePage` lee id/title/spaceId/version/_links |
| Contadores por resultado separados: con contenido / vacía / sin body / 404 / 403 (sin registro, sin fuga) / no comprobada; solo 404 confirmado crea gap `brokenLink` | VERIFIED_IN_CODE + VERIFIED_WITH_SYNTHETIC_TESTS | `src/core/pageReads.ts`, `authz.ts`, `panel.ts` |
| Objeto página v2 trae `status` (current/archived/trashed/deleted/historical/draft), `parentId`, `subtype`, `version`, `body.storage`; permiso: ver página y espacio | VERIFIED_IN_OFFICIAL_DOCUMENTATION | Referencia REST v2 de Confluence |
| Si este sitio responde 404 (y no 403) para páginas restringidas, `brokenLink` afirmaría en falso una ausencia | PENDING_LIVE_EVIDENCE | Riesgo identificado; se resuelve con una captura de estados |
| Eventos Confluence created/updated suscritos; deleted/trashed/archived existen en la plataforma pero no se usan | VERIFIED_IN_CODE (suscripción) + VERIFIED_IN_OFFICIAL_DOCUMENTATION (catálogo) | manifest.yml, docs de eventos |

### 2.4 Forge e identidad

| Afirmación | Etiqueta | Base |
|---|---|---|
| Panel: solo `asUser()`. Triggers: solo `asApp()`, guardan hashes/versiones, sin texto; el payload aporta solo el id y siempre se relee | VERIFIED_IN_CODE | `forgeContext.ts`, `forgeTrigger.ts`, `eventPipeline.ts` |
| `asApp` ignora restricciones del usuario; impersonación `asUser(accountId)` desde triggers exige `allowImpersonation: true` por scope — ausente en este manifest | VERIFIED_IN_OFFICIAL_DOCUMENTATION + VERIFIED_IN_CODE (ausencia) | Docs de eventos/fetch Forge; manifest.yml |
| Bridge Custom UI: siempre con el usuario actual; no hay equivalente `asApp` en `@forge/bridge` | VERIFIED_IN_OFFICIAL_DOCUMENTATION | Docs `requestJira` del bridge |
| Storage KVS por instalación, filas con `cloudId`, tenant mismatch rechazado | VERIFIED_IN_CODE | `src/core/events.ts`, `kvsBackend.ts` |
| Límites KVS documentados (240 KiB/valor, claves 500, profundidad) codificados en `POLICY_V1` | VERIFIED_IN_OFFICIAL_DOCUMENTATION (origen 10 Dec 2026) + VERIFIED_IN_CODE | `src/core/policy.ts` |

### 2.5 Pruebas y fixtures

| Afirmación | Etiqueta | Base |
|---|---|---|
| 7 fixtures en `test/fixtures/` son sintéticas, escritas a mano; ninguna es un payload real | VERIFIED_IN_CODE | `test/fixtures/*.json` |
| Cobertura local: ingest, rules, panel, pageReads, authz, pipeline, propagation, UI parser (182 tests) | VERIFIED_WITH_SYNTHETIC_TESTS | `test/*.test.ts` |
| Nada está verificado contra Atlassian real | — (negación verificada) | Sin login en ninguna sesión de agente hasta hoy |

## 3. Decisiones

| Decisión | Estado tras Phase 0 | Motivo con evidencia |
|---|---|---|
| D4 — dependencia cerrada visible en panel | **PENDING_LIVE_EVIDENCE** | En código la regla existe pero el gap nunca supera P11: el bloqueante nunca entra en `verifiedSourceIds` (`forgeContext.ts` solo verifica issue + páginas). Además depende de literales de enlace y de `statusCategory`/`updated` incrustados, no confirmados en este sitio. No se inventa resolución |
| D5 — regla de dependencia abierta | **Rechazada por ahora** | Un enlace abierto es una relación, no un defecto. Convertirlo en gap es política del propietario, no un hecho del payload. Requiere literales confirmados + aprobación |
| D8 — `parent` → `memberOf` (parent/Epic) | **PENDING_LIVE_EVIDENCE** | El código no pide `parent` ni ningún campo custom de Epic. El id del campo Epic Link es configuración del sitio (Company-Managed) o `parent` (Team-Managed). Sin captura no hay id verificable. `memberOf` sigue type-only |
| Permisos / no fuga | Confirmada en código; comportamiento 403-vs-404 en este sitio: PENDING_LIVE_EVIDENCE | `authz.classifyStatus` + P11 verificados; el riesgo 404-por-restringida queda abierto |
| Páginas borradas (sin evento) | Restricción confirmada; mapeo fino (410/`status:deleted`): PENDING_LIVE_EVIDENCE | Hoy solo se descubre por relectura 404 → `brokenLink` |
| Plantillas | PENDING_LIVE_EVIDENCE | Nada distingue una plantilla hoy; `subtype` v2 es candidato sin confirmar en sitio |

## 4. Auditoría multiagente (estado real, sin confundir archivos con interoperabilidad)

Verificado hoy con Graphify CLI local (grafo existente, 573 nodos / 1427 aristas, git `ba9be0c`, sin regenerar):

- `graphify query "closedDependency panel verifiedSourceIds"` → `closedDependencyGaps` (rules.ts:231), `panel.ts`, `buildIssueContextResponse`, `forgeContext.ts`, tests asociados.
- `graphify query "descriptionUnavailable forgeContext fields"` → `forgeContext.ts` + `buildTextFields`.
- `graphify path processEvent DetectionResult` → ambiguo entre core y UI (2 nodos); se resuelve con `path::Symbol`.

| Capacidad | Antigravity | Graphify | Freebuff |
|---|---|---|---|
| Rol real | Coordinador e integrador único (declara INTEGRATED) | Grafo de código local de solo lectura; navegación/impacto | Investigador y revisor independiente; ejecuta tareas propias |
| Conexión real | Archivos compartidos en el repo + este contrato | CLI local: `query`/`explain`/`path` sobre `graphify-out/graph.json` | lee/escribe los mismos archivos; sin CLI propio en PATH (Desktop) |
| Lo que NO existe | Mensajería directa agente↔agente | MCP activo dentro de agentes | Canal directo con Antigravity |
| Evidencia | `PROJECT_*`, `MULTI_AGENT_*` en disco | 573n/1427e; consultas reproducibles en `PROJECT_VALIDATION.md` | Informes `FREEBUFF_*`, `MULTI_AGENT_*_REPORT.md` |

Interoperabilidad honesta: contrato por archivos (`AGENTS.md` + `PROJECT_*` +
`MULTI_AGENT_CONTRACT.md`), un dueño por tarea, Antigravity integra.
Compartir archivos no es mensajería; el plan de §6 usa solo lo que existe.

## 5. Hallazgos de código que sí permiten trabajo local ya

1. **`descriptionUnavailable` está hardcodeado a `false`** en el panel
   (`forgeContext.ts:270`), aunque `panel.ts` y `rules.ts` ya aceptan la
   señal y la convierten en razón `insufficient_evidence`. Un issue leído
   sin campo `description` hoy se trata como descripción vacía. Es
   corregible en local: derivar la señal de la presencia real del campo.
2. **`closedDependency` nunca puede mostrarse** (ver D4). Sin esperar a
   live, sí puede corregirse su etiqueta de evidencia: hoy se produce como
   `confirmed` aunque su evidencia nunca se verifica como usuario. Opciones
   locales seguras: (a) reclasificar a no-confirmado manteniendo oculto, o
   (b) diseñar la relectura `asUser` del bloqueante acotada. La visibilidad
   final sigue pendiente de live; la honestidad de la etiqueta no.
3. **Retención sin ejecutor**: `POLICY_V1.retention` (30/90/180 días) y
   `sweepBatchSize` existen; no hay sweep. Es trabajo local puro sobre
   repositorios existentes, sin triggers nuevos (eso exigiría manifest).
4. **Confluence `status`/`subtype` no se leen**: la ingesta puede empezar a
   conservarlos de forma aditiva y segura (jamás rompen el contrato actual: tipos y filas viejas ya toleran ausencia). El mapeo a reglas espera evidencia live.
5. **Mapeo de enlaces por subcadena**: puede endurecerse en local hacia
   literales exactos con fallback seguro (desconocido → `linksTo` o descarte),
   sin afirmar literales del sitio: los tests sintéticos fijan el comportamiento.

## 6. Siguiente bloque recomendado (100 % local, sin login)

**Bloque L1 — "Honestidad de evidencia y lectura de campos"** (sin Phase B,
sin reglas nuevas de gap, sin tocar manifest/scopes/eventos).

| Tarea | Dueño | Entregable | Criterios de aceptación |
|---|---|---|---|
| L1-A: derivar `descriptionUnavailable` de la presencia real del campo `description` en la lectura del panel y del trigger | Antigravity (implementa) | Cambio en `forgeContext.ts` + tests | Issue sin campo description → `unknown/incomplete`, `insufficient_evidence`, score `null`. Issue con description vacía presente → comportamiento D6 actual. Suite verde |
| L1-B: reclasificar el gap `closedDependency` producido-pero-no-verificado (evidencia honesta, sigue oculto y contado) | Antigravity (implementa) | Cambio en `rules.ts`/`panel.ts` + tests | Ningún gap oculto se etiqueta `confirmed`; `hiddenGapCount` y bloqueo de `ready` se mantienen; ningún id/título nuevo llega al panel |
| L1-C: conservar `status` y `subtype` de Confluence en ingesta (aditivo, sin reglas nuevas) | Antigravity (implementa) | Cambio en `ingest.ts`/`types.ts` + tests | Fixture sintética archivada y borrador producen campo presente; filas viejas sin el campo siguen parses; ninguna regla cambia aún |
| L1-D: endurecer mapeo de enlaces a literales exactos `{name,inward,outward}` con fallback seguro | Antigravity (implementa) | Cambio en `graph.ts`/`ingest.ts` + tests | Literales conocidos → arista correcta en ambos sentidos; literal desconocido → `linksTo` o descarte, nunca `dependsOn`/`blocks`; `relates to` nunca promueve |
| L1-E: revisión independiente del bloque | Freebuff (revisa) | Informe de revisión con hallazgos por severidad | Revisión sobre diff + tests re-corridos; discrepancias registradas, no resueltas en silencio |
| L1-F: navegación e impacto con Graphify antes y después | Graphify (evidencia) | Consultas registradas en `PROJECT_EVIDENCE.md` | `query`/`explain`/`path` del área tocada archivados; grafo actualizado solo si cambia código (`graphify update .`) |
| L1-G: validación e integración | Antigravity (integra) | `npm test`, `npm run typecheck`, builds; actualización de `PROJECT_*` | 182+ tests verdes, typecheck 0, builds 0; etiquetas correctas (local/sintético, nunca live) |

Dependencias: L1-A…L1-D son independientes entre sí (archivos distintos en su
mayoría); L1-E y L1-F dependen del diff; L1-G cierra. Ninguna depende de
Phase 0 live ni de autorización de Phase B.

Valor demostrable: elimina dos sobre-afirmaciones silenciosas (descripción
ausente tratada como vacía; gap no verificado etiquetado confirmado), deja la
ingesta lista para cuando exista evidencia live de `status`/`subtype`, y fija
el contrato de enlaces antes de que D4/D8 se decidan. Nada de esto finge
validación live.

Segundo bloque candidato (también local, tras L1): **L2 — ejecutor de
retención** sobre repositorios existentes (borrado por antigüedad de
signals/impacts/audit según `POLICY_V1.retention`, con tests). Sin
`scheduledTrigger` en manifest: el ejecutor se invoca desde paths ya
existentes o queda como función pura testeada hasta tener autorización.

## 7. Qué queda pendiente y qué lo desbloquea (exacto)

| Pendiente | Etiqueta | Desbloqueo exacto |
|---|---|---|
| D4 visibilidad | PENDING_LIVE_EVIDENCE | Una captura con un bloqueante cerrado: literales del enlace + `statusCategory`/`updated` incrustados (o su ausencia) |
| D8 parent/Epic | PENDING_LIVE_EVIDENCE | Una captura de subtarea y de hijo de Epic con el campo `parent` y/o el id `customfield_*` del Epic Link |
| 403-vs-404 en restringidas | PENDING_LIVE_EVIDENCE | Estados HTTP reales de página restringida vs borrada |
| Plantillas / `status` | PENDING_LIVE_EVIDENCE | Una página plantilla y una archivada/borrada con su `status`/`subtype` |
| Despliegue e instalaciones | PENDING_LIVE_EVIDENCE | Salida de `forge install list` / `forge deploy list` en terminal autenticada |
| Phase B | Sin autorización | Autorización explícita del propietario |

La captura queda archivada como tarea opcional de una única sesión futura
(`PHASE_0_CAPTURE.ps1`). No bloquea L1 ni L2.

## 8. No hecho en este cierre

- Sin cambios de código, manifest, scopes, eventos, instalaciones ni despliegues.
- Sin ejecución de `PHASE_0_CAPTURE.ps1`. Sin capturas reales.
- Sin inicio de Phase B. Sin reglas nuevas basadas en suposiciones.
- Tests no re-corridos hoy (este bloque no toca código); la última corrida
  verde registrada es la de Phase A en `PROJECT_VALIDATION.md`.
