#!/usr/bin/env python3
"""Czech FC — dist/ klasörünü no-cache başlıklarıyla servis eden basit statik sunucu."""
import http.server
import os
import socketserver

PORT = int(os.environ.get("PORT", "8123"))
DIRECTORY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dist")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def end_headers(self):
        # Tarayıcı önbelleğini tamamen devre dışı bırak
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, fmt, *args):
        print("[serve]", self.address_string(), fmt % args)


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    with Server(("0.0.0.0", PORT), Handler) as httpd:
        print(f"Czech FC -> http://0.0.0.0:{PORT}  (dir: {DIRECTORY})")
        httpd.serve_forever()
