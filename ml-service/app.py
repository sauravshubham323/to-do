"""FastAPI inference service for the task delay and duration models.

Run locally:
    uvicorn app:app --host 127.0.0.1 --port 8000

The service loads the joblib artifacts produced by train.py. If the artifacts
are missing it reports itself as unhealthy instead of returning made-up values.
"""

from __future__ import annotations

import json
import math
import os
import time
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

import joblib
import numpy as np
import pandas as pd
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from features import (
    DEFAULT_CATEGORY,
    FEATURE_COLUMNS,
    NUMERIC_FEATURES,
    build_feature_frame,
)

ROOT = Path(__file__).resolve().parent
MODELS_DIR = Path(os.getenv("MODELS_DIR", ROOT / "models"))
API_KEY = os.getenv("ML_API_KEY", "").strip()
SERVICE_VERSION = "1.0.0"

DELAY_MODEL = None
DURATION_MODEL = None
DURATION_LOW = None
DURATION_HIGH = None
METADATA: dict = {}
LOAD_ERROR = ""
STARTED_AT = time.time()

MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

FEATURE_LABELS = {
    "priority": "priority",
    "category": "task category",
    "cadence": "repeat cadence",
    "verb": "task action",
    "lead_days": "time allocated before the due date",
    "is_repeated": "recurring task",
    "has_due_date": "due date set",
    "creation_month": "month the task is created",
    "creation_dow": "weekday the task is created",
    "creation_day": "day of the month the task is created",
    "name_words": "task title length",
    "name_chars": "task title length",
}

RISK_ORDER = {"low": 0, "moderate": 1, "high": 2, "critical": 3}


class TaskFeatures(BaseModel):
    task_name: str = Field(default="", max_length=300)
    priority: str = Field(default="normal", max_length=30)
    category: str = Field(default=DEFAULT_CATEGORY, max_length=80)
    created_date: date | None = None
    due_date: date | None = None
    is_repeated: bool = False
    repeat_cadence: str | None = Field(default=None, max_length=30)


class DeadlineRequest(TaskFeatures):
    start_date: date | None = None


class ExistingTask(TaskFeatures):
    id: str = Field(min_length=1, max_length=120)


class ExistingTasksRequest(BaseModel):
    tasks: list[ExistingTask] = Field(min_length=1, max_length=500)


class Factor(BaseModel):
    feature: str
    label: str
    direction: Literal["increases", "reduces"]
    impact_points: float
    detail: str


class DelayResponse(BaseModel):
    delay_probability: float
    risk_level: Literal["low", "moderate", "high", "critical"]
    prediction: int
    explanation: str
    factors: list[Factor]
    threshold: float
    model_name: str
    model_version: str


class DurationResponse(BaseModel):
    estimated_duration_days: float
    uncertainty_range: dict
    model_name: str
    model_version: str


class DeadlineResponse(BaseModel):
    recommended_deadline: str
    estimated_duration_days: float
    recommended_buffer_days: int
    delay_probability: float
    risk_level: str
    recommendation_reason: str
    uncertainty_range: dict
    model_version: str


class TaskAnalysis(BaseModel):
    delay: DelayResponse
    duration: DurationResponse
    deadline: DeadlineResponse


class ExistingPrediction(BaseModel):
    id: str
    delay_probability: float
    risk_level: str
    prediction: int
    estimated_duration_days: float
    uncertainty_range: dict
    recommended_deadline: str
    explanation: str


class ExistingTasksResponse(BaseModel):
    predictions: list[ExistingPrediction]
    model_version: str


