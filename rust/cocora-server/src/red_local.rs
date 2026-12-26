//! Las direcciones de este equipo para dar a los demás (`test/helpers/direccionesLan.mjs`): primero las de los adaptadores reales y
//! al final las de los virtuales, que no sirven a otros equipos de la red. También, a qué direcciones se deja entrar al panel.

use if_addrs::{get_if_addrs, IfOperStatus, Interface};
use std::cmp::Reverse;
use std::net::{IpAddr, Ipv4Addr};

/// `VIRTUAL_MAC`: el fabricante que declaran VirtualBox, Hyper-V y WSL, VMware y Docker.
const FABRICANTES_VIRTUALES: [&[u8]; 7] = [
    &[0x0a, 0x00, 0x27],
    &[0x08, 0x00, 0x27],
    &[0x00, 0x15, 0x5d],
    &[0x00, 0x50, 0x56],
    &[0x00, 0x0c, 0x29],
    &[0x00, 0x05, 0x69],
    &[0x02, 0x42],
];
/// `VIRTUAL_NAME`, en minúsculas.
const NOMBRES_VIRTUALES: [&str; 7] = [
    "vethernet",
    "virtualbox",
    "vmware",
    "hyper-v",
    "wsl",
    "docker",
    "loopback",
];

fn es_virtual(nombre: &str, fisica: &[u8]) -> bool {
    let nombre = nombre.to_lowercase();
    NOMBRES_VIRTUALES.iter().any(|v| nombre.contains(v))
        || FABRICANTES_VIRTUALES.iter().any(|v| fisica.starts_with(v))
}

/// Qué tan probable es que esa dirección le sirva a otro equipo.
fn orden(ip: Ipv4Addr, virtual_: bool) -> impl Ord {
    let casera = ip.octets().starts_with(&[192, 168]);
    (virtual_, Reverse(casera), Reverse(ip.octets()[0] == 10))
}

/// Una dirección de este equipo y el adaptador que la tiene.
#[derive(Clone)]
pub struct Direccion {
    pub ip: IpAddr,
    pub adaptador: String,
}

/// `lanAddressesFrom(os.networkInterfaces())`. Sin permiso para mirar los adaptadores queda vacía: solo se pierde la ayuda.
pub fn direcciones() -> Vec<Direccion> {
    let encendida = |i: &Interface| i.oper_status == IfOperStatus::Up && !i.is_loopback();
    let mut salen: Vec<_> = { get_if_addrs().unwrap_or_default().into_iter() }
        .filter(encendida)
        .filter_map(|i| {
            let fisica = i.mac_addr.map(|m| m.octets()).unwrap_or_default();
            match i.ip() {
                IpAddr::V4(ip) => Some((ip, es_virtual(&i.name, &fisica), i.name)),
                IpAddr::V6(_) => None,
            }
        })
        .collect();
    salen.sort_by_key(|(ip, virtual_, _)| orden(*ip, *virtual_));
    { salen.into_iter() }
        .map(|(ip, virtual_, nombre)| Direccion {
            ip: ip.into(),
            adaptador: if virtual_ {
                format!("{nombre} · virtual")
            } else {
                nombre
            },
        })
        .collect()
}

/// `ipAllowed(ip, list)`: una lista de direcciones y redes IPv4 (`10.0.0.0/8`). Vacía, todas. Lo que no se entiende de la
/// lista no deja pasar a nadie.
pub fn ip_permitida(ip: IpAddr, lista: &[String]) -> bool {
    let ip = ip.to_canonical();
    let en = |entrada: &String| match entrada.split_once('/') {
        None => entrada
            .parse::<IpAddr>()
            .is_ok_and(|e| e.to_canonical() == ip),
        Some((red, bits)) => {
            let (IpAddr::V4(ip), Ok(red), Ok(bits @ 0..=32)) =
                (ip, red.parse::<Ipv4Addr>(), bits.parse::<u32>())
            else {
                return false;
            };
            let mascara = u32::MAX.checked_shl(32 - bits).unwrap_or(0);
            (ip.to_bits() ^ red.to_bits()) & mascara == 0
        }
    };
    lista.is_empty() || lista.iter().any(en)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Los casos de `test/adminWeb.test.js`, y lo que no se entiende.
    #[test]
    fn a_que_direcciones_se_deja_entrar() {
        let deja = |ip: &str, lista: &[&str]| {
            let lista: Vec<String> = lista.iter().map(ToString::to_string).collect();
            ip_permitida(ip.parse().unwrap(), &lista)
        };
        assert!(deja("1.2.3.4", &[]));
        assert!(deja("10.20.30.40", &["10.0.0.0/8"]));
        assert!(deja("::ffff:10.20.30.40", &["10.0.0.0/8"]));
        assert!(!deja("11.0.0.1", &["10.0.0.0/8"]));
        assert!(deja("192.168.1.77", &["192.168.1.0/24", "203.0.113.7"]));
        assert!(deja("203.0.113.7", &["203.0.113.7"]));
        assert!(deja("::1", &["::1"]));
        assert!(!deja("203.0.113.8", &["203.0.113.7", "basura/xx"]));
        assert!(deja("8.8.8.8", &["0.0.0.0/0"]));
        assert!(!deja("8.8.8.8", &["10.0.0.0/", "10.0.0.0/33", "/0", "x"]));
        assert!(!deja("2001:db8::1", &["0.0.0.0/0"]));
    }

    #[test]
    fn primero_las_que_sirven_a_otro_equipo() {
        let wifi = [0x00, 0x4c, 0xdb, 1, 2, 3];
        let mut todas = [
            (
                "192.168.56.1",
                es_virtual("Ethernet 2", &[0x0a, 0, 0x27, 0, 0, 1]),
            ),
            (
                "172.24.64.1",
                es_virtual("vEthernet (Default Switch)", &wifi),
            ),
            ("172.20.0.4", es_virtual("Ethernet", &wifi)),
            ("10.0.0.7", es_virtual("Ethernet", &[])),
            ("192.168.40.5", es_virtual("Wi-Fi", &wifi)),
        ];
        todas.sort_by_key(|(ip, v)| orden(ip.parse().unwrap(), *v));
        let ips: Vec<_> = todas.iter().map(|(ip, _)| *ip).collect();
        let esperadas = [
            "192.168.40.5",
            "10.0.0.7",
            "172.20.0.4",
            "192.168.56.1",
            "172.24.64.1",
        ];
        assert_eq!(ips, esperadas);
    }
}
