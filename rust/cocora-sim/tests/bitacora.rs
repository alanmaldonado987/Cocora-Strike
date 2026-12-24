//! La bitácora de `SimCliente` (`src/bitacora.rs`): una grabada con este mismo núcleo se repite igual, y un bit
//! cambiado, otro mapa, un error de más o de menos o un archivo dañado se notan. El escritor es propio de la prueba: fija
//! el formato que escribe `tools/replay/simLog.mjs`.

use cocora_map::espacial::Meta;
use cocora_sim::bitacora::{repetir, Fallo, Resumen};
use cocora_sim::cliente::SimCliente;
use cocora_sim::config_datos::{player_input_buttons as bt, SIM_DT};
use cocora_sim::estado::{EstadoJugador, Eventos};
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use cocora_sim::puente::*;
use cocora_sim::vehiculo::EstadoVehiculo;

const SEMILLA: f64 = 77.0;
const PUEBLO: &str = "pueblo_atomico";

/// Escribe los registros de la bitácora y da los pasos con un `SimCliente` propio.
struct Escritor {
    b: Vec<u8>,
    /// Dónde empiezan los números de la salida de cada paso.
    nums_salida: Vec<usize>,
    pasos: u64,
    sim: SimCliente,
    estado: EstadoJugador,
    vehiculo: Option<EstadoVehiculo>,
}

fn texto(b: &mut Vec<u8>, s: &str) {
    b.extend((s.len() as u32).to_le_bytes());
    b.extend(s.as_bytes());
}

fn numeros(b: &mut Vec<u8>, v: &[f64]) {
    for n in v {
        b.extend(n.to_le_bytes());
    }
}

/// Escribe un registro del puente; devuelve dónde empiezan sus números.
fn registro(b: &mut Vec<u8>, r: &Registro) -> usize {
    b.extend((r.tipos.len() as u32).to_le_bytes());
    b.extend(&r.tipos);
    b.extend((r.nums.len() as u32).to_le_bytes());
    let en = b.len();
    numeros(b, &r.nums);
    texto(b, &r.textos.join("\u{1}"));
    en
}

fn sha(map_id: &str) -> String {
    match MapaJugable::generar(map_id, SEMILLA).unwrap() {
        MapaJugable::Valle(mut m) => m.huella().1,
        MapaJugable::Escenario(mut m) => m.huella().1,
        MapaJugable::Malecon(mut m) => m.huella().1,
    }
}

fn poner(r: &mut Registro, tipo: u8, n: f64) {
    r.tipos.push(tipo);
    r.nums.push(n);
}

impl Escritor {
    /// Empieza la bitácora de un mapa, con el jugador de pie en (x, z).
    fn nuevo(map_id: &str, sha: &str, x: f64, z: f64) -> Escritor {
        let mut b = vec![1];
        texto(&mut b, map_id);
        numeros(&mut b, &[SEMILLA]);
        texto(&mut b, sha);
        let mut mapa = MapaJugable::generar(map_id, SEMILLA).unwrap();
        let mut estado = EstadoJugador::nuevo();
        (estado.x, estado.y, estado.z) = (x, mapa.suelo(x, z, None), z);
        estado.equipped = "rifle".to_string();
        Escritor {
            b,
            nums_salida: Vec::new(),
            pasos: 0,
            sim: SimCliente::nuevo(map_id, SEMILLA).unwrap(),
            estado,
            vehiculo: None,
        }
    }

    /// El registro de entrada de un paso (`SimCliente::paso`).
    fn entrada(&self, botones: u32) -> Registro {
        let mut r = Registro::default();
        escribir_estado(&self.estado, &mut r);
        for n in [0.6, 0.8, 0.7, 0.0, f64::from(botones)] {
            poner(&mut r, T_NUM, n);
        }
        poner(&mut r, T_AUSENTE, 0.0);
        escribir_eventos(&Eventos::nuevos(), &mut r);
        poner(&mut r, T_BOOL, 0.0);
        poner(&mut r, T_BOOL, f64::from(u8::from(self.vehiculo.is_some())));
        if let Some(v) = &self.vehiculo {
            escribir_vehiculo(v, &mut r);
        }
        poner(&mut r, T_NUM, 0.0);
        r
    }

