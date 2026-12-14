"""ColorizationPipeline: black & white photo -> natural-looking colour photo.

    black & white photo (the original file is never changed)
        -> preprocessing     limit size; remove any tint so the model sees brightness only
        -> DDColor           predicts colour (a/b channels of Lab) at 512x512
        -> post-processing   GenMemory's own colour clean-up, so the photo looks natural:
              1. colour scaled to full size and edge-aware smoothed (guided filter, guided by
                 the original brightness): no colour noise, no colour "leaking" over edges
              2. whites and deep shadows keep little colour (a white shirt stays white)
              3. saturation is softly limited: no acid colours
              4. skin-tone guard: if a face came out grey, orange or red, its colour is moved
                 gently towards a natural skin tone
              5. colour combined with the ORIGINAL brightness, so all detail is kept
        -> colorized photo
"""

import math
import os

import cv2
import numpy as np

from preprocessing.image_io import limit_size, to_gray3

MODEL_INPUT = 512  # DDColor was trained at 512x512

# Post-processing settings (Lab units: L 0..100, a/b about -128..127).
MAX_CHROMA = 38.0         # soft limit of saturation
SKIN_HUE = (38.0, 68.0)   # natural skin hue angle in the a/b plane (degrees)
SKIN_CHROMA = (11.0, 26.0)


class ColorizationPipeline:
    def __init__(self, weights_path: str, device, max_side: int):
        self.weights_path = weights_path
        self.device = device
        self.max_side = max_side
        self._model = None

    def is_ready(self) -> bool:
        return os.path.exists(self.weights_path)

    def load(self):
        """Loads the network once (about 900 MB); main.py calls this at start-up."""
        if self._model is not None:
            return
        import torch
        from models.colorization.ddcolor import DDColor

        model = DDColor(
            encoder_name="convnext-l",
            decoder_name="MultiScaleColorDecoder",
            input_size=[MODEL_INPUT, MODEL_INPUT],
            num_output_channels=2,
            last_norm="Spectral",
            do_normalize=False,
            num_queries=100,
            num_scales=3,
            dec_layers=9,
        )
        state = _load_state_dict(self.weights_path)
        missing, _ = model.load_state_dict(state, strict=False)
        if len(missing) > 0:
            raise RuntimeError(f"DDColor weights do not match the network ({len(missing)} missing keys).")
        self._model = model.to(self.device).eval()
        self._torch = torch

    def predict_ab(self, gray_bgr: np.ndarray) -> np.ndarray:
        """Runs DDColor on a grey image. Returns the a/b channels at MODEL_INPUT x MODEL_INPUT."""
        self.load()
        torch = self._torch
        f = gray_bgr.astype(np.float32) / 255.0
        small = cv2.resize(f, (MODEL_INPUT, MODEL_INPUT), interpolation=cv2.INTER_AREA)
        small_l = cv2.cvtColor(small, cv2.COLOR_BGR2Lab)[:, :, :1]
        gray_lab = np.concatenate([small_l, np.zeros_like(small_l), np.zeros_like(small_l)], axis=-1)
        gray_rgb = cv2.cvtColor(gray_lab, cv2.COLOR_LAB2RGB)
        tensor = torch.from_numpy(gray_rgb.transpose(2, 0, 1)).float().unsqueeze(0).to(self.device)
        with torch.inference_mode():
            ab = self._model(tensor)[0].float().cpu().numpy().transpose(1, 2, 0)
        return ab

    def run(self, img: np.ndarray, faces=()):
        """Returns (colorized image, list of steps). `faces`: face boxes [x1, y1, x2, y2] in img pixels."""
        steps = []
        orig_w = img.shape[1]
        img = limit_size(img, self.max_side)
        scale = img.shape[1] / orig_w
        faces = [[v * scale for v in box] for box in faces]
        gray = to_gray3(img)
        h, w = gray.shape[:2]
        steps.append(f"preprocess: {w}x{h}, converted to grey")

        ab = self.predict_ab(gray)
        steps.append(f"colorization: DDColor at {MODEL_INPUT}x{MODEL_INPUT}")

        lum = cv2.cvtColor(gray.astype(np.float32) / 255.0, cv2.COLOR_BGR2Lab)[:, :, 0]
        out = postprocess(lum, ab, faces)
        steps.append("post-process: guided colour smoothing, white/shadow protection, saturation limit, "
                     f"skin-tone guard ({len(faces)} face(s)), original brightness kept")
        return out, steps


