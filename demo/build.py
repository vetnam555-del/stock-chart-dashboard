#!/usr/bin/env python3
# 웹에서 바로 여는 판을 만든다: web/ 을 베끼고, 서버 대역(demo/server.js)과 공식 통계 견본을 넣고, 처음 종목과 글을 체험판에 맞춘다.
# 실행(대시보드가 켜져 있을 때, 프로젝트 폴더에서): /usr/bin/python3 -I demo/build.py <만들 폴더> [http://127.0.0.1:8930]
# 공식 통계(미국 재무부·노동통계국, 국제결제은행, OECD, 세계은행)는 켜져 있는 대시보드에서 받아 파일로 넣는다. 시세 제공처의 값은 넣지 않는다.
import json, os, re, shutil, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
OUT = os.path.abspath(sys.argv[1]); LIVE = sys.argv[2] if len(sys.argv) > 2 else "http://127.0.0.1:8930"
assert not os.path.exists(OUT), "이미 있는 폴더입니다: " + OUT
shutil.copytree(os.path.join(ROOT, "web"), OUT, ignore=shutil.ignore_patterns(".DS_Store"))
os.makedirs(os.path.join(OUT, "demo", "data")); shutil.copy(os.path.join(HERE, "server.js"), os.path.join(OUT, "demo", "server.js"))
# --snapshots 는 이미 배포된 공식 통계 파일 4개만 재사용한다. 받은 시각과 기준일을 고치지 않는다.
# 사용: demo/build.py OUT --snapshots path/to/gh-pages/demo/data
snapshot_dir = sys.argv[3] if len(sys.argv) == 4 and sys.argv[2] == "--snapshots" else None
if len(sys.argv) > 2 and sys.argv[2] == "--snapshots" and not snapshot_dir:
    raise SystemExit("--snapshots 다음에 기존 공식 통계 폴더를 지정하세요")
for name in ("macro/us", "macro/world", "macro/growth", "macro/yields"):
    fname = {"macro/yields": "yields"}.get(name, name.replace("/", "_")) + ".json"
    if snapshot_dir:
        with open(os.path.join(snapshot_dir, fname), encoding="utf-8") as f: j = json.load(f)
    else:
        j = json.load(urllib.request.urlopen("%s/api/%s" % (LIVE, name), timeout=120))
    assert isinstance(j, dict) and j.get("source") and j.get("fetchedAt") and not any(j.get(k) for k in ("error", "errors", "stale", "staleParts")), name
    with open(os.path.join(OUT, "demo", "data", fname), "w", encoding="utf-8") as f: json.dump(j, f, ensure_ascii=False, separators=(",", ":"))


def rd(p):
    with open(os.path.join(OUT, p), encoding="utf-8") as f: return f.read()


def wr(p, s):
    with open(os.path.join(OUT, p), "w", encoding="utf-8") as f: f.write(s)


def sub(p, pairs):
    s = rd(p)
    bad = [(a, s.count(a)) for a, _ in pairs if s.count(a) != 1]; assert not bad, (p, bad)
    for a, b in pairs: s = s.replace(a, b)
    wr(p, s)


REPO = "https://github.com/vetnam555-del/stock-chart-dashboard"
CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://api.binance.com https://api.bithumb.com https://api.frankfurter.dev; object-src 'none'; base-uri 'none'; form-action 'none'"
sub("index.html", [
    ('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="%s">\n<meta name="description" content="브라우저에서 바로 써 보는 주식·가상자산 차트 분석 대시보드. 가상자산은 실제 시세, 주식은 지어낸 예시 값입니다.">' % CSP),
    ('찾기: 삼성전자 차트, NVDA 백테스트"', '찾기: 비트코인 차트, ETH 백테스트"'),
    ('<header class="top">', '<p class="trial" role="note"><b>웹 체험판</b> 가상자산은 바이낸스·빗썸의 <b>실제 시세</b>입니다. 이름에 \'예시\'가 붙은 회사·지수·ETF·선물은 <b>지어낸 값</b>입니다. <a id="stock-start" href="stocks.html">실제 주식 분석</a> · <a href="csv.html">내 일봉 CSV</a></p>\n<header class="top">'),
    ('<script type="module" src="js/app.js"></script>', '<script type="module" src="demo/server.js"></script>\n<script type="module" src="js/app.js"></script>'),
])
wr("css/style.css", rd("css/style.css") + "\n/* 웹 체험판 알림 줄 */\n.trial { padding: 6px 14px; background: var(--surface-3); border-bottom: 1px solid var(--border); font-size: 12px; }\n.trial a { font-weight: 600; text-underline-offset: 2px; }\n")

