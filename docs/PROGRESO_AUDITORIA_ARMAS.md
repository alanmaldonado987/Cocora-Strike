# Progreso: Auditoría de Armas y Diseño de Balística Realista

Reglas: MODO AUDITORÍA Y DOCUMENTACIÓN (solo análisis; prohibido modificar archivos de código o de juego).
Únicamente se crean/actualizan `docs/PROGRESO_AUDITORIA_ARMAS.md` y `docs/DISENO_BALISTICA_Y_ARMAS.md`.
Si se retoma en otra sesión: leer primero este archivo y continuar desde el primer `[ ]` pendiente.

- [x] 1. Inventario completo de armas actuales (`shared/`, `server/`, `client/`: stats exactos, daño a estructuras, hitscan vs proyectil, lag compensation) — COMPLETADO
- [x] 2. Diseño de balística realista (velocidad `m/s`, retraso de viaje, bullet drop, damage falloff, multiplicadores por zona, penetración selectiva y arquitectura cliente/servidor ≥ 30 FPS) — COMPLETADO
- [x] 3. Evaluación de detalles de jugabilidad y "gunfeel" (dispersión postura/movimiento, retroceso, trazadoras, fogonazo, casquillos, impactos por material, eco/retraso sonoro, peso, desenfunde y recarga táctica vs vacía) — COMPLETADO
- [x] 4. Entrega y plan de implementación priorizado en `docs/DISENO_BALISTICA_Y_ARMAS.md` — COMPLETADO

---

## Hallazgos clave confirmados por paso

### Paso 1 — Inventario de armas actuales y detección de impacto
- **Archivos revisados:** `shared/config.js` (`L183-670`), `shared/ballistics.js` (`L1-188`), `shared/hitbox.js` (`L1-315`), `shared/armor.js` (`L1-37`), `shared/shield.js` (`L1-100`), `shared/spread.js` (`L1-44`), `shared/recoil.js` (`L1-52`), `shared/reloadPlan.js` (`L1-85`), `shared/sights.js` (`L1-203`), `shared/suppressor.js` (`L1-39`), `shared/heavyFlight.js` (`L1-184`), `shared/vehicleWeapons.js` (`L1-286`), `shared/vehicles.js` (`L1-160` + 18 vehículos), `shared/drones.js` (`L1-150`), `shared/weaponVariants.js` (`L1-93`), `shared/map/destructibleHouses.js` (`L1-120`), `shared/map/bridges.js` (`L1-90`), `shared/map/containers.js` (`L1-95`), `server/room/combat.js` (`L1-800`), `server/room/lagCompensation.js` (`L1-117`), `server/room/explosives.js` (`L1-792`), `server/room/containers.js` (`L1-94`), `server/room/bridges.js` (`L1-69`), `server/room/interactables.js` (`L1-482`), `server/room/playerActions.js` (`L517-615`), `server/room/constants.js` (`L1-23`).
- **Diagnóstico confirmado:**
  - Todas las armas de fuego (`pistol`, `revolver`, `shotgun`, `smg`, `assault_rifle`, `rifle`, `sniper`, `lmg_m60`, `hmg_m2`, y ametralladoras de vehículos) se resuelven hoy como **hitscan parabólico instantáneo en `0 ms`** dentro de `executeAuthoritativeShot` (`combat.js#L286-L500`) con `lagCompensation` (`MAX_REWIND_MS = 300 ms`). `bulletTimeOfFlight` en `shared/ballistics.js#L158` no se llama en ningún archivo del proyecto.
  - **Cero penetración** de materiales/coberturas blandas y **absorción plana 1:1 del chaleco (`absorbWithArmor`)** incluso en piernas/brazos y frente a calibres `.338` / `.50 BMG` (un AWM necesita 3 tiros al pecho contra un jugador con chaleco al 100 %).

