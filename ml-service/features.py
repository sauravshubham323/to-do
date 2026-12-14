"""Shared feature engineering for training and inference.

Every feature here is known at the moment a task is created. Outcome columns
from the historical export (Deadline, Date Shifted, Date Completed, shift
counts, completion difference, actual duration, is_delayed) are deliberately
excluded so the models cannot learn from the future.
"""

from __future__ import annotations

import datetime as _dt
import re

import numpy as np
import pandas as pd

CATEGORIES = [
    "Data Engineering & AI",
    "DevOps & Infrastructure",
    "Finance & Compliance",
    "Software Engineering",
    "Operations",
    "Quality Assurance",
    "Marketing & Content",
    "Product Design",
]

PRIORITY_MAP = {
    "low": "Low",
    "normal": "Medium",
    "medium": "Medium",
    "high": "High",
    "urgent": "Urgent",
    "critical": "Urgent",
}

CADENCE_MAP = {
    "daily": "Daily",
    "weekly": "Weekly",
    "bi-weekly": "Bi-weekly",
    "biweekly": "Bi-weekly",
    "fortnightly": "Bi-weekly",
    "monthly": "Monthly",
    "none": "none",
    "no": "none",
    "": "none",
}

CATEGORICAL_FEATURES = ["priority", "category", "cadence", "verb"]
NUMERIC_FEATURES = [
    "lead_days",
    "is_repeated",
    "has_due_date",
    "creation_month",
    "creation_dow",
    "creation_day",
    "name_words",
    "name_chars",
]
FEATURE_COLUMNS = CATEGORICAL_FEATURES + NUMERIC_FEATURES

DEFAULT_CATEGORY = "Software Engineering"


def parse_date(value) -> pd.Timestamp:
    """Parse ISO, DMY, or slash-separated dates into a normalized timestamp."""
    if value is None:
        return pd.NaT
    if isinstance(value, pd.Timestamp):
        return value.normalize()
    if isinstance(value, _dt.datetime):
        return pd.Timestamp(value).normalize()
    if isinstance(value, _dt.date):
        return pd.Timestamp(value).normalize()
    if isinstance(value, float) and np.isnan(value):
        return pd.NaT

    text = str(value).strip()
    if not text or text.lower() in {"nan", "none", "nat", "null"}:
        return pd.NaT

    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%Y/%m/%d", "%d/%m/%Y", "%m/%d/%Y"):
        try:
            return pd.Timestamp(_dt.datetime.strptime(text, fmt)).normalize()
        except ValueError:
            continue

    parsed = pd.to_datetime(text, errors="coerce")
    if pd.isna(parsed):
        return pd.NaT
    return pd.Timestamp(parsed).normalize()


def normalize_priority(value) -> str:
    return PRIORITY_MAP.get(str(value or "").strip().lower(), "Medium")


def normalize_category(value) -> str:
    text = str(value or "").strip()
    for category in CATEGORIES:
        if text.lower() == category.lower():
            return category
    return DEFAULT_CATEGORY


def normalize_cadence(value, is_repeated) -> str:
    text = str(value or "").strip().lower()
    if text in CADENCE_MAP:
        return CADENCE_MAP[text]
    return "Weekly" if is_repeated else "none"


def _truthy(value) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return False
    return str(value).strip().lower() in {"1", "true", "yes", "y"}


def build_feature_frame(records: list[dict]) -> pd.DataFrame:
    """Turn task drafts (API payloads) into the model's feature frame."""
    rows: list[dict] = []

    for record in records:
        created = parse_date(record.get("created_date"))
        due = parse_date(record.get("due_date"))
        if pd.isna(created):
            created = pd.Timestamp.now().normalize()

        lead_days = float((due - created).days) if not pd.isna(due) else np.nan
        if not np.isnan(lead_days) and lead_days < 0:
            lead_days = 0.0

        name = str(record.get("task_name") or "").strip()
        tokens = re.findall(r"[A-Za-z0-9]+", name)
        verb = tokens[0].lower() if tokens else "unknown"

        repeated = _truthy(record.get("is_repeated"))
        cadence = normalize_cadence(record.get("repeat_cadence"), repeated)

        rows.append(
            {
                "priority": normalize_priority(record.get("priority")),
                "category": normalize_category(record.get("category")),
                "cadence": cadence,
                "verb": verb,
                "lead_days": lead_days,
                "is_repeated": 1 if repeated or cadence != "none" else 0,
                "has_due_date": 0 if pd.isna(due) else 1,
                "creation_month": int(created.month),
                "creation_dow": int(created.dayofweek),
                "creation_day": int(created.day),
                "name_words": len(tokens),
                "name_chars": len(name),
            }
        )

    return pd.DataFrame(rows, columns=FEATURE_COLUMNS)


def dataset_to_records(frame: pd.DataFrame) -> list[dict]:
    """Map the historical spreadsheet columns onto the API record shape."""
    records: list[dict] = []
    for values in frame.to_dict("records"):
        records.append(
            {
                "task_name": values["Task Name"],
                "priority": values["Priority"],
                "category": values["Category"],
                "created_date": values["Task Creation Date"],
                "due_date": values["Due Date"],
                "is_repeated": values["is_repeated"],
                "repeat_cadence": values["Repeated Task"],
            }
        )
    return records


def build_dataset_frame(frame: pd.DataFrame) -> pd.DataFrame:
    return build_feature_frame(dataset_to_records(frame))
