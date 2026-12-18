# TRIZ Note — 스토어 출시 준비

현재 상태: **등록 가능한 최종 버전이 아님.** 아래 필수 항목과 실제 기기 결제 검증이 남아 있습니다. 앱 심사 통과는 보장되지 않습니다.

## App Store Connect 진행 현황 (2026-09-27)

- 2026-09-28 01:26 KST: 이메일 가입 인증 링크가 PC 메일 브라우저에서 앱 전용 스킴으로 이동해 흰 화면을 보이던 흐름을 수정했습니다. 새 가입 메일은 공개 `https://triznote2.web.app/email-confirmed.html`로 리디렉션하고, 성공·실패 안내 후 앱에서 직접 로그인하도록 안내합니다. 이 URL은 Firebase Hosting에 배포해 HTTP 200을 확인했고 Supabase Auth 허용 리디렉션 목록에 추가해 새로고침 후 유지됨을 확인했습니다. 가입 안내 확인 버튼은 앱의 로그인 모드로 전환합니다. 기존에 인증한 계정은 서버에서 이메일 인증 완료 상태를 확인했습니다. iOS **1.0.6 (7)** 아카이브 업로드에 성공했고 Apple 처리 완료 뒤 TestFlight 내부 그룹 `TRIZ NOTE Internal`에 연결해 `테스트 중` 상태를 확인했습니다. 새 가입 메일의 실제 웹→로그인 절차는 실기기 재검증이 남아 있습니다.
- 2026-09-28 00:57 KST: iOS **1.0.6 (6)** 아카이브를 App Store Connect에 업로드했고 Xcode에서 `Upload succeeded`를 확인했습니다. Apple의 빌드 처리 완료와 TestFlight 내부 그룹 연결은 아직 확인하지 못했습니다. 이 빌드는 구매 창을 여는 중 안내, 45초 무응답 안내, 취소/스토어 오류 코드 표시를 포함합니다. 무응답의 StoreKit 근본 원인은 실기기 재시험 결과로 판단해야 합니다. React 관련 프레임워크 3개의 dSYM 업로드 경고가 있었으나 앱 업로드 자체는 성공했습니다.
- 2026-09-28: 시뮬레이터에서 테스트용 프리미엄 권한을 유료 구독처럼 표시하며 종료일을 비워 두는 문제를 수정했습니다. 이제 테스트 권한은 종료일이 별도로 설정되지 않았다고 표시하고, 실제 스토어 구독은 검증된 만료일을 표시합니다. 마이페이지에는 실제 구독의 `구독 중` 또는 테스트 권한의 `테스트 이용권 사용 중` 상태를 카드 상단의 큰 배지로 표시합니다. 이 UI 수정은 1.0.6 (6)에 포함됐으며, 기존 TestFlight 1.0.6 (5)에는 포함되지 않습니다.
- iOS **1.0.6 (5)**를 2026-09-27 23:39 KST Xcode에서 App Store Connect로 업로드했습니다(`Upload succeeded`). Apple의 처리 완료 및 TestFlight 내부 그룹 연결은 아직 확인되지 않았습니다. 이 빌드는 이미 다른 TRIZ NOTE 계정에 연결된 Apple 구독을 구분해 안내하고 계정 전환·고객지원 버튼을 제공합니다.
- `verify-purchase` Edge Function v8을 Supabase `TrizNote2`에 배포했습니다. Apple이 검증한 원 거래가 다른 앱 계정 소유인 경우에만 `PURCHASE_LINKED_TO_ANOTHER_ACCOUNT`를 반환하고, 기존 계정의 이용권은 이전하거나 중복 지급하지 않습니다. 앱 코드는 이 오류에서만 전용 안내를 표시합니다. 자동 테스트 86개와 TypeScript 검사는 통과했으나, 새 빌드의 실기기 UI는 아직 재검증 전입니다.
- TRIZ NOTE 앱(Apple ID `6816484384`, 번들 ID `com.triznote.app`)의 iOS **1.0.6 (4)** 빌드를 TestFlight 내부 그룹 `TRIZ NOTE Internal`에 연결했습니다. 계정 소유자 1명이 내부 테스터입니다. 이전 1.0.6 (3) 설치 기록은 확인됐으나 (4)의 구매·복원 테스트는 아직 없습니다. 심사 제출 또는 출시는 하지 않았습니다.
- `triznote_annual` 1년 자동 갱신 구독(Apple ID `6816570727`)의 미국 시작 가격은 **US$5.00/년**입니다. 앱 다운로드 가격은 무료입니다. Apple 구독 상품은 서버 카탈로그에서 활성화했고, 서버 `BILLING_ENABLED=true`로 Sandbox 테스트가 가능합니다.
- 실제 1.0.6 빌드의 iPhone 6.5인치 및 iPad 13인치 스크린샷 1장씩을 제품 페이지에 등록했습니다. 원본은 `store-assets/app-store-screenshots/`에 있습니다.
- 앱 개인정보 표시와 연령 등급은 설정했습니다. 소유자가 모든 콘텐츠를 직접 제작했다고 확인해 App Store Connect에 제3자 콘텐츠 없음으로 신고했습니다. 심사 담당자 연락처와 테스트 로그인 정보도 입력되어 있습니다. 테스트 계정의 실제 로그인 동작은 검증이 필요합니다.
- 유료 앱 계약, 은행 계좌, 세금 양식은 활성 상태로 표시되지만 은행 계좌 소유자 추가 정보 요청과 EU 디지털 서비스법 정보 승인 거절이 별도로 표시됩니다.
- TestFlight 1.0.6 (4)에는 Google 컬러 G 아이콘, Apple 로그인, 연간 구독 구매·복원 화면이 포함됩니다. 실기기 Apple 로그인·Sandbox 구매·복원·만료·환불은 아직 검증되지 않았으므로 심사 제출 전 사용자의 테스트 결과를 기다립니다.
- Apple Developer Sign in with Apple 기능과 Supabase Apple provider(`com.triznote.app`)를 설정했고, 계정 삭제용 Apple 키를 Supabase Edge Function 비밀 값으로 저장했습니다. `delete-account` 함수를 배포해 인증 없는 요청이 401로 거부되는 것을 확인했습니다. 실제 계정 삭제 및 Apple 토큰 폐기는 아직 실기기·전용 계정으로 검증하지 못했습니다.
- Apple 로그인을 켠 **1.0.6 (3)** 빌드를 App Store Connect에 업로드했고 Apple의 처리가 완료됐습니다. 기존 내부 그룹 `TRIZ NOTE Internal`(테스터 1명)에 연결했습니다. 테스트 안내에 로그인·세션·계정 삭제 점검을 명시했습니다. 설치·세션 기록은 아직 확인되지 않았습니다. 이 빌드도 인앱결제는 비활성 상태이며 심사 제출용이 아닙니다.
- App Store Connect 인앱결제 서버 키는 Supabase 비밀 값에 저장했고, 프로덕션·Sandbox 알림 URL을 구성했습니다. Apple 공식 Sandbox `TEST` 알림의 전달 결과는 `SUCCESS`입니다. 프로덕션 테스트 알림 API는 아직 401을 반환해 실제 출시 전에 재확인이 필요합니다.
- 연간 자동 갱신 구독 `triznote_annual`은 1년 상품으로 등록되어 4개 언어 이름·설명이 있으며 상태는 `제출 준비 중`입니다. 첫 구독은 새 앱 버전과 함께 심사에 제출해야 합니다. 구독 심사 스크린샷은 아직 등록되지 않았습니다.
- 공개 개인정보·계정 삭제 안내에 Apple 로그인 데이터와 최신 Google 계정 삭제 경로를 반영해 Firebase Hosting에 배포하고 실제 URL의 반영을 확인했습니다. 법률·보존 정책의 운영상 검증은 별개입니다.
- Apple 거래 확인 URL·Production→Sandbox 판별·최신 구독 상태/유예 기간 확인을 보완한 `verify-purchase` 함수를 배포했습니다. 출시 전 Apple 프로덕션 API가 401을 반환하는 현상이 있어, 이 경우에도 Sandbox API에서 거래·앱·사용자 일치를 검증한 후에만 승인하도록 했습니다. 인증 없는 요청 401과 자동 테스트는 통과했습니다. 구매·갱신·환불 알림은 원 거래 ID별 최신 상태를 잠금/시간순으로 기록하며, Apple API에서 현재 상태를 다시 조회합니다. 실제 구매·복원 경로는 실기기 테스트 전입니다.
- 로컬/원격 Supabase 마이그레이션 파일명의 타임스탬프가 기존 3건에서 달라 `db push`를 사용하지 못했습니다. `20260927132042_apple_subscription_state.sql`의 SQL은 원격 DB에 직접 적용했고 컬럼 존재를 확인했으나 원격 마이그레이션 기록 정리는 남았습니다. 기존 마이그레이션을 재실행하지 마세요.

