# 0 이하인 값 거르기, 한국 종목의 지금 값 덧씌우기, 분봉의 누적 거래량 고치기, 출처의 모양이 이상할 때. 바깥에 묻지 않는다.
# 값은 2026-12-10 에 실제로 받은 것이다. 실행: /usr/bin/python3 -I tests/server_live.py
import datetime
import json
import os
import sys
import tempfile
import threading
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
import server as S  # noqa: E402

S.CACHE_DIR = tempfile.mkdtemp()
S.DATA_DIR = tempfile.mkdtemp()
passed = failed = 0


def check(name, ok, info=""):
    global passed, failed
    if ok:
        passed += 1
        print("  ok  " + name)
    else:
        failed += 1
        print("  실패 " + name + (" — " + str(info) if info != "" else ""))


def fresh():
    for d in (S._mem_cache, S._err_cache, S._inflight, S._kr_live_last, S._sessions):
        d.clear()
    S._kr_live_rest[0] = 0.0
    for n in os.listdir(S.CACHE_DIR):
        os.remove(os.path.join(S.CACHE_DIR, n))


def kst(text):
    return int(datetime.datetime.fromisoformat(text + "+09:00").timestamp())


class Clock:
    """서버가 보는 시계만 바꾼다(기다리는 시간은 진짜 시계로 잰다)."""
    def __init__(self, text):
        self.t = kst(text)
        self.real = time.time()

    def __getattr__(self, k):
        return getattr(time, k)

    def time(self):
        return self.t + time.time() - self.real


def at(text):
    S.time = Clock(text)


REAL = (S.get_json, S.http_get)
REG = {"start": kst("2026-12-10T09:00:00"), "end": kst("2026-12-10T15:00:00")}


def answer(rows, price, when, reg=REG, adj=True, **meta):
    """Yahoo 차트 답. rows: [(시각, 시, 고, 저, 종, 거래량)]"""
    cols = list(zip(*rows)) or [()] * 6
    ind = {"quote": [dict(zip(("open", "high", "low", "close", "volume"), map(list, cols[1:])))]}
    if adj:
        ind["adjclose"] = [{"adjclose": list(cols[4])}]
    return {"meta": dict({"regularMarketPrice": price, "regularMarketTime": when, "gmtoffset": 32400, "exchangeTimezoneName": "Asia/Seoul",
                          "currentTradingPeriod": {"regular": reg}}, **meta), "timestamp": [int(x) for x in cols[0]], "indicators": ind}


def basic(price, diff, when, status="OPEN", stop="TRADING", name="RISING"):
    return {"closePrice": price, "compareToPreviousClosePrice": diff, "compareToPreviousPrice": {"name": name}, "marketStatus": status,
            "localTradedAt": when + "+09:00", "tradeStopType": {"name": stop}}


asked = []


def source(charts, quotes=None, today=None, spark=None):
    """가짜 출처. charts: {봉 간격: 답}, quotes: {코드: basic 답 또는 오류}, today: {코드: 네이버 일봉 줄}"""
    def gj(url, **kw):
        u = urllib.parse.urlsplit(url)
        asked.append(u.path)
        if "/finance/chart/" in u.path:
            return {"chart": {"result": [json.loads(json.dumps(charts[urllib.parse.parse_qs(u.query)["interval"][0]]))]}}
        if "/finance/spark" in u.path:
            return spark
        q = (quotes or {}).get(u.path.split("/")[-2])
        if isinstance(q, Exception) or q is None:
            raise q or S.UpstreamError("연결 실패", 504)
        return q

    def hg(url, **kw):
        asked.append("sise")
        code = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)["symbol"][0]
        return json.dumps([["날짜", "시가"]] + (today or {}).get(code, [])).encode()
    S.get_json, S.http_get = gj, hg
    fresh()
    del asked[:]


ohlc = lambda d, i=-1: [d[k][i] for k in ("o", "h", "l", "c", "v")]
D = lambda day, h=9: kst("2026-12-%02dT%02d:00:00" % (day, h))
whole = lambda d: all(x > 0 for k in "ohlc" for x in d[k])

DAYS = [(D(4), 189000.0, 191000.0, 188000.0, 188800.0, 100.0), (D(7), 193000.0, 193700.0, 183100.0, 185500.0, 15903784.0),
        (D(8), 180500.0, 187000.0, 180300.0, 187000.0, 12428867.0), (D(9), 182800.0, 184200.0, 181200.0, 182400.0, 11748076.0)]
LASTWK = (kst("2026-11-30T00:00:00"), 182500.0, 210500.0, 181200.0, 188800.0, 99537520.0)
CLOSE9 = kst("2026-12-09T15:30:27")

# ---------------------------------------------------------------- 0 이하인 값
print("0 이하인 값은 내보내지 않기")
at("2026-12-09T20:00:00")
source({"1d": answer(DAYS, 182400.0, CLOSE9),
        "1wk": answer([LASTWK, (D(7, 0), 193000.0, 193700.0, 180300.0, 182400.0, 40080727.0), (CLOSE9, 0.0, 0.0, 0.0, 182400.0, 0.0)], 182400.0, CLOSE9)})
w = S.yahoo_chart("005930.KS", "1wk", "5y")
check("삼성전자 주봉(실제로 온 줄 [0,0,0,182400,0]): 이번 주 봉에 합쳐짐", ohlc(w) == [193000.0, 193700.0, 180300.0, 182400.0, 40080727.0] and len(w["t"]) == 2 and w["liveRowMerged"], ohlc(w))
check("장이 닫힌 때에는 네이버에 지금 값을 묻지 않음", not [x for x in asked if "basic" in x], asked)

at("2026-12-07T20:00:00")                              # 월요일 밤: 이번 주 줄의 종가가 비고 0원 줄이 따라온다
mon = kst("2026-12-07T15:30:20")
wk = answer([LASTWK, (D(7, 0), None, None, None, None, None), (mon, 0.0, 0.0, 0.0, 185500.0, 0.0)], 185500.0, mon)
source({"1d": answer(DAYS[:2], 185500.0, mon), "1wk": wk})
w = S.yahoo_chart("005930.KS", "1wk", "5y")
check("월요일 밤: 지난주 종가 188,800 은 그대로, 이번 주는 일봉으로 만든 새 봉", ohlc(w, -2)[3] == 188800.0 and ohlc(w) == [193000.0, 193700.0, 183100.0, 185500.0, 15903784.0] and w["t"][-1] == D(7, 0), (ohlc(w, -2), ohlc(w)))
source({"1wk": wk})                                    # 일봉을 받지 못하면
w = S.yahoo_chart("005930.KS", "1wk", "5y")
check("일봉도 받지 못하면 종가 하나로 만든 봉(0 이 아니다)", ohlc(w) == [185500.0] * 4 + [0.0] and whole(w) and w["c"][-2] == 188800.0, ohlc(w))

