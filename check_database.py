"""使用临时目录检验本项目 SQLite 读写。按 README 准备依赖及所需权重后单独运行。"""
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import sqlite3


def check(tmp):
    os.environ["SAIG_DATA_ROOT"] = str(tmp)
    os.environ['SAIG01_STATE'] = str(tmp)
    import server
    row = dict(id="test01", at="2026-01-01", sha="abc", status="已确认", source="本机测试",
               risk="测试", count=0, density=0, levels=[1, 2, 3], polygon=[], stamp=0, entry=None, exit=None)
    server.CONFIG.write_text('[1,2,3]',encoding='utf8')
    server.REVIEW.write_text(json.dumps(row)+'\n',encoding='utf8')
    server.init_db()
    assert server.logs() == [row] and server.settings() == [1, 2, 3]
    server.save_levels([4, 5, 6])
    new = server.save_review(row)
    server.init_db()
    assert server.settings() == [4, 5, 6] and server.logs() == [new, row]
    with closing(sqlite3.connect((tmp / "crowd01.sqlite3").as_uri()+"?mode=ro",uri=True)) as db:
        assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert db.execute("PRAGMA foreign_key_check").fetchone() is None


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("请勿使用 Python 优化模式执行检查。")
    with TemporaryDirectory() as directory:
        check(Path(directory))
    print("SQLite 01 临时库读写、重读和完整性检查通过")