## Google Play 비공개 테스트 진행 현황 (2026-09-28)

- `triznote_annual` 연간 자동 갱신 상품과 `annual` 기본 요금제를 만들었습니다. 미국 표시 가격은 **US$4.99/년**으로, 목표 금액 US$5.00와 정확히 같지 않습니다. 출시 전 가격 확정이 필요합니다.
- Google Play 구매 검증은 JSON 키 없이 Supabase Auth → Google Workload Identity Federation → 앱 전용 Play 서비스 계정으로 수행합니다. 가짜 구매 토큰은 서버에서 거부됐습니다. 실제 라이선스 테스터 구매·복원·갱신·환불 검증은 아직입니다.
- `google-play-notifications` 수신기를 배포하고 인증된 Pub/Sub 테스트 알림의 HTTP 204 응답을 확인했습니다. 그러나 조직의 외부 계정 IAM 제한과 관리자 권한 부족으로 Google Play 공식 게시 계정을 RTDN 토픽에 연결하지 못했습니다. 따라서 **실제 Google Play 갱신·환불·해지 알림은 아직 수신할 수 없으며 프로덕션 결제 출시는 보류**합니다.
- 2026-09-28: Google 구매 토큰의 AES-GCM 서버 전용 저장소와 `check-entitlement`를 배포했습니다. 유료 상세 진입과 Effects 비공개 이미지 발급은 최대 60초마다 Google/Apple의 현재 상태를 다시 확인하고, 스토어 확인 오류·기존 토큰 부재 시 닫힌 상태로 처리합니다. 기존 Android 구매자는 새 클라이언트에서 **구매 복원**을 한 번 수행해야 토큰 저장소가 채워집니다. 이 변경을 포함한 Android/iOS 바이너리는 아직 다시 빌드·배포하지 않았으며, 실제 구매→철회 및 RTDN 종단 간 테스트는 남아 있습니다. 토큰 암호화 키는 별도 `BILLING_TOKEN_ENCRYPTION_KEY`를 설정하지 않으면 서버 전용 서비스 역할 키에서 도메인 분리해 파생됩니다. 향후 키 변경 시 토큰 재암호화 또는 구매 복원이 필요합니다.
- Android 1.0.7 (버전 코드 8) 서명 AAB를 빌드하고 Play Developer API 편집본에 업로드했습니다. Google 검증/제출은 권한 오류로 완료되지 않았고, 기존 1.0.6 비공개 테스트 배포는 그대로 유지됩니다. 버전 8이 테스터에게 배포됐다고 간주하면 안 됩니다.
- 비공개 테스트에는 기존 `테스터` 목록 15명과 추가 목록 1명을 선택했습니다. 추가 목록 변경은 Google 검토에 제출했습니다. 목록 인원과 실제 참여·14일 활동은 별도로 확인해야 합니다.

