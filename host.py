import json
import os
import subprocess
import time
from http.server import HTTPServer, SimpleHTTPRequestHandler
from ssl import SSLContext, PROTOCOL_TLS_SERVER


def git_commit():
    try:
        return subprocess.check_output(
            ['git', 'rev-parse', '--short', 'HEAD'],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
    except Exception:
        return 'unknown'


COMMIT = git_commit()
BUILD_ID = f"{time.strftime('%Y%m%d-%H%M%S')}-{COMMIT}"
BUILD = {
    'id': BUILD_ID,
    'commit': COMMIT,
    'started_at': time.strftime('%Y-%m-%dT%H:%M:%S'),
}


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        # Always serve fresh sources so iteration is not masked by browser cache.
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        self.send_header('X-Build-Id', BUILD_ID)
        super().end_headers()

    def do_GET(self):
        path = self.path.split('?', 1)[0]
        if path == '/build.json':
            body = json.dumps(BUILD).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        if path == '/cache.manifest':
            files = ['index.html', 'build.json']
            for root, _, filenames in os.walk('src'):
                for name in sorted(filenames):
                    rel = os.path.join(root, name).replace('\\', '/')
                    files.append(rel)
            lines = [
                'CACHE MANIFEST',
                f'# build={BUILD_ID}',
                '',
                'CACHE:',
                *files,
                '',
                'NETWORK:',
                '*',
                '',
                'FALLBACK:',
                'src/runtime/worker.js src/runtime/worker.js',
                '',
            ]
            body = '\n'.join(lines).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'text/cache-manifest; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        super().do_GET()


context = SSLContext(PROTOCOL_TLS_SERVER)
context.load_cert_chain('localhost.pem')
httpd = HTTPServer(('0.0.0.0', 443), Handler)
httpd.socket = context.wrap_socket(httpd.socket, server_side=True)
print(f'running server !! build={BUILD_ID}')
httpd.serve_forever()
