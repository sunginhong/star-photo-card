"""로컬·사내망 확인용 정적 서버.

기본 http.server 는 브라우저가 스크립트를 캐시해서 고친 내용이 안 보일 때가 있다.
항상 최신 파일을 받도록 캐시를 끄고 서비스한다.

실행: python3 serve.py [포트]
"""
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
    ThreadingHTTPServer(("", port), NoCacheHandler).serve_forever()
