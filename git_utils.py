import subprocess
from pathlib import Path

OUTPUT_DIR = Path(__file__).parent / "output"


def _run(args: list[str]) -> tuple[int, str]:
    result = subprocess.run(
        args,
        cwd=OUTPUT_DIR,
        capture_output=True,
        text=True,
    )
    return result.returncode, (result.stdout + result.stderr).strip()


def commit_files(files: list[Path], message: str) -> tuple[bool, str]:
    """Stage the given files and create a commit. Returns (success, log)."""
    rel_files = [str(f.relative_to(OUTPUT_DIR)) for f in files]

    code, out = _run(["git", "add", "--"] + rel_files)
    if code != 0:
        return False, f"git add failed: {out}"

    # Check if there is anything to commit
    code, status = _run(["git", "status", "--porcelain"])
    if not status:
        return True, "nothing to commit"

    code, out = _run(["git", "commit", "-m", message])
    if code != 0:
        return False, f"git commit failed: {out}"

    return True, out


def ensure_git_config() -> None:
    """Set a default author if none is configured (needed for bare environments)."""
    for key, value in [
        ("user.email", "data-dict@local"),
        ("user.name", "Data Dictionary"),
    ]:
        code, _ = _run(["git", "config", key])
        if code != 0:
            _run(["git", "config", key, value])
