"""Create a timestamped local backup of the DevSim SQLite database."""

from datetime import datetime, timezone
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
DB_PATH = ROOT / "src" / "backend" / "devsim.db"
BACKUP_DIR = ROOT / "backups"


def run_backup() -> Path | None:
    if not DB_PATH.exists():
        print(f"No database file at {DB_PATH}")
        return None
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    dest = BACKUP_DIR / f"devsim_{stamp}.db"
    shutil.copy2(DB_PATH, dest)
    print(f"Backup written to {dest}")
    return dest


if __name__ == "__main__":
    run_backup()
