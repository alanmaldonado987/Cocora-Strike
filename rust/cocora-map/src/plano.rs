//! El campo de pruebas (`shared/map/flatMap.js`): un mapa plano con la Torre de pruebas, una sala cerrada por piso. Es el
//! mismo `Mapa` del Valle, que `Mapa::generar` arma con esto cuando la semilla es `FLAT_TEST_MAP_SEED`. Aquí va lo que
//! choca y lo que usa la sala; los letreros, las luces y los suelos de color solo los dibuja el cliente.
//! Pruebas: `tests/plano_paridad.rs`.

use crate::contexto::Contexto;
use crate::datos;
use crate::espacial::Meta;
use crate::estructuras::epoca::{claves_era, tamano_era};
use crate::estructuras::{self, EraFija, Estructuras};
use crate::huella::Valor;
use crate::valle_datos::Poi;
use cocora_math::js;
use std::f64::consts::PI;

/// `FLAT_TEST_MAP_SEED` (`shared/config.js`): ninguna partida ni prueba usa esta semilla.
pub const SEMILLA_PLANO: f64 = 2119692769.0;
/// `FLAT_GROUND_Y`: altura del suelo (m), por encima del nivel del agua.
pub const SUELO: f64 = 20.0;
/// `FLOOR_HEIGHT`: alto de los muros y del techo de cada piso (m).
const ALTO_PISO: f64 = 14.0;
const GROSOR_MURO: f64 = 1.0;

/// Un punto y hacia dónde se mira.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sitio {
    pub x: f64,
    pub z: f64,
    pub yaw: f64,
}

/// `TEST_FIELD_SPAWN`: en la plaza, mirando a la entrada de la torre.
pub const APARICION: Sitio = Sitio {
    x: 0.0,
    z: 58.0,
    yaw: PI,
};
/// `RANGE_ANCHOR`: la línea del polígono de tiro.
pub const POLIGONO: Sitio = Sitio {
    x: -270.0,
    z: 100.0,
    yaw: PI,
};
/// `RANGE_DISTANCES` (m desde la línea de tiro).
const DISTANCIAS: [f64; 7] = [10.0, 25.0, 50.0, 75.0, 100.0, 150.0, 200.0];

/// Un rectángulo de suelo: `[minX, maxX, minZ, maxZ]`.
type Rect = [f64; 4];

/// `TOWER`: centro, medio ancho y fondo del vestíbulo, su alto, el de la torre y medio ancho de la puerta.
const TORRE: (f64, f64, f64, f64, f64, f64, f64) = (0.0, 0.0, 22.0, 16.0, 7.0, 78.0, 4.0);
/// `PLAZA` y el alto de su muro.
const PLAZA: Rect = [-46.0, 46.0, -34.0, 76.0];
const ALTO_PLAZA: f64 = 12.0;
/// Centros `[x, z]` del circuito, la arena, el barrio, el pasillo de estructuras y las vitrinas (`O`, `A`, `B`, `E`, `V`).
const CIRCUITO: [f64; 2] = [140.0, -255.0];
const ARENA: [f64; 2] = [260.0, 10.0];
const BARRIO: [f64; 2] = [245.0, -150.0];
const PASILLO: [f64; 2] = [-88.0, -240.0];
const VITRINAS: [f64; 2] = [30.0, -260.0];
/// `SHOWCASE_COUNT`
const N_VITRINAS: usize = 12;
/// `HANGAR`: el ascensor, el centro del circuito ovalado y la fila de conos.
const HANGAR_ASCENSOR_X: f64 = 148.0;
const HANGAR_PISTA_X: f64 = 148.0;
const HANGAR_CONOS_Z: f64 = 165.0;

/// `vehicleBaySpot(i)`: la plaza `i` del hangar.
pub fn plaza_de_vehiculo(i: usize) -> Sitio {
    let (x0, z, paso, por_fila, paso_fila) = (108.0, 214.0, 16.0, 6, 18.0);
    Sitio {
        x: x0 + (i % por_fila) as f64 * paso,
        z: z + (i / por_fila) as f64 * paso_fila,
        yaw: PI,
    }
}

