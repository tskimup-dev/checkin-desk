/**
 * 설명회 참석 신청 — 같은 Apps Script 프로젝트에 '스크립트 추가'로 함께 넣어 주세요.
 *
 * 기존 신청 시트와 같은 탭·같은 열 이름을 그대로 씁니다 (접수데스크·상담 신청이 바로 읽음)
 *  - 회차관리   : 회차ID | 회차명 | 행사일시 | 장소 | 정원 | 접수시작 | 접수마감 | 운영상태 | (대기정원)
 *  - 신청자     : 접수번호 | 신청일시 | 회차ID | 과제번호 | 성명 | 휴대폰번호 | 이메일주소 | 상태 | 취소일시 | 개인정보동의 | 동의일시 | 연구개발기관명 | 전문기관
 *  - 대기자     : 대기접수번호 | 접수일시 | 회차ID | 발급순번 | 과제번호 | 전문기관 | 연구개발기관명 | 성명 | 휴대폰번호 | 이메일주소 | 상태 | 취소일시 | 승인일시 | 확정접수번호
 *  - 과제목록   : 과제번호 | 신청가능 | 전문기관   (없거나 비어 있으면 과제번호 확인을 건너뜀)
 *  - 과제기관목록: 과제번호 | 연구개발기관명      (기관명 자동 제안용, 없어도 됨)
 *  - 관리이력   : 처리일시 | 접수번호 | 작업유형 | 이전값 | 변경값 | 처리자 | 비고
 *
 * 규칙
 *  - 1인 1회차 (휴대폰번호 기준, 신청·대기 모두 포함)
 *  - 정원이 차면 대기 접수 (회차별 대기정원, 기본 20명). 대기자는 관리자가 확정해야 참석 확정
 *  - 취소로 빈자리가 생겨도 대기자가 있으면 새 신청은 대기로 받음 (대기자 우선 배정)
 *  - 본인 취소: 행사일 5일 전까지 (그 이후는 관리자에게 문의)
 *  - 설명회 신청을 취소하면 1:1 맞춤 상담 신청도 즉시 취소
 */
const REG = {
  cancelDaysBefore: 1,                 // 행사 전날 23:59까지 본인 취소 가능 (D-5부터는 조회·취소만: Consult.gs WEB_LOCK_DAYS_BEFORE)
  waitCapDefault: 20,                  // 회차관리에 '대기정원' 열이 없을 때
  receiptPrefix: 'Tsrnd_',
  tabs: { sessions: '회차관리', apps: '신청자', waits: '대기자', projects: '과제목록', projOrgs: '과제기관목록', log: '관리이력' },
  appCols: ['접수번호', '신청일시', '회차ID', '과제번호', '성명', '휴대폰번호', '이메일주소', '상태', '취소일시', '개인정보동의', '동의일시', '연구개발기관명', '전문기관'],
  waitCols: ['대기접수번호', '접수일시', '회차ID', '발급순번', '과제번호', '전문기관', '연구개발기관명', '성명', '휴대폰번호', '이메일주소', '상태', '취소일시', '승인일시', '확정접수번호'],
  sessCols: ['회차ID', '회차명', '행사일시', '장소', '정원', '접수시작', '접수마감', '운영상태', '대기정원'],
  logCols: ['처리일시', '접수번호', '작업유형', '이전값', '변경값', '처리자', '비고'],
};

/* ---------- 진입점 ---------- */
function regGet_(p) {
  if (p.action === 'r_board') return regBoard_();
  return { ok: false, error: 'action' };
}

