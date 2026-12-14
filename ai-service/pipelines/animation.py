"""AnimationPipeline: one photo -> a 5.5 s video in which the faces move (LivePortrait).

    photo
        -> preprocessing        limit size, even width/height (needed by the video codec)
        -> face detection       InsightFace + LivePortrait landmarks; up to MAX_FACES people
        -> motion generation    GenMemory's own part: for every frame a small "motion curve"
                                gives head angles, eye openness, smile, eyebrows, gaze, distance.
                                With several people each one gets a slightly different motion.
        -> key frames           only frames where the face really changes are rendered by
                                LivePortrait (2-3 per second at most); a pose that was already
                                rendered is reused (e.g. every blink uses the same eye states)
        -> in-between frames    made from the two neighbouring key frames with optical flow
                                (the pixels are moved, not just mixed), so the video is smooth
        -> post-processing      every animated face is blended back into the full photo
        -> MP4 video            24 fps, H.264

Speed: rendering one face with LivePortrait takes several seconds on a CPU and is by far the
most expensive step. Everything else (motion curves, optical flow, blending, encoding) takes
milliseconds per frame, so the video length is cheap and the number of rendered key frames
decides the time.

LivePortrait is normally driven by a video of another person. Here the motion is generated
from simple curves instead, so every mode does exactly what its name says. The keypoint offsets
for smile, eyebrows and gaze come from LivePortrait's own editing code (src/gradio_pipeline.py).
LivePortrait animates the head and face only, so there are no hand or body movements.
"""

import math
import os
import sys

import cv2
import numpy as np

from preprocessing.image_io import limit_size

# Modes that are really implemented. "Talking" needs an audio-driven model (SadTalker/Wav2Lip),
# and hand/body movement a full-body model, which we left out on purpose.
MODES = ("natural", "blink", "smile", "head", "nod", "tilt", "lean", "brows", "look")

FPS = 24            # frames per second of the MP4
SECONDS = 5.5       # length of the video
MAX_GAP = 12        # at most this many frames between two rendered key frames (0.5 s)
MAX_FACES = 3       # people animated in one photo (the largest faces)
MIN_FACE = 0.5      # smaller faces (relative to the largest one) stay still, e.g. people far behind
MIN_SCORE = 0.7     # detector confidence needed for a second or third face (avoids false faces)

# How much of a change of each motion value counts as "the face looks different".
# A new key frame is rendered when the sum of these changes since the last key frame reaches 1.
_STEP = {"yaw": 5.0, "pitch": 3.5, "roll": 3.5, "eyes": 0.5, "smile": 0.4,
         "brow": 7.0, "gaze": 9.0, "zoom": 0.03}
# Key frames are rendered for poses rounded to these steps. A rounded pose that was already
# rendered is reused, e.g. every blink reuses the same few eye states, and a head turn that
# comes back reuses the frames of the way out.
_GRID = {"yaw": 2.0, "pitch": 1.5, "roll": 1.5, "eyes": 0.25, "smile": 0.15,
         "brow": 3.0, "gaze": 4.0, "zoom": 0.0125}
_REST = {"yaw": 0.0, "pitch": 0.0, "roll": 0.0, "eyes": 1.0, "smile": 0.0,
         "brow": 0.0, "gaze": 0.0, "zoom": 1.0}


class NoFace(ValueError):
    """LivePortrait found no face to animate."""


# ---------------------------------------------------------------- motion curves (t = 0..1)

def _bump(t, center, width):
    """0 -> 1 -> 0 around `center`, smooth (raised cosine)."""
    x = (t - center) / width
    return 0.5 * (1 + math.cos(math.pi * x)) if abs(x) < 1 else 0.0


def _plateau(t, rise, fall, ramp=0.12):
    """0, smooth rise to 1 at `rise`, hold, smooth fall to 0 at `fall`."""
    if t < rise - ramp or t > fall + ramp:
        return 0.0
    if t < rise:
        return 0.5 * (1 - math.cos(math.pi * (t - rise + ramp) / ramp))
    if t > fall:
        return 0.5 * (1 + math.cos(math.pi * (t - fall) / ramp))
    return 1.0


def _blinks(t, centers, width=0.04):
    """Eye openness with quick blinks (a blink lasts about 0.4 s)."""
    return 1 - max(_bump(t, c, width) for c in centers)