s = rd("js/data/api.js"); a, b = s.index("export const DEFAULT_WATCH = ["), s.index("export const INDEXES")
WATCH = [("BTC-USD", "비트코인"), ("ETH-USD", "이더리움"), ("SOL-USD", "솔라나"), ("XRP-USD", "리플"), ("BNB-USD", "BNB"), ("DOGE-USD", "도지코인"), ("BTC-KRW", "비트코인(원화)"), ("0001U0.KS", "예시전자"), ("0002U0.KS", "예시메모리"), ("0003U0.KS", "예시자동차"), ("0004U0.KS", "예시플랫폼"), ("0005U0.KS", "예시화학"), ("0006U0.KQ", "예시바이오랩"),
         ("EXCHIP", "예시반도체"), ("EXSOFT", "예시소프트"), ("EXPHON", "예시디바이스"), ("EXNET", "예시네트웍스"), ("EXAUTO", "예시모터스"), ("EXSHOP", "예시스토어"), ("EXBIO", "예시바이오"), ("EXFOOD", "예시푸드"), ("EX01.T", "예시공업")]
s = s[:a] + "export const DEFAULT_WATCH = %s.map(([symbol, name]) => ({ symbol, name }));\n" % json.dumps([list(w) for w in WATCH], ensure_ascii=False) + s[b:]
i = s.index("export const INDEXES"); s = s[:i] + re.sub(r"\(변동성 지수\)'", "(예시)'", re.sub(r"name: '(S&P 500|나스닥|다우|코스피|코스닥|닛케이 225|항셍|상하이종합|대만 가권|금 선물|WTI 원유 선물|구리 선물)'", r"name: '\1(예시)'", s[i:]))
for x, y in [("const OFFLINE = \"대시보드 서버에 닿지 않습니다. 서버 창이 닫혔다면 폴더의 '대시보드 열기.command'를 두 번 눌러 다시 켠 뒤 이 화면을 새로 고쳐 주세요\"", "const OFFLINE = '자료를 받지 못했습니다. 인터넷 연결을 확인하고 이 화면을 새로 고쳐 주세요'"),
             ("const SP500 = ['^GSPC', 'S&P 500'];", "const SP500 = ['^GSPC', 'S&P 500(예시)'];"), ("KR: ['^KS11', '코스피']", "KR: ['^KS11', '코스피(예시)']"), ("JP: ['^N225', '닛케이 225']", "JP: ['^N225', '닛케이 225(예시)']"), ("['^KQ11', '코스닥'] : /", "['^KQ11', '코스닥(예시)'] : /")]:
    assert s.count(x) == 1, x; s = s.replace(x, y)
i = s.index("export const SECTOR_ETFS"); j = s.index("({ symbol, name })", i); s = s[:j] + "({ symbol, name: `${name}(예시)` })" + s[j + len("({ symbol, name })"):]
# 가상자산은 하루가 같은 시각에 바뀌는 같은 거래소의 값과 견준다(빗썸은 한국 시각 자정, 바이낸스는 세계시 자정). 비트코인은 지어낸 지수 대신 이더리움과 견준다
x = "if (b[0] === s) b = SP500;"; assert s.count(x) == 1
s = s.replace(x, "if (m === 'CRYPTO') { const won = /-KRW$/.test(s), q = won ? '-KRW' : '-USD', w = won ? '(원화)' : ''; b = /^BTC-/.test(s) ? [`ETH${q}`, `이더리움${w}`] : [`BTC${q}`, `비트코인${w}`]; }\n  if (b[0] === s) b = SP500;")
wr("js/data/api.js", s)
sub("js/app.js", [("okSaved ? saved.symbol : 'NVDA'", "okSaved ? saved.symbol : 'BTC-USD'"), ("(okSaved ? saved.symbol : '엔비디아')", "(okSaved ? saved.symbol : '비트코인')"),
                  ("'찾지 못했습니다. 야후 파이낸스 표기(예: 005930.KS, 7203.T, BTC-USD)를 그대로 넣고 Enter를 눌러도 됩니다.'", "'웹 체험판에 없는 종목입니다. 가상자산(비트코인, ETH …)과 예시 종목(예시전자, 예시반도체 …)만 열 수 있습니다. 실제 주식은 내려받아 쓰는 판에서 볼 수 있습니다.'"),
                  ("'시세는 거래소에 따라 15~20분 늦을 수 있습니다. '", "'가상자산은 실제 시세, 예시 종목은 지어낸 값입니다. '")])
