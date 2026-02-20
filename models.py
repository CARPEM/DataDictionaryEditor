from typing import Optional
from pydantic import BaseModel, field_validator

ExtractionType = str  # kept open; validation via closed list in UI
StatusType = str      # "draft" | "validated" | "deprecated"


class ElementBase(BaseModel):
    identifier: str
    reach: list[str]
    group: str
    data_name: str
    data_name_fr: Optional[str] = None
    snomed_ct: Optional[str] = None
    snomed_expression: Optional[str] = None
    loinc_code: Optional[str] = None
    fhir_path: Optional[str] = None
    description_medical: str = ""
    description_plain_fr: str = ""
    source_data: list[str] = []
    extraction_type: str
    extraction_details: Optional[str] = None
    version: str = "1.0.0"
    status: str = "draft"
    steward: str = ""
    technical_owner: str = ""

    @field_validator("identifier")
    @classmethod
    def identifier_not_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("identifier must not be empty")
        return v.strip()

    @field_validator("data_name")
    @classmethod
    def data_name_not_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("data_name must not be empty")
        return v.strip()

    @field_validator("reach")
    @classmethod
    def reach_not_empty(cls, v: list[str]) -> list[str]:
        if not v:
            raise ValueError("at least one reach value is required")
        return v


class ElementCreate(ElementBase):
    pass


class ElementUpdate(ElementBase):
    pass


class ElementOut(ElementBase):
    id: int

    model_config = {"from_attributes": True}


class ConfigItemIn(BaseModel):
    value: str
