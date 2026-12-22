"""Run the app against a throwaway database, so experiments never touch real data."""

import os
from pathlib import Path
import sys

import uvicorn

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)
os.environ["RECRUITAI_DB"] = "var/dev.sqlite3"

if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8010
    uvicorn.run("server.main:app", host="127.0.0.1", port=port, reload=True)
