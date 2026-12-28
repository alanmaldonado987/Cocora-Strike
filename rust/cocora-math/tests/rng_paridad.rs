//! El generador con semilla de Rust da los mismos valores que `createRNG` de `shared/math.js`, bit a bit.
//! Los vectores salen de `node tools/rust/vectoresRng.mjs`.

use cocora_math::Mulberry32;

#[test]
fn mismos_valores_que_node() {
    let data = include_str!("data/rng.txt");
    let mut seeds = 0;
    for line in data.lines().filter(|l| !l.trim().is_empty()) {
        let mut parts = line.split_whitespace();
        let seed: u32 = parts.next().unwrap().parse().unwrap();
        let mut rng = Mulberry32::new(seed);
        for (i, hex) in parts.enumerate() {
            let expected = u64::from_str_radix(hex, 16).unwrap();
            let got = rng.next_f64();
            assert_eq!(
                got.to_bits(),
                expected,
                "semilla {seed}, valor {i}: {got} frente a {}",
                f64::from_bits(expected)
            );
        }
        seeds += 1;
    }
    assert_eq!(seeds, 6);
}
