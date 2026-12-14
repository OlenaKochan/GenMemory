"""DDColor network (ICCV 2023), copied unchanged from https://github.com/piddnad/DDColor
(commit 2adb63f, Apache-2.0, see LICENSE in this folder). Only the imports were changed to
relative ones, so the code does not clash with the `basicsr` package used by GFPGAN.
"""
from .model import DDColor

__all__ = ["DDColor"]
