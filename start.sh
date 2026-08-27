#!/usr/bin/env bash
cd "$(dirname "$0")"
PORT="${PORT:-8765}"
echo "Harbor is running at http://127.0.0.1:$PORT"
echo "Keep this window open. Press Ctrl+C to stop."
if command -v python3 >/dev/null 2>&1; then
  python3 -m http.server "$PORT" --bind 127.0.0.1
elif command -v python >/dev/null 2>&1; then
  python -m http.server "$PORT"
else
  echo "Python not found. Open index.html in your browser instead."
  exit 1
fi
