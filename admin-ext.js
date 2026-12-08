/* 관리데스크 추가 메뉴: 설명회 신청 현황 · 1:1 맞춤 상담 현황 · 연구비 컨설턴트 로그인
 * admin.html의 본 스크립트(state, api, $, esc, askPin, download, fileStamp …)를 그대로 씁니다. */
(() => {
const E = window.EXT = {};
const X = { reg: null, regTab: 'board', fSess: 'ALL', fKind: 'all', fStat: 'live', q: '',
            cinfo: null, cday: null, clist: [], ctab: 'live', expert: null, timer: null };
const p2 = n => String(n).padStart(2, '0');
const W = ['일', '월', '화', '수', '목', '금', '토'];
const seoul = ms => { const d = new Date(ms + 9 * 3600e3); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: W[d.getUTCDay()], h: d.getUTCHours(), mi: d.getUTCMinutes() }; };
const dt = ms => { if (!ms) return ''; const t = seoul(ms); return `${t.m}/${t.d}(${t.w}) ${p2(t.h)}:${p2(t.mi)}`; };
const atDay = (date, hm) => { const d = String(date).match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/); if (!d) return NaN; const [h, m] = hm.split(':').map(Number); return Date.UTC(+d[1], +d[2] - 1, +d[3], h - 9, m); };
const csvCell = v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
const txt = v => v ? `="${String(v).replace(/"/g, '""')}"` : '';
const phoneFmt = v => { const d = String(v || '').replace(/\D/g, ''); return d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : d; };

/* ---------- 화면 틀 ---------- */
document.head.insertAdjacentHTML('beforeend', `<style>
  .x-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}
  .x-tabs button.active{background:var(--primary);border-color:var(--primary);color:#fff}
  .x-stats{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px}
  .x-stat{background:#fff;border:1px solid var(--line);border-radius:12px;padding:10px 16px;min-width:120px}
  .x-stat span{font-size:13px;color:var(--muted)} .x-stat b{display:block;font-size:22px}
  .x-sess{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
  .x-sc{border:1px solid var(--line);border-radius:12px;padding:16px;background:#fff}
  .x-sc .nm{font-size:17px;font-weight:800} .x-sc .mt{font-size:13px;color:var(--muted)}
  .x-sc .big{display:flex;gap:16px;margin:10px 0 6px} .x-sc .big div{font-size:12px;color:var(--muted)} .x-sc .big b{display:block;font-size:20px;color:var(--text)}
  .x-bar{height:8px;background:#eef0f3;border-radius:99px;overflow:hidden} .x-bar i{display:block;height:100%;background:#7cc4a0}
  .x-grid td{min-width:150px;vertical-align:top;border-right:1px solid #eef0f3}
  .x-grid td.t{min-width:60px;font-weight:700;background:#fafbfc;white-space:nowrap}
  .x-grid tr.lunch td{background:#f7f8fa;color:var(--muted);text-align:center;font-size:13px}
  .x-cell{border-radius:8px;padding:6px 8px;background:var(--primary-bg);cursor:pointer;border:1px solid transparent}
  .x-cell:hover{border-color:var(--primary)} .x-cell.onsite{background:#fff4d6} .x-cell.done{background:var(--ok-bg)}
  .x-cell .n{font-weight:700} .x-cell .o,.x-cell .q{font-size:12px;color:var(--muted)} .x-cell .q.no{color:var(--err)}
  .x-empty{color:#c0c6ce;font-size:13px;cursor:pointer;padding:6px 8px;border-radius:8px} .x-empty:hover{background:#f3f5f8;color:var(--primary)}
  tr.x-past{opacity:.55}
  .x-item{border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:10px;background:#fff}
  .x-item .h{display:flex;gap:10px;align-items:center;flex-wrap:wrap} .x-item .time{font-size:20px;font-weight:800;color:var(--primary);min-width:60px}
  .x-modal .modal-card{max-width:720px;max-height:calc(100vh - 32px);overflow:auto}
  .x-modal .modal-card input,.x-modal .modal-card select{font-size:16px;letter-spacing:normal;text-align:left}
  #xmBtns{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:16px}
  #xmBtns button{white-space:nowrap;flex:0 0 auto}
  .x-form{display:grid;grid-template-columns:1fr 1fr;gap:10px 14px} @media (max-width:640px){.x-form{grid-template-columns:1fr}}
  .x-next{margin-top:10px;background:#fff7e6;border:1px solid #f0c36b;border-radius:10px;padding:8px 10px;font-size:14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .x-next button{margin-left:auto}
  .x-done{background:var(--ok);border-color:var(--ok);color:#fff;font-weight:600} .x-ns{background:#fff;border-color:#f3c2bd;color:var(--err);font-weight:600}
  .x-item .h .small{margin-left:2px}
  .x-notebox{margin-top:10px;border-top:1px dashed var(--line);padding-top:8px}
  .x-notebox textarea{font-family:inherit;font-size:15px;margin-top:4px;min-height:70px}
  .x-nbtn{display:flex;gap:6px;justify-content:flex-end;margin-top:6px}
  .x-late{border-color:#f0c36b}
  .x-q{white-space:pre-wrap;background:#f7f8fa;border-radius:10px;padding:10px 12px;margin-top:8px;font-size:14px}
  .x-kv{display:grid;grid-template-columns:96px 1fr;gap:4px 10px;margin:0 0 10px} .x-kv dt{color:var(--muted)} .x-kv dd{margin:0}
  .x-modal .row{margin-top:16px} .x-modal .row button{flex:1}
  body.expert-mode header .stats, body.expert-mode #sessPill, body.expert-mode nav [data-go]:not([data-go="view-consult"]), body.expert-mode #btnLock, body.expert-mode #syncStatus{display:none!important}
  #btnExpertOut{display:none} body.expert-mode #btnExpertOut{display:inline-flex}
</style>`);
document.querySelector('main').insertAdjacentHTML('beforeend', `
  <section id="view-reg" class="view hidden"><div class="card"><h1>설명회 신청 현황</h1>
    <div class="x-tabs" id="regTabs"><button type="button" data-rt="board" class="active">접수 현황</button><button type="button" data-rt="people">신청자 현황</button><button type="button" data-rt="setup">회차 관리</button>
      <span style="flex:1"></span><span class="muted" style="font-size:13px;align-self:center" id="regAt"></span><button type="button" id="regRefresh" class="small">새로고침</button></div>
    <div id="regBody"><p class="muted">불러오는 중…</p></div></div></section>
  <section id="view-consult" class="view hidden"><div class="card"><h1>1:1 맞춤 상담 현황 <span class="muted" id="cWho" style="font-size:16px;font-weight:400"></span></h1>
    <div class="toolbar"><select id="cDaySel"></select>
      <div class="x-tabs" style="margin:0"><button type="button" data-ct="live" class="active">상담 신청 현황</button><button type="button" data-ct="all">상담 명단·이력</button><button type="button" data-ct="done">상담 완료 현황</button><button type="button" data-ct="canceled">취소·불참 내역</button></div>
      <span style="flex:1"></span><span class="muted" style="font-size:13px" id="cAt"></span><button type="button" id="cRefresh" class="small">새로고침</button>
      <button type="button" id="cCsv" class="small x-admin">엑셀(CSV) 저장</button><button type="button" id="cExperts" class="small x-admin">컨설턴트 관리</button><button type="button" id="cMyPin" class="small hidden">내 비밀번호 변경</button><button type="button" id="cOnsite" class="small primary x-admin">현장 상담 접수</button></div>
    <div id="cStats" class="x-stats"></div><div id="cBody"></div></div></section>`);
document.body.insertAdjacentHTML('beforeend', `
  <div id="xModal" class="modal hidden x-modal"><div class="modal-card"><h2 id="xmTitle" style="margin-top:0"></h2><div id="xmBody"></div><div class="row" id="xmBtns"></div></div></div>`);
// 메뉴 추가 (승인 관리 다음)
const icon = d => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
document.querySelector('nav [data-go="view-approve"]').insertAdjacentHTML('afterend',
  `<button type="button" data-go="view-reg" data-admin="설명회 신청 현황을 엽니다.">${icon('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>')}<span>신청 현황</span></button>
   <button type="button" data-go="view-consult" data-admin="1:1 맞춤 상담 현황을 엽니다.">${icon('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>')}<span>1:1 맞춤 상담</span></button>`);
document.querySelector('.side-foot').insertAdjacentHTML('beforeend', `<button type="button" id="btnExpertOut" class="small">로그아웃</button>`);

/* 모달 */
function modal(title, body, btns) {
  return new Promise(res => {
    $('#xmTitle').textContent = title; $('#xmBody').innerHTML = body;
    $('#xmBtns').innerHTML = btns.map((b, i) => `<button type="button" data-i="${i}" class="${b.cls || ''}">${esc(b.label)}</button>`).join('');
    const m = $('#xModal'); m.classList.remove('hidden');
    $('#xmBtns').onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const v = btns[+b.dataset.i].value;
      if (v === undefined || v === false) { m.classList.add('hidden'); return res(false); }
      m.classList.add('hidden'); res(v); };
  });
}

