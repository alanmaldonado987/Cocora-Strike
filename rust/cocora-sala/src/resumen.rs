//! El resumen del estado de cada tick (`server/recording/stateDigest.js`): las mismas filas, en el mismo orden, y su
//! huella. Es lo que se compara con la grabación.

use crate::bots::Memoria;
use crate::bots_conducir::Viaje;
use crate::drones::Dron;
use crate::equipos::Tipo;
use crate::explosivos::{Area, Proyectil};
use crate::fauna::Animal;
use crate::melee::Cuchilla;
use crate::paquetes::Paquete;
use crate::sala::Sala;
use crate::vehiculos::Vehiculo;
use cocora_bots::{Agente, PuestoBot};
use cocora_rules::bala::VueloBala;
use cocora_rules::equipos::Bando;
use serde_json::{json, Value};
use sha1::{Digest, Sha1};

/// `bits(n)`: los 64 bits en hexadecimal. JavaScript guarda NaN siempre con los mismos.
fn bits(n: f64) -> String {
    let n = if n.is_nan() { f64::NAN } else { n };
    format!("{:016x}", n.to_bits())
}

/// `numbersById(entries)`
fn por_id<'a>(entradas: impl IntoIterator<Item = (&'a str, f64)>) -> Value {
    let mut filas: Vec<_> = entradas.into_iter().collect();
    filas.sort_by_key(|&(id, _)| id);
    filas
        .into_iter()
        .map(|(id, n)| json!([id, bits(n)]))
        .collect()
}

fn fila_partida(s: &Sala) -> Value {
    let vivos = s.jugadores.values().filter(|p| p.sigue_vivo()).count();
    let marcador = |v: [f64; 2]| por_id([(Bando::A.id(), v[0]), (Bando::B.id(), v[1])]);
    let equipos = s.partida.as_ref().map(|p| {
        let (kind, muertes, niveles) = match &p.tipo {
            Tipo::Equipos(_) => (None, json!([]), json!([])),
            Tipo::Resurgimiento => (Some("resurgence"), marcador(p.muertes), json!([])),
            Tipo::Carrera(c) => {
                let muertes = c.muertes.iter().map(|(id, &n)| (id.as_str(), n));
                let niveles = c.niveles.iter().map(|(id, &n)| (id.as_str(), n as f64));
                (Some("gungame"), por_id(muertes), por_id(niveles))
            }
            Tipo::Zombis(_) => (Some("zombies"), json!([]), json!([])),
            Tipo::Bandera(_) => (Some("ctf"), marcador(p.muertes), json!([])),
        };
        let mut fila = json!({
            "kind": kind,
            "round": bits(p.ronda()),
            "roundState": if p.peleando() { "fighting" } else { "intermission" },
            "score": marcador(p.puntos),
            "deaths": muertes,
            "levels": niveles,
            "respawnAt": por_id(p.reaparecen.iter().map(|(id, &t)| (id.as_str(), t))),
        });
        if let Tipo::Zombis(z) = &p.tipo {
            fila["zombies"] = z.resumen();
        }
        if let Tipo::Bandera(b) = &p.tipo {
            fila["flags"] = b.resumen();
        }
        fila
    });
    let t = s.tormenta;
    json!({
        "phase": s.fase.id(),
        "alive": bits(vivos as f64),
        "storm": [
            bits(t.centro[0]),
            bits(t.centro[1]),
            bits(t.radio),
            bits(t.meta[0]),
            bits(t.meta[1]),
            bits(t.fase as f64),
            t.estado.id(),
            bits(t.timer),
        ],
        "plane": s.avion.as_ref().map(|a| json!([bits(a.x), bits(a.z), bits(a.lleva), a.activo])),
        "team": equipos,
    })
}

