/**
 * 1:1 맞춤 상담 신청 (수강신청 방식) — 같은 Apps Script 프로젝트에 이 파일을 '스크립트 추가'로 함께 넣어 주세요.
 *
 * 시트 탭 (처음 consultSetup 실행 시 자동 생성, 직접 고쳐서 운영)
 *  - 상담설정   : 일정ID | 일정명 | 날짜 | 장소 | 대상회차 | 신청시작 | 사용
 *  - 상담전문가 : 번호 | 이름 | 비밀번호 | 사용
 *  - 상담신청   : 신청 기록 (자동 기록, 직접 고치지 마세요)
 *
 * 규칙
 *  - 9:00~17:00, 30분 단위 (12:00~13:00 제외). 한 시간대 정원 = 사용 중인 연구비 컨설턴트 수
 *  - 신청자는 시간만 고르고 연구비 컨설턴트는 자동 배정 (그날 상담이 가장 적은 연구비 컨설턴트부터)
 *  - 1인 1건 (성명+휴대폰번호 기준). 바꾸려면 취소 후 다시 신청
 *  - 선착순: 요청이 도착한 순서대로 한 건씩 처리 (LockService)
 *  - 설명회 신청이 취소(CANCELED)되고 참석 기록도 없으면 상담도 자동 취소
 */

const CONSULT_SLOTS = (() => {               // ['09:00', '09:30', ... '11:30', '13:00', ... '16:30']
  const s = [];
  for (let m = 9 * 60; m < 17 * 60; m += 30) {
    if (m >= 12 * 60 && m < 13 * 60) continue;   // 점심시간
    s.push(('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + m % 60).slice(-2));
  }
  return s;
})();
const CONSULT_TZ = 'Asia/Seoul';
const CONSULT_TABS = { config: '상담설정', experts: '상담전문가' };

/* ---------- 진입점 (Code.gs의 doGet/doPost에서 호출) ---------- */
function consultGet_(p) {
  if (p.action === 'c_board') return consultBoard_(p.day);
  return { ok: false, error: 'action' };
}

function consultPost_(b) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);                      // 먼저 도착한 요청부터 한 건씩 처리 → 선착순
  try {
    const now = Date.now();
    switch (b.action) {
      case 'c_me':       return consultMe_(b);
      case 'c_book':     return consultBook_(b, now);
      case 'c_question': return consultQuestion_(b);
      case 'c_cancel':   return consultCancel_(b, now);
      case 'c_move':     return consultMoveSelf_(b, now);
      case 'c_staff_login':  return consultStaffLogin_(b);
      case 'c_staff_list':   return consultStaffList_(b);
      case 'c_staff_cancel': return consultStaffCancel_(b, now);
      case 'c_staff_book':   return consultStaffBook_(b, now);
      case 'c_staff_done':   return consultStaffDone_(b, now);
      case 'c_staff_move':   return consultStaffMove_(b, now);
      case 'c_staff_noshow': return consultStaffNoshow_(b, now);
      case 'c_staff_note':   return consultStaffNote_(b, now);
      case 'c_staff_image':  return consultStaffImage_(b);
      case 'c_image_put':    return consultImagePut_(b);
      case 'c_image_del':    return consultImageDel_(b);
      default: return { ok: false, error: 'action' };
    }
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- 공통 ---------- */
const cNormName = s => String(s || '').replace(/\s/g, '');
function cNormPhone(s) {
  let d = String(s || '').replace(/\D/g, '');
  if (d.length === 10 && d[0] === '1') d = '0' + d;      // 시트에서 앞자리 0이 빠진 번호
  return d;
}
const cPersonKey = (name, phone) => cNormName(name) + '|' + cNormPhone(phone);
const cSessionOf = a => {
  const m = String(a.sessionText || '').match(/S\d{3}/i) || String(a.receiptNo || '').match(/S\d{3}/i);
  return m ? m[0].toUpperCase() : '';
};
function cNowText(ms) { return Utilities.formatDate(new Date(ms), CONSULT_TZ, 'yyyy.MM.dd HH:mm:ss'); }

// 'YYYY-MM-DD' + 'HH:MM' (서울 시간) → ms
function cAt(date, hm) {
  const d = String(date).match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!d) return NaN;
  const t = String(hm || '00:00').match(/(\d{1,2}):(\d{2})/) || [0, 0, 0];
  return Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1] - 9, +t[2]);   // 서울 = UTC+9
}
// '2026-12-01 09:00', '2026. 12. 1 오후 2:00' 등 → ms
function cParseDateTime(s) {
  s = String(s || '').trim();
  if (!s) return 0;
  const d = s.match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!d) return NaN;
  const rest = s.slice(d.index + d[0].length);
  const t = rest.match(/(\d{1,2}):(\d{2})/);
  let h = t ? +t[1] : 0;
  if (/오후|pm/i.test(rest) && h < 12) h += 12;
  if (/오전|am/i.test(rest) && h === 12) h = 0;
  return cAt(d[1] + '-' + d[2] + '-' + d[3], h + ':' + (t ? t[2] : '00'));
}

