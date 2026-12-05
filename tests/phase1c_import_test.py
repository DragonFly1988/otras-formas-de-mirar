from copy import deepcopy
from importlib import util
from pathlib import Path
import json
import sys
import unittest


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from phase1c import apply, merge_event, opening_windows

spec = util.spec_from_file_location("import_research", ROOT / "tools" / "import-research.py")
importer = util.module_from_spec(spec)
spec.loader.exec_module(importer)


class Phase1C(unittest.TestCase):
    def test_complete_import_is_idempotent(self):
        original, expanded, phase = (ROOT.parent / name for name in
                                     ("otras_formas_de_mirar", "otras_formas_de_mirar_fase1b", "fase-1c"))
        if not all(path.is_dir() for path in (original, expanded, phase)):
            self.skipTest("Los paquetes de investigación se conservan fuera del repositorio")
        catalog = importer.build(original, expanded)
        initial = deepcopy(catalog)
        walking = json.loads((ROOT / "web/data/walking.json").read_text(encoding="utf-8"))
        first = apply(catalog, phase, walking=walking)
        after = deepcopy(catalog)
        apply(catalog, phase, walking=walking)
        self.assertEqual(catalog, after)
        importer.validate(catalog)
        self.assertEqual(first["counts"]["places_geolocated_before"], 21)
        self.assertEqual(first["counts"]["places_geolocated_after"], 60)
        self.assertEqual(first["counts"]["events_added"], 7)
        self.assertEqual(first["routes"]["matching_geometry_count"], 3)
        self.assertEqual(len(catalog["events"]), 18)
        self.assertTrue(all(event.get("coordinates") for event in catalog["events"]))
        self.assertEqual(len(catalog["objects"]), 26)
        places = {item["id"]: item for item in catalog["places"]}
        reale = places["place.reale-gourmet"]
        self.assertIn("src-osm-reale", reale["source_ids"])
        self.assertEqual(reale["visit_availability"], "UNKNOWN")
        self.assertEqual([(x["open"],x["close"]) for x in reale["opening_windows"]], [("10:00","14:00"),("16:00","21:00")])
        initial_sources = {item["id"]: set(item["source_ids"]) for item in initial["places"]}
        for id, item in places.items():
            self.assertTrue(initial_sources[id] <= set(item["source_ids"]))

    def test_parses_split_and_midnight_hours(self):
        raw = {"saturday": "09:30–13:30; 17:00–20:30", "reconfirm_on": "2026-12-05", "certainty": "CONFIRMED"}
        windows = opening_windows(raw, ["src-direct"])
        self.assertEqual([(x["open"], x["close"]) for x in windows], [("09:30","13:30"),("17:00","20:30")])
        self.assertTrue(all(x["days"] == [6] and x["valid_on"] == "2026-12-05" and x["source_ids"] == ["src-direct"] for x in windows))
        raw.update(saturday="12:00–24:00", certainty="PARTIAL")
        self.assertEqual(opening_windows(raw, ["src-sector"])[0]["close"], "00:00")
        self.assertEqual(opening_windows(raw, ["src-sector"])[0]["certainty"], "partial")

    def test_semantic_duplicate_merges_functions_but_not_distinct_program(self):
        base = {"id":"a","title":"¡Función compartida!","venue":"Una sala","date":"2026-12-05","start_time":"14:00","source_ids":["s1"]}
        newer = {"id":"b","title":"Funcion compartida","venue":"Una sala","date":"2026-12-05","start_time":"17:00","source_ids":["s2"]}
        events = [base]
        self.assertIs(merge_event(events,newer),base)
        self.assertEqual(base["start_times"],["14:00","17:00"])
        self.assertEqual(base["alias_ids"],["b"])
        self.assertEqual(base["source_ids"],["s1","s2"])
        other = dict(newer,id="c",title="Otro evento")
        self.assertIs(merge_event(events,other),other)
        self.assertEqual(len(events),2)


if __name__ == "__main__":
    unittest.main()