/// `stateRows(room)`
pub fn filas(s: &Sala) -> Value {
    let mut gente: Vec<_> = s.jugadores.values().collect();
    gente.sort_by(|a, b| a.id.cmp(&b.id));
    let jugadores: Value = gente
        .iter()
        .map(|p| {
            let (c, l) = (&p.cuerpo, &p.lleva);
            json!([
                p.id,
                bits(c.x),
                bits(c.y),
                bits(c.z),
                bits(c.yaw),
                bits(p.hp),
                bits(p.blindaje),
                bits(l.shield),
                p.vivo,
                p.abatido.is_some(),
                c.state,
                l.equipped,
                bits(l.reserve_ammo),
                bits(l.medkits),
                bits(l.bandages),
                bits(p.bajas),
                bits(p.recarga_hasta),
                bits(p.puesto),
                c.vehicle_id,
                bits(c.seat),
                p.dron,
                bits(p.drones.map_or(0.0, |d| d[0])),
                bits(p.drones.map_or(0.0, |d| d[1])),
            ])
        })
        .collect();
    let armas: Value = gente
        .iter()
        .map(|p| {
            let suyas: Value = p
                .lleva
                .armas
                .iter()
                .filter(|(_, r)| r.unlocked || r.mag != 0.0 || r.reserve != 0.0)
                .map(|(id, r)| json!([id, r.unlocked, bits(r.mag), bits(r.reserve)]))
                .collect();
            json!([
                p.id,
                suyas,
                por_id(p.lleva.throwables.iter().map(|&(k, n)| (k, n))),
                p.lleva.weapon_skins.get("fists"),
                p.guardada,
                p.cadena.paso.map(bits),
                p.cadena.en.map(bits),
            ])
        })
        .collect();
    let botin: Value = s
        .botin
        .values()
        .map(|o| json!([o.id, o.tipo, o.variante, o.cuantos.map(bits), o.abierto]))
        .collect();
    json!({
        "match": fila_partida(s),
        "random": bits(s.azar.pedidos),
        "players": jugadores,
        "weapons": armas,
        "loot": botin,
        "doors": puertas(s),
        "windows": vidrios(s),
        "containers": contenedores(s),
        "bullets": balas(s),
        "projectiles": proyectiles(s),
        "areas": areas(s),
        "vehicles": vehiculos(s),
        "wildlife": fauna(s),
        "drones": drones(s),
        "melee": filos(s),
        "airdrops": paquetes(s),
        "world": {
            "houses": rotos(s.casas_rotas()),
            "bridges": rotos(s.puentes_rotos()),
            "destroyed": s.estructuras_caidas(),
            "fruits": s.fruta_que_falta().iter().map(|&(id, n)| json!([bits(id as f64), [bits(n)]])).collect::<Value>(),
            "clock": bits(s.reloj),
        },
    })
}

/// `traceRows(room)`: las filas del resumen y lo que recuerda cada bot, que no entra en la huella. Los campos que
/// JavaScript aún no ha creado salen en cero o en `null`.
pub fn filas_con_bots(s: &Sala) -> Value {
    let mut todo = filas(s);
    let puesto = |id: &str| s.multitud.as_ref().and_then(|m| m.puesto(id));
    todo["bots"] = s
        .jugadores
        .values()
        .filter_map(|p| Some((p, p.ia.as_deref()?)))
        .map(|(p, ia)| {
            let agente = puesto(&p.id).map(|(e, a)| fila_agente(e, a));
            json!({ "id": p.id, "ai": fila_memoria(ia), "crowd": agente })
        })
        .collect();
    todo
}

