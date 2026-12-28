//! El modo Captura la bandera (`shared/ctfMode.js`): dos escuadras en un escenario pequeño, cada una con su bandera en
//! su base. Se roba la del rival y se lleva a la base propia; solo cuenta con la bandera propia en casa. Se reaparece
//! como en Resurgimiento (`resurgimiento.rs`) y los avisos del marcador van por `resurgence_state`.

use crate::equipos::{etiqueta, por_bando, Partida, Tipo, BANDOS};
use crate::paquetes::Paquetes;
use crate::resurgimiento::cuantizar;
use crate::sala::{Fase, NoEntra, Sala};
use crate::tormenta::{Tormenta, SIN_TORMENTA};
use cocora_math::js;
use cocora_rules::bandera::{alcanza, limpiar_config_bandera};
use cocora_rules::datos::{CTF_CAPTURE_RADIUS, CTF_PICKUP_RADIUS, EQUIPOS_DE_FABRICA};
use cocora_rules::equipos::{Bando, ConfigEquipos};
use cocora_rules::resurgimiento::ganador_resurgimiento;
use cocora_sim::mapa::MapaFisico;
use serde_json::{json, Value};

/// Dónde está una bandera.
#[derive(Clone, Debug, PartialEq)]
pub enum Estado {
    EnBase,
    /// La lleva `por`; `ultimo` es donde iba en el tick anterior, que es donde cae si se va de la sala.
    Llevada {
        por: String,
        ultimo: [f64; 3],
    },
    /// En el suelo hasta `vuelve_en` (ms de la sala), cuando vuelve sola a su base.
    Caida {
        en: [f64; 3],
        vuelve_en: f64,
    },
}

#[derive(Clone, Debug)]
pub struct Bandera {
    /// Su sitio en la base, sobre el suelo.
    pub base: [f64; 3],
    pub estado: Estado,
}

impl Bandera {
    /// Dónde se la puede tocar: `None` si alguien la lleva.
    fn en_el_suelo(&self) -> Option<[f64; 3]> {
        match &self.estado {
            Estado::EnBase => Some(self.base),
            Estado::Caida { en, .. } => Some(*en),
            Estado::Llevada { .. } => None,
        }
    }

    /// Dónde está ahora, la lleve alguien o no.
    pub(crate) fn sitio(&self) -> [f64; 3] {
        match &self.estado {
            Estado::Llevada { ultimo, .. } => *ultimo,
            _ => self.en_el_suelo().unwrap_or(self.base),
        }
    }
}

/// Lo propio del modo: la bandera de cada bando, por `Bando`.
#[derive(Clone, Debug)]
pub struct Banderas {
    pub de: [Bandera; 2],
    /// `capturesToWin`
    pub para_ganar: f64,
    /// `returnSec`, en ms
    pub vuelve_ms: f64,
}

impl Banderas {
    /// La bandera que lleva `id`, si lleva alguna: de qué bando es.
    pub(crate) fn la_que_lleva(&self, id: &str) -> Option<Bando> {
        BANDOS.into_iter().find(
            |&b| matches!(&self.de[b as usize].estado, Estado::Llevada { por, .. } if por == id),
        )
    }

    /// Para el resumen de cada tick.
    pub(crate) fn resumen(&self) -> Value {
        let fila = |b: &Bandera| match &b.estado {
            Estado::EnBase => json!(["base"]),
            Estado::Llevada { por, .. } => json!(["carried", por]),
            Estado::Caida { en, vuelve_en } => json!([
                "dropped",
                en.map(|v| format!("{:016x}", v.to_bits())),
                format!("{:016x}", vuelve_en.to_bits())
            ]),
        };
        json!({ "A": fila(&self.de[0]), "B": fila(&self.de[1]) })
    }
}

fn otro(b: Bando) -> Bando {
    BANDOS[1 - b as usize]
}

impl Sala {
    /// `setCtfConfig(raw)`
    pub(crate) fn configurar_bandera(&mut self, cruda: &Value) {
        if self.fase != Fase::Jugando {
            self.config_bandera = limpiar_config_bandera(cruda, &self.config_bandera);
            if self.fase == Fase::Sala {
                self.avisar_sala();
            }
        }
    }