function cTab_(name, header, rows) {          // 사람이 고치는 탭: 없으면 예시와 함께 만듦
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 200, header.length).setNumberFormat('@');   // 날짜·시간이 자동 변환되지 않게 텍스트로
    if (rows && rows.length) sh.getRange(2, 1, rows.length, header.length).setValues(rows);
  }
  return sh;
}

function cReadTab_(name) {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(name);
  if (!sh) return [];
  const v = sh.getDataRange().getDisplayValues();
  if (v.length < 2) return [];
  const H = v[0].map(h => String(h).replace(/\s/g, ''));
  return v.slice(1).map(r => { const o = {}; H.forEach((h, i) => o[h] = String(r[i] || '').trim()); return o; });
}

function consultDays_() {
  return cReadTab_(CONSULT_TABS.config)
    .filter(r => r['일정ID'] && !/^n/i.test(r['사용'] || 'Y'))
    .map(r => ({
      id: r['일정ID'], name: r['일정명'] || r['일정ID'], date: r['날짜'], place: r['장소'],
      sessions: String(r['대상회차'] || '').toUpperCase().split(/[^S0-9]+/).filter(Boolean),
      openAt: cParseDateTime(r['신청시작']) || 0,
    }));
}

function consultExperts_() {
  return cReadTab_(CONSULT_TABS.experts)
    .filter(r => r['번호'] && !/^n/i.test(r['사용'] || 'Y'))
    .map(r => ({ no: String(r['번호']), name: r['이름'] || ('컨설턴트 ' + r['번호']), pin: String(r['비밀번호'] || '') }));
}

function consultAll_() { return pullTable('consults', 0).filter(r => !r.deleted); }
const cActive = r => r.status === 'active';
const cHolds = r => r.status === 'active' || r.status === 'done';   // 자리·1인 1건 계산 (상담 완료도 포함)

/* ---------- 신청 자격: 설명회 신청(확정) 또는 참석 기록 ---------- */
function consultEligibility_() {
  const map = {};                              // personKey → { name, org, receiptNo, sessions: {S001: true} }
  const add = (name, phone, session, info) => {
    const k = cPersonKey(name, phone);
    if (!cNormName(name) || cNormPhone(phone).length < 10 || !session) return;
    const m = map[k] || (map[k] = { name: cNormName(name), org: info.org || '', receiptNo: info.receiptNo || '', projectNo: info.projectNo || '', sessions: {} });
    m.sessions[session] = true;
    if (!m.org && info.org) m.org = info.org;
  };
  readApplicants().forEach(a => {
    if (String(a.status).toUpperCase() === 'CONFIRMED') add(a.name, a.phone, cSessionOf(a), a);
  });
  pullTable('attend', 0).forEach(r => { if (!r.deleted) add(r.name, r.phone, r.session, r); });   // 현장접수·대기 승인 포함
  return map;
}

function consultPerson_(b, elig) {
  const name = cNormName(b.name), phone = cNormPhone(b.phone);
  if (!name || phone.length < 10) return { error: 'input' };
  const p = (elig || consultEligibility_())[cPersonKey(name, phone)];
  if (!p) return { error: 'notEligible' };
  const days = consultDays_().filter(d => d.sessions.some(s => p.sessions[s])).map(d => d.id);
  return { person: p, days, key: cPersonKey(name, phone) };
}

