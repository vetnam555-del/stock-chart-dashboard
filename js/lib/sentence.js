// 문장 → 조건식. 정해진 낱말과 문형으로 알아듣는 변환기다. AI 해석이 아니며, 모르는 말은 모른다고 돌려준다.
// 원칙: 문장을 끝까지 다 알아듣거나, 못 알아들은 낱말을 그대로 돌려준다. 일부를 말없이 빼거나 뒤집지 않는다.
// 하는 일
//  1) lex: 문장을 낱말 조각(토큰)으로 자른다. 숫자는 단위까지 함께 읽는다(7만 5천원 → 75000원, 세 배 → 3배, 석 달 → 3개월).
//     사전에 없는 말은 'unk' 조각이 된다. 조각마다 문장에서의 자리(s, e)를 들고 다닌다.
//  2) segment: 사는 말·파는 말·손절·익절·보유를 기준으로 어느 조건이 누구의 것인지 나눈다.
//  3) split: 한 구간을 또는 → 그리고 로 자르고(-고, -지만, -면, 쉼표, 에서, 다가, 후), 한 조각에 조건이 둘 붙어 있으면 거기서도 자른다(extents).
//  4) handle: 조건 하나를 식으로 바꾼다. 쓴 조각에 표시(u0)를 하고, 뜻이 있는데 쓰이지 않은 조각은 모두 unparsed 로 간다.
//  5) 산 값에 견준 등락·고점 대비 하락·며칠 뒤는 식이 아니라 손절·익절·추적 손절·최대 보유 설정이 된다.
// 돌려주는 값: { entry, exit, opts: { stop, take, trail, maxHold }, parts: [알아들은 조건 설명], unknown: [못 알아들은 조각],
//              unparsed: [{ text, start, end }] (text 문자열 안의 자리), text: 자리를 잰 문장, notes: [덧붙이는 말], noEntry }
//              하나도 못 알아들으면 null
// 말의 뜻을 이렇게 정했다(화면에도 적는다)
//  - "아래면·위면" 같은 말은 그 상태인 동안 참인 식(<, >)으로, "이상·이하"는 값이 꼭 같은 날도 넣은 식(>=, <=)으로, "돌파·이탈·올라가면·내려가면" 같은 말은 넘어가는 그 봉에서만 참인 식(cross, crossdown)으로 바꾼다.
//  - "20일선"의 일·봉은 봉 개수다. "주"는 일봉에서 5봉으로 본다(주봉 차트에서는 1봉, 52주·104주처럼 해로 나눠지는 주는 일봉에서 한 해 252봉). 개월은 일봉에서 21봉(한 달만 20봉).
//    일봉이 아니면 봉 개수가 실제로 얼마나 긴지를 덧붙여 알린다(60분봉의 20봉은 사흘쯤이다). 분봉에서 "52주 신고가"처럼 주·개월·년으로 말한 고점과 저점은
//    분봉 수백 개로는 담기지 않으므로 식을 만들지 않고 못 알아들은 말로 알린다.
//  - 부정("넘지 못하면", "~지 않으면", "아니면", "못 넘으면")은 그 조건의 반대로 바꾼다. 상태 말은 반대 상태(> → <=),
//    넘어가는 말(돌파·이탈)은 "넘어가 있지 않은 상태"(cross(a, b) → a <= b)로 본다. 그 밖의 식은 not ( … ).
//  - 부정하는 말이 읽히지 않고 남으면 그 조건을 통째로 못 알아들은 것으로 친다(반대 뜻의 식이 남지 않게).
//  - 사고파는 말의 부정("사지 말고", "매수하지 말고", "팔지 마", "매수 금지")은 그 조건을 진입(청산) 식에서 빼는 조건(and not)으로 넣는다.
//  - "금요일 빼고·제외하고·말고·피하고", "역배열만 아니면"은 그 조건의 반대를 나머지와 "그리고"로 잇는다. 무엇을 빼는지 확실하지 않으면 그 조건을 넣지 않고 알린다.
//  - "20일선 이탈이나 RSI 70 이상"처럼 끝난 조건 둘을 잇는 "이나·나"는 또는이다. "-고·-면"보다 먼저 묶는다("양봉이고 A나 B면" → 양봉 and (A or B)).
//  - "어제 하락하고 오늘 상승하면"의 어제는 앞 봉의 움직임이고, "어제보다·전일 대비 하락"은 지금 봉의 움직임이다.
//  - 이동평균 둘을 "20일선과 5일선"처럼 나란히 적은 골든·데드크로스는 적은 순서와 상관없이 짧은 선이 긴 선을 넘는 것이다. "20일선이 5일선을"처럼 누가 누구를 넘는지 조사로 밝히면 그대로 따른다.
//  - "3일 동안 RSI가 30 아래면"의 3일은 이어진 봉 수다("3일 연속"과 같다). 지표의 기간은 "3일 RSI"처럼 바로 붙여 적은 것만이다.
//  - "5% 오르면 판다"는 산 값과 견준 익절이고, "하루에·당일·전일 대비 5% 오르면"은 그 봉의 등락률이다. "하루에 5% 오르거나 3% 내리면"의 3%도 하루의 등락률이다.
//  - "1000원 오르면"은 그만큼 움직인 것이고 "1000원 위로 올라가면"은 그 값을 넘는 것이다. 산 값에서 잰 금액과 최소 보유 기간("5일 이상 보유", "10일 지나고 …")은 설정이 없어 못 알아들은 말로 알린다.
//  - "…면 보유, 아니면 매도"는 보유 조건이 거짓일 때, "…면 매수, 아니면 매도"와 "하나라도 깨지면 매도"는 사는 조건 전체가 거짓일 때 판다.
//  - "20일선의 95% 아래"는 20일선 값의 95%이고 "20일선보다 5% 아래"는 5% 떨어진 값이다. 둘 중 어느 쪽인지 모르는 "20일선 대비 95%"는 식을 만들지 않고 되묻는다.

// ---------------------------------------------------------------- 1) 낱말
// [정규식, 조각, 조건] 조건 'b': 앞 글자가 한글이면 안 된다(회사·조사의 "사"를 사는 말로 읽지 않게). 'a': 앞 조각에 바로 붙어 있어야 한다(조사·어미).
// 한 자리에서 가장 길게 맞는 것을 쓴다. 길이가 같으면 먼저 적은 것.
const dirW = (d, o) => ({ k: 'dir', d, ...o }), P = (v) => ({ k: 'p', v }), conn = (j) => ({ k: 'conn', j }), act = (a) => ({ k: 'act', a });
const FILL = { k: 'fill' }, UNK = { k: 'unk' };
const NOT = '(?:는|도|를)?\\s*(?:않|못\\s*하|못\\s*했|못|말(?!일)|마(?!감|지막|다))';   // "-지" 뒤의 부정. '깨지 않'의 지는 깨지(다)가 아니라 이 부정의 것이다
const GO = '(?:\\s*(?:가(?=[면고는서며지])|오(?=[면고는며지])|갔|왔|간(?=\\s)|온(?=\\s)|갈(?=\\s)|올(?=\\s)))?';
const ENTRY_TAIL = '가(?=\\s*(?:대비|보다|에서|기준|의\\s|를|을|로|위|아래|밑|이상|이하|[-+]?\\d))';
const WORDS = [
  // 잇는 말
  ['그리고|동시에|and\\b|&+|(?:하|이|되)?면서|(?:있)?으면서|지만|(?:인|한|는|은)데', conn('and')],
  ['\\+(?=\\s)', conn('and')],
  ['또는|혹은|or\\b|\\|+|(?:이|하)?거나|(?:이|하)?든(?:지|가)', conn('or')],
  ['(?:이|하|되|있)?(?:고|며)(?!가)|으며', conn('and'), 'a'], ['있고|있으며|하고|하며|이고|이며', conn('and')],
  ['(?:으|이|이라|라|하|되|지|나오|나|있으|해지)?면(?:은)?', conn('when'), 'a'], ['(?:나오|있으|되|하)면|라면|이면', conn('when')],
  ['(?:일|할|될|있을|을)?\\s*때(?:만|는|에|마다)?|(?:인|한|된|할|일)?\\s*경우(?:에는|에|엔)?', conn('when')],
  ['시(?=[\\s,.]|$|에\\s|엔\\s)', conn('when')],
  ['(?:했|있|였|갔|왔)?(?:다가|었다가|았다가)', { k: 'conn', j: 'seq' }],
  ['[,;→\\n]|->|\\.(?!\\d)', conn('comma')], ['[/·]', P('la')],
  ['(?:한\\s*|된\\s*|난\\s*)?(?:뒤|후|다음)(?:에는|에)?', { k: 'after' }], ['지나(?:면|고|서)?|경과(?:하면|하고|\\s*시|\\s*후)?', { k: 'after', t: 1 }],
  ['다음\\s*날|익일|이튿날|다음\\s*봉', { k: 'next' }],
  // 조사·어미·뜻을 바꾸지 않는 말
  ['에서는|에서|에선', P('from')], ['서(?=\\s)', P('from'), 'a'], ['마다', FILL, 'a'], ['종목(?:만|은|을|이)?(?=\\s)', FILL], ['에는|에', P('at'), 'a'], ['보다는?|대비|에\\s*비해|비해', P('than')], ['의', P('of'), 'a'], ['으로|로', P('to'), 'a'],
  ['이|가|은|는', P('subj'), 'a'], ['을|를', P('obj'), 'a'], ['과|와|이랑|랑', P('la'), 'a'], ['및', P('la')], ['이나|나', P('lo'), 'a'], ['까지|때까지|(?:일|할|될|을|를)\\s*때까지', P('until')], ['부터', P('since')],
  ['하|되|됐|된|될|돼|됨|했|한|할|함|해|해서|인|일|임|이다|입니다|있|다|는다|은다|한다|합니다|하는|하기|요|도|만|씩|으|음|은|을|던|라|자|세요|십시오|시오|줘|세|엔|에|지|이었|였|었|았', FILL, 'a'],
  ['있다|있는|있을|있어|있으|있|했|했을|한다|합니다|하는|하기|하자|할래|해줘|주세요|해\\s*주세요|됐|되는|된|될|인|일|되|하|할|한', FILL],
  ['조건|규칙|전략|시점|타이밍|상태|구간|영역|수준|정도|쯤|가량|약(?=\\s*\\d)|대략|바로|즉시|무조건|다(?=\\s+(?:팔|매도|정리|청산))|전부(?!터)|모두|모조리|전량|꼭|좀|그때|그러면|그럼|만약에?|만일|혹시|최근|지난|현재|지금|마감(?:하|되|했|한|할)?|끝나|끝난|끝날|유지(?:하|되|한|할)?|머무|머물|거래되|나오|나온|나올|나왔|나타나|발생(?:하|한|할)?|생기|생긴|뜨|뜬|뜰|나|난|날(?:에)?|동안|간(?=[\\s에의]|$)|만에|새(?=\\s|에)|이(?=\\s)|그(?=\\s)|기간|크기|권(?=[\\s에이]|$)|중(?=[\\s에이일]|$)|때문|매매|바랍니다|싶(?:다|어요?)?|언제든지?|아무\\s*때나', FILL], ['다만|단(?=[,\\s])', FILL, 'b'], ['오늘|당일|금일', { k: 'fill', today: 1 }],
  ['기준(?:으로|에서|가격)?', { k: 'std' }], ['[:()\\[\\]"\'“”‘’!?…]', { k: 'pun' }],
  // 방향: 상태(위·아래), 넘어가는 말(돌파·이탈: x), 방향이 뚜렷한 넘어가는 말(위로·아래로: hard), 오르내림(mv)
  ['위쪽|위(?![험기치원])|이상|초과|상회|웃도|웃돌|높(?:은|을|아|게)?|크(?!로스|게|기)|큰|클|많(?:은|을|아|이)?|넘(?:는|은|을|길|긴|기|겼|게|겨)?|미치', dirW(1)],
  ['아래쪽|아래|밑돌|밑도|밑|이하|미만|하회|낮(?:은|을|아|게)?|작(?:은|을|아|게)?|적(?:은|을|어|게)?(?![용정자])|미달', dirW(-1)],
  ['[>≥]=?', dirW(1, { op: 1 })], ['[<≤]=?', dirW(-1, { op: 1 })],
  [`상향|위로${GO}|위쪽으로${GO}|올라(?:가|간|갔|갈|오|온|왔|올|서|선|섰|설|타|탄|탔|탈)?`, dirW(1, { x: 1, hard: 1 })],
  [`하향|아래로${GO}|아래쪽으로${GO}|밑으로${GO}|내려(?:가|간|갔|갈|오|온|왔|올|서|선|섰|앉)?`, dirW(-1, { x: 1, hard: 1 })],
  ['돌파(?:당하)?|뚫(?:리|으|은|을|었|렸|린|릴)?|넘어(?:서|선|섰|가|간|갔|갈|오|온|왔)?|넘었|회복|탈환', dirW(1, { x: 1 })],
  [`이탈|깨(?:지(?!${NOT})|진|졌|질|져|뜨리|트리)?|깼|깬|깰|무너(?:지|진|졌|질|져|뜨리|트리)|붕괴`, dirW(-1, { x: 1 })],
  ['오르|오른|오를|올랐|상승|뛰었|뛰|뛴|뛸|치솟(?:으|은|을|았)?', dirW(1, { mv: 1 })], ['급등|급상승|폭등', dirW(1, { mv: 1, sharp: 1 })],
  ['내리|내린|내릴|내렸|하락|떨어(?:지|진|졌|질|져)?|빠(?:지|진|졌|질|져)|밀리|밀린|밀렸|꺾이|꺾인|꺾였', dirW(-1, { mv: 1 })], ['급락|급하락|폭락', dirW(-1, { mv: 1, sharp: 1 })],
  ['우상향', { k: 'slope', d: 1 }], ['우하향', { k: 'slope', d: -1 }], ['상승\\s*(?:추세|세)|강세', { k: 'trend', d: 1 }], ['하락\\s*(?:추세|세)|약세', { k: 'trend', d: -1 }],
  ['늘(?:어나|어난|어날|어났|어|었)?|증가|많아지|많아진|커지|커진', { k: 'inc', d: 1 }], ['줄(?:어들|어든|어|었)?|감소|적어지|작아지|작아진', { k: 'inc', d: -1 }],
  ['급증|폭증|폭발|터지|터진|터졌|터질|터져|실리|실린|실렸|실릴', { k: 'surge' }],
  ['(?:동반|수반)(?:하(?:며|면서|고|여)?|한|된|되(?:며|면서|고|어)?|돼|해|했|됐)?', { k: 'with' }],
  ['양수|플러스|양(?=으로|이면|전환)', { k: 'sign', d: 1 }], ['음수|마이너스|음(?=으로|이면|전환)', { k: 'sign', d: -1 }],
  ['전환|바뀌|바뀐|바뀔|돌아서|돌아선|돌아설', { k: 'turn' }], ['반대', { k: 'opp' }],
  ['끝나|끝난|끝날|풀리|풀린|풀려|해소|사라지|사라진|사라져', { k: 'end' }],
  ['골든\\s*크로스|골크', { k: 'gold', d: 1 }], ['데드\\s*크로스|데크', { k: 'gold', d: -1 }], ['크로스|교차', { k: 'crs' }],
  ['과매수|과열', { k: 'ob', d: 1 }], ['과매도|침체', { k: 'ob', d: -1 }],
  ['과매수(?:\\s*(?:구간|권|영역|상태))?(?:에|으로)?\\s*(?:진입|들어(?:가|오|서))', { k: 'ob', d: 1, enter: 1 }], ['과매도(?:\\s*(?:구간|권|영역|상태))?(?:에|으로)?\\s*(?:진입|들어(?:가|오|서))', { k: 'ob', d: -1, enter: 1 }],
  ['탈출|벗어나|벗어난|벗어날|탈피', { k: 'esc' }], ['재진입(?=\\s*(?:하면|할|시\\s))|다시\\s*(?:진입|들어(?:오|가))', { k: 'back' }], ['다시|재차|또(?=\\s)', FILL],
  ['사이|범위', { k: 'between' }], ['[~∼–]', { k: 'range' }], ['이내|안쪽|안에서|안에|안으로|내에', { k: 'within' }],
  ['터치|닿(?:으|는|은|을|았)?|찍(?:으|는|은|을|었)?|도달', { k: 'touch' }], ['근처|부근|근접|가까이|가까우|가까워지', { k: 'near' }],
  ['반등|지지(?:를)?\\s*(?:받(?:으|은|고)?)?|튕(?:기|겨|긴)|받치', { k: 'bounce' }], ['벌어지|벌어진|벌어질|이격', { k: 'gapw' }], ['경신|갱신', { k: 'renew' }],
  ['연속(?:으로|해서|해)?|연달아|잇따라|째|내내|지속(?:되|된|될)|이어(?:지|진|질)', { k: 'consec' }], ['최대|길어도|늦어도', { k: 'max' }], ['최소|적어도', { k: 'min' }],
  ['(?:안\\s+|못\\s*)(?:가(?=[면고서])|오(?=[면고])|갔|왔)|안\\s+(?=[가-힣])|못\\s*(?=[가-힣])|안(?=오르|내리|넘|떨어|올라|내려|깨|빠|무너|이탈|돌파|뚫|늘|줄|높|낮|닿)', { k: 'neg' }, 'b'],
  [`(?:하\\s*|되\\s*|있\\s*)?지${NOT}(?:았|는다?|은|을|아)?`, { k: 'neg' }], ['아니|아닌|아닐|아님|그렇지\\s*않', { k: 'neg' }], ['금지|보류|중단', { k: 'ban' }],
  // 빼는 말(ex). "양봉 외에"는 "양봉 말고"인지 "양봉에 더해"인지, "무시하고"는 빼는 것인지 따지지 않는 것인지 알 수 없다(amb)
  ['빼(?:고|면|며|서)|뺀|제외(?:하고|하며|하면|하는|한|할|해서?|되고|됨)?|이?외(?:에는|엔)|말고|피하(?:고|며|면)|피해서?|피한|회피(?:하고|하며|하면|한)?|거르고|걸러(?:내고|서)?|쉬고|쉬며|쉰다|패스(?:하고)?', { k: 'neg', ex: 1 }], ['이?외에(?![는도])|무시(?:하고|하면)?', { k: 'neg', ex: 1, amb: 1 }], ['없이|없으면|없고|없음', { k: 'none' }],
  // 가격·지표
  ['종가|주가|가격|현재가|시세|close\\b', { k: 'px', f: 'close', name: '종가' }], ['시가|시초가|open\\b', { k: 'px', f: 'open', name: '시가' }], ['고가|high\\b', { k: 'px', f: 'high', name: '고가' }], ['저가|low\\b', { k: 'px', f: 'low', name: '저가' }],
  ['시작(?:하|한|할)?|출발(?:하|한|할)?|개장(?:하|한|할)?', { k: 'start' }],
  ['신고가', { k: 'hi', nw: 1 }], ['신저가', { k: 'lo', nw: 1 }], ['최고가|최고점|고점', { k: 'hi' }], ['최저가|최저점|저점', { k: 'lo' }],
  ['전고점|(?:직전|이전|전)\\s*(?:고점|최고가)', { k: 'hi', vague: 1 }], ['전저점|(?:직전|이전|전)\\s*(?:저점|최저가)', { k: 'lo', vague: 1 }],
  ['전일|전날|어제|전장|(?:직전|앞선|앞|전)\\s*(?:봉|거래일)', { k: 'ago', n: 1 }], ['그저께|그제|엊그제', { k: 'ago', n: 2 }], ['전(?=에|부터|보다|의|\\s|종가|시가|고가|저가|대비)', { k: 'before' }],
  ['거래량|volume\\b', { k: 'vol', f: 'volume', name: '거래량' }], ['거래\\s*대금', { k: 'vol', f: 'close * volume', val: 1, name: '거래대금(종가 × 거래량)' }], ['평균(?:치|값)?|평소|평상시', { k: 'avg' }],
  ['등락률|등락폭|변동률|수익률', { k: 'chg', d: 0 }], ['상승률', { k: 'chg', d: 1 }], ['하락률|낙폭', { k: 'chg', d: -1 }],
  ['macd\\b|마크디|엠에이씨디', { k: 'macd' }], ['macd\\s*히스토그램|히스토그램|오실레이터\\s*막대', { k: 'hist' }], ['시그널\\s*선?|신호\\s*선|signal\\b', { k: 'sig' }], ['영선|제로\\s*선|0\\s*선|기준선', { k: 'zero' }],
  ['볼린저\\s*(?:밴드)?|bollinger\\s*(?:bands?)?|볼밴|밴드(?!\\s*폭)', { k: 'band' }], ['상단(?:선)?', { k: 'bb', b: 'u' }], ['하단(?:선)?', { k: 'bb', b: 'l' }], ['중심선?|중간선?|중앙선?|중단(?:선)', { k: 'bb', b: 'm' }],
  ['rsi', { k: 'osc', i: 0 }], ['스토캐스틱(?:\\s*(?:슬로우|slow))?|stoch(?:astic)?', { k: 'osc', i: 1 }], ['cci', { k: 'osc', i: 2 }], ['adx', { k: 'osc', i: 3 }], ['mfi', { k: 'osc', i: 4 }], ['윌리엄스|williams', { k: 'osc', i: 5 }], ['이격도', { k: 'osc', i: 6 }],
  ['%\\s*k(?:\\s*선)?|k(?:\\s*선|(?=[가는]\\s|\\s*\\d))', { k: 'kd', v: 'k' }], ['%\\s*d(?:\\s*선)?|d(?:\\s*선|(?=(?:를|보다|\\s*(?:위|아래|이상|이하))))', { k: 'kd', v: 'd' }], ['%\\s*r\\b', FILL],
  ['vwap|브이왑|거래량\\s*가중\\s*평균(?:가격|가)?', { k: 'line', f: 'vwap()', name: 'VWAP' }], ['파라볼릭\\s*(?:sar)?|sar\\b', { k: 'line', f: 'sar()', name: '파라볼릭 SAR' }], ['슈퍼\\s*트렌드|supertrend', { k: 'st' }],
  ['정배열', { k: 'arr', d: 1 }], ['역배열', { k: 'arr', d: -1 }], ['이동\\s*평균선?|이평선?', { k: 'ma', n: null }],
  ['장대\\s*양봉', { k: 'candle', d: 1, long: 1 }], ['장대\\s*음봉', { k: 'candle', d: -1, long: 1 }], ['양봉', { k: 'candle', d: 1 }], ['음봉', { k: 'candle', d: -1 }],
  ['갭\\s*(?:상승|업)', { k: 'gap', d: 1 }], ['갭\\s*(?:하락|다운)', { k: 'gap', d: -1 }], ['(?:월|화|수|목|금)요일', { k: 'wd' }],
  // 산 값에 견주는 말, 사고파는 말
  [`(?:매수|매입|진입|구매)\\s*(?:가격|단가|평균가|평단가?|${ENTRY_TAIL})|평단가?|평균\\s*단가|산\\s*(?:값|가격|금액)|본전`, { k: 'cost' }],
  ['수익(?:률)?(?=\\s*(?:이|은|을)?\\s*(?:[-+]?\\d|나|날|난|이면|면|달성|실현|구간|$))|수익|이익|이득|벌(?=면|고|었)', { k: 'profit', d: 1 }], ['손실(?:률)?|손해', { k: 'profit', d: -1 }], ['달성', { k: 'reach' }],
  ['매수\\s*신호', { k: 'sigw', d: 1 }], ['매도\\s*신호', { k: 'sigw', d: -1 }], ['매수세|매도세|공매도|순매수|순매도|재매수|과매매', UNK],
  ['사는(?=\\s*(?:조건|시점|타이밍|규칙))', act('buy'), 'b'], ['파는(?=\\s*(?:조건|시점|타이밍|규칙))', act('sell'), 'b'], ['(?:(?:둘|셋|이)\\s*중\\s*(?:에\\s*)?)?(?:하나|한\\s*가지)(?:라도|만)', { k: 'any' }],
  ['매수|매입|진입|buy\\b|산다|삽니다|재진입', act('buy')],
  ['사고|사며|사서|사자|사줘|사줄래|사요|사세요|사라(?![지져졌진])|사기|살래|살게|살\\s*것|산(?=\\s*(?:다음|뒤|후)(?:\\s|에|$))|샀(?=다가|으면|을)|사(?=[\\s,.!]|$|지\\s*(?:말|마|않|못))|들어가(?:서|고)|담(?:고|아|는다|자)', act('buy'), 'b'],
  ['매도|청산|처분|판다|팝니다|sell\\b|(?:전량|모두|포지션)\\s*정리|정리(?=\\s*(?:한다|합니다|해|하자|할|하고|하며|[,.!]|$))', act('sell')],
  ['팔(?:고|며|아|자|기|래|게|면)|팔아(?:줘|요|라)|팔\\s*것|팔(?=[\\s,.!]|$|지\\s*(?:말|마|않|못))|파세요', act('sell'), 'b'],
  ['손절매|손절(?:\\s*라인)?|로스\\s*컷|스[탑톱]\\s*로스', act('stop')], ['익절|(?:차익|이익|수익)\\s*실현', act('take')], ['목표\\s*(?:수익률?|주가|가격|가|값|치)?(?=[은는이가을를도]?\\s*\\+?\\d+(?:\\.\\d+)?\\s*(?:%|％|퍼|프로))', { k: 'goal' }], ['추적\\s*손절|트레일링(?:\\s*스[탑톱](?:\\s*로스)?)?', act('trail')],
  ['보유(?:하|한|할)?|홀[딩드]|(?:들|가지)고\\s*(?:있|가|간)[가-힣]*|쥐고\\s*[가-힣]*', act('hold')], ['계속|쭉|줄곧', { k: 'cont' }],
  ['(?:\\d+\\s*)?(?:분봉|시간봉|일봉|주봉|월봉)(?:\\s*기준)?(?:에서|으로|상|의|은|는)?', { k: 'iv' }],
].map(([src, tok, how]) => ({ re: new RegExp(src, 'iy'), tok, how }));

const MA_WORD = '(지수\\s*이동\\s*평균선?|지수\\s*이평선?|(?:단순\\s*)?이동\\s*평균선?|이평선?|평균선|ema\\b|sma\\b|ma\\b|선(?![물택정]))';
const MA_RE = new RegExp(`(\\d+)\\s*(일|봉|주|개월|달)?\\s*${MA_WORD}`, 'iy'), MA_EN = /(ema|sma|ma)\s*\(?\s*(\d+)\s*\)?(?:\s*일?선|\s*일)?/iy;
const ARGS = /\s*\(\s*\d+(?:\.\d+)?(?:\s*[,;]\s*\d+(?:\.\d+)?)*\s*\)/y;
const MAG = { 십: 10, 백: 100, 천: 1e3, 만: 1e4, 억: 1e8, 조: 1e12 }, DIGIT = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
const COUNT = { 한: 1, 두: 2, 세: 3, 석: 3, 네: 4, 넉: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열두: 12, 열: 10 };
const DAYS = { 하루: 1, 이틀: 2, 사흘: 3, 나흘: 4, 닷새: 5, 엿새: 6, 이레: 7, 여드레: 8, 아흐레: 9, 열흘: 10 };
// 숫자 뒤 단위. '30일 때'의 일은 날짜가 아니다.
const UNITS = [[/\s*(?:%|％|퍼센트|퍼(?![가-힣])|프로(?!그))/y, '%'], [/\s*(?:거래일|영업일|일(?!\s*(?:때|경우)|[평차목]|요일)|봉)/y, '일'], [/\s*(?:주일|주(?![가식도문목변]))/y, '주'], [/\s*(?:개월|달(?!러))/y, '개월'], [/\s*년(?!도)/y, '년'],
  [/\s*시간/y, '시간'], [/\s*분(?![할기])/y, '분'], [/\s*배(?![당열])/y, '배'], [/\s*(?:원|달러|불(?!타)|엔|유로|파운드)/y, '원'], [/\s*선(?![물택정])/y, '선'], [/\s*(?:포인트|pt\b|p\b)/iy, '선'], [/\s*(?:번|회(?!복))/y, '번'], [/\s*개(?![장])/y, '개'], [/\s*atr\b/iy, 'ATR']];
const exec = (re, s, i) => { re.lastIndex = i; return re.exec(s); };
const num6 = (x) => +x.toFixed(6);

