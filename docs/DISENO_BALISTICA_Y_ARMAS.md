# Auditoría del Arsenal y Diseño de Balística Realista (`Cocora Strike`)

> **Modo:** Auditoría y Diseño Técnico (`MODO AUDITORÍA`: ningún archivo de juego o código modificado).
> **Fecha:** 18 de diciembre de 2026 · **Meta de rendimiento innegociable:** **≥ 30 FPS estables** en GPU integrada y servidor autoritativo a **20 Hz** (`TICK_DT = 50 ms`) / simulación compartida a **60 Hz** (`SIM_DT = 16,67 ms`).

---

## 1. Inventario Completo de Armas Actuales y Diagnóstico del Sistema de Impacto

### 1.1 Cómo funciona HOY la detección de disparos (`server/room/combat.js` + `shared/ballistics.js`)
1. **Falso proyectil (*Hitscan parabólico instantáneo*):**
   - Aunque `WEAPON_BALLISTICS` (`shared/config.js#L532-L542`) declara `muzzleVelocity` (`360–900 m/s`) y `computeBulletPath` (`shared/ballistics.js#L104-L151`) parte la trayectoria en `3..12` segmentos rectos con gravedad duplicada (`9,81 × 2,0 = 19,62 m/s²`), **el servidor (`server/room/combat.js#L286-L500`) evalúa todos los segmentos de golpe en el mismo milisegundo en que recibe `C2S.SHOOT` (`0 ms` de tiempo de viaje)**.
   - La función `bulletTimeOfFlight(spec, dist)` existe en `shared/ballistics.js#L158-L160`, pero **no tiene ni una sola llamada en todo `server/` ni `client/`**.
   - **Bots (`combat.js#L282-L285`):** usan `_botStraightSpec` (`muzzleVelocity = 0`), disparando rayos 100 % rectos sin caída por gravedad.
2. **Compensación de latencia (*Lag Compensation* actual):**
   - `server/room/lagCompensation.js` guarda `1.000 ms` de historial (`posHistory` a `20 Hz`) para jugadores (incluyendo `yaw`, `pitch`, `pose` de cápsulas y `reviveShift`), fauna y vehículos (`heading`, `pitch`, `roll`).
   - En cada disparo humano, `resolveRewindTime(viewTime, now)` rebobina las posiciones hasta el `viewTime` reportado por el cliente, acotado a **`MAX_REWIND_MS = 300 ms`**.
3. **Proyectiles reales con `dt` hoy (`server/room/explosives.js` + `shared/heavyFlight.js`):**
   - Únicamente los explosivos lanzables (`slot 4`) y las armas con campo `projectile` (`rocket_launcher`, `javelin`, `mortar_60mm`, `tatuco`, más `tank_cannon`, `truck_missile`, `heli_rocket` y las 3 bombas/misiles del dron `Halcón MQ-X`) existen como entidades vivas en `room.projectiles` integradas tick a tick (`stepProjectile`, `stepFlight`, `stepGrenade`, `steerGuided`) y replicadas en `world_tick`.
4. **Zonas de impacto, chaleco y escudo actuales:**
   - **Hitboxes por postura (`shared/hitbox.js`):** 14 poses medidas sobre el esqueleto real (`stand`, `walk`, `crouch`, `crouchWalk`, `slide`, `prone`, `downed`, `crawl`, `air`, `kneel`, `swim`, `float`, `dive`, `chute`, `seat`). Multiplicadores actuales (`ZONE_DAMAGE`): `head = headshotMult`, `chest = 1,0×`, **`stomach = 1,1×` (anómalo: más alto que pecho)**, **`arm = 0,9×` (muy alto)** y `leg = 0,75×` (con regla anti-escudo de brazos: si el rayo cruza un brazo y entra al torso/cabeza, cuenta torso/cabeza).
   - **Chaleco antibalas (`shared/armor.js`, `ARMOR_MAX = 100`):** absorbe **100 % del daño (`1:1`) de cualquier bala que no dé en la cabeza**, incluyendo disparos a **piernas y brazos**, y **sin penetración por calibre**: un tiro al pecho de **AWM `.338` (`76 dmg`)** contra `100 HP + 100 Blindaje` quita `0 HP` (deja `100 HP + 24 Blindaje`, exigiendo **3 disparos de francotirador al pecho** para abatir).
   - **Escudo antidisturbios (`shared/shield.js`, `SHIELD_MAX = 150`):** cubre `±70°` al frente con arma corta/machete (`0,85×` velocidad) o `±55°` a la espalda con arma larga; `sniper` y `hmg_m2` lo desgastan al doble (`wear = 2`).

---

### 1.2 Tabla Maestra de Stats Actuales — Armas de Infantería (`shared/config.js` + `reloadPlan.js`)

