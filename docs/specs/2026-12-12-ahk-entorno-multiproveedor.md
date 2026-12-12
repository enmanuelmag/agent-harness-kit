---
slug: "ahk-entorno-multiproveedor"
title: "Adopción del entorno y sincronización multiproveedor"
description: "Detectar recursos existentes y compartir un proyecto AHK entre proveedores con un informe explícito de compatibilidad."
spec_kind: spec
status: draft
created_at: "2026-12-12T17:38:26.765Z"
last_updated: "2026-12-12T17:38:26.765Z"
---
## Upstream use cases and scope

Petición directa para equipos que alternan herramientas en un mismo checkout. Mantener compatibilidad con proyectos de un solo proveedor. Complementa ahk-actualizacion-segura.

## Rules, exclusions, and acceptance criteria

- P1. ahk detect y --json inventarían señales locales de proveedores, instrucciones, agentes, skills y servidores MCP. Informar origen, contradicciones y variantes dudosas. No ejecutar configuraciones del repositorio, acceder a cuentas, imprimir valores sensibles ni escribir. Una carpeta vacía devuelve inventario vacío.
- P2. ahk init --adopt presenta un plan de incorporación, reutiliza elecciones inequívocas y pide solo decisiones necesarias. Mostrar cambios antes de escribir. Cancelar deja el árbol intacto. Conservar transporte MCP personalizado, hooks, permisos, modelos, esfuerzo y skills propios. Nunca importar credenciales. Una segunda adopción no duplica recursos.
- P3. ahk capabilities permite consultar todos los proveedores o uno y emitir JSON. Para cada capacidad documentar soporte nativo, parcial, solo instrucciones, desconocido o ausente, su alcance y cómo verificarlo. Incluir subagentes, paralelismo, skills, MCP, hooks, permisos, solo lectura y revisión independiente. Distinguir declaraciones del adaptador de capacidades comprobadas en sesión.
- P4. ahk migrate provider --to <destino> --dry-run contrasta origen y destino e indica recursos afectados, pérdidas, acciones manuales con rutas y validación posterior. No cambiar archivos durante la vista previa. Si la migración real perdería cambios sin resolver, detenerla antes de escribir.
- P5. Aceptar providers con varias entradas, mantener provider en proyectos antiguos. Resolver o rechazar selecciones contradictorias con indicación concreta. No combinar las dos variantes OpenCode que comparten rutas incompatibles. No inferir cambios de proveedor a partir de un directorio vacío.
- P6. Un ahk sync abarca todos los seleccionados, escribe recursos compartidos una sola vez y mantiene diferencias nativas por proveedor. Planificar el conjunto antes de escribir. Detectar colisiones, verificar recuperación ante fallo intermedio y probar idempotencia con Codex y Claude juntos. Retirar un destino conserva recursos ajenos.
- P7. Mantener una identidad, tareas, specs, evidencias y revisión entre sesiones. Una tarea iniciada en un cliente puede continuar en otro sin duplicarla ni perder autoría. Dos clientes no deben adquirir simultáneamente la misma tarea. Un cliente sin revisión independiente deja pendiente la revisión exigida.
- P8. Actualizar ayuda, README, guía offline, ejemplos y pruebas para todas las variantes. No introducir selección de modelos ni una dependencia obligatoria de Harness Kit.

## Decisions and open questions

Primero diagnóstico y matriz. Después adopción y sincronización sobre el estado de generación. La detección se limita al proyecto. Queda por decidir cómo representar una excepción de configuración específica de un proveedor cuando la regla común difiere.