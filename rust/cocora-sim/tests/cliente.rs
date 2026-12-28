//! `SimCliente` (el paso del cliente con el WASM): un paso por registro da lo mismo que `paso_jugador` directo, los
//! colisionadores se ajustan sin reindexar y el reloj de atracciones mueve las mismas piezas que `MapaUnido`.

use cocora_map::huella::huella;
use cocora_map::malecon::sur::levadizo::{Fase, MandoLevadizo};
use cocora_map::malecon::unido::mapa::MapaUnido;
use cocora_math::Mulberry32;
use cocora_sim::cliente::SimCliente;
use cocora_sim::config_datos::{player_input_buttons as bt, player_state as ps, SIM_DT};
use cocora_sim::estado::{Entrada, EstadoJugador, Eventos, Opciones};
use cocora_sim::jugador::paso_jugador;
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use cocora_sim::puente::*;
use cocora_sim::recorrido::SEMILLA_RECORRIDO;
use cocora_sim::rueda::Paseo;
use cocora_sim::vehiculo::EstadoVehiculo;

const SEMILLA_MAPA: f64 = 202699.0;
const PASOS: usize = 300;

fn poner(r: &mut Registro, tipo: u8, num: f64) {
    r.tipos.push(tipo);
    r.nums.push(num);
}

fn poner_texto(r: &mut Registro, s: &str) {
    poner(r, T_TEXTO, r.textos.len() as f64);
    r.textos.push(s.to_string());
}

fn poner_opt(r: &mut Registro, v: Option<f64>) {
    match v {
        Some(v) => poner(r, T_NUM, v),
        None => poner(r, T_AUSENTE, 0.0),
    }
}

/// Un vehículo del mundo con lo que lee `findVaultableVehicle` (`campos_saltable`).
fn escribir_saltable(v: &EstadoVehiculo, r: &mut Registro) {
    poner_texto(r, &v.tipo);
    for n in [v.x, v.y, v.z, v.heading, v.vx, v.vz] {
        poner(r, T_NUM, n);
    }
    match &v.id {
        Some(id) => poner_texto(r, id),
        None => poner(r, T_AUSENTE, 0.0),
    }
    poner_opt(r, v.destroyed_at);
    match v.burnt {
        Some(b) => poner(r, T_BOOL, if b { 1.0 } else { 0.0 }),
        None => poner(r, T_AUSENTE, 0.0),
    }
}

/// Lo que JS manda a `paso`: `[estado | entrada | eventos | reloading, hayVehiculo | vehículo? | nSaltables |
/// saltables…]`.
fn armar(
    e: &EstadoJugador,
    entrada: &Entrada,
    ev: &Eventos,
    reloading: bool,
    veh: Option<&EstadoVehiculo>,
    saltables: &[EstadoVehiculo],
) -> Registro {
    let mut r = Registro::default();
    escribir_estado(e, &mut r);
    poner_opt(&mut r, entrada.move_x);
    poner_opt(&mut r, entrada.move_z);
    poner_opt(&mut r, entrada.yaw);
    poner_opt(&mut r, entrada.pitch);
    poner(&mut r, T_NUM, entrada.buttons);
    match &entrada.equipped {
        Some(s) => poner_texto(&mut r, s),
        None => poner(&mut r, T_AUSENTE, 0.0),
    }
    escribir_eventos(ev, &mut r);
    poner(&mut r, T_BOOL, if reloading { 1.0 } else { 0.0 });
    poner(&mut r, T_BOOL, if veh.is_some() { 1.0 } else { 0.0 });
    if let Some(v) = veh {
        escribir_vehiculo(v, &mut r);
    }
    poner(&mut r, T_NUM, saltables.len() as f64);
    for s in saltables {
        escribir_saltable(s, &mut r);
    }
    r
}

