#!/usr/bin/env python
"""Create (or update) the Hugging Face Docker Space for the ML service.

Usage (PowerShell):
    $env:HF_TOKEN = "hf_..."
    python deploy_hf.py --repo-id <username>/task-ml-predictor

Optional:
    --api-key <long-random-string>   add/refresh the Space secret ML_API_KEY
    --wait 600                       wait for the Space to start (seconds)
    --include-data                   also upload data/tasks.csv (private use only)

The script never prints the token. If --api-key is used, it prints the key once
so it can be copied into the web app's .env file.
"""

from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

from huggingface_hub import HfApi
from huggingface_hub.utils import HfHubHTTPError

ROOT = Path(__file__).resolve().parent

ALLOW_PATTERNS = [
    "app.py",
    "features.py",
    "requirements.txt",
    "Dockerfile",
    "README.md",
    "train.py",
    "models/*.joblib",
    "models/metadata.json",
]

IGNORE_PATTERNS = [
    "__pycache__/**",
    "*.pyc",
    ".venv/**",
    "deploy_hf.py",
    ".hf_token",
    "data/**",
]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo-id", required=False, help="<username>/<space-name>")
    parser.add_argument("--token", default=os.getenv("HF_TOKEN", ""), help="HF write token")
    parser.add_argument(
        "--token-file",
        default=str(ROOT / ".hf_token"),
        help="File containing an HF write token (used when --token/HF_TOKEN are empty)",
    )
    parser.add_argument("--api-key", default="", help="Optional ML_API_KEY Space secret")
    parser.add_argument("--wait", type=int, default=600, help="Seconds to wait for startup")
    parser.add_argument("--include-data", action="store_true", help="Upload data/tasks.csv too")
    return parser.parse_args()


def resolve_token(args: argparse.Namespace) -> str:
    token = (args.token or "").strip()
    if token:
        return token
    token_path = Path(args.token_file)
    if token_path.exists():
        return token_path.read_text(encoding="utf-8").strip()
    return ""


def main() -> int:
    args = parse_args()
    token = resolve_token(args)
    if not token:
        print("HF_TOKEN is missing. Create a write token at https://huggingface.co/settings/tokens", file=sys.stderr)
        print('Then run: $env:HF_TOKEN = "hf_..."', file=sys.stderr)
        print(f"Or save the token in {ROOT / '.hf_token'} (git-ignored).", file=sys.stderr)
        return 2

    api = HfApi(token=token)

    try:
        who = api.whoami()
    except HfHubHTTPError as exc:
        print(f"Token rejected by Hugging Face: {exc}", file=sys.stderr)
        return 1

    username = who.get("name") or who.get("user") or ""
    repo_id = args.repo_id or f"{username}/task-ml-predictor"
    if "/" not in repo_id:
        repo_id = f"{username}/{repo_id}"

    print(f"Signed in as {username}")
    print(f"Creating/updating Space: {repo_id}")

    api.create_repo(
        repo_id=repo_id,
        repo_type="space",
        space_sdk="docker",
        exist_ok=True,
        private=False,
    )

    if args.api_key:
        api.add_space_secret(repo_id=repo_id, key="ML_API_KEY", value=args.api_key)
        print("Added Space secret ML_API_KEY.")

    allow = list(ALLOW_PATTERNS)
    ignore = list(IGNORE_PATTERNS)
    if args.include_data:
        allow.append("data/tasks.csv")
        ignore = [pattern for pattern in ignore if pattern != "data/**"]

    print("Uploading model artifacts and service code...")
    api.upload_folder(
        repo_id=repo_id,
        repo_type="space",
        folder_path=str(ROOT),
        allow_patterns=allow,
        ignore_patterns=ignore,
        commit_message="Deploy task delay and duration models",
    )

    url = f"https://{repo_id.replace('/', '-')}.hf.space"
    print(f"\nSpace page: https://huggingface.co/spaces/{repo_id}")
    print(f"API base URL: {url}")
    if args.api_key:
        print(f"ML_API_KEY (store in the web app's .env): {args.api_key}")

    if args.wait > 0:
        print(f"\nWaiting up to {args.wait}s for the Space to start...")
        deadline = time.time() + args.wait
        stage = "UNKNOWN"
        while time.time() < deadline:
            try:
                info = api.space_info(repo_id=repo_id)
                stage = info.runtime.stage if info.runtime else "UNKNOWN"
                if stage in {"RUNNING", "RUNNING_BUILDING"}:
                    break
                if stage in {"BUILD_ERROR", "RUNTIME_ERROR", "CONFIG_ERROR"}:
                    print(f"Space entered {stage}. Open the Space logs for details.")
                    return 1
            except HfHubHTTPError as exc:
                print(f"  (waiting; {exc})")
            time.sleep(10)
        print(f"Space stage: {stage}")

    print("\nNext steps:")
    print(f"  1. Set ML_API_BASE_URL={url} in the web app's .env")
    if args.api_key:
        print("  2. Set ML_API_KEY to the key printed above")
    else:
        print("  2. If the Space uses ML_API_KEY, set the same value in the web app's .env")
    print("  3. Restart the Express server and create a task to verify a live prediction")
    print(f"  4. API docs: {url}/docs")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
