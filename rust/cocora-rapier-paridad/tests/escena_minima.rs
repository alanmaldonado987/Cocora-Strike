//! Una escena pequeña (heightfield 8×8, trimesh, cuboid y cilindro) con 500 rayos lanzados en el WASM del juego da lo
//! mismo, bit a bit, en Rapier nativo. La escena sale de `node tools/rust/escenaRapier.mjs --minima <salida>`.

use cocora_rapier_paridad::{comparar, leer_escena};

#[test]
fn escena_minima_sin_diferencias() {
    let escena = leer_escena(include_bytes!("data/escena_minima.bin.gz")).unwrap();
    assert_eq!(escena.colliders.len(), 4);
    assert_eq!(escena.rayos.len(), 500);
    let informe = comparar(&escena);
    assert!(
        informe.con_impacto > 100,
        "pocos rayos con impacto: {informe:?}"
    );
    assert!(informe.sin_diferencias(), "{informe:?}");
}

#[test]
fn un_ulp_de_diferencia_se_reporta() {
    let mut escena = leer_escena(include_bytes!("data/escena_minima.bin.gz")).unwrap();
    let rayo = escena
        .rayos
        .iter_mut()
        .find(|r| r.cast_ray.is_some())
        .unwrap();
    let imp = rayo.cast_ray.as_mut().unwrap();
    imp.distancia = f32::from_bits(imp.distancia.to_bits() + 1);
    let informe = comparar(&escena);
    assert!(!informe.sin_diferencias());
    assert_eq!(informe.otra_distancia, 1, "{informe:?}");
    assert_eq!(informe.max_ulp_distancia, 1, "{informe:?}");
}
