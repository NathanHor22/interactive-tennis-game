# Run with Blender 5 --background --factory-startup --python art/build_roster.py
# Use -- --preview to render the two lineup views in the system temp folder.
"""Parametric models for the four court athletes. All dimensions in metres.
Authoring coordinates follow the browser (+Y up, +Z forward). The body shares
one armature layout across characters. Skin weights bend the elbow and knee
rings. The racket is bound into the right hand for repeatable contact poses.
"""
import os, sys, tempfile, random
from pathlib import Path
from math import pi, sin, cos, sqrt
import bpy
from mathutils import Vector as V

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "models"
OUT.mkdir(exist_ok=True, parents=True)
ATHLETES = ["Kai", "Nia", "Ravi", "Mei"]
WHITE, BLACK = "f8fafb", "181e34"

def coord(p):
    return (p[0], -p[2], p[1])

def rgb(hex_color):
    return tuple((int(hex_color[i:i+2], 16)/255.)**2.2 for i in (0,2,4))+(1.,)

class Player:
    def __init__(self, i):
        self.i, self.name = i, ATHLETES[i]
        self.girl = i in (1,3)
        self.skin = ["eba06c","ae6041","bf7148","ffc299"][i]
        self.shade = ["be6145","75352c","8e3f31","dc705a"][i]
        self.hair = ["121831","241725","160f20","391540"][i]
        self.lock = ["252e53","412332","311d30","682e73"][i]
        self.top = ["07804c","ff6f14","57adf9","742885"][i]
        self.trim = ["84ea76","ffb24c","2348ce","c783ff"][i]
        # Bright outer edge and dark inner carbon, legible against the blue court.
        self.flash = ["a1ff61","ffc64d","68e7ff","f3a2ff"][i]
        self.ink = ["064935","c13714","163592","421555"][i]
        self.bottom = ["192452","fbf4ff","f5fbff","341842"][i]
        self.verts,self.faces,self.colors,self.weights = [],[],[],[]
        self.joints = {}
        self.joint("Hips",None,(0,.925,0))
        self.joint("Chest","Hips",(0,1.01,0))
        self.joint("Head","Chest",(0,1.50,0))
        self.joint("Eyes","Head",(0,1.679,.177))
        self.joint("Brows","Head",(0,1.741,.177))
        self.joint("Smile","Head",(0,1.565,.177))
        if i==1:self.joint("Puff","Head",(0,1.894,-.16))
        self.sw = .17 if self.girl else .197
        for side,sign in (("R",-1),("L",1)):
            a = sign*self.sw
            self.joint("Upper"+side,"Chest",(a,1.376,0))
            self.joint("Lower"+side,"Upper"+side,(a,1.075,0))
            self.joint("Hand"+side,"Lower"+side,(a,.782,0))
            self.joint("Thigh"+side,"Hips",(sign*.107,.922,0))
            self.joint("Calf"+side,"Thigh"+side,(sign*.107,.517,0))
            self.joint("Foot"+side,"Calf"+side,(sign*.107,.129,0))
        self.bone="Chest"

    def joint(self, name, parent, pos):
        self.joints[name]=(parent,coord(pos))

    def add(self,p,color,weights=None):
        idx=len(self.verts)
        self.verts.append(coord(p))
        self.colors.append(rgb(color))
        self.weights.append(weights or {self.bone:1.})
        return idx

    def bridge(self, row1, row2, loop=True):
        for j in range(len(row1)-int(not loop)):
            k=(j+1)%len(row1)
            self.faces.append((row1[j],row1[k],row2[k],row2[j]))

    def surface(self,rows,closed=True,caps=False):
        if caps and closed:
            self.faces.extend([rows[0][::-1], rows[-1]])
        for a,b in zip(rows,rows[1:]):
            self.bridge(a,b,closed)

    def loft(self,sections,col,n=16,x=0,z=0,fn=None,weights=None):
        # Sections ordered bottom to top: (height, x-radius, z-radius[, z-offset]).
        rows=[]
        for j,section in enumerate(sections):
            y,w,d = section[:3]
            shift=section[3] if len(section)>3 else 0
            row=[]
            for k in range(n):
                a=2*pi*k/n
                p=(x+w*sin(a),y,z+shift+d*cos(a))
                if fn:
                    p=fn(p,a,j)
                row.append(self.add(p,col(a,j) if callable(col) else col,
                                     weights(p) if weights else None))
            rows.append(row)
        self.surface(rows,caps=True)

    def blob(self,center,radii,col,n=10,m=6):
        x,y,z=center
        w,h,d=radii
        self.loft([(y-h*cos(pi*j/m), w*max(.015,sin(pi*j/m)),d*max(.015,sin(pi*j/m))) for j in range(m+1)],col,n,x,z)

    def sweep(self,points,radii,col,n=7,flat=1,axis=(0,0,1),loop=False):
        """Sweep an elliptical section along a path with minimal twist."""
        points=[V(pt) for pt in points]
        if isinstance(radii,(float,int)):radii=[radii]*len(points)
        rows=[]
        for j,(p,r) in enumerate(zip(points,radii)):
            d=(points[(j+1)%len(points) if loop else min(j+1,len(points)-1)]-
               points[j-1 if loop else max(0,j-1)]).normalized()
            normal=V(axis)
            if abs(normal.dot(d))>.99: normal=V((0,1,0))
            side=d.cross(normal).normalized()
            normal=side.cross(d)
            row=[]
            for k in range(n):
                a=2*pi*k/n
                row.append(self.add(p+r*(cos(a)*normal*flat+sin(a)*side),
                                    col(j,k) if callable(col) else col))
            rows.append(row)
        self.surface(rows+([rows[0]] if loop else []), caps=not loop)

    def lock_curve(self,control,radius,col,flat=.7,n=8,steps=7,axis=(0,0,1)):
        points=[]
        a,b,c,d=map(V,control)
        for i in range(steps+1):
            t=i/steps
            points.append((1-t)**3*a+3*t*(1-t)**2*b+3*t*t*(1-t)*c+t**3*d)
        self.sweep(points,[max(.001,radius*(1-i/steps)**.66) for i in range(steps+1)],col,n,flat,axis)

    def body(self):
        i,g=self.i,self.girl
        self.bone="Hips"
        self.loft([(.80,.133,.103),(.835,.194,.127),(.921,.197,.131),(.972,.169,.119)],self.bottom)
        self.bone="Chest"
        self.loft([(1.348,.103,.09),(1.431,.094,.090),(1.47,.070,.077),
                   (1.549,.070,.079),(1.59,.086,.084)],self.skin)
        w=.91 if g else 1.
        levels=[(.929,.201,.14),(.95,.199,.14),(.992,.185,.129),
                (1.024,.189,.125),(1.053,.183,.124),(1.12,.168 if g else .183,.116),
                (1.21,.192 if g else .204,.136),(1.27,.207,.146),
                (1.31,.224,.144),(1.389,.224,.114),(1.416,.2,.090),(1.453,.092,.089)]
        def blouse(p,a,j):
            x,y,z=p
            if i==3 and y>1.31:x*=.85
            if j==11:y-=max(0,cos(a))**6*(.065 if i!=3 else .017)
            return (x*w,y,z)
        def jersey_weight(p):
            spin=min(1.,max(0.,(p[1]-.94)/.181))
            return {"Chest":spin,"Hips":1.-spin}
        self.loft(levels,self.top,n=28,fn=blouse,weights=jersey_weight)
        # Wrap-around contrast jersey panel, aligned over the shirt sections.
        def panel(y,xoffset):
            for b,c in zip(levels,levels[1:]):
                if b[0]<=y<=c[0]:
                    t=(y-b[0])/(c[0]-b[0])
                    return b[xoffset]*(1.-t)+c[xoffset]*t+.006
            return .1
        # Swept side inserts continue around the waist. Each follows the same
        # chest/hip weights as its shirt so it turns with a tracked backswing.
        for s in (-1,1):
            rows=[]
            for j in range(7):
                t=j/6
                y=.951+t*.277
                row=[]
                for k in range(9):
                    a=s*pi/2+(-1+k/4)*(.48-.435*t)+s*.15*t
                    p=(sin(a)*w*panel(y,1),y,cos(a)*panel(y,2))
                    row.append(self.add(p,self.trim if k in (0,8) else self.ink,jersey_weight(p)))
                rows.append(row)
            self.surface(rows,False)
        for sign in (-1,1):
            rows=[]
            for j in range(6):
                row=[]
                for k in range(25):
                    a=pi*(-.5+k/24)
                    if i==3:
                        y=1.153+.117*sin(a)+.095*j/5
                    elif i==1:
                        y=1.31-.084*cos(a)+(.076-.056*cos(a))*j/5
                    elif i==0:
                        if a<-.26:continue
                        y=1.244+.105*sin(a)+.051*(sin(a)+.28)*j/5
                    else:
                        y=1.30-.052*cos(a)+.1*j/5
                    p=(sin(a)*w*panel(y,1),y,sign*cos(a)*panel(y,2))
                    row.append(self.add(p,WHITE if i==0 or (i==1 and j==5) else self.trim,jersey_weight(p)))
                rows.append(row if sign>0 else row[::-1])
            self.surface(rows,False)
        # Pair of asymmetric speed bars below the collar on the back.
        for j in range(2):
            rows=[]
            for v in (0,1):
                row=[]
                for k in range(7):
                    t=k/6
                    a=(t-.5)*(.46 if j==0 else .29)-.045*j
                    y=1.39+.018*t-.022*j+.014*v
                    p=(sin(a)*w*panel(y,1),y,-cos(a)*panel(y,2))
                    row.append(self.add(p,WHITE if j==0 else self.flash,jersey_weight(p)))
                rows.append(row[::-1])
            self.surface(rows,False)
        collar=self.trim if i in (1,2,3) else "055c3b"
        self.loft([(1.414,.127,.115),(1.458,.108,.103),(1.47,.093,.093)],collar,
                  fn=lambda p,a,j:(p[0],p[1]-(.066 if i!=3 else .03)*max(cos(a),0)**4,p[2]+.007))
        if i in (0,2):
            for s in (-1,1):
                self.sweep([(s*.11,1.441,.033),(s*.088,1.41,.081),(s*.038,1.339,.148)],
                           [.02,.037,.002],collar,6,.33)
            for y in (1.306,1.341):
                self.blob((0,y,.14),(.007,.007,.006),WHITE,6,4)
        if i==1:
            self.bone="Hips"
            def fold(p,a,j):
                f=1+(.042 if j in (0,1,2) else .009)*cos(16*a)
                return (p[0]*f,p[1],p[2]*f)
            # A centre pleat bridges both sides of the skort. The outer panels
            # follow the thighs so the hem opens on wide reaches and sprints.
            def pleat(p):
                follow=min(.62,max(0,(.905-p[1])/.224))
                left=max(0,min(1,.5+7*p[0]))
                return {"Hips":1-follow,"ThighL":follow*left,"ThighR":follow*(1-left)}
            self.loft([(.69,.286,.257),(.697,.289,.251),(.787,.252,.222),
                       (.858,.232,.176),(.91,.203,.154),(.939,.198,.147)],self.bottom,64,fn=fold,weights=pleat)
            self.loft([(.701,.292,.257),(.709,.290,.254)],self.trim,64,fn=fold,weights=pleat)


    def limbs(self,s):
        side="L" if s>0 else "R"
        g=self.girl
        x=s*.107
        self.bone="Thigh"+side
        def bend(y,a,b,mid,width):
            t=min(1,max(0,(y-mid)/width+.5))
            return {a+side:t,b+side:1-t}
        def leg_w(p):
            return bend(p[1],"Thigh","Calf",.517,.122)
        hem=.701 if g else .65
        self.loft([(.104,.034,.043),(.19,.04,.047,-.005),(.24,.043,.048,-.009),
                    (.318,.062,.068,-.017),(.397,.071,.076,-.015),(.44,.064,.066,-.004),
                    (.47,.059,.063,.008),(.514,.065,.066,.013),(.552,.064,.073,.008),
                    (.61,.079,.081,.004),(hem+.021,.089,.094), (hem+.049,.082,.090)],
                  self.skin,14,x,weights=leg_w)
        def shorts(p):
            t=min(1,max(0,(.94-p[1])/.129))
            return {"Hips":1-t,self.bone:t}
        self.loft([(hem,.11,.124),(hem+.015,.113,.13),(.807,.108,.126),
                   (.897,.092,.109),(.925,.077,.092),(.94,.054,.06)],
                  self.bottom,16,x,weights=shorts)
        if self.i!=1:
            self.loft([(hem+.006,.114,.13),(hem+.017,.115,.134)], self.trim,16,x)
        self.bone="Calf"+side
        self.loft([(.111,.052,.058),(.184,.05,.055),(.219,.053,.058),(.24,.055,.062)],WHITE,14,x,z=-.008)
        self.loft([(.21,.054,.06),(.224,.055,.062)],self.top,14,x,z=-.008)
        self.bone="Foot"+side
        shoe=self.trim if self.i in (2,3) else self.top
        # A rounded outsole, sculpted toe, trim, tongue and lace guides.
        self.loft([(.004,.068,.141,.052),(.011,.077,.15,.052),(.026,.079,.153,.052)],BLACK,16,x)
        self.loft([(.018,.078,.154,.052),(.038,.081,.156,.052),(.061,.08,.152,.052),(.072,.076,.148,.052)],WHITE,16,x)
        self.loft([(.05,.078,.153,.052),(.078,.081,.151,.05),(.101,.074,.131,.037),
                   (.123,.072,.095,.008),(.143,.069,.077,-.006),(.157,.064,.065,-.014)],shoe,16,x)
        self.blob((x,.123,.057),(.044,.042,.039),shoe,10,6)
        for j in range(4):
            self.sweep([(x+u*.036,.15-j*.011-.009*abs(u),.080+j*.017) for u in (-1,0,1)],.0043,WHITE,5)
        self.sweep([(x+s*.069,.11,-.033),(x+s*.08,.084,.04),(x+s*.072,.079,.107)],
                   [.013,.012,.002],WHITE,6,.48,(1,0,0))
        # Contrast heel counter and pull tab seen from the baseline camera.
        self.sweep([(x+.073*sin(t),.077+.009*cos(t),-.004-.099*cos(t))
                    for t in (-1.22,-.90,-.55,0,.55,.9,1.22)],.010,self.ink,6)
        self.sweep([(x,.078,-.103),(x,.101,-.098),(x,.134,-.084),(x,.162,-.076)],
                    [.012,.014,.012,.009],self.flash,7,.43)
        self.bone="Upper"+side
        a=s*self.sw
        def arm_w(p):
            return bend(p[1],"Upper","Lower",1.075,.112)
        scale=.82 if g else 1.
        self.loft([(y,r*scale,(r+.004)*scale,z) for y,r,z in [
                    (.774,.041,.0),(.853,.041,.0),(.896,.044,.002),(.955,.057,.007),
                    (1.002,.059,.004),(1.049,.048,-.003),(1.075,.049,-.008),
                    (1.105,.051,-.005),(1.17,.061,.001),(1.234,.068,.004),
                    (1.315,.064,0),(1.366,.073,0),(1.397,.062,.002),(1.426,.036,.006),
                    (1.431,.009,.005)] if self.i==3 or y<1.35],
                  self.skin,14,a,weights=arm_w)
        if self.i!=3:
            sleeve=self.top if self.i<2 else self.trim
            self.loft([(y,r*scale,(r+.013)*scale) for y,r in [
                        (1.206,.074),(1.222,.079),(1.272,.076),(1.341,.086),
                        (1.383,.079),(1.418,.066),(1.438,.042),(1.447,.012)]],sleeve,14,a)
            self.loft([(1.208,.077*scale,.089*scale),(1.222,.08*scale,.094*scale)],
                      sleeve if self.i==1 else WHITE,14,a)
        self.bone="Lower"+side
        if s<0:
            # The bright band on the playing arm makes small rotations visible.
            self.loft([(.843,.048*scale,.053*scale),(.849,.056*scale,.060*scale),
                       (.862,.056*scale,.060*scale),(.891,.055*scale,.059*scale),
                       (.909,.054*scale,.058*scale),(.915,.051*scale,.055*scale)],
                      lambda a,j: self.ink if j in (0,1) else self.flash if j==2 else WHITE,16,a)
        else:
            self.loft([(.844,.048*scale,.053*scale),(.853,.053*scale,.058*scale),(.90,.053*scale,.058*scale),
                       (.915,.051*scale,.056*scale)],self.trim if self.i==3 else WHITE,12,a)
        # Neutral grip is across the palm (local -X along the handle).
        self.bone="Hand"+side
        self.blob((a,.798,-.014),(.055*scale,.066,.049),self.skin)
        if s<0:
            for j in range(4):
                fx=a-.039+j*.025
                self.sweep([(fx,.79,-.035),(fx,.754,-.022),(fx,.752,.013),(fx,.771,.026),(fx,.787,.026)],
                           [.012,.015,.015,.014,.011],self.skin,6)
            self.sweep([(a+.04,.809,.011),(a+.029,.797,.035),(a-.006,.788,.038)],[.021,.019,.013],self.skin,7)
            self.racket(a)
        else:
            for j in range(4):
                z=-.034+j*.021
                self.sweep([(a,.793,z),(a-.008,.747+.003*j,z),(a-.033,.723+.005*j,z)],
                           [.014,.012,.008],self.skin,6)
            self.sweep([(a-.021,.813,.032),(a-.039,.782,.049),(a-.052,.775,.052)],
                       [.019,.018,.014],self.skin,7)

    def racket(self,a):
        center=a-.585
        h=.782
        rim=[self.top,"fc5518","245cff","ac55eb"][self.i]
        def handle(d): return(a-d,h,0)
        self.sweep([handle(d) for d in (-.084,-.076,.146,.164)], [.026,.025,.020,.017],WHITE,10)
        self.sweep([handle(-.086),handle(-.072)],.0265,self.ink,10)
        for d in range(5):
            self.sweep([handle(.059+d*.017),handle(.063+d*.017)], .022,"9cacbf",8)
        self.sweep([handle(.133),handle(.163)],.022,self.flash,10)
        for s in (-1,1):
            self.sweep([handle(.147),(a-.211,h+s*.011,0),(a-.252,h+s*.023,0),
                        (a-.327,h+s*.064,0),(a-.426,h+s*.088,0)],
                       [.019,.015,.013,.014,.019],lambda j,k: BLACK if j<2 else rim,8)
            self.sweep([(a-.239,h+s*.019,.001),(a-.273,h+s*.034,.001)],
                       [.015,.014],WHITE,8)
        def oval(i):
            theta=2*pi*i/64
            return(center+.194*cos(theta),h+.143*sin(theta),0)
        # White shoulder flashes, bright leading edge and a graphite bumper.
        # A darker reverse face makes a turn of the wrist readable edge-on.
        def stripe(j,k):
            d=abs(j-32)
            if d<=7:return BLACK if 2<=k<=3 else self.flash
            if d in (8,9) or d>=27:return BLACK
            if 18<=d<=21:return WHITE
            if k in (4,5,6):return self.ink
            return self.flash if k in (0,1,9) and d<15 else rim
        self.sweep([oval(j) for j in range(64)],.0205,stripe,10,flat=1.14,loop=True)
        self.sweep([(center+.175*cos(2*pi*j/40),h+.125*sin(2*pi*j/40),0) for j in range(40)],.004,WHITE,5,loop=True)
        for j in range(-8,9):
            z=j/9
            half=.136*sqrt(1-z*z)
            self.sweep([(center+z*.188,h+end*half,0) for end in (-1,1)],.0028,"e4f0f6",4)
        for j in range(-6,7):
            z=j/7
            half=.19*sqrt(1-z*z)
            self.sweep([(center+end*half,h+z*.134,.0006) for end in (-1,1)],.0028,"e4f0f6",4)
        self.blob((center+.142,h,0),(.014,.019,.006),self.ink,8,4)
        self.blob((center+.142,h,0),(.009,.011,.007),self.flash,8,4)

    def face(self):
        self.bone="Head"
        i=self.i
        g=self.girl
        jaw=.93 if g else 1.
        self.loft([(1.498,.033,.054,.080),(1.509,.069,.086,.062),
                   (1.535,.112*jaw,.123,.04),(1.577,.154*jaw,.149,.032),
                   (1.632,.176,.172,.014),(1.684,.184,.188,.001),(1.737,.181,.182,.004),
                   (1.79,.185,.199,-.002),(1.842,.188,.2,-.014),(1.896,.164,.183,-.02),
                   (1.943,.108,.137,-.023),(1.964,.041,.064,-.025)],self.skin,24)
        # The eyes conform to the surface of the head using a convex almond patch.
        def front(x):
            return .19*sqrt(max(.03,1-(x/.187)**2))
        for side in (-1,1):
            self.bone="Head"
            self.blob((side*.178,1.649,-.004),(.039,.059,.035),self.skin)
            self.blob((side*.191,1.649,.021),(.019,.034,.013),self.shade,9,5)
            self.blob((side*.18,1.636,.033),(.015,.016,.009),self.skin,8,4)
            self.bone="Eyes"
            def eye(u,v,d=0):
                x=.076+u*.054
                e=sqrt(max(0,1-u*u))
                slant=[.005,.008,.004,.011][i]
                y=1.679+slant*u+(v*(.032 if g else .03)-.003)*e
                return (side*x,y,front(x)+.004+.014*(1-u*u)*(1-v*v)+d)
            steps=[-1,-.93,-.79,-.55,-.25,0,.25,.55,.79,.93,1]
            rows=[]
            for v in (-1,-.5,0,.5,1):
                row=[self.add(eye(u,v),WHITE) for u in steps]
                rows.append(row if side>0 else row[::-1])
            self.surface(rows,False)
            def disk(radius,col,depth,cx=.069,cy=1.679):
                pts=[]
                for j in range(14):
                    x=cx+side*cos(j*pi/7)*radius
                    y=cy+sin(j*pi/7)*radius
                    z=front(x)+.022-.009*((y-1.679)/.03)**2+depth
                    pts.append(self.add((x*side,y,z),col))
                center=self.add((side*cx,cy,front(cx)+.023+depth),col)
                for j in range(len(pts)):
                    self.faces.append((center,pts[j-1],pts[j]))
            disk(.029 if g else .027,"301b17",0)
            disk(.022,["704520","75462f","7e482a","602d35"][i],.0015)
            disk(.016,"130d1e",.003)
            disk(.0066,WHITE,.005,.078 if side<0 else .062,1.689)
            disk(.0033,WHITE,.006,.064 if side<0 else .077,1.67)
            self.sweep([eye(u,1,.004) for u in steps],[.001,.002,.003,.004,.005,.005,.006,.007,.007,.005,.002],
                       "281421",6)
            if g:
                self.sweep([eye(.3,1,.003),eye(.83,1,.006),(side*.148,1.714,.134)],[.004,.009,.001],self.hair,6)
            self.bone="Brows"
            brow_y=[1.741+side*.004,1.748,1.736,1.743-side*.006][i]
            self.sweep([(side*x,brow_y+y,front(x)+.012) for x,y in [(.019,-.009),(.036,-.009),(.096,.010),
                         (.12,.010),(.145,-.002)]],
                       [.008,.012 if g else .016,.015 if g else .021,.011,.002],self.hair,7,.57)
        self.bone="Head"
        self.loft([(1.606,.019,.012,.182),(1.615,.029,.021,.186),
                   (1.628,.021,.023,.192),(1.654,.016,.014,.183),(1.68,.012,.008,.176)],self.skin,12)
        self.sweep([(-.014,1.613,.203),(0,1.61,.205),(.016,1.614,.201)],[.002,.003,.001],self.shade,6)
        # A tapered smile, with a narrow visible band of teeth.
        self.bone="Smile"
        def grin(t,v):
            span=.078 if i==0 else .057
            x=span*t
            y=1.566+.014*t*t+.005*t-v*(1-t*t)*(.026 if i==0 else .011)
            z=.187-x*x*2.35+(y-1.574)*.39
            return (x,y,z)
        rows=[]
        for v in (1,.75,.19,0):
            row=[self.add(grin(t/6,v),("62292a" if v in (1,0) else (WHITE if i in (0,2) else "c66865"))) for t in range(-6,7)]
            rows.append(row)
        self.surface(rows,False)
        self.sweep([grin(t/6,0) for t in range(-6,7)],.0033,"612824",5)
        self.bone="Head"
        if i in (0,2):
            self.sweep([(-.028,1.51,.149),(0,1.506,.148),(.028,1.51,.149)],[.001,.005,.001],"7f492b",6)


    def hair_style(self):
        i=self.i
        rng=random.Random(i+100)
        base,lit=self.hair,self.lock
        def hairline(p,a,j):
            x,y,z=p
            low=[1.547,1.574,1.589,1.51][i]
            edge=low+((1.822 if i!=2 else 1.807)-low)*min(1,max(.0,(cos(a)+.54)*.87))
            f=min(1.,.79+(y-1.535)*1.6)
            return x*f,edge+(y-1.535)*(1.99-edge)/.455,z*f
        self.loft([(1.535,.19,.213,-.017),(1.658,.201,.218,-.019),
                   (1.796,.208,.212,-.027),(1.91,.158,.169,-.036),
                   (1.979,.089,.109,-.041),(1.99,.012,.013,-.041)],base,24,fn=hairline)
        if i==0:
            # Side-parted clumps sweep away from the face and out over the crown.
            for s in (-1,1):
                self.lock_curve([(s*.154,1.87,.053),(s*.193,1.824,.109),(s*.181,1.746,.064),(s*.157,1.665,.098)],
                                .057,base)
                for j in range(3):
                    self.lock_curve([(s*.145,1.841-j*.048,-.055),(s*.2,1.9-j*.062,-.099),
                                    (s*.19,1.91-j*.1,-.18),(s*(.254-j*.013),1.851-j*.087,-.215)],
                                    .083-j*.012,lit if j==1 else base,.78,axis=(1,0,0))
            for j in range(5):
                y=1.887+.022*j
                z=.139-.059*j
                self.lock_curve([(.114,y,z),(.02,2.03,z-.029),(-.14,1.867+.033*j,z+.051),
                                 (-.257+j*.021,1.965+.023*j,z-.027*j)],
                                .086,lit if j in (0,3) else base,.87,10,10)
            for j in range(-2,3):
                self.lock_curve([(.055*j,1.899,-.119),(.084*j,1.82,-.224),
                                  (.063*j,1.725,-.237),(.058*j+.022,1.595+abs(j)*.019,-.204)],
                                  .071,"1c223f" if j%2 else base,.58)
            self.lock_curve([(.104,1.9,.131),(.196,2.011,.105),(.154,2.073,.002),(.081,2.104,-.091)],.087,base)
            self.lock_curve([(.113,1.889,.159),(.062,1.951,.176),(-.09,1.894,.216),(-.159,1.739,.16)],.064,lit)
            self.lock_curve([(.108,1.864,.172),(.051,1.949,.193),(-.044,1.847,.215),(.004,1.765,.206)],.039,base)
            self.lock_curve([(.13,1.885,.118),(.223,1.969,.097),(.219,1.869,.038),(.214,1.804,.105)],.054,lit)
        if i==1:
            # Curled tied hair and a white fabric band.
            self.bone="Puff"
            self.blob((0,1.909,-.209),(.211,.195,.214),base,16,9)
            for j in range(34):
                h=1-2*(j+.5)/34
                angle=2.39996*j
                d=sqrt(1-h*h)
                r=rng.uniform(.071,.104)
                self.blob((.172*cos(angle)*d,1.91+.17*h,-.232+.177*sin(angle)*d),
                          (r,r*.94,r*.96),rng.choice([lit,base,"321f29"]),8,5)
            self.bone="Head"
            for s in (-1,1):
                curl=[V((s*x,y,z,r)) for x,y,z,r in [
                          (.011,1.837,.178,.024),(.07,1.886,.179,.038),(.133,1.879,.154,.039),
                          (.157,1.821,.136,.032),(.129,1.782,.165,.024),(.162,1.75,.15,.024),
                          (.185,1.717,.136,.019),(.169,1.666,.167,.016),(.178,1.63,.145,.012),
                          (.192,1.602,.144,.009),(.162,1.574,.157,.001)]]
                for _ in range(2):
                    curl=[a.lerp(b,t) for a,b in zip(curl,curl[1:]) for t in (.25,.75)]
                self.sweep([p.xyz for p in curl],[p.w for p in curl],lit,7)
            self.sweep([(.203*sin(t*pi/24),1.714+.28*cos(t*pi/24),.028+.071*cos(t*pi/24)) for t in range(-12,13)],
                       .027,WHITE,9,.93)
        if i==2:
            # Tight taper down to a narrow hairline, chunky coils on top.
            self.loft([(1.76,.183,.164,-.025),(1.81,.191,.202,-.017),(1.886,.19,.196,-.03),
                       (1.931,.179,.181,-.03)],lambda a,j:"402633" if j==0 else base,24)
            for j in range(26):
                a=2.39996*j
                rad=.168*sqrt(j/26)
                r=rng.uniform(.052,.068)
                self.blob((sin(a)*rad,1.977-.055*j/26,cos(a)*rad-.019),
                          (r,r*1.11,r),rng.choice([base,lit,"21172c"]),8,5)
        if i==3:
            for j in range(17):
                a=.82+j*(2*pi-1.64)/16
                s,c=sin(a),cos(a)
                self.lock_curve([(.075*s,1.923,.067*c-.012),(.238*s,1.899,.23*c-.012),
                                 (.233*s,1.606,.231*c-.027),(.245*s-.025,1.476+.02*cos(j*2),.235*c-.033)],
                                 .086,lit if j%4==0 else base,.75,9,10,(s,0,c))
            for side in (-1,1):
                self.lock_curve([(.13*side,1.845,.084),(.181*side,1.805,.124),
                              (.168*side,1.594,.17),(.199*side,1.542,.087)],.054,lit)
            self.lock_curve([(.092,1.839,.135),(-.006,1.824,.183),(-.044,1.77,.19),(-.171,1.736,.132)],.039,lit)
            self.lock_curve([(.059,1.833,.153),(.077,1.806,.172),(.126,1.806,.121),(.152,1.76,.128)],.032,base)
            # Visor with an overhanging brim and a raised front band.
            self.loft([(1.8,.252,.24),(1.855,.251,.238),(1.872,.239,.234)],"fff4dd",32,z=-.008,
                      fn=lambda p,a,j:(p[0],p[1]-.041*(1-cos(a)),p[2]))
            self.sweep([(.237*sin(j*pi/22),1.819-.037*sin(j*pi/22)**2,.228*cos(j*pi/22)) for j in range(-11,12)],
                       [.017+.117*cos(j*pi/22)**2 for j in range(-11,12)],"fff6de",10,.125,(0,1,0))

    def build(self):
        self.body()
        self.limbs(-1)
        self.limbs(1)
        self.face()
        self.hair_style()
        rigdata=bpy.data.armatures.new(self.name+" skeleton")
        rig=bpy.data.objects.new(self.name,rigdata)
        bpy.context.collection.objects.link(rig)
        bpy.context.view_layer.objects.active=rig
        bpy.ops.object.mode_set(mode="EDIT")
        for name,(parent,point) in self.joints.items():
            b=rigdata.edit_bones.new(name)
            b.head=point
            b.tail=V(point)+V((0,0,.088))
            if parent:b.parent=rigdata.edit_bones[parent]
        bpy.ops.object.mode_set(mode="OBJECT")
        mesh=bpy.data.meshes.new(self.name+" jersey")
        mesh.from_pydata(self.verts,[],self.faces)
        mesh.update()
        for poly in mesh.polygons:poly.use_smooth=True
        cols=mesh.color_attributes.new(name="CourtColor",type="BYTE_COLOR",domain="POINT")
        cols.data.foreach_set("color",[v for c in self.colors for v in c])
        player=bpy.data.objects.new(self.name+" skinned",mesh)
        bpy.context.collection.objects.link(player)
        player.parent=rig
        mod=player.modifiers.new(name="Tennis rig",type='ARMATURE')
        mod.object=rig
        groups={name:player.vertex_groups.new(name=name) for name in self.joints}
        batches={}
        for n,row in enumerate(self.weights):
            for bone,weight in row.items():
                if weight>0:batches.setdefault((bone,weight),[]).append(n)
        for (bone,weight),ids in batches.items():groups[bone].add(ids,weight,"REPLACE")
        mat=bpy.data.materials.new("Court knit "+self.name)
        mat.use_nodes=True
        shader=mat.node_tree.nodes.get('Principled BSDF')
        colors=mat.node_tree.nodes.new("ShaderNodeVertexColor")
        colors.layer_name="CourtColor"
        mat.node_tree.links.new(colors.outputs["Color"],shader.inputs["Base Color"])
        shader.inputs['Roughness'].default_value=.78
        shader.inputs["Specular IOR Level"].default_value=.24
        mesh.materials.append(mat)
        return rig,player

