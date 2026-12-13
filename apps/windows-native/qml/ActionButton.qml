import QtQuick
import QtQuick.Controls

Button {
    id: control
    property bool prominent: false
    property bool light: false
    property bool selected: false
    property bool quiet: false
    readonly property bool handlesPlaybackKeys: true
    property string symbol: ""
    property string accessibleLabel: text
    readonly property string glyph: ({"×":"close","▶":"play","♡":"heart","♥":"heart-fill","‹":"prev","›":"next","✓":"check","＋":"plus"})[symbol] || ""
    readonly property color ink: !enabled ? "#b8b1b6" : light ? "#100f11" : prominent ? "white" : "#f9f6f3"
    hoverEnabled: true
    focusPolicy: Qt.StrongFocus
    implicitHeight: 38
    implicitWidth: Math.max(38, label.implicitWidth + (glyph ? (text ? 23 : 15) : 0) + (text ? (quiet ? 22 : 38) : 8))
    padding: 0
    Accessible.name: accessibleLabel
    Accessible.role: Accessible.Button
    contentItem: Item {
        Row {
            id: row
            anchors.centerIn: parent
            spacing: 8
            MacIcon {
                visible: !!control.glyph
                name: control.glyph
                color: control.ink
                size: 15
                anchors.verticalCenter: parent.verticalCenter
            }
            Text {
                id: label
                visible: !!text
                textFormat: Text.PlainText
                text: (!control.glyph && control.symbol ? control.symbol + (control.text ? "  " : "") : "") + control.text
                width: Math.max(0, Math.min(implicitWidth, control.width - (control.glyph ? 31 : 8)))
                font.pixelSize: 14
                font.weight: Font.DemiBold
                color: control.ink
                elide: Text.ElideRight
                anchors.verticalCenter: parent.verticalCenter
            }
        }
    }
    background: Rectangle {
        radius: 9
        color: !control.enabled ? "#282529" : control.light ? (control.hovered ? "#dddade" : "#f9f6f3") :
               control.prominent ? (control.down ? "#9e1c31" : control.hovered ? "#d73046" : "#bd263c") :
               control.down || control.selected ? "#443b42" : control.hovered ? "#373238" : control.quiet ? "transparent" : "#282529"
        border.color: control.visualFocus ? "#f9f6f3" : control.selected ? "#ff5261" : control.quiet ? "transparent" : "#1fffffff"
        border.width: control.visualFocus ? 2 : 1
    }
    ToolTip.visible: hovered && accessibleLabel !== text
    ToolTip.text: accessibleLabel
    ToolTip.delay: 650
}