/* ---------- 서버 호출 ---------- */
async function call(body) {
  if (X.expert) return rpc({ ...body, expert: X.expert.no, pin: X.expert.pin }, 20000);    // 연구비 컨설턴트: 번호 + 개인 비밀번호
  if (!syncOn()) return { ok: false, error: 'nosync' };
  try { return await api(body); } catch (e) { return { ok: false, error: e.message || 'network' }; }
}
const ERR = { nosync: '서버 연동이 되어 있지 않습니다. [설정 → 서버 연동]에서 관리자 비밀키를 먼저 넣어 주세요.', network: '인터넷 연결을 확인해 주세요.',
  config: 'config.js에 수퍼베이스 주소와 키가 아직 없습니다.', pin: '비밀번호는 숫자 4~12자리로 정해 주세요.',
  auth: '권한이 없습니다.', action: '서버 함수가 예전 버전입니다. supabase/schema.sql을 수퍼베이스 SQL Editor에서 다시 실행해 주세요.',
  notFound: '이미 처리되었거나 찾을 수 없는 항목입니다.', toFull: '대상 회차에 잔여석이 없습니다.', full: '그 시간은 이미 마감되었습니다.',
  past: '이미 지난 시간입니다.', same: '지금과 같은 시간입니다.', already: '이미 상담을 신청한 분입니다 (1인 1건).', input: '성명과 휴대폰번호를 확인해 주세요.' };
const errText = r => ERR[r.error] || r.error || '오류';
function autoRefresh(fn) { clearInterval(X.timer); X.timer = setInterval(() => {
  const typing = document.activeElement && document.activeElement.matches && document.activeElement.matches('textarea,input');
  if (!document.hidden && !typing && $('#xModal').classList.contains('hidden')) fn(); }, 15000); }

/* =====================================================================
   설명회 신청 현황
   ===================================================================== */
