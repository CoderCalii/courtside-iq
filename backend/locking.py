"""OS locks are released even when a process is killed."""

import os
from contextlib import contextmanager
from pathlib import Path


class Busy(RuntimeError):
    pass


@contextmanager
def writer(engine):
    if engine.name == "postgresql":
        with engine.connect() as c:
            if not c.exec_driver_sql("select pg_try_advisory_lock(71198201)").scalar():
                raise Busy("Writer busy")
            try:
                yield
            finally:
                c.exec_driver_sql("select pg_advisory_unlock(71198201)")
        return
    name = engine.url.database
    path = Path("memory.db" if name in (None, "", ":memory:") else name).resolve()
    with Path(str(path) + ".lock").open("a+b") as lock:
        lock.seek(0)
        try:
            if os.name == "nt":
                import msvcrt

                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise Busy("Writer busy") from exc
        yield
