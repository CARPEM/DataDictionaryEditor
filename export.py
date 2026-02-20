import csv
import io
import zipfile
from pathlib import Path

import yaml

OUTPUT_DIR = Path(__file__).parent / "output"


def element_to_yaml_dict(element: dict) -> dict:
    """Convert a DB element dict to the canonical YAML structure."""
    extraction: dict = {"type": element["extraction_type"]}
    if element.get("extraction_details"):
        extraction["details"] = element["extraction_details"]

    reach = element.get("reach", [])
    if isinstance(reach, str):
        reach = [reach]

    doc: dict = {
        "identifier": element["identifier"],
        "reach": reach,
        "group": element["group"],
        "data_name": element["data_name"],
    }
    if element.get("data_name_fr"):
        doc["data_name_fr"] = element["data_name_fr"]
    if element.get("snomed_ct"):
        doc["snomed_ct"] = element["snomed_ct"]
    if element.get("snomed_expression"):
        doc["snomed_expression"] = element["snomed_expression"]
    if element.get("loinc_code"):
        doc["loinc_code"] = element["loinc_code"]
    if element.get("fhir_path"):
        doc["fhir_path"] = element["fhir_path"]
    doc["description_medical"] = element["description_medical"]
    doc["description_plain_fr"] = element["description_plain_fr"]
    doc["source_data"] = element.get("source_data", [])
    doc["extraction"] = extraction
    doc["version"] = element["version"]
    doc["status"] = element["status"]
    doc["steward"] = element["steward"]
    doc["technical_owner"] = element["technical_owner"]
    return doc


def write_yaml(element: dict) -> Path:
    OUTPUT_DIR.mkdir(exist_ok=True)
    path = OUTPUT_DIR / f"{element['identifier']}.yml"
    doc = element_to_yaml_dict(element)
    with open(path, "w", encoding="utf-8") as f:
        yaml.dump(doc, f, allow_unicode=True, sort_keys=False, default_flow_style=False)
    return path


def build_patient_csv(elements: list[dict]) -> bytes:
    """UTF-8 CSV (BOM) with French name + plain French description only."""
    buf = io.StringIO()
    writer = csv.writer(buf, quoting=csv.QUOTE_ALL)
    writer.writerow(["Nom (FR)", "Description (FR)"])
    for el in elements:
        if el.get("data_name_fr") or el.get("description_plain_fr"):
            writer.writerow([
                el.get("data_name_fr") or "",
                el.get("description_plain_fr") or "",
            ])
    return "\ufeff".encode("utf-8") + buf.getvalue().encode("utf-8")


def build_zip(elements: list[dict]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for element in elements:
            doc = element_to_yaml_dict(element)
            content = yaml.dump(doc, allow_unicode=True, sort_keys=False, default_flow_style=False)
            zf.writestr(f"{element['identifier']}.yml", content)
    return buf.getvalue()
