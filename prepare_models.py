"""Verify local model files. Network access requires an explicit --download."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import tempfile
from urllib.request import urlopen

BASE = Path(__file__).resolve().parent
ROOT = Path(os.getenv("SAIG_MODEL_ROOT", BASE / "models"))
FILES = [
    (
        Path(os.getenv("SAIG01_MODEL", ROOT / "object_detection_yolox_2022nov.onnx")),
        "https://huggingface.co/opencv/object_detection_yolox/resolve/"
        "78c368f74ce73ee28fc7a1be418a598c71b58b52/object_detection_yolox_2022nov.onnx",
        "c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063",
    ),
]


def digest(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def prepare(path, url, expected, download):
    if path.is_file():
        if digest(path) != expected:
            raise ValueError(f"SHA-256 不符，已保留原文件。请自行核实 {path}")
        print("OK", path, expected)
        return
    if not download:
        raise FileNotFoundError(f"缺少 {path}。请手动放入，或联网执行 python prepare_models.py --download")
    path.parent.mkdir(parents=True, exist_ok=True)
    print("下载", path.name, flush=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as stage:
        tmp = Path(stage) / "download.part"
        with urlopen(url, timeout=100) as response, tmp.open("xb") as dst:
            if not response.geturl().startswith("https://"):
                raise ValueError("请使用 HTTPS 获取模型")
            shutil.copyfileobj(response, dst, length=1024 * 1024)
        if digest(tmp) != expected:
            raise ValueError(f"下载内容校验失败，未安装 {path.name}")
        # Do not overwrite a file created by another process during download.
        try:
            os.link(tmp, path)
        except FileExistsError:
            if not path.is_file() or digest(path) != expected:
                raise
        except OSError:
            with path.open("xb") as dst:
                try:
                    with tmp.open("rb") as src:
                        shutil.copyfileobj(src, dst)
                except BaseException:
                    dst.close()
                    path.unlink(missing_ok=True)
                    raise
    if digest(path) != expected:
        raise ValueError(f"目标文件校验失败 {path.name}")
    print("OK", path, expected)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--download", action="store_true", help="联网获取缺失的模型文件")
    args = parser.parse_args()
    try:
        for spec in FILES:
            prepare(*spec, args.download)
    except (OSError, ValueError) as error:
        raise SystemExit(str(error)) from None