| ID (`slot`) | Arma (Variantes) | Tipo Detección | Daño Base | Cabeza (`mult` / dmg) | Cadencia (`ms` / RPM) | TTK Pecho `100` / `200` EHP | Cargador / Reserva Inicial | Recarga Táctica / Vacía | `v₀` decl. (`m/s`) | Zero / Alcance (`m`) | Falloff (`inicio→fin` : `min`) | Dispersión Base (`rad`) | Retroceso `vert` / `climb` | Vel. Mov. (`mult`) |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|
| `fists` (`1`) | **Machete Cafetero** *(+ Cuchillo táctico / combate)* | Rayo corto (`+0,22 m` radio) | **28** | `1,30×` (**36**) | `420 ms` (`143` RPM) | `1,26 s` *(ignora chaleco)* | `∞` | — | Hitscan | `2,7 m` | Sin caída | `0,0200` | `0,015` (cam) | `1,04×` |
| `pistol` (`2`) | **Pistola Makarov PM** | Hitscan curvo (`0 ms`) | **28** | `1,60×` (**45**) | `210 ms` (`286` RPM) | `0,63 s` / `1,47 s` | `15` / `30` | `1,05 s` / `1,35 s` | `360` | `25` / `115` | `25→70 m` (`0,65×` = 18) | `0,0100` | `0,0205` / `+2 %` | `1,02×` |
| `revolver` (`2`) | **Revólver .357 Magnum** | Hitscan curvo (`0 ms`) | **36** | `1,85×` (**67**) | `430 ms` (`140` RPM) | `0,86 s` / `2,15 s` | `6` / `18` | `1,68 s` (tambor) | `430` | `35` / `145` | `30→90 m` (`0,70×` = 25) | `0,0060` | `0,0460` / `0 %` | `1,01×` |
| `shotgun` (`3`) | **Escopeta Corredera 870** | Hitscan curvo ×8 perdigones | **13 × 8** (`104`) | `1,35×` (**17,5 × 8**) | `780 ms` (`77` RPM) | `0,00 s` / `0,78 s` | `6` / `18` | `0,38s + 0,43s/cart` (+`0,52s` vacía) | `400` | `20` / `42` | `8→30 m` (`0,25×` = 3,2/p) | `0,0760` | `0,0520` / `0 %` | `0,98×` |
| `smg` (`3`) | **Subfusil HK MP5** | Hitscan curvo (`0 ms`) | **15** | `1,45×` (**22**) | `75 ms` (`800` RPM) | `0,45 s` / `0,98 s` | `32` / `64` | `1,32 s` / `1,70 s` | `400` | `30` / `95` | `20→60 m` (`0,60×` = 9) | `0,0260` | `0,0074` / `+2,5 %` | `1,06×` |
| `assault_rifle` (`3`) | **Carabina M4A1** | Hitscan curvo (`0 ms`) | **17** | `1,60×` (**27**) | `100 ms` (`600` RPM) | `0,50 s` / `1,10 s` | `30` / `60` | `1,56 s` / `2,00 s` | `880` | `100` / `265` | `60→200 m` (`0,78×` = 13) | `0,0095` | `0,0112` / `+5 %` | `0,98×` |
| `rifle` (`3`) | **Fusil AK-47** | Hitscan curvo (`0 ms`) | **22** | `1,55×` (**34**) | `135 ms` (`444` RPM) | `0,54 s` / `1,22 s` | `30` / `60` | `1,72 s` / `2,20 s` | `715` | `100` / `250` | `55→190 m` (`0,75×` = 16,5) | `0,0130` | `0,0175` / `+7 %` | `0,97×` |
| `sniper` (`3`) | **Francotirador AWM .338** | Hitscan curvo (`0 ms`) | **76** | `2,00×` (**152**) | `1150 ms` (`52` RPM) | `1,15 s` / **`2,30 s` (3 tiros!)** | `5` / `15` | `2,25 s` / `2,85 s` | `900` | `200` / `540` | Sin caída (`1,00×`) | `0,0015` | `0,0750` / `0 %` | `0,93×` |
| `lmg_m60` (`3`) | **Ametralladora M249** | Hitscan curvo (`0 ms`) | **15** | `1,50×` (**22,5**) | `92 ms` (`652` RPM) | `0,55 s` / `1,20 s` | `100` / `100` | `4,20 s` / `5,10 s` | `850` | `120` / `260` | `50→180 m` (`0,70×` = 10,5) | `0,0220` | `0,0135` / `+10 %` | `0,84×` |
| `hmg_m2` (`3`) | **Ametralladora M2 .50** *(trípode, `1,1 s` montaje)* | Hitscan curvo (`0 ms`) | **25** | `1,50×` (**37,5**) | `150 ms` (`400` RPM) | `0,45 s` / `1,05 s` | `50` / `50` | `5,20 s` | `890` | `150` / `340` | `80→280 m` (`0,80×` = 20) | `0,0280` | `0,0240` (`×0,35` tríp.) | `0,72×` |

---

### 1.3 Tabla Actual — Lanzadores Pesados, Explosivos (`slot 4`), Vehículos y Drones