    /// Empieza la partida: como el Resurgimiento, con una bandera en cada base.
    pub(crate) fn empezar_bandera(&mut self) -> Result<(), NoEntra> {
        let config = self.config_de_la_bandera();
        self.preparar_bandos(&config);
        self.poner_mapa_siguiente(self.config_bandera.map_id);
        self.armar_mapa()?;
        self.paquetes = Paquetes::default();
        let dura = config.round_time_sec;
        let bases = self.plano.bases;
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let de = bases.map(|[x, z]| Bandera {
            base: [x, mapa.suelo(x, z, None), z],
            estado: Estado::EnBase,
        });
        let banderas = Banderas {
            de,
            para_ganar: self.config_bandera.captures_to_win,
            vuelve_ms: self.config_bandera.return_sec * 1000.0,
        };
        self.partida = Some(Partida {
            acaba_en: self.ahora + dura * 1000.0,
            ..Partida::nueva(Tipo::Bandera(banderas), config, bases)
        });
        self.tormenta = Tormenta::fija(SIN_TORMENTA, dura);
        self.sin_explosivos();
        self.sin_drones();
        self.botin_inicial();
        self.filtrar_botin();
        self.poner_en_bases();
        self.avisar_inicio();
        Ok(())
    }

    /// El paso de cada tick: el reloj, las reapariciones y las banderas.
    pub(crate) fn avanzar_bandera(&mut self) {
        let Some(p) = self.partida.as_mut().filter(|p| !p.acabada) else {
            return;
        };
        self.tormenta.timer = js::max(0.0, (p.acaba_en - self.ahora) / 1000.0);
        if self.ahora >= p.acaba_en {
            self.terminar_bandera();
            return;
        }
        self.reaparecer_a_los_que_toca();
        for bando in BANDOS {
            self.avanzar_una_bandera(bando);
        }
    }

    /// La bandera de `bando`: quien la lleva la entrega o la pierde; en el suelo, un rival la recoge y uno de los suyos
    /// la devuelve.
    fn avanzar_una_bandera(&mut self, bando: Bando) {
        let Some(b) = self.banderas() else {
            return;
        };
        let (mia, rival) = (&b.de[bando as usize], &b.de[otro(bando) as usize]);
        match &mia.estado {
            Estado::Llevada { por, ultimo } => {
                let lleva = self
                    .jugadores
                    .get(por)
                    .filter(|p| p.en_juego() && !p.se_fue);
                let Some(p) = lleva else {
                    let (por, en) = (por.clone(), *ultimo);
                    self.soltar_bandera(bando, &por, en);
                    return;
                };
                let (id, sitio) = (p.id.clone(), [p.cuerpo.x, p.cuerpo.y, p.cuerpo.z]);
                let en_casa = rival.estado == Estado::EnBase;
                if en_casa && alcanza(sitio, rival.base, CTF_CAPTURE_RADIUS) {
                    self.capturar(bando, &id);
                    return;
                }
                if let Some(Estado::Llevada { ultimo, .. }) = self.estado_de(bando) {
                    *ultimo = sitio;
                }
            }
            estado => {
                let caida = matches!(estado, Estado::Caida { .. });
                let vencida =
                    matches!(estado, Estado::Caida { vuelve_en, .. } if self.ahora >= *vuelve_en);
                let en = mia.en_el_suelo().expect("no la lleva nadie");
                let cerca = self.jugadores.values().find(|p| {
                    let c = &p.cuerpo;
                    let puede = p.en_juego() && !p.se_fue && p.abatido.is_none();
                    let le_toca = match p.bando {
                        Some(suyo) if suyo == bando => caida,
                        Some(_) => true,
                        None => false,
                    };
                    puede && le_toca && alcanza([c.x, c.y, c.z], en, CTF_PICKUP_RADIUS)
                });
                match cerca.map(|p| (p.id.clone(), p.bando == Some(bando))) {
                    Some((id, true)) => self.devolver_bandera(bando, Some(&id)),
                    Some((id, false)) => self.tomar_bandera(bando, &id, en),
                    None if vencida => self.devolver_bandera(bando, None),
                    None => {}
                }
            }
        }
    }

