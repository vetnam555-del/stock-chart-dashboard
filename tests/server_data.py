# 서버가 출처의 답을 바르게 읽는지 검사(바깥에 묻지 않는다. 출처를 부르는 함수를 가짜로 바꿔 끼운다).
# 실행: /usr/bin/python3 -I tests/server_data.py
import datetime
import io
import json
import os
import shutil
import sys
import tempfile
import time
import contextlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
sys.dont_write_bytecode = True
import server as S  # noqa: E402

TMP = tempfile.mkdtemp(prefix="sdtest")
S.CACHE_DIR, S.DATA_DIR = os.path.join(TMP, "cache"), os.path.join(TMP, "data")
passed = failed = 0


def check(name, ok, info=""):
    global passed, failed
    if ok:
        passed += 1
        print("  ok  " + name)
    else:
        failed += 1
        print("  실패 " + name + (" — " + str(info)[:400] if info != "" else ""))


def near(a, b, tol=1e-9):
    return a is not None and b is not None and abs(a - b) <= tol * max(1, abs(a), abs(b))


def fresh(disk=True):
    S._mem_cache.clear()
    S._err_cache.clear()
    S._inflight.clear()
    S._host_rest.clear()
    if disk:
        shutil.rmtree(S.CACHE_DIR, ignore_errors=True)


def raises(fn, status=None):
    try:
        fn()
    except S.UpstreamError as e:
        return status is None or e.status == status
    return False


REAL = {k: getattr(S, k) for k in ("get_json", "http_get", "_fetch_once", "_naver_rows")}


def restore():
    for k, v in REAL.items():
        setattr(S, k, v)


# ---------------------------------------------------------------- 추이선에 빠진 날
print("추이선에 빠진 날 채우기")
DAY = 86400
base = 1796605200 - 1796605200 % DAY + 3600       # 어느 월요일 01:00 UTC 근처(대만 09:00)
mon = datetime.datetime(2026, 12, 7, 1, 0, tzinfo=datetime.timezone.utc)
ts = lambda k: int(mon.timestamp()) + k * DAY
got = {"price": 2120.0, "time": ts(2) + 4 * 3600, "gmtoffset": 28800, "rows": [[ts(-3), 2260.0], [ts(0), 2140.0], [ts(1), 2130.0], [ts(2), 2120.0]]}
item = {"t": [ts(-3), ts(0), ts(2)], "c": [2260.0, 2140.0, 2120.0]}
S._spark_patch(item, got)
check("빠진 12-08 이 채워져 하루 등락이 -0.47%", item["c"][-2:] == [2130.0, 2120.0] and item.get("filled") == 1, item)
item = {"t": [ts(-3), ts(0)], "c": [2260.0, 2140.0]}
S._spark_patch(item, {**got, "rows": [[ts(-3), 2260.0], [ts(0), 2140.0], [ts(1), None], [ts(2), None]]})
check("오늘 종가가 비어 오면 현재가로, 어제가 비면 빠진 날로 적음", item["c"][-1] == 2120.0 and item.get("lastRepaired") and item.get("gapBeforeLast"), item)
check("쉬는 날 뒤(금→월)는 빠진 날이 아님", S._weekdays_between(ts(-3), ts(0)) == 0 and S._weekdays_between(ts(0), ts(2)) == 1 and S._weekdays_between(ts(-3), ts(0), True) == 2)

# ---------------------------------------------------------------- 검색
print("검색")
ANS = {"코스피": [{"code": "KOSPI", "name": "코스피", "typeCode": "INDEX", "category": "index", "nationCode": None, "reutersCode": "KOSPI"},
                {"code": "KPI200", "name": "코스피 200", "typeCode": "INDEX", "category": "index", "nationCode": None, "reutersCode": "KPI200"}],
       "나스닥": [{"code": "NDAQ", "name": "나스닥", "typeCode": "NSQ", "nationCode": "USA", "reutersCode": "NDAQ.O"},
                {"code": ".IXIC", "name": "나스닥 종합", "typeCode": "INDEX", "category": "index", "nationCode": "USA", "reutersCode": ".IXIC"}],
       "0193w0": [{"code": "0193W0", "name": "KODEX 삼성전자단일종목레버리지", "typeCode": "KOSPI", "nationCode": "KOR", "isEtf": True}],
       "한화3우b": [{"code": "00088K", "name": "한화3우B", "typeCode": "KOSPI", "nationCode": "KOR"}]}