// 설명회 신청이 취소된 사람의 상담은 자동 취소 (1분에 한 번만 검사)
function consultSweep_(force) {
  const cache = CacheService.getScriptCache();
  if (!force && cache.get('c_sweep')) return;
  cache.put('c_sweep', '1', 60);
  const active = consultAll_().filter(r => cActive(r) && r.source !== 'onsite');
  if (!active.length) return;
  const elig = consultEligibility_(), days = consultDays_();
  const now = Date.now();
  active.forEach(r => {
    const p = elig[r.personKey], d = days.find(x => x.id === r.day);
    const ok = p && d && d.sessions.some(s => p.sessions[s]);
    if (!ok) {
      r.status = 'canceled'; r.canceledAt = now; r.canceledAtText = cNowText(now);
      r.cancelBy = 'auto'; r.cancelReason = '설명회 신청 취소';
      upsert('consults', r, false);
    }
  });
  cache.remove('c_board');
}

/* ---------- 신청자용 ---------- */
function consultBoard_(dayId) {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('c_board');
  let base = hit ? JSON.parse(hit) : null;
  if (!base) {
    try { consultSweep_(false); } catch (e) {}
    const experts = consultExperts_();
    const taken = {};                          // day → slot → 신청 수
    consultAll_().filter(cHolds).forEach(r => {
      const d = taken[r.day] || (taken[r.day] = {});
      d[r.slot] = (d[r.slot] || 0) + 1;
    });
    base = { days: consultDays_(), cap: experts.length, slots: CONSULT_SLOTS, taken };
    cache.put('c_board', JSON.stringify(base), 3);   // 많은 사람이 동시에 새로고침해도 3초에 한 번만 시트를 읽음
  }
  return { ok: true, now: Date.now(), days: base.days.map(d => Object.assign({}, d, { lockAt: cLockAt_(d.date), webEnd: cWebEnd_(d.date) })), cap: base.cap, slots: base.slots,
           taken: dayId ? { [dayId]: base.taken[dayId] || {} } : base.taken };
}

function consultMe_(b) {
  const who = consultPerson_(b);
  if (who.error) return { ok: false, error: who.error };
  const mine = consultAll_().filter(r => r.personKey === who.key);
  const booking = mine.find(cHolds) || null;
  const lastCanceled = booking ? null : mine.filter(r => r.status === 'canceled' && r.cancelBy !== 'self')
    .sort((a, c) => (c.canceledAt || 0) - (a.canceledAt || 0))[0] || null;
  const today = Utilities.formatDate(new Date(), CONSULT_TZ, 'yyyy-MM-dd');
  const d = booking && consultDays_().find(x => x.id === booking.day);
  const canMove = false;
  const dd = d ? { lockAt: cLockAt_(d.date), webEnd: cWebEnd_(d.date) } : null;
  return { ok: true, now: Date.now(), name: who.person.name, org: who.person.org, days: who.days, canMove, dayRule: dd,
           booking: booking && consultPublic_(booking), lastCanceled: lastCanceled && consultPublic_(lastCanceled) };
}

const consultPublic_ = r => ({ id: r.id, day: r.day, slot: r.slot, companions: r.companions, question: r.question || '', hasImage: !!r.hasImage,
  status: r.status, createdAtText: r.createdAtText, cancelReason: r.cancelReason || '' });

function consultPickExpert_(dayId, slot, all) {
  const experts = consultExperts_();
  const busy = {}, load = {};
  all.filter(r => cHolds(r) && r.day === dayId).forEach(r => {
    load[r.expert] = (load[r.expert] || 0) + 1;
    if (r.slot === slot) busy[r.expert] = true;
  });
  const free = experts.filter(e => !busy[e.no]);
  free.sort((a, c) => (load[a.no] || 0) - (load[c.no] || 0) || experts.indexOf(a) - experts.indexOf(c));
  return { expert: free[0] || null, cap: experts.length };
}

/* ---------- 신청자 페이지 이용 기간 ----------
   · 행사 D-6일까지: 신청 · 변경 · 취소 · 조회
   · D-5일 0시 ~ 전날 23:59: 조회 · 취소만 (새 설명회 신청 / 새 상담 신청 / 시간 변경 불가)
   · 행사 당일: 조회만. 당일 상담 신청 · 시간 변경 · 취소는 접수데스크에서 관리자 확인 후 처리 */
