#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""주식 차트 분석 대시보드 - 로컬 서버.

파이썬 표준 라이브러리만 쓴다(설치할 것이 없다).
하는 일은 두 가지다.
  1) web/ 폴더의 화면 파일을 내 컴퓨터(127.0.0.1)에서만 보여 준다.
  2) 공개 시세·재무·뉴스·옵션·통계 출처에 대신 물어보고 결과를 정리해 화면에 넘긴다.
     브라우저가 다른 사이트에 직접 물어볼 수 없어서(CORS) 서버가 대신 묻는다.

지키는 것
  - 계정, API 키, 쿠키를 쓰지 않는다. 그런 것이 필요한 주소는 부르지 않는다.
  - 브라우저인 척하지 않는다. 아래 USER_AGENT 그대로 자기 이름을 밝힌다.
  - 아래 ALLOWED_HOSTS 에 적힌 곳 말고는 어디에도 접속하지 않는다.
  - 127.0.0.1 에서만 듣는다. 같은 와이파이의 다른 기기에서는 열리지 않는다.
"""
import argparse
import collections
import csv
import datetime
import gzip
import hashlib
import html
import io
import json
import math
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import bisect
import http.client
import select
import ssl
import urllib.request
import webbrowser
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

try:
    import zoneinfo
except ImportError:        # 파이썬 3.8 이하: 지금의 시차로만 셈한다
    zoneinfo = None

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(BASE_DIR, "web")
CACHE_DIR = os.path.join(BASE_DIR, ".cache")
USER_AGENT = "StockDashboardLocal/1.0 (personal local analysis tool; python-urllib)"

ALLOWED_HOSTS = {
    "query1.finance.yahoo.com", "query2.finance.yahoo.com",
    "data.sec.gov", "efts.sec.gov",
    "fchart.stock.naver.com", "m.stock.naver.com",
    "api.stock.naver.com",  # 한국 종목의 1분봉(장 끝 15:00~15:30 을 채울 때만)
    "news.google.com",
    "api.binance.com", "api.upbit.com",
    "api.nasdaq.com",      # 미국 종목의 옵션 시세, 기관 보유, 내부자 거래, 실적 예상(나스닥 사이트가 쓰는 공개 주소)
    "api.bls.gov",         # 미국 노동통계국: 물가·고용 통계
    "stats.bis.org",       # 국제결제은행: 나라별 정책금리·물가
    "sdmx.oecd.org",       # 경제협력개발기구(OECD): 나라별 분기 성장률, 월별 실업률·산업생산·경기선행지수
    "api.worldbank.org",   # 세계은행: 나라별 연간 성장률·실업률
    "home.treasury.gov",   # 미국 재무부: 만기별 국채 수익률(하루 한 번, 공식)
}
POST_HOSTS = {"api.bls.gov"}   # 읽기 요청을 POST 로 받는 곳(여러 통계를 한 번에 묻는다). 다른 곳에는 GET 만 보낸다

SYMBOL_RE = re.compile(r"^[A-Za-z0-9.\-=^_]{1,24}$")
VALID_INTERVALS = {"1m", "2m", "5m", "15m", "30m", "60m", "90m", "1h", "1d", "5d", "1wk", "1mo", "3mo"}
INTERVAL_SEC = {"1m": 60, "2m": 120, "5m": 300, "15m": 900, "30m": 1800, "60m": 3600, "90m": 5400, "1h": 3600}
VALID_RANGES = {"1d", "5d", "7d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "10y", "ytd", "max", "60d", "730d"}


class UpstreamError(Exception):
    def __init__(self, message, status=502, detail=None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.detail = detail


# ---------------------------------------------------------------- 캐시와 요청 간격
_mem_cache = {}
_mem_lock = threading.Lock()
_host_locks = {}
_host_last = {}
_host_gap = {  # 출처에 부담을 주지 않으려고 같은 곳은 이 간격(초)보다 빨리 부르지 않는다
    "query1.finance.yahoo.com": 0.12, "query2.finance.yahoo.com": 0.12,
    "data.sec.gov": 0.25, "efts.sec.gov": 0.25,
    "fchart.stock.naver.com": 0.2, "m.stock.naver.com": 0.2, "api.stock.naver.com": 0.12,
    "news.google.com": 0.5, "api.binance.com": 0.1, "api.upbit.com": 0.15,
    "api.nasdaq.com": 0.3, "api.bls.gov": 1.0, "stats.bis.org": 0.5,
    "sdmx.oecd.org": 1.5, "api.worldbank.org": 0.5, "home.treasury.gov": 0.5,
}
_host_rest = {}         # 출처 → 이 시각까지는 묻지 않는다("요청이 많다"는 답을 받은 곳)
REST_DEFAULT, REST_MAX = 30, 600
_stats = {"upstream_calls": 0, "cache_hits": 0, "errors": 0, "started": time.time(), "by_host": {}}


def _cache_get(key):
    with _mem_lock:
        hit = _mem_cache.get(key)
        if hit and hit[0] > time.time():
            _stats["cache_hits"] += 1
            return hit[1]
    return None


def _cache_put(key, value, ttl):
    with _mem_lock:
        if len(_mem_cache) > 600:
            now = time.time()
            for k in [k for k, v in _mem_cache.items() if v[0] <= now]:
                _mem_cache.pop(k, None)
            if len(_mem_cache) > 600:
                for k in list(_mem_cache.keys())[:200]:
                    _mem_cache.pop(k, None)
        _mem_cache[key] = (time.time() + ttl, value)


def _disk_path(key):
    return os.path.join(CACHE_DIR, hashlib.sha1(key.encode("utf-8")).hexdigest() + ".json")


def _disk_get(key, ttl):
    path = _disk_path(key)
    try:
        if time.time() - os.path.getmtime(path) < ttl:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
    except (OSError, ValueError):
        pass
    return None


def _disk_left(key, ttl):
    """디스크 저장본이 앞으로 몇 초 더 유효한지(없으면 0)."""
    try:
        return max(0.0, ttl - (time.time() - os.path.getmtime(_disk_path(key))))
    except OSError:
        return 0.0


def _write_json(path, value, **kw):
    """다 적은 뒤에 이름을 바꿔 끼운다(읽는 쪽이 반쯤 적힌 파일을 보지 않게). 임시 이름은 저마다 달라야 여럿이 같은 때 적어도 섞이지 않는다."""
    tmp = "%s.%d.%d.tmp" % (path, os.getpid(), threading.get_ident())
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(value, f, ensure_ascii=False, **kw)
        os.replace(tmp, path)
        return True
    except OSError:
        try:
            os.remove(tmp)
        except OSError:
            pass
        return False


def _disk_put(key, value):
    _write_json(_disk_path(key), value)


def _disk_clean(now=None):
    """켜질 때 한 번: 적다 만 임시 파일(한 시간 지난 것)과 400일 넘게 바뀌지 않은 저장본을 지운다. 지운 수를 돌려준다."""
    now, gone = now or time.time(), 0
    try:
        names = os.listdir(CACHE_DIR)
    except OSError:
        return 0
    for name in names:
        if not re.fullmatch(r"[0-9a-f]{40}\.json(\..*tmp)?", name):   # 이 프로그램이 만든 이름만 건드린다
            continue
        path = os.path.join(CACHE_DIR, name)
        try:
            if now - os.path.getmtime(path) > (3600 if name.endswith("tmp") else 400 * 86400):
                os.remove(path)
                gone += 1
        except OSError:
            pass
    return gone


_pool = {}
_pool_lock = threading.Lock()
_recent = collections.deque(maxlen=120)   # 최근 바깥 요청 기록(어디에, 얼마나 걸렸나)
_ssl_ctx = ssl.create_default_context()


POOL_IDLE_MAX = 40.0   # 이보다 오래 쉰 연결은 다시 쓰지 않는다(네이버는 58초 쉰 연결을 끊었다)
POOL_IDLE_BY_HOST = {"query1.finance.yahoo.com": 100.0, "query2.finance.yahoo.com": 100.0}  # 재 보니 75초 쉰 뒤에도 살아 있었다
REUSE_TIMEOUT = 8.0    # 다시 쓰는 연결이 이 시간 안에 답이 없으면 새 연결로 한 번 더 한다


def _conn_alive(conn):
    """쉬는 동안 저쪽에서 끊었는지 본다(끊겼으면 읽을 것이 생긴다)."""
    try:
        readable, _, _ = select.select([conn.sock], [], [], 0)
        return not readable
    except Exception:
        return False


def _conn_take(host, timeout):
    """쉬고 있는 연결이 있으면 다시 쓴다(연결을 새로 맺는 데 시간이 많이 든다)."""
    now = time.time()
    with _pool_lock:
        idle = _pool.get(host) or []
        while idle:
            conn, since = idle.pop()
            if now - since <= POOL_IDLE_BY_HOST.get(host, POOL_IDLE_MAX) and conn.sock is not None and _conn_alive(conn):
                conn.timeout = min(timeout, REUSE_TIMEOUT)
                conn.sock.settimeout(conn.timeout)
                return conn, True, now - since
            try:
                conn.close()
            except Exception:
                pass
    return http.client.HTTPSConnection(host, timeout=timeout, context=_ssl_ctx), False, 0.0


def _conn_give(host, conn):
    with _pool_lock:
        idle = _pool.setdefault(host, [])
        if len(idle) < 8:
            idle.append((conn, time.time()))
            return
    conn.close()


def prewarm(hosts=(("query1.finance.yahoo.com", 5),)):
    """켜질 때 연결 몇 개를 미리 맺어 둔다. 첫 화면에서 요청이 한꺼번에 몰릴 때 기다리는 시간을 줄인다."""
    def one(host):
        try:
            c = http.client.HTTPSConnection(host, timeout=12, context=_ssl_ctx)
            c.connect()
            _conn_give(host, c)
        except Exception:
            pass
    for host, n in hosts:
        if host in ALLOWED_HOSTS:
            for _ in range(n):
                threading.Thread(target=one, args=(host,), daemon=True).start()


def _fetch_once(host, path, timeout, accept, method="GET", body=None, ctype=None):
    """한 번 요청한다. (상태, 본문, 헤더)를 돌려준다. 재사용한 연결이 끊겨 있으면 새 연결로 한 번 더 한다."""
    for fresh_try in (False, True):
        conn, reused, idle = _conn_take(host, timeout)
        if fresh_try and reused:
            conn.close()
            conn, reused, idle = http.client.HTTPSConnection(host, timeout=timeout, context=_ssl_ctx), False, 0.0
        t0 = time.time()
        note = {"at": int(t0), "host": host, "reused": reused, "idleSec": round(idle, 1), "retry": fresh_try}
        try:
            hdrs = {"User-Agent": USER_AGENT, "Accept": accept, "Accept-Encoding": "gzip", "Connection": "keep-alive"}
            if body is not None:
                hdrs["Content-Type"] = ctype or "application/json"
            conn.request(method, path, body=body, headers=hdrs)
            resp = conn.getresponse()
            data = resp.read()
            headers = resp.headers
            if resp.will_close:
                conn.close()
            else:
                _conn_give(host, conn)
            if headers.get("Content-Encoding") == "gzip":
                data = gzip.decompress(data)
            note.update(ms=int((time.time() - t0) * 1000), status=resp.status)
            _recent.append(note)
            return resp.status, data, headers
        except (http.client.HTTPException, OSError) as e:
            conn.close()
            note.update(ms=int((time.time() - t0) * 1000), status=None, error=e.__class__.__name__)
            _recent.append(note)
            if not reused:
                raise
    raise OSError("connection failed")


def http_get(url, timeout=25, retries=1, accept="application/json", method="GET", body=None, ctype=None):
    """허용된 출처에만 읽기 요청을 보낸다. 바이트를 돌려준다. POST 는 POST_HOSTS 에 적힌 곳에만 보낸다."""
    parts = urllib.parse.urlsplit(url)
    host = parts.hostname or ""
    if parts.scheme != "https" or host not in ALLOWED_HOSTS:
        raise UpstreamError("허용되지 않은 주소입니다: %s" % host, 400)
    if method != "GET" and (method != "POST" or host not in POST_HOSTS):
        raise UpstreamError("이 주소에는 읽기 요청만 보냅니다: %s" % host, 400)
    lock = _host_locks.setdefault(host, threading.Lock())
    rest = _host_rest.get(host, 0) - time.time()
    if rest > 0:
        raise UpstreamError("출처가 요청이 많다고 해서 잠시 쉬고 있습니다 (%s, %d초 뒤 다시 물음)" % (host, int(rest) + 1), 502,
                            {"upstream_status": 429, "host": host, "restSec": int(rest) + 1})
    last_err = None
    for attempt in range(retries + 1):
        with lock:
            wait = _host_gap.get(host, 0.2) - (time.time() - _host_last.get(host, 0))
            if wait > 0:
                time.sleep(wait)
            _host_last[host] = time.time()
        _stats["upstream_calls"] += 1
        _stats["by_host"][host] = _stats["by_host"].get(host, 0) + 1
        try:
            h, path = host, (parts.path or "/") + ("?" + parts.query if parts.query else "")
            status, data, headers = None, b"", None
            for _hop in range(4):  # 같은 허용 목록 안에서만 다른 주소로 옮겨 간다
                status, data, headers = _fetch_once(h, path, timeout, accept, method, body, ctype)
                if status not in (301, 302, 303, 307, 308):
                    break
                nxt = urllib.parse.urlsplit(urllib.parse.urljoin("https://%s%s" % (h, path), headers.get("Location") or ""))
                if nxt.scheme != "https" or (nxt.hostname or "") not in ALLOWED_HOSTS:
                    raise UpstreamError("허용되지 않은 주소로 넘기려 해서 멈췄습니다: %s" % (nxt.hostname or ""), 502)
                h, path = nxt.hostname, (nxt.path or "/") + ("?" + nxt.query if nxt.query else "")
            if 200 <= status < 300:
                return data
            last_err = UpstreamError("출처가 %d 응답을 돌려줬습니다 (%s)" % (status, host), 502,
                                     {"upstream_status": status, "host": host,
                                      "body": data[:400].decode("utf-8", "replace")})
            if status in (418, 429):      # 요청이 많다는 답. 곧바로 다시 물으면 더 오래 막힌다
                _rest_host(host, headers)
                break
            if status in (400, 401, 403, 404, 422):
                break
        except UpstreamError as e:
            last_err = e
            break
        except Exception as e:  # 시간 초과, 연결 끊김 등
            last_err = UpstreamError("출처에 연결하지 못했습니다 (%s): %s" % (host, e.__class__.__name__), 504,
                                     {"host": host, "reason": str(e)[:200]})
        if attempt < retries:
            time.sleep(0.6 * (attempt + 1))
    _stats["errors"] += 1
    raise last_err


def _rest_host(host, headers):
    """출처가 알려 준 시간(Retry-After, 초)만큼, 없으면 30초 동안 그 출처에 묻지 않는다."""
    try:
        sec = float((headers.get("Retry-After") if headers else None) or REST_DEFAULT)
    except ValueError:
        sec = REST_DEFAULT
    _host_rest[host] = time.time() + max(REST_DEFAULT, min(REST_MAX, sec))


def get_json(url, **kw):
    raw = http_get(url, **kw)
    try:
        return json.loads(raw.decode("utf-8"))
    except ValueError:
        raise UpstreamError("출처 응답을 읽지 못했습니다", 502, {"sample": raw[:200].decode("utf-8", "replace")})


_inflight = {}
# 받지 못한 일도 잠깐 기억한다. 같은 요청이 몰리거나 화면이 몇 초마다 다시 물을 때 실패한 출처를 거듭 부르지 않게 한다.
# 찾지 못함(404)과 "요청이 많다"(429)는 30초, 출처 쪽 고장·시간 초과는 5초. 기다리던 다른 요청도 같은 실패를 받는다.
_err_cache = {}
ERR_TTL = {404: 30, 429: 30}
ERR_TTL_DEFAULT = 5


def _err_get(key):
    with _mem_lock:
        hit = _err_cache.get(key)
        if not hit:
            return None
        if hit[0] <= time.time():
            _err_cache.pop(key, None)
            return None
        left, e = hit[0] - time.time(), hit[1]
    detail = dict(e.detail) if isinstance(e.detail, dict) else ({"detail": e.detail} if e.detail is not None else {})
    detail["repeatedFailure"] = "조금 전 같은 요청이 실패해 출처에 다시 묻지 않았습니다(%.0f초 뒤 다시 물음)" % max(1, left)
    return UpstreamError(e.message, e.status, detail)


def _err_put(key, e):
    if not isinstance(e, UpstreamError) or e.status == 400:   # 입력이 잘못된 것은 출처와 상관없으므로 기억하지 않는다
        return
    with _mem_lock:
        if len(_err_cache) > 300:
            now = time.time()
            for k in [k for k, v in _err_cache.items() if v[0] <= now]:
                _err_cache.pop(k, None)
        up = e.detail.get("upstream_status") if isinstance(e.detail, dict) else None   # 출처의 답 번호는 여기에 있다(화면에는 502 로 준다)
        _err_cache[key] = (time.time() + (ERR_TTL.get(e.status) or ERR_TTL.get(up) or ERR_TTL_DEFAULT), e)


WAIT_SEC = 75          # 다른 요청이 같은 것을 받고 있으면 이만큼까지 기다린다
PARTIAL_TTL = 45       # 일부만 받은 자료는 이만큼만 두고 다시 받는다(디스크에는 적지 않는다)


def cached(key, ttl, producer, disk_ttl=None, ttl_of=None, complete=None):
    """캐시에 있으면 그것을, 없으면 producer() 로 만든다. 같은 키를 누가 만들고 있으면 끝날 때까지 기다렸다가 같이 쓴다.
    complete(값)이 거짓이면(일부를 받지 못한 자료) 잠깐만 두고 디스크에는 적지 않는다."""
    until = time.time() + WAIT_SEC
    while True:
        hit = _cache_get(key)
        if hit is not None:
            return hit
        err = _err_get(key)
        if err is not None:
            raise err
        with _mem_lock:
            ev = _inflight.get(key)
            if ev is None:
                ev = _inflight[key] = threading.Event()
                break                                   # 이 요청이 받아 온다
        left = until - time.time()
        if left <= 0 or not ev.wait(left):              # 기다리다 지친 요청들이 저마다 새로 받기 시작하지 않게 한다
            raise UpstreamError("출처의 답이 늦어지고 있습니다. 잠시 뒤 다시 시도해 주세요", 504)
    try:
        if disk_ttl:
            d = _disk_get(key, disk_ttl)
            if d is not None and (complete is None or complete(d)):
                # 메모리에 다시 올릴 때는 디스크 저장본의 남은 수명을 넘기지 않는다(그래야 값의 나이가 disk_ttl 을 넘지 않는다)
                _cache_put(key, d, max(1, min(ttl, _disk_left(key, disk_ttl))))
                return d
        try:
            value = producer()
        except UpstreamError as e:
            _err_put(key, e)
            raise
        except Exception as e:      # 응답 모양이 달라져 읽다가 난 오류도 '받지 못함'으로 다룬다(그래야 예전 저장본으로 넘어가고 잠깐 기억한다)
            e2 = UpstreamError("출처의 답을 읽지 못했습니다 (%s)" % e.__class__.__name__, 502, {"reason": str(e)[:200]})
            _err_put(key, e2)
            raise e2 from e
        with _mem_lock:
            _err_cache.pop(key, None)
        whole = complete is None or complete(value)
        _cache_put(key, value, (ttl_of(value) if ttl_of else ttl) if whole else min(ttl, PARTIAL_TTL))
        if disk_ttl and whole:
            _disk_put(key, value)
        return value
    finally:
        with _mem_lock:
            _inflight.pop(key, None)
        ev.set()


def check_symbol(sym):
    sym = (sym or "").strip()
    if not SYMBOL_RE.match(sym):
        raise UpstreamError("종목 기호 형식이 올바르지 않습니다", 400)
    return sym


# ---------------------------------------------------------------- 야후 파이낸스: 시세
# 쉬는 날 없이 거래되는 가상자산의 쌍(web/js/data/api.js 의 marketOf 와 같은 목록). 버크셔(BRK-B)나 우선주(BAC-PL)와는 겹치지 않는다
CRYPTO_RE = re.compile(r"^[A-Z0-9]+-(USD|KRW|USDT|USDC|EUR|GBP|JPY|CNY|INR|CAD|AUD|BTC|ETH)$")


def _clean_num(x):
    if x is None:
        return None
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    if f != f or f in (float("inf"), float("-inf")):
        return None
    return f


DAILY_SPAN_DAYS = {"1mo": 31, "3mo": 92, "6mo": 183, "1y": 366, "2y": 731}


def _pos(x):
    x = _clean_num(x)
    return x if x is not None and x > 0 else None


# 한국 종목코드는 여섯 자리다. 새로 상장한 ETF(0193W0)와 일부 우선주(00088K)는 뒤 두 자리에 글자가 들어간다.
KR_CODE = r"\d{4}[0-9A-Z]{2}"
_KR_RE = re.compile(r"(%s)\.(KS|KQ)" % KR_CODE)


def _may_be_negative(symbol):
    """0 이하인 값이 진짜로 나오는 것: 선물(원유 2020-04-20 의 -37.63)과 금리 지수(^IRX 2020년 3월의 -0.1). 주식·환율·가상자산은 아니다."""
    return symbol.endswith("=F") or symbol.startswith("^")


def _price_row(o, h, l, c, signed=False):
    """한 줄의 시가·고가·저가·종가에서 0 이하인 칸을 다듬는다. (네 값, 채운 칸의 글자)를 돌려준다. 빈 칸이 있거나 종가가 0 이하면 None(버린다).
    실제로 온 것(2026-12-10): 장이 끝난 뒤 한국 주봉·월봉의 마지막 줄 [0, 0, 0, 182400], 거래정지 종목의 [0, 498, 498, 498], 1984년 AT&T 월봉의 시가 0.
    그대로 두면 0원에 사고파는 거래가 생기고 차트가 0까지 늘어난다.
    signed(선물·금리 지수)이면 앞뒤가 맞는 줄(저가 ≤ 시가·종가 ≤ 고가, 넷이 다 0 은 아님)은 0 이하라도 진짜 값으로 보고 그대로 둔다."""
    if None in (o, h, l, c):
        return None
    if signed and l <= min(o, c) and h >= max(o, c) and any((o, h, l, c)):
        return (o, h, l, c), ""
    if c <= 0:
        return None
    cells = "".join(k for k, x in (("o", o), ("h", h), ("l", l)) if x <= 0)
    if cells:
        real = [x for x in (o, h, l, c) if x > 0]
        o, h, l = o if o > 0 else c, h if h > 0 else max(real), l if l > 0 else min(real)
    return (o, h, l, c), cells


def _chart_rows(ts, quote, adj, daily=False, signed=False):
    """차트 답의 칸마다 배열을 쓸 수 있는 봉으로 바꾼다. 0 이하인 값은 어떤 봉 간격에서도 내보내지 않는다(signed 만 예외).
    daily 이면 값이 모자란 마지막 줄은 싣지 않고 tail 로 넘긴다(부른 쪽이 더 나은 값으로 채운다)."""
    n = len(ts)
    col = lambda k: quote.get(k) or [None] * n
    cols, vols = [col(k) for k in ("open", "high", "low", "close")], col("volume")
    out, a, kept, patched, dropped, tail = {k: [] for k in ("t", "o", "h", "l", "c", "v")}, [], [], {}, 0, None
    for i, t in enumerate(ts):
        got = _price_row(*(_clean_num(x[i]) for x in cols), signed=signed)
        if got is None:
            dropped += 1
            continue
        (o, h, l, c), cells = got
        row = (int(t), o, h, l, c, max(0.0, _clean_num(vols[i]) or 0.0))
        if cells and daily and i == n - 1:
            tail, dropped = row, dropped + 1
            continue
        if cells:
            patched[int(t)] = cells
        for k, x in zip(("t", "o", "h", "l", "c", "v"), row):
            out[k].append(x)
        kept.append(i)
        a.append(_pos(adj[i]) if adj and i < len(adj) else None)
    if adj and signed:      # 선물과 지수에는 배당이 없어 수정 종가가 종가와 같다
        a = list(out["c"])
    elif adj:    # 수정 종가가 비었거나 0 이하면 바로 뒤 봉의 비율을 이어 쓴다(그냥 종가를 넣으면 그 봉만 값이 튄다)
        ratio = 1.0
        for i in range(len(a) - 1, -1, -1):
            if a[i] is None:
                a[i] = out["c"][i] * ratio
            ratio = a[i] / out["c"][i]
    return out, (a if adj else None), kept, patched, dropped, tail


DAY_FACTS_WAIT = 4.0      # 분봉과 견줄 일봉을 기다리는 시간(초)


def _quiet(fn, *args):
    """곁들이는 자료를 받는다. 받지 못하면 None."""
    try:
        return fn(*args)
    except Exception:
        return None


# ---------------------------------------------------------------- 분봉 하나에 하루치 거래량이 들어온 것
# Yahoo 의 분봉은 가끔 봉 하나가 그때까지의 하루 누적 거래량을 달고 온다(2026-12-09 삼성전자 14:34 의 8,275,084주. 앞 봉들의 합이 8,246,084주).
# 답마다 있다가 없다가 하므로 다른 주소로 한 번 더 받아 보고, 그래도 그대로면 이웃 봉의 중앙값으로 바꾼다.
# 1~15분봉만 본다: 60분봉에서는 유럽의 만기일 낮 단일가(SAP 2026-09-18)처럼 진짜로 큰 봉이 같은 모양이 된다.
SPIKE_STEPS = ("1m", "2m", "5m", "15m")


def _running_totals(v):
    """하루 안에 누적 거래량이 여러 번 섞인 것: {자리: 이웃 봉의 중앙값}. 보통 봉의 8배가 넘는 봉이 셋 이상이고, 저마다 앞의 보통 봉을 모두 더한 것보다 크며,
    두 봉의 차이가 그 사이 보통 봉들의 합과 맞아야 한다(거래가 뜸한 종목의 큰 거래나 마감 단일가는 이 셈이 맞지 않는다).
    장 전 거래가 섞인 아침의 누적값은 앞 봉 합의 1.25배가 넘어 하나씩 보면 놓치고, 놓친 것이 합에 들어가 그 뒤의 것까지 놓친다(2026-12-01 엔비디아 1분봉: 하루 합이 맞는 값의 6.4배)."""
    live = sorted(x for x in v if x > 0)
    if len(live) < 12:
        return {}
    base = live[len(live) // 2]
    top = [k for k in range(2, len(v)) if v[k] > 8 * base]
    if len(top) < 3:
        return {}
    for a, b in zip(top, top[1:]):
        mid = sum(v[a + 1:b])
        if not 0.9 * mid <= v[b] - v[a] <= 1.25 * mid + 6 * base:
            return {}
    skip, total, out = set(top), 0.0, {}
    for k in range(len(v)):
        if k not in skip:
            total += v[k]
            continue
        if v[k] < 0.97 * total:
            return {}
        near = sorted(v[x] for x in range(max(0, k - 8), min(len(v), k + 9)) if x not in skip and v[x] > 0)
        out[k] = near[len(near) // 2] if near else base
    return out


def _volume_spikes(out, off, big=8):
    """누적 거래량이 잘못 들어온 봉을 찾는다: {봉 번호: 이웃 봉의 중앙값}. 그날 앞 봉들의 합과 거의 같고(미국은 장 전 거래가 섞여 조금 크다) 이웃의 big 배를 넘는 것."""
    t, bad, i, n = out["t"], {}, 0, len(out["t"])
    while i < n:
        j, day = i, (t[i] + off) // 86400
        while j < n and (t[j] + off) // 86400 == day:
            j += 1
        v, total = list(out["v"][i:j]), 0.0
        for k, mid in _running_totals(v).items():
            bad[i + k] = v[k] = mid
        for k in range(len(v)):
            if k >= 2 and total > 0 and 0.97 < v[k] / total < 1.25:
                near = sorted(x for x in v[max(0, k - 6):k] + v[k + 1:k + 7] if x > 0)
                mid = near[len(near) // 2] if near else 0
                if len(near) >= 4 and v[k] > big * mid:
                    bad[i + k] = v[k] = mid
            total += v[k]
        i = j
    return bad


def _fix_volumes(out, path, off):
    """잘못 들어온 누적 거래량을 고친다(out 의 거래량을 바꾼다). 고친 봉의 시각을 돌려준다."""
    bad = _volume_spikes(out, off)
    if not bad:
        return []
    try:
        r = get_json("https://query2.finance.yahoo.com" + path, timeout=10, retries=0)["chart"]["result"][0]
        again = _chart_rows(r.get("timestamp") or [], r["indicators"]["quote"][0], None)[0]
        wrong = _volume_spikes(again, off)
        other = {t: v for i, (t, v) in enumerate(zip(again["t"], again["v"])) if i not in wrong}
    except Exception:
        other = {}
    fixed = []
    for i, mid in bad.items():
        v = other.get(out["t"][i])
        # 다른 답에서도 같은 크기면 진짜 큰 거래일 수 있다. 이웃의 20배가 넘을 때만 중앙값으로 바꾼다
        if v is None or v > out["v"][i] / 2:
            v = mid if out["v"][i] > 20 * mid else None
        if v is not None:
            out["v"][i] = v
            fixed.append(out["t"][i])
            # 바로 앞 봉은 거래량이 0 으로 비어 오는 일이 많다
            if i and not out["v"][i - 1] and other.get(out["t"][i - 1]):
                out["v"][i - 1] = other[out["t"][i - 1]]
    return fixed


# ---------------------------------------------------------------- 분봉을 일봉과 견주기
# 누적 거래량이 섞인 봉을 모양만으로 모두 가려낼 방법은 찾지 못했다(2026-12-11 에 받아 둔 5,012일로 재 봄). 그래서 날마다 일봉과 견줘
#  - 고쳤더니 하루 합이 일봉에서 더 멀어진 날은 진짜 큰 거래였던 것이므로 되돌리고(0035.HK 의 5분봉 닷새, RELIANCE.NS 2026-09-18 15:15),
#  - 합이 일봉의 1.1배를 넘는 날은 유난히 큰 봉부터 일봉에 맞을 때까지 고치고(_trim_to_day),
#  - 그래도 합이 일봉의 1.2배가 넘는 날(volumeOff)과 첫 봉의 시가가 일봉과 다른 날(openOff)을 화면에 알린다.
def _day_facts(symbol, day):
    """{현지 날짜 번호: [일봉 시가, 일봉 거래량]}. day: 분봉에 담긴 마지막 날. 새 날이 시작되면 새로 받는다."""
    def produce():
        d = _yahoo_chart_raw(symbol, "1d", "5y")
        off = _clean_num((d.get("meta") or {}).get("gmtoffset")) or 0
        return {int(t + off) // 86400: [o, v] for t, o, v in zip(d["t"], d["o"], d["v"])}
    return cached("dayfacts|%s|%s" % (symbol, day), 1800, produce, ttl_of=lambda v: 1800 if day in v else 120)


def _undo_spikes(out, before, fixed, facts, off):
    """고치기 전의 합이 그날 일봉 거래량에 맞는 값에 더 가까운 날은 고치기 전으로 되돌린다. before: 고치기 전의 거래량. 남은 고친 봉의 시각을 돌려준다."""
    days = {}
    for i, t in enumerate(out["t"]):
        days.setdefault(int(t + off) // 86400, []).append(i)
    back, touched = set(), {int(t + off) // 86400 for t in fixed}
    # 분봉의 합은 본래 일봉보다 적다(마감 단일가와 장외 거래가 빠져 도요타는 절반쯤). 손대지 않은 날들의 비율을 자로 쓴다
    usual = sorted(x for x in (sum(before[i] for i in ix) / facts[d][1] for d, ix in days.items() if d not in touched and d in facts and facts[d][1]) if x > 0)
    usual = usual[len(usual) // 2] if len(usual) >= 3 else 1.0
    for d in touched:
        full, was, now = ((facts.get(d) or [0, 0])[1] or 0) * usual, sum(before[i] for i in days[d]), sum(out["v"][i] for i in days[d])
        if full and was and now and abs(math.log(was / full)) < abs(math.log(now / full)):
            back.add(d)
            for i in days[d]:
                out["v"][i] = before[i]
    return [t for t in fixed if int(t + off) // 86400 not in back]


def _trim_to_day(out, facts, off):
    """분봉의 합이 일봉보다 클 수는 없다. 1.1배를 넘는 날은 어느 봉인가에 누적 거래량이 들어 있다. 보통 봉(그날 봉을 작은 것부터 세어 넷째 중 하나 자리)의 6배가 넘는 봉을 큰 것부터 이웃의 중앙값으로 바꾸고,
    합이 일봉 안으로 들어오면 멈춘다. 바꾼 봉의 시각을 돌려준다. 그래도 남으면 _day_check 가 알린다.
    2026-12-10 장중 엔비디아 15분봉: 12봉의 합이 일봉의 7배였고 여섯 봉이 하나에 5,750만~2억 3,000만 주였다.
    2026-12-11 에 섞인 채로 받아 둔 답(엔비디아·애플의 15분봉과 1분봉)을 다시 받은 멀쩡한 값과 견줬다: 틀린 봉 56개 가운데 49개를 고쳤고 멀쩡한 봉은 하나도 건드리지 않았다."""
    fixed, v = [], out["v"]
    for i, n in _day_firsts(out, off):
        full, idx = (facts.get(int(out["t"][i] + off) // 86400) or [0, 0])[1], range(i, i + n)
        total, live = sum(v[k] for k in idx), sorted(v[k] for k in idx if v[k] > 0)
        if not full or total <= 1.1 * full or len(live) < 5:
            continue
        base = live[len(live) // 4]
        odd = [k for k in idx if v[k] > 6 * base]
        for k in sorted(odd, key=lambda x: -v[x]):
            if total <= full:
                break
            near = sorted(v[x] for x in range(max(i, k - 6), min(i + n, k + 7)) if x not in odd and v[x] > 0)
            mid = near[len(near) // 2] if near else base
            total += mid - v[k]
            v[k] = mid
            fixed.append(out["t"][k])
    return fixed


def _day_check(out, facts, off, opens):
    """{of: 견준 날 수, openOff: [첫 봉의 시가가 일봉 시가와 0.1% 넘게 다른 날의 첫 봉 시각], volumeOff: [하루 합이 일봉의 1.2배가 넘는 날의 첫 봉 시각]}.
    opens: 장을 여는 때(하루 가운데 초). 장 중간부터 잘려 온 날의 첫 봉은 시가를 견주지 않는다."""
    got = {"of": 0, "openOff": [], "volumeOff": []}
    for i, n in _day_firsts(out, off):
        t = out["t"][i]
        o, v = facts.get(int(t + off) // 86400) or (None, None)
        if not o:
            continue
        got["of"] += 1
        if (t + off) % 86400 < opens + 900 and abs(out["o"][i] / o - 1) > 0.001:
            got["openOff"].append(t)
        if v and sum(out["v"][i:i + n]) > 1.2 * v:
            got["volumeOff"].append(t)
    return got


def _repair_last_bar(symbol, interval, ts, quote, meta, out, adj_out):
    """마지막 거래일의 봉이 비어서 올 때가 있다(한국·일본 종목에서 종가가 빈 채로 온다).
    그때는 머리 정보의 현재가로 종가를 채우고, 한국 종목의 시가·고가·저가·거래량은 네이버 일봉에서 가져온다.
    네이버 일봉의 '종가'는 쓰지 않는다. 직접 견줘 보니 정규장 종가와 다른 날이 많았다(시간외 거래 뒤 값으로 보인다).
    Yahoo 일봉 종가는 다음 날 등락의 기준가와 맞고, TradingView 의 이동평균(10~100일)과 원 단위까지 같았다.
    채웠으면 방법('naver' 또는 'meta')을, 손대지 않았으면 None 을 돌려준다."""
    if interval not in ("1d", "1wk", "1mo") or not ts:
        return None
    last = int(ts[-1])
    if out["t"] and out["t"][-1] == last:
        return None
    price = _pos(meta.get("regularMarketPrice"))
    mkt_time = meta.get("regularMarketTime") or 0
    if price is None or mkt_time < last:
        return None
    i = len(ts) - 1
    raw = {k: _pos((quote.get(k) or [None] * len(ts))[i]) for k in ("open", "high", "low", "volume")}
    o, h, l, v, how = raw["open"], raw["high"], raw["low"], raw["volume"], "meta"
    m = _KR_RE.fullmatch(symbol)
    if m and interval == "1d" and (o is None or h is None or l is None):
        try:
            off = meta.get("gmtoffset") or 0
            day = time.strftime("%Y%m%d", time.gmtime(last + off))
            start = time.strftime("%Y%m%d", time.gmtime(last + off - 6 * 86400))
            row = next((x for x in naver_daily(m.group(1), start, day)["rows"] if x["date"] == day), None)
            if row and not row["noTrade"]:
                o, h, l, v, how = row["o"], row["h"], row["l"], row["v"], "naver"
                # 네이버 일봉의 고가·저가에는 15:30 뒤의 시간외 거래도 들어간다(2026-09-14 뒤로 종목에 따라 59일 중 6~20일이 정규장보다 넓었다).
                # 장이 끝난 뒤에는 머리 정보의 정규장 고가·저가가 있으면 그것만 쓴다
                top, low, now = _pos(meta.get("regularMarketDayHigh")), _pos(meta.get("regularMarketDayLow")), time.time()
                if top and low and (_kr_day(now) != day or _kr_minute(now) >= 930 + _kr_late(last)):
                    h, l = top, low
        except Exception:
            pass
    if o is None:
        o = price
    cands = [x for x in (h, _pos(meta.get("regularMarketDayHigh")), o, price) if x is not None]
    lows = [x for x in (l, _pos(meta.get("regularMarketDayLow")), o, price) if x is not None]
    if v is None:
        v = _pos(meta.get("regularMarketVolume")) or 0.0
    out["t"].append(last); out["o"].append(o); out["h"].append(max(cands)); out["l"].append(min(lows))
    out["c"].append(price); out["v"].append(v)
    if adj_out is not None:
        adj_out.append(price)
    return how


# ---------------------------------------------------------------- 주봉·월봉의 마지막 봉
# Yahoo 는 진행 중인 주(달·분기)를 두 줄로 나눠 준다: 어제까지의 봉(그 주 월요일 0시 시각) 하나와, 오늘 하루치만 담은 줄(마지막 거래 시각) 하나.
# 2026-12-09 에 11개 종목(한국·미국·일본·영국·독일·지수·환율·금 선물·비트코인)의 주봉·월봉·분기봉을 받아 보니 모두 그랬다. 장이 닫힌 뒤에도 그대로다.
# 그대로 쓰면 이번 주 봉이 둘이 되어 마지막 봉의 등락·거래량과 이동평균·RSI 가 모두 틀린다. 그래서 하나로 합친다.
_PERIOD_MONTHS = {"1mo": 1, "3mo": 3}


def _zone(meta):
    try:
        return zoneinfo.ZoneInfo(meta.get("exchangeTimezoneName") or "")
    except Exception:
        return None


def _local_time(t, meta):
    """거래소 현지 시각. 시간대 자료가 없으면 지금의 시차로 셈한다(서머타임이 다른 날은 한 시간 어긋날 수 있다)."""
    z = _zone(meta)
    if z:
        return datetime.datetime.fromtimestamp(t, z)
    return datetime.datetime.utcfromtimestamp(t + (_clean_num(meta.get("gmtoffset")) or 0))


def _same_period(interval, start, day):
    """start 에 시작한 주(달·분기) 안에 day 가 들어가는지(둘 다 현지 날짜)."""
    if interval == "1wk":
        return 0 <= (day - start).days < 7
    return 0 <= (day.year - start.year) * 12 + day.month - start.month < _PERIOD_MONTHS[interval]


KR_VOL_WAIT = 1.5      # 네이버 일봉의 거래량을 기다리는 시간(초)


def _kr_day_volume(symbol, interval, meta, out):
    """장이 끝난 뒤 오늘 봉의 거래량을 네이버 일봉의 값으로 바꾼다. 바꿨으면 True, 네이버의 답을 받지 못했으면 None(곧 다시 받아 본다).
    Yahoo 는 장이 끝난 날 밤까지 마감 동시호가의 거래량을 두 번 더한 값을 준다(2026-12-10 삼성전자 36,290,680, 맞는 값 25,017,912). 다음 거래일이면 고쳐진다:
    다섯 종목의 지난 네 거래일 20개는 네이버와 모두 똑같았다. 주봉·월봉은 오늘 몫을 담은 줄을 합치기 전에 고친다."""
    m = _KR_RE.fullmatch(symbol)
    if not m or not out["t"] or not out["v"][-1] or interval not in ("1d", "1wk", "1mo", "3mo"):
        return False
    t, now = out["t"][-1], time.time()
    traded = _clean_num(meta.get("regularMarketTime")) or 0
    if interval != "1d" and t != traded:                         # 오늘 하루치만 담은 줄이 아니다
        return False
    day = _kr_day(t)
    if day != _kr_day(traded) or (_kr_day(now) == day and _kr_minute(now) < 930 + _kr_late(t)):
        return False
    settled = _kr_day(now) != day or _kr_minute(now) >= 1200      # 거래소 밖 시장(넥스트레이드)의 거래가 20:00 에 끝나면 더 바뀌지 않는다
    box = {}

    def produce():
        try:
            row = next((x for x in _naver_rows(m.group(1), day, day, timeout=6, retries=0) if x["date"] == day), None)
        except Exception:
            return {"v": 0, "lost": True}
        return {"v": row["v"] if row and not row["noTrade"] else 0}

    def job():
        try:
            box.update(cached("krvol|%s|%s" % (m.group(1), day), 6 * 3600, produce, ttl_of=lambda x: 6 * 3600 if settled and x["v"] else 300))
        except Exception:
            box["lost"] = True
    # 네이버가 답하지 않아도 차트를 오래 붙잡지 않는다. 늦게 온 값은 담아 두었다가 다음 번에 쓴다
    th = threading.Thread(target=job, daemon=True)
    th.start()
    th.join(KR_VOL_WAIT)
    v = box.get("v")
    if v is None or box.get("lost"):
        return None
    if not v or v == out["v"][-1]:
        return False
    out["v"][-1] = v
    return True


def _merge_live_row(interval, meta, out, adj_out):
    """마지막 줄이 바로 앞 봉과 같은 주(달·분기)이면 그 봉에 합치고 True 를 돌려준다. 합친 봉의 시각은 앞 봉의 것을 쓴다."""
    if interval not in ("1wk", "1mo", "3mo") or len(out["t"]) < 2:
        return False
    a, b = (_local_time(t, meta) for t in out["t"][-2:])
    if not _same_period(interval, a.date(), b.date()):
        return False
    t, o, h, l, c, v = (out[k].pop() for k in ("t", "o", "h", "l", "c", "v"))
    # 앞 봉에 이미 오늘 몫이 들어 있으면(값이 같고 고가·저가가 그 안에 있음) 거래량을 또 더하지 않는다
    inside = out["c"][-1] == c and out["h"][-1] >= h and out["l"][-1] <= l
    out["v"][-1] = max(out["v"][-1], v) if inside else out["v"][-1] + v
    out["h"][-1], out["l"][-1], out["c"][-1] = max(out["h"][-1], h), min(out["l"][-1], l), c
    if adj_out is not None:
        adj_out[-2:] = [adj_out[-1]]
    return True


def _start_of_period(interval, meta, out):
    """주(달)의 첫 거래일에는 그 주의 봉이 '마지막 거래 시각'을 단 줄 하나로만 온다. 다른 봉처럼 그 주 월요일(그 달 1일) 0시로 맞춘다.
    그래야 같은 봉의 시각이 날마다 바뀌지 않는다."""
    if interval not in ("1wk", "1mo") or len(out["t"]) < 2:
        return
    z, prev, last = _zone(meta), _local_time(out["t"][-2], meta), _local_time(out["t"][-1], meta)
    if not z or (prev.hour, prev.minute) != (0, 0) or (last.hour, last.minute) == (0, 0):
        return
    first = last.date().replace(day=1) if interval == "1mo" else last.date() - datetime.timedelta(days=(last.date() - prev.date()).days % 7)
    t = int(datetime.datetime(first.year, first.month, first.day, tzinfo=z).timestamp())
    if t > out["t"][-2]:
        out["t"][-1] = t


# ---------------------------------------------------------------- 한국 분봉의 장 끝 30분
# Yahoo 의 한국 분봉은 날마다 15:00 앞에서 끝난다(정규장 끝을 15:00 으로 알고 있다). 실제 장은 15:20 까지 이어지고 15:30 에 종가를 단일가로 정한다.
# 2026-12-10 에 재 본 것(삼성전자·SK스퀘어·카카오·에코프로비엠): 14:55 봉의 종가가 그날 종가와 많게는 1.2% 달랐다. 마지막 날에만 15:00 에
# 거래량 0 인 줄(지금 값만 담은 줄)이 하나 붙었다가 다음 날 사라진다.
# 그래서 빠진 부분을 이렇게 채운다.
#  - 네이버가 1분봉을 주는 최근 6거래일: 15:00~15:19 와 15:30 을 받아 고른 봉 간격으로 묶어 붙인다. 받은 날은 .data/krtail/ 에 모아 두고 다시 묻지 않는다.
#    (같은 시각의 봉을 견줘 보니 두 출처의 값이 거의 같았고, 15:30 의 값은 24번 가운데 24번 Yahoo 일봉 종가와 같았다.)
#  - 그보다 오래된 날: 종가(Yahoo 일봉)만 안다. 종가 봉 하나를 붙이고 거래량은 0 으로 둔다. 일봉 거래량에서 분봉 거래량을 뺀 값은
#    시간외·대량 매매가 섞여 실제의 1~3배로 흔들려서 쓰지 않는다.
DATA_DIR = os.path.join(BASE_DIR, ".data")          # 다시 받을 수 없어 모아 두는 자료(.cache 와 달리 지우면 되찾지 못한다)
KR_TAIL_DAYS = 6                                    # 네이버가 1분봉을 주는 거래일 수
KR_TAIL_WAIT = 5.0                                  # 첫 화면을 이보다 오래 붙잡지 않는다(늦게 온 것은 다음 번에 쓴다)
KR_OFF = 9 * 3600
_kr_tail_lock = threading.Lock()
_kr_tail_mem = {}                                   # 종목 코드 → {"YYYYMMDD": [[분, 시, 고, 저, 종, 거래량], ...]}
_kr_tail_skip = {}                                  # (코드, 날) → 이 시각까지는 다시 묻지 않는다(자료가 없거나 받지 못함)
_kr_tail_busy = set()


def _kr_item(symbol):
    """네이버 분봉 주소에 넣을 이름. 한국 주식·ETF 는 item/코드, 코스피·코스닥 지수는 index/이름. 그 밖은 None."""
    m = _KR_RE.fullmatch(symbol)
    return "item/" + m.group(1) if m else {"^KS11": "index/KOSPI", "^KQ11": "index/KOSDAQ"}.get(symbol)


def _kr_tail_path(code):
    return os.path.join(DATA_DIR, "krtail", code.split("/")[-1] + ".json")


def _kr_tail_load(code):
    with _kr_tail_lock:
        days = _kr_tail_mem.get(code)
        if days is None:
            try:
                with open(_kr_tail_path(code), "r", encoding="utf-8") as f:
                    days = json.load(f).get("days") or {}
            except (OSError, ValueError, AttributeError):
                days = {}
            _kr_tail_mem[code] = days
        return dict(days)


def _kr_tail_keep(code, day, rows):
    _kr_tail_load(code)
    with _kr_tail_lock:
        days = _kr_tail_mem.setdefault(code, {})
        if days.get(day) == rows:
            return
        days[day] = rows
        _write_json(_kr_tail_path(code), {"code": code, "source": "네이버 금융 1분봉(비공식)", "days": days}, separators=(",", ":"))


def _kr_day(t):
    return time.strftime("%Y%m%d", time.gmtime(t + KR_OFF))


def _kr_minute(t):
    return int((t + KR_OFF) % 86400) // 60


def _kr_late(t_first):
    """그날 장 끝이 평소보다 늦은 분 수. 수능일(11월 목요일, 10시 시작)은 한 시간 늦게 닫는다. 새해 첫 거래일(10시 시작)은 끝이 그대로다."""
    d = time.gmtime(t_first + KR_OFF)
    return 60 if d.tm_mon == 11 and d.tm_wday == 3 and d.tm_hour >= 10 else 0


def kr_tail_rows(raw, end=930):
    """네이버 1분봉 응답에서 15:00~장 끝만 뽑는다. 종가를 정하는 동안(10분)은 체결이 없다. 지수는 이때 멈춘 값을 되풀이해 보내므로 버린다."""
    return [r for r in _kr_minute_rows(raw, 900, end) if r[5] or not end - 10 <= r[0] < end]


def _kr_minute_rows(raw, first, last):
    """네이버 1분봉 응답에서 first~last 분을 [분, 시, 고, 저, 종, 거래량] 으로 뽑는다. 값이 이상한 줄은 버린다."""
    rows = {}
    for r in raw if isinstance(raw, list) else []:
        if not isinstance(r, dict):
            continue
        m = re.fullmatch(r"\d{8}(\d{2})(\d{2})\d{2}", str(r.get("localDateTime") or ""))
        o, h, l, c = (_pos(r.get(k)) for k in ("openPrice", "highPrice", "lowPrice", "currentPrice"))
        if not m or None in (o, h, l, c) or not (l <= min(o, c) and h >= max(o, c)):
            continue
        mi, v = int(m.group(1)) * 60 + int(m.group(2)), _clean_num(r.get("accumulatedTradingVolume")) or 0.0
        if first <= mi <= last:
            rows[mi] = [mi, o, h, l, c, v]
    return [rows[k] for k in sorted(rows)]


def _kr_tail_get(code, day, end=930):
    raw = get_json("https://api.stock.naver.com/chart/domestic/%s/minute?startDateTime=%s1500&endDateTime=%s%02d%02d"
                   % (code, day, day, end // 60, end % 60), timeout=8, retries=0)
    return kr_tail_rows(raw, end)


# ---------------------------------------------------------------- 장 첫 봉의 빈 거래량
# Yahoo 의 5분봉·60분봉은 값이 움직인 장 첫 봉의 거래량이 0 으로 오는 날이 많다(2026-12-10 에 재 봄: 60분봉 석 달에 삼성전자 61일 가운데 15일,
# 도요타 59일 가운데 57일, SAP 64일 모두). 한국 종목은 네이버가 1분봉을 주는 최근 6거래일만 채운다. 나머지는 어림하지 않고 0 으로 두고 날 수를 알린다.
# 견줘 본 것(네 종목, 2026-12-02~09, Yahoo 에 거래량이 온 5·15·60분봉의 첫 봉): 네이버 1분봉의 합과 0.5% 안에서 같았다.
# 15·30·90분봉은 그런 날 0 이 아니라 첫 5분치만 빠진 값이 온다. 5분봉과 견주면 드러난다: 첫 5분봉이 0 이고, 긴 봉의 거래량이 나머지 5분봉의 합과 같다
# (2026-12-10 에 열 종목의 한 달치로 재 봄: 첫 5분봉이 0 인 114일이 15·30·90분봉에서 모두 이랬거나 0 이었고, 어긋난 날은 없었다).
def _day_firsts(out, off):
    """날마다 (첫 봉의 번호, 그날 봉의 수)."""
    firsts, last = [], None
    for i, t in enumerate(out["t"]):
        day = (t + off) // 86400
        if day != last:
            firsts.append([i, 0])
            last = day
        firsts[-1][1] += 1
    return firsts


def _open_empty(out, i):
    """첫 봉 i 가 거래량은 0 인데 값은 움직였는가."""
    return not out["v"][i] and not (out["o"][i] == out["h"][i] == out["l"][i] == out["c"][i])


def _open_missing(out, meta):
    """{days: 첫 봉의 거래량이 빈 날 수, of: 받은 날 수}. 장 시간이 없는 것(가상자산·환율)과 거래량이 아예 없는 것(지수 등)은 None."""
    if not out["t"] or not _session_end_on(meta, out["t"][-1]) or not any(out["v"]):
        return None
    off = _clean_num(meta.get("gmtoffset")) or 0
    firsts = _day_firsts(out, off)
    # 출처는 기간의 첫날을 장 중간부터 잘라 보내기도 한다. 다음 날보다 늦은 시각에 시작하면 장 첫 봉이 아니므로 그날은 세지 않는다
    if len(firsts) > 1 and (out["t"][0] + off) % 86400 > (out["t"][firsts[1][0]] + off) % 86400:
        firsts = firsts[1:]
    return {"days": sum(1 for i, _ in firsts if _open_empty(out, i)), "of": len(firsts)}


OPEN_PART_STEPS = (900, 1800, 5400)    # 첫 5분치만 빠진 값이 오는 봉 간격(초)


def open_part_map(ts, quote, off, start=None):
    """Yahoo 의 5분봉 → {날: [[시각, 거래량], …]}. 값이 움직였는데 거래량이 0 인 첫 봉으로 시작한 날만, 처음 90분치를 담는다.
    start: 장을 여는 때(하루 가운데 초). 주면 첫 5분봉이 아예 없는 날(일본 종목에 흔하다. 2026-12-10 에 재 봄: 60일 가운데 도요타 45일)도 거래량 0 인 첫 봉이 있는 것처럼 담는다."""
    days, cols = {}, [quote.get(k) or [] for k in ("open", "high", "low", "close", "volume")]
    for i, t in enumerate(ts):
        o, h, l, c, v = (_clean_num(x[i]) if i < len(x) else None for x in cols)
        if c is not None:
            days.setdefault(int(t + off) // 86400, []).append((int(t), v or 0.0, not (o == h == l == c)))
    for rows in days.values() if start is not None else ():
        if (rows[0][0] + off) % 86400 == start + 300:
            rows.insert(0, (rows[0][0] - 300, None, True))      # None: 첫 5분봉이 아예 없음
    return {d: [[t, v] for t, v, _ in rows if t < rows[0][0] + 5400] for d, rows in days.items() if rows[0][2] and not rows[0][1]}


def open_short(out, off, step, parts, facts=None):
    """첫 5분 거래량이 빠진 장 첫 봉의 번호들. 거래량이 나머지 5분봉의 합과 같을 때만(0.5% 안) 그렇다고 본다.
    facts(_day_facts): 첫 5분봉이 아예 없는 날에 첫 봉의 시가가 일봉 시가와 같으면, 빠진 것이 아니라 그때까지 거래가 없던 것이다(거래가 뜸한 종목에 흔하다)."""
    found = []
    for i, n in _day_firsts(out, off):
        t, v = out["t"][i], out["v"][i]
        part = [x for x in parts.get(int(t + off) // 86400) or [] if t <= x[0] < t + step]
        total = sum(x[1] or 0.0 for x in part)
        if n > 1 and v and total and not part[0][1] and abs(v / total - 1) < 0.005:
            o = ((facts or {}).get(int(t + off) // 86400) or [None])[0]
            if part[0][1] is None and o and abs(out["o"][i] / o - 1) < 0.0005:
                continue
            found.append(i)
    return found


def _open_parts(symbol, rng):
    """open_part_map 을 받아 둔 것. 지난날은 바뀌지 않으므로 오래 두고, 장이 열린 직후에만 자주 새로 받는다."""
    rng = rng if rng in ("1d", "5d", "1mo") else "60d"

    def produce():
        r = get_json("https://query1.finance.yahoo.com/v8/finance/chart/%s?range=%s&interval=5m" % (urllib.parse.quote(symbol, safe=""), rng),
                     timeout=8, retries=0)["chart"]["result"][0]
        ts, off = r.get("timestamp") or [], _clean_num((r.get("meta") or {}).get("gmtoffset")) or 0
        today = [t for t in ts if ts and int(t + off) // 86400 == int(ts[-1] + off) // 86400]
        opens = _clean_num((((r.get("meta") or {}).get("currentTradingPeriod") or {}).get("regular") or {}).get("start"))
        return {"days": open_part_map(ts, ((r.get("indicators") or {}).get("quote") or [{}])[0], off, (opens + off) % 86400 if opens and _session_end_on(r.get("meta"), opens) else None),
                "early": not today or time.time() - today[0] < 7200 or time.time() - today[-1] > 8 * 3600}
    return cached("open5b|%s|%s" % (symbol, rng), 1800, produce, ttl_of=lambda v: 120 if v["early"] else 1800)["days"]


def kr_open_volume(bar, minute, step, rows):
    """장 첫 봉 bar(시, 고, 저, 종)의 거래량을 네이버 1분봉 rows 로 셈한다. 시가·고가·저가가 서로 맞을 때만(0.5% 안) 주고, 아니면 None."""
    part = [r for r in rows or [] if minute <= r[0] < minute + step // 60]
    if not part or part[0][0] != minute:
        return None
    ours = (part[0][1], max(r[2] for r in part), min(r[3] for r in part))
    total = sum(r[5] for r in part)
    return total if total > 0 and all(abs(a / b - 1) < 0.005 for a, b in zip(ours, bar)) else None


def _kr_open_fill(code, step, out, now, short=()):
    """한국 분봉에서 거래량이 비었거나 첫 5분치가 빠진(short: 그런 봉의 번호) 장 첫 봉을 네이버 1분봉으로 채운다(거래량만 바꾼다). 채운 날 수를 돌려준다."""
    firsts = _day_firsts(out, KR_OFF)
    # 오늘의 첫 봉에는 09:00 첫 1분의 거래량이 빠져 온다(2026-12-10 장중, 본 종목 모두: 5분봉 15~56%, 60분봉 5~14% 적음). 거래량이 있어도 견줘 본다
    fresh = {i for i, _ in firsts[-1:] if _kr_day(out["t"][i]) == _kr_day(now) and step > 60}
    todo = [i for i, n in firsts if n > 1 and (i in short or i in fresh or _open_empty(out, i))]      # 다음 봉이 있어야 끝난 봉이다
    recent = {_kr_day(out["t"][i]) for i, _ in firsts[-KR_TAIL_DAYS:]}   # 더 오래된 날은 모아 둔 것이 있을 때만
    if not todo or not code.startswith("item/"):
        return 0
    box, jobs = {}, []

    def ask(day, m0):
        try:
            raw = get_json("https://api.stock.naver.com/chart/domestic/%s/minute?startDateTime=%s%02d%02d&endDateTime=%s%02d%02d"
                           % (code, day, m0 // 60, m0 % 60, day, (m0 + 59) // 60, (m0 + 59) % 60), timeout=8, retries=0)
            rows = _kr_minute_rows(raw, m0, m0 + 59)
        except Exception:
            rows = []
        if rows:
            box[day] = rows
            if _kr_day(now) != day or _kr_minute(now) > m0 + 65:
                _kr_tail_keep(code, "open" + day, rows)
        else:
            _kr_tail_skip[(code, "open" + day)] = time.time() + 600

    have = _kr_tail_load(code)
    for i in todo:
        day = _kr_day(out["t"][i])
        if "open" + day in have:
            box[day] = have["open" + day]
        elif day in recent and _kr_tail_skip.get((code, "open" + day), 0) <= now:
            jobs.append(threading.Thread(target=ask, args=(day, _kr_minute(out["t"][i])), daemon=True))
    for th in jobs:
        th.start()
    until = time.time() + KR_TAIL_WAIT
    for th in jobs:
        th.join(max(0.0, until - time.time()))
    filled = 0
    for i in todo:
        v = kr_open_volume([out[k][i] for k in "ohl"], _kr_minute(out["t"][i]), step, box.get(_kr_day(out["t"][i])))
        if v and v > out["v"][i] * (1.02 if i in fresh and i not in short else 1):      # 출처끼리의 작은 차이로는 바꾸지 않는다
            out["v"][i] = v
            filled += 1
    return filled


def kr_fill_tail(out, step, tails, daily, now):
    """한국 분봉(out 의 t,o,h,l,c,v)에 날마다 빠진 15:00~15:30 을 끼워 넣는다. out 은 그대로 두고 (새 배열들, 붙인 결과)를 돌려준다.
    tails: {날: 1분봉 줄들}, daily: {날: (고가, 저가, 종가)}. 네이버 줄의 마지막 값이 그날 종가와 다르면(액면분할 뒤의 옛 값 등) 쓰지 않는다."""
    n = len(out["t"])
    new = {k: [] for k in ("t", "o", "h", "l", "c", "v")}
    info = {"full": 0, "closeOnly": 0, "none": 0, "closeOnlyUntil": None, "snap": False}

    def put(t, o, h, l, c, v):
        new["t"].append(t); new["o"].append(o); new["h"].append(h); new["l"].append(l); new["c"].append(c); new["v"].append(v)

    i = 0
    while i < n:
        day, j = _kr_day(out["t"][i]), i
        while j < n and _kr_day(out["t"][j]) == day:
            j += 1
        base = out["t"][i] - int((out["t"][i] + KR_OFF) % 86400)     # 그날 0시(한국 시각)
        # 마지막 날의 "지금 값만 담은 줄": 거래량 0, 네 값이 같고, 15:00 뒤이거나 봉 간격에 맞지 않는 시각
        snap = j == n and _is_snapshot(out, j - 1, step, base + 900 * 60)
        end = j - 1 if snap and j - i >= 2 else j
        last_t, late = out["t"][end - 1], _kr_late(out["t"][i])
        hi, lo, prev_c = max(out["h"][i:end]), min(out["l"][i:end]), out["c"][end - 1]
        d, today, shut = daily.get(day), _kr_day(now) == day, base + (930 + late) * 60
        # 오늘 종가는 Yahoo 에 20분쯤 늦게 온다. 그 전에는 종가 봉을 붙이지 않는다
        closed = now >= shut + (1200 if today else 0)
        add, rows = [], tails.get(day)
        # 마지막 줄이 종가 체결이고, 그날 종가와 같고(오늘은 아직 견줄 수 없다), 앞 봉과 이어지는 값일 때만 쓴다
        if rows and rows[-1][0] == 930 + late and (d is None or today or abs(rows[-1][4] / d[2] - 1) < 0.002) and abs(rows[0][1] / prev_c - 1) < 0.1:
            for mi, o, h, l, c, v in rows:
                t = base + 540 * 60 + ((mi - 540) * 60 // step) * step
                if t <= last_t:
                    continue
                if add and add[-1][0] == t:
                    a = add[-1]
                    a[2], a[3], a[4], a[5] = max(a[2], h), min(a[3], l), c, a[5] + v
                else:
                    add.append([t, o, h, l, c, v])
            info["full"] += 1
        elif d and closed:
            c, t = d[2], base + 540 * 60 + ((390 + late) * 60 // step) * step
            if t > last_t:
                if step >= 3600:   # 15:00 봉: 시가는 바로 앞 값으로 어림한다(최근 6일·7종목에서 실제 시가와 0.2% 안)
                    # 앞 봉들이 빠짐없이 있는데 그날의 고가·저가가 거기 없으면 마지막 30분에 나온 것이다(견줘 본 14번 모두 맞음)
                    whole = t - last_t == step and (last_t - out["t"][i]) // step + 1 == end - i
                    add.append([t, prev_c, max(prev_c, c, d[0] if whole and d[0] > hi else 0), min(prev_c, c, d[1] if whole and d[1] < lo else c), c, 0.0])
                else:              # 종가 단일가 체결 하나
                    add.append([t, c, c, c, c, 0.0])
                info["closeOnly"] += 1
                info["closeOnlyUntil"] = day
        elif closed:
            info["none"] += 1
        if snap and not add:
            info["snap"] = True
        for k in range(i, end if add else j):
            put(out["t"][k], out["o"][k], out["h"][k], out["l"][k], out["c"][k], out["v"][k])
        for a in add:
            put(*a)
        i = j
    return new, info


def _is_snapshot(out, i, step, reg_end):
    """분봉 자료의 마지막 줄이 완성된 봉이 아니라 "지금 값만 담은 줄"인지. 거래량이 0 이고 네 값이 같으며, 앞 봉과의 간격이 봉 간격에 맞지 않거나 정규장이 끝난 뒤의 시각이다."""
    if i < 1 or out["v"][i] or not (out["o"][i] == out["h"][i] == out["l"][i] == out["c"][i]):
        return False
    return (out["t"][i] - out["t"][i - 1]) % step != 0 or bool(reg_end and out["t"][i] >= reg_end)


def _session_end_on(meta, t):
    """t 가 속한 날(거래소 현지 날짜)의 정규장 끝. 머리 정보의 정규장은 이미 다음 장 것일 수 있어 시각만 빌려 쓴다. 하루 종일 열리는 것은 0."""
    reg = ((meta or {}).get("currentTradingPeriod") or {}).get("regular") or {}
    start, end, off = (_clean_num(x) or 0 for x in (reg.get("start"), reg.get("end"), (meta or {}).get("gmtoffset")))
    if not start or not end or end - start >= 20 * 3600:
        return 0
    return t - (t + off) % 86400 + (end + off) % 86400


def _kr_tail_apply(symbol, code, step, out):
    """한국 분봉에 장 끝 30분을 채운다. 실패하면 받은 그대로 둔다."""
    now = time.time()
    days, ends = [], {}
    for t in out["t"]:
        d = _kr_day(t)
        if d not in ends:
            days.append(d)
            ends[d] = 930 + _kr_late(t)
    if not days:
        return None
    have = _kr_tail_load(code)
    today, box, jobs, failed = _kr_day(now), {}, {}, []
    if len(_kr_tail_skip) > 800:
        for k in [k for k, v in list(_kr_tail_skip.items()) if v <= now]:
            _kr_tail_skip.pop(k, None)

    def daily_job():
        try:
            d = _yahoo_chart_raw(symbol, "1d", "5y")
            box["daily"] = {_kr_day(t): (h, l, c) for t, h, l, c in zip(d["t"], d["h"], d["l"], d["c"])}
        except Exception:
            failed.append("daily")

    def day_job(day, end):
        try:
            rows = _kr_tail_get(code, day, end)
        except Exception:
            _kr_tail_skip[(code, day)] = time.time() + 60
            failed.append(day)
            return
        finally:
            with _kr_tail_lock:
                _kr_tail_busy.discard((code, day))
        if rows and rows[-1][0] == end:
            box[day] = rows
            # 오늘 것은 시세가 다 굳은 뒤(장 끝 20분 뒤)에 온 것만 모아 둔다
            if day != today or _kr_minute(time.time()) >= end + 20:
                _kr_tail_keep(code, day, rows)
        else:                                       # 종가 체결이 없거나 이 날의 분봉을 더는 주지 않는다
            _kr_tail_skip[(code, day)] = time.time() + (60 if day == today else 6 * 3600)

    jobs["daily"] = threading.Thread(target=daily_job, daemon=True)
    for day in days[-KR_TAIL_DAYS:]:
        if day in have or _kr_tail_skip.get((code, day), 0) > now or (day == today and _kr_minute(now) <= ends[day]):
            continue
        with _kr_tail_lock:
            if (code, day) in _kr_tail_busy:
                continue
            _kr_tail_busy.add((code, day))
        jobs[day] = threading.Thread(target=day_job, args=(day, ends[day]), daemon=True)
    for th in jobs.values():
        th.start()
    until = time.time() + KR_TAIL_WAIT
    for th in jobs.values():
        th.join(max(0.0, until - time.time()))
    tails = dict(have)
    tails.update({k: v for k, v in list(box.items()) if k != "daily"})
    new, info = kr_fill_tail(out, step, tails, box.get("daily") or {}, time.time())
    info["pending"] = sorted(set(failed) | {k for k, th in jobs.items() if th.is_alive()})
    out.update(new)
    return info


# 종목별 정규장 시각(시작, 끝). 차트 머리 정보에서 본 것을 적어 둔다.
_sessions = {}


def _note_session(symbol, meta):
    try:
        reg = ((meta or {}).get("currentTradingPeriod") or {}).get("regular") or {}
        start, end = int(reg.get("start") or 0), int(reg.get("end") or 0)
        if start and end:
            _sessions[symbol] = (start, end)
    except Exception:
        pass


def _closed_left(symbol, now=None):
    """정규장이 닫혀 있다고 볼 수 있으면 그 상태가 이어질 초를, 열려 있거나 알 수 없으면 0 을 준다.
    하루 종일 거래되는 것(가상자산·환율·선물)은 늘 0."""
    st = _sessions.get(symbol)
    if not st:
        return 0
    start, end = st
    now = now or time.time()
    if end - start >= 23 * 3600:
        return 0
    if now < start - 30:                       # 아직 열리기 전
        return start - now
    # 끝나고 45분이 지났고(Yahoo 가 한국 장의 끝을 15:00 으로 알려 준다. 실제는 15:30), 다음 장이 열릴 수 없는 시간 안
    if end + 2700 < now < end + 10 * 3600:
        return end + 10 * 3600 - now
    return 0


def _ttl_closed(symbol, base, cap):
    """장이 닫혀 있는 동안은 값이 바뀌지 않으므로 캐시를 cap 초까지 둔다. 다시 열리는 시각은 넘기지 않는다."""
    left = _closed_left(symbol)
    return max(base, int(min(cap, left))) if left > 0 else base


def _last_days(symbol):
    """차트 주소에서 최근 5거래일의 종가와 현재가를 얻는다(추이선 자료에서 빠진 날을 채울 때 쓴다). 종가가 비어 온 날은 None 으로 둔다."""
    def produce():
        d = get_json("https://query1.finance.yahoo.com/v8/finance/chart/%s?range=5d&interval=1d"
                     % urllib.parse.quote(symbol, safe=""))
        r = ((((d or {}).get("chart") or {}).get("result") or [{}])[0] or {})
        meta = r.get("meta") or {}
        _note_session(symbol, meta)
        closes = (((r.get("indicators") or {}).get("quote") or [{}])[0] or {}).get("close") or []
        rows = [[int(t), _pos(c)] for t, c in zip(r.get("timestamp") or [], closes)]
        return {"price": _pos(meta.get("regularMarketPrice")), "time": meta.get("regularMarketTime") or 0, "rows": rows,
                "gmtoffset": _clean_num(meta.get("gmtoffset")) or 0}
    return cached("last5|%s" % symbol, 45, produce, ttl_of=lambda v: _ttl_closed(symbol, 45, 300))


def _weekdays_between(t0, t1, every_day=False):
    """두 봉 사이에 낀 날 수(토·일은 빼고, every_day 면 모두). 여섯 시간 넘는 시차의 시장도 있어 날짜는 12시간을 밀어 센다."""
    d0, d1 = (datetime.datetime.utcfromtimestamp(t + 43200).date() for t in (t0, t1))
    days = (d1 - d0).days
    if every_day:
        return max(0, days - 1)
    return sum(1 for k in range(1, days) if (d0 + datetime.timedelta(days=k)).weekday() < 5)


def _spark_patch(item, got):
    """추이선(일봉)에 빠진 최근 날을 차트 주소의 값으로 채운다. 차트에도 그날 줄이 있는데 값이 비어 있으면 빠진 날로 적어 둔다."""
    off = got["gmtoffset"] + 3600          # 서머타임이 막 바뀐 주에도 날짜가 밀리지 않게 한 시간을 더해 본다
    day = lambda t: int(t + off) // 86400
    have, rows, hole = {day(t) for t in item["t"]}, got["rows"], []
    first = day(item["t"][0]) if item["t"] else 0
    for k, (t, c) in enumerate(rows):
        if c is None and k == len(rows) - 1 and got["price"] is not None and got["time"] >= t:
            c = got["price"]               # 오늘 봉의 종가만 비어 오는 때가 있다
            if day(t) not in have:
                item["lastRepaired"] = True
        if day(t) in have or day(t) < first:
            continue
        if c is None:
            hole.append(t)
            continue
        i = bisect.bisect_left(item["t"], t)
        item["t"].insert(i, t)
        item["c"].insert(i, c)
        have.add(day(t))
        if not item.get("lastRepaired") or i < len(item["t"]) - 1:
            item["filled"] = item.get("filled", 0) + 1
    if item["t"] and any(t < item["t"][-1] for t in hole):   # 마지막 봉 뒤의 빈 줄은 오늘 장이 막 열려 아직 값이 없는 것이다
        item["gapBeforeLast"] = True


# ---------------------------------------------------------------- 한국 종목의 지금 값(장중)
# Yahoo 의 한국 시세는 20분쯤 늦고, 개장 뒤 20분 동안은 오늘 봉이 아예 없다. 네이버의 종목 요약 주소(basic)는 늦지 않은 정규장 값을 준다.
# 2026-12-10 10:09 에 여섯 종목을 견줘 보니 이 값이 네이버 일봉(정규장)의 오늘 종가와 모두 같았다.
#  - 장이 열려 있고(OPEN) 거래 중(TRADING)일 때만 쓴다. 거래정지 종목도 시각은 계속 새로 찍혀 오므로 시각만 보고 믿으면 안 된다.
#  - 장이 끝난 뒤에는 묻지 않는다. 그때의 종가는 시간외 거래로 바뀌어 Yahoo 종가와 다를 수 있다.
#  - 받지 못하면 마지막으로 받은 값을 잠깐 쓰고(그래도 Yahoo 보다 새 값일 때만), 그것도 없으면 Yahoo 의 늦은 값과 그 시각을 그대로 쓴다.
#  - 분봉에는 쓰지 않는다: 알림과 모의 운용이 분봉의 마지막 거래 시각으로 '끝난 봉'을 가린다.
KR_LIVE_SOURCE = "네이버 금융"
KR_LIVE_TTL = 10           # 같은 종목은 이 시간(초) 안에 다시 묻지 않는다
KR_LIVE_WAIT = 2.5         # 화면을 이보다 오래 붙잡지 않는다. 늦게 온 답은 다음 번에 쓴다
KR_LIVE_KEEP = 2400        # 마지막으로 받은 값을 이만큼까지 쓴다(장이 끝나고 Yahoo 가 종가를 줄 때까지 값이 뒤로 가지 않게)
KR_LIVE_MANY = 24          # 추이선을 한 번에 이보다 많이 물으면(종목 찾기) 하나씩 물을 수 없어 늦은 값을 쓴다
_kr_live_last = {}         # 종목 코드 → 마지막으로 받은 값
_kr_live_rest = [0.0]      # 이 시각까지는 묻지 않는다(받지 못한 뒤 잠깐 쉼)


def _kr_session(now):
    """정규장이 열려 있을 수 있는 때인가(평일 9시~16시 35분. 수능일은 한 시간 늦게 끝난다). 휴장일은 출처의 장 상태로 안다."""
    return time.gmtime(now + KR_OFF).tm_wday < 5 and 540 <= _kr_minute(now) <= 995


def kr_live_parse(d, now):
    """네이버 종목 요약(basic) → {price, prev(기준가), time}. 장중이 아니거나 거래정지이거나 오늘 값이 아니면 None."""
    if not isinstance(d, dict) or d.get("marketStatus") != "OPEN" or (d.get("tradeStopType") or {}).get("name") != "TRADING":
        return None
    price, diff = _num(d.get("closePrice")), _num(d.get("compareToPreviousClosePrice"))
    try:
        t = int(datetime.datetime.fromisoformat(str(d.get("localTradedAt") or "")[:19] + "+09:00").timestamp())
    except ValueError:
        return None
    if not price or price <= 0 or diff is None or _kr_day(t) != _kr_day(now) or _kr_minute(t) < 540 or t > now + 120:
        return None
    if (d.get("compareToPreviousPrice") or {}).get("name") in ("FALLING", "LOWER_LIMIT"):
        diff = -abs(diff)
    return {"price": price, "prev": price - diff, "time": min(t, int(now))} if price - diff > 0 else None


def _kr_live_ask(code, bar):
    """종목 하나의 지금 값. bar 면 오늘의 시가·고가·저가·거래량(네이버 일봉, 정규장)도 받는다. 없으면 {"off": True}."""
    def produce():
        d = get_json("https://m.stock.naver.com/api/stock/%s/basic" % code, timeout=5, retries=0)
        return kr_live_parse(d, time.time()) or {"off": True}
    q = cached("nvlive|" + code, KR_LIVE_TTL, produce, ttl_of=lambda v: 60 if v.get("off") else KR_LIVE_TTL)
    if q.get("off"):
        return None
    q = dict(q, row=None)
    if bar:
        day = _kr_day(q["time"])
        try:
            rows = cached("nvtoday|" + code, KR_LIVE_TTL, lambda: _naver_rows(code, day, day, 5, 0))
            r = next((x for x in rows if x["date"] == day), None)
            if r and r["v"] > 0 and not r["noTrade"]:      # 오늘 아직 거래가 없으면 쓰지 않는다
                q["row"] = {k: r[k] for k in "ohlv"}
        except UpstreamError:
            pass
    return q


def _kr_live(codes, bar=False):
    """{종목 코드: 지금 값}. 장중이 아니면 묻지 않는다. 받지 못한 종목은 조금 전 값(40분 안)이 있으면 그것을 준다."""
    now, got = time.time(), {}
    if _kr_session(now) and now >= _kr_live_rest[0]:
        def ask(code):
            try:
                q = _kr_live_ask(code, bar)
            except UpstreamError as e:
                if e.status != 404 and (e.detail or {}).get("upstream_status") not in (404, 409):
                    _kr_live_rest[0] = time.time() + 30
                return
            if q:
                old = _kr_live_last.get(code) or {}
                if not q["row"] and old.get("row") and _kr_day(old["time"]) == _kr_day(q["time"]):
                    q["row"] = old["row"]
                _kr_live_last[code] = q
        jobs = [threading.Thread(target=ask, args=(c,), daemon=True) for c in codes]
        for th in jobs:
            th.start()
        until = now + KR_LIVE_WAIT
        for th in jobs:
            th.join(max(0.0, until - time.time()))
    now = time.time()
    for c in codes:
        q = _kr_live_last.get(c)
        if q and _kr_day(q["time"]) == _kr_day(now) and now - q["time"] < KR_LIVE_KEEP:
            got[c] = q
    return got


def _kr_live_bar(d, q):
    """일봉 답 d 에 지금 값 q 를 덧씌운 새 답. 오늘 봉이 있으면 종가를 바꾸고 고가·저가를 넓히며, 없으면 오늘의 시가·고가·저가를 받은 때만 새로 붙인다."""
    meta = d["meta"]
    if not q or q["time"] <= (meta.get("regularMarketTime") or 0):
        return d
    today, last, c, row = _kr_day(q["time"]), d["t"][-1], q["price"], q["row"]
    if _kr_day(last) == today:
        if not 0.5 < c / d["c"][-1] < 2:        # 하루에 움직일 수 있는 폭을 크게 벗어나면 단위가 다른 값이다(감자·병합 직후 등)
            return d
        o, h, l, v, i = d["o"][-1], d["h"][-1], d["l"][-1], d["v"][-1], len(d["t"]) - 1
    elif _kr_day(last) < today and row and abs(q["prev"] / d["c"][-1] - 1) < 0.003:    # 기준가가 앞 봉 종가와 달라야 할 까닭이 있으면(권리락, 빠진 날) 붙이지 않는다
        o, h, l, v, i = row["o"], row["h"], row["l"], row["v"], len(d["t"])
        start = int(_clean_num(((meta.get("currentTradingPeriod") or {}).get("regular") or {}).get("start")) or 0)
        last = start if start and _kr_day(start) == today else q["time"] - (q["time"] + KR_OFF) % 86400 + 9 * 3600
    else:
        return d
    if row:
        h, l, v = max(h, row["h"]), min(l, row["l"]), max(v, row["v"])
    out = dict(d)
    for k, x in zip(("t", "o", "h", "l", "c", "v"), (last, o, max(h, c), min(l, c), c, v)):
        out[k] = d[k][:i] + [x]
    if d.get("adj") is not None:
        out["adj"] = d["adj"][:i] + [c if i == len(d["t"]) else d["adj"][-1] / d["c"][-1] * c]
    if i == len(d["t"]):
        out["gapBeforeLast"] = False
        if d.get("emptyLast"):                  # 비어 온 오늘 줄을 채웠으니 버린 봉으로 세지 않는다
            out.update(droppedBars=max(0, d["droppedBars"] - 1), emptyLast=False)
    out["meta"] = dict(meta, delayedPrice=meta.get("regularMarketPrice"), delayedTime=meta.get("regularMarketTime"),
                       regularMarketPrice=c, regularMarketTime=q["time"], liveSource=KR_LIVE_SOURCE, liveTime=q["time"],
                       regularMarketDayHigh=out["h"][-1], regularMarketDayLow=out["l"][-1], regularMarketVolume=out["v"][-1])
    return out


def _kr_periods(d, daily, interval):
    """한국 종목의 주봉(월봉·분기봉) d 에서 마지막 봉과 0 이 들어 있던 봉을 일봉 daily 로 다시 맞춘 새 답.
    시가는 첫 거래일, 종가는 마지막 거래일, 고가·저가·거래량은 그 기간의 모든 날을 아우른다."""
    meta, dm = d["meta"], daily["meta"]
    older = (meta.get("regularMarketTime") or 0) - (dm.get("regularMarketTime") or 0)      # 일봉이 몇 초 더 묵었나(따로 저장해 둔다)
    if not daily["t"] or older > 86400 or not 0.5 < daily["c"][-1] / d["c"][-1] < 2:
        return d
    out = dict(d, **{k: list(d[k]) for k in ("t", "o", "h", "l", "c", "v")})
    out["adj"] = list(d["adj"]) if d.get("adj") is not None else None
    days = [_local_time(t, dm).date() for t in daily["t"]]
    start, today, new = _local_time(out["t"][-1], meta).date(), days[-1], False
    if today > start and not _same_period(interval, start, today):      # 새 주(달)의 봉이 아직 없다
        if interval == "1wk":
            start += datetime.timedelta(days=(today - start).days // 7 * 7)
        else:
            k = _PERIOD_MONTHS[interval]
            m = start.year * 12 + start.month - 1
            m += ((today.year * 12 + today.month - 1) - m) // k * k
            start = datetime.date(m // 12, m % 12 + 1, 1)
        new = True
        out["t"].append(int(datetime.datetime(start.year, start.month, start.day, tzinfo=datetime.timezone(datetime.timedelta(seconds=KR_OFF))).timestamp()))
        for k in "ohlcv":
            out[k].append(None)
        if out["adj"] is not None:
            out["adj"].append(None)
    n = len(out["t"]) - 1
    for i in sorted({i for i, t in enumerate(out["t"]) if t in d["patched"]} | {n}):
        a = _local_time(out["t"][i], meta).date()
        part = [k for k in range(bisect.bisect_left(days, a), len(days)) if _same_period(interval, a, days[k])]
        if not part:
            continue
        if i == n and (new or older <= 0):
            old, c = out["c"][i], daily["c"][part[-1]]
            if out["adj"] is not None:
                out["adj"][i] = c if new else out["adj"][i] / old * c
            out["c"][i] = c
        cells = "ohl" if i == n and new else d["patched"].get(out["t"][i], "")
        if "o" in cells:
            out["o"][i] = daily["o"][part[0]]
        out["h"][i] = max(daily["h"][k] for k in part) if "h" in cells else max([out["h"][i], out["c"][i]] + [daily["h"][k] for k in part])
        out["l"][i] = min(daily["l"][k] for k in part) if "l" in cells else min([out["l"][i], out["c"][i]] + [daily["l"][k] for k in part])
        out["v"][i] = max(out["v"][i] or 0.0, sum(daily["v"][k] for k in part))
    if dm.get("liveTime"):
        out["meta"] = dict(meta, **{k: dm[k] for k in ("delayedPrice", "delayedTime", "regularMarketPrice", "regularMarketTime", "liveSource", "liveTime",
                                                       "regularMarketDayHigh", "regularMarketDayLow", "regularMarketVolume")})
    return out


def _kr_live_spark(items):
    """추이선(일봉)의 한국 종목에 지금 값을 덧씌운다. 저장해 둔 값은 건드리지 않고 새 값으로 바꿔 끼운다."""
    codes = {s: _KR_RE.fullmatch(s.upper()).group(1) for s, x in items.items() if _KR_RE.fullmatch(s.upper()) and x.get("t")}
    if not codes or len(codes) > KR_LIVE_MANY:
        return
    live = _kr_live(list(codes.values()))
    for s, code in codes.items():
        q, x = live.get(code), items[s]
        if not q:
            continue
        today, last, c = _kr_day(q["time"]), _kr_day(x["t"][-1]), x["c"][-1]
        if last == today and q["time"] > x["t"][-1] and 0.5 < q["price"] / c < 2:
            t, cs = x["t"][:], x["c"][:-1] + [q["price"]]
        # 값이 기준가 그대로면 오늘 거래가 있었는지 알 수 없다. 오늘 봉을 지어내지 않는다
        elif last < today and q["price"] != q["prev"] and abs(q["prev"] / c - 1) < 0.003:
            t, cs = x["t"] + [q["time"] - (q["time"] + KR_OFF) % 86400 + 9 * 3600], x["c"] + [q["price"]]
        else:
            continue
        items[s] = dict(x, t=t, c=cs, liveSource=KR_LIVE_SOURCE, liveTime=q["time"], **({"gapBeforeLast": False} if len(t) > len(x["t"]) else {}))


def _months_from_daily(d, interval):
    """일봉 답 d 를 달(분기)마다 묶어 같은 모양의 답으로 만든다. 봉의 시각은 그 달(분기) 1일의 현지 0시."""
    meta, n = d["meta"], _PERIOD_MONTHS[interval]
    out, groups = dict(d), []
    for i, t in enumerate(d["t"]):
        x = _local_time(t, meta).date()
        key = (x.year, (x.month - 1) // n)
        if not groups or groups[-1][0] != key:
            groups.append((key, [], x))
        groups[-1][1].append(i)
    z = _zone(meta)
    cols = {k: [] for k in ("t", "o", "h", "l", "c", "v")}
    adj = [] if d.get("adj") is not None else None
    for (y, q), idx, _ in groups:
        first = datetime.datetime(y, q * n + 1, 1, tzinfo=z) if z else None
        cols["t"].append(int(first.timestamp()) if first else d["t"][idx[0]])
        cols["o"].append(d["o"][idx[0]]); cols["c"].append(d["c"][idx[-1]])
        cols["h"].append(max(d["h"][i] for i in idx)); cols["l"].append(min(d["l"][i] for i in idx))
        cols["v"].append(sum(d["v"][i] for i in idx))
        if adj is not None:
            adj.append(d["adj"][idx[-1]])
    out.update(cols)
    out.update({"interval": interval, "adj": adj, "builtFrom": "1d", "liveRowMerged": False})
    return out


def yahoo_chart(symbol, interval="1d", rng="1y", period1=None, period2=None):
    """봉 자료. 한국 종목의 일봉은 장중에 네이버의 지금 값을 덧씌우고, 주봉·월봉·분기봉의 마지막 봉은 일봉으로 다시 맞춘다."""
    out = _yahoo_chart_cut(symbol, interval, rng, period1, period2)
    m = _KR_RE.fullmatch(str(symbol or "").strip().upper())
    if not m or period2 or not out["t"]:
        return out
    try:
        if interval == "1d":
            return _kr_live_bar(out, _kr_live([m.group(1)], bar=True).get(m.group(1)))
        if interval in ("1wk", "1mo", "3mo"):
            return _kr_periods(out, yahoo_chart(symbol, "1d", "5y"), interval)
    except Exception:       # 덧씌우지 못해도 늦은 값은 그대로 쓸 수 있다
        pass
    return out


def _yahoo_chart_cut(symbol, interval, rng, period1=None, period2=None):
    """일봉의 짧은 기간(1개월~2년)은 5년치를 한 번 받아 잘라서 준다. 같은 종목을 기간만 바꿔 여러 번 묻지 않게 된다."""
    if interval in _PERIOD_MONTHS and str(symbol or "").strip().upper().endswith("=F"):
        # 선물의 월봉·분기봉은 1일이 일요일인 달(약 일곱 달에 한 달)이 통째로 빠져서 온다(2026-12-10 확인: 금 선물의 2025-06, 2026-02·03·11). 일봉으로 묶는다
        return _months_from_daily(_yahoo_chart_raw(symbol, "1d", rng, period1, period2), interval)
    if interval == "1d" and not period1 and not period2 and rng in DAILY_SPAN_DAYS:
        full = _yahoo_chart_raw(symbol, "1d", "5y")
        t = full["t"]
        i = bisect.bisect_left(t, time.time() - DAILY_SPAN_DAYS[rng] * 86400)
        if i <= 0:   # 받은 자료가 고른 기간보다 짧다(상장한 지 얼마 안 됨 등): 있는 것을 다 준다
            return full
        out = dict(full)
        if i >= len(t):
            # 고른 기간 안에 봉이 하나도 없다(거래 정지·상장 폐지 등). 5년치를 대신 주지 않고 비운 채, 마지막 봉의 시각을 알려 준다
            for k in ("t", "o", "h", "l", "c", "v"):
                out[k] = []
            out["adj"] = [] if full.get("adj") is not None else None
            out["dividends"], out["splits"] = [], []
            out["slicedFrom"], out["lastBarBefore"] = "5y", t[-1] if t else None
            return out
        for k in ("t", "o", "h", "l", "c", "v"):
            out[k] = full[k][i:]
        if full.get("adj"):
            out["adj"] = full["adj"][i:]
        out["dividends"] = [d for d in full["dividends"] if d["t"] >= t[i]]
        out["splits"] = [x for x in full["splits"] if x["t"] >= t[i]]
        out["slicedFrom"] = "5y"
        return out
    return _yahoo_chart_raw(symbol, interval, rng, period1, period2)


def _yahoo_chart_raw(symbol, interval="1d", rng="1y", period1=None, period2=None):
    symbol = check_symbol(symbol)
    if interval not in VALID_INTERVALS:
        raise UpstreamError("지원하지 않는 봉 간격입니다", 400)
    q = {"interval": interval, "events": "div|split", "includePrePost": "false"}
    key_q = dict(q)   # 캐시 열쇠에는 매초 바뀌는 "지금" 시각을 넣지 않는다(넣으면 같은 요청이 한 번도 캐시되지 않는다)
    if period1 is not None:
        q["period1"] = str(int(period1))
        q["period2"] = str(int(period2 if period2 is not None else time.time()))
        key_q["period1"] = q["period1"]
        key_q["period2"] = q["period2"] if period2 is not None else "now"
    else:
        if rng not in VALID_RANGES:
            raise UpstreamError("지원하지 않는 기간입니다", 400)
        if rng == "max":  # range=max 는 월봉으로 줄여서 오므로 날짜로 직접 묻는다
            q["period1"] = "0"
            q["period2"] = str(int(time.time()))
        else:
            q["range"] = rng
        key_q["range"] = rng
    intraday = interval.endswith("m") or interval.endswith("h")
    # 긴 기간(10년·전체)은 받는 데 오래 걸리고 옛 봉은 바뀌지 않으므로 조금 더 오래 둔다
    ttl = 20 if intraday else (180 if (period1 is None and rng in ("10y", "max")) else 60)
    key = "chart|%s|%s" % (symbol, urllib.parse.urlencode(sorted(key_q.items())))

    def produce():
        path = "/v8/finance/chart/%s?%s" % (urllib.parse.quote(symbol, safe=""), urllib.parse.urlencode(q))
        try:
            data = get_json("https://query1.finance.yahoo.com" + path)
        except UpstreamError as e:
            if e.detail and e.detail.get("upstream_status") in (400, 404, 422):
                msg = "이 종목 기호를 찾지 못했거나 이 기간/간격 조합을 받을 수 없습니다"
                try:
                    msg_up = json.loads(e.detail.get("body") or "{}")["chart"]["error"]["description"]
                    e.detail["yahoo"] = msg_up
                except Exception:
                    pass
                raise UpstreamError(msg, 404, e.detail)
            if e.detail and e.detail.get("upstream_status") in (418, 429):   # 요청이 많다는데 옆 주소로 또 묻지 않는다
                raise
            data = get_json("https://query2.finance.yahoo.com" + path)
        chart = (data or {}).get("chart") or {}
        if chart.get("error") or not chart.get("result"):
            raise UpstreamError("시세를 받지 못했습니다", 404, {"yahoo": chart.get("error")})
        r = chart["result"][0]
        meta = r.get("meta") or {}
        _note_session(symbol, meta)
        ts = r.get("timestamp") or []
        quote = ((r.get("indicators") or {}).get("quote") or [{}])[0]
        adj = ((r.get("indicators") or {}).get("adjclose") or [{}])[0].get("adjclose")
        # kept: 살린 원자료 줄의 번호, patched: 0 이던 칸을 채운 봉 {시각: 칸}
        out, adj_out, kept, patched, dropped, tail = _chart_rows(ts, quote, adj, interval == "1d", _may_be_negative(symbol))
        repaired = _repair_last_bar(symbol, interval, ts, quote, meta, out, adj_out)
        if not repaired and tail:
            for k, x in zip(("t", "o", "h", "l", "c", "v"), tail):
                out[k].append(x)
            if adj_out is not None:
                adj_out.append(tail[4])
            repaired = "close"
        if repaired:
            dropped -= 1
            kept.append(len(ts) - 1)
        day_volume = _kr_day_volume(symbol, interval, meta, out)
        merged = _merge_live_row(interval, meta, out, adj_out)
        if merged:
            kept.pop()
        else:
            was = out["t"][-1] if out["t"] else None
            _start_of_period(interval, meta, out)
            if was in patched:
                patched[out["t"][-1]] = patched.pop(was)
        patched = {t: k for t, k in patched.items() if t in set(out["t"])} if patched else {}
        # 마지막 봉의 바로 앞 줄이 비어서 왔는가(일봉 이상만 본다. 분봉은 거래가 없는 분이 비어 오는 것이 보통이다).
        # 가상자산은 날짜가 바뀐 직후 한동안 전날 봉이 비고, 처음 몇 분은 전날의 시가·고가·저가가 오늘 봉 자리에 온다.
        gap_before_last = (not intraday) and len(kept) >= 2 and kept[-1] - kept[-2] > 1
        kr_tail, snap_last, vol_fixed, facts, checked, box = None, None, [], {}, None, {}
        if intraday and period1 is None and out["t"] and any(out["v"]) and _session_end_on(meta, out["t"][-1]):
            off = _clean_num(meta.get("gmtoffset")) or 0
            before, last_day = list(out["v"]), int(out["t"][-1] + off) // 86400
            asked = threading.Thread(target=lambda: box.update(days=_quiet(_day_facts, symbol, last_day)), daemon=True)
            asked.start()
            if interval in SPIKE_STEPS:
                vol_fixed = _fix_volumes(out, path, off)
            asked.join(DAY_FACTS_WAIT)
            facts = dict(box.get("days") or {})
            now_v, now_t = _clean_num(meta.get("regularMarketVolume")), _clean_num(meta.get("regularMarketTime"))
            if last_day in facts:     # 저장해 둔 일봉은 30분까지 늦다. 오늘 거래량은 이 답에 든 것을 쓰고, 그것이 없으면 장이 끝난 날만 견준다
                if now_v and now_t and int(now_t + off) // 86400 == last_day:
                    facts[last_day] = [facts[last_day][0], max(now_v, facts[last_day][1] or 0)]
                elif int(time.time() + off) // 86400 == last_day:
                    facts[last_day] = [facts[last_day][0], 0]
            if vol_fixed and facts:
                vol_fixed = _undo_spikes(out, before, vol_fixed, facts, off)
            if facts:
                vol_fixed = sorted(set(vol_fixed) | set(_trim_to_day(out, facts, off)))
        open_missing = None
        if intraday and out["t"]:
            step, kr = INTERVAL_SEC[interval], _kr_item(symbol)
            off, parts, lost = _clean_num(meta.get("gmtoffset")) or 0, {}, False
            if step in OPEN_PART_STEPS and period1 is None and any(out["v"]) and _session_end_on(meta, out["t"][-1]):
                try:
                    parts = _open_parts(symbol, rng)
                except UpstreamError:
                    lost = True
            short = open_short(out, off, step, parts, facts)
            if kr:
                try:
                    _kr_open_fill(kr, step, out, time.time(), short)
                except Exception:
                    pass
            short = [out["t"][i] for i in open_short(out, off, step, parts, facts)]     # 채운 것은 빠진다
            if kr:
                try:
                    kr_tail = _kr_tail_apply(symbol, kr, step, out)
                except Exception as e:
                    kr_tail = {"error": "%s: %s" % (e.__class__.__name__, str(e)[:120])}
            if kr_tail and "snap" in kr_tail:
                snap_last = kr_tail.pop("snap")      # 한국은 장 끝을 채우면서 가렸다(Yahoo 가 알려 주는 정규장 끝 15:00 은 실제와 다르다)
            else:
                snap_last = _is_snapshot(out, len(out["t"]) - 1, step, _session_end_on(meta, out["t"][-1]))
            open_missing = _open_missing(out, meta)
            if facts and open_missing:
                checked = _day_check(out, facts, off, (_clean_num(meta["currentTradingPeriod"]["regular"]["start"]) + off) % 86400)
            if open_missing and step in OPEN_PART_STEPS and period1 is None:
                open_missing.update(short=short, shortUnknown=lost)
        ev = r.get("events") or {}
        divs = sorted(({"t": int(d.get("date", 0)), "amount": _clean_num(d.get("amount"))}
                       for d in (ev.get("dividends") or {}).values()), key=lambda x: x["t"])
        splits = sorted(({"t": int(s.get("date", 0)), "ratio": s.get("splitRatio"),
                          "num": _clean_num(s.get("numerator")), "den": _clean_num(s.get("denominator"))}
                         for s in (ev.get("splits") or {}).values()), key=lambda x: x["t"])
        keep = ("currency", "symbol", "exchangeName", "fullExchangeName", "instrumentType", "firstTradeDate",
                "regularMarketTime", "gmtoffset", "timezone", "exchangeTimezoneName", "regularMarketPrice",
                "fiftyTwoWeekHigh", "fiftyTwoWeekLow", "regularMarketDayHigh", "regularMarketDayLow",
                "regularMarketVolume", "longName", "shortName", "chartPreviousClose", "previousClose",
                "priceHint", "dataGranularity", "currentTradingPeriod", "hasPrePostMarketData")
        out.update({
            "symbol": symbol, "interval": interval, "meta": {k: meta.get(k) for k in keep if k in meta},
            "adj": adj_out, "dividends": divs, "splits": splits, "droppedBars": dropped, "lastBarRepaired": repaired,
            "gapBeforeLast": bool(gap_before_last), "liveRowMerged": merged, "patched": patched, "volumeFixed": vol_fixed, "dayVolumeFixed": day_volume, "openVolumeMissing": open_missing, "dayCheck": checked,
            "emptyLast": bool(ts) and not (kept and kept[-1] == len(ts) - 1) and not merged, "snapLast": snap_last, "krTail": kr_tail,
            "source": "Yahoo Finance (공개 차트 주소, 비공식)",
            "fetchedAt": int(time.time()),
        })
        return out

    # 정규장이 닫혀 있는 종목은 다음 장이 열리기 전까지 봉이 바뀌지 않는다. 그동안은 10분까지 둔다.
    # 한국 분봉의 장 끝을 아직 다 받지 못했으면 곧 다시 만든다.
    return cached(key, ttl, produce, ttl_of=lambda v: ttl if (v.get("krTail") or {}).get("pending") or v.get("dayVolumeFixed") is None else _ttl_closed(symbol, ttl, 600))


MANY_MAX = 60   # 여러 종목을 한 번에 묻는 주소가 받는 최대 수(화면은 더 많으면 나눠 묻는다). 넘친 것은 cut 에 적어 돌려준다


def yahoo_spark(symbols, interval="1d", rng="1mo"):
    wanted = list(dict.fromkeys(check_symbol(s) for s in symbols if s.strip()))
    syms = wanted[:MANY_MAX]
    if interval not in VALID_INTERVALS or rng not in VALID_RANGES:
        raise UpstreamError("지원하지 않는 기간/간격입니다", 400)
    result = {}
    todo = []
    for s in syms:
        hit = _cache_get("spark|%s|%s|%s" % (s, interval, rng))
        if hit is not None:
            result[s] = hit
        else:
            todo.append(s)
    fresh, holes = {}, []
    for i in range(0, len(todo), 15):
        chunk = todo[i:i + 15]
        url = "https://query1.finance.yahoo.com/v8/finance/spark?symbols=%s&range=%s&interval=%s" % (
            urllib.parse.quote(",".join(chunk), safe=","), rng, interval)
        try:
            data = get_json(url)
        except UpstreamError as e:
            for s in chunk:
                result[s] = {"error": e.message}
            continue
        for s in chunk:
            try:                       # 한 종목의 모양이 이상해도 나머지 종목은 준다
                d = data.get(s)
                if not d or not d.get("close"):
                    result[s] = {"error": "자료 없음"}
                    continue
                raw_t = d.get("timestamp") or []
                pairs = [(int(tt), _pos(cc)) for tt, cc in zip(raw_t, d["close"])]
            except (AttributeError, TypeError, ValueError):
                result[s] = {"error": "출처의 답을 읽지 못했습니다"}
                continue
            t, c = [x for x, p in pairs if p is not None], [p for _, p in pairs if p is not None]
            # prevClose 는 "어제 종가"가 아니라 받은 범위가 시작되기 직전의 종가다(Yahoo 의 chartPreviousClose)
            item = {"t": t, "c": c, "prevClose": _pos(d.get("chartPreviousClose") or d.get("previousClose"))}
            # 마지막 종가가 비어 왔거나, 마지막 두 봉 사이에 거래일이 빠져 있으면(줄이 아예 없이 온다) 차트 주소로 채운다.
            # 2026-12-09 대만 TSMC: 추이선에 12-08 줄이 없어 '하루' 등락이 이틀 치(-0.93%, 실제 -0.47%)로 나왔다. 쉬는 날이었으면 채울 것이 없어 그대로다
            lost = bool(raw_t) and (not t or t[-1] != int(raw_t[-1]))
            skipped = len(t) >= 2 and _weekdays_between(t[-2], t[-1], bool(CRYPTO_RE.search(s.upper()))) > 0
            if interval == "1d" and (lost or skipped):
                holes.append((s, item))
            fresh[s] = item
            result[s] = item

    def fill(s, item):
        try:
            _spark_patch(item, _last_days(s))
        except Exception:
            pass
    if holes:
        workers = [threading.Thread(target=fill, args=x, daemon=True) for x in holes]
        for k in range(0, len(workers), 10):
            for w in workers[k:k + 10]:
                w.start()
            for w in workers[k:k + 10]:
                w.join(30)
    for s, item in fresh.items():
        _cache_put("spark|%s|%s|%s" % (s, interval, rng), item, _ttl_closed(s, 45, 180))
    if interval == "1d":
        _kr_live_spark(result)
    return {"items": result, "cut": [s for s in wanted if s not in syms], "source": "Yahoo Finance (공개 차트 주소, 비공식)", "fetchedAt": int(time.time())}


# ---------------------------------------------------------------- 검색
def _has_non_ascii(s):
    return any(ord(ch) > 127 for ch in s)


# 네이버 검색이 주는 지수·선물 기호 → Yahoo 기호. 2026-12-10 에 하나씩 열어 일봉 1년치가 오는 것만 적었다.
# (코스피 200·CSI 300·심천종합·베트남 지수는 Yahoo 가 지금 값만 주고 지난 봉을 주지 않아 뺐다. 토픽스는 기호가 없다.)
NAVER_INDEX = {
    "KOSPI": "^KS11", "KOSDAQ": "^KQ11", ".IXIC": "^IXIC", ".NDX": "^NDX", ".DJI": "^DJI", ".DJT": "^DJT", ".INX": "^GSPC", ".VIX": "^VIX",
    ".SOX": "^SOX", ".HSI": "^HSI", ".HSCE": "^HSCE", ".SSEC": "000001.SS", ".TWII": "^TWII", ".GDAXI": "^GDAXI", ".FTSE": "^FTSE",
    ".FCHI": "^FCHI", ".STOXX50E": "^STOXX50E", ".FTMIB": "FTSEMIB.MI", ".KLSE": "^KLSE", ".JKSE": "^JKSE", ".BSESN": "^BSESN",
    ".AXJO": "^AXJO", ".MXX": "^MXX", "NQcv1": "NQ=F", "YMcv1": "YM=F", "EScv1": "ES=F", "RTYcv1": "RTY=F", "SSIcm1": "NIY=F",
}
# 종목 검색에 잘 나오지 않는 것(지수·환율·금리·원자재·가상자산)의 우리말 이름. (기호, 보여 줄 이름, 종류, 찾을 말)
KNOWN = [
    ("^KS11", "코스피", "INDEX", "kospi 종합주가지수 한국지수"), ("^KQ11", "코스닥", "INDEX", "kosdaq"),
    ("069500.KS", "KODEX 200 (코스피 200을 따라가는 ETF)", "ETF", "코스피200 kospi200"),
    ("^GSPC", "S&P 500", "INDEX", "에스앤피500 s&p sp500 spx 스탠더드앤드푸어스 미국지수"), ("^IXIC", "나스닥 종합", "INDEX", "nasdaq 나스닥종합지수"),
    ("^NDX", "나스닥 100", "INDEX", "nasdaq100"), ("^DJI", "다우존스", "INDEX", "dow 다우지수 다우존스산업평균"), ("^RUT", "러셀 2000", "INDEX", "russell2000"),
    ("^SOX", "필라델피아 반도체", "INDEX", "반도체지수 필반"), ("^VIX", "VIX 변동성 지수", "INDEX", "빅스 공포지수 변동성지수"),
    ("^N225", "닛케이 225", "INDEX", "니케이225 nikkei 일본지수"), ("1306.T", "토픽스를 따라가는 ETF (NEXT FUNDS TOPIX)", "ETF", "토픽스 topix"),
    ("^HSI", "항셍", "INDEX", "홍콩지수 hangseng"), ("^HSCE", "홍콩 H지수", "INDEX", "항셍중국기업 홍콩h"),
    ("000001.SS", "상하이 종합", "INDEX", "상해종합 중국지수"), ("399001.SZ", "선전 성분", "INDEX", "심천성분 선전지수 심천지수"),
    ("510300.SS", "CSI 300을 따라가는 ETF (화타이파인브릿지)", "ETF", "csi300"), ("^TWII", "대만 가권", "INDEX", "대만지수 가권지수"),
    ("^GDAXI", "독일 DAX", "INDEX", "닥스 독일지수"), ("^FTSE", "영국 FTSE 100", "INDEX", "영국지수"), ("^FCHI", "프랑스 CAC 40", "INDEX", "프랑스지수"),
    ("^STOXX50E", "유로스톡스 50", "INDEX", "유럽지수 유로스탁스"), ("^BSESN", "인도 센섹스", "INDEX", "sensex 인도지수"), ("^NSEI", "인도 니프티 50", "INDEX", "nifty"),
    ("^AXJO", "호주 ASX 200", "INDEX", "호주지수"), ("^BVSP", "브라질 보베스파", "INDEX", "브라질지수 bovespa"), ("^STI", "싱가포르 STI", "INDEX", "싱가포르지수"),
    ("DX-Y.NYB", "달러 지수", "INDEX", "달러인덱스 dxy"), ("KRW=X", "원/달러 환율", "CURRENCY", "달러 환율 원달러 달러원 달러환율 usdkrw"),
    ("JPY=X", "엔/달러 환율", "CURRENCY", "엔달러 달러엔 usdjpy"), ("JPYKRW=X", "원/엔 환율(1엔)", "CURRENCY", "엔화 엔 엔화환율 엔원 원엔 jpykrw"),
    ("EURKRW=X", "원/유로 환율", "CURRENCY", "유로 유로화 유로환율 원유로 유로원"), ("EURUSD=X", "달러/유로 환율", "CURRENCY", "유로달러 eurusd"),
    ("CNY=X", "위안/달러 환율", "CURRENCY", "위안 위안화 위안달러 usdcny"), ("GBPUSD=X", "달러/파운드 환율", "CURRENCY", "파운드 파운드달러 gbpusd"),
    ("^TNX", "미국 10년 국채 금리", "INDEX", "미국금리 국채금리 미국채 미국채10년 10년물 금리 국채"), ("^TYX", "미국 30년 국채 금리", "INDEX", "미국채30년 30년물"),
    ("^FVX", "미국 5년 국채 금리", "INDEX", "미국채5년 5년물"), ("^IRX", "미국 3개월 국채 금리", "INDEX", "단기금리 3개월물"),
    ("2YY=F", "미국 2년 국채 금리 선물", "FUTURE", "미국채2년 2년물"),
    ("GC=F", "금 선물", "FUTURE", "금 금값 금시세 골드 gold"), ("SI=F", "은 선물", "FUTURE", "은 은값 은시세 silver"), ("PL=F", "백금 선물", "FUTURE", "백금 platinum"),
    ("HG=F", "구리 선물", "FUTURE", "구리 구리값 copper"), ("CL=F", "WTI 원유 선물", "FUTURE", "원유 유가 석유 서부텍사스유 국제유가 wti"),
    ("BZ=F", "브렌트유 선물", "FUTURE", "브렌트 brent 북해산브렌트"), ("NG=F", "천연가스 선물", "FUTURE", "천연가스 가스"),
    ("ZC=F", "옥수수 선물", "FUTURE", "옥수수"), ("ZW=F", "밀 선물", "FUTURE", "밀 소맥"), ("ZS=F", "대두 선물", "FUTURE", "대두 콩"),
    ("ES=F", "S&P 500 선물", "FUTURE", "sp500선물 미국선물"), ("NQ=F", "나스닥 100 선물", "FUTURE", "나스닥선물"), ("YM=F", "다우 선물", "FUTURE", "다우존스선물"),
    ("BTC-USD", "비트코인(달러)", "CRYPTOCURRENCY", "비트코인 비트 bitcoin"), ("BTC-KRW", "비트코인(원)", "CRYPTOCURRENCY", "비트코인원화"),
    ("ETH-USD", "이더리움(달러)", "CRYPTOCURRENCY", "이더리움 이더 ethereum"), ("ETH-KRW", "이더리움(원)", "CRYPTOCURRENCY", "이더리움원화"),
    ("XRP-USD", "리플 XRP", "CRYPTOCURRENCY", "리플 엑스알피"), ("SOL-USD", "솔라나", "CRYPTOCURRENCY", "solana"), ("DOGE-USD", "도지코인", "CRYPTOCURRENCY", "도지 dogecoin"),
]


def _squash(x):
    return re.sub(r"[\s·/,()\-]+", "", (x or "").lower())


def _known_matches(query):
    """우리말 이름표에서 찾는다. (딱 맞는 것, 앞부분이 맞는 것)을 돌려준다. 한 글자('금', '엔')와 영문은 딱 맞을 때만."""
    q, exact, head = _squash(query), [], []
    if not q:
        return exact, head
    for sym, name, typ, words in KNOWN:
        names = [_squash(name)] + words.split()
        if q in names:
            exact.append((sym, name, typ))
        elif len(q) >= 2 and _has_non_ascii(q) and any(n.startswith(q) for n in names):
            head.append((sym, name, typ))
    return exact, head


def _naver_to_yahoo(item):
    code = (item.get("code") or "").strip()
    nation = item.get("nationCode")
    typ = (item.get("typeCode") or "").upper()
    reuters = (item.get("reutersCode") or "").strip()
    if not code:
        return None
    if item.get("category") == "index" or "INDEX" in typ or "FUTURES" in typ:
        return NAVER_INDEX.get(reuters) or NAVER_INDEX.get(code)      # 표에 없는 것은 열리지 않으므로 내놓지 않는다
    if nation == "KOR":
        if typ == "KOSDAQ":
            return code + ".KQ"
        if typ == "KOSPI":
            return code + ".KS"
        return None
    if nation == "USA":
        return code.replace(".", "-")
    if nation == "VNM":
        return code + ".VN"
    return reuters or None


def search(query):
    query = (query or "").strip()[:60]
    if not query:
        return {"items": []}

    def produce():
        items, seen = [], set()

        def add(sym, name, exch, typ, src):
            if sym and sym not in seen and SYMBOL_RE.match(sym):
                seen.add(sym)
                items.append({"symbol": sym, "name": name or sym, "exchange": exch or "", "type": typ or "", "via": src})

        # 숫자 여섯 자리, 또는 글자가 섞인 여섯 자리 코드(네 자리 숫자로 시작하고 글자가 하나는 있는 것)
        is_code = bool(re.fullmatch(KR_CODE, query.upper()))
        errors = []
        exact, head = _known_matches(query) if not is_code else ([], [])
        for sym, name, typ in exact:
            add(sym, name, KNOWN_KIND.get(typ, ""), typ, "이름표")
        if _has_non_ascii(query) or is_code:
            try:
                url = "https://m.stock.naver.com/front-api/search/autoComplete?" + urllib.parse.urlencode(
                    {"query": query, "target": "stock,index"})
                data = get_json(url, timeout=15)
                found = [(it, _naver_to_yahoo(it)) for it in ((data.get("result") or {}).get("items") or [])[:15]]
                # 지수 이름으로 찾았으면 지수를 앞에(‘나스닥’을 찾으면 나스닥이라는 회사보다 지수가 먼저)
                found.sort(key=lambda x: 0 if x[0].get("category") == "index" and _squash(x[0].get("name")).startswith(_squash(query)) else 1)
                for it, sym in found:
                    index = it.get("category") == "index"
                    add(sym, it.get("name"), it.get("typeName") or it.get("typeCode"),
                        ("FUTURE" if "FUTURES" in (it.get("typeCode") or "") else "INDEX") if index else "ETF" if it.get("isEtf") else "EQUITY", "네이버 검색")
            except UpstreamError as e:
                errors.append(e.message)
        for sym, name, typ in head:
            add(sym, name, KNOWN_KIND.get(typ, ""), typ, "이름표")
        code = query.upper()
        if is_code and not any(x["symbol"].startswith(code + ".") for x in items):
            # 시장을 확인하지 못했으면 코스피/코스닥 두 가지를 모두 후보로 올린다
            add(code + ".KS", code + " (코스피로 조회)", "코스피", "EQUITY", "코드")
            add(code + ".KQ", code + " (코스닥으로 조회)", "코스닥", "EQUITY", "코드")
        if not _has_non_ascii(query) and not is_code:
            try:
                url = "https://query1.finance.yahoo.com/v1/finance/search?" + urllib.parse.urlencode(
                    {"q": query, "quotesCount": 12, "newsCount": 0, "listsCount": 0})
                data = get_json(url, timeout=15)
                for it in data.get("quotes") or []:
                    if it.get("symbol"):
                        add(it["symbol"], it.get("longname") or it.get("shortname"), it.get("exchDisp") or it.get("exchange"),
                            it.get("quoteType"), "야후 검색")
            except UpstreamError as e:
                errors.append(e.message)
        if errors and not items:         # 찾지 못한 것이 아니라 묻지 못한 것이다. '없음'으로 기억해 두면 안 된다
            raise UpstreamError(errors[0], 502)
        return {"items": items, "errors": errors, "partial": bool(errors)}

    return cached("search2|" + query.lower(), 600, produce, complete=_whole)


KNOWN_KIND = {"INDEX": "지수", "CURRENCY": "환율", "FUTURE": "선물", "CRYPTOCURRENCY": "가상자산", "ETF": "ETF"}
_whole = lambda v: not v.get("partial")      # 일부를 받지 못한 답(partial)은 오래 두지 않는다


# ---------------------------------------------------------------- 뉴스
def news(query, lang="ko"):
    query = (query or "").strip()[:80]
    if not query:
        return {"items": []}
    loc = {"ko": ("ko", "KR", "KR:ko"), "en": ("en-US", "US", "US:en"), "ja": ("ja", "JP", "JP:ja")}.get(lang, ("ko", "KR", "KR:ko"))

    def produce():
        url = "https://news.google.com/rss/search?" + urllib.parse.urlencode(
            {"q": query, "hl": loc[0], "gl": loc[1], "ceid": loc[2]})
        raw = http_get(url, timeout=30, accept="application/rss+xml, application/xml")
        try:
            root = ET.fromstring(raw)
        except ET.ParseError:
            raise UpstreamError("뉴스 목록을 읽지 못했습니다", 502)
        items = []
        for it in root.findall("./channel/item")[:40]:
            title = (it.findtext("title") or "").strip()
            src = (it.findtext("source") or "").strip()
            if src and title.endswith(" - " + src):
                title = title[: -len(" - " + src)]
            ts = None
            try:
                ts = int(parsedate_to_datetime(it.findtext("pubDate")).timestamp())
            except Exception:
                pass
            items.append({"title": title, "source": src, "link": (it.findtext("link") or "").strip(), "t": ts})
        items.sort(key=lambda x: x["t"] or 0, reverse=True)
        return {"items": items, "query": query, "lang": lang,
                "source": "Google 뉴스 RSS 검색", "fetchedAt": int(time.time())}

    return cached("news|%s|%s" % (lang, query.lower()), 600, produce)


# ---------------------------------------------------------------- 야후 파이낸스: 재무
FUND_KEYS = [
    "TotalRevenue", "CostOfRevenue", "GrossProfit", "OperatingIncome", "EBIT", "EBITDA", "PretaxIncome", "TaxProvision",
    "NetIncome", "NetIncomeCommonStockholders", "DilutedEPS", "BasicEPS", "DilutedAverageShares", "InterestExpense",
    "ResearchAndDevelopment", "OperatingCashFlow", "CapitalExpenditure", "FreeCashFlow", "CashDividendsPaid",
    "RepurchaseOfCapitalStock", "TotalAssets", "CurrentAssets", "CurrentLiabilities", "TotalLiabilitiesNetMinorityInterest",
    "StockholdersEquity", "TotalDebt", "NetDebt", "CashAndCashEquivalents", "CashCashEquivalentsAndShortTermInvestments",
    "OrdinarySharesNumber", "ShareIssued", "RetainedEarnings", "WorkingCapital", "InvestedCapital", "Inventory",
    "AccountsReceivable", "DepreciationAndAmortization", "ReconciledDepreciation",
    "CommonStockEquity", "PreferredSharesNumber",   # 보통주 몫의 자기자본과 우선주 수(주가순자산비율·주당 값에 쓴다)
    # 금융업 가리기용(미국 밖 종목은 업종 자료가 없어 손익계산서 모양으로 가린다): 영업수익, 이자수익, 순이자이익, 보험료 수익
    "OperatingRevenue", "InterestIncome", "NetInterestIncome", "TotalPremiumsEarned",
]


# 화면의 비율 계산에 꼭 쓰는 항목. 출처가 비워 보내면 화면에 알린다
FUND_CORE = {"TotalRevenue": "매출", "EBITDA": "EBITDA", "DilutedEPS": "희석 주당순이익", "NetIncome": "순이익", "FreeCashFlow": "잉여현금흐름",
             "StockholdersEquity": "자기자본", "OrdinarySharesNumber": "주식 수"}


def _fund_fill(part):
    """출처가 비워 보낸 합계 항목을 같은 응답의 다른 항목으로 되살린다. {항목: 되살린 방법}을 돌려준다.
    2026-12-08 아침부터 Yahoo 가 매출(TotalRevenue)·EBITDA·주당순이익을 종목에 상관없이 빈 채로 보냈다. 그 전에 받아 둔 8개 종목으로 견줘 보니
    매출 = 매출총이익 + 매출원가, EBITDA = EBIT + 감가상각비가 마지막 자리까지 같았다. 은행처럼 매출원가가 없는 곳은 영업수익을 쓴다."""
    made = {}
    by = lambda k: {r["date"]: r for r in part.get(k) or [] if r.get("date")}

    def put(name, pairs, how):
        rows = []
        for d in sorted(pairs):
            src, val = pairs[d]
            rows.append({"date": d, "value": val, "currency": src.get("currency"), "period": src.get("period"), "derived": True})
        if rows:
            part[name] = rows
            made[name] = how

    if not part.get("TotalRevenue"):
        gp, cost, op, got, how = by("GrossProfit"), by("CostOfRevenue"), by("OperatingRevenue"), {}, set()
        for d in set(gp) & set(cost):
            got[d] = (gp[d], gp[d]["value"] + cost[d]["value"])
            how.add("매출총이익 + 매출원가")
        for d in set(op) - set(got):
            got[d] = (op[d], op[d]["value"])
            how.add("영업수익")
        put("TotalRevenue", got, ", ".join(sorted(how)))
    if not part.get("EBITDA"):
        ebit, da = by("EBIT"), {**by("DepreciationAndAmortization"), **by("ReconciledDepreciation")}
        put("EBITDA", {d: (ebit[d], ebit[d]["value"] + da[d]["value"]) for d in set(ebit) & set(da)}, "EBIT + 감가상각비")
    return made


def _drop_thin_da(res):
    """분기·최근 12개월의 감가상각비가 연간의 일부뿐이면, 그것으로 되살린 EBITDA 를 뺀다(그러면 화면은 연간 값을 쓴다). 뺀 기간 종류를 돌려준다.
    에코프로비엠은 연간 감가상각비가 709억(2025)인데 최근 12개월이 51억으로 왔다. 그대로 쓰면 EV/EBITDA 가 연간으로 낸 값의 두 배로 나온다."""
    def da(part):
        x = res[part]
        return {r["date"]: r["value"] for k in ("DepreciationAndAmortization", "ReconciledDepreciation") for r in x.get(k) or [] if r.get("date")}

    year, gone = da("annual"), []
    if not year:
        return gone
    for part, share in (("quarterly", 0.25), ("trailing", 1.0)):
        rows, mine = res[part].get("EBITDA") or [], da(part)
        if not rows or not rows[0].get("derived"):
            continue

        def thin(d):
            base = year[max((y for y in year if y <= d), default=min(year))]
            return base > 0 and mine.get(d, 0) < base * share * 0.4
        keep = [r for r in rows if not thin(r["date"])]
        if len(keep) < len(rows):
            gone.append(part)
            if keep:
                res[part]["EBITDA"] = keep
            else:
                del res[part]["EBITDA"]
    return gone


def yahoo_fundamentals(symbol):
    symbol = check_symbol(symbol)

    def fetch(prefix, keys):
        types = ",".join(prefix + k for k in keys)
        url = ("https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/%s?type=%s"
               "&period1=946684800&period2=%d&merge=false") % (urllib.parse.quote(symbol, safe=""), types, int(time.time()) + 86400)
        data = get_json(url)
        out = {}
        for r in ((data.get("timeseries") or {}).get("result") or []):
            typ = ((r.get("meta") or {}).get("type") or [None])[0]
            if not typ or not typ.startswith(prefix):
                continue
            rows = []
            for x in r.get(typ) or []:
                if not x:
                    continue
                val = _clean_num((x.get("reportedValue") or {}).get("raw"))
                if val is None:
                    continue
                rows.append({"date": x.get("asOfDate"), "value": val, "currency": x.get("currencyCode"),
                             "period": x.get("periodType")})
            if rows:
                rows.sort(key=lambda z: z["date"] or "")
                out[typ[len(prefix):]] = rows
        return out

    def produce():
        res = {"symbol": symbol, "annual": {}, "quarterly": {}, "trailing": {}}
        errs = []
        half = len(FUND_KEYS) // 2
        jobs = [(prefix, part) for prefix in ("annual", "quarterly", "trailing") for part in (FUND_KEYS[:half], FUND_KEYS[half:])]
        lock = threading.Lock()

        def work(prefix, keys):
            try:
                got = fetch(prefix, keys)
                with lock:
                    res[prefix].update(got)
            except UpstreamError as e:
                with lock:
                    errs.append("%s: %s" % (prefix, e.message))

        threads = [threading.Thread(target=work, args=j, daemon=True) for j in jobs]
        for th in threads:
            th.start()
        for th in threads:
            th.join(70)
        if not res["annual"] and not res["quarterly"]:
            raise UpstreamError("이 종목의 재무 자료를 받지 못했습니다 (지수·환율·일부 ETF는 재무 자료가 없습니다)", 404, {"errors": errs})
        late = [p for th, (p, _) in zip(threads, jobs) if th.is_alive()]
        with lock:
            errs += ["%s: 시간 안에 답이 오지 않았습니다" % p for p in late]
            res = {"symbol": symbol, "annual": dict(res["annual"]), "quarterly": dict(res["quarterly"]), "trailing": dict(res["trailing"])}
        money = collections.Counter(r.get("currency") for part in ("annual", "quarterly") for rows in res[part].values() for r in rows if r.get("currency"))
        filled = {p: _fund_fill(res[p]) for p in ("annual", "quarterly", "trailing")}
        thin = _drop_thin_da(res)
        got = {k for p in ("annual", "quarterly", "trailing") for k in res[p]}
        res.update({"currency": money.most_common(1)[0][0] if money else None, "errors": sorted(set(errs)), "partial": bool(errs),
                    "filled": {p: v for p, v in filled.items() if v},                    # 다른 항목으로 되살린 것: {기간 종류: {항목: 방법}}
                    "thinDepreciation": thin,                                            # 감가상각비가 일부만 와서 EBITDA 를 뺀 기간 종류
                    "empty": [] if errs else [k for k in FUND_CORE if k not in got],     # 출처가 비워 보낸 항목
                    "source": "Yahoo Finance 재무 시계열 (비공식)", "fetchedAt": int(time.time())})
        return res

    return cached("fund5|" + symbol, 3600, produce, disk_ttl=6 * 3600, complete=_whole)   # 5: 일부만 온 감가상각비로 낸 EBITDA 를 빼는 판. 4: 빈 항목을 되살리고, 일부만 받은 것은 보관하지 않고, 보통주 자기자본·우선주 수를 더 받는 판


# ---------------------------------------------------------------- 미국 SEC EDGAR
# 항목마다 쓰는 이름표. 앞에 적은 것이 우선이다. 콜론 앞이 없으면 us-gaap, 'ifrs:' 는 국제회계기준(ifrs-full)으로 내는 외국 회사의 이름표.
SEC_TAGS = {
    "revenue": ["Revenues", "RevenuesNetOfInterestExpense", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet",
                "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueGoodsNet", "ifrs:Revenue", "ifrs:RevenueFromContractsWithCustomers"],
    "netIncome": ["NetIncomeLoss", "NetIncomeLossAvailableToCommonStockholdersBasic", "ProfitLoss", "ifrs:ProfitLossAttributableToOwnersOfParent", "ifrs:ProfitLoss"],
    "operatingIncome": ["OperatingIncomeLoss", "ifrs:ProfitLossFromOperatingActivities"],
    "grossProfit": ["GrossProfit", "ifrs:GrossProfit"],
    "epsDiluted": ["EarningsPerShareDiluted", "ifrs:DilutedEarningsLossPerShare"],
    "operatingCashFlow": ["NetCashProvidedByUsedInOperatingActivities",
                          "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations", "ifrs:CashFlowsFromUsedInOperatingActivities"],
    "capex": ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets",
              "ifrs:PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities"],
    "assets": ["Assets", "ifrs:Assets"],
    "liabilities": ["Liabilities", "ifrs:Liabilities"],
    "equity": ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", "ifrs:EquityAttributableToOwnersOfParent", "ifrs:Equity"],
    "cash": ["CashAndCashEquivalentsAtCarryingValue",
             "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", "ifrs:CashAndCashEquivalents"],
    "longTermDebt": ["LongTermDebtNoncurrent", "LongTermDebt"],
    "dividendsPerShare": ["CommonStockDividendsPerShareDeclared", "CommonStockDividendsPerShareCashPaid"],
    "sharesDiluted": ["WeightedAverageNumberOfDilutedSharesOutstanding", "ifrs:AdjustedWeightedAverageShares"],
    "rnd": ["ResearchAndDevelopmentExpense", "ifrs:ResearchAndDevelopmentExpense"],
    "interestExpense": ["InterestExpense", "InterestExpenseDebt"],
}
SEC_PER_SHARE, SEC_SHARES = {"epsDiluted", "dividendsPerShare"}, {"sharesDiluted"}
SEC_QUARTERLY = ("revenue", "operatingIncome", "netIncome", "epsDiluted")     # 석 달짜리 값을 따로 내는 항목(현금흐름표는 누적으로만 낸다)
# 지주회사로 바꾸거나 합병하면서 SEC 번호(CIK)가 새로 생긴 회사: 새 번호 → 앞선 번호. 새 번호에는 그 뒤의 자료만 있다.
# 2026-12-10 에 회사 이름과 연간 순이익이 이어지는지 하나씩 확인한 것만 적었다.
SEC_BEFORE = {
    2115436: [34088],             # 엑손모빌(2026년 새 번호)
    2012383: [1364742],           # 블랙록(2024)
    1652044: [1288776],           # 알파벳 ← 구글(2015)
    1744489: [1001039],           # 디즈니(2019)
    1730168: [1649338, 1441634],  # 브로드컴 ← 브로드컴 Ltd ← 아바고(2018, 2016)
    1835632: [1058057],           # 마벨(2021)
    1739940: [701221],            # 시그나(2018)
}


def sec_cik(symbol):
    symbol = check_symbol(symbol).upper()
    if not re.fullmatch(r"[A-Z][A-Z0-9.\-]{0,9}", symbol):
        raise UpstreamError("SEC 자료는 미국 상장 종목에만 있습니다", 404)

    def produce():
        data = get_json("https://efts.sec.gov/LATEST/search-index?keysTyped=" + urllib.parse.quote(symbol))
        want = {symbol, symbol.replace("-", "."), symbol.replace(".", "-")}
        for h in ((data.get("hits") or {}).get("hits") or []):
            src = h.get("_source") or {}
            tick = [t.strip().upper() for t in re.split(r"[,\s]+", src.get("tickers") or "") if t.strip()]
            if want & set(tick):
                return {"cik": int(h["_id"]), "entity": src.get("entity")}
        raise UpstreamError("SEC에서 이 종목을 찾지 못했습니다 (미국 상장 종목만 지원)", 404)

    return cached("cik|" + symbol, 86400, produce, disk_ttl=30 * 86400)


def _day_gap(a, b):
    """'YYYY-MM-DD' 두 날짜 사이의 날 수(b − a). 못 읽으면 None."""
    try:
        return (datetime.date.fromisoformat(b) - datetime.date.fromisoformat(a)).days
    except (TypeError, ValueError):
        return None


def _sec_points(units, lo, hi, forms):
    """기간 길이가 lo~hi 일인 값(잔액처럼 시작일이 없는 값은 그대로)을 끝 날짜별로 하나씩 남긴다. 같은 날짜가 여럿이면 가장 늦게 낸 서류의 값."""
    best = {}
    for u in units:
        form = u.get("form") or ""
        if not form.startswith(forms):
            continue
        end, start, val = u.get("end"), u.get("start"), _clean_num(u.get("val"))
        if not end or val is None:
            continue
        if start:
            days = _day_gap(start, end)
            if days is None or days < lo or days > hi:
                continue
        prev = best.get(end)
        if prev is None or (u.get("filed") or "") > (prev.get("filed") or ""):
            best[end] = {"date": end, "start": start, "value": val, "filed": u.get("filed"), "form": form, "accn": u.get("accn")}
    return [best[k] for k in sorted(best)]


def _annual_points(units):
    """연간 보고서(10-K, 20-F, 40-F)의 값만 골라 회계연도 끝 날짜별로 하나씩 남긴다. 기간 값(매출 등)은 약 1년짜리만 쓴다."""
    return _sec_points(units, 340, 380, ("10-K", "20-F", "40-F"))


def _quarter_points(units):
    """석 달짜리 값(13주 또는 14주). 4분기는 따로 내지 않는 회사가 많아, 화면에서 연간 값에서 앞 세 분기를 빼 셈한다."""
    return _sec_points([u for u in units if u.get("start")], 80, 100, ("10-Q", "10-K", "20-F", "40-F", "6-K", "8-K"))


def _sec_units(all_facts, tag, unit):
    """이름표 하나의 원자료 줄. 번호가 바뀐 회사는 앞선 번호의 줄까지 이어 붙인다."""
    tax, name = ("ifrs-full", tag[5:]) if tag.startswith("ifrs:") else ("us-gaap", tag)
    rows = []
    for facts in all_facts:
        rows += (((facts.get(tax) or {}).get(name) or {}).get("units") or {}).get(unit) or []
    return rows


def _sec_currency(all_facts):
    """회사가 보고에 쓰는 통화. 외국 회사는 달러로 바꾼 참고 값을 같이 내기도 해서(해마다 환율이 달라 추이로 쓰면 안 된다), 연간 값이 가장 많은 통화를 고른다."""
    n = collections.Counter()
    for tag in SEC_TAGS["revenue"] + SEC_TAGS["netIncome"] + SEC_TAGS["assets"]:
        tax, name = ("ifrs-full", tag[5:]) if tag.startswith("ifrs:") else ("us-gaap", tag)
        for facts in all_facts:
            for unit, rows in (((facts.get(tax) or {}).get(name) or {}).get("units") or {}).items():
                if re.fullmatch(r"[A-Z]{3}", unit):
                    n[unit] += len(_annual_points(rows))
    top = max(n.values(), default=0)
    # 같은 수라면 달러가 아닌 쪽(달러는 참고 값일 때가 많다)
    return next((u for u in sorted(n, key=lambda u: (u == "USD", u)) if n[u] == top), "USD") if top else "USD"


SEC_SAME = 0.02    # 같은 날짜의 두 이름표 값이 이만큼 안에서 같으면 같은 뜻으로 보고 잇는다


def _sec_series(all_facts, tags, unit, pick):
    """여러 이름표의 값을 하나로 잇는다. (줄들, 쓴 이름표, 뜻이 달라 잇지 않은 이름표)를 돌려준다.
    - 바탕은 가장 최근 값이 있는 이름표 가운데 우선순위가 앞선 것. 다만 '매출' 이름표가 고객 계약 매출보다 작으면 일부만 적은 것이므로 큰 쪽을 쓴다.
    - 나머지는 빠진 해에만 채우되, 겹치는 해의 값이 모두 다르고 가장 최근 것이 2% 넘게 다르면 뜻이 다른 것이라 잇지 않는다.
      (버크셔의 고객 계약 매출에는 보험료가 빠져 있고, 필립모리스의 옛 매출에는 소비세가 들어 있다. 이으면 없던 급변이 생긴다.)"""
    got = [(tag, {p["date"]: p for p in pick(_sec_units(all_facts, tag, unit))}) for tag in tags]
    got = [(tag, pts) for tag, pts in got if pts]
    if not got:
        return [], [], []
    last = max(max(pts) for _, pts in got)
    top = [(tag, pts) for tag, pts in got if _day_gap(max(pts), last) <= 20]
    base = top[0]
    if base[0] == "Revenues":
        for tag, pts in top[1:]:
            d = max(set(pts) & set(base[1]), default=None)
            if tag == "RevenueFromContractWithCustomerExcludingAssessedTax" and d and pts[d]["value"] > base[1][d]["value"] * (1 + SEC_SAME):
                base = (tag, pts)
    out, used, left = {d: dict(p, tag=base[0]) for d, p in base[1].items()}, [base[0]], []
    for tag, pts in got:
        if tag == base[0]:
            continue
        both = sorted(set(pts) & set(out), reverse=True)
        if both:
            gap = lambda d: abs(pts[d]["value"] - out[d]["value"]) / (max(abs(pts[d]["value"]), abs(out[d]["value"])) or 1)
            # 가장 최근에 겹치는 해가 비슷하거나, 어느 한 해라도 값이 똑같으면 같은 뜻이다(뒤의 차이는 다시 셈한 값).
            if gap(both[0]) > SEC_SAME and min(map(gap, both)) > 0.001:
                if set(pts) - set(out):
                    left.append(tag)
                continue
        # 회계연도 끝이 며칠 다른 같은 해(정정)를 두 번 넣지 않는다
        new = {d: p for d, p in pts.items() if d not in out and all(abs(_day_gap(d, x)) > 20 for x in out)}
        if new:
            out.update({d: dict(p, tag=tag) for d, p in new.items()})
            used.append(tag)
    return [out[d] for d in sorted(out)], used, left


def sec_facts(symbol):
    info = sec_cik(symbol)

    def get(cik):
        return get_json("https://data.sec.gov/api/xbrl/companyfacts/CIK%010d.json" % cik, timeout=60)

    def produce():
        try:
            data = get(info["cik"])
            if not isinstance(data, dict) or not isinstance(data.get("facts"), dict):    # 모자란 답을 '자료 없음'으로 저장해 두지 않는다
                raise UpstreamError("SEC 의 답에 재무 자료 칸이 없습니다. 잠시 뒤 다시 시도해 주세요", 502)
        except UpstreamError as e:
            if (e.detail or {}).get("upstream_status") == 404:   # ETF·펀드처럼 재무제표를 XBRL 로 내지 않는 곳
                raise UpstreamError("SEC 에 이 종목의 XBRL 재무 자료가 없습니다 (ETF·펀드 등)", 404)
            raise
        all_facts, before, lost = [data.get("facts") or {}], [], False
        for cik in SEC_BEFORE.get(info["cik"], []):
            try:
                d = get(cik)
                all_facts.append(d.get("facts") or {})
                before.append({"cik": cik, "name": d.get("entityName")})
            except UpstreamError:
                lost = True
        cur = _sec_currency(all_facts)
        series, used, cut, quarterly = {}, {}, {}, {}
        for name, tags in SEC_TAGS.items():
            unit = cur + "/shares" if name in SEC_PER_SHARE else "shares" if name in SEC_SHARES else cur
            rows, tags_used, left = _sec_series(all_facts, tags, unit, _annual_points)
            if rows:
                series[name], used[name] = rows, sorted(tags_used)
                if left:
                    cut[name] = left
            if name in SEC_QUARTERLY:
                rows, _, _ = _sec_series(all_facts, tags, unit, _quarter_points)
                if rows:
                    quarterly[name] = [{k: p[k] for k in ("date", "start", "value", "filed", "form")} for p in rows]
        if not series:
            raise UpstreamError("SEC 에 이 종목의 연간 재무 자료가 없습니다", 404)
        shares = None
        dei = ((data.get("facts") or {}).get("dei") or {}).get("EntityCommonStockSharesOutstanding")
        if dei:
            pts = []
            for u in (dei.get("units") or {}).get("shares") or []:
                v = _clean_num(u.get("val"))
                if v and u.get("end"):
                    pts.append((u["end"], v))
            if pts:
                pts.sort()
                shares = {"date": pts[-1][0], "value": pts[-1][1]}
        return {"symbol": symbol.upper(), "cik": info["cik"], "entity": data.get("entityName") or info.get("entity"), "currency": cur,
                "series": series, "quarterly": quarterly, "tagsUsed": used, "tagsCut": cut, "before": before, "partial": lost,
                "sharesOutstanding": shares,
                "source": "미국 SEC EDGAR XBRL companyfacts (공식, 무료)", "fetchedAt": int(time.time())}

    return cached("secfacts2|%d" % info["cik"], 6 * 3600, produce, disk_ttl=24 * 3600, complete=_whole)


SEC_MAIN = re.compile(r"(10-K|10-Q|8-K|20-F|40-F|6-K|DEF 14A|DEFM14A|S-1|S-3|S-4|F-1|F-3|F-4|SC 13D|SC 13E3|SC TO|SCHEDULE 13D)")    # 정기·수시 보고, 주총 자료, 증권 신고, 5% 넘는 경영 참여 보유
# 그 밖의 서류는 갈래마다 최근 것만 준다. 은행은 상품 안내(424B 등)를 하루에도 수십 건씩 내서, 한데 묶어 세면 내부자 거래가 밀려난다
SEC_MINOR = [(re.compile(r"(3|4|5|144)(/A)?$"), 200), (re.compile(r"(SC 13|SCHEDULE 13|13F)"), 200), (re.compile(r""), 100)]


def _sec_rows(cik, rec):
    """EDGAR 제출 목록(칸마다 배열)을 줄로 바꾼다."""
    n, rows = len(rec.get("form") or []), []
    col = lambda k: rec.get(k) or [""] * n
    for i in range(n):
        acc, doc = rec["accessionNumber"][i], col("primaryDocument")[i]
        url = "https://www.sec.gov/Archives/edgar/data/%d/%s/%s" % (cik, acc.replace("-", ""), doc) if doc else \
              "https://www.sec.gov/Archives/edgar/data/%d/%s.txt" % (cik, acc)
        rows.append({"form": rec["form"][i], "filed": rec["filingDate"][i], "period": col("reportDate")[i],
                     "desc": col("primaryDocDescription")[i], "items": col("items")[i], "url": url})
    return rows


def _sec_submissions(cik, name=None):
    data = get_json("https://data.sec.gov/submissions/" + (name or "CIK%010d.json" % cik), timeout=60)
    rec = data if name else ((data.get("filings") or {}) if isinstance(data, dict) else {}).get("recent")
    if not isinstance(rec, dict) or not isinstance(rec.get("form"), list):     # 빈 목록은 정상이지만 칸이 없는 답은 '0건'이 아니다
        raise UpstreamError("SEC 의 답에 공시 목록이 없습니다. 잠시 뒤 다시 시도해 주세요", 502)
    return data


def sec_filings(symbol, older=False):
    """공시 목록. 정기·수시 보고는 EDGAR 가 첫 답에 준 것을 모두, 잔 서류는 갈래마다 최근 것만 준다(SEC_MINOR).
    older 면 그보다 오래된 묶음(1990년대까지)과 번호가 바뀌기 전의 것까지 받아 정기·수시 보고만 돌려준다."""
    info = sec_cik(symbol)
    count = lambda rows: dict(collections.Counter(r["form"] for r in rows))

    def recent():
        data = _sec_submissions(info["cik"])
        rows = _sec_rows(info["cik"], (data.get("filings") or {}).get("recent") or {})
        seen, cut, keep = collections.Counter(), 0, []
        for r in rows:
            if not SEC_MAIN.match(r["form"]):
                k = next(i for i, (pat, _) in enumerate(SEC_MINOR) if pat.match(r["form"]))
                seen[k] += 1
                if seen[k] > SEC_MINOR[k][1]:
                    cut += 1
                    continue
            keep.append(r)
        files = [f for f in ((data.get("filings") or {}).get("files") or []) if re.fullmatch(r"CIK\d{10}-submissions-\d{3}\.json", f.get("name") or "")]
        return {"symbol": symbol.upper(), "cik": info["cik"], "name": data.get("name"),
                "sic": data.get("sicDescription"), "fiscalYearEnd": data.get("fiscalYearEnd"),
                "filings": keep, "counts": count(rows), "cutMinor": cut,
                "older": [{"name": f["name"], "count": f.get("filingCount"), "from": f.get("filingFrom"), "to": f.get("filingTo")} for f in files],
                "before": SEC_BEFORE.get(info["cik"], []),
                "source": "미국 SEC EDGAR submissions (공식, 무료)", "fetchedAt": int(time.time())}

    def old():
        first = cached("secfil3|%d" % info["cik"], 3600, recent, disk_ttl=6 * 3600)
        jobs = {f["name"]: (lambda n=f["name"]: _sec_rows(info["cik"], _sec_submissions(info["cik"], n))) for f in first["older"]}

        def whole_of(cik):
            data = _sec_submissions(cik)
            rows = _sec_rows(cik, (data.get("filings") or {}).get("recent") or {})
            for f in (data.get("filings") or {}).get("files") or []:
                if re.fullmatch(r"CIK\d{10}-submissions-\d{3}\.json", f.get("name") or ""):
                    rows += _sec_rows(cik, _sec_submissions(cik, f["name"]))
            return rows
        for cik in first["before"]:
            jobs["CIK%d" % cik] = lambda c=cik: whole_of(c)
        if not jobs:
            return {"symbol": symbol.upper(), "filings": [], "errors": {}, "fetchedAt": int(time.time())}
        res, errs = _parallel(jobs, wait=100)
        if not res:
            raise UpstreamError("오래된 공시를 받지 못했습니다: %s" % "; ".join(errs.values())[:200], 502)
        rows = [r for part in res.values() for r in part if SEC_MAIN.match(r["form"])]
        rows.sort(key=lambda r: r["filed"], reverse=True)
        return {"symbol": symbol.upper(), "filings": rows, "counts": count(rows), "errors": errs, "partial": bool(errs),
                "source": "미국 SEC EDGAR submissions (공식, 무료)", "fetchedAt": int(time.time())}

    if older:
        return cached("secold|%d" % info["cik"], 6 * 3600, old, disk_ttl=7 * 86400, complete=_whole)
    return cached("secfil3|%d" % info["cik"], 3600, recent, disk_ttl=6 * 3600)


# ---------------------------------------------------------------- 네이버 금융 (한국 종목 교차 확인)
def naver_daily(code, start, end):
    if not re.fullmatch(KR_CODE, code or ""):
        raise UpstreamError("한국 종목코드는 여섯 자리입니다(예: 005930, 0193W0)", 400)
    if not re.fullmatch(r"\d{8}", start or "") or not re.fullmatch(r"\d{8}", end or ""):
        raise UpstreamError("날짜 형식은 YYYYMMDD 입니다", 400)

    def produce():
        return {"code": code, "rows": _naver_rows(code, start, end), "source": "네이버 금융 차트 (비공식)", "fetchedAt": int(time.time())}

    return cached("naver|%s|%s|%s" % (code, start, end), 300, produce)


def _naver_rows(code, start, end, timeout=20, retries=1):
    """네이버 일봉의 줄들. 거래가 없던 날(거래정지 등)은 출처가 시가·고가·저가를 0 으로 준다. 그런 날은 종가로 채우고 noTrade 로 알린다."""
    url = ("https://fchart.stock.naver.com/siseJson.nhn?symbol=%s&requestType=1&startTime=%s&endTime=%s&timeframe=day"
           % (code, start, end))
    raw = http_get(url, timeout=timeout, retries=retries).decode("utf-8", "replace")
    rows = []
    for m in re.finditer(r'\[\s*"(\d{8})"\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\]', raw):
        got = _price_row(*(float(m.group(k)) for k in (2, 3, 4, 5)))
        if got:
            (o, h, l, c), cells = got
            rows.append({"date": m.group(1), "o": o, "h": h, "l": l, "c": c, "v": float(m.group(6)),
                         "foreign": float(m.group(7)) if m.group(7) else None, "noTrade": bool(cells)})
    return rows


# ---------------------------------------------------------------- 가상자산 호가창
def orderbook(exchange, symbol, limit=20):
    exchange = (exchange or "binance").lower()
    symbol = (symbol or "").upper()
    limit = max(5, min(int(limit or 20), 100))
    if not re.fullmatch(r"[A-Z0-9\-]{3,20}", symbol):
        raise UpstreamError("거래쌍 형식이 올바르지 않습니다", 400)

    def produce():
        extra = None
        if exchange == "binance":
            lim = min([5, 10, 20, 50, 100], key=lambda x: (x < limit, abs(x - limit)))
            d = get_json("https://api.binance.com/api/v3/depth?symbol=%s&limit=%d" % (symbol, lim), timeout=8, retries=0)
            bids = [[float(p), float(q)] for p, q in d.get("bids", [])]
            asks = [[float(p), float(q)] for p, q in d.get("asks", [])]
            name = "Binance 공개 호가 (REST)"
        elif exchange == "upbit":
            d = get_json("https://api.upbit.com/v1/orderbook?markets=%s" % symbol, timeout=8, retries=0)
            if not d:
                raise UpstreamError("호가를 받지 못했습니다", 404)
            units = d[0].get("orderbook_units", [])[:limit]
            bids = [[float(u["bid_price"]), float(u["bid_size"])] for u in units]
            asks = [[float(u["ask_price"]), float(u["ask_size"])] for u in units]
            name = "업비트 공개 호가 (REST)"
        elif exchange == "krx":
            if not re.fullmatch(KR_CODE, symbol):
                raise UpstreamError("한국 종목코드는 여섯 자리입니다 (예: 005930, 0193W0)", 400)
            d = get_json("https://m.stock.naver.com/api/stock/%s/askingPrice" % symbol, timeout=8, retries=0)
            pair = lambda u: [_num(u.get("price")), _num(u.get("count"))]
            asks = sorted([x for x in map(pair, d.get("sellInfo") or []) if x[0] and x[1] is not None], key=lambda x: x[0])
            bids = sorted([x for x in map(pair, d.get("buyInfos") or []) if x[0] and x[1] is not None], key=lambda x: -x[0])
            if not asks and not bids:
                raise UpstreamError("호가를 받지 못했습니다(장이 열리기 전이거나 없는 종목)", 404)
            name = "네이버 금융 호가 (비공식)"
            extra = {"prevClose": _num(d.get("lastClosePrice")), "totalAsk": _num(d.get("totalSell")),
                     "totalBid": _num(d.get("totalBuy"))}
        else:
            raise UpstreamError("지원하지 않는 거래소입니다", 400)
        return {"exchange": exchange, "symbol": symbol, "bids": bids, "asks": asks, "source": name, "extra": extra,
                "fetchedAt": time.time()}

    return cached("ob|%s|%s|%d" % (exchange, symbol, limit), 1.5 if exchange == "krx" else 0.8, produce)


# ---------------------------------------------------------------- 나스닥 공개 주소 (미국 상장 종목)
# 나스닥 사이트가 자기 화면에 쓰는 주소다(비공식). 열쇠 없이 답한다. 옵션 시세는 지연 시세다.
US_SYM_RE = re.compile(r"^[A-Z][A-Z0-9]{0,5}(?:[.\-][A-Z]{1,2})?$")
_MONTH_NUM = {m: i + 1 for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}


def _us_symbol(sym):
    sym = (sym or "").strip().upper()
    if not US_SYM_RE.match(sym):
        raise UpstreamError("미국 상장 종목만 됩니다 (예: AAPL, SPY)", 400)
    return sym.replace("-", ".")


def _num(s):
    """'$1,234.5', '(948,720)', '1.919%', '--', 'N/A' 같은 글자를 숫자로 바꾼다. 못 읽으면 None."""
    if s is None or isinstance(s, bool):
        return None
    if isinstance(s, (int, float)):
        return _clean_num(s)
    t = str(s).strip()
    if not t or t in ("--", "-", "N/A", "n/a", "NA", "NaN"):
        return None
    neg = t.startswith("(") and t.endswith(")")
    t = t.strip("()").replace("$", "").replace(",", "").replace("%", "").strip()
    try:
        f = _clean_num(float(t))
    except ValueError:
        return None
    return -f if (neg and f is not None) else f


def _iso_mdy(s):
    """'12/01/2026', '1/29/2026' -> '2026-12-01'"""
    m = re.fullmatch(r"\s*(\d{1,2})/(\d{1,2})/(\d{4})\s*", s or "")
    return "%s-%02d-%02d" % (m.group(3), int(m.group(1)), int(m.group(2))) if m else None


def _iso_mon_d_y(s):
    """'December 18, 2026', 'Dec 18, 2026' -> '2026-12-18'"""
    m = re.search(r"([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})", s or "")
    if not m or m.group(1).lower() not in _MONTH_NUM:
        return None
    return "%s-%02d-%02d" % (m.group(3), _MONTH_NUM[m.group(1).lower()], int(m.group(2)))


def _occ(url):
    """옵션 기호 끝부분 'aapl--261218c00300000' -> ('2026-12-18', 300.0)"""
    m = re.search(r"(\d{2})(\d{2})(\d{2})[cp](\d{8})$", url or "")
    if not m:
        return None, None
    return "20%s-%s-%s" % (m.group(1), m.group(2), m.group(3)), int(m.group(4)) / 1000.0


def _nq(path, timeout=30):
    j = get_json("https://api.nasdaq.com/api" + path, timeout=timeout, retries=1)
    data = j.get("data") if isinstance(j, dict) else None
    if data is None:
        msgs, codes = [], set()
        if isinstance(j, dict):
            for m in ((j.get("status") or {}).get("bCodeMessage") or []):
                if isinstance(m, dict):
                    codes.add(str(m.get("code")))
                    if m.get("errorMessage"):
                        msgs.append(str(m["errorMessage"]))
        tail = " (%s)" % "; ".join(msgs)[:120] if msgs else ""
        if "1000" in codes:       # 1000 = '잠시 뒤 다시 해 보라'. 없는 종목이라는 뜻이 아니다
            raise UpstreamError("나스닥 공개 주소가 이 자료를 지금 내주지 못합니다" + tail, 502)
        raise UpstreamError("나스닥 공개 주소에 이 종목의 자료가 없습니다" + tail, 404)
    return data


def _nq_any(sym, tmpl, timeout=30, ok=None):
    """주식으로 물어보고, 답을 얻지 못하면 ETF 로 한 번 더 물어본다. (자료, 자산 종류)를 돌려준다.
    둘 다 안 되면 '지금 못 준다'는 답을 '없는 종목'보다 먼저 알린다(버크셔 BRK.B 의 옵션이 이런 답을 준다)."""
    fails = []
    for cls in ("stocks", "etf"):
        try:
            d = _nq(tmpl % {"sym": urllib.parse.quote(sym), "cls": cls}, timeout=timeout)
        except UpstreamError as e:
            if e.status != 404 and (e.detail or {}).get("upstream_status"):
                raise              # 연결·요청 제한 같은 실패는 ETF 로 물어도 같다
            fails.append(e)
            continue
        if ok is None or ok(d):
            return d, cls
        fails.append(UpstreamError("나스닥 공개 주소에 이 종목의 자료가 없습니다", 404))
    raise next((e for e in fails if e.status != 404), fails[0])


def _parallel(jobs, wait=75):
    """jobs: {이름: 함수}. 한꺼번에 돌려 (결과, 오류 글)을 돌려준다. 모두 합쳐 wait 초까지만 기다리고, 그때까지 오지 않은 것은 오류로 적는다.
    돌려준 뒤에 끝난 일이 이미 저장한 답을 고치지 않도록 그 순간의 것을 복사해 준다."""
    res, errs = {}, {}

    def run(name, fn):
        try:
            res[name] = fn()
        except UpstreamError as e:
            errs[name] = e.message
        except Exception as e:
            errs[name] = "출처의 답을 읽지 못했습니다 (%s)" % e.__class__.__name__

    threads = [threading.Thread(target=run, args=(n, f), daemon=True) for n, f in jobs.items()]
    for th in threads:
        th.start()
    until = time.time() + wait
    for th in threads:
        th.join(max(0.0, until - time.time()))
    got, lost = dict(res), dict(errs)      # run 이 쓰는 이름(res, errs)에 다시 담으면 늦은 일이 새 것에 적는다
    for name in jobs:
        if name not in got and name not in lost:
            lost[name] = "시간 안에 답이 오지 않았습니다"
    return got, lost


def _or_none(fn):
    """'자료가 없다'는 답(404)은 실패가 아니라 없음(None)이다. 다시 물어도 같으므로 '일부만 받음'으로 치지 않는다."""
    def run():
        try:
            return fn()
        except UpstreamError as e:
            if e.status == 404:
                return None
            raise
    return run


def us_options(symbol, expiry=None):
    """옵션 시세. expiry 가 없으면 모든 만기의 등가 근처 행사가, 있으면 그 만기의 모든 행사가."""
    sym = _us_symbol(symbol)
    if expiry is not None and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", expiry):
        raise UpstreamError("만기 날짜 형식은 YYYY-MM-DD 입니다", 400)

    def side(r, p):
        return [_num(r.get(p + "Last")), _num(r.get(p + "Bid")), _num(r.get(p + "Ask")),
                _num(r.get(p + "Volume")), _num(r.get(p + "Openinterest"))]

    def produce():
        frm, to, money = (expiry, expiry, "all") if expiry else ("all", "undefined", "at")
        tmpl = ("/quote/%(sym)s/option-chain?assetclass=%(cls)s&limit=4000&fromdate=" + frm + "&todate=" + to +
                "&excode=oprac&callput=callput&money=" + money + "&type=all")
        d, cls = _nq_any(sym, tmpl, timeout=60, ok=lambda x: bool(((x.get("table") or {}).get("rows"))))
        rows, group = [], None
        for r in d["table"]["rows"]:
            if r.get("expirygroup"):
                group = _iso_mon_d_y(r["expirygroup"])
                continue
            e, k = _occ(r.get("drillDownURL"))
            k2 = _num(r.get("strike"))
            e = e or group
            k = k2 if k2 is not None else k
            if not e or k is None:
                continue
            rows.append({"e": e, "k": k, "c": side(r, "c_"), "p": side(r, "p_")})
        m = re.search(r"\$([\d,]+(?:\.\d+)?)\s*\(AS OF ([^)]+)\)", d.get("lastTrade") or "")
        return {"symbol": sym, "assetClass": cls, "expiry": expiry,
                "spot": _num(m.group(1)) if m else None, "asOf": m.group(2) if m else None,
                "expiries": sorted({r["e"] for r in rows}), "total": d.get("totalRecord"), "rows": rows,
                "side": ["last", "bid", "ask", "volume", "openInterest"],
                "source": "나스닥 공개 옵션 시세 (비공식, 지연 시세)", "fetchedAt": int(time.time())}

    return cached("nqopt|%s|%s" % (sym, expiry or "near"), 180, produce)


_POS_KEY = {"Increased Positions": "increased", "Decreased Positions": "decreased", "Held Positions": "held",
            "Total Institutional Shares": "total", "New Positions": "new", "Sold Out Positions": "soldOut"}


def us_holders(symbol):
    sym = _us_symbol(symbol)

    def produce():
        d = _nq("/company/%s/institutional-holdings?limit=40&type=TOTAL&sortColumn=marketValue&sortOrder=DESC"
                % urllib.parse.quote(sym))
        summ = d.get("ownershipSummary") or {}
        val = lambda k: _num((summ.get(k) or {}).get("value"))
        positions = []
        for block in ("activePositions", "newSoldOutPositions"):
            for r in ((d.get(block) or {}).get("rows") or []):
                positions.append({"key": _POS_KEY.get(r.get("positions"), r.get("positions")),
                                  "holders": _num(r.get("holders")), "shares": _num(r.get("shares"))})
        ht = d.get("holdingsTransactions") or {}
        holders = []
        for r in ((ht.get("table") or {}).get("rows") or []):
            holders.append({"name": r.get("ownerName"), "date": _iso_mdy(r.get("date")), "shares": _num(r.get("sharesHeld")),
                            "change": _num(r.get("sharesChange")), "changePct": _num(r.get("sharesChangePCT")),
                            "valueK": _num(r.get("marketValue"))})
        if not holders and val("SharesOutstandingPCT") is None:
            raise UpstreamError("이 종목의 기관 보유 자료가 없습니다", 404)
        return {"symbol": sym, "instPct": val("SharesOutstandingPCT"), "sharesOutMil": val("ShareoutstandingTotal"),
                "holdingsValueMil": val("TotalHoldingsValue"), "positions": positions,
                "total": _num(ht.get("totalRecords")), "holders": holders,
                "source": "나스닥 공개 기관 보유 자료 (비공식, 분기 보고 13F 를 모은 것)", "fetchedAt": int(time.time())}

    return cached("nqhold|%s" % sym, 3600, produce, disk_ttl=12 * 3600)


def us_insiders(symbol):
    sym = _us_symbol(symbol)

    def produce():
        d = _nq("/company/%s/insider-trades?limit=300&type=ALL&sortColumn=lastDate&sortOrder=DESC" % urllib.parse.quote(sym))

        def table(block):
            out = {}
            for r in ((d.get(block) or {}).get("rows") or []):
                out[r.get("insiderTrade")] = [_num(r.get("months3")), _num(r.get("months12"))]
            return out

        tt = d.get("transactionTable") or {}
        rows = []
        for r in ((tt.get("table") or {}).get("rows") or []):
            rows.append({"insider": r.get("insider"), "relation": r.get("relation"), "date": _iso_mdy(r.get("lastDate")),
                         "type": r.get("transactionType"), "own": r.get("ownType"), "shares": _num(r.get("sharesTraded")),
                         "price": _num(r.get("lastPrice")), "held": _num(r.get("sharesHeld"))})
        n, s = table("numberOfTrades"), table("numberOfSharesTraded")
        if not rows and not n:
            raise UpstreamError("이 종목의 내부자 거래 자료가 없습니다", 404)
        return {"symbol": sym,
                "counts": {"buys": n.get("Number of Open Market Buys"), "sells": n.get("Number of Sells"),
                           "total": n.get("Total Insider Trades")},
                "shares": {"bought": s.get("Number of Shares Bought"), "sold": s.get("Number of Shares Sold"),
                           "total": s.get("Total Shares Traded"), "net": s.get("Net Activity")},
                "total": _num(tt.get("totalRecords")), "rows": rows,
                "source": "나스닥 공개 내부자 거래 자료 (비공식, SEC Form 4 를 모은 것)", "fetchedAt": int(time.time())}

    return cached("nqins300|%s" % sym, 3600, produce, disk_ttl=6 * 3600)   # 이름의 300: 80건만 받던 때의 보관분을 쓰지 않게


def _us_summary_raw(sym):
    d, cls = _nq_any(sym, "/quote/%(sym)s/summary?assetclass=%(cls)s", ok=lambda x: bool(x.get("summaryData")))
    sd = d.get("summaryData") or {}
    txt = lambda k: (sd.get(k) or {}).get("value")
    clean = lambda v: None if v in (None, "", "N/A", "--") else v
    return {"assetClass": cls, "marketCap": _num(txt("MarketCap")), "sector": clean(txt("Sector")), "industry": clean(txt("Industry")),
            "target1y": _num(txt("OneYrTarget")), "annualDividend": _num(txt("AnnualizedDividend")),
            "dividendYieldPct": _num(txt("Yield")), "exDividend": _iso_mon_d_y(txt("ExDividendDate")),
            "exchange": clean(txt("Exchange")), "aum": _num(txt("AUM")), "expenseRatioPct": _num(txt("ExpenseRatio"))}


def us_summary(symbol):
    sym = _us_symbol(symbol)

    def produce():
        out = _us_summary_raw(sym)
        out.update(symbol=sym, source="나스닥 공개 종목 요약 (비공식)", fetchedAt=int(time.time()))
        return out

    return cached("nqsum|%s" % sym, 1800, produce, disk_ttl=6 * 3600)


def us_earnings(symbol):
    """분기 실적과 예상치 비교, 앞으로의 예상치, 발표 예정일(출처에 있을 때만)."""
    sym = _us_symbol(symbol)
    q = urllib.parse.quote(sym)

    def produce():
        res, errs = _parallel({
            "surprise": _or_none(lambda: _nq("/company/%s/earnings-surprise" % q)),
            "forecast": _or_none(lambda: _nq("/analyst/%s/earnings-forecast" % q)),
            "date": _or_none(lambda: _nq("/analyst/%s/earnings-date" % q)),
            "summary": _or_none(lambda: _us_summary_raw(sym)),
        })
        if not res.get("surprise") and not res.get("forecast"):
            if "surprise" in res and "forecast" in res:
                raise UpstreamError("이 종목의 실적 예상 자료가 없습니다 (ETF·펀드 등)", 404)
            raise UpstreamError("실적 예상 자료를 받지 못했습니다: %s" % "; ".join(dict.fromkeys(errs.values()))[:200], 502)
        surprise = []
        for r in (((res.get("surprise") or {}).get("earningsSurpriseTable") or {}).get("rows") or []):
            surprise.append({"quarter": r.get("fiscalQtrEnd"), "reported": _iso_mdy(r.get("dateReported")), "eps": _num(r.get("eps")),
                             "consensus": _num(r.get("consensusForecast")), "surprisePct": _num(r.get("percentageSurprise"))})

        def fc(block):
            out = []
            for r in (((res.get("forecast") or {}).get(block) or {}).get("rows") or []):
                out.append({"end": r.get("fiscalEnd"), "consensus": _num(r.get("consensusEPSForecast")), "high": _num(r.get("highEPSForecast")),
                            "low": _num(r.get("lowEPSForecast")), "n": _num(r.get("noOfEstimates")),
                            "up": _num(r.get("up")), "down": _num(r.get("down"))})
            return out

        dt = res.get("date") or {}
        ann = dt.get("announcement") or ""
        nxt = _iso_mon_d_y(ann.split(":", 1)[1]) if ":" in ann else None
        return {"symbol": sym, "surprise": surprise, "quarterly": fc("quarterlyForecast"), "yearly": fc("yearlyForecast"),
                "nextDate": nxt, "summary": res.get("summary"), "errors": errs, "partial": bool(errs),
                "source": "나스닥 공개 실적 자료 (비공식, 예상치는 Zacks 가 모은 값이라고 나스닥이 밝힘)", "fetchedAt": int(time.time())}

    return cached("nqearn2|%s" % sym, 3600, produce, disk_ttl=6 * 3600, complete=_whole)


CAL_COLUMNS = ["symbol", "name", "time", "marketCap", "epsForecast", "estimates", "fiscalQuarter", "lastYearEps", "lastYearDate"]


def us_calendar(days=10, symbols=None, back=0):
    """오늘보다 back 일 앞에서 시작해 평일 days 일 동안의 미국 실적 발표 달력. 하루에 시가총액 큰 순서로 120개와 symbols 에 적은 종목."""
    days, back = max(1, min(int(days or 10), 15)), max(0, min(int(back or 0), 7))
    want = {s.strip().upper().replace("-", ".") for s in (symbols or "").split(",") if s.strip()}
    t = time.time() - 5 * 3600 - back * 86400   # 미국 동부 날짜(하루 경계만 쓰므로 서머타임 한 시간은 따지지 않는다)
    dates = []
    while len(dates) < days:
        tm = time.gmtime(t)
        if tm.tm_wday < 5:
            dates.append(time.strftime("%Y-%m-%d", tm))
        t += 86400

    def one(date):
        def produce():
            d = _nq("/calendar/earnings?date=%s" % date, timeout=30)
            rows = []
            for r in (d.get("rows") or []):
                tc = r.get("time") or ""
                rows.append([r.get("symbol"), r.get("name"), "pre" if "pre" in tc else "after" if "after" in tc else "",
                             _num(r.get("marketCap")), _num(r.get("epsForecast")), _num(r.get("noOfEsts")),
                             r.get("fiscalQuarterEnding"), _num(r.get("lastYearEPS")), _iso_mdy(r.get("lastYearRptDt"))])
            rows.sort(key=lambda x: -(x[3] or 0))
            return {"date": date, "rows": rows}
        return cached("nqcal|%s" % date, 3 * 3600, produce, disk_ttl=6 * 3600)

    res, errs = _parallel({d: (lambda d=d: one(d)) for d in dates}, wait=80)
    out = []
    for d in dates:
        got = res.get(d)
        if got is None:
            out.append({"date": d, "count": None, "rows": []})
            continue
        rows = got["rows"]
        keep = rows[:120] + [r for r in rows[120:] if (r[0] or "").upper() in want]
        out.append({"date": d, "count": len(rows), "rows": keep})
    if not res:
        raise UpstreamError("실적 달력을 받지 못했습니다: %s" % list(errs.values())[0], 502)
    return {"days": out, "columns": CAL_COLUMNS, "errors": errs,
            "source": "나스닥 공개 실적 달력 (비공식, 예상치는 Zacks 가 모은 값이라고 나스닥이 밝힘)", "fetchedAt": int(time.time())}


# ---------------------------------------------------------------- 네이버 금융 종목 요약 (한국 상장 종목)
# 네이버 금융 모바일 화면이 쓰는 주소다(비공식). 열쇠 없이 답한다.
def _kr_code(symbol):
    m = re.fullmatch(r"(%s)(?:\.(?:KS|KQ))?" % KR_CODE, (symbol or "").strip().upper())
    if not m:
        raise UpstreamError("한국 상장 종목만 됩니다 (예: 005930.KS)", 400)
    return m.group(1)


def _won(s):
    """'1,087조 9,924억', '356억', '20조 8,079억' -> 원. 못 읽으면 None."""
    if not s:
        return None
    t = str(s).replace(",", "").replace(" ", "").replace("원", "")
    m = re.fullmatch(r"(?:(\d+(?:\.\d+)?)조)?(?:(\d+(?:\.\d+)?)억)?(?:(\d+(?:\.\d+)?)만)?", t)
    if not m or not any(m.groups()):
        return None
    return float(m.group(1) or 0) * 1e12 + float(m.group(2) or 0) * 1e8 + float(m.group(3) or 0) * 1e4


def _kr_num(s):
    """'5.85배', '31,809원', '46.02%', '+819,280' -> 숫자. 못 읽으면 None."""
    if s is None:
        return None
    if isinstance(s, (int, float)):
        return _num(s)
    return _num(str(s).replace("배", "").replace("원", "").replace("주", "").replace("+", ""))


def _ymd(s):
    """'20261207' -> '2026-12-07'"""
    s = str(s or "")
    return "%s-%s-%s" % (s[:4], s[4:6], s[6:8]) if re.fullmatch(r"\d{8}", s) else None


def _naver_stock(code, tail, timeout=20):
    try:
        return get_json("https://m.stock.naver.com/api/stock/%s/%s" % (code, tail), timeout=timeout, retries=1)
    except UpstreamError as e:
        if (e.detail or {}).get("upstream_status") in (404, 409):
            raise UpstreamError("네이버 금융에 없는 종목입니다: %s" % code, 404)
        raise


def _kr_integration(code):
    """요약 한 장: 시가총액·배수·목표가·같은 업종 종목. 히트맵의 시가총액에도 쓴다."""
    def produce():
        d = _naver_stock(code, "integration")
        if not isinstance(d, dict) or not d.get("totalInfos"):
            raise UpstreamError("네이버 금융에 이 종목의 요약이 없습니다", 404)
        info = {x.get("code"): x for x in (d.get("totalInfos") or []) if isinstance(x, dict)}
        val = lambda k: (info.get(k) or {}).get("value")
        desc = lambda k: (info.get(k) or {}).get("valueDesc")
        etf = d.get("etfKeyIndicator") or {}
        cons = d.get("consensusInfo") or {}
        peers = []
        for p in (d.get("industryCompareInfo") or []):
            mv = _num(p.get("marketValue"))   # 백만 원 단위
            ex = (p.get("stockExchangeType") or {}).get("code")
            peers.append({"code": p.get("itemCode"), "symbol": "%s.%s" % (p.get("itemCode"), ex) if ex in ("KS", "KQ") else None,
                          "name": p.get("stockName"), "close": _num(p.get("closePrice")),
                          "changePct": _num(p.get("fluctuationsRatio")), "marketCap": mv * 1e6 if mv is not None else None})
        return {
            "code": code, "name": d.get("stockName"), "kind": d.get("stockEndType") or "stock",
            "marketCap": _won(val("marketValue")) or _won(etf.get("marketValue")),
            "per": _kr_num(val("per")), "eps": _kr_num(val("eps")), "estPer": _kr_num(val("cnsPer")), "estEps": _kr_num(val("cnsEps")),
            "pbr": _kr_num(val("pbr")), "bps": _kr_num(val("bps")), "basis": desc("per") or desc("eps") or desc("pbr"),
            "dividendYieldPct": _kr_num(val("dividendYieldRatio")), "dividend": _kr_num(val("dividend")), "dividendBasis": desc("dividendYieldRatio"),
            "foreignRatePct": _kr_num(val("foreignRate")),
            "high52": _kr_num(val("highPriceOf52Weeks")), "low52": _kr_num(val("lowPriceOf52Weeks")),
            "etf": ({"issuer": etf.get("issuerName"), "nav": _num(etf.get("nav")), "totalNav": _won(etf.get("totalNav")),
                     "gapPct": (-1 if etf.get("deviationSign") == "-" else 1) * _num(etf.get("deviationRate")) if _num(etf.get("deviationRate")) is not None else None,
                     "feePct": _num(etf.get("totalFee")), "dividendYieldPct": _num(etf.get("dividendYieldTtm"))} if etf else None),
            "consensus": ({"date": cons.get("createDate"), "recommMean": _num(cons.get("recommMean")),
                           "targetMean": _num(cons.get("priceTargetMean"))} if cons else None),
            "research": [{"broker": r.get("bnm"), "title": r.get("tit"), "date": _ymd(r.get("wdt"))} for r in (d.get("researches") or [])[:5]],
            "peers": peers, "fetchedAt": int(time.time()),
        }

    return cached("nvint2|%s" % code, 600, produce, disk_ttl=1200)


def _kr_flows(code):
    """투자자별 순매수 수량(주), 최근 60거래일. 옛날 것부터."""
    rows = _naver_stock(code, "trend?pageSize=60")
    if not isinstance(rows, list):
        raise UpstreamError("네이버 금융의 답 모양이 달라져 읽지 못했습니다", 502)
    out = []
    for r in rows:
        date = _ymd(r.get("bizdate"))
        if not date:
            continue
        out.append({"date": date, "foreign": _kr_num(r.get("foreignerPureBuyQuant")), "organ": _kr_num(r.get("organPureBuyQuant")),
                    "individual": _kr_num(r.get("individualPureBuyQuant")), "foreignHoldPct": _kr_num(r.get("foreignerHoldRatio")),
                    "close": _kr_num(r.get("closePrice")), "volume": _kr_num(r.get("accumulatedTradingVolume"))})
    out.sort(key=lambda x: x["date"])
    return out


def _kr_finance(code, period):
    """연간('annual')·분기('quarter') 실적 요약과 증권사 추정치. 금액은 억 원."""
    d = _naver_stock(code, "finance/%s" % period)
    # ETF·펀드는 financeInfo 가 null 로 온다(자료가 원래 없음). 칸 자체가 없거나 모양이 다르면 읽지 못한 것이다
    if not isinstance(d, dict) or "financeInfo" not in d or not isinstance(d["financeInfo"], (dict, type(None))):
        raise UpstreamError("네이버 금융의 답 모양이 달라져 읽지 못했습니다", 502)
    fi = d["financeInfo"] or {}
    cols = [{"key": t.get("key"), "title": (t.get("title") or "").rstrip("."), "est": t.get("isConsensus") == "Y"}
            for t in (fi.get("trTitleList") or [])]
    rows = []
    for r in (fi.get("rowList") or []):
        c = r.get("columns") or {}
        rows.append({"title": r.get("title"), "values": [_num((c.get(k["key"]) or {}).get("value")) for k in cols]})
    return {"periods": cols, "rows": rows}


def kr_summary(symbol):
    code = _kr_code(symbol)

    def produce():
        res, errs = _parallel({
            "info": lambda: _kr_integration(code),
            "flows": _or_none(lambda: _kr_flows(code)),
            "annual": _or_none(lambda: _kr_finance(code, "annual")),
            "quarter": _or_none(lambda: _kr_finance(code, "quarter")),
        }, wait=60)
        if "info" not in res:
            msg = errs.get("info") or "네이버 금융 요약을 받지 못했습니다"
            raise UpstreamError(msg, 404 if "없는 종목" in msg or "없습니다" in msg else 502)
        out = dict(res["info"])
        out.update(flows=res.get("flows") or [], finance={"annual": res.get("annual"), "quarter": res.get("quarter")},
                   errors=errs, partial=bool(errs), source="네이버 금융 종목 요약 (비공식)",
                   fetchedAt=min(int(time.time()), res["info"].get("fetchedAt") or int(time.time())))   # 요약 한 장은 따로 보관한 것일 수 있다
        return out

    return cached("nvsum2|%s" % code, 600, produce, complete=_whole)   # 디스크에는 두지 않는다: 안에 든 요약이 이미 디스크 보관분일 수 있다(합쳐도 30분 안)


def market_caps(symbols):
    """히트맵에 쓸 시가총액. 미국 상장 종목은 나스닥, 한국 종목은 네이버에서. 다른 시장은 비워 둔다.
    한 번에 MANY_MAX 종목까지 받고, 넘친 것은 cut 에 적는다(화면이 나눠서 묻는다)."""
    syms = []
    for s in (symbols or "").split(","):
        s = s.strip().upper()
        if s and SYMBOL_RE.match(s) and s not in syms:
            syms.append(s)
    syms, cut = syms[:MANY_MAX], syms[MANY_MAX:]
    if not syms:
        raise UpstreamError("종목 기호가 없습니다", 400)

    def one(s):
        if _KR_RE.fullmatch(s):
            d = _kr_integration(s[:6])
            return {"marketCap": d.get("marketCap"), "currency": "KRW", "from": "네이버"}
        if US_SYM_RE.match(s) and "." not in s:   # 야후 표기에서 점이 붙은 것은 다른 나라 거래소다
            d = us_summary(s)
            return {"marketCap": d.get("marketCap") or d.get("aum"), "currency": "USD", "from": "나스닥",
                    "kind": "aum" if not d.get("marketCap") and d.get("aum") else "cap"}
        return None

    jobs = {s: (lambda s=s: one(s)) for s in syms}
    res, errs = {}, {}
    names = list(jobs)
    for i in range(0, len(names), 6):   # 한 번에 여섯 종목씩
        r, e = _parallel({n: jobs[n] for n in names[i:i + 6]}, wait=45)
        res.update(r)
        errs.update(e)
    items = {s: res[s] for s in syms if res.get(s) and res[s].get("marketCap")}
    return {"items": items, "errors": errs, "skipped": [s for s in syms if s not in items and s not in errs], "cut": cut,
            "source": "미국: 나스닥 공개 종목 요약 · 한국: 네이버 금융 (모두 비공식)", "fetchedAt": int(time.time())}


# ---------------------------------------------------------------- 시장 전체 목록 (종목 찾기, 시장 지도)
LIST_COLUMNS = ["symbol", "name", "price", "changePct", "volume", "marketCap", "sector", "industry", "country", "value"]
_US_NOT_COMMON = re.compile(r"\b(warrants?|rights?|preferred|preference|notes?|debentures?|bonds?|subordinated|contingent value)\b|"
                            r"\bunits?\b(?=.*(consisting|warrant|right))|acquisition.*\bunits?\b", re.I)
_US_NAME_TAIL = re.compile(r"\s*[-–]?\s*(Class [A-Z]\d?\s+)?(American Depositary Shares?|Common Stock|Common Shares?|Ordinary Shares?|Common Units?|Depositary Shares?)\b.*$", re.I)


def _us_list_symbol(s):
    """나스닥 목록의 기호 → Yahoo 기호. 보통주·예탁증서가 아닌 것(우선주 ^, 워런트 .WS, 단위 .U 등)은 None."""
    s = (s or "").strip().upper()
    if re.fullmatch(r"[A-Z]{1,5}", s):
        return s
    m = re.fullmatch(r"([A-Z]{1,5})[/.]([A-Z])", s)
    return "%s-%s" % m.groups() if m and m.group(2) not in "URW" else None


def _us_list_rows(raw):
    """나스닥 목록에서 보통주·예탁증서만 골라 LIST_COLUMNS 순서의 줄로 바꾼다. 시가총액이 없는 것은 뺀다."""
    rows, seen = [], set()
    for r in raw or []:
        sym, name, cap = _us_list_symbol(r.get("symbol")), (r.get("name") or "").strip(), _num(r.get("marketCap"))
        price = _num(r.get("lastsale"))
        if not sym or sym in seen or not cap or cap <= 0 or not price or _US_NOT_COMMON.search(name):
            continue
        seen.add(sym)
        vol = _num(r.get("volume"))
        rows.append([sym, _US_NAME_TAIL.sub("", name).strip() or name, price, _num(r.get("pctchange")), vol, cap, r.get("sector") or None,
                     r.get("industry") or None, r.get("country") or None, round(price * vol) if vol is not None else None])
    rows.sort(key=lambda r: -r[5])
    return rows


def us_list():
    """미국 거래소에 상장된 종목 전체(약 5,500개): 가격, 오늘 등락률, 거래량, 시가총액, 업종, 산업, 나라. 한 번에 받는다."""
    def produce():
        d = _nq("/screener/stocks?tableonly=true&download=true", timeout=90)
        raw = d.get("rows") or []
        rows = _us_list_rows(raw)
        if len(rows) < 1000:
            raise UpstreamError("나스닥 종목 목록이 평소보다 너무 짧습니다(%d줄)" % len(rows), 502)
        return {"market": "US", "currency": "USD", "columns": LIST_COLUMNS, "rows": rows, "dropped": len(raw) - len(rows),
                "source": "나스닥 공개 종목 목록 (비공식). 우선주·워런트·단위·채권과 시가총액이 없는 것은 뺐습니다", "fetchedAt": int(time.time())}

    return cached("nqlist|all", 900, produce, disk_ttl=900)


def _company_key(name):
    """같은 회사의 다른 주식(알파벳 A주와 C주)을 가리기 위한 이름 앞부분."""
    plain = re.sub(r"\b(class|series) [a-z]\b.*$", "", (name or "").lower())   # 'Class A Common Stock' 부터는 회사 이름이 아니다
    words = re.sub(r"[^a-z0-9 ]", " ", plain).split()
    drop = {"of", "inc", "corp", "corporation", "co", "company", "ltd", "limited", "plc", "the", "class", "holdings", "holding", "group", "sa", "nv", "ag", "se"}
    return " ".join([w for w in words if w not in drop][:2])


def _peers_of(rows, sym, n=8, least=3):
    """목록 rows 에서 sym 과 산업(industry)이 같고 시가총액이 1/10~10배인 회사를 크기가 가까운 순서로 n 곳.
    그런 회사가 least 곳이 안 되면(애플처럼 같은 산업에 비슷한 크기가 없는 때) 크기를 따지지 않고 가까운 순서로 채운다."""
    me = next((r for r in rows if r[0] == sym), None)
    if not me or not me[7]:
        return me, []
    near = lambda r: me[5] / 10 <= r[5] <= me[5] * 10
    same = sorted((r for r in rows if r[7] == me[7] and r[0] != sym), key=lambda r: abs(math.log(r[5] / me[5])))
    if sum(map(near, same)) >= least:
        same = list(filter(near, same))
    mine, out, seen = _company_key(me[1]), [], set()
    for r in same:
        key = _company_key(r[1])
        if key == mine or key in seen:
            continue
        seen.add(key)
        out.append(r)
        if len(out) >= n:
            break
    return me, out


def us_peers(symbol):
    sym = _us_symbol(symbol).replace(".", "-")
    d = us_list()
    me, peers = _peers_of(d["rows"], sym)
    if not me:
        raise UpstreamError("나스닥 종목 목록에 이 종목이 없습니다 (ETF·펀드 등)", 404)
    return {"symbol": sym, "sector": me[6], "industry": me[7], "marketCap": me[5], "columns": LIST_COLUMNS, "peers": peers,
            "sized": all(me[5] / 10 <= r[5] <= me[5] * 10 for r in peers),       # 모두 시가총액이 1/10~10배 안인지
            "source": d["source"], "fetchedAt": d["fetchedAt"]}


KR_LIST_PAGES = 10     # 한 시장에서 시가총액 큰 순서로 1,000개까지(코스닥은 1,800여 개, 코스피는 ETF·ETN 을 포함해 2,500여 개)


def _kr_list_rows(raw, suffix):
    rows = []
    for r in raw or []:
        code, price = (r.get("itemCode") or "").strip(), _num(r.get("closePriceRaw") or r.get("closePrice"))
        if not re.fullmatch(KR_CODE, code) or not price:
            continue
        cap = _num(r.get("marketValueRaw"))
        if cap is None and _num(r.get("marketValue")) is not None:
            cap = _num(r.get("marketValue")) * 1e8        # 억 원
        kind = (r.get("stockEndType") or "stock").lower()
        rows.append([code + suffix, r.get("stockName"), price, _num(r.get("fluctuationsRatio")), _num(r.get("accumulatedTradingVolumeRaw")), cap,
                     {"etf": "ETF", "etn": "ETN"}.get(kind, "주식"), None, "대한민국", _num(r.get("accumulatedTradingValueRaw"))])
    return rows


def kr_list(market):
    """한국 시장의 시가총액 상위 종목(ETF·ETN 포함)과 오늘 많이 오른·내린 100개씩. 한국 거래소는 목록에 업종을 주지 않는다."""
    market = (market or "").strip().upper()
    if market not in ("KOSPI", "KOSDAQ"):
        raise UpstreamError("시장은 KOSPI 와 KOSDAQ 만 됩니다", 400)
    suffix = ".KS" if market == "KOSPI" else ".KQ"

    def page(kind, n):
        return get_json("https://m.stock.naver.com/api/stocks/%s/%s?page=%d&pageSize=100" % (kind, market, n), timeout=20)

    def produce():
        first = page("marketValue", 1)
        total = int(_num(first.get("totalCount")) or 0)
        pages = min(KR_LIST_PAGES, max(1, -(-total // 100)))
        got, errs = {1: first}, {}
        jobs = {n: (lambda n=n: page("marketValue", n)) for n in range(2, pages + 1)}
        jobs.update({k: (lambda k=k: page(k, 1)) for k in ("up", "down")})
        names = list(jobs)
        for i in range(0, len(names), 6):       # 한 번에 여섯 쪽씩
            r, e = _parallel({n: jobs[n] for n in names[i:i + 6]}, wait=45)
            got.update(r)
            errs.update(e)
        rows, seen = [], set()
        for key in list(range(1, pages + 1)) + ["up", "down"]:
            for r in _kr_list_rows((got.get(key) or {}).get("stocks"), suffix):
                if r[0] not in seen:
                    seen.add(r[0])
                    rows.append(r)
        if not rows:
            raise UpstreamError("네이버 금융 종목 목록을 받지 못했습니다", 502)
        rows.sort(key=lambda r: -(r[5] or 0))
        return {"market": market, "currency": "KRW", "columns": LIST_COLUMNS, "rows": rows, "total": total, "errors": {str(k): v for k, v in errs.items()},
                "partial": bool(errs), "marketStatus": first.get("marketStatus"),
                "source": "네이버 금융 종목 목록 (비공식). 시가총액 큰 순서로 %d개와 오늘 많이 오른·내린 100개씩" % (pages * 100), "fetchedAt": int(time.time())}

    return cached("nvlist|" + market, 600, produce, disk_ttl=600, complete=_whole)


def kr_industries():
    """한국 업종별 오늘 등락(네이버 금융의 79개 업종): 평균 등락률, 오른·내린 종목 수."""
    def produce():
        d = get_json("https://m.stock.naver.com/api/stocks/industry?page=1&pageSize=100", timeout=20)
        rows = []
        for g in d.get("groups") or []:
            if g.get("no") is not None and g.get("name"):
                rows.append({"no": g["no"], "name": g["name"], "changePct": _num(g.get("changeRate")), "count": _num(g.get("totalCount")),
                             "up": _num(g.get("riseCount")), "down": _num(g.get("fallCount")), "flat": _num(g.get("steadyCount"))})
        if not rows:
            raise UpstreamError("네이버 금융 업종 자료를 받지 못했습니다", 502)
        return {"rows": rows, "marketStatus": d.get("marketStatus"), "source": "네이버 금융 업종별 시세 (비공식)", "fetchedAt": int(time.time())}

    return cached("nvind|all", 600, produce, disk_ttl=600)


def kr_industry(no):
    """업종 하나에 든 종목(코스피·코스닥)."""
    if not re.fullmatch(r"\d{1,4}", str(no or "")):
        raise UpstreamError("업종 번호가 올바르지 않습니다", 400)

    def produce():
        stocks, n, info = [], 1, {}
        while n <= 5:
            d = get_json("https://m.stock.naver.com/api/stocks/industry/%s?page=%d&pageSize=100" % (no, n), timeout=20)
            got = d.get("stocks") or []
            info = d.get("groupInfo") or info
            stocks += got
            if len(got) < 100 or len(stocks) >= (_num(d.get("totalCount")) or 0):
                break
            n += 1
        rows = []
        for suffix, code in ((".KS", "KS"), (".KQ", "KQ")):
            rows += _kr_list_rows([x for x in stocks if (x.get("stockExchangeType") or {}).get("code") == code], suffix)
        if not rows:
            raise UpstreamError("이 업종의 종목을 받지 못했습니다", 404)
        rows.sort(key=lambda r: -(r[5] or 0))
        return {"no": int(no), "name": info.get("name"), "currency": "KRW", "columns": LIST_COLUMNS, "rows": rows,
                "source": "네이버 금융 업종별 시세 (비공식)", "fetchedAt": int(time.time())}

    return cached("nvind|%s" % no, 600, produce)


# ---------------------------------------------------------------- 경제 지표 발표 일정
ECON_ZONE = datetime.timezone(datetime.timedelta(hours=-5))   # 출처의 시각: 한 해 내내 세계시 − 5시간(서머타임을 따르지 않는다)
ECON_COLUMNS = ["t", "country", "event", "actual", "consensus", "previous"]
# 요일이 정해진 주간 발표(월 = 0). 출처가 날짜를 하루 밀어 주는지 이것으로 확인한다.
ECON_ANCHORS = {"Initial Jobless Claims": 3, "MBA Mortgage Applications": 2, "Crude Oil Inventories": 2, "U.S. Baker Hughes Oil Rig Count": 4,
                "Natural Gas Storage": 3, "CFTC Gold speculative net positions": 4}


def _econ_text(v):
    """출처의 칸 하나: 빈칸 표시(&nbsp;)를 없앤다. 없으면 None."""
    t = html.unescape(str(v or "")).replace("\xa0", " ").strip()
    return t or None


def _econ_shift(by_query):
    """{물어본 날짜: 줄들}에서, 출처가 준 발표가 물어본 날짜보다 며칠 앞의 것인지(0 또는 1)를 요일이 정해진 발표로 가린다.
    2026-12-10 에 본 바로는 하루 앞의 것을 준다. 가릴 자료가 없으면 1 로 본다."""
    votes = collections.Counter()
    for q, rows in by_query.items():
        wd = datetime.date.fromisoformat(q).weekday()
        for name in {(r.get("eventName") or "").strip() for r in rows}:
            if name in ECON_ANCHORS:
                votes[(wd - ECON_ANCHORS[name]) % 7] += 1
    good = {k: n for k, n in votes.items() if k in (0, 1)}
    return max(good, key=lambda k: (good[k], k)) if good else 1


def _econ_rows(rows, day):
    """하루치 줄을 [시각(UTC 초), 나라, 이름, 나온 값, 예상, 직전]으로. 'gmt' 칸은 이름과 달리 세계시 − 5시간이고, 여름에도 그대로다.
    2026-07-29 의 답에서 연준 결정은 13:00(뉴욕 서머타임 14:00), 일본의 주간 발표는 겨울과 똑같이 18:50(도쿄 08:50)이었다."""
    out = []
    for r in rows or []:
        name = _econ_text(r.get("eventName"))
        if not name:
            continue
        m = re.fullmatch(r"\s*(\d{1,2}):(\d{2})\s*", r.get("gmt") or "")
        t = None
        if m and int(m.group(1)) < 24:
            d = datetime.date.fromisoformat(day)
            t = int(datetime.datetime(d.year, d.month, d.day, int(m.group(1)), int(m.group(2)), tzinfo=ECON_ZONE).timestamp())
        out.append([t, _econ_text(r.get("country")), re.sub(r"\s+", " ", name), _econ_text(r.get("actual")), _econ_text(r.get("consensus")), _econ_text(r.get("previous"))])
    out.sort(key=lambda x: (x[0] is None, x[0] or 0, x[1] or "", x[2]))
    return out


def macro_calendar(days=14, back=2):
    """세계 주요 나라의 경제 지표 발표 일정: back 일 전부터 days 일 뒤까지(출처의 날짜, 세계시 − 5시간). 나온 값, 예상, 직전 값을 출처가 준 글자 그대로 준다."""
    days, back = max(1, min(int(days or 14), 21)), max(0, min(int(back or 0), 7))
    today = datetime.datetime.fromtimestamp(time.time(), ECON_ZONE).date()
    asked = [(today + datetime.timedelta(days=i)).isoformat() for i in range(-back, days + 2)]      # 하루 밀리는 것까지 덮게 하루 더

    def one(q):
        def produce():
            return {"rows": _nq("/calendar/economicevents?date=%s" % q, timeout=30).get("rows") or []}
        gap = (datetime.date.fromisoformat(q) - today).days
        # 지난 날은 값이 더 바뀌지 않으니 오래, 오늘과 내일은 값이 나오는 중이니 짧게
        ttl = 600 if -1 <= gap <= 2 else 6 * 3600
        return cached("nqecon|%s" % q, ttl, produce, disk_ttl=ttl)["rows"]

    res, errs = {}, {}
    for i in range(0, len(asked), 6):
        r, e = _parallel({q: _or_none(lambda q=q: one(q)) for q in asked[i:i + 6]}, wait=60)
        res.update(r)
        errs.update(e)
    got = {q: rows for q, rows in res.items() if rows}
    if not got:
        raise UpstreamError("경제 지표 일정을 받지 못했습니다: %s" % "; ".join(dict.fromkeys(errs.values()))[:200], 502)
    shift = _econ_shift(got)
    out = []
    for i in range(-back, days + 1):
        day = (today + datetime.timedelta(days=i)).isoformat()
        q = (today + datetime.timedelta(days=i + shift)).isoformat()
        out.append({"date": day, "rows": _econ_rows(got.get(q), day), "failed": q in errs})
    return {"days": out, "columns": ECON_COLUMNS, "shift": shift, "errors": errs, "zone": "UTC-05:00",
            "source": "나스닥 공개 경제 지표 일정 (비공식)", "fetchedAt": int(time.time())}


# ---------------------------------------------------------------- 경제 발표 통계 (미국 노동통계국, 국제결제은행, OECD, 세계은행)
def cached_stale(key, ttl, producer, disk_ttl):
    """cached() 와 같되, 새로 받지 못하면 오래된 저장본이라도 돌려준다(stale 표시를 붙인다)."""
    hit = _cache_get(key)
    if hit is not None:
        return hit
    d = _disk_get(key, disk_ttl)
    if d is not None:
        _cache_put(key, d, max(1, min(ttl, 900, _disk_left(key, disk_ttl))))
        return d
    def live():
        v = producer()
        _cache_put(key, v, ttl)
        _disk_put(key, v)      # 받아 온 요청 하나만 적는다(기다리던 요청들이 저마다 또 적지 않게)
        return v

    try:
        return cached(key + "|live", 5, live)
    except UpstreamError:
        old = _disk_get(key, 400 * 86400)
        if old is None:
            raise
        old = dict(old)
        old["stale"] = True
        _cache_put(key, old, 600)   # 10분 뒤에 다시 받아 본다
        return old


BLS_SERIES = ["CUUR0000SA0", "CUSR0000SA0", "CUUR0000SA0L1E", "LNS14000000", "LNS11300000",
              "CES0000000001", "CES0500000003", "WPUFD4"]


def macro_us():
    """미국 물가·고용 통계(월별, 최근 10년). 인증키 없이는 하루 25번까지라 한 번에 묶어 묻고 오래 저장해 둔다."""
    def produce():
        y = time.gmtime().tm_year
        body = json.dumps({"seriesid": BLS_SERIES, "startyear": str(y - 9), "endyear": str(y)}).encode("utf-8")
        j = get_json("https://api.bls.gov/publicAPI/v2/timeseries/data/", timeout=45, retries=0,
                     method="POST", body=body, ctype="application/json")
        if j.get("status") != "REQUEST_SUCCEEDED":
            raise UpstreamError("미국 노동통계국이 요청을 받지 않았습니다(인증키 없이는 하루 25번까지): %s"
                                % "; ".join(str(m) for m in (j.get("message") or []))[:200], 502)
        series = {}
        for s in ((j.get("Results") or {}).get("series") or []):
            pts = []
            for d in (s.get("data") or []):
                p = d.get("period") or ""
                if re.fullmatch(r"M(0[1-9]|1[0-2])", p):
                    pts.append(["%s-%s" % (d.get("year"), p[1:]), _num(d.get("value"))])
            pts.sort(key=lambda x: x[0])
            series[s.get("seriesID")] = pts
        if not any(series.values()):
            raise UpstreamError("미국 노동통계국 응답에 값이 없습니다", 502)
        return {"series": series, "source": "미국 노동통계국(BLS) 공개 API (공식, 인증키 없이 하루 25번까지)",
                "fetchedAt": int(time.time())}

    return cached_stale("bls|macro", 6 * 3600, produce, 12 * 3600)


BIS_AREAS = ["US", "XM", "JP", "GB", "CN", "KR", "IN", "BR", "CA", "AU", "CH", "MX"]


def _bis_csv(flow, key, last_n):
    url = "https://stats.bis.org/api/v2/data/dataflow/BIS/%s/1.0/%s?lastNObservations=%d&format=csv" % (flow, key, last_n)
    raw = http_get(url, timeout=45, accept="text/csv").decode("utf-8", "replace")
    rows = list(csv.reader(io.StringIO(raw)))   # 설명 칸에 쉼표가 들어 있어 따옴표를 풀어 읽어야 한다
    if len(rows) < 2:
        raise UpstreamError("국제결제은행 응답에 값이 없습니다", 502)
    head = [h.strip() for h in rows[0]]
    try:
        ia, it, iv = head.index("REF_AREA"), head.index("TIME_PERIOD"), head.index("OBS_VALUE")
    except ValueError:
        raise UpstreamError("국제결제은행 응답 형식이 바뀌었습니다", 502, {"head": ",".join(head)[:200]})
    out = {}
    for cells in rows[1:]:
        if len(cells) <= max(ia, it, iv) or not re.fullmatch(r"\d{4}-\d{2}", cells[it].strip()):
            continue
        out.setdefault(cells[ia].strip(), []).append([cells[it].strip(), _num(cells[iv])])
    for a in out:
        out[a].sort(key=lambda x: x[0])
    return out


def macro_world():
    """나라별 정책금리와 물가 상승률(전년 같은 달 대비, 월별, 최근 10년). 둘을 따로 받아 따로 저장한다:
    하나를 받지 못하면 그것만 예전 저장본(staleParts)을 쓰거나 비우고, 나머지는 새 값을 준다."""
    areas = "+".join(BIS_AREAS)

    def part(flow, key):
        def produce():
            series = _bis_csv(flow, key, 121)
            if not any(series.values()):
                raise UpstreamError("국제결제은행 응답에 쓸 값이 없습니다", 502)
            return {"series": series}
        return produce

    res, errs = _parallel({
        "policy": lambda: _growth_part("bis|policy", part("WS_CBPOL", "M." + areas)),
        "cpi": lambda: _growth_part("bis|cpi", part("WS_LONG_CPI", "M.%s.771" % areas)),
    }, wait=110)
    if not res:
        raise UpstreamError("국제결제은행 통계를 받지 못했습니다: %s" % "; ".join(dict.fromkeys(errs.values()))[:200], 502)
    at = {n: p.get("at") for n, p in res.items()}
    old = [n for n in ("policy", "cpi") if (res.get(n) or {}).get("stale")]
    return {"policy": (res.get("policy") or {}).get("series") or {}, "cpi": (res.get("cpi") or {}).get("series") or {},
            "areas": BIS_AREAS, "errors": errs, "staleParts": old, "stale": bool(old), "partsAt": at,
            "source": "국제결제은행(BIS) 통계 API (공식, 무료)", "fetchedAt": min([t for t in at.values() if t] or [int(time.time())])}


TREASURY_COLS = ("BC_3MONTH", "BC_2YEAR", "BC_5YEAR", "BC_10YEAR", "BC_30YEAR")


def _treasury_rows(raw):
    """미국 재무부의 만기별 수익률 XML → [[날짜, 3개월, 2년, 5년, 10년, 30년], …] (연 %, 날짜 순서). 비어 있는 만기는 None."""
    try:
        root = ET.fromstring(raw)
    except ET.ParseError:
        raise UpstreamError("미국 재무부 응답을 읽지 못했습니다", 502)
    out = {}
    for e in root.iter():
        if not e.tag.endswith("}properties"):
            continue
        got = {c.tag.rsplit("}", 1)[-1]: (c.text or "").strip() for c in e}
        day = got.get("NEW_DATE", "")[:10]
        vals = [_num(got.get(k)) if got.get(k) else None for k in TREASURY_COLS]
        if re.fullmatch(r"\d{4}-\d\d-\d\d", day) and any(v is not None for v in vals):
            out[day] = [day] + vals
    return [out[d] for d in sorted(out)]


def macro_yields():
    """미국 국채의 만기별 수익률(하루 한 번, 최근 5년 남짓). 한 해가 요청 하나다. 지난 해는 바뀌지 않으므로 오래 저장해 두어 평소에는 올해 것만 새로 받는다."""
    now = time.gmtime().tm_year

    def year(y):
        def produce():
            rows = _treasury_rows(http_get("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml"
                                           "?data=daily_treasury_yield_curve&field_tdr_date_value=%d" % y, timeout=45, accept="application/xml"))
            if not rows and y < now:   # 새해 첫 며칠은 올해 값이 아직 없을 수 있다
                raise UpstreamError("미국 재무부 응답에 값이 없습니다", 502)
            return {"rows": rows, "at": int(time.time())}
        done = y < now - (time.gmtime().tm_yday < 15)   # 다 끝난 해. 이름을 따로 두어, 해가 가기 전에 저장한 덜 찬 것을 물려 쓰지 않는다
        return lambda: cached_stale("ust|%d%s" % (y, "|done" if done else ""), 6 * 3600, produce, 300 * 86400 if done else 6 * 3600)

    res, errs = _parallel({str(y): year(y) for y in range(now - 5, now + 1)}, wait=100)
    missing = [str(y) for y in range(now - 5, now + 1) if str(y) not in res]
    rows = [r for y in sorted(res) for r in res[y]["rows"]]
    if not rows:
        raise UpstreamError("미국 재무부의 국채 수익률을 받지 못했습니다: %s" % "; ".join(dict.fromkeys(errs.values()))[:200], 502)
    return {"columns": ["date", "m3", "y2", "y5", "y10", "y30"], "rows": rows, "missingYears": missing, "errors": errs,
            "stale": any(p.get("stale") for p in res.values()), "source": "미국 재무부 만기별 국채 수익률(공식, 하루 한 번)", "fetchedAt": max(p["at"] for p in res.values())}


# 나라별 성장·고용. (화면 기호, OECD 기호 후보, 세계은행 기호). 화면 기호는 위 국제결제은행 칸과 같은 것을 쓴다.
# 유로 지역은 OECD 가 통계마다 다른 기호(EA20, EA)로 내서 앞에 적은 것부터 값이 있는 쪽을 쓴다.
GROWTH_AREAS = [
    ("US", ("USA",), "USA"), ("XM", ("EA20", "EA"), "EMU"), ("JP", ("JPN",), "JPN"), ("GB", ("GBR",), "GBR"),
    ("CN", ("CHN",), "CHN"), ("KR", ("KOR",), "KOR"), ("IN", ("IND",), "IND"), ("BR", ("BRA",), "BRA"),
    ("CA", ("CAN",), "CAN"), ("AU", ("AUS",), "AUS"), ("CH", ("CHE",), "CHE"), ("MX", ("MEX",), "MEX"),
    ("DE", ("DEU",), "DEU"), ("FR", ("FRA",), "FRA"),
]
# OECD '주요 단기 경제 지표' 묶음에서 받는 계열: 이름 → (MEASURE, FREQ, UNIT_MEASURE, ACTIVITY, ADJUSTMENT, TRANSFORMATION)
OECD_KEI = {
    "gdpYoy": ("B1GQ_Q", "Q", "GR", "_T", "Y", "GY"),    # 실질 국내총생산, 전년 같은 분기 대비 %
    "gdpQoq": ("B1GQ_Q", "Q", "GR", "_T", "Y", "G1"),    # 실질 국내총생산, 전분기 대비 %(연율 아님)
    "unemp": ("UNEMP", "M", "PT_LF", "_T", "Y", "_Z"),   # 실업률(계절 조정), 경제활동인구 대비 %
    "cli": ("LI", "M", "IX", "_T", "AA", "_Z"),          # 경기선행지수(진폭 조정, 장기 추세 = 100)
    "ipIndex": ("PRVM", "M", "IX", "BTE", "Y", "_Z"),    # 산업생산 지수(건설 제외, 계절 조정). 전년 대비는 화면에서 계산한다
    "retailYoy": ("TOVM", "M", "GR", "G47", "Y", "GY"),  # 소매판매량(계절 조정), 전년 같은 달 대비 %
    "exports": ("EX", "M", "USD", "_T", "Y", "_Z"),      # 상품 수출(계절 조정), 십억 달러
    "imports": ("IM", "M", "USD", "_T", "Y", "_Z"),      # 상품 수입(계절 조정), 십억 달러
    "exportsYoy": ("EX", "M", "GR", "_T", "Y", "GY"),    # 상품 수출, 전년 같은 달 대비 %(달러 기준)
    "longRate": ("IRLT", "M", "PA", "_Z", "_Z", "_Z"),   # 장기 금리(대개 10년 국채), 연 %, 달 평균
    "consumerConf": ("CCICP", "M", "PB", "_Z", "Y", "_Z"),   # 소비자 심리(계절 조정). 나라마다 묻는 방식과 눈금이 달라 높낮이를 나라끼리 견줄 수 없다
    "businessConf": ("BCICP", "M", "PB", "C", "Y", "_Z"),    # 제조업 심리(계절 조정). 위와 같다
}
# 계열마다 어느 요청에 들어 있는지. 따로 묶은 까닭: 하나가 실패해도 나머지는 그대로 쓰려고
OECD_MORE = ("retailYoy", "exports", "imports", "exportsYoy", "longRate", "consumerConf", "businessConf")
OECD_PART = {name: "oecdQuarterly" if spec[1] == "Q" else "oecdMore" if name in OECD_MORE else "oecdMonthly" for name, spec in OECD_KEI.items()}
WB_SERIES = {"gdp": "NY.GDP.MKTP.KD.ZG", "unemp": "SL.UEM.TOTL.ZS"}   # 연간 실질 성장률 %, 연간 실업률 %(국제노동기구 추정)
_PERIOD_RE = {"Q": re.compile(r"\d{4}-Q[1-4]"), "M": re.compile(r"\d{4}-(0[1-9]|1[0-2])")}


_oecd_rest = {"until": 0.0}   # OECD 가 요청 제한(429)으로 답한 뒤 다시 물어도 되는 시각


def _oecd_kei(key, start):
    """OECD 주요 단기 경제 지표(KEI) 묶음에서 CSV 를 받아 {계열 이름: {OECD 지역 기호: [[기간, 값(, 표시)], …]}} 로 돌려준다.
    표시는 OECD 가 붙인 관측 상태가 보통(A)이 아닐 때만 셋째 칸에 넣는다(E = 추정, P = 잠정)."""
    url = ("https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_KEI@DF_KEI,4.0/%s?startPeriod=%s&format=csvfile"
           % (key, start))
    busy = "OECD 가 요청이 많다며 잠시 막았습니다(시간당 요청 수 제한). 한 시간쯤 뒤에 다시 받을 수 있습니다"
    if time.time() < _oecd_rest["until"]:   # 막힌 동안에는 묻지 않는다(물을수록 더 오래 막힌다)
        raise UpstreamError(busy, 502)
    try:
        raw = http_get(url, timeout=45, retries=0, accept="application/vnd.sdmx.data+csv; charset=utf-8").decode("utf-8", "replace")
    except UpstreamError as e:
        if (e.detail or {}).get("upstream_status") == 429:
            _oecd_rest["until"] = time.time() + 3600
            raise UpstreamError(busy, 502)
        raise
    rows = list(csv.reader(io.StringIO(raw)))
    if len(rows) < 2:
        raise UpstreamError("OECD 응답에 값이 없습니다", 502)
    head = [h.strip().lstrip("\ufeff") for h in rows[0]]
    names = ("MEASURE", "FREQ", "UNIT_MEASURE", "ACTIVITY", "ADJUSTMENT", "TRANSFORMATION")
    try:
        ik = [head.index(n) for n in names]
        ia, it, iv = head.index("REF_AREA"), head.index("TIME_PERIOD"), head.index("OBS_VALUE")
    except ValueError:
        raise UpstreamError("OECD 응답 형식이 바뀌었습니다", 502, {"head": ",".join(head)[:200]})
    ist = head.index("OBS_STATUS") if "OBS_STATUS" in head else -1
    name_of = {v: k for k, v in OECD_KEI.items()}
    out = {}
    for cells in rows[1:]:
        if len(cells) <= max(ik + [ia, it, iv]):
            continue
        name = name_of.get(tuple(cells[i].strip() for i in ik))
        period, value = cells[it].strip(), _num(cells[iv])
        if not name or value is None or not _PERIOD_RE[OECD_KEI[name][1]].fullmatch(period):
            continue
        point = [period, value]
        flag = cells[ist].strip() if 0 <= ist < len(cells) else ""
        if flag and flag != "A":
            point.append(flag[:2])
        out.setdefault(name, {}).setdefault(cells[ia].strip(), []).append(point)
    for by_area in out.values():
        for pts in by_area.values():
            pts.sort(key=lambda x: x[0])
    return out


def _wb_annual(countries, indicators, y0, y1):
    """세계은행 지표를 한 번에 받아 ({지표: {나라 기호: [[연도, 값], …]}}, 세계은행이 적은 갱신 날짜)로 돌려준다. 빈 해는 넣지 않는다."""
    url = ("https://api.worldbank.org/v2/country/%s/indicator/%s?source=2&format=json&per_page=2000&date=%d:%d"
           % (";".join(countries), ";".join(indicators), y0, y1))
    j = get_json(url, timeout=45)
    if not isinstance(j, list) or len(j) < 2 or not isinstance(j[0], dict) or not isinstance(j[1], list):
        raise UpstreamError("세계은행 응답에 값이 없습니다", 502, {"sample": json.dumps(j, ensure_ascii=False)[:200]})
    if (j[0].get("pages") or 1) > 1:
        raise UpstreamError("세계은행 응답이 한 쪽에 다 담기지 않았습니다", 502)
    out = {i: {} for i in indicators}
    for r in j[1]:
        if not isinstance(r, dict):
            continue
        ind = (r.get("indicator") or {}).get("id")
        area = r.get("countryiso3code") or (r.get("country") or {}).get("id")
        year, value = str(r.get("date") or ""), _num(r.get("value"))
        if ind in out and area and value is not None and re.fullmatch(r"\d{4}", year):
            out[ind].setdefault(area, []).append([year, value])
    for by_area in out.values():
        for pts in by_area.values():
            pts.sort(key=lambda x: x[0])
    return out, j[0].get("lastupdated")


GROWTH_PARTS = ("oecdQuarterly", "oecdMonthly", "oecdMore", "worldBank")


def _growth_part(key, producer):
    """나라별 통계의 요청 하나. 따로 저장해 둔다(메모리 6시간, 디스크 12시간): 하나가 실패해도 나머지는 그대로 쓰고
    실패한 것만 나중에 다시 받는다. 받지 못했을 때 예전에 받아 둔 것이 있으면 그것을 stale 표시와 함께 돌려주고(10분 뒤 다시 시도),
    없으면 오류를 내고 15분 동안은 출처에 다시 묻지 않는다(OECD 는 시간당 요청 수를 제한한다)."""
    def recent_failure():
        failed = _cache_get(key + "|failed")
        if failed is not None:
            raise UpstreamError(failed["message"], 502)

    def produce():
        recent_failure()   # 같은 때 온 다른 요청이 방금 실패했으면 또 묻지 않는다
        try:
            part = producer()
        except UpstreamError:
            raise
        except Exception as e:   # 응답 모양이 달라져 읽다가 난 오류도 '받지 못함'으로 다룬다(예전 저장본으로 넘어가도록)
            raise UpstreamError("응답을 읽지 못했습니다 (%s)" % e.__class__.__name__, 502)
        part["at"] = int(time.time())
        return part

    recent_failure()
    try:
        return cached_stale(key, 6 * 3600, produce, 12 * 3600)
    except UpstreamError as e:
        _cache_put(key + "|failed", {"message": e.message}, 900)
        raise


def macro_growth():
    """나라별 성장·고용·소비·무역: OECD 의 분기 성장률, 월별 실업률·경기선행지수·산업생산·소매판매·수출입·장기 금리·심리지수(최근 10년)와
    세계은행의 연간 성장률·실업률. 나라와 통계는 위에 정해 둔 것만 받는다(바깥에서 주소나 계열 이름을 넘겨받지 않는다). 네 요청을 따로 받아 따로 저장하므로
    일부가 실패하면 나머지만(예전에 받아 둔 것이 있으면 그것까지) 돌려주고, 실패한 요청만 나중에 다시 보낸다."""
    y = time.gmtime().tm_year
    codes = "+".join(c for _, cands, _ in GROWTH_AREAS for c in cands)

    def oecd(key, start):
        def produce():
            series = _oecd_kei(key, start)
            if not any(series.values()):
                raise UpstreamError("OECD 응답에 쓸 값이 없습니다", 502)
            return {"series": series}
        return produce

    def world_bank():
        series, updated = _wb_annual([w for _, _, w in GROWTH_AREAS], list(WB_SERIES.values()), y - 12, y)
        if not any(series.values()):
            raise UpstreamError("세계은행 응답에 쓸 값이 없습니다", 502)
        return {"series": series, "updated": updated}

    res, errs = _parallel({
        "oecdQuarterly": lambda: _growth_part("oecd|growth|q", oecd("%s.Q.B1GQ_Q.GR._T.Y.G1+GY" % codes, "%d-Q1" % (y - 10))),
        # 산업생산의 전년 대비를 10년치 내려면 지수가 한 해 더 있어야 한다
        "oecdMonthly": lambda: _growth_part("oecd|growth|m", oecd("%s.M.UNEMP+LI+PRVM.PT_LF+IX._T+BTE.Y+AA._Z" % codes, "%d-01" % (y - 11))),
        # 소매판매, 수출입, 장기 금리, 소비자·제조업 심리
        "oecdMore": lambda: _growth_part("oecd|growth|more", oecd("%s.M.TOVM+EX+IM+IRLT+CCICP+BCICP.GR+USD+PA+PB.G47+_T+_Z+C.Y+_Z._Z+GY" % codes, "%d-01" % (y - 10))),
        "worldBank": lambda: _growth_part("wb|growth", world_bank),
    }, wait=110)
    if not res:
        raise UpstreamError("나라별 성장·고용 통계를 받지 못했습니다: %s" % "; ".join(dict.fromkeys(errs.values()))[:240], 502)   # 같은 까닭은 한 번만 적는다

    def pick(name, src):
        """계열 하나를 화면 기호로 옮긴다. 후보 기호 가운데 값이 있는 첫 번째를 쓰고, 어느 기호를 썼는지도 적는다."""
        by_area, got, used = ((res.get(src) or {}).get("series") or {}).get(name) or {}, {}, {}
        for code, cands, _ in GROWTH_AREAS:
            for c in cands:
                if by_area.get(c):
                    got[code], used[code] = by_area[c], c
                    break
        return got, used

    quarterly, monthly, oecd_codes = {}, {}, {}
    for name, spec in OECD_KEI.items():
        got, used = pick(name, OECD_PART[name])
        (quarterly if spec[1] == "Q" else monthly)[name] = got
        oecd_codes[name] = used
    wb_part = res.get("worldBank") or {}
    wb = wb_part.get("series") or {}
    annual = {k: {code: wb.get(ind, {}).get(w) for code, _, w in GROWTH_AREAS if wb.get(ind, {}).get(w)}
              for k, ind in WB_SERIES.items()}
    at = {name: part.get("at") for name, part in res.items()}
    return {"areas": [a[0] for a in GROWTH_AREAS], "quarterly": quarterly, "monthly": monthly, "annual": annual,
            "oecdCodes": oecd_codes, "worldBankUpdated": wb_part.get("updated"), "errors": errs,
            # 새로 받지 못해 예전 저장본을 쓴 요청, 요청마다 받은 시각(fetchedAt 은 그 가운데 가장 오래된 것)
            "staleParts": [n for n in GROWTH_PARTS if (res.get(n) or {}).get("stale")], "partsAt": at,
            "source": "OECD 통계 API(주요 단기 경제 지표) · 세계은행 지표 API (둘 다 공식, 무료, 인증키 없음)",
            "fetchedAt": min([t for t in at.values() if t] or [int(time.time())])}


# ---------------------------------------------------------------- HTTP 처리
ROUTES = {}


def route(path):
    def deco(fn):
        ROUTES[path] = fn
        return fn
    return deco


@route("/api/chart")
def r_chart(q):
    p1 = q.get("period1")
    return yahoo_chart(q.get("symbol"), q.get("interval", "1d"), q.get("range", "1y"),
                       int(p1) if p1 else None, int(q["period2"]) if q.get("period2") else None)


@route("/api/spark")
def r_spark(q):
    return yahoo_spark((q.get("symbols") or "").split(","), q.get("interval", "1d"), q.get("range", "1mo"))


@route("/api/search")
def r_search(q):
    return search(q.get("q"))


@route("/api/news")
def r_news(q):
    return news(q.get("q"), q.get("lang", "ko"))


@route("/api/fundamentals")
def r_fund(q):
    return yahoo_fundamentals(q.get("symbol"))


@route("/api/sec/facts")
def r_sec_facts(q):
    return sec_facts(q.get("symbol"))


@route("/api/sec/filings")
def r_sec_filings(q):
    return sec_filings(q.get("symbol"), older=q.get("older") == "1")


@route("/api/kr/daily")
def r_naver(q):
    return naver_daily(q.get("code"), q.get("start"), q.get("end"))


@route("/api/orderbook")
def r_ob(q):
    return orderbook(q.get("exchange"), q.get("symbol"), q.get("limit", 20))


@route("/api/options")
def r_options(q):
    return us_options(q.get("symbol"), q.get("expiry"))


@route("/api/us/holders")
def r_us_holders(q):
    return us_holders(q.get("symbol"))


@route("/api/us/insiders")
def r_us_insiders(q):
    return us_insiders(q.get("symbol"))


@route("/api/us/earnings")
def r_us_earnings(q):
    return us_earnings(q.get("symbol"))


@route("/api/us/calendar")
def r_us_calendar(q):
    return us_calendar(q.get("days", 10), q.get("symbols"), q.get("back", 0))


@route("/api/us/summary")
def r_us_summary(q):
    return us_summary(q.get("symbol"))


@route("/api/us/list")
def r_us_list(q):
    return us_list()


@route("/api/us/peers")
def r_us_peers(q):
    return us_peers(q.get("symbol"))


@route("/api/kr/list")
def r_kr_list(q):
    return kr_list(q.get("market"))


@route("/api/kr/industries")
def r_kr_industries(q):
    return kr_industry(q.get("no")) if q.get("no") else kr_industries()


@route("/api/macro/calendar")
def r_macro_calendar(q):
    return macro_calendar(q.get("days") or 14, q.get("back") or 2)


@route("/api/kr/summary")
def r_kr_summary(q):
    return kr_summary(q.get("symbol"))


@route("/api/caps")
def r_caps(q):
    return market_caps(q.get("symbols"))


@route("/api/macro/us")
def r_macro_us(q):
    return macro_us()


@route("/api/macro/world")
def r_macro_world(q):
    return macro_world()


@route("/api/macro/yields")
def r_macro_yields(q):
    return macro_yields()


@route("/api/macro/growth")
def r_macro_growth(q):
    return macro_growth()


@route("/api/status")
def r_status(q):
    return {"ok": True, "userAgent": USER_AGENT, "allowedHosts": sorted(ALLOWED_HOSTS),
            "uptimeSec": int(time.time() - _stats["started"]), "upstreamCalls": _stats["upstream_calls"],
            "cacheHits": _stats["cache_hits"], "errors": _stats["errors"], "byHost": _stats["by_host"],
            "recent": list(_recent)[-80:], "serverTime": int(time.time())}


class Handler(SimpleHTTPRequestHandler):
    server_version = "StockDashboardLocal/1.0"
    extensions_map = dict(SimpleHTTPRequestHandler.extensions_map, **{
        ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8",
        ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
    })

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=WEB_DIR, **kw)

    def log_message(self, fmt, *args):
        if getattr(self.server, "verbose", False):
            sys.stderr.write("%s %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    def _host_ok(self):
        host = (self.headers.get("Host") or "").split(":")[0].lower()
        return host in ("127.0.0.1", "localhost")

    def _send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        gz = "gzip" in (self.headers.get("Accept-Encoding") or "") and len(body) > 1400
        if gz:
            body = gzip.compress(body, 5)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        if gz:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def end_headers(self):
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
            # 화면은 이 서버하고만 통신한다(바깥 스크립트·바깥 요청 차단)
            self.send_header("Content-Security-Policy",
                             "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                             "img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; "
                             "frame-ancestors 'none'")   # 다른 사이트가 이 화면을 보이지 않는 틀에 넣고 누르게 하는 것을 막는다
            self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def _cross_site(self):
        """다른 웹사이트가 이 컴퓨터의 브라우저를 시켜 로컬 API 를 부르는 것을 막는다.
        브라우저는 Sec-Fetch-Site 를 붙인다: 이 화면에서 부르면 same-origin, 주소창에 직접 치면 none.
        이 머리글이 없는 요청(curl·python 등 이 컴퓨터의 프로그램)은 막지 않는다."""
        site = (self.headers.get("Sec-Fetch-Site") or "").lower()
        return bool(site) and site not in ("same-origin", "none")

    def send_head(self):
        # 브라우저가 가진 화면 파일은 날짜가 지금 파일과 똑같을 때만 그대로 쓰게 한다. 파이썬의 기본 동작은 '지금 파일이 더 오래됐으면 그대로 쓰기'라,
        # 날짜가 앞선 사본(깃허브 ZIP, 되돌린 이전 판)으로 바꾸면 옛 파일과 새 파일이 섞여 화면이 깨진다
        since = self.headers.get("If-Modified-Since")
        if since:
            try:
                same = since == self.date_time_string(os.stat(self.translate_path(self.path)).st_mtime)
            except OSError:
                same = False
            if not same:
                del self.headers["If-Modified-Since"]
        return super().send_head()

    def list_directory(self, path):
        # 폴더 목록은 보여 주지 않는다
        self.send_error(404, "not found")
        return None

    def do_HEAD(self):
        if not self._host_ok():
            self.send_error(403, "local only")
            return
        if urllib.parse.urlsplit(self.path).path.startswith("/api/"):
            self.send_error(405, "use GET")
            return
        super().do_HEAD()

    def do_GET(self):
        if not self._host_ok():
            self.send_error(403, "local only")
            return
        parts = urllib.parse.urlsplit(self.path)
        if parts.path.startswith("/api/") and self._cross_site():
            self._send_json({"error": {"message": "다른 사이트에서 온 요청은 받지 않습니다"}}, 403)
            return
        if parts.path.startswith("/api/"):
            fn = ROUTES.get(parts.path)
            if not fn:
                self._send_json({"error": {"message": "없는 주소입니다"}}, 404)
                return
            q = {k: v[0] for k, v in urllib.parse.parse_qs(parts.query, keep_blank_values=False).items()}
            try:
                self._send_json(fn(q))
            except UpstreamError as e:
                self._send_json({"error": {"message": e.message, "detail": e.detail}}, e.status)
            except (ValueError, KeyError) as e:
                self._send_json({"error": {"message": "요청 값이 올바르지 않습니다", "detail": str(e)[:300]}}, 400)
            except Exception as e:  # 예상하지 못한 오류도 화면에 이유를 알려 준다
                self._send_json({"error": {"message": "서버 안에서 오류가 났습니다: %s" % e.__class__.__name__,
                                           "detail": str(e)[:300]}}, 500)
            return
        if parts.path in ("", "/"):
            self.path = "/index.html"
        super().do_GET()

    def do_POST(self):
        self.send_error(405, "read only")


class Server(ThreadingHTTPServer):
    request_queue_size = 128   # 기본값 5 로는 화면이 한꺼번에 여러 요청을 보낼 때 연결이 거절된 적이 있다
    daemon_threads = True


def _already_running(port):
    """그 포트에서 이 대시보드가 이미 돌고 있으면 True. 다른 프로그램이 쓰고 있으면 False."""
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        conn.request("GET", "/api/status", headers={"User-Agent": USER_AGENT})
        j = json.loads(conn.getresponse().read(20000).decode("utf-8"))
        return str(j.get("userAgent") or "").startswith("StockDashboardLocal/")
    except Exception:
        return False
    finally:
        conn.close()


def main():
    ap = argparse.ArgumentParser(description="주식 차트 분석 대시보드 로컬 서버")
    ap.add_argument("--port", type=int, default=8930)
    ap.add_argument("--open", action="store_true", help="시작하면 기본 브라우저로 화면을 연다")
    ap.add_argument("--verbose", action="store_true", help="요청 기록을 터미널에 적는다")
    args = ap.parse_args()
    httpd = None
    port = args.port
    for port in range(args.port, args.port + 20):
        try:
            httpd = Server(("127.0.0.1", port), Handler)
            break
        except OSError:
            # 일지·관심 종목·알림은 브라우저가 주소(포트 포함)마다 따로 저장한다. 같은 대시보드를 다른 포트로 하나 더 띄우면 모두 빈 것처럼 보인다.
            # 그래서 이미 켜져 있으면 그것을 연다.
            if _already_running(port):
                url = "http://127.0.0.1:%d/" % port
                print("대시보드가 이미 켜져 있습니다: " + url)
                if args.open:
                    webbrowser.open(url)
                return 0
            continue
    if httpd is None:
        print("빈 포트를 찾지 못했습니다 (%d~%d)." % (args.port, args.port + 19))
        return 1
    httpd.daemon_threads = True
    httpd.verbose = args.verbose
    url = "http://127.0.0.1:%d/" % port
    print("주식 차트 분석 대시보드가 켜졌습니다.")
    print("  브라우저에서 열 주소: " + url)
    print("  끄려면 이 창에서 Ctrl+C 를 누르세요.")
    if port != args.port:
        print("  주의: %d 포트를 다른 프로그램이 쓰고 있어 %d 로 켰습니다. 일지·관심 종목·알림은 주소마다 따로 저장되므로,"
              " 전에 %d 주소에서 적은 것은 여기서 보이지 않습니다." % (args.port, port, args.port))
    sys.stdout.flush()
    _disk_clean()
    prewarm()
    if args.open:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n서버를 껐습니다.")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
