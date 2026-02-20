from pathlib import Path
import httpx
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles

import db
import export as exp
import fhir_import
import git_utils
from models import ConfigItemIn, ElementCreate, ElementOut, ElementUpdate

SNOWSTORM_BASE   = "https://browser.ihtsdotools.org/snowstorm/snomed-ct"
SNOWSTORM_BRANCH = "MAIN"
VALID_LISTS      = {"reach", "group", "source"}

app = FastAPI(title="Oncology Data Dictionary")
app.mount("/static", StaticFiles(directory=Path(__file__).parent / "static"), name="static")


@app.on_event("startup")
def startup() -> None:
    db.init_db()
    git_utils.ensure_git_config()


# ── Elements CRUD ──────────────────────────────────────────────────────────

@app.get("/elements", response_model=list[ElementOut])
def list_elements(
    reach:    str | None = Query(None),
    group:    str | None = Query(None),
    identifier: str | None = Query(None),
    status:   str | None = Query(None),
    sort_by:  str = Query("id"),
    sort_dir: str = Query("asc"),
):
    filters = {"reach": reach, "group": group, "identifier": identifier, "status": status}
    return db.list_elements(filters, sort_by=sort_by, sort_dir=sort_dir)


@app.post("/elements", response_model=ElementOut, status_code=201)
def create_element(body: ElementCreate):
    if db.get_element_by_identifier(body.identifier):
        raise HTTPException(409, f"identifier '{body.identifier}' already exists")
    return db.create_element(body.model_dump())


@app.put("/elements/{element_id}", response_model=ElementOut)
def update_element(element_id: int, body: ElementUpdate):
    existing = db.get_element(element_id)
    if not existing:
        raise HTTPException(404, "element not found")
    if body.identifier != existing["identifier"]:
        clash = db.get_element_by_identifier(body.identifier)
        if clash and clash["id"] != element_id:
            raise HTTPException(409, f"identifier '{body.identifier}' already exists")
    return db.update_element(element_id, body.model_dump())


@app.delete("/elements/{element_id}", status_code=204)
def delete_element(element_id: int):
    if not db.delete_element(element_id):
        raise HTTPException(404, "element not found")


# ── Config lists ───────────────────────────────────────────────────────────

@app.get("/config/{list_name}")
def get_config(list_name: str):
    if list_name not in VALID_LISTS:
        raise HTTPException(400, f"list_name must be one of {VALID_LISTS}")
    return db.get_config_list(list_name)


@app.post("/config/{list_name}", status_code=201)
def add_config(list_name: str, body: ConfigItemIn):
    if list_name not in VALID_LISTS:
        raise HTTPException(400, f"list_name must be one of {VALID_LISTS}")
    if not body.value.strip():
        raise HTTPException(422, "value must not be empty")
    try:
        return db.add_config_item(list_name, body.value)
    except Exception:
        raise HTTPException(409, f"'{body.value}' already exists in {list_name}")


@app.put("/config/{list_name}/{item_id}")
def update_config(list_name: str, item_id: int, body: ConfigItemIn):
    if list_name not in VALID_LISTS:
        raise HTTPException(400, f"list_name must be one of {VALID_LISTS}")
    result = db.update_config_item(item_id, body.value)
    if not result:
        raise HTTPException(404, "item not found")
    return result


@app.delete("/config/{list_name}/{item_id}", status_code=204)
def delete_config(list_name: str, item_id: int):
    if list_name not in VALID_LISTS:
        raise HTTPException(400, f"list_name must be one of {VALID_LISTS}")
    if not db.delete_config_item(item_id):
        raise HTTPException(404, "item not found")


# ── Export ─────────────────────────────────────────────────────────────────

@app.post("/export/bulk")
def export_bulk():
    elements = db.list_elements({})
    if not elements:
        raise HTTPException(404, "no elements to export")
    paths = [exp.write_yaml(e) for e in elements]
    ok, log = git_utils.commit_files(paths, f"bulk export: {len(elements)} elements")
    zip_bytes = exp.build_zip(elements)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Content-Disposition": "attachment; filename=data_dictionary.zip",
            "X-Git-Committed": str(ok),
            "X-Git-Log": log[:200],
        },
    )


@app.get("/export/patient")
def export_patient():
    elements = db.list_elements({}, sort_by="grp", sort_dir="asc")
    if not elements:
        raise HTTPException(404, "no elements to export")
    return Response(
        content=exp.build_patient_csv(elements),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=dictionnaire_patient.csv"},
    )


@app.post("/export/{element_id}")
def export_one(element_id: int):
    element = db.get_element(element_id)
    if not element:
        raise HTTPException(404, "element not found")
    path = exp.write_yaml(element)
    ok, log = git_utils.commit_files(
        [path], f"export: {element['identifier']} v{element['version']}"
    )
    return {"file": path.name, "committed": ok, "log": log}


# ── SNOMED CT search (frontend calls Snowstorm directly; kept as fallback) ─

@app.get("/snomed/search")
async def snomed_search(term: str = Query(..., min_length=2)):
    url = f"{SNOWSTORM_BASE}/browser/{SNOWSTORM_BRANCH}/descriptions"
    params = {"term": term, "conceptActive": "true", "lang": "english",
              "skipTo": 0, "returnLimit": 25}
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            resp = await client.get(url, params=params)
            resp.raise_for_status()
    except httpx.HTTPError as e:
        raise HTTPException(502, f"SNOMED CT API error: {e}")
    seen: set[str] = set()
    results = []
    for item in resp.json().get("items", []):
        concept = item.get("concept", {})
        cid = concept.get("conceptId")
        if not cid or cid in seen:
            continue
        seen.add(cid)
        results.append({
            "conceptId": cid,
            "pt": concept.get("pt", {}).get("term", ""),
            "fsn": concept.get("fsn", {}).get("term", ""),
        })
    return results


# ── FHIR Questionnaire import ─────────────────────────────────────────

from fastapi import UploadFile, File, Form
import json as _json


@app.post("/import/fhir-questionnaire")
async def import_fhir_parse(file: UploadFile = File(...), reach: str = Form("[]")):
    """Parse a FHIR Questionnaire and return preview elements (not saved)."""
    try:
        raw = await file.read()
        data = _json.loads(raw)
    except Exception:
        raise HTTPException(400, "Invalid JSON file")
    if data.get("resourceType") != "Questionnaire":
        raise HTTPException(400, "File is not a FHIR Questionnaire (missing resourceType)")
    reach_list = _json.loads(reach) if isinstance(reach, str) else reach
    if not reach_list:
        raise HTTPException(422, "At least one reach value is required")
    elements = fhir_import.parse_questionnaire(data, reach_list)
    meta = fhir_import.questionnaire_metadata(data)
    return {"metadata": meta, "elements": elements}


@app.post("/import/fhir-questionnaire/confirm", status_code=201)
async def import_fhir_confirm(body: list[dict]):
    """Create multiple elements from a confirmed import selection."""
    created = []
    skipped = []
    for el in body:
        # Strip preview-only fields
        el.pop("_linkId", None)
        el.pop("_fhir_type", None)
        el.pop("_required", None)
        identifier = el.get("identifier", "")
        if db.get_element_by_identifier(identifier):
            skipped.append(identifier)
            continue
        try:
            result = db.create_element(el)
            created.append(result["identifier"])
        except Exception as exc:
            skipped.append(f"{identifier} ({exc})")
    return {"created": len(created), "skipped": skipped}


# ── SPA ────────────────────────────────────────────────────────────────────

@app.get("/")
def root():
    from fastapi.responses import FileResponse
    return FileResponse(Path(__file__).parent / "static" / "index.html")