def motion_at(mode: str, t: float, person: int = 0) -> dict:
    """Motion of one person in one frame. Angles in degrees relative to the photo,
    eyes 1 = as in the photo, zoom 1 = same distance. Starts and ends at rest, so the video loops.
    `person` (0, 1, 2) gives every person a slightly different timing and motion."""
    m = dict(_REST)
    s = 0.06 * person                      # small time shift between people
    side = -1 if person % 2 else 1         # neighbours turn in opposite directions
    wave = math.sin(2 * math.pi * t)       # one smooth back-and-forth over the video
    env = math.sin(math.pi * t)            # 0 at the start and the end
    if mode == "blink":
        m["eyes"] = _blinks(t, (0.22 + s, 0.52 + s, 0.8 + s / 2))
    elif mode == "smile":
        m["smile"] = 0.9 * _plateau(t, 0.25 + s, 0.72, ramp=0.15)
        m["eyes"] = _blinks(t, (0.86,))
    elif mode == "head":
        m["yaw"] = side * 12 * wave
        m["pitch"] = 2 * wave * wave        # the head dips a little when turned
        m["eyes"] = _blinks(t, (0.5 + s,))
    elif mode == "nod":
        m["pitch"] = 6 * (_bump(t, 0.3 + s, 0.14) + _bump(t, 0.62 + s, 0.14))
        m["eyes"] = _blinks(t, (0.85,))
    elif mode == "tilt":
        m["roll"] = side * 7 * wave
        m["yaw"] = side * 2 * wave
        m["eyes"] = _blinks(t, (0.5 + s,))
    elif mode == "lean":
        k = _plateau(t, 0.28 + s, 0.62, ramp=0.2)
        m["zoom"] = 1 + 0.05 * k
        m["pitch"] = 2 * k
        m["smile"] = 0.3 * k
        m["eyes"] = _blinks(t, (0.45 + s, 0.88))
    elif mode == "brows":
        k = _plateau(t, 0.3 + s, 0.6, ramp=0.12)
        m["brow"] = 12 * k
        m["eyes"] = 1 + 0.12 * k if t < 0.8 else _blinks(t, (0.86,))
        m["smile"] = 0.35 * _plateau(t, 0.72, 0.9, ramp=0.1)
    elif mode == "look":
        m["gaze"] = side * 14 * math.sin(2 * math.pi * (t + s / 2)) * env
        m["yaw"] = side * 3 * wave
        m["eyes"] = _blinks(t, (0.5 + s,))
    elif mode == "natural":
        v = person % 3
        if v == 0:   # a calm look around, two blinks and a light smile
            m["yaw"] = 5 * wave
            m["pitch"] = 1.5 * wave * wave
            m["roll"] = 1.5 * wave
            m["eyes"] = _blinks(t, (0.28, 0.74))
            m["smile"] = 0.4 * _plateau(t, 0.4, 0.82, ramp=0.2)
        elif v == 1:  # a small head turn the other way, smile earlier, raised eyebrows
            m["yaw"] = -7 * wave
            m["roll"] = -2 * wave
            m["eyes"] = _blinks(t, (0.4, 0.9))
            m["smile"] = 0.5 * _plateau(t, 0.18, 0.6, ramp=0.18)
            m["brow"] = 5 * _bump(t, 0.5, 0.2)
        else:         # a slight nod and a glance aside
            m["pitch"] = 3 * math.sin(2 * math.pi * t) * env
            m["roll"] = 2 * wave
            m["gaze"] = 8 * math.sin(2 * math.pi * t) * env
            m["eyes"] = _blinks(t, (0.2, 0.62))
            m["smile"] = 0.3 * _plateau(t, 0.5, 0.85, ramp=0.15)
    else:
        raise ValueError(f"Unknown animation mode: {mode}")
    return m


def rounded(m) -> dict:
    """The pose that is rendered for motion m (rounded to _GRID)."""
    return {k: round((m[k] - _REST[k]) / _GRID[k]) * _GRID[k] + _REST[k] for k in m}


