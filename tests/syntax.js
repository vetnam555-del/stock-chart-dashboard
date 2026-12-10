// 화면용 모듈의 문법만 검사한다(실행하지 않음). 실행: jsc tests/syntax.js -- 파일1 파일2 ...
var bad = 0;
for (var i = 0; i < arguments.length; i++) {
  try { checkModuleSyntax(readFile(arguments[i])); }
  catch (e) { bad++; print('문법 오류: ' + arguments[i] + ' :: ' + e); }
}
print('문법 검사: ' + arguments.length + '개 파일, 오류 ' + bad + '개');
if (bad) quit(1);
