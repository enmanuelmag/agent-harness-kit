---
slug: "ahk-reglas-y-dashboard"
title: "Reglas de arquitectura y panel Environment"
description: "Orientar la implementación y la revisión con reglas opcionales y exponer el estado del entorno desde el dashboard."
spec_kind: spec
status: draft
created_at: "2026-12-12T17:38:27.054Z"
last_updated: "2026-12-12T17:38:27.054Z"
---
## Upstream use cases and scope

Petición directa. Integra los resultados de ahk-entorno-multiproveedor y ahk-actualizacion-segura en el dashboard web actual. Las reglas pueden usarse independientemente del panel.

## Rules, exclusions, and acceptance criteria

- R1. Omitir architecture o dejar rules vacío preserva el comportamiento y los archivos actuales. Identificadores únicos y descripciones claras. Rechazar duplicados y valores inválidos señalando la entrada. Las reglas deben aparecer una vez en las instrucciones pertinentes.
- R2. Explorer identifica reglas aplicables, Consultant contrasta opciones, Engineer registra cumplimiento y Reviewer verifica evidencias. Separar orientación, verificación automática y revisión obligatoria. Indicar al usuario cuáles son solo instrucciones.
- R3. Las verificaciones obligatorias usan comprobaciones confiables del proyecto y conservan resultado vinculado a la tarea. No ejecutar texto arbitrario al inspeccionar configuración. Una regla obligatoria incumplida impide cerrar. La revisión requerida usa el mecanismo independiente de v4 e invalida resultados anteriores tras correcciones. Una advertencia informa sin bloquear.
- D1. Añadir Environment al dashboard con proveedores, agentes, skills, servidores MCP, capacidades, configuración y actualizaciones con respaldos. Matriz por proveedor con soporte, origen y pasos de corrección. Distinguir ausente, personalizado, obsoleto y desconocido mediante texto accesible.
- D2. Mostrar reglas y su nivel efectivo, resultado disponible y vínculo a evidencia. Reflejar el mismo diagnóstico que CLI y MCP. Sin volcar secretos, contenido de archivos privados o variables de entorno. No escribir ni ejecutar scripts por consultar la vista.
- D3. Mostrar planes y recuperación disponibles. Si una operación requiere CLI, ofrecer el comando y sus consecuencias. No habilitar escrituras web implícitas. Probar estados vacío, error, carga parcial, un proveedor y varios, navegación por teclado y pantallas estrechas.
- D4. Documentar en README y guía offline cómo activar reglas, interpretar el panel y diagnosticar verificaciones pendientes. Incluir pruebas de regresión sin reglas y ejemplos de regla informativa, fallo obligatorio y revisión independiente.

## Decisions and open questions

Primera entrega de reglas informativas. Activar obligaciones solo cuando el servidor pueda exigirlas de forma efectiva. El panel inicial es de consulta. Queda por decidir si una versión posterior permite aplicar planes autenticados desde el navegador. Se excluyen un cliente de escritorio y un marketplace.