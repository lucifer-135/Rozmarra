"""Small PyTorch GRU comparator for test G2.

PyTorch is an optional dependency in the ``research`` extra, so ``torch`` is imported
lazily inside the functions that need it. Importing the rest of ``rozmarra`` works
without PyTorch installed.
"""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass

import numpy as np
import pandas as pd

from rozmarra.config import RANDOM_SEED
from rozmarra.medicines import get_medicine
from rozmarra.ml.train import split_patients
from rozmarra.twin.fit import PatientData
from rozmarra.twin.medicines import insulin_appearance

MISSING_TORCH_MESSAGE = (
    "The GRU comparator needs the optional research extra. Please run uv sync --extra research."
)
GRID_STEP_MIN = 15
LOOKBACK_MIN = 120
GRID_OFFSETS_MIN = tuple(range(-LOOKBACK_MIN, 1, GRID_STEP_MIN))
GRU_FEATURES_PER_STEP = 5
GRU_SETTINGS = {
    "hidden_size": 32,
    "num_layers": 1,
    "lr": 1e-3,
    "weight_decay": 1e-4,
    "batch_size": 256,
    "max_epochs": 25,
    "patience": 5,
}


def require_torch():
    """Import torch lazily or stop with a clear installation instruction."""
    try:
        import torch
    except ImportError as exc:
        raise RuntimeError(MISSING_TORCH_MESSAGE) from exc
    return torch


def _is_insulin(name: str) -> bool:
    try:
        return get_medicine(name).is_insulin
    except KeyError:
        return "insulin" in name.lower()


def build_patient_sequences(data: PatientData, points: np.ndarray) -> np.ndarray:
    """Build causal 15-minute sequences over the last 2 hours for each query minute.

    Each time step holds five channels built strictly from readings, meals and insulin doses
    recorded at or before the query time:
    ``(cgm, cgm_present, carbs_g, insulin_dose_u, insulin_active_u)``.
    """
    queries = np.asarray(points, dtype=float)
    n_steps = len(GRID_OFFSETS_MIN)
    out = np.zeros((len(queries), n_steps, GRU_FEATURES_PER_STEP), dtype=np.float32)
    if len(queries) == 0:
        return out

    cgm_m = np.asarray(data.cgm_minute, dtype=float)
    cgm_v = np.asarray(data.cgm_value, dtype=float)
    finite_cgm = np.isfinite(cgm_m) & np.isfinite(cgm_v)
    cgm_m, cgm_v = cgm_m[finite_cgm], cgm_v[finite_cgm]
    if len(cgm_m) > 1 and np.any(np.diff(cgm_m) < 0):
        order = np.argsort(cgm_m, kind="stable")
        cgm_m, cgm_v = cgm_m[order], cgm_v[order]

    meals = sorted(data.meals, key=lambda m: m.minute)
    meal_m = np.array([m.minute for m in meals], dtype=float)
    meal_g = np.array([m.carbs_g for m in meals], dtype=float)

    insulin_doses = sorted((d for d in data.doses if _is_insulin(d.name)), key=lambda d: d.minute)
    dose_m = np.array([d.minute for d in insulin_doses], dtype=float)
    dose_u = np.array([d.amount for d in insulin_doses], dtype=float)
    ri_len = max(int(data.minutes), int(np.floor(np.max(queries))) + 1, 1)
    ri = insulin_appearance(insulin_doses, ri_len)

    for row, t in enumerate(queries):
        end_cgm = int(np.searchsorted(cgm_m, t, side="right"))
        end_meal = int(np.searchsorted(meal_m, t, side="right"))
        end_dose = int(np.searchsorted(dose_m, t, side="right"))

        cgm_slice_m = cgm_m[:end_cgm]
        cgm_slice_v = cgm_v[:end_cgm]
        meal_slice_m = meal_m[:end_meal]
        meal_slice_g = meal_g[:end_meal]
        dose_slice_m = dose_m[:end_dose]
        dose_slice_u = dose_u[:end_dose]

        cgm_seq = np.full(n_steps, np.nan, dtype=float)
        for step_idx, offset in enumerate(GRID_OFFSETS_MIN):
            g_k = t + offset
            bin_lo = g_k - GRID_STEP_MIN
            pos = int(np.searchsorted(cgm_slice_m, g_k, side="right")) - 1
            if pos >= 0 and cgm_slice_m[pos] > bin_lo:
                cgm_seq[step_idx] = float(cgm_slice_v[pos])
                out[row, step_idx, 1] = 1.0

            if end_meal > 0:
                m_mask = (meal_slice_m > bin_lo) & (meal_slice_m <= g_k)
                out[row, step_idx, 2] = float(meal_slice_g[m_mask].sum())

            if end_dose > 0:
                d_mask = (dose_slice_m > bin_lo) & (dose_slice_m <= g_k)
                out[row, step_idx, 3] = float(dose_slice_u[d_mask].sum())

            ri_lo = max(0, int(np.floor(bin_lo)) + 1)
            ri_hi = min(len(ri), int(np.floor(g_k)) + 1)
            if ri_hi > ri_lo:
                out[row, step_idx, 4] = float(ri[ri_lo:ri_hi].sum())

        # Fill missing steps strictly from readings already inside this causal 2-hour window.
        valid_pos = np.flatnonzero(np.isfinite(cgm_seq))
        if len(valid_pos):
            first_valid = cgm_seq[valid_pos[0]]
            last = first_valid
            for step_idx in range(n_steps):
                if np.isfinite(cgm_seq[step_idx]):
                    last = cgm_seq[step_idx]
                else:
                    cgm_seq[step_idx] = last
        else:
            cgm_seq[:] = 0.0
        out[row, :, 0] = cgm_seq.astype(np.float32)

    return out