at("2026-12-09T20:00:00")
source({"1d": answer(DAYS, 182400.0, CLOSE9), "1wk": answer([LASTWK, (D(7, 0), 193000.0, 193700.0, 0.0, 182400.0, 40080727.0)], 182400.0, CLOSE9)})
w = S.yahoo_chart("005930.KS", "1wk", "5y")
check("저가만 0(402340 에서 본 모양): 그 칸만 일봉의 저가로", ohlc(w) == [193000.0, 193700.0, 180300.0, 182400.0, 40080727.0], ohlc(w))
old = [(kst("2026-11-23T00:00:00"), 0.0, 200.0, 150.0, 180.0, 5.0), LASTWK]
source({"1d": answer([(kst("2026-11-24T09:00:00"), 160.0, 200.0, 150.0, 180.0, 5.0), (kst("2026-12-01T09:00:00"), 182500.0, 210500.0, 181200.0, 188800.0, 9.0)], 188800.0, kst("2026-12-04T15:30:00")),
        "1wk": answer(old, 188800.0, kst("2026-12-04T15:30:00"))})
w = S.yahoo_chart("005930.KS", "1wk", "5y")
check("지난 주의 시가가 0 이면 그 주 첫 거래일의 시가로", ohlc(w, 0) == [160.0, 200.0, 150.0, 180.0, 5.0], ohlc(w, 0))

source({"1mo": answer([(kst("2026-10-01T00:00:00"), 0.0, 70.0, 60.0, 65.0, 1.0), (kst("2026-11-01T00:00:00"), 66.0, 70.0, 0.0, 69.0, 1.0)], 69.0, kst("2026-11-30T15:00:00"))})
m = S.yahoo_chart("T", "1mo", "max")
check("다른 나라 종목(AT&T 1984년 월봉의 시가 0): 줄을 버리지 않고 0 인 칸만 채움", ohlc(m, 0) == [65.0, 70.0, 60.0, 65.0, 1.0] and ohlc(m) == [66.0, 70.0, 66.0, 69.0, 1.0], (ohlc(m, 0), ohlc(m)))
for iv in ("1m", "5m", "60m", "1d", "1wk", "1mo"):
    step = {"1m": 60, "5m": 300, "60m": 3600}.get(iv, 86400 * {"1d": 1, "1wk": 7, "1mo": 31}.get(iv, 1))
    a = kst("2026-06-01T00:00:00")
    source({iv: answer([(a, 5.0, 6.0, 4.0, 5.0, 1.0), (a + step, 5.0, 6.0, 4.0, 0.0, 1.0), (a + 2 * step, 5.0, 6.0, -40.0, -37.63, 1.0), (a + 3 * step, 5.0, 6.0, 4.0, 5.5, -1.0)], 5.5, a + 3 * step, reg={"start": 0, "end": 86400}, exchangeTimezoneName="UTC", gmtoffset=0)})
    d = S.yahoo_chart("X", iv, "1d" if iv[-1] == "m" else "5y")
    check("%s: 종가가 0 이거나 음수인 줄은 빠짐, 거래량은 음수가 아님" % iv, whole(d) and d["c"] == [5.0, 5.5] and d["droppedBars"] == 2 and min(d["v"]) >= 0, (d["c"], d["droppedBars"]))
a = kst("2020-04-17T00:00:00")
real = [(a, 18.0, 19.0, 17.0, 18.27, 5.0), (a + 259200, 17.73, 17.85, -40.32, -37.63, 5.0), (a + 345600, -14.0, 13.86, -16.74, 10.01, 5.0), (a + 432000, 0.0, 0.0, 0.0, 0.0, 0.0), (a + 518400, 0.0, 14.0, 11.0, 13.78, 5.0)]
for sym in ("CL=F", "^IRX"):
    source({"1d": answer(real, 13.78, a + 518400)})
    d = S.yahoo_chart(sym, "1d", "5y")
    check("%s: 앞뒤가 맞는 마이너스 값은 그대로, 모두 0 인 줄은 빼고, 시가만 0 인 줄은 채움" % sym, d["c"] == [18.27, -37.63, 10.01, 13.78] and d["l"][1] == -40.32 and d["o"][2:] == [-14.0, 13.78], (d["c"], d["o"]))
out, adj, *_ = S._chart_rows([1, 2, 3], {k: [10.0, 20.0, 40.0] for k in ("open", "high", "low", "close")}, [-0.5, None, 20.0])
check("수정 종가가 음수이거나 비면 바로 뒤 봉의 비율(0.5)을 이어 씀", adj == [5.0, 10.0, 20.0], adj)
check("거래정지 종목의 네이버 일봉(시·고·저 0)은 종가로 채우고 noTrade", (lambda: (setattr(S, "http_get", lambda *a, **k: b'["20261209", 0, 0, 0, 498, 0, 3.43], ["20261208", 481, 508, 479, 498, 431350, 3.4]'), S._naver_rows("048550", "20261208", "20261209"))[1])()
      == [{"date": "20261209", "o": 498.0, "h": 498.0, "l": 498.0, "c": 498.0, "v": 0.0, "foreign": 3.43, "noTrade": True}, {"date": "20261208", "o": 481.0, "h": 508.0, "l": 479.0, "c": 498.0, "v": 431350.0, "foreign": 3.4, "noTrade": False}])