| ID / Proyectil | Categoría | Vuelo / Velocidad actual | Armado (`armM`) / Mecha | Daño Infantería / Radio | Daño Vehículo (`vehicleDamage`) | Daño a Estructuras (`applyBlast`) |
|---|---|---|---|---|---|---|
| `rocket_launcher` (`rocket`) | Lanzacohetes RPG-7 (`1/3`, recarga `2,6 s`) | Proyectil `dt`: eyección `30 m/s` (`0,1 s`) → motor `+160 m/s²` hasta **`72 m/s`**, `g = 1,5 m/s²` | `5,0 m` / impacto (`6 s` máx) | **130** / `5,5 m` | **1.000** (Moto/Buggy 1 tiro, Humvee/Heli 2, Tanque 5) | Puertas `2,2×`, Casas `1,5×` (`≤ 2,75 m`), Contenedores `1,5×` (`195 dmg`), Puentes `130 dmg` |
| `javelin` (`javelin`) | Lanzamisiles guiado (`1/2`, recarga `3,4 s`, `lockOn`, `18–320 m`) | Proyectil `dt`: eyección `13 m/s` (`0,32 s`) → subida `apex +42 m` → picada guiada a **`44 m/s`** | `8,0 m` / impacto (`16 s` máx) | **160** / `8,0 m` | **3.000** (`×3` vs drones; destruye de 1 todo salvo Tanque = 2) | Casas `240 dmg` (destruye celdas), Contenedores `240 dmg` (1 tiro!), Puentes `160 dmg` |
| `mortar_60mm` (`mortar`) | Mortero emplazado (`1/4`, montaje `1,1 s` + `0,4 s` caída, recarga `2,4 s`, `15–170 m`) | Parábola exacta `dt` (`47°–82°`, `g = 16 m/s²`) | `4,5 m` / impacto (`12 s` máx) | **115** / `7,0 m` | `115 × explosiveMult` | Casas `172 dmg`, Contenedores `172 dmg`, Puentes `115 dmg`, Árboles Malecón |
| `tatuco` (`tatuco`) | Mortero artesanal emplazado (`1/3`, recarga `2,8 s`, `10–130 m`, `inaccuracy 0,06`) | Parábola exacta `dt` (`45°–70°`, `g = 16 m/s²`) | `4,0 m` / impacto (`12 s` máx) | **95** / `6,0 m` | `95 × explosiveMult` | Casas `142 dmg`, Contenedores `142 dmg`, Puentes `95 dmg` |
| `v2:granada-fragmentacion` | Lanzable (`maxCarry: 4`, cocinable) | Rebote Rapier (`stepGrenade`), `throwSpeed: 19 m/s`, `g = 16` | Mecha `3,0 s` | **110** / `6,5 m` | `110 × explosiveMult` | Tumba puertas (`242 dmg` a `< 8,1 m`) y celdas de casa (`165 dmg` a `< 3,25 m`) |
| `v2:bomba-tubo` | Lanzable pesado (`maxCarry: 2`, cocinable) | Rebote Rapier, `throwSpeed: 15 m/s` | Mecha `5,0 s` | **125** / `7,5 m` | `125 × explosiveMult` | Casas `187 dmg`, Contenedores `187 dmg`, Puentes `125 dmg` |
| `v2:bomba-mochila` (C4) | Carga adhesiva remota (`maxCarry: 2`, `maxPlanted: 3`) | Se pega a `2,3 m` o lanza a `8 m/s` | Detonador remoto (bots `2,5 s`) | **165** / `9,0 m` | **1.600** | **1 C4 destruye un contenedor (`247 ≥ 240 HP`)** y abre boquetes de 2×2 m en fincas |
| `glb:landmine` (Claymore) | Mina direccional (`maxCarry: 2`, `maxPlanted: 2`) | Plantada en suelo; láser de `3,5 m` | Armado `1,5 s` | **135** (`cono 60°`, `6 m`) / `40` atrás (`1,5 m`) | **450** | Radio estructural reducido `0,4×` (metralla dirigida) |
| `v2:molotov` | Incendiario de impacto (`maxCarry: 3`) | `throwSpeed: 17 m/s`, estalla al chocar | Impacto (`6 s` máx) | **14 DPS** en área (`4 m`, `7 s`) + `6 DPS` quemadura (`2,5 s`) | `0` | Quema puertas de madera a **`22 DPS`** (`~4,1 s` para destruir una puerta de `90 HP`) |
| `v2:granada-aturdidora` / `humo` | Tácticos (`maxCarry: 3`) | Rebote Rapier (`19` / `18 m/s`) | `1,8 s` / `1,5 s` | Flash: **ceguera/aturdido `3,2 s`** (`10 m`); Humo: **`7,5 m` durante `16 s`** (bloquea LOS de bots) | `0` | `0` |
| `turret_m2` / `turret_m240` / `heli_minigun` | Armas de bala en vehículos (Humvee / Buggy / Little Bird) | Hitscan curvo (`0 ms`, heredan `hmg_m2` / `lmg_m60`) | — | **25** (`429` RPM) / **19** (`632` RPM) / **15** (`1000` RPM) | `dmg × bulletMult` | Solo puertas, vidrios y árboles del Malecón (inmunes: casas, puentes, contenedores) |
| `tank_cannon` / `truck_missile` / `heli_rocket` | Proyectiles de vehículos | Proyectil `dt`: **`170 m/s`** (`g=4`) / **`75 m/s`** (`g=0,4`) / **`95 m/s`** (`g=1`) | Impacto | **175** (`7 m`) / **200** (`9 m`) / **105** (`5 m`) | **1.700** / **1.700** / **300** | Daño explosivo completo a casas, contenedores, puentes y landmarks del Malecón |
| `uav_missile` / `gbu12` / `bt500` | Dron **Halcón MQ-X** (guiados por láser) | Proyectil guiado `dt`: `85` / `55` / `45 m/s` | Impacto | **150** (`6,5 m`) / **210** (`9,5 m`) / **260** (`16 m`) | **1.500** / **2.600** / **5.200** | `BT-500` arrasa puentes enteros (`320 HP`), pilas de contenedores y fincas completas |

### 1.4 Resumen de resistencia actual de estructuras y objetivos frente a armas

| Objetivo / Estructura | HP Actual | ¿Recibe daño de balas? | ¿Recibe daño de Machete? | ¿Recibe daño de Explosivos? | Problema de realismo detectado |
|---|---:|---|---|---|---|
| **Vidrio de ventana (`window`)** | `1` golpe | **Sí** (se rompe y **detiene la bala**) | **Sí** (`E` / golpe) | **Sí** (`1,3 × radio`) | **Una bala de `.338` o `7,62 mm` desaparece al romper el cristal** en vez de atravesarlo y herir detrás. |
| **Contraventana (`house_shutter`)** | `40 HP` | **Sí** (2–3 tiros, detiene bala) | **No** (solo balas/explosivos) | **Sí** (`2,2×` daño) | Al disparar con fusil/francotirador debería perforar la madera fina con daño reducido. |
| **Puerta de madera (`door`)** | `90 HP` | **Sí** (4–6 tiros, detiene bala) | **No** (`combat.js#L449` no multiplica melee ni perfora) | **Sí** (`2,2×` daño + fuego `22 DPS`) | El Machete solo le quita `28 HP` igual que una pistola; fusiles de alto calibre no traspasan la hoja. |
| **Árboles/Mangles Malecón (`malecon_tree`)** | Variable (`~120–180 HP`) | **Sí** (`0,85×` daño) | **Sí** (`≥ 48 dmg` por tajo) | **Sí** (`1,8×` daño, tala en área) | Bien calibrado. |
| **Fragmento de Finca (`house_chunk`)** | `100 HP` / celda `2 m` | **No (`0 dmg`)** | **No** | **Sí** (`1,5×` en `0,5 × radio`) | Ni siquiera la **M2 `.50` BMG** ni `turret_m2` erosionan muros de bahareque. |
| **Tramo de Puente de Madera (`bridges`)** | `320 HP` / tramo (×4) | **No (`0 dmg`)** | **No** | **Sí** (`1,0×` daño) | Coherente (requiere ~3 granadas/cohetes o 1 bomba pesada). |
| **Contenedor Marítimo (`containers`)** | `240 HP` | **No (`0 dmg`)** | **No** | **Sí** (`1,5×` en `0,5 × radio`) | Coherente en acero grueso (inmune a balas, cae con 1 C4/Javelin o 2 RPG). |
| **Vehículos (`18` modelos)** | `330` (moto) a `5.000` (tanque) | **Sí** (`dmg × bulletMult`) | **Sí** (`28 × bulletMult`) | **Sí** (`vehicleDamage` o `dmg × explosiveMult`) | El **Machete daña un Tanque** igual que una bala, y `M2 .50` usa el mismo `bulletMult` que una pistola 9 mm. |

