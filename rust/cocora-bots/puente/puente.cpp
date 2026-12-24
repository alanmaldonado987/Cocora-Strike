// puente/puente.cpp
// Lo que @recast-navigation 0.44.0 hace en TypeScript y en su C++ (generateTiledNavMesh, exportNavMesh, importNavMesh,
// computePath y Crowd), con las mismas cuentas: en double donde las hace JavaScript y en float donde pasan al WASM.

#include <stdint.h>
#include <string.h>
#include <memory>
#include <vector>

#include "ChunkyTriMesh.h"
#include "DetourCommon.h"
#include "DetourCrowd.h"
#include "DetourNavMesh.h"
#include "DetourNavMeshBuilder.h"
#include "DetourNavMeshQuery.h"
#include "Recast.h"

namespace {

const int MAX_TROZOS = 512;
const int NAVMESHSET_MAGIC = 'M' << 24 | 'S' << 16 | 'E' << 8 | 'T';
const int NAVMESHSET_VERSION = 1;

struct Cabecera {
    int magic;
    int version;
    int numTiles;
    dtNavMeshParams params;
};

struct CabeceraBaldosa {
    dtTileRef tileRef;
    int dataSize;
};

template <typename T, void (*Soltar)(T*)>
struct Soltador {
    void operator()(T* p) const { Soltar(p); }
};
using Alturas = std::unique_ptr<rcHeightfield, Soltador<rcHeightfield, rcFreeHeightField>>;
using Compacto = std::unique_ptr<rcCompactHeightfield, Soltador<rcCompactHeightfield, rcFreeCompactHeightfield>>;
using Contornos = std::unique_ptr<rcContourSet, Soltador<rcContourSet, rcFreeContourSet>>;
using Poligonos = std::unique_ptr<rcPolyMesh, Soltador<rcPolyMesh, rcFreePolyMesh>>;
using Detalle = std::unique_ptr<rcPolyMeshDetail, Soltador<rcPolyMeshDetail, rcFreePolyMeshDetail>>;

/** generateTileNavMeshData: los datos de una baldosa. False si no queda nada caminable en ella. */
bool baldosa(rcContext& ctx, const rcConfig& cfg, const float* verts, int indices, const rcChunkyTriMesh& trozos,
             int tx, int ty, const double* bmin, const double* bmax, unsigned char** datos, int* tam) {
    const double borde = cfg.borderSize * (double)cfg.cs;
    const float lo[3] = {(float)(bmin[0] - borde), (float)bmin[1], (float)(bmin[2] - borde)};
    const float hi[3] = {(float)(bmax[0] + borde), (float)bmax[1], (float)(bmax[2] + borde)};

    Alturas alturas(rcAllocHeightfield());
    if (!rcCreateHeightfield(&ctx, *alturas, cfg.width, cfg.height, lo, hi, cfg.cs, cfg.ch)) return false;
    float rlo[2] = {lo[0], lo[2]};
    float rhi[2] = {hi[0], hi[2]};
    std::vector<int> ids(MAX_TROZOS);
    const int n = rcGetChunksOverlappingRect(&trozos, rlo, rhi, ids.data(), MAX_TROZOS);
    if (n == 0) return false;
    for (int i = 0; i < n; i++) {
        const rcChunkyTriMeshNode& nodo = trozos.nodes[ids[i]];
        const int* tris = &trozos.tris[nodo.i * 3];
        std::vector<unsigned char> areas(nodo.n, 0);
        rcMarkWalkableTriangles(&ctx, cfg.walkableSlopeAngle, verts, indices, tris, nodo.n, areas.data());
        if (!rcRasterizeTriangles(&ctx, verts, indices, tris, areas.data(), nodo.n, *alturas, cfg.walkableClimb)) return false;
    }
    rcFilterLowHangingWalkableObstacles(&ctx, cfg.walkableClimb, *alturas);
    rcFilterLedgeSpans(&ctx, cfg.walkableHeight, cfg.walkableClimb, *alturas);
    rcFilterWalkableLowHeightSpans(&ctx, cfg.walkableHeight, *alturas);

    Compacto compacto(rcAllocCompactHeightfield());
    if (!rcBuildCompactHeightfield(&ctx, cfg.walkableHeight, cfg.walkableClimb, *alturas, *compacto)) return false;
    alturas.reset();
    if (!rcErodeWalkableArea(&ctx, cfg.walkableRadius, *compacto)) return false;
    if (!rcBuildDistanceField(&ctx, *compacto)) return false;
    if (!rcBuildRegions(&ctx, *compacto, cfg.borderSize, cfg.minRegionArea, cfg.mergeRegionArea)) return false;
    Contornos contornos(rcAllocContourSet());
    if (!rcBuildContours(&ctx, *compacto, cfg.maxSimplificationError, cfg.maxEdgeLen, *contornos, RC_CONTOUR_TESS_WALL_EDGES)) return false;
    Poligonos poligonos(rcAllocPolyMesh());
    if (!rcBuildPolyMesh(&ctx, *contornos, cfg.maxVertsPerPoly, *poligonos)) return false;
    Detalle detalle(rcAllocPolyMeshDetail());
    if (!rcBuildPolyMeshDetail(&ctx, *poligonos, *compacto, cfg.detailSampleDist, cfg.detailSampleMaxError, *detalle)) return false;
    for (int i = 0; i < poligonos->npolys; i++) {
        if (poligonos->areas[i] == RC_WALKABLE_AREA) poligonos->areas[i] = 0;
        if (poligonos->areas[i] == 0) poligonos->flags[i] = 1;
    }

    dtNavMeshCreateParams p;
    memset(&p, 0, sizeof(p));
    p.verts = poligonos->verts;
    p.vertCount = poligonos->nverts;
    p.polys = poligonos->polys;
    p.polyAreas = poligonos->areas;
    p.polyFlags = poligonos->flags;
    p.polyCount = poligonos->npolys;
    p.nvp = poligonos->nvp;
    rcVcopy(p.bmin, poligonos->bmin);
    rcVcopy(p.bmax, poligonos->bmax);
    p.detailMeshes = detalle->meshes;
    p.detailVerts = detalle->verts;
    p.detailVertsCount = detalle->nverts;
    p.detailTris = detalle->tris;
    p.detailTriCount = detalle->ntris;
    p.walkableHeight = (float)(cfg.walkableHeight * (double)cfg.ch);
    p.walkableRadius = (float)(cfg.walkableRadius * (double)cfg.cs);
    p.walkableClimb = (float)(cfg.walkableClimb * (double)cfg.ch);
    p.cs = cfg.cs;
    p.ch = cfg.ch;
    p.buildBvTree = true;
    p.tileX = tx;
    p.tileY = ty;
    return dtCreateNavMeshData(&p, datos, tam);
}

/** Una consulta con lo que necesita computePath. */
struct Consulta {
    dtNavMeshQuery* query;
    dtQueryFilter filtro;
};

struct Multitud {
    dtCrowd* crowd;
    /** El filtro por defecto de NavMeshQuery, con el que se buscan objetivos y teletransportes. */
    dtQueryFilter filtro;
};

/** Medias medidas de la caja de búsqueda de server/nav (HALF_EXTENTS y defaultQueryHalfExtents). */
const float CAJA[3] = {3, 6, 3};

}  // namespace