    /// Da un paso con `r` y lo anota, con su salida o con su error.
    fn anotar_paso(&mut self, r: &Registro) {
        self.pasos += 1;
        self.b.push(6);
        numeros(&mut self.b, &[SIM_DT]);
        registro(&mut self.b, r);
        if self.sim.paso(r, SIM_DT).is_err() {
            self.b.push(0);
            return;
        }
        self.b.push(1);
        let salida = self.sim.salida();
        self.nums_salida.push(registro(&mut self.b, salida));
        self.estado = leer_estado(salida, 0).unwrap();
        if self.vehiculo.is_some() {
            let en = campos_estado().len() + campos_eventos().len();
            self.vehiculo = Some(leer_vehiculo(salida, en).unwrap());
        }
    }

    fn caminar(&mut self, pasos: usize) {
        for i in 0..pasos {
            let salta = i % 40 == 20;
            let r = self.entrada(if salta { bt::JUMP } else { bt::SPRINT });
            self.anotar_paso(&r);
        }
    }

    fn colisionadores(&mut self, ids: &[u32], datos: &[f64]) {
        self.b.push(2);
        self.b.extend((ids.len() as u32).to_le_bytes());
        for id in ids {
            self.b.extend(id.to_le_bytes());
        }
        numeros(&mut self.b, datos);
        self.sim.ajustar_colisionadores(ids, datos).unwrap();
    }

    fn puente(&mut self, bi: u32, k: u32, roto: bool) {
        self.b.push(5);
        self.b.extend(bi.to_le_bytes());
        self.b.extend(k.to_le_bytes());
        self.b.push(u8::from(roto));
        self.sim.puente_roto(bi, k, roto).unwrap();
    }

    fn fin(mut self) -> Vec<u8> {
        self.b.push(7);
        self.b.extend(self.pasos.to_le_bytes());
        self.b
    }
}

/// Una bitácora corta del Pueblo atómico.
fn pueblo(pasos: usize) -> Escritor {
    let mut e = Escritor::nuevo(PUEBLO, &sha(PUEBLO), 4.0, 6.0);
    e.caminar(pasos);
    e
}

fn formato(b: &[u8]) -> String {
    match repetir(&mut &b[..]) {
        Err(Fallo::Formato(m)) => m,
        otro => panic!("se esperaba Fallo::Formato y salió {otro:?}"),
    }
}

#[test]
fn repite_igual() {
    let e = pueblo(200);
    let camino = (e.estado.x - 4.0).hypot(e.estado.z - 6.0);
    assert!(camino > 1.0, "el jugador se movió {camino} m");
    let r = repetir(&mut &e.fin()[..]).unwrap();
    assert_eq!((r.mapas, r.pasos), (1, 200));
}

#[test]
fn salida_cambiada() {
    let mut e = pueblo(60);
    // `y` es el segundo campo del estado; el bit más bajo de su mantisa
    let en = e.nums_salida[56] + 8;
    e.b[en] ^= 1;
    match repetir(&mut &e.fin()[..]) {
        Err(Fallo::Paso {
            paso,
            campo,
            esperado,
            obtenido,
        }) => {
            assert_eq!((paso, campo.as_str()), (57, "y"));
            assert_ne!(esperado, obtenido);
        }
        otro => panic!("{otro:?}"),
    }
}