function regPost_(b) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);                       // 도착 순서대로 한 건씩 → 정원·대기 선착순
  try {
    const now = Date.now();
    switch (b.action) {
      case 'r_project': return regProject_(b.projectNo);
      case 'r_apply':   return regApply_(b, now);
      case 'r_my':      return regMy_(b, now);
      case 'r_cancel':  return regCancel_(b, now);
      case 'r_admin_list':    return regAdmin_(b) || regAdminList_(b, now);
      case 'r_admin_cancel':  return regAdmin_(b) || regAdminCancel_(b, now);
      case 'r_admin_change':  return regAdmin_(b) || regAdminChange_(b, now);
      case 'r_admin_approve': return regAdmin_(b) || regAdminApprove_(b, now);
      default: return { ok: false, error: 'action' };
    }
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  } finally {
    lock.releaseLock();
  }
}
const regAdmin_ = b => (b.key && b.key === API_KEY) ? null : { ok: false, error: 'auth' };

/* ---------- 시트 읽기·쓰기 ---------- */
function regSheet_(name, cols) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName(name);
  if (!sh && cols) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
const regTxt = v => v instanceof Date ? Utilities.formatDate(v, CONSULT_TZ, 'yyyy-MM-dd HH:mm:ss') : String(v == null ? '' : v).trim();
const regMs = v => v instanceof Date ? v.getTime() : (cParseDateTime(v) || 0);

// 탭 전체를 {열이름: 값} 객체로 (행 번호 _r 포함)
function regRead_(name, cols) {
  const sh = regSheet_(name, cols);
  if (!sh) return { sh: null, H: [], rows: [] };
  const last = sh.getLastRow(), lastC = Math.max(sh.getLastColumn(), 1);
  if (last < 1) return { sh, H: cols || [], rows: [] };
  const v = sh.getRange(1, 1, last, lastC).getValues();
  const H = v[0].map(h => String(h).replace(/\s/g, ''));
  const rows = v.slice(1).map((r, i) => { const o = { _r: i + 2 }; H.forEach((h, j) => { if (h) o[h] = r[j]; }); return o; })
    .filter(o => H.some(h => h && String(o[h] == null ? '' : o[h]) !== ''));
  return { sh, H, rows };
}
function regAppend_(T, obj) {
  const vals = T.H.map(h => obj[h] == null ? '' : String(obj[h]));
  const row = T.sh.getLastRow() + 1;
  T.sh.getRange(row, 1, 1, vals.length).setNumberFormat('@').setValues([vals]);   // 휴대폰·과제번호 앞자리 0 유지
}
function regUpdate_(T, rowObj, changes) {
  Object.keys(changes).forEach(h => {
    const c = T.H.indexOf(h);
    if (c >= 0) T.sh.getRange(rowObj._r, c + 1).setNumberFormat('@').setValues([[String(changes[h])]]);
    rowObj[h] = changes[h];
  });
}
function regLog_(no, type, before, after, by, memo) {
  const T = regRead_(REG.tabs.log, REG.logCols);
  regAppend_(T, { '처리일시': cNowText(Date.now()), '접수번호': no, '작업유형': type, '이전값': before, '변경값': after, '처리자': by, '비고': memo || '' });
}

/* ---------- 회차 ---------- */
function regSessions_() {
  return regRead_(REG.tabs.sessions, REG.sessCols).rows.filter(r => regTxt(r['회차ID'])).map(r => {
    const at = regMs(r['행사일시']);
    return {
      id: regTxt(r['회차ID']).toUpperCase(), name: regTxt(r['회차명']), at, atText: regTxt(r['행사일시']), place: regTxt(r['장소']),
      cap: parseInt(r['정원'], 10) || 0, openAt: regMs(r['접수시작']), closeAt: regMs(r['접수마감']),
      status: regTxt(r['운영상태']).toUpperCase() || 'OPEN', waitCap: r['대기정원'] === '' || r['대기정원'] == null ? REG.waitCapDefault : (parseInt(r['대기정원'], 10) || 0),
    };
  });
}
const regStatus = v => regTxt(v).toUpperCase();
const regPhone = v => cNormPhone(regTxt(v));

