"""Shared private loopback service. No desktop framework dependency."""
import os
import sys
import secrets
import stat
from pathlib import Path
from urllib.parse import urlsplit
import server

def protect_vault(root):
    server.protect_data(root)


def launch_permitted(path, headers, token):
    """The bootstrap HTML is the only resource that carries the API secret."""
    try:
        target = urlsplit(path)
    except ValueError:
        return False
    if not path.startswith("/") or target.scheme or target.netloc:
        return False
    if target.path != "/":
        return True
    supplied = headers.get("X-Cortex-Launch", "")
    return path == "/" and supplied.isascii() and secrets.compare_digest(supplied, token)


class PrivateHandler(server.Handler):
    def do_GET(self):
        if not launch_permitted(self.path, self.headers, server.TOKEN):
            return self.send(403, {"error":"Ouvre CORTEX depuis le Finder."})
        return super().do_GET()


def network_guard(event, args):
    """Defence in depth for the embedded Python runtime, not an OS firewall."""
    if event in ("socket.getaddrinfo","socket.gethostbyname","socket.gethostbyaddr"):
        if args[0] not in ("127.0.0.1",b"127.0.0.1"):
            raise PermissionError("Résolution externe interdite.")
    elif event in ("socket.connect","socket.sendto","socket.sendmsg"):
        target=args[1]
        if isinstance(target,str) and target==server.MODEL.address and server.MODEL.active:
            return
        allowed=server.GATE.status()["port"]
        if not allowed or target!=("127.0.0.1",allowed):
            raise PermissionError("Connexion non autorisée.")


