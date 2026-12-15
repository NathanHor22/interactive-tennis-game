"""Build the Road to Glory opponents, editable Blender lineup and portraits.

blender --background --factory-startup --threads 4 --python-exit-code 1 \
    --python art/build_rivals.py

Append -- --preview to preview the lineup in the system temp directory.
Append -- --only leo mia to regenerate specific exports and portraits.
"""
from math import cos, pi, sin, sqrt
from pathlib import Path
import random
import sys

import bpy
from mathutils import Vector as V

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_roster import BLACK, WHITE, OUT, ROOT, Player, studio, preview

PORTRAITS = ROOT / "public" / "rivals"
PORTRAITS.mkdir(exist_ok=True, parents=True)
TAU = 2 * pi
GOLD = "ffcc54"

# base rig, skin, blush, hair, highlights, top, trim, racket tip, ink, shorts, iris
KITS = {
    "leo":      (0, "eca168", "ba523a", "6b2318", "b8451c", "009e94", "28e5d1", "ffd655", "034660", "17355b", "26806d"),
    "mia":      (1, "d88b59", "a14531", "985325", "e6a245", "fb483e", "ff9564", "4deceb", "b62240", "fff9e7", "416579"),
    "kenji":    (2, "ffc59a", "cb6b51", "14142c", "293258", "223270", "4668f8", "67ffea", "0e1644", "eef8ff", "485072"),
    "sofia":    (3, "ba603c", "843126", "421724", "852837", "7123b0", "d48aff", "d5ff63", "430778", "2a184b", "876121"),
    "viktor":   (2, "e4a67f", "b7664b", "845333", "d89445", "ffac21", "192749", "ffd969", "13192f", "132247", "396ba2"),
    "ace":      (0, "e89960", "b85239", "632017", "ac381b", "ee5220", "ff9e27", "3cfae4", "162340", "132548", "26806d"),
    "vega":     (0, "bb6842", "80301f", "271524", "4c252d", "ec1e45", "ff6433", "ffd159", "680f31", "fffaf2", "896331"),
    "sterling": (3, "854022", "66252e", "120b24", "362247", "cc116e", "ff64c9", "ffe088", "461038", "32153f", "a7672e"),
}


