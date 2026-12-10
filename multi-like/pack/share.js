// 이미지를 저장하거나 공유한다. 카드와 사진찍기 결과가 함께 쓴다.

/** 파일로 내려받는다 */
export function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/**
 * 기기의 공유 시트로 이미지를 보낸다.
 * 결과: 'shared'(공유 시트로 보냄) · 'cancelled'(사용자가 닫음) · 'copied'(공유 시트가 없어 링크를 복사)
 *
 * 공유 시트와 클립보드 API 는 https 에서만 열린다. 사내 IP 같은 http 주소에서는 옛 방식으로 링크를 복사한다.
 * 버튼을 누른 그 자리에서 바로 불러야 한다(먼저 오래 기다리면 브라우저가 막는다). 그래서 blob 은 미리 만들어서 넘긴다.
 */
export async function shareBlob(blob, name, { title = '포토카드', url = location.href } = {}) {
  if (navigator.share) {
    const file = new File([blob], name, { type: blob.type });
    const data = navigator.canShare?.({ files: [file] }) ? { files: [file], title } : { title, url };
    try { await navigator.share(data); return 'shared'; }
    catch (err) { if (err.name === 'AbortError') return 'cancelled'; /* 그 밖의 실패는 링크 복사로 넘어간다 */ }
  }
  if (navigator.clipboard) await navigator.clipboard.writeText(url);
  else {
    const ta = document.createElement('textarea');
    ta.value = url; ta.readOnly = true;
    ta.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;padding:0;border:0;opacity:0;font-size:16px'; // 화면 안에 둬야 선택할 때 화면이 밀리지 않는다
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, url.length);
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) throw new Error('링크를 복사하지 못했습니다');
  }
  return 'copied';
}