fn fila_memoria(ia: &Memoria) -> Value {
    let xz = |[x, z]: [f64; 2]| json!({ "x": bits(x), "z": bits(z) });
    let visto = ia.visto.map(|v| {
        let [x, y, z] = v.pos.map(bits);
        json!({ "x": x, "y": y, "z": z, "at": bits(v.en) })
    });
    let meta_seca = ia.meta_seca.map(|g| {
        json!({ "fromX": bits(g.de[0]), "fromZ": bits(g.de[1]), "pt": xz(g.a), "until": bits(g.hasta) })
    });
    let persigue = ia.persigue.iter().map(|(id, t)| {
        json!([id, {
            "best": bits(t.mejor),
            "since": bits(t.desde),
            "last": bits(t.ultimo),
            "skipUntil": bits(t.dejar_hasta),
        }])
    });
    let esquivados = ia.esquivados.iter().map(|&id| bits(id as f64));
    let ruta = ia.ruta.as_ref().map(|r| -> Vec<Value> {
        let punto = |p: &[f64; 3]| json!({ "x": bits(p[0]), "y": bits(p[1]), "z": bits(p[2]) });
        r.iter().map(punto).collect()
    });
    let mut fila = json!({
        "wanderAngle": bits(ia.paseo),
        "nextDecisionAt": bits(ia.decide_en),
        "strafeDir": bits(ia.lado),
        "spottedTargetId": ia.fichado,
        "spottedSince": bits(ia.fichado_en),
        "nextVisionCheckAt": bits(ia.mira_en),
        "cachedTargetId": ia.blanco,
        "lastSeen": visto,
        "nextBurstAllowedAt": bits(ia.rafaga_en),
        "stuckRefX": bits(ia.atasco_ref[0]),
        "stuckRefZ": bits(ia.atasco_ref[1]),
        "stuckTimer": bits(ia.atasco),
        "evadeUntil": bits(ia.esquiva_hasta),
        "evadeYaw": bits(ia.esquiva_yaw),
        "slideUntil": bits(ia.desliza_hasta),
        "nextSlideAllowedAt": bits(ia.desliza_en),
        "whiskerSide": bits(ia.rodeo),
        "whiskerUntil": bits(ia.rodeo_hasta),
        "awayUntil": bits(ia.aleja_hasta),
        "chases": persigue.collect::<Vec<_>>(),
        "flankOffset": ia.flanco.map(bits),
        "nextVehicleCheckAt": bits(ia.vehiculo_en),
        "nextVehicleLookAt": bits(ia.mira_vehiculo_en),
        "vehicleTrip": ia.viaje.as_ref().map(fila_viaje),
        "jumpDelay": bits(ia.salta_en),
        "targetPoint": ia.destino.map(xz),
        "deployT": bits(ia.emplazado),
        "coverGoal": ia.cobertura.map(xz),
        "coverUntil": bits(ia.cobertura_hasta),
        "dodged": esquivados.collect::<Vec<_>>(),
        "nextDodgeCheckAt": bits(ia.esquiva_en),
        "nextShieldDecideAt": bits(ia.escudo_en),
        "weaponBeforeShield": ia.antes_del_escudo,
        "nextGrenadeAt": bits(ia.granada_en),
        "nextThrowAt": bits(ia.lanza_en),
        "navPath": ruta,
        "navIdx": bits(ia.esquina as f64),
        "navGoal": ia.ruta_a.map(xz),
        "navRepathAt": bits(ia.ruta_en),
    });
    // Aparte: con más claves, `json!` pasa su límite de recursión
    let r = &ia.rescate;
    fila["reviveNearId"] = json!(r.cerca);
    fila["reviveNearSince"] = bits(r.cerca_desde).into();
    fila["reviveNearBest"] = bits(r.mejor).into();
    fila["reviveHoldId"] = json!(r.espera);
    fila["reviveHoldSince"] = bits(r.espera_desde).into();
    fila["reviveSkipId"] = json!(r.deja);
    fila["reviveSkipUntil"] = bits(r.deja_hasta).into();
    fila["dryGoal"] = json!(meta_seca);
    fila["waterExit"] = json!(ia.orilla.map(xz));
    fila["waterExitUntil"] = bits(ia.orilla_hasta).into();
    fila
}

