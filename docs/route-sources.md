# 2026-12-08 출발지와 시간표 검토

한국 시간 12월 8일 기준 공개 대상은 38개다. 기존 20개 원천 행과 공항 정보를 유지하고 19개를 추가했다. 12월 6일로 적용 기간이 끝난 AF267은 보존한다. 파리는 12월 7일부터 OZ501 대표편을 적용한다. 모든 일정은 가상 공부 비행의 시간 기준이며 실제 항공권 예약이나 운항 보장을 제공하지 않는다.

## 김포 출발

[한국공항공사 김포공항 국내선 운항스케줄](https://www.airport.co.kr/gimpo/cms/frCon/index.do?MENU_ID=1060&CONTENTS_NO=2)에서 2026-12-08 국내선 출발을 조회했다. 166행 중 대한항공의 동계 전 기간 매일 직항으로 검토한 운항편만 골랐다. 동일 편명은 한 번만 계산하고 공동운항 판매 편명은 표본에서 제외했다. 전체 항공사 평균이나 실제 운항 시간으로 해석하면 안 된다.

|노선|대표편|검토한 편수|평균 예정 소요시간|
|---|---|---:|---:|
|김포 → 제주|KE1017|8|75분|
|김포 → 부산 김해|KE1819|2|65분|
|김포 → 울산|KE1843|2|60분|

각 구간에서 편별 예정 도착 UTC와 출발 UTC 차이의 산술평균을 사용한다. 적용 기간은 2026-10-25부터 2027-03-27까지다. [노선 원천](../data/routes.json)에 편명, 현지 시각, 원천 행 식별자, 조회일, 방법, 표본 수와 응답 해시를 저장했다. 김포→제주 대표편의 예는 08시 25분 출발과 09시 40분 도착이다. 인천 출발 제주 노선은 없다.

## 인천 출발

[아시아나항공 시간표](https://www.asianacargo.com/schedule/nodeSchedule.do)의 기존 보관본 OZ SKD(W26)에서 12월 1~17일 시트를 다시 검토했다. 19개에 하노이·나하·파리 등 16개를 더했다. 35개 모두 단일 운항편 예정 시간이다. 매일 운항하지 않는 6개는 해당 운항 요일의 대표일을 사용하고 카드에 요일을 표시한다. 시간표 범위 안에서 가상 비행은 매일 할 수 있다. 12월 17일 이후의 국제선은 새 자료 검토가 필요하다. 자료 없이 유효기간을 연장하지 않는다.

기존 원천 행의 해시와 예약 버전을 지키기 위해 단일 운항편의 기본 집계 방법은 서버가 SINGLE, 표본 1편으로 해석해 스냅샷에 기록한다. 양쪽 시각의 현지 날짜·시차와 IANA 시간대를 대조한다. [OurAirports 공개 좌표와 GeoNames 도시 정보](../data/route-geography.json)의 원본 해시 및 GeoNames CC BY 4.0 표시를 유지한다.

## 항로와 사용 범위

제주는 [국토교통부 대한민국 AIP 2023년 10월 자료](https://aim.koca.go.kr/eaipPub/Package/2023-10-19/pdf/AIP%20AMDT%2011_23.pdf#page=35)의 Y711 중 BULTI부터 DOTOL까지 공표된 지점 9개의 좌표를 참고했다. 공항 연결부는 추정이다. 현행 관제 경로나 특정 항공편의 비행계획·관측 항적을 재현하지 않는다. 항행에 사용할 수 없다. 원본 도표를 복제하지 않으며 외부 배포 시 원천별 이용 조건을 다시 확인한다.

나머지는 공항 좌표 사이의 대권 예상 경로다. 미니맵과 확대 지도는 같은 경로를 사용한다. 구간 길이에 비례해 서버 기준 진행률을 이동 거리에 대응시키고 마커를 진행 방향으로 돌린다. 배경은 기존 Natural Earth 지도다.

김포 출발 지도는 제주도와 남해안이 보이도록 [Natural Earth 1:10m Land](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-land/)의 동경 118~136도, 북위 29~43도 영역을 잘라 단순화한 [지역 지도](../client/public/maps/korea-land.svg)를 세계 지도 위에 그린다. [공개 도메인 자료](https://www.naturalearthdata.com/about/terms-of-use/)이며 SVG에 원본 ZIP 해시를 기록했다. [생성기](../data/korea-land.py)는 제주공항·한라산·김포·김해가 육지에 있는지, 제주해협과 동해의 기준점이 물에 있는지 검사한다. [원본 ZIP](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_land.zip)을 받은 뒤 `python data/korea-land.py ne_10m_land.zip korea-land.svg`로 재생성한다.

[OpenSky](https://opensky-network.org/about/faq)는 관측 자료에서 출도착을 추정하지만 상업적 또는 지속적인 서비스 사용에는 별도 라이선스를 요구한다. [FlightAware AeroAPI](https://www.flightaware.com/commercial/aeroapi/faq.rvt)는 과거 비행의 위치 이력을 제공하지만 [개인 약관](https://www.flightaware.com/commercial/aeroapi/AeroAPI_Personal_License_Jan2025.pdf)은 서비스용 재배포 권한을 보장하지 않는다. 두 곳의 항적이나 미확인 비행계획을 가져오지 않았다. [TAGO 국내항공운항정보](https://www.data.go.kr/data/15098526/openapi.do)는 향후 승인된 키로 갱신할 수 있는 후보이다.

## 재현

한국공항공사 공개 조회 양식의 응답을 원문 JSON으로 보관한다. 검색 조건은 김포, 2026-12-08, 국내선 출발, 전체 구간·항공사다. 동계 원본 XLSX와 OurAirports airports.csv, GeoNames cities15000.zip을 준비한 뒤 빈 검토 폴더로 생성한다. 원천 파일 전체는 배포물에 넣지 않는다.

```sh
python data/build-reviewed-routes.py --schedule oz.xlsx --airports airports.csv --cities cities15000.zip --domestic kac-dec.json --verified 2026-12-08 --output review-new
python tests/v52-source-boundaries.py oz.xlsx
node --experimental-strip-types tests/route-expansion.mjs
```

데이터를 교체하기 전 review.json의 추가·변경·보존 행과 유효 기간을 확인한다. 위 검사는 자료와 계산을 검증한다. 실제 브라우저 조작과 서버 검수는 별도 기록으로 남긴다.
