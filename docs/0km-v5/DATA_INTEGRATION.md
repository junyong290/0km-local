# 0km v5 원천 데이터 연동 명세 — 랜드마크와 창작 학습 공간

작성·공식 문서 확인일: 2026-12-02  
적용: PRD·FSD의 랜드마크 데이터, 공간 검색·상세·지도, 도시·항공 연결  
현재 상태: **공급원·명세 조사와 수집 설계 완료. 실제 API 인증 호출·원본 다운로드·DB import·좌표 대조·운항시간 검증은 미실행.**

## 1. v5 범위와 완료 목표

v5의 원천 콘텐츠는 실제 랜드마크다. v4의 실제 카페 30건·상가 CSV 목표는 폐기한다. 카페 상호·영업정보 대신 실제 장소를 배경으로 한 0km 창작 학습 공간을 제공한다.

실제 랜드마크 **최소 6개 검증·P0 공간 4개 연결**은 제품 목표이며 학교가 명시한 최소 건수가 아니다. 학교 상세 조건은 별도 대조한다. 원천 데이터가 DB와 검색·상세·지도·공간 선택에 사용되어야 하며 출처만 붙인 하드코딩 화면은 완료가 아니다.

| 수집 대상 | 내부 도시 slug | 주 앵커 식별 원칙 | 학습 공간·단계 |
|---|---|---|---|
| 여의도한강공원 | `seoul` | 한강 전체·여의도공원과 구분한 공원 대표 지점 | `hangang-sunset`, P0 |
| 광안리해수욕장[S14] | `busan` | 광안리 공간의 주 앵커. 광안대교와 별도 개체 | `gwangalli-ocean`, P0 |
| 에펠탑 | `paris` | 실제 탑 개체. 동명 모형·다른 도시 타워 제외 | `eiffel-atelier`, P0 |
| 루브르 박물관 | `paris` | 박물관을 주 앵커로 사용. 궁전·유리 피라미드는 구분 | `louvre-secret-study`, P0 |
| N서울타워[S18] | `seoul` | 남산 전체·남산공원과 구분 | 원천 데이터 검증, 공간 제작 P2 |
| 롯데월드타워[S19] | `seoul` | 롯데월드 놀이공원·쇼핑몰·전망대와 구분 | 원천 데이터 검증, 공간 제작 P2 |

광안대교는 별도 원천 ID를 검증해 조망 보조 앵커로 연결한다. 해변의 ID·좌표를 재사용하거나 보조 개체로 위 6개 대상의 누락을 채우지 않는다.

국내 4곳의 TourAPI `contentId`는 미확보다. 에펠탑 `Q243`·루브르 박물관 `Q19675`는 웹 명칭을 확인한 후보 ID이며 JSON·좌표 검증 완료가 아니다.[S05][S06] import 증거 전 상태는 모두 `PENDING_VERIFICATION`이다.

## 2. 공급원별 수집 계약

### 2.1 국내: 한국관광공사 TourAPI

주 공급원은 한국관광공사 `15101578`, 기본 경로는 `https://apis.data.go.kr/B551011/KorService2`다. `searchKeyword2`로 후보를 찾고 `detailCommon2`·`detailIntro2`로 대조한다. 사진은 `detailImage2`로 별도 취급한다.[S01]

`ldongCode2`·`lclsSystmCode2` 코드북을 취득·버전 관리한다. 현행 `lDongRegnCd`, `lDongSignguCd`, `lclsSystm1`~`3`을 적용하고 미사용·삭제예정인 `areaCode`, `sigunguCode`, `cat1`~`3`을 고정하지 않는다.[S01]

ID·제목·주소·좌표·수정일을 보존한다. `mapx`는 경도, `mapy`는 위도로 매핑하되 응답 대소문자·타입은 계약 시험으로 고정한다. 유형은 개체별로 검증한다. 다국어 TourAPI도 **국내 관광정보**로 프랑스 공급원이 아니다.[S01][S02]

### 2.2 해외: Wikidata 구조화 데이터와 장소 공식 안내 대조

Wikidata는 정부 인증 자료가 아닌 공개 편집 지식기반이다. 이번에는 서버 배치로 `https://www.wikidata.org/wiki/Special:EntityData/{QID}.json`에서 식별된 소량 개체를 받는다. 원본·ID·수정 버전을 보관하고 사용자 요청마다 SPARQL을 호출하지 않는다.[S03][S04]

