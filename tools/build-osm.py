"""Convierte dos respuestas de Overpass (tools/osm/*.overpassql) en las capas locales.

Uso: python -I tools/build-osm.py <calles.json> <utiles.json>
Los datos son © OpenStreetMap contributors, ODbL.
"""
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'web' / 'data'
SOUTH, WEST, NORTH, EAST = -34.6170, -58.4270, -34.5770, -58.3900
SCALE = 100000
AVENUES = {'primary', 'secondary', 'primary_link', 'secondary_link'}


def metres(a, b):
    x = (b[1] - a[1]) * 111320 * math.cos(math.radians((a[0] + b[0]) / 2))
    y = (b[0] - a[0]) * 110540
    return math.hypot(x, y)


def simplify(line, tolerance):
    if len(line) < 3:
        return line
    a, b = line[0], line[-1]
    k = math.cos(math.radians(a[0]))
    bx, by = (b[1] - a[1]) * k, b[0] - a[0]
    span = bx * bx + by * by
    worst, index = 0, 0
    for i in range(1, len(line) - 1):
        px, py = (line[i][1] - a[1]) * k, line[i][0] - a[0]
        t = max(0, min(1, (px * bx + py * by) / span)) if span else 0
        d = math.hypot(px - t * bx, py - t * by) * 110540
        if d > worst:
            worst, index = d, i
    if worst <= tolerance:
        return [a, b]
    return simplify(line[:index + 1], tolerance)[:-1] + simplify(line[index:], tolerance)


def walkable(tags):
    if tags.get('foot') == 'no' or tags.get('access') in ('private', 'no') or tags.get('area') == 'yes':
        return False
    return not (tags.get('tunnel') == 'yes' and tags.get('foot') != 'yes')


def streets(source):
    raw = json.loads(Path(source).read_text(encoding='utf-8'))
    nodes = {e['id']: (e['lat'], e['lon']) for e in raw['elements'] if e['type'] == 'node'}
    ways = [e for e in raw['elements'] if e['type'] == 'way' and walkable(e.get('tags', {}))]
    uses = Counter()
    for way in ways:
        uses.update(way['nodes'])
        uses.update((way['nodes'][0], way['nodes'][-1]))
    pieces = []
    for way in ways:
        tags = way['tags']
        start = 0
        for i in range(1, len(way['nodes'])):
            if uses[way['nodes'][i]] > 1 or i == len(way['nodes']) - 1:
                part = way['nodes'][start:i + 1]
                start = i
                if part[0] != part[-1]:
                    pieces.append((part[0], part[-1], [nodes[n] for n in part], tags.get('name', ''),
                                   1 if tags.get('highway') in AVENUES else 0))
    # Sólo la red conectada principal: un tramo aislado no sirve para caminar hasta ningún lado.
    links = defaultdict(list)
    for a, b, *_ in pieces:
        links[a].append(b)
        links[b].append(a)
    seen, largest = set(), set()
    for node in links:
        if node in seen:
            continue
        group, stack = {node}, [node]
        while stack:
            for other in links[stack.pop()]:
                if other not in group:
                    group.add(other)
                    stack.append(other)
        seen |= group
        if len(group) > len(largest):
            largest = group
    pieces = [p for p in pieces if p[0] in largest]
    names = sorted({p[3] for p in pieces})
    index, coords, edges = {}, [], []
    fixed = lambda p: (round((p[0] - SOUTH) * SCALE), round((p[1] - WEST) * SCALE))

    def node_id(osm):
        if osm not in index:
            index[osm] = len(index)
            coords.extend(fixed(nodes[osm]))
        return index[osm]

    for a, b, line, name, avenue in pieces:
        shape = [value for p in simplify(line, 5)[1:-1] for value in fixed(p)]
        edge = [node_id(a), node_id(b), names.index(name), avenue]
        edges.append(edge + [shape] if shape else edge)
    return {'version': 1, 'source': 'OpenStreetMap contributors · ODbL', 'date': raw['osm3s']['timestamp_osm_base'][:10],
            'bbox': [SOUTH, WEST, NORTH, EAST], 'scale': SCALE, 'names': names, 'nodes': coords, 'edges': edges}


KINDS = {'supermarket': 'super', 'kiosk': 'kiosco', 'convenience': 'almacen', 'grocery': 'almacen', 'general': 'almacen',
         'bakery': 'panaderia', 'pastry': 'panaderia', 'pharmacy': 'farmacia', 'toilets': 'bano',
         'drinking_water': 'agua', 'park': 'plaza'}


def shops(source):
    raw = json.loads(Path(source).read_text(encoding='utf-8'))
    rows = []
    for element in raw['elements']:
        tags = element.get('tags', {})
        kind = KINDS.get(tags.get('shop') or tags.get('amenity') or tags.get('leisure'))
        place = element.get('center', element)
        if not kind or tags.get('access') in ('private', 'no', 'customers') or tags.get('disused') == 'yes':
            continue
        street = ' '.join(filter(None, (tags.get('addr:street'), tags.get('addr:housenumber'))))
        extra = 'Tren: puede requerir pasar molinetes.' if kind == 'bano' and tags.get('operator') == 'Trenes Argentinos' else ''
        if kind == 'bano' and tags.get('fee') == 'yes':
            extra = 'Con cargo.'
        row = [kind, round((place['lat'] - SOUTH) * SCALE), round((place['lon'] - WEST) * SCALE),
               element['type'][0] + str(element['id']), tags.get('name', '') if kind != 'agua' else '',
               tags.get('opening_hours', ''), street, extra]
        while row[-1] == '':
            row.pop()
        rows.append(row)
    rows.sort(key=lambda r: (r[0], r[1], r[2]))
    return {'version': 1, 'source': 'OpenStreetMap contributors · ODbL', 'date': raw['osm3s']['timestamp_osm_base'][:10],
            'bbox': [SOUTH, WEST, NORTH, EAST], 'scale': SCALE,
            'fields': ['kind', 'lat', 'lng', 'osm', 'name', 'opening_hours', 'address', 'note'], 'rows': rows}


def write(name, value):
    target = DATA / name
    target.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8', newline='\n')
    print(name, target.stat().st_size)


if __name__ == '__main__':
    graph = streets(sys.argv[1])
    useful = shops(sys.argv[2])
    write('calles.json', graph)
    write('utiles.json', useful)
    print(len(graph['nodes']) // 2, 'esquinas', len(graph['edges']), 'tramos', len(graph['names']), 'calles')
    print(Counter(r[0] for r in useful['rows']))
