---
slug: "ahk-v4-engineer-delegacion-adaptativa"
title: "AHK 4.0.0 · Engineer y delegación adaptativa"
description: "Unifica Lead y Builder en Engineer, convierte la delegación en opcional y retira la gestión de modelos y esfuerzo de AHK. Define la transición desde v3 y la entrega de 4.0.0."
spec_kind: spec
status: approved
created_at: "2026-12-12T16:53:51.489Z"
last_updated: "2026-12-12T16:54:58.640Z"
---
# AHK 4.0.0 · Engineer y delegación adaptativa

## Origen y alcance

Solicitud directa del mantenedor. No hay casos de uso aprobados de origen. Esta especificación define el comportamiento de producto para la versión 4.0.0 de @cardor/agent-harness-kit. Se aplica a proyectos nuevos y existentes, a la CLI, MCP, los agentes, las skills, la documentación, el historial y las superficies de operación.

El usuario debe poder iniciar un proyecto sin elegir modelos por rol y completar un cambio en una sola sesión. Cuando haga falta otra perspectiva, más contexto o trabajo independiente, Engineer podrá delegar sin perder la responsabilidad sobre el resultado. Los controles de calidad y la trazabilidad deben funcionar en ambas modalidades.

Antecedentes de v3 en el catálogo de especificaciones

- `opencode-v2-provider` establece la separación de proveedores y la preservación de personalizaciones. En v4 cambian los roles y se retira la selección de modelos.
- `mcp-cli-parity-autonomous-maintenance` establece la paridad del mantenimiento. La retirada de modelos debe ser consistente en CLI y MCP.
- `sonidos-ahk-hooks-providers` mantiene las notificaciones vinculadas a eventos reales de la tarea, sin depender del paso por un rol específico.

## Reglas funcionales

### R1. Un responsable y tres especialistas disponibles

| Rol | Responsabilidad | Cuándo interviene |
| --- | --- | --- |
| Engineer | Interpreta el pedido, conserva el contexto del usuario, planifica, investiga, implementa, prueba, corrige, reúne evidencia y gestiona el cierre. | Es el interlocutor principal y puede completar el trabajo por sí solo. |
| Explorer | Investiga en modo de solo lectura. Devuelve ubicaciones, evidencia, límites e incógnitas. | Cuando la búsqueda es amplia, requiere contexto separado o permite investigar áreas independientes. |
| Consultant | Evalúa alternativas, riesgos y consecuencias sin modificar el proyecto. | Ante decisiones complejas, incompatibilidades, intentos fallidos o una segunda opinión solicitada. |
| Reviewer | Contrasta el resultado con el pedido, el alcance, los criterios, los cambios y las pruebas. Comunica hallazgos verificables sin corregir el código. | Cuando se requiere revisión independiente por riesgo o petición expresa. |

Engineer reúne las facultades de Lead y Builder. El usuario no necesita abrir otro agente para implementar el plan. Los especialistas mantienen sus límites de escritura y permisos. Ninguno puede ampliar la autorización del usuario. Las restricciones propias de cada proveedor deben quedar claras.

### R2. Delegación según la tarea

1. Engineer empieza con ejecución directa. Una consulta, una corrección localizada o una implementación bien delimitada pueden terminar sin subagentes. No se exige una secuencia fija ni reproducir sus fases como acciones ficticias.
2. Antes de delegar, identifica qué se espera obtener y por qué conviene separar el trabajo. Puede solicitar un especialista sin pasar por los demás. Varias investigaciones independientes pueden avanzar en paralelo.
3. Cada solicitud acota objetivo, alcance, restricciones, evidencia relevante y resultado esperado. Engineer puede continuar el trabajo independiente y debe resolver los resultados pendientes antes de tomar decisiones que dependan de ellos.
4. Reviewer recibe el pedido, los criterios, el cambio y la evidencia suficiente para formar su propio juicio. Engineer corrige los defectos y vuelve a verificar lo afectado. Una autorrevisión se identifica como tal.
5. Se exige revisión independiente para cambios de alto impacto en autenticación, permisos, migraciones destructivas o contratos públicos incompatibles. También se exige cuando el usuario la pide. Si no está disponible, se informa el impedimento y queda pendiente ese requisito. En tareas ordinarias, la falta de delegación no bloquea el trabajo.
6. Si falla una consulta opcional, Engineer puede resolverla directamente, comunicar la incertidumbre o solicitar una decisión necesaria. Debe respetar límites de coste, modelo y delegación expresados por el usuario.

### R3. Procedimientos reutilizables

