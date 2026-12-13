import QtQuick

// Image clipping must also work on the Qt software renderer, without shader effects.
Canvas {
    property real rounding: 8
    property color cornerColor: "#100f11"
    anchors.fill: parent
    onRoundingChanged: requestPaint()
    onCornerColorChanged: requestPaint()
    onPaint: {
        const p = getContext("2d")
        const r = Math.min(rounding, width / 2, height / 2)
        p.clearRect(0, 0, width, height)
        if (r <= 0)
            return
        p.fillStyle = cornerColor
        p.beginPath()
        p.moveTo(0, 0)
        p.lineTo(r, 0)
        p.arc(r, r, r, -Math.PI / 2, -Math.PI, true)
        p.closePath()
        p.moveTo(width, 0)
        p.lineTo(width, r)
        p.arc(width - r, r, r, 0, -Math.PI / 2, true)
        p.closePath()
        p.moveTo(width, height)
        p.lineTo(width - r, height)
        p.arc(width - r, height - r, r, Math.PI / 2, 0, true)
        p.closePath()
        p.moveTo(0, height)
        p.lineTo(0, height - r)
        p.arc(r, height - r, r, Math.PI, Math.PI / 2, true)
        p.closePath()
        p.fill()
    }
}
