# DataDictionaryEditor

A lightweight, single-page web application for managing a structured **oncology data dictionary**. It lets clinicians, data engineers, and patient representatives collaboratively create, edit, govern, and export standardized data elements — with semantic mappings (SNOMED CT, FHIR, LOINC) and automatic YAML export compatible with [DataHub](https://datahubproject.io/).

---

## Features

| Feature | Description |
|---|---|
| **Table view** | All data elements in a sortable, filterable table; truncated cells show full value on hover |
| **Column picker** | Show/hide individual columns to focus on what matters |
| **Modal editing** | Full-form modal to create or edit elements |
| **Auto-identifier** | Identifier auto-generated as `<REACH>_<GROUP>_<DATA_NAME>` (normalized, uppercase); ↻ regenerate button always available |
| **Filtering** | By identifier (fuzzy text), reach, group, and status |
| **Sorting** | Click any column header to sort ascending/descending |
| **SNOMED CT search** | Inline concept search powered by the [Snowstorm public API](https://browser.ihtsdotools.org); populates both concept ID and FSN |
| **LOINC & FHIR fields** | Store LOINC code and FHIR path alongside each element |
| **FHIR import** | Import data elements from a FHIR Questionnaire JSON file — parse, preview, select, and bulk-create |
| **Admin tab** | Manage configurable closed lists for Reach, Group, and Data Sources |
| **Multi-reach** | A data element can belong to several reach values simultaneously |
| **YAML export** | Per-element YAML export committed to git automatically |
| **Bulk export** | ZIP of all YAML files, committed to git in one commit |
| **Patient export** | `dictionnaire_patient.csv` — French name + plain French description only; UTF-8 BOM for Excel |
| **Git versioning** | The `output/` directory is an independent git repo; every export is auto-committed |

---

## Stack

| Layer | Technology |
|---|---|
| Backend | Python 3.12, FastAPI |
| Database | SQLite (`data_dict.db`) |
| Frontend | Vanilla HTML / CSS / JS — no framework, no build step |
| YAML | PyYAML |
| Git | subprocess → system `git` CLI |
| SNOMED CT | SNOMED International Snowstorm public API (called directly from the browser) |

---

## Project structure

```
DataDictionaryEditor/
├── main.py            # FastAPI app — all HTTP routes
├── db.py              # SQLite schema, additive migrations, CRUD helpers
├── models.py          # Pydantic v2 request/response models
├── export.py          # YAML serialization, ZIP builder, patient CSV builder
├── fhir_import.py     # FHIR Questionnaire parser — extracts elements from uploaded JSON
├── git_utils.py       # git add/commit via subprocess
├── requirements.txt
├── import/            # Example FHIR Questionnaire files
│   └── carpem_quest.json
├── static/
│   ├── index.html     # Single-page app (three tabs: Dictionary + Import + Admin)
│   ├── style.css      # Hand-written CSS, no framework
│   └── app.js         # Vanilla JS: fetch API, table render, modal, SNOMED search, import, admin CRUD
└── output/            # Independent git repo — one .yml per identifier
    └── .git/
```

> `data_dict.db` is created at runtime and should not be committed.

---

## Getting started

**Prerequisites:** Python 3.10+, `git`

```bash
# 1. Clone
git clone https://github.com/CARPEM/DataDictionaryEditor.git
cd DataDictionaryEditor

# 2. Install dependencies
pip install -r requirements.txt

# 3. Run
uvicorn main:app --reload

# → open http://localhost:8000
```

The SQLite database and the `output/` git repository are created automatically on first run.

---

## Data model

Each data element (`OncologyDataElement`) has the following fields:

| Field | Type | Description |
|---|---|---|
| `identifier` | `string` | Auto-generated: `<REACH>_<GROUP>_<DATA_NAME>` |
| `reach` | `string[]` | Clinical scope (e.g. `transversal`, `lung`, `breast`) |
| `group` | `string` | Thematic group (e.g. `demographics`, `tumor`, `treatment`) |
| `data_name` | `string` | English variable name |
| `data_name_fr` | `string?` | French variable name (used in patient export) |
| `snomed_ct` | `string?` | SNOMED CT concept ID |
| `snomed_expression` | `string?` | SNOMED CT FSN or full expression |
| `loinc_code` | `string?` | LOINC code |
| `fhir_path` | `string?` | FHIR path (e.g. `Observation.valueQuantity`) |
| `description_medical` | `string` | Clinical/technical description |
| `description_plain_fr` | `string` | Plain-language French description (used in patient export) |
| `source_data` | `string[]` | Data sources (configurable closed list) |
| `extraction_type` | `enum` | `direct_copy`, `structured_query`, `nlp_regex`, `transformer`, `LLM`, `manual_entry` |
| `extraction_details` | `string?` | Free-text extraction details |
| `version` | `string` | Semantic version (e.g. `1.0.0`) |
| `status` | `enum` | `draft`, `validated`, `deprecated` |
| `steward` | `string` | Clinical data steward |
| `technical_owner` | `string` | Technical owner |

---

## API reference

| Method | Path | Description |
|---|---|---|
| `GET` | `/elements` | List elements — filter by `reach`, `group`, `identifier`, `status`; sort via `sort_by`, `sort_dir` |
| `POST` | `/elements` | Create element |
| `PUT` | `/elements/{id}` | Update element |
| `DELETE` | `/elements/{id}` | Delete element |
| `POST` | `/export/{id}` | Export single YAML + git commit |
| `POST` | `/export/bulk` | Export all YAML files, git commit, return ZIP |
| `GET` | `/export/patient` | Return patient CSV |
| `GET` | `/config/{list}` | Get items for a config list (`reach`, `group`, `source`) |
| `POST` | `/config/{list}` | Add item to a config list |
| `PUT` | `/config/{list}/{id}` | Rename config list item |
| `DELETE` | `/config/{list}/{id}` | Remove config list item |
| `POST` | `/import/fhir-questionnaire` | Upload & parse a FHIR Questionnaire JSON — returns preview elements |
| `POST` | `/import/fhir-questionnaire/confirm` | Create selected elements from a parsed import |

---

## FHIR Questionnaire import

The **Import** tab lets you prepopulate the dictionary from a [FHIR Questionnaire](https://www.hl7.org/fhir/questionnaire.html) JSON file.

### Workflow

1. Open the **Import** tab.
2. Select one or more **Reach** values to assign to imported elements.
3. Upload a FHIR Questionnaire `.json` file (an example is provided in `import/carpem_quest.json`).
4. Click **Parse questionnaire** — the backend recursively walks the item tree and extracts all leaf data items.
5. Review the **preview table**: group path, name, FHIR type, generated identifier, description, and SNOMED CT code.
6. **Select or deselect** individual rows (or use Select all / Select none).
7. Click **Import selected** — chosen elements are created in the database. Duplicates (by identifier) are skipped.

### Mapping

| FHIR Questionnaire field | Dictionary element field |
|---|---|
| Nested group hierarchy (e.g. `Cancer > Stade oncologique`) | `group` |
| `item.text` | `data_name` and `data_name_fr` |
| Generated from reach + group path + name | `identifier` |
| `item.type` (`string`, `date`, `choice`, `quantity`, …) | `fhir_path` hint |
| Help-button display sub-item `.text` (intention) | `description_plain_fr` |
| `answerValueSet` with SNOMED CT URI | `snomed_ct` (concept ID) |
| `answerOption` inline values | `description_medical` |
| User-selected reach | `reach` |
| — | `extraction_type` = `manual_entry`, `status` = `draft`, `version` = `1.0.0` |

---

## YAML output format

Each exported file is saved as `output/<identifier>.yml`:

```yaml
identifier: LUNG_TUMOR_CLINICAL_TNM_STAGE
reach:
  - lung
group: tumor
data_name: Clinical TNM Stage
data_name_fr: Stade TNM clinique
snomed_ct: 399504009
snomed_expression: Clinical TNM stage finding (finding)
loinc_code: 21908-9
fhir_path: Observation.valueCodeableConcept
description_medical: >
  Clinical assessment of tumor stage prior to treatment.
description_plain_fr: >
  Stade du cancer évalué avant le traitement.
source_data:
  - Oncology EHR
  - MDT report
extraction:
  type: structured_query
  details: SQL from ONC_STAGE_TABLE
version: 1.0.0
status: validated
steward: Dr Dupont
technical_owner: Data Team Oncology
```

Optional fields are omitted when empty.

---

## Patient CSV format

`dictionnaire_patient.csv` — UTF-8 with BOM (Excel-compatible), sorted by group:

```csv
"Nom (FR)","Description (FR)"
"Stade TNM clinique","Stade du cancer évalué avant le traitement."
```

Only rows where at least one French field is filled are included.

---

## Git integration

- `output/` is an independent git repository, initialised automatically on first run.
- A default author (`Data Dictionary <data-dict@local>`) is set automatically if none is configured.
- **Single export** commits with message: `export: <identifier> v<version>`
- **Bulk export** commits all files in one commit: `bulk export: N elements`

---

## License

*To be defined.*