def naver(url, **kw):
    q = S.urllib.parse.parse_qs(S.urllib.parse.urlsplit(url).query).get("query", [""])[0].lower()
    return {"result": {"items": ANS.get(q, [])}}


S.get_json = naver
fresh()
syms = lambda q: [x["symbol"] for x in S.search(q)["items"]]
check("'코스피' → ^KS11 이 맨 앞, 열리지 않는 기호는 내놓지 않음", syms("코스피")[0] == "^KS11" and not {"KOSPI", "KPI200", "^KS200"} & set(syms("코스피")), syms("코스피"))
check("'나스닥' → 지수가 회사보다 앞", syms("나스닥")[0] == "^IXIC" and "NDAQ" in syms("나스닥"), syms("나스닥"))
check("우리말 이름: 닛케이·금·환율·국채·비트코인", [syms(q)[0] for q in ("닛케이", "금", "환율", "국채", "비트코인")] == ["^N225", "GC=F", "KRW=X", "^TNX", "BTC-USD"])
check("한 글자('금')로 '금호' 같은 앞부분 맞추기는 하지 않음", S._known_matches("금")[1] == [] and S._known_matches("gol") == ([], []))
check("글자가 든 종목코드(0193W0, 00088K)", syms("0193W0") == ["0193W0.KS"] and syms("한화3우B") == ["00088K.KS"], (syms("0193W0"), syms("한화3우B")))
check("이름표의 기호는 모두 형식에 맞고 겹치지 않음", all(S.SYMBOL_RE.match(k[0]) for k in S.KNOWN) and len({k[0] for k in S.KNOWN}) == len(S.KNOWN))
tries = []


def broken(url, **kw):
    tries.append(url)
    raise S.UpstreamError("출처에 연결하지 못했습니다", 502)


S.get_json = broken
fresh()
check("묻지 못했으면 '없음'이 아니라 실패로 알림", raises(lambda: S.search("삼성전자"), 502))
S._err_cache.clear()
S.get_json = lambda url, **kw: {"result": {"items": [{"code": "005930", "name": "삼성전자", "typeCode": "KOSPI", "nationCode": "KOR"}]}}
check("곧바로 되살아남(열 분 동안 기억하지 않음)", syms("삼성전자") == ["005930.KS"])
restore()

# ---------------------------------------------------------------- 재무: 빈 합계 되살리기
print("재무: 출처가 비워 보낸 합계 되살리기")
r = lambda d, v, cur="USD": {"date": d, "value": v, "currency": cur, "period": "12M"}
part = {"GrossProfit": [r("2024-12-31", 40.0), r("2025-12-31", 50.0)], "CostOfRevenue": [r("2024-12-31", 60.0), r("2025-12-31", 70.0)],
        "OperatingRevenue": [r("2023-12-31", 90.0), r("2025-12-31", 119.0)], "EBIT": [r("2025-12-31", 30.0)], "DepreciationAndAmortization": [r("2025-12-31", 5.0)]}
made = S._fund_fill(part)
check("매출 = 매출총이익 + 매출원가, 그 둘이 없는 해만 영업수익", [(x["date"][:4], x["value"]) for x in part["TotalRevenue"]] == [("2023", 90.0), ("2024", 100.0), ("2025", 120.0)], part["TotalRevenue"])
check("EBITDA = EBIT + 감가상각비, 되살린 값이라는 표시", part["EBITDA"][0]["value"] == 35.0 and part["EBITDA"][0]["derived"] is True and set(made) == {"TotalRevenue", "EBITDA"})
part = {"TotalRevenue": [r("2025-12-31", 121.0)], "GrossProfit": [r("2025-12-31", 50.0)], "CostOfRevenue": [r("2025-12-31", 70.0)]}
check("출처의 값이 있으면 손대지 않음", S._fund_fill(part) == {} and part["TotalRevenue"][0]["value"] == 121.0)


