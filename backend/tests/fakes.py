"""Test doubles shared across test modules."""

from sqlalchemy.exc import SQLAlchemyError


class BrokenSession:
    """Stands in for a Session whose database connection fails."""

    def execute(self, *args: object, **kwargs: object) -> None:
        raise SQLAlchemyError("connection refused (simulated)")


def make_pdf(text: str = "Axiom test paper", padding: int = 0) -> bytes:
    """A small, valid one-page PDF showing `text`.

    Different text gives different bytes (and so a different SHA-256), which is
    how tests make distinct uploads. `padding` appends a comment block to reach a
    given size (PDF comments start with "%" and are ignored by readers).
    """
    safe = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 18 Tf 72 720 Td ({safe}) Tj ET".encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R"
        b" /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.7\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    xref_at = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n".encode()
    if padding:
        out += b"%" + b"x" * (padding - 2) + b"\n"
    return bytes(out)
