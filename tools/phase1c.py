"""Conservative merge of the reviewed Fase 1C research patches."""
from collections import Counter
from copy import deepcopy
from datetime import date
import json
from math import isclose, isfinite
import re
import unicodedata
from urllib.parse import urlsplit


DAY = "2026-12-05"
MIGRA_URL = "https://museomoderno.org/agenda/feria-migra-2026/"
# Public venues selected from Photon by exact venue name or documented street address.
EVENT_VENUES = {
    "migra-feria-impreso": ("San Telmo", "way", 239518532, [-58.370745, -34.6220663], "representative point of venue building"),
    "promesas-barro-jh": ("Palermo", "node", 724269086, [-58.4049882, -34.5797076], "named museum POI"),
    "agujeros-negros-planetario": ("Palermo", "way", 1224777740, [-58.411721, -34.5696486], "representative point of venue building"),
    "alerta-espacial-planetario": ("Palermo", "way", 1224777740, [-58.411721, -34.5696486], "representative point of venue building"),
    "puzzle-colaborativo-geekout": ("Palermo", "way", 331152795, [-58.43697036, -34.57802315], "interpolated published street address, not an entrance"),
    "tu-primer-one-shot-geekout": ("Palermo", "way", 331152795, [-58.43697036, -34.57802315], "interpolated published street address, not an entrance"),
    "flor-paz-parque-centenario": ("Caballito", "way", 233341370, [-58.4368234, -34.6058283], "representative point of named amphitheatre"),
}
EVENT_TAGS = {
    "migra-feria-impreso": ["arte", "feria", "arte impreso", "libros"],
    "promesas-barro-jh": ["arte", "escultura", "taller"],
    "agujeros-negros-planetario": ["astronomía", "ciencia"],
    "alerta-espacial-planetario": ["astronomía", "ciencia"],
    "puzzle-colaborativo-geekout": ["juegos de mesa", "juegos"],
    "tu-primer-one-shot-geekout": ["rol", "juegos"],
    "flor-paz-parque-centenario": ["música"],
}
GEEK_ID = "place.commercial.play-Geek-Out-Club"
UNRESOLVED_INTERIOR = "exact internal position and current display state"


def read(directory, name):
    return json.loads((directory / (name + ".json")).read_text(encoding="utf-8-sig"))


def union(*groups):
    result = []
    for group in groups:
        for value in group:
            if value not in result:
                result.append(value)
    return result


def meaningful(value):
    return value not in (None, "", [], {}, "UNKNOWN", "UNRESOLVED")


def valid_url(value):
    if not isinstance(value, str):
        return False
    parts = urlsplit(value)
    return parts.scheme == "https" and bool(parts.hostname) and not parts.username and not parts.password


def normalized(value):
    text = unicodedata.normalize("NFKD", str(value or "").casefold())
    return " ".join(re.findall(r"[a-z0-9]+", "".join(c for c in text if not unicodedata.combining(c))))


def target_index(records):
    index = {}
    for item in records:
        for name in (item["id"], *item.get("alias_ids", ()), *item.get("commercial_candidate_ids", ())):
            if name in index and index[name] is not item:
                raise ValueError(f"Ambiguous patch target: {name}")
            index[name] = item
    return index


def valid_coordinates(pair):
    return (isinstance(pair, (list, tuple)) and len(pair) == 2 and
            all(isinstance(value, (float, int)) and not isinstance(value, bool) and isfinite(value)
                and abs(value) <= limit for value, limit in zip(pair, (180, 90))))


def same_coordinates(a, b, tolerance=0.000001):
    return valid_coordinates(a) and valid_coordinates(b) and all(
        isclose(x, y, rel_tol=0, abs_tol=tolerance) for x, y in zip(a, b))


def opening_windows(record, source_ids):
    verified = record.get("reconfirm_on")
    try:
        day = date.fromisoformat(verified)
    except (TypeError, ValueError):
        return []
    schedule = record.get("saturday")
    if day.isoweekday() != 6 or not isinstance(schedule, str):
        return []
    is_direct = record.get("certainty") == "CONFIRMED"
    windows = []
    for interval in schedule.split(";"):
        match = re.fullmatch(r"\s*(\d{2}:\d{2})\s*[–—-]\s*(\d{2}:\d{2})(?:\s*\([^)]*\))?\s*", interval)
        if match is None:
            return []
        start, end = match.groups()
        if not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", start):
            return []
        end = "00:00" if end == "24:00" else end
        if not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", end) or start == end:
            return []
        windows.append({"days": [6], "valid_on": verified, "open": start, "close": end,
                        "certainty": "published" if is_direct else "partial",
                        "source_kind": "establishment" if is_direct else "sector",
                        "source_ids": source_ids, "verified_on": verified})
    return windows


