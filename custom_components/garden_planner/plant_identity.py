"""Conservative identity matching without importing providers or HA."""

import re
from typing import Any


def botanical_identity(value: str) -> tuple[str, ...]:
    """Ignore botanical authorship, but keep species, hybrids and named ranks."""
    value = " ".join(value.split())
    match = re.match(r"^([A-Za-z][A-Za-z-]*)\s+(?:(×|x)\s+)?([a-z][a-z-]+)\b", value)
    if not match or match[3] in {"sp", "spp", "cf", "aff"}:
        return (value.casefold(),)
    result = [match[1].casefold(), "×" if match[2] else "", match[3]]
    for rank, epithet in re.findall(
        r"(?i:(subsp|ssp|var|forma|f))\.?\s+([a-z][a-z-]+)\b", value[match.end() :]
    ):
        rank = {"ssp": "subsp", "forma": "f"}.get(rank.casefold(), rank.casefold())
        result.extend((rank, epithet))
    result.extend(re.findall(r"['‘]([^'’]+)['’]", value))
    return tuple(result)


def find_existing_plant(
    records: list[dict[str, Any]], candidate: dict[str, Any], *, botanical: bool = True
) -> dict[str, Any] | None:
    name = " ".join(str(candidate.get("name") or "").casefold().split())
    scientific = str(candidate.get("botanical_name") or "").strip()
    identity = botanical_identity(scientific) if scientific else None
    for record in records:
        data = record["data"]
        other = str(data.get("botanical_name") or "").strip()
        other_identity = botanical_identity(other) if other else None
        if botanical and identity and identity == other_identity:
            return record
        if name and name == " ".join(str(data.get("name") or "").casefold().split()):
            # Two explicitly different taxa can legitimately share a common name.
            if identity and other_identity and identity != other_identity:
                continue
            return record
    return None