fn fila_viaje(v: &Viaje) -> Value {
    let ([x, z], lleva) = v.quieto.unwrap_or_default();
    json!({
        "id": v.id,
        "goal": { "x": bits(v.meta[0]), "z": bits(v.meta[1]) },
        "until": bits(v.hasta),
        "drivingSince": v.conduce_desde.map(bits),
        "stuckT": bits(v.atasco),
        "stucks": bits(v.atascos),
        "reverseUntil": bits(v.reversa_hasta),
        "reverseSteer": bits(v.reversa_gira),
        "ramId": v.atropella,
        "ramUntil": bits(v.atropella_hasta),
        "stopping": v.frena,
        "idleX": bits(x),
        "idleZ": bits(z),
        "idleSec": bits(lleva),
    })
}

fn fila_agente(e: &PuestoBot, a: Agente) -> Value {
    let xyz = |v: [f32; 3]| {
        let [x, y, z] = v.map(|n| bits(f64::from(n)));
        json!({ "x": x, "y": y, "z": z })
    };
    json!({
        "goal": e.objetivo.map(|[x, z]| json!({ "x": bits(x), "z": bits(z) })),
        "goalAt": bits(e.objetivo_en),
        "maxSpeed": bits(e.vel_maxima),
        "used": e.usado,
        "yaw": bits(e.yaw),
        "lastX": bits(e.ultimo[0]),
        "lastZ": bits(e.ultimo[1]),
        "lastAt": bits(e.ultimo_en),
        "lastSpeed": bits(e.ultima_vel),
        "stuckTicks": bits(f64::from(e.ticks_atascado)),
        "blockedUntil": bits(e.bloqueado_hasta),
        "blockStreak": bits(f64::from(e.racha)),
        "lastBlockAt": bits(e.ultimo_bloqueo),
        "idleTicks": bits(f64::from(e.ticks_quieto)),
        "state": bits(f64::from(a.estado)),
        "targetState": bits(f64::from(a.objetivo)),
        "pos": xyz(a.pos),
        "vel": xyz(a.vel),
    })
}

fn puertas(s: &Sala) -> Value {
    let todas = s.plano.puertas.iter().zip(&s.puertas);
    todas
        .filter(|(_, e)| e.abierta || e.destruida)
        .map(|(d, e)| json!([d.id, e.abierta, e.destruida]))
        .collect()
}

fn vidrios(s: &Sala) -> Value {
    let todos = s.plano.vidrios.iter();
    todos
        .zip(&s.vidrios_rotos)
        .filter(|(_, &roto)| roto)
        .map(|(v, _)| json!([v.id, true]))
        .collect()
}

fn balas(s: &Sala) -> Value {
    let fila = |v: &VueloBala| {
        let n = [
            v.ox,
            v.oy,
            v.oz,
            v.vx,
            v.vy,
            v.vz,
            v.t,
            v.travelled,
            v.dmg_scale,
        ];
        n.map(|x| bits(f64::from(x)))
    };
    s.balas
        .vivas()
        .iter()
        .map(|b| json!(fila(&b.vuelo)))
        .collect()
}

fn proyectiles(s: &Sala) -> Value {
    let fila = |(&id, p): (&u64, &Proyectil)| {
        let ([x, y, z], [vx, vy, vz]) = (p.pos.map(bits), p.vel.map(bits));
        json!([
            bits(id as f64),
            p.tipo,
            p.dueno,
            x,
            y,
            z,
            vx,
            vy,
            vz,
            p.quieto
        ])
    };
    s.proyectiles.iter().map(fila).collect()
}

