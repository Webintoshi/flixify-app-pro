import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

ListView {
    id: strip
    property string selection: ""
    signal choose(string category)
    height: 34
    spacing: 8
    orientation: ListView.Horizontal
    clip: true
    boundsBehavior: Flickable.StopAtBounds
    keyNavigationEnabled: true
    ScrollBar.horizontal: ScrollBar { policy: ScrollBar.AsNeeded; height: 4 }
    WheelHandler {
        acceptedDevices: PointerDevice.Mouse
        onWheel: event => {
            if (strip.contentWidth <= strip.width || !event.angleDelta.y) {
                event.accepted = false
                return
            }
            const next = Math.max(0, Math.min(strip.contentWidth - strip.width, strip.contentX - event.angleDelta.y))
            event.accepted = next !== strip.contentX
            strip.contentX = next
        }
    }
    delegate: Button {
        id: pill
        required property var modelData
        required property int index
        readonly property bool selected: strip.selection === modelData.id
        height: 30
        implicitWidth: line.implicitWidth + 22
        padding: 0
        horizontalPadding: 11
        hoverEnabled: true
        focusPolicy: Qt.StrongFocus
        Accessible.name: modelData.title + ", " + modelData.count + " kanal"
        Accessible.checkable: true
        Accessible.checked: selected
        onClicked: strip.choose(modelData.id)
        onActiveFocusChanged: if (activeFocus) strip.positionViewAtIndex(index, ListView.Contain)
        background: Rectangle {
            radius: 15
            color: pill.selected ? "#ff5261" : pill.hovered ? "#302d31" : "#1c1a1d"
            border.width: pill.visualFocus ? 2 : 0
            border.color: "#f9f6f3"
        }
        contentItem: RowLayout {
            id: line
            spacing: 6
            Text {
                text: pill.modelData.title
                textFormat: Text.PlainText
                color: "#f9f6f3"
                font.pixelSize: 12
                font.weight: Font.DemiBold
            }
            Text {
                text: Number(pill.modelData.count || 0).toLocaleString(Qt.locale("tr_TR"), "f", 0)
                color: "#f9f6f3"
                font.pixelSize: 12
            }
        }
    }
}