def series_answer(url, fail=()):
    types = S.urllib.parse.parse_qs(S.urllib.parse.urlsplit(url).query)["type"][0].split(",")
    kind = "quarterly" if types[0].startswith("quarterly") else "trailing" if types[0].startswith("trailing") else "annual"
    if kind in fail:
        raise S.UpstreamError("출처에 연결하지 못했습니다", 502)
    out = []
    for t in types:
        name = t[len(kind):]
        rows = [] if name in ("TotalRevenue", "EBITDA", "DilutedEPS") else [{"asOfDate": "2025-12-31", "periodType": "12M", "currencyCode": "USD", "reportedValue": {"raw": 100.0}}]
        out.append({"meta": {"symbol": ["X"], "type": [t]}, t: rows} if rows else {"meta": {"symbol": ["X"], "type": [t]}})
    return {"timeseries": {"result": out, "error": None}}


state = {"fail": ("quarterly", "trailing"), "n": 0}


def fund_source(url, **kw):
    state["n"] += 1
    return series_answer(url, state["fail"])


S.get_json = fund_source
fresh()
f = S.yahoo_fundamentals("X")
check("일부를 받지 못한 답: 오류를 적고 partial 표시", f["partial"] is True and f["errors"] and not f["quarterly"], f["errors"])
key = next(k for k in S._mem_cache if k.startswith("fund5|"))
left = S._mem_cache[key][0] - time.time()
check("그 답은 잠깐만 두고 디스크에 남기지 않음", left <= S.PARTIAL_TTL + 1 and not os.path.exists(S._disk_path(key)), left)
state["fail"] = ()
S._mem_cache.clear()
f = S.yahoo_fundamentals("X")
check("다시 받으면 온전한 답, 되살린 항목과 빈 항목을 알림", not f["partial"] and f["quarterly"] and "TotalRevenue" in f["filled"]["annual"] and f["empty"] == ["DilutedEPS"], (f["filled"], f["empty"]))
n = state["n"]
S._mem_cache.clear()
S.yahoo_fundamentals("X")
check("온전한 답은 디스크에서 다시 씀", state["n"] == n)
restore()

# ---------------------------------------------------------------- SEC 재무
print("SEC 재무: 이름표 잇기, 통화, 분기")
y = lambda end, v, start=None, form="10-K", filed=None: {"start": start or "%d%s" % (int(end[:4]) - 1, end[4:]), "end": end, "val": v, "form": form, "filed": filed or end, "accn": "x"}
g = lambda **tags: {"us-gaap": {k: {"units": v} for k, v in tags.items()}}
pick = lambda facts, name, cur="USD": S._sec_series([facts], S.SEC_TAGS[name], cur, S._annual_points)

brk = g(Revenues={"USD": [y("2017-12-31", 239.9), y("2018-12-31", 247.8), y("2025-12-31", 371.4)]},
        RevenueFromContractWithCustomerExcludingAssessedTax={"USD": [y("2018-12-31", 175.4), y("2025-12-31", 247.2), y("2016-12-31", 150.0)]})
rows, used, left = pick(brk, "revenue")
check("버크셔: 보험료를 뺀 고객 계약 매출이 아니라 전체 매출", [p["value"] for p in rows] == [239.9, 247.8, 371.4] and left == ["RevenueFromContractWithCustomerExcludingAssessedTax"], (rows, left))
ko = g(Revenues={"USD": [y("2016-12-31", 41.863), y("2017-12-31", 36.212), y("2018-12-31", 34.3)]}, SalesRevenueGoodsNet={"USD": [y("2015-12-31", 44.294), y("2016-12-31", 41.863), y("2017-12-31", 35.41)]})
rows, used, left = pick(ko, "revenue")
check("코카콜라: 한 해라도 값이 같으면 같은 뜻(뒤의 차이는 다시 셈한 값)", len(rows) == 4 and rows[0]["value"] == 44.294 and rows[2]["value"] == 36.212 and not left, (rows, left))
pm = g(RevenueFromContractWithCustomerExcludingAssessedTax={"USD": [y("2016-12-31", 26.7), y("2017-12-31", 28.7)]}, SalesRevenueNet={"USD": [y("2015-12-31", 73.9), y("2016-12-31", 75.0), y("2017-12-31", 78.1)]})
rows, used, left = pick(pm, "revenue")
check("필립모리스: 소비세가 든 옛 매출은 잇지 않고 알림", [p["value"] for p in rows] == [26.7, 28.7] and left == ["SalesRevenueNet"], (rows, left))
ford = g(NetIncomeLoss={"USD": [y("2023-12-31", 4.347), y("2024-12-31", 5.879)]}, NetIncomeLossAvailableToCommonStockholdersBasic={"USD": [y("2024-12-31", 5.879), y("2025-12-31", -8.182)]},
         ProfitLoss={"USD": [y("2024-12-31", 5.894), y("2025-12-31", -8.162)]})
