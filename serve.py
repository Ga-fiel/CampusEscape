#!/usr/bin/env python3
"""Tiny dev server for the game (no-cache headers so edits show up on reload)."""
import http.server, os, sys, webbrowser
os.chdir(os.path.dirname(os.path.abspath(__file__)))
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store'); super().end_headers()
    def log_message(self, *a): pass
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
server = http.server.ThreadingHTTPServer(('127.0.0.1', port), H)
url = f'http://127.0.0.1:{server.server_port}/'
print(f'游戏地址：{url}', flush=True)
webbrowser.open(url)
server.serve_forever()
