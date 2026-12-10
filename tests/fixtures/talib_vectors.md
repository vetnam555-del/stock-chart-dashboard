# talib_vectors.json 설명

TA-Lib C 라이브러리가 자기 자신을 검사할 때 쓰는 회귀 테스트(`ta_regtest`)에서, 기준 시세 252봉과
"이 값이 나와야 한다"고 적혀 있는 숫자를 그대로 옮긴 파일이다.

- 지표 계산 코드는 만들지 않았고 TA-Lib도 실행하지 않았다. 모든 숫자는 C 소스의 글자에서 복사했다
  (`252-15` 같은 상수식만 계산했다).
- 값 비교 행 1,117개, 출력이 없어야 하는 행 38개, 오류 코드를 기대하는 행 13개.
- 아래 줄 번호는 모두 고정한 커밋 기준이다.

## 1. 출처

| 항목 | 값 |
|---|---|
| 저장소 | https://github.com/TA-Lib/ta-lib (BSD 3-Clause) |
| 브랜치 / 커밋 | `main` / `175556a3a601da69fe13d82f4828d94edd4ec284` (커밋 시각 2026-12-06T21:24:49Z) |
| 받은 시각 | 2026-12-07T18:03:24Z (커밋 SHA를 읽은 시각. 파일은 그 커밋 주소로 이어서 받음) |
| 파일 수 | 89개. 전부 그 커밋의 GitHub 디렉터리 목록과 git blob SHA-1이 일치함 (`provenance.files[].gitBlobMatchesRepoListing`) |

| JSON의 부분 | 온 곳 |
|---|---|
| `series` (open/high/low/close/volume 각 252개) | `src/tools/ta_regtest/test_data.c` 의 `TA_SREF_*_daily_ref_0_PRIV` 배열. `ta_regtest.c:853-858` 에서 252봉으로 묶임 |
| `altSeries.wilderSar` (high/low 38개) | `ta_test_func/test_sar.c:103-117` 의 Wilder 예제 데이터. SAR 표 5행만 이 데이터를 쓴다 |
| `cases` 중 `ta_regtest-table` | `ta_test_func/test_*.c` 17개 파일의 `tableTest`, `tableFirstBarSeed` 표 |
| `cases` 중 `legacy-v0.6.4` | `ta_test_legacy_data.h` (`TA_LEGACY_CASE`), 비교 코드는 `ta_test_legacy.c` |
| `cases` 중 `oracle-mfi` | `ta_test_func/test_mfi.c:146-` `mfiOracle` |
| `cases` 중 `oracle-quote-unit` | `ta_test_func/test_quote_unit.c:740-` `quOracleRow` |
| `cases` 중 `ema-variation-hand` | `ta_test_func/test_ema_variation.c:1287-` `evHand` (STOCHRSI 항목만) |
| `params`, `inputs`, `output` 이름 | `include/ta_func.h` 의 함수 원형 |
| `tolerance` | `test_util.c:652`, `src/ta_func/ta_utility.h:260` 외 (3절) |

`ta_test_func` 폴더의 116개 파일을 전부 받아 리터럴 표가 있는지 훑었고, 요청한 함수의 값이 있는 표는 위가 전부다.

## 2. 파일 구조

| 키 | 내용 |
|---|---|
| `provenance` | 저장소, 커밋, 받은 시각, 라이선스, 쓴 파일 목록(경로·역할·주소·해시) |
| `tolerance` | 손으로 쓴 표의 허용 오차 0.01 과 설명, 묶음별 비교 방식 |
| `series`, `seriesInfo`, `altSeries` | 시세 데이터와 그 위치 |
| `fieldGuide` | 필드 한 줄 설명 (복사한 값인지 계산해서 붙인 값인지 표시) |
| `compatibilitySources` | `tableFirstBarSeed` 표 위에 소스가 적어 둔 설명 5개 |
| `maTypes`, `legacyTolerance` | MA 종류 번호, legacy 묶음의 함수별 허용 오차 |
| `summary` | 함수별·묶음별 개수, 건너뛴 행과 이유 |
| `cases` | 값 비교 행 (한 줄에 하나) |
| `noOutputCases` | `TA_SUCCESS` 이지만 출력이 0개여야 하는 행. 값 비교 없음 |
| `errorCases` | `TA_SUCCESS` 가 아닌 반환 코드를 기대하는 행 |

## 3. 다섯 묶음과 허용 오차

각 행의 `tolerance` 는 "TA-Lib 자신의 검사가 그 행에 허용하는 절대 오차"다. `|계산값 - expected| <= tolerance` 로 쓰면 된다.

