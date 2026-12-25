"""生成项目原创 SVG 插画与声明式题库。仅使用 Python 标准库。"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / 'assets' / 'art'
ART.mkdir(parents=True, exist_ok=True)


def svg(name, body, w=1000, h=340):
    (ART / f'{name}.svg').write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{body}</svg>', encoding='utf-8')


def rect(x, y, w, h, fill, r=0, stroke='none', sw=2):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>'


def ellipse(x, y, rx, ry, fill):
    return f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="{fill}"/>'


def path(d, fill, stroke='none', sw=3):
    return f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>'


def tree(x, y, scale=1):
    body = rect(-6, -10, 12, 95, '#a18c69', 5)
    body += ellipse(0, -20, 48, 65, '#92aa7a') + ellipse(-30, 3, 36, 42, '#a9bc8b')
    body += ellipse(29, -10, 34, 47, '#b3c596')
    return f'<g transform="translate({x} {y}) scale({scale})">{body}</g>'


def flowers():
    body = ''
    for x, y in [(65, 293), (115, 307), (870, 305), (940, 285), (450, 312)]:
        body += path(f'M{x} {y+10} v-15', 'none', '#809660', 2)
        body += ellipse(x-4, y-6, 5, 4, '#fff8d2') + ellipse(x+4, y-6, 5, 4, '#fff8d2')
        body += ellipse(x, y-10, 4, 5, '#fff8d2') + ellipse(x, y-5, 3, 3, '#d9a451')
    return body


def backdrop():
    return rect(0, 0, 1000, 340, '#eaf0dc', 26) + ellipse(500, 30, 550, 210, '#edf2e4')


kitchen = rect(0, 0, 1000, 340, '#f1e7d1', 26)
for x in range(40, 1000, 80):
    kitchen += path(f'M{x} 0 V270', 'none', '#e7ddc7', 1)
kitchen += rect(0, 273, 1000, 67, '#d8c29b')
kitchen += rect(60, 44, 185, 149, '#b4c5a3', 80, '#fff9ea', 10)
kitchen += path('M65 160 Q110 85 160 140 T240 135 V190 H65Z', '#90ad85')
kitchen += path('M151 46 V190 M65 118 H239', 'none', '#fff9ea', 7)
kitchen += rect(660, 50, 258, 10, '#9e7955', 5) + rect(640, 148, 290, 10, '#9e7955', 5)
for x, color, height in [(690, '#d1a86d', 40), (758, '#9eae80', 50), (833, '#cb8864', 34)]:
    kitchen += rect(x, 50-height, 40, height, color, 8) + rect(x-2, 47-height, 44, 8, '#776b4e', 3)
for x in [690, 750, 810, 870]:
    kitchen += ellipse(x, 126, 19, 19, '#fdf8e8') + ellipse(x, 126, 12, 12, '#e3d3b6')
kitchen += rect(565, 230, 370, 78, '#b2bc8c', 10) + rect(550, 214, 400, 20, '#a47d53', 7)
kitchen += rect(580, 247, 100, 42, '#c4cc9e', 8) + ellipse(630, 258, 4, 4, '#7b865c')
kitchen += rect(700, 247, 100, 42, '#c4cc9e', 8) + ellipse(750, 258, 4, 4, '#7b865c')
kitchen += ellipse(723, 206, 50, 10, '#94724e')
for x, y in [(705, 188), (734, 188), (721, 167)]:
    kitchen += ellipse(x, y, 16, 17, '#d9985b') + path(f'M{x} {y-16} q8 -12 15 -5', 'none', '#7a905f', 4)
kitchen += ellipse(870, 210, 35, 6, '#7f8e65') + rect(848, 176, 44, 33, '#f8edcf', 8)
kitchen += path('M868 178 Q840 142 866 130 Q882 146 868 178 M870 172 Q885 130 902 145 Q909 168 870 172', '#7f9c69')
kitchen += ellipse(400, 322, 220, 12, '#c9b58f')
svg('kitchen', kitchen)

bridge = backdrop() + ellipse(880, 55, 28, 28, '#ead39a')
bridge += path('M0 180 Q140 80 300 180 T650 160 T1000 170 V340 H0Z', '#c6d5b1')
bridge += path('M0 235 Q230 200 420 245 Q510 265 600 220 Q790 190 1000 228 V340 H0Z', '#b1c798')
bridge += path('M450 200 Q570 210 540 250 Q510 290 650 340 H380 Q460 280 430 250 Q400 220 450 200', '#a4ccd0')
for x, y in [(467, 248), (500, 277), (508, 319)]:
    bridge += path(f'M{x} {y} q16 -5 30 0', 'none', '#d4e9e3', 3)
bridge += tree(90, 137, 1.2) + tree(923, 145, 1.1) + tree(790, 157, .65)
bridge += path('M80 340 Q200 260 400 297 M630 299 Q760 275 900 340', 'none', '#e8d9b8', 36)
bridge += flowers()
svg('bridge', bridge)

home = backdrop() + ellipse(172, 60, 28, 28, '#eed6a0')
home += path('M0 205 Q220 100 480 200 T1000 175 V340 H0Z', '#c8d5ae')
home += rect(650, 110, 260, 188, '#e4c89f', 14)
home += path('M625 126 L779 28 L936 126Z', '#b57859')
home += path('M625 126 L779 28 L936 126', 'none', '#995f48', 8)
home += rect(741, 181, 77, 117, '#8a9e73', 38) + ellipse(799, 244, 5, 5, '#e7ce91')
home += rect(670, 151, 47, 57, '#f9efc7', 18) + path('M694 153 V205 M674 180 H715', 'none', '#ab9067', 4)
home += rect(845, 151, 47, 57, '#f9efc7', 18) + path('M869 153 V205 M849 180 H890', 'none', '#ab9067', 4)
home += tree(90, 150, 1.3) + tree(960, 160, .7)
home += path('M140 340 Q400 268 700 305 T910 340', 'none', '#eadcbb', 40) + flowers()
svg('home', home)

rabbit = ellipse(68, 207, 59, 9, '#c0b99a')
rabbit += ellipse(46, 46, 17, 43, '#fff8e9') + ellipse(86, 43, 17, 42, '#fff8e9')
rabbit += ellipse(46, 44, 8, 29, '#eac1ad') + ellipse(86, 42, 8, 28, '#eac1ad')
rabbit += ellipse(67, 150, 41, 54, '#fff8e9')
rabbit += path('M31 136 Q67 146 105 135 L103 190 Q67 205 30 188Z', '#96ac7d')
rabbit += rect(49, 157, 38, 30, '#bdcba5', 8)
rabbit += ellipse(67, 103, 48, 44, '#fff8e9')
rabbit += ellipse(48, 102, 4, 5, '#4e5140') + ellipse(86, 102, 4, 5, '#4e5140')
rabbit += ellipse(34, 117, 11, 7, '#edc0a6') + ellipse(100, 117, 11, 7, '#edc0a6')
rabbit += path('M62 114 L72 114 L67 120Z', '#b88473') + path('M67 119 Q62 129 57 123 M67 119 Q72 129 77 123', 'none', '#917263', 2)
rabbit += ellipse(37, 201, 20, 10, '#fff8e9') + ellipse(96, 201, 20, 10, '#fff8e9')
rabbit += ellipse(112, 160, 14, 22, '#fff8e9')
svg('rabbit', rabbit, 134, 218)

bear = ellipse(85, 201, 70, 9, '#b0b48f')
bear += ellipse(85, 142, 56, 60, '#b28762')
bear += ellipse(39, 43, 23, 25, '#b28762') + ellipse(129, 43, 23, 25, '#b28762')
bear += ellipse(39, 43, 13, 14, '#d1ac83') + ellipse(129, 43, 13, 14, '#d1ac83')
bear += ellipse(84, 81, 64, 55, '#bd926b') + ellipse(84, 104, 32, 22, '#e5c9a0')
bear += ellipse(59, 79, 4, 5, '#4b4c3b') + ellipse(109, 79, 4, 5, '#4b4c3b')
bear += ellipse(84, 96, 9, 6, '#5a4d3e') + path('M84 101 Q78 114 69 107 M84 101 Q90 114 99 107', 'none', '#76604b', 2)
bear += path('M41 133 Q83 147 130 132 L133 175 Q85 192 38 174Z', '#d5a35d')
bear += ellipse(40, 194, 25, 13, '#a77c58') + ellipse(128, 194, 25, 13, '#a77c58')
bear += ellipse(20, 151, 17, 30, '#bd926b') + ellipse(148, 151, 17, 30, '#bd926b')
svg('bear', bear, 170, 210)

cart = path('M5 25 H30 L44 89 H139', 'none', '#766f4e', 6)
cart += rect(30, 34, 118, 53, '#d59460', 12)
cart += rect(27, 30, 124, 12, '#ebbd83', 5)
for x in [49, 74, 99, 124]:
    cart += path(f'M{x} 46 V75', 'none', '#e5ae78', 3)
cart += ellipse(54, 101, 14, 14, '#6e735b') + ellipse(126, 101, 14, 14, '#6e735b')
cart += ellipse(54, 101, 6, 6, '#e6d6b2') + ellipse(126, 101, 6, 6, '#e6d6b2')
cart += path('M47 28 Q70 7 91 26 Q117 5 136 30Z', '#f6e4b4')
svg('cart', cart, 160, 120)

food = ellipse(40, 65, 32, 7, '#dfc59b') + path('M18 27 Q40 14 62 27 L40 65Z', '#dc9258')
food += path('M39 24 Q14 5 28 3 Q45 5 39 24 M40 22 Q50 -1 60 8 Q60 21 40 22', '#87a26e')
food += path('M27 36 L35 39 M38 47 L46 44', 'none', '#b97345', 3)
svg('food', food, 80, 80)

hand = path('M15 34 V12 Q15 4 23 7 Q26 8 26 14 V28 Q31 22 35 29 Q41 25 44 33 Q51 32 50 41 L46 56 Q44 62 34 62 H26 Q21 61 17 53 L5 38 Q0 29 7 28 Q10 28 15 34Z', '#fff8e9', '#a28461', 2)
svg('hand', hand, 56, 68)
svg('icon', rect(0, 0, 80, 80, '#e7eddb', 23) + '<g transform="translate(8 4) scale(.48)">' + rabbit + '</g>', 80, 80)
svg('sticker', ellipse(60, 60, 57, 57, '#f0d89a') + ellipse(60, 60, 48, 48, '#fff5d5') + '<g transform="translate(21 0) scale(.58)">' + food + '</g>' + path('M25 80 L45 83 L60 66 L72 82 L93 80 L83 95 L89 112 L61 105 L35 112 L40 95Z', '#91a576'), 120, 120)


def resource(stage, id_, target, choices, answer, initial='', final='', finals=(), tone=0):
    folder = ROOT / 'data' / stage
    folder.mkdir(parents=True, exist_ok=True)
    quoted = lambda values: ', '.join(f'"{v}"' for v in values)
    text = f'''[gd_resource type="Resource" script_class="QuestionData" load_steps=2 format=3]

[ext_resource type="Script" path="res://scripts/question_data.gd" id="1"]

[resource]
script = ExtResource("1")
id = "{stage}_{id_}"
stage = "{stage}"
target = "{target}"
options = PackedStringArray({quoted(choices)})
answer = "{answer}"
initial = "{initial}"
final_part = "{final}"
final_options = PackedStringArray({quoted(finals)})
tone = {tone}
'''
    (folder / f'{id_}.tres').write_text(text, encoding='utf-8')


letters = ['a', 'o', 'e', 'i', 'u', 'ü', 'b', 'p', 'm', 'f']
for i, letter in enumerate(letters):
    resource('letters', 'v' if letter == 'ü' else letter, letter,
             [letter, letters[(i+1) % 10], letters[(i+3) % 10]], letter)
for pair in ['ba', 'pa', 'ma', 'fa', 'bi', 'mi', 'bu', 'po']:
    consonants = [pair[0]] + [v for v in ['b', 'p', 'm', 'f'] if v != pair[0]][:2]
    # 干扰韵母也只选能与当前声母组成有效拼音的字符。
    vowels = {'b': ['a', 'i', 'u'], 'p': ['a', 'o', 'i'], 'm': ['a', 'i', 'u'], 'f': ['a', 'o', 'u']}[pair[0]]
    resource('blending', pair, pair, consonants, pair, pair[0], pair[1], vowels)
tones = ['mā', 'má', 'mǎ', 'mà']
for i, syllable in enumerate(tones):
    resource('tones', f'ma{i+1}', syllable,
             [syllable, tones[(i+1) % 4], tones[(i+2) % 4]], syllable, tone=i+1)
print('Generated 10 SVG illustrations and 22 question resources.')