def load_models() -> None:
    global DELAY_MODEL, DURATION_MODEL, DURATION_LOW, DURATION_HIGH, METADATA, LOAD_ERROR

    try:
        metadata_path = MODELS_DIR / "metadata.json"
        if not metadata_path.exists():
            raise FileNotFoundError(f"metadata.json not found in {MODELS_DIR}")
        METADATA = json.loads(metadata_path.read_text(encoding="utf-8"))

        DELAY_MODEL = joblib.load(MODELS_DIR / "delay_model.joblib")
        DURATION_MODEL = joblib.load(MODELS_DIR / "duration_model.joblib")
        DURATION_LOW = joblib.load(MODELS_DIR / "duration_low.joblib")
        DURATION_HIGH = joblib.load(MODELS_DIR / "duration_high.joblib")
        LOAD_ERROR = ""
    except Exception as exc:  # noqa: BLE001 - surfaced through /health
        DELAY_MODEL = DURATION_MODEL = DURATION_LOW = DURATION_HIGH = None
        LOAD_ERROR = f"{type(exc).__name__}: {exc}"


def models_ready() -> bool:
    return all(
        model is not None
        for model in (DELAY_MODEL, DURATION_MODEL, DURATION_LOW, DURATION_HIGH)
    )


def require_key(x_api_key: str | None = Header(default=None)) -> None:
    if API_KEY and x_api_key != API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing API key.")


def ensure_ready() -> None:
    if not models_ready():
        raise HTTPException(
            status_code=503,
            detail=f"Models are not loaded. {LOAD_ERROR}".strip(),
        )


def record_of(payload: TaskFeatures) -> dict:
    return {
        "task_name": payload.task_name,
        "priority": payload.priority,
        "category": payload.category,
        "created_date": payload.created_date or date.today(),
        "due_date": payload.due_date,
        "is_repeated": payload.is_repeated,
        "repeat_cadence": payload.repeat_cadence,
    }


def frame_of(payload: TaskFeatures) -> pd.DataFrame:
    return build_feature_frame([record_of(payload)])


def risk_level(probability: float) -> str:
    if probability < 0.25:
        return "low"
    if probability < 0.50:
        return "moderate"
    if probability < 0.70:
        return "high"
    return "critical"


def detail_of(feature: str, value) -> str:
    if feature == "priority":
        return f"priority {value}"
    if feature == "category":
        return f"category {value}"
    if feature == "cadence":
        return "not a recurring task" if value == "none" else f"{value} cadence"
    if feature == "verb":
        return f"action '{value}'"
    if feature == "lead_days":
        return f"{float(value):.0f} days between creation and the due date"
    if feature == "is_repeated":
        return "recurring task" if int(value) == 1 else "one-off task"
    if feature == "has_due_date":
        return "a due date is set" if int(value) == 1 else "no due date was set"
    if feature == "creation_month":
        return f"created in {MONTHS[int(value) - 1]}"
    if feature == "creation_dow":
        return f"created on a {WEEKDAYS[int(value)]}"
    if feature == "creation_day":
        return f"created on day {int(value)} of the month"
    if feature in {"name_words", "name_chars"}:
        return f"{int(value)} characters in the title"
    return str(value)


def explain(payload: TaskFeatures, probability: float) -> tuple[str, list[Factor]]:
    """Occlusion explanation: replace one feature at a time with its reference
    value and measure how much the delay probability moves."""
    frame = frame_of(payload)
    references = METADATA.get("references", {})
    numeric_refs = references.get("numeric", {})
    categorical_refs = references.get("categorical", {})

    factors: list[Factor] = []
    for feature in FEATURE_COLUMNS:
        if feature in numeric_refs:
            reference = numeric_refs[feature]
        elif feature in categorical_refs:
            reference = categorical_refs[feature]
        else:
            continue

        current = frame.at[0, feature]
        if pd.isna(current):
            continue
        same = (
            abs(float(current) - float(reference)) < 1e-9
            if feature in NUMERIC_FEATURES
            else str(current) == str(reference)
        )
        if same:
            continue

        occluded = frame.copy()
        occluded.at[0, feature] = reference
        try:
            occluded_probability = float(DELAY_MODEL.predict_proba(occluded)[0, 1])
        except Exception:  # noqa: BLE001 - explanation must never break a prediction
            continue

        delta = probability - occluded_probability
        if abs(delta) < 0.005:
            continue
        factors.append(
            Factor(
                feature=feature,
                label=FEATURE_LABELS.get(feature, feature),
                direction="increases" if delta > 0 else "reduces",
                impact_points=round(delta * 100, 1),
                detail=detail_of(feature, current),
            )
        )

    factors.sort(key=lambda factor: abs(factor.impact_points), reverse=True)
    factors = factors[:4]

    if factors:
        pieces = [
            f"{factor.detail} ({'adds' if factor.direction == 'increases' else 'reduces'} "
            f"{abs(factor.impact_points):.1f} points)"
            for factor in factors
        ]
        explanation = (
            f"The model estimates a {probability * 100:.1f}% chance this task misses its "
            f"deadline. The strongest signals are: " + "; ".join(pieces) + "."
        )
    else:
        explanation = (
            f"The model estimates a {probability * 100:.1f}% chance this task misses its "
            "deadline. No single input moves the risk much from the historical baseline."
        )
    return explanation, factors


