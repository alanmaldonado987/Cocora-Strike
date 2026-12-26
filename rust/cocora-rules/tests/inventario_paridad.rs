//! Ranuras, cajas, recargas y miras, iguales a `shared/weaponGroups.js`, `crate.js`, `reloadPlan.js` y `sights.js`
//! (`node tools/rust/vectoresReglas.mjs inventario`). Cada secuencia de acciones va resumida en el SHA-256 de sus estados;
//! con `--traza`, `tests/data/trazas/inventario.txt` los trae todos y la prueba dice la primera acción distinta.

mod comun;

use cocora_map::consultas::{bandera, hx};
use cocora_map::huella::sha_lineas;
use cocora_rules::arma::{arma, Arma};
use cocora_rules::caja::{contenido_de_caja, tomar_de_caja, Entrada, Toma};
use cocora_rules::datos::{EXPLOSIVOS, VARIANTES};
use cocora_rules::grupos::{
    arma_del_grupo, grupo_de, primaria_en, sincronizar_primarias, variante_de_fabrica, Portador,
};
use cocora_rules::recarga::{miras_compatibles, planear_recarga};
use comun::{comparar, hs, Entradas};

/// El mismo texto, de los datos horneados (los ids del puerto son `&'static str`).
fn fijo(t: &str) -> &'static str {
    let variantes = VARIANTES.iter().flat_map(|(_, v)| v.iter().copied());
    let explosivos = EXPLOSIVOS.iter().map(|(k, _)| *k);
    arma(t)
        .map(|a: &Arma| a.id)
        .or_else(|| variantes.chain(explosivos).find(|v| *v == t))
        .unwrap_or(if t == "nada" { "nada" } else { "v2:nada" })
}

fn entrada_texto(e: &Entrada) -> String {
    // kind, type, variant, mag, reserve, amount, count, hp
    let mut c = vec!["-".to_string(); 8];
    let mut poner = |i: usize, t: String| c[i] = t;
    match *e {
        Entrada::Arma {
            id,
            variante,
            mag,
            reserva,
        } => {
            poner(0, "weapon".into());
            poner(1, id.into());
            poner(2, variante.flatten().unwrap_or("-").into());
            poner(3, hx(mag));
            poner(4, hx(reserva));
        }
        Entrada::Municion(n) => {
            poner(0, "ammo".into());
            poner(5, hx(n));
        }
        Entrada::Botiquin(n) => {
            poner(0, "medkit".into());
            poner(6, hx(n));
        }
        Entrada::Venda(n) => {
            poner(0, "bandage".into());
            poner(6, hx(n));
        }
        Entrada::Escudo(hp) => {
            poner(0, "shield".into());
            poner(7, hx(hp));
        }
        Entrada::Lanzable { variante, cuantos } => {
            poner(0, "throwable".into());
            poner(2, variante.into());
            poner(6, hx(cuantos));
        }
    }
    c.join(":")
}

/// `estadoInventario` de `vectoresReglas.mjs`.
fn estado(p: &Portador, caja: &[Entrada]) -> String {
    let unir = |v: Vec<String>| v.join(",");
    let armas = p
        .armas
        .iter()
        .filter(|(_, w)| w.unlocked || w.mag != 0.0 || w.reserve != 0.0);
    let recursos = [p.reserve_ammo, p.medkits, p.bandages, p.shield];
    [
        p.equipped.to_string(),
        p.primaries.map(|x| x.unwrap_or("-")).join(","),
        unir(
            armas
                .map(|(id, w)| {
                    format!(
                        "{id}:{}:{}:{}",
                        bandera(w.unlocked),
                        hx(w.mag),
                        hx(w.reserve)
                    )
                })
                .collect(),
        ),
        unir(recursos.map(hx).to_vec()),
        unir(
            p.throwables
                .iter()
                .map(|(k, n)| format!("{k}:{}", hx(*n)))
                .collect(),
        ),
        unir(
            p.weapon_skins
                .iter()
                .map(|(k, v)| format!("{k}:{v}"))
                .collect(),
        ),
        unir(caja.iter().map(entrada_texto).collect()),
    ]
    .join("|")
}

fn entrada_nueva(a: &[&str]) -> Entrada {
    let n = |i: usize| a[i].parse().unwrap();
    match a[1] {
        "weapon" => Entrada::Arma {
            id: fijo(a[2]),
            variante: (a[3] != "-").then(|| Some(fijo(a[3]))),
            mag: n(4),
            reserva: n(5),
        },
        "ammo" => Entrada::Municion(n(2)),
        "medkit" => Entrada::Botiquin(n(2)),
        "bandage" => Entrada::Venda(n(2)),
        "shield" => Entrada::Escudo(n(2)),
        "throwable" => Entrada::Lanzable {
            variante: fijo(a[2]),
            cuantos: n(3),
        },
        otra => panic!("entrada desconocida: {otra}"),
    }
}