@dataclass
class TrainedGRU:
    mean: np.ndarray
    std: np.ndarray
    model: object
    epochs_trained: int
    best_val_loss: float


def _build_network(torch, input_size: int):
    nn = torch.nn

    class _GRUClassifier(nn.Module):
        def __init__(self):
            super().__init__()
            self.gru = nn.GRU(
                input_size=input_size,
                hidden_size=GRU_SETTINGS["hidden_size"],
                num_layers=GRU_SETTINGS["num_layers"],
                batch_first=True,
            )
            self.head = nn.Linear(GRU_SETTINGS["hidden_size"], 1)

        def forward(self, x):
            _, hidden = self.gru(x)
            return self.head(hidden[-1]).squeeze(-1)

    return _GRUClassifier()


def fit_gru(
    sequences: np.ndarray,
    y: np.ndarray,
    patient_ids: pd.Series,
    seed: int = RANDOM_SEED,
) -> TrainedGRU:
    """Train a small GRU on training rows with person-grouped early stopping."""
    torch = require_torch()
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)

    seq_arr = np.asarray(sequences, dtype=np.float32)
    y_arr = np.asarray(y, dtype=np.float32)

    fit_mask, val_mask = split_patients(patient_ids.reset_index(drop=True), seed=seed)
    if not fit_mask.any() or not val_mask.any():
        fit_mask = np.ones(len(seq_arr), dtype=bool)
        val_mask = fit_mask

    fit_seq = seq_arr[fit_mask]
    mean = fit_seq.mean(axis=(0, 1)).astype(np.float32)
    std = np.maximum(fit_seq.std(axis=(0, 1)), 1e-6).astype(np.float32)

    x_fit = torch.from_numpy((fit_seq - mean) / std)
    y_fit = torch.from_numpy(y_arr[fit_mask])
    x_val = torch.from_numpy((seq_arr[val_mask] - mean) / std)
    y_val = torch.from_numpy(y_arr[val_mask])

    model = _build_network(torch, seq_arr.shape[2])
    optimizer = torch.optim.Adam(
        model.parameters(),
        lr=GRU_SETTINGS["lr"],
        weight_decay=GRU_SETTINGS["weight_decay"],
    )
    loss_fn = torch.nn.BCEWithLogitsLoss()

    best_loss = float("inf")
    best_state = deepcopy(model.state_dict())
    stale_epochs = 0
    epochs_trained = 0
    batch_size = GRU_SETTINGS["batch_size"]
    n_fit = len(x_fit)

    for epoch in range(GRU_SETTINGS["max_epochs"]):
        epochs_trained = epoch + 1
        model.train()
        order = torch.from_numpy(rng.permutation(n_fit))
        for start in range(0, n_fit, batch_size):
            idx = order[start : start + batch_size]
            optimizer.zero_grad()
            logits = model(x_fit[idx])
            loss = loss_fn(logits, y_fit[idx])
            loss.backward()
            optimizer.step()

        model.eval()
        with torch.no_grad():
            val_loss = float(loss_fn(model(x_val), y_val).item())
        if val_loss < best_loss - 1e-6:
            best_loss = val_loss
            best_state = deepcopy(model.state_dict())
            stale_epochs = 0
        else:
            stale_epochs += 1
            if stale_epochs >= GRU_SETTINGS["patience"]:
                break

    model.load_state_dict(best_state)
    model.eval()
    return TrainedGRU(
        mean=mean,
        std=std,
        model=model,
        epochs_trained=epochs_trained,
        best_val_loss=best_loss,
    )


def predict_gru(trained: TrainedGRU, sequences: np.ndarray) -> np.ndarray:
    """Predict level 1 risk probabilities from causal input sequences."""
    torch = require_torch()
    seq_arr = np.asarray(sequences, dtype=np.float32)
    if len(seq_arr) == 0:
        return np.empty(0, dtype=float)
    x = torch.from_numpy((seq_arr - trained.mean) / trained.std)
    trained.model.eval()
    with torch.no_grad():
        probs = torch.sigmoid(trained.model(x)).cpu().numpy()
    return np.asarray(probs, dtype=float)