def delay_prediction(payload: TaskFeatures) -> DelayResponse:
    ensure_ready()
    frame = frame_of(payload)
    probability = float(DELAY_MODEL.predict_proba(frame)[0, 1])
    threshold = float(METADATA.get("delay", {}).get("threshold", 0.5))
    explanation, factors = explain(payload, probability)
    return DelayResponse(
        delay_probability=round(probability, 4),
        risk_level=risk_level(probability),
        prediction=int(probability >= threshold),
        explanation=explanation,
        factors=factors,
        threshold=threshold,
        model_name=str(METADATA.get("delay", {}).get("model", "unknown")),
        model_version=str(METADATA.get("version", "unknown")),
    )


def duration_prediction(payload: TaskFeatures) -> DurationResponse:
    ensure_ready()
    frame = frame_of(payload)
    point = float(DURATION_MODEL.predict(frame)[0])
    adjustment = float(
        METADATA.get("duration", {}).get("uncertainty", {}).get("conformal_adjustment_days", 0.0)
    )
    low = float(DURATION_LOW.predict(frame)[0]) - adjustment
    high = float(DURATION_HIGH.predict(frame)[0]) + adjustment

    low = max(1.0, min(low, point))
    high = max(high, point)
    return DurationResponse(
        estimated_duration_days=round(point, 1),
        uncertainty_range={
            "low": round(low, 1),
            "high": round(high, 1),
            "confidence": 0.8,
            "method": "conformalized quantile regression",
        },
        model_name=str(METADATA.get("duration", {}).get("model", "unknown")),
        model_version=str(METADATA.get("version", "unknown")),
    )


def deadline_recommendation(payload: DeadlineRequest) -> DeadlineResponse:
    delay = delay_prediction(payload)
    duration = duration_prediction(payload)
    uncertainty = duration.uncertainty_range

    point = float(duration.estimated_duration_days)
    high = float(uncertainty["high"])
    base_buffer = max(1, math.ceil(high - point))
    risk_extra = {"low": 0, "moderate": 1, "high": 2, "critical": 4}[delay.risk_level]
    buffer_days = base_buffer + risk_extra

    start = getattr(payload, "start_date", None) or date.today()
    total_days = max(1, math.ceil(point)) + buffer_days
    recommended = start + timedelta(days=total_days)

    reason = (
        f"The model estimates {point:.1f} days of work (80% range {uncertainty['low']:.1f}–"
        f"{uncertainty['high']:.1f} days). With a {delay.delay_probability * 100:.1f}% delay "
        f"risk ({delay.risk_level}), it adds a {buffer_days}-day buffer: {base_buffer} day(s) "
        f"for estimation uncertainty plus {risk_extra} day(s) for delay risk. Starting "
        f"{start.isoformat()}, that puts the recommended deadline at {recommended.isoformat()}."
    )

    return DeadlineResponse(
        recommended_deadline=recommended.isoformat(),
        estimated_duration_days=round(point, 1),
        recommended_buffer_days=buffer_days,
        delay_probability=delay.delay_probability,
        risk_level=delay.risk_level,
        recommendation_reason=reason,
        uncertainty_range=uncertainty,
        model_version=str(METADATA.get("version", "unknown")),
    )


