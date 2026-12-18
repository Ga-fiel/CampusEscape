#!/usr/bin/env python3
"""Tiny dev server for the game (no-cache headers so edits show up on reload)."""
import http.server, os, sys, webbrowser
from urllib.parse import urlsplit

os.chdir(os.path.dirname(os.path.abspath(__file__)))


class H(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        if urlsplit(path).path in ('/admin', '/admin/', '/boss', '/boss/', '/end', '/end/'):
            path = '/index.html'
        return super().translate_path(path)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store'); super().end_headers()
    def log_message(self, *a): pass
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
server = http.server.ThreadingHTTPServer(('127.0.0.1', port), H)
url = f'http://127.0.0.1:{server.server_port}/'
print(f'游戏地址：{url}', flush=True)
print(f'开发者模式：{url}admin', flush=True)
print(f'通关动画预览：{url}end', flush=True)
print(f'Boss 试玩地址：{url}boss', flush=True)
webbrowser.open(url)
server.serve_forever()