# ---------------------------------------------------------------- 한국 종목의 지금 값
print("\n한국 종목의 지금 값(장중)")
TODAY = {"005930": [["20261210", 190000, 191700, 184700, 184700, 5385530, 45.97]]}
live = {"005930": basic("184,700", "2,300", "2026-12-10T10:15:17")}
at("2026-12-10T10:15:42")
late = answer(DAYS + [(D(10), 190000.0, 191700.0, 188100.0, 188300.0, 3700000.0)], 188300.0, kst("2026-12-10T09:55:41"))
week = answer([LASTWK, (D(7, 0), 193000.0, 193700.0, 180300.0, 182400.0, 40080727.0), (kst("2026-12-10T09:55:42"), 190000.0, 191700.0, 188100.0, 188300.0, 3700000.0)], 188300.0, kst("2026-12-10T09:55:42"))
source({"1d": late, "1wk": week, "5m": answer([(D(10) + 300 * k, 5.0, 6.0, 4.0, 5.0, 10.0) for k in range(10)], 188300.0, kst("2026-12-10T09:55:41"), adj=False)}, live, TODAY)
d = S.yahoo_chart("005930.KS", "1d", "1y")
check("일봉의 오늘 종가가 지금 값으로, 고가·저가·거래량도 오늘 것으로", ohlc(d) == [190000.0, 191700.0, 184700.0, 184700.0, 5385530.0] and len(d["t"]) == 5, ohlc(d))
check("머리 정보: 값·시각·출처와 늦은 값이 함께", (d["meta"]["regularMarketPrice"], d["meta"]["liveTime"], d["meta"]["liveSource"], d["meta"]["delayedPrice"], d["meta"]["delayedTime"])
      == (184700.0, kst("2026-12-10T10:15:17"), "네이버 금융", 188300.0, kst("2026-12-10T09:55:41")), d["meta"])
raw = S._yahoo_chart_raw("005930.KS", "1d", "5y")
check("저장해 둔 Yahoo 답은 고치지 않음", raw["c"][-1] == 188300.0 and "liveTime" not in raw["meta"])
n = len(asked)
S.yahoo_chart("005930.KS", "1d", "3mo")
check("10초 안에는 네이버에 다시 묻지 않음", len(asked) == n, asked[n:])
w = S.yahoo_chart("005930.KS", "1wk", "5y")
check("주봉도 같은 값(네 날을 아우름)", ohlc(w) == [193000.0, 193700.0, 180300.0, 184700.0, 40080727.0 + 5385530.0] and w["meta"]["liveTime"] == d["meta"]["liveTime"], ohlc(w))
m5 = S.yahoo_chart("005930.KS", "5m", "1d")
check("분봉은 늦은 값과 그 시각 그대로(알림·모의 운용이 이 시각으로 끝난 봉을 가린다)", m5["meta"]["regularMarketTime"] == kst("2026-12-10T09:55:41") and "liveTime" not in m5["meta"])

at("2026-12-10T09:05:30")
early = answer(DAYS + [(D(10), None, None, None, None, None)], 182400.0, CLOSE9)
now = {"005930": basic("189,900", "7,500", "2026-12-10T09:05:00")}
first = {"005930": [["20261210", 190000, 190500, 189500, 189900, 900000, 45.97]]}
source({"1d": early}, now, first)
d = S.yahoo_chart("005930.KS", "1d", "1y")
check("개장 직후: Yahoo 에 없는 오늘 봉을 붙이고 어제 봉은 그대로", ohlc(d) == [190000.0, 190500.0, 189500.0, 189900.0, 900000.0] and ohlc(d, -2) == list(DAYS[-1][1:]) and d["t"][-1] == D(10), (ohlc(d, -2), ohlc(d)))
check("채운 줄은 버린 봉으로 세지 않고 수정 종가도 길이가 같음", d["droppedBars"] == 0 and len(d["adj"]) == len(d["t"]) and d["adj"][-1] == 189900.0)
check("등락은 어제 종가와 견준 +4.11%", round((d["c"][-1] / d["c"][-2] - 1) * 100, 2) == 4.11)


def unchanged(name, quotes, today=first, when="2026-12-10T09:05:30", chart=early):
    at(when)
    source({"1d": chart}, quotes, today)
    d = S.yahoo_chart("005930.KS", "1d", "1y")
    check(name, d["t"][-1] == D(9) and d["c"][-1] == 182400.0 and d["meta"]["regularMarketPrice"] == 182400.0 and "liveTime" not in d["meta"], (d["t"][-1], d["c"][-1]))


unchanged("거래정지 종목은 시각이 계속 새로 찍혀 와도 쓰지 않음", {"005930": basic("182,400", "0", "2026-12-10T09:05:20", stop="HALTED")})
unchanged("오늘 아직 거래가 없으면(거래량 0) 오늘 봉을 지어내지 않음", {"005930": basic("182,400", "0", "2026-12-10T09:05:20")}, {"005930": [["20261210", 0, 0, 0, 182400, 0, 45.97]]})
unchanged("시각이 어제 것이면 쓰지 않음", {"005930": basic("182,400", "0", "2026-12-09T15:30:00")})
unchanged("장이 열리지 않은 상태(CLOSE)면 쓰지 않음", {"005930": basic("189,900", "7,500", "2026-12-10T09:05:00", status="CLOSE")})
unchanged("기준가가 어제 종가와 다르면(권리락, 빠진 날) 오늘 봉을 붙이지 않음", {"005930": basic("94,950", "3,750", "2026-12-10T09:05:00")})
unchanged("네이버가 답하지 않으면 조용히 늦은 값과 그 시각", {"005930": S.UpstreamError("시간 초과", 504)})
check("실패한 뒤 30초는 쉼", S._kr_live_rest[0] > S.time.time() + 20)
unchanged("장이 열리기 전(08:50)에는 묻지 않음", now, when="2026-12-10T08:50:00")
check("  (지금 값 요청 0번)", not [x for x in asked if "basic" in x], asked)
check("내림: 기준가 = 값 + 내린 폭", S.kr_live_parse(basic("181,000", "-1,400", "2026-12-10T09:05:00", name="FALLING"), kst("2026-12-10T09:05:30")) == {"price": 181000.0, "prev": 182400.0, "time": kst("2026-12-10T09:05:00")})

at("2026-12-10T15:29:40")                              # 장이 끝난 뒤: Yahoo 의 종가가 올 때까지(20분쯤) 값이 뒤로 가지 않는다
source({"1d": answer(DAYS + [(D(10), 190000.0, 191700.0, 184000.0, 184100.0, 9e6)], 184100.0, kst("2026-12-10T15:09:30"))}, {"005930": basic("185,000", "2,600", "2026-12-10T15:29:20")}, TODAY)
S.yahoo_chart("005930.KS", "1d", "1y")
kept = dict(S._kr_live_last)
at("2026-12-10T15:40:00")
source({"1d": answer(DAYS + [(D(10), 190000.0, 191700.0, 184000.0, 184200.0, 9.5e6)], 184200.0, kst("2026-12-10T15:19:50"))}, {"005930": basic("186,500", "4,100", "2026-12-10T15:40:00", status="CLOSE")}, TODAY)
S._kr_live_last.update(kept)
d = S.yahoo_chart("005930.KS", "1d", "1y")
check("15:40, 장 상태 CLOSE: 시간외 값 186,500 은 쓰지 않고 장중에 받아 둔 185,000(15:29)을 씀", d["c"][-1] == 185000.0 and d["meta"]["liveTime"] == kst("2026-12-10T15:29:20"), (d["c"][-1], d["meta"]))
at("2026-12-10T15:52:00")
source({"1d": answer(DAYS + [(D(10), 190000.0, 191700.0, 184000.0, 185300.0, 1.2e7)], 185300.0, kst("2026-12-10T15:30:11"))}, {"005930": basic("186,500", "4,100", "2026-12-10T15:52:00", status="CLOSE")}, TODAY)
S._kr_live_last.update(kept)
d = S.yahoo_chart("005930.KS", "1d", "1y")
check("Yahoo 에 15:30 종가가 오면 그것을 씀", d["c"][-1] == 185300.0 and "liveTime" not in d["meta"], d["c"][-1])

