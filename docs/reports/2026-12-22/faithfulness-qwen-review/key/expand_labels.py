"""Turn a graded blind sheet into one claim-level label file per variant.

Usage: python expand_labels.py <graded grading_sheet.csv> <output dir>
Writes labels-A.csv, labels-B.csv and labels-C.csv (case_id,claim_no,supported)
for `python -m app.evaluation.cli score --labels ...`.
"""

import csv
import json
import sys
from pathlib import Path

graded, out = Path(sys.argv[1]), Path(sys.argv[2])
key = json.loads((Path(__file__).parent / "key.json").read_text(encoding="utf-8"))
rows = {v: [] for v in "ABC"}
with graded.open(encoding="utf-8-sig", newline="") as f:
    for r in csv.DictReader(f):
        entry = key["answers"][r["answer_id"]]
        for v in entry["variants"]:
            rows[v].append([entry["case_id"], r["claim_no"], r["supported"]])
out.mkdir(parents=True, exist_ok=False)
for v, data in rows.items():
    with (out / f"labels-{v}.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["case_id", "claim_no", "supported"])
        w.writerows(data)
print({v: len(d) for v, d in rows.items()})
