"""Reads scanned pages on this computer with PP-OCRv6 small, an open model (Apache 2.0).

The model files ship inside the `rapidocr` package, so installing the requirements
installs the model. Nothing is downloaded or sent anywhere while reading.
"""

import math
import os
import re
from functools import lru_cache
from statistics import mean, median
from threading import Lock
from types import SimpleNamespace

LONG_EDGE = 2000  # Pixels. Keeps 8 pt print legible on A4.
MIN_SCORE = 0.8  # Upright, legible print scores well above this.

# PDFium is not thread-safe, and one page at a time keeps memory bounded.
_lock = Lock()


@lru_cache(maxsize=1)
def _engine():
    from rapidocr import RapidOCR

    return RapidOCR(
        params={
            "Global.log_level": "error",
            "Global.use_cls": False,
            "EngineConfig.onnxruntime.intra_op_num_threads": min(
                4, os.cpu_count() or 1
            ),
        }
    )


def respace(text):
    """Restore spaces the model drops beside digits and punctuation.

    Only unambiguous places are touched, so a quotation stays faithful to the page.
    """
    from server.extraction import MONTHS

    names = "|".join(sorted(MONTHS, key=len, reverse=True))
    text = re.sub(r"(?<=[^\W\d])([,|])(?=[^\W_])", r"\1 ", text)
    text = re.sub(r"\|(?=\w)", "| ", text)
    text = re.sub(rf"\b({names})(?=(?:19|20)\d\d\b)", r"\1 ", text, flags=re.I)
    text = re.sub(r"\b([SD][1-4])(?=[A-Z][a-z])", r"\1 ", text)
    return re.sub(
        r"\b((?:19|20)\d\d) ?([-–—]) ?(?=[^\W\d]|(?:19|20)\d\d\b)", r"\1 \2 ", text
    )


def _recognise(image):
    """Return (boxes, texts, quality). Quality is 0 when the print is sideways."""
    result = _engine()(image)
    if result.boxes is None or not result.txts:
        return [], [], 0
    boxes = [[(float(x), float(y)) for x, y in box] for box in result.boxes]
    wide = sum(math.dist(b[0], b[1]) >= math.dist(b[0], b[3]) for b in boxes)
    quality = mean(result.scores) if wide * 2 >= len(boxes) else 0
    return boxes, [respace(text) for text in result.txts], quality


def _segments(boxes, texts, scale):
    """Straighten a tilted scan and convert pixels to points."""
    tilt = median(math.atan2(b[1][1] - b[0][1], b[1][0] - b[0][0]) for b in boxes)
    cos, sin = math.cos(tilt), math.sin(tilt)
    segments = []
    for box, text in zip(boxes, texts):
        xs = [(x * cos + y * sin) / scale for x, y in box]
        ys = [(y * cos - x * sin) / scale for x, y in box]
        segments.append(
            {
                "text": text,
                "x0": min(xs),
                "x1": max(xs),
                "top": min(ys),
                "bottom": max(ys),
            }
        )
    return segments


def _words(segment):
    """Approximate word positions; column detection needs words, not whole lines."""
    text = segment["text"]
    unit = (segment["x1"] - segment["x0"]) / max(len(text), 1)
    start = 0
    for word in text.split():
        start = text.index(word, start)
        x0 = segment["x0"] + start * unit
        start += len(word)
        yield {**segment, "text": word, "x0": x0, "x1": segment["x0"] + start * unit}


def _rows(segments):
    rows = []
    for item in sorted(segments, key=lambda s: s["top"] + s["bottom"]):
        middle = (item["top"] + item["bottom"]) / 2
        if rows and middle - rows[-1][0] < (item["bottom"] - item["top"]) / 2:
            rows[-1][1].append(item)
        else:
            rows.append((middle, [item]))
    return [
        " ".join(s["text"] for s in sorted(row, key=lambda s: s["x0"]))
        for _, row in rows
    ]


def layout(segments, width, height):
    """Join recognised segments in reading order, one column after the other."""
    from server.extraction import find_gutter

    words = [word for segment in segments for word in _words(segment)]
    x = find_gutter(words, SimpleNamespace(width=width, height=height))
    if x is None:
        return "\n".join(_rows(segments))
    split = max((s["bottom"] for s in segments if s["x0"] < x < s["x1"]), default=0)
    head, left, right = [], [], []
    for s in segments:
        if (s["top"] + s["bottom"]) / 2 < split:
            head.append(s)
        else:
            (left if s["x1"] <= x else right).append(s)
    return "\n".join(_rows(head) + _rows(left) + _rows(right))


def read_pages(content, indexes):
    """Return {page index: text}. Pages without legible text give an empty string."""
    import numpy as np
    import pypdfium2

    texts = {}
    with _lock:
        document = pypdfium2.PdfDocument(content)
        try:
            for index in indexes:
                page = document[index]
                scale = min(LONG_EDGE / max(page.get_size()), 4)
                picture = page.render(scale=scale).to_pil().convert("RGB")
                upright = np.asarray(picture)[:, :, ::-1]
                best = ([], [], 0)
                # Only a page that reads badly is tried sideways and upside down.
                for turn in range(4):
                    image = np.ascontiguousarray(np.rot90(upright, turn))
                    boxes, found, quality = _recognise(image)
                    if quality > best[2]:
                        best = (boxes, found, quality)
                        size = image.shape[1] / scale, image.shape[0] / scale
                    if quality >= MIN_SCORE or (not found and turn == 0):
                        break
                boxes, found, quality = best
                texts[index] = (
                    layout(_segments(boxes, found, scale), *size)
                    if quality >= MIN_SCORE
                    else ""
                )
        finally:
            document.close()
    return texts