---

## 2. Diseño de Balística Realista (Tiempo de Viaje, Caída, Zonas y Penetración)

### 2.1 Por qué las velocidades reales puras necesitan escala táctica para mapas de `640 m – 1,4 km`
En los mapas de **Valle del Cocora** (`640 × 640 m`, combates habituales a `25–180 m`) y **Gran Malecón del Río** (`~1,4 km`, líneas de visión de `40–320 m`), una bala a `880 m/s` recorre `90 m` en `102 ms` (`2 ticks` de servidor). Si reducimos ligeramente las velocidades a una **escala balística táctica realista** (estilo *PUBG / Battlefield / Insurgency*, ~`75–85 %` de la velocidad en boca real, con **arrastre aerodinámico suave** y gravedad `1,35 × 9,81 = 13,24 m/s²`):
- **De cerca (`0–22 m`):** el vuelo dura **`25–75 ms`** → **impacto prácticamente instantáneo**, cero sensación torpe ni desventaja artificial en interiores/CQB.
- **A media distancia (`75–120 m`):**
  - Pistola / SMG (`290–350 m/s`): **`240–380 ms`** de vuelo → obliga a adelantar la mira (*lead*) `~1,3–2,0 m` frente a un enemigo esprintando (`8,2 m/s`), haciendo que las armas cortas no compitan con fusiles a campo abierto.
  - Carabina M4A1 / AK-47 (`620–740 m/s`): **`110–180 ms`** de vuelo → retraso sutil y orgánico (`~0,9–1,4 m` de *lead* sobre un blanco en sprint a `100 m`).
- **A larga distancia (`200–350 m`):**
  - Francotirador AWM `.338` (`860 m/s`): **`230–405 ms`** de vuelo y caída limpia predecible tras los `150 m` de puesta a cero (*zeroing*), premiando la puntería de precisión.

---

### 2.2 Tabla Propuesta — Nueva Balística, Daño, Zonas y Perforación por Arma

#### A) Multiplicadores por Zona Corporal y Reforma de Chaleco (`shared/hitbox.js` + `shared/armor.js`)
| Zona (`HitZone`) | Mult. Actual | **Mult. Propuesto** | ¿Lo cubre el Chaleco (`armor`)? | Justificación balística |
|---|---:|---:|---|---|
| **Cabeza (`head`)** | `1,30× – 2,00×` | **`1,50× – 2,35×`** *(por arma)* | **No** *(sin casco; visor de escudo sí la cubre)* | Premia tiros limpios a la cabeza: AK-47 baja de 2 tiros a cabeza sin casco (`24 × 2,1 = 50,4`), Revólver `.357` de 1 tiro a `< 25 m` sin casco (`44 × 2,28 = 100`), AWM siempre de 1 tiro (`88 × 2,35 = 207`). |
| **Pecho alto (`chest`)** | `1,00×` | **`1,00×`** | **Sí** *(con `armorPen` por calibre)* | Zona vital primaria protegida por placas del chaleco. |
| **Abdomen (`stomach`)** | `1,10×` *(error)* | **`0,92×`** | **Sí** *(faldón del chaleco)* | Corrige la anomalía actual donde el estómago hacía más daño que el corazón/pulmones. |
| **Brazos (`arm`)** | `0,90×` | **`0,68×`** *(si no sigue al torso)* | **No** | Un roce en antebrazo/mano no debe quitar casi lo mismo que un tiro al pulmón ni gastar el chaleco del pecho. |
| **Piernas (`leg`)** | `0,75×` | **`0,72×`** | **No** | Disparar a las piernas evita el chaleco (`100 %` a `HP`), creando táctica real (*leg-meta* contra blindados pesados), pero con menor daño base. |

- **Fórmula realista de perforación de chaleco (`armorPen` en `[0..1]`):**
  Cuando una bala impacta en `chest` o `stomach` con `armor > 0`:
  $$\text{hpDirect} = \text{dmg} \cdot \text{armorPen}, \qquad \text{toArmor} = \text{dmg} \cdot (1 - \text{armorPen})$$
  El chaleco absorbe `min(armor, toArmor)` (con factor de desgaste `armorShred`), y cualquier excedente si el chaleco se rompe pasa íntegro a `hp`.
  - Ejemplo clave con **AWM `.338`** (`dmg = 88`, `armorPen = 0.65`): contra un enemigo con `100 HP + 100 Chaleco`, el primer tiro al pecho mete **`57 HP` directos + `31` al chaleco** (dejándolo herido a `43 HP`, **2 tiros al pecho garantizados**, en lugar de los absurdos 3 tiros actuales con `0 HP` en el primero).

#### B) Tabla Comparativa Completa por Arma (Actual vs. Propuesto)