const WEB_LOCK_DAYS_BEFORE = 5;
const cDayStart_ = date => cAt(typeof date === 'number' ? Utilities.formatDate(new Date(date), CONSULT_TZ, 'yyyy-MM-dd') : date, '00:00');
const cLockAt_ = date => cDayStart_(date) - WEB_LOCK_DAYS_BEFORE * 86400000;      // 이때부터 조회·취소만
const cWebEnd_ = date => cDayStart_(date) - 1;                                     // 전날 23:59:59 까지 취소 가능
function cDayOf_(r) { const d = consultDays_().find(x => x.id === r.day); return d ? d.date : null; }
function consultCheckSlot_(day, slot, now) {
  if (!day) return 'day';
  if (CONSULT_SLOTS.indexOf(slot) < 0) return 'slot';
  if (cAt(day.date, slot) <= now) return 'past';                 // 이미 지난 시간
  return '';
}

function consultCreate_(o, all, now) {
  const pick = consultPickExpert_(o.day, o.slot, all);
  if (!pick.expert) return { ok: false, error: 'full' };
  const r = {
    id: 'C' + now + Math.random().toString(36).slice(2, 6), day: o.day, slot: o.slot,
    expert: pick.expert.no, expertName: pick.expert.name,
    name: o.name, phone: cNormPhone(o.phone), personKey: cPersonKey(o.name, o.phone),
    org: o.org || '', receiptNo: o.receiptNo || '', projectNo: o.projectNo || '',
    companions: Math.max(0, Math.min(20, parseInt(o.companions, 10) || 0)),
    question: String(o.question || '').slice(0, 2000), questionAt: o.question ? cNowText(now) : '',
    status: 'active', source: o.source, createdAt: now, createdAtText: cNowText(now), by: o.by || '',
  };
  upsert('consults', r, false);
  CacheService.getScriptCache().remove('c_board');
  return { ok: true, booking: r };
}

function consultBook_(b, now) {
  const who = consultPerson_(b);
  if (who.error) return { ok: false, error: who.error };
  const days = consultDays_();
  const day = days.find(d => d.id === b.day);
  if (!day || who.days.indexOf(day.id) < 0) return { ok: false, error: 'notEligibleDay' };
  if (day.openAt && now < day.openAt) return { ok: false, error: 'notOpen', openAt: day.openAt, now };
  if (now >= cLockAt_(day.date)) return { ok: false, error: now > cWebEnd_(day.date) ? 'desk' : 'locked' };
  const bad = consultCheckSlot_(day, b.slot, now);
  if (bad) return { ok: false, error: bad };
  const all = consultAll_();
  const mine = all.find(r => cHolds(r) && r.personKey === who.key);
  if (mine) return { ok: false, error: 'already', booking: consultPublic_(mine) };     // 1인 1건 (상담 완료 포함)
  const res = consultCreate_({ day: day.id, slot: b.slot, name: who.person.name, phone: b.phone, org: who.person.org,
    receiptNo: who.person.receiptNo, projectNo: who.person.projectNo, companions: b.companions, source: 'web' }, all, now);
  return res.ok ? { ok: true, booking: consultPublic_(res.booking) } : res;
}

function consultQuestion_(b) {
  const who = consultPerson_(b);
  if (who.error) return { ok: false, error: who.error };
  const r = consultAll_().find(x => x.id === b.id && x.personKey === who.key && cActive(x));
  if (!r) return { ok: false, error: 'notFound' };
  const qd = cDayOf_(r); if (qd && Date.now() > cWebEnd_(qd)) return { ok: false, error: 'desk' };
  r.question = String(b.question || '').slice(0, 2000);
  r.questionAt = cNowText(Date.now());
  if (b.companions !== undefined) r.companions = Math.max(0, Math.min(20, parseInt(b.companions, 10) || 0));
  upsert('consults', r, false);
  return { ok: true, booking: consultPublic_(r) };
}

function consultCancel_(b, now) {
  const who = consultPerson_(b);
  if (who.error) return { ok: false, error: who.error };
  const r = consultAll_().find(x => x.id === b.id && x.personKey === who.key && cActive(x));
  if (!r) return { ok: false, error: 'notFound' };
  const cd = cDayOf_(r); if (cd && now > cWebEnd_(cd)) return { ok: false, error: 'desk' };      // 당일 취소는 접수데스크에서
  r.status = 'canceled'; r.canceledAt = now; r.canceledAtText = cNowText(now);
  r.cancelBy = 'self'; r.cancelReason = '신청자 취소';
  upsert('consults', r, false);
  CacheService.getScriptCache().remove('c_board');
  return { ok: true };
}

