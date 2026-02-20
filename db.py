import sqlite3
import json
from pathlib import Path

DB_PATH = Path(__file__).parent / "data_dict.db"

_DEFAULT_CONFIG: dict[str, list[str]] = {
    "reach":  ["transversal", "lung", "colon", "ovary", "breast", "liver", "pancreas", "head and neck"],
    "group":  ["demographics", "biology", "tumor", "treatment", "outcome", "surgery"],
    "source": [],
}


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_conn() as conn:
        # ── elements table ─────────────────────────────────────────────────
        conn.execute("""
            CREATE TABLE IF NOT EXISTS elements (
                id                   INTEGER PRIMARY KEY AUTOINCREMENT,
                identifier           TEXT NOT NULL UNIQUE,
                reach                TEXT NOT NULL DEFAULT '[]',
                grp                  TEXT NOT NULL,
                data_name            TEXT NOT NULL,
                data_name_fr         TEXT,
                snomed_ct            TEXT,
                snomed_expression    TEXT,
                loinc_code           TEXT,
                fhir_path            TEXT,
                description_medical  TEXT NOT NULL DEFAULT '',
                description_plain_fr TEXT NOT NULL DEFAULT '',
                source_data          TEXT NOT NULL DEFAULT '[]',
                extraction_type      TEXT NOT NULL,
                extraction_details   TEXT,
                version              TEXT NOT NULL DEFAULT '1.0.0',
                status               TEXT NOT NULL DEFAULT 'draft',
                steward              TEXT NOT NULL DEFAULT '',
                technical_owner      TEXT NOT NULL DEFAULT ''
            )
        """)

        # ── column migrations ──────────────────────────────────────────────
        existing = {row[1] for row in conn.execute("PRAGMA table_info(elements)")}
        for col, ddl in [
            ("fhir_path",   "ALTER TABLE elements ADD COLUMN fhir_path TEXT"),
            ("data_name_fr","ALTER TABLE elements ADD COLUMN data_name_fr TEXT"),
            ("loinc_code",  "ALTER TABLE elements ADD COLUMN loinc_code TEXT"),
        ]:
            if col not in existing:
                conn.execute(ddl)

        # ── reach migration: scalar TEXT → JSON array ──────────────────────
        conn.execute(
            "UPDATE elements SET reach = json_array(reach) WHERE reach NOT LIKE '[%'"
        )

        # ── config_list table ──────────────────────────────────────────────
        conn.execute("""
            CREATE TABLE IF NOT EXISTS config_list (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                list_name  TEXT NOT NULL,
                value      TEXT NOT NULL,
                sort_order INTEGER NOT NULL DEFAULT 0,
                UNIQUE(list_name, value)
            )
        """)

        # Seed defaults only when a list is completely empty
        for list_name, values in _DEFAULT_CONFIG.items():
            count = conn.execute(
                "SELECT COUNT(*) FROM config_list WHERE list_name = ?", (list_name,)
            ).fetchone()[0]
            if count == 0:
                for i, v in enumerate(values):
                    conn.execute(
                        "INSERT OR IGNORE INTO config_list (list_name, value, sort_order) VALUES (?,?,?)",
                        (list_name, v, i),
                    )

        conn.commit()


# ── element helpers ────────────────────────────────────────────────────────

def _row_to_dict(row: sqlite3.Row) -> dict:
    d = dict(row)
    d["source_data"] = json.loads(d["source_data"])
    reach = d["reach"]
    d["reach"] = json.loads(reach) if reach.startswith("[") else [reach]
    d["group"] = d.pop("grp")
    return d


def _build_where(filters: dict) -> tuple[str, list]:
    clauses, params = [], []
    if filters.get("reach"):
        clauses.append(
            "EXISTS (SELECT 1 FROM json_each(reach) WHERE value = ?)"
        )
        params.append(filters["reach"])
    if filters.get("group"):
        clauses.append("grp = ?")
        params.append(filters["group"])
    if filters.get("identifier"):
        clauses.append("identifier LIKE ?")
        params.append(f"%{filters['identifier']}%")
    if filters.get("status"):
        clauses.append("status = ?")
        params.append(filters["status"])
    where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    return where, params


ALLOWED_SORT_COLS = {
    "id", "identifier", "grp", "data_name",
    "version", "status", "steward", "extraction_type",
}


