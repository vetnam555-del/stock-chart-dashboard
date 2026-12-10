# 서버의 캐시 규칙 검사(바깥에 묻지 않는다. 출처를 부르는 함수를 가짜로 바꿔 끼운다).
# 실행: /usr/bin/python3 -I tests/server_cache.py
import os
import sys
import threading
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import server as S  # noqa: E402

passed = failed = 0


def check(name, ok, info=""):
    global passed, failed
    if ok:
        passed += 1
        print("  ok  " + name)
    else:
        failed += 1
        print("  실패 " + name + (" — " + str(info) if info else ""))


def fresh():
    S._mem_cache.clear()
    S._err_cache.clear()
    S._inflight.clear()


# ---------------------------------------------------------------- 실패를 잠깐 기억하기
print("실패 기억")
fresh()
calls = []


def failing():
    calls.append(1)
    raise S.UpstreamError("출처가 답하지 않았습니다", 504)


for _ in range(3):
    try:
        S.cached("t|a", 60, failing)
    except S.UpstreamError as e:
        last = e
check("504 실패는 5초 안에 다시 부르지 않음(세 번 물어 출처는 한 번)", len(calls) == 1, len(calls))
check("두 번째부터는 같은 상태와 '다시 묻지 않았다'는 설명", last.status == 504 and "repeatedFailure" in (last.detail or {}), last.detail)

S._err_cache["t|a"] = (time.time() - 1, S._err_cache["t|a"][1])   # 기억 시간이 지난 것으로 만든다
try:
    S.cached("t|a", 60, failing)
except S.UpstreamError:
    pass
check("기억 시간이 지나면 다시 부름", len(calls) == 2, len(calls))

fresh()
calls.clear()


def not_found():
    calls.append(1)
    raise S.UpstreamError("이 종목 기호를 찾지 못했습니다", 404)


try:
    S.cached("t|b", 60, not_found)
except S.UpstreamError:
    pass
left = S._err_cache["t|b"][0] - time.time()
check("찾지 못함(404)은 30초 기억", 25 < left <= 30, left)

fresh()
calls.clear()


def bad_input():
    calls.append(1)
    raise S.UpstreamError("형식이 올바르지 않습니다", 400)


for _ in range(2):
    try:
        S.cached("t|c", 60, bad_input)
    except S.UpstreamError:
        pass
check("입력 오류(400)는 기억하지 않음", len(calls) == 2 and "t|c" not in S._err_cache, len(calls))

fresh()
calls.clear()
ok_value = {"v": 1}
flip = {"fail": True}


def flaky():
    calls.append(1)
    if flip["fail"]:
        raise S.UpstreamError("잠깐 고장", 502)
    return ok_value


try:
    S.cached("t|d", 60, flaky)
except S.UpstreamError:
    pass
S._err_cache["t|d"] = (time.time() - 1, S._err_cache["t|d"][1])
flip["fail"] = False
v = S.cached("t|d", 60, flaky)
check("다시 받으면 값을 주고 실패 기억을 지움", v is ok_value and "t|d" not in S._err_cache)

# 같은 키를 동시에 여러 요청이 물을 때: 하나만 출처를 부르고, 기다린 요청들도 같은 실패를 받는다
fresh()
calls.clear()
gate = threading.Event()


def slow_fail():
    calls.append(1)
    gate.wait(2)
    raise S.UpstreamError("시간 초과", 504)


results = []


def ask():
    try:
        S.cached("t|e", 60, slow_fail)
        results.append("값")
    except S.UpstreamError as e:
        results.append(e.status)


ths = [threading.Thread(target=ask) for _ in range(5)]
for th in ths:
    th.start()
time.sleep(0.2)
gate.set()
for th in ths:
    th.join(5)
check("동시에 다섯 요청: 출처는 한 번만 부르고 다섯 모두 504", len(calls) == 1 and results == [504] * 5, (len(calls), results))

# ---------------------------------------------------------------- 일봉의 짧은 기간 자르기
print("짧은 기간 자르기")
fresh()
now = time.time()
day = 86400


def fake_full(ts):
    n = len(ts)
    return {"t": ts, "o": [1.0] * n, "h": [1.0] * n, "l": [1.0] * n, "c": [float(i + 1) for i in range(n)], "v": [0.0] * n,
            "adj": [float(i + 1) for i in range(n)], "dividends": [{"t": ts[0], "amount": 0.1}] if n else [], "splits": [],
            "symbol": "X", "interval": "1d", "meta": {}}


orig = S._yahoo_chart_raw
try:
    stale = [int(now - (400 - i) * day) for i in range(300)]          # 마지막 봉이 100일 전
    S._yahoo_chart_raw = lambda *a, **k: fake_full(stale)
    r = S.yahoo_chart("X", "1d", "1mo")
    check("1개월 안에 봉이 없으면 비운 채로 줌(5년치를 대신 주지 않음)", r["t"] == [] and r["c"] == [] and r["adj"] == [] and r["dividends"] == [], len(r["t"]))
    check("그때 마지막 봉 시각을 알려 줌", r.get("lastBarBefore") == stale[-1])
    r = S.yahoo_chart("X", "1d", "1y")
    check("1년이면 그 안의 봉만(마지막 100일 전까지 266일치 안쪽)", 0 < len(r["t"]) < 300 and r["t"][0] >= now - 366 * day, len(r["t"]))
    young = [int(now - (20 - i) * day) for i in range(20)]            # 상장 20일
    S._yahoo_chart_raw = lambda *a, **k: fake_full(young)
    r = S.yahoo_chart("X", "1d", "1y")
    check("받은 자료가 기간보다 짧으면 있는 것을 다 줌", len(r["t"]) == 20 and "lastBarBefore" not in r)
    S._yahoo_chart_raw = lambda *a, **k: fake_full([])
    r = S.yahoo_chart("X", "1d", "1mo")
    check("봉이 아예 없으면 빈 채로", r["t"] == [])
finally:
    S._yahoo_chart_raw = orig

print("검산 결과: 통과 %d건, 실패 %d건" % (passed, failed))
sys.exit(1 if failed else 0)
