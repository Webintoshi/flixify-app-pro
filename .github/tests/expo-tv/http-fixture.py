from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
import re
import time


class PlaybackFixture(SimpleHTTPRequestHandler):
    request_lock = Lock()
    live_paths = {'/live.ts', '/paused-live.ts'}
    live_requests = {}
    frozen_requests = {}

    def do_POST(self):
        path = self.path.removeprefix('/freeze')
        if self.path != '/freeze' + path or path not in self.live_paths:
            return self.send_error(404)
        with self.request_lock:
            active = self.live_requests.get(path)
            if active is not None:
                self.frozen_requests[path] = active
        if active is None:
            return self.send_error(409)
        self.log_message('Fixture froze %s at GET count %d', path, active)
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path in ('/clip.mp4', '/episode.mkv'):
            return self.on_demand()
        if self.path == '/delayed-live.ts':
            self.log_message('Delayed live connection accepted')
            time.sleep(7)
            return super().do_GET()
        if self.path not in self.live_paths:
            return super().do_GET()
        with self.request_lock:
            count = self.live_requests.get(self.path, 0) + 1
            self.live_requests[self.path] = count
        payload = Path('fixture/live.ts').read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', 'video/mp2t')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        # Send an initial buffer, then pace the 45-second fixture like a live stream.
        prefix = 188 * 256
        packet_batch = max(1, len(payload) // (45 * 8 * 188)) * 188
        try:
            self.wfile.write(payload[:prefix])
            for offset in range(prefix, len(payload), packet_batch):
                with self.request_lock:
                    frozen = self.frozen_requests.get(self.path) == count
                if frozen:
                    time.sleep(32)
                    return
                self.wfile.write(payload[offset:offset + packet_batch])
                self.wfile.flush()
                time.sleep(0.125)
        except (BrokenPipeError, ConnectionResetError):
            return

    def on_demand(self):
        filename = self.path[1:]
        payload = (Path('fixture') / filename).read_bytes()
        size = len(payload)
        requested = self.headers.get('Range')
        start, end = 0, size - 1
        if requested is not None:
            self.log_message('Media range %s of %s bytes', requested, size)
            byte_range = re.fullmatch(r'bytes=(\d*)-(\d*)', requested)
            if byte_range is None or not any(byte_range.groups()):
                return self.unsatisfiable_range(size)
            if byte_range[1]:
                start = int(byte_range[1])
                if byte_range[2]:
                    end = min(end, int(byte_range[2]))
            else:
                start = max(0, size - int(byte_range[2]))
            if start > end:
                return self.unsatisfiable_range(size)
        self.send_response(206 if requested else 200)
        self.send_header('Content-Type', 'video/mp4' if filename.endswith('.mp4') else 'video/x-matroska')
        self.send_header('Content-Length', str(end - start + 1))
        self.send_header('Accept-Ranges', 'bytes')
        if requested:
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        self.end_headers()
        self.wfile.write(payload[start:end + 1])

    def unsatisfiable_range(self, size):
        self.send_response(416)
        self.send_header('Content-Range', f'bytes */{size}')
        self.send_header('Content-Length', '0')
        self.end_headers()


class FixtureServer(ThreadingHTTPServer):
    daemon_threads = True


def handler(*args, **kwargs):
    return PlaybackFixture(*args, directory='fixture', **kwargs)


if __name__ == '__main__':
    FixtureServer(('127.0.0.1', 18788), handler).serve_forever()
