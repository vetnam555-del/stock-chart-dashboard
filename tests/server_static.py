# 화면 파일을 보내는 규칙 검사. 임시 폴더의 파일을 이 컴퓨터 안의 빈 번호에서 실제로 주고받는다. 바깥에 묻지 않는다.
# 실행: /usr/bin/python3 -I tests/server_static.py
import http.client, importlib.util, os, sys, tempfile, threading

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("srv", os.path.join(os.path.dirname(HERE), "server.py"))
S = importlib.util.module_from_spec(spec)
spec.loader.exec_module(S)
passed = failed = 0


def check(name, ok, info=""):
    global passed, failed
    if ok:
        passed += 1
        print("  ok  " + name)
    else:
        failed += 1
        print("  실패 " + name + " — " + str(info))


tmp = tempfile.mkdtemp()
S.WEB_DIR = tmp
path = os.path.join(tmp, "a.js")


def put(text, mtime):
    with open(path, "w") as f:
        f.write(text)
    os.utime(path, (mtime, mtime))


httpd = S.Server(("127.0.0.1", 0), S.Handler)
threading.Thread(target=httpd.serve_forever, daemon=True).start()


def ask(p, since=None, host="127.0.0.1", method="GET"):
    c = http.client.HTTPConnection("127.0.0.1", httpd.server_port, timeout=10)
    c.request(method, p, headers=dict({"Host": host}, **({"If-Modified-Since": since} if since else {})))
    r = c.getresponse()
    body = r.read().decode("utf-8")
    c.close()
    return r.status, body, r.getheader("Last-Modified")


T = 1796800000
put("first", T)
st, body, stamp = ask("/a.js")
check("처음에는 파일을 보냄", (st, body) == (200, "first"), (st, body))
check("날짜가 똑같으면 그대로 쓰라고 답함(304)", ask("/a.js", stamp)[:2] == (304, ""), ask("/a.js", stamp))
put("newer", T + 60)
check("더 새 파일로 바뀌면 새로 보냄", ask("/a.js", stamp)[:2] == (200, "newer"), ask("/a.js", stamp))
put("older copy", T - 86400)
check("날짜가 앞선 사본으로 바뀌어도 새로 보냄(옛 파일과 섞이지 않게)", ask("/a.js", stamp)[:2] == (200, "older copy"), ask("/a.js", stamp))
check("날짜를 읽을 수 없는 물음에도 파일을 보냄", ask("/a.js", "x")[:2] == (200, "older copy"))
check("HEAD 도 같은 규칙", ask("/a.js", stamp, method="HEAD")[0] == 200)
check("없는 파일은 404", ask("/none.js", stamp)[0] == 404)
check("폴더 밖의 파일은 주지 않음", ask("/../server.py")[0] == 404 and ask("/%2e%2e/server.py")[0] == 404)
check("폴더 목록은 보여 주지 않음", ask("/")[0] == 404, ask("/")[:2])
check("다른 이름의 주소로 온 요청은 거절", ask("/a.js", host="example.com")[0] == 403)
httpd.shutdown()
print("\n검산 결과: 통과 %d건, 실패 %d건" % (passed, failed))
sys.exit(1 if failed else 0)
