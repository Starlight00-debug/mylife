"""Owner-reviewed, byte-exact false positive; never a general image exemption."""
import hashlib

REVIEWED_PATH = 'docs/layout22-evidence/chromium-piano-dark-390x844.png'
REVIEWED_SHA256 = 'aa553f340d2392943dd37e6cb0ca13bc2dbcefe45ebec4fa6128b45199ab788f'


def is_reviewed_png_match(data, path, category, start, end):
    # The approved match is compressed IDAT pixel data, not a PNG text chunk.
    # All other locations/categories are still scanned, even within this file.
    return (path == REVIEWED_PATH and category == 'email-value'
            and (start, end) == REVIEWED_SPAN
            and hashlib.sha256(data).hexdigest() == REVIEWED_SHA256)


REVIEWED_SPAN = (831, 837)
