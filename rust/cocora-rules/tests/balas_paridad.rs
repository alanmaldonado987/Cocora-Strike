//! Balas en vuelo, iguales a `shared/bulletSim.js` (`node tools/rust/vectoresReglas.mjs balas`): el pool que se llena y
//! se compacta, el avance por tramos y la perforación. El trazador es de mentira: choca a una distancia fija.

mod comun;

use cocora_map::espacial::Forma;
use cocora_rules::arma::arma;
use cocora_rules::bala::{self, Balas, EstadoBala, Trazador};
use cocora_rules::rayos::V3;
use comun::{comparar, hs};

fn numeros(b: &Balas<String>, i: usize) -> String {
    let b = &b.vivas()[i].vuelo;
    let v = [
        b.ox,
        b.oy,
        b.oz,
        b.vx,
        b.vy,
        b.vz,
        b.g,
        b.t,
        b.age,
        b.max_age,
        b.travelled,
        b.dmg_scale,
        b.speed_next,
    ];
    let mut v = v.map(f64::from).to_vec();
    v.push(f64::from(b.pierces));
    hs(&v)
}

struct Falso<'a> {
    cada: f64,
    tag: &'a str,
    pen: f64,
    grosor: f64,
    golpes: Vec<f64>,
}

impl Trazador<String> for Falso<'_> {
    fn lanzar(&mut self, _: &bala::Bala<String>, _: V3, _: V3, len: f64) -> f64 {
        if self.cada > 0.0 && self.cada <= len {
            self.cada
        } else {
            -1.0
        }
    }
    fn golpe(&mut self, b: &mut bala::Bala<String>, p: V3, d: V3) -> f64 {
        self.golpes.extend(p);
        self.golpes.extend(d);
        match bala::regla_material(Some(self.tag), false) {
            Some(r) if b.vuelo.puede_atravesar(Some(&r), self.pen) => {
                b.vuelo.atravesar(&r, self.pen);
                self.grosor
            }
            _ => -1.0,
        }
    }
}

#[test]
fn balas_iguales_a_node() {
    let mut pool: Balas<String> = Balas::nuevo(0);
    comparar("balas.txt", |e| match e.funcion {
        "material" => bala::regla_material(e.opcion(0), e.si(1)).map_or("-".into(), |r| {
            hs(&[r.min_pen, r.dmg_lo, r.dmg_hi, r.speed_mult, r.dano(e.n(2))])
        }),
        "salida_caja" => {
            let (min, max) = (e.v3(1), e.v3(4));
            let caja = Forma::Caja {
                min_x: min[0],
                max_x: max[0],
                min_y: min[1],
                max_y: max[1],
                min_z: min[2],
                max_z: max[2],
            };
            let forma = (e.texto(0) == "box").then_some(&caja);
            hs(&[bala::salida_de_caja(forma, e.v3(7), e.v3(10))])
        }
        "pool" => {
            pool = Balas::nuevo(e.n(0) as usize);
            pool.vivas().len().to_string()
        }
        "lanzar" => {
            let id = e.texto(0);
            match pool.lanzar(e.v3(1), e.v3(4), arma(id).unwrap(), e.n(7), id.to_string()) {
                Some(i) => format!("{i} {}", numeros(&pool, i)),
                None => "-1 -".to_string(),
            }
        }
        "avanzar" => {
            let i = e.n(0) as usize;
            let mut t = Falso {
                cada: e.n(2),
                tag: e.texto(3),
                pen: e.n(4),
                grosor: e.n(5),
                golpes: Vec::new(),
            };
            let q = pool.vivas()[i].vuelo.punto(e.n(6));
            let estado = match pool.avanzar(i, e.n(1), &mut t) {
                EstadoBala::Volando => 0,
                EstadoBala::Detenida => 1,
                EstadoBala::Agotada => 2,
            };
            let golpes = if t.golpes.is_empty() {
                String::new()
            } else {
                format!(" {}", hs(&t.golpes))
            };
            format!("{estado} {} {}{golpes}", hs(&q), numeros(&pool, i))
        }
        "soltar" => {
            pool.soltar(e.n(0) as usize);
            let ids: Vec<&str> = pool.vivas().iter().map(|b| b.dato.as_str()).collect();
            format!("{} {}", ids.len(), ids.join(","))
        }
        otra => panic!("función desconocida: {otra}"),
    });
}
