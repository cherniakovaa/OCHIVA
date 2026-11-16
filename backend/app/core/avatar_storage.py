from io import BytesIO
import re
import uuid
import warnings
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError


MAX_AVATAR_BYTES = 5 * 1024 * 1024
MAX_AVATAR_PIXELS = 20_000_000
MAX_AVATAR_SIDE = 10_000
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
AVATAR_KEY_PATTERN = re.compile(r"^[a-f0-9]{32}\.webp$")


class InvalidAvatar(ValueError):
    pass


def normalize_avatar(content: bytes) -> bytes:
    if not content:
        raise InvalidAvatar("Choose a valid JPEG, PNG, or WebP image")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(content)) as image:
                if image.format not in ALLOWED_FORMATS:
                    raise InvalidAvatar("Only JPEG, PNG, and WebP images are supported")
                image.verify()

            with Image.open(BytesIO(content)) as image:
                if image.format not in ALLOWED_FORMATS:
                    raise InvalidAvatar("Only JPEG, PNG, and WebP images are supported")
                width, height = image.size
                if width > MAX_AVATAR_SIDE or height > MAX_AVATAR_SIDE or width * height > MAX_AVATAR_PIXELS:
                    raise InvalidAvatar("Image dimensions are too large. Use an image up to 20 megapixels")
                image.seek(0)
                image.load()
                oriented = ImageOps.exif_transpose(image)
                try:
                    has_alpha = oriented.mode in {"RGBA", "LA"} or "transparency" in oriented.info
                    clean_mode = "RGBA" if has_alpha else "RGB"
                    converted = oriented.convert(clean_mode)
                    clean_image = Image.new(clean_mode, converted.size)
                    clean_image.paste(converted)
                    converted.close()
                    clean_image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
                    output = BytesIO()
                    clean_image.save(output, format="WEBP", quality=88, method=6)
                    clean_image.close()
                    return output.getvalue()
                finally:
                    if oriented is not image:
                        oriented.close()
    except InvalidAvatar:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, Image.DecompressionBombWarning, EOFError, OSError, SyntaxError, ValueError) as exc:
        raise InvalidAvatar("The selected image is invalid or corrupted") from exc


def resolve_avatar_file(media_root: Path, key: str) -> Path:
    if not AVATAR_KEY_PATTERN.fullmatch(key):
        raise InvalidAvatar("Invalid avatar reference")
    root = media_root.resolve()
    path = (root / key).resolve()
    if path.parent != root:
        raise InvalidAvatar("Invalid avatar reference")
    return path


def save_avatar(content: bytes, media_root: Path) -> str:
    normalized = normalize_avatar(content)
    media_root.mkdir(parents=True, exist_ok=True)
    key = f"{uuid.uuid4().hex}.webp"
    target = resolve_avatar_file(media_root, key)
    temporary = media_root / f".{uuid.uuid4().hex}.tmp"
    try:
        with temporary.open("xb") as output:
            output.write(normalized)
        temporary.replace(target)
    except Exception:
        temporary.unlink(missing_ok=True)
        raise
    return key


def delete_avatar_file(media_root: Path, key: str) -> None:
    try:
        resolve_avatar_file(media_root, key).unlink(missing_ok=True)
    except (InvalidAvatar, OSError):
        return