def merge_schedule(place, raw, windows):
    certainty = windows[0]["certainty"]
    valid_on = windows[0]["valid_on"]
    existing = place.get("opening_windows", [])
    same_day = [window for window in existing if window.get("valid_on") == valid_on and 6 in window.get("days", [])]
    old_published = any(window.get("certainty") == "published" for window in same_day)
    if old_published and certainty == "partial":
        return
    replacement = []
    for window in windows:
        same = next((saved for saved in same_day if saved.get("open") == window["open"] and saved.get("close") == window["close"]), {})
        replacement.append({**same, **window, "source_ids": union(same.get("source_ids", []), window["source_ids"])})
    place["opening_windows"] = [window for window in existing if window not in same_day] + replacement
    place["opening_hours"] = {**(place.get("opening_hours") or {}), **raw}
    phrase = ("Horario publicado por el comercio. Confirmá antes de ir." if certainty == "published"
              else "Horario de fuente sectorial. Confirmá con el local.")
    place["hours_note"] = f"Sábado {raw['saturday']}. {phrase}"


def merge_event(events, event):
    key = lambda e: (e.get("date"), normalized(e.get("title")), normalized(e.get("venue")))
    known = target_index(events).get(event["id"])
    match = known or next((old for old in events if key(old) == key(event)), None)
    if match is None:
        events.append(event)
        return event
    aliases = union(match.get("alias_ids", []), [event["id"]] if event["id"] != match["id"] else [])
    if aliases:
        match["alias_ids"] = aliases
    starts = sorted(set(filter(None, union(match.get("start_times", [match.get("start_time")]),
                                            event.get("start_times", [event.get("start_time")])))))
    if len(starts) > 1:
        match.update(start_time=starts[0], start_times=starts)
    for key in ("source_ids", "source_urls", "categories", "program", "missing_information"):
        merged = union(match.get(key, []), event.get(key, []))
        if merged:
            match[key] = merged
    for key in ("summary", "end_time", "price", "reservation", "duration_minutes", "availability",
                "schedule_status", "visit_availability", "neighborhood", "venue_id"):
        if not meaningful(match.get(key)) and meaningful(event.get(key)):
            match[key] = event[key]
    if not valid_coordinates(match.get("coordinates")) and valid_coordinates(event.get("coordinates")):
        match.update(coordinates=event["coordinates"], coordinate_provenance=event["coordinate_provenance"])
    return match


def curated_media(manifest, web, catalog, log, append_reference):
    if manifest is None or not manifest.is_file():
        return
    candidates = read(manifest.parent, manifest.stem)
    ids = target_index([*catalog["places"], *catalog["objects"]])
    existing = target_index(catalog["assets"])
    for asset in candidates:
        id = asset["id"]
        local = asset.get("local_path", "")
        path = web / local
        if (asset.get("reuse_status") != "CONFIRMED" or not re.fullmatch(r"media/[A-Za-z0-9_-]+\.webp", local)
                or not path.is_file() or path.stat().st_size != asset.get("bytes")
                or not all(meaningful(asset.get(key)) for key in ("title", "alt", "creator", "license", "width", "height", "modification"))
                or not all(valid_url(asset.get(key)) for key in ("source_url", "license_url"))
                or not all(entity in ids for entity in asset.get("related_ids", []))):
            log("media", id, "pending", "asset files, rights, metadata or target could not be validated")
            continue
        with path.open("rb") as image:
            header = image.read(12)
        if header[:4] != b"RIFF" or header[8:12] != b"WEBP":
            log("media", id, "conflict", "expected a WebP file")
            continue
        if id in existing:
            log("media", id, "omitted", "existing asset" if existing[id] == asset else "existing asset preserved")
            continue
        new = deepcopy(asset)
        append_reference(new, [source for source in new.get("source_ids", [])])
        catalog["assets"].append(new)
        existing[id] = new
        log("media", id, "applied")


