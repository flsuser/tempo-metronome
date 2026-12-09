"""Build the vector favicon and opaque iPhone PNGs from the same simple artwork.

Run with Python + Pillow. No runtime dependency is required by the website.
"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[1] / 'dist'
SCALE = 4
canvas = Image.new('RGB', (512 * SCALE, 512 * SCALE), '#255c4c')
draw = ImageDraw.Draw(canvas)
svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">',
       '<rect width="512" height="512" fill="#255c4c"/>']

def polygon(points, fill):
    draw.polygon([(x*SCALE, y*SCALE) for x,y in points], fill=fill)
    svg.append(f'<polygon points="{" ".join(f"{x},{y}" for x,y in points)}" fill="{fill}"/>')

def circle(x, y, r, fill):
    draw.ellipse(((x-r)*SCALE,(y-r)*SCALE,(x+r)*SCALE,(y+r)*SCALE),fill=fill)
    svg.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}"/>')

def line(a, b, fill, width):
    draw.line([tuple(v*SCALE for v in a),tuple(v*SCALE for v in b)],fill=fill,width=width*SCALE)
    for x,y in [a,b]:
        r=width/2
        draw.ellipse(((x-r)*SCALE,(y-r)*SCALE,(x+r)*SCALE,(y+r)*SCALE),fill=fill)
    svg.append(f'<path d="M{a[0]} {a[1]} L{b[0]} {b[1]}" stroke="{fill}" stroke-width="{width}" stroke-linecap="round"/>')

polygon([(241,100),(271,100),(368,377),(144,377)], '#e4efc9')
polygon([(251,147),(261,147),(326,342),(186,342)], '#377560')
for y,half in [(207,11),(242,16),(277,21)]:
    line((256-half,y),(256+half,y),'#a8c8a4',5)
line((256,326),(330,143),'#e7b75e',14)
polygon([(295,171),(331,186),(315,224),(279,209)],'#f7d28a')
circle(256,326,18,'#255c4c')
circle(256,326,8,'#e7b75e')
draw.rounded_rectangle((134*SCALE,377*SCALE,378*SCALE,414*SCALE),radius=12*SCALE,fill='#e4efc9')
svg.append('<rect x="134" y="377" width="244" height="37" rx="12" fill="#e4efc9"/>')
svg.append('</svg>')
(OUT / 'icon.svg').write_text('\n'.join(svg)+'\n',encoding='utf-8')
for name, size in [('apple-touch-icon.png',180),('icon-512.png',512),('favicon-32.png',32)]:
    canvas.resize((size,size),Image.Resampling.LANCZOS).save(OUT / name,optimize=True)
    print(f'{name}: {size}x{size} opaque RGB PNG')
