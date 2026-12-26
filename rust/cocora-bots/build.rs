//! Compila el Recast de `recast/` (ver `recast/ORIGEN.md`) y el puente en C++ que usa `src/recast.rs`.

use std::path::Path;

const CARPETAS: [&str; 3] = ["Recast", "Detour", "DetourCrowd"];

fn fuentes(carpeta: &Path) -> Vec<std::path::PathBuf> {
    let mut salida: Vec<_> = std::fs::read_dir(carpeta)
        .unwrap_or_else(|e| panic!("{}: {e}", carpeta.display()))
        .map(|f| f.unwrap().path())
        .filter(|f| f.extension().is_some_and(|x| x == "cpp"))
        .collect();
    salida.sort();
    salida
}

fn main() {
    println!("cargo:rerun-if-changed=recast");
    println!("cargo:rerun-if-changed=puente");
    // El qsort de musl: el orden de los empates cambia la malla y es distinto en cada biblioteca de C
    cc::Build::new()
        .file("puente/qsort_musl.c")
        .warnings(false)
        .compile("cocora_qsort");

    let mut recast = cc::Build::new();
    recast.cpp(true).std("c++17").warnings(false).opt_level(3);
    for carpeta in CARPETAS {
        recast.include(format!("recast/{carpeta}/Include"));
        recast.files(fuentes(&Path::new("recast").join(carpeta).join("Source")));
    }
    recast
        .include("puente")
        .include("recast/RecastDemo")
        .file("recast/RecastDemo/ChunkyTriMesh.cpp")
        .file("puente/puente.cpp");
    // Todas las fuentes ven primero las funciones que deben dar lo mismo que en el WASM
    if recast.get_compiler().is_like_msvc() {
        recast.flag("/FIdeterministas.h").flag("/fp:precise");
    } else {
        recast.flag("-include").flag("deterministas.h");
        // Sin juntar «a * b + c» en una sola cuenta (lo que gcc hace solo en ARM)
        recast.flag("-ffp-contract=off");
    }
    recast.compile("cocora_recast");
}
