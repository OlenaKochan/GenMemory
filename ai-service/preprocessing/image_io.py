"""Small image helpers shared by all pipelines (OpenCV, BGR uint8 images)."""

import cv2
import numpy as np


class BadImage(ValueError):
    """The uploaded file is not an image we can read."""


def decode_image(data: bytes) -> np.ndarray:
    """Bytes of a JPG/PNG/WEBP file -> BGR image. Transparent areas become white."""
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)
    if img is None:
        raise BadImage("The file is not a readable image.")
    if img.dtype != np.uint8:  # 16-bit scans
        img = (img / 257).astype(np.uint8)
    if img.ndim == 2:
        return cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    if img.shape[2] == 4:
        alpha = img[:, :, 3:4].astype(np.float32) / 255.0
        rgb = img[:, :, :3].astype(np.float32)
        return (rgb * alpha + 255 * (1 - alpha)).astype(np.uint8)
    return img


def limit_size(img: np.ndarray, max_side: int) -> np.ndarray:
    """Scales the image down so its longest side is at most max_side (CPU time grows with pixels)."""
    h, w = img.shape[:2]
    if max(h, w) <= max_side:
        return img
    factor = max_side / max(h, w)
    return cv2.resize(img, (round(w * factor), round(h * factor)), interpolation=cv2.INTER_AREA)


def to_gray3(img: np.ndarray) -> np.ndarray:
    """Removes all colour (also a sepia tint) but keeps 3 channels."""
    return cv2.cvtColor(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), cv2.COLOR_GRAY2BGR)


def encode_png(img: np.ndarray) -> bytes:
    ok, png = cv2.imencode(".png", img)
    if not ok:
        raise RuntimeError("Could not encode the result image.")
    return png.tobytes()
