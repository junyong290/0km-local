# 원천 데이터 취득과 재실행

브라우저는 DB에 발행한 공개 필드만 받는다. 서버는 최초 수집의 [영수증](raw/receipts.json)과 [교체한 수집본](releases/)을 보존한다. 현재 게시한 6개 원천의 수집 시각·파일 위치·해시·식별·좌표·권리·필드 변환은 [catalog.json](catalog.json)에 있다. 두 번째 수집에서 광안리와 롯데월드타워 HTML의 바이트가 달라졌다. 장소와 좌표는 동일했고 원천 개정 이력은 6개에서 8개가 됐다. 같은 수집본을 다시 반영했을 때 8개가 유지됐다. [DB 실행 결과](../tests/evidence/server/second-collection/retention.json)

| 대상 | 실제 자료와 선택한 위치 | 공개 주체 |
|---|---|---|
| 여의도한강공원 | 서울시 121장소 영역 배포 ZIP, DBF의 `POI105`와 SHP의 동일 레코드. WGS84 공원 경계 중앙 위도에서 가장 긴 내부 구간의 중점이다. | [서울시 열린데이터광장](https://data.seoul.go.kr/dataList/OA-21285/F/1/datasetView.do) · [공원 공식 안내](https://hangang.seoul.go.kr/www/contents/669.do?mid=473) |
| 광안리해수욕장 | 부산관광아카이브 `METADATA000926`의 지도 필드. 자료 상세에서 공공누리 1유형을 확인했다. | [부산관광공사](https://www.visitbusan.net/archive/dataSearch/view.nm?dataSid=METADATA000926&lng=ko) |
| 에펠탑 | `Q243` 지구상 P625, 프랑스·7구·Paris 행정 연결, 운영기관 주소 대조. 구조화 사실 CC0. | [Wikidata](https://www.wikidata.org/wiki/Q243) · [탑 운영기관](https://www.toureiffel.paris/en/access-map) |
| 루브르 박물관 | `Q19675`의 박물관 개체, P625와 소재 행정구역. 궁전·피라미드와 구분했다. | [Wikidata](https://www.wikidata.org/wiki/Q19675) · [루브르 안내](https://www.louvre.fr/en/visit/map-entrances-directions) |
| N서울타워 | 공공데이터포털 15021141 실제 표의 ‘남산&N서울타워’ 행. 전망탑 설명과 남산공원길 105를 대조했다. ID가 없어 원본 해시와 테이블 행 번호를 ROW_LOCATOR로 저장했다. 내려받기 JSON 엔드포인트가 404여서 동일 배포자가 게시한 실제 HTML 표를 보관했다. | [전국관광지정보표준데이터](https://www.data.go.kr/data/15021141/standard.do) · [운영기관](https://www.nseoultower.co.kr/global/customer/contact.asp) |
| 롯데월드타워 | 서울관광재단 `KOP021278`에서 명칭·건물·길찾기를 식별했다. CC0 `Q494895`의 건물 대표점을 사용하고, 재단의 길찾기 핀과 거리를 대조했다. 두 지점의 역할과 원본은 별도 보존한다. | [서울관광재단](https://korean.visitseoul.net/attractions/롯데월드타워/KOP021278) · [Wikidata](https://www.wikidata.org/wiki/Q494895) |

지정한 6건 중 P0 네 곳만 창작 공간에 연결된다. 원천 reviewed by 0km 개발 검수, 검수일 2026-12-02. 발행 시점의 읽기 결과와 사용자 데이터 보존 시험은 [서버 검수](../tests/evidence/server/), 한강·에펠·루브르의 실제 UI 추적은 [브라우저 결과](../tests/evidence/client/journey-browser.json)에 있다.

## 실행

저장소 루트에서 Python 3.10 이상으로 실행한다. 기본 동작은 스테이징이다.

```powershell
python data/import_catalog.py
python tests/catalog_checks.py
python data/import_catalog.py --publish
```

`--publish`는 검토된 원본 전체가 검증을 통과한 경우에만 서버 입력 파일을 원자적으로 교체한다. 같은 바이트를 다시 적용하면 `UNCHANGED 6 records`가 나온다. DB 반영은 Spring 부팅 시점 또는 서버의 [import 스크립트](../server/scripts/import-catalog.ps1)를 이용한다. [재실행 결과](review/replay.txt)

새 원본을 비교하려면 `python data/collect.py`로 실행별 inbox를 만든 후 출력된 raw 경로를 `python data/import_catalog.py --raw-dir <경로>`로 검증한다. 운영자는 원천의 이름·행·권리·좌표 역할·공식 안내 링크를 대조한다. 검토한 같은 경로로 `python data/import_catalog.py --raw-dir <경로> --publish`를 실행하면 raw 파일과 영수증을 `data/releases/<영수증 SHA-256>/raw`에 보관하고 카탈로그를 원자적으로 교체한다. 서버 import를 실행해 DB에 반영한다. 경로를 생략하면 현재 공개본의 원본을 재사용한다. 최초 수집본도 [별도로 보관한다](raw/).

각 수집은 일시적 네트워크 오류에서 파일당 최대 두 번 시도한다. 불완전한 수집의 파일명·실패 원인과 성공 건수는 해당 inbox의 collection.json에 남는다. [고장 주입과 재실행 시험](../tests/evidence/data/release-recovery.txt) · [두 실제 수집의 비교](../tests/evidence/data/recollection-diff.json)

원천이 갱신되면 N서울타워의 행 표식은 변경될 수 있다. 내부 landmarkId는 검수한 장소 slug에 고정한다. 항공사 운항 근거는 [별도 데이터](routes.json)에 있다.