rows, _, _ = pick(ford, "netIncome")
check("포드: 순이익은 주주 몫으로 이어짐(2025년 -8.182)", rows[-1]["value"] == -8.182 and [p["value"] for p in rows] == [4.347, 5.879, -8.182], rows)
tm = {"us-gaap": {"Revenues": {"units": {"USD": [y("2012-03-31", 226.1), y("2013-03-31", 234.6)], "JPY": [y(str(a) + "-03-31", 20000.0 + a) for a in range(2012, 2019)]}}},
      "ifrs-full": {"Revenue": {"units": {"JPY": [y(str(a) + "-03-31", 30000.0 + a, form="20-F") for a in range(2020, 2026)]}}}}
check("토요타: 달러로 바꾼 참고 값이 아니라 회사가 쓰는 통화(엔)", S._sec_currency([tm]) == "JPY")
rows, used, _ = pick(tm, "revenue", "JPY")
check("국제회계기준으로 바꾼 뒤의 해까지 이어짐", rows[-1]["date"] == "2025-03-31" and len(rows) == 13 and "ifrs:Revenue" in used, (len(rows), used))
qs = g(Revenues={"USD": [y("2026-03-31", 10.0, "2026-01-01", "10-Q"), y("2026-06-30", 11.0, "2026-04-01", "10-Q"), y("2026-06-30", 21.0, "2026-01-01", "10-Q"), y("2026-06-30", 11.5, "2026-04-01", "10-Q", "2026-09-01")]})
rows, _, _ = S._sec_series([qs], S.SEC_TAGS["revenue"], "USD", S._quarter_points)
check("분기: 석 달짜리만(누적은 빼고), 정정은 늦게 낸 값", [(p["date"], p["value"]) for p in rows] == [("2026-03-31", 10.0), ("2026-06-30", 11.5)], rows)
check("53주짜리 해(371일)도 한 해, 반년짜리는 아님", len(S._annual_points([y("2023-01-01", 1.0, "2021-12-27"), y("2023-07-01", 1.0, "2023-01-01")])) == 1)

