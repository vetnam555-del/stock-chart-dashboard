#!/bin/sh
# 두 번 누르면 대시보드 서버를 켜고 브라우저를 엽니다. 끄려면 이 창에서 Ctrl+C.
cd "$(dirname "$0")" || exit 1
exec /usr/bin/python3 server.py --open
