/* 수퍼베이스 연결 정보 — 수퍼베이스 대시보드 → Project Settings → API 에서 복사해 넣으세요.
 *  supabaseUrl : Project URL (https://xxxx.supabase.co)
 *  supabaseKey : anon public 키 (또는 Publishable key). 공개용 키라서 여기 적어도 됩니다.
 *  ※ service_role(secret) 키는 절대 넣지 마세요.
 */
window.APP_CONFIG = {
  supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
  supabaseKey: 'YOUR-ANON-KEY',
  // 참석자 휴대폰 확인증 화면에 보여 줄 링크 (비우면 해당 안내를 숨김)
  surveyUrl: '',   // 만족도 조사 (예: 네이버 폼, 오픈서베이 등)
  filesUrl: '',    // 설명회 발표 자료 다운로드
};

/* 모든 페이지가 쓰는 서버 호출: public.api(p) 하나만 부릅니다. 실패하면 {ok:false, error:'network'} */
window.rpc = async function rpc(p, timeoutMs) {
  const c = window.APP_CONFIG || {};
  if (!c.supabaseUrl || /YOUR-/.test(c.supabaseUrl + c.supabaseKey)) return { ok: false, error: 'config' };
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs || 20000);
  try {
    const r = await fetch(c.supabaseUrl.replace(/\/+$/, '') + '/rest/v1/rpc/api', {
      method: 'POST', signal: ctl.signal,
      headers: Object.assign({ 'Content-Type': 'application/json', apikey: c.supabaseKey },
        /^eyJ/.test(c.supabaseKey) ? { Authorization: 'Bearer ' + c.supabaseKey } : {}),   // 예전 anon 키(JWT)만 Authorization에도 넣음
      body: JSON.stringify({ p }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || typeof j !== 'object') return { ok: false, error: 'network', status: r.status };
    return j;
  } catch (e) {
    return { ok: false, error: 'network' };
  } finally { clearTimeout(t); }
};
window.rpcReady = () => { const c = window.APP_CONFIG || {}; return !!c.supabaseUrl && !/YOUR-/.test(c.supabaseUrl + c.supabaseKey); };