/// El muro donde está el ascensor (`SIDES`).
#[derive(Clone, Copy, Debug, PartialEq)]
enum Lado {
    Norte,
    Sur,
    Oeste,
}

impl Lado {
    /// Hacia dónde se entra a la sala, a lo largo del muro y hacia dónde se mira al salir.
    fn ejes(self) -> ([f64; 2], [f64; 2], f64) {
        match self {
            Lado::Norte => ([0.0, 1.0], [1.0, 0.0], 0.0),
            Lado::Sur => ([0.0, -1.0], [1.0, 0.0], PI),
            Lado::Oeste => ([1.0, 0.0], [0.0, 1.0], PI / 2.0),
        }
    }
}

/// Un piso de `TEST_FIELD_ZONES`.
#[derive(Clone, Debug, PartialEq)]
pub struct Piso {
    /// Lo que se escribe en la consola (`tp <piso>`).
    pub clave: &'static str,
    pub nombre: &'static str,
    /// 0 es la planta baja; −1, la plaza de afuera.
    pub numero: i32,
    pub x: f64,
    pub z: f64,
    pub radio: f64,
    /// Dónde se sale del ascensor.
    pub llegada: Sitio,
    sala: Option<Rect>,
    techo: bool,
    lado: Lado,
    ascensor: [f64; 2],
}

/// `floorZone(...)`
fn piso(
    clave: &'static str,
    nombre: &'static str,
    numero: i32,
    sala: Rect,
    lado: Lado,
    en: f64,
    techo: bool,
) -> Piso {
    let [min_x, max_x, min_z, max_z] = sala;
    let (adentro, _, yaw) = lado.ejes();
    let muro_x = if lado == Lado::Oeste { min_x } else { en };
    let muro_z = match lado {
        Lado::Norte => min_z,
        Lado::Sur => max_z,
        Lado::Oeste => en,
    };
    Piso {
        clave,
        nombre,
        numero,
        x: (min_x + max_x) / 2.0,
        z: (min_z + max_z) / 2.0,
        radio: js::min(max_x - min_x, max_z - min_z) / 2.0,
        llegada: Sitio {
            x: muro_x + adentro[0] * 5.0,
            z: muro_z + adentro[1] * 5.0,
            yaw,
        },
        sala: Some(sala),
        techo,
        lado,
        ascensor: [muro_x, muro_z],
    }
}

/// `TEST_FIELD_ZONES`, en su orden: la plaza y los pisos de abajo hacia arriba.
pub fn pisos() -> [Piso; 9] {
    let (tx, tz, half_w, half_d, ..) = TORRE;
    let [ox, oz] = CIRCUITO;
    let [ax, az] = ARENA;
    let [bx, bz] = BARRIO;
    let [ex, ez] = PASILLO;
    let [vx, vz] = VITRINAS;
    let (rx, rz) = (POLIGONO.x, POLIGONO.z);
    let lejos = DISTANCIAS[DISTANCIAS.len() - 1];
    [
        Piso {
            clave: "entrada",
            nombre: "Entrada (plaza)",
            numero: -1,
            x: APARICION.x,
            z: APARICION.z,
            radio: 20.0,
            llegada: APARICION,
            sala: None,
            techo: false,
            lado: Lado::Sur,
            ascensor: [0.0; 2],
        },
        piso(
            "recepcion",
            "Recepción",
            0,
            [tx - half_w, tx + half_w, tz - half_d, tz + half_d],
            Lado::Norte,
            tx,
            true,
        ),
        piso(
            "tiro",
            "Polígono de tiro",
            1,
            [rx - 30.0, rx + 30.0, rz - lejos - 16.0, rz + 12.0],
            Lado::Sur,
            rx,
            true,
        ),
        piso(
            "obstaculos",
            "Circuito de obstáculos",
            2,
            [ox - 40.0, ox + 34.0, oz - 36.0, oz + 32.0],
            Lado::Sur,
            ox - 22.0,
            true,
        ),
        piso(
            "arena",
            "Arena de bots y fauna",
            3,
            [ax - 36.0, ax + 36.0, az - 36.0, az + 36.0],
            Lado::Sur,
            ax,
            false,
        ),
        piso(
            "barrio",
            "Barrio destructible",
            4,
            [bx - 45.0, bx + 55.0, bz - 60.0, bz + 58.0],
            Lado::Oeste,
            bz,
            true,
        ),
        piso(
            "estructuras",
            "Pasillo de estructuras",
            5,
            [ex - 112.0, ex + 64.0, ez - 56.0, ez + 34.0],
            Lado::Sur,
            ex - 24.0,
            true,
        ),
        piso(
            "vitrinas",
            "Vitrinas",
            6,
            [vx - 34.0, vx + 34.0, vz - 26.0, vz + 30.0],
            Lado::Sur,
            vx,
            true,
        ),
        piso(
            "pista",
            "Hangar de vehículos",
            7,
            [-10.0, 306.0, 110.0, 306.0],
            Lado::Sur,
            HANGAR_ASCENSOR_X,
            false,
        ),
    ]
}