class Rival(Player):
    """The same skeleton, eye controls, string bed and knee rings as the home team."""

    def __init__(self, key):
        base, *palette = KITS[key]
        super().__init__(base)
        self.key, self.name = key, key.title()
        (self.skin, self.shade, self.hair, self.lock, self.top, self.trim,
         self.flash, self.ink, self.bottom, self.iris) = palette
        if key in ("sofia", "sterling"):
            self.joint("Puff", "Head", (0, 1.93, -.07))
        self.rng = random.Random(18 if key == "ace" else 18 + list(KITS).index(key))
        self.face_pass = self.racket_pass = False

    def loft(self, sections, col, n=16, x=0, z=0, fn=None, weights=None):
        # Give the woven collar enough ease to cover the neck opening cleanly.
        if self.bone == "Chest" and sections[0][0] == 1.414:
            sections = [(y, w + .009, d + .016) for y, w, d in sections]
        super().loft(sections, col, n, x, z, fn, weights)

    def add(self, p, color, weights=None):
        x, y, z = p
        if self.racket_pass:
            if color in ("fc5518", "245cff", "ac55eb"):
                color = self.top
        elif self.face_pass:
            if color in ("704520", "75462f", "7e482a", "602d35"):
                color = self.iris
            if color == "7f492b":
                color = self.shade
            if color == "c66865" and self.key == "sterling":
                color = "d14d67"
            # Individual face silhouettes. All details move with the jaw.
            cheek = min(1, max(0, (1.665 - y) / .12))
            x *= 1 + cheek * {"viktor": .17, "vega": .07, "mia": -.055,
                              "sofia": .03, "sterling": .1}.get(self.key, 0)
            if self.bone == "Eyes":
                width, height = {"viktor": (1.04, .9), "vega": (1, .91),
                                 "mia": (1.03, 1.06), "sofia": (.99, .98),
                                 "kenji": (.97, .94)}.get(self.key, (1., 1.))
                center = .073 if x > 0 else -.073
                x = center + (x - center) * width
                y = 1.679 + (y - 1.679) * height
            if self.bone == "Brows":
                slope = {"leo": -.06, "ace": .12, "viktor": .12, "vega": .16,
                         "mia": -.04, "sterling": .09, "kenji": .05}.get(self.key, 0)
                y += (abs(x) - .073) * slope
                if self.key in ("mia", "viktor") and color == self.hair:
                    color = "5a2c24"
            if self.bone == "Smile" and self.key in ("vega", "viktor", "ace"):
                y = 1.564 + (y - 1.564) * .58
                if self.key == "vega":
                    x *= .86
                    y -= .006 * (x / .061) ** 2
                z += .004
        else:
            if color == "055c3b":
                color = self.ink
            if self.key == "viktor" and self.bone in ("Chest", "UpperR", "UpperL"):
                x *= 1 + min(.08, max(0, (y - 1.08) * .27))
            if self.key == "sterling" and self.bone in ("Chest", "UpperR", "UpperL"):
                x *= 1 + min(.06, max(0, (y - 1.13) * .24))
        return super().add((x, y, z), color, weights)

    def racket(self, a):
        self.racket_pass = True
        super().racket(a)
        self.racket_pass = False

    def body(self):
        super().body()
        self.bone = "Chest"
        # Woven tour mark on the chest. Follow the jersey surface and flip the
        # slash on the two sides of the draw. The stars denote returning pros.
        side = 1 if self.girl else -1
        for j in range(2):
            self.sweep([(side * (.052 + .02 * k + .012 * j),
                         1.262 + .014 * k - .019 * j,
                         .156 - .003 * k - .002 * k * k - .005 * j)
                        for k in range(3)], [.002, .009, .006], self.ink if j else self.flash, 6, .46)
        if self.key in ("ace", "vega", "sterling"):
            self.star((-.084 * side, 1.312, .143), .022, self.flash)
        if self.key in ("viktor", "ace", "kenji"):
            for s in (-1, 1):
                for j in range(2):
                    self.sweep([(s * .121, 1.446, .035 - .021 * j),
                                (s * .154, 1.434, .046 - .021 * j),
                                (s * .204, 1.436, .037 - .021 * j)],
                               [.005, .006, .006], self.flash, 6, .7)

    def star(self, p, radius, color):
        x, y, z = p
        center = self.add((x, y, z + .006), color)
        tips = []
        for j in range(10):
            r = radius * (1 if j % 2 == 0 else .53)
            tips.append(self.add((x - sin(j * pi / 5) * r, y + cos(j * pi / 5) * r, z), color))
        for j in range(10):
            self.faces.append((center, tips[j - 1], tips[j]))

    def face(self):
        self.face_pass = True
        super().face()
        if self.key in ("leo", "ace", "mia"):
            for s in (-1, 1):
                for x, y, r in [(.069, 1.616, .004), (.089, 1.63, .005),
                                (.112, 1.626, .003), (.102, 1.607, .003)]:
                    z = .014 + .171 * sqrt(1 - (x / .174) ** 2)
                    self.blob((s * x, y, z), (r, r, r), self.shade, 6, 4)
        if self.key == "kenji":
            # Open frames keep iris glints and blinks readable from the baseline.
            for s in (-1, 1):
                rim = [(s * (.083 + .064 * cos(t)), 1.678 + .052 * sin(t),
                        .205 - .029 * cos(t)) for t in [TAU * j / 24 for j in range(24)]]
                self.sweep(rim, .006, self.hair, 6, loop=True)
                self.sweep([(s * .146, 1.691, .176), (s * .179, 1.703, .142),
                            (s * .188, 1.695, .018)], .007, self.hair)
                self.sweep([(s * .164, 1.697, .158), (s * .18, 1.702, .13)], .008, self.flash)
            self.sweep([(-.021, 1.694, .234), (0, 1.703, .235), (.021, 1.694, .234)], .005, self.hair)
        if self.key == "viktor":
            # Cropped, close-following beard with a clean jawline.
            rows = []
            for j in range(4):
                row = []
                for k in range(33):
                    a = 1.47 * (k - 16) / 16
                    width = abs(sin(a))
                    y = (1.492, 1.509, 1.53, 1.535 + .108 * width ** 5)[j]
                    y += .026 * width
                    x = (.046, .093, .134, .113 + .062 * width ** 2)[j] * sin(a)
                    z = (.092, .071, .039, .017)[j] + (.054, .099, .136, .164)[j] * cos(a)
                    row.append(self.add((x, y, z), self.hair if j < 2 else "a66b3c"))
                rows.append(row)
            self.surface(rows, closed=False)
        if self.girl:
            for s in (-1, 1):
                self.blob((s * .197, 1.614, .023), (.014, .014, .014), GOLD if self.key == "sterling" else self.flash)
                if self.key == "sterling":
                    self.sweep([(s * .197 + .023 * cos(k * pi / 8), 1.592 + .027 * sin(k * pi / 8), .024)
                                for k in range(16)], .0045, GOLD, 6, loop=True)
        self.face_pass = False

    def cap(self, edge=1.818, nape=1.548):
        # Fit the scalp tightly at the temples, with a separate hairline.
        def fit(p, a, j):
            x, t, z = p
            hairline = nape + (edge - nape) * min(1, max(.0, (cos(a) + .42) * .96))
            y = hairline + t * (1.998 - hairline)
            return x, y, z
        self.loft([(0, .19, .213, -.013), (.13, .201, .223, -.019),
                   (.45, .204, .224, -.022), (.72, .173, .185, -.032),
                   (.91, .105, .127, -.032), (1, .012, .013, -.036)],
                  self.hair, 32, fn=fit)
        for s in (-1, 1):
            self.lock_curve([(s * .165, 1.839, .067), (s * .168, 1.812, .101),
                             (s * .187, 1.735, .098), (s * .167, 1.67, .092)], .033, self.hair)

    def band(self, color, line, y=1.795, height=.062):
        def fit(p, a, j):
            return p[0], p[1] - .036 * (1 - cos(a)), p[2]
        self.loft([(y, .212, .232), (y + .012, .217, .235),
                   (y + height - .006, .215, .232), (y + height, .211, .23)],
                  color, 40, z=-.014, fn=fit)
        self.loft([(y + .007, .219, .237), (y + .015, .22, .238)], line, 40, z=-.014, fn=fit)

    def leo(self):
        # Both appearances share the same asymmetric curls and copper tips.
        senior = self.key == "ace"
        self.cap()
        for j in range(13):
            a = j * TAU / 13
            r = .061 + self.rng.random() * .024
            self.blob((.146 * sin(a), 1.901 + .018 * cos(a * 3), .15 * cos(a) - .026),
                      (r, r * 1.04, r), self.hair, 9, 6)
        for j in range(9):
            t = (j - 4) / 4
            y = 1.92 - .032 * t * t + .018 * sin(j * 1.35)
            z = .117 - .09 * t * t
            x = .163 * t
            self.lock_curve([(x, y, z), (x - .017, y + .093, z - .06),
                             (x + .036, y + .147, z - .085), (x + .121, y + .172 - .057 * abs(t), z - .141)],
                            .079, self.lock if j in (1, 4, 7) else self.hair, .96)
        for j in range(6):
            x = -.139 + j * .047
            z = .146 - x * x * 2
            tip = 1.865 - (.053 if j in (2, 3) else .025)
            self.lock_curve([(x, 1.903, z), (x + .043, 1.976, z + .055), (x + .087, 1.919, z + .079),
                             (x + .058, tip + .036 * senior, z + .055)], .052,
                            self.lock if j % 3 == 0 else self.hair, .85)
        self.lock_curve([(-.137, 1.902, .105), (-.177, 1.993, .161),
                         (-.04, 2.095, .157), (.087, 2.04, .156)], .061, self.lock, .9)
        self.lock_curve([(-.123, 1.872, .143), (-.087, 1.963, .231),
                         (.02, 1.965, .244), (.10, 1.884 + senior * .026, .211)], .045, self.hair)
        if not senior:
            self.lock_curve([(-.073, 1.921, .196), (.036, 1.917, .228),
                             (-.066, 1.789, .23), (.01, 1.781, .201)], .038, self.lock)
        if senior:
            self.band(self.ink, self.flash)
            self.star((0, 1.836, .224), .018, GOLD)

    def mia(self):
        self.cap()
        for j in range(7):
            x = .047 * (j - 3)
            self.lock_curve([(x, 1.872, .138 - x * x * 2), (x, 1.956, .161 - x * x),
                             (x * .56, 2.034, .012), (.038, 1.95, -.198)],
                            .049, "c87a32" if j % 3 else self.lock, .8)
        self.band(WHITE, self.top, 1.803)
        for h, color in [(1.815, self.top), (1.822, WHITE)]:
            self.sweep([(.192 * sin(j * pi / 20), h - .02 * sin(j * pi / 20) ** 2,
                         .205 * cos(j * pi / 20) + .013) for j in range(-10, 11)],
                       [.016 + .115 * cos(j * pi / 20) ** 2 for j in range(-10, 11)],
                       color, 8, .072, (0, 1, 0))
        for s in (-1, 1):
            self.lock_curve([(s * .166, 1.839, .102), (s * .251, 1.782, .019), (s * .143, 1.659, .132),
                             (s * .178, 1.581, .112)], .04, self.lock)
        self.bone = "Puff"
        self.blob((.026, 1.956, -.16), (.1, .087, .082), self.flash)
        for j in range(8):
            t = (j - 4) / 4
            self.lock_curve([(.022 + .063 * t, 1.979, -.171), (.202 + .212 * t, 2.231, -.197),
                             (.208 + .11 * t, 1.841, -.359), (.172 + .119 * t, 1.612 + .11 * t * t, -.372)],
                            .074, "cb742a" if j in (0, 2, 6) else self.lock, 1, 8, 12)
        self.bone = "Head"

    def kenji(self):
        self.cap(1.819, 1.606)
        for j in range(8):
            y, z = 1.887 + .011 * j, .11 - .039 * j
            self.lock_curve([(-.113, y, z), (.011, 2.159, z), (.162, 1.955, z + .01),
                             (.267 - .005 * j, 1.79 + .026 * j, z + .014)],
                            .091, self.lock if j in (0, 3, 6) else self.hair, .78, 10)
        for j in range(4):
            self.lock_curve([(-.104, 1.889, .103), (.011, 1.99 - .015 * j, .196),
                             (.132, 1.905 - .023 * j, .144), (.109 - .038 * j, 1.765 + .013 * j, .202)],
                            .064 - .008 * j, "287baf" if j == 1 else self.hair)
        self.lock_curve([(-.123, 1.886, .173), (-.006, 2.013, .212), (.127, 1.992, .179),
                         (.206, 1.827, .129)], .027, "3767be", .53, 9, 9)
        self.lock_curve([(-.11, 1.908, .092), (-.201, 1.972, .115), (-.213, 1.861, .042),
                         (-.164, 1.753, .107)], .067, self.lock)

    def sofia(self):
        self.cap(1.816)
        for s in (-1, 1):
            self.bone = "Head"
            self.lock_curve([(s * .024, 1.86, .128), (s * .031, 1.838, .205), (s * .161, 1.761, .146),
                             (s * .197, 1.834, .101)], .053, self.lock)
            self.lock_curve([(s * .115, 1.827, .09), (s * .219, 1.822, .135), (s * .143, 1.67, .184),
                             (s * .194, 1.596, .131)], .027, self.lock)
            self.bone = "Puff"
            self.blob((s * .153, 1.931, -.08), (.094, .071, .095), self.flash)
            self.blob((s * .181, 2.004, -.097), (.121, .116, .123), self.hair, 14, 8)
            for j in range(11):
                a = TAU * j / 11
                r = self.rng.uniform(.044, .063)
                self.blob((s * (.186 + .083 * cos(a)), 2.014 + .078 * sin(a), -.055 + .024 * sin(3 * a)),
                          (r, r, r), self.lock if j % 3 == 0 else self.hair, 9, 5)
        self.bone = "Head"

    def viktor(self):
        self.cap(1.837, 1.614)
        for j in range(15):
            a = j * 2.39996
            r = .145 * sqrt(j / 15)
            x, z = r * sin(a), r * cos(a) - .024
            self.lock_curve([(x, 1.884, z), (x, 1.941, z), (x - .018, 1.976, z - .013),
                             (x - .04, 2.058 - r * .26, z - .067)], .081,
                            self.lock if j % 4 else "f4b459", .94)
        for j in range(6):
            x = -.143 + .056 * j
            self.lock_curve([(x, 1.87, .146 - x * x * 2), (x, 1.917, .168 - x * x),
                             (x - .017, 2.007, .156 - x * x), (x - .042, 2.04 - x * x * 2, .065)],
                            .049, self.lock if j % 3 else "f9bc61")
        for j in range(3):
            self.lock_curve([(.128 - .048 * j, 1.872, .137), (.19 - .041 * j, 1.956, .193),
                             (.054 - .039 * j, 2.021, .199), (-.062 - .051 * j, 2.015 - .014 * j, .128)],
                            .04, self.lock if j else "f9bc61", .86)

    def vega(self):
        self.cap()
        self.band(self.ink, self.flash, 1.786, .079)
        self.star((0, 1.832, .225), .023, WHITE)
        for j in range(15):
            a = .83 + j * (TAU - 1.66) / 14
            x, z = sin(a), cos(a)
            self.lock_curve([(.141 * x, 1.743, .142 * z - .032), (.247 * x, 1.693, .242 * z - .054),
                             (.187 * x, 1.573, .193 * z - .037), (.253 * x, 1.517 + .048 * sin(j * 2), .234 * z - .082)],
                            .061, self.lock if j % 3 == 1 else self.hair, .72, 8, 9, (x, 0, z))
        for j in range(7):
            x = -.156 + j * .052
            self.lock_curve([(x, 1.889, .106 - x * x * 2), (x + .011, 2.09 - 2.7 * x * x, .157),
                             (x + .073, 2.05, -.137), (x + .014, 1.913, -.32)],
                            .075, self.lock if j in (2, 5) else self.hair, .83, 9, 9, (1, 0, 0))
        self.lock_curve([(-.102, 1.921, .106), (-.035, 1.972, .189), (.042, 1.908, .224),
                         (.147, 1.878, .204)], .058, self.lock, .9)
        self.lock_curve([(-.039, 1.957, .136), (.087, 2.022, .15), (.113, 1.865, .203),
                         (.187, 1.807, .149)], .043, self.hair, .85)
        for j in range(2):
            self.sweep([(.117, 1.738, -.21), (.174, 1.673 + .032 * j, -.253),
                        (.194 + .116 * j, 1.528 + .13 * j, -.307)],
                       [.022, .033, .02], self.ink if j else self.top, 6, .28)

    def sterling(self):
        self.cap(1.807)
        for j in range(18):
            a = j * TAU / 18
            x, z = sin(a), cos(a)
            edge = 1.661 + .15 * max(0, z)
            self.sweep([(.183 * x, edge, .2 * z - .01), (.2 * x, (edge + 1.93) * .5, .21 * z - .019),
                        (.132 * x, 1.949, .149 * z - .029), (.077 * x, 1.989, .069 * z - .061)],
                       [.012, .029, .05, .03], self.lock if j % 3 else self.hair, 8)
        for s in (-1, 1):
            self.sweep([(s * .15, 1.832, .129), (s * .154, 1.858, .127)], .023, GOLD, 8)
        self.bone = "Puff"
        self.loft([(1.94, .137, .125), (1.977, .142, .13), (1.991, .132, .123)], GOLD, 24, z=-.081)
        self.blob((0, 2.062, -.088), (.172, .133, .153), self.hair, 16, 10)
        for j in range(11):
            a = j * TAU / 11
            self.lock_curve([(.116 * sin(a), 1.985, .113 * cos(a) - .09),
                             (.24 * sin(a + .477), 2.066, .204 * cos(a + .477) - .09),
                             (.095 * sin(a + 1.3), 2.226, .093 * cos(a + 1.3) - .09),
                             (0, 2.186, -.082)], .05, self.lock if j % 2 else self.hair, .92)
        self.bone = "Head"

    def hair_style(self):
        self.bone = "Head"
        getattr(self, "leo" if self.key == "ace" else self.key)()


