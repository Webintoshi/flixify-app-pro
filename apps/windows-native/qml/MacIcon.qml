import QtQuick

// Draw small desktop glyphs on a 24 unit grid, independently of installed fonts.
Canvas {
    id: icon
    property string name: ""
    property color color: "#f9f6f3"
    property real size: 18
    property bool filled: false
    implicitWidth: size
    implicitHeight: size
    Accessible.ignored: true
    onNameChanged: requestPaint()
    onColorChanged: requestPaint()
    onFilledChanged: requestPaint()
    onPaint: {
        const c = getContext("2d")
        c.clearRect(0, 0, width, height)
        c.save()
        c.scale(width / 24, height / 24)
        c.strokeStyle = color
        c.fillStyle = color
        c.lineWidth = 1.95
        c.lineCap = "round"
        c.lineJoin = "round"
        function line(x,y,x1,y1) { c.moveTo(x,y); c.lineTo(x1,y1) }
        function circle(x,y,r) { c.moveTo(x+r,y); c.arc(x,y,r,0,Math.PI*2) }
        function triangle(x,y,r) {
            c.moveTo(x,y-r); c.lineTo(x+r*1.55,y); c.lineTo(x,y+r); c.closePath()
        }
        function paint(solid) {
            if (solid) c.fill()
            else c.stroke()
            c.beginPath()
        }
        c.beginPath()
        switch (name) {
        case "home":
            line(1.5,11.5,12,2.7); c.lineTo(22.5,11.5)
            paint(false)
            line(4.2,11.8,12,5.4); c.lineTo(19.8,11.8); c.lineTo(19.8,20.6)
            c.lineTo(14.6,20.6); c.lineTo(14.6,14); c.lineTo(9.4,14)
            c.lineTo(9.4,20.6); c.lineTo(4.2,20.6); c.closePath()
            paint(filled); break
        case "favorites": case "heart": case "heart-fill":
            c.moveTo(12,21)
            c.bezierCurveTo(8,18,2.2,13.8,2.2,8.4)
            c.bezierCurveTo(2.2,2.9,8.3,1,12,6.1)
            c.bezierCurveTo(15.7,1,21.8,2.9,21.8,8.4)
            c.bezierCurveTo(21.8,13.8,16,18,12,21)
            paint(filled || name==="heart-fill"); break
        case "live":
            c.roundedRect(1.5,4,21,13.7,1.8,1.8)
            paint(filled); line(7.5,21,16.5,21); break
        case "movies": case "movie":
            c.lineWidth=1.65
            c.roundedRect(2,4,20,16,1.25,1.25)
            line(6,4,6,20); line(18,4,18,20)
            for(let y=8;y<=16;y+=4) {line(2,y,6,y);line(18,y,22,y)}
            if(filled) c.fillRect(6,4,12,16)
            else line(6,12,18,12)
            break
        case "series":
            c.roundedRect(6,8,16,12,2,2)
            c.moveTo(6,16);c.lineTo(4,16);c.quadraticCurveTo(2,16,2,14)
            c.lineTo(2,6);c.quadraticCurveTo(2,4,4,4);c.lineTo(16,4);c.quadraticCurveTo(18,4,18,6);c.lineTo(18,8)
            paint(false);triangle(12,14,3.2);paint(true);break
        case "user": case "account":
            circle(12,12,9.5);paint(false);circle(12,9,3.3)
            c.moveTo(5.1,18.5);c.bezierCurveTo(6.6,12.2,17.4,12.2,18.9,18.5)
            c.quadraticCurveTo(12,24.2,5.1,18.5);paint(true);break
        case "clock":circle(12,12,9.5);line(12,6,12,12);c.lineTo(16,14);break
        case "search":circle(10,10,7.4);line(15.6,15.6,21.5,21.5);break
        case "prev":case "back":case "chevron-left":line(15,4.7,8,12);c.lineTo(15,19.3);break
        case "next":case "chevron-right":line(9,4.7,16,12);c.lineTo(9,19.3);break
        case "chevron-down":case "down":line(5,9,12,16);c.lineTo(19,9);break
        case "close":line(5,5,19,19);line(5,19,19,5);break
        case "plus":line(4,12,20,12);line(12,4,12,20);break
        case "check":line(3.8,12.1,9.8,18.2);c.lineTo(20.3,4.4);break
        case "more":for(let i=5;i<=19;i+=7)circle(i,12,1.9);paint(true);break
        case "play":triangle(6,12,9);paint(true);break
        case "pause":c.fillRect(5,4,5,16);c.fillRect(14,4,5,16);break
        case "info":circle(12,12,9.5);line(12,11,12,17);line(12,7,12,7.2);break
        case "sliders":
            c.lineWidth=1.6
            for (let j=0;j<3;j++) {
                const a=[15,8,14][j],b=j*6+6
                line(2,b,a-2,b);circle(a,b,2);line(a+2,b,22,b)
            }
            break
        case "globe":
            c.lineWidth=1.4
            circle(12,12,10);c.moveTo(12,2)
            c.bezierCurveTo(5.5,5,5.5,19,12,22);c.bezierCurveTo(18.5,19,18.5,5,12,2)
            line(2,12,22,12);line(4,6.7,20,6.7);line(4,17.3,20,17.3);break
        case "refresh":
            c.arc(12,13.5,8.2,0,Math.PI*1.56)
            line(10.6,1.5,14.2,5.3);c.lineTo(10.6,9);break
        case "logout":
            line(11,3,4,3);c.lineTo(4,21);c.lineTo(11,21)
            line(9,12,22,12);line(17,7,22,12);c.lineTo(17,17);break
        case "star":
            for(let k=0;k<10;k++) {
                let a=k*Math.PI/5-Math.PI/2, r=k%2 ? 5.4 : 11
                if(k===0)c.moveTo(12,1)
                else c.lineTo(12+r*Math.cos(a),12+r*Math.sin(a))
            }
            c.closePath();paint(true);break
        }
        c.stroke()
        c.restore()
    }
}