## 확정한 모델

- 무료 다운로드 + 1년 자동 갱신 구독. 미국 기준 목표 가격 **US$5/년**. 실제 제공 가능한 가격 포인트는 콘솔에서 확인하고, US$4.99 등으로 임의 변경하지 않습니다.
- 혜택: 전체 콘텐츠 및 구독 기간 중 신규 Effects·학습 자료 지속 업데이트. 제공하지 않는 업데이트 주기는 약속하지 않습니다. 업데이트 운영 계획을 심사 메모에 기재합니다.
- 고객지원 주소는 App Store Connect에 `manager@teragraph.io`로 입력되어 있습니다. 개인정보처리방침에 기재된 운영 주체와 법적 고지는 출시 전 실제 운영 정보와 대조해야 합니다.
- 과금 활성화 시 원리 1은 무료 샘플, 원리 2–40·심화 학습·Effects 상세·모순 도구는 유료입니다. 목록 탐색·계정 관리·삭제는 결제 없이 가능합니다. 이 무료 범위는 출시 전 확인합니다.
- 과금 플래그가 꺼진 개발 환경은 기존처럼 전체 열람 가능합니다. 이 상태로 출시하지 않습니다.

## 이번에 준비한 코드

- 연간 상품/베이스 플랜과 실제 청구 가격 일치 검사. Google은 단일 P1Y 자동 갱신 단계만 허용합니다. 무료 체험·할인·할부는 지원하지 않습니다.
- 자동 갱신·해지 안내, 구매 복원, Apple/Google 구독 관리 링크, 서버의 만료일 기준 접근 제어.
- 개인정보처리방침·이용약관·고객지원 링크 연결 자리. 실서비스 URL이 없으면 구매 버튼을 비활성화합니다.
- 이메일/비밀번호 로그인 유지, iOS 네이티브 Apple 로그인 코드(기본 비활성).
- 계정 삭제 화면/Edge Function 코드. 비밀번호 또는 Apple 인증 코드로 재인증하고, Apple 토큰 폐기 → 세션 해지 → 계정 및 FK 연계 데이터 삭제. 이 기기의 해당 계정 연습 메모도 삭제합니다.