function regState_(now) {
  const A = regRead_(REG.tabs.apps, REG.appCols), W = regRead_(REG.tabs.waits, REG.waitCols);
  const sessions = regSessions_().map(s => {
    const applied = A.rows.filter(r => regTxt(r['회차ID']).toUpperCase() === s.id && regStatus(r['상태']) === 'CONFIRMED').length;
    const waiting = W.rows.filter(r => regTxt(r['회차ID']).toUpperCase() === s.id && regStatus(r['상태']) === 'WAITING').length;
    const left = Math.max(0, s.cap - applied);
    const lockAt = s.at ? cLockAt_(s.at) : 0;
    const phase = s.status !== 'OPEN' ? 'closed' : (s.openAt && now < s.openAt) ? 'before' : (s.closeAt && now > s.closeAt) ? 'closed'
      : (lockAt && now >= lockAt) ? 'locked'
      : (left > 0 && waiting === 0) ? 'open' : waiting < s.waitCap ? 'wait' : 'full';   // 대기자가 있으면 빈자리는 대기자 우선
    return Object.assign({}, s, { applied, waiting, left, phase, lockAt });
  });
  return { A, W, sessions };
}

function regBoard_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('r_board');
  if (hit) return JSON.parse(hit);
  const now = Date.now();
  const st = regState_(now);
  const o = { ok: true, now, cancelDaysBefore: REG.cancelDaysBefore, lockDaysBefore: WEB_LOCK_DAYS_BEFORE,
    sessions: st.sessions.map(s => ({ id: s.id, name: s.name, at: s.at, place: s.place, cap: s.cap, applied: s.applied, left: s.left,
      waitCap: s.waitCap, waiting: s.waiting, openAt: s.openAt, closeAt: s.closeAt, lockAt: s.lockAt, phase: s.phase })) };
  cache.put('r_board', JSON.stringify(o), 3);
  return o;
}
const regBust_ = () => { const c = CacheService.getScriptCache(); c.remove('r_board'); c.remove('c_board'); };

/* ---------- 과제번호 확인 ---------- */
const regProjNorm = v => regTxt(v).replace(/\s/g, '').toUpperCase();
function regProject_(projectNo) {
  const no = regProjNorm(projectNo);
  if (!no) return { ok: false, error: 'input' };
  const P = regRead_(REG.tabs.projects);
  const orgs = regRead_(REG.tabs.projOrgs).rows.filter(r => regProjNorm(r['과제번호']) === no).map(r => regTxt(r['연구개발기관명'])).filter(Boolean);
  if (!P.rows.length) return { ok: true, eligible: true, unchecked: true, orgs };      // 과제목록이 없으면 확인 생략
  const hit = P.rows.find(r => regProjNorm(r['과제번호']) === no);
  if (!hit || /^n/i.test(regTxt(hit['신청가능']))) return { ok: true, eligible: false };
  return { ok: true, eligible: true, agency: regTxt(hit['전문기관']), orgs };
}

/* ---------- 신청 ---------- */
const regReceiptSeq = (rows, key, sid) => rows.reduce((m, r) => {
  const t = regTxt(r[key]); const mm = t.match(new RegExp(sid + '_(\\d+)$', 'i'));
  return mm ? Math.max(m, +mm[1]) : m;
}, 0);
const pad3 = n => ('00' + n).slice(-3);

