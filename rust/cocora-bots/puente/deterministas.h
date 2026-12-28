// puente/deterministas.h
// Se incluye antes de cada fuente de Recast. Cambia por las de musl (las que usa el WASM del juego) las funciones de C que
// dan otro resultado según el sistema: seno, coseno y atan2 (en el último bit) y qsort (en el orden de los empates).
// `sqrtf` y `roundf` son exactas en todos lados.
#pragma once

#include <math.h>
#include <stdlib.h>
#ifdef __cplusplus
#include <algorithm>
#include <cmath>
#include <cstdlib>
extern "C" {
#endif

float cocora_sinf(float x);
float cocora_cosf(float x);
float cocora_atan2f(float y, float x);
void cocora_qsort(void* base, size_t nel, size_t width, int (*cmp)(const void*, const void*));

#ifdef __cplusplus
}
#endif

#define sinf cocora_sinf
#define cosf cocora_cosf
#define atan2f cocora_atan2f
#define qsort cocora_qsort
