"""Draw fixtures' station identifiers onto local sample tiles."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

Path('channel').mkdir(exist_ok=True)
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 25)
labels = ['D', 'STAR', 'SHOW', 'NOW', 'TV8', '360', 'A2', 'TLC', 'CNBC', 'T2', 'K7', 'B',
          'DMAX', 'TRT1', 'ATV', 'TRT', 'NTV', 'A', '1', 'ZDF', 'F2', '7-24']
colors = ['#164a83', '#740f5f', '#ad213d', '#a33413', '#221c44', '#603789']
for index, name in enumerate(labels):
    canvas = Image.new('RGBA', (120, 80), '#ffffff')
    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle((12, 12, 107, 67), radius=12, fill=colors[index % len(colors)])
    draw.text((60, 40), name, font=font, fill='#ffffff', anchor='mm')
    canvas.save(f'channel/{name}.png')
