"""Downloads the pretrained models once (about 2.5 GB). Files that already exist are skipped,
so the service works offline afterwards.

    restoration   GFPGAN v1.4, Real-ESRGAN x2plus, facexlib face detection/parsing (GitHub releases)
    colorization  DDColor "artistic" weights (Hugging Face: piddnad/ddcolor_artistic)
    animation     LivePortrait source code (GitHub, fixed commit) + human-face weights
                  (Hugging Face: KwaiVGI/LivePortrait)

Usage:  python download_weights.py [restoration] [colorization] [animation]   (default: all)
"""

import io
import os
import shutil
import sys
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(HERE, "models")

RESTORATION_FILES = {
    "models/restoration/GFPGANv1.4.pth": "https://github.com/TencentARC/GFPGAN/releases/download/v1.3.0/GFPGANv1.4.pth",
    "models/restoration/RealESRGAN_x2plus.pth": "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.1/RealESRGAN_x2plus.pth",
    # facexlib (used by GFPGAN and PhotoAnalyzer) looks for these in ./gfpgan/weights
    "gfpgan/weights/detection_Resnet50_Final.pth": "https://github.com/xinntao/facexlib/releases/download/v0.1.0/detection_Resnet50_Final.pth",
    "gfpgan/weights/parsing_parsenet.pth": "https://github.com/xinntao/facexlib/releases/download/v0.2.2/parsing_parsenet.pth",
}

DDCOLOR_REPO = "piddnad/ddcolor_artistic"
DDCOLOR_TARGET = os.path.join(MODELS, "colorization", "ddcolor_artistic.pth")

# Pinned so the code we call never changes under us.
LIVEPORTRAIT_COMMIT = "9b294b3d0536135442ea73cb01e6cb3ca7029dd3"
LIVEPORTRAIT_DIR = os.path.join(MODELS, "animation", "LivePortrait")


def download(url, target):
    if os.path.exists(target):
        print(f"already present: {os.path.relpath(target, HERE)}")
        return
    os.makedirs(os.path.dirname(target), exist_ok=True)
    print(f"downloading {os.path.relpath(target, HERE)} ...", flush=True)
    tmp = target + ".part"
    urllib.request.urlretrieve(url, tmp)
    os.replace(tmp, target)


def restoration():
    for rel, url in RESTORATION_FILES.items():
        download(url, os.path.join(HERE, rel))


def colorization():
    """Hugging Face stores the weights as safetensors/bin; we save one plain .pth file."""
    if os.path.exists(DDCOLOR_TARGET):
        print(f"already present: {os.path.relpath(DDCOLOR_TARGET, HERE)}")
        return
    import torch
    from huggingface_hub import snapshot_download

    print(f"downloading DDColor from huggingface.co/{DDCOLOR_REPO} (~900 MB) ...", flush=True)
    folder = snapshot_download(DDCOLOR_REPO, allow_patterns=["*.safetensors", "*.bin", "*.pth", "*.pt", "*.json"])
    names = sorted(os.listdir(folder))
    weights = next((n for n in names if n.endswith(".safetensors")), None) or \
        next((n for n in names if n.endswith((".bin", ".pth", ".pt"))), None)
    if weights is None:
        raise SystemExit(f"No weights file found in {folder}: {names}")
    path = os.path.join(folder, weights)
    if path.endswith(".safetensors"):
        from safetensors.torch import load_file
        state = load_file(path)
    else:
        state = torch.load(path, map_location="cpu", weights_only=True)
        state = state.get("params", state)
    os.makedirs(os.path.dirname(DDCOLOR_TARGET), exist_ok=True)
    torch.save(state, DDCOLOR_TARGET)
    print(f"saved {os.path.relpath(DDCOLOR_TARGET, HERE)}")


def animation():
    src = os.path.join(LIVEPORTRAIT_DIR, "src")
    if os.path.isdir(src):
        print("already present: LivePortrait source code")
    else:
        url = f"https://codeload.github.com/KwaiVGI/LivePortrait/zip/{LIVEPORTRAIT_COMMIT}"
        print("downloading LivePortrait source code ...", flush=True)
        data = urllib.request.urlopen(url).read()
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            prefix = z.namelist()[0].split("/")[0] + "/"
            for name in z.namelist():
                rel = name[len(prefix):]
                # Only the code, its small resources and the licence; no demo videos.
                if not (rel.startswith("src/") or rel in ("LICENSE", "readme.md")) or name.endswith("/"):
                    continue
                out = os.path.join(LIVEPORTRAIT_DIR, rel)
                os.makedirs(os.path.dirname(out), exist_ok=True)
                with z.open(name) as fin, open(out, "wb") as fout:
                    shutil.copyfileobj(fin, fout)

    from huggingface_hub import snapshot_download

    print("downloading LivePortrait weights from huggingface.co/KwaiVGI/LivePortrait (~550 MB) ...", flush=True)
    snapshot_download(
        "KwaiVGI/LivePortrait",
        local_dir=os.path.join(LIVEPORTRAIT_DIR, "pretrained_weights"),
        allow_patterns=["liveportrait/base_models/*", "liveportrait/retargeting_models/*",
                        "liveportrait/landmark.onnx", "insightface/models/buffalo_l/*"],
    )


if __name__ == "__main__":
    parts = sys.argv[1:] or ["restoration", "colorization", "animation"]
    for part in parts:
        {"restoration": restoration, "colorization": colorization, "animation": animation}[part]()
    print("All requested models are ready.")