print("\n추이선의 지금 값")
at("2026-12-10T09:05:30")
days = [x[0] for x in DAYS]
series = lambda c: {"timestamp": days, "close": c, "chartPreviousClose": 100.0}
spark = {"005930.KS": series([188800.0, 185500.0, 187000.0, 182400.0]), "000001.KS": series([10.0, 11.0, 12.0, 13.0]), "000002.KS": series([10.0, 11.0, 12.0, 13.0]),
         "AAPL": series([1.0, 0.0, 3.0, 4.0]), "MSFT": {"timestamp": [None, None, None, None], "close": [1.0, 2.0, 3.0, 4.0]}, "TSLA": ["이상한 모양"]}
source({"1d": late}, {"005930": now["005930"], "000001": basic("13", "0", "2026-12-10T09:05:00"), "000002": S.UpstreamError("시간 초과", 504)}, None, spark)
S._last_days = lambda s: {"price": None, "time": 0, "rows": [], "gmtoffset": 32400}
r = S.yahoo_spark(["005930.KS", "000001.KS", "000002.KS", "AAPL", "MSFT", "TSLA"], "1d", "1mo")["items"]
check("오늘 값이 붙고 출처와 시각이 따라옴", r["005930.KS"]["c"][-2:] == [182400.0, 189900.0] and r["005930.KS"]["liveTime"] == kst("2026-12-10T09:05:00") and r["005930.KS"]["liveSource"] == "네이버 금융", r["005930.KS"])
check("값이 기준가 그대로면 오늘 봉을 지어내지 않음", r["000001.KS"]["c"] == [10.0, 11.0, 12.0, 13.0] and "liveTime" not in r["000001.KS"])
check("받지 못한 종목은 늦은 값", r["000002.KS"]["c"][-1] == 13.0 and "liveTime" not in r["000002.KS"])
check("종가 0 은 빠짐", r["AAPL"]["c"] == [1.0, 3.0, 4.0], r["AAPL"])
check("한 종목의 시각이 비거나 모양이 이상해도 나머지는 그대로", "error" in r["MSFT"] and "error" in r["TSLA"] and len(r["005930.KS"]["c"]) == 5, (r["MSFT"], r["TSLA"]))
many = {"%06d.KS" % k: series([10.0, 11.0, 12.0, 13.0]) for k in range(1, 31)}
source({}, {}, None, many)
S.yahoo_spark(list(many), "1d", "1y")
check("30종목을 한꺼번에 물으면(종목 찾기) 하나씩 묻지 않음", not [x for x in asked if "basic" in x], len(asked))
check("쉬는 날 없는 가상자산의 쌍과 주식의 꼬리를 가림", [bool(S.CRYPTO_RE.search(x)) for x in ("BTC-EUR", "ETH-BTC", "BTC-CNY", "BRK-B", "BAC-PL", "NOVO-B.CO")] == [True, True, True, False, False, False])
S.time = time

# ---------------------------------------------------------------- 장 첫 봉의 빈 거래량
print("\n장 첫 봉의 빈 거래량")
# 삼성전자 2026-12-07 09:00~09:04 의 네이버 1분봉과, 같은 때 Yahoo 5분봉 첫 봉(거래량 0). 네이버가 묶은 5분의 거래량은 861,449주였다
ONE = [(193000, 193700, 192600, 192700, 446937), (192600, 192800, 192100, 192500, 101706), (192400, 192400, 191400, 191400, 101060), (191400, 192400, 190900, 192100, 126555), (192100, 192800, 191900, 192700, 85191), (192700, 193200, 192300, 192400, 99594)]
MIN = [{"localDateTime": "2026120709%02d00" % k, "openPrice": o, "highPrice": h, "lowPrice": l, "currentPrice": c, "accumulatedTradingVolume": v} for k, (o, h, l, c, v) in enumerate(ONE)]
FIVE = [(D(7), 193000.0, 193700.0, 190900.0, 192700.0, 0.0), (D(7) + 300, 192700.0, 193200.0, 191200.0, 191500.0, 390819.0), (D(8), 180500.0, 184000.0, 180300.0, 183000.0, 919001.0), (D(8) + 300, 183000.0, 183500.0, 182000.0, 182500.0, 400000.0)]


def opening(rows, minute, symbol="005930.KS", iv="5m", **kw):
    def gj(url, **k):
        u = urllib.parse.urlsplit(url)
        asked.append(url)
        if "/minute" in u.path:
            if "0900" not in u.query:
                raise S.UpstreamError("장 끝 자료 없음", 404)
            if isinstance(minute, Exception):
                raise minute
            return minute
        if "interval=1d" in url:
            raise S.UpstreamError("일봉 없음", 504)
        return {"chart": {"result": [answer(rows, 1.0, rows[-1][0], adj=False, **kw)]}}
    S.get_json = gj
    fresh()
    S._kr_tail_skip.clear()
    del asked[:]
    return S.yahoo_chart(symbol, iv, "5d")


S.DATA_DIR = tempfile.mkdtemp()
S._kr_tail_mem.clear()
d = opening(FIVE, MIN)
check("네이버 1분봉 다섯 개의 합으로 채움", d["v"][0] == 446937 + 101706 + 101060 + 126555 + 85191 == 861449, d["v"][0])
check("값(시·고·저·종)과 다른 봉의 거래량은 그대로", [ohlc(d, k)[:4] for k in range(4)] == [list(r[1:5]) for r in FIVE] and d["v"][1:] == [390819.0, 919001.0, 400000.0])
check("채웠으면 빈 날은 0일", d["openVolumeMissing"] == {"days": 0, "of": 2}, d["openVolumeMissing"])
S._kr_tail_mem.clear()
d = opening(FIVE, S.UpstreamError("실패", 504))
check("한 번 받은 날은 모아 둔 것으로 채우고 다시 묻지 않음", d["v"][0] == 861449 and not [u for u in asked if "startDateTime=202612070900" in u])