def choose_keys(motions) -> list:
    """Indices of the frames that are rendered by LivePortrait.

    A frame becomes a key frame when the face has changed enough since the last key frame,
    when a motion turns around (the fully closed eye of a blink, the end of a head turn),
    or when MAX_GAP frames have passed while something is moving. Frames in between are
    interpolated. A face that does not move needs no new key frames at all."""
    def change(a, b):
        return sum(abs(a[k] - b[k]) / _STEP[k] for k in _STEP)

    n = len(motions)
    poses = [rounded(m) for m in motions]
    keys = [0]
    for i in range(1, n):
        last = motions[keys[-1]]
        cur = motions[i]
        if i < n - 1 and poses[i] == poses[keys[-1]]:
            continue  # looks the same as the last key frame
        # a motion that turns around after moving noticeably since the last key frame
        turning = i < n - 1 and any(
            (cur[k] - motions[i - 1][k]) * (motions[i + 1][k] - cur[k]) < 0
            and abs(cur[k] - last[k]) >= 0.4 * _STEP[k] for k in _STEP)
        if i == n - 1 or change(cur, last) >= 1 or turning or i - keys[-1] >= MAX_GAP:
            keys.append(i)
    return keys


def _expression(exp, m):
    """Keypoint offsets from LivePortrait's own editing code (src/gradio_pipeline.py, MIT)."""
    smile, brow, gaze = m["smile"], m["brow"], m["gaze"]
    if smile:
        exp[0, 20, 1] += smile * -0.01
        exp[0, 14, 1] += smile * -0.02
        exp[0, 17, 1] += smile * 0.0065
        exp[0, 17, 2] += smile * 0.003
        exp[0, 13, 1] += smile * -0.00275
        exp[0, 16, 1] += smile * -0.00275
        exp[0, 3, 1] += smile * -0.0035
        exp[0, 7, 1] += smile * -0.0035
    if brow > 0:
        exp[0, 1, 1] += brow * 0.001
        exp[0, 2, 1] += brow * -0.001
    if gaze:
        exp[0, 11, 0] += gaze * (0.0007 if gaze > 0 else 0.001)
        exp[0, 15, 0] += gaze * (0.001 if gaze > 0 else 0.0007)
    return exp


# ---------------------------------------------------------------- in-between frames

_dis = None


def _flow(a, b):
    """Dense optical flow from crop a to crop b (OpenCV DIS, a few ms on 512x512)."""
    global _dis
    if _dis is None:
        _dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    ga = cv2.cvtColor(a, cv2.COLOR_RGB2GRAY)
    gb = cv2.cvtColor(b, cv2.COLOR_RGB2GRAY)
    return _dis.calc(ga, gb, None)


def _between(a, b, f_ab, f_ba, s, grid):
    """Frame at position s (0..1) between key frames a and b.
    Both key frames are moved towards time s along the flow and then mixed
    (the approximation from Super SloMo, Jiang et al. 2018)."""
    f_ta = -(1 - s) * s * f_ab + s * s * f_ba
    f_tb = (1 - s) * (1 - s) * f_ab - s * (1 - s) * f_ba
    wa = cv2.remap(a, grid + f_ta, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    wb = cv2.remap(b, grid + f_tb, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return cv2.addWeighted(wa, 1 - s, wb, s, 0)


def interpolate(key_idx, key_frames, n):
    """All n frames from the key frames (lists of equal length, frames as uint8 RGB)."""
    frames = [None] * n
    h, w = key_frames[0].shape[:2]
    grid = np.dstack(np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32)))
    for (i, a), (j, b) in zip(zip(key_idx, key_frames), zip(key_idx[1:], key_frames[1:])):
        frames[i] = a
        if j - i < 2:
            continue
        if a is b:  # the same pose: nothing to interpolate
            for k in range(i + 1, j):
                frames[k] = a
            continue
        f_ab, f_ba = _flow(a, b), _flow(b, a)
        for k in range(i + 1, j):
            frames[k] = _between(a, b, f_ab, f_ba, (k - i) / (j - i), grid)
    frames[key_idx[-1]] = key_frames[-1]
    return frames


# ---------------------------------------------------------------- pipeline