/// Una corrida: el mismo estado sigue por dos caminos (registro → `SimCliente` → registro, y `paso_jugador` directo),
/// y tras cada paso las huellas del estado, los eventos y el vehículo son iguales.
fn correr(
    map_id: &str,
    inicio: impl FnOnce(
        &mut dyn MapaFisico,
    ) -> (EstadoJugador, Option<EstadoVehiculo>, Vec<EstadoVehiculo>),
) {
    let mut cliente = SimCliente::nuevo(map_id, SEMILLA_MAPA).expect("mapa jugable");
    let mut mapa = MapaJugable::generar(map_id, SEMILLA_MAPA).expect("mapa jugable");
    let (mut e_d, mut veh_d, saltables) = inicio(&mut mapa);
    let mut e_c = e_d.clone();
    let mut veh_c = veh_d.clone();
    let mut ev_d = Eventos::nuevos();
    let mut ev_c = Eventos::nuevos();
    let n_estado = campos_estado().len();
    let n_eventos = campos_eventos().len();

    let mut rng = Mulberry32::new(SEMILLA_RECORRIDO);
    let mut yaw = e_d.yaw;
    let (mut held, mut restante) = (0u32, 0);
    let (mut lx, mut lz, mut giro, mut pitch) = (0.0, 0.0, 0.0, 0.0);
    let mut reloading = false;
    for i in 0..PASOS {
        if restante == 0 {
            restante = 5 + (rng.next_f64() * 36.0) as i32;
            lx = [-1.0, -0.5, 0.0, 0.5, 1.0][(rng.next_f64() * 5.0) as usize];
            lz = [-1.0, -0.5, 0.0, 0.5, 1.0][(rng.next_f64() * 5.0) as usize];
            held = 0;
            for (boton, p) in [
                (bt::JUMP, 0.2),
                (bt::SPRINT, 0.4),
                (bt::CROUCH, 0.12),
                (bt::SLIDE, 0.08),
                (bt::COVER, 0.2),
            ] {
                if rng.next_f64() < p {
                    held |= boton;
                }
            }
            giro = (rng.next_f64() - 0.5) * 0.12;
            pitch = (rng.next_f64() - 0.5) * 2.4;
            reloading = rng.next_f64() < 0.1;
        }
        yaw += giro;
        let yaw_in = if rng.next_f64() < 0.01 { f64::NAN } else { yaw };
        let entrada = Entrada {
            buttons: f64::from(held),
            move_x: Some(lz * cocora_math::js::sin(yaw) - lx * cocora_math::js::cos(yaw)),
            move_z: Some(lz * cocora_math::js::cos(yaw) + lx * cocora_math::js::sin(yaw)),
            yaw: Some(yaw_in),
            pitch: Some(pitch),
            equipped: Some(e_d.equipped.clone()),
        };
        restante -= 1;

        // Camino directo
        paso_jugador(
            &mut e_d,
            &entrada,
            SIM_DT,
            &mut mapa,
            &mut Opciones {
                reloading,
                vehiculo: veh_d.as_mut(),
                vehiculos_saltables: Some(&saltables),
            },
            &mut ev_d,
        );

        // Camino del cliente: registro de ida y de vuelta
        let r = armar(&e_c, &entrada, &ev_c, reloading, veh_c.as_ref(), &saltables);
        cliente.paso(&r, SIM_DT).expect("paso");
        let salida = cliente.salida();
        let mut sig = leer_estado(salida, 0).expect("estado de salida");
        // Lo que Rust no escribe (ausente) lo deja JS como estaba
        sig.downed = e_c.downed;
        sig.shield = e_c.shield;
        if sig.riding_attraction.is_none() {
            sig.riding_attraction = e_c.riding_attraction.clone();
        }
        e_c = sig;
        ev_c = leer_eventos(salida, n_estado).expect("eventos de salida");
        if veh_c.is_some() {
            veh_c = Some(leer_vehiculo(salida, n_estado + n_eventos).expect("vehículo de salida"));
        } else {
            assert_eq!(salida.tipos.len(), n_estado + n_eventos, "sin vehículo");
        }

        assert_eq!(
            huella(&e_c.valor(), "e"),
            huella(&e_d.valor(), "e"),
            "estado, paso {i}"
        );
        assert_eq!(
            huella(&ev_c.valor(), "v"),
            huella(&ev_d.valor(), "v"),
            "eventos, paso {i}"
        );
        if let (Some(c), Some(d)) = (&veh_c, &veh_d) {
            assert_eq!(
                huella(&c.valor(), "c"),
                huella(&d.valor(), "c"),
                "vehículo, paso {i}"
            );
        }
    }
}

