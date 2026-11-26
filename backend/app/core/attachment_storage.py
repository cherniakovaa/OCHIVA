from io import BytesIO
from pathlib import Path
from zipfile import BadZipFile, ZipFile
import re
import uuid
import warnings

from PIL import Image, UnidentifiedImageError


MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024

ALLOWED_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".txt": "text/plain",
}

IMAGE_FORMATS = {
    ".png": "PNG",
    ".jpg": "JPEG",
    ".jpeg": "JPEG",
    ".webp": "WEBP",
}

KEY_PATTERN = re.compile(
    r"attachments/[a-f0-9]{32}\.(png|jpg|jpeg|webp|pdf|docx|txt)"
)


class InvalidAttachment(ValueError):
    pass


def validate_attachment(filename: str, content: bytes) -> tuple[str, str]:
    name = filename.replace("\\", "/").split("/")[-1].strip()

    if not name or len(name) > 255 or any(ord(c) < 32 for c in name):
        raise InvalidAttachment("Invalid filename")

    extension = Path(name).suffix.lower()

    if extension not in ALLOWED_TYPES:
        raise InvalidAttachment("Unsupported file type")

    if not content:
        raise InvalidAttachment("File is empty")

    if len(content) > MAX_ATTACHMENT_BYTES:
        raise InvalidAttachment("File exceeds 20 MB")

    if extension in IMAGE_FORMATS:
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(BytesIO(content)) as image:
                    if image.format != IMAGE_FORMATS[extension]:
                        raise InvalidAttachment("Image format does not match filename")
                    if image.width * image.height > 25_000_000:
                        raise InvalidAttachment("Image dimensions are too large")
                    image.verify()
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError,
                Image.DecompressionBombWarning) as exc:
            raise InvalidAttachment("Invalid image") from exc

    elif extension == ".pdf":
        if not content.startswith(b"%PDF-"):
            raise InvalidAttachment("Invalid PDF file")

    elif extension == ".txt":
        if b"\x00" in content:
            raise InvalidAttachment("Invalid text file")
        try:
            content.decode("utf-8-sig")
        except UnicodeError as exc:
            raise InvalidAttachment("Text file must use UTF-8") from exc

    elif extension == ".docx":
        try:
            with ZipFile(BytesIO(content)) as archive:
                names = set(archive.namelist())
                if not {"[Content_Types].xml", "word/document.xml"} <= names:
                    raise InvalidAttachment("Invalid DOCX file")
                if len(names) > 2000:
                    raise InvalidAttachment("DOCX has too many entries")
                if sum(item.file_size for item in archive.infolist()) > 100 * 1024 * 1024:
                    raise InvalidAttachment("DOCX contents are too large")
        except BadZipFile as exc:
            raise InvalidAttachment("Invalid DOCX file") from exc

    return name, ALLOWED_TYPES[extension]


def resolve_attachment_file(media_root: Path, key: str) -> Path:
    if not KEY_PATTERN.fullmatch(key):
        raise InvalidAttachment("Invalid attachment reference")

    root = (media_root / "attachments").resolve()
    path = (media_root / key).resolve()

    if path.parent != root:
        raise InvalidAttachment("Invalid attachment reference")

    return path


def save_attachment(
    filename: str, content: bytes, media_root: Path
) -> tuple[str, str, str, int]:
    name, mime_type = validate_attachment(filename, content)
    extension = Path(name).suffix.lower()
    key = f"attachments/{uuid.uuid4().hex}{extension}"

    target = resolve_attachment_file(media_root, key)
    target.parent.mkdir(parents=True, exist_ok=True)

    temporary = target.parent / f".{uuid.uuid4().hex}.tmp"

    try:
        with temporary.open("xb") as output:
            output.write(content)
        temporary.replace(target)
    except Exception:
        temporary.unlink(missing_ok=True)
        raise

    return key, name, mime_type, len(content)


def delete_attachment_file(media_root: Path, key: str) -> None:
    path = resolve_attachment_file(media_root, key)
    path.unlink(missing_ok=True)
