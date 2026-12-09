# Vehículos: atropello, animales y cabina blindada — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Atropellos que lanzan a un lado (jugadores, bots y animales), cabinas que protegen a sus ocupantes y vehículos que estallan con un número razonable de tiros.

**Architecture:** Todo en el servidor: `vehicleCollisions` (server/room/vehicles.js), el rayo de disparo (server/room/combat.js) y la tabla de tipos (shared/vehicles.js).

**Tech Stack:** Node, node:test.

**Spec:** `docs/superpowers/specs/2026-12-09-vehiculos-colisiones-blindaje-design.md`

## Global Constraints
- Daño de atropello: `(vRel − RUNOVER_SAFE_SPEED) × RUNOVER_DAMAGE_PER_MS` (4 m/s, 9) sin cambio.
- Exposición del pasajero que dispara: `CABIN_EXPOSED_MS = 1500` desde `p.lastShotAt`.
- `bulletMult` Hummer 1, helicóptero 1; `explosiveMult` sin cambio.

## Review Focus
1. Víctima justo en la línea central del vehículo: debe salir hacia un lado definido, no quedarse dentro.
2. Animal muerto o fuera de altura: no se toca.
3. Conductor del Hummer que dispara: el conductor nunca dispara, nunca queda expuesto.
4. Bala por la ventana de un asiento vacío: daña el vehículo.
5. Copiloto del helicóptero disparando: expuesto aunque la cabina no tenga vidrio.

---

### Task 1: Atropello lateral y animales
**Files:** Modify `server/room/vehicles.js` (vehicleCollisions); Test `test/vehicleDamage.test.js`
- [ ] Tests primero: «atropello lanza a un lado y no arrastra» (moto a 15 m/s, víctima en la línea central: queda a ≥ semiancho + radio del eje y con |velocidad lateral| ≥ 3; tras 10 pasos de 50 ms avanzando el vehículo, la víctima no va delante del vehículo pegada); «atropello a un animal» (Hummer a 15 m/s: el animal pierde (15−4)×9 de vida y queda fuera del cuerpo).
- [ ] Run → FAIL. Implementar: dirección lateral = eje lateral del vehículo con el signo del lado de la víctima (izquierda si está en el centro); velocidad = lateral × max(3, 0.6·vRel) + 0.3·velocidad del vehículo; posición al borde del círculo en esa dirección. Animales: mismo bucle sobre `this.wildlife` con `animal.radius`/`height`, daño con `damageWildlife(animal, dmg, driver, punto)`.
- [ ] Run → PASS (y los atropellos existentes).

### Task 2: Cabina blindada y resistencia
**Files:** Modify `shared/vehicles.js` (asientos `cabin`, bulletMult), `server/room/vehicles.js` (isShieldedOccupant), `server/room/combat.js` (rama de ventana); Test `test/vehicleDamage.test.js`, `test/helicopterCombat.test.js`
- [ ] Tests primero: copiloto del Hummer sin disparar → vehículo dañado, copiloto 100; disparando (lastShotAt = ahora) → copiloto dañado; ventana del conductor → vehículo; ventana vacía → vehículo; piloto del helicóptero protegido, banca expuesta; tiros de rifle hasta destruir: Hummer en [60, 80], helicóptero en [45, 65]. Actualizar «×0.4» y «×0.5».
- [ ] Run → FAIL. Implementar `seatExposed(room, p)` y la rama de ventana.
- [ ] Run → PASS; suite completa en tandas, lint y typecheck.
