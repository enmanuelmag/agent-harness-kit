---
slug: "ahk-actualizacion-segura"
title: "Actualización segura, estado de generación y comprobación en CI"
description: "Actualizar proyectos AHK conservando instrucciones propias, con vista previa, recuperación y verificación repetible."
spec_kind: spec
status: draft
created_at: "2026-12-12T17:37:46.920Z"
last_updated: "2026-12-12T17:37:46.920Z"
---
## Upstream use cases and scope

Solicitud directa del responsable de AHK. Parte de la transición a Engineer en ahk-v4-engineer-delegacion-adaptativa. Aplica a instalaciones nuevas y previas, con uno o varios proveedores. El caso prioritario es actualizar agentes sin recurrir a build --force.

## Rules, exclusions, and acceptance criteria

- A1. Tras init, build, sync y upgrade, .harness/generation-state.json registra versión de esquema y generador, proveedor, ruta relativa, propiedad total, parcial o ajena y huella de la última generación por recurso. Una segunda ejecución sin cambios es estable. Guardar una base recuperable para fusiones sin copiar secretos ni instrucciones privadas al control de versiones.
- A2. En proyectos antiguos, reconocer solo contenido comprobable. Si falta la base, informar de la incertidumbre y preservar el archivo. No confundir una edición personal con una versión anterior. Rechazar rutas externas, enlaces inseguros y estados dañados sin sobrescribir originales.
- A3. ahk upgrade --dry-run y --diff muestran altas, reemplazos, retiros, conflictos y acciones manuales sin escribir. Distinguir actualización de recursos de instalación del paquete. El plan identifica origen y destino. Ocultar credenciales. Invalidar el plan si cambian sus entradas.
- A4. ahk upgrade actualiza lo intacto, combina ediciones disjuntas con la base y conserva los bloques propios del usuario. Un solapamiento o la fusión ambigua de Lead y Builder exige resolución explícita. --yes admite solo cambios seguros. Revisar la transición v3 con instrucciones propias y repetir sin cambios sobre v4.
- A5. Antes de escribir, guardar un respaldo recuperable. Si falla la aplicación o su verificación, recuperar los archivos y el estado previo. ahk rollback identifica la generación y preserva cambios posteriores avisando de conflictos. Ninguna operación reinicia tareas, modelos, configuración nativa o almacenamiento.
- A6. ahk check y --json son de solo lectura, deterministas, utilizables en CI. Mostrar ruta, causa y remedio, distinguir fallo de coherencia, advertencia y error operativo. Comprobar agentes, guías, skills y MCP. Un agente personalizado válido no falla solo por diferir de la plantilla. Probar ausencia, edición, obsolescencia, conflicto y ejecución limpia.
- A7. Alinear CLI, planes MCP y dashboard. Documentar actualización, recuperación, tratamiento de archivos ignorados y ejemplo CI en README y guía offline.

## Decisions and open questions

Primera entrega incremental con estado y check. Mantener build y sync conservadores. Reservar --force para sustitución expresa. La política de retención de respaldos y el alcance del rollback entre versiones de esquema quedan por decidir. No se autoriza eliminar respaldos automáticamente.