def apply(catalog, directory, *, walking, approved_assets=None, web=None):
    """Mutate the existing public catalog. Return a deterministic, public audit report."""
    actions = []

    def log(group, id, result, reason=None, resolved=None):
        entry = {"group": group, "id": id, "result": result}
        if resolved and resolved != id:
            entry["canonical_id"] = resolved
        if reason:
            entry["reason"] = reason
        actions.append(entry)

    sources = target_index(catalog["sources"])
    by_url = {}
    for source in catalog["sources"]:
        by_url.setdefault(source["url"], source["id"])
    source_aliases = {}

    def register_source(raw):
        id, url = raw["id"], raw.get("url")
        if not valid_url(url):
            log("sources", id, "pending", "source is not a public HTTPS reference")
            return None
        if id in sources:
            if sources[id]["url"] != url:
                log("sources", id, "conflict", "ID already refers to another URL")
                return None
            source_aliases[id] = id
            log("sources", id, "omitted", "source ID and URL already exist")
            return id
        if url in by_url:
            source_aliases[id] = by_url[url]
            log("sources", id, "omitted", "URL already exists", by_url[url])
            return by_url[url]
        source = {key: raw[key] for key in ("id", "title", "url", "source_type", "accessed") if key in raw}
        sources[id] = source
        by_url[url] = id
        source_aliases[id] = id
        catalog["sources"].append(source)
        log("sources", id, "applied")
        return id

    def ref_ids(ids):
        return union(source_aliases.get(id, id) for id in ids if source_aliases.get(id, id) in sources)

    def add_refs(record, additions):
        current = record.get("source_ids", [])
        known_urls = {sources[id]["url"] for id in current if id in sources}
        extra = []
        for id in ref_ids(additions):
            url = sources[id]["url"]
            if url not in known_urls:
                extra.append(id)
                known_urls.add(url)
        if extra:
            record["source_ids"] = current + extra

    def patch_targets(group, operations, index, handler):
        for operation in operations:
            id = operation["target_id"]
            item = index.get(id)
            if item is None:
                log(group, id, "pending", "canonical ID or alias not present")
                continue
            if operation.get("op") != "merge":
                log(group, id, "pending", "unsupported operation", item["id"])
                continue
            before = deepcopy(item)
            fields = operation["fields"]
            add_refs(item, union(fields.get("source_ids", []), operation.get("source_ids_add", [])))
            result, reason = handler(item, fields)
            missing_references = sorted(set(union(fields.get("source_ids", []), operation.get("source_ids_add", [])))
                                        - set(sources) - set(source_aliases))
            for source in missing_references:
                if not source.startswith("src-report-"):
                    log("references", id, "pending", f"unresolved source ID {source}", item["id"])
            log(group, id, result or ("applied" if item != before else "omitted"), reason, item["id"])

    def coordinates(item, fields, *, entrance=False):
        pair = fields.get("coordinates")
        if not valid_coordinates(pair):
            return "conflict", "invalid coordinate pair"
        old = item.get("coordinates")
        provenance = deepcopy(fields.get("coordinate_provenance"))
        if not provenance or not ref_ids([provenance.get("source_id")]):
            return "pending", "coordinate source missing"
        provenance["source_id"] = ref_ids([provenance["source_id"]])[0]
        if same_coordinates(old, pair) and item.get("coordinate_provenance"):
            return None, "existing coordinates agree"
        if valid_coordinates(old) and not entrance:
            return "conflict", "existing coordinate and provenance preserved"
        if valid_coordinates(old):
            item["representative_location"] = {"coordinates": old, "coordinate_provenance": item.get("coordinate_provenance")}
        item.update(coordinates=pair, coordinate_provenance=provenance)
        if fields.get("coordinate_precision"):
            item["coordinate_precision"] = fields["coordinate_precision"]
        if fields.get("last_verified", "") > (item.get("last_verified") or ""):
            item["last_verified"] = fields["last_verified"]
        item["missing_information"] = [value for value in item.get("missing_information", []) if value != "verified coordinates and method"]
        return None, None

    def hours(item, fields):
        raw = fields.get("opening_hours") or {}
        references = ref_ids(fields.get("source_ids", []))
        windows = opening_windows(raw, references)
        if not windows or not references:
            return "pending", "invalid schedule or unsupported source"
        evidence = {**raw, "source_ids": references}
        item["opening_evidence"] = union(item.get("opening_evidence", []), [evidence])
        item["visit_availability"] = "UNKNOWN"
        merge_schedule(item, raw, windows)
        if fields.get("last_verified", "") > (item.get("last_verified") or ""):
            item["last_verified"] = fields["last_verified"]
        for key in ("availability_notes", "address_note"):
            if meaningful(fields.get(key)) and not meaningful(item.get(key)):
                item[key] = fields[key]
        return None, None

    def sculpture(item, fields):
        # The package reviews an already enriched catalog. Fill omissions without replacing editorial material.
        for key in ("creator", "material", "history", "description", "catalog_note", "location_place_id", "location_status", "status"):
            if not meaningful(item.get(key)) and meaningful(fields.get(key)):
                item[key] = fields[key]
        if item.get("coordinates") is None:
            item["missing_information"] = union(item.get("missing_information", []),
                                                 [value for value in fields.get("missing_information", []) if value == UNRESOLVED_INTERIOR])
        return None, None

    places = target_index(catalog["places"])
    before_geo = sum(valid_coordinates(item.get("coordinates")) for item in catalog["places"])
    before_events = len(catalog["events"])
    before_sources = len(catalog["sources"])
    before_assets = len(catalog["assets"])
    for row in read(directory, "sources.patch")["records"]:
        register_source(row)
    patch_targets("commercial_references", read(directory, "commercial_source_ids.patch")["operations"], places, lambda *_: (None, None))
    patch_targets("commercial_hours", read(directory, "commercial_hours.patch")["operations"], places, hours)
    geographic = read(directory, "place_coordinates.patch")
    patch_targets("place_coordinates", geographic["operations"], places, coordinates)
    for row in geographic.get("unresolved", []):
        if not valid_coordinates(places.get(row["id"], {}).get("coordinates")):
            log("place_coordinates", row["id"], "pending", "no unambiguous cartographic match")
    patch_targets("botanical_sculptures", read(directory, "botanical_artworks.patch")["operations"],
                  target_index(catalog["objects"]), sculpture)

    access = read(directory, "garden_access_and_route_points.patch")
    patch_targets("garden_access", access["place_operations"], places, lambda item, fields: coordinates(item, fields, entrance=True))
    route_by_id = target_index(walking.get("routes", []))
    verified = target_index(access["verified_points"])
    expected_gate = verified["place.jardin-botanico"]
    matches = 0
    for route in access["routes"]:
        saved = route_by_id.get(route["id"], {})
        line = saved.get("geometry", {}).get("coordinates", [])
        measured_end = line[-1] if line else None
        gate_matches = (str(walking.get("access", {}).get("osm_id")) == str(expected_gate["coordinate_provenance"]["osm_id"])
                        and same_coordinates(walking.get("access", {}).get("coordinates"), expected_gate["coordinates"]))
        waypoints = saved.get("waypoints", [])
        waypoints_match = len(waypoints) == len(route["point_ids"]) and all(
            same_coordinates([row.get("input_lon"), row.get("input_lat")], verified[id]["coordinates"])
            for row, id in zip(waypoints, route["point_ids"]))
        distinct_geometry = len(line) > 2 and saved.get("distance_m", 0) > 0 and saved.get("duration_seconds", 0) > 0
        if gate_matches and waypoints_match and distinct_geometry and same_coordinates(measured_end, expected_gate["coordinates"], 0.00002):
            matches += 1
            log("walking_routes", route["id"], "omitted", "the published geometry, origin, stops and mapped main gate agree")
        else:
            log("walking_routes", route["id"], "pending", "published geometry or access coordinates do not match the gate")

    for original in read(directory, "events_additions")["records"]:
        event = deepcopy(original)
        event["source_ids"] = ref_ids(original.get("source_ids", []))
        short = event["id"].removeprefix("event.").removesuffix("-" + DAY.replace("-", ""))
        event.update(schedule_status=event["status"], visit_availability="UNKNOWN",
                     categories=["agenda cultural", *EVENT_TAGS.get(short, [])], coordinates=None)
        venue = EVENT_VENUES.get(short)
        if venue:
            neighborhood, kind, osm_id, pair, precision = venue
            id = f"src-osm-{kind}-{osm_id}"
            current = sources.get(id)
            mapped_id = current["id"] if current else source_aliases.get(id)
            if not mapped_id:
                mapped_id = register_source({"id": id, "url": f"https://www.openstreetmap.org/{kind}/{osm_id}",
                                             "title": f"OpenStreetMap · {event['venue']}", "source_type": "OSM object or official documentation",
                                             "accessed": DAY})
            provenance = {"source_id": mapped_id, "provider": "OpenStreetMap via Photon API",
                          "method": "validated venue name or published address against the OSM object",
                          "osm_type": kind, "osm_id": osm_id, "precision_class": precision,
                          "positional_accuracy_m": None, "verified_on": DAY}
            event.update(neighborhood=neighborhood, coordinates=pair, coordinate_provenance=provenance)
            add_refs(event, [mapped_id])
            if short.endswith("geekout") and GEEK_ID in places:
                place = places[GEEK_ID]
                event["venue_id"] = GEEK_ID
                add_refs(place, [mapped_id])
                prior = deepcopy(place)
                coordinates(place, {"coordinates": pair, "coordinate_provenance": provenance,
                                    "coordinate_precision": precision, "last_verified": DAY})
                if place.get("neighborhood") in (None, "CABA"):
                    place["neighborhood"] = neighborhood
                log("venue_coordinates", GEEK_ID, "applied" if place != prior else "omitted")
        if short == "migra-feria-impreso":
            id = "src-phase1c-migra-museo-moderno"
            mapped = source_aliases.get(id) or (id if id in sources else None)
            if mapped is None:
                mapped = register_source({"id": id, "url": MIGRA_URL, "title": "Museo Moderno · Feria MIGRA 2026",
                                          "source_type": "organizer program", "accessed": DAY})
            add_refs(event, [mapped])
            event.update(end_time="21:00", visit_mode="drop_in")
            event["missing_information"] = [note for note in event["missing_information"] if not note.startswith("hora final")]
        if short == "tu-primer-one-shot-geekout":
            event["duration_minutes"] = 180  # Explicitly published by the organizer and recorded in the patch summary.
        event["source_urls"] = [sources[id]["url"] for id in event["source_ids"] if id != event.get("coordinate_provenance", {}).get("source_id")]
        before = deepcopy(catalog["events"])
        merged = merge_event(catalog["events"], event)
        log("events", event["id"], "applied" if catalog["events"] != before else "omitted",
            "semantic duplicate consolidated" if merged is not event and merged["id"] != event["id"] else None,
            merged["id"])

    visual_targets = target_index([*catalog["places"], *catalog["objects"]])
    if web is not None:
        curated_media(approved_assets, web, catalog, log, add_refs)
    installed_assets = target_index(catalog["assets"])
    for candidate in read(directory, "visual_resources")["records"]:
        if candidate["id"] in installed_assets:
            continue
        if candidate.get("reuse_status") != "CONFIRMED":
            log("media_review", candidate["id"], "pending", "candidate not approved for publication")
            continue
        source = by_url.get(candidate.get("source_page"))
        if source and all(id in visual_targets for id in candidate["entity_ids"]):
            for id in candidate["entity_ids"]:
                add_refs(visual_targets[id], [source])
            log("media_review", candidate["id"], "pending", "external source linked; underlying-work rights not verified for local distribution")
        else:
            log("media_review", candidate["id"], "pending", "approved local WebP or contextual source not available")

    hours_items = [item for item in catalog["places"] if item.get("opening_evidence")]
    report = {
        "phase": "1C", "date": DAY,
        "counts": {
            "places_geolocated_before": before_geo,
            "places_geolocated_after": sum(valid_coordinates(item.get("coordinates")) for item in catalog["places"]),
            "events_before": before_events,
            "events_after": len(catalog["events"]),
            "events_added": len(catalog["events"])-before_events,
            "events_geolocated": sum(valid_coordinates(item.get("coordinates")) for item in catalog["events"]),
            "sources_before": before_sources,
            "sources_after": len(catalog["sources"]),
            "commercial_schedules": len(hours_items),
            "direct_evidence": sum(evidence["certainty"] == "CONFIRMED" for item in hours_items for evidence in item["opening_evidence"]),
            "sector_evidence": sum(evidence["certainty"] == "PARTIAL" for item in hours_items for evidence in item["opening_evidence"]),
            "usable_direct_schedules": sum(any(window["certainty"] == "published" for window in item["opening_windows"]) for item in hours_items),
            "usable_sector_schedules": sum(any(window["certainty"] == "partial" for window in item["opening_windows"]) for item in hours_items),
            "assets_total": len(catalog["assets"]),
            "assets_added": len(catalog["assets"])-before_assets,
        },
        "routes": {"matching_geometry_count": matches, "mapped_gate_osm_node": expected_gate["coordinate_provenance"]["osm_id"]},
        "operations": dict(Counter(action["result"] for action in actions)), "details": actions,
    }
    return report