fn a_pie(m: &mut dyn MapaFisico, x: f64, z: f64) -> EstadoJugador {
    let mut e = EstadoJugador::nuevo();
    e.x = x;
    e.z = z;
    e.y = m.suelo(x, z, None);
    e.yaw = 0.7;
    e.on_ground = true;
    e.equipped = "rifle".to_string();
    e.downed = Some(false);
    e.shield = Some(50.0);
    e
}

#[test]
fn cliente_paso_igual_que_paso_jugador() {
    for map_id in ["cocora", "malecon_rio"] {
        // A pie, con un carro parado delante (entra en `vaultVehicles`)
        correr(map_id, |m| {
            let e = a_pie(m, 12.0, -7.0);
            let mut carro = EstadoVehiculo::nuevo("moto", e.x + 1.5, e.y, e.z + 1.0, 0.3);
            carro.id = Some("c1".to_string());
            carro.burnt = Some(false);
            (e, None, vec![carro])
        });
        // Al volante
        correr(map_id, |m| {
            let mut e = a_pie(m, -20.0, 30.0);
            let mut v = EstadoVehiculo::nuevo("moto", e.x, e.y, e.z, e.yaw);
            v.id = Some("v1".to_string());
            e.state = ps::VEHICLE;
            e.vehicle_id = v.id.clone();
            e.seat = 0.0;
            (e, Some(v), Vec::new())
        });
    }
    // De pasajero de la rueda
    correr("malecon_rio", |m| {
        let mut e = a_pie(m, 0.0, 0.0);
        let mut paseo = Paseo::entrar(3.0, 1.0, (e.x, e.y, e.z), e.y, 0.0, 2.0);
        paseo.phase = "in";
        paseo.lx = 0.2;
        paseo.lz = -0.1;
        e.riding_attraction = Some(paseo);
        e.vx = 1.0;
        e.vz = -1.5;
        (e, None, Vec::new())
    });
}

/// Una caja con la que se puede probar: de las que se camina encima, con espacio y altura.
fn candidatas(m: &mut dyn MapaFisico) -> Vec<usize> {
    use cocora_map::espacial::Forma;
    let n = m.colisiones().todos().len();
    (0..n)
        .filter(|&i| {
            let c = m.colisiones().colisionador(i);
            matches!(c.forma, Forma::Caja { min_x, max_x, min_z, max_z, .. }
                if c.walkable_top && c.enabled && max_x - min_x >= 2.0 && max_z - min_z >= 2.0)
                && c.max_y() - c.min_y() >= 1.0
        })
        .collect()
}

/// Da `pasos` pasos quieto, arriba de la caja `id`, y devuelve la `y` final.
fn quieto_sobre(cliente: &mut SimCliente, m: &mut dyn MapaFisico, id: usize, pasos: usize) -> f64 {
    let c = m.colisiones().colisionador(id);
    let [min_x, max_x, min_z, max_z] = c.xz();
    let top = c.max_y();
    let mut e = EstadoJugador::nuevo();
    e.x = (min_x + max_x) / 2.0;
    e.z = (min_z + max_z) / 2.0;
    e.y = top;
    e.on_ground = true;
    e.downed = Some(false);
    e.shield = Some(0.0);
    let ev = Eventos::nuevos();
    let entrada = Entrada {
        buttons: 0.0,
        move_x: Some(0.0),
        move_z: Some(0.0),
        yaw: Some(0.0),
        pitch: Some(0.0),
        equipped: Some("fists".to_string()),
    };
    let n_estado = campos_estado().len();
    let mut ev_c = ev;
    for _ in 0..pasos {
        let r = armar(&e, &entrada, &ev_c, false, None, &[]);
        cliente.paso(&r, SIM_DT).unwrap();
        let s = cliente.salida();
        let mut sig = leer_estado(s, 0).unwrap();
        sig.downed = e.downed;
        sig.shield = e.shield;
        e = sig;
        ev_c = leer_eventos(s, n_estado).unwrap();
    }
    e.y
}

