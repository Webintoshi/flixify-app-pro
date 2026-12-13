import QtQuick
import QtQuick.Controls

Button {
    id: control
    property string iconName: "close"
    property bool prominent: false
    property color iconColor: prominent ? "black" : "white"
    property string accessibleLabel: ""
    readonly property bool handlesPlaybackKeys: true
    implicitWidth: prominent ? 40 : 34
    implicitHeight: implicitWidth
    padding: prominent ? 9 : 7
    hoverEnabled: true
    focusPolicy: Qt.TabFocus
    Accessible.name: accessibleLabel
    Accessible.role: Accessible.Button
    opacity: !enabled ? 0.35 : down ? 0.8 : 1
    contentItem: PlayerIcon { name: control.iconName; ink: control.iconColor }
    background: Rectangle {
        radius: width / 2
        color: control.prominent ? "#F9F6F3" : control.down ? "#3BFFFFFF" : control.hovered ? "#26FFFFFF" : "#09FFFFFF"
        border.width: control.visualFocus ? 2 : 0
        border.color: control.prominent ? "#FF5261" : "white"
    }
    HoverHandler { cursorShape: control.enabled ? Qt.PointingHandCursor : Qt.ForbiddenCursor }
    ToolTip.visible: hovered
    ToolTip.text: accessibleLabel
    ToolTip.delay: 650
}