| Arma | Daño (`Actual → Prop.`) | Cabeza (`Actual → Prop.`) | `armorPen` *(Nuevo)* | `v₀` Bala (`Actual hitscan → Prop. real m/s`) | Retraso a `50 m` / `150 m` | Gravedad Bala (`m/s²`) & `Zero` | Falloff (`Inicio→Fin` : `MinMult`) | Penetración de Materiales *(Nuevo)* | Desenfunde `drawMs` *(Nuevo)* |
|---|---|---|---|---|---|---|---:|---|---:|
| **Machete / Cuchillo** | `28 →` **38** *(Machete)* / **34** *(Cuchillo, 340 ms)* | `1,3× →` **1,5×** (`57`) | `1,00` *(ignora)* | Cuerpo a cuerpo (`2,6 m`, barrido `90 ms`) | `0 ms` | — | — | Tala mangles (`55 dmg`), **rompe puertas (`45 dmg`)** y vidrios; **`0 dmg` a tanques** | `240 ms` |
| **Makarov PM (9×18)** | `28 →` **27** | `1,6× →` **1,85×** (`50`) | **`0,15`** | `360 (0ms) →` **`295 m/s`** *(subsónica real)* | `169 ms` / `508 ms` | `13,2` (`Zero 25 m`) | `18→65 m` (`0,58×`) | Solo **vidrio** (`-15 %` dmg) y follaje; **no** atraviesa puertas | `260 ms` |
| **Revólver .357** | `36 →` **44** | `1,85× →` **2,28×** (**100** `<25m`) | **`0,35`** | `430 (0ms) →` **`390 m/s`** | `128 ms` / `385 ms` | `13,2` (`Zero 35 m`) | `25→85 m` (`0,62×`) | **Vidrio** (`-10 %`), **contraventana** (`-35 %`), puerta fina (`-55 %`) | `340 ms` |
| **Escopeta 870 (12G)** | `13×8 →` **13,5 × 9** (`121,5`) | `1,35× →` **1,35×** | **`0,12`** | `400 (0ms) →` **`330 m/s`** | `151 ms` / — *(máx `45 m`)* | `14,5` (`Zero 15 m`) | `7→28 m` (`0,22×`) | Rompe vidrio y **destroza puertas/contraventanas (`1,35×` daño madera)**; no perfora muros | `460 ms` |
| **HK MP5 (9×19)** | `15 →` **16** | `1,45× →` **1,75×** (`28`) | **`0,18`** | `400 (0ms) →` **`360 m/s`** | `139 ms` / `417 ms` | `13,2` (`Zero 35 m`) | `20→68 m` (`0,58×`) | **Vidrio** (`-12 %`) y contraventanas abiertas/finas (`-50 %`) | `340 ms` |
| **Carabina M4A1 (5,56)** | `17 →` **19** | `1,6× →` **1,95×** (`37`) | **`0,38`** | `880 (0ms) →` **`740 m/s`** | **`68 ms`** / **`203 ms`** | `13,2` (`Zero 100 m`) | `55→195 m` (`0,74×`) | **Vidrio** (`-8 %`), **contraventana** (`-30 %`), **puerta madera** (`-45 %`) | `450 ms` |
| **Fusil AK-47 (7,62×39)** | `22 →` **24** | `1,55× →` **2,10×** (**50,4**) | **`0,46`** | `715 (0ms) →` **`610 m/s`** | **`82 ms`** / **`246 ms`** | `13,2` (`Zero 100 m`) | `50→185 m` (`0,76×`) | **Vidrio** (`-5 %`), **contraventana** (`-22 %`), **puerta madera** (`-32 %`), chapa auto civil (`-55 %`) | `500 ms` |
| **AWM .338 Lapua** | `76 →` **88** | `2,0× →` **2,35×** (**207**) | **`0,65`** | `900 (0ms) →` **`860 m/s`** | **`58 ms`** / **`174 ms`** *(300m: `349 ms`)* | `12,5` (`Zero 150 m`) | `120→480 m` (`0,88×`) | **Atraviesa vidrio (`0 %`), contraventanas (`-15 %`), puertas (`-22 %`) y 1 cuerpo blando (`colateral -35 %`)**; se detiene en contenedores/roca/concreto | `680 ms` |
| **M249 SAW (5,56)** | `15 →` **17,5** | `1,5× →` **1,85×** (`32`) | **`0,38`** | `850 (0ms) →` **`720 m/s`** | **`69 ms`** / **`208 ms`** | `13,2` (`Zero 100 m`) | `55→190 m` (`0,72×`) | Igual que M4A1 + **`1,25×` daño a vehículos ligeros/drones** (fuego de supresión) | `780 ms` |
| **M2 .50 BMG** *(trípode / Humvee)* | `25 →` **36** | `1,5× →` **1,90×** (`68`) | **`0,72`** | `890 (0ms) →` **`810 m/s`** | **`62 ms`** / **`185 ms`** | `12,5` (`Zero 150 m`) | `90→320 m` (`0,82×`) | **Antimaterial:** atraviesa puertas/madera (`-15 %`), daña vehículos **`1,6×`**, y **erosiona celdas de casas destructibles (`14 dmg`/tiro)**; **bloqueada** en contenedores y terreno | `950 ms` *(o `1,1 s` tríp.)* |
| **RPG-7 / Javelin / Mortero / Tatuco** | `130` / `160` / `115` / `95` | — | Ignora chaleco | Ya usan proyectil `dt` (`30→72`, `44`, `lob`) | Real actual | `1,5` / guiado / `16` | Por radio de onda | Subir velocidad crucero RPG-7 de `72 →` **`92 m/s`** (más fiel al PG-7V sin volverse hitscan) | `850–950 ms` |