def studio():
    from mathutils import Vector
    scene=bpy.context.scene
    scene.render.engine="CYCLES"
    scene.cycles.samples=20
    scene.cycles.use_denoising=True
    scene.cycles.max_bounces=3
    scene.render.resolution_x=1600
    scene.render.resolution_y=730
    scene.render.resolution_percentage=100
    scene.view_settings.view_transform="AgX"
    scene.world.color=(.13,.16,.22)
    scene.world.use_nodes=True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value=(.27,.39,.64,1)
    def light(position,energy,size,color):
        bpy.ops.object.light_add(type='AREA',location=position)
        o=bpy.context.object
        o.data.energy=energy
        o.data.shape="DISK"
        o.data.size=size
        o.data.color=color
        o.rotation_euler=(Vector((0,0,1))-o.location).to_track_quat("-Z","Y").to_euler()
    light((2,-3.5,4.5),340,4,(1,.91,.85))
    light((-3,3,4),460,3,(.69,.81,1))
    bpy.ops.object.camera_add(location=(0,-9,1.45))
    camera=bpy.context.object
    scene.camera=camera
    camera.data.type="ORTHO"
    camera.data.ortho_scale=5.55
    camera.rotation_euler=(Vector((0,0,1.08))-camera.location).to_track_quat("-Z","Y").to_euler()
    # Open directly on the lineup. Blender's solid mode can display the same
    # per-vertex palette as the web build without a baked texture atlas.
    for area in bpy.context.screen.areas:
        if area.type!="VIEW_3D":continue
        space=area.spaces.active
        space.overlay.show_overlays=False
        space.shading.color_type="VERTEX"
        space.region_3d.view_perspective="CAMERA"
        space.region_3d.view_camera_zoom=12
    bpy.ops.object.select_all(action="DESELECT")