// 금액·숫자 하나. "7만 5,500원", "1억 5천만원", "3천5백원", "1.5만", "오만원", "세 배", "일주일", "석 달"
// '만'이 조사일 수도 있으면("50만 넘으면") only 에 만을 뺀 값을 함께 둔다. 가격이면 v, 지표 값이면 only 를 쓴다.
function readNum(s, i) {
  const prev = s[i - 1] || ' ';
  let m = exec(/([-+−]?)(\$?)(\d{1,3}(?:,\d{3})+(?!\d)|\d+)(\.\d+)?/y, s, i), j, v, only = null, sign = '', cash = false;
  const left = !/[가-힣A-Za-z0-9]/.test(prev);
  if (m) {
    if (m[1] && /[가-힣A-Za-z0-9)%]/.test(prev)) return null;
    sign = m[1]; cash = !!m[2]; j = i + m[0].length; v = +(m[3].replace(/,/g, '') + (m[4] || ''));
    let total = 0, sec = 0, cur = v, n = 0, last = '';
    for (;;) {
      const g = exec(/([십백천만억조])(?!큼|[건정금]|테)/y, s, j);
      if (g) { const u = MAG[g[1]]; if (u >= 1e4) { total += (sec + (cur == null ? (sec ? 0 : 1) : cur)) * u; sec = 0; } else sec += (cur == null ? 1 : cur) * u; cur = null; j++; n++; last = g[1]; continue; }
      const d = n && cur == null ? exec(/(\s*)(\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?=([십백천만억조])|\s*(?:원|달러|주(?![가식]))|(.?))/y, s, j) : null;
      if (d && (!d[1] || d[3] || /^\s*(?:원|달러|주)/.test(s.slice(j + d[0].length)))) { cur = +d[2].replace(/,/g, ''); j += d[0].length; continue; }
      break;
    }
    if (n) { if (n === 1 && last === '만' && !/^\s*(?:원|달러|불|엔|주(?![가식])|유로)/.test(s.slice(j))) only = v; v = num6(total + sec + (cur || 0)); }
  } else if (left && (m = exec(/([일이삼사오육칠팔구십백천만억]*[십백천만억])\s*(?=원)/y, s, i))) {
    let total = 0, sec = 0, cur = null;
    for (const ch of m[1]) { if (DIGIT[ch]) cur = DIGIT[ch]; else if (MAG[ch] >= 1e4) { total += ((sec + (cur || 0)) || 1) * MAG[ch]; sec = 0; cur = null; } else { sec += (cur || 1) * MAG[ch]; cur = null; } }
    v = total + sec + (cur || 0); j = i + m[0].length;
  } else if (left && (m = exec(/(열두|다섯|여섯|일곱|여덟|아홉|한|두|세|석|네|넉|열)\s*(?=주(?![가식도])|달(?!러)|개월|해(?=[\s에동])|배(?![당열])|번|거래일|봉)/y, s, i))) { v = COUNT[m[1]]; j = i + m[0].length; const y = exec(/해/y, s, j); if (y) return { k: 'num', v, u: '년', e: j + 1 }; }
  else if (left && (m = exec(/하루|이틀|사흘|나흘|닷새|엿새|이레|여드레|아흐레|열흘/y, s, i))) return { k: 'num', v: DAYS[m[0]], u: '일', e: i + m[0].length };
  else if (left && (m = exec(/일주일/y, s, i))) return { k: 'num', v: 1, u: '주', e: i + 3 };
  else if (left && (m = exec(/반년|반\s*년/y, s, i))) return { k: 'num', v: 6, u: '개월', e: i + m[0].length };
  else if (left && (m = exec(/일\s*년/y, s, i))) return { k: 'num', v: 1, u: '년', e: i + m[0].length };
  else if (left && (m = exec(/절반/y, s, i))) return { k: 'num', v: 0.5, u: '배', e: i + 2 };
  else return null;
  let u = cash ? '원' : '';
  for (const [re, name] of UNITS) { const g = exec(re, s, j); if (g) { u = name; j += g[0].length; break; } }
  if (u === '년' && v > 30) return { k: 'unk', e: j };           // 2024년은 기간이 아니다
  if (/[-−]/.test(sign)) v = -v;
  return { k: 'num', v, u, sign: /[-−]/.test(sign) ? '-' : sign, only, e: j };
}

function lexAt(s, i, gap) {
  const prev = i ? s[i - 1] : ' ';
  let best = null;
  const take = (tok, e) => { if (e > i && (!best || e > best.e)) best = { ...tok, s: i, e }; };
  let m = exec(MA_RE, s, i);
  if (m && +m[1] > 0) take({ k: 'ma', n: +m[1], u: m[2] || '', bare: !m[2] && m[3] === '선', ema: /지수|ema/i.test(m[3]) }, i + m[0].length);
  if (!/[A-Za-z]/.test(prev) && (m = exec(MA_EN, s, i))) take({ k: 'ma', n: +m[2], u: '', ema: /ema/i.test(m[1]) }, i + m[0].length);
  for (const w of WORDS) {
    if (w.how === 'a' && gap) continue;
    if (w.how === 'b' && /[가-힣]/.test(prev)) continue;
    const g = exec(w.re, s, i); if (g && g[0]) take(w.tok, i + g[0].length);
  }
  const n = readNum(s, i); if (n && (!best || n.e > best.e || best.k === 'fill')) best = { ...n, s: i };
  return best;
}
// 문장 → 조각. 사전에 없는 말은 아는 낱말(두 글자 이상)이 나올 때까지 묶어 모르는 말 하나로 둔다.
function lex(s) {
  const out = []; let i = 0;
  while (i < s.length) {
    if (s[i] === ' ') { i++; continue; }
    const gap = i === 0 || s[i - 1] === ' ' || !out.length;
    let t = lexAt(s, i, gap);
    if (!t) {
      let j = i + 1;
      if (/[A-Za-z]/.test(s[i])) { while (j < s.length && /[A-Za-z0-9.&]/.test(s[j])) j++; }
      else if (/[가-힣]/.test(s[i])) while (j < s.length && /[가-힣]/.test(s[j])) { const k = lexAt(s, j, false); if (k && (k.e - k.s >= 2 || (k.k === 'p' && !/[가-힣]/.test(s[k.e] || ' ')))) break; j++; }
      t = { k: 'unk', s: i, e: j };
    }
    if (/^(?:osc|macd|hist|band|st)$/.test(t.k) || (t.k === 'line' && /SAR/.test(t.name))) { const a = exec(ARGS, s, t.e); if (a) { t.args = a[0].replace(/[()\s]/g, '').split(/[,;]/).map(Number); t.e += a[0].length; } }
    t.x0 = s.slice(t.s, t.e); out.push(t); i = t.e;
  }
  return out;
}
// 조각을 다듬는다: "5일·20일선" → 이동평균 둘, "3일 전" → 3봉 전, "이평선 20일", 사고파는 말의 부정
function tidy(toks, api) {
  let a = toks; const isDay = (t) => t && t.k === 'num' && /^(?:일|주|개월)$/.test(t.u) && t.v > 0;
  const next = (i) => { let j = i + 1; while (a[j] && (a[j].k === 'p' || a[j].k === 'fill') && a[j].v !== 'la') j++; return j; };
  // 요일·"~이내" 처럼 자리가 정해진 것 말고는 앞뒤를 보고 정한다
  for (let i = a.length - 1; i >= 0; i--) {
    const t = a[i], n1 = a[i + 1], n2 = a[i + 2], bareN = (x) => x && x.k === 'num' && x.u === '' && !x.range && Number.isInteger(x.v) && x.v > 0;
    // "5, 20, 60 정배열", "5-20-60 정배열": 이동평균 기간
    if (bareN(t) && n1 && n1.k === 'arr' && a[i - 1] && /^[,\/·-]$/.test(a[i - 1].x0) && bareN(a[i - 2])) { a[i] = { k: 'ma', n: t.v, u: '일', s: t.s, e: t.e }; continue; }
    if (bareN(t) && n1 && n1.x0 === '-' && n2 && n2.k === 'ma') { a[i] = { k: 'ma', n: t.v, u: '일', s: t.s, e: t.e }; a[i + 1] = { ...n1, k: 'p', v: 'la' }; continue; }
    if (isDay(t) && n1 && n1.k === 'before') { a[i] = { k: 'ago', n: api.bars(t), s: t.s, e: n1.e, x0: api.text.slice(t.s, n1.e) }; a.splice(i + 1, 1); continue; }
    if (t.k === 'num' && (isDay(t) || (t.u === '' && n1 && (n1.x0 === '/' || n1.x0 === '·' || n1.x0 === ','))) && n1 && n2 && ((n1.k === 'p' && /^(?:la|lo)$/.test(n1.v)) || n1.j === 'comma') && n2.k === 'ma' && n2.n) a[i] = { k: 'ma', n: t.v, u: t.u === '일' ? '일' : t.u, ema: n2.ema, s: t.s, e: t.e };
    if (t.k === 'ma' && t.n == null && n1 && isDay(n1)) { a[i] = { ...t, n: n1.v, u: n1.u, e: n1.e }; a.splice(i + 1, 1); }
    if (isDay(t) && n1 && n1.k === 'ma' && n1.n == null) { a[i] = { ...n1, n: t.v, u: t.u, s: t.s }; a.splice(i + 1, 1); }
  }
  // "5일선 이탈 아니면 RSI 70 위면 매도"의 아니면은 또는, "양봉이 아니면 매도"와 "역배열만 아니면 …"의 아니면은 부정이다
  for (let i = 1; i + 2 < a.length; i++) if (((a[i].x0 === '아니' && a[i + 1].x0 === '면') || (/^그렇지/.test(a[i].x0) && a[i + 1].j === 'when')) && a[i - 1].v !== 'subj' && a[i - 1].x0 !== '만' && a[i + 2].j !== 'comma' && (a.slice(i + 2).find((t) => !/^(?:fill|cont)$/.test(t.k)) || {}).k !== 'act') {
    if (a[i - 1].k !== 'act' && a[i - 1].k !== 'conn') api.note('"A 아니면 B"는 "A 또는 B"로 봤습니다. A가 아닐 때만이라는 뜻이면 "A만 아니면"이라고 적어 주세요.');
    a.splice(i, 2, { k: 'conn', j: 'or', s: a[i].s, e: a[i + 1].e, x0: '아니면' });
  }
  // "30-50", "30에서 50 사이", "30부터 50까지" 를 범위로
  for (let i = 0; i + 1 < a.length; i++) {
    const t = a[i], j = a[i + 1] && (a[i + 1].k === 'range' || /^(?:from|since)$/.test(a[i + 1].v || '')) ? i + 2 : i + 1, u = a[j];
    if (t.k !== 'num' || !u || u.k !== 'num') continue;
    const end = a[next(j)] && a[next(j)].k === 'between' ? a[next(j)] : a[j + 1] && a[j + 1].v === 'until' ? a[j + 1] : null;
    if (a[i + 1].k === 'range' || (j === i + 2 && end) || (j === i + 1 && end && t.u === u.u)) {
      let lo = t.v; if (u.only == null && t.u === '' && u.u === '원' && u.v / Math.max(1e-9, t.v) >= 1000) { const g = /([천만억])\s*(?:원|달러)?$/.exec(u.x0); if (g) lo = t.v * MAG[g[1]]; }   // "5~6만원"
      const upto = end ? a.indexOf(end) : j;
      a.splice(i, upto - i + 1, { k: 'num', range: [Math.min(lo, u.v), Math.max(lo, u.v)], v: lo, u: u.u || t.u, s: t.s, e: a[upto].e });
    }
  }
  for (let i = 0; i < a.length; i++) {
    const t = a[i], back = (k) => { while (a[k] && (a[k].k === 'p' || a[k].k === 'fill')) k--; return a[k]; }, n1 = a[i + 1], cnt = (x) => x && x.k === 'num' && /^(?:일|번)$/.test(x.u) && !x.range;
    // "3일 내리 하락", "3일 계속 하락"은 3일 연속이다. "3일 내리면"의 내리(다)나 "5일 계속 보유"와 다르다
    if (n1 && n1.s > t.e && ((t.x0 === '내리' && (cnt(back(i - 1)) || cnt(n1))) || (t.k === 'cont' && cnt(back(i - 1)) && n1.k !== 'act'))) a[i] = { k: 'consec', s: t.s, e: t.e, x0: t.x0 };
    // "어제 오늘 하락", "어제도 오늘도 음봉"은 이틀 연속이다
    if (t.k === 'ago' && t.n === 1) {
      let j = i + 1; while (a[j] && !a[j].today && (a[j].v === 'la' || a[j].x0 === '도' || a[j].j === 'comma')) j++; const n = a[j] && a[j].today ? a.slice(j + 1).find((x) => !/^(?:p|fill)$/.test(x.k)) : null;
      if (n && (n.k === 'consec' || n.k === 'candle' || (n.k === 'dir' && n.mv))) a.splice(i, j - i + 1, { k: 'num', v: 2, u: '일', s: t.s, e: a[j].e, x0: api.text.slice(t.s, a[j].e) }, ...(n.k === 'consec' ? [] : [{ k: 'consec', s: a[j].e, e: a[j].e, x0: '' }]));
    }
    // "목표 10%"는 익절이다. "목표 수익률 10%에 도달하면 매도"처럼 파는 말이 따로 있으면 산 값에 견준 수익이다
    if (t.k === 'goal') { const n = a.slice(i + 1).find((x) => !/^(?:p|fill|num|touch|reach)$/.test(x.k) && x.j !== 'when' && !(x.k === 'dir' && /^(?:이상|초과|넘)/.test(x.x0))); a[i] = n && /^(?:sell|take)$/.test(n.a) ? { ...t, k: 'profit', d: 1 } : { ...t, k: 'act', a: 'take' }; }
  }
  // "그저께부터 5% 오르면", "3일 전부터 10% 내리면": 그때의 종가에서 잰 등락이다
  for (let i = 0; i + 1 < a.length; i++) if (a[i].k === 'ago' && a[i].n && a[i + 1].v === 'since') {
    let z = i + 2; while (a[z] && (a[z].k === 'cont' || (a[z].k === 'fill' && !a[z].today))) z++;
    // "3일 전부터 어제까지 하락하면": 어제까지 사흘이다
    if (a[z] && a[z].k === 'ago' && a[z + 1] && a[z + 1].v === 'until') {
      if (!(a[z].n >= 1 && a[z].n < a[i].n)) continue;
      const g = { ...a[i], k: 'num', v: a[i].n - a[z].n + 1, u: '일', n: undefined, said: api.text.slice(a[i].s, a[z + 1].e) }; a.splice(i, z + 2 - i, a[z], a[z + 1], g, { k: 'consec', s: a[i + 1].s, e: a[i + 1].e, x0: a[i + 1].x0 }); continue;
    }
    for (let k = i + 2; k < z; k++) if (a[k].k === 'cont') a[k] = { ...a[k], k: 'fill' };   // "3일 전부터 계속"
    const M = []; for (let j = i + 2; a[j] && !/^(?:conn|act|after)$/.test(a[j].k); j++) if (MEAN(a[j])) M.push(a[j]);
    if (M.some((t) => t.k === 'num' && t.u === '%' && !t.range) && M.some((t) => t.k === 'dir' && t.mv) && M.every((t) => (t.k === 'num' && t.u === '%') || t.k === 'dir' || t.k === 'neg')) { a[i] = { ...a[i], k: 'num', v: a[i].n, u: '일', n: undefined }; continue; }
    // "어제부터 하락하면", "3일 전부터 양봉이면": 그날부터 지금 봉까지 날마다 이어진 것이다. 그날 하루만 보지 않는다
    if (M.length && !M.some((t) => t.k === 'consec')) a.splice(i, 2, { ...a[i], k: 'num', v: a[i].n + 1, u: '일', n: undefined, said: api.text.slice(a[i].s, a[i + 1].e) }, { k: 'consec', s: a[i + 1].s, e: a[i + 1].e, x0: a[i + 1].x0 });
    // "3일 전부터 3일 연속 하락하면": 이어진 날 수를 따로 말했으니 둘을 겹쳐 엉뚱한 식을 만들지 않고 모르는 말로 둔다
    else if (M.length) a.splice(i, 2, { k: 'unk', s: a[i].s, e: a[i + 1].e, x0: api.text.slice(a[i].s, a[i + 1].e) });
  }
  // "월요일부터 수요일까지", "월요일~수요일": 사이의 요일도 모두
  for (let i = 0; i + 2 < a.length; i++) {
    const f = a[i], m = a[i + 1], t = a[i + 2]; if (f.k !== 'wd' || t.k !== 'wd' || !(m.k === 'range' || /^(?:since|from)$/.test(m.v || ''))) continue;
    const W = '월화수목금', p = W.indexOf(f.x0[0]), q = W.indexOf(t.x0[0]), days = []; for (let k = p; ; k = (k + 1) % 5) { days.push(W[k]); if (k === q) break; }
    const end = a[i + 3] && a[i + 3].v === 'until' ? a[i + 3] : t;
    a.splice(i, a.indexOf(end) - i + 1, ...days.map((d) => ({ k: 'wd', x0: `${d}요일`, s: f.s, e: end.e })));
  }
  for (const t of a) if (t.x0 == null) t.x0 = api.text.slice(t.s, t.e);
  return nounOr(exclude(loosen(a, api), api));
}
// "거래량을 동반한 20일선 돌파", "20일선을 거래량 2배 이상으로 돌파", "거래량이 급증한 날 상승하면": 거래량 조건과 가격 조건이 잇는 말 없이 붙어 있다. 둘로 나눈다
function loosen(a, api) {
  const gapT = (t) => /^(?:p|fill|pun)$/.test(t.k), and = (at, x0) => ({ k: 'conn', j: 'and', s: at, e: at, x0 }), nextM = (i) => { let j = i; while (a[j] && gapT(a[j])) j++; return a[j]; };
  const head = (i) => { let s = i; while (s > 0 && !/^(?:conn|act|after)$/.test(a[s - 1].k) && !/^[()]$/.test(a[s - 1].x0)) s--; return s; };
  const STATED = (t) => /^(?:inc|surge)$/.test(t.k) || (t.k === 'dir' && !t.mv) || (t.k === 'num' && (t.u === '배' || t.u === '%'));
  for (let i = 0; i < a.length; i++) if (a[i].k === 'with') {
    const t = a[i], C = a.slice(head(i), i), v = C.map((x) => x.k).lastIndexOf('vol'); if (v < 0) { a[i] = { ...t, k: 'unk' }; continue; }
    const pre = C.slice(0, v).filter(MEAN), n = nextM(i + 1), add = [];
    if (!C.slice(v + 1).some(STATED) && !(pre.length && pre[pre.length - 1].u === '배')) add.push({ k: 'dir', d: 1, s: t.s, e: t.e, x0: '많은' });
    const ng = n && n.k === 'neg' && !n.ex ? a.indexOf(n) : -1, n2 = ng >= 0 ? nextM(ng + 1) : null; if (n2 && !/^(?:conn|act|after)$/.test(n2.k)) a.splice(ng + 1, 0, and(n.e, ''));   // "거래량을 동반하지 않은 돌파"
    if (n && ng < 0 && !/^(?:conn|act|after)$/.test(n.k)) add.push(and(t.e, '')); a.splice(i, 1, ...(add.length ? add : [{ ...t, k: 'fill' }]));
  }
  // "거래량이 늘어난 날 …", "양봉인 날 …": 날은 앞말이 꾸미는 말이고, 뒤는 그날의 다른 조건이다. "…한 날은 빼고", "…한 날의 고가", "…한 날이 3일 연속"은 그대로 둔다
  for (let i = 1; i < a.length; i++) if (a[i].k === 'fill' && /^날/.test(a[i].x0) && !(a[i + 1] && /^(?:of|subj|than|from|until|since)$/.test(a[i + 1].v))) {
    const C = a.slice(head(i), i).filter(MEAN), last = C[C.length - 1], n = nextM(i + 1); if (!last || !DONE.test(last.k) || last.k === 'wd' || !n || !MEAN(n) || /^(?:act|neg|ban|none|consec)$/.test(n.k)) continue;
    a[i] = { ...a[i], k: 'conn', j: 'and', day: 1 };
  }
  // "20일선을 거래량 2배 이상으로 돌파하면": 20일선은 거래량의 평균 기간이 아니라 돌파하는 선이다. 뒤로 옮겨 붙인다
  for (let i = 1; i < a.length; i++) if (a[i].k === 'vol') {
    const s = head(i), O = a.slice(s, i), M = O.filter(MEAN), l = M[M.length - 1]; if (!l || !/^(?:ma|hi|lo|bb|line)$/.test(l.k) || !M.every((t) => OPERAND.test(t.k) || t.k === 'band' || (t.k === 'num' && DAYU.test(t.u))) || !/^(?:obj|)$/.test(roleOf(O, l))) continue;
    let j = i + 1, st = false; for (; j < a.length && a[j].k !== 'act' && !(st && (a[j].v === 'to' || a[j].j === 'and')); j++) if (STATED(a[j])) st = true;
    const n = a[j] && (a[j].v === 'to' || a[j].j === 'and') ? nextM(j + 1) : null; if (!n || n.k !== 'dir' || !(n.x || n.mv)) continue;
    const V = a.slice(i, j); a.splice(s, j - s + 1, ...V, and(a[j].s, ''), ...O);
  }
  return a;
}
const NOUNNEG = (t) => t.k === 'neg' && (t.ex || /^아[니닌닐님]/.test(t.x0));   // 앞의 이름씨를 통째로 부정하는 말: "…가 아니면", "… 빼고"
const PT = (x0, s, o) => ({ k: 'pun', x0, s, e: s, ...o });
// "금요일 빼고 …", "역배열일 때는 제외하고 …": 빼는 말은 앞말에 걸리고 거기서 조건이 끝난다
function exclude(a, R) {
  for (let i = 0; i < a.length; i++) {
    if (!a[i].ex) continue;
    let b = i - 1, adn = false; for (; b >= 0 && (/^(?:p|fill)$/.test(a[b].k) || a[b].j === 'when'); b--) { if (a[b].k !== 'p' && /^(?:[인한된할일]|하는|있는)$|때|경우/.test(a[b].x0)) adn = true; if (a[b].j) a[b] = { ...a[b], k: 'fill', j: undefined }; }
    // "음봉이고 거래량이 2배인 날은 제외하고": 둘 다인 날을 빼는지 뒤의 것만 빼는지 알 수 없으니 묶어서 못 알아들은 말로 돌린다
    if (adn) {
      let s = b; const and = []; for (; s >= 0 && a[s].k !== 'act' && (a[s].k !== 'conn' || a[s].j === 'and') && !a[s].ex; s--) if (a[s].j === 'and') and.push(s);
      if (and.length && a.slice(s + 1, and[and.length - 1]).some(MEAN)) { a[i].amb = 1; a.splice(b + 1, 0, PT(')', a[b].e)); a.splice(s + 1, 0, PT('(', a[s + 1].s, { all: 1 })); i += 2; }
    }
    // "역배열, 음봉 제외하고 20일선 위면": 쉼표 앞도 빼는 것인지 알 수 없다. 사는 조건으로 남기지 않고 함께 돌려준다. "20일선 위, 금요일 제외하고 매수"처럼 뒤에 조건이 없으면 앞의 것이 사는 조건이다
    else if (!(a[i + 1] && a[i + 1].j === 'comma')) {
      let s = b, f = i + 1, c = 0; for (; s >= 0 && a[s].k !== 'act' && !a[s].ex && !/^[()]$/.test(a[s].x0); s--) if (a[s].k === 'conn') { const q = a[s].j === 'comma' && a.slice(0, s).filter(MEAN).pop(); if (!q || !(a[s - 1].k !== 'conn') || !(isPred(q) || q.nw) || (q.k === 'wd' && a[s + 1].k === 'wd')) break; c = 1; }
      while (a[f] && a[f].k !== 'act') f++;
      if (c && a.slice(i + 1, f).some(MEAN)) { a[i].amb = 1; a.splice(b + 1, 0, PT(')', a[b].e)); a.splice(s + 1, 0, PT('(', a[s + 1].s, { all: 1 })); i += 2; }
    }
    if (a[i].amb) R.note('무엇을 빼는지 알 수 없는 조건은 넣지 않았습니다. 빼려는 조건마다 "금요일은 제외하고, 음봉은 제외하고"처럼 따로 적어 주세요.');
    if (a[i + 1] && a[i + 1].k !== 'conn' && a[i + 1].x0 !== ':') a.splice(i + 1, 0, { k: 'conn', j: 'and', s: a[i].e, e: a[i].e, x0: '' });
  }
  return a;
}
// "20일선 이탈이나 RSI 70 이상이면": 끝난 조건 뒤의 "이나·나"는 또는이다. "20일선이나 60일선 위"는 아직 끝나지 않은 목록이고,
// "이하이나·돌파했으나·오르나"처럼 풀이말에 붙은 것은 "그렇지만"이라 그대로 둔다(그리고로 이어진다).
const DIRN = /(?:쪽|위|아래|밑|이상|이하|초과|미만|상회|하회|미달|상향|하향|돌파|이탈|회복|탈환|붕괴|상승|하락|급등|폭등|급락|폭락|증가|감소|급증|폭증|폭발|터치|도달|근처|부근|근접|반등|지지|탈출|탈피|재진입|전환|경신|갱신|이내|해소)$/;
const NAME = (t) => (/^(?:dir|inc|surge|touch|near|bounce|esc|back|turn|renew|within|end)$/.test(t.k) ? DIRN.test(t.x0) : t.k === 'fill' ? /^(?:상태|구간|영역|수준|마감|발생|유지|시점|권|정도)$/.test(t.x0) : t.j === 'when' ? /때$|경우$|^시$/.test(t.x0) : MEAN(t));
function nounOr(a) {
  const fromAt = (k) => { if (a[k].v !== 'from') return false; let b = k - 1; while (b >= 0 && /^(?:p|fill)$/.test(a[b].k)) b--; const n = a.slice(k + 1).find(MEAN); return b >= 0 && isPred(a[b]) && !(n && /^(?:esc|bounce|back|touch|neg|end)$/.test(n.k)); };
  const edge = (k) => k < 0 || k >= a.length || /^(?:conn|act|after)$/.test(a[k].k) || /^[()]$/.test(a[k].x0) || fromAt(k);
  const left = (k) => { while (!edge(k - 1)) k--; return k; }, right = (k) => { while (!edge(k)) k++; return k; };
  const negAt = (e) => { let z = e - 1; while (z >= 0 && /^(?:p|fill)$/.test(a[z].k)) z--; return z >= 0 && NOUNNEG(a[z]) ? z : -1; };
  let any = false;
  for (let i = 1; i < a.length; i++) {
    const t = a[i], p = a[i - 1]; if (t.k !== 'p' || !/^(?:lo|la)$/.test(t.v)) continue;
    const gap = t.v === 'lo' && a[i + 1] && a[i + 1].j === 'comma' ? a.splice(i + 1, 1) : [], keep = () => { a.splice(i + 1, 0, ...gap); };   // "20일선 이탈이나, RSI 70 이상"
    const when = p.j === 'when', L = a.slice(left(when ? i - 1 : i), i).filter(MEAN), last = L[L.length - 1], e = right(i + 1), T = a.slice(i + 1, e).filter(MEAN);
    const own = !T.some((x) => x.k === 'within') && (T.some((x) => x.k === 'consec') || (T.some((x) => x.k === 'num' && x.u === '%') && T.some((x) => x.k === 'dir' && x.mv) && !(!last?.nw && T.some((x) => /^(?:hi|lo)$/.test(x.k) && !x.nw))));   // "20일 고점이나 60일 고점 대비 10% 하락"은 한 조건이다. "20일 신저가나 3일 연속 하락", "거래량 2배나 5% 이상 상승": 대상을 말하지 않아도 따로 선 조건이다
    const sub = T.find((x) => SUBJECT.test(x.k)) || (a.slice(i + 1, e).some((x) => x.today) && T[0]);   // "오늘 상승"은 대상을 말하지 않아도 종가의 움직임이다
    if (!last || !T.length || (last.k === 'wd' && T[0].k === 'wd') || !NAME(p)) { keep(); continue; }
    if (t.v === 'la') { if (!isPred(last) || negAt(e) < 0) continue; }                              // "역배열과 음봉은 빼고"는 둘 다 빼는 것이다
    else if (t.x0 === '이나' && (p.x0.charCodeAt(p.x0.length - 1) - 0xac00) % 28 === 0) { keep(); continue; }   // "이하이나"
    else if (!(isPred(last) || (own && (last.nw || /^(?:hi|lo|bb)$/.test(last.k) || (last.u === '배' && L.some((x) => x.k === 'vol')))) || (sub && (last.nw ? !/^(?:hi|lo)$/.test(sub.k) : /^(?:hi|lo|bb)$/.test(last.k) ? (!OPERAND.test(sub.k) || (sub.k === 'px' && roleOf(a.slice(i + 1, e), sub) === 'subj')) && sub.k !== 'band' : last.u === '배' && L.some((x) => x.k === 'vol') && sub.k !== 'vol')))) { keep(); continue; }
    if (when) a[i - 1] = { ...p, k: 'fill', j: undefined };
    a[i] = { k: 'conn', j: 'or', nor: 1, s: t.s, e: t.e, x0: t.x0 }; any = true;
  }
  // "역배열 또는 음봉만 아니면", "역배열이거나 음봉인 날은 빼고"도 둘 다 빼는 것이다(뒤의 것만 빼면 앞의 것이 사는 조건으로 남는다)
  for (let i = 1; i < a.length; i++) if (a[i].j === 'or' && !a[i].nor && !edge(i - 1)) {
    let e = right(i + 1); while (a[e] && a[e].j === 'or') e = right(e + 1);
    const z = negAt(e), last = a.slice(left(i), i).filter(MEAN).pop(), T = a.slice(i + 1, e).filter(MEAN);
    const only = z > 0 && a[z - 1].x0 === '만' && (!/거나|든/.test(a[i].x0) || (a[e] && a[e].j === 'when' && a[e + 1] && a[e + 1].k !== 'act'));   // "20일선 위거나 금요일만 아니면 매수"는 적힌 대로 둔다
    if (z > i && (a[z].ex || only) && last && (isPred(last) || last.nw) && !NOUNNEG(last) && !(last.k === 'wd' && T[0].k === 'wd')) { a[i].nor = 1; any = true; }
  }
  // 이름씨끼리 잇는 "이나"는 "-고·-면·쉼표"보다 먼저 묶인다. 곁에 다른 조건이나 "아니면·빼고"가 있으면 괄호를 친 것으로 본다
  if (any) for (let i = 0; i < a.length; i++) if (a[i].nor && !a[i].done) {
    let s = left(i), e = right(i + 1); while (s > 0 && a[s - 1].nor) s = left(s - 1); a[i].done = 1; while (a[e] && a[e].nor) { a[e].done = 1; e = right(e + 1); }
    const z = negAt(e), act = (k, d) => { while (a[k] && a[k].k !== 'act') k += d; return k; }, sep = (t) => t && !/^[()]$/.test(t.x0) && t.k !== 'act' && t.j !== 'or';
    if (z < 0 && !(sep(a[s - 1]) && a.slice(act(s - 1, -1) + 1, s - 1).some(MEAN)) && !(sep(a[e]) && a.slice(e + 1, act(e, 1)).some(MEAN))) continue;
    let c = z < 0 ? e : z; while (c > i + 1 && /^(?:p|fill)$/.test(a[c - 1].k)) c--;
    a.splice(c, 0, PT(')', a[c - 1].e)); a.splice(s, 0, PT('(', a[s].s)); i = c + 1;
  }
  return a;
}