#[test]
fn cliente_ajusta_colisionadores() {
    let mut cliente = SimCliente::nuevo("cocora", SEMILLA_MAPA).unwrap();
    let mut mapa = MapaJugable::generar("cocora", SEMILLA_MAPA).unwrap();
    let n = mapa.colisiones().todos().len();
    let datos = cliente.colisionadores();
    assert_eq!(datos.len(), 3 * n);
    for (i, c) in mapa.colisiones().todos().iter().enumerate() {
        assert_eq!(
            datos[3 * i],
            if c.enabled { 1.0 } else { 0.0 },
            "enabled {i}"
        );
        assert_eq!(datos[3 * i + 1].to_bits(), c.min_y().to_bits(), "minY {i}");
        assert_eq!(datos[3 * i + 2].to_bits(), c.max_y().to_bits(), "maxY {i}");
    }

    // Una caja que sostiene al jugador: apagada, cae; prendida otra vez, lo sostiene
    let mut probada = false;
    for id in candidatas(&mut mapa).into_iter().take(300) {
        let top = mapa.colisiones().colisionador(id).max_y();
        if (quieto_sobre(&mut cliente, &mut mapa, id, 5) - top).abs() > 0.05 {
            continue;
        }
        let original = [datos[3 * id], datos[3 * id + 1], datos[3 * id + 2]];
        cliente
            .ajustar_colisionadores(&[id as u32], &[0.0, original[1], original[2]])
            .unwrap();
        assert_eq!(cliente.colisionadores()[3 * id], 0.0);
        let cae = quieto_sobre(&mut cliente, &mut mapa, id, 40);
        cliente
            .ajustar_colisionadores(&[id as u32], &original)
            .unwrap();
        assert_eq!(cliente.colisionadores()[3 * id..3 * id + 3], original);
        if cae > top - 0.3 {
            continue;
        }
        let vuelve = quieto_sobre(&mut cliente, &mut mapa, id, 5);
        assert!(
            (vuelve - top).abs() <= 0.05,
            "prendido otra vez: {vuelve} frente a {top}"
        );
        probada = true;
        break;
    }
    assert!(probada, "ninguna caja probada sostuvo y soltó al jugador");

    // Cambiar `minY`/`maxY` también llega a lo que ve `paso`
    let id = 0usize;
    let [en, min_y, max_y] = [datos[0], datos[1], datos[2]];
    cliente
        .ajustar_colisionadores(&[0], &[en, min_y + 1.5, max_y + 2.5])
        .unwrap();
    let d = cliente.colisionadores();
    assert_eq!(d[3 * id + 1], min_y + 1.5);
    assert_eq!(d[3 * id + 2], max_y + 2.5);
    // Un id fuera de rango se ignora
    cliente
        .ajustar_colisionadores(&[u32::MAX], &[1.0, 0.0, 0.0])
        .unwrap();
    // Con datos de más o de menos, error y nada cambia
    let antes = cliente.colisionadores();
    assert!(cliente.ajustar_colisionadores(&[0], &[0.0, 0.0]).is_err());
    assert!(cliente
        .ajustar_colisionadores(&[0], &[0.0, 0.0, 0.0, 0.0])
        .is_err());
    assert_eq!(cliente.colisionadores(), antes);
}

#[test]
fn cliente_reloj() {
    let mut cliente = SimCliente::nuevo("malecon_rio", SEMILLA_MAPA).unwrap();
    let mut unido = MapaUnido::generar(SEMILLA_MAPA);
    let antes = cliente.colisionadores();
    for t in [37.5, 12.0, 0.0, 91.25] {
        cliente.reloj(t);
        unido.mover_reloj(t);
        let datos = cliente.colisionadores();
        let todos = unido.colisiones_mut().todos();
        assert_eq!(datos.len(), 3 * todos.len());
        for (i, c) in todos.iter().enumerate() {
            assert_eq!(
                datos[3 * i],
                if c.enabled { 1.0 } else { 0.0 },
                "enabled {i}, t={t}"
            );
            assert_eq!(
                datos[3 * i + 1].to_bits(),
                c.min_y().to_bits(),
                "minY {i}, t={t}"
            );
            assert_eq!(
                datos[3 * i + 2].to_bits(),
                c.max_y().to_bits(),
                "maxY {i}, t={t}"
            );
        }
        if t == 91.25 {
            assert_ne!(datos, antes, "el reloj debe mover alguna pieza");
        }
    }
    // Fuera del Malecón no hace nada
    let mut valle = SimCliente::nuevo("cocora", SEMILLA_MAPA).unwrap();
    let a = valle.colisionadores();
    valle.reloj(50.0);
    assert_eq!(valle.colisionadores(), a);
}

