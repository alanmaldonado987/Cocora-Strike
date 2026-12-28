//! Los rayos contra el Valle, con las mallas de sus edificaciones y con tramos de puente caídos, dan lo mismo que en Node
//! (`tests/data/rayos_valle_<semilla>.txt`, de `node tools/rust/vectoresReglas.mjs rayosValle`). La receta de cada rayo
//! es la de `lineasRayosValle`. Con `--traza` allá, la prueba dice cuál es el primer rayo distinto.

mod comun;

use cocora_map::consultas::ConsultasMapa;
use cocora_map::estructuras::epoca::EraEstructura;
use cocora_map::mapa::Mapa;
use cocora_math::{js, Mulberry32};
use cocora_rayos::MundoRayos;
use comun::{comparar, linea};

/// `lineasRayosValle(map, rng, n, cual)`
fn lineas(
    (mapa, mundo): (&Mapa, &MundoRayos),
    rng: &mut Mulberry32,
    n: usize,
    cual: impl Fn(usize) -> Option<EraEstructura>,
) -> Vec<String> {
    let rayos = (mundo, &mapa.ctx.colisiones);
    let mut azar = || rng.next_f64();
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        let max = [540.0, 60.0, 8.0][i % 3];
        let (o, d) = if let Some(e) = cual(i) {
            let lado = js::max(e.w, e.d) * 2.4;
            let o = [
                e.x + (azar() - 0.5) * lado,
                e.y + azar() * e.h * 1.3,
                e.z + (azar() - 0.5) * lado,
            ];
            let a = [
                e.x + (azar() - 0.5) * e.w,
                e.y + azar() * e.h,
                e.z + (azar() - 0.5) * e.d,
            ];
            (o, [a[0] - o[0], a[1] - o[1], a[2] - o[2]])
        } else {
            let x = (azar() - 0.5) * 620.0;
            let z = (azar() - 0.5) * 620.0;
            let y = ConsultasMapa::suelo(mapa, x, z, None) + [1.64, 1.02, 0.42, 12.0][i % 4];
            let empinado = if i % 3 != 0 { 2.0 } else { 0.2 };
            let d = [
                (azar() - 0.5) * 2.0,
                (azar() - 0.5) * empinado,
                (azar() - 0.5) * 2.0,
            ];
            ([x, y, z], d)
        };
        out.push(linea(rayos, o, d, max));
    }
    out
}

fn comparar_valle(semilla: f64) {
    let mapa = Mapa::generar(semilla);
    let eras = &mapa.estructuras.era_structures;
    let mut mundo = MundoRayos::del_valle(&mapa);
    let mut rng = Mulberry32::new(20_261_402);
    let arbol = eras.iter().find(|e| e.key == "arbol_navidad");
    let puentes: Vec<_> = eras.iter().filter(|e| e.bridge.is_some()).collect();
    let a_todas = |i: usize| match i % 4 {
        1 | 3 => None,
        2 => arbol.cloned(),
        _ => Some(eras[(i / 4) % eras.len()].clone()),
    };
    let a_puentes = |i: usize| Some(puentes[i % 2].clone());

    let mut todas = lineas((&mapa, &mundo), &mut rng, 20_000, a_todas);
    for (roto, n) in [(true, 2000), (false, 400)] {
        mundo.apagar_tramo(0, 1, roto);
        mundo.apagar_tramo(1, 2, roto);
        todas.extend(lineas((&mapa, &mundo), &mut rng, n, a_puentes));
    }

    comparar(&format!("rayos_valle_{semilla}.txt"), &todas);
}

#[test]
fn rayos_del_valle_semilla_1() {
    comparar_valle(1.0);
}

#[test]
fn rayos_del_valle_semilla_7() {
    comparar_valle(7.0);
}