/* ---------- 상담 시간 변경 ---------- */
const cDateKey = v => { const m = String(v).match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/); return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : ''; };
// 상담일 회차에 설명회 참석(데스크 접수) 기록이 있는지
function consultAttended_(key, day) {
  return pullTable('attend', 0).some(r => !r.deleted && cPersonKey(r.name, r.phone) === key && day.sessions.indexOf(r.session) >= 0);
}
// 같은 상담을 다른 빈 시간으로 옮김 (가능하면 같은 연구비 컨설턴트 유지)
function consultMove_(r, slot, now, by) {
  if (r.slot === slot) return { ok: false, error: 'same' };
  const day = consultDays_().find(d => d.id === r.day);
  const bad = consultCheckSlot_(day, slot, now);
  if (bad) return { ok: false, error: bad };
  const all = consultAll_().filter(x => x.id !== r.id);
  const busy = all.filter(x => cHolds(x) && x.day === r.day && x.slot === slot).map(x => x.expert);
  let ex = consultExperts_().find(e => e.no === r.expert && busy.indexOf(e.no) < 0);
  if (!ex) ex = consultPickExpert_(r.day, slot, all).expert;
  if (!ex) return { ok: false, error: 'full' };
  r.history = (r.history || []).concat([{ from: r.slot, fromExpert: r.expertName, to: slot, toExpert: ex.name, at: cNowText(now), by }]);
  r.slot = slot; r.expert = ex.no; r.expertName = ex.name;
  upsert('consults', r, false);
  CacheService.getScriptCache().remove('c_board');
  return { ok: true, booking: r };
}
// 신청자 본인 시간 변경: 사용 안 함 (D-5부터 신청자는 조회·취소만)
function consultMoveSelf_(b, now) {
  return { ok: false, error: 'desk' };                 // 당일 시간 변경은 접수데스크에서 관리자 확인 후 처리
}
function consultStaffMove_(b, now) {
  const a = consultAuth_(b);
  if (!a || a.role !== 'admin') return { ok: false, error: 'auth' };
  const r = consultAll_().find(x => x.id === b.id && cActive(x));
  if (!r) return { ok: false, error: 'notFound' };
  return consultMove_(r, String(b.slot), now, '관리자');
}

