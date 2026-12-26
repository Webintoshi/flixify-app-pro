"""Generate local, time-coded Android TV media. Run in an empty fixture directory."""
import math
import random
import subprocess

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

WIDTH, HEIGHT, FPS, SECONDS = 960, 540, 16, 240
SHORE = 336
# Sky, horizon, haze, distant ridges, near ridges, sun, water
PALETTES = {
    0: ('262d66', 'f68a79', 'ffc88a', 'a95b6a', '332440', 'fff1b0', '403460'),
    52: ('153c78', '8fd6f5', 'd7e9d6', '72a3af', '213e56', 'fffde0', '16566a'),
    109: ('2d265d', 'cb4f64', 'ffad5c', '894364', '271d3a', 'ffdb86', '592c4f'),
    152: ('050d24', '25326b', '736596', '35305b', '111630', 'd4ecff', '111632'),
    192: ('071732', '1f5477', '948aa7', '315074', '0c213d', 'e4fcff', '0d2e4b'),
    240: ('43294f', 'fd886f', 'ffcb83', 'a65470', '351f40', 'ffecb1', '512d58'),
}
RNG = random.Random(72)


def mix(a, b, fraction):
    return tuple(round(x + (y - x) * fraction) for x, y in zip(a, b))


def palette(t):
    times = list(PALETTES)
    i = next(i for i in range(1, len(times)) if t <= times[i])
    a, b = times[i - 1:i + 1]
    return [mix(bytes.fromhex(x), bytes.fromhex(y), (t-a)/(b-a))
            for x, y in zip(PALETTES[a], PALETTES[b])]


def gradient(height, a, b):
    strip = Image.new('RGB', (1, height))
    strip.putdata([mix(a, b, y / (height - 1)) for y in range(height)])
    return strip.resize((WIDTH, height), Image.Resampling.NEAREST)