fn drones(s: &Sala) -> Value {
    let fila = |d: &Dron| {
        let [x, y, z] = d.vuelo.pos.map(bits);
        let o = d.orbita.as_ref();
        json!([
            d.id,
            d.tipo().id(),
            d.dueno,
            x,
            y,
            z,
            bits(d.vuelo.yaw),
            bits(d.hp),
            o.map(|o| o.municion.map(bits)),
            bits(o.map_or(0.0, |o| o.se_va)),
            o.map(|o| o.para_el_resumen().map(bits)),
            o.and_then(|o| o.fijado.as_ref()?.sigue.as_ref()),
        ])
    };
    s.drones.values().map(fila).collect()
}

/// Las armas blancas en el aire y los bots que desliza un remate.
fn filos(s: &Sala) -> Value {
    let fila = |b: &Cuchilla| {
        let ([x, y, z], [vx, vy, vz]) = (b.desde.map(bits), b.vel.map(bits));
        json!([b.id, b.dueno, b.variante, x, y, z, vx, vy, vz, bits(b.t)])
    };
    let empujados = s.empujados.iter();
    json!({
        "blades": s.filos.values().map(fila).collect::<Value>(),
        "knocked": empujados.map(|(id, v)| json!([id, v.map(bits)])).collect::<Value>(),
    })
}

/// `numbers` de `worldRow`
fn rotos(lista: Vec<(usize, Vec<usize>)>) -> Value {
    let hex = |n: &usize| json!(bits(*n as f64));
    let fila = |(id, partes): &(usize, Vec<usize>)| {
        json!([hex(id), partes.iter().map(hex).collect::<Value>()])
    };
    lista.iter().map(fila).collect()
}

fn vehiculos(s: &Sala) -> Value {
    let fila = |(id, v): (&String, &Vehiculo)| {
        let c = &v.cuerpo;
        let sitio = [c.x, c.y, c.z, c.heading, c.pitch, c.roll];
        let mut fila = vec![json!(id), json!(v.tipo.id)];
        fila.extend(sitio.map(|n| json!(bits(n))));
        fila.extend([c.vx, c.vy, c.vz, c.hp, c.rotor].map(|n| json!(bits(n))));
        fila.extend([
            json!(c.flipped),
            json!(bits(c.destroyed_at.unwrap_or(0.0))),
            json!(v.ocupantes),
        ]);
        Value::Array(fila)
    };
    s.vehiculos.iter().map(fila).collect()
}

fn paquetes(s: &Sala) -> Value {
    let fila = |p: &Paquete| {
        json!([
            p.id,
            bits(p.en.x),
            bits(p.en.y),
            bits(p.en.z),
            bits(p.llega)
        ])
    };
    s.paquetes.en_camino.iter().map(fila).collect()
}

fn fauna(s: &Sala) -> Value {
    let fila = |(id, a): (&String, &Animal)| {
        let ([x, y, z], c) = (a.punto().map(bits), &a.cuerpo);
        json!([
            id,
            a.especie.id,
            a.vivo,
            x,
            y,
            z,
            bits(c.yaw),
            bits(a.hp),
            a.animo.id(),
            a.blanco,
            a.pose,
            bits(a.alerta_desde),
            bits(a.alerta_hasta),
        ])
    };
    s.fauna.iter().map(fila).collect()
}

fn areas(s: &Sala) -> Value {
    let fila = |a: &Area| {
        let [x, y, z] = a.pos.map(bits);
        json!([bits(a.id), a.tipo, x, y, z, bits(a.radio), bits(a.hasta)])
    };
    s.areas.iter().map(fila).collect()
}

fn contenedores(s: &Sala) -> Value {
    let todos = s.plano.contenedores.iter();
    todos
        .map(|c| json!([bits(c.id), bits(c.y), c.destroyed]))
        .collect()
}

/// `rowsDigest(rows)`: 16 cifras hexadecimales.
pub fn huella(filas: &Value) -> String {
    let sha = Sha1::digest(filas.to_string());
    sha.iter().take(8).map(|b| format!("{b:02x}")).collect()
}

/// `stateDigest(room)`
pub fn resumen(s: &Sala) -> String {
    huella(&filas(s))
}
