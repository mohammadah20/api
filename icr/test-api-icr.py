# ICR API — FastAPI + CSV "database"
# Run:  python icr_api.py
# Or:   uvicorn icr_api:app --host 127.0.0.1 --port 7005 --reload

from __future__ import annotations
from typing import Any, List, Dict
from datetime import datetime, date, time
from decimal import Decimal
import os
import threading

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import pandas as pd
import uvicorn

# =========================
# 📄 "DB" FILE SETTINGS
# =========================
CSV_PATH = os.getenv("ICR_CSV_PATH", "icr.csv")  # path to your icr.csv
ID_COL = "ID"
DATE_COL = "date"  # must match your CSV header

# ========== Data cache ==========
_DF: pd.DataFrame | None = None
_LAST_MTIME: float | None = None
_LOCK = threading.Lock()

# ============ Utilities ============
def parse_date(d: str) -> date:
    """
    Accepts 'YYYY-MM-DD' or common US/EU styles like '9/8/2025' or '08-09-2025'.
    Returns a date object or raises ValueError.
    """
    d = d.strip()
    fmt_try = ("%Y-%m-%d", "%m/%d/%Y", "%d/%m/%Y", "%m-%d-%Y", "%d-%m-%Y")
    for fmt in fmt_try:
        try:
            return datetime.strptime(d, fmt).date()
        except ValueError:
            continue
    try:
        return date.fromisoformat(d)
    except Exception:
        raise ValueError(f"Unrecognized date format: {d!r}")

def _serialize_value(v: Any) -> Any:
    # Make pandas/numpy types JSON-friendly
    if isinstance(v, (pd.Timestamp, datetime, date, time)):
        return v.isoformat()
    if isinstance(v, Decimal):
        return float(v)
    if pd.isna(v):
        return None
    return v

def row_to_dict(series: pd.Series) -> Dict[str, Any]:
    return {k: _serialize_value(v) for k, v in series.items()}

def _normalize_date_column(df: pd.DataFrame, date_col: str) -> pd.Series:
    """
    Parse DATE_COL to datetime, trying both month-first and day-first.
    Returns a Series of python `date` (not datetime).
    """
    s = pd.to_datetime(df[date_col], errors="coerce", infer_datetime_format=True)
    # Try a second pass for any NaT assuming day-first
    mask_nat = s.isna()
    if mask_nat.any():
        s2 = pd.to_datetime(df.loc[mask_nat, date_col], errors="coerce", dayfirst=True, infer_datetime_format=True)
        s.loc[mask_nat] = s2
    return s.dt.date

def _load_csv_if_changed(force: bool = False) -> pd.DataFrame:
    global _DF, _LAST_MTIME
    with _LOCK:
        if not os.path.exists(CSV_PATH):
            raise FileNotFoundError(f"CSV file not found: {CSV_PATH}")

        mtime = os.path.getmtime(CSV_PATH)
        if force or _DF is None or _LAST_MTIME != mtime:
            df = pd.read_csv(CSV_PATH)
            # Basic validations
            if ID_COL not in df.columns:
                raise ValueError(f"CSV missing '{ID_COL}' column.")
            if DATE_COL not in df.columns:
                raise ValueError(f"CSV missing '{DATE_COL}' column.")

            # Clean types
            df[ID_COL] = pd.to_numeric(df[ID_COL], errors="coerce").astype("Int64")
            df = df.dropna(subset=[ID_COL]).copy()
            df[ID_COL] = df[ID_COL].astype(int)

            # Normalize date column into a helper column for exact-day matching
            df["_date_norm"] = _normalize_date_column(df, DATE_COL)

            _DF = df
            _LAST_MTIME = mtime
        return _DF

# ========== FastAPI ==========
app = FastAPI(
    title="ICR API (CSV-backed)",
    description="Filter by date and fetch rows by ID(s) from icr.csv.",
    version="1.0.0",
)

# (Optional) CORS for local dev
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
    "http://localhost:5173",
    "http://localhost:3000",
    "http://192.168.204.45:3000",
    "http://127.0.0.1:5173"],
    allow_credentials=True, 
    allow_methods=["*"],
    allow_headers=["*"],
)

# =============== Response DTO (used only by /by-ids) ===============
class ItemsResponse(BaseModel):
    count: int
    items: List[Dict[str, Any]]

# ================= Endpoints =================
@app.get("/health")
def health():
    try:
        _load_csv_if_changed(False)
        return {"status": "ok"}
    except Exception as e:
        return {"status": "error", "detail": str(e)}

@app.post("/admin/reload")
def admin_reload():
    """Force reload the CSV (useful after overwriting icr.csv)."""
    _load_csv_if_changed(True)
    return {"reloaded": True}

@app.get(
    "/icr/by-date",
    response_model=List[Dict[str, Any]],
    summary="Get all rows for a given date",
)
def get_by_date(
    date_str: str = Query(..., alias="date", description=f"Date value in the '{DATE_COL}' column")
):
    try:
        d = parse_date(date_str)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    df = _load_csv_if_changed(False)
    hits = df[df["_date_norm"] == d].sort_values(ID_COL, na_position="last")
    items = [row_to_dict(r) for _, r in hits.drop(columns=["_date_norm"]).iterrows()]
    return items  # no count wrapper

@app.get("/icr/ids", summary="List IDs for a given date")
def list_ids_for_date(date_str: str = Query(..., alias="date")):
    try:
        d = parse_date(date_str)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    df = _load_csv_if_changed(False)
    ids = sorted(df.loc[df["_date_norm"] == d, ID_COL].astype(int).unique().tolist())
    return {"date": d.isoformat(), "ids": ids, "count": len(ids)}
    
@app.get("/icr/dates", summary="List all unique dates in CSV")
def list_dates():
    df = _load_csv_if_changed(False)
    dates = sorted(df["_date_norm"].dropna().unique().tolist())
    return {"dates": [d.isoformat() for d in dates]}


@app.get("/icr/by-id/{id}", summary="Get a single row by ID")
def get_by_id(id: int):
    df = _load_csv_if_changed(False)
    hit = df[df[ID_COL] == id]
    if hit.empty:
        raise HTTPException(status_code=404, detail=f"ID {id} not found")

    # Take the first row and convert all values to Python native types
    row = hit.drop(columns=["_date_norm"]).iloc[0].to_dict()

    # Convert numpy/pandas types -> Python builtins
    clean_row = {k: (v.item() if hasattr(v, "item") else v) for k, v in row.items()}

    return clean_row


@app.get("/icr/by-ids", response_model=ItemsResponse, summary="Get multiple rows by a comma-separated list of IDs")
def get_by_ids(ids: str = Query(..., description="Comma-separated IDs, e.g. 1,2,3")):
    try:
        id_list = [int(x) for x in ids.replace(" ", "").split(",") if x]
        if not id_list:
            raise ValueError
    except Exception:
        raise HTTPException(status_code=400, detail="Provide IDs like '1,2,3'")

    df = _load_csv_if_changed(False)
    hits = df[df[ID_COL].isin(id_list)].sort_values(ID_COL, na_position="last")
    items = [row_to_dict(r) for _, r in hits.drop(columns=["_date_norm"]).iterrows()]
    return {"count": len(items), "items": items}

# ================ ▶️ Local run main ================
if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=7005)



# curl "a"
# curl "http://127.0.0.1:7005/icr/by-id/4"



# curl "http://127.0.0.1:7005/icr/by-ids?ids=1,2,3"
 # GET