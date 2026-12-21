# MemoPulse ML — Student Memory Decay & Spaced-Repetition Analyzer

An end-to-end machine learning web application that predicts personalized student forgetting curves using **Half-Life Regression (HLR)** and recommends optimal spaced-repetition review schedules.

## Architecture

- **Backend (`backend/`)**: Python 3.10+, FastAPI, scikit-learn, pandas, numpy
  - `ml/dataset.py`: Generates 1,800 synthetic student study & recall records grounded in cognitive memory decay ($R(t) = 2^{-t / h}$).
  - `ml/model.py`: Trains a `GradientBoostingRegressor` on `log(half_life)` to personalize memory decay rates, benchmarks **Gradient Boosting vs. Random Forest vs. Ridge Regression**, computes feature importances, and schedules optimal 4-cycle spaced-repetition intervals.
  - `storage.py`: Persists tracked study topics and real recall test feedback logs in `backend/data/`.
  - `main.py`: FastAPI REST API on port `8000`.
- **Frontend (`frontend/`)**: React 18 + Vite 5
  - **Study Tracker**: Prioritized queue of topics sorted by decay urgency (`Critical Decay`, `Review Soon`, `Optimal`), interactive SVG forgetting curve chart, and live recall test logger that retrains the ML pipeline.
  - **ML Decay Simulator**: Interactive what-if lab to explore how difficulty, study duration, prior reviews, focus, sleep hours, and spaced practice change memory half-life.
  - **ML Model Insights**: Live test metrics (`MAE`, `RMSE`, `R²`), algorithm comparison table, and learned feature importances.

## Quick Start (Windows PowerShell)

### 1. Start the FastAPI + ML Backend
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### 2. Start the React + Vite Frontend (in a second terminal)
```powershell
cd frontend
npm install
npm run dev
```

Then open **http://localhost:5173** in your browser.