impl Piso {
    /// `floorLabel(key)`: «PB», «Piso 3» o «Plaza».
    pub fn letrero(&self) -> String {
        match self.numero {
            n if n < 0 => "Plaza".to_string(),
            0 => "PB".to_string(),
            n => format!("Piso {n}"),
        }
    }
}

/// `findTestFieldZone(word)`: un piso por su clave, un alias o su número (la palabra ya viene en minúsculas).
pub fn buscar_piso(palabra: &str) -> Option<Piso> {
    let clave = match palabra {
        "base" | "plaza" | "fuera" => "entrada",
        "pb" => "recepcion",
        "hangar" | "vehiculos" => "pista",
        otra => otra,
    };
    // `/^\d+$/` y `Number(w)`: un número enorme no es ningún piso
    let numero = (!palabra.is_empty() && palabra.bytes().all(|b| b.is_ascii_digit()))
        .then(|| palabra.parse::<f64>().ok())
        .flatten();
    let mut todos = pisos().into_iter();
    if let Some(p) = todos.clone().find(|p| p.clave == clave) {
        return Some(p);
    }
    todos.find(|p| numero == Some(f64::from(p.numero)))
}

/// `testFieldZoneAt(x, z)`: el piso cuya sala contiene el punto, la plaza o `None`.
pub fn piso_en(x: f64, z: f64) -> Option<&'static str> {
    let dentro = |r: &Rect| x >= r[0] && x <= r[1] && z >= r[2] && z <= r[3];
    pisos()
        .iter()
        .find(|p| p.sala.as_ref().is_some_and(dentro))
        .map(|p| p.clave)
        .or_else(|| dentro(&PLAZA).then_some("entrada"))
}

/// Pone en el mapa las cajas y los postes de `testFieldLayout()`.
struct Obra<'a> {
    ctx: &'a mut Contexto,
    /// Los postes van después de todas las cajas: `[x, z, r, alto]` y su `kind`.
    postes: Vec<([f64; 4], &'static str)>,
}

