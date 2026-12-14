"""GenMemory AI service (FastAPI). Only the GenMemory Node.js backend talks to it.

    GET  /health            which operations are ready
    POST /analyze           PhotoAnalyzer -> JSON (colour/B&W, faces, resolution, quality)
    POST /restore           RestorationPipeline (GFPGAN + Real-ESRGAN)       -> PNG
    POST /colorize          ColorizationPipeline (DDColor)                   -> PNG
    POST /restore-colorize  restoration first, then colorization             -> PNG
    POST /animate           AnimationPipeline (LivePortrait), form field mode -> MP4

Every request sends the photo as the multipart field "image". Image/video answers carry
the header X-GenMemory-Steps (JSON list of the pipeline steps that ran) and
X-GenMemory-Analysis (JSON result of the analyzer).

Run:  .venv\\Scripts\\python main.py      (http://127.0.0.1:5000)
"""

import json
import os
import sys
import tempfile
import threading
import time

import numpy as np
from starlette.concurrency import run_in_threadpool
import torch
import torchvision.transforms.functional as _tv_functional

# basicsr (used by GFPGAN/Real-ESRGAN) imports a module that newer torchvision versions removed.
# Point the old name at the current module instead of patching installed packages.
sys.modules.setdefault("torchvision.transforms.functional_tensor", _tv_functional)

from fastapi import FastAPI, File, Form, HTTPException, UploadFile  # noqa: E402
from fastapi.responses import JSONResponse, Response  # noqa: E402

from analyzer import PhotoAnalyzer  # noqa: E402
from pipelines.animation import MODES, AnimationPipeline, NoFace  # noqa: E402
from pipelines.colorization import ColorizationPipeline  # noqa: E402
from pipelines.restoration import RestorationPipeline  # noqa: E402
from preprocessing.image_io import BadImage, decode_image, encode_png  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(HERE, "models")
PORT = int(os.environ.get("AI_SERVICE_PORT", os.environ.get("RESTORATION_PORT", "5000")))
# Large inputs are scaled down first: CPU time grows with the number of pixels.
MAX_SIDE = int(os.environ.get("AI_MAX_SIDE", os.environ.get("RESTORATION_MAX_SIDE", "1024")))
MAX_UPLOAD = 20 * 1024 * 1024

device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
# GFPGAN/facexlib look for their face detection models in ./gfpgan/weights.
os.chdir(HERE)


def _face_detector():
    from facexlib.detection import init_detection_model
    return init_detection_model("retinaface_resnet50", half=False, device=device, model_rootpath="gfpgan/weights")


analyzer = PhotoAnalyzer(_face_detector)
restoration = RestorationPipeline(os.path.join(MODELS, "restoration"), device, MAX_SIDE)
colorization = ColorizationPipeline(os.path.join(MODELS, "colorization", "ddcolor_artistic.pth"), device, MAX_SIDE)
animation = AnimationPipeline(os.path.join(MODELS, "animation", "LivePortrait"), device, MAX_SIDE)

# One photo at a time: on a laptop CPU, parallel jobs would only make every job slower.
work_lock = threading.Lock()


def _preload():
    """Loads every installed model once at start-up, so no request has to wait for loading."""
    with work_lock:
        for name, pipeline in (("restoration", restoration), ("colorization", colorization), ("animation", animation)):
            if pipeline.is_ready():
                started = time.time()
                try:
                    pipeline.load()
                    print(f"{name} model loaded in {time.time() - started:.1f}s", flush=True)
                except Exception as e:  # the service still runs; the request shows the error
                    print(f"{name} model could not be loaded: {e}", flush=True)
        analyzer.face_boxes(np.zeros((64, 64, 3), np.uint8))


app = FastAPI(title="GenMemory AI service")
threading.Thread(target=_preload, daemon=True).start()