#[test]
fn cliente_levadizo() {
    let mut cliente = SimCliente::nuevo("malecon_rio", SEMILLA_MAPA).unwrap();
    let mut unido = MapaUnido::generar(SEMILLA_MAPA);
    cliente.reloj(103.0);
    let abajo = cliente.colisionadores();
    // Mando con el aviso desde t = 100: a los 112 s va subiendo
    cliente.levadizo("warning", 100.0, 0.0).unwrap();
    unido.poner_mando_levadizo(MandoLevadizo {
        fase: Fase::Aviso,
        since: 100.0,
        from: 0.0,
    });
    for t in [103.0, 112.0, 130.0] {
        cliente.reloj(t);
        unido.mover_reloj(t);
        let datos = cliente.colisionadores();
        for (i, c) in unido.colisiones_mut().todos().iter().enumerate() {
            assert_eq!(
                datos[3 * i],
                if c.enabled { 1.0 } else { 0.0 },
                "enabled {i}, t={t}"
            );
            assert_eq!(
                datos[3 * i + 1].to_bits(),
                c.min_y().to_bits(),
                "minY {i}, t={t}"
            );
            assert_eq!(
                datos[3 * i + 2].to_bits(),
                c.max_y().to_bits(),
                "maxY {i}, t={t}"
            );
        }
        if t == 103.0 {
            assert_eq!(datos, abajo, "en el aviso el puente sigue abajo");
        } else {
            assert_ne!(datos, abajo, "subiendo o arriba, el puente cambia");
        }
    }
    assert!(cliente.levadizo("otro", 0.0, 0.0).is_err());
    // Fuera del Malecón no hace nada
    let mut valle = SimCliente::nuevo("cocora", SEMILLA_MAPA).unwrap();
    let a = valle.colisionadores();
    valle.levadizo("open", 0.0, 1.0).unwrap();
    valle.reloj(5.0);
    assert_eq!(valle.colisionadores(), a);
    assert!(valle.levadizo("otro", 0.0, 0.0).is_err());
}

/// Cae quieto `pasos` pasos desde (x, y, z) por dos caminos (`SimCliente` y `paso_jugador` sobre `mapa`), con los
/// mismos bits en cada paso; devuelve la `y` final.
fn caer(
    cliente: &mut SimCliente,
    mapa: &mut MapaJugable,
    (x, y, z): (f64, f64, f64),
    pasos: usize,
) -> f64 {
    let mut e = EstadoJugador::nuevo();
    (e.x, e.y, e.z) = (x, y, z);
    e.downed = Some(false);
    e.shield = Some(0.0);
    let mut e_c = e.clone();
    let mut ev = Eventos::nuevos();
    let mut ev_c = Eventos::nuevos();
    let entrada = Entrada {
        buttons: 0.0,
        move_x: Some(0.0),
        move_z: Some(0.0),
        yaw: Some(0.0),
        pitch: Some(0.0),
        equipped: Some("fists".to_string()),
    };
    let n_estado = campos_estado().len();
    for i in 0..pasos {
        paso_jugador(
            &mut e,
            &entrada,
            SIM_DT,
            mapa,
            &mut Opciones {
                reloading: false,
                vehiculo: None,
                vehiculos_saltables: Some(&[]),
            },
            &mut ev,
        );
        let r = armar(&e_c, &entrada, &ev_c, false, None, &[]);
        cliente.paso(&r, SIM_DT).unwrap();
        let s = cliente.salida();
        let mut sig = leer_estado(s, 0).unwrap();
        sig.downed = e_c.downed;
        sig.shield = e_c.shield;
        e_c = sig;
        ev_c = leer_eventos(s, n_estado).unwrap();
        assert_eq!(
            huella(&e_c.valor(), "e"),
            huella(&e.valor(), "e"),
            "estado, paso {i}"
        );
    }
    e.y
}