o = rd("js/views/options.js"); k = o.index("const EXAMPLES = ["); e = o.index("\n", k); wr("js/views/options.js", o[:k] + "const EXAMPLES = [['EXCHIP', '예시반도체'], ['EXSOFT', '예시소프트'], ['EXAUTO', '예시모터스'], ['SPY', '미국 대형주 ETF(예시)']];" + o[e:])

# 웹판에서 일지에 새로 입력한 가격도 실제 거래쌍의 단위로 시작한다. 예전에 기록한 통화는 고치지 않는다.
sub("js/lib/journal.js", [("q === 'USDT' || q === 'USDC' ? 'USD' : q; }   // 1달러에 맞춘 코인은 달러로 본다", "q === 'USD' ? 'USDT' : q; }   // 웹판의 -USD 기호는 바이낸스의 USDT 거래쌍이다")])
sub("js/lib/macrostats.js", [("/-(USD|USDT|KRW)$/.test(s) ? 'UTC'", "/-KRW$/.test(s) ? 'Asia/Seoul' : /-(USD|USDT)$/.test(s) ? 'UTC'")])
# 화면에 적힌 시세 출처의 이름: 체험판은 그곳에서 받지 않는다
WORD = [(r"나스닥 (?:공개 자료|사이트)", "체험판 자료"), (r"나스닥 (?:공개 )?(?=종목 요약|요약|목록|산업 분류|시가총액|업종|표기|실적|기관|내부자|옵션)", "체험판 "), (r"나스닥(?! 종합| 100|\()", "체험판 자료"),
        (r"Yahoo Finance|Yahoo|야후 파이낸스|야후", "체험판 자료"), (r"네이버 금융|네이버", "체험판 자료"), (r"체험판 자료 재무 시계열(?:\(비공식\)|, 비공식)", "지어낸 예시 재무제표"), (r"체험판 자료 재무제표", "체험판 재무제표"), (r"재무제표\(지어낸 예시 재무제표\)", "재무제표(지어낸 예시 값)"), (r" \(비공식\)", ""),
        (r"업비트는 ", "빗썸은 "), (r"업비트와 ", "빗썸과 "), (r"업비트", "빗썸")]   # 업비트는 웹페이지의 요청을 10초에 한 번만 받아, 원화 시세를 빗썸에서 받는다