/// `aplicarInventario` de `vectoresReglas.mjs`.
fn aplicar(p: &mut Portador, caja: &mut Vec<Entrada>, accion: &str) -> String {
    let a: Vec<&str> = accion.split(',').collect();
    let n = |i: usize| -> f64 { a[i].parse().unwrap() };
    match a[0] {
        "da" => {
            let w = p.armas.get_mut(a[1]).unwrap();
            (w.unlocked, w.mag, w.reserve) = (true, n(2), n(3));
        }
        "quita" => p.armas.get_mut(a[1]).unwrap().unlocked = false,
        "equipa" => p.equipped = fijo(a[1]),
        "arsenal" => p.full_arsenal = a[1] == "1",
        "lleva" => match a[1] {
            "reserveAmmo" => p.reserve_ammo = n(2),
            "medkits" => p.medkits = n(2),
            "bandages" => p.bandages = n(2),
            _ => p.shield = n(2),
        },
        "tecla" => {
            return primaria_en(p, a[1].parse().unwrap())
                .unwrap_or("-")
                .to_string()
        }
        "grupo" => {
            let grupo = grupo_de(a[1]).map_or("-", |g| g.id());
            return format!("{grupo} {}", arma_del_grupo(p, a[1]).unwrap_or("-"));
        }
        "muere" => {
            *caja = contenido_de_caja(p);
            *p = Portador::default();
        }
        "toma" => {
            let cual = if a[1] == "all" {
                Toma::Todo
            } else {
                Toma::Una(a[1].parse().unwrap())
            };
            let (queda, tomo) = tomar_de_caja(p, std::mem::take(caja), cual);
            *caja = queda;
            return bandera(tomo).to_string();
        }
        "pon" => caja.push(entrada_nueva(&a)),
        otra => panic!("acción desconocida: {otra}"),
    }
    String::new()
}

fn primera_distinta(secuencia: usize, pasos: &[String]) -> String {
    let Ok(traza) = std::fs::read_to_string("tests/data/trazas/inventario.txt") else {
        return "corre vectoresReglas.mjs inventario --traza para ver la acción".to_string();
    };
    let prefijo = format!("{secuencia} ");
    let node = traza.lines().filter(|l| l.starts_with(&prefijo));
    for (k, (l, dio)) in node.zip(pasos).enumerate() {
        let esperado = l.splitn(3, ' ').nth(2).unwrap_or("");
        if esperado != dio {
            return format!("acción {k}\n  Node {esperado}\n  Rust {dio}");
        }
    }
    "traza vieja: vuelve a generarla".to_string()
}

fn secuencia(e: &Entradas, numero: usize) -> String {
    let mut p = Portador::default();
    let mut caja = Vec::new();
    let mut pasos = Vec::new();
    for i in 0..e.cuantas() {
        let dio = aplicar(&mut p, &mut caja, e.texto(i));
        sincronizar_primarias(&mut p);
        pasos.push(format!("{dio}|{}", estado(&p, &caja)));
    }
    let sha = sha_lineas(&pasos);
    if sha == e.esperado {
        sha
    } else {
        format!("{sha}\n  {}", primera_distinta(numero, &pasos))
    }
}

fn recarga(e: &Entradas) -> String {
    let r = planear_recarga(e.texto(0), e.n(1), e.n(2));
    let tandas: Vec<String> = r.inserts.iter().map(|x| hs(&[x.at, x.rounds])).collect();
    let n = hs(&[r.duration_ms, r.shells, r.start_frac, r.end_frac]);
    format!(
        "{} {n} {} {}",
        r.kind.id(),
        bandera(r.pump),
        tandas.join(" ")
    )
}

#[test]
fn inventario_igual_a_node() {
    let mut numero = 0;
    comparar("inventario.txt", |e| match e.funcion {
        "secuencia" => {
            numero += 1;
            secuencia(e, numero - 1)
        }
        "miras" => match miras_compatibles(e.texto(0)) {
            [] => "-".to_string(),
            m => m.join(","),
        },
        "variantes" => variante_de_fabrica(e.texto(0)).unwrap_or("-").to_string(),
        "recarga" => recarga(e),
        otra => panic!("función desconocida: {otra}"),
    });
}
