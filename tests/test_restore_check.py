import tarfile

import pytest
import sqlalchemy as sa

from backend import backup
from backend.restore_check import verify


def test_paired_backup_hashes_and_immutable_destinations(tmp_path):
    engine = sa.create_engine("sqlite://")
    with engine.begin() as c:
        c.exec_driver_sql("CREATE TABLE alembic_version(version_num TEXT)")
        c.exec_driver_sql("INSERT INTO alembic_version VALUES ('fixture')")
    db = backup.snapshot(engine, tmp_path / "copy.db")
    raw = tmp_path / "receipts"
    raw.mkdir()
    (raw / "example.json").write_text("{}")
    (raw / "pending.tmp").write_text("partial")
    backup.receipts(db, raw)
    archive = db.with_suffix(".raw.tar")
    verify(db)
    verify(archive)
    with tarfile.open(archive) as tar:
        assert tar.getnames() == ["raw", "raw/example.json"]
    with pytest.raises(FileExistsError):
        backup.snapshot(engine, db)
    with pytest.raises(FileExistsError):
        backup.receipts(db, raw)
    archive.write_bytes(b"damaged")
    with pytest.raises(ValueError, match="Checksum mismatch"):
        verify(archive)