    pub(crate) fn banderas(&self) -> Option<&Banderas> {
        match self.partida.as_ref().map(|p| &p.tipo) {
            Some(Tipo::Bandera(b)) => Some(b),
            _ => None,
        }
    }

    fn estado_de(&mut self, bando: Bando) -> Option<&mut Estado> {
        match self.partida.as_mut().map(|p| &mut p.tipo) {
            Some(Tipo::Bandera(b)) => Some(&mut b.de[bando as usize].estado),
            _ => None,
        }
    }

    /// `quien` (un rival) recoge la bandera de `bando`.
    fn tomar_bandera(&mut self, bando: Bando, quien: &str, en: [f64; 3]) {
        if let Some(e) = self.estado_de(bando) {
            *e = Estado::Llevada {
                por: quien.to_string(),
                ultimo: en,
            };
        }
        self.avisar_bandera(bando, "taken", Some(quien));
    }

    /// Quien la llevaba cayó o se fue: queda en el suelo donde iba, y vuelve sola al rato.
    fn soltar_bandera(&mut self, bando: Bando, quien: &str, en: [f64; 3]) {
        let vuelve_en = self.ahora + self.banderas().map_or(0.0, |b| b.vuelve_ms);
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        // El piso que tenía debajo: quien cae en una escalera o en un salto no la deja flotando
        let en = [en[0], mapa.piso_bajo(en[0], en[1] + 0.5, en[2]), en[2]];
        if let Some(e) = self.estado_de(bando) {
            *e = Estado::Caida { en, vuelve_en };
        }
        self.avisar_bandera(bando, "dropped", Some(quien));
    }

    /// A su base: porque uno de los suyos la tocó (`quien`) o porque se le acabó el tiempo en el suelo.
    fn devolver_bandera(&mut self, bando: Bando, quien: Option<&str>) {
        if let Some(e) = self.estado_de(bando) {
            *e = Estado::EnBase;
        }
        self.avisar_bandera(bando, "returned", quien);
    }

    /// `quien` entregó en su base la bandera de `bando`: punto para el otro bando, y la bandera vuelve a su sitio.
    fn capturar(&mut self, bando: Bando, quien: &str) {
        let gana = otro(bando);
        if let Some(e) = self.estado_de(bando) {
            *e = Estado::EnBase;
        }
        let Some(p) = self.partida.as_mut() else {
            return;
        };
        p.puntos[gana as usize] += 1.0;
        let llego = p.puntos[gana as usize];
        self.avisar_bandera(bando, "captured", Some(quien));
        if self.banderas().is_some_and(|b| llego >= b.para_ganar) {
            self.terminar_bandera();
        }
    }

    /// `ctf_flag`: qué le pasó a la bandera de `bando` y por quién, y después el marcador.
    fn avisar_bandera(&mut self, bando: Bando, que: &str, quien: Option<&str>) {
        let p = quien.and_then(|id| self.jugadores.get(id));
        let datos = json!({
            "flag": bando.id(),
            "action": que,
            "playerId": quien,
            "playerName": p.map(|p| &p.nombre),
            "team": p.and_then(|p| p.bando).map(Bando::id),
        });
        self.emitir("ctf_flag", datos);
        self.avisar_marcador();
    }

    /// Fin de la partida: más capturas; con las mismas, la escuadra con menos muertes.
    pub(crate) fn terminar_bandera(&mut self) {
        let Some(p) = self.partida.as_mut().filter(|p| !p.acabada) else {
            return;
        };
        p.acabada = true;
        p.reaparecen.clear();
        let (capturas, muertes) = (p.puntos, p.muertes);
        let gana = ganador_resurgimiento(capturas, muertes);
        let filas = self.clasificacion(gana);
        let mejor = filas.first().map_or(Value::Null, |f| f["id"].clone());
        self.anunciar_final(json!({
            "winnerId": mejor,
            "winnerName": gana.map_or("Empate".to_string(), |b| format!("Escuadra {}", etiqueta(b))),
            "winnerKills": filas.first().map_or(json!(0), |f| f["kills"].clone()),
            "ranking": filas,
            "teams": {
                "kind": "ctf",
                "winner": gana.map(Bando::id),
                "score": por_bando(capturas),
                "deaths": por_bando(muertes),
                "labels": { "A": etiqueta(Bando::A), "B": etiqueta(Bando::B) },
                "bestId": mejor,
            },
        }));
    }

