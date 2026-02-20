Create a web-application to manage a data dictionary in a webapp.

# Objectives

The objective of the application is to provide a simple, single-page web interface that enables clinicians, data engineers and patients to collaboratively create, edit, govern, and export a structured oncology data dictionary.
The tool must allow tabular visualization and inline editing of standardized data elements (including semantic mappings such as SNOMED CT and FHIR), support filtering and validation to ensure data quality and consistency, and generate interoperable YAML files compatible with ingestion into DataHub, thereby facilitating clear communication, semantic alignment, and robust metadata governance across clinical, technical, and patient-facing stakeholders.
The data dictionary will be synchronized with git to manage the version of the dictionary elements.

# Stack

| Layer | Technology |
|---|---|
| Backend | Python 3.12, FastAPI |
| Database | SQLite (single file `data_dict.db`) |
| Frontend | Vanilla HTML / CSS / JS (no framework, no build step) |
| YAML | PyYAML |
| Git | subprocess → system git CLI |
| SNOMED CT | SNOMED International Snowstorm public API (proxied by backend) |

# Architecture

```
data_dict/
├── main.py          # FastAPI app + all routes
├── db.py            # SQLite schema, migrations, CRUD helpers
├── models.py        # Pydantic models (validation)
├── export.py        # YAML serialization, ZIP builder, patient CSV builder
├── fhir_import.py   # FHIR Questionnaire parser — extracts elements from uploaded JSON
├── git_utils.py     # git add/commit via subprocess
├── requirements.txt
├── data_dict.db     # SQLite database (runtime, not committed)
├── import/          # Example FHIR Questionnaire files
│   └── carpem_quest.json
├── static/
│   ├── index.html   # Single page (three tabs: Dictionary, Import, Admin)
│   ├── style.css    # Minimal hand-written CSS
│   └── app.js       # Vanilla JS: fetch API, table, modal, SNOMED search, import
└── output/          # Git-tracked directory — one .yml file per identifier
    └── .git/
```

## Running the app

```bash
pip install -r requirements.txt
uvicorn main:app --reload
# → http://localhost:8000
```

# Core Features

Feature|Description
Table visualization|Display all data elements with all fields; truncated cells show full value on hover
Modal editing|Full form modal to create or edit elements (not inline cells)
Auto-identifier|Identifier auto-generated as `<REACH>_<GROUP>_<DATA_NAME>` (normalized, uppercase) when creating; regenerate button (↻) always available
Add new row|"+ Add element" button opens the creation modal
Delete row|Delete button per row with confirmation
Filtering|By identifier (fuzzy), reach, group, status
Sorting|Click any column header to sort asc/desc
Validation|Required fields + enum control on both client and server (Pydantic)
SNOMED CT search|🔍 button opens an inline search panel powered by the Snowstorm API; results show preferred term, concept ID, FSN; selecting a concept populates both `snomed_ct` and `snomed_expression`
Export YAML|↑ button per row — writes `output/<identifier>.yml` and auto-commits to git
Bulk Export|Downloads a ZIP of all YAML files and auto-commits all to git in one commit
Patient export|Downloads `dictionnaire_patient.csv` — two columns only: French name and plain French description; UTF-8 BOM for Excel compatibility
FHIR import|Import tab: upload a FHIR Questionnaire JSON, preview extracted elements in a table with checkboxes, and bulk-create selected elements into the dictionary

# Data elements

```typescript
OncologyDataElement {
  identifier: string;                  // auto-generated: <REACH>_<GROUP>_<DATA_NAME>
  reach: "transversal" | "lung" | "colon" | "ovary" | "breast" | "liver" | "pancreas" | "head and neck" | string;
  group: "demographics" | "biology" | "tumor" | "treatment" | "outcome" | "surgery" | string;
  data_name: string;
  data_name_fr?: string;               // French name (used in patient export)
  snomed_ct?: string;                  // concept ID, searchable via Snowstorm API
  snomed_expression?: string;          // full SNOMED CT expression / FSN
  fhir_path?: string;                  // e.g. "Observation.valueQuantity"
  description_medical: string;
  description_plain_fr: string;        // plain-language French description (used in patient export)
  source_data: string[];
  extraction_type:
    | "direct_copy"
    | "structured_query"
    | "nlp_regex"
    | "transformer"
    | "LLM"
    | "manual_entry";
  extraction_details?: string;
  version: string;
  status: "draft" | "validated" | "deprecated";
  steward: string;
  technical_owner: string;
}
```