#[test]
fn cliente_puente_roto() {
    let mut cliente = SimCliente::nuevo("cocora", SEMILLA_MAPA).unwrap();
    let mut mapa = MapaJugable::generar("cocora", SEMILLA_MAPA).unwrap();
    let MapaJugable::Valle(valle) = &mapa else {
        panic!("el Valle");
    };
    let n = valle.estructuras.bridges.len();
    let br = &valle.estructuras.bridges[0];
    // El centro del tramo 1 (`bridgeSectionCuts`), 3 m sobre el tablero
    let k = 1;
    let x = br.x - br.section_len / 2.0 + br.section_len * (k as f64 + 0.5) / 4.0;
    let desde = (x, br.deck_y + 3.0, br.z);
    // Los colisionadores del tramo (`meta.bridge`, `meta.section`): `setBridgeSectionBroken` también los apaga
    let ids: Vec<usize> = {
        use cocora_map::espacial::Meta;
        let idx = mapa.colisiones();
        (0..idx.todos().len())
            .filter(|&i| {
                idx.colisionador(i).meta.is_some_and(|m| {
                    matches!(idx.meta(m), Meta::Era { tramo: Some((b, s)), .. }
                        if *b == 0.0 && *s == k as f64)
                })
            })
            .collect()
    };
    assert!(!ids.is_empty(), "el tramo tiene colisionadores");
    // Lo que hace setBridgeSectionBroken en el mapa directo, y lo que manda syncMap al cliente
    let romper = |cliente: &mut SimCliente, mapa: &mut MapaJugable, roto: bool| {
        if let MapaJugable::Valle(v) = mapa {
            v.estructuras.bridges[0].broken[k] = roto;
        }
        for &id in &ids {
            let c = mapa.colisiones().colisionador_mut(id);
            c.enabled = !roto;
            let datos = [if roto { 0.0 } else { 1.0 }, c.min_y(), c.max_y()];
            cliente
                .ajustar_colisionadores(&[id as u32], &datos)
                .unwrap();
        }
        cliente.puente_roto(0, k as u32, roto).unwrap();
    };

    let entero = caer(&mut cliente, &mut mapa, desde, 60);
    romper(&mut cliente, &mut mapa, true);
    let roto = caer(&mut cliente, &mut mapa, desde, 60);
    assert!(
        roto < entero - 1.0,
        "sin tablero cae más: {roto} y {entero}"
    );
    romper(&mut cliente, &mut mapa, false);
    assert_eq!(
        caer(&mut cliente, &mut mapa, desde, 60).to_bits(),
        entero.to_bits()
    );

    // Fuera de rango: Err, sin cambiar nada
    assert!(cliente.puente_roto(n as u32, 0, true).is_err());
    assert!(cliente.puente_roto(0, 4, true).is_err());
    assert!(cliente.puente_roto(u32::MAX, u32::MAX, true).is_err());
    assert_eq!(
        caer(&mut cliente, &mut mapa, desde, 60).to_bits(),
        entero.to_bits()
    );
    // Un mapa sin puentes
    let mut carguero = SimCliente::nuevo("carguero", SEMILLA_MAPA).unwrap();
    assert!(carguero.puente_roto(0, 0, true).is_err());
}

#[test]
fn cliente_rechaza_mapa_desconocido() {
    assert!(SimCliente::nuevo("no_existe", 1.0).is_none());
}

#[test]
fn cliente_paso_fallido_limpia_la_salida() {
    let mut cliente = SimCliente::nuevo("cocora", SEMILLA_MAPA).unwrap();
    let mut e = EstadoJugador::nuevo();
    e.y = 100.0;
    e.downed = Some(false);
    let entrada = Entrada {
        buttons: 0.0,
        move_x: Some(0.0),
        move_z: Some(0.0),
        yaw: Some(0.0),
        pitch: Some(0.0),
        equipped: Some("fists".to_string()),
    };
    let r = armar(&e, &entrada, &Eventos::nuevos(), false, None, &[]);
    cliente.paso(&r, SIM_DT).unwrap();
    assert!(cliente.salida_largo() > 0);
    assert_eq!(cliente.salida_largo(), cliente.salida().tipos.len());

    // Un registro con un texto donde va un número: Err, y la salida del paso anterior ya no se lee
    let mut malo = r.clone();
    malo.tipos[0] = T_TEXTO;
    malo.nums[0] = 0.0;
    malo.textos.push("a".to_string());
    assert!(cliente.paso(&malo, SIM_DT).is_err());
    assert_eq!(cliente.salida_largo(), 0);
    assert!(cliente.salida().tipos.is_empty() && cliente.salida().nums.is_empty());
}