매핑은 `labels`, `aliases`, `descriptions`, `claims.P625` 좌표, `P17` 국가, `P131` 행정구역, `P856` 공식 웹사이트다. 행정구역→도시 연결을 검수한다. 좌표의 지구 `globe`, `precision`, statement ID·rank·references와 `id`, `lastrevid`, `modified`를 보존한다. 폐기된 statement·값 없음·상충 좌표는 격리한다.[S04][S07]

에펠탑 운영기관·루브르 박물관의 공식 위치 안내와 국가·도시·명칭·위치를 대조한다.[S08][S09] 박물관·궁전·피라미드 좌표는 교환하지 않는다. 대표점과 입구 차이는 `coordinateRole`로 설명하며 미확보 좌표를 임의값·AI 생성값으로 채우지 않는다.

CC0는 사진·로고·공식 웹페이지 전체에 적용되지 않는다.[S10] 편집한 한국어 명칭은 `curatedLabelKo`와 검토 근거로 원천 label과 구분한다.

### 2.3 정부 API 키가 막힌 경우의 공식 파일 경로

**공식 CSV/XLSX를 허용한다.** 제공기관의 실제 배포 파일·조건·기준일·원천 행·좌표를 확인하고 같은 import·검수 과정을 통과해야 한다. 개발자가 이름·좌표를 직접 작성한 CSV는 해당하지 않는다.

서울 데이터 허브 ‘한강공원 위치현황’은 CSV 내려받기 표시를 확인한 **후보**이며 파일·행·좌표계·조건은 미검증이다.[S11] 서울시 `15134888` 한강이용안내 CSV는 콘텐츠 번호·제목·내용·URL을 제공하지만 명세에 좌표가 없어 단독 지도 근거로 부족하다.[S12]

공원 레코드와 여의도한강공원 공식 안내를 대조한다.[S13] 여의도공원·나들목을 공원 자체로 바꾸지 않는다. WGS84 변환은 명시된 원천 좌표계로 수행·기록하고 좌표계가 불명확하면 격리한다.

실제 API·공식 파일을 확보하지 못하면 데이터 게이트는 `BLOCKED`다. 나머지는 테스트 자료로 개발할 수 있으나 다운로드 화면·더미 데이터로 실제 원천 연결 완료를 보고하지 않는다.

## 3. 실재 사실·창작 공간·접속 상태의 분리

| 모델 | 저장할 내용 | 혼동하면 안 되는 내용 |
|---|---|---|
| `Landmark` | 실제 명칭·국가·도시·대표 좌표·출처·확인일 | 가상 실내의 실제 영업점 주소 |
| `StudySpace` | 주 랜드마크 ID·테마·창작 설명·GLB·카메라 앵커·조명 | 실제 박물관 비밀 서재·매장 실내의 실측 복제 |
| `Room` | spaceId·정원 30·현재 참여·좌석 상태 | 현실 장소 방문객 수·혼잡도 |
| 공간 리뷰 | 해당 StudySpace를 이용한 회원의 체험 | 실제 랜드마크 방문인증·현장 서비스 평점 |

`StudySpace.primaryLandmarkId`는 필수이며 **공간당 활성 Room 한 개**다. 랜드마크 하나에 여러 공간은 가능하지만 초기 P0는 지정한 네 곳이며 채널 자동 증설은 제외한다. `12/30`·리뷰 대상은 가상 공간이다.

지도는 실제 랜드마크와 연결 공간을 보여 준다. 창가·가구·카메라 `x/y/z`는 GLB 로컬 좌표이며 실제 위경도가 아니다. ‘루브르 비밀 공부방’의 화장실 모티브 개인 칸은 창작 설정으로 박물관의 실제 시설·예약 상품이라고 표시하지 않는다.

## 4. 최소 도메인·출처 스키마

```text
City
  id, slug(seoul|busan|paris), nameKo, countryCode, timeZone

Destination
  id, arrivalCityId  # FK → City.id

Landmark
  id, slug, cityId, sourceName, curatedLabelKo?,
  category, latitude?, longitude?, coordinateRole, coordinatePrecision?,
  officialUrl?, summary, verificationStatus, verifiedAt?, visibility, version

SourceRecord
  id, provider, datasetId, sourceId, sourceIdKind, currentSnapshotId
  UNIQUE(provider, datasetId, sourceId)

ImportSnapshot
  id, importRunId, sourceRecordId, fetchedAt, sourceModifiedAt?, revisionId?,
  requestFingerprint, rawObjectUri, rawSha256, adapterVersion

LandmarkSourceLink
  landmarkId, sourceRecordId, matchReason, reviewedBy, reviewedAt

FieldProvenance
  landmarkId, fieldPath, snapshotId, sourceFieldPath,
  transformRule?, licenseCode, corroborationUrl?, reviewNote

StudySpace
  id, slug, primaryLandmarkId, cityId,
  isVirtualInterpretation=true, assetVersion, sceneManifestUri, visibility

SpaceLandmarkLink
  spaceId, landmarkId, role(VIEW_SUBJECT)

Room
  id, spaceId, capacity=30, status
  # 활성 room의 spaceId는 유일
```

