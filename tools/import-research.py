"""Build the public catalog from extracted phase 1/1B research; never copy reports."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil
from urllib.parse import urlsplit

PHASE_DAY = "2026-12-05"
WEB = Path(__file__).resolve().parents[1] / "web"
COMMERCIAL_ALIASES = {
    "place.commercial.heladeria-Buffala-Av-Pueyrredon-2100": "place.buffala",
    "place.commercial.heladeria-Cadore-Av-Corrientes-1695": "place.cadore",
    "place.commercial.picada-Reale-Productos-Gourmet-Av-Pueyrredon-2054": "place.reale-gourmet",
    "place.commercial.libreria-La-Libre-Chacabuco-917": "place.la-libre",
}
CATEGORY_LABELS = {
    "heladeria": ["heladería", "helado", "gastronomía"],
    "libreria": ["librería", "libros"],
    "picada": ["fiambrería", "quesería", "gastronomía"],
    "juegos": ["espacio lúdico"],
    "cultural venue": ["espacio cultural"],
}
COMMERCIAL_COPY = {
    "heladeria": "Heladería incluida en el directorio consultado.",
    "libreria": "Librería incluida en el repertorio consultado.",
    "picada": "Fiambrería o quesería candidata para armar una picada.",
    "juegos": "Espacio o tienda de juegos. Consultá si ofrece mesas, reserva o acceso en el día.",
}
COMMERCIAL_URLS = {
    "place.buffala": ["https://buffala.com/"],
    "place.reale-gourmet": ["https://www.reale-gourmet.com/servicios"],
    "place.commercial.heladeria-Gaviota-Helados-Beruti-3336": ["https://bot.saltargentina.ar/lugar/gaviota-helados-usyeg/"],
    "place.commercial.heladeria-La-Flor-de-Almagro-Av-Estado-de-Israel-4727": ["https://laflordealmagro.com.ar/"],
    "place.commercial.play-Geek-Out-Club": ["https://geekout.ar/producto/jornada-de-juego/"],
}
ORIGINAL_OPTIONS = [
    ("place.museo-perlotti", "Museo de Esculturas Luis Perlotti", "Pujol 644", "Caballito", "La antigua casa-taller del escultor reúne su obra y otras miradas sobre la escultura.", ["museo", "arte", "escultura"], "https://buenosaires.gob.ar/gcaba_historico/museoluisperlotti/elmuseo/historia"),
    ("place.museo-arte-decorativo", "Museo Nacional de Arte Decorativo", "Av. del Libertador 1902", "Palermo", "El Palacio Errázuriz Alvear permite leer el mobiliario, la decoración y el jardín como parte de la arquitectura.", ["museo", "arte", "arquitectura"], "https://www.argentina.gob.ar/node/454747"),
    ("place.casa-yrurtia", "Museo Casa de Yrurtia", "O’Higgins 2390", "Belgrano", "Una casa de artistas vinculada con la obra del escultor Rogelio Yrurtia y de la pintora Lía Correa Morales.", ["museo", "arte", "escultura"], "https://www.argentina.gob.ar/cultura/museos-institutos/museos"),
    ("place.centro-cultural-borges", "Centro Cultural Borges", "Viamonte 525", "San Nicolás", "Exposiciones y actividades en las galerías del centro. Consultá la programación antes de ir.", ["arte", "espacio cultural"], "https://centroculturalborges.gob.ar/"),
    ("place.palacio-libertad", "Palacio Libertad", "Sarmiento 151", "San Nicolás", "Edificio histórico con salas, muestras y conciertos. La programación se consulta por separado.", ["arte", "arquitectura", "espacio cultural"], "https://palaciolibertad.gob.ar/el-centro-cultural/"),
]
EVENT_URLS = {
    "goya-bellas-artes": ["https://www.bellasartes.gob.ar/agenda/visita-goya_1/", "https://bellasartes.gob.ar/agenda/2026/12/5/"],
    "viva-frida-museo": ["https://malba.org.ar/evento/viva-frida/", "https://malba.org.ar/visitar/"],
    "frida-film-malba": ["https://malba.org.ar/evento/frida/", "https://malba.org.ar/wp-content/uploads/2026/12/malba-cine-2026-12.pdf"],
    "bienvenidos-bellas-artes": ["https://bellasartes.gob.ar/agenda/2026/12/5/"],
    "ciudad-joven": ["https://turismo.buenosaires.gob.ar/es/article/festival-ciudad-joven-ba-0?QHS2026="],
    "museo-subte": ["https://buenosaires.gob.ar/noticias/en-diciembre-el-museo-del-subte-abre-sus-puertas-con-jornadas-especiales"],
    "la-libre-feria": ["https://agendaleh.ar/actividad/feria-de-libros-usados-en-la-calle/", "https://www.arteconectados.com/en-cartel/feria-de-libros-usados-en-la-libre"],
    "lutheria-usina": ["https://usinadelarte.ar/actividad/lutheria-en-buenos-aires-25o-edicion-en-la-usina-del-arte/"],
    "frida-colors-family": ["https://bellasartes.gob.ar/agenda/2026/12/5/"],
    "el-fantasma-malba": ["https://malba.org.ar/wp-content/uploads/2026/12/malba-cine-2026-12.pdf"],
    "biarritz-lugones": ["https://complejoteatral.gob.ar/produccion/semana-del-festival-de-biarritz-en-buenos-aires/"],
}
VENUES = {
    "Museo Nacional de Bellas Artes": ("place.museo-nacional-bellas-artes", "Recoleta"),
    "MALBA": ("place.malba", "Palermo"),
    "Plaza de las Naciones Unidas": ("place.plaza-naciones-unidas", "Recoleta"),
    "Museo del Subte": ("place.museo-subte-centenera", "Caballito"),
    "La Libre": ("place.la-libre", "San Telmo"),
    "Usina del Arte": ("place.usina-del-arte", "La Boca"),
    "Sala Leopoldo Lugones, Teatro San Martín": ("place.teatro-san-martin", "San Nicolás"),
}
ART_SOURCES = {
    2: ["src-008", "src-012", "src-023"],
    3: ["src-006"],
    4: ["src-004"],
    8: ["src-005"],
    10: ["src-007"],
    12: ["src-003", "src-082"],
    14: ["src-009"],
    18: ["src-022"],
    26: ["src-010", "src-091"],
    28: ["src-023", "src-012"],
}
ASSET_TEXT = {
    "asset.botanical-garden-arcibel-2007": ("La casona de ladrillo del Botánico al final de un sendero", "Jardín Botánico, marzo de 2007.", "Dominio público por voluntad de su autor"),
    "asset.botanical-statue-laura-patino-2017": ("Escultura rodeada de vegetación en el Jardín Botánico", "Escultura del jardín fotografiada en 2017. La obra individual no está identificada.", "CC BY-SA 4.0"),
    "asset.flor-indigena-rios-2010": ("Escultura y vegetación del Jardín Botánico", "Escultura del jardín, 2010. Wikimedia Commons la asocia con Flor Indígena; identificación sin corroboración independiente.", "CC BY-SA 3.0"),
    "asset.botanical-historical-photo-1910": ("Vista de archivo de parterres, árboles y esculturas del Botánico", "Vista publicada en El Jardín botánico de Buenos Aires (1910).", "Sin restricciones de derechos conocidas"),
    "asset.pasaje-carlos-gardel-pia-waugh-2013": ("Edificios del pasaje peatonal Carlos Gardel, en el Abasto", "Pasaje Carlos Gardel, noviembre de 2013.", "CC BY 2.0"),
}
PROMPT_ADDITIONS = [
    ("tunel-vegetal", "Un túnel que aparece al mirar", "Desde un banco o un punto del sendero, buscá ramas que parezcan dibujar una bóveda. Corréte apenas: ¿la forma gana profundidad o se desarma? Comparen dos puntos y observen qué depende de la luz, la distancia y el ángulo de la mirada. La ubicación del banco y las especies no están verificadas.", ["observación", "formas", "paisaje", "botánico"]),
    ("misma-esquina-tres-autores", "La misma esquina, tres autores", "Elegí una esquina. Buscá una huella de su uso anterior, distinguí dos capas visibles y preguntate quién la usa hoy. Intercambien qué detalle hizo cambiar cada lectura.", ["historia", "observación", "perspectiva"]),
    ("minuto-sin-buscar", "Un minuto sin buscar", "Elegí un rumbo por un color, un sonido o una sombra. Caminá hasta el próximo cruce seguro y contá qué cambió cuando seguiste esa señal.", ["sensorial", "observación"]),
    ("mapa-no-nombra", "Lo que el mapa no nombra", "Observá un borde, un umbral o un pequeño pasaje. ¿Qué nombre le pondrías antes de mirar cómo figura en el mapa?", ["arquitectura", "percepción"]),
    ("futuro-cinco-minutos", "Futuro de cinco minutos", "Si algo cierra pronto, imaginá una visita que quepa en cinco minutos. Prepará una segunda idea que sirva aunque llegues tarde.", ["tiempo", "creatividad"]),
    ("turno-mirada", "Turno de mirada", "Una persona mira hacia arriba y abajo. La otra observa a nivel de la calle. Intercambien un detalle que pasó inadvertido para la otra.", ["observación", "perspectiva"]),
    ("postal-sin-foto", "Postal sin foto", "Elegí una frase, un sonido o un gesto que pueda llevarse el recuerdo del lugar. Contáselo a quien camina con vos.", ["sensorial", "fotografía", "narrativa"]),
    ("pausa-excusa", "Pausa con excusa", "Buscá un asiento o un lugar a la sombra. Elegí una pregunta que sólo podrías hacer desde ese lugar.", ["sensorial", "observación"]),
    ("ruta-con-margen", "Ruta con margen", "En un punto de decisión, comparen la ruta directa con un rodeo breve y un rumbo guiado por un color o sonido. Pónganse un punto de retorno y elijan en el momento.", ["sensorial", "perspectiva"]),
]
PRIVATE = re.compile(r"venezuela al 2500|[A-Z]:\\\\Users\\\\|sandbox:/|file://", re.IGNORECASE)


def read(directory, name):
    return json.loads((directory / "data" / f"{name}.json").read_text(encoding="utf-8"))


def entries(values):
    return {item["id"]: item for item in values}


def distinct(*sequences):
    return list(dict.fromkeys(value for sequence in sequences for value in sequence))


def allowed_url(value):
    if not isinstance(value, str) or not value.startswith("https://"):
        return False
    parts = urlsplit(value)
    return bool(parts.hostname) and not parts.username and not parts.password


def public_sources(original, expanded):
    sources = {}
    for directory in (original, expanded):
        for item in read(directory, "sources"):
            if allowed_url(item.get("url")):
                sources[item["id"]] = {key: item.get(key) for key in ("id", "title", "url", "source_type", "accessed")}
    return sources


def source_id(sources, url, title, source_type="linked-reference"):
    existing = next((item["id"] for item in sources.values() if item["url"] == url), None)
    if existing:
        return existing
    if not allowed_url(url):
        raise ValueError(f"Invalid source URL: {url}")
    sid = f"src-public-{sha256(url.encode()).hexdigest()[:12]}"
    sources[sid] = {"id": sid, "title": title, "url": url, "source_type": source_type}
    return sid


def attach_sources(record, sources, urls=()):
    urls = distinct((url for url in record.get("source_urls", ()) if allowed_url(url)), urls)
    referenced = [id for id in record.get("source_ids", ()) if id in sources]
    original_reports = [id for id in record.get("source_ids", ()) if id not in sources]
    if original_reports:
        record["research_source_ids"] = original_reports
    own = [source_id(sources, url, f"Referencia de {record['title']}") for url in urls]
    if own or referenced or urls or original_reports:
        record.update(source_ids=distinct(own, referenced), source_urls=urls)


def merge_place(preferred, supplement):
    for key, value in supplement.items():
        if key in {"source_ids", "source_urls", "categories", "missing_information"}:
            preferred[key] = distinct(preferred.get(key, ()), value)
        elif key not in {"id", "status"} and preferred.get(key) in (None, "", [], "UNKNOWN"):
            preferred[key] = value


def assign_commercial_sources(record, sources):
    urls = list(COMMERCIAL_URLS.get(record["id"], ()))
    name = record["title"].lower()
    if name.startswith("vanshelato"):
        urls.append("https://www.vanshelato.com.ar/")
    if name == "panna":
        urls.append("https://www.pannahelados.com.ar/")
    urls.extend(item["url"] for item in record.get("evidence", ()) if allowed_url(item.get("url")))
    attach_sources(record, sources, urls)


def assign_time_windows(place):
    id = place["id"]
    reported = place.get("opening_hours") or {}
    if id == "place.jardin-botanico":
        place["opening_windows"] = [{"days": [6], "open": "09:30", "close": "19:00", "last_entry": "18:30", "valid_on": PHASE_DAY, "certainty": "published"}]
        place["hours_note"] = "Sábado 5 de diciembre, 9:30–19:00. Último ingreso 18:30. Puede cerrar por lluvia o viento fuerte."
        return
    if id == "place.buffala":
        reported = {"saturday": "11:00–02:00", "basis": "Directorio de AFADHYA"}
    if id == "place.la-libre":
        reported = {"saturday": "14:00–19:00", "basis": "Sitio del establecimiento"}
    if id == "place.xul-solar":
        reported = {"saturday": "12:00–19:00", "basis": "Horario habitual de la Fundación"}
    if not isinstance(reported, dict) or not reported.get("saturday"):
        return
    partial = id == "place.buffala"
    times = re.findall(r"(\d{2}:\d{2})\s*[–-]\s*(\d{2}:\d{2})", reported["saturday"])
    place["opening_windows"] = [
        {"days": [6], "open": start, "close": end, "valid_on": PHASE_DAY, "certainty": "partial" if partial else "published"}
        for start, end in times
    ]
    if id == "place.xul-solar" and place["opening_windows"]:
        place["opening_windows"][0]["last_entry"] = "18:30"
    suffix = "Fuente sectorial. Confirmá con el local." if partial else "Horario publicado. Confirmá antes de ir."
    place["hours_note"] = f"Sábado {reported['saturday']}. {suffix}"


def curated_places(original, expanded, sources):
    places = entries(read(expanded, "places"))
    for directory, name in ((expanded, "urban_places"), (original, "places")):
        for record in read(directory, name):
            merge_place(places.setdefault(record["id"], record.copy()), record)
    for candidate in read(expanded, "commercial_places"):
        id = candidate["id"]
        canonical = COMMERCIAL_ALIASES.get(id, id)
        place = places.setdefault(canonical, candidate.copy())
        merge_place(place, candidate)
        place["commercial_candidate_ids"] = [id]
        if id != canonical:
            place["alias_ids"] = [id]
        place["visit_availability"] = "UNKNOWN"
        if place["summary"] == "Address from cited list; verify before recommending.":
            place["summary"] = COMMERCIAL_COPY[place["categories"][0]]
        assign_commercial_sources(place, sources)

    tree = places["place.el-arbol-parque-thays"]
    previous = places.pop("place.arbol-basterretxea")
    merge_place(tree, previous)
    tree.update(alias_ids=[previous["id"]], title=previous["title"],
                summary="Escultura de hierro donada por la comunidad vasca. Compará su silueta con las formas vegetales que la rodean.",
                missing_information=["Estado y acceso el día de la visita."])
    attach_sources(tree, sources, ["https://www.buenosaires.gob.ar/areas/cultura/cpphc/archivos/libros/monumentos.pdf#page=52"])

    for id, title, address, neighborhood, summary, categories, url in ORIGINAL_OPTIONS:
        if id in places:
            continue
        places[id] = {"id": id, "type": "place", "title": title, "address": address, "neighborhood": neighborhood,
                      "summary": summary, "categories": categories, "coordinates": None, "availability": "UNKNOWN",
                      "status": "PARTIAL", "missing_information": ["Agenda y disponibilidad del día"], "source_urls": [url]}

    plaza = places["place.plaza-primero-de-mayo"]
    plaza["summary"] = "Plaza de Balvanera y referencia pública para empezar a explorar la ciudad."
    plaza["missing_information"] = ["Estado de obras y mobiliario el día de la visita."]
    for place_id, references in {
        "place.plaza-primero-de-mayo": ["src-015"],
        "place.pasaje-zelaya": ["src-ref-dc29d7d029f0"],
        "place.pasaje-carlos-gardel": ["src-ref-dc29d7d029f0"],
        "place.xul-solar": ["src-100"],
    }.items():
        places[place_id]["source_ids"] = distinct(references, places[place_id].get("source_ids", ()))
    places["place.xul-solar"]["alias_ids"] = ["place.museo-xul-solar"]
    garden = places["place.jardin-botanico"]
    garden["summary"] = "El jardín de Carlos Thays reúne diseño de paisaje, colecciones vivas y un museo de esculturas al aire libre."
    garden["source_ids"] = distinct(["src-020", "src-082"], garden.get("source_ids", ()))
    garden["price"] = "Entrada gratuita"
    neighborhoods = {"Abasto", "Almagro", "Balvanera", "Belgrano", "Caballito", "Colegiales", "Palermo", "Recoleta", "Retiro", "San Nicolás", "San Telmo", "Villa Crespo"}
    for place in places.values():
        categories = place.get("categories", [])
        if not place.get("neighborhood"):
            place["neighborhood"] = next((b for b in categories if b in neighborhoods), None)
        place["categories"] = distinct(categories, (tag for category in categories for tag in CATEGORY_LABELS.get(category, ())))
        place.setdefault("coordinates", None)
        if place["coordinates"]:
            place["missing_information"] = [item for item in place.get("missing_information", ()) if item != "verified coordinates and method"]
        assign_time_windows(place)
        attach_sources(place, sources)
    return list(places.values())


def curated_events(original, expanded, sources, places):
    events = entries(read(original, "events")) | entries(read(expanded, "events"))
    for event in events.values():
        short = event["id"].removeprefix("event.").removesuffix("-20261205")
        attach_sources(event, sources, EVENT_URLS.get(short, ()))
        event["schedule_status"] = event["status"]
        event["visit_availability"] = "UNKNOWN"
        event["categories"] = ["agenda cultural", "cine" if short in {"frida-film-malba", "el-fantasma-malba", "biarritz-lugones"} else "arte"]
        if venue := VENUES.get(event["venue"]):
            place_id, neighborhood = venue
            place = places[place_id]
            event.update(venue_id=place_id, neighborhood=neighborhood)
            if not place.get("address") and event.get("address"):
                place["address"] = event["address"]
            if not place.get("neighborhood"):
                place["neighborhood"] = neighborhood
        if short == "la-libre-feria":
            event["categories"].append("libros")
            event["program"] = [{"time": "18:00", "title": "Presentación"}, {"time": "19:30", "title": "Música"}]
        if short == "biarritz-lugones":
            event["original_end_time"] = event.pop("end_time")
            event["start_times"] = ["17:00", "20:00"]
            event["reservation"] = "Entradas gratuitas en boletería desde dos horas antes de cada función, sujetas a cupo."
            event["program"] = [{"time": "17:00", "title": "Los arcos dorados de Olinda + Llamarse Olimpia"},
                                {"time": "20:00", "title": "Para los contrincantes + Chicas tristes"}]
        if short == "goya-bellas-artes":
            event["arrival_buffer_minutes"] = 15
        if short == "frida-film-malba":
            event["duration_minutes"] = 123
            event["end_time"] = "22:03"
        if short == "museo-subte":
            event["program"] = [{"time": "19:00", "title": "Construcción del primer subte porteño (1911–1913)"}]
    return list(events.values())


def curated_objects(expanded, sources):
    inventory = read(expanded, "botanical_artworks")
    listings = entries(inventory["objects"])
    details = entries(read(expanded, "objects"))
    objects = []
    for id, listing in listings.items():
        item = {**listing, **details[id], "coordinates": None, "categories": ["arte", "escultura", "botánico"]}
        position = int(re.search(r"\d+", item["catalog_position"])[0])
        item["catalog_status"] = listing["status"]
        item["location_note"] = "En el catálogo del Botánico. Ubicación interna y exhibición actual sin verificar."
        item["summary"] = item.get("description", f"Obra del catálogo de arte del Botánico, posición {item['catalog_position']}.")
        item["source_ids"] = distinct(ART_SOURCES.get(position, ()), ["src-021"], item.get("source_ids", ()))
        descriptions = {
            2: ("La nota de restauración de 2021 ubica la obra a resguardo en la Casona. Su ubicación actual no está verificada.", "¿Qué cambia en una figura asociada al agua cuando se la lleva a un interior?"),
            3: (None, "Mirá cómo las dos figuras se protegen del frío sin mirar sus caras. ¿Qué dicen las manos y la postura?"),
            8: (None, "¿En qué detalle te fijarías para distinguir entre un original y una copia?"),
            10: (None, "¿Qué huellas de un original puede conservar una reproducción en otro material?"),
            12: (None, "Buscá la forma de un instrumento. ¿Qué función conserva una columna cuando deja de medir?"),
            14: (None, "Recorré el grupo con la vista desde un solo lado. Cambiá de posición y observá a quién le da protagonismo la composición."),
            18: (None, "Elegí una escultura del ciclo y describí su ritmo usando sólo verbos."),
            26: (None, "Buscá una tensión entre dos figuras. ¿El grupo parece celebrarla o cuestionarla?"),
            28: ("La Ciudad la distinguió de Ondina y la registró en la Fuente de la Primavera. Ubicación actual sin verificar.", "¿El nombre de una obra cambia lo que esperás ver en ella?"),
        }
        location, observation = descriptions.get(position, (None, "Buscá un detalle que pierda protagonismo si mirás la pieza de frente. Compará las dos perspectivas."))
        if location:
            item["location_note"] = location
        item["observation_question"] = observation
        attach_sources(item, sources)
        objects.append(item)
    return objects


def curated_assets(expanded):
    media = WEB / "media"
    media.mkdir(parents=True, exist_ok=True)
    assets = []
    for item in read(expanded, "assets"):
        if item.get("reuse_status") != "CONFIRMED" or item["id"] not in ASSET_TEXT:
            continue
        mobile = item["mobile_variant"]
        original = (expanded / mobile["file"]).resolve()
        if not original.is_relative_to((expanded / "assets" / "mobile").resolve()) or original.suffix != ".webp":
            raise ValueError(f"Asset outside the mobile folder: {item['id']}")
        width, height = map(int, mobile["dimensions"].split("x"))
        alt, caption, license = ASSET_TEXT[item["id"]]
        shutil.copyfile(original, media / original.name)
        asset = {key: item[key] for key in ("id", "type", "title", "creator", "file_url", "source_page", "license_id", "license_url", "credit_line", "verified_at", "reuse_status")}
        asset.update(local_path=f"media/{original.name}", source_url=item["source_page"], width=width, height=height,
                     bytes=original.stat().st_size, alt=alt, caption=caption, license=license, modification="Redimensionada y convertida a WebP.",
                     related_ids=item["entity_ids"], entity_ids=item["entity_ids"])
        asset["association_status"] = "PARTIAL" if item["id"] == "asset.flor-indigena-rios-2010" else "CONFIRMED"
        assets.append(asset)
    return assets


def botanical_perspectives():
    def section(title, text, related_ids=(), asset_ids=()):
        return {"title": title, "text": text, "related_ids": list(related_ids), "asset_ids": list(asset_ids)}
    perspectives = [
        ("construido", "El jardín construido", "Casona, invernáculos y maneras de ordenar el paisaje.", [
            section("El edificio que llegó primero", "La casona de ladrillo fue proyectada por Jordán Wysocki y terminada en 1881. Carlos Thays presentó el proyecto del jardín en 1892. Abrió al público el 7 de septiembre de 1898.", ("story-true-01", "story-true-02", "story-true-03"), ("asset.botanical-historical-photo-1910",)),
            section("Dos geometrías", "El eje desde Plaza Italia, los estanques y los parterres dejan ver recursos de composición francesa y senderos de trazado pintoresco inglés. Compará dónde domina una línea y dónde el camino parece seguir a las plantas.", ("prompt.thays-gaze", "prompt.natural-architecture"), ("asset.botanical-garden-arcibel-2007",)),
        ], ["src-082", "src-011"]),
        ("artistico", "El jardín artístico", "Qué se conserva cuando una obra cambia de lugar o de materia.", [
            section("Un inventario con pliegues", "El catálogo público enumera 28 posiciones. Tres lugares de la numeración corresponden a la serie inspirada en la Sexta Sinfonía de Beethoven. Traslados, reparaciones y reposiciones explican por qué el inventario no confirma la ubicación actual de cada pieza.", ("JB-ART-018", "JB-ART-002", "JB-ART-028"), ("asset.botanical-statue-laura-patino-2017",)),
            section("La copia también cambia", "Una copia de L’Aquaiolo ocupa un sitio anterior de la pieza. La figura actual de Mercurio se hizo en resina después de perderse la anterior. Mirá las marcas del material y preguntate cuál es la historia que conserva cada reposición.", ("JB-ART-008", "JB-ART-010", "prompt.restorer")),
        ], ["src-021", "src-022", "src-012", "src-005", "src-007"]),
        ("vivo", "El jardín vivo", "Plantas, relaciones y señales de la estación.", [
            section("Colecciones en diálogo", "Áreas de flora argentina conviven con colecciones de bosques templados de cinco continentes. El jardín también reúne grupos que permiten leer formas de adaptación, como cactus, herbáceas y palmeras.", ("prompt.gardener", "prompt.seasonal-structure"), ("asset.botanical-garden-arcibel-2007",)),
            section("La vida alrededor de una planta", "Elegí una planta que puedas mirar desde el sendero. Observá si le llegan insectos o sombra de otras plantas. Compará lo que ves con lo que el cartel cuenta de su origen.", ("prompt.nature-changes-city", "prompt.no-tree-concept")),
        ], ["src-020", "src-013"]),
        ("invisible", "El jardín invisible", "Efectos de la luz, del ángulo y de lo que queda fuera de cuadro.", [
            section("El túnel vegetal", "Buscá una sucesión de ramas que parezca formar arcos desde un sendero o banco. Un paso al costado puede desarmar la ilusión. La ubicación del banco y las especies no están verificadas.", ("prompt.tunel-vegetal", "prompt.mathematician", "prompt.viewpoint-change")),
            section("El jardín que deja huellas", "Elegí una sombra, un reflejo o una hoja movida por el viento. Tratá de mirar el jardín a partir de ese efecto.", ("prompt.photograph-effects", "prompt.reflection-map", "prompt.absent-thing")),
        ], ["src-020"]),
        ("juego", "El jardín como juego", "Museo imaginario, coincidencias y relatos para mirar de a dos.", [
            section("Dejen que una obra elija la ronda", "Elijan una sombra o un gesto de una escultura. Una persona da una pista y la otra intenta encontrar el detalle. Cambien de rol frente a otra obra.", ("game.five-clues", "game.coincidence-collector", "prompt.sculpture-gaze")),
            section("Un museo y sus versiones", "Después de mirar una pieza, prueben imaginar su cartela en el año 2076 o elegir, entre tres relatos, el que se puede respaldar con documentos.", ("game.imaginary-museum", "game.documented-or-fiction", "prompt.fifty-years")),
        ], ["src-021"]),
    ]
    return [
        {"id": f"botanical.{id}", "type": "botanical", "title": title, "summary": summary, "sections": sections,
         "source_ids": source_ids, "related_ids": distinct(*(section["related_ids"] for section in sections)),
         "asset_ids": distinct(*(section["asset_ids"] for section in sections))}
        for id, title, summary, sections, source_ids in perspectives
    ]


def add_relations(relations, objects, botanical, assets):
    def relate(from_id, to_id, relation_type):
        id = f"rel-public:{from_id}:{to_id}"
        relations[id] = {"id": id, "from_id": from_id, "to_id": to_id, "relation_type": relation_type, "status": "PROPOSED"}
    for item in objects:
        relate(item["id"], "prompt.sculpture-gaze", "mirada")
        relate(item["id"], "game.imaginary-museum", "juego")
    for item in botanical:
        relate(item["id"], "place.jardin-botanico", "perspectiva")
        for target in item["related_ids"]:
            relate(item["id"], target, "explorar")
    for asset in assets:
        for id in asset["related_ids"]:
            relate(id, asset["id"], "imagen")


def validate(catalog):
    id_counts = Counter(id for group in catalog.values() for item in group for id in [item["id"], *item.get("alias_ids", [])])
    if duplicates := [id for id, count in id_counts.items() if count > 1]:
        raise ValueError(f"Duplicate IDs: {duplicates}")
    source_ids = {source["id"] for source in catalog["sources"]}
    for group in catalog.values():
        for item in group:
            if unknown := set(item.get("source_ids", ())) - source_ids:
                raise ValueError(f"Unresolved source reference in {item['id']}: {unknown}")
            if PRIVATE.search(json.dumps(item, ensure_ascii=False)):
                raise ValueError(f"Non-public material: {item['id']}")
    for relation in catalog["relations"]:
        missing = {relation["from_id"], relation["to_id"]} - id_counts.keys()
        if any(not id.startswith("route.") for id in missing):
            raise ValueError(f"Unresolved relation: {relation['id']}: {missing}")


def build(original, expanded):
    sources = public_sources(original, expanded)
    places = curated_places(original, expanded, sources)
    catalog = {"places": places, "events": curated_events(original, expanded, sources, entries(places))}
    catalog["objects"] = curated_objects(expanded, sources)
    for name in ("games", "game_content", "prompts", "stories", "relations"):
        # The expanded package takes precedence for identical original IDs.
        catalog[name] = list((entries(read(original, name)) | entries(read(expanded, name))).values())
    for prompt in catalog["prompts"]:
        if prompt["id"] == "prompt.fifty-years":
            prompt["title"] = "Dentro de cincuenta años"
            prompt["text"] = "Dentro de cincuenta años:\n\nAlgo que seguirá existiendo.\nAlgo que probablemente habrá desaparecido.\nAlgo cuya existencia dependa de cómo se lo mire."
    for id, title, text, categories in PROMPT_ADDITIONS:
        prompt = {"id": f"prompt.{id}", "type": "prompt", "title": title, "text": text, "categories": categories, "status": "PROPOSED"}
        if id == "tunel-vegetal":
            prompt.update(coordinates=None, location_status="UNKNOWN", safety="Quedate en los senderos y observá sin tocar las plantas.")
        catalog["prompts"].append(prompt)
    for name in ("games", "game_content", "prompts", "stories"):
        for record in catalog[name]:
            attach_sources(record, sources)
            if record.get("is_fiction") and not record.get("fiction_label"):
                record["fiction_label"] = "Ficción para jugar."
            if record["id"] == "gc-101":
                record["explanation"] = "No hace falta demostrar predicciones."
                record["related_ids"] = ["prompt.fifty-years"]
    catalog["assets"] = curated_assets(expanded)
    catalog["botanical"] = botanical_perspectives()
    catalog["sources"] = list(sources.values())
    quick_looks = {
        "place.casa-calise": "Elegí un relieve de la fachada. ¿Qué cambia cuando lo mirás de costado?",
        "place.hotel-garay": "Buscá un detalle en la parte alta. Comparalo con lo que pasa a nivel de la vereda.",
        "place.el-arbol-parque-thays": "Compará por un momento la silueta del hierro con la de un árbol cercano.",
    }
    for place in catalog["places"]:
        if place["id"] in quick_looks:
            place["quick_observation"] = {"seconds": 30, "prompt": quick_looks[place["id"]]}
    rebuild_relations(catalog)
    validate(catalog)
    return catalog


def rebuild_relations(catalog):
    relations = entries(catalog["relations"])
    add_relations(relations, catalog["objects"], catalog["botanical"], catalog["assets"])
    catalog["relations"] = list(relations.values())


def write_json(destination, value, **formatting):
    destination.write_bytes((json.dumps(value, ensure_ascii=False, **formatting) + "\n").encode("utf-8"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("expanded", type=Path)
    parser.add_argument("--phase1c", type=Path, help="Directory containing the verified Fase 1C patches")
    parser.add_argument("--report", type=Path, default=WEB.parent / "docs" / "phase1c-integration.json")
    args = parser.parse_args()
    catalog = build(args.original, args.expanded)
    if args.phase1c:
        from phase1c import apply
        walking = json.loads((WEB / "data" / "walking.json").read_text(encoding="utf-8"))
        approved = Path(__file__).with_name("phase1c-approved-assets.json")
        report = apply(catalog, args.phase1c, walking=walking, approved_assets=approved, web=WEB)
        rebuild_relations(catalog)
        validate(catalog)
        write_json(args.report, report, indent=2)
        print("Fase 1C: " + json.dumps(report["counts"], ensure_ascii=False))
    output = WEB / "data" / "experiencias.json"
    write_json(output, catalog, separators=(",", ":"))
    print(f"{output.name}: " + ", ".join(f"{name}={len(group)}" for name, group in catalog.items()))
