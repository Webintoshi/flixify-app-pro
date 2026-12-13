import QtQuick
import QtQuick.Controls

Button {
    id: control
    property bool selected: false
    readonly property bool handlesPlaybackKeys: true
    implicitWidth: Math.max(38, contentItem.implicitWidth + 12)
    implicitHeight: 28
    padding: 5
    hoverEnabled: true
    focusPolicy: Qt.StrongFocus
    Accessible.checkable: true
    Accessible.checked: selected
    contentItem: Text {
        text: control.text
        color: control.selected ? "#100F11" : "#F9F6F3"
        font.family: "Segoe UI"
        font.pixelSize: 12
        horizontalAlignment: Text.AlignHCenter
        verticalAlignment: Text.AlignVCenter
    }
    background: Rectangle {
        radius: 5
        color: control.down ? "#4DFFFFFF" : control.selected ? "#F9F6F3" : control.hovered ? "#2BFFFFFF" : "#17FFFFFF"
        border.width: control.visualFocus ? 2 : 1
        border.color: control.visualFocus ? "#FF5261" : control.selected ? "#66FFFFFF" : "#29FFFFFF"
    }
    HoverHandler { cursorShape: Qt.PointingHandCursor }
}