#[test]
fn campo_segun_la_posicion() {
    let n_estado = campos_estado().len();
    let n_eventos = campos_eventos().len();
    let mut e = Escritor::nuevo(PUEBLO, &sha(PUEBLO), 4.0, 6.0);
    let s = &e.estado;
    let mut v = EstadoVehiculo::nuevo("moto", s.x, s.y, s.z, 0.0);
    v.id = Some("v1".to_string());
    e.vehiculo = Some(v);
    e.caminar(2);
    let base = e.nums_salida[1];
    let limpia = e.fin();
    assert!(repetir(&mut &limpia[..]).is_ok());
    let campo_en = |i: usize, byte: usize| {
        let mut b = limpia.clone();
        b[base + 8 * i + byte] ^= 1;
        match repetir(&mut &b[..]) {
            Err(Fallo::Paso { paso: 2, campo, .. }) => campo,
            otro => panic!("{otro:?}"),
        }
    };
    assert_eq!(campo_en(n_estado + 3, 0), "landingImpactSpeed");
    assert_eq!(campo_en(n_estado + n_eventos + 19, 0), "hp");
    // Un texto distinto se dice con el campo que lo usa, no con el índice
    let mut b = limpia.clone();
    let en = b.windows(5).rposition(|w| w == b"rifle").unwrap();
    b[en] = b'R';
    match repetir(&mut &b[..]) {
        Err(Fallo::Paso {
            paso: 2,
            campo,
            esperado,
            ..
        }) => {
            assert_eq!(campo, "equipped");
            assert!(esperado.contains("Rifle"), "{esperado}");
        }
        otro => panic!("{otro:?}"),
    }
}

#[test]
fn mapa_distinto() {
    let bueno = sha(PUEBLO);
    let otro = "0".repeat(64);
    let e = Escritor::nuevo(PUEBLO, &otro, 4.0, 6.0);
    match repetir(&mut &e.fin()[..]) {
        Err(Fallo::Mapa {
            map_id,
            esperado,
            obtenido,
        }) => assert_eq!((map_id.as_str(), esperado, obtenido), (PUEBLO, otro, bueno)),
        otro => panic!("{otro:?}"),
    }
    // Un mapa que Rust no juega
    let mut b = vec![1];
    texto(&mut b, "no_existe");
    numeros(&mut b, &[SEMILLA]);
    texto(&mut b, "ab");
    assert!(matches!(repetir(&mut &b[..]), Err(Fallo::Mapa { .. })));
}

#[test]
fn bitacora_cortada() {
    let b = pueblo(3).fin();
    for n in b.len() - 64..b.len() {
        formato(&b[..n]);
    }
}

#[test]
fn bitacora_danada() {
    // Largos imposibles o que piden más de lo que hay: error, sin reservar esa memoria
    for n in [u32::MAX, 1 << 24, 1000] {
        let largo = n.to_le_bytes();
        let mut mapa = vec![1];
        mapa.extend(largo);
        mapa.extend(b"corto");
        formato(&mapa);

        let e = Escritor::nuevo(PUEBLO, &sha(PUEBLO), 4.0, 6.0);
        let mut ids = e.b.clone();
        ids.push(2);
        ids.extend(largo);
        ids.extend([0; 40]);
        formato(&ids);
        let mut tipos = e.b.clone();
        tipos.push(6);
        numeros(&mut tipos, &[SIM_DT]);
        tipos.extend(largo);
        tipos.extend([0; 40]);
        formato(&tipos);
    }
    // Un registro desconocido, uno antes del mapa, un texto que no es UTF-8 y un booleano que no es 0 ni 1
    assert!(formato(&[9]).contains('9'));
    assert!(formato(&[3, 0, 0, 0, 0, 0, 0, 0, 0]).contains("mapa"));
    formato(&[1, 2, 0, 0, 0, 0xff, 0xfe]);
    let mut roto = pueblo(0);
    roto.b.extend([5, 0, 0, 0, 0, 0, 0, 0, 0, 2]);
    formato(&roto.fin());

    // Una cuenta de pasos que no es la de la bitácora, y datos después del fin
    let mut otra = pueblo(3);
    otra.pasos = 4;
    formato(&otra.fin());
    let mut de_mas = pueblo(3).fin();
    de_mas.push(0);
    formato(&de_mas);
    formato(&[]);
}

