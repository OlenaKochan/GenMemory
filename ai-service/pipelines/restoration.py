"""RestorationPipeline: GenMemory's restoration steps around two pretrained models.

    original photo
        -> preprocessing      limit size; light denoising only if the analyzer found noise
        -> face restoration   GFPGAN v1.4 (only when faces were found)
        -> super-resolution   Real-ESRGAN x2plus (whole photo, x2)
        -> post-processing    a black & white photo stays black & white
        -> restored photo
"""

import os

import cv2
import numpy as np

from preprocessing.image_io import limit_size, to_gray3


class RestorationPipeline:
    UPSCALE = 2

    def __init__(self, weights_dir: str, device, max_side: int):
        self.weights_dir = weights_dir
        self.device = device
        self.max_side = max_side
        self._upsampler = None   # Real-ESRGAN
        self._face_restorer = None  # GFPGAN (uses Real-ESRGAN for the background)

    def is_ready(self) -> bool:
        return all(os.path.exists(os.path.join(self.weights_dir, f)) for f in ("GFPGANv1.4.pth", "RealESRGAN_x2plus.pth"))

    def load(self):
        """Loads both networks once; main.py calls this at start-up."""
        if self._face_restorer is not None:
            return
        from basicsr.archs.rrdbnet_arch import RRDBNet
        from gfpgan import GFPGANer
        from realesrgan import RealESRGANer

        net = RRDBNet(num_in_ch=3, num_out_ch=3, num_feat=64, num_block=23, num_grow_ch=32, scale=2)
        self._upsampler = RealESRGANer(
            scale=2,
            model_path=os.path.join(self.weights_dir, "RealESRGAN_x2plus.pth"),
            model=net,
            tile=400,  # tiles keep memory use low on a laptop
            tile_pad=10,
            pre_pad=0,
            half=self.device.type == "cuda",
            device=self.device,
        )
        self._face_restorer = GFPGANer(
            model_path=os.path.join(self.weights_dir, "GFPGANv1.4.pth"),
            upscale=self.UPSCALE,
            arch="clean",
            channel_multiplier=2,
            bg_upsampler=self._upsampler,
            device=self.device,
        )

    def run(self, img: np.ndarray, analysis: dict):
        """Returns (restored image, list of the steps that were applied)."""
        self.load()
        steps = []

        # 1. Preprocessing
        img = limit_size(img, self.max_side)
        steps.append(f"preprocess: {img.shape[1]}x{img.shape[0]}")
        if "noisy" in analysis["issues"]:
            img = cv2.fastNlMeansDenoisingColored(img, None, 4, 4, 7, 21)
            steps.append("denoise: non-local means")

        # 2 + 3. Face restoration and super-resolution
        if analysis["faces"] > 0:
            # GFPGAN finds the faces, restores them, upscales the background with Real-ESRGAN
            # and blends the faces back in.
            _, _, out = self._face_restorer.enhance(img, has_aligned=False, only_center_face=False, paste_back=True)
            steps.append(f"face restoration: GFPGAN v1.4 ({analysis['faces']} face(s))")
            steps.append("super-resolution: Real-ESRGAN x2")
        else:
            out, _ = self._upsampler.enhance(img, outscale=self.UPSCALE)
            steps.append("super-resolution: Real-ESRGAN x2 (no faces, GFPGAN skipped)")
        if out is None:
            raise RuntimeError("Restoration produced no image.")

        # 4. Post-processing: GFPGAN tends to add a skin tint to grey faces.
        if analysis["colorMode"] == "grayscale":
            out = to_gray3(out)
            steps.append("post-process: kept black & white")
        elif analysis["colorMode"] == "sepia":
            out = _keep_tint(out, img)
            steps.append("post-process: kept sepia tone")
        return out, steps


def _keep_tint(result: np.ndarray, original: np.ndarray) -> np.ndarray:
    """Takes brightness from the result and the (single) colour tint from the original."""
    res_lab = cv2.cvtColor(result, cv2.COLOR_BGR2Lab)
    orig_lab = cv2.cvtColor(original, cv2.COLOR_BGR2Lab)
    res_lab[:, :, 1] = int(np.median(orig_lab[:, :, 1]))
    res_lab[:, :, 2] = int(np.median(orig_lab[:, :, 2]))
    return cv2.cvtColor(res_lab, cv2.COLOR_Lab2BGR)