## 반드시 남은 작업

1. **웹 정책 페이지 운영 검증**: TRIZ Note 전용 개인정보처리방침, 이용약관, 지원, 외부 계정 삭제 요청 페이지가 게시되어 있고 URL은 `.env.local`에 설정했습니다. 공개 이메일 삭제 요청 경로의 실제 수신·처리 절차와 법적 정확성을 운영자가 확인해야 합니다.
2. **법적 고지 확정**: 운영자·지원 이메일, 수집 정보(이메일/Apple 식별자/메모/학습·구매 기록), Supabase 처리·보관 지역, 보관 기간·백업·국외 이전·삭제 예외를 실제 운영과 맞춰 검토합니다. 현재 FK 삭제는 구매 기록도 삭제하므로 법정 보존 요구 및 구매 복구 정책을 출시 전 결정해야 합니다.
3. **스토어 콘솔**: 유료 앱 계약·세금·은행 정보, 앱 식별자 `com.triznote.app`, 스토어별 1년 자동 갱신 상품, USD 가격 및 국가별 가격, 구독 그룹/기본 플랜, 4개 언어 상품명·설명·심사 이미지를 등록합니다. Apple/Google 계약 수락과 계좌 입력은 운영자가 직접 합니다.
4. **서버 구매 수명주기**: Apple App Store Server Notifications V2 수신·인증서 체인/JWS 검증·현재 구독 상태 재조회와 중복/역순 보호를 배포했고 Sandbox `TEST` 알림은 성공했습니다. 실제 갱신·환불 이벤트는 Sandbox 구매 이후 검증해야 합니다. Google RTDN 수신 코드와 서명된 Pub/Sub 테스트 경로는 구현했지만 Google Play 공식 게시 권한이 조직 정책에 막혀 있으므로 실제 갱신·환불 이벤트는 아직 수신하지 못합니다. Android 프로덕션 결제 출시는 보류합니다.
5. **복원/계정 경계**: 같은 계정 재설치·다른 기기 복원, iOS↔Android 동일 계정의 중복 구독 방지, 다른 앱 계정의 구매 복원 거부, 삭제 후 재가입한 구독자의 복구·지원 경로를 테스트합니다. 현재 검증은 원 구매 계정과 일치해야 합니다.
6. **서버 검증**: 배포된 `delete-account`를 테스트 전용 계정으로 재인증 실패/성공, 연계 데이터 삭제, 기존 토큰 사용 차단, 재시도까지 검증합니다. 실제 사용자 계정으로 테스트하지 않습니다. 기존 구매 함수도 실제 Sandbox/테스터 환경에서 검증합니다.
7. **Apple 로그인**: Apple Developer capability·Supabase provider·폐기용 비밀 값 설정을 마쳤습니다. 새 네이티브 빌드에서 활성화했을 때 실기기 로그인과 계정 삭제를 검증해야 합니다. Apple 계정의 Android 내 삭제는 외부 삭제 페이지가 필요합니다.
8. **심사 제출물**: 지원 URL/개인정보 URL, App Privacy/Google Data safety, 연령등급·대상 연령, 콘텐츠 및 이미지 이용 권리, 무료/구독 범위, 테스트 로그인 계정, IAP 접근 경로, 계정 삭제 위치, 스크린샷(iPhone/iPad/Android), 정상 동작하는 서버를 준비합니다. 메모는 비공개이며 공개 사용자 게시물 기능은 없습니다.
9. **완성도**: 아직 남은 한국어 원문/이미지 라벨 번역, 문서 오탈자 및 기술 설명 검수, 작은 화면·태블릿·가로·접근성 글자 크기, 이미지 오프라인 로드, 잘못된 연결/오류 메시지, 앱 아이콘/스플래시 최종 디자인을 검증합니다.

