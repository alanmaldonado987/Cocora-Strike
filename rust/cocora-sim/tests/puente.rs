//! El puente de datos entre un objeto de JS aplanado (`Registro`) y los tipos de la simulación: ida y vuelta sin
//! perder nada, lectura con la veracidad de JS y rechazo de lo que Rust no representa.

use cocora_map::huella::huella;
use cocora_sim::config_datos::TIPOS_VEHICULO;
use cocora_sim::estado::{EstadoJugador, Eventos};
use cocora_sim::puente::*;
use cocora_sim::rueda::Paseo;
use cocora_sim::vehiculo::EstadoVehiculo;

/// Un registro de un estado nuevo, listo para cambiarle campos por nombre.
fn registro_estado(e: &EstadoJugador) -> Registro {
    let mut r = Registro::default();
    escribir_estado(e, &mut r);
    r
}

fn indice(campos: &[&str], nombre: &str) -> usize {
    campos
        .iter()
        .position(|c| *c == nombre)
        .unwrap_or_else(|| panic!("falta el campo {nombre}"))
}

fn poner_num(r: &mut Registro, i: usize, v: f64) {
    r.tipos[i] = T_NUM;
    r.nums[i] = v;
}

fn poner_texto(r: &mut Registro, i: usize, s: &str) {
    r.tipos[i] = T_TEXTO;
    r.nums[i] = r.textos.len() as f64;
    r.textos.push(s.to_string());
}

#[test]
fn puente_ida_y_vuelta() {
    let nuevo = EstadoJugador::nuevo();
    let mut en_rueda = EstadoJugador::nuevo();
    en_rueda.riding_attraction = Some(Paseo::entrar(3.0, 1.0, (1.0, 2.0, 3.0), 4.0, 5.0, 2.0));
    en_rueda.vehicle_id = Some("v7".to_string());
    en_rueda.x = -0.0;
    en_rueda.vy = f64::NAN;
    en_rueda.swim_climb_t = Some(0.25);
    for e in [nuevo, en_rueda] {
        let r = registro_estado(&e);
        assert_eq!(r.tipos.len(), campos_estado().len());
        let vuelta = leer_estado(&r, 0).unwrap();
        assert_eq!(huella(&vuelta.valor(), "e"), huella(&e.valor(), "e"));
        // El −0 y el NaN pasan con sus bits
        assert_eq!(vuelta.x.to_bits(), e.x.to_bits());
        assert_eq!(vuelta.vy.to_bits(), e.vy.to_bits());
    }

    let mut con_buceo = Eventos::nuevos();
    con_buceo.dive_started = Some(true);
    con_buceo.vault_break_window_id = cocora_map::huella::Valor::Texto("w3".to_string());
    con_buceo.vehicle.crash_speed = 4.5;
    for ev in [Eventos::nuevos(), con_buceo] {
        let mut r = Registro::default();
        escribir_eventos(&ev, &mut r);
        assert_eq!(r.tipos.len(), campos_eventos().len());
        assert_eq!(
            huella(&leer_eventos(&r, 0).unwrap().valor(), "v"),
            huella(&ev.valor(), "v")
        );
    }

    for t in &TIPOS_VEHICULO {
        let mut v = EstadoVehiculo::nuevo(t.id, 1.0, 2.0, 3.0, 0.5);
        v.id = Some("auto1".to_string());
        v.destroyed_at = Some(12.5);
        v.burnt = Some(false);
        for v in [EstadoVehiculo::nuevo(t.id, 1.0, 2.0, 3.0, 0.5), v] {
            let mut r = Registro::default();
            escribir_vehiculo(&v, &mut r);
            assert_eq!(r.tipos.len(), campos_vehiculo().len());
            assert_eq!(
                huella(&leer_vehiculo(&r, 0).unwrap().valor(), "c"),
                huella(&v.valor(), "c"),
                "{}",
                t.id
            );
        }
    }
}

