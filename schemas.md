# Output schemas (JSON). Every claim must carry a source {doc, page}.

## functional_analysis.json
{
 "generated_from": ["DOC-01", "..."],
 "entities": [
  {"entity_id": "HOLD|LABS|RES|UKS|SGP|USI|CHLD|DCFR", "name": "...", "characterisation": "short label with confidence low|medium|high",
   "functions": [{"function": "...", "performed_by": "who, as written in the documents", "sources": [{"doc": "DOC-xx", "page": 1}], "erp_link": {"cost_centre": "CC-..", "responsible": "name or null"} }],
   "assets": [{"asset": "...", "owner_in_contract": "...", "sources": []}],
   "risks": [{"risk": "...", "borne_by_in_contract": "...", "control_in_practice": "... or 'not documented'", "sources": []}]
  }],
 "contradictions": [{"title": "...", "contract_says": {"doc":"","page":0,"quote":""}, "practice_says": {"doc":"","page":0,"quote":""}}],
 "missing_information": ["..."]
}

## dempe_review.json
{
 "asset": "Atlas platform",
 "team_matrix": [{"team": "Research|Engineering|Product|Sales|Partners", "entities": ["entity ids where the team sits"], "D": "none|support|significant|control", "E": "...", "M": "...", "P": "...", "Ex": "...", "risk_control": "entity id or 'not documented'", "evidence": "one sentence", "sources": []}],
 "matrix": [{"entity_id": "...", "D": {"level":"none|support|significant|control","evidence":"...","sources":[]}, "E": {...}, "M": {...}, "P": {...}, "Ex": {...}}],
 "findings": [{"id":"F1","severity":"high|medium|low","title":"under 90 characters","entities":["at most two ids"],"evidence":[{"doc":"","page":0,"quote":"exact quote"}],"why_it_matters":"under 300 characters","suggested_check":"...", "confidence":"low|medium|high"}],
 "checked_and_consistent": [{"title":"...","sources":[]}]
}

## contract_library.json
{
 "title": "...",
 "fixed": [{"id":"parties|grant|support|term", "title":"...", "text":"clause text with placeholders"}],
 "choices": [{"id":"royalty|improvements|control|adjustment", "title":"...", "question":"short question for a business user",
   "options":[{"id":"...", "label":"short label", "text":"clause text with placeholders", "dempe_note":"one sentence on what a reviewer would look at, or null"}]}]
}
