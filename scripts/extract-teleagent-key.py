#!/usr/bin/env python
"""Extract TeleAgent's Chromium OSCrypt AES key (Windows DPAPI -> base64 key file).

Reads:
  <teleagent-data>/Local State                 -> os_crypt.encrypted_key (DPAPI-protected)
  <teleagent-data>/current-owner.json          -> ownerDir
  <teleagent-data>/users/<owner>/app-auth/token.json (optional validation)

Writes:
  <out> : base64-encoded 32-byte AES-256-GCM key used to decrypt token.json (scheme=safe_storage)

Never prints the key or token contents; only lengths and expiry metadata.
"""
import argparse
import base64
import ctypes
import ctypes.wintypes as wt
import json
import os
import sys
import time


class BLOB(ctypes.Structure):
    _fields_ = [("cbData", wt.DWORD), ("pbData", ctypes.POINTER(ctypes.c_byte))]


def dpapi_unprotect(data: bytes) -> bytes:
    buf = (ctypes.c_byte * len(data)).from_buffer_copy(data)
    blob_in = BLOB(len(data), buf)
    blob_out = BLOB()
    ok = ctypes.windll.crypt32.CryptUnprotectData(
        ctypes.byref(blob_in), None, None, None, None, 0, ctypes.byref(blob_out)
    )
    if not ok:
        raise RuntimeError("CryptUnprotectData failed")
    try:
        return ctypes.string_at(blob_out.pbData, blob_out.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(blob_out.pbData)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--teleagent-data", default=os.path.expanduser(r"~\.local\share\TeleAgent"))
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    base = args.teleagent_data
    local_state_path = os.path.join(base, "Local State")
    if not os.path.isfile(local_state_path):
        print(f"[extract-teleagent-key] Local State not found: {local_state_path}", file=sys.stderr)
        return 1
    with open(local_state_path, encoding="utf-8") as f:
        ls = json.load(f)
    enc_key_b64 = (ls.get("os_crypt") or {}).get("encrypted_key")
    if not enc_key_b64:
        print("[extract-teleagent-key] os_crypt.encrypted_key missing (TeleAgent never logged in?)", file=sys.stderr)
        return 2
    raw = base64.b64decode(enc_key_b64)
    if raw[:5] != b"DPAPI":
        print("[extract-teleagent-key] unexpected encrypted_key prefix (expected DPAPI)", file=sys.stderr)
        return 3
    key = dpapi_unprotect(raw[5:])
    if len(key) != 32:
        print(f"[extract-teleagent-key] unexpected key length: {len(key)}", file=sys.stderr)
        return 4

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="ascii") as f:
        f.write(base64.b64encode(key).decode("ascii"))

    # Validate by checking token file presence / metadata only (do not print secrets)
    info = {"keyBytes": len(key)}
    try:
        owner = json.load(open(os.path.join(base, "current-owner.json"), encoding="utf-8"))["ownerDir"]
        tj = json.load(open(os.path.join(base, "users", owner, "app-auth", "token.json"), encoding="utf-8"))
        blob = base64.b64decode(tj.get("encryptedToken", ""))
        info["tokenBlobPrefix"] = blob[:3].decode("ascii", "replace")
        info["ownerDir"] = owner
    except Exception as e:
        info["tokenCheck"] = f"skipped: {e}"
    print(f"[extract-teleagent-key] OK {json.dumps(info)} -> {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
