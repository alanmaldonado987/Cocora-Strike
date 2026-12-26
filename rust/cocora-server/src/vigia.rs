//! Vigila `shared/` en el disco (`watchSharedCode` de `server/buildId.js`). Este servidor trae su puerto compilado, pero a los
//! navegadores les entrega el archivo que haya en ese momento: si alguien lo edita con el servidor abierto, quien entra
//! después recibe código que ya no coincide con el de aquí. Solo se arregla reiniciándolo; esto avisa.

use crate::archivos::resumen_de;
use crate::consola::CONSOLA;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

const CADA: Duration = Duration::from_secs(20);

struct Vigia {
    raiz: PathBuf,
    al_empezar: Option<String>,
    viejo: Arc<AtomicBool>,
}

impl Vigia {
    fn nuevo(raiz: PathBuf, viejo: Arc<AtomicBool>) -> Vigia {
        let al_empezar = resumen_de(&raiz, &["shared"]).ok();
        Vigia {
            raiz,
            al_empezar,
            viejo,
        }
    }

    /// Devuelve si acaba de quedar viejo.
    fn mirar(&mut self) -> bool {
        // Un archivo a medio escribir: se mira otra vez en la próxima vuelta
        let Ok(ahora) = resumen_de(&self.raiz, &["shared"]) else {
            return false;
        };
        let cambio = *self.al_empezar.get_or_insert_with(|| ahora.clone()) != ahora;
        !self.viejo.swap(cambio, Ordering::Relaxed) && cambio
    }
}

/// Mira cada tanto, en un hilo propio, y deja en `viejo` si cambió.
pub fn vigilar(raiz: PathBuf, viejo: Arc<AtomicBool>) {
    let vigilar = move || {
        let mut vigia = Vigia::nuevo(raiz, viejo);
        loop {
            std::thread::sleep(CADA);
            if vigia.mirar() {
                CONSOLA.avisar("[versión] shared/ cambió en el disco: este servidor sigue con el código de antes. Reinícialo.");
            }
        }
    };
    // Sin él se juega igual, solo que sin aviso
    { std::thread::Builder::new().name("vigia".into()) }
        .spawn(vigilar)
        .ok();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// Los casos de `test/codigoViejo.test.js` del servidor de Node.
    #[test]
    fn avisa_una_vez_si_cambia_y_deshacerlo_lo_limpia() {
        let raiz = std::env::temp_dir().join(format!("cocora-vigia-{}", std::process::id()));
        fs::create_dir_all(raiz.join("shared")).unwrap();
        let archivo = raiz.join("shared/a.js");
        fs::write(&archivo, "export const A = 1;\n").unwrap();
        let viejo = Arc::new(AtomicBool::new(false));
        let mut v = Vigia::nuevo(raiz.clone(), viejo.clone());
        // Lo que se escribe, si avisa y si queda viejo. Solo los finales de línea no cuentan
        for (texto, avisa, queda) in [
            ("export const A = 1;\n", false, false),
            ("export const A = 1;\r\n", false, false),
            ("export const A = 2;\n", true, true),
            ("export const A = 2;\n", false, true),
            ("export const A = 1;\n", false, false),
        ] {
            fs::write(&archivo, texto).unwrap();
            let visto = (v.mirar(), viejo.load(Ordering::Relaxed));
            assert_eq!(visto, (avisa, queda), "{texto:?}");
        }
        fs::remove_dir_all(&raiz).unwrap();
    }
}