@app.get("/health")
def health():
    return {
        "ok": True,
        "device": device.type,
        "operations": {
            "restore": restoration.is_ready(),
            "colorize": colorization.is_ready(),
            "restore-colorize": restoration.is_ready() and colorization.is_ready(),
            "animate": animation.is_ready(),
        },
        "animationModes": list(MODES),
    }


async def _read_image(image: UploadFile):
    data = await image.read()
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "The image is larger than 20 MB.")
    try:
        return decode_image(data)
    except BadImage as e:
        raise HTTPException(400, str(e))


def _require(ready: bool, what: str):
    if not ready:
        raise HTTPException(503, f"The {what} model is not installed. Run download_weights.py.")


def _result(body: bytes, media_type: str, steps, analysis, started):
    log = json.dumps(steps, ensure_ascii=True)
    print(f"done in {time.time() - started:.1f}s: {log}", flush=True)
    return Response(body, media_type=media_type, headers={
        "X-GenMemory-Steps": log,
        "X-GenMemory-Analysis": json.dumps(analysis, ensure_ascii=True),
        "X-GenMemory-Seconds": f"{time.time() - started:.1f}",
    })


@app.post("/analyze")
async def analyze(image: UploadFile = File(...)):
    img = await _read_image(image)
    def work():
        with work_lock:
            return analyzer.analyze(img)
    return JSONResponse(await run_in_threadpool(work))


@app.post("/restore")
async def restore(image: UploadFile = File(...)):
    _require(restoration.is_ready(), "restoration")
    img = await _read_image(image)
    started = time.time()
    def work():
        with work_lock:
            analysis = analyzer.analyze(img)
            return analysis, *restoration.run(img, analysis)
    analysis, out, steps = await run_in_threadpool(work)
    return _result(encode_png(out), "image/png", ["analyze"] + steps, analysis, started)


@app.post("/colorize")
async def colorize(image: UploadFile = File(...)):
    _require(colorization.is_ready(), "colorization")
    img = await _read_image(image)
    started = time.time()
    def work():
        with work_lock:
            analysis = analyzer.analyze(img)
            return analysis, *colorization.run(img, analysis["faceBoxes"])
    analysis, out, steps = await run_in_threadpool(work)
    return _result(encode_png(out), "image/png", ["analyze"] + steps, analysis, started)


@app.post("/restore-colorize")
async def restore_colorize(image: UploadFile = File(...)):
    _require(restoration.is_ready() and colorization.is_ready(), "restoration or colorization")
    img = await _read_image(image)
    started = time.time()
    def work():
        with work_lock:
            analysis = analyzer.analyze(img)
            restored, steps1 = restoration.run(img, analysis)
            k = restored.shape[1] / img.shape[1]  # face boxes follow the upscaled photo
            out, steps2 = colorization.run(restored, [[v * k for v in b] for b in analysis["faceBoxes"]])
            return analysis, out, steps1 + steps2
    analysis, out, steps = await run_in_threadpool(work)
    return _result(encode_png(out), "image/png", ["analyze"] + steps, analysis, started)


@app.post("/animate")
async def animate(image: UploadFile = File(...), mode: str = Form("natural")):
    _require(animation.is_ready(), "animation")
    if mode not in MODES:
        raise HTTPException(400, f"Unknown animation mode. Use one of: {', '.join(MODES)}.")
    img = await _read_image(image)
    started = time.time()
    fd, path = tempfile.mkstemp(suffix=".mp4")
    os.close(fd)
    try:
        def work():
            with work_lock:
                analysis = analyzer.analyze(img)
                try:
                    return analysis, animation.run(img, mode, path)
                except NoFace as e:
                    raise HTTPException(422, str(e))
        analysis, steps = await run_in_threadpool(work)
        with open(path, "rb") as f:
            video = f.read()
    finally:
        os.remove(path)
    return _result(video, "video/mp4", ["analyze"] + steps, analysis, started)


if __name__ == "__main__":
    import uvicorn

    print(f"GenMemory AI service on http://127.0.0.1:{PORT} (device: {device.type})", flush=True)
    # Only reachable from this computer; the Node backend is the only client.
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