def list_elements(filters: dict, sort_by: str = "id", sort_dir: str = "asc") -> list[dict]:
    col = sort_by if sort_by in ALLOWED_SORT_COLS else "id"
    direction = "ASC" if sort_dir.lower() != "desc" else "DESC"
    where, params = _build_where(filters)
    with get_conn() as conn:
        rows = conn.execute(
            f"SELECT * FROM elements {where} ORDER BY {col} {direction}",
            params,
        ).fetchall()
    return [_row_to_dict(r) for r in rows]


def get_element(element_id: int) -> dict | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM elements WHERE id = ?", (element_id,)).fetchone()
    return _row_to_dict(row) if row else None


def get_element_by_identifier(identifier: str) -> dict | None:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM elements WHERE identifier = ?", (identifier,)
        ).fetchone()
    return _row_to_dict(row) if row else None


def _serialize(d: dict) -> dict:
    d["grp"] = d.pop("group")
    d["source_data"] = json.dumps(d.get("source_data", []))
    d["reach"] = json.dumps(d.get("reach", []))
    return d


def create_element(data: dict) -> dict:
    d = _serialize(data.copy())
    with get_conn() as conn:
        cur = conn.execute(
            """INSERT INTO elements
               (identifier, reach, grp, data_name, data_name_fr,
                snomed_ct, snomed_expression, loinc_code, fhir_path,
                description_medical, description_plain_fr, source_data,
                extraction_type, extraction_details,
                version, status, steward, technical_owner)
               VALUES
               (:identifier, :reach, :grp, :data_name, :data_name_fr,
                :snomed_ct, :snomed_expression, :loinc_code, :fhir_path,
                :description_medical, :description_plain_fr, :source_data,
                :extraction_type, :extraction_details,
                :version, :status, :steward, :technical_owner)
            """,
            d,
        )
        conn.commit()
        return get_element(cur.lastrowid)


def update_element(element_id: int, data: dict) -> dict | None:
    existing = get_element(element_id)
    if not existing:
        return None
    merged = _serialize({**existing, **data})
    with get_conn() as conn:
        conn.execute(
            """UPDATE elements SET
               identifier=:identifier, reach=:reach, grp=:grp,
               data_name=:data_name, data_name_fr=:data_name_fr,
               snomed_ct=:snomed_ct, snomed_expression=:snomed_expression,
               loinc_code=:loinc_code, fhir_path=:fhir_path,
               description_medical=:description_medical,
               description_plain_fr=:description_plain_fr,
               source_data=:source_data, extraction_type=:extraction_type,
               extraction_details=:extraction_details,
               version=:version, status=:status,
               steward=:steward, technical_owner=:technical_owner
               WHERE id=:id
            """,
            {**merged, "id": element_id},
        )
        conn.commit()
    return get_element(element_id)


def delete_element(element_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM elements WHERE id = ?", (element_id,))
        conn.commit()
    return cur.rowcount > 0


# ── config_list CRUD ───────────────────────────────────────────────────────

def get_config_list(list_name: str) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, value, sort_order FROM config_list WHERE list_name=? ORDER BY sort_order, value",
            (list_name,),
        ).fetchall()
    return [dict(r) for r in rows]


def add_config_item(list_name: str, value: str) -> dict:
    with get_conn() as conn:
        max_order = conn.execute(
            "SELECT COALESCE(MAX(sort_order), -1) FROM config_list WHERE list_name=?", (list_name,)
        ).fetchone()[0]
        cur = conn.execute(
            "INSERT INTO config_list (list_name, value, sort_order) VALUES (?,?,?)",
            (list_name, value.strip(), max_order + 1),
        )
        conn.commit()
        row = conn.execute(
            "SELECT id, value, sort_order FROM config_list WHERE id=?", (cur.lastrowid,)
        ).fetchone()
    return dict(row)


def update_config_item(item_id: int, value: str) -> dict | None:
    with get_conn() as conn:
        conn.execute(
            "UPDATE config_list SET value=? WHERE id=?", (value.strip(), item_id)
        )
        conn.commit()
        row = conn.execute(
            "SELECT id, value, sort_order FROM config_list WHERE id=?", (item_id,)
        ).fetchone()
    return dict(row) if row else None


def delete_config_item(item_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM config_list WHERE id=?", (item_id,))
        conn.commit()
    return cur.rowcount > 0
