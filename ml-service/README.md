---
title: Task Delay and Duration Predictor
emoji: 📊
colorFrom: indigo
colorTo: purple
sdk: docker
app_port: 7860
pinned: false
---

# Task Delay and Duration Predictor

A FastAPI inference service backed by two custom scikit-learn models trained on
5,000 historical tasks.

- **Delay classifier** (`is_delayed`): Random Forest, ROC-AUC **0.9416** on a
  chronological holdout window (1,038 tasks created after the training window).
- **Duration regressor** (`actual_duration_days`): Gradient Boosting, MAE
  **1.70 days**, R² **0.8979** on the same holdout.
- **Uncertainty**: conformalized 10th/90th quantile regression, 78.4% empirical
  coverage for the nominal 80% interval.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Liveness, model version, load status |
| GET | `/model-performance` | Real holdout metrics and training metadata |
| POST | `/predict-delay` | Delay probability, risk level, explanation |
| POST | `/predict-duration` | Estimated days plus an 80% uncertainty range |
| POST | `/recommend-deadline` | Recommended deadline and buffer |
| POST | `/predict-task` | All three predictions in one call |
| POST | `/predict-existing-tasks` | Batch delay/duration for unfinished tasks |
| GET | `/docs` | Interactive OpenAPI documentation |

Example:

```bash
curl -X POST "$ML_API_BASE_URL/predict-delay" \
  -H "Content-Type: application/json" \
  -H "X-API-Key: $ML_API_KEY" \
  -d '{
    "task_name": "Implement login page",
    "priority": "high",
    "category": "Software Engineering",
    "created_date": "2026-11-10",
    "due_date": "2026-11-18",
    "is_repeated": false
  }'
```

## Deploy to a Hugging Face Space

1. Create a free account at <https://huggingface.co/join>.
2. Create a new **Docker** Space (free CPU basic) named, for example,
   `task-ml-predictor`.
3. Upload this directory (`app.py`, `features.py`, `requirements.txt`,
   `Dockerfile`, `README.md`, and the `models/` folder).
4. Optional but recommended: add a Space secret named `ML_API_KEY` with a long
   random string. The service will then require the `X-API-Key` header.
5. Wait for the Space to build. The public URL is
   `https://<username>-<space-name>.hf.space`.
6. Set the website's backend environment:
   `ML_API_BASE_URL=https://<username>-<space-name>.hf.space`
   and, if used, `ML_API_KEY=<the same secret>`.

## Free-tier limitations

Hugging Face Spaces on the free CPU tier can sleep after inactivity and cold
starts may take tens of seconds. The service is stateless and reloads the
joblib artifacts on wake. The website backend uses timeouts, one retry, and
shows an "ML service unavailable" state instead of inventing predictions.
Free CPU inference is intended for low-volume use; there is no uptime SLA.

## Local development

```bash
pip install -r requirements.txt
python train.py                 # writes models/*.joblib + metadata.json
uvicorn app:app --port 8000
```

`ML_API_KEY` and `MODELS_DIR` are optional environment variables. Training data
lives in `data/tasks.csv`.
