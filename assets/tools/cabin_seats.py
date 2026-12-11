"""Five instanced seat assemblies. Positive Z points towards the tail."""
from cabin_joinery import Assembly

def suite(m,s):
    # A private return on the aisle side leaves the window unobstructed.
    x=-s*.222
    trim='alloy:caa979'
    m.form((x,.715,.406),(1.574,1.43,.078),'walnut',.068,.016,steps=4)
    m.form((x,.907,.361),(1.49,.93,.032),'hide:beac92',.057,.012)
    m.box((x,1.374,.343),(1.41,.007,.013),'opal')
    m.form((-s*1.005,.696,.016),(.080,1.392,.862),'d2bfa3',.034,.012,up=True)
    m.form((-s*1.005,1.391,.016),(.082,.018,.862),trim,.034,.006,up=True)
    # Floating side table over a two-drawer credenza, with an inset lid.
    x=-s*.704
    m.form((x,.057,-.151),(.367,.114,.88),'343233',.026,up=True)
    m.form((x,.349,-.151),(.462,.539,.97),'walnut',.043,.014,up=True)
    m.form((x,.624,-.151),(.463,.016,.972),'opal',.04,up=True)
    m.form((x,.651,-.151),(.485,.039,.986),'dfd0b8',.047,.012,up=True)
    m.form((x,.672,-.353),(.400,.004,.475),'786750',.024,.001,up=True)
    m.form((x,.674,-.353),(.393,.005,.468),'walnut',.020,.002,up=True)
    m.box((x,.678,-.13),(.086,.004,.008),trim)
    for y in [.225,.48]:
        m.form((x+s*.232,y,-.154),(.009,.231,.90),'70543b',.004,.002)
        m.box((x+s*.243,y+.064,-.32),(.015,.012,.123),trim)
    # A shielded lamp, not a per-seat real-time point light.
    m.rod((x,.671,.135),(x,.69,.135),.065,trim,n=16)
    m.rod((x,.68,.135),(x,.961,.135),.009,trim)
    m.rod((x,.887,.135),(x,1.024,.135),.106,'opal',r2=.076,n=24)
    m.rod((x,.887,.135),(x,.893,.135),.107,trim,n=24)
    # Rear screen surface is 1.170 m ahead of the next suite's eye.
    m.form((0,1.11,.454),(.648,.369,.041),'262c30',.029,.008)
    m.face((0,1.11,.475),.590,.310,'lcd')
    m.form((0,.857,.452),(.665,.032,.069),'walnut',.015,up=True)
    m.box((0,.854,.488),(.619,.004,.002),trim)

def business(m,s):
    # Lower than a suite wall, with a dedicated arm ledge and a recessed cup well.
    x=-s*.429
    m.form((x,.347,-.026),(.185,.674,.784),'hide:29393e',.037,.013,up=True)
    m.form((x,.686,-.026),(.187,.011,.789),'alloy:ba986d',.034,up=True)
    m.form((x,.703,-.026),(.187,.025,.790),'walnut',.034,.007,up=True)
    m.form((x,.725,.061),(.148,.028,.302),'hide:8e6045',.035,.009,up=True,soft=True)
    m.rod((x,.715,-.294),(x,.719,-.294),.057,'alloy:b79c76',n=20)
    m.rod((x,.719,-.294),(x,.720,-.294),.049,'282b2c',n=20)
    m.form((x,.717,-.159),(.116,.005,.064),'272e32',.014,.002,up=True)
    for i in [-1,0,1]:
        m.rod((x+i*.031,.720,-.159),(x+i*.031,.722,-.159),.009,'alloy:c4af91',n=8)
    m.form((-s*.506,.969,.176),(.032,.596,.349),'b5a895',.015,.006)
    m.form((0,.305,-.292),(.555,.182,.183),'hide:34444b',.057,.029,soft=True)

