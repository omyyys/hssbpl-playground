"""Run from the repository root after ./build-wasm.sh."""
from pathlib import Path
from shutil import copytree
from subprocess import CompletedProcess, run
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]


def execute(root: Path, name: str, *args: str, data: bytes = b"") -> CompletedProcess[bytes]:
    return run(
        ["wasmtime", "run", "--dir=.", str(root / "sbpl.wasm"), name, *args],
        cwd=root, input=data, capture_output=True, timeout=30
    )


def check(root: Path, source: Path) -> None:
    (root / source.name).write_bytes(source.read_bytes())
    result = execute(root, source.name)
    error = source.with_suffix(".err")

    if error.exists():
        expected = source.name.encode() + b":" + error.read_bytes().rstrip(b"\n")
        assert result.returncode == 1 and result.stderr.partition(b"\n")[0] == expected, result
    else:
        assert result.returncode == 0 and not result.stderr, result
        assert result.stdout == source.with_suffix(".txt").read_bytes(), result


def main(runtime: str) -> None:
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        copytree(ROOT / "public" / runtime, root, dirs_exist_ok=True)
        count = 0
        for group in ("shared", "native", "interpreter", "errors/runtime", "errors/typecheck"):
            sources = sorted((ROOT / "hssbpl/tests" / group).glob("*.sbpl"))
            assert sources, group
            for source in sources:
                check(root, source)
                count += 1

        (root / "io.sbpl").write_text(
            'include "stdio.sbpl"\nargc print\ngetchar putchar\n"err" eprints\n7 exit\n'
        )
        result = execute(root, "io.sbpl", "two words", data=b"Z")
        assert (result.returncode, result.stdout, result.stderr) == (7, b"2\nZ", b"err"), result
        print(f"{runtime} passed {count} repository fixtures and the WASI I/O test.")


if __name__ == "__main__":
    for runtime in ("sbplsbpl", "hssbpl"):
        main(runtime)
