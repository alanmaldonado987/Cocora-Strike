//! El cauce del río de `cocora_map::rio` da lo mismo que `getWaterChannelAt` y `getWaterProfileAt` de `shared/math.js`,
//! bit a bit. Los vectores salen de `node tools/rust/vectoresValle.mjs rio`.

use cocora_map::rio;

fn parse(hex: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(hex, 16).unwrap())
}

fn flag(s: &str) -> bool {
    match s {
        "0" => false,
        "1" => true,
        otro => panic!("booleano inválido en los vectores: {otro}"),
    }
}

/// Compara un campo y anota la diferencia (hasta 5 por función).
fn comparar(
    fallos: &mut Vec<String>,
    funcion: &str,
    entrada: &str,
    campo: &str,
    esperado: f64,
    obtenido: f64,
) {
    if esperado.to_bits() != obtenido.to_bits() {
        if fallos.iter().filter(|f| f.starts_with(funcion)).count() < 5 {
            fallos.push(format!(
                "{funcion}({entrada}).{campo}: esperado {esperado:e} ({:016x}), obtenido {obtenido:e} ({:016x})",
                esperado.to_bits(),
                obtenido.to_bits()
            ));
        } else if !fallos.iter().any(|f| f == &format!("{funcion}: hay más")) {
            fallos.push(format!("{funcion}: hay más"));
        }
    }
}

#[test]
fn cauce_igual_que_node() {
    let datos = include_str!("data/rio.txt");
    let mut fallos = Vec::new();
    let (mut canales, mut perfiles) = (0, 0);
    for linea in datos
        .lines()
        .filter(|l| !l.starts_with('#') && !l.is_empty())
    {
        let c: Vec<&str> = linea.split(' ').collect();
        match c[0] {
            "canal" => {
                canales += 1;
                let wz = parse(c[1]);
                let r = rio::water_channel_at(wz);
                let e = format!("{wz:e}");
                comparar(
                    &mut fallos,
                    "canal",
                    &e,
                    "center_x",
                    parse(c[2]),
                    r.center_x,
                );
                comparar(
                    &mut fallos,
                    "canal",
                    &e,
                    "half_width",
                    parse(c[3]),
                    r.half_width,
                );
                comparar(
                    &mut fallos,
                    "canal",
                    &e,
                    "lagoon_factor",
                    parse(c[4]),
                    r.lagoon_factor,
                );
                if flag(c[5]) != r.active {
                    fallos.push(format!("canal({e}).active: esperado {}", c[5]));
                }
            }
            "perfil" => {
                perfiles += 1;
                let (wx, wz) = (parse(c[1]), parse(c[2]));
                let r = rio::water_profile_at(wx, wz);
                let e = format!("{wx:e}, {wz:e}");
                comparar(
                    &mut fallos,
                    "perfil",
                    &e,
                    "center_x",
                    parse(c[3]),
                    r.center_x,
                );
                comparar(
                    &mut fallos,
                    "perfil",
                    &e,
                    "half_width",
                    parse(c[4]),
                    r.half_width,
                );
                comparar(
                    &mut fallos,
                    "perfil",
                    &e,
                    "lagoon_factor",
                    parse(c[5]),
                    r.lagoon_factor,
                );
                if flag(c[6]) != r.active {
                    fallos.push(format!("perfil({e}).active: esperado {}", c[6]));
                }
                comparar(
                    &mut fallos,
                    "perfil",
                    &e,
                    "dist_center",
                    parse(c[7]),
                    r.dist_center,
                );
                comparar(
                    &mut fallos,
                    "perfil",
                    &e,
                    "dist_from_edge",
                    parse(c[8]),
                    r.dist_from_edge,
                );
            }
            otro => panic!("línea desconocida en rio.txt: {otro}"),
        }
    }
    assert!(
        canales > 2000 && perfiles > 4000,
        "faltan vectores: {canales} canales, {perfiles} perfiles"
    );
    assert!(
        fallos.is_empty(),
        "{} diferencias:\n{}",
        fallos.len(),
        fallos.join("\n")
    );
}