`seoul`·`busan`·`paris`는 `City.slug`이며 `City.id`나 `ICN`·`CDG` 같은 공항 IATA 코드가 아니다. `Landmark.cityId`, `StudySpace.cityId`, `Destination.arrivalCityId`는 모두 `City.id`를 참조한다. 공간과 주 랜드마크의 cityId가 일치하는지 검증한다.

외부 식별자는 `(provider, datasetId, sourceId)` 조합으로 유일하며 `source_id` 같은 공급원 필드도 이 외부값 `sourceId`로 매핑한다. 내부 `SourceRecord.id`는 별도 ID이고 `ImportSnapshot.sourceRecordId`·`LandmarkSourceLink.sourceRecordId`는 이 내부 ID의 FK다. 데이터셋이 다른 동일 숫자 원천 ID를 합치거나 외부 QID를 내부 UUID 필드에 넣지 않는다.

공식 CSV에 고유 ID가 없으면 없는 ID를 제공기관 발급값처럼 만들지 않는다. `sourceIdKind=ROW_LOCATOR`로 배포 파일 해시+원본 행 위치를 보존하고 whitelist의 내부 landmarkId에 검토하여 연결한다. 새 배포본에서는 동일 장소 대조 후 기존 landmarkId를 유지한다. 단순 행 순서 변경으로 새 랜드마크를 만들지 않는다.

원본에는 키를 제외한 실제 응답·파일을 보관한다. 사진은 별도 `MediaAsset`에 원본 URL·파일 해시·제작자·라이선스·출처 문구·허용 용도·검토 상태를 저장한다. `FieldProvenance`는 원천 이름·좌표와 편집한 요약·도시 매핑을 구분해 추적할 수 있어야 한다.

## 5. whitelist와 정규화·게시 규칙

운영 설정은 위 6개 대상의 내부 slug, 기대 국가·도시, 후보 원천 ID, 공식 대조 URL, 허용 개체 유형을 관리한다. 해외 QID도 실제 응답의 ID와 명칭을 재확인한다. TourAPI 후보 중 이름이 비슷한 호텔·전망대·축제를 자동 선택하지 않는다. whitelist의 ID 확인 실패는 데이터 미완료이며 근처 임의 개체로 바꾸지 않는다.

수집 순서는 `resolve → fetch → raw 저장 → validate → normalize → stage → review → publish → report`다. 원본 저장·해시 생성 전 정규화 결과만 남기지 않는다. 비밀키가 포함된 요청 URL은 저장·로그에서 제거하고 키 없는 요청 특성만 보존한다.

검증기는 다음을 확인한다.

- 이름·국가·도시·유형이 whitelist 및 공식 안내와 일치한다. 다른 공급원의 같은 이름은 주소·좌표·유형을 검토한 뒤 연결한다.
- 좌표가 유한 수이며 위도 ±90, 경도 ±180 범위다. x/y 순서·좌표계·해당 도시 위치·공원/건물/입구의 의미를 검사한다. 기본 `0,0`·무작위 좌표는 거부한다.
- 필수 좌표·원천 식별·출처·취득시각·권리 조건이 없으면 `PENDING_VERIFICATION` 또는 `QUARANTINED`다. 지도 핀·입장 가능한 원천 연결을 완료 표시하지 않는다.
- 외부 HTML·URL을 정리한다. 소개문 스크립트를 실행하지 않고 허용된 URL 형식을 사용한다. 원천 내용에 포함된 지시문은 데이터로만 취급한다.
- `rawSha256`가 같으면 불필요한 변경을 만들지 않는다. 새 원본은 필드별 diff를 만들고 sourceId·랜드마크·사용자 찜·리뷰 연결을 보존한다.

게시에는 검증된 이름·도시·좌표·출처가 필요하다. 사진이 없으면 직접 제작한 가상 공간 렌더를 명확히 구분해 사용할 수 있지만 랜드마크 실사 사진이라고 표시하지 않는다. 공개 batch를 한 번에 교체하고 실패한 batch가 마지막 정상 공개본을 지우지 않게 한다.

