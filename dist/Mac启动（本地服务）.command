#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  echo "未找到 python3。请先在「终端」执行：xcode-select --install"
  echo "或直接双击 学情登记系统.html 用 Chrome 打开。"
  read -r -p "按回车退出..."
  exit 1
fi
URL="http://127.0.0.1:8765/"
python3 server.py &
SERVER_PID=$!
sleep 1
if [ -d "/Applications/Google Chrome.app" ]; then
  open -a "Google Chrome" "$URL"
else
  open "$URL"
fi
echo "系统已打开；关闭本终端窗口即停止服务。"
wait $SERVER_PID