print("SEC 공시 목록")
forms = ["4"] * 250 + ["10-K", "10-Q", "8-K"] * 3 + ["424B2"] * 40
rec = {"form": forms, "accessionNumber": ["0000-00-%06d" % i for i in range(len(forms))], "filingDate": ["2026-%02d-01" % (12 - i // 30) for i in range(len(forms))],
       "reportDate": [""] * len(forms), "primaryDocument": ["a.htm"] * len(forms), "primaryDocDescription": [""] * len(forms), "items": [""] * len(forms)}
OLD = {"form": ["10-K", "4", "10-Q"], "accessionNumber": ["1", "2", "3"], "filingDate": ["1999-01-02", "1998-01-02", "1997-01-02"], "reportDate": ["", "", ""], "primaryDocument": ["", "", ""]}


def edgar(url, **kw):
    if "company_tickers" in url:
        return {"0": {"cik_str": 7, "ticker": "XX", "title": "X"}}
    if url.endswith("CIK0000000007.json"):
        return {"name": "X", "filings": {"recent": rec, "files": [{"name": "CIK0000000007-submissions-001.json", "filingCount": 3, "filingFrom": "1997-01-02", "filingTo": "1999-01-02"},
                                                                  {"name": "../../etc/passwd", "filingCount": 1}]}}
    if url.endswith("CIK0000000007-submissions-001.json"):
        return OLD
    raise AssertionError(url)


S.get_json = edgar
fresh()
real_cik = S.sec_cik
S.sec_cik = lambda sym: {"cik": 7, "entity": "X"}
d = S.sec_filings("XX")
cnt = S.collections.Counter(x["form"] for x in d["filings"])
check("정기·수시 보고는 모두, 잔 서류는 갈래마다 최근 것만", cnt["10-K"] == 3 and cnt["8-K"] == 3 and cnt["4"] == 200 and 0 < cnt.get("424B2", 0) <= 100 and d["cutMinor"] + cnt["4"] + cnt["424B2"] == 290, (dict(cnt), d["cutMinor"]))
check("오래된 묶음은 정해진 이름만", [x["name"] for x in d["older"]] == ["CIK0000000007-submissions-001.json"])
o = S.sec_filings("XX", older=True)
check("오래된 공시: 1997년까지, 정기 보고만", [x["form"] for x in o["filings"]] == ["10-K", "10-Q"] and o["filings"][-1]["filed"] == "1997-01-02", o["filings"])
S.sec_cik = real_cik
restore()

# ---------------------------------------------------------------- 나스닥
print("나스닥: '지금 못 준다'와 '없는 종목'")
msg = lambda code, text: {"data": None, "status": {"rCode": 200, "bCodeMessage": [{"code": code, "errorMessage": text}]}}
S.get_json = lambda url, **kw: msg(1000, "Something went wrong.Please try again later.") if "stocks" in url else msg(1001, "Symbol not exists.")
fresh()
check("둘 다 안 되면 '지금 내주지 못함'(502)으로 알림", raises(lambda: S._nq_any("BRK.B", "/q/%(sym)s?assetclass=%(cls)s"), 502))
S.get_json = lambda url, **kw: msg(1001, "Symbol not exists.")
check("정말 없는 종목은 404", raises(lambda: S._nq_any("ZZZZ", "/q/%(sym)s?assetclass=%(cls)s"), 404))
hits = []


def limited(url, **kw):
    hits.append(url)
    raise S.UpstreamError("요청이 많습니다", 502, {"upstream_status": 429})


S.get_json = limited
check("요청 제한이면 ETF 로 또 묻지 않음", raises(lambda: S._nq_any("AAPL", "/q/%(sym)s?assetclass=%(cls)s"), 502) and len(hits) == 1, len(hits))
restore()

print("시장 전체 목록")
us = [{"symbol": "AAA", "name": "Alpha Inc. Common Stock", "lastsale": "$10.00", "pctchange": "1.5%", "volume": "1000", "marketCap": "5000000000.00", "sector": "Tech", "industry": "Chips", "country": "United States"},
      {"symbol": "BBB/A", "name": "Beta Corp Class A", "lastsale": "$20", "pctchange": "-2%", "volume": "10", "marketCap": "900000000", "sector": "Tech", "industry": "Chips", "country": "United States"},
      {"symbol": "AAB", "name": "Alpha Inc. Class B Common Stock", "lastsale": "$9", "pctchange": "", "volume": "", "marketCap": "4900000000", "sector": "Tech", "industry": "Chips", "country": ""},
      {"symbol": "CCC^A", "name": "Gamma Preferred", "lastsale": "$25", "pctchange": "0%", "volume": "1", "marketCap": "1000000", "sector": "", "industry": "", "country": ""},
      {"symbol": "DDDW", "name": "Delta Acquisition Corp Warrants", "lastsale": "$1", "pctchange": "0%", "volume": "1", "marketCap": "1000000", "sector": "", "industry": "", "country": ""},
      {"symbol": "EPD", "name": "Enterprise Products Partners L.P. Common Units", "lastsale": "$30", "pctchange": "0.1%", "volume": "5", "marketCap": "70000000000", "sector": "Energy", "industry": "Pipelines", "country": "United States"},
      {"symbol": "FFF", "name": "No Cap Inc.", "lastsale": "$3", "pctchange": "0%", "volume": "1", "marketCap": "0.00", "sector": "Tech", "industry": "Chips", "country": ""},
      {"symbol": "GGG", "name": "Small Chips Inc. Common Stock", "lastsale": "$3", "pctchange": "0%", "volume": "1", "marketCap": "20000000", "sector": "Tech", "industry": "Chips", "country": ""}]
rows = S._us_list_rows(us)
check("우선주·워런트·시가총액 없는 것은 빼고, 파트너십 지분(Common Units)은 남김", [r[0] for r in rows] == ["EPD", "AAA", "AAB", "BBB-A", "GGG"], [r[0] for r in rows])
check("이름의 꼬리('Common Stock')를 덜어 냄, 거래대금 = 가격 × 거래량", rows[1][1] == "Alpha Inc." and rows[1][9] == 10000 and rows[2][3] is None, rows[1])
me, peers = S._peers_of(rows, "AAA")
check("같은 산업 회사: 같은 회사의 다른 주식은 빼고, 비슷한 크기가 셋이 안 되면 크기를 넘어 채움", [p[0] for p in peers] == ["BBB-A", "GGG"], [p[0] for p in peers])
check("한국 목록: 글자가 든 코드, 종류, 원 단위 시가총액",
      S._kr_list_rows([{"itemCode": "0193W0", "stockName": "레버리지", "closePrice": "5,255", "closePriceRaw": "5255", "fluctuationsRatio": "-4.6", "accumulatedTradingVolumeRaw": "10", "marketValue": "1,000", "stockEndType": "etf"},
                       {"itemCode": "XX", "closePriceRaw": "1"}], ".KS") == [["0193W0.KS", "레버리지", 5255.0, -4.6, 10.0, 1000e8, "ETF", None, "대한민국", None]])
S.get_json = lambda url, **kw: {"data": {"rows": us}}
fresh()
check("목록이 평소보다 터무니없이 짧으면 실패로 알림", raises(S.us_list, 502))
restore()

# ---------------------------------------------------------------- 경제 지표 일정
print("경제 지표 발표 일정")
e = lambda gmt, name, actual="&nbsp;", cons=" ", prev="1%": {"gmt": gmt, "country": "United States", "eventName": name, "actual": actual, "consensus": cons, "previous": prev}
late = {"2026-12-11": [e("08:30", "Initial Jobless Claims")], "2026-12-10": [e("07:00", "MBA Mortgage Applications")], "2026-12-12": [e("13:00", "U.S. Baker Hughes Oil Rig Count")]}
same = {"2026-12-10": [e("08:30", "Initial Jobless Claims")], "2026-12-09": [e("07:00", "MBA Mortgage Applications")]}
check("출처가 하루 앞의 발표를 주는 것을 요일로 가림(실업수당은 목요일)", S._econ_shift(late) == 1 and S._econ_shift(same) == 0 and S._econ_shift({"2026-12-10": [e("08:30", "CPI")]}) == 1)
rows = S._econ_rows([e("14:00", "Fed Interest  Rate Decision", "&nbsp;", "4.25%", "4.00%"), e("08:30", "CPI", "3.7%"), e("", "Holiday"), {"gmt": "09:00", "eventName": "&nbsp;"}], "2026-12-09")
check("시각은 세계시 − 5시간(14:00 = 19:00 UTC), 시각 없는 것은 뒤로", [x[0] for x in rows] == [1796823000, 1796842800, None] and rows[1][2] == "Fed Interest Rate Decision", rows)
check("빈칸 표시는 None", rows[1][3] is None and rows[1][4] == "4.25%" and rows[0][4] is None and rows[2][3] is None, rows)
# 2026-07-29 의 실제 답: 주간 주택담보대출 06:00, 연준 결정 13:00, 일본의 주간 발표 18:50. 참값은 뉴욕 07:00·14:00(서머타임), 도쿄 이튿날 08:50
july = S._econ_rows([e("06:00", "MBA Mortgage Applications"), e("13:00", "Fed Interest Rate Decision"), {**e("18:50", "Foreign Bonds Buying"), "country": "Japan"}], "2026-07-29")
check("여름에도 세계시 − 5시간: 11:00, 18:00, 23:50 UTC", [datetime.datetime.fromtimestamp(x[0], datetime.timezone.utc).strftime("%d %H:%M") for x in july] == ["29 11:00", "29 18:00", "29 23:50"], july)
_nq0, _time0, asked = S._nq, S.time.time, []
S._nq = lambda path, timeout=30: asked.append(path.split("date=")[1][:10]) or {"rows": [{"symbol": "AVGO", "time": "time-after-hours"}]}
S.time.time = lambda: 1796878800 + 3600      # 2026-12-10 14:00 한국 시각의 한 시간 뒤(미국 날짜는 막 12-10 이 됐다)
try:
    fresh()
    d0, d2 = S.us_calendar(3)["days"], S.us_calendar(3, None, 2)["days"]
finally:
    S._nq, S.time.time = _nq0, _time0
check("실적 달력: back 을 주면 지난 날부터", [x["date"] for x in d0] == ["2026-12-10", "2026-12-11", "2026-12-14"] and [x["date"] for x in d2] == ["2026-12-08", "2026-12-09", "2026-12-10"], (d0, d2))
fresh()

# ---------------------------------------------------------------- 나라별 통계: 하나만 실패해도 나머지와 예전 값을 지킴
print("국제결제은행: 하나만 실패한 때")
bis = {"fail": set()}


def bis_csv(flow, key, n):
    name = "policy" if "POL" in flow else "cpi"
    if name in bis["fail"]:
        raise S.UpstreamError("시간 초과", 504)
    return {"US": [["2026-10", 3.5 if name == "cpi" else 4.0]]}


real_bis, S._bis_csv = S._bis_csv, bis_csv
fresh()
d = S.macro_world()
check("둘 다 받으면 예전 값 표시 없음", d["cpi"]["US"] and d["policy"]["US"] and not d["staleParts"] and not d["errors"])
for n in os.listdir(S.CACHE_DIR):          # 열세 시간 지난 보관분으로 만든다
    os.utime(os.path.join(S.CACHE_DIR, n), (time.time() - 13 * 3600,) * 2)
S._mem_cache.clear()
bis["fail"] = {"cpi"}
d = S.macro_world()
check("물가만 실패: 예전 물가를 그대로 쓰고 그렇다고 적음", d["cpi"].get("US") and d["policy"].get("US") and d["staleParts"] == ["cpi"] and d["stale"] is True, d)
fresh()
d = S.macro_world()
check("예전 값도 없으면 물가만 비우고 까닭을 적음", d["cpi"] == {} and d["policy"]["US"] and "cpi" in d["errors"], d)
S._bis_csv = real_bis

# ---------------------------------------------------------------- 요청 제한과 되풀이
print("출처의 요청 제한(429)과 다시 묻기")
sent = []


def limited_fetch(host, path, *a, **kw):
    sent.append(host)
    return 429, b"", {"Retry-After": "45"}


S._fetch_once = limited_fetch
fresh()
for _ in range(3):
    with contextlib.suppress(S.UpstreamError):
        S.http_get("https://query1.finance.yahoo.com/v8/finance/chart/AAPL", retries=2)
check("429 를 받으면 곧바로 되풀이하지 않고 그 출처에 한동안 묻지 않음", len(sent) == 1, len(sent))
check("쉬는 시간은 출처가 알려 준 45초", 40 < S._host_rest["query1.finance.yahoo.com"] - time.time() <= 45)
check("다른 출처에는 물음", raises(lambda: S.http_get("https://data.sec.gov/x", retries=0)) and len(sent) == 2, len(sent))
naps, real_sleep = [], S.time.sleep
S.time.sleep = naps.append
S._fetch_once = lambda *a, **kw: (500, b"", {})
fresh()
with contextlib.suppress(S.UpstreamError):
    S.http_get("https://data.sec.gov/y", retries=1)
S.time.sleep = real_sleep
check("마지막 실패 뒤에는 쉬지 않고 바로 알림(쉬는 것은 두 번 사이의 0.6초뿐)", [x for x in naps if x >= 0.5] == [0.6], naps)
restore()

# ---------------------------------------------------------------- 이미 켜져 있을 때
print("이미 켜져 있을 때")
opened, bound = [], []


class Busy:
    def __init__(self, addr, handler):
        bound.append(addr[1])
        raise OSError(48, "Address already in use")


real = (S.Server, S.webbrowser.open, S._already_running, sys.argv)
S.Server, S.webbrowser.open, sys.argv = Busy, opened.append, ["server.py", "--open"]
S._already_running = lambda port: port == 8930
out = io.StringIO()
with contextlib.redirect_stdout(out):
    code = S.main()
check("같은 대시보드가 켜져 있으면 그 주소를 열고 끝냄(다른 포트로 또 띄우지 않음)", code == 0 and opened == ["http://127.0.0.1:8930/"] and bound == [8930] and "이미 켜져" in out.getvalue(), (code, opened, bound))
S.Server, S.webbrowser.open, S._already_running, sys.argv = real
check("다른 프로그램이 쓰는 포트는 '이미 켜짐'이 아님", S._already_running(1) is False)

shutil.rmtree(TMP, ignore_errors=True)
print("\n검산 결과: 통과 %d건, 실패 %d건" % (passed, failed))
sys.exit(1 if failed else 0)