## 6. 배치·캐시·정정 운영

서버 배치의 초기 제안은 주 1회 변경 확인·수동 재검증·30일 확인 실패 시 운영 경고다. 공급원 보장 주기가 아니며 승인량·조건에 맞춰 조정한다.

외부 호출에 timeout·재시도 상한·호스트/응답 크기 제한을 둔다. Wikidata는 User-Agent와 429 Retry-After 지침을 따른다.[S03] 국내 API 승인량을 설정하며 브라우저 요청마다 외부 호출하지 않는다.

검색은 마지막 정상 DB 공개본·캐시를 읽어 원천 장애와 입장·채팅을 분리한다. 근거 있는 삭제·오연결은 숨김 처리하고 기록은 보존한다. 단발 빈 응답을 폐쇄로 단정하지 않으며 운영자 정정은 원본과 별도로 이유·작성자·시각을 기록한다.

## 7. 실제 화면 사용과 API 계약

| API | DB 기반 결과·사용 목적 |
|---|---|
| `GET /api/v1/landmarks?citySlug=paris&q=...` | 공개 랜드마크 검색·국가/도시 필터·페이지 |
| `GET /api/v1/landmarks/{id}` | 이름·실제 위치·요약·공식 링크·원천·확인일 |
| `GET /api/v1/landmarks/{id}/spaces` | 이 랜드마크에 연결된 공개 StudySpace 목록 |
| `GET /api/v1/landmarks/{id}/provenance` | 공개 가능한 공급원·원천 ID·필드 근거 요약 |
| `GET /api/v1/spaces?citySlug=paris&landmarkId=...` | 학습 공간 목록·주 랜드마크·가상 공간 안내 |
| `GET /api/v1/spaces/{id}` | 가상 설명·에셋 버전·입장 가능 상태·연결 랜드마크 |
| `GET /api/v1/destinations/{id}/spaces` | 도착 도시 ID와 일치하는 검증된 공간 |
| 관리자 import/검수/게시 API | 관리자만 수집 상태·격리·diff·발행·롤백 처리 |

도시 검색은 `citySlug`로 City를 조회한 뒤 내부 cityId로 필터링한다. 미등록 slug는 입력 오류이며 전체 목록으로 조용히 대체하지 않는다. citySlug와 landmarkId를 함께 주면 AND 조건으로 적용해 도시가 다른 공간을 섞지 않는다. 선택한 landmarkId의 상세·지도와 spaceId→roomId 입장을 연결한다. 인원은 0km 서버 값이다. 지도 타일은 별도 공급원 조건을 따르며 원천 데이터 사용권으로 대신하지 않는다.

미검증 ID·좌표는 ‘자료 확인 중’이며 완료 건수에서 제외한다. API에 서비스키·원본 비공개 주소·전체 공급원 응답을 노출하지 않는다.

## 8. 항공·도시 연결에서 유지할 규칙

모든 새 비행은 ICN에서 출발하고 실제 직항과 대표 예정 소요시간을 검증한 노선만 활성화한다. 항공사·공항의 공식 일정 자료에서 출발/도착 공항·직항·기준일·대표 편명/날짜·유효기간을 확보한다. 파리라는 도시가 있다고 ICN→CDG 노선을 검증 완료로 만들지 않는다.

출발·도착 시각에서 시간을 구하면 날짜와 IANA 시간대를 적용해 UTC 차이를 계산한다. 원천 `representativeDurationSeconds`는 import 경계에서 한 번만 `routeDurationMs`로 변환한다. API·DB·여행 스냅샷은 ms를 쓰고 이미 변환한 값을 다시 곱하지 않는다. 공부 목표에 맞춰 비행시간을 줄이거나 거리/속도 추정을 실제 운항시간으로 넣지 않는다.

OurAirports는 공항 코드·지리 좌표를 위한 선택적 원천이다. 공공영역 데이터이며 정확성을 보증하지 않는다. 공항 존재·정기편 여부를 특정 ICN 직항이나 예정 소요시간의 근거로 바꾸지 않는다.[S17]

노선에 연결된 `Destination.arrivalCityId`로 City를 찾고, 이 도시의 `City.slug=paris`일 때 같은 cityId를 가진 검증된 랜드마크·공간에서 에펠 아틀리에·루브르 공부방을 안내한다. UUID 필드에 문자열 `paris`를 저장하지 않는다. 이는 도시 필터 연결이며 AI 추천 완료가 아니다. 자료/에셋이 미완료면 도착 라운지와 제공 상태를 보여 주고 집중을 유지한다.