impl Obra<'_> {
    fn meta(&mut self, tipo: &str) -> Option<usize> {
        let kind = Valor::objeto([("kind", Valor::Texto(tipo.to_string()))]);
        Some(self.ctx.colisiones.nuevo_meta(Meta::Objeto(kind)))
    }

    /// Una caja `[minX, maxX, minY, maxY, minZ, maxZ]`.
    fn poner(&mut self, c: [f64; 6], tipo: &str, se_pisa: bool) {
        let meta = self.meta(tipo);
        self.ctx.caja(
            c[0],
            c[1],
            c[2],
            c[3],
            c[4],
            c[5],
            se_pisa,
            "test_field",
            meta,
            true,
        );
    }

    /// `box(x, z, w, d, h, kind, walkable)`: del suelo a `h` m de alto. `medidas` es `[w, d, h]`.
    fn caja(&mut self, x: f64, z: f64, medidas: [f64; 3], tipo: &str, se_pisa: bool) {
        self.caja_desde(x, z, medidas, tipo, se_pisa, 0.0);
    }

    /// `box(...)` levantada `base` m del suelo.
    fn caja_desde(
        &mut self,
        x: f64,
        z: f64,
        [w, d, h]: [f64; 3],
        tipo: &str,
        se_pisa: bool,
        base: f64,
    ) {
        let c = [
            x - w / 2.0,
            x + w / 2.0,
            SUELO + base,
            SUELO + base + h,
            z - d / 2.0,
            z + d / 2.0,
        ];
        self.poner(c, tipo, se_pisa);
    }

    /// `rect(x0, x1, z0, z1, y0, y1, kind)`
    fn rect(&mut self, [x0, x1, z0, z1]: Rect, y0: f64, y1: f64, tipo: &str) {
        self.poner([x0, x1, SUELO + y0, SUELO + y1, z0, z1], tipo, false);
    }

    /// `wallsAround(...)`: muros por fuera de un rectángulo, con un hueco opcional en el de +z.
    fn muros(&mut self, r: Rect, alto: f64, tipo: &str, hueco: Option<[f64; 2]>) {
        let t = GROSOR_MURO;
        let [min_x, max_x, min_z, max_z] = r;
        self.rect([min_x - t, max_x + t, min_z - t, min_z], 0.0, alto, tipo);
        let mut x = min_x - t;
        for [g0, g1] in hueco.into_iter().chain([[max_x + t, max_x + t]]) {
            if g0 > x {
                self.rect([x, g0, max_z, max_z + t], 0.0, alto, tipo);
            }
            x = g1;
        }
        self.rect([min_x - t, min_x, min_z, max_z], 0.0, alto, tipo);
        self.rect([max_x, max_x + t, min_z, max_z], 0.0, alto, tipo);
    }

    fn poste(&mut self, x: f64, z: f64, r: f64, alto: f64, tipo: &'static str) {
        self.postes.push(([x, z, r, alto], tipo));
    }

    /// Un rectángulo agrandado el grosor del muro.
    fn con_muros([x0, x1, z0, z1]: Rect) -> Rect {
        let t = GROSOR_MURO;
        [x0 - t, x1 + t, z0 - t, z1 + t]
    }

    fn torre(&mut self) {
        let (x, z, half_w, half_d, alto_vestibulo, alto, media_puerta) = TORRE;
        self.muros(PLAZA, ALTO_PLAZA, "plaza_wall", None);
        let vestibulo = [x - half_w, x + half_w, z - half_d, z + half_d];
        let puerta = [x - media_puerta, x + media_puerta];
        self.muros(vestibulo, alto_vestibulo, "tower_wall", Some(puerta));
        self.rect(Self::con_muros(vestibulo), alto_vestibulo, alto, "tower");
        self.caja(x, z + 1.6, [10.0, 1.2, 1.1], "desk", false);
        self.caja(x - 14.0, z + 9.0, [5.0, 2.0, 0.8], "sofa", false);
        self.caja(x + 14.0, z + 9.0, [5.0, 2.0, 0.8], "sofa", false);
        for [dx, dz] in [[-19.0, 13.0], [19.0, 13.0], [-19.0, -13.0], [19.0, -13.0]] {
            self.poste(x + dx, z + dz, 0.6, 1.7, "plant");
        }
    }

    fn salas(&mut self) {
        for p in &pisos()[2..] {
            let sala = p.sala.unwrap_or_default();
            self.muros(sala, ALTO_PISO, "hall_wall", None);
            if p.techo {
                let techo = Self::con_muros(sala);
                self.rect(techo, ALTO_PISO, ALTO_PISO + 0.6, "ceiling");
            }
        }
    }

    /// `TEST_FIELD_TERMINALS`: el ascensor y la consola de cada piso, y el garaje del hangar.
    fn consolas(&mut self) {
        for p in &pisos()[1..] {
            let (adentro, a_lo_largo, yaw) = p.lado.ejes();
            let en = |largo: f64, hacia: f64| {
                [
                    p.ascensor[0] + a_lo_largo[0] * largo + adentro[0] * hacia,
                    p.ascensor[1] + a_lo_largo[1] * largo + adentro[1] * hacia,
                ]
            };
            let (consola, yaw_consola) = if p.clave == "recepcion" {
                ([TORRE.0, TORRE.1 + 2.75], 0.0)
            } else {
                (en(-5.5, 0.35), yaw)
            };
            let garaje = (p.clave == "pista").then(|| (en(8.5, 0.35), yaw, "terminal"));
            let muebles = [
                (en(2.6, 0.35), yaw, "terminal_elevator"),
                (consola, yaw_consola, "terminal"),
            ];
            for ([x, z], yaw, tipo) in muebles.into_iter().chain(garaje) {
                // Pantalla hacia ±z: el mueble es ancho en x
                let ancho = js::round(js::cos(yaw)) != 0.0;
                let (w, d) = if ancho { (1.1, 0.6) } else { (0.6, 1.1) };
                self.caja(x, z, [w, d, 1.25], tipo, false);
            }
        }
    }

    fn poligono(&mut self) {
        let (x, z) = (POLIGONO.x, POLIGONO.z);
        self.caja(x - 11.0, z - 1.5, [14.0, 0.8, 1.05], "bench", false);
        self.caja(x + 11.0, z - 1.5, [14.0, 0.8, 1.05], "bench", false);
        for d in DISTANCIAS {
            for lado in [-1.0, 1.0] {
                self.poste(x + lado * 22.0, z - d, 0.18, 3.0, "post");
            }
        }
        let fondo = z - DISTANCIAS[DISTANCIAS.len() - 1] - 12.0;
        self.caja(x, fondo, [56.0, 2.0, 9.0], "backstop", false);
    }

    fn circuito(&mut self) {
        let [ox, oz] = CIRCUITO;
        for (i, h) in [0.5, 0.8, 1.0, 1.3, 1.6, 2.0, 2.5, 3.0]
            .into_iter()
            .enumerate()
        {
            let x = ox - 30.0 + i as f64 * 8.0;
            self.caja(x, oz - 22.0, [2.4, 2.4, h], "vault", true);
        }
        for i in 0..5 {
            let dx = f64::from(i) * 11.0;
            self.caja(ox - 28.0 + dx, oz - 8.0, [4.0, 0.5, 2.2], "wall", false);
            self.caja(ox - 23.0 + dx, oz - 1.0, [3.0, 0.5, 1.1], "wall_low", true);
        }
        // Escaleras hasta una plataforma de 3 m y de ahí a otra de 6 m
        let (alza, huella) = (0.25, 0.7);
        let (sx, sz) = (ox + 4.0, oz + 6.0);
        let descanso = sz + 12.0 * huella + 3.0;
        for i in 0..12 {
            let i = f64::from(i);
            let medidas = [3.0, huella, (i + 1.0) * alza];
            self.caja(sx, sz + i * huella, medidas, "stair", true);
        }
        self.caja(sx, descanso, [6.0, 6.0, 3.0], "platform", true);
        for i in 0..12 {
            let i = f64::from(i);
            let medidas = [huella, 3.0, 3.0 + (i + 1.0) * alza];
            self.caja(sx + 5.5 + i * huella, descanso, medidas, "stair", true);
        }
        let x = sx + 5.5 + 12.0 * huella + 3.0;
        self.caja(x, descanso, [6.0, 6.0, 6.0], "platform", true);
        // Túnel bajo: techo a 1,1 m
        let (tx, tz) = (ox - 20.0, oz + 14.0);
        self.caja_desde(tx, tz, [8.0, 3.0, 0.4], "tunnel", true, 1.1);
        self.caja(tx, tz - 1.7, [8.0, 0.4, 1.1], "wall", false);
        self.caja(tx, tz + 1.7, [8.0, 0.4, 1.1], "wall", false);
    }

    fn hangar_y_arena(&mut self) {
        for i in 0..9 {
            let x = HANGAR_PISTA_X - 60.0 + f64::from(i) * 15.0;
            let dz = if i % 2 == 1 { 6.0 } else { -6.0 };
            self.poste(x, HANGAR_CONOS_Z + dz, 0.45, 1.1, "cone");
        }
        for [dx, dz] in [
            [-20.0, -14.0],
            [16.0, -18.0],
            [0.0, 7.0],
            [-22.0, 14.0],
            [20.0, 12.0],
            [-6.0, 22.0],
            [10.0, -6.0],
        ] {
            let [ax, az] = ARENA;
            self.caja(ax + dx, az + dz, [5.0, 1.0, 2.2], "wall", false);
        }
    }

    fn vitrinas(&mut self) {
        let [vx, vz] = VITRINAS;
        for i in 0..N_VITRINAS {
            let (fila, columna) = ((i / 4) as f64, (i % 4) as f64);
            let (x, z) = (vx - 19.5 + columna * 13.0, vz - 13.0 + fila * 13.0);
            self.caja(x, z, [8.0, 8.0, 0.3], "pedestal", true);
        }
    }
}