def postprocess(lum: np.ndarray, ab_small: np.ndarray, faces) -> np.ndarray:
    """lum: L channel (0..100) at full size; ab_small: model output. Returns BGR uint8."""
    h, w = lum.shape
    ab = cv2.resize(ab_small, (w, h), interpolation=cv2.INTER_CUBIC)

    # 1. Edge-aware smoothing of the colour, guided by the brightness.
    radius = max(2, round(max(h, w) / 256))
    guide = lum / 100.0
    ab = np.dstack([_guided_filter(guide, ab[:, :, i], radius, 1e-3) for i in range(2)])

    # 2. Whites and deep shadows carry little colour in real photos.
    keep = np.clip((96.0 - lum) / 14.0, 0, 1) * np.clip((lum - 6.0) / 14.0, 0, 1)
    ab *= keep[:, :, None] * 0.85 + 0.15

    # 3. Soft saturation limit: small chroma unchanged, large chroma compressed (no acid colours).
    chroma = np.sqrt(ab[:, :, 0] ** 2 + ab[:, :, 1] ** 2) + 1e-6
    limited = MAX_CHROMA * np.tanh(chroma / MAX_CHROMA)
    ab *= (limited / chroma)[:, :, None]

    # 4. Skin-tone guard on detected faces.
    for box in faces:
        ab = _skin_guard(ab, lum, box)

    lab = np.dstack([lum, ab]).astype(np.float32)
    out = cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)
    return (np.clip(out, 0, 1) * 255.0).round().astype(np.uint8)


def _guided_filter(guide, src, r, eps):
    """He et al., "Guided Image Filtering" (2010), grey guide version, box filters only."""
    k = (2 * r + 1, 2 * r + 1)
    mean_i = cv2.boxFilter(guide, -1, k)
    mean_p = cv2.boxFilter(src, -1, k)
    corr_ip = cv2.boxFilter(guide * src, -1, k)
    var_i = cv2.boxFilter(guide * guide, -1, k) - mean_i * mean_i
    a = (corr_ip - mean_i * mean_p) / (var_i + eps)
    b = mean_p - a * mean_i
    return cv2.boxFilter(a, -1, k) * guide + cv2.boxFilter(b, -1, k)


def _skin_guard(ab, lum, box):
    """Moves the face colour towards a natural skin tone if the model made it grey, orange or red."""
    h, w = lum.shape
    x1, y1, x2, y2 = [int(v) for v in box[:4]]
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    rx, ry = max(4, (x2 - x1) * 0.42), max(4, (y2 - y1) * 0.5)
    yy, xx = np.mgrid[0:h, 0:w]
    mask = np.clip(1.6 - np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2) * 1.6, 0, 1)
    # Skin lies in the mid tones; leave eyes, eyebrows and hair alone.
    mask *= np.clip((lum - 25.0) / 15.0, 0, 1) * np.clip((97.0 - lum) / 10.0, 0, 1)
    if mask.sum() < 50:
        return ab
    sel = mask > 0.5
    a_med, b_med = float(np.median(ab[:, :, 0][sel])), float(np.median(ab[:, :, 1][sel]))
    hue = math.degrees(math.atan2(b_med, a_med))
    chroma = math.hypot(a_med, b_med)
    t_hue = min(max(hue, SKIN_HUE[0]), SKIN_HUE[1])
    t_chroma = min(max(chroma, SKIN_CHROMA[0]), SKIN_CHROMA[1])
    if abs(t_hue - hue) < 1 and abs(t_chroma - chroma) < 0.5:
        return ab
    ta, tb = t_chroma * math.cos(math.radians(t_hue)), t_chroma * math.sin(math.radians(t_hue))
    # Shift the whole face region by the difference, keeping its local colour variation.
    shift = np.array([ta - a_med, tb - b_med], np.float32)
    return ab + mask[:, :, None] * shift


def _load_state_dict(path):
    """Accepts .safetensors (Hugging Face) as well as .pth/.pt/.bin checkpoints."""
    if path.endswith(".safetensors"):
        from safetensors.torch import load_file
        return load_file(path)
    import torch
    ckpt = torch.load(path, map_location="cpu", weights_only=True)
    return ckpt.get("params", ckpt) if isinstance(ckpt, dict) else ckpt