| `suite` | 행 | 값의 성격 | TA-Lib의 비교 |
|---|---|---|---|
| `ta_regtest-table` | 684 | 사람이 적은 표. 대부분 소수 2~4자리 | `checkExpectedValue()` (`test_util.c:594-677`): 개수 일치(643), `TA_REAL_EQ(expected, actual, 0.01)`(652), 시작 봉 일치(661). `TA_REAL_EQ(x,v,ep)` 는 `(v-ep)<=x && x<=(v+ep)` (`ta_utility.h:260`), 즉 절대 오차 0.01 이하(경계 포함) |
| `legacy-v0.6.4` | 390 | v0.6.4 가 낸 값을 17자리로 고정한 것. 0..251 전체 호출, 출력의 처음·가운데·끝 3곳 | `fabs(got - value) <= tol` (`ta_test_legacy.c:460`). `tol` 은 `LEGACY_TOL` 표(142-195)의 함수별 절대값, 표에 없는 함수는 0.0(완전 일치) |
| `oracle-mfi` | 24 | Tulip Indicators 0.9.2 와 pandas-ta-classic 0.6.52 의 MFI 값 | 절대 2e-12 (`test_mfi.c:144, 283, 290`). `expected` 는 Tulip 값, 다른 쪽은 `expectedAlternates` |
| `oracle-quote-unit` | 15 | 251번 봉의 값. pandas-ta-classic 0.6.52 로 구했거나, 거기서 얻을 수 없는 것은 공식을 그대로 옮겨 따로 계산했다고 소스가 밝힌다(`test_quote_unit.c:710-732`) | 상대 오차 `abs(got-expected) / abs(expected) <= tol` (785-787). 1e-12, ADX 계열만 1e-6 |
| `ema-variation-hand` | 4 | first-bar 시드에서의 STOCHRSI(14,5,3,EMA) outFastD | `abs(got-want) <= 8e-14 * max(abs(want), 1)` (`test_ema_variation.c:1405`) |

알아 둘 점.

- 손으로 쓴 표의 값은 반올림이 아니라 버림인 것이 많다. 예: SMA(2)의 1번 봉은 (91.5+94.815)/2 = 93.1575 인데
  표에는 93.15 (`test_ma.c:185`). 그래서 0.01 보다 좁게 잡으면 맞는 구현도 틀렸다고 나온다.
- `legacy-v0.6.4` 의 허용 오차는 TA-Lib 이 예전 자기 자신과 얼마나 같은지를 재는 값이라 아주 좁다. `tolerance: 0` (132행)은
  비트 단위 일치를 뜻하고, 0 이 아닌 값도 2e-15~3e-08 이다. TA-Lib 은 누적 계산에 `fma()` 를 쓰고(`ta_EMA.c:189`)
  창의 합을 더하고 빼며 갱신하므로(`ta_SMA.c:147-150`), 다른 언어로 따로 짠 구현은 맞게 짜도 끝자리가 다를 수 있다
  (자바스크립트에는 `fma` 가 없다). 이 묶음은 `tolerance` 대신 `1e-9 * max(1, |expected|)` 정도로 비교하기를 권한다.
  이 권고는 소스가 아니라 6절의 재계산 결과에 근거한 것이다.
- `oracle-quote-unit` 은 테스트가 가격에 2^-60 을 곱해 계산한 뒤 값을 되돌려 비교한다(`harnessScaling`). 2의 거듭제곱이라
  원래 가격으로 계산한 값과 같다. 이 묶음과 `ema-variation-hand` 는 봉 번호를 직접 적는 방식이라 TA-Lib 이 시작 봉을
  따로 검사하지 않는다(`begIdxAsserted: false`). 이 19행의 `expectedBegIdx`, `expectedNbElement`, `outIndex` 는
  같은 함수의 다른 행이나 lookback 식에서 계산해 붙인 값이다(`lookbackSource`).

## 4. C 표의 열과 JSON 필드

테스트 파일마다 `TA_Test` 구조체가 다르고 열 순서도 다르다(예: `test_macd.c`, `test_bbands.c`, `test_stoch.c` 는
시작 봉·개수가 값보다 앞에 온다). 그래서 열을 위치가 아니라 구조체 필드 이름으로 읽었고, 각 파일에서 표를 쓰는
코드(어느 함수를 어떤 입력으로 부르는지)를 읽어 `func`, `inputs` 를 정했다.

