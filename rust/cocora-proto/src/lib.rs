//! Las tablas binarias del `world_tick` (`shared/snapshotBinary.js` y `shared/snapshotCodec.js`). `leer_tabla` las lee en
//! el cliente y no guarda estado: las bases del diferencial, la tabla de ids, los textos y los escapes siguen en
//! `WorldTickDecoder` (JS). `escribir` las arma en el servidor.

#[rustfmt::skip]
pub mod columnas_datos;
pub mod escribir;

/// `Column` de `snapshotBinary.js`: cómo viaja una celda.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Columna {
    /// `i32`: entero con signo de 4 bytes; el valor es `entero / escala`
    I32 { escala: f64 },
    /// `u8`
    U8,
    /// `u16`
    U16,
    /// `str`: índice (1 byte) a la tabla de cadenas del mensaje
    Texto,
    /// `prefixed`: el número (2 bytes) de un id como `veh_N`; al leer, el prefijo lo pone JS
    Prefijo { prefijo: &'static str },
}

/// `tableId` de `packBinary`: qué lista del mensaje es (`pb`, `wb`, `vb`, `db`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Tabla {
    Jugadores = 0,
    Fauna = 1,
    Vehiculos = 2,
    Drones = 3,
}

impl Tabla {
    /// La tabla de un `tableId`.
    pub fn desde(id: u8) -> Result<Tabla, ErrorProto> {
        match id {
            0 => Ok(Tabla::Jugadores),
            1 => Ok(Tabla::Fauna),
            2 => Ok(Tabla::Vehiculos),
            3 => Ok(Tabla::Drones),
            otro => Err(ErrorProto::TablaDesconocida(otro)),
        }
    }

    /// `PLAYER_COLUMNS`, `WILDLIFE_COLUMN_LIST`, `VEHICLE_COLUMN_LIST` y `DRONE_COLUMN_LIST` (`snapshotCodec.js`).
    pub fn columnas(self) -> &'static [Columna] {
        match self {
            Tabla::Jugadores => &columnas_datos::JUGADORES,
            Tabla::Fauna => &columnas_datos::FAUNA,
            Tabla::Vehiculos => &columnas_datos::VEHICULOS,
            Tabla::Drones => &columnas_datos::DRONES,
        }
    }
}

/// Por qué no se pudo leer un mensaje.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ErrorProto {
    /// `tableId` que no existe
    TablaDesconocida(u8),
    /// El mensaje está cortado: en el byte `en` faltan `faltan` bytes
    Corto { en: usize, faltan: usize },
}

impl std::fmt::Display for ErrorProto {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ErrorProto::TablaDesconocida(id) => write!(f, "cocora-proto: tabla desconocida {id}"),
            ErrorProto::Corto { en, faltan } => write!(
                f,
                "cocora-proto: mensaje corto, en el byte {en} faltan {faltan}"
            ),
        }
    }
}

impl std::error::Error for ErrorProto {}

/// Avanza por los bytes sin salirse nunca de ellos.
struct Lector<'a> {
    datos: &'a [u8],
    /// Bytes ya leídos; nunca pasa de `datos.len()`
    en: usize,
}

impl Lector<'_> {
    fn tomar<const N: usize>(&mut self) -> Result<[u8; N], ErrorProto> {
        let resto = &self.datos[self.en..];
        let Some(bytes) = resto.first_chunk::<N>() else {
            return Err(ErrorProto::Corto {
                en: self.en,
                faltan: N - resto.len(),
            });
        };
        self.en += N;
        Ok(*bytes)
    }

    fn u8(&mut self) -> Result<u8, ErrorProto> {
        self.tomar::<1>().map(|b| b[0])
    }

    fn u16(&mut self) -> Result<u16, ErrorProto> {
        self.tomar().map(u16::from_le_bytes)
    }

    fn u32(&mut self) -> Result<u32, ErrorProto> {
        self.tomar().map(u32::from_le_bytes)
    }

    /// `readCell(...)`; el centinela (`I32_SENTINEL`, `U8_SENTINEL`, `U16_SENTINEL`) sale como NaN.
    fn celda(&mut self, columna: Columna) -> Result<f64, ErrorProto> {
        Ok(match columna {
            Columna::I32 { escala } => match i32::from_le_bytes(self.tomar()?) {
                i32::MIN => f64::NAN,
                q => f64::from(q) / escala,
            },
            Columna::U8 | Columna::Texto => match self.u8()? {
                u8::MAX => f64::NAN,
                q => f64::from(q),
            },
            Columna::U16 | Columna::Prefijo { .. } => match self.u16()? {
                u16::MAX => f64::NAN,
                q => f64::from(q),
            },
        })
    }
}

/// `unpackDeltaRows` (Jugadores) y `unpackRows` (las demás) de `snapshotBinary.js`, sin bases, textos ni escapes.
///
/// Da una lista plana: primero el número de filas. En las tablas simples siguen las celdas de cada fila. En Jugadores,
/// cada fila es `id`, `máscara` y solo las celdas presentes. Un texto es su índice, un prefijo es su número y NaN es
/// «está en los escapes». Los bytes que sobren al final se ignoran, como en JS.
///
/// El número de filas no reserva memoria: la lista crece solo con lo que de verdad se va leyendo.
pub fn leer_tabla(tabla: Tabla, datos: &[u8]) -> Result<Vec<f64>, ErrorProto> {
    let columnas = tabla.columnas();
    let mut lector = Lector { datos, en: 0 };
    let filas = lector.u16()?;
    let mut out = vec![f64::from(filas)];
    for _ in 0..filas {
        // Jugadores es diferencial: la máscara dice qué columnas vienen; las demás tablas las traen todas
        let mascara = if tabla == Tabla::Jugadores {
            let id = lector.u16()?;
            let mascara = lector.u32()?;
            out.extend([f64::from(id), f64::from(mascara)]);
            mascara
        } else {
            u32::MAX
        };
        for (c, &columna) in columnas.iter().enumerate() {
            if mascara & (1 << c) != 0 {
                out.push(lector.celda(columna)?);
            }
        }
    }
    Ok(out)
}
