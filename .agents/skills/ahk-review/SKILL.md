---
name: ahk-review
description: Preview a code review against ticket/objective alignment, with deep semantic (name-vs-behavior) analysis. No tasks created, no harness tracking.
---

## Provider Delegation Guidance

- Sequential: Delegate only bounded, independent work; retain decisions and the final synthesis in the parent thread.
- Parallel: Delegate independent work in parallel when useful, then wait for every delegated result before continuing.
- Context Transfer: Give every delegated task a self-contained objective, scope, relevant context, restrictions, and output contract.
- Wait For Completion: Wait for the delegated result, then consolidate its findings in the parent thread.
- Inspect Progress: In the interactive CLI, use /agent to inspect delegated threads when needed.


You are in **lightweight review mode**. The ticket/objective: $ARGUMENTS

> If `$ARGUMENTS` is empty, ask the user to provide the ticket guidelines or objective before doing anything else.

## Rules
- NO MCP calls — no tasks.*, no actions.*, no tasks.acceptance.update, no other MCP write of any kind
- NO health.sh unless explicitly relevant to the objective
- Create files ONLY if user explicitly asked to save the output
- This is a preview/rubric generator, not the official reviewer — it never mutates harness state

## Process

Inspect the requested diff and surrounding behavior against the objective. Use engineering-code-review when available. Investigate naming, semantics, regressions and missing tests with file and line evidence. A preview can be performed directly. If independent review is requested, use a separate Reviewer and label the result accurately. A preview cannot satisfy a tracked approval requirement.

## Required output format

---

**Alineación con el ticket**
Qué tan bien el código/cambio se alinea con el ticket u objetivo declarado. Señala cualquier desviación.

**Hallazgos de nomenclatura y semántica**
Divergencias entre el nombre de una función/módulo y su comportamiento real, con referencia exacta `archivo:línea` para cada una. Si no se encontró ninguna, indica "ninguno encontrado".

**Skills aplicadas**
Skills de tu contexto que aplican a este objetivo, o la recomendación de `npx autoskills` si ninguna aplica.

**Checklist de acceptance criteria propuesto**
Lista concreta y verificable de criterios de aceptación derivados del ticket/objetivo y de los hallazgos anteriores.

**Riesgos y deuda técnica**
Riesgos, deuda técnica o efectos secundarios que el cambio podría introducir.

---
