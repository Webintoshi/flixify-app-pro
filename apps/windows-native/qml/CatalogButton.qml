import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Button {
    id: button
    property string glyph: ""
    property real glyphSize: 15
    property color ink: "#f9f6f3"
    property color fill: "transparent"
    property real rounding: 7
    property string label: text
    property bool trailingArrow: false
    property real typeSize: 13
    property int typeWeight: Font.Medium

    implicitHeight: 32
    implicitWidth: Math.max(implicitHeight, body.implicitWidth + leftPadding + rightPadding)
    horizontalPadding: text ? 12 : 0
    padding: 0
    hoverEnabled: true
    focusPolicy: Qt.StrongFocus
    opacity: enabled ? 1 : 0.38
    Accessible.name: label
    ToolTip.text: label
    ToolTip.visible: hovered && label.length > 0 && (!text || title.truncated)
    ToolTip.delay: 550
    background: Rectangle {
        radius: button.rounding
        color: button.fill
        border.width: button.visualFocus ? 2 : 0
        border.color: "#f9f6f3"
        Rectangle {
            anchors.fill: parent
            radius: parent.radius
            color: button.down ? "#32ffffff" : button.hovered ? "#16ffffff" : "transparent"
        }
    }
    contentItem: RowLayout {
        id: body
        spacing: 7
        MacIcon {
            visible: button.glyph.length > 0
            name: button.glyph
            color: button.ink
            size: button.glyphSize
            Layout.preferredWidth: size
            Layout.preferredHeight: size
            Layout.alignment: Qt.AlignCenter
        }
        Text {
            id: title
            visible: text.length > 0
            text: button.text
            textFormat: Text.PlainText
            color: button.ink
            font.pixelSize: button.typeSize
            font.weight: button.typeWeight
            Layout.fillWidth: true
            horizontalAlignment: Text.AlignHCenter
            elide: Text.ElideRight
        }
        MacIcon {
            visible: button.trailingArrow
            objectName: button.trailingArrow ? "selectIndicator" : ""
            property color stroke: "#b8b1b6"
            name: "chevron-down"
            color: button.ink
            size: 11
            Layout.preferredWidth: size
            Layout.preferredHeight: size
        }
    }
}
