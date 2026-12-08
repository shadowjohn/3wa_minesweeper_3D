"""Normalize the approved TW-G7 commuter clips and expose walk phase to E8."""

import hashlib
import json
import struct
import sys
from pathlib import Path


SOURCE_SHA = "76fb59a11144d6090bdd3e5ceca5e31bcec139f50d99659b075db84e52e9ec64"
JSON_CHUNK = 0x4E4F534A
BIN_CHUNK = 0x004E4942


def prepare(source: Path, output: Path) -> None:
    data = source.read_bytes()
    if hashlib.sha256(data).hexdigest() != SOURCE_SHA:
        raise ValueError("Expected the verified TW-G7 commuter from 9fc2cf3")

    json_length, _ = struct.unpack_from("<II", data, 12)
    model = json.loads(data[20:20 + json_length])
    binary = bytearray(data[28 + json_length:])
    shifted = set()
    for animation in model["animations"]:
        for index in {sampler["input"] for sampler in animation["samplers"]}:
            if index in shifted:
                continue
            shifted.add(index)
            accessor = model["accessors"][index]
            view = model["bufferViews"][accessor["bufferView"]]
            offset = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
            fmt = f"<{accessor['count']}f"
            times = struct.unpack_from(fmt, binary, offset)
            normalized = [time - times[0] for time in times]
            struct.pack_into(fmt, binary, offset, *normalized)
            accessor["min"], accessor["max"] = [0], [normalized[-1]]

    # This empty node tracks the clip's normalized phase. The E8 host mixer
    # updates it with the pose, so walking never advances during a held frame.
    marker = len(model["nodes"])
    model["nodes"].append({"name": "MineWalkPhase"})
    scene = model["scenes"][model.get("scene", 0)]
    scene["nodes"].append(marker)
    walk = next(animation for animation in model["animations"] if animation["name"] == "walk")
    end_times = next(s["input"] for s in walk["samplers"]
                     if model["accessors"][s["input"]]["count"] == 2)
    offset = len(binary)
    binary.extend(struct.pack("<6f", 0, 0, 0, 1, 0, 0))
    view = len(model["bufferViews"])
    model["bufferViews"].append({"buffer": 0, "byteOffset": offset, "byteLength": 24})
    position = len(model["accessors"])
    model["accessors"].append({"bufferView": view, "componentType": 5126,
                               "count": 2, "type": "VEC3"})
    sampler = len(walk["samplers"])
    walk["samplers"].append({"input": end_times, "output": position, "interpolation": "LINEAR"})
    walk["channels"].append({"sampler": sampler, "target": {"node": marker, "path": "translation"}})
    model["buffers"][0]["byteLength"] = len(binary)

    description = json.dumps(model, ensure_ascii=False, separators=(",", ":")).encode("utf8")
    description += b" " * (-len(description) % 4)
    output.write_bytes(
        struct.pack("<4sIIII", b"glTF", 2, 28 + len(description) + len(binary), len(description), JSON_CHUNK)
        + description + struct.pack("<II", len(binary), BIN_CHUNK) + binary
    )


if __name__ == "__main__":
    prepare(Path(sys.argv[1]), Path(sys.argv[2]))
