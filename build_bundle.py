#!/usr/bin/env python3
"""Packs data/*.json, data/outputs/*.json and corpus/*.md into js/bundle.js so the page also works when opened from disk.
Run from the repository root:  python3 pipeline/build_bundle.py"""
import json, os, re, glob
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def load(p):
    p = os.path.join(root, p)
    return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else None
docs = {}
for f in sorted(glob.glob(os.path.join(root, "corpus", "*.md"))):
    t = open(f, encoding="utf-8").read()
    m = re.match(r"(\d+)_", os.path.basename(f))
    key = "DOC-%02d" % int(m.group(1))
    title = t.splitlines()[0].lstrip("# ").strip()
    docs[key] = {"file": os.path.basename(f), "title": title, "text": t}
vdocs = {}
for f in sorted(glob.glob(os.path.join(root, "corpus_variant_B", "*.md"))):
    m = re.match(r"(\d+)_", os.path.basename(f)); vdocs["DOC-%02d" % int(m.group(1))] = open(f, encoding="utf-8").read()
bundle = {
  "group": load("data/group.json"), "rules": load("data/rules.json"),
  "business": load("data/business_model.json"), "governance": load("data/governance.json"),
  "chat": load("data/chat.json"), "functional": load("data/outputs/functional_analysis.json"),
  "dempe": load("data/outputs/dempe_review.json"), "eval": load("data/outputs/eval.json"),
  "runinfo": load("data/outputs/run_info.json"), "docs": docs,
  "contract": load("data/outputs/contract_library.json"), "dempeB": load("data/outputs/dempe_review_B.json"), "variantB": {"docs": vdocs}}
open(os.path.join(root, "js", "bundle.js"), "w", encoding="utf-8").write("window.TRAMONTANE = " + json.dumps(bundle, ensure_ascii=False) + ";\n")
print("bundle.js written;", len(docs), "documents")