| C 표의 열 | JSON 필드 |
|---|---|
| `startIdx`, `endIdx` | `startIdx`, `endIdx` (C 호출의 범위) |
| `optIn*` 열 | `params`. 이름은 `ta_func.h` 원형의 `optIn*` 이름, MA 종류는 `"SMA"`, `"EMA"` 같은 짧은 이름(번호는 `maTypes`) |
| `unstablePeriod` | `unstablePeriod`, 적용되는 대상은 `unstableId` |
| `expectedRetCode` | `expectedRetCode`. `TA_SUCCESS` 가 아니면 `errorCases` 로 감 |
| `expectedBegIdx`, `expectedNbElement` | 같은 이름. 첫 출력의 봉 번호와 출력 개수 |
| `oneOfTheExpectedOutRealIndex…` | `outIndex`. 출력 배열 안의 위치(봉 번호가 아님) |
| `oneOfTheExpectedOutReal…` | `expected`(숫자), `expectedText`(소스에 적힌 글자) |
| 출력이 여러 개인 함수의 n번째 쌍 | 출력마다 한 행. `output` 은 원형의 출력 이름, `outputIndex` 는 순서 |
| `id`, `theFunction`, `testId`, `doPercentage`, `doAverage`, MA 종류 열 | `func` (다른 함수를 거쳐 부르면 `calledAs` 에 실제 호출) |
| 행 글자 전체, 위치 | `raw`, `source.file` / `source.line` / `source.table` |
| (열이 아님) 어느 표에 있는가 | `compatibility`, `emaVariation` (5절) |
| (계산) | `barIndex = expectedBegIdx + outIndex`. 시세 배열에서의 봉 번호 |

`lookback`, `firstInputBar`, `fullRangeEquivalent`, `partialRange`, `emaSeedWindows` 는 소스에 없는 값으로,
행을 다시 계산하기 쉽도록 붙인 것이다(4.3).

### 4.1 파일별 정리 (`ta_test_func/`)

| 파일 | 함수 | 입력 | 눈여겨볼 점 |
|---|---|---|---|
| `test_ma.c` | SMA EMA WMA DEMA TEMA TRIMA KAMA | close | `TA_MA(…, MA 종류)` 로 부른다. `func` 은 MA 종류의 함수, `calledAs` 에 `MA` |
| `test_rsi.c` | RSI CMO | close | |
| `test_macd.c` | MACD MACDFIX MACDEXT | close | 한 행에 출력 3개. Hist 값은 `(a)-(b)` 식으로 적혀 있어 계산해 넣음(`expectedIsExpression`). MACDFIX 는 신호 기간만 전달 |
| `test_bbands.c` | BBANDS | close | 출력 3개(Upper, Middle, Lower) |
| `test_stoch.c` | STOCH STOCHRSI | high/low/close, close | STOCHF 행은 표에 없다 |
| `test_adx.c` | ±DM ±DI DX ADX ADXR | high/low(/close) | `#if 0` 구간은 제외 |
| `test_mom.c` | MOM ROC ROCR | close | ROCP 행은 표에 없다 |
| `test_per_hl.c` | AROON AROONOSC CORREL BETA MIDPRICE | high, low | CORREL/BETA 는 inReal0 = high, inReal1 = low |
| `test_per_hlc.c` | CCI WILLR ULTOSC NATR | high/low/close | |
| `test_per_hlcv.c` | MFI AD ADOSC | high/low/close/volume | ADOSC 기간은 표가 아니라 코드에 고정(3,10 과 5,2) |
| `test_trange.c` | TRANGE ATR | high/low/close | `doAverage` 열이 둘을 가른다 |
| `test_sar.c` | SAR | Wilder 38봉 | `seriesId: "wilderSar"`. 봉 번호도 그 38봉 기준 |
| `test_stddev.c` | STDDEV | close | |
| `test_po.c` | APO PPO | close | `doPercentage` 열이 둘을 가른다 |
| `test_minmax.c` | MIN MAX MIDPOINT | **open** | 종가가 아니다. 위치만 내는 함수(MININDEX 등)는 제외 |
| `test_per_ema.c` | TRIX | close | |
| `test_per_ohlc.c` | BOP | open/high/low/close | |

다른 묶음의 입력: `legacy-v0.6.4` 는 가격 입력은 이름대로, 실수 입력은 첫째 close, 둘째 high (`ta_test_legacy.c:232-244`).
그래서 legacy 의 CORREL/BETA 는 (close, high), MIN/MAX/MIDPOINT 는 close 다. `oracle-quote-unit` 의 BETA 는 (close, volume).
행마다 `inputs` 에 적혀 있으니 그것을 따르면 된다.

### 4.2 값이 없는 행

