#!/usr/bin/env python3
# 学情登记管理系统 · macOS 本地服务
# 作用：
#   1) 用 http://127.0.0.1:8765 打开系统（比 file:// 在 Safari 上稳定得多）；
#   2) 提供 /save 接口：网页每周自动把完整备份写进本目录的「保存的登记表」文件夹。
import http.server
import json
import os
import socketserver

ROOT = os.path.dirname(os.path.abspath(__file__))
SAVE_DIR = os.path.join(ROOT, "保存的登记表")
os.makedirs(SAVE_DIR, exist_ok=True)
PORT = 8765


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        if self.path != "/save":
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            data = json.loads(self.rfile.read(length).decode("utf-8"))
            name = os.path.basename(str(data.get("filename", "")))
            content = str(data.get("content", ""))
            if not name or not content:
                raise ValueError("empty")
            with open(os.path.join(SAVE_DIR, name), "w", encoding="utf-8") as f:
                f.write(content)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"ok":true}')
        except Exception as exc:  # noqa: BLE001
            self.send_response(500)
            self.end_headers()
            self.wfile.write(str(exc).encode("utf-8"))

    def log_message(self, fmt, *args):
        pass


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    print(f"学情登记管理系统本地服务：http://127.0.0.1:{PORT}/")
    print(f"每周备份目录：{SAVE_DIR}")
    print("关闭此终端窗口即可停止服务。")
    with Server(("127.0.0.1", PORT), Handler) as httpd:
        httpd.serve_forever()