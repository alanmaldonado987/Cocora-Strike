//! El resumen del estado de cada tick (`server/recording/stateDigest.js`): las mismas filas, en el mismo orden, y su
//! huella. Es lo que se compara con la grabación.

use crate::bots::Memoria;
use crate::explosivos::{Area, Proyectil};
use crate::sala::Sala;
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
    let vivos = s.jugadores.values().filter(|p| p.en_juego()).count();
    let marcador = |v: [f64; 2]| por_id([(Bando::A.id(), v[0]), (Bando::B.id(), v[1])]);
    let equipos = s.partida.as_ref().map(|p| {
        json!({
            "kind": "resurgence",
            "round": bits(1.0),
            "roundState": "fighting",
            "score": marcador(p.bajas),
            "deaths": marcador(p.muertes),
            "levels": [],
            "respawnAt": por_id(p.reaparecen.iter().map(|(id, &t)| (id.as_str(), t))),
        })
    });
    let t = s.tormenta;
    json!({
        "phase": s.fase.id(),
        "alive": bits(vivos as f64),
        "storm": [bits(t.x), bits(t.z), bits(t.radio)],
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
                false,
                c.state,
                l.equipped,
                bits(l.reserve_ammo),
                bits(l.medkits),
                bits(l.bandages),
                bits(p.bajas),
                bits(p.recarga_hasta),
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
                por_id(p.lleva.throwables.iter().map(|&(k, n)| (k, n)))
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
    json!({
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
    let todas = s.campo.iter().flat_map(|c| &c.mapa.puertas).zip(&s.puertas);
    todas
        .filter(|(_, e)| e.abierta || e.destruida)
        .map(|(d, e)| json!([d.id, e.abierta, e.destruida]))
        .collect()
}

fn vidrios(s: &Sala) -> Value {
    let todos = s.campo.iter().flat_map(|c| &c.mapa.vidrios);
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

fn areas(s: &Sala) -> Value {
    let fila = |a: &Area| {
        let [x, y, z] = a.pos.map(bits);
        json!([bits(a.id), a.tipo, x, y, z, bits(a.radio), bits(a.hasta)])
    };
    s.areas.iter().map(fila).collect()
}

fn contenedores(s: &Sala) -> Value {
    let todos = s.campo.iter().flat_map(|c| &c.mapa.contenedores);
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