def portraits(rigs):
    scene = bpy.context.scene
    camera = scene.camera
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = 384
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.cycles.samples = 10
    scene.cycles.max_bounces = 2
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.28, .32, .44, 1)
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = .8
    for obj in scene.objects:
        if obj.type != 'LIGHT':
            continue
        front = obj.location.y < 0
        obj.location = (1.68, -2.25, 3.45) if front else (-1.8, 1.35, 3.62)
        obj.data.energy = 123 if front else 230
        obj.data.size = 2.6 if front else 1.6
        obj.rotation_euler = (V((0, 0, 1.7)) - obj.location).to_track_quat("-Z", "Y").to_euler()
    bpy.ops.object.light_add(type="AREA", location=(-1.8, -1.8, 1.5))
    fill = bpy.context.object
    fill.data.energy, fill.data.size = 36, 1.8
    fill.data.color = (.86, .9, 1.)
    fill.rotation_euler = (V((0, 0, 1.68)) - fill.location).to_track_quat("-Z", "Y").to_euler()
    for key, rig in rigs.items():
        for other in rigs.values():
            for obj in other.children:
                obj.hide_render = other != rig
        rig.location.x = 0
        # Pose the shoulders into the frame and turn the gaze back to camera.
        side = -1 if key in ("mia", "kenji", "ace", "sterling") else 1
        rig.rotation_euler.z = side * .42
        rig.pose.bones["Head"].rotation_mode = "XYZ"
        rig.pose.bones["Head"].rotation_euler = (.025, -.27 * side, .035 * side)
        crown = max(v.co.z for v in rig.children[0].data.vertices)
        camera.data.ortho_scale = crown - 1.22 + .045
        target = V((0, 0, (crown + 1.22 + .045) * .5))
        camera.location = (0, -6, target.z + .095)
        camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(PORTRAITS / (key + ".png"))
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    selection = args[args.index("--only") + 1:] if "--only" in args else KITS
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.world = bpy.data.worlds.new("Tournament")
    bpy.context.preferences.filepaths.save_version = 0
    rigs = {}
    for key in selection:
        rig, mesh = Rival(key).build()
        rigs[key] = rig
        bpy.ops.object.select_all(action="DESELECT")
        rig.select_set(True)
        mesh.select_set(True)
        bpy.ops.export_scene.gltf(filepath=str(OUT / (key + ".glb")), export_format="GLB",
                                 export_yup=True, use_selection=True, export_animations=False,
                                 export_vertex_color="MATERIAL", export_cameras=False, export_lights=False)
    for idx, rig in enumerate(rigs.values()):
        rig.location.x = (idx - (len(rigs) - 1) * .5) * 1.35 + .34
    studio()
    scene = bpy.context.scene
    scene.camera.data.ortho_scale = len(rigs) * 1.35 + .28
    scene.render.resolution_x = 2180
    scene.render.resolution_y = 575
    if "--only" not in args:
        bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art" / "rivals.blend"), compress=True)
    if "--preview" in args:
        preview()
    portraits(rigs)
