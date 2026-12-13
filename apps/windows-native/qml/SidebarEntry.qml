import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Button {
    id: entry
    required property string route
    property string subtitle: ""
    readonly property bool current: repository.route === route
    objectName: "nav-" + route
    height: route === "account" ? 52 : 39
    hoverEnabled: true
    focusPolicy: Qt.StrongFocus
    Accessible.name: text + (subtitle.length ? ", " + subtitle : "")
    Accessible.role: Accessible.PageTab
    Accessible.checkable: true
    Accessible.checked: current
    onClicked: repository.navigate(route)
    background: Rectangle {
        radius: 8
        color: entry.current ? "#282529" : entry.hovered || entry.down ? "#1c1a1d" : "transparent"
        border.color: entry.visualFocus ? "#f9f6f3" : "transparent"
        Rectangle {
            anchors.verticalCenter: parent.verticalCenter
            visible: entry.current
            width: 3
            height: 16
            radius: 1.5
            color: "#ff5261"
        }
    }
    leftPadding: 12
    rightPadding: 8
    padding: 0
    contentItem: RowLayout {
        spacing: 11
        MacIcon {
            name: entry.route
            filled: entry.current
            size: 21
            color: entry.current ? "#ff5261" : "#b8b1b6"
        }
        ColumnLayout {
            Layout.fillWidth: true
            spacing: 3
            Text {
                text: entry.text
                color: entry.current ? "#f9f6f3" : "#b8b1b6"
                font.pixelSize: 14
                font.weight: entry.current ? Font.Bold : Font.Medium
                elide: Text.ElideRight
                Layout.fillWidth: true
            }
            Text {
                visible: entry.subtitle.length > 0
                text: entry.subtitle
                textFormat: Text.PlainText
                color: "#b8b1b6"
                font.pixelSize: 11
                elide: Text.ElideRight
                Layout.fillWidth: true
            }
        }
    }
}