function regApply_(b, now) {
  const name = cNormName(b.name), phone = cNormPhone(b.phone), email = String(b.email || '').trim();
  const projectNo = regTxt(b.projectNo), org = String(b.org || '').trim(), agency = String(b.agency || '').trim();
  if (!name || phone.length < 10 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !projectNo || !org || !agency) return { ok: false, error: 'input' };
  if (!b.consent) return { ok: false, error: 'consent' };
  const pj = regProject_(projectNo);
  if (pj.ok && !pj.eligible) return { ok: false, error: 'project' };

  const st = regState_(now);
  const s = st.sessions.find(x => x.id === String(b.session || '').toUpperCase());
  if (!s) return { ok: false, error: 'session' };
  if (s.phase === 'before') return { ok: false, error: 'notOpen', openAt: s.openAt, now };
  if (s.phase === 'closed') return { ok: false, error: 'closed' };
  if (s.phase === 'locked') return { ok: false, error: 'locked' };

  // 1인 1회차: 같은 휴대폰번호로 신청(확정) 또는 대기 중인 건이 있으면 불가
  const dupA = st.A.rows.find(r => regPhone(r['휴대폰번호']) === phone && regStatus(r['상태']) === 'CONFIRMED');
  const dupW = st.W.rows.find(r => regPhone(r['휴대폰번호']) === phone && regStatus(r['상태']) === 'WAITING');
  if (dupA || dupW) {
    const d = dupA || dupW;
    return { ok: false, error: 'dup', session: regTxt(d['회차ID']), kind: dupA ? 'confirmed' : 'waiting' };
  }
  const nowText = cNowText(now);
  const ym = Utilities.formatDate(new Date(s.at || now), CONSULT_TZ, 'yyyyMM');
  if (s.phase === 'open') {
    const no = REG.receiptPrefix + ym + '_' + s.id + '_' + pad3(regReceiptSeq(st.A.rows, '접수번호', s.id) + 1);
    regAppend_(st.A, { '접수번호': no, '신청일시': nowText, '회차ID': s.id, '과제번호': projectNo, '성명': name, '휴대폰번호': phone,
      '이메일주소': email, '상태': 'CONFIRMED', '개인정보동의': 'Y', '동의일시': nowText, '연구개발기관명': org, '전문기관': agency });
    regLog_(no, 'APPLY', '', s.id + ' / CONFIRMED', '신청자', '');
    regBust_();
    return { ok: true, kind: 'confirmed', receiptNo: no, session: s.id, at: nowText };
  }
  if (s.phase === 'wait') {
    const seq = regReceiptSeq(st.W.rows, '대기접수번호', s.id) + 1;
    const no = 'WAIT_' + s.id + '_' + pad3(seq);
    regAppend_(st.W, { '대기접수번호': no, '접수일시': nowText, '회차ID': s.id, '발급순번': seq, '과제번호': projectNo, '전문기관': agency,
      '연구개발기관명': org, '성명': name, '휴대폰번호': phone, '이메일주소': email, '상태': 'WAITING' });
    regLog_(no, 'WAITLIST_APPLY', '', s.id + ' / WAITING', '신청자', '');
    regBust_();
    const order = st.W.rows.filter(r => regTxt(r['회차ID']).toUpperCase() === s.id && regStatus(r['상태']) === 'WAITING').length + 1;
    return { ok: true, kind: 'waiting', receiptNo: no, session: s.id, order, at: nowText };
  }
  return { ok: false, error: 'full' };
}

/* ---------- 내 신청 조회·취소 ---------- */
function regMine_(st, name, phone) {
  const me = r => cNormName(regTxt(r['성명'])) === name && regPhone(r['휴대폰번호']) === phone;
  const S = id => st.sessions.find(s => s.id === regTxt(id).toUpperCase()) || {};
  const list = [];
  st.A.rows.filter(me).forEach(r => list.push({ kind: 'confirmed', receiptNo: regTxt(r['접수번호']), session: regTxt(r['회차ID']).toUpperCase(),
    status: regStatus(r['상태']), at: regTxt(r['신청일시']), canceledAt: regTxt(r['취소일시']), org: regTxt(r['연구개발기관명']), projectNo: regTxt(r['과제번호']), email: regTxt(r['이메일주소']), _row: r }));
  st.W.rows.filter(me).forEach(r => {
    const sid = regTxt(r['회차ID']).toUpperCase();
    const ahead = st.W.rows.filter(x => regTxt(x['회차ID']).toUpperCase() === sid && regStatus(x['상태']) === 'WAITING' && (+x['발급순번'] || 0) < (+r['발급순번'] || 0)).length;
    list.push({ kind: 'waiting', receiptNo: regTxt(r['대기접수번호']), session: sid, status: regStatus(r['상태']), seq: +r['발급순번'] || 0,
      order: regStatus(r['상태']) === 'WAITING' ? ahead + 1 : 0, at: regTxt(r['접수일시']), canceledAt: regTxt(r['취소일시']),
      confirmedNo: regTxt(r['확정접수번호']), org: regTxt(r['연구개발기관명']), projectNo: regTxt(r['과제번호']), email: regTxt(r['이메일주소']), _row: r });
  });
  list.forEach(x => { const s = S(x.session); x.sessionName = s.name || x.session; x.sessionAt = s.at || 0; x.place = s.place || ''; });
  return list;
}
const regCancelDeadline = at => cDayStart_(at) - (REG.cancelDaysBefore - 1) * 86400000 - 1;   // 행사 전날 23:59:59 (서울)