### Paso 2 — Diseño de balística realista con tiempo de viaje y ≥ 30 FPS
- **Modelo híbrido determinista diseñado (*CQB Instant Window + Pooled Swept Ballistics*):**
  - Tramo cercano `< 18–25 m` (`t_vuelo ≤ 1 tick` de `50 ms` a `20 Hz`): resolución inmediata con rebobinado `viewTime` para preservar respuesta instantánea en combate cerrado sin *peeker's desync*.
  - Tramo medio/largo (`> 1 tick`): pool preasignado en servidor (`TypedArray` / anillo fijo de `256` proyectiles activos, `0` allocs GC) avanzado con *swept parabolic raycast* por sub-paso usando la compensación de latencia progresiva `t_eval = now - rewindOffsetMs` (que converge suavemente a tiempo real en vuelos largos), evitando que el tirador tenga que compensar su propio ping además de la velocidad real de la bala.
  - Definidas velocidades realistas escaladas a mapas de `640 m – 1,4 km` (`295 m/s` Makarov subsónica hasta `910 m/s` AWM `.338`), gravedad física `1.35×` con puesta a cero por mira (`zeroRange`), caída de daño por energía cinética, penetración selectiva de 1 salto (vidrio, contraventanas `40 HP`, puertas de madera `90 HP`, follaje/cercas, **bloqueada** en contenedores, roca, terreno y concreto) y perforación parcial de chaleco por calibre (`armorPen` + blindaje restringido a `chest`/`stomach`).

### Paso 3 — Auditoría de "Gunfeel", audio y manejo
- **Archivos adicionales revisados:** `client/js/world/effects.js` (`L1-229`), `client/js/world/gunFx.js` (`L1-449`), `client/js/world/decals.js` (`L1-349`), `client/js/audio/sfxEngine.js` (`L1-260`), `client/js/audio/sfxRegistry.js` (`L1-160`), `client/js/audio/shotMix.js` (`L1-172`), `client/js/player/fpPackRig.js` (`L310-420`), `client/js/player/weapons.js` (`L1-800`), `client/js/main.js` (`L1915-2040`).
- **Qué ya existe y está muy bien construido:**
  - Vainas/cartuchos en `InstancedMesh` con retardo de bombeo/cerrojo y volcado de 6 vainas de revólver (`gunFx.js`), humo de boca reproyectado bajo óptica (`muzzleProject.js`), huecos de bala orientados por normal de Rapier (`decals.js`), recarga táctica vs. vacía y cartucho a cartucho interrumpible (`reloadPlan.js`), impactos por 7 materiales y `playBulletFlyby` (`sfxEngine.js`), bus con compresor/limitador y filtro paso-bajo por distancia (`shotMix.js`).
- **Brechas críticas de realismo encontradas:**
  1. **Trazadoras instantáneas de extremo a extremo (`effects.js#L30-L55`):** dibujan una recta completa `origin -> endPoint` durante `80 ms` en `t = 0`, en lugar de un proyectil luminoso corto que viaja a `muzzleVelocity` por la parábola e impacta al llegar (`t = dist / v`).
  2. **Sonido de disparos sin velocidad del sonido (`343 m/s`) ni eco exterior:** `sfxRegistry.js#L123` sí retrasa explosiones a `343 m/s` con eco del valle, pero `playShot` (`audio.js#L580`) reproduce el disparo lejano en `t = 0 ms`, rompiendo la secuencia real *chasquido supersónico de bala (`flyby`) → estruendo lejano del rifle (`d / 343 s`)*.
  3. **Impactos visuales unificados en `gunFx.js#L284-L319`:** aunque el audio distingue 7 materiales (`dirt`, `stone`, `wood`, `metal`, `water`, `glass`, `flesh`), `gunFx.emitImpact` lanza siempre el mismo polvo beige + astillas marrones + 70 % chispas (salen chispas en pasto/barro/agua y no salpica agua al disparar al río).
  4. **Dispersión sin *bloom* en ráfaga, cadera láser (`0,0095 rad` en M4) y escopeta sin `ADS`/patrón circular:** `spread.js` no abre el cono al sostener fuego automático ni penaliza cadera en fusiles/LMG; `combat.js#L254` ignora `ads` en perdigones.
  5. **Retroceso sin bonificación cuerpo a tierra (`proneMult`) y cambio de arma instantáneo (`80 ms` fijos en cliente, `0 ms` en servidor):** explotable haciendo *quick-swap* con AWM / escopeta / RPG-7 sin respetar el clip `draw` (`0,35–1,25 s`).
