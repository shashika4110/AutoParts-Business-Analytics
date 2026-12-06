"""Load dataset CSVs into a local SQLite database."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DATASET = ROOT / "dataset"
DB_PATH = ROOT / "sql" / "autoparts.db"
SCHEMA = Path(__file__).with_name("schema.sql")


def main() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    if DB_PATH.exists():
        DB_PATH.unlink()

    conn = sqlite3.connect(DB_PATH)
    conn.executescript(SCHEMA.read_text(encoding="utf-8"))

    tables = ["products", "customers", "suppliers", "inventory", "purchases", "sales"]
    for name in tables:
        frame = pd.read_csv(DATASET / f"{name}.csv")
        frame.to_sql(name, conn, if_exists="append", index=False)
        print(f"Loaded {name}: {len(frame)} rows")

    conn.execute("PRAGMA foreign_keys = ON")
    conn.commit()
    conn.close()
    print(f"Created {DB_PATH}")


if __name__ == "__main__":
    main()