서울 공간은 바로 입장한다. `ICN→서울` 가짜 항공 노선을 만들지 않는다. 부산도 도시 존재만으로 ICN 직항을 생성하지 않으며 직접 입장을 제공한다. 공항·도시·랜드마크·가상 공간·사용자의 집중 시계는 독립적으로 관리한다.

## 9. 필드와 사진·3D 에셋의 권리

데이터셋·필드·사진 조건을 각각 기록한다. TourAPI의 1·3유형 사진은 이미지별 조건을 확인한다.[S01] 변경금지 자료는 자르기·합성·AI 편집·텍스처 재가공에 넣지 않는다.[S15]

Wikidata 구조화 데이터는 CC0이며 출처·ID·확인일을 표시한다.[S10] `P18`만으로 사진 권리를 확정하지 않고 Commons 파일별 제작자·라이선스·표시·수정 조건을 기록한다.[S16]

공식 웹사이트는 사실 대조 근거이지 사진·로고·도면·미술품의 무료 사용 허락이 아니다. 실내·노을·뷰는 직접 제작/허용 자산을 사용한다. 미확인 미디어는 비노출하고 사실 데이터와 미디어 권리의 완료 상태를 분리한다.

## 10. 구현할 CLI와 manifest

아래는 **구현할 CLI 계약이며 아직 실행 가능한 도구가 아니다.** 실제 명령은 README에 확정한다.

```text
data-cli resolve --catalog config/landmarks.yml
data-cli import --source tourapi --catalog config/landmarks.yml --stage
data-cli import --source official-file --file <downloaded-file> --manifest <manifest> --stage
data-cli import --source wikidata --catalog config/landmarks.yml --stage
data-cli validate --run <run-id>
data-cli diff --run <run-id>
data-cli publish --run <validated-run-id>
data-cli report --run <run-id> --output <evidence-directory>
```

관리자 권한·검토 완료분만 지정 환경에 게시한다. 키는 환경변수/비밀 저장소에서 읽으며 인자에 넣지 않는다. 실패 종료 코드·레코드별 원인을 남기고 부분 성공을 전체 완료로 표시하지 않는다.

```json
{
  "schemaVersion": "0km-source-manifest/1",
  "status": "NOT_COLLECTED",
  "provider": "WIKIDATA",
  "datasetId": "entities",
  "sourceId": "Q243",
  "candidateVerifiedByWeb": true,
  "fetchedAt": null,
  "revisionId": null,
  "rawObjectUri": null,
  "rawSha256": null,
  "adapterVersion": "pending",
  "targetLandmarkSlug": "eiffel-tower",
  "citySlug": "paris",
  "coordinateVerified": false,
  "officialCrossCheckUrl": "https://www.toureiffel.paris/en/access-map",
  "published": false
}
```

이 manifest는 상태 설명 예시다. 실제 raw/hash·좌표를 채운 수집 결과가 아니다. 후속 실행에서 원천 키·좌표·취득시각·라이선스를 누락하면 게시를 막는다.

## 11. 세 건의 추적 증거와 완료 판정

| 추적 건 | 구현 후 채울 연결 | 통과 증거 |
|---|---|---|
| 여의도한강공원 | 실제 TourAPI 또는 공식 파일 행→SourceRecord→Landmark→`hangang-sunset` | 원본·해시·원천 ID/행·공식 대조·검색 결과·지도·상세 출처·입장 녹화 |
| 에펠탑 | 실제 Q243 JSON revision→Landmark→`eiffel-atelier` | raw P625→DB 좌표→같은 지도 핀, 공식 위치 대조, 창작 실내 표시 |
| 루브르 박물관 | 실제 Q19675 JSON revision→Landmark→`louvre-secret-study` | 박물관 개체 확인, 공간 연결, `paris` 필터, 검증 노선 도착 후 공간 안내 |

세 행은 **증빙 템플릿, 현재 NOT_RUN**이다. 특정 좌표·원본 해시·수집 성공 건수를 작성자가 만들어 넣지 않는다. 항공 연결의 출처·대표시간 검증은 별도 증거로 첨부한다.

완료 게이트는 다음과 같다.