`expectedNbElement` 가 0 인 행은 TA-Lib 이 값을 비교하지 않는다. 반환 코드가 성공이고 개수 0, 시작 봉 0 인지만 본다
(`test_util.c:650, 667-674`). 그 행의 시작 봉 열은 읽지 않는다. 이런 행은 `noOutputCases` 로 따로 뺐다.

### 4.3 호출 범위에 따라 값이 달라지는 행

TA-Lib 함수는 `startIdx..endIdx` 범위로 부른다. 대부분은 `startIdx` 가 lookback 보다 작으면 lookback 으로 올려 계산하므로
(예: `ta_RSI.c:135-139`) 전체 호출과 결과가 같다.

- `fullRangeEquivalent: true` (1,105행): 0..251 전체를 한 번 계산하고 `barIndex` 의 값을 비교하면 된다.
- `fullRangeEquivalent: false` (12행): 그 행의 `startIdx` 에서 시작하는 호출을 그대로 따라 해야 한다.
  `emaSeedWindows` 가 각 EMA 의 시드 구간 [첫 봉, 끝 봉]이다. 그 구간의 단순 평균을 구간 끝 봉의 EMA 값으로 삼고
  다음 봉부터 `barIndex` 까지 EMA 를 이어 가면 된다.
  - EMA 4행 (`test_ma.c:267, 268, 271, 274`). 기본 시드의 EMA 는 `startIdx - lookback` 부터 `period` 개 평균으로
    시작한다(`ta_EMA.c:178-185`). 249 에서 시작한 호출은 0 에서 시작한 호출과 값이 다르다.
  - APO/PPO 의 EMA 8행 (`test_po.c:157-160, 201-204`). 7절 참고.
- `partialRange`: `window-only`(창만 보는 함수라 어디서 시작해도 같음), `first-bar-seed-does-not-move`
  (first-bar 시드의 EMA, APO, PPO 는 항상 0번 봉에서 시작), `seed-at-call-start`, `ema-legs-seeded-at-startIdx`.
- `firstInputBar`: 그 호출이 읽는 첫 봉.

## 5. compatibility 와 EMA 시드

- 지금 `main` 의 표에는 compatibility 열이 없다. `TA_SetCompatibility` 는 남아 있지만 아무것도 바꾸지 않는다
  (`include/ta_func.h:22750-22756`, `include/ta_defs.h:170-177`). 예전 MetaStock 방식 RSI(lookback 이 하나 짧고
  시드 봉을 하나 더 내던 것)도 없어졌다(`test_internals.c:1585-1589`).
- 그 대신 `TA_SetEMAVariation` 이 생겼다(`ta_func.h:22737-22748`, `ta_defs.h:256-259`).
  기본 `TA_EMAVariation_SMA_SEED` 는 처음 `period` 개의 단순 평균으로, `TA_EMAVariation_FIRST_BAR_SEED` 는
  읽는 계열의 첫 값으로 EMA 를 시작한다. lookback, 첫 출력 봉, 출력 개수는 두 방식이 같다.
- 예전 METASTOCK 행들은 `tableFirstBarSeed` 표로 옮겨져 first-bar 시드로 실행된다. JSON 에서는
  `compatibility: "METASTOCK"` + `emaVariation: "TA_EMAVariation_FIRST_BAR_SEED"` (161행). 표마다 소스가 붙여 둔
  설명은 `compatibilitySources` 에 있다(0.7.1 의 METASTOCK 행이거나, 0.6.4 가 그 모드에서 낸 값).
  `compatibility: "FIRST_BAR_SEED"` (4행)는 METASTOCK 과 무관하게 이 설정용으로 쓰인 값이다.
- first-bar 시드의 영향을 받는 함수(`test_ema_variation.c:113-123`): 요청 목록 가운데 EMA, DEMA, TEMA, TRIX, MACD, MACDFIX,
  그리고 EMA/DEMA/TEMA 종류를 고른 경우의 APO, PPO, BBANDS, MACDEXT, STOCH, STOCHF, STOCHRSI. 나머지(RSI, CMO, ATR, ADX 계열,
  KAMA, ADOSC 등)는 바뀌지 않는다. METASTOCK 표의 SMA/WMA 행은 기본 표와 값이 같다.