#[test]
fn paso_con_error() {
    let mut e = pueblo(2);
    // Un número donde va un texto: `SimCliente` lo rechaza y la bitácora lo anota con ok = 0
    let mut malo = e.entrada(0);
    malo.tipos[0] = T_OBJETO;
    e.anotar_paso(&malo);
    e.caminar(2);
    assert_eq!(e.nums_salida.len(), 4, "el paso 3 no tiene salida");
    let b = e.fin();
    assert_eq!(repetir(&mut &b[..]).unwrap().pasos, 5);

    // Lo grabado como error que aquí sí se puede dar, y al revés
    let mut e = pueblo(2);
    let bueno = e.entrada(0);
    e.b.push(6);
    numeros(&mut e.b, &[SIM_DT]);
    registro(&mut e.b, &bueno);
    e.b.push(0);
    e.pasos += 1;
    match repetir(&mut &e.fin()[..]) {
        Err(Fallo::Paso { paso: 3, campo, .. }) => assert_eq!(campo, "ok"),
        otro => panic!("{otro:?}"),
    }
    let mut e = pueblo(2);
    let salida = e.sim.salida().clone();
    e.b.push(6);
    numeros(&mut e.b, &[SIM_DT]);
    registro(&mut e.b, &malo);
    e.b.push(1);
    registro(&mut e.b, &salida);
    e.pasos += 1;
    match repetir(&mut &e.fin()[..]) {
        Err(Fallo::Paso {
            paso: 3,
            campo,
            obtenido,
            ..
        }) => {
            assert_eq!(campo, "ok");
            assert!(obtenido.contains('x'), "dice qué campo: {obtenido}");
        }
        otro => panic!("{otro:?}"),
    }
}

/// Otro mapa a mitad de la bitácora: el anterior se suelta y las cuentas siguen.
#[test]
fn dos_mapas() {
    let mut a = pueblo(5);
    let b = pueblo(5);
    let n = b.pasos;
    a.b.extend(b.b);
    a.pasos += n;
    assert_eq!(
        repetir(&mut &a.fin()[..]).unwrap(),
        Resumen {
            mapas: 2,
            pasos: 10
        }
    );
}

/// Los avisos del mapa llegan: sobre un tramo caído del puente del Valle, sin sus colisionadores, el jugador cae. Si
/// falta cualquiera de los dos avisos, la salida es otra.
#[test]
fn avisos_del_mapa() {
    let mut mapa = MapaJugable::generar("cocora", SEMILLA).unwrap();
    let MapaJugable::Valle(valle) = &mapa else {
        panic!("el Valle");
    };
    // El centro del tramo 1 (`bridgeSectionCuts`), sobre el tablero
    let br = &valle.estructuras.bridges[0];
    let x = br.x - br.section_len / 2.0 + br.section_len * 1.5 / 4.0;
    let (y, z) = (br.deck_y + 0.5, br.z);
    let idx = mapa.colisiones();
    let ids: Vec<u32> = (0..idx.todos().len())
        .filter(|&i| {
            idx.colisionador(i).meta.is_some_and(|m| {
                matches!(idx.meta(m), Meta::Era { tramo: Some((b, s)), .. } if *b == 0.0 && *s == 1.0)
            })
        })
        .map(|i| i as u32)
        .collect();
    assert!(!ids.is_empty(), "el tramo tiene colisionadores");
    let datos: Vec<f64> = ids
        .iter()
        .flat_map(|&i| {
            let c = idx.colisionador(i as usize);
            [0.0, c.min_y(), c.max_y()]
        })
        .collect();

    let grabar = |rompe: bool| {
        let mut e = Escritor::nuevo("cocora", &sha("cocora"), x, z);
        e.estado.y = y;
        let desde = e.b.len();
        if rompe {
            e.colisionadores(&ids, &datos);
        }
        let medio = e.b.len();
        if rompe {
            e.puente(0, 1, true);
        }
        let hasta = e.b.len();
        for _ in 0..60 {
            let mut r = e.entrada(0);
            let en = campos_estado().len();
            (r.nums[en], r.nums[en + 1]) = (0.0, 0.0);
            e.anotar_paso(&r);
        }
        (e.estado.y, e.fin(), desde, medio, hasta)
    };
    let (entero, ..) = grabar(false);
    let (caido, b, desde, medio, hasta) = grabar(true);
    assert!(caido < entero - 1.0, "sin tablero cae: {caido} y {entero}");
    assert_eq!(repetir(&mut &b[..]).unwrap().pasos, 60);
    for (quita_de, quita_a) in [(desde, medio), (medio, hasta)] {
        let sin = [&b[..quita_de], &b[quita_a..]].concat();
        assert!(matches!(repetir(&mut &sin[..]), Err(Fallo::Paso { .. })));
    }
}
