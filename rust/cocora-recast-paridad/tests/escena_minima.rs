//! El barco del Carguero (varios pisos, celdas finas) con 60 rutas y 300 pasos de 14 bots hechos en el WASM del juego da
//! lo mismo, bit a bit, en Recast nativo. La escena sale de:
//!
//! ```text
//! node tools/rust/escenaRecast.mjs carguero --pasos 300 --rutas 60 \
//!   --salida rust/cocora-recast-paridad/tests/data/escena_minima.bin.gz
//! ```

use cocora_recast_paridad::{comparar, leer_escena, Escena, Malla};

fn escena() -> Escena {
    leer_escena(include_bytes!("data/escena_minima.bin.gz")).unwrap()
}

#[test]
fn escena_minima_sin_diferencias() {
    let escena = escena();
    assert_eq!((escena.rutas.len(), escena.pasos.len()), (60, 300));
    let andando = escena
        .pasos
        .iter()
        .flat_map(|p| &p.esperado)
        .filter(|a| a.vel[0].hypot(a.vel[2]) > 0.5)
        .count();
    assert!(andando > 2000, "casi nadie anda: {andando}");
    let informe = comparar(&escena);
    assert!(informe.sin_diferencias(), "{informe:?}");
}

#[test]
fn un_ulp_en_un_bot_se_reporta() {
    let mut escena = escena();
    let x = &mut escena.pasos[120].esperado[3].pos[0];
    *x = f32::from_bits(x.to_bits() + 1);
    let informe = comparar(&escena);
    assert_eq!(informe.paso_distinto, Some((120, 3)));
    assert!(informe.malla_distinta.is_none() && informe.rutas_distintas == 0);
}

#[test]
fn una_esquina_y_una_ruta_que_falta_se_reportan() {
    let mut escena = escena();
    let esquina = &mut escena.rutas[7].esquinas.as_mut().unwrap()[0][1];
    *esquina = f32::from_bits(esquina.to_bits() + 1);
    escena.rutas[8].esquinas = None;
    assert_eq!(comparar(&escena).rutas_distintas, 2);
}

#[test]
fn otra_configuracion_da_otra_malla() {
    let mut escena = escena();
    escena.configuracion.walkable_climb += 1.0;
    assert!(comparar(&escena).malla_distinta.is_some());
}

#[test]
fn una_malla_cortada_no_se_importa() {
    let malla = escena().malla;
    assert!(Malla::importar(&malla).is_some());
    for corte in [0, 20, 60, malla.len() / 2, malla.len() - 1] {
        assert!(Malla::importar(&malla[..corte]).is_none(), "corte {corte}");
    }
}
