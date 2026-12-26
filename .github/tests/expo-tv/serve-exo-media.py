"""Serve only the generated Android TV test media over adb reverse."""
from argparse import ArgumentParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import ssl

MEDIA = re.compile(r'/(?:clip\.mp4|(?:live|radio)(?:\.m3u8|-[0-9]{3}\.ts)|backdrop(?:-[23])?\.jpg)')
TYPES = {'.mp4': 'video/mp4', '.ts': 'video/mp2t', '.m3u8': 'application/vnd.apple.mpegurl',
         '.jpg': 'image/jpeg'}


def byte_range(header, size):
    # Media3 sends open-ended ranges. The thumbnail reader requests bounded blocks.
    match = re.fullmatch(r'bytes=([0-9]{0,19})-([0-9]{0,19})', header)
    if not match or not any(match.groups()):
        return None
    first, last = match.groups()
    start = int(first) if first else max(0, size - int(last))
    end = min(size - 1, int(last)) if first and last else size - 1
    return (start, end) if start <= end else None


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    timeout = 15

    def do_HEAD(self):
        self.serve(False)

    def do_GET(self):
        self.serve(True)

    def serve(self, send_body):
        if not MEDIA.fullmatch(self.path):
            return self.send_error(404)
        file = self.server.media / self.path[1:]
        if file.is_symlink() or not file.is_file():
            return self.send_error(404)
        size = file.stat().st_size
        ranges = self.headers.get_all('Range', [])
        start, end = 0, size - 1
        if ranges:
            selected = byte_range(ranges[0], size) if len(ranges) == 1 else None
            if selected is None:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{size}')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            start, end = selected
        count = end - start + 1
        self.send_response(206 if ranges else 200)
        self.send_header('Content-Type', TYPES[file.suffix])
        self.send_header('Content-Length', str(count))
        self.send_header('Accept-Ranges', 'bytes')
        if ranges:
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        self.end_headers()
        if not send_body:
            return
        with file.open('rb') as stream:
            stream.seek(start)
            try:
                while count:
                    data = stream.read(min(count, 65536))
                    if not data:
                        self.close_connection = True
                        return
                    self.wfile.write(data)
                    count -= len(data)
            except (BrokenPipeError, ConnectionResetError, ssl.SSLEOFError):
                # Seeking abandons the previous stream before the response ends.
                self.close_connection = True


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('media_dir', type=Path)
    parser.add_argument('cert')
    parser.add_argument('key')
    args = parser.parse_args()
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(args.cert, args.key)
    with ThreadingHTTPServer(('127.0.0.1', 18733), Handler) as server:
        server.media = args.media_dir.resolve(strict=True)
        server.socket = tls.wrap_socket(server.socket, server_side=True)
        server.serve_forever()
