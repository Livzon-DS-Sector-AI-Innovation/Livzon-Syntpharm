"""在独立进程中读取 ChemDraw `.cdx`，把反应 SMILES 打到标准输出。

为什么单独开一个进程：OpenBabel 遇到损坏或非 ChemDraw 的二进制文件时，
不是抛 Python 异常，而是在 C 层直接 `abort()`——主进程会整个退出，任何
try/except 都拦不住。用户上传的文件属于不可信输入，必须隔离执行。

用法（供 `cdx_parser` 调用，不对外暴露）：

    python cdx_worker.py /tmp/xxx.cdx

输出：每行一个含 `>` 的反应 SMILES；没有反应则输出为空。
退出码非 0 表示文件读不了（由调用方转成 400 提示）。
"""

from __future__ import annotations

import sys


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print("usage: cdx_worker.py <path>", file=sys.stderr)
        return 2

    from openbabel import pybel  # type: ignore[import-untyped]  # openbabel 无 py.typed

    try:
        for mol in pybel.readfile("cdx", argv[1]):
            smiles = mol.write("smi").strip()
            # pybel 的 smi 输出形如 "SMILES\t标题"，只取第一列
            smiles = smiles.split("\t")[0].strip()
            if ">" in smiles:
                print(smiles, flush=True)
    except OSError as error:
        print(f"read failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
