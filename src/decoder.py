import sys
import zlib


DECODE_VALUES = [-1] * 123
for i, ch in enumerate("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"):
    DECODE_VALUES[ord(ch)] = i


def base62_decode_polytrack(s: str) -> bytes | None:
    out = bytearray()
    out_pos = 0

    def write_bits(char_value: int, value_len: int, is_last: bool) -> None:
        nonlocal out, out_pos
        byte_index = out_pos // 8
        while byte_index >= len(out):
            out.append(0)
        offset = out_pos - 8 * byte_index
        out[byte_index] |= ((char_value << offset) & 0xFF)
        if offset > 8 - value_len and not is_last:
            byte_index_next = byte_index + 1
            if byte_index_next >= len(out):
                out.append(0)
            out[byte_index_next] |= (char_value >> (8 - offset)) & 0xFF
        out_pos += value_len

    for i, ch in enumerate(s):
        code = ord(ch)
        if code >= len(DECODE_VALUES):
            return None
        val = DECODE_VALUES[code]
        if val == -1:
            return None
        value_len = 5 if (val & 30) == 30 else 6
        write_bits(val, value_len, i == len(s) - 1)

    return bytes(out)


def to_i32(u: int) -> int:
    return u - 0x100000000 if u & 0x80000000 else u


def read_u8(buf: bytes, off: int) -> tuple[int, int]:
    return buf[off], off + 1


def read_u16(buf: bytes, off: int) -> tuple[int, int]:
    return buf[off] | (buf[off + 1] << 8), off + 2


def read_u32(buf: bytes, off: int) -> tuple[int, int]:
    return (
        buf[off]
        | (buf[off + 1] << 8)
        | (buf[off + 2] << 16)
        | (buf[off + 3] << 24),
        off + 4,
    )


CP_IDS = {52, 65, 75, 77}
START_IDS = {5, 91, 92, 93}


def decode_track_code(track_code: str):
    if len(track_code) < 10 or not track_code.startswith("PolyTrack1"):
        return None
    track_code = track_code[10:]
    td_start = track_code.find("4p")
    if td_start == -1:
        return None
    track_data_str = track_code[td_start:]

    step1 = base62_decode_polytrack(track_data_str)
    if step1 is None:
        return None
    try:
        step2 = zlib.decompress(step1)
    except Exception:
        return None
    try:
        step2_str = step2.decode("utf-8")
    except Exception:
        return None
    step3 = base62_decode_polytrack(step2_str)
    if step3 is None:
        return None
    try:
        step4 = zlib.decompress(step3)
    except Exception:
        return None

    if not step4:
        return None
    name_len = step4[0]
    if 1 + name_len >= len(step4):
        return None
    author_len = step4[1 + name_len]
    name = step4[1 : 1 + name_len].decode("utf-8", errors="replace")
    author_start = 2 + name_len
    author_end = author_start + author_len
    author = step4[author_start:author_end].decode("utf-8", errors="replace") if author_len else ""
    track_data = step4[author_end:]
    return {"name": name, "author": author, "track_data": track_data}


def decode_track_data(data: bytes):
    off = 0
    env, off = read_u8(data, off)
    sun_dir, off = read_u8(data, off)
    min_x_u, off = read_u32(data, off)
    min_y_u, off = read_u32(data, off)
    min_z_u, off = read_u32(data, off)
    min_x, min_y, min_z = to_i32(min_x_u), to_i32(min_y_u), to_i32(min_z_u)
    data_bytes, off = read_u8(data, off)
    x_bytes = data_bytes & 3
    y_bytes = (data_bytes >> 2) & 3
    z_bytes = (data_bytes >> 4) & 3

    parts = []
    while off < len(data):
        pid, off = read_u8(data, off)
        amount, off = read_u32(data, off)
        blocks = []
        for _ in range(amount):
            x = 0
            for i in range(x_bytes):
                x |= data[off + i] << (8 * i)
            off += x_bytes

            y = 0
            for i in range(y_bytes):
                y |= data[off + i] << (8 * i)
            off += y_bytes

            z = 0
            for i in range(z_bytes):
                z |= data[off + i] << (8 * i)
            off += z_bytes

            rotation, off = read_u8(data, off)
            dir_val, off = read_u8(data, off)
            color, off = read_u8(data, off)

            cp_order = None
            if pid in CP_IDS:
                cp_order, off = read_u16(data, off)
            start_order = None
            if pid in START_IDS:
                start_order, off = read_u32(data, off)

            blocks.append(
                {
                    "x": x,
                    "y": y,
                    "z": z,
                    "rotation": rotation,
                    "dir": dir_val,
                    "color": color,
                    "cp_order": cp_order,
                    "start_order": start_order,
                }
            )
        parts.append({"id": pid, "amount": amount, "blocks": blocks})

    return {
        "env": env,
        "sun_dir": sun_dir,
        "min_x": min_x,
        "min_y": min_y,
        "min_z": min_z,
        "data_bytes": data_bytes,
        "parts": parts,
    }


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python scripts/decode_poly.py '<PolyTrackCode>'", file=sys.stderr)
        return 1
    code = sys.argv[1]
    tr = decode_track_code(code)
    if tr is None:
        print("Failed to decode track code", file=sys.stderr)
        return 2
    info = decode_track_data(tr["track_data"])
    print(f"Track name: {tr['name']}")
    print(f"Track author: {tr['author']}")
    print(f"Environment: {info['env']}")
    print(f"Sun direction: {info['sun_dir']}")
    print(f"Min coords: x={info['min_x']} y={info['min_y']} z={info['min_z']}")
    print(f"Data bytes: {info['data_bytes']}")
    print(f"Parts: {len(info['parts'])}")
    for pi, part in enumerate(info["parts"]):
        print(f"- Part[{pi}]: id={part['id']} amount={part['amount']}")
        for bi, b in enumerate(part["blocks"]):
            print(
                "  - Block[{}]: x={} y={} z={} rotation={} dir={} color={} cp_order={} start_order={}".format(
                    bi, b["x"], b["y"], b["z"], b["rotation"], b["dir"], b["color"], b["cp_order"], b["start_order"]
                )
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


