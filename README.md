# 설명회 신청 · 접수 · 1:1 맞춤 상담

- `index.html` — 신청자용: 설명회 신청, 내 신청 조회·취소, 1:1 맞춤 상담 신청 (관리 기능 없음)
- `admin.html` (+ `admin-ext.js`) — 관리데스크: 현장 접수, 참석자 명단, 승인, 설명회 신청 현황, 1:1 맞춤 상담 현황, 연구비 컨설턴트 로그인·관리
- `cert.html` — 참석 확인증 (QR)
- `config.js` — 수퍼베이스 주소와 공개(anon) 키, 확인증 화면의 링크
- `supabase/schema.sql` — 서버(수퍼베이스) 전체: 표 + `public.api()` 함수 하나

## 수퍼베이스 설정

1. 수퍼베이스 대시보드 → **SQL Editor** → `supabase/schema.sql` 전체를 붙여넣고 Run
2. 같은 곳에서 관리자 비밀키 정하기: `select app.set_admin_key('12자 이상 비밀키');`
3. **Project Settings → API**의 Project URL과 anon(public) 키를 `config.js`에 넣기 (service_role 키는 절대 넣지 않음)
4. 관리데스크를 열고 관리자 비밀키 입력 → 설정에서 예전 CSV 자료 올리기, 1:1 맞춤 상담 → [컨설턴트 관리]에서 비밀번호 정하기

회차(`app.sessions`)와 상담 일정(`app.consult_days`)은 Table Editor에서 고칩니다.