def again(name, minute, rows=FIVE, want={"days": 1, "of": 2}, **kw):
    S.DATA_DIR = tempfile.mkdtemp()
    S._kr_tail_mem.clear()
    d = opening(rows, minute, **kw)
    check(name, not d["v"][0] and d["openVolumeMissing"] == want, (d["v"][0], d["openVolumeMissing"]))


again("받지 못하면 0 그대로 두고 빈 날로 셈", S.UpstreamError("실패", 504))
again("가격이 서로 맞지 않으면(액면분할 등) 채우지 않음", [dict(r, openPrice=r["openPrice"] / 5, highPrice=r["highPrice"] / 5, lowPrice=r["lowPrice"] / 5, currentPrice=r["currentPrice"] / 5) for r in MIN])
again("첫 1분이 빠진 답으로는 채우지 않음", MIN[1:])
again("값이 움직이지 않은 빈 봉은 세지 않음", S.UpstreamError("실패", 504), [(D(7), 5.0, 5.0, 5.0, 5.0, 0.0)] + FIVE[1:], {"days": 0, "of": 2})
again("첫날이 장 중간부터 잘려 왔으면 그날은 세지 않음", S.UpstreamError("실패", 504), [(D(4) + 3600, 5.0, 6.0, 4.0, 5.5, 0.0), (D(4) + 3900, 5.0, 6.0, 4.0, 5.5, 9.0)] + FIVE, {"days": 1, "of": 2})
again("다른 나라 종목은 네이버에 묻지 않고 날 수만 알림", MIN, symbol="7203.T")
check("  (네이버 요청 0번)", not [u for u in asked if "naver" in u])
again("하루 종일 열리는 것(가상자산)은 알리지 않음", MIN, want=None, symbol="BTC-USD", reg={"start": 0, "end": 86340})
again("거래량이 아예 없는 것(지수)은 알리지 않음", MIN, [r[:5] + (0.0,) for r in FIVE], None, symbol="^N225")

# 15·30·90분봉: 첫 5분봉이 빈 날에는 0 이 아니라 나머지 5분봉의 합이 온다(삼성전자 2026-12-07: 390,819 + 480,110 = 870,929. 온전한 값은 1,732,378)
print("\n15·30분봉에서 빠진 첫 5분 거래량")
V5 = {7: [0.0, 390819.0, 480110.0, 796344.0], 8: [919001.0, 373170.0, 211656.0, 208082.0]}
FIVES = [(D(d) + 300 * k, 193000.0, 193700.0, 190900.0, 192700.0, v) for d in V5 for k, v in enumerate(V5[d])]
Q15 = [(D(7), 193000.0, 193700.0, 190900.0, 192000.0, 870929.0), (D(7) + 900, 192000.0, 193000.0, 191000.0, 192500.0, 796344.0),
       (D(8), 180500.0, 184000.0, 180300.0, 183000.0, 1503827.0), (D(8) + 900, 183000.0, 183500.0, 182000.0, 182500.0, 208082.0)]
MIN15 = MIN[:5] + [{"localDateTime": "2026120709%02d00" % k, "openPrice": 192700, "highPrice": 193000, "lowPrice": 191200, "currentPrice": 192000, "accumulatedTradingVolume": v} for k, v in ((5, 390819), (12, 480110), (16, 796344))]


def quarter(minute, rows=Q15, five=FIVES, symbol="005930.KS", iv="15m", keep=False, **kw):
    def gj(url, **k):
        u = urllib.parse.urlsplit(url)
        asked.append(url)
        if "/minute" in u.path:
            if "0900" not in u.query or minute is None:
                raise S.UpstreamError("자료 없음", 404)
            return minute
        if "interval=1d" in url:
            raise S.UpstreamError("일봉 없음", 504)
        if "interval=5m" in url:
            if five is None:
                raise S.UpstreamError("실패", 504)
            return {"chart": {"result": [answer(five, 1.0, five[-1][0], adj=False, **kw)]}}
        return {"chart": {"result": [answer(rows, 1.0, rows[-1][0], adj=False, **kw)]}}
    S.get_json = gj
    if not keep:
        S.DATA_DIR = tempfile.mkdtemp()
        S._kr_tail_mem.clear()
    fresh()
    S._kr_tail_skip.clear()
    del asked[:]
    return S.yahoo_chart(symbol, iv, "5d")


d = quarter(MIN15)
check("한국: 빠진 첫 5분까지 네이버 1분봉으로 다시 셈", d["v"][0] == 861449 + 390819 + 480110 == 1732378 and d["openVolumeMissing"] == {"days": 0, "of": 2, "short": [], "shortUnknown": False}, (d["v"][0], d["openVolumeMissing"]))
check("온전한 날과 다른 봉은 그대로", d["v"][1:4] == [796344.0, 1503827.0, 208082.0], d["v"])
d = quarter(None)
check("채우지 못하면 값은 두고 그 봉의 시각을 알림", d["v"][0] == 870929.0 and d["openVolumeMissing"]["short"] == [D(7)] and d["openVolumeMissing"]["days"] == 0, d["openVolumeMissing"])
d = quarter(MIN15, symbol="7203.T")
check("다른 나라 종목은 알리기만 하고 네이버에 묻지 않음", d["v"][0] == 870929.0 and d["openVolumeMissing"]["short"] == [D(7)] and not [u for u in asked if "naver" in u], d["openVolumeMissing"])
d = quarter(None, [(Q15[0][:5] + (1732378.0,))] + Q15[1:])
check("긴 봉이 온전하면(합보다 큼) 빠졌다고 하지 않음", d["openVolumeMissing"]["short"] == [], d["openVolumeMissing"])
d = quarter(None, [(Q15[0][:5] + (0.0,))] + Q15[1:])
check("긴 봉도 0 이면 '빈 날'로만 셈", d["openVolumeMissing"]["days"] == 1 and d["openVolumeMissing"]["short"] == [], d["openVolumeMissing"])
d = quarter(None, five=None)
check("5분봉을 받지 못하면 확인하지 못했다고 알리고 시세는 그대로 줌", len(d["t"]) >= 4 and d["openVolumeMissing"]["shortUnknown"] is True and d["openVolumeMissing"]["short"] == [], d["openVolumeMissing"])
d = quarter(None, symbol="BTC-USD", reg={"start": 0, "end": 86340})
check("하루 종일 열리는 것은 5분봉을 묻지 않음", d["openVolumeMissing"] is None and not [u for u in asked if "interval=5m" in u], d["openVolumeMissing"])
d = opening(FIVE, MIN)
check("5분봉을 볼 때는 5분봉을 한 번 더 묻지 않음", len([u for u in asked if "interval=5m" in u]) == 1, asked)