@asynccontextmanager
async def lifespan(_: FastAPI):
    load_models()
    yield


app = FastAPI(
    title="Task ML Prediction API",
    description=(
        "Custom scikit-learn models trained on the historical task export: a delay "
        "classifier, a duration regressor, and a conformalized uncertainty interval."
    ),
    version=SERVICE_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/")
def root() -> dict:
    return {
        "service": "task-ml-prediction-api",
        "version": SERVICE_VERSION,
        "docs": "/docs",
        "health": "/health",
        "model_version": METADATA.get("version"),
    }


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok" if models_ready() else "degraded",
        "models_loaded": models_ready(),
        "load_error": LOAD_ERROR,
        "model_version": METADATA.get("version"),
        "service_version": SERVICE_VERSION,
        "uptime_seconds": round(time.time() - STARTED_AT, 1),
        "sklearn_version": METADATA.get("library_versions", {}).get("scikit_learn"),
        "dataset_rows": METADATA.get("dataset", {}).get("rows"),
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/model-performance", dependencies=[Depends(require_key)])
def model_performance() -> dict:
    if not METADATA:
        raise HTTPException(status_code=503, detail="Model metadata is not loaded.")
    return METADATA


@app.post("/predict-delay", response_model=DelayResponse, dependencies=[Depends(require_key)])
def predict_delay(payload: TaskFeatures) -> DelayResponse:
    return delay_prediction(payload)


@app.post("/predict-duration", response_model=DurationResponse, dependencies=[Depends(require_key)])
def predict_duration(payload: TaskFeatures) -> DurationResponse:
    return duration_prediction(payload)


@app.post("/recommend-deadline", response_model=DeadlineResponse, dependencies=[Depends(require_key)])
def recommend_deadline(payload: DeadlineRequest) -> DeadlineResponse:
    return deadline_recommendation(payload)


@app.post("/predict-task", response_model=TaskAnalysis, dependencies=[Depends(require_key)])
def predict_task(payload: DeadlineRequest) -> TaskAnalysis:
    return TaskAnalysis(
        delay=delay_prediction(payload),
        duration=duration_prediction(payload),
        deadline=deadline_recommendation(payload),
    )


@app.post(
    "/predict-existing-tasks",
    response_model=ExistingTasksResponse,
    dependencies=[Depends(require_key)],
)
def predict_existing_tasks(payload: ExistingTasksRequest) -> ExistingTasksResponse:
    ensure_ready()
    predictions: list[ExistingPrediction] = []
    for task in payload.tasks:
        delay = delay_prediction(task)
        duration = duration_prediction(task)
        deadline = deadline_recommendation(task)
        predictions.append(
            ExistingPrediction(
                id=task.id,
                delay_probability=delay.delay_probability,
                risk_level=delay.risk_level,
                prediction=delay.prediction,
                estimated_duration_days=duration.estimated_duration_days,
                uncertainty_range=duration.uncertainty_range,
                recommended_deadline=deadline.recommended_deadline,
                explanation=delay.explanation,
            )
        )
    return ExistingTasksResponse(
        predictions=predictions,
        model_version=str(METADATA.get("version", "unknown")),
    )


@app.get("/metadata")
def metadata_summary() -> dict:
    return {
        "version": METADATA.get("version"),
        "trained_at": METADATA.get("trained_at"),
        "dataset": METADATA.get("dataset"),
        "split": METADATA.get("split"),
        "delay": {
            "model": METADATA.get("delay", {}).get("model"),
            "metrics": METADATA.get("delay", {}).get("metrics"),
        },
        "duration": {
            "model": METADATA.get("duration", {}).get("model"),
            "metrics": METADATA.get("duration", {}).get("metrics"),
            "uncertainty": METADATA.get("duration", {}).get("uncertainty"),
        },
        "features": METADATA.get("features"),
    }
