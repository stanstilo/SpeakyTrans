import hmac
import os
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path

from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

app = FastAPI(title="SpeakyTrans Voice Separation", docs_url=None, redoc_url=None)
MAX_UPLOAD_BYTES = 25 * 1024 * 1024
ALLOWED_MEDIA_TYPES = {
    "audio/webm": ".webm",
    "audio/mp4": ".m4a",
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/ogg": ".ogg",
}


def verify_worker_token(authorization: str | None) -> None:
    expected = os.environ.get("VOICE_SEPARATION_SERVICE_TOKEN", "")
    supplied = authorization[len("Bearer "):].strip() if authorization and authorization.startswith("Bearer ") else ""
    if not expected or not supplied or not hmac.compare_digest(supplied, expected):
        raise HTTPException(status_code=401, detail="A valid voice API request is required.")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/separate")
async def separate_vocals(
    file: UploadFile = File(...),
    authorization: str | None = Header(default=None),
) -> FileResponse:
    verify_worker_token(authorization)
    content_type = (file.content_type or "").split(";", maxsplit=1)[0].lower()
    extension = ALLOWED_MEDIA_TYPES.get(content_type)
    if extension is None:
        raise HTTPException(status_code=415, detail="Choose a supported audio file.")

    workdir = Path(tempfile.mkdtemp(prefix="speakytrans-"))
    input_path = workdir / f"source{extension}"
    output_dir = workdir / "stems"
    keep_workdir = False
    try:
        size = 0
        with input_path.open("wb") as target:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="Audio must be 25 MiB or smaller.")
                target.write(chunk)
        if size == 0:
            raise HTTPException(status_code=400, detail="The uploaded audio file is empty.")

        result = subprocess.run(
            [
                "demucs",
                "--two-stems=vocals",
                "--name=htdemucs",
                "--device=cpu",
                "--out",
                str(output_dir),
                str(input_path),
            ],
            check=False,
            capture_output=True,
            text=True,
            timeout=840,
        )
        if result.returncode != 0:
            print(f"Demucs failed with exit code {result.returncode}: {result.stderr[-2000:]}")
            raise HTTPException(status_code=502, detail="Audio separation failed. Please try again.")

        instrumental = output_dir / "htdemucs" / input_path.stem / "no_vocals.wav"
        if not instrumental.is_file() or instrumental.stat().st_size == 0:
            raise HTTPException(status_code=502, detail="Audio separation did not produce an accompaniment track.")
        response = FileResponse(
            instrumental,
            media_type="audio/wav",
            filename=f"{uuid.uuid4()}.wav",
            background=BackgroundTask(shutil.rmtree, workdir, ignore_errors=True),
        )
        keep_workdir = True
        return response
    except subprocess.TimeoutExpired as error:
        raise HTTPException(status_code=504, detail="Audio separation took too long. Try a shorter video.") from error
    finally:
        await file.close()
        if not keep_workdir:
            shutil.rmtree(workdir, ignore_errors=True)