    /// El marcador (`teams` de `game_started` y `resurgence_state`), con dónde está cada bandera.
    pub(crate) fn marcador_de_bandera(&self, p: &Partida, b: &Banderas) -> Value {
        let mut config = p.config.json();
        config["durationSec"] = json!(p.config.round_time_sec);
        config["capturesToWin"] = json!(b.para_ganar);
        config["mapId"] = json!(self.map_id);
        let bandera = |f: &Bandera| {
            let xyz = |v: [f64; 3]| (cuantizar(v[0], 2), cuantizar(v[1], 2), cuantizar(v[2], 2));
            let (x, y, z) = xyz(f.sitio());
            let (bx, by, bz) = xyz(f.base);
            let mut fila = json!({ "state": "base", "x": x, "y": y, "z": z, "base": { "x": bx, "y": by, "z": bz } });
            match &f.estado {
                Estado::EnBase => {}
                Estado::Llevada { por, .. } => {
                    fila["state"] = json!("carried");
                    fila["carrier"] = json!(por);
                }
                Estado::Caida { vuelve_en, .. } => {
                    fila["state"] = json!("dropped");
                    fila["returnInMs"] = json!(js::max(0.0, vuelve_en - self.ahora));
                }
            }
            fila
        };
        json!({
            "kind": "ctf",
            "round": 1,
            "score": por_bando(p.puntos),
            "deaths": por_bando(p.muertes),
            "config": config,
            "roundTimeLeftMs": js::max(0.0, p.acaba_en - self.ahora),
            "respawnAt": self.faltan_para_reaparecer(p),
            "bases": p.bases_json(),
            "flags": { "A": bandera(&b.de[0]), "B": bandera(&b.de[1]) },
        })
    }

    /// `teamMatch.config`: la del modo Equipos con lo de este modo encima.
    fn config_de_la_bandera(&self) -> ConfigEquipos {
        let c = &self.config_bandera;
        ConfigEquipos {
            team_size: c.team_size,
            plane_drop: false,
            rounds_to_win: 1.0,
            round_time_sec: c.duration_sec,
            friendly_fire: false,
            revive: false,
            weapons: c.weapons,
            loot: true,
            start_hp: 100.0,
            fill_bots: c.fill_bots,
            bot_difficulty: c.bot_difficulty,
            wildlife: false,
            ..EQUIPOS_DE_FABRICA
        }
    }

    /// A dónde va un bot sin enemigos a la vista: quien lleva la bandera, a su base; uno de cada dos, por la bandera
    /// del rival; los demás, a recuperar la suya si está caída. `None`: que busque al otro bando, como siempre.
    pub(crate) fn meta_de_bandera(&self, i: usize) -> Option<[f64; 2]> {
        let b = self.banderas()?;
        let p = &self.jugadores[i];
        let suyo = p.bando?;
        let (mia, rival) = (&b.de[suyo as usize], &b.de[otro(suyo) as usize]);
        let xz = |v: [f64; 3]| [v[0], v[2]];
        if b.la_que_lleva(&p.id).is_some() {
            return Some(xz(mia.base));
        }
        let ataca = i % 2 == 0;
        match (&mia.estado, &rival.estado) {
            // La suya anda con un rival: a por él
            (Estado::Llevada { ultimo, .. }, _) if !ataca => Some(xz(*ultimo)),
            (Estado::Caida { en, .. }, _) if !ataca => Some(xz(*en)),
            // La del rival la lleva un compañero: lo acompaña
            (_, Estado::Llevada { ultimo, .. }) => Some(xz(*ultimo)),
            (_, _) if ataca => rival.en_el_suelo().map(xz),
            _ => None,
        }
    }
}