JOSA = [("체험판 자료%s " % x, "체험판 자료%s " % y) for x, y in (("이", "가"), ("은", "는"), ("과", "와"), ("을", "를"))]
# 이 판에서는 사실이 아닌 문장(늦은 시세, 비공식 주소, 출처 이름)
LINE = {
    "js/views/options.js": [("옵션 시세는 체험판 자료가 쓰는 공개 주소에서 받습니다(비공식, 15분 이상 지연). 미국 상장 주식과 ETF만 있습니다.", "이 화면의 옵션 값은 옵션 이론식에 호가 폭을 붙여 지어낸 예시입니다. 예시 미국 주식과 ETF에만 있습니다."),
                            ("시세는 늦게 오는 값입니다. 체험판 자료 안내로는 15분 이상 늦고, 장이 끝난 뒤에는 마지막 호가가 그대로 남습니다. 체험판 자료가 쓰는 공개 주소에서 받는 비공식 자료라 예고 없이 막히거나 모양이 바뀔 수 있습니다.", "지어낸 예시 옵션입니다. 옵션 이론식에 호가 폭과 거래량을 붙여 만든 값이라, 실제 시장의 값과 아무 관계가 없습니다.")],
    "js/views/orderbook.js": [("ccy: 'KRW', fee: 0.05,", "ccy: 'KRW', fee: 0.25,"), ("이 호가는 약 20분 늦은 값입니다(시세와 견줘 직접 잰 값). 더 새로운 가격은 위쪽 현재가를 보세요. 출처: 체험판 자료 호가(비공식 주소).", "지어낸 예시 호가입니다. 실제 시장의 호가가 아닙니다."), ("한국 주식은 체험판 자료의 호가 화면이 쓰는 주소(비공식)를 읽어 옵니다. 한국 주식은 매수·매도 5단계까지만 보이고, 호가가 약 20분 늦게 옵니다. 그래서 한국 주식의 모의 체결은 20분쯤 전의 호가로 계산한 것입니다.", "한국 주식은 지어낸 예시 호가를 보여 줍니다. 한국 주식은 매수·매도 5단계까지만 보입니다."),
                              ("이 계산은 약 20분 늦게 온 호가로 한 것이라 지금 주문하면 값이 다를 수 있습니다.", "이 계산은 지어낸 예시 호가로 한 것입니다."), (" 한국 주식의 호가는 받은 시각보다 약 20분 앞선 값입니다.", ""), ("한국 주식(체험판 자료)', far", "한국 주식(예시)', far"), ("['krx', '한국 주식(체험판 자료)']", "['krx', '한국 주식(예시)']"), ("은 호가가 약 20분 늦고, 체결가가", "은 체결가가")],
    "js/views/heatmap.js": [("(미국 상장 종목은 체험판 자료, 한국 종목은 체험판 자료에서 받은 값. ETF는 펀드의 규모)", "(예시 종목의 시가총액도 지어낸 값)")],
    "js/views/export.js": [("체험판 자료(비공식 공개 자료)", "웹 체험판(가상자산은 바이낸스·빗썸의 실제 시세, 예시 종목은 지어낸 값)")],
    "js/lib/report.js": [("자료: 체험판 자료, 체험판 자료, 구글 뉴스(모두 비공식 공개 자료). 시세는 거래소에 따라 15~20분 늦을 수 있고, 장중의 값은 장이 끝나기 전에 바뀝니다.", "자료: 웹 체험판. 가상자산은 바이낸스·빗썸의 실제 시세이고, 이름에 예시가 붙은 종목과 지수는 지어낸 값입니다.")],
    "js/views/macro.js": [("title: 'VIX 1년 추이', series: [{ name: 'VIX'", "title: '변동성 지수(예시) 1년 추이', series: [{ name: '변동성 지수(예시)'"), ("변동성 지수(VIX)'", "변동성 지수(예시)'"), ("지수·선물 시세는 거래소에 따라 15~20분 넘게 늦을 수 있고, 장이 닫힌 시장은 마지막 종가입니다.", "지수와 선물은 지어낸 예시 값입니다. 환율은 유럽중앙은행의 하루 한 번 기준환율, 금리는 함께 저장한 공식 통계입니다. 항목마다 자료 기준일을 확인하세요."), ("note('VIX는 S&P 500 옵션", "note('이 값은 예시 지수의 출렁임에서 지어낸 것입니다. 실제 VIX는 S&P 500 옵션"), ("name: '원유(WTI)'", "name: '원유(예시)'"), ("name: '천연가스'", "name: '천연가스(예시)'"), ("id: 'GC', name: '금'", "id: 'GC', name: '금(예시)'"), ("id: 'HG', name: '구리'", "id: 'HG', name: '구리(예시)'"), ("name: '옥수수'", "name: '옥수수(예시)'")],
    "js/lib/analysis.js": [("재무제표(지어낸 예시 값)'", "재무제표(지어낸 예시 값)'")],
}
for d, _, fs in os.walk(os.path.join(OUT, "js")):
    for f in fs:
        p = os.path.relpath(os.path.join(d, f), OUT)
        if f == "guide.js" or not (p.startswith("js/views") or p in ("js/lib/report.js", "js/lib/analysis.js", "js/lib/aiexport.js")): continue
        out = []
        for ln in rd(p).split("\n"):
            if not ln.lstrip().startswith("//"):
                for x, y in WORD: ln = re.sub(x, y, ln)
                for x, y in JOSA: ln = ln.replace(x, y)
                if p in ("js/lib/analysis.js", "js/views/macro.js", "js/views/evidence.js"): ln = re.sub(r"S&P 500(?! 옵션|\()", "S&P 500(예시)", ln).replace("VIX(변동성 지수)", "VIX(예시)").replace("'VIX 5일 변화'", "'VIX(예시) 5일 변화'")
            out.append(ln)
        wr(p, "\n".join(out))
        if p in LINE: sub(p, LINE.pop(p))