// ---------------------------------------------------------------- 2) 조건(식의 뼈대)
// cmp: a op b. m: 반대 식을 따로 정했으면 그 글, null 이면 반대 식 없음. raw: 글로 된 식. and/or: 묶음
const OPP = { cross: 'crossdown', crossdown: 'cross', '>': '<', '<': '>', '>=': '<', '<=': '>' }, FLIP = { '>': '<=', '<': '>=', '>=': '<', '<=': '>' };
const cmpS = (op, a, b) => (op === 'cross' || op === 'crossdown' ? `${op}(${a}, ${b})` : `${a} ${op} ${b}`);
const cmpN = (a, b, op, A, B, o = {}) => ({ t: 'cmp', a, b, op, AB: B ? [A, B] : null, d: `${A}: ${B} ${{ cross: '위로 올라서는 봉', crossdown: '아래로 내려가는 봉', '>': '위', '<': '아래' }[op]}`, ...o });
const raw = (f, d, m = null) => ({ t: 'raw', f, d, m });
const opOf = (d, x) => (x ? (d > 0 ? 'cross' : 'crossdown') : d > 0 ? '>' : '<');
const grp = (t, xs, d, m) => ({ t, xs, d, m });
// "5일선 또는 10일선이 20일선을 돌파하면"의 반대는 둘 다 20일선 아래에 있는 것이다. 같은 날 둘 다 내려가야 한다고 하면 팔 날이 거의 없다
const orBack = (xs) => { const ms = xs.map((x) => (x.t === 'cmp' && /^cross/.test(x.op) && x.m === undefined ? cmpS(x.op === 'cross' ? '<' : '>', x.a, x.b) : mirrorOf(x))); const up = ms.some((m) => /^close > ref\(highest/.test(m)), dn = ms.some((m) => /^close < ref\(lowest/.test(m)); return ms.every(Boolean) && !(up && dn) ? ms.join(' and ') : null; };   // "신고가나 신저가"의 반대는 함께 참일 수 없다
function str(n, inside = '') {
  if (n.t === 'cmp') return cmpS(n.op, n.a, n.b);
  if (n.t === 'raw') return n.f;
  const s = n.xs.map((x) => str(x, n.t)).join(` ${n.t} `);
  return inside && inside !== n.t ? `(${s})` : s;
}
// md: 반대 식을 따로 정한 조건에서 그 식을 설명하는 말(청산 식을 채울 때 "반대"라고 하지 않고 실제 식을 알린다)
const mirrorOf = (n) => (n.m !== undefined ? n.m : n.t === 'cmp' ? cmpS(OPP[n.op], n.a, n.b) : null);
function negate(n) {
  const d = n.t === 'cmp' && n.AB && n.d.startsWith(`${n.AB[0]}: ${n.AB[1]} `) ? `${n.AB[0]}: ${n.AB[1]} ${{ '>': '이하', '<': '이상', '>=': '아래', '<=': '위' }[n.op === 'cross' ? '>' : n.op === 'crossdown' ? '<' : n.op]}` : `${n.d}의 반대(아님)`;
  if (n.t === 'cmp') { const up = n.op === 'cross' ? '>' : n.op === 'crossdown' ? '<' : n.op; return { ...n, op: FLIP[up], d, m: cmpS(up, n.a, n.b), md: undefined, AB: null }; }
  return raw(`not (${str(n)})`, d, str(n));
}
// "70 이상", "20일선 이하", ">=": 값이 꼭 같은 날도 참이다. 넘어가는 봉(cross)과 "위·아래·초과·미만"은 그대로 둔다
const INCL = (t) => t.k === 'dir' && /^(?:이상|이하|[<>]=|[≥≤]=?)$/.test(t.x0 || '');
function inclusive(n, E) {
  const M = E.filter(MEAN), I = M.filter(INCL); if (!I.length || !/^(?:cmp|and|or)$/.test(n.t) || n.op === '?') return n;
  const vals = new Set(); for (const t of I) for (const q of [M[M.indexOf(t) - 1], t.op ? M[M.indexOf(t) + 1] : null]) if (q && q.k === 'num') for (const v of [q.v, q.only]) if (v != null) vals.add(Math.abs(v));
  const q0 = M.findIndex((t, i) => i && INCL(t) && M[i - 1].k === 'num');   // "5% 이상 높으면"의 높은 방향만 말한다
  const all = M.every((t, i) => t.k !== 'dir' || INCL(t) || t.mv || (q0 >= 0 && i > q0)), pct = M.some((t) => t.k === 'num' && t.u === '%'), lvl = M.some((t, i) => INCL(t) && i && M[i - 1].k === 'num' && M[i - 1].u !== '%'), hit = (x, many) => (/^-?\d+(?:\.\d+)?$/.test(x.b) ? vals.has(Math.abs(+x.b)) : all && !(many && lvl && /^ref\((?:highest|lowest)/.test(x.b)) && !(many && pct && !/^[\d.]+ \* /.test(x.b)));
  const word = (d, up) => d && d.replace(/ 위$/, ' 이상').replace(/ 아래$/, ' 이하').replace(/ 넘게 (오름|내림)$/, ' 이상 $1').replace(/%보다 적게 (오름|내림)$/, '% 이하로 $1').replace(/배 넘음$/, '배 이상').replace(/보다 (?:많음|적음)$/, up ? ' 이상' : ' 이하');
  const go = (x, many) => { if (x.t !== 'cmp') return x.xs ? { ...x, xs: x.xs.map((y) => go(y, true)) } : x; if (!/^[<>]$/.test(x.op) || !hit(x, many)) return x; return { ...x, op: `${x.op}=`, d: word(x.d, x.op === '>') }; };
  const r = go(n, false); if (r.t !== 'cmp' && r.xs.some((x, i) => x !== n.xs[i])) r.d = word(r.d, true);
  return r;
}
// "골든크로스 상태면", "20일선을 돌파한 상태면": 넘어가는 그 봉이 아니라 넘어가 있는 동안이다
const STATE = (E) => E.some((t, i) => { if (t.k !== 'fill' || !/^(?:상태|유지)/.test(t.x0)) return false; let j = i - 1; while (j >= 0 && /^(?:p|fill)$/.test(E[j].k)) j--; return j >= 0 && (/^(?:gold|crs)$/.test(E[j].k) || (E[j].k === 'dir' && E[j].x)); });
function standing(n) {
  if (n.t === 'cmp') return /^cross/.test(n.op) ? { ...n, op: n.op === 'cross' ? '>' : '<', d: n.d.replace(/위로 올라서는 봉$/, '위').replace(/아래로 내려가는 봉$/, '아래') } : n;
  if (!n.xs) return n;
  const xs = n.xs.map(standing), ms = xs.map(mirrorOf); return { ...n, xs, d: xs.map((x) => x.d).join(n.t === 'or' ? ' 또는 ' : ', '), m: ms.every(Boolean) ? (n.t === 'or' ? ms.join(' and ') : `(${ms.join(' or ')})`) : null, md: undefined };
}
const REF = (k, x) => {
  if (!k || /^-?\d+(?:\.\d+)?$/.test(x)) return x;
  const m = /^ref\((\w+(?:\([^()]*\))?), (\d+)\)$/.exec(x);
  return m ? `ref(${m[1]}, ${+m[2] + k})` : `ref(${x}, ${k})`;
};
// k봉 전에도 같은 조건. 넘어가는 봉(cross)은 날마다 되풀이될 수 없어 null
function shift(n, k) {
  if (n.t === 'cmp') return /^cross/.test(n.op) ? null : { ...n, a: REF(k, n.a), b: REF(k, n.b) };
  if (n.t === 'raw') return /cross/.test(n.f) ? null : { ...n, f: k ? `ref(${n.f}, ${k})` : n.f };
  const xs = n.xs.map((x) => shift(x, k)); return xs.every(Boolean) ? { ...n, xs } : null;
}
const onDay = (n, k) => ({ ...(shift(n, k) || raw(`ref(${str(n)}, ${k})`, '')), d: `${k === 1 ? '앞 봉' : `${k}봉 전`}에 ${n.d}`, m: null, old: k });
function streak(n, cnt) {
  const xs = []; for (let k = 0; k < cnt; k++) { const s = shift(n, k); if (!s) return null; xs.push(...(s.t === 'and' ? s.xs : [s])); }
  return { ...grp('and', xs, `${n.d} (${cnt}봉 연속)`, mirrorOf(n)), md: n.md };
}

// "거래량 터진 날 20일선 돌파하면": 거래량을 말한 뒤에 온 이동평균·전일이 거래량의 것인지("20일 이동평균의 2배") 가격의 것인지
function ownPrice(toks, i) {
  const T = []; for (const t of toks.slice(i + 1)) { if (t.k === 'conn' || (SUBJECT.test(t.k) && T.some((x) => DONE.test(x.k)))) break; T.push(t); }
  if (T.some((t) => t.k === 'avg' || t.k === 'inc' || (t.k === 'num' && t.u === '배'))) return false;
  return toks[i].k === 'ma' ? T.some((t) => /^(?:touch|bounce|near)$/.test(t.k) || t.k === 'dir') : T.some((t) => t.k === 'dir' && t.mv);
}

// 0~100 사이를 오가는 지표들(과 CCI·윌리엄스 %R·이격도)
const OSCS = [
  { fn: (a) => `rsi(${a[0] || 14})`, name: (a) => `RSI(${a[0] || 14})`, lo: 30, hi: 70 },
  { fn: (a) => `stochk(${a.join(', ')})`, name: () => '스토캐스틱 %K', lo: 20, hi: 80, d: (a) => `stochd(${a.join(', ')})` },
  { fn: (a) => `cci(${a[0] || 20})`, name: (a) => `CCI(${a[0] || 20})`, lo: -100, hi: 100, zero: 1 },
  { fn: (a) => `adx(${a[0] || 14})`, name: (a) => `ADX(${a[0] || 14})` },
  { fn: (a) => `mfi(${a[0] || 14})`, name: (a) => `MFI(${a[0] || 14})`, lo: 20, hi: 80 },
  { fn: (a) => `willr(${a[0] || 14})`, name: (a) => `윌리엄스 %R(${a[0] || 14})`, lo: -80, hi: -20 },
  { fn: (a) => `close / sma(close, ${a[0] || 20}) * 100`, name: (a) => `${a[0] || 20}봉 이격도` },
];

// ---------------------------------------------------------------- 3) 방향 말 모으기
// "하향 돌파"는 아래로, "상향 이탈"은 위로 넘어감이다. 서로 어긋나면("이하 돌파", "올라가고 내려가면") null 을 돌려줘 못 알아들은 말로 알린다.
function heading(list) {
  if (!list.length) return null;
  const st = list.filter((t) => t.hard), ne = list.filter((t) => t.x && !t.hard), mv = list.filter((t) => t.mv), sa = list.filter((t) => !t.x && !t.mv);
  const one = (a) => (a.every((t) => t.d === a[0].d) ? a[0].d : 0);
  if (st.length) { const d = one(st); return d && [...mv, ...sa].every((t) => t.d === d) ? { d, x: 1 } : null; }
  if (ne.length) {
    let d = one(ne); if (!d) return null;
    if (mv.length) { const e = one(mv); if (!e || (d < 0 && e > 0)) return null; d = e; }
    return sa.every((t) => t.d === d) ? { d, x: 1, brk: 1 } : null;
  }
  if (sa.length) { const d = one(sa); return d && mv.every((t) => t.d === d) ? { d, x: mv.length ? 1 : 0 } : null; }
  const d = one(mv); return d ? { d, x: 1, mvOnly: 1 } : null;
}

// ---------------------------------------------------------------- 4) 조건 하나를 식으로
const BOUND = /^(?:이상|초과|상회|넘|이하|미만|하회)/;   // "5% 이상 높으면"의 이상. "5% 높으면"의 높은 방향이다
const DAYU = /^(?:일|주|개월|년|시간|분)$/;
// "20일선의 95% 아래", "매수가의 120%"의 %는 떨어진 폭이 아니라 기준의 몇 % 값이다. 50% 이상이고 "오르면·낮으면"처럼 폭을 말하는 낱말이 없을 때만 그렇게 본다.
// 돌려주는 값: 'share' 몇 % 값, 'vague' 어느 쪽인지 알 수 없음("20일선 대비 95% 아래"), '' 폭
const WIDTH = (t) => t.k === 'gapw' || (t.k === 'dir' && ((t.mv && !t.hard) || /^[높낮크큰클많작적]/.test(t.x0)));
function shareOf(ts, q, role) {
  if (q.range || q.v < 50) return '';
  const a = ts.slice(ts.indexOf(q) + 1), n = a[0], mean = a.filter(MEAN), d0 = mean[0], mark = n && n.k === 'p' && /^(?:obj|until|to|from)$/.test(n.v);
  const pos = d0 && d0.k === 'dir' && !WIDTH(d0) && (!BOUND.test(d0.x0) || !mean.slice(1).some(WIDTH));
  if (!mark && !pos && mean.some(WIDTH)) return '';
  return role === 'than' ? 'vague' : role === 'from' ? '' : 'share';
}
// "1000원 오르면", "10 이상 오르면": 그 값까지가 아니라 그만큼 움직인다는 말이다. "1000원까지·으로·위로 오르면"은 그 값이 기준이다
function isMove(E, t) {
  const n = E[E.indexOf(t) + 1], D = E.filter((x) => x.k === 'dir'); if (t.range || /선$/.test(t.x0 || '') || (n && n.k === 'p' && /^(?:to|until|at|obj|than|subj)$/.test(n.v))) return false;
  return D.some((x) => x.mv) && D.every((x) => (x.mv && !x.hard) || (BOUND.test(x.x0) && x === n && (E[E.indexOf(x) + 1] || {}).v !== 'to'));
}
// "20일선과 5일선 골든크로스": 나란히 적은 두 선은 순서가 뜻을 바꾸지 않는다. 짧은 선(가격은 가장 짧다)을 넘어가는 쪽에 둔다. "20일선이 5일선을"처럼 주어가 있으면 그 말대로다
const spanN = (o) => (o.f === 'close' ? 0 : +(/^[es]ma\(close, (\d+)\)$/.exec(o.f) || [0, NaN])[1]);
function pairUp(l, r) {
  const both = /^(?:la|lo)$/.test(l.role || '') || /^(?:la|lo)$/.test(r.role || '');
  if (!both && l.role === 'subj') return [l, r];
  if (!both && r.role === 'subj') return [r, l];
  return spanN(r) < spanN(l) ? [r, l] : [l, r];
}
// 조각 뒤에 붙은 조사: 누가(subj) 누구를(obj)·누구보다(than)·누구와(la)
const roleOf = (E, t) => { for (let j = E.indexOf(t) + 1; j < E.length; j++) { if (E[j].k === 'p') return E[j].v; if (E[j].k === 'std') return 'std'; if (E[j].k !== 'fill' && E[j].k !== 'pun') return ''; } return ''; };
const OPERAND = /^(?:ma|px|hi|lo|bb|line|ago)$/;
const SUBJECT = /^(?:ma|px|hi|lo|bb|band|line|ago|osc|macd|hist|sig|st|vol|candle|arr|gap|wd|cost|grp)$/;
const DONE = /^(?:dir|gold|crs|sign|slope|ob|surge|inc|arr|candle|touch|near|bounce|within|gap|wd|opp|esc|back|end|renew|turn|trend|grp)$/;
const MEAN = (t) => !/^(?:fill|p|pun|conn|std|after|max|cont)$/.test(t.k);
const LOOSE = (t) => t.k === 'cont' || t.k === 'max' || (t.k === 'after' && t.t);   // 조건을 이루지는 않지만 쓰이지 않고 남으면 알려야 하는 말: 계속, 최대, 지나도
const DAYW = /전일|전날|어제|전장|거래일|그저께|그제|익일|날/;   // 날짜를 말하는 낱말("앞 봉"은 아니다)
// "10일 지나고 …", "5일 뒤 …": 며칠 지난 뒤에만 보는 조건의 자리. 없으면 -1
const waitAt = (ts) => ts.findIndex((t, i) => { if (t.k !== 'after') return false; const M = ts.slice(0, i).filter(MEAN), b = M.pop(), n = b && b.k === 'dir' && BOUND.test(b.x0) ? M.pop() : b; return !!n && n.k === 'num' && DAYU.test(n.u); });
const WAIT_NOTE = '산 뒤 며칠이 지나야 파는 조건(최소 보유 기간)은 식이나 설정으로 바꾸지 못합니다. "최대 5일 보유"나 "5일 뒤에 판다"는 그때까지만 들고 있는 설정입니다.';

// "3일 동안", "3일간": 이어진 날 수. "14일 동안의 RSI"는 지표의 기간이다
// "14일간 RSI"처럼 그 지표가 늘 쓰는 기간과 같으면 이어진 날 수가 아니라 지표의 기간이다
const OSC_DAYS = [14, 14, 20, 14, 14, 14, 20];
const spanOf = (ts, i) => { const t = ts[i], n = ts[i + 1], o = ts[i + 2]; return !!t && !(o && o.k === 'osc' && t.u === '일' && t.v === OSC_DAYS[o.i]) && t.k === 'num' && DAYU.test(t.u) && !t.range && !!n && n.k === 'fill' && /^(?:동안|간)$/.test(n.x0) && !(o && o.v === 'of'); };
const josa = (w) => ((w.charCodeAt(w.length - 1) - 0xac00) % 28 ? '을' : '를');

class Reader {
  constructor(text, interval) {
    this.text = text; this.interval = interval; this.notes = new Set(); this.bad = []; this.subj = null; this.last = null; this.lhs = null; this.bb = null; this.prior = null; this.moves = false; this.side = 'buy';
  }
  note(t) { this.notes.add(t); }
  miss(toks) { const a = toks.filter((t) => t.k !== 'conn' && t.k !== 'pun' && !t.carried).sort((x, y) => x.s - y.s); if (a.length) this.bad.push({ start: a[0].s, end: a[a.length - 1].e }); }
  // 기간 → 봉 개수. 셀 수 없으면 null
  bars(t) {
    const iv = this.interval, v = t.v; let n = null;
    if (t.u === '일' || t.u === '봉' || t.u === '') n = v;
    else if (t.u === '주') n = iv === '1wk' ? v : iv === '1mo' ? Math.max(1, Math.round(v / 4)) : v % 52 === 0 ? (v / 52) * 252 : v * 5;
    else if (t.u === '개월' || t.u === '년') { const m = t.u === '년' ? v * 12 : v; n = iv === '1mo' ? m : iv === '1wk' ? Math.max(1, Math.round((m * 52) / 12)) : m === 1 ? 20 : m * 21; }
    else if (t.u === '시간' || t.u === '분') { const g = /^(\d+)(m|h)$/.exec(iv); if (g) n = (v * (t.u === '시간' ? 60 : 1)) / (+g[1] * (g[2] === 'h' ? 60 : 1)); }
    if (n == null || !Number.isInteger(n) || n < 1 || n > 5000) return null;
    if (/^(?:개월|년|주)$/.test(t.u)) this.note(this.intraday() ? `지금 차트는 ${this.ivName()}이라 "${v}${t.u}"${t.u === '주' ? '를' : '을'} ${this.span(n)}으로 셌습니다. 실제 ${v}${t.u}보다 훨씬 짧습니다. 일봉에서 쓰거나 "200봉"처럼 봉 개수로 적어 주세요.` : `"${v}${t.u}"${t.u === '주' ? '는' : '은'} ${n}봉으로 셌습니다.`);
    if (t.u === '일' && iv !== '1d' && !/봉/.test(t.x0 || '')) { const w = t.said || (/^하루/.test(t.x0 || '') ? '하루' : `${v}일`); this.note(`지금 차트는 ${this.ivName()}이라 "${w}"${josa(w)} 날짜가 아니라 ${this.span(n)}으로 셌습니다. 날짜로 세려면 위에서 일봉을 골라 주세요.`); }
    return n;
  }
  ivName() { const g = /^(\d+)([mh])$/.exec(this.interval); return g ? `${g[1]}${g[2] === 'h' ? '시간' : '분'}봉` : { '1wk': '주봉', '1mo': '월봉' }[this.interval] || '일봉'; }
  intraday() { return /^\d+[mh]$/.test(this.interval); }
  // "20봉(장이 열린 시간으로 약 1시간 40분)", "20봉(20주)": 봉 개수만 적으면 '20일'이 실제로 얼마나 되는지 알기 어렵다
  span(n) {
    const g = /^(\d+)([mh])$/.exec(this.interval), min = g ? n * g[1] * (g[2] === 'h' ? 60 : 1) : 0, H = Math.floor(min / 60), M = min % 60;
    return `${n}봉(${g ? `장이 열린 시간으로 약 ${[H && `${H}시간`, M && `${M}분`].filter(Boolean).join(' ')}` : `${n}${this.interval === '1wk' ? '주' : '개월'}`})`;
  }
  // 이동평균의 이름. 일봉이 아니면 "20일선"이라고 되뇌지 않고 실제로 센 대로 적는다
  maDays(n, ema, u = '일') { return this.interval === '1d' && u !== '봉' ? `${n}일${ema ? ' 지수이동평균' : '선'}` : `${n}봉 ${ema ? '지수' : ''}이동평균`; }
  maF(t) { const n = this.bars({ v: t.n, u: t.u || '', x0: '봉' }); if (n == null) return null; if (t.u === '일') this.bars({ v: t.n, u: '일' }); return `${t.ema ? 'ema' : 'sma'}(close, ${n})`; }
  maName(t) { return /^(?:일|봉|)$/.test(t.u || '') ? this.maDays(t.n, t.ema, t.u) : `${t.n}${t.u}${t.ema ? ' 지수이동평균' : '선'}`; }

  // 조각 묶음 → 조건들. 조건이 둘 붙어 있으면(잇는 말 없이) 새 대상이 나오는 자리에서 자른다.
  conds(toks) {
    const out = [];
    // "70선"처럼 단위 없이 '선'만 붙은 말은, RSI 같은 지표를 말하고 있었으면 이동평균이 아니라 그 지표의 기준값이다. "2600선"은 지수 값이다.
    const lim = toks.findIndex((t, i) => t.k === 'within' && i && toks[i - 1].k === 'num' && DAYU.test(toks[i - 1].u));
    if (lim >= 0) {
      // "3일 안에 안 오르면 판다"의 기한은 식으로 쓸 수 없다. 사는 조건의 "5일 안에 10% 오르면"은 5봉 동안의 등락률로 본다
      const M = toks.filter(MEAN);
      if (this.side === 'buy' && M.length >= 4 && M.filter((t) => t.k === 'num' && t.u === '%').length === 1 && M.every((t) => /^(?:num|within|dir)$/.test(t.k))) toks = toks.filter((_, i) => i !== lim);
      else { this.miss(M); this.note('"며칠 안에" 같은 기한은 식으로 바꾸지 못합니다. "5일 뒤에 판다"(최대 보유)처럼 적어 주세요.'); return out; }
    }
    if (waitAt(toks) >= 0) { this.miss(toks.filter((t) => MEAN(t) || LOOSE(t))); this.note(this.side === 'buy' ? '"며칠 뒤"에 사는 조건은 식으로 바꾸지 못합니다. 조건이 참이 된 바로 다음 봉에 사는 것으로만 계산합니다.' : WAIT_NOTE); return out; }
    let osc = !!(this.subj && this.subj.t === 'osc');
    toks = toks.map((t) => { if (t.k === 'osc') osc = true; else if (t.k === 'px' || (t.k === 'ma' && !t.bare)) osc = false; return t.bare && ((osc && (t.n >= 500 || this.level(t, toks))) || t.n >= 500) ? { k: 'num', v: t.n, u: t.n >= 500 && !osc ? '원' : '선', s: t.s, e: t.e, x0: t.x0 } : t; });
    for (const E of this.extents(toks)) {
      for (const t of E) delete t.u0;
      let n = this.one(E); const mean = E.filter((t) => MEAN(t) || LOOSE(t));
      // 부정하는 말이 읽히지 않고 남았으면 반대로 읽은 것이다. 남은 조각만 알리고 식을 남기면 안 된다
      if (n && mean.some((t) => !t.u0 && (t.k === 'ban' || (t.k === 'unk' && /^(?:않|못|아니|없|빼|뺀|뺄|제외|피하|피할|피해|거르|거른)|^안$/.test(t.x0))))) n = null;
      if (n && mean.some((t) => t.ex) && mean.some((t) => !t.u0)) n = null;   // "우선주 양봉은 빼고"에서 양봉만 알아듣고 빼면 다른 날까지 빠진다
      // 못 읽은 조건에 새 대상이 있었으면 뒤의 "내려오면"이 그 앞의 엉뚱한 값을 이어받지 않게 한다
      if (!n) { if (mean.length) this.miss(mean); if (mean.some((t) => SUBJECT.test(t.k))) this.subj = this.last = null; continue; }
      let run = []; const flush = () => { if (run.length) this.miss(run); run = []; };
      for (const t of mean) { if (t.u0) flush(); else run.push(t); }
      flush();
      n.at = (E.find((t) => !t.carried) || E[0]).s; n.src = E; if (n.op !== '?') this.last = mirrorOf(n) && { f: mirrorOf(n), d: n.md }; this.moves = n.t === 'cmp' && /^(?:ref\()?pct/.test(n.a); out.push(n);
    }
    return out;
  }
  // "RSI 30선", "… 70선 위면": 그 지표의 기준값인지, "120선 이탈하면"처럼 이동평균인지. 같은 조건에서 지표를 말했으면 기준값이다.
  // 앞 조건의 지표를 이어받은 것이면 흔히 쓰는 이동평균(5·10·20·60·120 …)은 이동평균으로 본다. 앞에서도 "30선"처럼 적었거나 같은 값에서 방향만 바뀐 것은 기준값이다
  level(t, toks) {
    const i = toks.indexOf(t), before = toks.slice(0, i), oi = before.map((x) => x.k).lastIndexOf('osc');
    if (oi >= 0 ? !before.slice(oi + 1).some((x) => DONE.test(x.k)) : toks.slice(i + 1).some((x) => x.k === 'osc') && !toks.slice(i + 1).some((x) => DONE.test(x.k))) return true;
    const S = this.subj && this.subj.t === 'osc' ? this.subj : null, top = oi >= 0 ? 100 : S && S.i === 2 ? 400 : S && S.i === 6 ? 200 : S && S.i === 5 ? 0 : 100;
    if (t.n > top) return false;
    if (!/^(?:3|5|10|20|30|60|90|100|120|150|180|200|240)$/.test(t.n)) return true;
    if (S && S.ln) return true;
    const d = toks.slice(i + 1).find((x) => x.k === 'dir'); if (S && S.level === t.n && d && S.up != null && (d.d > 0) !== S.up) return true;
    if (S && (t.n === S.lo || t.n === S.hi) && !/^(?:5|10|20|60|120)$/.test(t.n)) return true;
    this.note(`"${t.x0}"은 ${t.n}일 이동평균으로 봤습니다. ${S ? S.name : '지표'}의 값이면 지표 이름과 함께 적어 주세요.`); return false;
  }
  extents(toks) {
    const out = []; let cur = [], pred = 0, fam = '';
    const famOf = (t) => (/^(?:band|bb)$/.test(t.k) ? 'band' : /^(?:macd|hist|sig)$/.test(t.k) ? 'macd' : /^(?:vol)$/.test(t.k) ? 'vol' : t.k);
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i], rest = toks.slice(i + 1).filter(MEAN), nx = rest[0];
      let cut = false;
      const last = cur.filter(MEAN).pop(), bound = t.k === 'gap' && cur.filter(MEAN).every((c) => (c.k === 'num' && c.u === '%') || (c.k === 'dir' && BOUND.test(c.x0)) || (c.k === 'ago' || (c.k === 'px' && cur.some((x) => x.v === 'than') && /^(?:close|open)$/.test(c.f))) || (c.k === 'dir' && c.d === t.d && /^[높낮]/.test(c.x0)));   // "3% 이상 갭 상승", "2% 이상 높게 갭상승"
      // "볼린저 하단이나 60일선에 닿으면", "신고가나 20일 신저가": 나란히 적은 값들은 아직 한 조건이다
      const Q = cur.filter(MEAN); while (Q.length && ((Q[Q.length - 1].k === 'num' && DAYU.test(Q[Q.length - 1].u)) || (t.k === 'bb' && Q[Q.length - 1].k === 'band'))) Q.pop(); const q0 = Q[Q.length - 1], tie = q0 && /^(?:ma|hi|lo|bb|line)$/.test(q0.k) && /^(?:ma|hi|lo|bb|band|line)$/.test(t.k) && /^(?:la|lo)$/.test(roleOf(cur, q0));
      if (last && pred && !last.op && !bound && !tie && !(last.k === 'wd' && t.k === 'wd')) {
        const inVol = cur.some((c) => c.k === 'vol');
        if (t.today) cut = pred === 2 && !!nx && cur.some((c) => c.k === 'ago');   // "어제 하락 오늘 상승"
        else if (SUBJECT.test(t.k)) cut = pred === 2 ? !(inVol && (t.k === 'ago' || t.k === 'ma') && !ownPrice(toks, i)) && !(fam === 'arr' && t.k === 'ma') : !/^(?:px|ago)$/.test(t.k) && famOf(t) !== fam;
        else if (t.k === 'unk') cut = toks[i + 1] && toks[i + 1].v === 'subj';
        else if (t.k === 'num' && pred === 2) {
          const strongEnd = last.k === 'dir' && (last.hard || last.mv);
          const tail = []; for (const r of rest) { if (SUBJECT.test(r.k) || r.k === 'num' || r.k === 'unk') break; tail.push(r); }
          if ((spanOf(toks, i) && !nx) || (nx && (nx.k === 'consec' || (nx.k === 'within' && t.u === '%' && cur.some((c) => OPERAND.test(c.k)))))) cut = false;                                              // "20일선 위 3일 연속", "20일선 위 5% 이내"
          else if (t.u === '배') cut = !inVol;
          else if (t.u === '%') cut = !((strongEnd && cur.some((c) => OPERAND.test(c.k)) && tail.every((r) => r.k === 'gapw' || r.k === 'dir' && (r.d === last.d || (!r.x && !r.mv)))) || (inVol && !tail.some((r) => r.mv)) || cur.filter(MEAN).every((c) => (c.k === 'num' && (c.u === '%' || DAYU.test(c.u))) || (c.k === 'dir' && !c.x && !c.mv) || (c.k === 'ago' && !cur.some((x) => x.v === 'than'))) || cur.some((c) => c.k === 'gap'));
          else cut = !(nx && nx.k === 'avg' && inVol);
        }
      }
      if (cut) { out.push(cur); cur = []; pred = 0; fam = ''; }
      cur.push(t);
      if (/^(?:hi|lo|bb)$/.test(t.k) || (t.k === 'num' && t.u === '배' && cur.some((c) => c.k === 'vol'))) { if (!pred) { pred = 1; fam = t.k === 'num' ? 'vol' : famOf(t); } }
      else if (DONE.test(t.k) && !(t.k === 'dir' && t.op && cur.filter(MEAN).length === 1)) { pred = 2; fam = t.k; }
    }
    if (cur.some(MEAN)) out.push(cur);
    return out;
  }

  // 부정·연속을 떼고 조건 하나를 읽는다
  one(E) {
    const use = (...a) => a.forEach((t) => { if (t) t.u0 = 1; });
    // "20일선이 뚫리면 매도": 파는 쪽에서 선이 뚫린 것은 아래로 깨진 것이다. 사는 쪽이면 위로 넘은 것으로 둔다
    if (this.side === 'sell') E.forEach((t, i) => { if (t.k === 'dir' && /^뚫[리린렸릴려]/.test(t.x0) && t.d > 0 && (E[i - 1] || {}).v === 'subj' && (E[i - 2] || {}).k === 'ma') { t.d = -1; this.note(`"${this.text.slice(E[i - 2].s, t.e)}…"은 아래로 내려간 것으로 봤습니다. 위로 넘은 것이면 "위로 돌파하면"이라고 적어 주세요.`); } });
    const neg = E.filter((t) => t.k === 'neg'), M = E.filter(MEAN);
    if (neg.length > 1) return null;
    // "10일 동안 5% 못 오르면 판다"는 산 날부터 세는 기한이다. 최근 10봉의 등락률로 바꾸면 산 바로 다음 봉에 팔린다
    const day1 = E.some((t) => t.today) || M.some((t) => t.k === 'num' && t.u === '일' && t.v === 1);
    if (neg.length && this.side === 'sell' && !day1 && M.some((t) => t.k === 'num' && (DAYU.test(t.u) || t.u === '%')) && M.every((t) => /^(?:num|dir|neg|chg)$/.test(t.k) || (t.k === 'px' && t.f === 'close'))) { this.note('산 뒤 얼마 동안 오르지 못하면 판다는 조건은 식이나 설정으로 바꾸지 못합니다. "10일 뒤에 판다"(최대 보유)처럼 적어 주세요.'); return null; }
    // 모르는 말이 주어면("외국인이 …", "PER이 …") 나머지를 지금 종목의 조건으로 읽지 않는다
    const un = E.findIndex((t) => t.k === 'unk' && E[E.indexOf(t) + 1] && E[E.indexOf(t) + 1].v === 'subj');
    if (un >= 0 && !E.slice(0, un).some((t) => SUBJECT.test(t.k))) {
      if (E.slice(un).some((t) => SUBJECT.test(t.k) || t.u === '%')) this.note(`"${E[un].x0}"${/[0-9A-Za-z]$/.test(E[un].x0) || (E[un].x0.charCodeAt(E[un].x0.length - 1) - 0xac00) % 28 ? '은' : '는'} 모르는 말이라 그 조건을 넣지 않았습니다. 조건은 지금 보고 있는 종목의 값으로만 계산하니 종목 이름은 빼고 적어 주세요.`);
      return null;
    }
    use(...neg);
    // "어제 양봉이고", "전날 RSI가 30 아래였고": 그 조건을 통째로 앞 봉에서 본다. "어제 거래량의 2배"처럼 견주는 값이면 그대로 둔다
    const M0 = M.filter((t) => t.k !== 'neg'), m1 = M0[1], p1 = m1 && (E[E.indexOf(m1) + 1] || {}), other = E.some((t) => t.today || /^(?:현재|지금)$/.test(t.x0)) || M.some((t, i) => i && t.k === 'ago');
    let old = M[0] && M[0].k === 'ago' && M[0].n && m1 && !E.slice(E.indexOf(M[0]) + 1, E.indexOf(m1)).some((t) => t.v === 'than') ? M[0] : null;
    if (old && /^(?:candle|osc|gap|arr|st|macd|hist|vol)$/.test(m1.k)) { if (/^(?:than|of)$/.test(p1.v)) old = null; else if (other) return null; }
    // "어제 종가가 20일선 위": 20일선도 어제 값이다. "어제 종가가 오늘 시가보다"처럼 날이 섞이면 compare 가 따로 읽는다
    else if (old && (other || !(/^(?:px|ma)$/.test(m1.k) && (p1.v === 'subj' || (m1.k === 'ma' && M[2] && M[2].k === 'dir' && !/^(?:than|of|from)$/.test(p1.v)))))) old = null;
    // "어제 하락하고", "전날 3% 넘게 빠졌으면", "어제까지 3일 연속 하락하고": 앞 봉까지의 움직임이다. "어제보다 하락"은 지금 봉이라 여기 오지 않는다
    const a0 = M0[0], R0 = M0.slice(1), ci = M.findIndex((t) => t.k === 'consec'), than = E.some((t, i) => t.k === 'p' && /^(?:than|of|from)$/.test(t.v) && !(i && E[i - 1].x0 === '전장'));
    if (!old && a0 && a0.k === 'ago' && a0.n && m1 && !than) {
      const px = (t) => t.k === 'px' && t.f === 'close', mvs = R0.filter((t) => t.k === 'dir' && t.mv), upto = (E[E.indexOf(a0) + 1] || {}).v === 'until';
      const move = R0.every((t) => (t.k === 'dir' && (t.mv || t.hard || BOUND.test(t.x0))) || (t.k === 'num' && t.u === '%') || t.k === 'chg' || (px(t) && t.x0 !== '종가')) && (mvs.length || R0.some((t) => t.k === 'chg')) && (R0.some((t) => t.k === 'num') || R0.every((t) => px(t) || (t.mv && !t.op)));
      const line = /^(?:band|bb|line)$/.test(m1.k) || (m1.nw && R0.length) || (m1.k === 'num' && DAYU.test(m1.u) && R0[1] && R0[1].nw);
      if (move || line || (upto && ci >= 0)) { if (other) return null; old = a0; }
      if (move && m1.k === 'num') this.note(`"${a0.x0} ${m1.x0} …"는 앞 봉의 등락으로 봤습니다. 앞 봉과 견준 지금 봉의 움직임이면 "전일 대비 ${m1.x0}"처럼 적어 주세요.`);
    }
    if (old && ci >= 0 && (E[E.indexOf(old) + 1] || {}).v !== 'until') return null;
    let n, cnt = 0, rest = E.filter((t) => t.k !== 'neg' && t !== old); this.day = !!old || E.some((t) => t.today);
    if (neg.some((t) => t.amb) || (neg.length && !rest.some(MEAN))) return null;
    // "3일 동안 RSI가 30 아래면", "3일간 20일선 위면": 그 상태가 이어진 봉 수다. 오르내림만 말한 "3일 동안 하락하면"은 그 기간의 등락이고, 돌파처럼 한 봉에서 끝나는 말에는 쓰지 않는다
    const si = E.findIndex((t, i) => spanOf(E, i)), sp = E[si];
    if (sp) {
      const inds = M.some((t) => /^(?:osc|kd|macd|hist|sig|st|ma|bb|band|line|arr|candle)$/.test(t.k)), dd = M.filter((t) => t.k === 'dir'), one1 = M.some((t) => /^(?:gold|crs|touch|bounce|esc|back|turn|end|hi|lo|vol|inc|chg|within|gapw)$/.test(t.k)) || E.some((t) => t.k === 'fill' && /^(?:나[오온올왔타]|발생|생[기긴]|뜨|뜬|뜰)/.test(t.x0));
      sp.span = 1;
      if (ci < 0 && !one1 && (inds || M.some((t) => t.k === 'px')) && (neg.length || !dd.some((t) => t.x)) && !(dd.some((t) => t.mv) && (!inds || M.some((t) => t.u === '%')))) {
        cnt = this.bars(sp); if (cnt == null || cnt > 20) { this.note(`"${sp.x0} 동안"처럼 이어지는 기간은 20봉까지만 식으로 바꿉니다.`); return null; }
        use(sp, ...M.filter((t) => t.k === 'cont')); rest = rest.filter((t) => t !== sp); if (cnt < 2) cnt = 0;
      }
    }
    if (ci >= 0) {
      const okU = (t) => t && t.k === 'num' && !t.range && (/^(?:일|번|개|)$/.test(t.u) || (t.u === '주' && this.interval === '1wk') || (t.u === '개월' && this.interval === '1mo'));
      const mq = M[ci - 1] && M[ci - 1].k === 'dir' && /^(?:이상|넘)/.test(M[ci - 1].x0) && okU(M[ci - 2]) ? M[ci - 1] : null;   // "3일 이상 연속"은 3봉 연속이면 이미 참이다
      const c = mq ? M[ci - 2] : okU(M[ci - 1]) ? M[ci - 1] : okU(M[ci + 1]) ? M[ci + 1] : null;
      if (!c) return null;
      cnt = c.v; if (!Number.isInteger(cnt) || cnt < 2 || cnt > 20) { this.note('"연속"은 2봉부터 20봉까지만 식으로 바꿉니다.'); return null; }
      if (c.u === '일') this.bars(c);
      use(c, mq, M[ci]); rest = rest.filter((t) => t !== c && t !== mq && t !== M[ci]);
      const rm = rest.filter(MEAN), dirs = rm.filter((t) => t.k === 'dir');
      if (dirs.length && rm.every((t) => (t.k === 'dir' && (t.mv || t.hard) && t.d === dirs[0].d) || (t.k === 'px' && t.f === 'close'))) {
        use(...rm); const up = dirs[0].d > 0, xs = []; for (let k = 0; k < cnt; k++) xs.push(cmpN(REF(k, 'close'), REF(k + 1, 'close'), up ? '>' : '<', '', ''));
        n = grp('and', xs, `${cnt}봉 연속 ${up ? '상승' : '하락'}`, null); cnt = 0;
      }
    }
    if (!n) n = this.handle(rest, use);
    if (!n || (n.op === '?' && (neg.length || cnt))) return null;
    n = inclusive(n, rest); if (STATE(E)) n = standing(n);
    const end = E.find((t) => t.k === 'end' && !t.u0); if (end) { if (neg.length) return null; use(end); neg.push(end); }   // "양봉이 사라지면"
    const flip = () => { n = negate(n); if (neg.some((t) => t.ex)) n.ex = 2; else if (neg.some((t) => (E[E.indexOf(t) - 1] || {}).x0 === '만')) n.ex = 1; this.note('"…지 않으면·못하면·아니면" 같은 부정은 그 조건의 반대로 바꿨습니다(돌파·이탈처럼 넘어가는 말은 "넘어가 있지 않은 상태"로 봅니다. 예: 20일선을 넘지 못하면 → 종가 ≤ 20일선).'); };
    if (cnt) {
      const whole = neg.some((t) => t.ex || (E[E.indexOf(t) - 1] || {}).x0 === '만');                // "3일 연속 양봉은 빼고"는 이어진 것을 통째로 부정한다
      if (neg.length && !whole) { if (n.t === 'raw') return null; flip(); }
      const bare = n.d; n = streak(n, cnt); if (!n) { this.note('돌파·이탈처럼 넘어가는 봉은 날마다 되풀이될 수 없어 "연속"과 함께 쓸 수 없습니다.'); return null; }
      if (/^(?:양봉|음봉)$/.test(bare)) { n.d = `${cnt}봉 연속 ${bare}`; n.m = null; }
      if (whole) flip();
    } else if (neg.length) flip();
    if (old) { use(old); n = onDay(n, old.n); }
    return n;
  }

  handle(E, use) {
    const M = E.filter(MEAN), has = (k) => M.find((t) => t.k === k), all = (k) => M.filter((t) => t.k === k);
    const dirs = all('dir'), only = (re) => M.every((t) => re.test(t.k));
    if (has('cost') || has('profit')) return null;                                             // 산 값과 견주는 말은 식으로 쓸 수 없다
    if (has('min') || has('none')) return null;
    if (has('grp')) { if (M.length > 1) return null; use(M[0]); return { ...M[0].n }; }
    if (has('wd')) {
      const w = all('wd'), xs = w.map((t) => raw(`dayofweek() == ${'일월화수목금토'.indexOf(t.x0[0])}`, t.x0)); use(...w);
      return xs.length === 1 ? xs[0] : grp('or', xs, w.map((t) => t.x0).join(' 또는 '), null);
    }
    if (has('gap')) {
      const g = has('gap'), q = M.find((t) => t.k === 'num' && t.u === '%' && !t.range), up = g.d > 0;
      const ag = has('ago'), gp = M.filter((t) => t.k === 'px'), qi = q ? M[M.indexOf(q) + 1] : null, few = qi && qi.k === 'dir' && BOUND.test(qi.x0) && qi.d < 0; if (few && !q) return null;
      if (dirs.some((t) => t.d < 0 && !(g.d < 0 && /^낮/.test(t.x0))) || (ag && ag.n !== 1 && E.some((t) => t.v === 'than')) || gp.some((t) => !/^(?:close|open)$/.test(t.f))) return null;
      use(g, ag, ...gp); const on = (n) => (ag && !E.some((t) => t.v === 'than') ? onDay(n, ag.n) : n);   // "어제 2% 이상 갭상승했으면"은 어제의 갭이다
      if (!q) return on(up ? raw('open > ref(high, 1)', '갭 상승(시가가 앞 봉 고가 위)') : raw('open < ref(low, 1)', '갭 하락(시가가 앞 봉 저가 아래)'));
      use(q, ...dirs); const x = Math.abs(q.v);
      const bd = dirs.filter((t) => !/^[높낮]/.test(t.x0)), eq = bd.length && bd.every(INCL); return on(raw(`open ${up ? '>' : '<'}${eq ? '=' : ''} ${num6(1 + (g.d * x) / 100)} * ref(close, 1)`, `${x}% ${eq ? '이상' : '넘는'} 갭 ${up ? '상승' : '하락'}`));
    }
    if (has('arr')) return this.arr(E, M, has('arr'), use);
    if (has('vol')) return this.volume(E, M, has('vol'), use);
    if (has('macd') || has('hist') || (has('sig') && this.subj && /^(?:macd|hist)$/.test(this.subj.t))) return this.macd(E, M, use);
    if (has('osc') || (has('kd') && this.subj && this.subj.t === 'osc')) return this.oscs(E, M, use);
    if (has('st')) return this.superT(M, use);
    // "거래량이 평균 이상이고 전일보다 많으면": 많고 적은 것은 주가가 아니라 앞에서 말한 거래량이다
    if (this.subj && this.subj.t === 'vol' && has('ago') && M.every((t) => t.k === 'ago' || t.k === 'inc' || (t.k === 'dir' && !t.x && !t.mv) || (t.k === 'num' && /^[%배]$/.test(t.u))) && M.some((t) => t.k === 'inc' || /^[많적]/.test(t.x0))) return this.volume(E, [{ ...this.subj.v }, ...M], this.subj.v, use);
    if (has('candle') && !M.some((t) => OPERAND.test(t.k))) {
      const c = has('candle'), up = c.d > 0; use(c);
      if (c.long) { this.note('"장대" 양봉·음봉은 몸통이 ATR(14)(최근 14봉의 평균 변동폭)보다 큰 봉으로 봤습니다.'); return up ? raw('(close - open) > atr(14)', '장대 양봉(몸통이 ATR보다 큼)') : raw('(open - close) > atr(14)', '장대 음봉(몸통이 ATR보다 큼)'); }
      return { ...cmpN('close', 'open', up ? '>' : '<', '', ''), d: up ? '양봉' : '음봉' };
    }
    const amt = M.find((t) => t.k === 'num' && t.u === '원'); if (amt && isMove(E, amt) && !M.some((t) => OPERAND.test(t.k) && !(t.k === 'px' && t.f === 'close'))) return this.moved(E, M, amt, use);
    if (M.some((t) => OPERAND.test(t.k) && !(t.k === 'px' && t.f === 'close')) || has('band') || has('start')) return this.compare(E, M, use);
    if (has('gold') && !has('px')) {
      const days = all('num').filter((t) => (t.u === '일' || t.u === '') && !t.range && t.v > 0);
      if (days.length === 2) { use(...days, has('gold')); const r = days.map((t) => (E[E.indexOf(t) + 1] || {}).v), [a, b] = pairUp(...days.map((t, i) => ({ f: this.maF({ n: t.v, u: '일' }), name: this.maDays(t.v), role: r[i] }))); this.subj = { t: 'pair', a, b, ma: 1 }; return cmpN(a.f, b.f, opOf(has('gold').d, 1), a.name, b.name); }
    }
    if (all('num').some((t) => t.u === '%')) return this.pct(E, M, use);
    if (M.length >= 2 && M[0].k === 'num' && DAYU.test(M[0].u) && !M[0].range && M.slice(1).every((t) => t.k === 'dir' && t.mv && !t.sharp && t.d === M[1].d)) { const n = this.bars(M[0]); if (n == null) return null; use(...M); return { ...cmpN(`pct(close, ${n})`, '0', opOf(M[1].d, 0), '', ''), d: `${n}봉 전보다 ${M[1].d > 0 ? '오름' : '내림'}`, m: null }; }
    // "오늘 상승하면", "어제 하락했고": 날을 말했으면 그 봉이 앞 봉보다 오르거나 내린 것이다
    const up1 = M.length === 1 && M[0].x0 === '반등' && (this.day || (this.subj && this.subj.day));   // "어제 급락하고 오늘 반등하면"
    if (up1) { use(M[0]); this.note('어제에 이은 "반등"은 종가가 앞 봉보다 오른 것으로 봤습니다.'); return { ...cmpN('close', 'ref(close, 1)', '>', '', ''), d: '상승(종가가 그 앞 봉보다 높음)', m: null }; }
    if (this.day && dirs.length && dirs.every((t) => !t.op) && heading(dirs) && heading(dirs).mvOnly && M.every((t) => t.k === 'dir' || (t.k === 'px' && t.f === 'close'))) {
      const d = dirs[0].d, td = E.find((t) => t.today); use(...M); if (td) td.used = 1;
      if (dirs.some((t) => t.sharp)) this.note(`"${dirs.find((t) => t.sharp).x0}"이 몇 %인지 말하지 않아 앞 봉보다 ${d > 0 ? '오른' : '내린'} 것으로만 봤습니다. "어제 5% 넘게 ${d > 0 ? '급등' : '급락'}"처럼 적어 주세요.`);
      this.subj = { t: 'pair', a: { f: 'close', name: '종가' }, b: { f: 'ref(close, 1)', name: '앞 봉 종가', kind: 'prev' }, f: 'close', day: 1 };
      return { ...cmpN('close', 'ref(close, 1)', d > 0 ? '>' : '<', '', ''), d: `${d > 0 ? '상승' : '하락'}(종가가 그 앞 봉보다 ${d > 0 ? '높음' : '낮음'})`, m: null };
    }
    if (has('px')) return this.compare(E, M, use);
    if (only(/^(?:num|dir|gold|crs|sign|turn|ob|esc|bounce|touch|near|inc|within|op|kd|trend|slope|opp|zero|sig|back|avg|surge)$/)) return this.inherit(E, M, use);
    return null;
  }

  // "하루에 1000원 오르면", "종가가 1000원 이상 오르면": 앞 봉에서 움직인 금액
  moved(E, M, amt, use) {
    const per = M.filter((t) => t.k === 'num' && DAYU.test(t.u)), today = E.find((t) => t.today), dirs = M.filter((t) => t.k === 'dir'), mv = dirs.filter((t) => t.mv), d = mv[0].d, w = (x) => `"${x}"`;
    if (per.length > 1 || dirs.some((t) => !t.mv && t.d < 0) || mv.some((t) => t.d !== d) || !M.every((t) => t === amt || t === per[0] || dirs.includes(t) || t.k === 'px')) return null;
    if (!per.length && !today && this.side === 'sell') { this.note(`산 값에서 몇 원 ${d > 0 ? '오르면' : '내리면'} 판다는 조건은 바꾸지 못합니다. ${w(`5% ${d > 0 ? '오르면' : '내리면'}`)}처럼 비율로 적거나, 하루의 움직임이면 ${w(`하루에 ${amt.x0} ${d > 0 ? '오르면' : '내리면'}`)}, 그 값이 기준이면 ${w(`${amt.x0} ${d > 0 ? '위로 올라가면' : '아래로 내려가면'}`)}이라고 적어 주세요.`); return null; }
    const n = per.length ? this.bars(per[0]) : 1; if (n == null) return null;
    if (today) today.used = 1; else if (!per.length) this.note(`${w(`${amt.x0} ${d > 0 ? '오르면' : '내리면'}`)}은 앞 봉 종가에서 그만큼 움직인 것으로 봤습니다. 그 값이 기준이면 ${w(`${amt.x0} ${d > 0 ? '위로 올라가면' : '아래로 내려가면'}`)}이라고 적어 주세요.`);
    use(amt, ...per, ...dirs, ...M.filter((t) => t.k === 'px'));
    return { ...cmpN('close', `ref(close, ${n}) ${d > 0 ? '+' : '-'} ${amt.v}`, d > 0 ? '>' : '<', '', ''), d: `${n}봉 동안 ${amt.v} 넘게 ${d > 0 ? '오름' : '내림'}`, m: null };
  }

  arr(E, M, a, use) {
    // "5, 20, 60 정배열"의 숫자는 이동평균 기간이다
    const ns = M.filter((t) => t.k === 'num' && /^(?:일|)$/.test(t.u) && !t.range && Number.isInteger(t.v) && t.v > 0), bareN = ns.length > 1 && !M.some((t) => t.k === 'ma' && t.n);
    const mas = bareN ? ns.map((t) => ({ n: t.v, u: '일' })) : M.filter((t) => t.k === 'ma' && t.n), up = a.d > 0; if (mas.length === 1) return null; if (bareN) use(...ns);
    const brk = M.filter((t) => (t.k === 'end' || (t.k === 'dir' && t.x && !t.hard && t.d < 0)) && M.indexOf(t) > M.indexOf(a));
    use(a, ...mas, ...brk, ...M.filter((t) => t.k === 'ma' && !t.n));
    const list = (mas.length ? mas : [20, 60, 120].map((n) => ({ n, u: '일' }))).slice().sort((x, y) => this.bars({ v: x.n, u: x.u, x0: '봉' }) - this.bars({ v: y.n, u: y.u, x0: '봉' })).map((t) => ({ f: this.maF(t), n: t.n }));
    const xs = list.slice(1).map((b, i) => cmpN(list[i].f, b.f, up ? '>' : '<', '', ''));
    const n = grp('and', xs, `이동평균 ${up ? '정' : '역'}배열(${list.map((t) => t.n).join(up ? '>' : '<')})`, cmpS(up ? '<' : '>', list[0].f, list[1].f)); n.md = `${this.maDays(list[0].n)}이 ${this.maDays(list[1].n)} ${up ? '아래' : '위'}`;
    return brk.length ? negate(n) : n;
  }

  // 등락률: "하루에 5% 넘게 내리면", "3일 동안 10% 오르면", "3% 이상 5% 이하 상승"
  pct(E, M, use) {
    const q = M.filter((t) => t.k === 'num' && t.u === '%'), per = M.filter((t) => t.k === 'num' && DAYU.test(t.u)), chg = M.find((t) => t.k === 'chg');
    if (per.length > 1 || q.length > 2 || M.some((t) => t.k === 'unk' && M.indexOf(t) < M.indexOf(q[0]))) return null;
    const n = per.length ? this.bars(per[0]) : 1; if (n == null) return null;
    const qual = q.map((t) => { const x = M[M.indexOf(t) + 1]; return x && x.k === 'dir' && !x.x && !x.mv ? x : null; });
    const mv = M.filter((t) => t.k === 'dir' && !qual.includes(t)); let h = heading(mv);
    if (mv.length && (!h || !mv.every((t) => t.mv || t.hard))) return null;
    if (M.some((t) => t.k === 'within')) return null;
    let d = h ? h.d : chg ? chg.d : 0; if (!d && !(chg && qual[0])) return null;
    use(...q, ...per, ...mv, ...qual, chg, ...M.filter((t) => t.k === 'px' && t.f === 'close'));
    const today = E.find((t) => t.today); if (today && !per.length) today.used = 1;
    else if (!per.length && !M.some((t) => t.k === 'ago')) this.note('등락률의 기간을 말하지 않아 한 봉 동안(앞 봉 종가 대비)으로 봤습니다. 다른 기간이면 "5일 동안"처럼 적어 주세요.');
    return this.pctNode(n, d, q, qual);
  }
  pctNode(n, d, q, qual) {
    const a = `pct(close, ${n})`, w = (x) => (x > 0 ? '넘게 오름' : '넘게 내림'), N = (b, op, t) => ({ ...cmpN(a, String(b), op, '', ''), d: t, m: null });
    const r = q[0].range || (q.length === 2 ? [Math.abs(q[0].v), Math.abs(q[1].v)].sort((x, y) => x - y) : null);
    if (r) { if (!d || (q.length === 2 && !(qual[0] && qual[1] && qual[0].d !== qual[1].d))) return null; return grp('and', d > 0 ? [N(r[0], '>'), N(r[1], '<')] : [N(-r[0], '<'), N(-r[1], '>')], `${n}봉 동안 ${r[0]}~${r[1]}% ${d > 0 ? '오름' : '내림'}`, null); }
    const x = q[0].v, qd = qual[0] ? qual[0].d : 1;
    if (!d) return N(x, qd > 0 ? '>' : '<', `${n}봉 동안 등락률이 ${x}% ${qd > 0 ? '위' : '아래'}`);
    const v = Math.abs(x);
    if (qd < 0 && !(x < 0)) return grp('and', [N(0, d > 0 ? '>' : '<'), N(d * v, d > 0 ? '<' : '>')], `${n}봉 동안 ${v}%보다 적게 ${d > 0 ? '오름' : '내림'}`, null);
    return N(d * v, d > 0 ? '>' : '<', `${n}봉 동안 ${v}% ${w(d)}`);
  }

  // 거래량·거래대금
  volume(E, M, v, use) {
    if (M.filter((t) => t.k === 'vol').length > 1) { const o = M.filter((t) => t.k === 'vol'); if (o.some((t) => t.f !== v.f)) return null; use(...o); }
    if (M.some((t) => /^(?:px|hi|lo|bb|band|line|osc|macd)$/.test(t.k))) return null;
    const X = v.f, name = v.name, nums = M.filter((t) => t.k === 'num'), ma = M.find((t) => t.k === 'ma'), avg = M.find((t) => t.k === 'avg'), ago = M.find((t) => t.k === 'ago');
    if ((avg || ma) && ago) return null;
    const per = nums.find((t) => DAYU.test(t.u) && !(t.v === 1 && t.u === '일')), today = nums.find((t) => t.v === 1 && t.u === '일'), mul = nums.find((t) => t.u === '배'), q = nums.find((t) => t.u === '%'), lvl = nums.find((t) => /^(?:|원|선)$/.test(t.u) || (t.u === '주' && t.v >= 1000));
    const per2 = per && per !== lvl ? per : null;
    if (per2 && (!avg || ma)) return null;
    const p = ma && ma.n ? this.bars({ v: ma.n, u: ma.u, x0: '봉' }) : per2 ? this.bars(per2) : 20; if (p == null) return null;
    const base = ago ? { f: `ref(${X}, ${ago.n})`, name: ago.n === 1 ? '앞 봉' : `${ago.n}봉 전` } : { f: `sma(${X}, ${p})`, name: `${p}봉 평균` };
    const dirs = M.filter((t) => t.k === 'dir'), inc = M.filter((t) => t.k === 'inc'), sur = M.find((t) => t.k === 'surge');
    const key = mul || q, after = key ? M[M.indexOf(key) + 1] : null, qual = after && after.k === 'dir' && !after.mv ? after : null;
    const words = [...dirs.filter((t) => t !== qual), ...inc, ...(sur ? [{ ...sur, d: 1 }] : [])];
    if (words.some((t) => t.d !== words[0].d)) return null;
    // more: 늘었다는 말이 따로 있는데 또 나온 '상승·하락'은 값의 움직임일 수 있다("거래량 급증 상승하면"). 쓴 것으로 치지 않아 못 알아들은 부분에 보인다
    const wd = words.length ? words[0].d : 0, more = sur || inc.length ? dirs.filter((t) => t.mv) : [],
      done = (n) => { use(v, ma, avg, ago, per2, today, key, qual, ...dirs.filter((t) => !more.includes(t)), ...inc, sur); this.subj = { t: 'vol', X, name, base, v }; return n; };
    const N = (b, d, B) => ({ ...cmpN(X, b, d > 0 ? '>' : '<', name, B), m: null });
    const defBase = () => { if (!ago && !avg && !ma) this.note(`${v.val ? '거래대금' : '거래량'}을 무엇과 견줄지 말하지 않아 최근 20봉 평균과 견줬습니다.`); };
    if (mul) {
      // "2배 줄면", "2배 적으면"은 절반으로 준 것이다(2배보다 적은 것이 아니다). "2배 미만", "2배보다 적으면"은 2배가 기준이다
      const mp = E[E.indexOf(mul) + 1] || {}, few = qual && qual.d < 0 && mp === qual && WIDTH(qual);
      const less = (few || (wd < 0 && (!qual || qual.d > 0))) && (mp.k !== 'p' || (mp.v === 'to' && !qual)) && (mul.v > 1 || (mul.x0 === '절반' && !few && mp.k !== 'p'));
      if (less) { const r = num6(mul.v > 1 ? 1 / mul.v : mul.v); defBase(); this.note(`"${mul.x0}${qual && !few ? ` ${qual.x0}` : ''} ${few ? '적으면' : '줄면'}"은 ${name}이 견주는 값의 ${mul.v > 1 ? `${mul.v}분의 1` : '절반'}보다 적은 것으로 봤습니다.`); return done({ ...N(`${r} * ${base.f}`, -1, ''), d: `${name}이 ${base.name}의 ${mul.v > 1 ? `${mul.v}분의 1` : '절반'}보다 적음` }); }
      if (qual && wd && qual.d !== wd) return null;
      const d = wd || (qual ? qual.d : 1); if (!(mul.v > 0)) return null; defBase();
      return done({ ...N(`${mul.v} * ${base.f}`, d, ''), d: `${name}이 ${base.name}의 ${mul.v}배${d > 0 ? ' 넘음' : '보다 적음'}` });
    }
    if (q) {
      const x = q.v; let r, d;
      if (wd) { if (x < 0 || (qual && qual.d < 0)) return null; r = num6(1 + (wd * x) / 100); d = wd; }
      else if (qual && (avg || ma || ago)) { r = num6(x / 100); d = qual.d; } else return null;
      if (!(r > 0)) return null; defBase();
      return done({ ...N(`${r} * ${base.f}`, d, ''), d: `${name}이 ${base.name}의 ${r}배${d > 0 ? ' 넘음' : '보다 적음'}` });
    }
    if (lvl) { const h = heading(dirs); if (!h || h.mvOnly || ago || avg || ma || inc.length || sur) return null; use(lvl); return done(N(String(lvl.v), h.d, String(lvl.v))); }
    if (sur) { if (wd < 0) return null; return done({ ...N(`2 * ${base.f}`, 1, ''), d: `${name}이 ${base.name}의 2배 넘음(급증을 2배로 봄)` }); }
    if (!wd && !dirs.length) return null;
    const d = wd || dirs[0].d;
    if (avg || ma || (ago && ago.n)) return done({ ...N(base.f, d, ''), d: ago && inc.length ? `${name}이 ${base.name}보다 ${d > 0 ? '늘어남' : '줄어듦'}` : `${name}이 ${base.name}보다 ${d > 0 ? '많음' : '적음'}` });
    if (inc.length || dirs.every((t) => t.mv)) return done({ ...N(`ref(${X}, 1)`, d, ''), d: `${name}이 앞 봉보다 ${d > 0 ? '늘어남' : '줄어듦'}` });
    if (!dirs.every((t) => /^(?:많|적|크|큰|높|낮|작)/.test(t.x0))) return null;
    defBase(); return done({ ...N(base.f, d, ''), d: `${name}이 ${base.name}보다 ${d > 0 ? '많음' : '적음'}` });
  }

  // MACD·시그널·히스토그램
  macd(E, M, use, inh = null) {
    const hist = M.find((t) => t.k === 'hist') || (inh && inh.t === 'hist'), mk = M.find((t) => t.k === 'macd'), src = [M.find((t) => t.k === 'hist'), mk].find((t) => t && t.args), A = src ? `(${src.args.join(', ')})` : (this.subj && this.subj.mArgs) || '()';
    const ago = M.find((t) => t.k === 'ago'); if (M.some((t) => OPERAND.test(t.k) && t !== ago)) return null;
    const dirs = M.filter((t) => t.k === 'dir'), h = heading(dirs), sign = M.find((t) => t.k === 'sign'), turn = M.find((t) => t.k === 'turn'), gold = M.find((t) => t.k === 'gold'), crs = M.find((t) => t.k === 'crs'), inc = M.find((t) => t.k === 'inc'), sw = M.find((t) => t.k === 'sigw'), slope = M.find((t) => /^(?:slope|trend)$/.test(t.k));
    const nums = M.filter((t) => t.k === 'num'), n0 = nums[0], zero = M.find((t) => t.k === 'zero') || (n0 && /^(?:|선)$/.test(n0.u) && n0.v === 0 ? n0 : null), sig = M.find((t) => t.k === 'sig');
    if (dirs.length && !h) return null;
    if (nums.length > 1 || (n0 && (!/^(?:|선)$/.test(n0.u) || n0.range))) return null;
    const own = [M.find((t) => t.k === 'hist'), mk, ...dirs, sign, turn, gold, crs, inc, sw, slope, zero, sig];
    const f = hist ? `macdhist${A}` : `macd${A}`, name = hist ? 'MACD 히스토그램' : 'MACD', s = `macdsignal${A}`;
    if (ago) { const n = this.past(E, M, f, name, ago, [M.find((t) => t.k === 'hist'), mk], use); if (n) this.subj = hist ? { t: 'hist', mArgs: A } : { t: 'macd', mArgs: A }; return n; }
    if (n0 && n0 !== zero && isMove(E, n0)) { this.byNote(name, n0); return null; }
    // "시그널이 MACD 위면", "MACD보다 시그널이 높으면": 시그널이 주어다. 나란히 적은 "시그널과 MACD 골든크로스"는 순서가 뜻을 바꾸지 않는다
    const rs = sig ? roleOf(E, sig) : '', rm = mk ? roleOf(E, mk) : '', hurt = dirs.some((t) => /^(?:깨[지진졌질져]|무너|붕괴|뚫[리린렸릴려]|돌파당)/.test(t.x0) || (/^(?:이탈|돌파)$/.test(t.x0) && /^[되됐돼된될당]/.test((E[E.indexOf(t) + 1] || {}).x0))),   // "시그널선이 깨지면"의 시그널선은 깨는 쪽이 아니라 깨지는 쪽이다
      flip = !hist && !(hurt && !mk) && (sig ? rs === 'subj' && (mk ? rm !== 'subj' && (M.indexOf(sig) < M.indexOf(mk) || /^(?:than|obj|to|at)$/.test(rm)) : !gold && !!(this.subj && this.subj.t === 'macd')) : !mk && !gold && !!(inh && inh.fl));
    const keep = (b) => { this.subj = hist ? { t: 'hist', mArgs: A } : { t: 'macd', mArgs: A, zero: b === '0', fl: flip }; };
    const at0 = (d, x) => cmpN(f, '0', opOf(d, x), name, '0');
    if (hist) {
      if (gold || crs || sw || sig) return null;
      const steep = inc || slope || (h && h.mvOnly ? dirs[0] : null);
      use(...own); keep('0');
      if (sign) return turn || (h && h.x) ? (h && h.d !== sign.d ? null : at0(sign.d, 1)) : h ? null : at0(sign.d, 0);
      if (steep && !zero && !(h && !h.mvOnly)) return cmpN(f, `ref(${f}, 1)`, steep.d > 0 ? '>' : '<', name, '앞 봉의 값');
      if (n0 && n0.v !== 0 && h) { use(n0); return cmpN(f, String(n0.v), opOf(h.d, h.x), name, String(n0.v)); }
      return h && !steep ? at0(h.d, h.x) : null;
    }
    const toSig = (d, x) => (flip ? cmpN(s, f, opOf(d, x), '시그널', 'MACD') : cmpN(f, s, opOf(d, x), 'MACD', '시그널'));
    const c = gold ? gold.d : sw ? sw.d : 0;
    if (sign && h) return null;
    if (c) {
      // "0선 아래 골든크로스", "음수일 때 골든크로스": 0선의 어느 쪽인지와 시그널 교차를 함께
      const side = sign ? sign.d : zero ? (h && !h.x ? h.d : 0) : 0;
      if (zero && !side) return null; if (h && !zero && !(h.d === c)) return null;
      use(...own.filter((t) => t !== turn)); keep();
      return side ? grp('and', [at0(side, 0), toSig(c, 1)], `${at0(side, 0).d}, ${toSig(c, 1).d}`, mirrorOf(toSig(c, 1))) : toSig(c, 1);
    }
    if (sign) { if (sig) return null; use(...own); keep('0'); return at0(sign.d, turn ? 1 : 0); }
    if (zero) { if (sig || !h) return null; use(...own); keep('0'); return at0(h.d, h.x); }
    if (n0) { if (!h) return null; use(n0, ...own); keep(); return cmpN(f, String(n0.v), opOf(h.d, h.x), 'MACD', String(n0.v)); }
    if (crs) { use(...own); keep(); if (!h) this.note('"교차"의 방향을 말하지 않아 위로 올라서는 교차로 봤습니다.'); return toSig(h ? h.d : 1, 1); }
    if (inc || slope || (h && h.mvOnly && !sig)) { if (sig) return null; const d = (inc || slope || h).d; use(...own.filter((t) => t !== turn)); keep(); return cmpN(f, `ref(${f}, 1)`, d > 0 ? '>' : '<', 'MACD', '앞 봉의 값'); }
    if (!h) return null;
    use(...own.filter((t) => t !== turn)); keep();
    return toSig(h.d, h.x);
  }

  // "RSI가 5일 전보다 높으면", "MACD가 어제보다 오르면": 그 지표의 며칠 전 값과 견준다
  past(E, M, f, name, ago, own, use) {
    const p = E[E.indexOf(ago) + 1], w = M.filter((t) => t.k === 'dir' || t.k === 'inc'); if (!ago.n || !p || p.v !== 'than' || !w.length || w.some((t) => t.d !== w[0].d || t.op) || !M.every((t) => t === ago || own.includes(t) || w.includes(t) || t.u0)) return null;
    use(ago, ...own, ...w); return cmpN(f, `ref(${f}, ${ago.n})`, w[0].d > 0 ? '>' : '<', name, ago.n === 1 ? '앞 봉의 값' : `${ago.n}봉 전 값`, { m: null });
  }
  byNote(name, t) { this.note(`"${t.x0} 오르면(내리면)"이 ${name}${/[)가-힣]$/.test(name) && !/램$/.test(name) ? '가' : '이'} 그만큼 움직인 것인지 그 값에 이른 것인지 알 수 없습니다. "${t.x0} 위로 올라가면"이나 "${t.x0} 아래로 내려가면"처럼 적어 주세요.`); }

  superT(M, use) {
    const st = M.find((t) => t.k === 'st'), A = st && st.args ? `(${st.args.join(', ')})` : (this.subj && this.subj.t === 'st' && this.subj.A) || '()';
    const w = M.filter((t) => /^(?:dir|sign|trend|sigw|inc|slope|candle)$/.test(t.k) && t.k !== 'inc'), turn = M.find((t) => t.k === 'turn');
    if (!w.length || w.some((t) => t.d !== w[0].d)) return null;
    const d = w[0].d, x = turn || w.some((t) => t.k === 'sigw' || (t.k === 'dir' && t.x)) ? 1 : 0, f = `supertrend${A}`;
    use(st, turn, ...w); this.subj = { t: 'st', A };
    return { ...cmpN(f, '0', opOf(d, x), '', ''), d: `슈퍼트렌드 ${d > 0 ? '상승' : '하락'}${x ? '으로 바뀌는 봉' : ''}` };
  }

  // RSI·스토캐스틱·CCI·ADX·MFI·윌리엄스 %R·이격도. "RSI나 스토캐스틱이 과매도"처럼 여럿을 함께 말하면 하나씩 만들어 잇는다
  oscs(E, M, use) {
    const os = E.filter((t) => t.k === 'osc');
    if (os.length > 1) {
      const seg = E.slice(E.indexOf(os[0]), E.indexOf(os[os.length - 1])), or = seg.some((t) => t.v === 'lo'), mid = seg.filter((t) => MEAN(t) && t.k !== 'osc' && !(t.k === 'num' && t.u === '일'));
      if (mid.length) return null;
      const xs = os.map((o) => this.osc(E.filter((t) => t === o || t.k !== 'osc'), o, use)); if (xs.some((x) => !x || x.op === '?')) return null;
      const ms = xs.map(mirrorOf);
      return grp(or ? 'or' : 'and', xs, xs.map((x) => x.d).join(or ? ' 또는 ' : ', '), or ? orBack(xs) : ms.every(Boolean) ? `(${ms.join(' or ')})` : null);
    }
    return this.osc(E, os[0] || null, use);
  }
  osc(E, o, use) {
    const M = E.filter(MEAN), prevS = this.subj && this.subj.t === 'osc' ? this.subj : null;
    if (M.some((t) => /^(?:ma|px|hi|lo|bb|band|line|sig|macd|vol|avg)$/.test(t.k))) return null;
    let nums = M.filter((t) => t.k === 'num' && !t.span), S;   // "3일 동안 RSI"의 3일은 지표의 기간이 아니다
    if (o) {
      const def = OSCS[o.i]; let args = (o.args || []).filter((x) => x > 0); const oi = M.indexOf(o), b = M[oi - 1], a = M[oi + 1];
      if (args.some((x) => !Number.isInteger(x))) return null;
      const later = M.slice(oi + 2).some((t) => (t.k === 'num' && /^(?:|선|%)$/.test(t.u)) || t.k === 'ob' || t.k === 'kd');
      if (!args.length && b && b.k === 'num' && b.u === '일' && !b.span) { args = [this.bars(b)]; use(b); const g = E[E.indexOf(b) + 1]; if (g && /^(?:동안|간)$/.test(g.x0)) this.note(`"${b.x0} ${g.x0}"은 ${def.name(args)}의 계산 기간으로 봤습니다. 그 기간 내내라는 뜻이면 "${b.x0} 연속"이라고 적어 주세요.`); nums = nums.filter((t) => t !== b); }
      else if (!args.length && a && a.k === 'num' && !a.span && (E[E.indexOf(a) + 1] || {}).v !== 'lo' && !a.range && a.only == null && a.v > 0 && a.v <= 5000 && Number.isInteger(a.v) && (a.u === '일' || (a.u === '' && later && (a.s === o.e || (E[E.indexOf(a) + 1] || {}).v === 'subj' || (M[oi + 2] && M[oi + 2].k === 'num'))))) { args = [a.v]; use(a); nums = nums.filter((t) => t !== a); }
      S = { t: 'osc', f: def.fn(args), name: def.name(args), lo: def.lo, hi: def.hi, zero: def.zero, dd: def.d ? def.d(args) : null, i: o.i };
    } else S = prevS;
    if (!S) return null;
    const ago = M.find((t) => t.k === 'ago'); if (ago) { const n = nums.length ? null : this.past(E, M, S.f, S.name, ago, [o], use); if (n) this.subj = { ...S, level: null }; return n; }
    const dirs = M.filter((t) => t.k === 'dir'), h = heading(dirs), get = (k) => M.find((t) => t.k === k), keep = (level) => { this.subj = { ...S, level, ln: !!S.ln || nums.some((t) => t.u === '선'), up: h ? h.d > 0 : null }; };
    if (dirs.length && !h) return null;
    const lv = (t) => (t.only != null ? t.only : t.v), R = (x, op, mir = null) => cmpN(S.f, String(x), op, S.name, String(x), { m: mir });
    if (nums.some((t) => !/^(?:|선|%)$/.test(t.u))) return null;
    const kds = M.filter((t) => t.k === 'kd'), gold = get('gold'), crs = get('crs');
    if (S.dd && !nums.length && (gold || crs || kds.length === 2 || (h && h.x && !h.mvOnly && (!S.level || o)) || (h && kds.length && kds[0].v === 'k' && kds.length > 1))) {
      let d = gold ? gold.d : h ? h.d : crs ? 1 : 0; if (!d || (gold && h && h.d !== gold.d)) return null;
      if (!gold && !h) this.note('"교차"의 방향을 말하지 않아 위로 올라서는 교차로 봤습니다.');
      // "D선이 K선을"은 D선이 주어, "D선을 K선이"는 K선이 주어다. "D선과 K선 골든크로스"처럼 나란히 적으면 늘 K선이 D선을 넘는 것이다
      if (kds.length === 2) { const ro = kds.map((t) => roleOf(E, t)), by = ro.some((x) => /^(?:la|lo)$/.test(x)) ? null : kds[ro.indexOf('subj')] || (gold ? null : kds[0]); if (by && by.v === 'd') d = -d; }
      use(o, gold, crs, ...dirs, ...kds); keep(S.level);
      return cmpN(S.f, S.dd, opOf(d, gold || crs || (h && h.x) ? 1 : 0), '스토캐스틱 %K', '%D');
    }
    if (kds.some((t) => t.v === 'd')) return null;
    use(o, ...kds);
    if (gold || crs) return null;
    if (nums.length) {
      if (nums.length === 1 && nums[0].range) { const [a, b] = nums[0].range; if (dirs.length) return null; use(nums[0], get('between')); keep(null); return grp('and', [R(a, '>'), R(b, '<')], `${S.name}: ${a}~${b} 사이`, null); }
      if (nums.length === 2) {
        // "30 < RSI < 70"
        const [a, b] = nums; if (!(o && dirs.length === 2 && dirs.every((t) => t.op) && M.indexOf(a) < M.indexOf(o) && M.indexOf(b) > M.indexOf(o) && dirs[0].d === dirs[1].d)) return null;
        const [x, y] = dirs[0].d < 0 ? [a.v, b.v] : [b.v, a.v]; use(a, b, ...dirs); keep(null); return grp('and', [R(x, '>'), R(y, '<')], `${S.name}: ${x}~${y} 사이`, null);
      }
      const t = nums[0], x = lv(t), ob = get('ob'), bo = get('bounce');
      if (t.u === '%' && h && h.mvOnly) return null;
      if (o && dirs.length === 1 && dirs[0].op && M.indexOf(t) < M.indexOf(o)) { use(t, dirs[0]); keep(x); return R(x, dirs[0].d > 0 ? '<' : '>'); }   // "30 > RSI"
      if (bo && (!h || (!h.x && h.d < 0))) { use(t, bo, get('touch'), ...dirs); keep(x); this.note(`"${x}에서 반등"은 ${x} 위로 다시 올라서는 봉으로 봤습니다.`); return R(x, 'cross'); }
      // "RSI가 70 이상 오르면"은 70 위로 오르는 것이지만 "10 이상 오르면"은 10만큼인지 10까지인지 알 수 없다
      if (h && !h.mvOnly && isMove(E, t) && h.d > 0 && x < (S.lo != null ? (S.lo + S.hi) / 2 : S.i === 3 ? 20 : 50)) { this.byNote(S.name, t); return null; }
      if (h && h.mvOnly && !E.some((e, i) => E[i - 1] === t && e.k === 'p' && /^(?:to|until|at|obj)$/.test(e.v))) return null;
      if (h) { if (ob && ob.d === h.d) use(ob); use(t, ...dirs); keep(x); return R(x, opOf(h.d, h.x)); }
      // "70을 찍으면": 과매수 쪽 값이면 그 위, 과매도 쪽 값이면 그 아래에 닿은 것이다
      const tc = get('touch'); if (tc && S.lo != null && M.every((e) => e === o || e === t || e === tc || e.k === 'kd' || (e.k === 'num' && e.u0))) { use(t, tc); keep(x); return R(x, 2 * x >= S.lo + S.hi ? '>' : '<'); }
      if (M.some((e) => !(e === o || e === t || e.k === 'kd' || (e.k === 'num' && e.u0)))) return null;
      use(t); keep(x); return { ...R(x, '>'), op: '?', lvl: x, name: S.name };                    // 방향을 말하지 않음: 사는 값과 파는 값이 다 있을 때만 나중에 정한다
    }
    const ob = get('ob'), esc = get('esc') || get('bounce') || get('back') || get('end') || (ob && h && h.brk ? dirs[0] : null);
    if (ob && S.lo != null) {
      const x = ob.d > 0 ? S.hi : S.lo, w = ob.d > 0 ? '과매수' : '과매도';
      if (esc) { use(ob, esc, ...dirs); keep(x); this.note(`"${w}에서 벗어남"은 ${S.name}${ob.d > 0 ? `이 ${x} 아래로 내려가는` : `이 ${x} 위로 올라서는`} 봉으로 봤습니다.`.replace(/\)이 /, ')가 ')); return { ...R(x, ob.d > 0 ? 'crossdown' : 'cross'), d: `${S.name}: ${w}에서 벗어나는 봉(${x})` }; }
      if (ob.enter) { use(ob); keep(x); return { ...R(x, ob.d > 0 ? 'cross' : 'crossdown'), d: `${S.name}: ${w}로 들어가는 봉(${x})` }; }
      if (dirs.length) return null;
      use(ob); keep(x); return cmpN(S.f, String(x), ob.d > 0 ? '>' : '<', '', '', { d: `${S.name}: ${w}(${x} ${ob.d > 0 ? '위' : '아래'})`, m: cmpS(ob.d > 0 ? '<' : '>', S.f, String(ob.d > 0 ? S.lo : S.hi)), md: `${S.name}: ${ob.d > 0 ? `${S.lo} 아래` : `${S.hi} 위`}` });
    }
    const sign = get('sign'); if (sign && S.zero) { use(sign, get('turn')); keep(0); return R(0, opOf(sign.d, get('turn') ? 1 : 0)); }
    const sl = get('slope') || get('trend') || get('inc') || (h && (h.mvOnly || (o && h.x && !h.brk && S.level == null)) ? h : null);
    if (sl && o) { use(get('slope'), get('trend'), get('inc'), ...dirs); keep(null); return cmpN(S.f, `ref(${S.f}, 1)`, sl.d > 0 ? '>' : '<', S.name, '앞 봉의 값', { m: null }); }
    if (!o && h && S.level != null && !(h.mvOnly && S === this.prior)) { use(...dirs); keep(S.level); return R(S.level, opOf(h.d, h.x)); }
    return null;
  }

  // 가격·이동평균·볼린저·고점·전일 값·VWAP·금액을 서로 견주는 말
  compare(E, M, use, inh = null) {
    const band = E.find((t) => t.k === 'band'), bp = band && band.args ? [band.args[0], band.args[1] || 2] : (!band && this.bb) || [20, 2];
    if (E.some((t) => t.k === 'bb') && !band && !this.bb) return null;      // 볼린저를 말한 뒤에는 "중심선 아래로"만 적어도 된다
    if (M.some((t) => /^(?:osc|macd|vol|st|candle|cost|profit)$/.test(t.k) || (t.k === 'dir' && /^[많적]/.test(t.x0)))) return null;   // 값이 많고 적을 수는 없다
    const ops = [], mine = []; let pricey = M.some((t) => t.k === 'px') || (inh && inh.t === 'px');
    const role = (t) => roleOf(E, t);
    for (let i = 0; i < E.length; i++) {
      const t = E[i], mi = M.indexOf(t), nx = M[mi + 1], pv = M[mi - 1];
      const add = (o, ...own) => { ops.push({ ...o, tok: t, role: role(own[own.length - 1] || t), own: own.length ? own : [t] }); };
      if (t.k === 'ma') { if (!t.n) { this.note('이동평균은 기간을 함께 적어 주세요. 예: 20일선'); return null; } const f = this.maF(t); if (!f) return null; add({ f, name: this.maName(t), kind: 'ma' }); }
      else if (t.k === 'line') { if (/VWAP/.test(t.name)) this.note(/m$|h$/.test(this.interval) ? 'VWAP(거래량 가중 평균 가격)은 날마다 장 시작부터 다시 쌓습니다.' : 'VWAP(거래량 가중 평균 가격)은 일봉 이상에서 받은 자료의 첫 봉부터 쌓은 값입니다. 기간을 바꾸면 값도 달라집니다.'); if (t.args) return null; add({ f: t.f, name: t.name, kind: 'line' }); }
      else if (t.k === 'bb') add({ f: t.b === 'u' ? `bbupper(${bp[0]}, ${bp[1]})` : t.b === 'l' ? `bblower(${bp[0]}, ${bp[1]})` : `bbmid(${bp[0]})`, name: `볼린저 ${{ u: '상단', l: '하단', m: '중심선' }[t.b]}`, kind: `bb${t.b}` });
      else if (t.k === 'ago') {
        if (t.n == null) return null;
        const apart = role(t) === 'than';                                                          // "전일 저가"는 전일의 저가지만 "전일보다 저가가"의 저가는 지금 봉의 것이다
        const hl = !apart && nx && /^(?:hi|lo)$/.test(nx.k) && !nx.nw && !nx.vague ? nx : null;                // "전일 고점"은 전일 고가다
        if (hl) { const up = hl.k === 'hi'; add({ f: `ref(${up ? 'high' : 'low'}, ${t.n})`, name: `${t.n === 1 ? '앞 봉' : `${t.n}봉 전`} ${up ? '고가' : '저가'}`, kind: 'prev', back: 0 }, t, hl); i = E.indexOf(hl); }
        else if (!apart && nx && nx.k === 'px') { add({ f: `ref(${nx.f}, ${t.n})`, name: `${t.n === 1 ? '앞 봉' : `${t.n}봉 전`} ${nx.name}`, kind: 'prev', back: nx.f === 'close' ? t.n : 0 }, t, nx); i = E.indexOf(nx); }
        else add({ f: `ref(close, ${t.n})`, name: `${t.n === 1 ? '앞 봉' : `${t.n}봉 전`} 종가`, kind: 'prev', back: t.n, imp: t.n });
      } else if (t.k === 'px' && !/^(?:high|low)$/.test(pv && pv.k === 'num' && DAYU.test(pv.u) ? t.f : '')) add({ f: t.f, name: t.name, kind: 'px' });
      else if (/^(?:hi|lo|px)$/.test(t.k)) {                                                       // "20일 고가"도 20일 고점이다
        const td = E.slice(0, i).reverse().find((x) => x.k !== 'p'); if (td && td.today && t.k !== 'px' && !t.nw && !t.vague) { td.used = 1; add(t.k === 'hi' ? { f: 'high', name: '그 봉의 고가', kind: 'px' } : { f: 'low', name: '그 봉의 저가', kind: 'px' }); continue; }   // "당일 고점"
        const hiK = t.k === 'hi' || t.f === 'high', w = hiK ? '고점' : '저점', day = pv && pv.k === 'num' && DAYU.test(pv.u) && !pv.range ? pv : null;
        if (!day && !t.nw && !t.vague && pv && pv.k === 'ago' && role(pv) === 'than') { add(hiK ? { f: 'high', name: '고가', kind: 'px' } : { f: 'low', name: '저가', kind: 'px' }); continue; }   // "어제보다 고점이 높으면"
        if (t.vague) { this.note(`"${t.x0}"${/점$/.test(t.x0) ? '은' : '는'} 며칠 동안의 ${w}인지 정해야 합니다. "20일 ${w}"처럼 기간을 적어 주세요.`); return null; }
        // 분봉으로 센 "52주 신고가"는 며칠치 고가일 뿐이라 말과 전혀 다른 규칙이 된다. 짧게 세어 넣지 않고 못 알아들은 말로 돌려준다
        const far = (word) => { const said = day ? `${word} ${t.x0}` : t.x0; this.note(`${this.ivName()}에는 ${word}치 봉이 들어 있지 않아 "${said}"${josa(said)} 식으로 바꾸지 않았습니다.${day ? '' : ` 기간을 말하지 않으면 ${word}로 봅니다.`} 일봉에서 쓰거나 "200봉 ${hiK ? '신고가' : '신저가'}"처럼 봉 개수로 적어 주세요.`); return null; };
        if (day && this.intraday() && /^(?:주|개월|년)$/.test(day.u)) return far(`${day.v}${day.u}`);
        let n = day ? this.bars(day) : null; if (day && n == null) return null;
        if (!day) {
          if (!t.nw && !M.some((x) => x.k === 'num' && x.u === '%')) { this.note(`"${t.x0}"${/점$/.test(t.x0) ? '은' : '는'} 며칠 동안의 ${w}인지 정해야 합니다. "20일 ${w}"처럼 기간을 적어 주세요.`); return null; }
          if (this.intraday()) return far('52주');
          n = this.bars({ v: 52, u: '주' }); this.note(`${t.nw ? '신고가·신저가' : w}의 기간을 말하지 않아 52주(${n}봉)로 봤습니다.`);
        }
        add({ kind: hiK ? 'hi' : 'lo', nw: t.nw, n, f: hiK ? `ref(highest(high, ${n}), 1)` : `ref(lowest(low, ${n}), 1)`, now: hiK ? `highest(high, ${n})` : `lowest(low, ${n})`, name: `${n}봉 ${hiK ? '최고가' : '최저가'}` }, ...(day ? [day, t] : [t]));
      } else if (t.k === 'num' && (t.u === '원' || ((t.u === '' || t.u === '선') && pricey)) && (t.v > 0)) add({ f: String(t.v), name: String(t.v), kind: 'lvl', range: t.range });
      if (t.today && E[i + 1] && E[i + 1].k === 'px') t.used = 1;
    }
    // "종가 기준 5일선이 …": 무엇으로 재는지만 말한 것
    for (const o of ops.slice()) if (o.role === 'std' && ops.length > 1) { mine.push(...o.own); ops.splice(ops.indexOf(o), 1); if (o.kind !== 'px') return null; if (o.f !== 'close') mine.pop(); }
    if (!ops.length) return null;
    const get = (k) => M.find((t) => t.k === k), taken = new Set([...ops.flatMap((o) => o.own), ...mine]);
    const nums = M.filter((t) => t.k === 'num' && !taken.has(t)), q = nums.filter((t) => t.u === '%'); if (q.length > 1 || (q[0] && q[0].range)) return null;
    // "20일선보다 1만원 높으면": 1만원은 견주는 값이 아니라 떨어진 폭이다
    const oi = ops.findIndex((o, i) => i && o.kind === 'lvl' && ops[i - 1].kind !== 'lvl' && /^(?:than|from)$/.test(ops[i - 1].role));
    const qt = q[0] || null, qk = qt || (oi > 0 ? ops[oi].tok : null), qn = qk ? M[M.indexOf(qk) + 1] : null, qual = qn && qn.k === 'dir' && BOUND.test(qn.x0) ? qn : null;
    const dirs = M.filter((t) => t.k === 'dir' && t !== qual), h = heading(dirs); if (dirs.length && !h) return null;
    const gold = get('gold'), crs = get('crs'), slope = get('slope') || get('trend'), touch = get('touch'), near = get('near'), bounce = get('bounce'), within = get('within'), start = get('start'), between = get('between'), opsym = dirs.filter((t) => t.op);
    const CL = { f: 'close', name: '종가', kind: 'px' };
    if (ops.some((o, i) => o.kind === 'lvl' && i !== oi && isMove(E, o.tok))) return null;                              // "20일선이 1000원 오르면"
    // "20일선이 5일 전보다 높으면": 무엇의 5일 전인지 말하지 않으면 종가가 아니라 그 선의 5일 전 값이다
    const past = (l, r) => (r.imp && l && (l.kind !== 'px' || /^(?:high|low)$/.test(l.f)) ? { ...r, f: REF(r.imp, l.f), name: r.imp === 1 ? '앞 봉의 값' : `${r.imp}봉 전 값`, back: 0 } : r);
    if (oi > 0) {
      const b = ops[oi - 1], v = ops[oi]; if (!h || qt || v.range || (qual && qual.d < 0) || touch || near || bounce || within || between || opsym.length) return null;
      ops.splice(oi - 1, 2, { f: `${b.now || b.f} ${h.d > 0 ? '+' : '-'} ${v.f}`, name: `${b.name}보다 ${v.f} ${h.d > 0 ? '높은' : '낮은'} 값`, kind: 'off', role: '', tok: b.tok, own: [...b.own, ...v.own] });
    }
    const fin = (n, L, R) => { if (!n) return null; use(ops.some((o) => /^bb/.test(o.kind)) ? band : null, ...ops.flatMap((o) => o.own), ...mine, qt, qual, ...dirs, start); if (R && /^bb/.test(R.kind)) this.bb = bp; if (L) this.lhs = L; if (R) this.subj = { t: 'pair', a: L, b: R, ma: L.kind === 'ma' && R.kind === 'ma', px: R.kind === 'lvl', bb: /^bb/.test(R.kind) ? bp : undefined, f: 'close' }; return n; };
    // 기호로 이은 사슬: "5일선 > 20일선 > 60일선", "종가 > 150"
    if (opsym.length && ops.length === opsym.length + 1 && dirs.length === opsym.length && !qt) {
      const seq = M.filter((t) => taken.has(t) || t.op).map((t) => (t.op ? 'o' : '')).join(''); if (seq.replace(/o+/g, (x) => x).length !== opsym.length) return null;
      const xs = opsym.map((t, i) => cmpN(ops[i].f, ops[i + 1].f, t.d > 0 ? '>' : '<', ops[i].name, ops[i + 1].name));
      return fin(xs.length === 1 ? xs[0] : grp('and', xs, xs.map((x) => x.d).join(', '), `(${xs.map(mirrorOf).join(' or ')})`), ops[0], ops[1]);
    }
    // 누가(L) 누구와(R)
    let L = null, R = ops.slice(), join = 'and';
    const si = ops.findIndex((o) => o.role === 'subj' && (o.kind !== 'lvl')), linked = (i) => i > 0 && /^(?:la|lo)$/.test(ops[i - 1].role);
    const mas = ops.filter((o) => o.kind === 'ma');
    let Ls = null;
    if (start) { const s = ops.find((o) => o.kind === 'px' && o.f === 'open'); L = { f: 'open', name: '시가', kind: 'px' }; R = ops.filter((o) => o !== s && !(o.kind === 'px' && o.role === 'subj')); }
    else if (ops.length === 1) {
      const o = ops[0];
      // "20일선이 오르면"은 이동평균의 기울기, "20일선이 무너지면"은 종가가 이탈하는 것
      if (o.kind === 'ma' && !qt && (slope || (h && !gold && !crs && ((h.mvOnly && o.role !== 'obj' && dirs.every((t) => !t.sharp) && !/^(?:than|to|until)$/.test(o.role)) || (o.role === 'subj' && dirs.every((t) => t.hard || t.mv) && dirs.every((t) => !/로$|향$/.test(t.x0))))))) { use(slope); const d = slope ? slope.d : h.d; this.lhs = o; return fin(cmpN(o.f, `ref(${o.f}, 1)`, d > 0 ? '>' : '<', o.name, '앞 봉의 값')); }
      if (o.kind === 'px' && (o.f === 'close' || o.role === 'subj' || (o.role === '' && (/^[도만]$/.test((E[E.indexOf(o.tok) + 1] || {}).x0) || dirs.some((t) => /^[높낮]/.test(t.x0)))))) return null;   // "저가도 높으면": 무엇보다 높은지 말하지 않았다
      if (o.role === 'than' && this.lhs && this.lhs.f !== o.f && !(o.imp && this.lhs.kind === 'px' && h && h.mvOnly)) L = this.lhs; else { L = CL; if (this.lhs && this.lhs.kind !== 'px' && o.kind === 'ma') this.note(`"${o.name}"은 종가와 견줬습니다.`); }
    } else if (si >= 0) {
      let j = si; while (linked(j)) j--;
      Ls = ops.slice(j, si + 1); R = ops.filter((o) => !Ls.includes(o));
      if (Ls.length > 1) {
        const rise = slope || (h && h.mvOnly && !qt ? h : null); if (!R.length && rise) { use(slope); const any = Ls.slice(0, -1).some((o) => o.role === 'lo'), xs = Ls.map((o) => cmpN(o.f, `ref(${o.f}, 1)`, rise.d > 0 ? '>' : '<', o.name, '앞 봉의 값')); return fin(any ? grp('or', xs, xs.map((x) => x.d).join(' 또는 '), xs.map(mirrorOf).join(' and ')) : grp('and', xs, xs.map((x) => x.d).join(', '), `(${xs.map(mirrorOf).join(' or ')})`)); }
        if (!R.length && Ls.length === 2 && (gold || crs)) { R = [Ls[1]]; Ls = [Ls[0]]; }
      } else if (Ls.length === 1 && !R.length) return null;
      if (Ls.length === 1) L = Ls[0];
    } else if (ops[0].kind === 'px' && !/^(?:than|obj)$/.test(ops[0].role)) { L = ops[0]; R = ops.slice(1); }
    else if (ops.length === 2 && ops[0].role === 'than') { L = ops[1]; R = [ops[0]]; }
    else if (ops.length === 2 && mas.length === 2 && slope) { use(slope); const xs = ops.map((o) => cmpN(o.f, `ref(${o.f}, 1)`, slope.d > 0 ? '>' : '<', o.name, '앞 봉의 값')); return fin(grp('and', xs, xs.map((x) => x.d).join(', '), `(${xs.map(mirrorOf).join(' or ')})`)); }
    else if (ops.length === 2 && mas.length === 2 && (gold || crs || !/^(?:la|lo)$/.test(ops[0].role)) && !between) { L = ops[0]; R = [ops[1]]; }
    else if (/^(?:la|lo)$/.test(ops[0].role) || between || mas.length === ops.length) L = CL;
    else return null;
    if (R.some((o) => o.role === 'subj' && o.kind !== 'lvl' && !Ls && ops.length > 1 && L !== CL) || !R.length) return null;
    if ((Ls && Ls.length > 1 ? Ls : R).slice(0, -1).some((o) => o.role === 'lo')) join = 'or';
    // "볼린저 하단이나 60일선에 닿으면", "20일 고점이나 60일 고점 대비 10% 하락하면": 값마다 따로 읽어 잇는다
    if (R.length > 1 && !(Ls && Ls.length > 1) && (qt || touch || near || bounce) && !within && !between && !gold && !crs) {
      const z = R[R.length - 1], xs = R.map((r) => { const X = E.flatMap((t) => (t === z.own[0] ? r.own : R.some((o) => o.own.includes(t)) ? [] : [t])); return this.compare(X, X.filter(MEAN), use, inh); }); if (xs.some((x) => !x)) return null;
      const ms = xs.map(mirrorOf); return grp(join, xs, xs.map((x) => x.d).join(join === 'or' ? ' 또는 ' : ', '), join === 'or' ? orBack(xs) : ms.every(Boolean) ? `(${ms.join(' or ')})` : null);
    }
    if (gold || crs) {
      if (R.length !== 1 || !L || qt || (L.f === 'close' && !ops.some((o) => o.f === 'close'))) { this.note('골든크로스·데드크로스는 두 이동평균의 기간을 함께 적어 주세요. 예: 5일선과 20일선 골든크로스'); return null; }
      const d = gold ? gold.d : h ? h.d : 1; if (h && h.d !== d) return null; if (!gold && !h) this.note('"교차"의 방향을 말하지 않아 위로 올라서는 교차로 봤습니다.');
      use(gold, crs); const [l, r] = pairUp(L, R[0]); return fin(cmpN(l.f, r.f, opOf(d, 1), l.name, r.name), l, r);
    }
    if (between) {
      if (dirs.length || qt || !L) return null;
      if (R.length === 1 && R[0].range) { const [a, b] = R[0].range; use(between); return fin(grp('and', [cmpN(L.f, String(a), '>', '', ''), cmpN(L.f, String(b), '<', '', '')], `${L.name}: ${a}~${b} 사이`, null), L); }
      if (R.length !== 2) return null; use(between); const lo = R.find((o) => o.kind === 'bbl'), hi = R.find((o) => o.kind === 'bbu');
      const a = lo && hi ? lo.f : `min(${R[0].f}, ${R[1].f})`, b = lo && hi ? hi.f : `max(${R[0].f}, ${R[1].f})`;
      return fin(grp('and', [cmpN(L.f, a, '>', '', ''), cmpN(L.f, b, '<', '', '')], `${L.name}: ${R[0].name}과 ${R[1].name} 사이`, null), L);
    }
    if (band && within && R.length === 1 && !qt) return null;
    if (R.some((o) => o.range)) { if (R.length > 1 || !L || dirs.length || qt) return null; const [a, b] = R[0].range; return fin(grp('and', [cmpN(L.f, String(a), '>', '', ''), cmpN(L.f, String(b), '<', '', '')], `${L.name}: ${a}~${b} 사이`, null), L); }
    if (touch || near || bounce || (h && h.mvOnly && R[0].role === 'until') || (h && R[0].role === 'until')) {
      if (R.length > 1 || !L || (qt && !near) || !(L.f === 'close' || (/^(?:low|high)$/.test(L.f) && !near && !bounce)) || (/^(?:hi|lo)$/.test(R[0].kind) && !((near && !qt) || touch || (bounce && R[0].kind === 'lo'))) || (near && qt && Math.abs(qt.v) >= 50)) return null;
      const r = R[0];
      if (near && /^(?:hi|lo)$/.test(r.kind)) { if (touch || bounce || dirs.length) return null; use(near); const up = r.kind === 'hi'; this.note(`"근처"는 ${r.name}에서 1% 안으로 봤습니다.`); return fin(cmpN(L.f, `${up ? 0.99 : 1.01} * ${r.now}`, up ? '>' : '<', L.name, `${r.name}에서 1% 떨어진 값`), L); }
      if (near || (within && qt)) { const x = qt ? Math.abs(qt.v) : 1; const to = E[E.indexOf(near) + 1]; if (touch || bounce || (dirs.length && !(near && to && /^(?:until|to|at)$/.test(to.v) && dirs.every((t) => t.hard || t.mv)))) return null; use(near); if (!qt) this.note(`"근처"는 ${r.name}에서 위아래 1% 안으로 봤습니다.`); return fin(raw(`abs(close / ${r.f} - 1) <= ${num6(x / 100)}`, `종가가 ${r.name}에서 ${x}% 안`), L, r); }
      if (bounce) { use(...M.filter((t) => t.k === 'bounce'), touch); this.note(`"반등·지지"는 저가가 ${r.name}까지 내려왔다가 종가가 그 위에서 끝난 봉으로 봤습니다.`); return fin(grp('and', [cmpN('low', r.f, '<=', '', ''), cmpN('close', r.f, '>', '', '')], `${r.name}에서 반등(저가는 그 아래, 종가는 그 위)`, `close < ${r.f}`), L, r); }
      if (/^(?:hi|lo)$/.test(r.kind)) { if (L.f !== 'close') return null; const up = r.kind === 'hi'; use(touch); return fin(cmpN(up ? 'high' : 'low', r.f, up ? '>=' : '<=', '', '', { d: `${up ? '고가' : '저가'}가 앞선 ${r.n}봉의 가장 ${up ? '높은' : '낮은'} 값에 닿음`, m: null }), L, r); }
      use(touch); if (L.f !== 'close') return fin(cmpN(L.f, r.f, L.f === 'low' ? '<=' : '>=', '', '', { d: `${L.name}가 ${r.name}에 닿음`, m: null }), L, r);
      // 볼린저 하단은 저가가 거기까지 내려온 것이다(봉 전체가 하단 아래에 있는 날도 넣는다). 상단은 고가가 거기까지 오른 것이다
      if (/^bb[ul]$/.test(r.kind)) { const up = r.kind === 'bbu'; return fin(cmpN(up ? 'high' : 'low', r.f, up ? '>=' : '<=', '', '', { d: `${up ? '고가' : '저가'}가 ${r.name}에 닿음`, m: null }), L, r); }
      this.note(`"터치"는 그 봉의 저가와 고가 사이에 ${r.name}${/[가-힣]$/.test(r.name) ? ((r.name.charCodeAt(r.name.length - 1) - 0xac00) % 28 ? '이' : '가') : ' 값이'} 들어온 것으로 봤습니다.`);
      return fin(grp('and', [cmpN('low', r.f, '<=', '', ''), cmpN('high', r.f, '>=', '', '')], `${r.name}에 닿음(저가와 고가 사이)`, null), L, r);
    }
    if (Ls && Ls.length > 1 && (qt || R.length > 1)) return null;
    if (qt) {
      if (R.length > 1) return null;
      // "저점 대비 80% 위"는 80% 오른 값이고, "20일선 대비 95% 아래"는 5%인지 95%인지 알 수 없다
      const sh = shareOf(E, qt, R[0].role);
      if (sh === 'vague' && !within && (h || qual) && !(R[0].kind === 'lo' && (h || qual).d > 0)) { this.note(`"${R[0].name} 대비 ${qt.v}%"가 ${R[0].name}의 ${qt.v}% 값인지 ${qt.v}% 떨어진 값인지 알 수 없습니다. "${R[0].name}의 ${qt.v}% 아래"나 "${R[0].name}보다 5% 낮으면"처럼 적어 주세요.`); return null; }
      if (sh === 'share') {
        const r = R[0], d = h ? h.d : qual ? qual.d : 0; if (!d || within) return null;
        return fin(cmpN(L.f, `${num6(qt.v / 100)} * ${r.now || r.f}`, opOf(d, h && h.brk), L.name, `${r.name}의 ${qt.v}% 값`), L, r);
      }
      const r = past(L, R[0]), x = Math.abs(qt.v), base = r.now || r.f, K = (d) => `${num6(1 + (d * x) / 100)} * ${base}`, gapw = get('gapw');
      if (within) {
        if (dirs.length > 1 || x >= 100) return null; use(within, gapw);
        if (r.kind === 'hi' && (!h || h.d < 0)) return fin(cmpN(L.f, K(-1), '>', L.name, `${r.name}보다 ${x}% 낮은 값`), L);
        if (r.kind === 'lo' && (!h || h.d > 0)) return fin(cmpN(L.f, K(1), '<', L.name, `${r.name}보다 ${x}% 높은 값`), L);
        if (h) return h.d > 0 ? fin(grp('and', [cmpN(L.f, base, '>', '', ''), cmpN(L.f, K(1), '<', '', '')], `${L.name}: ${r.name}보다 0~${x}% 높음`, null), L, r) : fin(grp('and', [cmpN(L.f, base, '<', '', ''), cmpN(L.f, K(-1), '>', '', '')], `${L.name}: ${r.name}보다 0~${x}% 낮음`, null), L, r);
        return fin(raw(`abs(${L.f} / ${r.f} - 1) <= ${num6(x / 100)}`, `${L.name}: ${r.name}에서 ${x}% 안`), L, r);
      }
      let d = h ? h.d : qt.v < 0 ? -1 : qual && !gapw ? 1 : 0; if (!d) return null;
      const cap = qual && qual.d < 0 && !(qt.v < 0); if (cap && !h) return null;                                             // "5% 이하로 높으면"
      if (r.back && r.kind === 'prev' && L.f === 'close' && !(h && h.brk)) return fin(this.pctNode(r.back, d, [qt], [qual]), L);
      if (d < 0 && x >= 100) return null;
      if (cap) return fin(grp('and', [cmpN(L.f, base, d > 0 ? '>' : '<', '', ''), cmpN(L.f, K(d), d > 0 ? '<' : '>', '', '')], `${L.name}: ${r.name}보다 0~${x}% ${d > 0 ? '높음' : '낮음'}`, null), L, r);
      if (/^(?:hi|lo)$/.test(r.kind) && (r.kind === 'hi') === (d > 0) && !(h && h.brk) && !dirs.some((t) => t.mv || !t.x)) return null;
      use(gapw);
      return fin(cmpN(L.f, K(d), opOf(d, h && h.brk), L.name, `${r.name}보다 ${x}% ${d > 0 ? '높은' : '낮은'} 값`), L, r);
    }
    if (within || get('gapw')) return null;
    const onlyNew = dirs.length && dirs.every((t) => (t.x && !t.hard && !t.mv) || /^넘/.test(t.x0));
    const back = get('back'), renew = get('renew');
    const cmp1 = (l, r0) => {
      const r = past(l, r0);
      const k = r.kind; let d = h ? h.d : 0, x = h ? h.x : 0;
      if (back) { if (k === 'bbl') { d = 1; x = 1; } else if (k === 'bbu') { d = -1; x = 1; } else return null; use(back); }
      if (k === 'hi' || k === 'lo') {
        const half = Math.max(5, Math.round(r.n / 2)), dd = k === 'hi' ? 1 : -1; if (!d || renew || (r.nw && onlyNew)) d = dd; use(renew);
        return d === dd ? cmpN(l.f, r.f, d > 0 ? '>' : '<', '', '', { d: d > 0 ? `${l.name}가 앞선 ${r.n}봉의 가장 높은 값을 넘음` : `${l.name}가 앞선 ${r.n}봉의 가장 낮은 값 아래`, m: d > 0 ? `close < ref(lowest(low, ${half}), 1)` : `close > ref(highest(high, ${half}), 1)`, md: d > 0 ? `종가가 앞선 ${half}봉의 가장 낮은 값 아래` : `종가가 앞선 ${half}봉의 가장 높은 값 위` })
          : cmpN(l.f, r.f, d > 0 ? '>' : '<', l.name, `앞선 ${r.n}봉의 가장 ${k === 'hi' ? '높은' : '낮은'} 값`);
      }
      if (/^bb/.test(k)) {
        const mid = `bbmid(${bp[0]})`;
        if (k === 'bbm') { if (!d) { d = 1; this.note('볼린저 중심선의 방향을 말하지 않아 중심선 위로 봤습니다.'); } return cmpN(l.f, r.f, opOf(d, x), l.name, r.name); }
        const dd = k === 'bbl' ? -1 : 1; if (!d) d = dd;
        if (d === dd) return cmpN(l.f, r.f, d > 0 ? '>' : '<', l.name, r.name, { m: cmpS(d > 0 ? '<' : '>', 'close', mid), md: `종가가 볼린저 중심선 ${d > 0 ? '아래' : '위'}` });
        return cmpN(l.f, r.f, opOf(d, x), l.name, r.name, x ? { m: cmpS(d > 0 ? '>' : '<', 'close', mid), md: `종가가 볼린저 중심선 ${d > 0 ? '위' : '아래'}` } : {});
      }
      if (!d && k === 'lvl' && R.length === 1 && !(Ls && Ls.length > 1) && M.length === ops.flatMap((o) => o.own).length) return { ...cmpN(l.f, r.f, '>', '', ''), op: '?', lvl: +r.f, name: l.name, m: undefined };
      if (!d) return null;
      if (k === 'prev' || k === 'off') return cmpN(l.f, r.f, d > 0 ? '>' : '<', l.name, r.name, k === 'off' ? {} : { m: null });
      if (l.f === 'close' && r.f === (d > 0 ? 'high' : 'low')) { this.note(`종가가 그 봉의 ${r.name}를 넘어설 수는 없습니다. "전일 ${r.name}"나 "20일 ${r.name}"처럼 적어 주세요.`); return null; }
      if (k === 'px') return cmpN(l.f, r.f, d > 0 ? '>' : '<', l.name, r.name);
      return cmpN(l.f, r.f, opOf(d, x), l.name, r.name);
    };
    const pairs = Ls && Ls.length > 1 ? Ls.map((l) => [l, R[0]]) : R.map((r) => [L, r]);
    const xs = pairs.map(([l, r]) => cmp1(l, r)); if (xs.some((x) => !x)) return null;
    if (xs.length === 1) return fin(xs[0], pairs[0][0], pairs[0][1]);
    const ms = xs.map(mirrorOf), dsc = `${pairs.map(([l, r]) => (Ls && Ls.length > 1 ? l.name : r.name)).join(join === 'or' ? ' 또는 ' : ', ')}`, mir = join === 'or' ? orBack(xs) : ms.every(Boolean) ? `(${ms.join(' or ')})` : null;
    const text = Ls && Ls.length > 1 ? `${dsc}: ${join === 'or' ? '하나라도' : '모두'} ${R[0].name} ${upOp(xs[0].op) ? '위' : '아래'}` : `${L.name}: ${dsc} ${h && h.d > 0 ? '위' : '아래'}${h && h.x ? (h.d > 0 ? '로 올라서는 봉' : '로 내려가는 봉') : ''}`;
    if (join === 'and' && xs.every((x) => /^cross/.test(x.op))) {
      // 같은 봉에 두 선을 한꺼번에 넘는 일은 드물다. 모두 넘어가 있고 그 봉에 적어도 하나를 넘은 것으로 본다
      const s = xs.map((x) => ({ ...x, op: x.op === 'cross' ? '>' : '<', m: undefined }));
      this.note('여러 선의 돌파·이탈은 "모두 넘어가 있고, 그 봉에서 적어도 하나를 넘은 때"로 봤습니다.');
      return fin(grp('and', [...s, grp('or', xs, '', null)], text, `(${s.map(mirrorOf).join(' or ')})`), L || Ls[0], R[R.length - 1]);
    }
    return fin(grp(join, xs, text, mir), L || Ls[0], R[R.length - 1]);
  }

  // 대상 없이 "70 위로 올라가면", "하향 돌파하면"처럼 앞 조건을 이어받는 말
  inherit(E, M, use) {
    const S = this.subj, gold = M.find((t) => t.k === 'gold');
    if (M.some((t) => t.k === 'opp')) { if (!this.last || M.length > 1) return null; use(...M); return raw(this.last.f, this.last.d || '앞 조건의 반대', null); }
    if (M.some((t) => t.k === 'num' && t.u === '원')) return this.compare(E, M, use, S);
    const bad = (t) => t.k === 'num' && !/^(?:|선|%)$/.test(t.u);
    if (S && S.t === 'vol' && !(gold && M.length === 1)) { if (!M.some((t) => t.k === 'num' && t.u === '배')) return null; const v = { ...S.v }; return this.volume(E, [v, ...M, ...(S.base.f.startsWith('ref') ? [{ k: 'ago', n: 1 }] : [{ k: 'avg' }, { k: 'num', v: +(/(\d+)\)$/.exec(S.base.f) || [0, 20])[1], u: '일', x0: '봉' }])], v, use); }
    if (M.some(bad)) return null;
    if (gold && !(S && (/^(?:macd)$/.test(S.t) || (S.t === 'osc' && S.dd) || (S.t === 'pair' && S.ma)))) {
      if (M.length > 1) return null; use(gold);
      const a = { f: 'sma(close, 20)', name: this.maDays(20), kind: 'ma' }, b = { f: 'sma(close, 60)', name: this.maDays(60), kind: 'ma' }; this.subj = { t: 'pair', a, b, ma: 1 };
      this.note(`골든크로스·데드크로스의 기간을 말하지 않아 ${a.name}과 ${b.name}으로 봤습니다.`);
      return cmpN(a.f, b.f, opOf(gold.d, 1), a.name, b.name);
    }
    if (!S || (this.moves && M.every((t) => t.k === 'dir'))) return null;                          // "하루에 5% 내렸다가 올라오면"의 올라오면은 그 앞에서 말한 RSI가 아니다
    if (S.t === 'osc') return this.osc(E, null, use);
    if (S.t === 'macd' || S.t === 'hist') {
      // "MACD가 0 위면 사고 아래로 내려가면 판다"는 0선을 이어받고, 골든·데드크로스나 시그널을 말하면 시그널로 돌아간다
      const plain = M.every((t) => t.k === 'dir');
      if (S.t === 'macd' && S.zero && plain) { const h = heading(M); if (!h) return null; use(...M); return cmpN(`macd${S.mArgs}`, '0', opOf(h.d, h.x), 'MACD', '0'); }
      return this.macd(E, M, use, S);
    }
    if (S.t === 'st') return this.superT(M, use);
    if (S.t === 'pair') {
      const nums = M.filter((t) => t.k === 'num');
      if (nums.length) return S.px && nums.every((t) => t.u !== '%') ? this.compare(E, M, use, { t: 'px' }) : null;
      if (M.length === 1 && M[0].k === 'back') { const d = S.b.kind === 'bbu' ? -1 : 1; use(M[0]); return cmpN(S.a.f, S.b.f, opOf(d, 1), S.a.name, S.b.name, S.bb ? { m: cmpS(d > 0 ? '>' : '<', 'close', `bbmid(${S.bb[0]})`), md: `종가가 볼린저 중심선 ${d > 0 ? '위' : '아래'}` } : {}); }
      const dirs = M.filter((t) => t.k === 'dir'), h = heading(dirs), bo = M.find((t) => t.k === 'bounce' || t.k === 'touch');
      if (bo && M.length === 1 && S.a.f === 'close' && S.b.tok) return this.compare([S.b.tok, bo], [S.b.tok, bo], use);
      const d = gold ? gold.d : h ? h.d : 0; if (!d || (gold && h && h.d !== d) || M.some((t) => t !== gold && t.k !== 'dir')) return null;
      use(...M); const state = /^(?:prev|px|hi|lo)$/.test(S.b.kind);
      return cmpN(S.a.f, S.b.f, opOf(d, !state && (gold || h.x) ? 1 : 0), S.a.name, S.b.name);
    }
    return null;
  }
}

