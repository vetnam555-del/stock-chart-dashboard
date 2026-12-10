#!/usr/bin/env python3
# 모든 검사를 한 번에 돌린다: 문법, 화면 쪽 계산(*.mjs), 서버 쪽(server_*.py). 하나라도 실패하면 끝내는 값이 1 이다.
# 실행(프로젝트 폴더에서): /usr/bin/python3 -I tests/run.py   한 파일만: /usr/bin/python3 -I tests/run.py unit sentence
import glob, os, re, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc"


rel = lambda f: os.path.relpath(f, ROOT)   # jsc 는 한글이 든 전체 경로를 열지 못한다. 프로젝트 폴더에서 본 경로로 준다


def run(cmd):
    t = time.time()
    # 화면의 시각은 보는 컴퓨터의 시간대로 나온다. 검사의 기대값은 한국 시각으로 적혀 있으므로 어디서 돌려도 한국 시간대로 돌린다
    p = subprocess.run(cmd, cwd=ROOT, env=dict(os.environ, TZ="Asia/Seoul"), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, universal_newlines=True, errors="replace")
    return p.returncode, p.stdout, time.time() - t


def main():
    only = sys.argv[1:]
    js = sorted(f for f in glob.glob(os.path.join(HERE, "*.mjs")) if not only or os.path.basename(f)[:-4] in only)
    py = sorted(f for f in glob.glob(os.path.join(HERE, "server_*.py")) if not only or os.path.basename(f)[:-3] in only)
    if not os.path.exists(JSC):
        print("이 맥에 자바스크립트 실행기(jsc)가 없어 화면 쪽 검사는 돌리지 못합니다"); js = []
    jobs = [] if only or not js else [("문법", [JSC, "tests/syntax.js", "--"] + sorted(rel(f) for f in glob.glob(os.path.join(ROOT, "web/js/**/*.js"), recursive=True)))]
    jobs += [(os.path.basename(f)[:-4], [JSC, "-m", rel(f)]) for f in js] + [(os.path.basename(f)[:-3], ["/usr/bin/python3", "-I", "-B", f]) for f in py]
    bad, total = [], 0
    with ThreadPoolExecutor(4) as ex:
        for (name, _), (code, out, sec) in zip(jobs, ex.map(lambda j: run(j[1]), jobs)):
            m = re.findall(r"통과 ([\d,]+)건, 실패 (\d+)건", out); n = int(m[-1][0].replace(",", "")) if m else None
            failed = code != 0 or (m and int(m[-1][1]) > 0) or (name == "문법" and "오류 0개" not in out) or (name != "문법" and n is None)
            total += n or 0
            print("%s %-16s %s (%.1f초)" % ("실패" if failed else "통과", name, out.strip().split("\n")[-1][:60] if name == "문법" else "%s건" % n, sec))
            if failed:
                bad.append(name); print("\n".join("    " + x[:300] for x in out.strip().split("\n") if re.search(r"실패|오류|Exception|Error|✗", x))[:4000])
    print("\n모두 %d건 통과, 실패한 파일 %d개%s" % (total, len(bad), ": " + ", ".join(bad) if bad else ""))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