def preview():
    scene=bpy.context.scene
    scene.cycles.samples=4
    camera=scene.camera
    for k,sign in (("front",-1),("back",1)):
        camera.location.y=9*sign
        camera.rotation_euler=(V((0,0,1.08))-camera.location).to_track_quat("-Z","Y").to_euler()
        scene.render.filepath=str(Path(tempfile.gettempdir())/("tennis-roster-"+k+".png"))
        bpy.ops.render.render(write_still=True)

if __name__=="__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.world=bpy.data.worlds.new("Court")
    bpy.context.preferences.filepaths.save_version=0
    rigs=[]
    for i,name in enumerate(ATHLETES):
        rig,mesh=Player(i).build()
        rigs.append(rig)
        bpy.ops.object.select_all(action="DESELECT")
        rig.select_set(True)
        mesh.select_set(True)
        bpy.ops.export_scene.gltf(filepath=str(OUT/(name.lower()+".glb")),export_format="GLB",
            export_yup=True, use_selection=True,export_animations=False,
            export_vertex_color="MATERIAL",export_cameras=False,export_lights=False)
    for i,rig in enumerate(rigs):
        rig.location.x=(i-1.5)*1.29+.354
    studio()
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/"art"/"roster.blend"),compress=True)
    if "--preview" in sys.argv:preview()