# ---------------------------------------------------------------- 출처의 답이 모자라거나 모양이 다를 때
print("\n출처의 답이 모자라거나 모양이 다를 때")


def fails(fn, status=502):
    try:
        fn()
    except S.UpstreamError as e:
        return e.status == status
    return False


gate = threading.Event()


def slow():
    gate.wait(5)
    return 1


res, errs = S._parallel({"a": lambda: 7, "b": slow, "c": lambda: {}["없음"]}, wait=0.2)
check("늦은 일은 오류로 적고, 영어 오류 글은 내보내지 않음", res == {"a": 7} and errs["b"] == "시간 안에 답이 오지 않았습니다" and "출처의 답을 읽지 못했습니다" in errs["c"], errs)
gate.set()
time.sleep(0.1)
check("뒤늦게 끝나도 이미 돌려준 답은 바뀌지 않음", res == {"a": 7} and "b" in errs)
t0 = time.time()
gate.clear()
S._parallel({k: slow for k in "abcde"}, wait=0.2)
check("기다리는 시간은 모두 합쳐 한 번(다섯 개여도 0.2초)", time.time() - t0 < 0.6, time.time() - t0)
gate.set()
hold = S._parallel
S._parallel = lambda jobs, wait=75: ({}, {k: "시간 안에 답이 오지 않았습니다" for k in jobs})
check("실적 달력: 받은 날이 하루도 없으면 오류", fails(lambda: S.us_calendar(3)))
S._parallel = hold

cik = S.sec_cik
S.sec_cik = lambda s: {"cik": 1, "entity": "시험"}
for name, body in (("빈 답 {}", {}), ("목록", [])):
    S.get_json = lambda url, **kw: body
    fresh()
    check("SEC 가 %s 을 주면 오류(빈 자료로 저장하지 않음)" % name, fails(lambda: S.sec_facts("AAA")) and fails(lambda: S.sec_filings("AAA")) and os.listdir(S.CACHE_DIR) == [])
S.get_json = lambda url, **kw: {"filings": {"recent": {"form": []}, "files": []}}
fresh()
check("공시가 정말 없는 새 회사(빈 목록)는 정상", S.sec_filings("AAA")["filings"] == [])
S.sec_cik = cik

INFO = {"stockName": "시험", "totalInfos": [{"code": "marketValue", "value": "1억"}]}


def naver(flows, finance):
    def gj(url, **kw):
        got = INFO if url.endswith("/integration") else flows if "/trend" in url else finance
        if isinstance(got, Exception):
            raise got
        return got
    S.get_json = gj
    fresh()
    return S.kr_summary("005930.KS")


r = naver([], {"financeInfo": None})
check("ETF 처럼 실적이 원래 없으면(financeInfo: null) 오류가 아님", r["errors"] == {} and r["partial"] is False, r["errors"])
r = naver({"x": 1}, {"x": 1})
check("모양이 다르면 까닭을 적고 일부만 받음으로", set(r["errors"]) == {"flows", "annual", "quarter"} and r["partial"], r["errors"])
check("일부만 받은 답은 45초만 두고 디스크에 적지 않음", S._mem_cache["nvsum2|005930"][0] - time.time() <= S.PARTIAL_TTL)

# ---------------------------------------------------------------- 오늘 첫 봉의 빠진 첫 1분, 시간외가 섞인 고가·저가, 일부만 온 감가상각비
print("\n오늘 첫 봉의 빠진 첫 1분과 시간외 고가·저가")
TEN = [(D(10) + 60 * k, 100.0 + k, 101.0 + k, 99.0 + k, 100.5 + k, v) for k, v in enumerate((500, 100, 200, 100, 100))]
NOW_MIN = [{"localDateTime": "2026121009%02d00" % k, "openPrice": r[1], "highPrice": r[2], "lowPrice": r[3], "currentPrice": r[4], "accumulatedTradingVolume": r[5]} for k, r in enumerate(TEN)]
first = (D(10), 100.0, 105.0, 99.0, 104.5, 500.0)                 # 다섯 줄의 합은 1,000인데 첫 1분(500)이 빠져 500
today_rows = [(D(9), 99.0, 101.0, 98.0, 100.0, 900.0), (D(9) + 300, 100.0, 101.0, 99.0, 100.0, 400.0), first, (D(10) + 300, 104.5, 105.0, 104.0, 104.8, 300.0)]
at("2026-12-10T10:52:00")
S._kr_tail_mem.clear(); S.DATA_DIR = tempfile.mkdtemp()
d = opening(today_rows, NOW_MIN)
check("오늘 첫 5분봉: 거래량이 있어도 1분봉 합으로 바로잡음", d["v"][2] == 1000 and d["v"][0] == 900.0 and d["v"][3] == 300.0, d["v"])
near = [dict(x) for x in NOW_MIN]; near[0]["accumulatedTradingVolume"] = 5
S._kr_tail_mem.clear(); S.DATA_DIR = tempfile.mkdtemp()
d = opening(today_rows, near)
check("출처끼리의 작은 차이(1%)로는 바꾸지 않음", d["v"][2] == 500.0, d["v"])
at("2026-12-11T10:52:00")
S._kr_tail_mem.clear(); S.DATA_DIR = tempfile.mkdtemp()
d = opening(today_rows, NOW_MIN)
check("지난날의 채워진 첫 봉은 손대지 않음", d["v"][2] == 500.0, d["v"])

NV = {"date": "20261210", "o": 193200.0, "h": 195000.0, "l": 182500.0, "c": 186200.0, "v": 1000.0, "noTrade": False}
keep_daily, S.naver_daily = S.naver_daily, lambda *a, **k: {"rows": [NV]}


def last_bar(when, **meta):
    at(when)
    out = {"t": [D(9)], "o": [1.0], "h": [1.0], "l": [1.0], "c": [1.0], "v": [1.0]}
    how = S._repair_last_bar("005930.KS", "1d", [D(9), D(10)], {k: [1.0, None] for k in ("open", "high", "low", "close", "volume")},
                             dict({"regularMarketPrice": 189400.0, "regularMarketTime": kst("2026-12-10T15:30:00"), "gmtoffset": 32400}, **meta), out, None)
    return how, out["o"][-1], out["h"][-1], out["l"][-1], out["c"][-1]


