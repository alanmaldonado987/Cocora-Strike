//! Las direcciones de este equipo para dar a los demás (`server/lanAddresses.js`): primero las de los adaptadores reales y
//! al final las de los virtuales, que no sirven a otros equipos de la red.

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

/// `lanAddressesFrom(os.networkInterfaces())`. Sin permiso para mirar los adaptadores queda vacía: solo se pierde la ayuda.
pub fn direcciones() -> Vec<IpAddr> {
    let encendida = |i: &Interface| i.oper_status == IfOperStatus::Up && !i.is_loopback();
    let mut salen: Vec<_> = { get_if_addrs().unwrap_or_default().into_iter() }
        .filter(encendida)
        .filter_map(|i| {
            let fisica = i.mac_addr.map(|m| m.octets()).unwrap_or_default();
            match i.ip() {
                IpAddr::V4(ip) => Some((ip, es_virtual(&i.name, &fisica))),
                IpAddr::V6(_) => None,
            }
        })
        .collect();
    salen.sort_by_key(|(ip, virtual_)| orden(*ip, *virtual_));
    salen.into_iter().map(|(ip, _)| ip.into()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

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