assert not LINE, LINE.keys()
# 체험판에 일부러 넣지 않은 자료는 오류 상자가 아니라 안내 글로 보여 준다
sub("js/ui/dom.js", [("export const errorBox = (err, retry) => h(", "export const errorBox = (err, retry) => /웹 체험판에 넣지 않았습니다/.test(String((err && err.message) || err)) ? note(String((err && err.message) || err)) : h(")])
sub("js/views/guide.js", [("card('지금 서버 상태', statusBox)", "card('이 탭의 자료 연결 상태', statusBox)"), ("const lines = (list) =>", "const TRIAL = '지금 보시는 것은 웹 체험판입니다. 아래 안내는 내려받아 쓰는 판을 기준으로 적은 것이라, 실제 주식 시세·뉴스·공시·경제 일정처럼 체험판에 없는 기능도 나옵니다. 체험판의 가상자산 시세는 바이낸스와 빗썸, 환율은 유럽중앙은행 기준환율, 금리와 경제 통계는 함께 저장한 공식 통계입니다. 항목마다 자료 기준일을 확인하세요.';\nconst lines = (list) =>"),
    ("'쓰는 법, 용어 풀이, 내 자료, 자료의 출처와 한계')),", "'쓰는 법, 용어 풀이, 내 자료, 자료의 출처와 한계')), note(TRIAL),")])
# 주식 첫 화면은 실명 종목만 받는다. 기존 가상자산/예시 앱과 저장 키는 그대로 유지한다.
sub("index.html", [('<b>웹 체험판</b>', '<b>가상자산·예시 작업 공간</b>')])
sub("js/app.js", [("가상자산(비트코인, ETH …)과 예시 종목(예시전자, 예시반도체 …)만 열 수 있습니다. 실제 주식은 내려받아 쓰는 판에서 볼 수 있습니다.", "여기는 가상자산·예시 작업 공간입니다. 실제 주식은 주식 검색 화면에서 엽니다."), ("웹 체험판에 이 종목의 실제 시세가 없습니다.", "가상자산·예시 화면에는 이 종목의 실제 시세가 없습니다."), ("const pick = (it) => { const view = target;", "const pick = (it) => { if (it.desk) { location.assign(stockEntryHref(it.symbol, target || 'chart')); return; } const view = target;")])
# 순수 검색 함수만 공유한다. 가격 API나 지표는 두 작업 공간 간에 연결하지 않는다.
os.replace(os.path.join(OUT, "index.html"), os.path.join(OUT, "workspace.html"))
for origin, dest in [("equity-desk.html", "index.html"), ("equity-desk.html", "stocks.html"), ("market-widget.html", "market-widget.html"), ("equity-personal.html", "personal.html")]:
    shutil.copyfile(os.path.join(HERE, origin),os.path.join(OUT, dest))
for file in ("equity-catalog.js", "equity-desk.js", "equity-routes.js", "equity-desk.css", "market-widget.js", "market-widget.css", "equity-personal.js", "equity-personal.css", "equity-provider-kr.js"):
    shutil.copyfile(os.path.join(HERE, file),os.path.join(OUT, "demo", file))
open(os.path.join(OUT, ".nojekyll"), "w").close()
print("만듦:", OUT)