day_range = {"regularMarketDayHigh": 193700.0, "regularMarketDayLow": 187500.0}
check("장 뒤에는 정규장 고가·저가를 씀", last_bar("2026-12-10T20:30:00", **day_range) == ("naver", 193200.0, 193700.0, 187500.0, 189400.0))
check("다음 날 아침에도 같음", last_bar("2026-12-11T07:00:00", **day_range)[2:4] == (193700.0, 187500.0))
check("장중에는 둘 가운데 넓은 쪽(머리 정보가 20분 늦다)", last_bar("2026-12-10T14:00:00", **day_range)[2:4] == (195000.0, 182500.0))
check("머리 정보가 없으면 네이버 값", last_bar("2026-12-10T20:30:00")[2:4] == (195000.0, 182500.0))
S.naver_daily = keep_daily

rr = lambda d, v, derived=False: {"date": d, "value": v, "derived": derived} if derived else {"date": d, "value": v}


def thin(year, last12, quarters, derived=True):
    res = {"annual": {"ReconciledDepreciation": [rr("2024-12-31", 1096.0), rr("2025-12-31", year)], "EBITDA": [rr("2025-12-31", 2187.0, True)]},
           "trailing": {"ReconciledDepreciation": [rr("2026-09-30", last12)], "EBITDA": [rr("2026-09-30", 986.0, derived)]},
           "quarterly": {"ReconciledDepreciation": [rr("2026-06-30", quarters[0]), rr("2026-09-30", quarters[1])], "EBITDA": [rr("2026-06-30", 250.0, derived), rr("2026-09-30", 260.0, derived)]}}
    return S._drop_thin_da(res), "EBITDA" in res["trailing"], len(res["quarterly"].get("EBITDA") or []), "EBITDA" in res["annual"]


check("에코프로비엠: 최근 12개월 감가상각비 51억(연간 709억) → 최근 EBITDA 를 뺌", thin(709.0, 51.0, (13.0, 18.0)) == (["quarterly", "trailing"], False, 0, True), thin(709.0, 51.0, (13.0, 18.0)))
check("연간과 맞으면 그대로", thin(709.0, 690.0, (170.0, 180.0)) == ([], True, 2, True))
check("한 분기만 작으면 그 분기만 뺌", thin(709.0, 560.0, (10.0, 180.0)) == (["quarterly"], True, 1, True))
check("출처가 직접 보낸 EBITDA 는 손대지 않음", thin(709.0, 51.0, (13.0, 18.0), derived=False) == ([], True, 2, True))

# ---------------------------------------------------------------- 장이 끝난 날의 거래량(마감 동시호가가 두 번 들어감)
print("장이 끝난 날의 거래량")
CLOSE10, NAVER10 = kst("2026-12-10T15:30:10"), {"005930": [["20261210", 190000, 191700, 184100, 186700, 25017912, 45.97]]}
TEN = (D(10), 190000.0, 191700.0, 184100.0, 186900.0, 36290680.0)
WK = [LASTWK, (D(7, 0), 193000.0, 193700.0, 180300.0, 182400.0, 40080727.0), (CLOSE10, 190000.0, 191700.0, 184100.0, 186900.0, 36290680.0)]


def closing(when, interval="1d", rows=None, today=NAVER10, symbol="005930.KS"):
    at(when)
    source({interval: answer(rows or DAYS + [TEN], 186900.0, CLOSE10)}, None, today)
    return S.yahoo_chart(symbol, interval, "1y")


d = closing("2026-12-10T20:00:00")
check("일봉: 네이버 일봉의 거래량으로 바꿈, 값은 그대로", ohlc(d) == [190000.0, 191700.0, 184100.0, 186900.0, 25017912.0] and d["dayVolumeFixed"] is True, ohlc(d))
d = closing("2026-12-11T08:00:00")
check("다음 날 아침에도 바꿈", d["v"][-1] == 25017912.0, d["v"][-1])
d = closing("2026-12-10T20:00:00", "1wk", WK)
check("주봉: 오늘 몫만 바꿔서 합침", d["v"][-1] == 40080727.0 + 25017912.0 and d["liveRowMerged"], d["v"][-1])
d = closing("2026-12-10T20:00:00", today={})
check("네이버에 그날이 없으면 그대로", d["v"][-1] == 36290680.0 and d["dayVolumeFixed"] is False, d["v"][-1])
d = closing("2026-12-10T20:00:00", today={"005930": [["20261210", 0, 0, 0, 186900, 0, 45.97]]})
check("거래가 없었다는 답이면 그대로", d["v"][-1] == 36290680.0, d["v"][-1])
at("2026-12-10T14:00:00")
out = {"t": [D(10)], "v": [1000.0]}
check("장중에는 바꾸지 않음", S._kr_day_volume("005930.KS", "1d", {"regularMarketTime": kst("2026-12-10T13:40:00")}, out) is False and out["v"] == [1000.0])
at("2026-12-10T20:00:00")
check("다른 나라 종목은 묻지 않음", S._kr_day_volume("AAPL", "1d", {"regularMarketTime": CLOSE10}, out) is False)

print("첫 5분봉이 아예 없는 날")
D0 = D(8)
q5 = {k: [5.0, 6.0, 7.0] for k in ("open", "high", "low")}
q5.update(high=[6.0, 7.0, 8.0], close=[5.5, 6.5, 7.5], volume=[100.0, 50.0, 70.0])
TS = [D0 + 300, D0 + 600, D0 + 900]
parts = S.open_part_map(TS, q5, 32400, 9 * 3600)
check("거래량 0 인 첫 봉이 있는 것처럼 담음", list(parts.values()) == [[[D0, None], [D0 + 300, 100.0], [D0 + 600, 50.0], [D0 + 900, 70.0]]], parts)
check("15분봉의 거래량이 나머지 합과 같으면 빠진 날", S.open_short({"t": [D0, D0 + 900], "v": [150.0, 70.0]}, 32400, 900, parts) == [0])
check("합보다 크면(첫 5분이 들어 있으면) 아님", S.open_short({"t": [D0, D0 + 900], "v": [300.0, 70.0]}, 32400, 900, parts) == [])
check("장 여는 때를 모르면 예전대로", S.open_part_map(TS, q5, 32400) == {})
thin15, dayno = {"t": [D0, D0 + 900], "o": [5.0, 7.0], "v": [150.0, 70.0]}, (D0 + 32400) // 86400
check("첫 봉의 시가가 일봉 시가와 같으면 빠진 것이 아니라 거래가 없던 것", S.open_short(thin15, 32400, 900, parts, {dayno: [5.0, 220.0]}) == [])
check("시가가 일봉과 다르면 빠진 날", S.open_short(thin15, 32400, 900, parts, {dayno: [5.2, 220.0]}) == [0])
had = S.open_part_map([D0] + TS, {k: [5.0] + v for k, v in dict(q5, high=[6.0, 7.0, 8.0], volume=[0.0, 50.0, 70.0]).items()}, 32400, 9 * 3600)
check("첫 5분봉이 있는데 거래량만 빈 날은 시가가 같아도 빠진 날", not had or S.open_short({"t": [D0, D0 + 900], "o": [5.0, 7.0], "v": [50.0 + 70.0, 1.0]}, 32400, 900, {dayno: [[D0, 0.0], [D0 + 300, 120.0]]}, {dayno: [5.0, 1.0]}) == [0])