class AnimationPipeline:
    def __init__(self, liveportrait_dir: str, device, max_side: int):
        self.root = liveportrait_dir
        self.device = device
        self.max_side = max_side
        self._wrapper = None

    def is_ready(self) -> bool:
        w = os.path.join(self.root, "pretrained_weights")
        return os.path.isdir(os.path.join(self.root, "src")) and all(
            os.path.exists(os.path.join(w, p)) for p in (
                "liveportrait/base_models/warping_module.pth",
                "liveportrait/retargeting_models/stitching_retargeting_module.pth",
                "liveportrait/landmark.onnx",
                "insightface/models/buffalo_l/det_10g.onnx",
            ))

    def load(self):
        """Loads LivePortrait once; main.py calls this at start-up."""
        if self._wrapper is not None:
            return
        if self.root not in sys.path:
            sys.path.insert(0, self.root)
        import torch
        from src.config.crop_config import CropConfig
        from src.config.inference_config import InferenceConfig
        from src.live_portrait_wrapper import LivePortraitWrapper
        from src.utils.camera import get_rotation_matrix
        from src.utils.crop import crop_image, paste_back, prepare_paste_back
        from src.utils.cropper import Cropper

        cpu = self.device.type != "cuda"
        inf_cfg = InferenceConfig(flag_force_cpu=cpu, flag_use_half_precision=not cpu)
        crop_cfg = CropConfig(flag_force_cpu=cpu)
        self._wrapper = LivePortraitWrapper(inference_cfg=inf_cfg)
        self._cropper = Cropper(crop_cfg=crop_cfg, flag_force_cpu=cpu)
        self._crop_cfg = crop_cfg
        self._inf_cfg = inf_cfg
        self._torch = torch
        self._rot = get_rotation_matrix
        self._crop_image = crop_image
        self._paste_back, self._prepare_paste_back = paste_back, prepare_paste_back

    # -- LivePortrait parts (the only code that touches the model)

    def _prepare_faces(self, img_rgb):
        """Detects up to MAX_FACES faces and prepares each one for rendering (once per video)."""
        lp, cfg = self._wrapper, self._crop_cfg
        img_bgr = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2BGR)
        found = self._cropper.face_analysis_wrapper.get(
            img_bgr, flag_do_landmark_2d_106=True, direction="large-small", max_face_num=0)
        if not found:
            return []
        # The largest face is always animated; others only if they are clearly real and big enough.
        widths = [f.bbox[2] - f.bbox[0] for f in found]
        found = [f for i, (f, fw) in enumerate(zip(found, widths)) if i == 0 or (
            fw >= MIN_FACE * widths[0] and getattr(f, "det_score", 1.0) >= MIN_SCORE)][:MAX_FACES]
        dsize = (img_rgb.shape[1], img_rgb.shape[0])
        faces = []
        for f in found:
            # The same steps as LivePortrait's Cropper.crop_source_image, for every face.
            crop = self._crop_image(img_rgb, f.landmark_2d_106, dsize=cfg.dsize, scale=cfg.scale,
                                    vx_ratio=cfg.vx_ratio, vy_ratio=cfg.vy_ratio, flag_do_rot=cfg.flag_do_rot)
            crop_256 = cv2.resize(crop["img_crop"], (256, 256), interpolation=cv2.INTER_AREA)
            lmk = self._cropper.human_landmark_runner.run(img_rgb, f.landmark_2d_106)
            source = lp.prepare_source(crop_256)
            info = lp.get_kp_info(source)
            t_s = info["t"].clone()
            t_s[..., 2] = 0  # like LivePortrait: no movement towards the camera
            faces.append({
                "info": info, "lmk": lmk, "t_s": t_s,
                "feature": lp.extract_feature_3d(source),
                "x_s": lp.transform_keypoint(info),
                "r_s": self._rot(info["pitch"], info["yaw"], info["roll"]),
                "eye_open": float(lp.calc_combined_eye_ratio([[0.0]], lmk)[0, :2].mean()),
                "M_c2o": crop["M_c2o"],
                "mask": self._prepare_paste_back(self._inf_cfg.mask_crop, crop["M_c2o"], dsize=dsize),
                "box": [float(v) for v in f.bbox[:4]],
            })
        return faces

    def _render(self, face, m):
        """One rendered face crop (512x512 RGB) for motion m."""
        lp, info = self._wrapper, face["info"]
        r_d = self._rot(info["pitch"] + m["pitch"], info["yaw"] + m["yaw"], info["roll"] + m["roll"])
        r_new = (r_d @ face["r_s"].permute(0, 2, 1)) @ face["r_s"]
        exp = _expression(info["exp"].clone(), m)
        x_d = m["zoom"] * info["scale"] * (info["kp"] @ r_new + exp) + face["t_s"][:, None, :]
        eye_ratio = lp.calc_combined_eye_ratio([[face["eye_open"] * m["eyes"]]], face["lmk"])
        x_d = x_d + lp.retarget_eye(face["x_s"], eye_ratio)
        x_d = lp.stitching(face["x_s"], x_d)
        out = lp.warp_decode(face["feature"], face["x_s"], x_d)
        return lp.parse_output(out["out"])[0]

    # -- the pipeline

    def run(self, img_bgr: np.ndarray, mode: str, out_path: str):
        """Writes an MP4 to out_path. Returns the list of steps."""
        if mode not in MODES:
            raise ValueError(f"Unknown animation mode: {mode}")
        self.load()
        steps = []

        # 1. Preprocessing
        img = limit_size(img_bgr, self.max_side)
        h, w = img.shape[:2]
        img = img[: h - h % 2, : w - w % 2]
        img_rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        steps.append(f"preprocess: {img.shape[1]}x{img.shape[0]}")

        with self._torch.no_grad():
            # 2. Face detection: every person is prepared once
            faces = self._prepare_faces(img_rgb)
            if not faces:
                raise NoFace("No face was found to animate.")
            _separate_masks(faces, img_rgb.shape[:2])
            steps.append(f"face detection: InsightFace + LivePortrait landmarks, {len(faces)} face(s) animated")

            # 3 + 4. Motion curves and key frames, separately for every person
            n = round(FPS * SECONDS)
            rendered = 0
            per_face = []
            for p, face in enumerate(faces):
                motions = [motion_at(mode, i / (n - 1), p) for i in range(n)]
                keys = choose_keys(motions)
                cache = {}  # rounded motion -> rendered crop (identical poses are rendered once)
                key_frames = []
                for i in keys:
                    pose = rounded(motions[i])
                    sig = tuple(round(v, 4) for v in pose.values())
                    if sig not in cache:
                        cache[sig] = self._render(face, pose)
                    key_frames.append(cache[sig])
                rendered += len(cache)
                per_face.append((keys, key_frames))
        steps.append(f"motion: '{mode}', {sum(len(k) for k, _ in per_face)} key frames, "
                     f"{rendered} rendered, {n} frames at {FPS} fps ({n / FPS:.1f} s)")
        steps.append("rendering: LivePortrait (warping + SPADE generator)")

        # 5. In-between frames (optical flow) and blending every face back into the photo
        crops = [interpolate(keys, key_frames, n) for keys, key_frames in per_face]
        frames = []
        for i in range(n):
            frame = img_rgb
            for face, face_crops in zip(faces, crops):
                frame = self._paste_back(face_crops[i], face["M_c2o"], frame, face["mask"])
            frames.append(frame)
        steps.append("in-between frames: optical flow (OpenCV DIS)")

        _write_mp4(frames, out_path)
        steps.append("post-process: faces blended into the photo, H.264 MP4")
        return steps


def _separate_masks(faces, shape):
    """With several people, each blending mask only covers the area that is closer to its own
    face than to another one, so one person's animation never paints over a neighbour."""
    if len(faces) < 2:
        return
    h, w = shape
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    dist = []
    for f in faces:
        x0, y0, x1, y1 = f["box"]
        size = max(x1 - x0, y1 - y0, 1.0)
        dist.append(np.hypot(xs - (x0 + x1) / 2, ys - (y0 + y1) / 2) / size)
    owner = np.argmin(np.stack(dist), axis=0)
    for i, f in enumerate(faces):
        x0, _, x1, _ = f["box"]
        soft = cv2.GaussianBlur((owner == i).astype(np.float32), (0, 0), max(2.0, (x1 - x0) * 0.08))
        f["mask"] = f["mask"] * soft[..., None]


def _write_mp4(frames_rgb, path):
    import imageio
    writer = imageio.get_writer(
        path, fps=FPS, codec="libx264", quality=None, pixelformat="yuv420p",
        ffmpeg_params=["-crf", "18", "-preset", "veryfast", "-movflags", "+faststart"], macro_block_size=2,
    )
    try:
        for f in frames_rgb:
            writer.append_data(f)
    finally:
        writer.close()