#[test]
fn puente_lee_como_js() {
    let campos = campos_estado();
    let base = registro_estado(&EstadoJugador::nuevo());

    // `downed` solo se mira por su veracidad (en el cliente son segundos)
    let i = indice(&campos, "downed");
    assert_eq!(leer_estado(&base, 0).unwrap().downed, None);
    let mut r = base.clone();
    poner_num(&mut r, i, 12.5);
    assert_eq!(leer_estado(&r, 0).unwrap().downed, Some(true));
    poner_num(&mut r, i, 0.0);
    assert_eq!(leer_estado(&r, 0).unwrap().downed, Some(false));
    poner_num(&mut r, i, f64::NAN);
    assert_eq!(leer_estado(&r, 0).unwrap().downed, Some(false));
    r.tipos[i] = T_NULO;
    assert_eq!(leer_estado(&r, 0).unwrap().downed, Some(false));

    // `shield` se compara con `> 0`: un booleano cuenta como 1 o 0
    let i = indice(&campos, "shield");
    let mut r = base.clone();
    r.tipos[i] = T_BOOL;
    r.nums[i] = 1.0;
    assert_eq!(leer_estado(&r, 0).unwrap().shield, Some(1.0));
    poner_num(&mut r, i, 37.5);
    assert_eq!(leer_estado(&r, 0).unwrap().shield, Some(37.5));

    // Una clave que JS crea a medio camino y que aún no existe
    let i = indice(&campos, "swimClimbT");
    assert_eq!(base.tipos[i], T_AUSENTE);
    assert_eq!(leer_estado(&base, 0).unwrap().swim_climb_t, None);

    // Una atracción que no es la rueda se lee como sin paseo
    let i = indice(&campos, "ridingAttraction");
    let it = indice(&campos, "ridingAttraction.type");
    let mut r = registro_estado(&{
        let mut e = EstadoJugador::nuevo();
        e.riding_attraction = Some(Paseo::entrar(3.0, 1.0, (1.0, 2.0, 3.0), 4.0, 5.0, 2.0));
        e
    });
    assert_eq!(r.tipos[i], T_OBJETO);
    assert!(leer_estado(&r, 0).unwrap().riding_attraction.is_some());
    poner_texto(&mut r, it, "carousel");
    assert_eq!(leer_estado(&r, 0).unwrap().riding_attraction, None);

    // Un registro que empieza más adelante
    let mut con_prefijo = Registro::default();
    for _ in 0..3 {
        con_prefijo.tipos.push(T_NULO);
        con_prefijo.nums.push(0.0);
    }
    escribir_estado(&EstadoJugador::nuevo(), &mut con_prefijo);
    assert!(leer_estado(&con_prefijo, 3).is_ok());
}

#[test]
fn puente_rechaza() {
    let campos = campos_estado();
    let base = registro_estado(&EstadoJugador::nuevo());

    let mut r = base.clone();
    poner_texto(&mut r, indice(&campos, "state"), "otro");
    assert!(leer_estado(&r, 0).unwrap_err().contains("state"));

    let mut r = base.clone();
    poner_texto(&mut r, indice(&campos, "moveMode"), "otro");
    assert!(leer_estado(&r, 0).unwrap_err().contains("moveMode"));

    let mut r = base.clone();
    poner_texto(&mut r, indice(&campos, "x"), "1");
    assert!(leer_estado(&r, 0).unwrap_err().starts_with("x: "));

    // Una fase que no es de la rueda
    let mut r = registro_estado(&{
        let mut e = EstadoJugador::nuevo();
        e.riding_attraction = Some(Paseo::entrar(3.0, 1.0, (1.0, 2.0, 3.0), 4.0, 5.0, 2.0));
        e
    });
    poner_texto(&mut r, indice(&campos, "ridingAttraction.phase"), "girando");
    assert!(leer_estado(&r, 0).unwrap_err().contains("phase"));

    // La entrada con un texto donde va un número
    let ce = campos_entrada();
    let mut en = Registro::default();
    for c in &ce {
        if *c == "equipped" {
            en.tipos.push(T_TEXTO);
            en.nums.push(0.0);
            en.textos.push("fists".to_string());
        } else {
            en.tipos.push(T_NUM);
            en.nums.push(0.0);
        }
    }
    assert!(leer_entrada(&en, 0).is_ok());
    let i = indice(&ce, "moveX");
    en.tipos[i] = T_TEXTO;
    en.nums[i] = 0.0;
    en.textos.push("a".to_string());
    assert!(leer_entrada(&en, 0).unwrap_err().starts_with("moveX: "));

    // Registro corto
    assert!(leer_estado(&Registro::default(), 0).is_err());
}

#[test]
fn puente_entrada_y_saltable() {
    let ce = campos_entrada();
    let mut en = Registro::default();
    for c in &ce {
        match *c {
            "equipped" => {
                en.tipos.push(T_TEXTO);
                en.nums.push(0.0);
                en.textos.push("rifle".to_string());
            }
            _ => {
                en.tipos.push(T_NUM);
                en.nums.push(1.5);
            }
        }
    }
    let e = leer_entrada(&en, 0).unwrap();
    assert_eq!(e.buttons, 1.5);
    assert_eq!(e.move_x, Some(1.5));
    assert_eq!(e.equipped.as_deref(), Some("rifle"));

    let cs = campos_saltable();
    let mut r = Registro::default();
    for c in &cs {
        match *c {
            "type" | "id" => {
                r.tipos.push(T_TEXTO);
                r.nums.push(r.textos.len() as f64);
                r.textos
                    .push(if *c == "type" { "moto" } else { "m1" }.to_string());
            }
            "destroyedAt" | "burnt" => {
                r.tipos.push(T_AUSENTE);
                r.nums.push(0.0);
            }
            _ => {
                r.tipos.push(T_NUM);
                r.nums.push(2.0);
            }
        }
    }
    let v = leer_saltable(&r, 0).unwrap();
    assert_eq!(v.tipo, "moto");
    assert_eq!(v.id.as_deref(), Some("m1"));
    assert_eq!((v.x, v.vx, v.vz, v.heading), (2.0, 2.0, 2.0, 2.0));
    // Lo que no lee `findVaultableVehicle` queda como en createVehicleState
    assert_eq!(v.vy, 0.0);
    assert!(v.engine);
    assert_eq!(v.destroyed_at, None);
}