/* ---------- 첨부 이미지 (신청자 1장) ---------- */
// '상담첨부' 탭에 base64를 4만 자씩 나눠 저장 (한 칸 5만 자 제한). 이미지는 브라우저에서 줄여서 보냄
const C_IMG_TAB = '상담첨부', C_IMG_MAX = 1400000;   // base64 약 1MB까지
function cImgSheet_() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName(C_IMG_TAB);
  if (!sh) { sh = ss.insertSheet(C_IMG_TAB); sh.getRange(1, 1, 1, 3).setValues([['id', '순서', 'data']]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return sh;
}
function cImgRows_(sh, id) {
  const last = sh.getLastRow(); if (last < 2) return [];
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  const out = []; ids.forEach((v, i) => { if (String(v[0]) === id) out.push(i + 2); });
  return out;
}
function cImgDelete_(id) { const sh = cImgSheet_(); cImgRows_(sh, id).reverse().forEach(r => sh.deleteRow(r)); }
function consultImagePut_(b) {
  const who = consultPerson_(b);
  if (who.error) return { ok: false, error: who.error };
  const r = consultAll_().find(x => x.id === b.id && x.personKey === who.key && cActive(x));
  if (!r) return { ok: false, error: 'notFound' };
  { const dd = cDayOf_(r); if (dd && Date.now() > cWebEnd_(dd)) return { ok: false, error: 'desk' }; }
  const m = String(b.data || '').match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return { ok: false, error: 'image' };
  if (m[0].length > C_IMG_MAX) return { ok: false, error: 'imageSize' };
  cImgDelete_(r.id);
  const sh = cImgSheet_(), parts = [];
  for (let i = 0; i < m[0].length; i += 40000) parts.push([r.id, parts.length, m[0].slice(i, i + 40000)]);
  sh.getRange(sh.getLastRow() + 1, 1, parts.length, 3).setNumberFormat('@').setValues(parts);
  r.hasImage = true; r.imageAt = cNowText(Date.now());
  upsert('consults', r, false);
  return { ok: true, booking: consultPublic_(r) };
}
function consultImageDel_(b) {
  const who = consultPerson_(b);
  if (who.error) return { ok: false, error: who.error };
  const r = consultAll_().find(x => x.id === b.id && x.personKey === who.key && cActive(x));
  if (!r) return { ok: false, error: 'notFound' };
  { const dd = cDayOf_(r); if (dd && Date.now() > cWebEnd_(dd)) return { ok: false, error: 'desk' }; }
  cImgDelete_(r.id); r.hasImage = false; r.imageAt = '';
  upsert('consults', r, false);
  return { ok: true, booking: consultPublic_(r) };
}
function consultStaffImage_(b) {
  const a = consultAuth_(b);
  if (!a) return { ok: false, error: 'auth' };
  const r = consultAll_().find(x => x.id === b.id);
  if (!r) return { ok: false, error: 'notFound' };
  if (a.role === 'expert' && r.expert !== a.expert.no) return { ok: false, error: 'auth' };
  const sh = cImgSheet_(), rows = cImgRows_(sh, r.id);
  if (!rows.length) return { ok: false, error: 'noImage' };
  const v = rows.map(n => sh.getRange(n, 2, 1, 2).getValues()[0]).sort((x, y) => x[0] - y[0]).map(x => x[1]).join('');
  return { ok: true, data: v };
}

/* ---------- 불참 · 상담 내용 (연구비 컨설턴트는 자기 상담만) ---------- */
function consultStaffNoshow_(b, now) {
  const a = consultAuth_(b);
  if (!a) return { ok: false, error: 'auth' };
  const r = consultAll_().find(x => x.id === b.id);
  if (!r || (b.undo ? r.status !== 'noshow' : r.status !== 'active')) return { ok: false, error: 'notFound' };
  if (a.role === 'expert' && r.expert !== a.expert.no) return { ok: false, error: 'auth' };
  if (b.undo) {                                // 불참 취소: 그 사이 자리가 차지 않았을 때만 되돌림
    const all = consultAll_();
    if (all.some(x => x.id !== r.id && cHolds(x) && x.day === r.day && x.slot === r.slot && x.expert === r.expert)) return { ok: false, error: 'taken' };
    if (all.some(x => x.id !== r.id && cHolds(x) && x.personKey === r.personKey)) return { ok: false, error: 'already' };
    r.status = 'active'; r.noshowAt = ''; r.noshowAtText = ''; r.noshowBy = '';
  } else {
    r.status = 'noshow'; r.noshowAt = now; r.noshowAtText = cNowText(now); r.noshowBy = a.role === 'admin' ? '관리자' : '컨설턴트 ' + a.expert.name;
  }
  upsert('consults', r, false);
  CacheService.getScriptCache().remove('c_board');
  return { ok: true, booking: r };
}
function consultStaffNote_(b, now) {
  const a = consultAuth_(b);
  if (!a) return { ok: false, error: 'auth' };
  const r = consultAll_().find(x => x.id === b.id);
  if (!r) return { ok: false, error: 'notFound' };
  if (a.role === 'expert' && r.expert !== a.expert.no) return { ok: false, error: 'auth' };
  r.note = String(b.note || '').slice(0, 8000); r.noteAt = cNowText(now); r.noteBy = a.role === 'admin' ? '관리자' : '컨설턴트 ' + a.expert.name;
  upsert('consults', r, false);
  return { ok: true, booking: r };
}

/* ---------- 연구비 컨설턴트·관리자용 ---------- */
// 관리자: 접수데스크와 같은 비밀키(API_KEY) / 연구비 컨설턴트: 번호 + 개인 비밀번호
function consultAuth_(b) {
  if (b.key && b.key === API_KEY) return { role: 'admin' };
  if (b.expert && b.pin) {
    const e = consultExperts_().find(x => x.no === String(b.expert));
    if (e && e.pin && e.pin === String(b.pin)) return { role: 'expert', expert: e };
  }
  return null;
}

function consultStaffLogin_(b) {
  const a = consultAuth_(b);
  if (!a) return { ok: false, error: 'auth' };
  return { ok: true, role: a.role, me: a.expert ? { no: a.expert.no, name: a.expert.name } : null,
           experts: consultExperts_().map(e => ({ no: e.no, name: e.name })), days: consultDays_(), slots: CONSULT_SLOTS };
}

function consultStaffList_(b) {
  const a = consultAuth_(b);
  if (!a) return { ok: false, error: 'auth' };
  try { consultSweep_(false); } catch (e) {}
  let list = consultAll_().filter(r => !b.day || r.day === b.day);
  if (a.role === 'expert') list = list.filter(r => r.expert === a.expert.no);      // 연구비 컨설턴트는 자기 상담만
  return { ok: true, now: Date.now(), list, experts: consultExperts_().map(e => ({ no: e.no, name: e.name })) };
}

function consultStaffCancel_(b, now) {
  const a = consultAuth_(b);
  if (!a) return { ok: false, error: 'auth' };
  const r = consultAll_().find(x => x.id === b.id);
  if (!r || !cActive(r)) return { ok: false, error: 'notFound' };
  if (a.role === 'expert' && r.expert !== a.expert.no) return { ok: false, error: 'auth' };
  r.status = 'canceled'; r.canceledAt = now; r.canceledAtText = cNowText(now);
  r.cancelBy = a.role === 'admin' ? '관리자' : '컨설턴트 ' + a.expert.name;
  r.cancelReason = String(b.reason || '노쇼');
  upsert('consults', r, false);
  CacheService.getScriptCache().remove('c_board');
  return { ok: true };
}

// 상담 완료 처리 (연구비 컨설턴트는 자기 상담만) · undo: true 면 완료 취소
function consultStaffDone_(b, now) {
  const a = consultAuth_(b);
  if (!a) return { ok: false, error: 'auth' };
  const r = consultAll_().find(x => x.id === b.id);
  if (!r || (b.undo ? r.status !== 'done' : r.status !== 'active')) return { ok: false, error: 'notFound' };
  if (a.role === 'expert' && r.expert !== a.expert.no) return { ok: false, error: 'auth' };
  if (b.undo) { r.status = 'active'; r.doneAt = ''; r.doneAtText = ''; r.doneBy = ''; }
  else { r.status = 'done'; r.doneAt = now; r.doneAtText = cNowText(now); r.doneBy = a.role === 'admin' ? '관리자' : '컨설턴트 ' + a.expert.name; }
  upsert('consults', r, false);
  CacheService.getScriptCache().remove('c_board');
  return { ok: true, booking: r };
}

// 설명회 당일 현장 상담 접수 (관리자): 남은 자리만, 명단 확인 없이 받을 수 있음
function consultStaffBook_(b, now) {
  const a = consultAuth_(b);
  if (!a || a.role !== 'admin') return { ok: false, error: 'auth' };
  const day = consultDays_().find(d => d.id === b.day);
  const bad = consultCheckSlot_(day, b.slot, now);
  if (bad) return { ok: false, error: bad };
  if (!cNormName(b.name) || cNormPhone(b.phone).length < 10) return { ok: false, error: 'input' };
  const all = consultAll_();
  const key = cPersonKey(b.name, b.phone);
  const mine = all.find(r => cHolds(r) && r.personKey === key);
  if (mine) return { ok: false, error: 'already', booking: mine };
  const p = consultEligibility_()[key] || {};
  return consultCreate_({ day: day.id, slot: b.slot, name: cNormName(b.name), phone: b.phone, org: b.org || p.org || '',
    receiptNo: p.receiptNo || '', projectNo: b.projectNo || p.projectNo || '', companions: b.companions,
    question: b.question, source: 'onsite', by: '관리자' }, all, now);
}

/* 설치 확인용: 편집기에서 한 번 실행하면 상담 탭 3개를 만들고 설정을 점검합니다 */
function consultSetup() {
  cTab_(CONSULT_TABS.config, ['일정ID', '일정명', '날짜', '장소', '대상회차', '신청시작', '사용'], [
    ['C1', '대전', '2026-12-01', 'KTX 대전역 우암홀', 'S001,S002', '2026-11-20 10:00', 'Y'],
    ['C2', '부산', '2026-12-03', 'KTX 부산역 회의실 201호', 'S003,S004', '2026-11-20 10:00', 'Y'],
  ]);
  const pin = () => String(Math.floor(100000 + Math.random() * 900000));
  cTab_(CONSULT_TABS.experts, ['번호', '이름', '비밀번호', '사용'],
    [1, 2, 3, 4, 5, 6, 7, 8].map(n => [String(n), '컨설턴트 ' + n, pin(), 'Y']));
  sheetOf('consults');
  Logger.log('상담 일정: ' + JSON.stringify(consultDays_()));
  Logger.log('연구비 컨설턴트 ' + consultExperts_().length + '명 → 시간대당 정원 ' + consultExperts_().length + '팀, 하루 ' + CONSULT_SLOTS.length + '타임');
  Logger.log('신청 가능 인원(설명회 확정·참석): ' + Object.keys(consultEligibility_()).length + '명');
}
