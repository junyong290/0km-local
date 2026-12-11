"""Exercise the offline staging boundary with real release bytes. No external dependencies."""
import hashlib
import importlib.util
import json
import shutil
import tempfile
from pathlib import Path
from unittest import TestCase, main
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("import_catalog",ROOT/"data/import_catalog.py")
catalog=importlib.util.module_from_spec(spec)
spec.loader.exec_module(catalog)


class SourceChecks(TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.raw=Path(self.tmp.name)/"raw"
        self.raw.mkdir()
        for name in ("Q243.json","Q259463.json","receipts.json"):
            shutil.copyfile(ROOT/"data/raw"/name,self.raw/name)
        self.entity=self.raw/"Q243.json"
        self.original=json.loads(self.entity.read_bytes())
        self.context=patch.object(catalog,"RAW",self.raw)
        self.context.start()
        self.addCleanup(self.context.stop)

    def parse(self):
        return catalog.wikidata("Q243","eiffel-tower","에펠탑","paris","Q142","Q259463","Q1440476","https://www.toureiffel.paris/en/access-map")

    def mutate(self,callback,update_hash=True):
        callback(self.original["entities"]["Q243"])
        self.entity.write_text(json.dumps(self.original),encoding="utf8")
        if update_hash:
            receipts=self.raw/"receipts.json"
            doc=json.loads(receipts.read_bytes())
            doc["Q243.json"]["sha256"]=hashlib.sha256(self.entity.read_bytes()).hexdigest()
            receipts.write_text(json.dumps(doc),encoding="utf8")

    def test_actual_published_entity(self):
        row=self.parse()
        self.assertEqual(("Q243","paris"),(row["sourceId"],row["citySlug"]))
        self.assertEqual(row["latitude"],self.original["entities"]["Q243"]["claims"]["P625"][0]["mainsnak"]["datavalue"]["value"]["latitude"])

    def test_corrupt_snapshot(self):
        self.mutate(lambda entity:entity.update({"modified":"changed"}),False)
        with self.assertRaisesRegex(ValueError,"raw snapshot changed"): self.parse()

    def test_same_name_wrong_country(self):
        self.mutate(lambda entity:entity["claims"].pop("P17"))
        with self.assertRaisesRegex(ValueError,"P17"): self.parse()

    def test_missing_coordinate(self):
        self.mutate(lambda entity:entity["claims"].pop("P625"))
        with self.assertRaisesRegex(ValueError,"Ambiguous"): self.parse()

    def test_swapped_axes(self):
        def swap(entity):
            v=entity["claims"]["P625"][0]["mainsnak"]["datavalue"]["value"]
            v["latitude"],v["longitude"]=v["longitude"],v["latitude"]
        self.mutate(swap)
        with self.assertRaisesRegex(ValueError,"outside expected city"): self.parse()

    def test_unreviewed_label(self):
        self.mutate(lambda entity:entity["labels"]["ko"].update({"value":"다른 랜드마크"}))
        with self.assertRaisesRegex(ValueError,"identity"): self.parse()

    def test_no_image_in_published_record(self):
        source=self.original["entities"]["Q243"]
        self.assertIn("P18",source["claims"])
        row=self.parse()
        self.assertFalse(any(k in row for k in ("P18","photo","image","html","description")))

if __name__=="__main__": main(verbosity=2)
