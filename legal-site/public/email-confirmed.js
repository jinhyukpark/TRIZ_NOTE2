// The one-time auth code must not remain in browser history or be sent to another site.
const query = new URLSearchParams(location.search);
const fragment = new URLSearchParams(location.hash.slice(1));
const error = query.get('error') || fragment.get('error');
const confirmed = Boolean(query.get('code') || fragment.get('access_token'));
history.replaceState(null, '', location.pathname);
if (error) {
  document.getElementById('status-ko').textContent = '이메일 인증을 완료하지 못했습니다';
  document.getElementById('detail-ko').textContent = '링크가 만료되었거나 이미 사용됐을 수 있습니다. 앱에서 다시 가입하거나 고객지원에 문의해 주세요.';
  document.getElementById('status-en').textContent = 'Email confirmation failed';
  document.getElementById('detail-en').textContent = 'The link may have expired or already been used. Return to the app or contact support.';
} else if (confirmed) {
  document.getElementById('status-ko').textContent = '이메일 인증이 완료되었습니다';
  document.getElementById('detail-ko').textContent = 'TRIZ NOTE 앱으로 돌아가 가입한 이메일과 비밀번호로 로그인해 주세요.';
  document.getElementById('status-en').textContent = 'Email confirmed';
  document.getElementById('detail-en').textContent = 'Return to the TRIZ NOTE app and sign in with your email and password.';
}