> **Nota sobre silenciador (`shared/suppressor.js`):** Con este diseño balístico, enroscar el silenciador con `U` reduce un **`8 %` la `muzzleVelocity`** (convirtiendo a la **MP5** y **Makarov** en 100 % subsónicas sin chasquido `flyby`, mientras que en **M4/AK/AWM** elimina el fogonazo y reduce el estruendo de boca a `70 m`, pero **conserva un chasquido supersónico tenue** si la bala pasa a `< 4 m` del oído enemigo).

---

### 2.3 Regla de Penetración Selectiva (*1-Hop Smart Wallbang*)
Para que las coberturas se sientan físicas sin disparar el coste de CPU en servidor ni atravesar el mapa:
- Cada bala tiene un presupuesto entero **`penPower`** (`0` pistola/escopeta, `1` revólver/MP5, `2` M4A1/M249, `3` AK-47, `4` AWM `.338`, `5` M2 `.50`).
- **Materiales perforables (máximo `1` perforación por bala, `maxHits = 2`):**
  1. `tag === 'window'` (vidrio): coste `0` (toda bala rompe el cristal **y continúa su vuelo** con `0.85×..1.0×` de su daño; hoy el cristal se traga balas de `.338`!).
  2. `door.shutter === true` (contraventana de madera `40 HP`): requiere `penPower >= 1`, daña la contraventana y sigue con `0.65×..0.85×` de daño.
  3. `tag === 'door'` (puerta de madera `90 HP`) / `balcony_rail` / `fence` de madera: requiere `penPower >= 2`, daña la puerta y sigue con `0.55×..0.85×` de daño y `-25 %` de velocidad restante.
- **Materiales 100 % impenetrables (detienen en seco cualquier bala):** terreno (`terrain`), rocas (`boulder`), muros de concreto/piedra (`stone_wall`), fragmentos estructurales (`house_chunk`), contenedores del Carguero (`scenario_house` / `meta.container`), cascos blindados (`tanque`) y árboles gruesos (`tree_trunk`, `palm_trunk`).

---

### 2.4 Arquitectura de Proyectiles con Retraso en Servidor y Cliente (`≥ 30 FPS` y `0 GC`)

El mayor riesgo al pasar de *hitscan* a proyectiles con tiempo de vuelo en un juego multijugador a `20 Hz` es doble:
1. **Doble castigo de latencia (*Ping + Flight Time*):** si el servidor simplemente lanza la bala en `now` sin compensar el `viewTime` del tirador, un jugador con `80 ms` de ping tendría que adelantar la mira `80 ms + t_vuelo`.
2. **Caída de FPS / Garbage Collection:** si una M249, un MP5 y una minigun de helicóptero crean objetos `new Bullet()` o `THREE.Mesh` a `1.000 RPM`, el recolector de basura congelará los **30 FPS**.

#### Solución Arquitectónica: *Hybrid Lag-Compensated Pooled Ballistics*

```
[Cliente dispara t_c]
   ├─► Visual inmediato (0 ms): fogonazo, humo, vaina, retroceso, sonido FP propio
   │   y nace TRAZADORA VOLADORA en pool TypedArray (avanza a v₀ con caída g)
   └─► Red (C2S.SHOOT): { origin, dir, weapon, viewTime, sup, ads }
                │
                ▼
[Servidor recibe en t_s, calcula rewindOffset = clamp(t_s - viewTime, 0, 300ms)]
   ├─► Emite inmediato S2C.SHOT_SPAWNED (compacto: shooterId, weapon, origin, dir, seed, sup)
   │   para que los demás clientes vean salir la trazadora y agenden el audio a d / 343 m/s.
   ├─► PASO A (Ventana CQB ≤ 1 tick = 50 ms, p. ej. primeros 15–37 m según v₀):
   │   Barre el tramo [0 .. v₀ · 0.050s] con `raycastVoxels` + cápsulas en `t_eval = t_s - rewindOffset`.
   │   • Si impacta aquí: daño inmediato (0 lag extra en combate cuerpo a cuerpo / interiores).
   └─► PASO B (Si sigue volando más allá de 50 ms):
       Se inserta en `BulletPool` fijo de la sala (`MAX_ACTIVE_BULLETS = 256`, arrays planos `Float32Array` / `Int32Array`, **0 asignaciones de memoria**).
       En cada tick del servidor (`dt = 50 ms`):
       • Avanza de `t` a `t + dt` por la parábola exacta:
         x(t) = ox + vx·t,   y(t) = oy + vy·t - ½·g·t²,   z(t) = oz + vz·t
       • *Swept Segment Raycast* entre `P(t)` y `P(t + dt)` (nunca atraviesa paredes ni cuerpos delgados por *tunneling*).
       • Contra entidades móviles usa `positionAt(target, now - rewindOffset)` (acotado a `MAX_REWIND_MS = 300 ms`): así el tirador **solo adelanta la mira por el tiempo físico real de la bala**, nunca por su ping de red!
       • Al chocar o alcanzar `flightTimeMax`: aplica daño, emite `S2C.BULLET_IMPACT` (solo si dio en entidad/estructura o corrigió a un cliente) y libera el índice del pool (`swap-remove` en $O(1)$).
```

#### Presupuesto estricto de CPU y GPU (Garantía de `≥ 30 FPS`)
- **Servidor (Node.js a `20 Hz`):**
  - Incluso en un tiroteo extremo de 12 jugadores/bots disparando ráfagas automáticas simultáneas, una bala vive en promedio `0,18 s` (`~3,5 ticks`), por lo que jamás hay más de **`35–55` balas simultáneas en vuelo**.
  - `50` segmentos barridos × `1` consulta espacial `colliders.queryNear` + `rayHitsBody` (con descarte esférico `REACH` en `shared/hitbox.js#L280-L283`) cuesta **`< 0,18 ms` por tick de `50 ms`** (`0,36 %` de un núcleo CPU) y **`0 bytes` en el heap**.