# API endpoints

| Method | Path | Description |
|---|---|---|
| GET | `/elements` | List elements (filter: `reach`, `group`, `identifier`, `status`; sort: `sort_by`, `sort_dir`) |
| POST | `/elements` | Create element |
| PUT | `/elements/{id}` | Update element |
| DELETE | `/elements/{id}` | Delete element |
| POST | `/export/bulk` | Export all YAML files, git commit, return ZIP |
| GET | `/export/patient` | Return patient CSV (`data_name_fr` + `description_plain_fr`) |
| POST | `/export/{id}` | Export single YAML file, git commit |
| GET | `/snomed/search?term=` | Proxy to Snowstorm API, returns list of `{conceptId, pt, fsn}` |
| POST | `/import/fhir-questionnaire` | Upload & parse a FHIR Questionnaire JSON — returns metadata + preview elements (not saved) |
| POST | `/import/fhir-questionnaire/confirm` | Create selected elements from a parsed import; skips duplicate identifiers |

# YAML output format

`output/<identifier>.yml`

```yaml
identifier: LUNG_TUMOR_CLINICAL_TNM_STAGE
reach: lung
group: tumor
data_name: Clinical TNM Stage
data_name_fr: Stade TNM clinique
snomed_ct: 399504009
snomed_expression: Clinical TNM stage finding (finding)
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
  details: SQL from ONC_STAGE_TABLE, commit 45fa21
version: 1.0.0
status: validated
steward: Dr Dupont
technical_owner: Data Team Oncology
```

Optional fields (`data_name_fr`, `snomed_ct`, `snomed_expression`, `fhir_path`, `extraction.details`) are omitted from the YAML when empty.

# Patient CSV export format

`dictionnaire_patient.csv` (UTF-8 with BOM, sorted by group)

```csv
"Nom (FR)","Description (FR)"
"Stade TNM clinique","Stade du cancer évalué avant le traitement."
```

Only rows where at least one French field is filled are included.

# Git integration

- The `output/` directory is an independent git repository initialised automatically on first run.
- A default git author (`Data Dictionary <data-dict@local>`) is configured automatically if none is set.
- Single export: commits the one YAML file with message `export: <identifier> v<version>`.
- Bulk export: commits all YAML files in a single commit with message `bulk export: N elements`.

# FHIR Questionnaire import

The **Import** tab allows prepopulating the dictionary from a FHIR Questionnaire JSON file.

## Workflow

1. Open the **Import** tab.
2. Select one or more **Reach** values to assign to imported elements.
3. Upload a FHIR Questionnaire `.json` file (example: `import/carpem_quest.json`).
4. Click **Parse questionnaire** — the backend recursively walks the item tree and extracts leaf data items.
5. Review the preview table: group path, name, FHIR type, generated identifier, description, SNOMED CT code.
6. Select or deselect individual rows (or use Select all / Select none).
7. Click **Import selected** — elements are created in the database; duplicates (by identifier) are skipped.

## Mapping rules

- **Group**: full hierarchy path joined with ` > ` (e.g. `Cancer > Stade oncologique`).
- **Identifier**: auto-generated as `<REACH>_<GROUP_PATH>_<DATA_NAME>` (normalized, uppercase).
- **data_name / data_name_fr**: from item `text`.
- **description_plain_fr**: from the help-button display sub-item (intention text).
- **snomed_ct**: extracted from `answerValueSet` if it contains a SNOMED CT URI.
- **description_medical**: inline `answerOption` values and valueSet references.
- **fhir_path**: mapped from FHIR item type (`string`, `date`, `choice` → `CodeableConcept`, `quantity` → `Quantity`).
- **Defaults**: `extraction_type` = `manual_entry`, `status` = `draft`, `version` = `1.0.0`.