E['view-reg'] = async () => { await loadReg(); autoRefresh(() => state.view === 'view-reg' && loadReg()); };
async function loadReg() {
  const r = await call({ action: 'r_admin_list' });
  if (!r.ok) { $('#regBody').innerHTML = `<div class="msg err">${esc(errText(r))}</div>`; return; }
  X.reg = r; $('#regAt').textContent = new Date().toLocaleTimeString('ko-KR', { hour12: false }) + ' 기준';
  renderReg();
}
$('#regTabs').onclick = e => { const b = e.target.closest('[data-rt]'); if (!b) return; X.regTab = b.dataset.rt; renderReg(); };
$('#regRefresh').onclick = loadReg;
const PH = { open: ['접수 중', 'ok'], wait: ['대기 접수', 'warn'], full: ['정원·대기 마감', 'err'], closed: ['접수 마감', 'no'], before: ['접수 예정', 'no'] , locked: ['온라인 마감 (조회·취소만)', 'no'] };
// 회차별 다음 대기자 (대기 순번이 가장 빠른 WAITING)
function nextWait(sid) {
  return (X.reg.waits || []).filter(w => w['회차ID'] === sid && w['상태'] === 'WAITING').sort((a, b) => (+a['발급순번'] || 0) - (+b['발급순번'] || 0))[0] || null;
}
function renderReg() {
  const r = X.reg; if (!r) return;
  document.querySelectorAll('[data-rt]').forEach(b => b.classList.toggle('active', b.dataset.rt === X.regTab));
  const sName = id => (r.sessions.find(s => s.id === id) || {}).name || id;
  if (X.regTab === 'setup') return renderRegSetup();
  if (X.regTab === 'board') {
    const tot = k => r.sessions.reduce((n, s) => n + (s[k] || 0), 0);
    const canceled = r.apps.filter(a => a['상태'] === 'CANCELED').length;
    $('#regBody').innerHTML = `<div class="x-stats">
        <div class="x-stat"><span>참석 확정</span><b>${tot('applied')} / ${tot('cap')}명</b></div>
        <div class="x-stat"><span>잔여석</span><b>${tot('left')}석</b></div>
        <div class="x-stat"><span>대기 중</span><b>${tot('waiting')}명</b></div>
        <div class="x-stat"><span>신청 취소</span><b>${canceled}명</b></div></div>
      <div class="x-sess">${r.sessions.map(s => {
        const [lab, cls] = PH[s.phase] || ['', 'no'];
        const cc = r.apps.filter(a => a['회차ID'] === s.id && a['상태'] === 'CANCELED').length;
        const pct = s.cap ? Math.min(100, Math.round(s.applied / s.cap * 100)) : 0;
        return `<div class="x-sc"><div style="display:flex;justify-content:space-between;gap:8px"><span class="nm">${esc(s.name)} <span class="muted" style="font-size:13px;font-weight:400">${esc(s.id)}</span></span><span class="pill ${cls}">${lab}</span></div>
          <div class="mt">${esc(dt(s.at))} · ${esc(s.place)}</div>
          <div class="big"><div>참석 확정<b>${s.applied}<small style="font-size:13px;color:var(--muted)"> / ${s.cap}</small></b></div><div>잔여<b>${s.left}</b></div><div>대기<b>${s.waiting}<small style="font-size:13px;color:var(--muted)"> / ${s.waitCap}</small></b></div><div>취소<b>${cc}</b></div></div>
          <div class="x-bar"><i style="width:${pct}%"></i></div>
          ${(() => { const nx = nextWait(s.id); return s.left > 0 && nx ? `<div class="x-next"><b>빈자리 ${s.left}석</b> · 다음 대기자 <b>${esc(nx['성명'])}</b> (대기 ${+nx['발급순번'] || ''}번 · ${esc(nx['연구개발기관명'] || '')})
            <button type="button" class="small primary" data-next-approve="${esc(nx['대기접수번호'])}">참석 확정으로 넣기</button></div>` : ''; })()}
          <div class="mt" style="margin-top:8px">접수 ${esc(dt(s.openAt))} ~ ${esc(dt(s.closeAt))}</div>
          <div style="margin-top:10px"><button type="button" class="small" data-goto-sess="${esc(s.id)}">신청자 보기</button></div></div>`;
      }).join('')}</div>
      <p class="muted" style="font-size:13px;margin-top:12px">정원·접수 기간·운영 상태는 <b>회차 관리</b> 탭에서 바꿀 수 있습니다.</p>`;
    return;
  }
  // 신청자 현황
  const rows = [
    ...r.apps.map(a => ({ kind: '신청', no: a['접수번호'], sess: a['회차ID'], name: a['성명'], org: a['연구개발기관명'], proj: a['과제번호'], agency: a['전문기관'],
      phone: a['휴대폰번호'], email: a['이메일주소'], status: a['상태'], at: a['신청일시'], cAt: a['취소일시'], extra: '' })),
    ...r.waits.map(w => ({ kind: '대기', no: w['대기접수번호'], sess: w['회차ID'], name: w['성명'], org: w['연구개발기관명'], proj: w['과제번호'], agency: w['전문기관'],
      phone: w['휴대폰번호'], email: w['이메일주소'], status: w['상태'], at: w['접수일시'], cAt: w['취소일시'], seq: +w['발급순번'] || 0,
      extra: w['확정접수번호'] ? '확정 ' + w['확정접수번호'] : '' })),
  ];
  const q = X.q.trim().toLowerCase();
  const list = rows.filter(x => (X.fSess === 'ALL' || x.sess === X.fSess)
    && (X.fKind === 'all' || x.kind === X.fKind)
    && (X.fStat === 'all' || (X.fStat === 'live' ? (x.status === 'CONFIRMED' || x.status === 'WAITING') : x.status === X.fStat))
    && (!q || [x.no, x.name, x.org, x.proj, x.phone, x.email].some(v => String(v || '').toLowerCase().includes(q))))
    .sort((a, b) => a.sess.localeCompare(b.sess) || (a.kind === b.kind ? (a.kind === '대기' ? a.seq - b.seq : String(a.at).localeCompare(String(b.at))) : a.kind === '신청' ? -1 : 1));
  X.regRows = list;
  const ST = { CONFIRMED: ['참석 확정', 'ok'], WAITING: ['대기', 'warn'], CANCELED: ['취소', 'no'], APPROVED: ['확정 전환', 'ok'] };
  const opt = (v, l, cur) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`;
  $('#regBody').innerHTML = `<div class="toolbar">
      <select id="fSess">${opt('ALL', '전체 회차', X.fSess)}${r.sessions.map(s => opt(s.id, `${s.name} (${s.id})`, X.fSess)).join('')}</select>
      <select id="fKind">${opt('all', '신청+대기', X.fKind)}${opt('신청', '신청자', X.fKind)}${opt('대기', '대기자', X.fKind)}</select>
      <select id="fStat">${opt('live', '유효 (확정·대기)', X.fStat)}${opt('CANCELED', '취소', X.fStat)}${opt('APPROVED', '확정 전환된 대기', X.fStat)}${opt('all', '전체 상태', X.fStat)}</select>
      <input id="fQ" placeholder="성명·기관·번호 검색" value="${esc(X.q)}"><button type="button" id="regCsv" class="small">CSV 저장</button></div>
    <p class="muted" style="font-size:13px;margin:0 0 8px">${list.length}명</p>
    <div class="table-wrap"><table><thead><tr><th>No</th><th>구분</th><th>접수번호</th><th>회차</th><th>성명</th><th>연구개발기관명</th><th>과제번호</th><th>전문기관</th><th>휴대폰번호</th><th>이메일</th><th>상태</th><th>신청일시</th><th>관리</th></tr></thead><tbody>
    ${list.map((x, i) => { const [sl, sc] = ST[x.status] || [x.status, 'no'];
      return `<tr><td>${i + 1}</td><td class="nw">${x.kind}${x.kind === '대기' ? ` ${x.seq}번` : ''}</td><td class="rno">${esc(x.no)}</td><td class="nw">${esc(sName(x.sess))}</td>
        <td class="nw"><b>${esc(x.name)}</b></td><td class="org">${esc(x.org)}</td><td class="pno">${esc(x.proj)}</td><td>${esc(x.agency)}</td>
        <td class="nw">${esc(phoneFmt(x.phone))}</td><td>${esc(x.email)}</td><td class="nw"><span class="pill ${sc}">${sl}</span>${x.extra ? `<div class="muted" style="font-size:12px">${esc(x.extra)}</div>` : ''}${x.cAt ? `<div class="muted" style="font-size:12px">${esc(x.cAt)}</div>` : ''}</td>
        <td class="nw" style="font-size:13px">${esc(x.at)}</td>
        <td class="nw">${x.status === 'CONFIRMED' || x.status === 'WAITING' ? `<button type="button" class="small" data-reg-act="${esc(x.no)}">관리</button>` : ''}</td></tr>`; }).join('')
      || '<tr><td colspan="13" class="empty">해당하는 신청자가 없습니다.</td></tr>'}</tbody></table></div>`;
  $('#fSess').onchange = e => { X.fSess = e.target.value; renderReg(); };
  $('#fKind').onchange = e => { X.fKind = e.target.value; renderReg(); };
  $('#fStat').onchange = e => { X.fStat = e.target.value; renderReg(); };
  $('#fQ').oninput = e => { X.q = e.target.value; clearTimeout(X.qt); X.qt = setTimeout(() => { renderReg(); const i = $('#fQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
  $('#regCsv').onclick = () => {
    const head = ['No', '구분', '접수번호', '회차', '성명', '연구개발기관명', '과제번호', '전문기관', '휴대폰번호', '이메일', '상태', '신청일시', '취소일시', '비고'];
    const body = X.regRows.map((x, i) => [i + 1, x.kind + (x.kind === '대기' ? ` ${x.seq}번` : ''), x.no, sName(x.sess), x.name, x.org, txt(x.proj), x.agency, txt(x.phone), x.email,
      (ST[x.status] || [x.status])[0], x.at, x.cAt, x.extra]);
    download(`설명회신청자_${X.fSess === 'ALL' ? '전체' : sName(X.fSess)}_${fileStamp()}.csv`, '﻿' + [head, ...body].map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  };
}
document.addEventListener('click', async e => {
  const na = e.target.closest('[data-next-approve]');
  if (na) {
    const w = (X.reg.waits || []).find(y => y['대기접수번호'] === na.dataset.nextApprove); if (!w) return;
    if (!await askPin(`${w['성명']}님(대기 ${w['발급순번']}번)을 참석 확정으로 넣습니다. 새 접수번호가 발급됩니다.`, true)) return;
    const res = await call({ action: 'r_admin_approve', receiptNo: w['대기접수번호'], memo: '빈자리 대기자 승인' });
    if (!res.ok) alert(errText(res)); else alert(`${w['성명']}님 참석 확정 (접수번호 ${res.receiptNo})\n본인에게 확정 안내를 해 주세요.`);
    return loadReg ? loadReg() : null;
  }
  const g = e.target.closest('[data-goto-sess]');
  if (g) { X.fSess = g.dataset.gotoSess; X.regTab = 'people'; return renderReg(); }
  const b = e.target.closest('[data-reg-act]'); if (!b) return;
  const x = X.regRows.find(y => y.no === b.dataset.regAct); if (!x) return;
  const r = X.reg, others = r.sessions.filter(s => s.id !== x.sess);
  let body = `<dl class="x-kv"><dt>성명</dt><dd><b>${esc(x.name)}</b> · ${esc(x.org)}</dd><dt>접수번호</dt><dd>${esc(x.no)}</dd><dt>회차</dt><dd>${esc((r.sessions.find(s => s.id === x.sess) || {}).name || x.sess)}</dd>
    <dt>휴대폰</dt><dd>${esc(phoneFmt(x.phone))}</dd><dt>이메일</dt><dd>${esc(x.email)}</dd></dl>
    ${x.kind === '신청' ? `<label class="form-label">회차 변경<select id="xmTo">${others.map(s => `<option value="${s.id}">${esc(s.name)} (잔여 ${s.left})</option>`).join('')}</select></label>` : ''}
    <label class="form-label" style="margin-top:10px">메모 (관리이력에 기록)<input id="xmMemo"></label>`;
  const btns = [{ label: '닫기', value: false }];
  if (x.kind === '대기') btns.push({ label: '참석 확정으로 전환', cls: 'primary', value: 'approve' });
  const nx = x.kind === '대기' && nextWait(x.sess);
  if (nx && nx['대기접수번호'] !== x.no && x.status === 'WAITING') body += `<div class="msg warn" style="margin-top:10px">이 분보다 앞 순번 대기자가 있습니다. 다음 순서: <b>${esc(nx['성명'])}</b> (대기 ${esc(nx['발급순번'])}번)</div>`;
  if (x.kind === '신청') btns.push({ label: '회차 변경', value: 'change' });
  btns.push({ label: x.kind === '대기' ? '대기 취소' : '참석 취소', cls: 'danger', value: 'cancel' });
  const v = await modal(`${x.kind === '대기' ? '대기자' : '신청자'} 관리`, body, btns);
  if (!v) return;
  const memo = ($('#xmMemo') || {}).value || '', to = ($('#xmTo') || {}).value;
  const what = { approve: '참석 확정으로 전환합니다 (새 접수번호 발급).', change: '회차를 변경합니다.', cancel: '신청을 취소합니다. 1:1 맞춤 상담 신청도 함께 취소됩니다.' }[v];
  if (!await askPin(`${x.name}님: ${what}`, true)) return;
  let res = await call({ action: { approve: 'r_admin_approve', change: 'r_admin_change', cancel: 'r_admin_cancel' }[v], receiptNo: x.no, toSession: to, memo });
  if (!res.ok && res.error === 'toFull' && confirm('대상 회차에 잔여석이 없습니다. 정원을 초과해서 처리할까요?')) {
    res = await call({ action: v === 'approve' ? 'r_admin_approve' : 'r_admin_change', receiptNo: x.no, toSession: to, memo, force: true });
  }
  if (!res.ok) alert(errText(res));
  else if (v === 'approve') alert(`참석 확정으로 전환했습니다. 새 접수번호: ${res.receiptNo}\n본인에게 확정 안내를 보내 주세요.`);
  await loadReg();
});

/* =====================================================================
   1:1 맞춤 상담 현황 (관리자: 전체 표 / 연구비 컨설턴트: 내 상담)
   ===================================================================== */
E['view-consult'] = async () => { await loadConsult(true); autoRefresh(() => state.view === 'view-consult' && loadConsult()); };
async function loadConsult(first) {
  if (first || !X.cinfo) {
    const info = await call({ action: 'c_staff_login', key: X.expert ? undefined : state.settings.syncKey });
    if (!info.ok) { $('#cBody').innerHTML = `<div class="msg err">${esc(errText(info))}</div>`; return; }
    X.cinfo = info;
    const t = seoul(Date.now()), today = `${t.y}${p2(t.m)}${p2(t.d)}`;
    if (!X.cday || !info.days.some(d => d.id === X.cday)) X.cday = (info.days.find(d => String(d.date).replace(/\D/g, '') === today) || info.days[0] || {}).id;
    $('#cDaySel').innerHTML = info.days.map(d => `<option value="${esc(d.id)}">${esc(d.name)} · ${esc(d.date)}</option>`).join('');
    $('#cDaySel').value = X.cday || '';
  }
  const r = await call({ action: 'c_staff_list', day: X.cday });
  if (!r.ok) { $('#cBody').innerHTML = `<div class="msg err">${esc(errText(r))}</div>`; return; }
  X.clist = r.list; X.cexperts = r.experts; X.coffset = r.now - Date.now();
  $('#cAt').textContent = new Date().toLocaleTimeString('ko-KR', { hour12: false }) + ' 기준';
  renderConsult();
}
$('#cDaySel').onchange = e => { X.cday = e.target.value; loadConsult(); };
$('#cRefresh').onclick = () => loadConsult();
document.querySelectorAll('[data-ct]').forEach(b => b.onclick = () => { X.ctab = b.dataset.ct; renderConsult(); });
const cNow = () => Date.now() + (X.coffset || 0);
function cellHtml(r) {
  return `<div class="x-cell ${r.status === 'done' ? 'done' : r.source === 'onsite' ? 'onsite' : ''}" data-cid="${esc(r.id)}">
    <div class="n">${r.status === 'done' ? '✓ ' : ''}${esc(r.name)}${r.companions ? ` <span class="muted" style="font-weight:400">+${r.companions}</span>` : ''}</div>
    <div class="o">${esc(r.org || '')}</div><div class="q ${r.question ? '' : 'no'}">${r.question ? '📝 질문' : '질문 미제출'}${r.hasImage ? ' · 🖼 이미지' : ''}${r.note ? ' · ✍ 기록' : ''}${r.source === 'onsite' ? ' · 현장' : ''}</div></div>`;
}
const CST = { active: ['상담 예정', 'warn'], done: ['상담 완료', 'ok'], noshow: ['불참', 'err'], canceled: ['취소', 'no'] };
// 연구비 컨설턴트·관리자 공용 카드: 완료 / 불참 / 되돌리기, 첨부 사진, 상담 내용 기록
function itemHtml(r, d, admin) {
  const [sl, sc] = CST[r.status] || [r.status, 'no'];
  const acts = r.status === 'active'
    ? `<button type="button" class="small x-done" data-act="done" data-id="${esc(r.id)}">✓ 상담 완료</button><button type="button" class="small x-ns" data-act="noshow" data-id="${esc(r.id)}">✕ 불참</button>`
    : r.status === 'done' ? `<button type="button" class="small" data-act="undoDone" data-id="${esc(r.id)}">↺ 완료 취소 (상담 전으로)</button>`
    : r.status === 'noshow' ? `<button type="button" class="small" data-act="undoNoshow" data-id="${esc(r.id)}">↺ 불참 취소</button>` : '';
  const dirty = X.dirty && X.dirty.has(r.id);
  const note = dirty ? X.dirtyText[r.id] : (r.note || '');
  return `<div class="x-item ${r.status === 'active' && atDay(d.date, r.slot) + 30 * 60e3 <= cNow() ? 'x-late' : ''}" data-item="${esc(r.id)}">
    <div class="h"><span class="time">${esc(r.slot)}</span><b style="font-size:17px">${esc(r.name)}</b><span class="muted">${esc(r.org || '')}</span>
      ${admin ? `<span class="pill no">${esc(r.expertName)}</span>` : ''}${r.companions ? `<span class="pill no">동행 ${r.companions}명</span>` : ''}${r.source === 'onsite' ? '<span class="pill warn">현장</span>' : ''}
      <span class="pill ${sc}">${sl}${r.status === 'done' ? ' ' + esc((r.doneAtText || '').slice(11, 16)) : r.status === 'noshow' ? ' ' + esc((r.noshowAtText || '').slice(11, 16)) : ''}</span>
      <span style="flex:1"></span>${acts}<button type="button" class="small" data-cid="${esc(r.id)}">상세</button></div>
    <div class="muted" style="font-size:13px;margin-top:4px">${esc(phoneFmt(r.phone))}${r.projectNo ? ' · 과제 ' + esc(r.projectNo) : ''}${r.receiptNo ? ' · ' + esc(r.receiptNo) : ''}</div>
    ${r.question ? `<div class="x-q"><b style="font-size:12px;color:var(--muted)">신청자 질문</b><br>${esc(r.question)}</div>` : '<div class="msg warn" style="margin-top:8px;padding:8px 12px">질문을 제출하지 않았습니다.</div>'}
    ${r.hasImage ? `<button type="button" class="small" style="margin-top:8px" data-img="${esc(r.id)}">🖼 첨부 이미지 보기</button>` : ''}
    <div class="x-notebox"><label class="form-label">상담 내용 기록 ${r.noteAt && !dirty ? `<span class="muted" style="font-size:12px">· 저장 ${esc(r.noteAt.slice(5, 16))} ${esc(r.noteBy || '')}</span>` : ''}${dirty ? '<span style="color:var(--warn);font-size:12px"> · 저장 안 됨</span>' : ''}</label>
      <textarea class="x-note" data-note="${esc(r.id)}" rows="3" placeholder="상담한 내용, 답변, 후속 조치 등을 적어 두세요.">${esc(note)}</textarea>
      <div class="x-nbtn"><button type="button" class="small" data-copy="${esc(r.id)}">복사</button><button type="button" class="small primary" data-save="${esc(r.id)}">저장</button></div></div>
  </div>`;
}
function renderConsult() {
  const info = X.cinfo; if (!info) return;
  const admin = !X.expert;
  document.querySelectorAll('.x-admin').forEach(b => b.classList.toggle('hidden', !admin || (b.id === 'cOnsite' && false)));
  $('#cCsv').classList.remove('hidden');                    // 연구비 컨설턴트도 자기 상담을 엑셀로 저장
  $('#cMyPin').classList.toggle('hidden', admin);
  document.querySelectorAll('[data-ct]').forEach(b => b.classList.toggle('active', b.dataset.ct === X.ctab));
  $('#cWho').textContent = X.expert ? `· ${X.expert.name}` : '';
  const d = info.days.find(x => x.id === X.cday);
  if (!d) { $('#cBody').innerHTML = '<p class="muted">상담 일정이 없습니다. <b>상담설정</b>을 확인해 주세요.</p>'; $('#cStats').innerHTML = ''; return; }
  const live = X.clist.filter(r => r.status === 'active'), done = X.clist.filter(r => r.status === 'done'),
        ns = X.clist.filter(r => r.status === 'noshow'), can = X.clist.filter(r => r.status === 'canceled');
  const ex = X.cexperts || [];
  const cap = (admin ? ex.length : 1) * info.slots.length;
  $('#cStats').innerHTML = `<div class="x-stat"><span>${admin ? '상담 신청' : '내 상담'}</span><b>${live.length + done.length + ns.length}${admin ? ` / ${cap}팀` : '팀'}</b></div>
    <div class="x-stat"><span>상담 완료</span><b style="color:var(--ok)">${done.length}팀</b></div><div class="x-stat"><span>불참</span><b style="color:var(--err)">${ns.length}팀</b></div>
    <div class="x-stat"><span>상담 대기</span><b>${live.length}팀</b></div>
    <div class="x-stat"><span>방문 예상 인원</span><b>${[...live, ...done].reduce((n, r) => n + 1 + (r.companions || 0), 0)}명</b></div>
    <div class="x-stat"><span>질문 미제출</span><b>${live.filter(r => !r.question).length}팀</b></div><div class="x-stat"><span>취소</span><b>${can.length}건</b></div>`;
  let html = '';
  if (X.ctab === 'live' && admin) {
    const hold = [...live, ...done];
    html = `<div class="table-wrap" style="max-height:none"><table class="x-grid"><thead><tr><th>시간</th>${ex.map(e => `<th>${esc(e.name)}</th>`).join('')}<th>잔여</th></tr></thead><tbody>`;
    info.slots.forEach((t, i) => {
      if (i && info.slots[i - 1] < '12:00' && t >= '12:00') html += `<tr class="lunch"><td colspan="${ex.length + 2}">12:00 ~ 13:00 점심시간</td></tr>`;
      const past = atDay(d.date, t) <= cNow(), here = hold.filter(r => r.slot === t);
      html += `<tr class="${past ? 'x-past' : ''}"><td class="t">${t}</td>` + ex.map(e => { const r = here.find(x => x.expert === e.no);
        return `<td>${r ? cellHtml(r) : past ? '' : `<div class="x-empty" data-cnew="${t}">+ 현장 접수</div>`}</td>`; }).join('') + `<td class="t">${ex.length - here.length}</td></tr>`;
    });
    html += '</tbody></table></div><p class="muted" style="font-size:13px">칸을 누르면 상세 내용과 [상담 완료]·[불참]·[시간 변경]이 나옵니다. 초록색은 상담 완료, 노란색은 현장 접수입니다. 불참 처리한 칸은 비워져 다른 분이 신청할 수 있습니다.</p>';
  } else if (X.ctab === 'all') {                     // 참석자 명단처럼 한 줄씩
    const rows = X.clist.slice().sort((a, b) => a.slot.localeCompare(b.slot) || String(a.expert).localeCompare(String(b.expert)) || (a.createdAt || 0) - (b.createdAt || 0));
    const attended = r => { const id = r.receiptNo && [...state.attend.keys()].find(k => k.endsWith('|' + r.receiptNo)); return id ? state.attend.get(id) : null; };
    html = `<div class="table-wrap" style="max-height:none"><table><thead><tr><th>No</th><th>시간</th><th>연구비 컨설턴트</th><th>성명</th><th>기관</th><th>접수번호</th><th>설명회 참석</th><th>동행</th><th>질문</th><th>상태</th><th>상담 내용</th><th>신청</th><th>처리 이력</th><th></th></tr></thead><tbody>` +
      (rows.map((r, i) => { const [sl, sc] = CST[r.status] || [r.status, 'no']; const at = admin ? attended(r) : null;
        return `<tr class="${r.status === 'canceled' ? 'absent' : ''}"><td>${i + 1}</td><td class="nw"><b>${esc(r.slot)}</b></td><td class="nw">${esc(r.expertName)}</td><td class="nw"><b>${esc(r.name)}</b></td>
          <td class="org">${esc(r.org)}</td><td class="rno">${esc(r.receiptNo || '')}</td><td class="nw">${at ? `<span class="pill ok">참석 ${esc((at.checkinAt || '').slice(11, 16))}</span>` : '<span class="muted">-</span>'}</td>
          <td class="nw">${r.companions ? r.companions + '명' : '-'}</td><td class="nw">${r.question ? '📝' : '<span style="color:var(--err)">미제출</span>'}${r.hasImage ? ' 🖼' : ''}</td>
          <td class="nw"><span class="pill ${sc}">${sl}</span></td><td style="font-size:13px;max-width:260px">${esc((r.note || '').slice(0, 80))}${(r.note || '').length > 80 ? '…' : ''}</td>
          <td class="nw" style="font-size:13px">${esc(r.createdAtText)}<br><span class="muted">${r.source === 'onsite' ? '현장' : '온라인'}</span></td>
          <td style="font-size:13px">${(r.history || []).map(h => `시간 변경 ${esc(h.from)}→${esc(h.to)} (${esc((h.at || '').slice(11, 16))} · ${esc(h.by)})<br>`).join('')}${r.status === 'done' ? `완료 ${esc(r.doneAtText)} · ${esc(r.doneBy)}` : r.status === 'noshow' ? `불참 ${esc(r.noshowAtText)} · ${esc(r.noshowBy)}` : r.status === 'canceled' ? `취소 ${esc(r.canceledAtText)} · ${esc({ self: '신청자', auto: '자동(설명회 취소)' }[r.cancelBy] || r.cancelBy)} · ${esc(r.cancelReason)}` : ''}</td>
          <td><button type="button" class="small" data-cid="${esc(r.id)}">상세</button></td></tr>`; }).join('')
        || '<tr><td colspan="14" class="empty">상담 신청 내역이 없습니다.</td></tr>') + '</tbody></table></div>';
  } else if (X.ctab === 'live' || X.ctab === 'done') {
    const list = (X.ctab === 'live' ? [...live, ...done, ...ns] : done).slice().sort((a, b) => a.slot.localeCompare(b.slot) || String(a.expert).localeCompare(String(b.expert)));
    html = list.map(r => itemHtml(r, d, admin)).join('') || `<p class="muted">${X.ctab === 'done' ? '상담 완료된 건이 없습니다.' : '배정된 상담이 없습니다.'}</p>`;
  } else {
    const rows = [...ns, ...can].sort((a, b) => (b.canceledAt || b.noshowAt || 0) - (a.canceledAt || a.noshowAt || 0));
    html = `<div class="table-wrap"><table><thead><tr><th>시간</th><th>성명</th><th>기관</th><th>연구비 컨설턴트</th><th>구분</th><th>처리 시각</th><th>처리자</th><th>사유</th><th></th></tr></thead><tbody>` +
      (rows.map(r => `<tr><td>${esc(r.slot)}</td><td>${esc(r.name)}</td><td>${esc(r.org)}</td><td>${esc(r.expertName)}</td>
        <td><span class="pill ${r.status === 'noshow' ? 'err' : 'no'}">${r.status === 'noshow' ? '불참' : '취소'}</span></td>
        <td>${esc(r.status === 'noshow' ? r.noshowAtText : r.canceledAtText)}</td><td>${esc(r.status === 'noshow' ? r.noshowBy : ({ self: '신청자', auto: '자동(설명회 취소)' }[r.cancelBy] || r.cancelBy))}</td>
        <td>${esc(r.status === 'noshow' ? '' : r.cancelReason)}</td><td>${r.status === 'noshow' ? `<button type="button" class="small" data-act="undoNoshow" data-id="${esc(r.id)}">↺ 불참 취소</button>` : ''}</td></tr>`).join('')
        || '<tr><td colspan="9" class="empty">취소·불참 내역이 없습니다.</td></tr>') + '</tbody></table></div>';
  }
  $('#cBody').innerHTML = html;
}
// 상담 내용 입력 중에는 자동 새로고침이 지우지 않도록
X.dirty = new Set(); X.dirtyText = {};
document.addEventListener('input', e => {
  const t = e.target.closest('[data-note]'); if (!t) return;
  X.dirty.add(t.dataset.note); X.dirtyText[t.dataset.note] = t.value;
});
async function doAct(act, r) {
  const msg = { done: `${r.name}님 상담을 '상담 완료'로 처리합니다.`, noshow: `${r.name}님을 '불참'으로 처리합니다. 이 시간은 비워져 다른 분이 신청할 수 있습니다.`,
    undoDone: `${r.name}님의 '상담 완료'를 취소하고 상담 전으로 되돌립니다.`, undoNoshow: `${r.name}님의 '불참'을 취소하고 상담 예정으로 되돌립니다.` }[act];
  if (!confirm(msg)) return;
  const res = await call(act === 'done' || act === 'undoDone' ? { action: 'c_staff_done', id: r.id, undo: act === 'undoDone' }
    : { action: 'c_staff_noshow', id: r.id, undo: act === 'undoNoshow' });
  if (!res.ok) alert(res.error === 'taken' ? '그 시간에 이미 다른 신청이 들어와 되돌릴 수 없습니다. [시간 변경] 또는 현장 접수로 다시 잡아 주세요.' : errText(res));
  return loadConsult();
}
async function showImage(id) {
  const res = await call({ action: 'c_staff_image', id });
  if (!res.ok) return alert(res.error === 'noImage' ? '첨부 이미지가 없습니다.' : errText(res));
  setTimeout(() => { const a = $('#xImgOpen'); if (a) a.onclick = ev => { ev.preventDefault(); const w = window.open(''); if (w) { w.document.title = '첨부 이미지'; const im = w.document.createElement('img'); im.src = res.data; im.style.maxWidth = '100%'; w.document.body.appendChild(im); } }; }, 0);
  await modal('첨부 이미지', `<a href="#" id="xImgOpen" style="font-size:14px">새 창에서 크게 보기</a><img src="${res.data.replace(/"/g, '')}" alt="신청자 첨부 이미지" style="max-width:100%;border-radius:10px;display:block">`, [{ label: '닫기', value: false }]);
}
async function saveNote(id, text) {
  const res = await call({ action: 'c_staff_note', id, note: text });
  if (!res.ok) { alert(errText(res)); return false; }
  X.dirty.delete(id); delete X.dirtyText[id];
  const r = X.clist.find(x => x.id === id); if (r) Object.assign(r, { note: res.booking.note, noteAt: res.booking.noteAt, noteBy: res.booking.noteBy });
  return true;
}
async function copyText(text, btn) {
  try { await navigator.clipboard.writeText(text); }
  catch (e) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (er) {} t.remove(); }
  if (btn) { const o = btn.textContent; btn.textContent = '복사됨 ✓'; setTimeout(() => { btn.textContent = o; }, 1500); }
}
const noteCopyText = (r, text) => `[1:1 맞춤 상담] ${r.slot} · ${r.name}${r.org ? ' (' + r.org + ')' : ''}\n질문: ${r.question || '-'}\n상담 내용: ${text || '-'}`;
document.addEventListener('click', async e => {
  const actB = e.target.closest('[data-act]');
  if (actB) { const r = X.clist.find(x => x.id === actB.dataset.id); if (r) await doAct(actB.dataset.act, r); return; }
  const im = e.target.closest('[data-img]'); if (im) return showImage(im.dataset.img);
  const sv = e.target.closest('[data-save]');
  if (sv) { const ta = document.querySelector(`[data-note="${CSS.escape(sv.dataset.save)}"]`); sv.disabled = true;
    if (await saveNote(sv.dataset.save, ta ? ta.value : '')) { sv.textContent = '저장됨 ✓'; setTimeout(() => renderConsult(), 900); } else sv.disabled = false; return; }
  const cp = e.target.closest('[data-copy]');
  if (cp) { const r = X.clist.find(x => x.id === cp.dataset.copy); const ta = document.querySelector(`[data-note="${CSS.escape(cp.dataset.copy)}"]`);
    return copyText(noteCopyText(r, ta ? ta.value : r.note), cp); }
  const c = e.target.closest('[data-cid]');
  if (c) {
    const r = X.clist.find(x => x.id === c.dataset.cid); if (!r) return;
    const admin = !X.expert;
    const body = `<dl class="x-kv"><dt>시간</dt><dd><b>${esc(r.slot)}</b> · ${esc(r.expertName)} · <span class="pill ${(CST[r.status] || [])[1] || 'no'}">${(CST[r.status] || [r.status])[0]}</span></dd><dt>기관</dt><dd>${esc(r.org)}</dd><dt>휴대폰</dt><dd>${esc(phoneFmt(r.phone))}</dd>
      ${r.projectNo ? `<dt>과제번호</dt><dd>${esc(r.projectNo)}</dd>` : ''}${r.receiptNo ? `<dt>접수번호</dt><dd>${esc(r.receiptNo)}</dd>` : ''}
      <dt>동행 인원</dt><dd>${r.companions ? r.companions + '명' : '없음'}</dd><dt>신청 시각</dt><dd>${esc(r.createdAtText)} (${r.source === 'onsite' ? '현장' : '온라인'})</dd>
      ${r.status === 'done' ? `<dt>상담 완료</dt><dd>${esc(r.doneAtText)} · ${esc(r.doneBy)}</dd>` : ''}${r.status === 'noshow' ? `<dt>불참</dt><dd>${esc(r.noshowAtText)} · ${esc(r.noshowBy)}</dd>` : ''}
      ${(r.history || []).length ? `<dt>시간 변경</dt><dd>${r.history.map(h => `${esc(h.from)} → ${esc(h.to)} (${esc((h.at || '').slice(11, 16))} · ${esc(h.by)})`).join('<br>')}</dd>` : ''}</dl>
      ${r.question ? `<div class="x-q"><b style="font-size:12px;color:var(--muted)">신청자 질문</b><br>${esc(r.question)}</div>` : '<div class="msg warn">질문 미제출</div>'}
      ${r.hasImage ? `<button type="button" class="small" style="margin-top:8px" data-img="${esc(r.id)}">🖼 첨부 이미지 보기</button>` : ''}
      <label class="form-label" style="margin-top:12px">상담 내용 기록<textarea id="xmNote" rows="4" style="font-family:inherit;font-size:15px">${esc(X.dirty.has(r.id) ? X.dirtyText[r.id] : (r.note || ''))}</textarea></label>
      ${admin && r.status === 'active' ? `<label class="form-label" style="margin-top:10px">취소 사유 (관리자 취소 시)<select id="xmReason"><option>신청자 요청</option><option>일정 변경</option><option>기타</option></select></label>` : ''}`;
    const btns = [{ label: '닫기', value: false }, { label: '내용 저장', value: 'note' }];
    if (r.status === 'active') {
      btns.push({ label: '✕ 불참', cls: 'danger', value: 'noshow' });
      if (admin) { btns.push({ label: '시간 변경', value: 'move' }); btns.push({ label: '상담 취소(관리자)', value: 'cancel' }); }
      btns.push({ label: '✓ 상담 완료', cls: 'primary', value: 'done' });
    }
    if (r.status === 'done') btns.push({ label: '↺ 완료 취소', value: 'undoDone' });
    if (r.status === 'noshow') btns.push({ label: '↺ 불참 취소', value: 'undoNoshow' });
    const v = await modal(`${r.name}님 상담`, body, btns);
    if (!v) return;
    const noteNow = ($('#xmNote') || {}).value;
    if (noteNow !== undefined && noteNow !== (r.note || '')) await saveNote(r.id, noteNow);   // 어떤 버튼을 눌러도 바뀐 기록은 저장
    if (v === 'note') return loadConsult();
    if (v === 'move') return moveConsult(r);
    if (v === 'cancel') {
      if (!confirm(`${r.name}님의 ${r.slot} 상담을 취소합니다. 취소한 시간은 바로 다른 신청자에게 열립니다.`)) return;
      const res = await call({ action: 'c_staff_cancel', id: r.id, reason: ($('#xmReason') || {}).value });
      if (!res.ok) alert(errText(res));
      return loadConsult();
    }
    return doAct(v, r);
  }
  const n = e.target.closest('[data-cnew]');
  if (n || e.target.closest('#cOnsite')) return onsite(n && n.dataset.cnew);
  if (e.target.closest('#cCsv')) return consultCsv();
  if (e.target.closest('#cExperts')) return manageExperts();
  if (e.target.closest('#cMyPin')) return changeMyPin();
});
async function moveConsult(r) {                      // 관리자: 남은 시간으로 상담 시간 변경
  const d = X.cinfo.days.find(x => x.id === X.cday), ex = X.cexperts || [];
  const hold = X.clist.filter(x => x.status !== 'canceled' && x.id !== r.id);
  const open = X.cinfo.slots.filter(t => t !== r.slot && atDay(d.date, t) > cNow() && hold.filter(x => x.slot === t).length < ex.length);
  if (!open.length) return alert('바꿀 수 있는 남은 시간이 없습니다.');
  const v = await modal(`${r.name}님 상담 시간 변경`, `<p style="margin-top:0">지금 시간: <b>${esc(r.slot)}</b> · ${esc(r.expertName)}</p>
    <label class="form-label">바꿀 시간<select id="mvSlot">${open.map(t => `<option value="${t}">${t} (잔여 ${ex.length - hold.filter(x => x.slot === t).length})</option>`).join('')}</select></label>
    <p class="muted" style="font-size:13px">가능하면 같은 컨설턴트로, 그 컨설턴트가 비어 있지 않으면 다른 컨설턴트로 자동 배정됩니다.</p>`,
    [{ label: '닫기', value: false }, { label: '변경', cls: 'primary', value: () => $('#mvSlot').value }]);
  if (!v) return;
  const res = await call({ action: 'c_staff_move', id: r.id, slot: v() });
  if (!res.ok) alert(errText(res)); else alert(`${res.booking.slot} · ${res.booking.expertName}(으)로 변경했습니다.`);
  loadConsult();
}
async function onsite(slot) {
  const d = X.cinfo.days.find(x => x.id === X.cday), ex = X.cexperts || [];
  const hold = X.clist.filter(r => r.status !== 'canceled');
  const open = X.cinfo.slots.filter(t => atDay(d.date, t) > cNow() && hold.filter(r => r.slot === t).length < ex.length);
  if (!open.length) return alert('남은 자리가 없습니다.');
  const v = await modal('현장 상담 접수', `<p class="muted" style="margin-top:0">남은 자리에만 접수됩니다. 연구비 컨설턴트는 자동 배정됩니다.</p>
    <div class="grid"><label>상담 시간<select id="oSlot">${open.map(t => `<option value="${t}" ${t === slot ? 'selected' : ''}>${t} (잔여 ${ex.length - hold.filter(r => r.slot === t).length})</option>`).join('')}</select></label>
      <label>성명 *<input id="oName"></label><label>휴대폰번호 *<input id="oPhone" inputmode="numeric" maxlength="11"></label>
      <label>기관명<input id="oOrg"></label><label>동행 인원 (본인 제외)<input id="oComp" type="number" min="0" max="10" value="0"></label></div>
    <label class="form-label" style="margin-top:10px">상담 질문<textarea id="oQ" rows="3" style="font-family:inherit;font-size:15px"></textarea></label>`,
    [{ label: '닫기', value: false }, { label: '접수', cls: 'primary', value: () => ({ slot: $('#oSlot').value, name: $('#oName').value.trim(), phone: $('#oPhone').value.replace(/\D/g, ''),
      org: $('#oOrg').value.trim(), companions: $('#oComp').value, question: $('#oQ').value.trim() }) }]);
  if (!v) return;
  const f = v();                                      // 모달은 닫혀도 입력칸 값은 남아 있음
  if (!f.name || f.phone.length < 10) { alert('성명과 휴대폰번호를 정확히 입력해 주세요.'); return onsite(f.slot); }
  const res = await call({ action: 'c_staff_book', day: X.cday, ...f });
  if (!res.ok) alert(errText(res));
  else alert(`${res.booking.slot} · ${res.booking.expertName}에게 배정되었습니다.`);
  loadConsult();
}
async function consultCsv() {
  const d = X.cinfo.days.find(x => x.id === X.cday) || {};
  const head = ['시간', '연구비 컨설턴트', '성명', '기관', '휴대폰번호', '과제번호', '접수번호', '동행인원', '상담 질문', '첨부 이미지', '상담 내용', '상담 내용 저장', '상태', '신청시각', '경로', '상담 완료 시각', '불참 처리 시각', '취소시각', '취소자', '취소사유', '시간 변경'];
  const rows = X.clist.slice().sort((a, b) => a.slot.localeCompare(b.slot) || String(a.expert).localeCompare(String(b.expert))).map(r => [r.slot, r.expertName, r.name, r.org,
    txt(r.phone), txt(r.projectNo), r.receiptNo, r.companions, r.question, r.hasImage ? 'Y' : '', r.note || '', [r.noteAt, r.noteBy].filter(Boolean).join(' · '),
    (CST[r.status] || [r.status])[0], r.createdAtText, r.source === 'onsite' ? '현장' : '온라인', r.doneAtText || '', r.noshowAtText || '', r.canceledAtText || '',
    ({ self: '신청자', auto: '자동' })[r.cancelBy] || r.cancelBy || '', r.cancelReason || '', (r.history || []).map(h => `${h.from}→${h.to}`).join(', ')]);
  download(`상담${X.expert ? '_' + X.expert.name : ''}_${d.name || ''}_${d.date || ''}.csv`, '﻿' + [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
}

/* ---------- 회차 관리 · 1:1 맞춤 상담 일정 (관리자) ---------- */
const dtLocal = ms => { if (!ms) return ''; const t = new Date(ms + 9 * 3600e3), p = n => String(n).padStart(2, '0');
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}T${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`; };
const dtText = ms => ms ? dtLocal(ms).replace('T', ' ') : '-';
function renderRegSetup() {
  const r = X.reg, days = r.days || [];
  $('#regBody').innerHTML = `
    <div class="toolbar" style="margin-bottom:8px"><h2 style="margin:0;font-size:19px">설명회 회차</h2><span style="flex:1"></span>
      <button type="button" class="small primary" data-sess-edit="">+ 회차 추가</button></div>
    <p class="muted" style="margin:0 0 10px;font-size:14px">여기서 정한 일시·장소가 신청 페이지와 참석 확인증에 그대로 쓰입니다. 접수 시작~마감 사이, 행사 5일 전까지만 온라인 신청을 받습니다. <b>마감</b>으로 바꾸면 신청 페이지에서 바로 닫힙니다.</p>
    <div class="table-wrap" style="max-height:none"><table><thead><tr><th>회차ID</th><th>회차명</th><th>행사 일시</th><th>장소</th><th>정원</th><th>대기</th><th>접수 기간</th><th>상태</th><th>신청</th><th></th></tr></thead><tbody>
    ${r.sessions.map(x => `<tr><td class="nw"><b>${esc(x.id)}</b></td><td class="nw"><b>${esc(x.name)}</b></td><td class="nw">${esc(dtText(x.at))}</td><td>${esc(x.place)}</td>
      <td class="nw">${x.cap}명</td><td class="nw">${x.waitCap}명</td><td style="font-size:13px">${esc(dtText(x.openAt))}<br>~ ${esc(dtText(x.closeAt))}</td>
      <td class="nw">${x.status === 'OPEN' ? `<span class="pill ${(PH[x.phase] || [])[1] || 'no'}">${(PH[x.phase] || [x.phase])[0]}</span>` : '<span class="pill no">마감(수동)</span>'}</td>
      <td class="nw">확정 ${x.applied} · 대기 ${x.waiting}</td><td><button type="button" class="small" data-sess-edit="${esc(x.id)}">수정</button></td></tr>`).join('')
      || '<tr><td colspan="10" class="empty">회차가 없습니다. [+ 회차 추가]로 만들어 주세요.</td></tr>'}</tbody></table></div>
    <div class="toolbar" style="margin:22px 0 8px"><h2 style="margin:0;font-size:19px">1:1 맞춤 상담 일정</h2><span style="flex:1"></span>
      <button type="button" class="small primary" data-day-edit="">+ 상담 일정 추가</button></div>
    <p class="muted" style="margin:0 0 10px;font-size:14px">대상 회차에 참석 확정된 분만 그날 상담을 신청할 수 있습니다. 시간대(09:00~16:30, 점심 제외 30분 단위)와 연구비 컨설턴트 수에 따라 정원이 정해집니다.</p>
    <div class="table-wrap" style="max-height:none"><table><thead><tr><th>일정ID</th><th>일정명</th><th>날짜</th><th>장소</th><th>대상 회차</th><th>신청 시작</th><th>사용</th><th>상담 신청</th><th></th></tr></thead><tbody>
    ${days.map(d => `<tr><td class="nw"><b>${esc(d.id)}</b></td><td class="nw">${esc(d.name)}</td><td class="nw">${esc(d.date)}</td><td>${esc(d.place)}</td>
      <td class="nw">${esc(String(d.sessions).split(',').map(id => (r.sessions.find(x => x.id === id) || {}).name || id).join(', '))}</td>
      <td class="nw">${esc(dtText(d.openAt))}</td><td>${d.use ? '<span class="pill ok">사용</span>' : '<span class="pill no">안 씀</span>'}</td>
      <td class="nw">${d.count}건</td><td><button type="button" class="small" data-day-edit="${esc(d.id)}">수정</button></td></tr>`).join('')
      || '<tr><td colspan="9" class="empty">상담 일정이 없습니다.</td></tr>'}</tbody></table></div>`;
}
async function editSession(id) {
  const r = X.reg, x = r.sessions.find(s => s.id === id), isNew = !x;
  const nextId = 'S' + String(Math.max(0, ...r.sessions.map(s => +(String(s.id).match(/\d+/) || [0])[0])) + 1).padStart(3, '0');
  const f = x || { id: nextId, name: '', at: 0, place: '', cap: 100, waitCap: 20, openAt: 0, closeAt: 0, status: 'OPEN' };
  const body = `<div class="x-form">
    <label class="form-label">회차ID<input id="seId" value="${esc(f.id)}" ${isNew ? '' : 'readonly style="background:#f4f5f7"'}></label>
    <label class="form-label">회차명<input id="seName" value="${esc(f.name)}" placeholder="예: 대전 1차"></label>
    <label class="form-label">행사 일시<input id="seAt" type="datetime-local" value="${dtLocal(f.at)}"></label>
    <label class="form-label">장소<input id="sePlace" value="${esc(f.place)}" placeholder="예: KTX 대전역 우암홀"></label>
    <label class="form-label">정원 (명)<input id="seCap" type="number" min="0" value="${f.cap}"></label>
    <label class="form-label">대기 정원 (명)<input id="seWait" type="number" min="0" value="${f.waitCap}"></label>
    <label class="form-label">접수 시작<input id="seOpen" type="datetime-local" value="${dtLocal(f.openAt)}"></label>
    <label class="form-label">접수 마감<input id="seClose" type="datetime-local" value="${dtLocal(f.closeAt)}"></label>
    <label class="form-label">상태<select id="seStatus"><option value="OPEN" ${f.status === 'OPEN' ? 'selected' : ''}>접수 진행 (기간·정원에 따라 자동)</option>
      <option value="CLOSED" ${f.status !== 'OPEN' ? 'selected' : ''}>마감 (신청 페이지에서 닫힘)</option></select></label></div>
    ${x && x.applied > x.cap ? '' : ''}${x ? `<p class="muted" style="font-size:13px;margin:10px 0 0">지금 참석 확정 ${x.applied}명 · 대기 ${x.waiting}명. 정원을 줄여도 이미 확정된 분은 그대로이며, 대기자는 [접수 현황]에서 직접 승인합니다.</p>` : ''}
    <div id="seMsg"></div>`;
  let vals = null;
  const btns = [{ label: '닫기', value: false }];
  if (x && !x.applied && !x.waiting) btns.push({ label: '회차 삭제', cls: 'danger', value: 'del' });
  btns.push({ label: '저장', cls: 'primary', value: () => { vals = { id: $('#seId').value.trim().toUpperCase(), name: $('#seName').value.trim(), at: $('#seAt').value,
    place: $('#sePlace').value.trim(), cap: $('#seCap').value.trim(), waitCap: $('#seWait').value.trim(), openAt: $('#seOpen').value, closeAt: $('#seClose').value,
    status: $('#seStatus').value }; return true; } });
  let v = await modal(isNew ? '회차 추가' : `${x.name} 회차 수정`, body, btns);
  if (typeof v === 'function') v();
  if (!v) return;
  if (v === 'del') {
    if (!confirm(`${x.name}(${x.id}) 회차를 삭제합니다.`) || !await askPin('회차를 삭제하려면 관리자 비밀번호를 입력하세요.', true)) return;
    const res = await call({ action: 'r_admin_session_del', id: x.id });
    if (!res.ok) alert(res.error === 'inUse' ? `신청 내역 ${res.count}건이 있어 삭제할 수 없습니다. 상태를 '마감'으로 바꿔 주세요.` : errText(res));
    return loadReg();
  }
  if (!vals) return;
  const bad = !/^[A-Z0-9_-]{1,20}$/.test(vals.id) ? '회차ID는 영문 대문자·숫자로 적어 주세요. (예: S005)'
    : isNew && r.sessions.some(s => s.id === vals.id) ? '이미 있는 회차ID입니다.'
    : !vals.name ? '회차명을 적어 주세요.' : !vals.at ? '행사 일시를 정해 주세요.'
    : !/^\d+$/.test(vals.cap) || !/^\d+$/.test(vals.waitCap || '0') ? '정원과 대기 정원은 숫자로 적어 주세요.'
    : vals.openAt && vals.closeAt && vals.closeAt <= vals.openAt ? '접수 마감이 접수 시작보다 뒤여야 합니다.' : '';
  if (bad) { alert(bad); return editSession(id); }
  if (!await askPin(`${vals.name} 회차를 ${isNew ? '추가' : '수정'}하려면 관리자 비밀번호를 입력하세요.`, true)) return;
  const res = await call({ action: 'r_admin_session_save', ...vals });
  if (!res.ok) { alert({ period: '접수 마감이 접수 시작보다 뒤여야 합니다.', cap: '정원은 숫자로 적어 주세요.', input: '회차명과 행사 일시를 확인해 주세요.' }[res.error] || errText(res)); return editSession(id); }
  await loadReg();
  if (typeof syncTick === 'function') { state.lastFull = 0; syncTick(true); }     // 데스크 회차 목록·확인증 문구도 갱신
}
async function editDay(id) {
  const r = X.reg, d = (r.days || []).find(x => x.id === id), isNew = !d;
  const nextId = 'C' + (Math.max(0, ...(r.days || []).map(x => +(String(x.id).match(/\d+/) || [0])[0])) + 1);
  const f = d || { id: nextId, name: '', date: '', place: '', sessions: '', openAt: 0, use: true };
  const chosen = String(f.sessions || '').split(',');
  const body = `<div class="x-form">
    <label class="form-label">일정ID<input id="deId" value="${esc(f.id)}" ${isNew ? '' : 'readonly style="background:#f4f5f7"'}></label>
    <label class="form-label">일정명<input id="deName" value="${esc(f.name)}" placeholder="예: 대전"></label>
    <label class="form-label">날짜<input id="deDate" type="date" value="${esc(f.date)}"></label>
    <label class="form-label">장소<input id="dePlace" value="${esc(f.place)}" placeholder="예: KTX 대전역 상담실"></label>
    <label class="form-label">신청 시작<input id="deOpen" type="datetime-local" value="${dtLocal(f.openAt)}"></label>
    <label class="form-label">사용<select id="deUse"><option value="1" ${f.use ? 'selected' : ''}>사용</option><option value="0" ${f.use ? '' : 'selected'}>안 씀 (신청 페이지에서 숨김)</option></select></label></div>
    <div class="form-label" style="margin-top:12px">대상 회차 (이 회차 참석 확정자만 신청 가능)</div>
    <div style="display:flex;flex-wrap:wrap;gap:8px 16px;margin-top:6px">${r.sessions.map(x => `<label style="display:flex;gap:6px;align-items:center;font-weight:400">
      <input type="checkbox" class="deSess" value="${esc(x.id)}" ${chosen.includes(x.id) ? 'checked' : ''} style="width:auto">${esc(x.name)} <span class="muted">(${esc(dtText(x.at).slice(0, 10))})</span></label>`).join('')}</div>`;
  let vals = null;
  const btns = [{ label: '닫기', value: false }];
  if (d && !d.count) btns.push({ label: '일정 삭제', cls: 'danger', value: 'del' });
  btns.push({ label: '저장', cls: 'primary', value: () => { vals = { id: $('#deId').value.trim().toUpperCase(), name: $('#deName').value.trim(), date: $('#deDate').value,
    place: $('#dePlace').value.trim(), openAt: $('#deOpen').value, use: $('#deUse').value === '1',
    sessions: [...document.querySelectorAll('.deSess:checked')].map(c => c.value).join(',') }; return true; } });
  const v = await modal(isNew ? '1:1 맞춤 상담 일정 추가' : `${d.name || d.id} 상담 일정 수정`, body, btns);
  if (typeof v === 'function') v();
  if (!v) return;
  if (v === 'del') {
    if (!confirm(`${d.name || d.id} 상담 일정을 삭제합니다.`) || !await askPin('상담 일정을 삭제하려면 관리자 비밀번호를 입력하세요.', true)) return;
    const res = await call({ action: 'c_admin_day_del', id: d.id });
    if (!res.ok) alert(res.error === 'inUse' ? `상담 신청 ${res.count}건이 있어 삭제할 수 없습니다. '안 씀'으로 바꿔 주세요.` : errText(res));
    return loadReg();
  }
  if (!vals) return;
  const bad = !/^[A-Z0-9_-]{1,20}$/.test(vals.id) ? '일정ID는 영문 대문자·숫자로 적어 주세요. (예: C4)'
    : isNew && (r.days || []).some(x => x.id === vals.id) ? '이미 있는 일정ID입니다.'
    : !vals.date ? '날짜를 정해 주세요.' : !vals.sessions ? '대상 회차를 하나 이상 고르세요.' : '';
  if (bad) { alert(bad); return editDay(id); }
  if (!await askPin('상담 일정을 저장하려면 관리자 비밀번호를 입력하세요.', true)) return;
  const res = await call({ action: 'c_admin_day_save', ...vals });
  if (!res.ok) { alert(errText(res)); return editDay(id); }
  X.cinfo = null;
  await loadReg();
  if (typeof syncTick === 'function') { state.lastFull = 0; syncTick(true); }
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-sess-edit]'); if (a) return editSession(a.dataset.sessEdit);
  const b = e.target.closest('[data-day-edit]'); if (b) return editDay(b.dataset.dayEdit);
});

/* ---------- 연구비 컨설턴트 관리 (관리자) · 본인 비밀번호 변경 ---------- */
async function manageExperts(msg) {
  const r = await call({ action: 'c_admin_experts' });
  if (!r.ok) return alert(errText(r));
  const rows = r.experts.map(e => `<tr data-eno="${esc(e.no)}"><td class="nw"><b>${esc(e.no)}</b></td>
    <td><input class="xe-name" value="${esc(e.name)}" style="min-width:140px"></td>
    <td><input class="xe-pin" type="password" inputmode="numeric" autocomplete="new-password" placeholder="${e.hasPin ? '바꿀 때만 입력' : '비밀번호 정하기'}" style="min-width:130px"></td>
    <td class="nw"><label style="display:flex;gap:6px;align-items:center;font-weight:400"><input type="checkbox" class="xe-use" ${e.use ? 'checked' : ''} style="width:auto">사용</label></td>
    <td class="nw">${e.hasPin ? '<span class="pill ok">설정됨</span>' : '<span class="pill warn">미설정</span>'}${e.locked ? ' <span class="pill err">잠김(10분)</span>' : ''}</td></tr>`).join('');
  const body = `${msg ? `<div class="msg ok">${esc(msg)}</div>` : ''}
    <p class="muted" style="margin-top:0;font-size:14px">비밀번호는 <b>숫자 4~12자리</b>입니다. 저장된 비밀번호는 암호화되어 관리자도 볼 수 없으니, 정한 뒤 컨설턴트에게 직접 알려 주세요.
    5번 틀리면 10분 동안 잠기며, 새 비밀번호를 정하면 바로 풀립니다. <b>사용</b>을 끄면 로그인과 상담 배정에서 빠집니다(시간대별 정원도 줄어듭니다).</p>
    <div class="table-wrap" style="max-height:none"><table><thead><tr><th>번호</th><th>이름</th><th>새 비밀번호</th><th>사용</th><th>상태</th></tr></thead><tbody>${rows}</tbody></table></div>
    <button type="button" class="small" id="xeAdd" style="margin-top:8px">+ 컨설턴트 추가</button>`;
  setTimeout(() => { const b = $('#xeAdd'); if (b) b.onclick = () => {
    const n = Math.max(0, ...r.experts.map(e => +e.no || 0)) + 1;
    $('#xmBody tbody').insertAdjacentHTML('beforeend', `<tr data-eno="${n}" data-new="1"><td class="nw"><b>${n}</b></td><td><input class="xe-name" value="컨설턴트 ${n}" style="min-width:140px"></td>
      <td><input class="xe-pin" type="password" inputmode="numeric" autocomplete="new-password" placeholder="비밀번호 정하기" style="min-width:130px"></td>
      <td class="nw"><label style="display:flex;gap:6px;align-items:center;font-weight:400"><input type="checkbox" class="xe-use" checked style="width:auto">사용</label></td><td><span class="pill warn">새로 추가</span></td></tr>`); }; }, 0);
  let edits = null;
  const v = await modal('연구비 컨설턴트 관리', body, [{ label: '닫기', value: false }, { label: '저장', cls: 'primary', value: () => {
    edits = [...document.querySelectorAll('#xmBody tr[data-eno]')].map(tr => ({ no: tr.dataset.eno, isNew: !!tr.dataset.new,
      name: tr.querySelector('.xe-name').value.trim(), pin: tr.querySelector('.xe-pin').value.trim(), use: tr.querySelector('.xe-use').checked }));
    return true; } }]);
  if (typeof v === 'function') v();
  if (!v || !edits) return;
  const bad = edits.find(x => x.pin && !/^\d{4,12}$/.test(x.pin));
  if (bad) { alert(`${bad.no}번: 비밀번호는 숫자 4~12자리로 정해 주세요.`); return manageExperts(); }
  if (!await askPin('연구비 컨설턴트 정보를 바꾸려면 관리자 비밀번호를 입력하세요.', true)) return;
  const old = new Map(r.experts.map(e => [e.no, e]));
  let n = 0;
  for (const x of edits) {
    const o = old.get(x.no);
    if (o && o.name === x.name && o.use === x.use && !x.pin) continue;
    const res = await call({ action: 'c_admin_expert_save', no: x.no, name: x.name, use: x.use, pin: x.pin || undefined });
    if (!res.ok) { alert(`${x.no}번 저장 실패: ${errText(res)}`); return manageExperts(); }
    n++;
  }
  X.cinfo = null;
  manageExperts(n ? `${n}명의 정보를 저장했습니다.` : '바뀐 내용이 없습니다.');
  loadConsult && loadConsult();
}
async function changeMyPin() {
  let vals = null;
  const v = await modal('내 비밀번호 변경', `<label class="form-label">새 비밀번호 (숫자 4~12자리)<input id="xpNew" type="password" inputmode="numeric" autocomplete="new-password"></label>
    <label class="form-label" style="margin-top:8px">한 번 더 입력<input id="xpNew2" type="password" inputmode="numeric" autocomplete="new-password"></label>`,
    [{ label: '취소', value: false }, { label: '변경', cls: 'primary', value: () => { vals = [$('#xpNew').value.trim(), $('#xpNew2').value.trim()]; return true; } }]);
  if (typeof v === 'function') v();
  if (!v || !vals) return;
  if (!/^\d{4,12}$/.test(vals[0])) return alert('비밀번호는 숫자 4~12자리로 정해 주세요.');
  if (vals[0] !== vals[1]) return alert('두 번 입력한 비밀번호가 다릅니다.');
  const r = await call({ action: 'c_staff_pin', newPin: vals[0] });
  if (!r.ok) return alert(errText(r));
  X.expert.pin = vals[0]; ss.set(X.expert);
  alert('비밀번호를 바꿨습니다. 다음 로그인부터 새 비밀번호를 쓰세요.');
}

/* =====================================================================
   연구비 컨설턴트 로그인 (잠금 화면에서)
   ===================================================================== */
const ss = { get() { try { return JSON.parse(sessionStorage.getItem('expertAuth') || 'null'); } catch (e) { return null; } },
             set(v) { try { v ? sessionStorage.setItem('expertAuth', JSON.stringify(v)) : sessionStorage.removeItem('expertAuth'); } catch (e) {} } };
$('#gate .modal-card').insertAdjacentHTML('beforeend', `
  <div id="gateExpertBox" style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line)">
    <button type="button" id="gateExpertBtn" style="width:100%">연구비 컨설턴트로 로그인</button>
    <form id="gateExpertForm" class="hidden" autocomplete="off" style="text-align:left">
      <label class="form-label">연구비 컨설턴트 번호<input id="geNo" inputmode="numeric" placeholder="예: 1"></label>
      <label class="form-label" style="margin-top:8px">개인 비밀번호<input id="gePin" type="password" inputmode="numeric"></label>
      <div id="geMsg"></div>
      <button type="submit" class="primary" style="width:100%;margin-top:12px">연구비 컨설턴트 로그인</button>
    </form></div>`);
$('#gateExpertBtn').onclick = () => { $('#gateExpertForm').classList.remove('hidden'); $('#gateExpertBtn').classList.add('hidden'); setTimeout(() => $('#geNo').focus(), 30); };
$('#gateExpertForm').onsubmit = async e => {
  e.preventDefault();
  const a = { no: $('#geNo').value.trim(), pin: $('#gePin').value.trim() };
  X.expert = a;
  const r = await call({ action: 'c_staff_login' });
  if (!r.ok || r.role !== 'expert') { X.expert = null; $('#geMsg').innerHTML = `<div class="msg err">${r.error === 'auth' || r.ok ? '번호 또는 비밀번호가 맞지 않습니다.' : esc(errText(r))}</div>`; return; }
  a.name = r.me.name; ss.set(a);
  location.reload();                                  // 연구비 컨설턴트 화면으로 새로 시작 (관리자 기능은 불러오지 않음)
};
$('#btnExpertOut').onclick = () => { ss.set(null); location.reload(); };

// 연구비 컨설턴트 모드: 관리자 잠금·명단 동기화 없이 '1:1 맞춤 상담'만
E.expertStart = () => {
  const a = ss.get(); if (!a) return false;
  X.expert = a;
  document.body.classList.add('expert-mode');
  $('#hdrEvent').textContent = '1:1 맞춤 상담 · ' + a.name; $('#hdrSub').textContent = '연구비 컨설턴트 화면';
  X.ctab = 'live';
  go('view-consult');
  return true;
};
})();