- first-bar 시드의 단계별 규칙(`test_ema_variation.c:710-717`): 입력(또는 입력을 봉마다 바꾼 값)을 받는 EMA 는 그 계열의
  첫 봉 값에서 시작하고, 기간이 다른 EMA 들도 같은 봉에서 시작한다. 다른 단계의 출력을 받는 EMA 는 그 호출에서 앞 단계가
  내놓는 첫 값에서 시작한다. 0..251 전체 호출로 풀면 다음과 같다.
  - EMA: 0번 봉 값에서 시작해 1번 봉부터 누적(`ta_EMA.c:171-175`). 출력은 그대로 `period-1` 번 봉부터.
  - DEMA / TEMA / TRIX: EMA1 은 0번 봉, EMA2 는 `period-1` 번 봉의 EMA1 값, EMA3 는 `2*(period-1)` 번 봉의 EMA2 값에서 시작
    (`ta_DEMA.c:200-211`, `ta_TEMA.c:202-213, 250-257`, `ta_TRIX.c:153-164, 201-208`).
  - MACD / MACDFIX: 두 EMA 모두 0번 봉, 신호선은 `slow-1` 번 봉의 MACD 값에서 시작(`ta_MACD.c:258-275`).
  - APO / PPO: 두 EMA 모두 0번 봉(`ta_APO.c:304-317`, `ta_PPO.c:337-346`).
  - STOCH / STOCHF: 원래 %K 를 그 첫 봉(`fastK-1`)부터 구해 거기서 평활을 시작한다(`ta_STOCH.c:257-269`, `ta_STOCHF.c:241-249`).

MetaStock 방식 시드를 지원하지 않는 구현이라면 `compatibility: "DEFAULT"` 인 952행만 쓰면 된다.

## 6. 확인한 것

- 구조: 시세 5종 각 252개, 모든 행의 `expected` 가 숫자, `0 <= barIndex < 252`(SAR 표 5행은 38 미만),
  `barIndex == expectedBegIdx + outIndex`, `id` 중복 없음, `uncertain` 으로 표시한 행 없음.
- 열 해석 검증: 납품물이 아닌 일회용 파이썬으로 시세에서 값을 직접 다시 계산했다. 1,117행 전부 재현됐다.
  - 손으로 쓴 표 684행: 전부 TA-Lib 과 같은 0.01 이내. 가장 큰 차이는 0.00994 (`test_trange.c:126`, 표 3.55, 계산 3.55994).
  - legacy 390행: 전부 절대 오차 1.4e-11 이내. 이 중 353행은 TA-Lib 자체 허용 오차 이내다. 나머지 37행은
    그 한도(0.0 또는 1e-12 이하)를 넘지만 차이는 절대 2.1e-12, 상대 2.5e-13 이하다. 일회용 스크립트는 `fma` 를 쓰지 않고
    창의 합도 매번 새로 더하므로 끝자리가 달라진 것으로 본다. SMA 9행 중 7행도 여기에 든다(최대 8.5e-14).
  - 외부 기준값 43행(MFI 24, quote-unit 15, STOCHRSI 4): 전부 각자의 허용 오차 이내.
  - `emaSeedWindows` 가 붙은 24행은 그 구간만으로, `firstInputBar` 가 0 보다 큰 36행은 그 봉부터 자른 시세만으로도 재현됐다.
- 이 재계산은 열과 인덱스를 제대로 읽었는지 확인하려는 것이고, 기준값을 만든 것이 아니다. JSON 의 숫자는 전부 소스에서 왔다.
- 추출과 확인에 쓴 스크립트는 이 저장소에 넣지 않았다.

## 7. 다시 구현할 때 맞춰야 하는 규칙

소스에서 읽은 내용이고, 6절의 재계산으로 표의 값과 맞는 것을 확인했다. 파일은 `src/ta_func/` 아래다.
특별히 적지 않으면 기본 설정(SMA 시드, unstable period 0)과 0..251 전체 호출 기준이다.

공통

- 출력 배열의 0번은 `outBegIdx` 봉이다. lookback 이전 봉에는 값이 없다.
- unstable period 는 lookback 에 더해져 첫 출력을 그만큼 늦출 뿐이고, 그 봉들은 계산만 하고 버린다(`ta_RSI.c:211-227`).
  전체 호출이면 같은 봉의 값은 달라지지 않는다. DEMA 는 EMA lookback 의 2배라 두 번 더해진다(`ta_DEMA.c:148-149`).
  기본은 0 이다(전역 설정은 0 으로 초기화된다, `src/ta_common/ta_global.h:107-114`). 0 이 아닌 행은 ATR, DEMA, EMA, RSI 와
  기간 1 의 ±DI/±DM 뿐이고, 기간 1 은 unstable period 를 무시한다.

이동평균

- SMA (`ta_SMA.c:66, 147-152`): 오늘을 포함한 `period` 개의 평균. lookback = `period - 1`.
- EMA (`ta_EMA.c`): `k = 2/(period+1)` (131-135), 시드는 처음 `period` 개의 단순 평균(178-185),
  이후 `ema = (1-k)*ema + k*x` (187-196). lookback = `period - 1 + unstable` (69). 기간 1 은 입력 그대로(157-168).
