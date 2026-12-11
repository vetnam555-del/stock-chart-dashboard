# 다른 곳에서 가져온 것

`tests/fixtures/talib_vectors.json` 의 기준값은 [TA-Lib](https://github.com/TA-Lib/ta-lib)의 자기 검사 자료에서 옮긴 것입니다. 이 자료의 사용 조건은 아래와 같습니다.

```text
Copyright (c) 1999-2026, Mario Fortier

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

`tests/fixtures/api/` 의 통계 견본은 미국 노동통계국(BLS), 국제결제은행(BIS), 경제협력개발기구(OECD), 세계은행이 공개한 값입니다.

## 공개 주식 화면

공개 주식 페이지는 [TradingView 공식 위젯](https://www.tradingview.com/widget-docs/getting-started/)을 출처 링크·브랜딩과 함께 표시합니다. 시장별 범위·지연은 [북미 시장표](https://www.tradingview.com/widget-docs/markets/north-america/)와 [데이터 FAQ](https://www.tradingview.com/widget-docs/faq/data/)를 따릅니다. 위젯의 원시 시세·지표는 수집하지 않습니다.

개인 키 화면은 [금융위원회 주식시세정보](https://www.data.go.kr/data/15094808/openapi.do)(원천: 한국거래소)로 브라우저가 직접 요청합니다. 공공누리 4유형·제3자 무단 제공·재배포 금지. 승인 키와 시세 사본은 이 저장소에 없습니다. [KRX 개별종목 시세 추이](https://data.krx.co.kr/contents/MDC/MDI/mdiLoader/index.cmd?menuId=MDC0201020103)는 이용자가 직접 열어 허용된 범위에서 파일을 받는 링크입니다.