1. 6개 지정 랜드마크 각각의 원천 식별·실제 원본·SHA-256·취득시각·도시·좌표·출처·권리 정보를 검증했다. 원천이 같은 중복 레코드·미검증 후보를 합산하지 않는다.
2. P0 4개 StudySpace의 주 랜드마크 연결과 활성 방 한 개·정원 30명을 확인했다. N서울타워·롯데월드타워는 데이터 검증과 P2 공간 구현을 구분한다.
3. 검색·상세·지도·공간 연결이 DB 공개본을 사용한다. 프런트 상수 배열이나 외부 API 라이브 호출만으로 대체하지 않는다.
4. 위 세 건의 실제 추적 증거와 import 재실행·원천 장애·좌표 누락·ID 오인·사진 권리 미확인의 검수 결과가 있다.
5. 미검증 노선은 비활성, 확인된 노선은 출처 기반 시간과 도시 연결을 사용한다. 무작위 해외 좌표·가짜 ICN 서울 노선이 없다.
6. API 키 차단 시 허용된 공식 파일로 증빙을 채웠거나 해당 게이트를 BLOCKED로 공개한다. 아직 6개가 아니면 실제 확보 수와 남은 대상을 표시한다.

첫 구현 마일스톤은 한강 한 공간의 실제 원천→DB→지도/상세→3D 입장 완주다. 이 부분 통과가 6개·4공간·100명 검증의 전체 통과를 뜻하지 않는다. 현재 이 문서는 위 완료 증거를 생성하지 않았다.

## 12. 친구 AI의 후속 통합

`FEATURE_AI_SERVICE=false`에서도 기본 기능은 독립 동작한다. E13은 최종 필수이며 `NOT_STARTED/후속 통합 대기`다. 친구의 기능·모델을 가정하지 않고 최소 입력·schemaVersion·timeout·오류·실제 호출/평가를 추후 합의한다. 참조 landmarkId·spaceId를 검증하며 일반 도시 필터를 AI 완료로 표시하지 않는다.

## 13. 공식 출처

아래 URL은 **2026-12-02 문서 확인 기준**이다. API 이용 조건·코드북·실제 배포 파일은 구현 시 다시 확인한다. 개별 원천 레코드의 취득일은 별도로 저장한다.

- [S01] 한국관광공사 국문 관광정보 API: <https://www.data.go.kr/data/15101578/openapi.do>
- [S02] 한국관광공사 영문 관광정보의 국내 범위: <https://www.data.go.kr/data/15101753/openapi.do>
- [S03] Wikidata 개별 데이터 접근·호출 지침: <https://www.wikidata.org/wiki/Wikidata:Data_access>
- [S04] Wikibase 공식 JSON 구조: <https://doc.wikimedia.org/Wikibase/master/php/docs_topics_json.html>
- [S05] 에펠탑 후보 개체: <https://www.wikidata.org/wiki/Q243>
- [S06] 루브르 박물관 후보 개체: <https://www.wikidata.org/wiki/Q19675>
- [S07] 좌표 속성 P625: <https://www.wikidata.org/wiki/Property:P625>
- [S08] 에펠탑 운영기관 위치 안내: <https://www.toureiffel.paris/en/access-map>
- [S09] 루브르 박물관 공식 위치·입구 안내: <https://www.louvre.fr/en/visit/map-entrances-directions>
- [S10] Wikidata 공식 저작권 정책: <https://www.wikidata.org/wiki/Wikidata:Copyright>
- [S11] 서울 데이터 허브 한강공원 위치현황, 파일 후보: <https://data.seoul.go.kr/bsp/wgs/dataView/data300View/10077.do>
- [S12] 서울시 한강이용안내 CSV, 좌표 단독 근거로 불충분: <https://www.data.go.kr/data/15134888/fileData.do>
- [S13] 서울시 여의도한강공원 공식 소개: <https://hangang.seoul.go.kr/www/contents/669.do?mid=473>
- [S14] 부산관광공사 광안리해수욕장 자료: <https://www.visitbusan.net/archive/dataSearch/view.nm?dataSid=METADATA000926&lng=ko>
- [S15] 공공누리 제3유형: <https://www.kogl.or.kr/info/licenseType3.do>
- [S16] Wikimedia Commons 파일별 재사용 조건: <https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia>
- [S17] OurAirports 배포·조건 및 필드 사전: <https://ourairports.com/data/> · <https://ourairports.com/help/data-dictionary.html>
- [S18] N서울타워 운영기관 위치 확인: <https://www.nseoultower.co.kr/global/customer/contact.asp>
- [S19] 서울관광재단 롯데월드타워 안내: <https://korean.visitseoul.net/attractions/롯데월드타워/KOP021278>