extern "C" {

/** La configuración de buildNavConfig, como números de JavaScript (mismo orden que `Configuracion` en Rust). */
struct CrConfig {
    double cs, ch, tileSize, walkableSlopeAngle, walkableHeight, walkableClimb, walkableRadius, maxEdgeLen,
        maxSimplificationError, minRegionArea, mergeRegionArea, maxVertsPerPoly, detailSampleDist, detailSampleMaxError,
        trisPerChunk;
};

/** Lo que devuelve la multitud de un agente (mismo orden que `Agente` en Rust). */
struct CrAgente {
    uint8_t activo, estado, objetivo, relleno;
    float pos[3];
    float vel[3];
};

/** generateTiledNavMesh. Null si no se pudo. */
dtNavMesh* cr_malla_construir(const CrConfig* c, const float* verts, const int* tris, int indices) {
    double lo[3] = {INFINITY, INFINITY, INFINITY};
    double hi[3] = {-INFINITY, -INFINITY, -INFINITY};
    for (int i = 0; i < indices; i++) {
        for (int k = 0; k < 3; k++) {
            const double v = verts[tris[i] * 3 + k];
            if (v < lo[k]) lo[k] = v;
            if (v > hi[k]) hi[k] = v;
        }
    }

    rcConfig cfg;
    memset(&cfg, 0, sizeof(cfg));
    cfg.cs = (float)c->cs;
    cfg.ch = (float)c->ch;
    cfg.walkableSlopeAngle = (float)c->walkableSlopeAngle;
    cfg.walkableHeight = (int)c->walkableHeight;
    cfg.walkableClimb = (int)c->walkableClimb;
    cfg.walkableRadius = (int)c->walkableRadius;
    cfg.maxEdgeLen = (int)c->maxEdgeLen;
    cfg.maxSimplificationError = (float)c->maxSimplificationError;
    cfg.minRegionArea = (int)c->minRegionArea * (int)c->minRegionArea;
    cfg.mergeRegionArea = (int)c->mergeRegionArea * (int)c->mergeRegionArea;
    cfg.maxVertsPerPoly = (int)c->maxVertsPerPoly;
    cfg.tileSize = (int)c->tileSize;
    cfg.borderSize = cfg.walkableRadius + 3;
    cfg.width = cfg.height = cfg.tileSize + cfg.borderSize * 2;
    const float dist = (float)c->detailSampleDist;
    cfg.detailSampleDist = dist < 0.9 ? 0.0f : (float)((double)cfg.cs * dist);
    cfg.detailSampleMaxError = (float)((double)cfg.ch * (float)c->detailSampleMaxError);

    const float flo[3] = {(float)lo[0], (float)lo[1], (float)lo[2]};
    const float fhi[3] = {(float)hi[0], (float)hi[1], (float)hi[2]};
    int ancho = 0, alto = 0;
    rcCalcGridSize(flo, fhi, cfg.cs, &ancho, &alto);
    const int tw = (ancho + cfg.tileSize - 1) / cfg.tileSize;
    const int th = (alto + cfg.tileSize - 1) / cfg.tileSize;
    const double tcs = cfg.tileSize * (double)cfg.cs;
    const int bits = dtMin((int)dtIlog2(dtNextPow2((unsigned int)(tw * th))), 14);

    dtNavMeshParams p;
    memset(&p, 0, sizeof(p));
    dtVcopy(p.orig, flo);
    p.tileWidth = p.tileHeight = (float)(c->tileSize * c->cs);
    p.maxTiles = 1 << bits;
    p.maxPolys = 1 << (22 - bits);
    dtNavMesh* nav = dtAllocNavMesh();
    if (dtStatusFailed(nav->init(&p))) {
        dtFreeNavMesh(nav);
        return nullptr;
    }
    rcChunkyTriMesh trozos;
    if (!rcCreateChunkyTriMesh(verts, tris, indices / 3, (int)c->trisPerChunk, &trozos)) {
        dtFreeNavMesh(nav);
        return nullptr;
    }
    rcContext ctx(false);
    for (int y = 0; y < th; y++) {
        for (int x = 0; x < tw; x++) {
            const double bmin[3] = {lo[0] + x * tcs, lo[1], lo[2] + y * tcs};
            const double bmax[3] = {lo[0] + (x + 1) * tcs, hi[1], lo[2] + (y + 1) * tcs};
            unsigned char* datos = nullptr;
            int tam = 0;
            if (!baldosa(ctx, cfg, verts, indices, trozos, x, y, bmin, bmax, &datos, &tam)) continue;
            if (dtStatusFailed(nav->addTile(datos, tam, DT_TILE_FREE_DATA, 0, nullptr))) dtFree(datos);
        }
    }
    return nav;
}

/** exportNavMesh. Con `salida` nula devuelve solo el tamaño. */
size_t cr_malla_exportar(const dtNavMesh* nav, unsigned char* salida) {
    Cabecera cab;
    memset(&cab, 0, sizeof(cab));
    cab.magic = NAVMESHSET_MAGIC;
    cab.version = NAVMESHSET_VERSION;
    memcpy(&cab.params, nav->getParams(), sizeof(dtNavMeshParams));
    size_t en = sizeof(cab);
    for (int i = 0; i < nav->getMaxTiles(); i++) {
        const dtMeshTile* t = nav->getTile(i);
        if (!t || !t->header || !t->dataSize) continue;
        cab.numTiles++;
        const CabeceraBaldosa cb = {nav->getTileRef(t), t->dataSize};
        if (salida) {
            memcpy(salida + en, &cb, sizeof(cb));
            memcpy(salida + en + sizeof(cb), t->data, t->dataSize);
        }
        en += sizeof(cb) + t->dataSize;
    }
    if (salida) memcpy(salida, &cab, sizeof(cab));
    return en;
}

/** importNavMesh. Null si los bytes no son una malla completa. */
dtNavMesh* cr_malla_importar(const unsigned char* bytes, size_t tam) {
    Cabecera cab;
    if (tam < sizeof(cab)) return nullptr;
    memcpy(&cab, bytes, sizeof(cab));
    if (cab.magic != NAVMESHSET_MAGIC || cab.version != NAVMESHSET_VERSION) return nullptr;
    dtNavMesh* nav = dtAllocNavMesh();
    bool bien = !dtStatusFailed(nav->init(&cab.params));
    size_t en = sizeof(cab);
    for (int i = 0; bien && i < cab.numTiles; i++) {
        CabeceraBaldosa cb;
        bien = tam - en >= sizeof(cb);
        if (!bien) break;
        memcpy(&cb, bytes + en, sizeof(cb));
        en += sizeof(cb);
        bien = cb.dataSize > 0 && tam - en >= (size_t)cb.dataSize;
        if (!bien) break;
        unsigned char* datos = (unsigned char*)dtAlloc(cb.dataSize, DT_ALLOC_PERM);
        memcpy(datos, bytes + en, cb.dataSize);
        en += cb.dataSize;
        bien = !dtStatusFailed(nav->addTile(datos, cb.dataSize, DT_TILE_FREE_DATA, cb.tileRef, nullptr));
        if (!bien) dtFree(datos);
    }
    if (bien) return nav;
    dtFreeNavMesh(nav);
    return nullptr;
}

void cr_malla_soltar(dtNavMesh* nav) { dtFreeNavMesh(nav); }

/** new NavMeshQuery(navMesh) */
Consulta* cr_consulta_crear(const dtNavMesh* nav) {
    dtNavMeshQuery* q = dtAllocNavMeshQuery();
    if (dtStatusFailed(q->init(nav, 2048))) {
        dtFreeNavMeshQuery(q);
        return nullptr;
    }
    return new Consulta{q, dtQueryFilter()};
}

void cr_consulta_soltar(Consulta* c) {
    dtFreeNavMeshQuery(c->query);
    delete c;
}

/** computeNavPath (computePath con maxPathPolys 512): cuántas esquinas, o −1 si no hay ruta. `esquinas`: 256 × 3. */
int cr_consulta_ruta(Consulta* c, const float* desde, const float* hasta, float* esquinas) {
    const int MAX_POLIS = 512;
    const int MAX_ESQUINAS = 256;
    dtPolyRef a = 0, b = 0;
    float cerca[3];
    if (dtStatusFailed(c->query->findNearestPoly(desde, CAJA, &c->filtro, &a, cerca))) return -1;
    if (dtStatusFailed(c->query->findNearestPoly(hasta, CAJA, &c->filtro, &b, cerca))) return -1;
    dtPolyRef polis[MAX_POLIS];
    int n = 0;
    if (dtStatusFailed(c->query->findPath(a, b, desde, hasta, &c->filtro, polis, &n, MAX_POLIS)) || n <= 0) return -1;
    float fin[3];
    dtVcopy(fin, hasta);
    if (polis[n - 1] != b) {
        bool encima = false;
        if (dtStatusFailed(c->query->closestPointOnPoly(polis[n - 1], hasta, fin, &encima))) return -1;
    }
    unsigned char banderas[MAX_ESQUINAS];
    dtPolyRef refs[MAX_ESQUINAS];
    int cuantas = 0;
    if (dtStatusFailed(c->query->findStraightPath(desde, fin, polis, n, esquinas, banderas, refs, &cuantas, MAX_ESQUINAS, 0))) return -1;
    return cuantas > 0 ? cuantas : -1;
}

/** new Crowd(navMesh, { maxAgents, maxAgentRadius }) */
Multitud* cr_multitud_crear(dtNavMesh* nav, int agentes, float radio) {
    dtCrowd* crowd = dtAllocCrowd();
    if (!crowd->init(agentes, radio, nav)) {
        dtFreeCrowd(crowd);
        return nullptr;
    }
    return new Multitud{crowd, dtQueryFilter()};
}

void cr_multitud_soltar(Multitud* m) {
    dtFreeCrowd(m->crowd);
    delete m;
}

/** crowd.addAgent con los AGENT_PARAMS de server/nav/botCrowd.js: su índice, o −1 si no caben más. */
int cr_multitud_agregar(Multitud* m, const float* pos, float velocidad) {
    dtCrowdAgentParams p;
    memset(&p, 0, sizeof(p));
    p.radius = 0.38f;
    p.height = 1.8f;
    p.maxAcceleration = 30;
    p.maxSpeed = velocidad;
    p.collisionQueryRange = 3;
    p.pathOptimizationRange = 12;
    p.separationWeight = 2;
    p.updateFlags = 7;
    return m->crowd->addAgent(pos, &p);
}

void cr_multitud_quitar(Multitud* m, int i) { m->crowd->removeAgent(i); }

/** agent.requestMoveTarget */
bool cr_multitud_objetivo(Multitud* m, int i, const float* pos) {
    dtPolyRef ref = 0;
    float cerca[3] = {0, 0, 0};
    m->crowd->getNavMeshQuery()->findNearestPoly(pos, CAJA, &m->filtro, &ref, cerca);
    return m->crowd->requestMoveTarget(i, ref, cerca);
}

/** agent.updateParameters({ maxSpeed }) */
void cr_multitud_velocidad(Multitud* m, int i, float velocidad) {
    dtCrowdAgentParams p = m->crowd->getAgent(i)->params;
    p.maxSpeed = velocidad;
    m->crowd->updateAgentParameters(i, &p);
}

/** agent.teleport (CrowdUtils::agentTeleport) */
void cr_multitud_teletransportar(Multitud* m, int i, const float* destino) {
    dtPolyRef ref = 0;
    m->crowd->getNavMeshQuery()->findNearestPoly(destino, CAJA, &m->filtro, &ref, nullptr);
    dtCrowdAgent* ag = m->crowd->getEditableAgent(i);
    ag->corridor.reset(ref, destino);
    ag->boundary.reset();
    ag->partial = false;
    ag->topologyOptTime = 0;
    ag->targetReplanTime = 0;
    ag->nneis = 0;
    dtVset(ag->dvel, 0, 0, 0);
    dtVset(ag->nvel, 0, 0, 0);
    dtVset(ag->vel, 0, 0, 0);
    dtVcopy(ag->npos, destino);
    ag->desiredSpeed = 0;
    ag->state = ref ? DT_CROWDAGENT_STATE_WALKING : DT_CROWDAGENT_STATE_INVALID;
    ag->targetState = DT_CROWDAGENT_TARGET_NONE;
}

void cr_multitud_avanzar(Multitud* m, float dt) { m->crowd->update(dt, nullptr); }

void cr_multitud_leer(const Multitud* m, int i, CrAgente* salida) {
    const dtCrowdAgent* ag = m->crowd->getAgent(i);
    salida->activo = ag->active ? 1 : 0;
    salida->estado = ag->state;
    salida->objetivo = ag->targetState;
    salida->relleno = 0;
    dtVcopy(salida->pos, ag->npos);
    dtVcopy(salida->vel, ag->vel);
}

}  // extern "C"