// ---------------------------------------------------------------- 5) 구간을 또는/그리고 로 자르고 합치기
const listKind = (t) => (t ? (t.k === 'ma' ? 'ma' : t.k === 'osc' ? 'osc' : t.k === 'wd' ? 'wd' : '') : '');
const isPred = (t) => DONE.test(t.k);
const MVONLY = (t) => t.k === 'dir' && t.mv && !t.hard;
// [{ join, toks }] 의 배열들(또는 단위)
function split(toks) {
  const ors = [[]]; let cur = [], join = '', day = 0;
  const push = () => { if (cur.some(MEAN) || cur.some((t) => t.k === 'after')) ors[ors.length - 1].push({ join, toks: cur, day }); cur = []; };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], L = cur.filter(MEAN), lastM = L[L.length - 1], done = L.some(isPred);
    const tail = []; for (let j = i + 1; j < toks.length && !(toks[j].k === 'conn' && !(tail.length === 0)); j++) tail.push(toks[j]);
    const T = tail.filter(MEAN), more = toks.slice(i + 1).some((x) => MEAN(x) || x.k === 'after');
    let j = t.k === 'conn' ? t.j : t.v === 'from' && done ? 'from' : t.k === 'after' && done && !(lastM.k === 'num') && more ? 'then' : '';
    if (t.k === 'p' && t.x0 === '/' && done) j = 'and';
    if (j === 'when' && /때|경우/.test(t.x0) && T.length && T.every(MVONLY) && lastM.k === 'dir' && !lastM.x && !lastM.mv) j = 'and';   // "20일선 위일 때 하락하면"은 20일선을 넘어 내려가는 것이 아니라 그 봉이 내린 것이다
    if (!j || (!cur.some(MEAN) && !cur.some((x) => x.k === 'after'))) { if (t.k !== 'conn') cur.push(t); continue; }
    if (!more) { cur.push({ ...t, k: 'fill' }); continue; }
    // "20일선, 60일선 위", "RSI 또는 스토캐스틱이 과매도": 아직 서술이 없으면 같은 종류끼리의 목록이다
    if (/^(?:and|or|comma)$/.test(j) && !done && lastM && listKind(lastM) && T[0] && (listKind(T[0]) === listKind(lastM))) { cur.push({ ...t, k: 'p', v: j === 'or' ? 'lo' : 'la' }); continue; }
    if (lastM && lastM.k === 'wd' && T[0] && T[0].k === 'wd') { cur.push({ ...t, k: 'p', v: 'lo' }); continue; }
    const dirsOnly = T.length > 0 && T.every((x) => /^(?:dir|neg)$/.test(x.k));
    if (j === 'and' && dirsOnly && /(?:고|며)$/.test(t.x0) && lastM && (lastM.k === 'dir') && !T.every((x) => x.k === 'dir' && x.d !== lastM.d && !lastM.x) && !(!lastM.x && !lastM.mv && T.every(MVONLY))) { cur.push({ ...t, k: 'fill' }); continue; }   // "뚫고 내려가면", "넘고 있지 않으면"
    if (j === 'and' && lastM && T.length && (T.every((x) => x.k === 'neg') || (/^(?:touch|bounce)$/.test(lastM.k) && T.every((x) => x.k === 'bounce')))) { cur.push({ ...t, k: 'fill' }); continue; }
    if (j === 'from' && T.length && T.every((x) => /^(?:esc|bounce|back|touch|neg|end)$/.test(x.k))) { cur.push(t); continue; }                         // "과매도에서 벗어나면"
    if (j === 'from' && lastM && lastM.k === 'ob') { if (!T.length || T.every((x) => x.k === 'dir')) { cur.push(t); continue; } }
    push(); join = j; day = t.day || (t.j === 'when' && /때|경우/.test(t.x0)) ? 1 : 0; if (j === 'or') { ors.push([]); join = ''; }
  }
  push();
  return ors.filter((o) => o.length);
}