- **Cliente (Three.js a `≥ 30 FPS`):**
  - **Cero `THREE.Mesh` nuevos:** se reutiliza **un único `THREE.LineSegments` (o `InstancedMesh` de `128` dardos luminosos de 2 triángulos = `1 draw call` total para todas las balas del mapa)**.
  - En cada frame (`update(dt)`), cada trazadora activa actualiza únicamente sus 2 vértices (`cola = P(max(0, t - 0.022))` y `punta = P(t)`) sobre el `Float32Array` del `BufferAttribute`.
  - Cuando `t >= t_impact`, el cliente dispara en ese instante exacto `gunFx.emitImpact`, `decals.addBulletHole` y `audio.playBulletImpact` — logrando que **veas volar la bala, la veas caer con la gravedad y veas saltar las chispas/polvo exactamente cuando la punta toca la pared o el enemigo**.

---

## 3. Evaluación de Jugabilidad y "Gunfeel": Qué Existe vs. Qué Integrar

### 3.1 Estado actual vs. Mejoras recomendadas

| Dimensión de Gunfeel | Qué YA existe hoy en el código | Qué falta o debe ajustarse para realismo táctico |
|---|---|---|
| **1. Dispersión (`shared/spread.js`)** | Cono dinámico por postura (`crouch 0,8×`, `prone 0,6×`), `ADS` (`0,35×`, óptica `0,08×`), velocidad horizontal, aire (`+0,05 rad`) y `HIP_ADD` solo en `sniper` (`+0,05`). | 1) **Añadir *Bloom* progresivo en fuego sostenido** (`bloomPerShot` + recuperación exponencial `bloomDecay` al soltar gatillo) para que vaciar 100 tiros de M249 desde la cadera abra el cono.<br>2) **Añadir `HIP_ADD` realista a fusiles/LMG** (`+0,018` M4, `+0,022` AK, `+0,032` M249): hoy el M4 de cadera tiene `0,0095 rad` (láser a 25 m sin apuntar).<br>3) **Pasar `ads` al servidor en escopeta** (`combat.js#L254`) y cambiar el cuadrado `Math.random() - 0.5` por distribución circular con `2` perdigones en anillo interior + `7` exteriores (evita "rosquillas" vacías en el centro). |
| **2. Retroceso (`shared/recoil.js`)** | Excelente base: `vertical`, `horizontalBias`, `horizontalRandom`, `firstShotMult`, `climb` hasta `climbCap`, `adsMult`, `crouchMult` y resorte `recoilReturnOmega`. | 1) **Falta `proneMult` (`0,52×` en fusiles y **`0,38×` en M249/AWM** tipo bípode apoyado):** hoy `weapons.js#L583` ignora `this.isProne`, por lo que tirarse cuerpo a tierra da **menos** control de retroceso que agacharse (`0,80×`).<br>2) **Penalización en movimiento/aire (`moveMult = 1,22×`):** disparar un AK-47 corriendo de lado debe sacudir más que plantado.<br>3) **Micro-retroceso visual en 3ra persona** (hoy los demás jugadores no ven patear el fusil del tirador). |
| **3. Trazadoras y viaje visual (`effects.js`)** | Pool sin GC con `pinnedTracerStart` (`muzzleProject.js`) para que nazcan de la boca real del viewmodel FP. | **Reemplazar el rayo láser instantáneo de punta a punta (`80 ms`)** por un **pulso luminoso viajero** (`longitud = v₀ × 0,022 s`, color cálido ámbar/latón `#fcd34d` en calibres reales en lugar de azul cian sci-fi `#bae6fd`, y más tenue o sin trazadora en armas silenciadas subsónicas). |
| **4. Fogonazo, humo y casquillos (`gunFx.js`)** | **Sobresaliente:** `InstancedMesh` de latón y cartuchos rojos con rebote en piso, demora de cerrojo/corredera (`packCasing.js`), volcado de 6 vainas en revólver y humo bajo mira. | Mantener intacto (`3` draw calls fijas). Solo añadir límite adaptativo `MAX_FX_DISTANCE = 55 m` cuando el monitor de FPS baje de `33 FPS`. |
| **5. Impactos por material (`gunFx.js` + `decals.js`)** | `decals.js` y `sfxRegistry.js` **ya clasifican 7 materiales** (`dirt`, `stone`, `wood`, `metal`, `water`, `glass`, `flesh`) con normales de Rapier y sonidos/rebotes distintos. | **`gunFx.emitImpact` (`gunFx.js#L284-L319`) ignora el material detectado por `decals.js`:** hoy siempre suelta polvo beige y 70 % de chispas metálicas aunque dispares al pasto, barro o al río! Pasar `hitInfo` a `emitImpact` para emitir: **salpicadura blanca sin hueco en `water`**, **chispas brillantes sin polvo en `metal` (vehículos/contenedores)**, **astillas marrones sin chispas en `wood`**, y **tierra oscura sin chispas en `dirt`/`grass`**. |
| **6. Acústica: velocidad del sonido (`343 m/s`) y eco (`audio.js` / `shotMix.js`)** | Las **explosiones** ya tienen retardo `d / 343 m/s` + crossfade `near/far` + eco del valle (`sfxRegistry.js#L117-L137`). Los disparos ya tienen `shot_*_far`, paso-bajo `> 40 m`, compresor, limitador y `playBulletFlyby`. | **Añadir retardo acústico `delay = min(1.2, dist / 343)` a disparos ajenos (`!own`) en `playShot` + cola de eco exterior a `> 65 m`:** así, cuando te disparan un AWM desde `250 m`, a los `0,29 s` oyes primero el **chasquido supersónico (`flyby`)** junto a tu cabeza e impacto en la roca, y **`0,44 s` después (`0,73 s` total)** llega el trueno grave del rifle resonando en el valle o el río Magdalena. Coste CPU: `0` (se agenda nativamente en `AudioContext.currentTime + delay`). |
| **7. Peso, desenfunde y recarga (`weapons.js`, `reloadPlan.js`, `tpCarry.js`)** | Velocidad por peso (`moveSpeedMult`: `1,06×` MP5 hasta `0,72×` M2), tiempo de `ADS` por peso + mira (`carryAdsTime` + `adsTimeAddMs`), y **recarga táctica vs. vacía + cartucho a cartucho ya implementadas** en `shared/reloadPlan.js`! | **Falta tiempo real de desenfunde (`drawMs`) autoritativo:** hoy `weapons.js#L319` pone `0,08 s` fijos para todas las armas y `playerActions.js#L518` tiene `0 ms` en servidor (permite *quick-swap* instantáneo AWM → Escopeta → RPG). Sincronizar `readyAt = now + wSpec.drawMs` (`240 ms` pistola/cuchillo, `450–500 ms` fusiles, `680–950 ms` AWM/LMG/RPG) con la animación `draw` del viewmodel FP. |