print("분봉을 일봉과 견주기")
two = {"t": [D0 + 300 * k for k in range(4)] + [D0 + 86400 + 300 * k for k in range(4)], "o": [5.0] * 8}
raw = [10.0, 20.0, 30.0, 900.0, 10.0, 20.0, 30.0, 60.0]
fact = {dayno: [5.0, 1000.0], dayno + 1: [5.1, 61.0]}
now = dict(two, v=[10.0, 20.0, 30.0, 25.0, 10.0, 20.0, 30.0, 12.0])
left = S._undo_spikes(now, raw, [two["t"][3], two["t"][7]], fact, 32400)
check("고치기 전의 합이 일봉에 더 가까운 날은 되돌림(진짜 큰 거래)", now["v"][:4] == raw[:4] and left == [two["t"][7]], (now["v"], left))
check("고친 합이 일봉에 더 가까운 날은 고친 대로 둠", now["v"][4:] == [10.0, 20.0, 30.0, 12.0])
now = dict(two, v=[10.0, 20.0, 30.0, 25.0] * 2)
check("일봉 거래량을 모르면 고친 대로 둠", S._undo_spikes(now, raw, [two["t"][3]], {}, 32400) == [two["t"][3]] and now["v"][3] == 25.0)
half = {"t": [D0 + 86400 * d + 300 * k for d in range(4) for k in range(4)], "v": [50.0] * 12 + [50.0, 50.0, 50.0, 50.0]}
was = [50.0] * 12 + [50.0, 50.0, 50.0, 250.0]
S._undo_spikes(half, was, [half["t"][15]], {dayno + d: [5.0, 400.0] for d in range(4)}, 32400)
check("분봉의 합이 늘 일봉의 절반인 종목은 그 비율을 자로 씀", half["v"][15] == 50.0, half["v"][12:])
big = {"t": [D0 + 900 * k for k in range(12)], "v": [36.0, 57.0, 128.0, 11.0, 96.0, 196.0, 8.0, 5.0, 230.0, 127.0, 5.0, 3.0]}
big["v"] = [x * 1e6 for x in big["v"]]; keep0 = list(big["v"])
got = S._trim_to_day(big, {dayno: [1.0, 131e6]}, 32400)
check("일봉의 7배인 날: 유난히 큰 봉부터 고쳐 일봉에 맞춤", sum(big["v"]) <= 131e6 and got and max(big["v"]) < 130e6 and big["v"][6] == 8e6, (big["v"], len(got)))
fine = {"t": big["t"], "v": [5.0] * 11 + [90.0]}
check("마감의 큰 거래가 있어도 합이 일봉과 맞으면 그대로", S._trim_to_day(fine, {dayno: [1.0, 145.0]}, 32400) == [] and fine["v"][11] == 90.0)
got = S._day_check(dict(two, v=raw), {dayno: [5.0, 1000.0], dayno + 1: [5.1, 61.0]}, 32400, 9 * 3600)
check("시가가 다른 날과 합이 1.2배를 넘는 날", got == {"of": 2, "openOff": [two["t"][4]], "volumeOff": [two["t"][4]]}, got)
check("장 중간부터 잘려 온 날의 시가는 견주지 않음", S._day_check(dict(two, v=raw), {dayno + 1: [5.1, 5000.0]}, 32400, 8 * 3600)["openOff"] == [])

print("누적 거래량이 여럿인 날")
many = [100.0, 110.0, 90.0, 105.0, 95.0, 100.0, 110.0, 90.0, 100.0, 105.0] * 4
many[20], many[30] = sum(many[:20]), 0.0
many[31] = sum(many[:20]) + sum(many[21:30])
o = {"t": [D0 + 60 * k for k in range(40)], "v": list(many)}
S.get_json = lambda *a, **kw: (_ for _ in ()).throw(S.UpstreamError("안 됨"))
fixed = S._fix_volumes(o, "/x", 32400)
check("이웃의 20배가 안 되는 앞 봉이 남아 있어도 저마다 따로 봄", max(o["v"][31], 0) < 200 or 31 * 60 + D0 not in fixed, (o["v"][20], o["v"][31], fixed))

print("네이버가 답하지 않을 때")
import time as _t
real_rows, S._naver_rows = S._naver_rows, lambda *a, **kw: _t.sleep(4) or []
at("2026-12-10T20:30:00"); S._mem.clear() if hasattr(S, "_mem") else None
t0, o = _t.perf_counter(), {"t": [D(10)], "v": [1000.0]}
r = S._kr_day_volume("000777.KS", "1d", {"regularMarketTime": CLOSE10}, o)
check("거래량을 기다리는 것은 1.5초까지, 못 받았으면 None", r is None and _t.perf_counter() - t0 < 2.5 and o["v"] == [1000.0], (r, _t.perf_counter() - t0))
keep, real_cached = [], S.cached
S._naver_rows = lambda *a, **kw: [{"date": "20261210", "v": 5000.0, "noTrade": False}]
S.cached = lambda key, ttl, fn, ttl_of=None, **kw: (lambda x: keep.append(ttl_of(x)) or x)(fn())
for hm in ("18:30:00", "19:58:00", "20:01:00"):
    at("2026-12-10T" + hm); S._kr_day_volume("000778.KS", "1d", {"regularMarketTime": CLOSE10}, {"t": [D(10)], "v": [1000.0]})
check("20:00 뒤에 받은 값만 오래 둠", keep == [300, 300, 6 * 3600], keep)
S.cached, S._naver_rows = real_cached, real_rows

S.get_json, S.http_get = REAL
print("\n검산 결과: 통과 %d건, 실패 %d건" % (passed, failed))
sys.exit(1 if failed else 0)
