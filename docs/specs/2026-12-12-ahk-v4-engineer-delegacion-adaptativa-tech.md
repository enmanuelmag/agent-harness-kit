---
slug: "ahk-v4-engineer-delegacion-adaptativa-tech"
title: "Diseño técnico de AHK 4.0.0"
description: "Contratos de ejecución, generación, migración y verificación para Engineer."
spec_kind: spec-tech
status: draft
created_at: "2026-12-12T16:56:13.024Z"
last_updated: "2026-12-12T16:56:13.024Z"
source_spec: ahk-v4-engineer-delegacion-adaptativa
---
## Fuente y evidencia actual

La especificación funcional aprobada de AHK 4.0.0 rige la entrega. En 08dc443 los materializadores proyectan cinco roles, Codex usa default.toml para Lead, mcp-merge escribe valores globales de proyecto y las operaciones de mantenimiento guardan preferencias. La política de ejecución bloquea Builder. El historial incluye nombres persistidos y destinatarios de handoff. CI filtra las ramas de destino.

## Límites, contratos y diseño

1. El catálogo activo comprende engineer, explorer, consultant y reviewer. La guía del proyecto asigna Engineer al hilo principal. Codex conserva la proyección default para compatibilidad. Los lectores históricos siguen reconociendo lead y builder. Las escrituras nuevas y el bloqueo de implementación se aplican al nuevo contrato.
2. La sesión registra el riesgo y la necesidad de revisión. El cierre comprueba la revisión exigida de la ejecución vigente además de health. Un cambio de implementación posterior invalida el veredicto previo. No inferir aprobación de una mera acción terminada.
3. CLI y MCP comparten generación sin preferencias de modelos. Ningún catálogo es necesario. Los proveedores resuelven la herencia, que evita mantener reglas de precios y versiones dentro de AHK. Se conservan las configuraciones nativas del usuario.
4. Las definiciones de agente son de propiedad del usuario en v3. Detectar las rutas antiguas, mostrar el alcance antes de sustituir y respaldar los archivos afectados antes de retirarlos. Evitar eliminar ajustes TOML basándose en su valor. Regenerar las guías mantenidas por AHK y mantener los marcadores de propiedad. Una segunda ejecución normal conserva el resultado.
5. Separar habilidades reutilizables de los contextos independientes. La UI y las exportaciones distinguen los registros históricos y los agentes actuales.

## Dependencias, entrega, riesgos y validación

Por fases, actualizar contratos de ejecución y controles, generación y mantenimiento, skills y documentación, y finalmente paquete y CI en release/v4. No se requieren nuevos servicios. Los riesgos principales son perder personalizaciones, dejar roles obsoletos activos o aceptar una revisión obsoleta. Comprobar migración y recuperación en proyectos temporales, conservación de historial, bloqueo y reapertura, matriz de proveedores, lint, build, pruebas y smoke del artefacto. Conservar v3 y las copias de los archivos nativos para recuperación. Publicación e integración requieren autorización separada.

## Decisiones y preguntas abiertas

Mantener gestión nativa de modelos y un solo responsable de implementación. La clasificación del riesgo requiere una declaración responsable del agente o usuario. El servidor puede verificar el registro de revisión, pero el nombre de un agente no acredita por sí solo la identidad de un proceso independiente.