- WMA (`ta_WMA.c:157, 198, 212`): 가중치 1..period, 최신 봉이 `period`, 나누는 수 `period*(period+1)/2`.
- TRIMA (`ta_TRIMA.c:73, 148-160`): 가운데가 가장 큰 삼각형 가중. 기간 4 는 (1,2,2,1)/6, 기간 5 는 (1,2,3,2,1)/9.
  SMA 를 두 번 적용한 것과 같다. lookback = `period - 1`.
- DEMA (`ta_DEMA.c:149, 214-243, 256`): `2*EMA1 - EMA2`. EMA2 의 시드는 EMA1 의 처음 `period` 개 값의 평균.
  lookback = `2*(period-1)`.
- TEMA (`ta_TEMA.c:154, 216-272, 286`): `3*EMA1 - 3*EMA2 + EMA3`, 같은 방식으로 3단. lookback = `3*(period-1)`.
- TRIX (`ta_TRIX.c:129, 167-223, 246`): 3단 EMA 의 1봉 변화율 `(EMA3[t]/EMA3[t-1] - 1) * 100`. lookback = `3*(period-1) + 1`.
- KAMA (`ta_KAMA.c:88, 141-142, 218, 237-254`): 시작값은 `period - 1` 번 봉의 가격. 효율비 = `|p[t]-p[t-period]| / 최근 period 개 1봉 변화 절대값의 합`
  (1 을 넘으면 1), 평활 상수 = `(효율비*(2/3 - 2/31) + 2/31)^2`, `kama = kama + 상수*(p[t] - kama)`. lookback = `period`.
- `TA_MA` 는 기간 1 이면 종류와 무관하게 입력을 복사한다(`ta_MA.c:219`).

MACD 계열

- MACD (`ta_MACD.c`): lookback = `(slow-1) + (signal-1)` (97). 느린 EMA 는 0..slow-1 평균으로, **빠른 EMA 는 slow-fast..slow-1
  평균으로** 시드한다(287-302). 즉 두 시드 구간의 끝이 같은 봉이다. 신호선 시드는 MACD 선의 처음 `signal` 개 평균(318-333).
  Hist = MACD - 신호선(357, 374). 신호 기간 1 이면 신호선 = MACD 선(344-346). fast > slow 로 주면 바꿔서 쓴다(175-181).
- MACDFIX (`ta_MACDFIX.c:75, 139-151`): 시드 구간은 12/26 그대로, 계수만 0.15 와 0.075.
- MACDEXT (`ta_MACDEXT.c:182-196, 213-221, 260-310`): 세 종류가 모두 EMA 이고 기간이 2 이상이면 MACD 와 같다. 아니면 두 이동평균을
  같은 봉(둘 중 큰 lookback)부터 `TA_MA` 로 구해 빼고, 그 선에 신호용 `TA_MA` 를 적용한다.
- APO / PPO (`ta_APO.c:253-356`, `ta_PPO.c`): EMA 를 고르면 **두 EMA 를 각자의 구간으로** 시드한다. 빠른 EMA 는 0..fast-1,
  느린 EMA 는 0..slow-1 이고, 이 점이 MACD 와 다르다. 12/26 의 첫 값(25번 봉)은 -4.1103 이다(`test_po.c:151`).
  또 이 경로는 `startIdx` 를 lookback 으로 올리지 않고 그대로 쓴다(292-303). 그래서 `startIdx` 가 `fast - 1` 을 넘으면
  빠른 EMA 의 시드 구간 끝이 `startIdx` 가 되어 값이 달라진다. `startIdx` = 25 인 호출의 25번 봉 값은 두 단순 평균의 차인
  -3.3124 다(`test_po.c:157`, 소스 설명은 145-150). PPO = `(fast - slow) / slow * 100`. SMA/WMA 를 고르면 창만 보므로 범위와 무관하다.

RSI, CMO

- RSI (`ta_RSI.c`): lookback = `period + unstable` (80). 첫 평균 상승/하락은 처음 `period` 개 변화의 합을 `period` 로 나눈 것
  (151-178), 이후 Wilder 방식 `avg = (avg*(period-1) + 오늘 값) / period` (239-244).
  `RSI = 100 * avgGain / (avgGain + avgLoss)` (248). 둘의 합이 0(정확히는 2.2e-308 미만)이면 50 (246-254).
- CMO (`ta_CMO.c:74, 188-228`): 같은 Wilder 평활. `100 * (gain - loss) / (gain + loss)`, 합이 0 이면 0.

ATR, 방향성 지표

