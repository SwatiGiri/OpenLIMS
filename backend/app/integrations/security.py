"""Per-destination signing and pinned public HTTPS transport."""

import base64
import hmac
import http.client
import ipaddress
import json
import os
import re
import socket
import ssl
import time
from pathlib import Path
from urllib.parse import urlsplit


class UnsafeDestination(ValueError):
    pass


def validate_url(url):
    # Keep credentials out of configuration, audit records and request URLs.
    if not re.fullmatch(
        r"https://[A-Za-z0-9.-]+(?::443)?(?:/[A-Za-z0-9._~%/+=:@-]*)?", url
    ):
        raise UnsafeDestination(
            "Use a public HTTPS URL without credentials, query or fragment."
        )
    host = urlsplit(url).hostname
    if "." not in host or any(
        not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label)
        for label in host.split(".")
    ):
        raise UnsafeDestination("Use a fully qualified DNS name.")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return url
    raise UnsafeDestination("Use a DNS name instead of an IP address.")


def resolve(host):
    # Only connect to the exact IPv4 address checked here, retaining TLS SNI.
    addresses = socket.getaddrinfo(host, 443, socket.AF_INET, socket.SOCK_STREAM)
    for *_, addr in addresses:
        ip = ipaddress.ip_address(addr[0])
        if (
            not ip.is_global
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_loopback
            or ip.is_link_local
        ):
            raise UnsafeDestination("Destination blocked")
    if not addresses:
        raise OSError("No address")
    return addresses[0][-1]


def signing_key(salt):
    master = os.getenv("OPENLIMS_WEBHOOK_KEY", "")
    if not master and os.getenv("OPENLIMS_WEBHOOK_KEY_FILE"):
        master = Path(os.environ["OPENLIMS_WEBHOOK_KEY_FILE"]).read_text().strip()
    if len(master) < 32:
        raise RuntimeError("Missing webhook signing key")
    return hmac.digest(
        master.encode(), f"openlims/webhooks/v1/{salt}".encode(), "sha256"
    )


def encoded_secret(salt):
    return "whsec_" + base64.b64encode(signing_key(salt)).decode()


def signed_request(payload, salts):
    body = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode()
    stamp = str(int(time.time()))
    message = f"{payload['id']}.{stamp}.".encode() + body
    signatures = [
        "v1,"
        + base64.b64encode(hmac.digest(signing_key(s), message, "sha256")).decode()
        for s in salts
        if s
    ]
    return body, {
        "Content-Type": "application/json",
        "webhook-id": payload["id"],
        "webhook-timestamp": stamp,
        "webhook-signature": " ".join(signatures),
    }


def send(url, payload, salts):
    parsed = urlsplit(validate_url(url))
    addr = resolve(parsed.hostname)
    body, headers = signed_request(payload, salts)
    context = ssl.create_default_context()
    connection = http.client.HTTPSConnection(
        parsed.hostname, timeout=8, context=context
    )
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as raw:
            raw.settimeout(8)
            raw.connect(addr)
            connection.sock = context.wrap_socket(raw, server_hostname=parsed.hostname)
            connection.request("POST", parsed.path or "/", body, headers)
            response = connection.getresponse()
            return response.status, response.getheader("Retry-After")
    finally:
        connection.close()


if __name__ == "__main__":
    import sys

    try:
        print(json.dumps(send(*json.load(sys.stdin))))
    except UnsafeDestination:
        sys.exit(2)