## 설정과 검증

공개 설정은 `.env.example`를 참조합니다. 가격은 코드에 하드코딩하지 않습니다. 공개 환경변수에 Apple 키나 Supabase service-role 키를 넣지 마세요.

`delete-account` 서버 비밀 값:

- Supabase 기본 제공 `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`
- `APPLE_AUTH_CLIENT_ID` (iOS bundle ID), `APPLE_AUTH_TEAM_ID`, `APPLE_AUTH_KEY_ID`, `APPLE_AUTH_PRIVATE_KEY` (Sign in with Apple 키)
- 위 값은 기존 App Store Server API의 `APPLE_ISSUER_ID`/`APPLE_PRIVATE_KEY`와 용도가 다릅니다.

네이티브 모듈을 추가했으므로 Apple 로그인 사용 전 새 빌드가 필요합니다. 단순 새로고침으로 capability가 추가되지 않습니다.

```sh
npm run typecheck
npm test
npm run check:release
npm run ios
npm run android
```

`check:release`는 미완료된 정책 URL·상품·알림 처리를 실패로 보고합니다. 통과하더라도 실제 구매·계정 삭제 테스트와 콘솔 설정을 대체하지 않습니다. 이 문서는 심사 준비용이며 법률 검토를 대체하지 않습니다.

## 공식 기준

- [Apple App Review Guidelines 3.1.2 / 4.8 / 5.1.1](https://developer.apple.com/app-store/review/guidelines/)
- [Apple 계정 삭제 안내](https://developer.apple.com/support/offering-account-deletion-in-your-app/)
- [Google Play 구독 정책](https://support.google.com/googleplay/android-developer/answer/9900533)
- [Google 계정 삭제 요구사항](https://support.google.com/googleplay/android-developer/answer/13327111)
- [Supabase Apple 로그인](https://supabase.com/docs/guides/auth/social-login/auth-apple)