- TRANGE (`ta_TRANGE.c:62, 141-153`): `max(H-L, |전일 C - H|, |전일 C - L|)`, 1번 봉부터.
- ATR (`ta_ATR.c:77, 191-218, 239`): 시드는 1..period 번 봉 TR 의 단순 평균, 이후 Wilder. lookback = `period`. 기간 1 은 TRANGE 와 같다.
  NATR = `ATR / 종가 * 100` (`ta_NATR.c:284`).
- ±DM1 (`ta_ADX.c:186-190, 303-306`): 고가 상승폭과 저가 하락폭 중 큰 쪽만, 양수일 때만. 같으면 둘 다 0.
- ±DM, ±DI (`ta_PLUS_DM.c:69-75, 240-305`, `ta_PLUS_DI.c:78-83, 251-306, 411`): 처음 `period - 1` 개의 **합**으로 시작하고
  이후 `sum = sum - sum/period + 오늘 값`. ±DM 의 lookback 은 `period - 1`, ±DI 는 `period`. `±DI = 100 * DM / TR`.
  기간 1 은 평활 없이 DM1, DI 는 `DM1 / TR1` (100 을 곱하지 않음), lookback 1.
- DX = `100 * |+DI - -DI| / (+DI + -DI)` (`ta_ADX.c:377-383`), lookback `period` (`ta_DX.c:79`).
- ADX (`ta_ADX.c:79, 327-388, 438`): 첫 값은 처음 `period` 개 DX 의 평균, 이후 Wilder. lookback = `2*period - 1`.
- ADXR (`ta_ADXR.c:74, 164, 177`): `(ADX[t] + ADX[t-(period-1)]) / 2`. lookback = `3*period - 2`.

스토캐스틱

- STOCH (`ta_STOCH.c`): 원래 %K = `(C - 최저) / (최고 - 최저) * 100`, 창은 오늘을 포함한 `fastK` 봉(239-247, 356).
  창이 평평하면 0 (354-360). **slowK = 원래 %K 의 이동평균(369), slowD = slowK 의 이동평균(384)**. 종류의 기본은 SMA(161-170).
  lookback = `(fastK-1) + MA lookback(slowK) + MA lookback(slowD)` (97-103).
- STOCHF (`ta_STOCHF.c:201-203, 336, 347`): fastK = 원래 %K, fastD = 그 이동평균.
- STOCHRSI (`ta_STOCHRSI.c:82, 197, 205`): RSI 를 구한 뒤 그 값을 고가·저가·종가 자리에 모두 넣어 STOCHF 를 계산한다.
  lookback = `RSI lookback + STOCHF lookback`.

SAR (`ta_SAR.c`)

- lookback 1 (76). 첫 방향: 0번과 1번 봉 사이의 -DM 이 0 보다 크면 매도, 아니면(0 이면) 매수(206-219, 설명은 147-153).
- 첫 SAR(1번 봉): 매수면 0번 봉 저가, 매도면 0번 봉 고가. 극점은 1번 봉의 고가/저가(223-234).
  예: Wilder 데이터의 첫 값은 0번 봉 저가인 50.00 (`test_sar.c:126`).
- 매수 중 저가가 SAR 이하이면(250) 반전: 그 봉의 SAR 은 직전 극점이고, 전일·당일 고가보다 낮지 않게 올린다(254-267).
  가속 계수를 처음 값으로, 극점을 당일 저가로 바꾸고 다음 SAR 을 바로 계산한다(269-283). 매도 쪽은 반대(314-347).
- 반전이 없으면 새 극점일 때만 가속 계수를 더하고 최대값에서 멈춘다(290-298). 다음 SAR = `SAR + af*(극점 - SAR)` 을
  전일·당일 저가(매수) 또는 고가(매도) 안쪽으로 제한한다(300-311, 364-375).
- 가속 계수가 최대값보다 크면 최대값으로 낮춘다(196-201). 시작 봉에 따라 값이 달라지는 함수다.

밴드, 분산

- VAR (`ta_VAR.c:182`): 모집단 분산(`period` 로 나눔). `optInNbDev` 는 값에 쓰이지 않는다.
- STDDEV (`ta_STDDEV.c:134, 153-163`): `sqrt(VAR) * nbDev`.
- BBANDS (`ta_BBANDS.c:371-389, 392-395, 432`): 가운데 = 고른 이동평균, 폭 = **입력의 표준편차**(이동평균 종류와 무관하게
  창의 단순 평균 기준, 모집단). 위 = 가운데 + `nbDevUp` * 표준편차, 아래 = 가운데 - `nbDevDn` * 표준편차.

그 밖