- Conservar las skills actuales de consulta, asesoría, revisión, especificación, diagnóstico, pruebas y documentación. Eliminar las instrucciones que obligan a crear subagentes para aplicar sus procedimientos. Una petición explícita de independencia sigue siendo vinculante.
- Cubrir mediante skills la exploración (`ahk-explore`), la implementación (`ahk-implement`) y la verificación (`ahk-verify`). Cada procedimiento puede utilizarse desde la sesión principal. Deben distinguirse la comprobación de aceptación, la ejecución de pruebas y la revisión de código.
- Una consulta de solo lectura no inicia el ciclo de implementación ni modifica archivos. Las especificaciones mantienen sus requisitos de aprobación y sus vínculos. Invocar una skill no concede permisos adicionales.

### R4. El proveedor y el usuario controlan los modelos

- Mantener la selección de proveedor. Retirar de `ahk init` y del resto del mantenimiento las preguntas, recomendaciones, descubrimiento de catálogos y almacenamiento de elecciones de modelo, variante o esfuerzo por rol. La inicialización debe funcionar sin acceso al catálogo de modelos.
- Retirar `ahk models`, `ahk models apply-defaults`, `ahk.models.apply_defaults` y cualquier otra entrada equivalente, incluidas opciones, ayuda, ejemplos activos y preferencias administradas por AHK. Las invocaciones antiguas no deben modificar el proyecto.
- Los archivos generados por AHK no fijan modelos, esfuerzo ni variantes. Omitir también valores explícitos de herencia donde el proveedor permita omisión. No introducir ajustes de sesión o proyecto como alternativa. Esto incluye los agentes Markdown y TOML y la configuración de proyecto del proveedor.
- Engineer respeta la sesión y las preferencias explícitas. Cuando el proveedor admita elección por delegación y el usuario lo permita, puede elegir entre las opciones disponibles según complejidad, coste y riesgo. Favorecer opciones económicas para búsquedas acotadas y mayor capacidad para decisiones difíciles. No codificar familias, versiones ni niveles concretos.
- Si no hay selección dinámica, aplicar la resolución nativa del proveedor. No prometer un modelo distinto, menor gasto o un esfuerzo específico por omitir campos. Si una restricción expresa no puede cumplirse, comunicarlo antes de efectuar esa delegación.

### R5. Garantías del harness

- Conservar las tareas persistentes, claim, health inicial, modo bloqueado, reparación auditada y acotada, aceptación, health final y recuperación de sesiones. La posibilidad de implementar como Engineer nunca permite saltar un bloqueo.
- Registrar el trabajo real y su evidencia. Una ejecución individual no requiere un handoff a sí misma. Para delegaciones de tareas registradas, mantener transferencias dirigidas y recuperables entre los participantes reales. Ninguna operación nueva debe dar por supuesto un destinatario Builder o Lead.
- Al reanudar, distinguir trabajo realizado, pendiente, decisiones y verificaciones. Mantener consultables las acciones y los handoffs históricos con sus autores originales. El historial de v3 no se reatribuye a Engineer.
- Estado, panel, exportaciones, diagnósticos y notificaciones deben reflejar los roles y resultados reales. Una tarea no figura como completada por terminar una delegación. Mantener los controles de cierre y la evidencia de health vigente.

### R6. Actualización desde v3

- Cubrir Codex, Claude Code, Cursor, Grok, OpenCode y OpenCode V2 según sus capacidades. Mantener las diferencias entre proveedores, sus permisos, MCP, hooks, skills y configuraciones ajenas a AHK.
- En la actualización, presentar el alcance de los cambios, las personalizaciones detectadas y una vía de recuperación. Sustituir las definiciones administradas de Lead y Builder por Engineer sin duplicar roles activos ni perder instrucciones personalizadas.
- Retirar únicamente valores cuyo origen administrado por AHK se pueda demostrar. Preservar configuraciones nativas del usuario. Cuando la procedencia sea ambigua o haya conflicto, conservar el contenido, señalarlo y pedir una decisión antes de sobrescribirlo. La coincidencia con un valor predeterminado antiguo por sí sola no prueba su origen.
- Dejar de aplicar preferencias históricas de modelos. La regeneración, sincronización, reparación, reinicialización y migración entre proveedores no deben volver a introducirlas. Repetir la actualización no genera nuevos cambios sobre un proyecto ya migrado.
- Preservar tareas abiertas, resultados, documentos, vínculos y registros de v3 en las modalidades de almacenamiento compatibles. Una tarea en curso debe poder continuar con Engineer sin repetir trabajo ni invalidar controles legítimos.

