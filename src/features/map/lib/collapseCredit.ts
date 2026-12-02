import type * as maplibregl from 'maplibre-gl';

/**
 * MapLibre opens its compact credit as a bubble over the map until the first drag. On the plain maps
 * (Plan a route, the track editor) it starts as the small (i) instead, opening on a tap (the art bible).
 */
export function collapseCredit(map: maplibregl.Map): void {
  const shut = () => {
    const el = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
    el?.classList.remove('maplibregl-compact-show');
    el?.removeAttribute('open');
  };
  shut();
  map.once('load', shut);
}
