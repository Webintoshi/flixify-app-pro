import QtQuick
import QtQuick.Controls

AbstractButton {
    id: link
    hoverEnabled: true
    focusPolicy: Qt.StrongFocus
    implicitWidth: label.implicitWidth
    implicitHeight: 29
    opacity: !enabled ? 0.45 : down ? 0.68 : 1
    Accessible.name: text
    Accessible.role: Accessible.Button

    contentItem: Text {
        id: label
        text: link.text
        font.pixelSize: 13
        font.weight: Font.Medium
        color: link.visualFocus ? "#ff5261" : "#f9f6f3"
        font.underline: link.hovered || link.visualFocus
        verticalAlignment: Text.AlignVCenter
    }
}
