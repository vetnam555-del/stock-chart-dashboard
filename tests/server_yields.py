# 미국 재무부 만기별 수익률 읽기(server.py 의 _treasury_rows, macro_yields) 검사. 바깥에 묻지 않는다.
import os, sys, tempfile, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
import server as S
S.CACHE_DIR = tempfile.mkdtemp()
fails = []
passed = [0]


def check(name, ok):
    if ok:
        passed[0] += 1
    else:
        fails.append(name)


def entry(day, **v):
    return ('<entry><content type="application/xml"><m:properties><d:NEW_DATE m:type="Edm.DateTime">%sT00:00:00</d:NEW_DATE>%s</m:properties></content></entry>'
            % (day, "".join('<d:%s m:type="Edm.Double">%s</d:%s>' % (k, x, k) for k, x in v.items())))


def feed(*entries):
    return ('<?xml version="1.0" encoding="utf-8"?><feed xmlns:d="http://schemas.microsoft.com/ado/2007/08/dataservices" '
            'xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata" xmlns="http://www.w3.org/2005/Atom">%s</feed>' % "".join(entries)).encode()


# 2026-12-09 의 실제 값(2년 4.78, 10년 4.92). 날짜가 거꾸로 와도 순서대로 놓고, 비어 있는 만기는 None, 값이 하나도 없는 날은 버린다
rows = S._treasury_rows(feed(entry("2026-12-09", BC_2YEAR="4.78", BC_10YEAR="4.92"), entry("2026-12-08", BC_3MONTH="", BC_2YEAR="4.83", BC_10YEAR="5.01"), entry("2026-12-07")))
check("날짜 순서와 값", rows == [["2026-12-08", None, 4.83, None, 5.01, None], ["2026-12-09", None, 4.78, None, 4.92, None]])
try:
    S._treasury_rows(b"<html>"); check("깨진 응답은 오류", False)
except S.UpstreamError:
    check("깨진 응답은 오류", True)
asked, now = [], time.gmtime().tm_year


def fake(url, **kw):
    y = int(url[-4:]); asked.append(y)
    if y == now - 2:
        raise S.UpstreamError("받지 못했습니다", 502)
    return feed(entry("%d-01-04" % y, BC_2YEAR="4", BC_10YEAR="4.5"))


S.http_get = fake
r = S.macro_yields()
check("여섯 해를 하나씩 묻는다", sorted(asked) == list(range(now - 5, now + 1)))
check("한 해가 실패해도 나머지를 주고 빠진 해를 알린다", [x[0][:4] for x in r["rows"]] == [str(y) for y in range(now - 5, now + 1) if y != now - 2] and r["missingYears"] == [str(now - 2)])
asked.clear(); S.macro_yields(); check("다시 열면 실패한 해만 묻는다", set(asked) <= {now - 2})
check("허용한 출처", "home.treasury.gov" in S.ALLOWED_HOSTS)
print("결과: 통과 %d건, 실패 %d건" % (passed[0], len(fails)))
for f in fails:
    print("  실패:", f)
sys.exit(1 if fails else 0)