function regMy_(b, now) {
  const name = cNormName(b.name), phone = cNormPhone(b.phone);
  if (!name || phone.length < 10) return { ok: false, error: 'input' };
  const st = regState_(now);
  const list = regMine_(st, name, phone).map(x => {
    const active = x.status === 'CONFIRMED' || x.status === 'WAITING';
    const deadline = x.sessionAt ? regCancelDeadline(x.sessionAt) : 0;
    const o = Object.assign({}, x, { active, cancelable: active && (!deadline || now <= deadline), deadline });
    delete o._row;
    return o;
  }).sort((a, c) => (c.active - a.active) || String(c.at).localeCompare(String(a.at)));
  let consult = null;
  try { consult = consultAll_().find(r => cActive(r) && r.personKey === cPersonKey(name, phone)) || null; } catch (e) {}
  return { ok: true, now, list, consult: consult && consultPublic_(consult) };
}

function regDoCancel_(st, x, now, by, memo) {
  const T = x.kind === 'confirmed' ? st.A : st.W;
  regUpdate_(T, x._row, { '상태': 'CANCELED', '취소일시': cNowText(now) });
  regLog_(x.receiptNo, x.kind === 'confirmed' ? (by === '신청자' ? 'SELF_CANCEL' : 'CANCEL') : (by === '신청자' ? 'WAITLIST_SELF_CANCELED' : 'WAITLIST_ADMIN_CANCELED'),
    x.session + ' / ' + x.status, x.session + ' / CANCELED', by, memo || '');
  // 남은 신청이 없으면 1:1 맞춤 상담도 즉시 취소
  const name = cNormName(regTxt(x._row['성명'])), phone = regPhone(x._row['휴대폰번호']);
  const still = regMine_(st, name, phone).some(y => y.status === 'CONFIRMED' || y.status === 'WAITING');
  if (!still) {
    try {
      consultAll_().filter(r => cActive(r) && r.personKey === cPersonKey(name, phone)).forEach(r => {
        r.status = 'canceled'; r.canceledAt = now; r.canceledAtText = cNowText(now); r.cancelBy = 'auto'; r.cancelReason = '설명회 신청 취소';
        upsert('consults', r, false);
      });
    } catch (e) {}
  }
  regBust_();
}

function regCancel_(b, now) {
  const name = cNormName(b.name), phone = cNormPhone(b.phone);
  const st = regState_(now);
  const x = regMine_(st, name, phone).find(y => y.receiptNo === String(b.receiptNo) && (y.status === 'CONFIRMED' || y.status === 'WAITING'));
  if (!x) return { ok: false, error: 'notFound' };
  if (x.sessionAt && now > regCancelDeadline(x.sessionAt)) return { ok: false, error: 'deadline' };
  regDoCancel_(st, x, now, '신청자', '본인 취소');
  return { ok: true };
}