const isNumS = (x) => /^-?\d+(?:\.\d+)?$/.test(x);
const upOp = (op) => /^(?:cross|>|>=)$/.test(op);
// 그리고로 묶인 조건들을 살핀다: 같은 조건은 하나로, "아래에서 위로"는 넘어가는 봉 하나로, 함께 참일 수 없으면 또는 으로 바꾸고 알린다
function settle(list, R) {
  let xs = []; const seen = new Set();
  for (const n of list) { const f = n.op === '?' ? `?${n.lvl}` : str(n); if (!seen.has(f)) { seen.add(f); xs.push(n); } }
  // "3일 연속 음봉 뒤 양봉": 같은 봉에서 음봉이면서 양봉일 수는 없다. 연속은 바로 앞 봉까지로 본다
  xs = xs.map((x, i) => {
    if (x.t !== 'and' || !/연속/.test(x.d) || !xs.slice(i + 1).some((y) => y.t === 'cmp' && x.xs.some((z) => z.t === 'cmp' && z.a === y.a && z.b === y.b && upOp(z.op) !== upOp(y.op)))) return x;
    const z = shift(x, 1); if (!z) return x;
    R.note(`"${x.d}" 다음에 반대 조건이 와서, 연속은 바로 앞 봉까지이고 뒤의 조건은 그 봉인 것으로 봤습니다.`); return { ...z, d: `앞 봉까지 ${x.d}`, m: null, md: undefined, at: x.at, src: x.src };
  });
  xs = xs.filter((n) => n.ex || !(n.t === 'cmp' && /^[<>]=?$/.test(n.op) && xs.some((o) => o !== n && o.t === 'cmp' && /^cross/.test(o.op) && o.a === n.a && o.b === n.b && (upOp(o.op) !== upOp(n.op)))));
  const clash = (a, b) => a.t === 'cmp' && b.t === 'cmp' && a.op !== '?' && b.op !== '?' && a.a === b.a && upOp(a.op) !== upOp(b.op) && (a.b === b.b ? true : isNumS(a.b) && isNumS(b.b) && (upOp(a.op) ? +a.b >= +b.b : +b.b >= +a.b));
  for (const x of xs) for (const y of xs) if (x.t === 'cmp' && y.t === 'cmp' && /^cross/.test(x.op) && x.op === y.op && x.a === y.a && isNumS(x.b) && isNumS(y.b) && +x.b < +y.b) R.note(`기준 두 개(${x.b}, ${y.b})를 같은 봉에서 한꺼번에 넘을 때만 참이라 거의 나오지 않습니다. 둘 가운데 하나만 적어 주세요.`);
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) if (clash(xs[i], xs[j])) {
    if (xs[i].ex || xs[j].ex) { R.note(`"${xs[i].d}", "${xs[j].d}" 두 조건은 함께 참일 수 없어 신호가 나오지 않습니다. 빼려는 조건을 확인해 주세요.`); continue; }   // 빼려던 날에 사게 만들지 않는다
    R.note(`"${xs[i].d}", "${xs[j].d}" 두 조건은 함께 참일 수 없어 "또는"으로 이었습니다.`);
    const g = grp('or', [xs[i], xs[j]], `${xs[i].d} 또는 ${xs[j].d}`, null); g.at = xs[i].at; xs.splice(j, 1); xs.splice(i, 1, g); return settle(xs, R);
  }
  return xs;
}
// "(A 또는 B) 그리고 C": 괄호 안을 먼저 읽어 조건 하나로 묶는다. 괄호 안에 또는 이 없으면 묶으나 마나 같다
function fold(toks, R) {
  for (let i = toks.length - 1; i >= 0; i--) if (toks[i].x0 === '(') {   // 안쪽 괄호부터
    const j = toks.findIndex((t, k) => k > i && t.x0 === ')'), In = toks.slice(i + 1, j);
    if (j < 0 || !(toks[i].all || In.some((t) => t.j === 'or')) || !(toks.slice(0, i).some(MEAN) || toks.slice(j + 1).some(MEAN))) continue;
    const ors = readSegment(In, R, null).map((o) => (o.nodes.length > 1 ? grp('and', o.nodes, o.nodes.map((n) => n.d).join(', '), null) : o.nodes[0]));
    const g = ors.length ? [{ k: 'grp', s: toks[i].s, e: toks[j].e, x0: '', n: ors.length > 1 ? grp('or', ors, ors.map((n) => n.d).join(' 또는 '), null) : ors[0] }] : [];
    toks = [...toks.slice(0, i), ...g, ...toks.slice(j + 1)];
  }
  return toks;
}
// "하루에 5% 오르거나 3% 내리면", "20일선보다 5% 높거나 3% 낮으면": 뒤의 "3%"도 앞에 적은 기간이나 기준에서 잰 것이다. 앞말을 베껴 붙인다(carried)
const REFK = (t) => /^(?:ago|ma|hi|lo|bb|band|line|cost)$/.test(t.k) || (t.k === 'num' && DAYU.test(t.u)) || (t.k === 'px' && t.f !== 'close');
function carry(ors) {
  let ref = null, whole = null; const copy = (ts) => ts.map((t) => ({ ...t, carried: 1 }));
  // "전일보다 고가가 높고 저가도 높으면": 저가도 전일보다 높은 것이다
  let pv = null; for (const cl of ors) for (const c of cl) {
    const M = c.toks.filter(MEAN), ai = c.toks.findIndex((t, i) => t.k === 'ago' && t.n && c.toks[i + 1] && c.toks[i + 1].v === 'than');
    if (ai >= 0) pv = M.some((t) => t.k === 'px') ? c.toks.slice(ai, ai + 2) : null;
    else if (pv && M.length > 1 && M[0].k === 'px' && M.slice(1).every((t) => t.k === 'dir' && !t.op && !t.x) && !c.toks.some((t) => /^(?:than|obj|from|of)$/.test(t.v))) c.toks = [...copy(pv), ...c.toks];
    else if (M.length) pv = null;
  }
  ors.forEach((cl, oi) => cl.forEach((c) => {
    const M = c.toks.filter(MEAN), q = M.filter((t) => t.k === 'num' && t.u === '%'), join = c.join || (oi ? 'or' : ''); if (!M.length) return;
    // "20일선보다 5% 이상 높거나 낮으면", "5% 오르거나 내리면": 뒤의 말도 같은 5%다
    if (!q.length && whole && join === 'or' && M.length === 1 && M[0].k === 'dir' && !M[0].hard && M[0].d === -whole.d && !!M[0].mv === whole.mv) { c.toks = [...copy(whole.ts), ...c.toks]; return; }
    const pre = c.toks.slice(0, c.toks.indexOf(q[0])), own = pre.filter(MEAN), post = M.slice(M.indexOf(q[0]) + 1), dirs = post.filter((t) => t.k === 'dir'), last = dirs[dirs.length - 1], today = pre.some((t) => t.today);
    if (q.length !== 1 || q[0].range || !last || !post.every((t) => t.k === 'dir' || t.k === 'neg')) { ref = whole = null; return; }
    const mv = dirs.some((t) => t.mv), K = own.filter(REFK), away = K.some((t) => t.k === 'hi' || t.k === 'lo');
    if (own.length || today) ref = (K.length || today) && own.every((t) => REFK(t) || t.k === 'px' || t.k === 'chg') ? { pre, mv, day: today || K.some((t) => t.k === 'num' || t.k === 'ago'), d: last.d, away } : null;
    else if (ref && (ref.mv === mv || ref.day) && !(ref.away && last.d !== ref.d) && (/^(?:or|comma)$/.test(join) || (join === 'and' && last.d === ref.d))) c.toks = [...copy(ref.pre), ...c.toks];
    whole = away || post.some((t) => t.k === 'neg') ? null : { ts: [...pre, q[0], ...(post[0].k === 'dir' && BOUND.test(post[0].x0) && post.length > 1 ? [post[0]] : [])], d: last.d, mv };
  }));
  return ors;
}
// 구간 하나 → [{ nodes, comma }] (또는 로 잇는다). special 이 있으면 산 값에 견준 말·기한을 먼저 설정으로 돌린다
function readSegment(toks, R, special) {
  const out = []; R.lhs = null; R.prior = R.subj; toks = fold(toks, R);   // prior: 앞 구간(사는 말)에서 말하던 대상. "RSI 30 아래면 사고 오르면 판다"의 오르면은 RSI가 아니다
  for (const cl of carry(split(toks))) {
    let list = [], comma = false, from = 0;
    const set = cl.map((c) => (special ? special.match(c.toks) : null));
    cl.forEach((c, i) => {
      const seqd = /^(?:seq|then|from|when)$/.test(c.join);
      if (set[i]) {
        // 설정은 다른 조건과 "또는"으로만 함께 쓸 수 있다. 쉼표는 따로 적은 것으로 본다
        const alone = cl.length === 1 || cl.every((o, j) => j === i || set[j] ? (j === 0 || o.join === 'comma') : (j === 0 || o.join === 'comma') && (cl[i].join === 'comma' || i === 0));
        if (alone) { special.put(set[i], c.toks); return; }
        if (set[i].soft) { const n = R.conds(c.toks); if (n.length) { R.note('산 값과 견준 손절·익절은 다른 조건과 "그리고"로 묶을 수 없습니다. 여기서는 등락률을 한 봉 동안의 움직임으로 봤습니다.'); if (list.length && c.join === 'comma') comma = true; list.push(...n); return; } }
        R.note('손절·익절·추적 손절·보유 기간은 다른 조건과 "그리고"로 묶을 수 없습니다. "또는"으로 잇거나 따로 적어 주세요.'); R.miss(c.toks.filter(MEAN)); return;
      }
      const M = c.toks.filter(MEAN), prev = list[list.length - 1];
      if (seqd && prev && prev.t === 'cmp' && M.length && M.every((t) => t.k === 'dir') && !prev.old && !(c.join !== 'seq' && c.toks.some((t) => t.today) && M.every((t) => t.mv)) && !/^ref\(/.test(prev.b) && !/^(?:ref\()?pct/.test(prev.a)) {
        // "20일선 아래에(서) 있다가 위로 올라오면": 앞말의 값을 그대로 이어받아 넘어가는 봉으로
        const h = heading(M), up = upOp(prev.op);
        if (h && (h.d > 0) !== up) { list[list.length - 1] = { ...prev, op: opOf(h.d, 1), d: `${prev.d.replace(/ (?:위|아래|위로 올라서는 봉|아래로 내려가는 봉)$/, '')} ${h.d > 0 ? '위로 올라서는 봉' : '아래로 내려가는 봉'}`, m: isNumS(prev.b) && prev.m === null ? null : undefined }; list[list.length - 1].md = undefined; R.last = { f: mirrorOf(list[list.length - 1]) }; if (!R.last.f) R.last = null; return; }
      }
      // "20일선 위에 있고 하락하면": 뒤의 "하락"은 20일선을 넘어 내려가는 것이 아니라 그 봉의 움직임이다. 앞에서 말한 것이 지표면 그 지표의 움직임으로 본다
      const beside = /^(?:and|comma)$/.test(c.join) && prev && !prev.old && !/^cross/.test(prev.op || '') && M.length && M.every(MVONLY) && heading(M) && !c.toks.some((t) => t.today) ? heading(M) : null;
      const own0 = beside && prev.t === 'cmp' && /^(?:[es]ma\(close|rsi|stoch|cci|adx|mfi|willr|macd)/.test(prev.a) ? prev : null, own = c.day && !M.some((t) => /^꺾/.test(t.x0)) ? null : own0, pw = beside ? M.map((t) => t.x0).join(' ') : '';
      let nodes;
      if (own) { const A = own.AB ? own.AB[0] : own.d.split(':')[0]; nodes = [{ ...cmpN(own.a, `ref(${own.a}, 1)`, beside.d > 0 ? '>' : '<', A, '앞 봉의 값', { m: null }), at: M[0].s, src: c.toks }]; R.note(`"${pw}"은 ${A}의 값이 앞 봉보다 ${beside.d > 0 ? '오른' : '내린'} 것으로 봤습니다. 주가의 움직임이면 "주가가 전일보다 ${beside.d > 0 ? '오르면' : '내리면'}"이라고 적어 주세요.`); }
      else nodes = R.conds(beside ? [{ k: 'fill', today: 1, x0: '', s: M[0].s, e: M[0].s, carried: 1 }, ...c.toks] : c.toks);
      if (own0 && !own && nodes.length) { const A = own0.AB ? own0.AB[0] : own0.d.split(':')[0]; R.note(`"${pw}"은 그 봉의 주가가 앞 봉보다 ${beside.d > 0 ? '오른' : '내린'} 것으로 봤습니다. ${A}의 움직임이면 "${A} 값이 앞 봉보다 ${beside.d > 0 ? '높으면' : '낮으면'}"이라고 적어 주세요.`); }   // "RSI가 30 아래인 날 상승하면"
      // "어제 하락했고 거래량이 줄었으면": 둘 다 지난 일로 말했으면 뒤의 것도 같은 날이다
      const PAST = { test: (x) => { const c = (/([가-힣])(?:으?면|다면|고|으며|는데|지만)?$/.exec(x) || [])[1]; return !!c && (c.charCodeAt(0) - 0xac00) % 28 === 20 && !/[있겠]/.test(c); } }, said = (x) => { const a = x.toks.filter((t) => t.k !== 'pun'); return a.length ? R.text.slice(a[0].s, a[a.length - 1].e).trim() : ''; };
      if (/^(?:and|comma)$/.test(c.join) && prev && prev.old && nodes.length && nodes.every((n) => !n.old && n.op !== '?') && i && PAST.test(said(cl[i - 1])) && PAST.test(said(c)) && !c.toks.some((t) => t.today || t.k === 'ago')
        && !nodes.some((n) => n.t === 'cmp' && prev.t === 'cmp' && REF(prev.old, n.a) === prev.a && REF(prev.old, n.b) === prev.b && upOp(n.op) !== upOp(prev.op))) {   // "어제 RSI가 30 아래였고 30을 돌파했으면": 같은 날 둘 다일 수는 없다
        nodes = nodes.map((n) => ({ ...onDay(n, prev.old), at: n.at, src: n.src })); R.note(`"${said(c)}…"도 앞에서 말한 ${prev.old === 1 ? '앞 봉' : `${prev.old}봉 전`}의 일로 봤습니다. 지금 봉이면 "오늘 ${said(c)}…"처럼 적어 주세요.`);
      }
      const was = from; from = list.length;
      if (/^(?:seq|then)$/.test(c.join) && !nodes.length && M.length && list.length > was) {
        // "20일선 아래로 내려갔다가 …": 뒤를 못 읽었는데 앞만 남기면 사고파는 때가 뒤집힌다
        list.splice(was); from = was; R.miss(cl[i - 1].toks.filter(MEAN)); R.note('"…했다가 …하면", "… 후 …하면"에서 뒤의 조건을 알아듣지 못해 앞의 조건도 식에 넣지 않았습니다.');
      }
      if (/^(?:seq|then)$/.test(c.join) && nodes.length) {
        const b = nodes[0];
        const same = prev && prev.t === 'cmp' && b.t === 'cmp' && prev.a === b.a, lead = cl[i - 1];
        if (same && prev.b === b.b && upOp(prev.op) !== upOp(b.op)) { list.pop(); nodes[0] = { ...b, op: /^cross/.test(b.op) ? b.op : opOf(upOp(b.op) ? 1 : -1, 1), d: b.d.replace(/(위|아래)$/, (w) => (w === '위' ? '위로 올라서는 봉' : '아래로 내려가는 봉')) }; }
        else if (prev && b.t === 'and' && prev.t === 'and' && b.d.includes('반등') && prev.d.includes('닿음')) list.pop();
        else if (prev && prev.old > (b.old || 0)) { /* "어제 하락했다가 오늘 오르면": 날을 따로 말해 순서가 식에 들어 있다 */ }
        else if (prev && (c.join === 'seq' || same)) { list.pop(); R.miss(lead.toks.filter(MEAN)); R.note('"…했다가 …하면", "… 후 …하면"처럼 앞뒤 순서가 있는 조건은 뒤의 조건만 식에 넣습니다.'); }
        else if (prev) R.note('"… 후 …"의 순서는 식에 넣지 못해, 두 조건이 같은 봉에서 모두 참일 때로 봤습니다.');
      }
      if (c.join === 'comma' && list.length && nodes.length) comma = true;
      list.push(...nodes);
    });
    list = settle(list, R);
    if (list.length) out.push({ nodes: list, comma });
  }
  // "금요일만 아니면 20일선 위거나 RSI 30 아래일 때", "A거나 B면 사되 금요일은 빼고": 맨 앞이나 맨 뒤의 예외는 또는으로 이은 것 모두에 걸린다
  const O = out[out.length - 1], lone = (o, n, min) => (o.nodes.length > 1 && n.ex >= min ? n : null), E1 = out.length > 1 && (lone(out[0], out[0].nodes[0], 1) || lone(O, O.nodes[O.nodes.length - 1], 2));
  if (E1) { for (const o of out) if (!o.nodes.includes(E1)) o.nodes.push({ ...E1, dup: 1 }); R.note('빼는 조건은 "또는"으로 이은 조건 모두에 걸었습니다.'); }
  return out;
}

const LIMIT = { stop: 90, take: 1000, trail: 90, maxHold: 5000 };
const OPT_TEXT = { stop: (x) => `손절 ${x}%`, take: (x) => `익절 ${x}%`, trail: (x) => `추적 손절 ${x}%`, maxHold: (x) => `${x}봉 뒤 청산` };

// 하나도 알아듣지 못해 null 이 나온 문장에, 왜 그런지 말해 줄 수 있으면 그 말들을 돌려준다
export function sentenceHints(input, { interval = '1d' } = {}) { const hints = []; return parseSentence(input, { interval, hints }) ? [] : hints; }
const HALF = [
  [/(?:그제|어제|전일|전날)(?:와|과|하고|도|,)? ?오늘(?!의)/, (w) => `"${w}"처럼 두 날을 나란히 적으면 앞의 날만 봅니다. 두 날 모두라면 "2일 연속"이라고 적어 주세요.`],
  [/\d+일 ?(?:동안|간|내내) ?(?:의 )?거래(?:량|대금)/, (w) => `"${w}"의 기간은 평균을 내는 기간으로 봤습니다. 날마다 많았다는 뜻이면 "3일 연속 거래량이 20일 평균보다 많으면"처럼 적어 주세요.`],
  [/\d+일 ?(?:연속|내리|동안|내내) ?[^,]{1,14}(?:[이가] ?아니|지 ?않)/, (w) => `"${w}…"은 그 기간 하루하루가 모두 아닌 것으로 봤습니다. 이어지지만 않으면 된다는 뜻이면 "…만 아니면"이라고 적어 주세요.`],
];
export function parseSentence(input, { interval = '1d', hints = null } = {}) {
  const text = String(input || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const R = new Reader(text, interval); let toks = tidy(lex(text), R);
  // 뜻을 다 담지 못하는 줄 알면서 읽는 말: 식을 그대로 쓰기 전에 보게 한다
  for (const [re, t] of HALF) { const m = re.exec(text); if (m) R.note(t(m[0].trim())); }
  const dayWords = toks.filter((t) => t.k === 'ago' || t.k === 'next' || t.today);
  const opts = {}, parts = [], wordy = (a) => a.some((t) => MEAN(t) || t.k === 'after');
  const part = (at, t) => parts.push({ at, text: t });
  toks = toks.filter((t) => { if (t.k === 'iv') R.note(`"${t.x0.trim()}": 봉 간격은 문장으로 정하지 않습니다. 위쪽의 봉 설정을 따릅니다.`); return t.k !== 'iv'; });
  // 사고파는 말의 부정: "사지 말고", "매수 금지", "안 산다". 손절·익절을 하지 않겠다는 말은 설정하지 않고 알린다
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]; if (t.k !== 'act') continue;
    if (t.a === 'hold' && toks[i - 1] && toks[i - 1].k === 'cont') toks[i - 1].k = 'fill';                   // "계속 보유"
    const risk = /^(?:stop|take|trail)$/.test(t.a), before = toks[i - 1];
    let j = i + 1; while (toks[j] && (toks[j].k === 'p' || toks[j].k === 'fill' || (risk && toks[j].k === 'num' && toks[j].u === '%'))) j++;
    // "…면 매수, 아니면 매도": 앞 조건을 부정하는 말이 아니라 "그 조건이 거짓이면"이다
    const e0 = toks.findIndex((x, k) => k > i && !/^(?:p|fill|pun)$/.test(x.k) && x.j !== 'comma' && x.j !== 'and'), e1 = toks.findIndex((x, k) => k > e0 && !/^(?:p|fill|pun)$/.test(x.k) && x.j !== 'when');
    if (!risk && e0 > 0 && /^(?:아니|그렇지)/.test(toks[e0].x0) && e1 > 0 && toks[e1].a === (t.a === 'sell' ? 'buy' : 'sell')) { toks[e1].other = toks[e0]; if (t.a === 'hold') t.keeps = toks[e1]; toks[e0].k = 'fill'; i = e0; continue; }
    // "매수 안 한다"의 안은 매수의 것이지만 "매수 못 넘으면 매도"의 못은 다음 조건의 것이다
    const nt = toks[j] && /^(?:neg|ban|none)$/.test(toks[j].k) ? toks[j] : null, own = nt && (/^[안못]/.test(nt.x0) ? toks[j + 1] && /^[하한함할해]/.test(toks[j + 1].x0) : !/^(?:아니|그렇지)/.test(nt.x0)), n = own ? nt : null, pre = before && before.k === 'neg' && /^[안못]/.test(before.x0);
    if (!n && !pre) continue;
    if (risk) {
      let e = n ? j : i; while (n && toks[e + 1] && toks[e + 1].s === toks[e].e && (toks[e + 1].k === 'fill' || toks[e + 1].k === 'conn') && toks[e + 1].j !== 'comma') e++;
      const s0 = pre ? before.s : t.s, w = text.slice(s0, toks[e].e).trim();
      R.bad.push({ start: s0, end: toks[e].e }); R.note(`"${w}": 손절·익절을 하지 않는다는 말은 설정에 넣지 않았습니다(따로 정하지 않으면 쓰지 않습니다).`);
      toks.splice(pre ? i - 1 : i, e - i + 1 + (pre ? 1 : 0), { k: 'conn', j: 'comma', s: s0, e: toks[e].e, x0: w }); i--; continue;
    }
    t.neg = true; if (n) { n.k = 'fill'; } if (pre) before.k = 'fill';
  }
  // "절반 팔아", "분할 매수"
  toks = toks.filter((t, i) => { let j = i + 1; while (toks[j] && /^(?:p|fill)$/.test(toks[j].k)) j++; const part = toks[j] && /^(?:buy|sell)$/.test(toks[j].a) && /^(?:num|unk)$/.test(t.k) && /^(?:절반|반만?|분할|일부)$/.test(t.x0); if (part) { R.miss([t]); R.note('나눠 사고파는 말은 식에 넣지 못합니다. 신호가 나면 한 번에 사고파는 것으로 계산합니다.'); } return !part; });
    // "5일 이상 보유하면 매도"는 5일이 지나면 파는 것이고, "5일 이상 보유", "5일 보유하고 RSI 70 위면 매도"는 5일이 지나기 전에는 팔지 않는 것이다
  for (let i = 0; i < toks.length; i++) if (toks[i].a === 'hold') {
    let j = i + 1; while (toks[j] && toks[j].k === 'fill') j++;
    const n = toks[j] || {}, na = toks.findIndex((x, k) => k > i && x.k === 'act'), sells = na > 0 && /^(?:sell|stop|take)$/.test(toks[na].a);
    toks[i].till = n.j === 'when' && sells && !toks.slice(j, na).some(MEAN);
    toks[i].wait = sells && (n.k === 'after' || n.j === 'and' || n.j === 'seq') && toks.slice(j, na).some(MEAN) && !toks.slice(0, i).some((x, k, a) => x.k === 'max' && !a.slice(k).some((y) => y.k === 'act'));
  }
  const acts = toks.filter((t) => t.k === 'act'), hasBuy = acts.some((t) => t.a === 'buy' && !t.neg);

  // 산 값에 견준 등락, 고점 대비 하락, 며칠 뒤 → 설정
  const special = (a) => ({
    match: (ts) => {
      const M = ts.filter(MEAN), num = M.filter((t) => t.k === 'num'), k = (n) => M.find((t) => t.k === n), after = ts.find((t) => t.k === 'after' || t.k === 'next'), until = ts.some((t) => t.v === 'until');
      const dirs = M.filter((t) => t.k === 'dir');
      if (a.a === 'hold' && !a.till && num.some((t) => DAYU.test(t.u)) && (a.wait || k('min') || (dirs[0] && dirs[0].d > 0))) { R.note(WAIT_NOTE); return null; }
      if (k('next') && M.length === 1) return { key: 'maxHold', v: 1 };
      if (num.length !== 1 || num[0].range || k('neg') || k('consec')) return null;
      const q = num[0], i = M.indexOf(q), qn = M[i + 1], qual = qn && qn.k === 'dir' && !qn.x && !qn.mv ? qn : null;
      if (DAYU.test(q.u) && (after || until || a.a === 'hold' || (qual && /^(?:이상|초과|넘)/.test(qual.x0) && M.length === 2)) && M.every((t) => t === q || t === qual || (t.k === 'px' && t.f === 'close' && !qual))) { if (qual && qual.d < 0) return null; const v = R.bars(q); return v == null ? null : { key: 'maxHold', v }; }
      if (ts.some((t) => t.today) && !k('cost') && !k('profit')) return null;                     // "당일 5% 오르면", "당일 고점 대비"는 그날의 움직임이다
      const pctU = q.u === '%' || (q.u === '' && /^(?:stop|take|trail)$/.test(a.a) && M.length === 1);
      if (!pctU || a.a === 'hold') return null;
      const mv = dirs.filter((t) => t !== qual), h = heading(mv); if (mv.length && !h) return null;
      const v = Math.abs(q.v), hi = M.find((t) => t.k === 'hi');
      if (q.u === '') R.note('손절·익절에 단위가 없어 %로 봤습니다.');
      // 산 뒤 고점에서 떨어진 폭 = 추적 손절. 기간이나 "신고가·전고점"이면 그 봉들의 고점이라 식으로 간다
      if (hi) return !hi.nw && !hi.vague && M.every((t) => t === hi || t === q || t === qual || mv.includes(t)) && (h ? h.d < 0 : a.a === 'trail' || a.a === 'stop') && !(qual && qual.d < 0 && q.v > 0) ? { key: 'trail', v } : null;
      if (!M.every((t) => t === q || t === qual || mv.includes(t) || /^(?:cost|profit|reach|touch)$/.test(t.k) || (t.k === 'px' && t.f === 'close') || (t.k === 'chg' && a.a !== 'hold'))) return null;
      const cost = k('cost'), pr = k('profit'), chg = k('chg');
      if (cost) {
        const cn = ts[ts.indexOf(cost) + 1], sh = shareOf(ts, q, cn && cn.k === 'p' ? cn.v : '');
        if (sh === 'share') { const d = h ? h.d : qual ? qual.d : 0, w = num6(q.v - 100); return w && (!d || d === Math.sign(w)) && !(a.a === 'stop' && w > 0) && !(a.a === 'take' && w < 0) ? { key: w > 0 ? 'take' : 'stop', v: Math.abs(w), told: 1 } : null; }
        if (sh === 'vague' && (q.v >= 100 || (h || qual || { d: 0 }).d < 0)) { R.note(`"산 값 대비 ${q.v}%"가 산 값의 ${q.v}% 값인지 ${q.v}% 움직인 것인지 알 수 없습니다. "산 값보다 5% 오르면"처럼 적어 주세요.`); return null; }
      }
      if (mv.some((t) => t.sharp) && !cost && !pr) return null;                                   // "5% 급락하면"은 하루의 움직임이다
      if (a.a === 'trail') return h && h.d > 0 ? null : { key: 'trail', v };
      let d = h ? h.d : 0;
      if (pr) { if (h && !mv.every((t) => t.mv || t.d > 0)) return null; d = q.v < 0 ? -pr.d : pr.d; if (h && h.mvOnly && h.d !== d) return null; if (qual && qual.d < 0 && q.v > 0) return null; }
      else if (!d) d = q.sign === '+' ? 1 : q.v < 0 ? -1 : chg && (qual || k('reach') || (/수익률/.test(chg.x0) && (k('touch') || M.length === 2))) ? (qual ? qual.d : 1) : cost && qual ? qual.d : 0;
      else if (qual && qual.d < 0 && q.v > 0) return null;
      if (!d) { if (a.a === 'stop') d = -1; else if (a.a === 'take') d = 1; else return null; if (qual && qual.d < 0 && q.v > 0) return null; }
      if ((a.a === 'stop' && d > 0) || (a.a === 'take' && d < 0)) return null;
      return { key: d > 0 ? 'take' : 'stop', v, soft: !cost && !pr && !!h, told: !!(cost || pr || /^(?:stop|take)$/.test(a.a)) };
    },
    put: (r, ts) => {
      const M = ts.filter(MEAN), at = (M[0] || ts[0]).s;
      if (a.neg) { R.note('산 값과 견주거나 며칠 지난 것을 "팔지 말라"는 조건으로 넣을 수는 없습니다.'); R.miss(M.length ? M : ts); return; }
      if (!(r.v > 0) || r.v > LIMIT[r.key]) { R.note(`${{ stop: '손절', take: '익절', trail: '추적 손절', maxHold: '보유 기간' }[r.key]} 값은 ${LIMIT[r.key]}${r.key === 'maxHold' ? '봉' : '%'}까지 넣을 수 있습니다.`); R.miss(M); return; }
      if (opts[r.key] != null) { if (opts[r.key] !== r.v) { R.note(`${OPT_TEXT[r.key](opts[r.key])}만 넣었습니다. 같은 설정은 하나만 쓸 수 있습니다.`); R.miss(M.length ? M : ts); } return; }
      opts[r.key] = r.v; part(at, OPT_TEXT[r.key](r.v));
      if (!r.told && (r.key === 'take' || r.key === 'stop')) R.note('"몇 % 오르면(내리면) 판다"는 산 값과 견준 익절(손절)로 봤습니다. 하루의 움직임이면 "하루에 5% 오르면"처럼 적어 주세요.');
      if (r.key === 'trail') R.note('"고점 대비 하락"은 산 뒤의 가장 높은 값에서 그만큼 내려오면 파는 추적 손절로 넣었습니다.');
    },
  });
  const G = { entry: [], exit: [], nentry: [], nexit: [] }; let keep = [];
  const trim = (a) => { let i = 0, j = a.length; while (i < j && !MEAN(a[i]) && !a[i].today && a[i].x0 !== '(' && !(a[i].k === 'after' && a[i].t)) i++; return a.slice(i, j); };
  const give = (a, ts) => {
    ts = trim(ts); if (!wordy(ts)) return;
    if (a.keeps) { R.side = 'buy'; keep = readSegment(ts, R, null); if (!hasBuy && !G.entry.length) G.entry.push(...keep); return; }   // "…면 보유, 아니면 매도"
    if (a.a === 'hold') {
      const un = ts.some((t) => t.v === 'until') && ts.some((t) => isPred(t));
      if (un) { R.side = 'sell'; R.note('"…할 때까지 보유"는 그 조건이 참이 되면 파는 것으로 봤습니다.'); G.exit.push(...readSegment(ts, R, special({ a: 'sell' }))); return; }
      const sp = special(a);
      R.side = 'buy'; for (const or of split(fold(ts, R))) for (const c of or) { const m = sp.match(c.toks); if (m) sp.put(m, c.toks); else orphan(c.toks); }
      return;
    }
    const buy = a.a === 'buy'; R.side = buy ? 'buy' : 'sell';
    // "하나라도 깨지면 매도": 사는 조건이 거짓이면
    const M = ts.filter(MEAN), any = M.find((t) => t.k === 'any');
    if (any && !buy && !a.neg && M.length > 1 && M.every((t) => t === any || t.k === 'neg' || t.k === 'end' || (t.k === 'dir' && t.d < 0))) { a.other = any; return; }
    const key = (a.neg ? 'n' : '') + (buy ? 'entry' : 'exit');
    G[key].push(...readSegment(ts, R, buy ? null : special(a)));
  };
  const orphan = (ts) => { ts = trim(ts); if (!wordy(ts)) return; if (hasBuy || G.entry.length) R.miss(ts.filter(MEAN)); else { R.side = 'buy'; G.entry.push(...readSegment(ts, R, null)); } };

  // "…면 매수, 금요일은 제외": 사는 말 뒤에 따로 적은 예외는 사지 않는 때다. 조건 하나로 다 읽힐 때만 넣는다. 돌려주는 값은 쓴 조각 수
  const omit = (ts, last) => {
    let b = 0; while (ts[b] && !MEAN(ts[b]) && ts[b].x0 !== '(') b++;
    const x = ts.findIndex((t) => t.ex), X = ts.slice(b, x); let e = x + 1; while (ts[e] && (/^(?:p|fill)$/.test(ts[e].k) || (ts[e].k === 'conn' && !ts[e].x0))) e++;
    if (x <= b || ts[x].amb || X.some((t) => t.k === 'conn' && t.j !== 'or') || !(ts[e] ? ts[e].j === 'comma' && /^(?:제외[한해할됨]?|쉰다|패스)$/.test(ts[x].x0) : last)) return 0;
    R.side = 'buy'; const n = R.bad.length, g = readSegment(X, R, null);
    if (R.bad.length > n || !g.length) { R.bad.length = n; R.miss(ts.slice(b, x + 1).filter(MEAN)); } else G.nentry.push(...g);
    return e;
  };

  // 2) 행동 말 앞에 조건이 있으면 그것을("…면 사고"), 없으면 뒤에 오는 말을("매수: …", "매도는 …") 그 행동의 조건으로 본다
  const odd = toks.find((t) => t.k === 'unk' && /^(?:팔|파[세시실]|사[시실]|살)/.test(t.x0));
  if (!acts.length) { if (odd) return null; R.side = 'buy'; G.entry.push(...readSegment(toks, R, null)); if (G.entry.length) R.note('사고파는 말이 없어 사는 조건으로 봤습니다.'); } else {
    let prev = 0; const at = acts.map((a) => toks.indexOf(a));
    const bare = (a) => /^(?:stop|take|trail|hold)$/.test(a.a);
    const numAfter = (i) => { let j = at[i] + 1; while (toks[j] && /^(?:p|fill|pun|max)$/.test(toks[j].k)) j++; const t = toks[j], ok = t && t.k === 'num' && !t.range && (acts[i].a === 'hold' ? DAYU.test(t.u) : t.u === '%' || t.u === ''); return ok ? j : -1; };
    const solo = (ts) => split(trim(ts)).some((or) => or.some((c) => special({ a: 'sell' }).match(c.toks) || c.toks.filter(MEAN).every((t) => t.k === 'num' && (t.u === '%' || t.u === ''))));
    for (let i = 0; i < acts.length; i++) {
      const a = acts[i], nxt = acts[i + 1], end = nxt ? at[i + 1] : toks.length; let B = toks.slice(prev, at[i]);
      if (i && acts[i - 1].a === 'buy' && !acts[i - 1].neg) for (let k; (k = omit(B, false));) B = B.slice(k);
      const nj = bare(a) ? numAfter(i) : -1, f1 = toks[at[i] + 1], topic = f1 && (f1.v === 'subj' || f1.x0 === ':' || /^(?:조건|시점|타이밍|규칙)$/.test(f1.x0));
      const tight = () => {
        // 숫자 뒤의 "하락 시", "이상" 까지 함께 떼어 간다
        let e = nj + 1; while (e < end && (/^(?:fill|p)$/.test(toks[e].k) || (toks[e].k === 'dir')) ) e++;
        const own = toks.slice(nj, e), m = special(a).match(own); if (m) special(a).put(m, own); else R.miss(own.filter(MEAN)); prev = e;
      };
      if (wordy(B)) {
        // "RSI 30 아래, 손절 5%": 숫자는 손절의 것이고 앞말은 손절의 조건이 아니다. 다만 그 숫자가 다음 말의 것이면("… 손절 10% 익절") 앞말이 손절의 조건이다
        const nextOwns = nj >= 0 && nxt && bare(nxt) && !toks.slice(nj + 1, at[i + 1]).some((t) => MEAN(t) && t.k !== 'dir') && numAfter(i + 1) < 0;
        if (nj >= 0 && !nextOwns && !solo(B)) { orphan(B); tight(); continue; }
        if (topic && B.some((t) => t.j === 'comma') && wordy(toks.slice(at[i] + 1, end)) && B[B.length - 1].j === 'comma') { orphan(B); B = []; }
        else {
          if (bare(a) && a.a !== 'hold' && !hasBuy) {
            // "RSI 30 아래, 5% 손절": 사는 말이 없으면 쉼표 앞의 조건은 사는 조건이다
            const c = B.map((t, k) => (t.j === 'comma' ? k : -1)).filter((k) => k >= 0), cutAt = c.find((k) => wordy(B.slice(0, k)) && !solo(B.slice(0, k)) && solo(B.slice(k + 1)));
            if (cutAt != null) { orphan(B.slice(0, cutAt)); B = B.slice(cutAt + 1); }
          }
          give(a, B); prev = at[i] + 1; continue;
        }
      }
      if (nj >= 0) { tight(); continue; }
      prev = at[i] + 1;
      const went = f1 && (f1.k === 'after' || (f1.k === 'conn' && f1.j !== 'comma') || (f1.k === 'fill' && toks[at[i] + 2] && toks[at[i] + 2].k === 'after'));
      let F = toks.slice(at[i] + 1, end);
      if (!wordy(F) || (went && !topic && nxt)) continue;
      if (nxt) {
        const lastF = F.filter((t) => t.k !== 'pun').pop(), own = lastF.j !== 'comma' && (!wordy(toks.slice(at[i + 1] + 1, acts[i + 2] ? at[i + 2] : toks.length)) || lastF.j === 'when' || lastF.v === 'from' || (bare(nxt) && lastF.k === 'num' && numAfter(i + 1) < 0));
        if (own) {
          let c = -1; F.forEach((t, k) => { if (t.j === 'comma' && wordy(F.slice(0, k))) c = k; });
          if (c >= 0) { give(a, F.slice(0, c)); prev = at[i] + 1 + c + 1; continue; }
          if (!topic) continue;
        }
      }
      give(a, F); prev = end;
    }
    let rest = toks.slice(prev); const la = acts[acts.length - 1];
    if (hasBuy && !acts.some((a) => a.a === 'sell' || a.neg)) for (let k; (k = omit(rest, true));) rest = rest.slice(k);   // 파는 말도 있으면 어느 쪽의 예외인지 알 수 없다
    if (rest.some(MEAN) && rest[0].j === 'or' && /^(?:stop|take|trail)$/.test(la.a)) give({ a: 'sell' }, rest.slice(1));   // "손절 5% 또는 20일선 이탈"
    else if (rest.some(MEAN)) R.miss(rest.filter(MEAN));
  }

  // "RSI 30에 사고 70에 판다": 사는 값과 파는 값이 하나씩 있을 때만 크기 순서로 방향을 정한다
  const ask = (o) => { for (const n of o.nodes) if (n.op === '?') { R.miss(n.src.filter(MEAN)); R.note(`${n.name} ${n.lvl}의 위인지 아래인지 함께 적어 주세요.`); } o.nodes = o.nodes.filter((n) => n.op !== '?'); };
  keep.forEach(ask); keep = keep.filter((o) => o.nodes.length); G.entry = G.entry.filter((o) => o.nodes.length);
  const pend = (g) => g.flatMap((o) => o.nodes.filter((n) => n.op === '?'));
  const pe = pend(G.entry), px = pend(G.exit), fits = pe.length === 1 && px.length === 1 && pe[0].a === px[0].a && pe[0].lvl !== px[0].lvl;
  if (fits) {
    const low = pe[0].lvl < px[0].lvl;
    for (const [n, dn] of [[pe[0], low], [px[0], !low]]) { n.op = dn ? '<' : '>'; n.d = `${n.name}: ${n.lvl} ${dn ? '아래' : '위'}`; }
    R.note(`"위·아래"를 말하지 않아 ${pe[0].lvl} ${low ? '아래' : '위'}에서 사고 ${px[0].lvl} ${low ? '위' : '아래'}에서 파는 것으로 봤습니다.`);
  } else if (pe.length + px.length + pend(G.nentry).length + pend(G.nexit).length) {
    for (const g of Object.values(G)) g.forEach(ask);
    for (const k of Object.keys(G)) G[k] = G[k].filter((o) => o.nodes.length);
  }

  // 3) 식으로 적기
  const write = (g) => g.map((o) => { const s = o.nodes.map((n) => str(n, o.nodes.length > 1 || g.length > 1 ? 'and' : '')).join(' and '); return o.nodes.length > 1 && g.length > 1 ? `(${s})` : s; }).join(' or ');
  for (const a of acts) if (a.other) {
    const held = acts.some((x) => x.keeps === a), [from, to] = a.a === 'sell' ? [held ? keep : G.entry, G.exit] : [G.exit, G.entry];
    if (!from.length) { R.miss([a.other, a]); continue; }
    const n = from.length === 1 && from[0].nodes.length === 1 ? negate(from[0].nodes[0]) : raw(`not (${write(from)})`, '', null);
    to.push({ nodes: [{ ...n, d: `${held ? '보유' : a.a === 'sell' ? '사는' : '파는'} 조건이 거짓일 때${held && hasBuy ? `(${from.map((o) => o.nodes.map((x) => x.d).join(', ')).join(' 또는 ')})` : ''}`, at: a.other.s }] });
  }
  const out = { entry: write(G.entry), exit: write(G.exit), opts, parts: [], unknown: [], unparsed: [], text, notes: [] };
  for (const k of Object.keys(G)) for (const o of G[k]) for (const n of o.nodes) if (!n.dup) part(n.at, `${k === 'nentry' ? '사지 않음: ' : k === 'nexit' ? '팔지 않음: ' : ''}${n.d}`);
  out.parts = parts.sort((a, b) => a.at - b.at).map((p) => p.text);
  const seen = new Set(); let lastEnd = -1;
  for (const b of R.bad.sort((x, y) => x.start - y.start || y.end - x.end)) { if (b.end <= lastEnd || seen.has(b.start)) continue; seen.add(b.start); lastEnd = b.end; const w = text.slice(b.start, b.end).trimEnd(); out.unparsed.push({ text: w, start: b.start, end: b.start + w.length }); }
  out.unknown = out.unparsed.map((b) => b.text);
  if (!out.entry && !out.exit && !out.parts.length) { if (hints) hints.push(...R.notes); return null; }
  // 일봉이 아닌 차트의 "전일·당일·다음날": 날짜가 아니라 봉으로 센 것을 맨 앞에서 알린다
  const days = R.interval === '1d' ? [] : dayWords.filter((t) => (t.today ? t.used : DAYW.test(t.x0)) && !out.unparsed.some((b) => b.start < t.e && t.s < b.end));
  for (const t of days) { const w = `지금 차트는 ${R.ivName()}이라 "${t.x0}"${josa(t.x0)} 날짜가 아니라 ${t.today ? '지금 봉' : t.k === 'next' ? '바로 다음 봉' : t.n === 1 ? '바로 앞 봉' : `${t.n}봉 전`}으로 봤습니다.`; if (!out.notes.includes(w)) out.notes.push(w); }
  out.notes.push(...[...R.notes].sort((a, b) => /^지금 차트는/.test(b) - /^지금 차트는/.test(a)));
  const all = [...G.entry, ...G.exit];
  if (all.some((o) => o.comma)) out.notes.push('쉼표로 이은 조건은 "모두 참일 때"로 봤습니다. 하나만 참이어도 되게 하려면 "또는"으로 이어 주세요.');
  if ([G.entry, G.exit].some((g) => g.length > 1 && g.some((o) => o.nodes.length > 1))) out.notes.push('"그리고"와 "또는"이 함께 있으면 "그리고"를 먼저 묶습니다.');
  const buys = acts.filter((a) => a.a === 'buy' && !a.neg).length; if (buys > 1 && G.entry.length > 1) out.notes.push('사는 조건을 여러 번 적어, 그중 하나만 참이어도 사는 것으로 봤습니다.');
  const risk = opts.stop || opts.take || opts.trail || opts.maxHold, nf = { entry: write(G.nentry), exit: write(G.nexit) };
  if (!out.entry) { out.entry = '0'; out.noEntry = true; if (!nf.entry) out.notes.push('사는 조건을 알아듣지 못해 진입 식을 비워 두었습니다(0 = 사지 않음). 진입 식을 직접 적어 주세요.'); }
  // 4) 청산 식이 없을 때. 파는 말이 있었는데 알아듣지 못했으면 반대 식을 지어내지 않는다
  if (!out.exit) {
    // 못 알아들은 말이 사는 말 뒤(파는 조건 자리)에 있을 때만 "파는 조건을 알아듣지 못했다"고 한다
    const sell = acts.find((a) => !a.neg && /^(?:sell|stop|take|trail)$/.test(a.a)), from = sell ? Math.max(-1, ...acts.filter((a) => a.a === 'buy' && a.s < sell.s).map((a) => a.s)) : 0, exitLost = !!sell && out.unparsed.some((b) => b.start > from);
    const ms = out.noEntry ? [] : G.entry.flatMap((o) => o.nodes).map((n) => ({ f: mirrorOf(n), d: n.d, md: n.md, x: /^cross/.test(n.op || ''), ex: n.ex })).filter((x) => x.f), m = ms.find((x) => x.x) || ms.find((x) => !x.ex) || (G.entry.every((o) => o.nodes.every((n) => n.ex)) ? ms[0] : null);   // "금요일 빼고 20일선 위면 매수"를 금요일에 팔라는 말로 만들지 않는다
    out.exit = '0';
    if (exitLost) out.notes.push(`파는 조건을 알아듣지 못해 청산 식을 비워 두었습니다(0 = 조건으로는 팔지 않음)${risk ? '. 위험 관리 설정으로만 나옵니다.' : '. 직접 적어 주세요.'}`);
    else if (risk) out.notes.push('파는 조건이 없어서 청산 식은 비워 두었습니다(0 = 조건으로는 팔지 않음). 손절·익절·보유 기간 설정으로만 나옵니다.');
    else if (m) { out.exit = m.f.replace(/^\((.*)\)$/, (w, x) => (/^[^()]*(?:\([^()]*(?:\([^()]*\)[^()]*)*\)[^()]*)*$/.test(x) ? x : w)); out.notes.push(m.md ? `파는 조건이 없어서 "${m.md}"일 때 파는 식을 넣었습니다. 사는 조건을 꼭 뒤집은 것은 아니니 다른 뜻이면 파는 조건을 적어 주세요.` : `파는 조건이 없어서 사는 조건(${m.d})의 반대를 청산 식으로 넣었습니다.`); }
    else out.notes.push('파는 조건이 없어서 청산 식을 비워 두었습니다(0 = 조건으로는 팔지 않음). 손절·익절·보유 기간도 0이면 한 번 사서 끝까지 들고 갑니다. 파는 조건을 덧붙여 주세요.');
  }
  // 5) "사지 말고·팔지 말고": 그 조건이 참인 봉에서는 사지(팔지) 않도록 and not 으로 붙인다
  for (const [key, word, kind] of [['entry', '사지', '사는'], ['exit', '팔지', '파는']]) {
    const f = nf[key]; if (!f) continue;
    if (out[key] !== '0') { out[key] = `(${out[key]}) and not (${f})`; out.notes.push(`"${word} 말라"는 조건(${f})이 참인 봉에서는 ${word} 않도록 ${key === 'entry' ? '진입' : '청산'} 식에 "and not"으로 붙였습니다.`); }
    else out.notes.push(`"${word} 말라"는 조건(${f})만 있고 ${kind} 조건이 따로 없어 식에 넣지 못했습니다. ${kind} 조건을 함께 적어 주세요.`);
  }
  return out;
}

// 좁은 화면(375px)에서 단추 하나가 화면보다 넓어지지 않게 45자 안쪽으로 적는다
export const SENTENCE_EXAMPLES = [
  'RSI(14)가 30 아래면 사고 70 위면 판다',
  '5일선이 20일선을 상향 돌파하면 매수, 하향 돌파하면 매도',
  '거래량이 평균의 2배면 매수, 20일선 이탈하면 매도, 손절 5%',
  '20일 신고가를 돌파하면 사고 10일 신저가를 깨면 판다',
  'MACD 골든크로스에 사고 데드크로스에 판다',
  '볼린저 하단 아래로 내려가면 사고 중심선 위로 올라오면 판다',
  '3일 연속 하락하면 사고 5일 뒤에 판다',
  '하루에 5% 넘게 급락하면 매수, 익절 8%, 손절 4%',
  '정배열이고 RSI가 50 위면 매수, 60일선 아래로 내려가면 매도',
  'RSI가 30 아래면 사고 10% 오르거나 5% 내리면 판다',
];