### R7. Entrega de 4.0.0

El desarrollo se realiza en `release/v4`, creada desde `release/v3` en `08dc443`. La línea v3 queda disponible. La rama principal comprobada en el remoto es `main`, denominada «master» en la solicitud. Una vez validada y autorizada la integración, `main` debe contener el código de v4. No se requiere renombrar la rama principal.

La entrega incluye cobertura de CI para la nueva rama y su integración, verificación en las plataformas compatibles, versión 4.0.0 consistente en los artefactos publicados, notas de cambios incompatibles y guía de migración y recuperación. Refactorizar por completo el README como guía de entrada a v4. Reorganizar navegación, instalación, inicio rápido, ejemplos de trabajo individual y delegado, revisión obligatoria, modelos nativos, comandos, mantenimiento y migración desde v3. Actualizar guías, ayuda, ejemplos, definiciones generadas y documentación para agentes. Distinguir documentación histórica de instrucciones vigentes.

## Exclusiones

- Crear un catálogo alternativo, un selector propietario o un sistema de precios de modelos.
- Eliminar la delegación, garantizar ahorro o exigir capacidades que un proveedor no ofrece.
- Cambiar permisos globales del usuario, borrar datos históricos o modificar los documentos aprobados de v3.
- Definir aquí el diseño técnico, distribuir tareas de implementación, publicar el paquete o integrar ramas por el hecho de guardar o aprobar este documento.

## Criterios de aceptación

| ID | Escenario | Resultado observable |
| --- | --- | --- |
| CA01 | Inicializar cada proveedor compatible sin catálogo disponible | Se completa la configuración del proveedor sin preguntas de modelo o esfuerzo. Se ofrecen Engineer y los tres especialistas según las capacidades nativas. |
| CA02 | Inspeccionar agentes y configuración recién generados | No hay modelos, variantes ni esfuerzos fijados por AHK. Se conservan las restricciones de los especialistas. |
| CA03 | Consultar ayuda, comandos y herramientas MCP | La gestión de modelos ya no se ofrece. Una invocación obsoleta no cambia preferencias ni archivos. |
| CA04 | Consultar un símbolo o pedir asesoría directa | Se puede responder sin subagentes, cambios de código ni apertura de tareas de implementación. |
| CA05 | Ejecutar un cambio localizado | Engineer completa plan, implementación, comprobaciones y cierre sin exigir otro agente o una transferencia ficticia. |
| CA06 | Investigar áreas independientes y consultar una decisión | Se puede usar uno o varios Explorer o consultar directamente a Consultant. El resultado consolidado identifica evidencia y limitaciones. |
| CA07 | Solicitar revisión independiente con un defecto reproducible | Reviewer comunica el defecto, Engineer lo corrige y se verifica la corrección. Si la revisión exigida no se puede realizar, queda pendiente y visible. |
| CA08 | Delegar con y sin selección dinámica | Se respetan las instrucciones del usuario y la resolución del proveedor. No se persisten elecciones de la ejecución como valores futuros. |
| CA09 | Fallar health al inicio o al cierre | El bloqueo impide implementar salvo reparación autorizada dentro de alcance. El cierre requiere health final satisfactorio. |
| CA10 | Migrar v3 con tareas abiertas, personalizaciones y valores de origen incierto | Se conserva la evidencia previa, se puede reanudar y recuperar el estado anterior, y ningún conflicto se resuelve destruyendo contenido del usuario. |
| CA11 | Repetir actualización, regenerar y cambiar de proveedor | No se duplican roles ni reaparecen selecciones de modelo o instrucciones de delegación obligatoria. |
| CA12 | Consultar panel, historial, exportación y notificaciones | Se distinguen actores históricos y actuales, y los resultados coinciden con el estado real de cada tarea. |
| CA13 | Verificar la entrega | CI cubre la línea v4 y su integración. La distribución declara 4.0.0 y documenta la actualización desde v3. Tras la integración autorizada, main contiene la versión validada. |
| CA14 | Seguir el README completo en un proyecto nuevo y al actualizar desde v3 | Los recorridos son reproducibles, explican el cierre y la recuperación y no recomiendan comandos ni roles retirados. |

## Decisiones y preguntas abiertas

Se adoptan Engineer como responsable principal, tres especialistas opcionales, procedimientos reutilizables, retirada de la gestión de modelos y conservación de los controles del harness.

El mantenedor aprobó la revisión independiente obligatoria para los cambios de alto impacto de R2.5. No quedan preguntas funcionales abiertas.
