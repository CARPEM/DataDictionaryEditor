"""Parse a FHIR Questionnaire JSON into data-dictionary element dicts."""

import re
import unicodedata


def _normalize_segment(text: str) -> str:
    """Mirror the frontend normalizeSegment(): NFD strip accents, uppercase, non-alnum→_."""
    nfkd = unicodedata.normalize("NFD", text)
    stripped = "".join(c for c in nfkd if unicodedata.category(c) != "Mn")
    upper = stripped.upper()
    cleaned = re.sub(r"[^A-Z0-9]+", "_", upper)
    return cleaned.strip("_")


def _is_help_display(item: dict) -> bool:
    """Return True if the item is a help-button display (intention text)."""
    if item.get("type") != "display":
        return False
    for ext in item.get("extension", []):
        vc = ext.get("valueCodeableConcept", {})
        for coding in vc.get("coding", []):
            if coding.get("code") == "help":
                return True
    return False


def _extract_intention(items: list[dict]) -> str:
    """Extract the intention/help text from sub-items."""
    for item in items:
        if _is_help_display(item):
            return item.get("text", "")
    return ""


def _extract_snomed_id(answer_value_set: str | None) -> str:
    """Extract a SNOMED CT concept ID from an answerValueSet URI if present."""
    if not answer_value_set:
        return ""
    m = re.search(r"SNOMEDCT[/:](\d+)", answer_value_set)
    return m.group(1) if m else ""


def _collect_answer_options(item: dict) -> str:
    """Collect inline answerOption display values as a comma-separated string."""
    options = item.get("answerOption", [])
    if not options:
        return ""
    displays = []
    for opt in options:
        vc = opt.get("valueCoding", {})
        display = vc.get("display", "")
        if display:
            displays.append(display)
    return ", ".join(displays)


def _fhir_type_to_hint(fhir_type: str) -> str:
    """Map FHIR Questionnaire item type to a FHIR path hint."""
    mapping = {
        "string": "string",
        "date": "date",
        "dateTime": "dateTime",
        "choice": "CodeableConcept",
        "quantity": "Quantity",
        "integer": "integer",
        "decimal": "decimal",
        "boolean": "boolean",
        "text": "string",
    }
    return mapping.get(fhir_type, fhir_type)


def parse_questionnaire(data: dict, reach: list[str]) -> list[dict]:
    """Parse a FHIR Questionnaire into a list of element dicts for preview.

    Args:
        data: The full FHIR Questionnaire JSON.
        reach: List of reach values selected by the user.

    Returns:
        A list of element dicts ready for preview/import.
    """
    results: list[dict] = []
    reach_segment = _normalize_segment(reach[0]) if reach else ""

    def walk(items: list[dict], group_path: list[str]) -> None:
        for item in items:
            item_type = item.get("type", "")
            text = item.get("text", "")
            sub_items = item.get("item", [])

            # Skip display-only items (help text)
            if item_type == "display":
                continue

            # Groups: descend with updated path
            if item_type == "group":
                walk(sub_items, group_path + [text])
                continue

            # Leaf item → dictionary element
            group_str = " > ".join(group_path) if group_path else "ungrouped"
            intention = _extract_intention(sub_items)
            snomed_id = _extract_snomed_id(item.get("answerValueSet"))
            answer_opts = _collect_answer_options(item)
            fhir_hint = _fhir_type_to_hint(item_type)

            # Build identifier: REACH_GROUP_PATH_DATANAME
            path_segments = [_normalize_segment(g) for g in group_path]
            name_segment = _normalize_segment(text)
            id_parts = ([reach_segment] if reach_segment else []) + path_segments + [name_segment]
            identifier = "_".join(p for p in id_parts if p)

            # Build description_medical from answer options and required flag
            medical_parts = []
            if answer_opts:
                medical_parts.append(f"Values: {answer_opts}")
            if item.get("answerValueSet"):
                medical_parts.append(f"ValueSet: {item['answerValueSet']}")
            if item.get("required"):
                medical_parts.append("Required: yes")
            if item.get("repeats"):
                medical_parts.append("Repeats: yes")

            element = {
                "identifier": identifier,
                "reach": reach,
                "group": group_str,
                "data_name": text,
                "data_name_fr": text,
                "snomed_ct": snomed_id,
                "snomed_expression": "",
                "loinc_code": "",
                "fhir_path": fhir_hint,
                "description_medical": "\n".join(medical_parts),
                "description_plain_fr": intention,
                "source_data": [],
                "extraction_type": "manual_entry",
                "extraction_details": "",
                "version": "1.0.0",
                "status": "draft",
                "steward": "",
                "technical_owner": "",
                # Extra fields for preview (not stored)
                "_linkId": item.get("linkId", ""),
                "_fhir_type": item_type,
                "_required": item.get("required", False),
            }
            results.append(element)

    walk(data.get("item", []), [])
    return results


def questionnaire_metadata(data: dict) -> dict:
    """Extract summary metadata from a FHIR Questionnaire."""
    return {
        "resourceType": data.get("resourceType", ""),
        "id": data.get("id", ""),
        "name": data.get("name", ""),
        "title": data.get("title", ""),
        "status": data.get("status", ""),
        "date": data.get("date", ""),
    }