/// `structures` de `testFieldLayout()`: una de cada modelo de época, en filas de este a oeste. Sin las casas, que van en
/// el barrio, ni los modelos de evento.
fn estructuras_fijas() -> Vec<EraFija> {
    let d = datos::estructuras();
    let mut claves: Vec<String> = claves_era()
        .into_iter()
        .filter(|k| d.casa(k).is_none() && d.evento(k).is_none())
        .collect();
    claves.sort_unstable();
    let [ex, ez] = PASILLO;
    let (inicio, fin) = (ex + 55.0, ex - 105.0);
    let mut x = inicio;
    let mut z = ez - 45.0;
    let mut fondo = 0.0;
    let mut out = Vec::new();
    for key in claves {
        let (w, _, dd) = tamano_era(&key);
        if x - w < fin {
            x = inicio;
            z += fondo + 12.0;
            fondo = 0.0;
        }
        out.push(EraFija {
            key,
            x: x - w / 2.0,
            y: SUELO,
            z: z + dd / 2.0,
            rot_y: 0.0,
            bridge: None,
        });
        x -= w + 8.0;
        fondo = js::max(fondo, dd);
    }
    out
}

/// `housePois`: los puntos del barrio alrededor de los que se reparten las casas.
pub(crate) fn poi_del_barrio(clave: &str) -> Option<Poi> {
    const CLAVES: [&str; 8] = [
        "salento",
        "fincaOcaso",
        "caserioEste",
        "fincaPalma",
        "bodegaRio",
        "puestoNorte",
        "puestoSur",
        "lumberCamp",
    ];
    let i = CLAVES.iter().position(|k| *k == clave)?;
    let [bx, bz] = BARRIO;
    Some(Poi {
        name: CLAVES[i],
        x: bx - 20.0 + (i % 2) as f64 * 40.0,
        z: bz - 36.0 + (i / 2) as f64 * 24.0,
        radius: 6.0,
    })
}

/// `buildFlatTestMapSteps(seed)`: el `ctx` y las estructuras del campo de pruebas.
pub(crate) fn construir(semilla: f64) -> (Contexto, Estructuras) {
    let mut ctx = Contexto::plano(semilla, SUELO);
    let mut obra = Obra {
        ctx: &mut ctx,
        postes: Vec::new(),
    };
    obra.torre();
    obra.salas();
    obra.consolas();
    obra.poligono();
    obra.circuito();
    obra.hangar_y_arena();
    obra.vitrinas();
    for ([x, z, r, alto], tipo) in std::mem::take(&mut obra.postes) {
        let meta = obra.meta(tipo);
        obra.ctx
            .cilindro(x, z, r, SUELO, SUELO + alto, "test_field", meta);
    }
    // Ni las casas ni el botín se sortean encima de lo fijo
    for clave in ["tiro", "obstaculos", "vitrinas", "recepcion"] {
        if let Some(p) = buscar_piso(clave) {
            ctx.excluir(p.x, p.z, p.radio);
        }
    }
    let e = estructuras::construir_plano(&mut ctx, estructuras_fijas());
    (ctx, e)
}
