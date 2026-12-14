"""PhotoAnalyzer: GenMemory's own analysis step, done before any AI processing.

It measures a few simple, explainable properties of a photo and turns them into
recommendations. It never starts an operation itself: the user decides.

    colour      Lab colour space: if all pixels share (almost) the same a/b tint the photo is
                monochrome; no tint = black & white, a warm tint = sepia.
    faces       RetinaFace detector (facexlib, the same weights GFPGAN uses).
    resolution  width x height of the original file.
    sharpness   variance of the Laplacian (low = blurry).
    noise       Immerkær's fast noise estimation (1996).
    contrast    standard deviation of the brightness.
"""

import math

import cv2
import numpy as np

# Thresholds were picked by trying old family photos; they are easy to tune here.
LOW_RES_SIDE = 800          # longest side below this -> "low resolution"
BLURRY_BELOW = 120          # Laplacian variance, measured at 512 px
NOISY_ABOVE = 6.0           # estimated noise sigma (0..255 scale)
LOW_CONTRAST_BELOW = 0.16   # brightness std / 255
MONO_TINT_SPREAD = 3.5      # std of a/b channels; below = one tint for the whole photo
SEPIA_TINT = 4.0            # mean distance from neutral grey in a/b


class PhotoAnalyzer:
    def __init__(self, face_detector_loader):
        # The detector is loaded only when the first photo is analysed.
        self._load_detector = face_detector_loader
        self._detector = None

    def analyze(self, img: np.ndarray) -> dict:
        h, w = img.shape[:2]
        small = _resize_longest(img, 512)
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)

        color_mode = _color_mode(small)
        sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        noise = _noise_sigma(gray)
        contrast = float(gray.std() / 255.0)
        boxes = self.face_boxes(img)
        faces = len(boxes)

        issues = []
        if max(h, w) < LOW_RES_SIDE:
            issues.append("low_resolution")
        if sharpness < BLURRY_BELOW:
            issues.append("blurry")
        if noise > NOISY_ABOVE:
            issues.append("noisy")
        if contrast < LOW_CONTRAST_BELOW:
            issues.append("low_contrast")

        # Simple score: every problem costs points.
        penalty = {"low_resolution": 25, "blurry": 30, "noisy": 20, "low_contrast": 15}
        score = max(0, 100 - sum(penalty[i] for i in issues))
        quality = "good" if score >= 75 else "medium" if score >= 45 else "poor"

        recommended = []
        if issues or (faces and quality != "good"):
            recommended.append("restore")
        if color_mode != "color":
            recommended.append("colorize")
        if faces:
            recommended.append("animate")

        return {
            "width": w,
            "height": h,
            "colorMode": color_mode,          # color | grayscale | sepia
            "isMonochrome": color_mode != "color",
            "faces": faces,
            "faceBoxes": boxes,               # [x1, y1, x2, y2] in original pixels
            "sharpness": round(sharpness, 1),
            "noise": round(noise, 2),
            "contrast": round(contrast, 3),
            "qualityScore": score,
            "quality": quality,               # good | medium | poor
            "issues": issues,
            "recommended": recommended,
        }

    def face_boxes(self, img: np.ndarray) -> list:
        """Face rectangles [x1, y1, x2, y2] in the coordinates of `img`."""
        if self._detector is None:
            self._detector = self._load_detector()
        work = _resize_longest(img, 768)  # faces in old photos are large enough at this size
        scale = img.shape[1] / work.shape[1]
        with _no_grad():
            boxes = self._detector.detect_faces(work, 0.97)
        if boxes is None:
            return []
        return [[round(float(v) * scale) for v in b[:4]] for b in boxes]


def _resize_longest(img, side):
    h, w = img.shape[:2]
    if max(h, w) <= side:
        return img
    f = side / max(h, w)
    return cv2.resize(img, (round(w * f), round(h * f)), interpolation=cv2.INTER_AREA)


def _color_mode(img_bgr) -> str:
    lab = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2Lab).astype(np.float32)
    a, b = lab[:, :, 1] - 128, lab[:, :, 2] - 128
    spread = math.hypot(float(a.std()), float(b.std()))
    if spread > MONO_TINT_SPREAD:
        return "color"
    tint = math.hypot(float(a.mean()), float(b.mean()))
    return "sepia" if tint > SEPIA_TINT else "grayscale"


def _noise_sigma(gray) -> float:
    """J. Immerkær, "Fast Noise Variance Estimation", 1996."""
    kernel = np.array([[1, -2, 1], [-2, 4, -2], [1, -2, 1]], np.float64)
    h, w = gray.shape
    conv = cv2.filter2D(gray.astype(np.float64), -1, kernel)[1:-1, 1:-1]
    return float(np.abs(conv).sum() * math.sqrt(math.pi / 2) / (6 * (w - 2) * (h - 2)))


def _no_grad():
    import torch
    return torch.no_grad()