- CCI (`ta_CCI.c:90, 306-308`): `(TP - TP 평균) / (0.015 * 평균 절대 편차)`, TP = (H+L+C)/3. lookback `period - 1`.
- WILLR (`ta_WILLR.c:71, 283, 294`): `(최고 - C) / (최고 - 최저) * -100`, 평평하면 0.
- MFI (`ta_MFI.c:82, 191-225, 262-267`): TP 가 오르면 양, 내리면 음의 자금 흐름(TP*거래량). `100 * 양 / (양 + 음)`, 합이 0 이면 0. lookback `period`.
- AROON (`ta_AROON.c:67, 148-204`): 창은 `period + 1` 봉. 같은 값이면 가장 최근 봉이 극점. `100 * (period - 극점 이후 봉 수) / period`.
  AROONOSC = Up - Down (`ta_AROONOSC.c:211`).
- ULTOSC (`ta_ULTOSC.c:94, 202-225, 292-304, 411-421, 449`): BP = `C - min(L, 전일 C)`, 기간마다 BP 합 / TR 합. 세 기간을 정렬해
  가장 짧은 쪽에 4, 중간 2, 긴 쪽 1 의 가중을 주고 7 로 나눠 100 을 곱한다. lookback = 가장 긴 기간.
- AD (`ta_AD.c:129-142`), OBV (`ta_OBV.c:103-111`): `startIdx` 봉에서 누적을 시작한다. OBV 의 첫 값은 그 봉의 거래량.
- ADOSC (`ta_ADOSC.c:89, 191-259`): 두 EMA 모두 **첫 AD 값**으로 시작한다(단순 평균 시드가 아님). lookback = 긴 기간 - 1.
- LINEARREG 계열 (`ta_LINEARREG.c:162-185`, `ta_TSF.c:185`, `ta_LINEARREG_SLOPE.c:180`, `ta_LINEARREG_INTERCEPT.c:182`):
  창의 가장 오래된 봉을 x = 0, 최신을 x = `period-1` 로 둔 최소제곱 직선 `b + m*x`.
  LINEARREG = `b + m*(period-1)`, TSF = `b + m*period`, SLOPE = `m`, INTERCEPT = `b`. lookback `period - 1`.
- BETA (`ta_BETA.c:76, 174, 242-270`): 두 계열의 1봉 수익률로, inReal0 수익률에 대한 inReal1 수익률의 회귀 기울기. 수익률 `period` 개(가격 `period+1` 개).
- CORREL (`ta_CORREL.c:76, 211-213`): 창의 피어슨 상관계수. lookback `period - 1`.
- MOM, ROC, ROCP, ROCR (`ta_MOM.c:160`, `ta_ROC.c:159`, `ta_ROCP.c:159`, `ta_ROCR.c:159`): `p - prev`, `(p/prev - 1)*100`,
  `(p - prev)/prev`, `p/prev`. prev 는 `period` 봉 전. ROC, ROCP, ROCR 은 prev 가 0 이면 0.
- MIN, MAX (`ta_MIN.c:68`, `ta_MAX.c:68, 123`): 오늘을 포함한 `period` 봉의 최저/최고. lookback `period - 1`.
  MIDPOINT (`ta_MIDPOINT.c:69, 315`): 같은 창의 `(최고 + 최저) / 2`.
  MIDPRICE (`ta_MIDPRICE.c:72, 322`): `(창의 최고 고가 + 최저 저가) / 2`.
- BOP (`ta_BOP.c:116-117`): `(C - O) / (H - L)`, 범위가 0 이하면 0.

## 8. 뽑지 않은 것

- 요청 목록에 없는 함수의 행(MAMA, T3, MININDEX 등 위치 함수, `evHand` 의 다른 19개 함수, legacy 의 86개 함수).
  목록은 `summary.skippedRows`, `summary.legacyFunctionsNotExtracted`.
- 252봉이 아닌 합성 데이터의 기준값(`ta_test_reference_golden.c` 등)과, 리터럴 값 없이 테스트 안의 C 모델과 비교하는 구간.
- 요청 함수 중 손으로 쓴 표가 없는 것: STOCHF, ROCP, OBV, VAR, LINEARREG, LINEARREG_SLOPE, LINEARREG_INTERCEPT, TSF.
  이들은 legacy 값만 있다(STOCHF 는 quote-unit 1행 추가). STOCHRSI 는 반대로 legacy 값이 없다.
- 받지 않은 파일: `src/tools/ta_regtest/CLAUDE.md`(에이전트용 지시문이라 일부러 받지 않음), 코드 생성기·퍼즈 데이터 등 표와 무관한 파일.