---

## 4. Plan de Implementación por Fases Priorizado (Manteniendo ≥ 30 FPS)

### Fase 1 — Balance Realista de Daño, Zonas, Perforación de Chaleco y Desenfunde (Bajo riesgo, 0 impacto en FPS)
1. **`shared/hitbox.js` y `shared/armor.js`:**
   - Ajustar `ZONE_DAMAGE` (`chest: 1.0`, `stomach: 0.92`, `arm: 0.68`, `leg: 0.72`).
   - Restringir `absorbWithArmor` únicamente a `zone === 'chest' || zone === 'stomach'` e incorporar `wSpec.armorPen` para que calibres de fusil, `.338` y `.50 BMG` transfieran daño parcial a `HP` a través del chaleco.
2. **`shared/config.js`, `client/js/player/weapons.js` y `server/room/playerActions.js`:**
   - Actualizar la tabla `WEAPONS` / `WEAPON_BALLISTICS` (velocidades `295–860 m/s`, gravedad `1,35×`, `headshotMult`, `falloff` y `drawMs`).
   - Validar `p.weaponReadyAt = now + wSpec.drawMs` al cambiar de arma en cliente y servidor para eliminar el *quick-swap* instantáneo.
   - Subir velocidad de crucero del cohete `RPG-7` en `shared/heavyFlight.js` (`72 → 92 m/s`) y dar daño estructural de madera (`1,6×` puertas) al Machete y erosión de celdas (`house_chunk`) a la `M2 .50`.

### Fase 2 — Proyectiles con Tiempo de Viaje (`BulletPool`) y Penetración Selectiva de 1 Salto
1. **`shared/ballistics.js` + nuevo módulo puro `shared/bulletSim.js`:**
   - Crear el simulador determinista sin asignaciones (`BulletPool` con arrays tipados de capacidad `256`) que evalúa el tramo inmediato `CQB` (`≤ 50 ms`, `~15–37 m`) al disparar y encola en el pool los disparos de media/larga distancia.
   - Integrar la regla de **Penetración Selectiva (`penPower`, máx. 1 salto)** para vidrios (`window`), contraventanas (`shutter`) y puertas de madera (`door`), deteniendo siempre en terreno, roca, casas, puentes y contenedores.
2. **`server/room/combat.js` y `shared/protocol.js`:**
   - Separar la emisión de salida `SHOT_FIRED` / `SHOT_SPAWNED` del impacto diferido `BULLET_IMPACT` cuando la bala vuele más de `1 tick`, evaluando `positionAt(target, now - rewindOffset)` en cada barrido de `50 ms` para conservar al 100 % la compensación de latencia.
   - Activar gravedad balística también en bots (`bots.js` compensa elevación con `bulletDropAt(wSpec, dist)` + error según dificultad).

### Fase 3 — Trazadoras Viajeras Sincronizadas, Impactos por Material y Acústica `343 m/s`
1. **`client/js/world/effects.js` y `client/js/main.js`:**
   - Transformar `tracerPool` de línea estática completa a segmento luminoso corto que viaja por la parábola de `computeBulletPath` a `wSpec.muzzleVelocity` (`1 draw call`), disparando `decals.addBulletHole`, `gunFx.emitImpact` y `audio.playBulletImpact` en el frame exacto de llegada (`t = flightTime`).
2. **`client/js/world/gunFx.js`:**
   - Conectar el material devuelto por `decals.js` (`hitInfo` / `impactMaterial`) a `gunFx.emitImpact` para diferenciar visualmente **agua** (salpicadura blanca, sin chispas), **metal** (chispas vivas), **madera** (astillas sin chispas) y **tierra/pasto** (polvo oscuro sin chispas).
3. **`client/js/audio/audio.js` y `client/js/audio/shotMix.js`:**
   - Agendar los disparos remotos en `AudioContext.currentTime + Math.min(1.2, dist / 343)` y disparar `playBulletFlyby` en el instante real en que el proyectil cruza el punto de máxima aproximación (`ca.t * flightTime`), logrando el efecto acústico real **chasquido supersónico primero → disparo lejano con eco después**.

### Fase 4 — Pulido de Dispersión (*Bloom*), Retroceso `Prone` y Verificación de 30 FPS
1. **`shared/spread.js` y `shared/recoil.js`:**
   - Añadir `bloom` progresivo por disparo continuo, `HIP_ADD` para fusiles/LMG, patrón circular de `9` perdigones con soporte `ADS` en escopeta, y `proneMult` (`0,38×–0,55×`) + `moveMult` (`1,2×`) en retroceso.
2. **Validación final (`npm run check` + telemetría de rendimiento):**
   - Pruebas unitarias deterministas de `bulletSim`, perforación de chaleco, penetración de vidrio/puerta, compensación de latencia en vuelo y verificación de `renderer.info.render.calls` (manteniendo `0` draw calls extra y **≥ 30 FPS** bajo fuego cruzado de 12 entidades).