def chair(k,s):
    m=Assembly()
    w=[.388,.302,.251][k]
    pad=['hide:d9c5a6','hide:33424b','cloth:455564'][k]
    accent=['hide:efe2cc','hide:9b6747','hide:bac3c3'][k]
    shell=['hide:aa9379','hide:2e3e47','37424a'][k]
    brass='alloy:b49d77'
    dark='272d31'
    # Floor runners, spreader beam, paired diagonal supports and arm pivots.
    m.form((0,.38,-.025),(w*1.87,.068,.49),dark,.034,up=True,steps=1)
    m.box((0,.298,.08),(w*1.64,.052,.055),'alloy:535858')
    for t in [-1,1]:
        x=t*w*.68
        m.box((x,.019,-.01),(.053,.038,.495),'alloy:525655')
        for a,b in [(-.208,.074),(.182,-.096)]:
            m.rod((x,.025,a),(x,.361,b),.021,'alloy:707570',n=6)
        a=t*(w+.019)
        m.form((a,.65,-.024),(.064,.056,.48),'hide:30393e',.025,.01,up=True)
        m.form((a,.618,-.024),(.059,.014,.46),'alloy:9c9e96',.02,up=True,steps=1)
        m.rod((a,.383,.03),(a,.615,.146),.022,'alloy:555b5d',n=7)
        m.rod((a,.383,-.16),(a,.615,-.154),.017,'alloy:555b5d',n=7)
        m.rod((a,.679,-.16),(a,.682,-.16),.012,brass,n=8)
    # Keep the cushion crown at the existing 0.538 m seat contact plane.
    m.form((0,.459,-.052),(2*w,.139,.568),pad,.068,.042,up=True,soft=True,steps=3)
    m.form((0,.908,.225),(2*w,.838,.131),shell,.066,.022,lean=.127,steps=3)
    m.form((0,.886,.155),(w*1.81,.675,.099),pad,.076,.035,lean=.127,soft=True,steps=3)
    for t in [-1,1]:
        x=t*w*.85
        m.form((x,.869,.147),(w*.265,.586,.137),pad,.038,.022,lean=.127,soft=True)
        m.rod((x,.608,.045),(x,1.131,.111),.0016,accent,n=5)
        for i in range(16):
            y=.646+i*.027
            m.rod((x-t*.005,y,.048+(y-.608)*.126),(x-t*.005,y+.013,.0496+(y-.608)*.126),.00075,accent,n=4)
    m.form((0,1.208,.193),(w*1.65,.210,.116),accent,.054,.032,lean=.095,soft=True,steps=3)
    for t in [-1,1]:
        m.form((t*w*.762,1.205,.155),(w*.25,.193,.116),accent,.025,.017,soft=True)
    if k==0:
        suite(m,s)
    else:
        if k==1:business(m,s)
        # A stepped surround physically joins the display to the sloping shell.
        width=.438 if k==2 else .508
        m.form((0,1.108,.320),(width+.018,.288,.042),dark,.024,.006)
        m.form((0,1.108,.342),(width,.264,.008),'151b20',.015,.003)
        m.face((0,1.108,.3462),width-.024,.228,'lcd')
        m.box((0,.983,.347),(.029,.003,.001),brass)
        m.form((0,.786,.285),(.392,.282,.025),dark,.024,lean=.13)
        m.form((0,.784,.301),(.378,.263,.024),'bdb9ae',.019,lean=.13)
        m.form((0,.918,.332),(.061,.021,.014),'alloy:93958f',.008)
        for t in [-1,1]:
            x=t*.183
            m.rod((x-.012,.655,.297),(x+.012,.655,.297),.009,'alloy:a69f91',n=8)
        m.form((0,.559,.271),(.385,.162,.051),'hide:283138',.026,.009)
        m.box((0,.632,.299),(.351,.009,.006),'hide:606966')
        m.box((-.066,.647,.277),(.167,.041,.005),'cfc5ac')
    return m.data(['First suite','Business recliner','Economy twill'][k]+' '+str(s))