/* ---------- 관리자 ---------- */
function regAdminList_(b, now) {
  const st = regState_(now);
  const pick = (r, cols) => { const o = {}; cols.forEach(c => o[c] = regTxt(r[c])); return o; };
  return { ok: true, now, sessions: st.sessions,
    apps: st.A.rows.map(r => pick(r, REG.appCols)), waits: st.W.rows.map(r => pick(r, REG.waitCols)) };
}
function regFind_(st, no) {
  const a = st.A.rows.find(r => regTxt(r['접수번호']) === no);
  if (a) return { kind: 'confirmed', receiptNo: no, session: regTxt(a['회차ID']).toUpperCase(), status: regStatus(a['상태']), _row: a };
  const w = st.W.rows.find(r => regTxt(r['대기접수번호']) === no);
  if (w) return { kind: 'waiting', receiptNo: no, session: regTxt(w['회차ID']).toUpperCase(), status: regStatus(w['상태']), _row: w };
  return null;
}
function regAdminCancel_(b, now) {
  const st = regState_(now), x = regFind_(st, String(b.receiptNo));
  if (!x || (x.status !== 'CONFIRMED' && x.status !== 'WAITING')) return { ok: false, error: 'notFound' };
  regDoCancel_(st, x, now, '관리자', b.memo || '관리자 취소');
  return { ok: true };
}
function regAdminChange_(b, now) {                    // 확정 신청자의 회차 변경 (접수번호는 그대로)
  const st = regState_(now), x = regFind_(st, String(b.receiptNo));
  const to = st.sessions.find(s => s.id === String(b.toSession || '').toUpperCase());
  if (!x || x.kind !== 'confirmed' || x.status !== 'CONFIRMED' || !to) return { ok: false, error: 'notFound' };
  if (to.left <= 0 && !b.force) return { ok: false, error: 'toFull' };
  regUpdate_(st.A, x._row, { '회차ID': to.id });
  regLog_(x.receiptNo, 'SESSION_CHANGE', x.session, to.id, '관리자', b.memo || '');
  regBust_();
  return { ok: true };
}
function regAdminApprove_(b, now) {                   // 대기자 → 참석 확정 (새 접수번호 발급)
  const st = regState_(now), x = regFind_(st, String(b.receiptNo));
  if (!x || x.kind !== 'waiting' || x.status !== 'WAITING') return { ok: false, error: 'notFound' };
  const s = st.sessions.find(y => y.id === x.session) || {};
  if (s.left <= 0 && !b.force) return { ok: false, error: 'toFull' };
  const w = x._row, nowText = cNowText(now);
  const ym = Utilities.formatDate(new Date(s.at || now), CONSULT_TZ, 'yyyyMM');
  const no = REG.receiptPrefix + ym + '_' + x.session + '_' + pad3(regReceiptSeq(st.A.rows, '접수번호', x.session) + 1);
  regAppend_(st.A, { '접수번호': no, '신청일시': nowText, '회차ID': x.session, '과제번호': regTxt(w['과제번호']), '성명': regTxt(w['성명']),
    '휴대폰번호': regPhone(w['휴대폰번호']), '이메일주소': regTxt(w['이메일주소']), '상태': 'CONFIRMED', '개인정보동의': 'Y', '동의일시': regTxt(w['접수일시']),
    '연구개발기관명': regTxt(w['연구개발기관명']), '전문기관': regTxt(w['전문기관']) });
  regUpdate_(st.W, w, { '상태': 'APPROVED', '승인일시': nowText, '확정접수번호': no });
  regLog_(x.receiptNo, 'WAITLIST_APPROVED', x.session + ' / WAITING', no + ' / CONFIRMED', '관리자', b.memo || '');
  regBust_();
  return { ok: true, receiptNo: no };
}

/* 설치 확인용: 편집기에서 실행하면 신청 탭을 만들고 회차 현황을 보여 줍니다 */
function registerSetup() {
  regSheet_(REG.tabs.sessions, REG.sessCols); regSheet_(REG.tabs.apps, REG.appCols); regSheet_(REG.tabs.waits, REG.waitCols); regSheet_(REG.tabs.log, REG.logCols);
  const st = regState_(Date.now());
  st.sessions.forEach(s => Logger.log(`${s.id} ${s.name} 정원 ${s.cap} · 신청 ${s.applied} · 잔여 ${s.left} · 대기 ${s.waiting}/${s.waitCap} · ${s.phase}`));
  Logger.log('과제목록 ' + regRead_(REG.tabs.projects).rows.length + '건 (없으면 과제번호 확인 생략)');
}