def mountains(index):
    # Layered fractal ridges, lit on one slope and shaded on the other.
    n = 1024
    heights = [0] * (n + 1)
    scale = 112
    while n > 1:
        for x in range(n // 2, 1024, n):
            heights[x] = (heights[x - n//2] + heights[x + n//2]) / 2 + RNG.uniform(-scale, scale)
        n //= 2
        scale *= .63
    mask = Image.new('L', (WIDTH, SHORE))
    relief = Image.new('L', mask.size)
    draw, light = ImageDraw.Draw(mask), ImageDraw.Draw(relief)
    for x in range(WIDTH):
        y = 166 + index * 36 + int(heights[x] * .52 + 41 * math.sin(math.pi*x/WIDTH))
        y = max(95, min(y, SHORE-1))
        draw.line((x, y, x, SHORE), 255)
        slope = int(heights[x+9] - heights[x])
        brightness = max(0, min(36, 12 - slope * 2))
        light.line((x, y, x + (SHORE-y)//3, SHORE), brightness)
    return mask, relief.filter(ImageFilter.GaussianBlur(1.2))


def forest():
    mask = Image.new('L', (WIDTH, HEIGHT))
    draw = ImageDraw.Draw(mask)
    for x in range(-20, WIDTH + 20, 2):
        base = 487 - int(130 * (abs(x - 478)/490)**1.4 + 10*math.sin(x*.026))
        draw.line((x, base, x, HEIGHT), 255, 3)
        size = round(RNG.uniform(6, 22) + 62 * (abs(x - 490)/500)**4 * RNG.random())
        if x in (30, 92, 848, 924):
            size += 55
        for h in range(size):
            spread = int((size-h) * RNG.uniform(.048, .155))
            draw.line((x-spread, base-h+2, x+spread, base-h), 255)
    return mask


def clouds():
    sky = Image.new('L', (2*WIDTH, 190))
    draw = ImageDraw.Draw(sky)
    for _ in range(44):
        x, y = RNG.randrange(2*WIDTH), RNG.randrange(25, 176)
        length = RNG.randrange(60, 260)
        draw.polygon([(x, y), (x + length*.4, y-3), (x+length, y-6),
                      (x + length*.6, y+1)], RNG.randrange(6, 48))
    return sky.filter(ImageFilter.GaussianBlur(2))


RIDGES = [mountains(i) for i in range(4)]
TREES, CLOUDS = forest(), clouds()
GLOW = ImageOps.invert(Image.radial_gradient('L')).point(
    lambda v: round(210*max(0, (v-77)/178)**2)).resize((560, 470))
STARS = [(RNG.randrange(WIDTH), RNG.randrange(160), RNG.uniform(.1, .8)) for _ in range(260)]
RIPPLES = [(RNG.randrange(WIDTH), RNG.randrange(SHORE, HEIGHT), RNG.random()) for _ in range(650)]
try:
    FONT = ImageFont.truetype('DejaVuSansMono.ttf', 13)
except OSError:
    FONT = ImageFont.load_default(size=13)


def landscape(t):
    sky, horizon, haze, far, near, sun, water = palette(t)
    scene = Image.new('RGB', (WIDTH, HEIGHT))
    scene.paste(gradient(216, sky, horizon), (0, 0))
    scene.paste(gradient(SHORE-216, horizon, haze), (0, 216))
    draw = ImageDraw.Draw(scene)
    night = max(0, min(1, (t-112)/34, (228-t)/36))
    if night:
        for x, y, value in STARS:
            draw.point((x, y), mix(sky, sun, night*value))
    dx = int(t*3.3)
    scene.paste(haze, (0, 0, WIDTH, 190), CLOUDS.crop((dx, 0, dx+WIDTH, 190)))
    x = int(550 + 214 * math.sin(.039*t))
    y = int(136 - 72*math.sin(.052*t) + 10*math.sin(.11*t))
    scene.paste(haze, (x-280, y-235, x+280, y+235), GLOW)
    radius = 31 - round(10 * night)
    draw.ellipse((x-radius, y-radius, x+radius, y+radius), fill=sun)
    for i, (mask, relief) in enumerate(RIDGES):
        base = mix(far, near, i/3)
        layer = gradient(SHORE, base, mix(base, haze, .36 - i*.095))
        layer.paste(haze, (0, 0, WIDTH, SHORE), relief)
        scene.paste(layer, (0, 0), mask)
    mirror = ImageOps.flip(scene.crop((0, 0, WIDTH, SHORE))).resize((WIDTH, HEIGHT-SHORE))
    mirror = Image.blend(mirror, gradient(HEIGHT-SHORE, near, water), .43)
    scene.paste(mirror, (0, SHORE))
    for row in range(1, HEIGHT-SHORE, 3):
        sway = int((3 + row*.12) * math.sin(row * 2.7 + t*2.1))
        scene.paste(mirror.crop((0, row, WIDTH, row+1)), (sway, SHORE+row))
    for rx, ry, phase in RIPPLES:
        wave = math.sin(t*2.3 + phase*11 + ry)
        u = int(rx + wave*4)
        strength = max(0, 1-abs(u-x)/(10+(ry-SHORE)*.52))**2
        draw.line((u, ry, u+2+int(phase*20), ry), mix(water, sun, .19+strength*(.55+.22*wave)))
    scene.paste(mix(near, (0, 7, 18), .78), (0, 0, WIDTH, HEIGHT), TREES)
    for i in range(6):
        bx = int((t*17 + 222 + i*25) % 1190) - 130
        by = 116 + int(20*math.sin(t*.38 + i*.3) + abs(i-3)*7)
        wing = int(4*math.sin(t*5 + i))
        draw.line((bx-6, by-wing, bx-3, by-1-wing, bx, by, bx+3, by-2-wing, bx+6, by-wing), near)
    return scene


def frames():
    # Paint the detailed background only four times a second. Interpolate the
    # intermediate frames in native Pillow code and stamp each one separately.
    previous = landscape(0)
    for second in range(SECONDS * 4):
        future = landscape((second + 1) / 4)
        for sub in range(FPS//4):
            number = second * (FPS//4) + sub
            clock, frame = divmod(number, FPS)
            image = Image.blend(previous, future, sub / (FPS//4))
            draw = ImageDraw.Draw(image, 'RGBA')
            draw.rounded_rectangle((WIDTH-102, 18, WIDTH-21, 40), 4, fill=(0, 8, 20, 116))
            label = f'{clock//60:02}:{clock%60:02}:{frame:02}'
            draw.text((WIDTH-62, 29), label, font=FONT, anchor='mm', fill=(251, 250, 246, 210))
            yield image
        previous = future


def main():
    import imageio_ffmpeg
    ffmpeg = [imageio_ffmpeg.get_ffmpeg_exe(), '-loglevel', 'error', '-n']
    for filename, t in [('backdrop.jpg', 0), ('backdrop-2.jpg', 53), ('backdrop-3.jpg', 167)]:
        landscape(t).save(filename, quality=93)
    cmd = ffmpeg + ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-video_size', f'{WIDTH}x{HEIGHT}',
                    '-framerate', str(FPS), '-i', 'pipe:0', '-f', 'lavfi', '-i',
                    f'anullsrc=r=48000:cl=stereo:d={SECONDS}', '-c:a', 'aac', '-b:a', '64k',
                    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
                    '-g', str(FPS), '-sc_threshold', '0', '-movflags', '+faststart', 'clip.mp4']
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
        for image in frames():
            encoder.stdin.write(image.tobytes())
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError('Failed to encode Android TV test video')
    hls = ['-f', 'hls', '-hls_time', '3', '-hls_playlist_type', 'vod', '-hls_segment_filename']
    subprocess.run(ffmpeg + ['-i', 'clip.mp4', '-c', 'copy'] + hls +
                   ['live-%03d.ts', 'live.m3u8'], check=True)
    subprocess.run(ffmpeg + ['-f', 'lavfi', '-i', f'sine=frequency=440:duration={SECONDS}:sample_rate=48000',
                            '-af', 'volume=0.06', '-c:a', 'aac', '-b:a', '64k'] + hls +
                   ['radio-%03d.ts', 'radio.m3u8'], check=True)


if __name__ == '__main__':
    main()
