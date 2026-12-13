import QtQuick
import QtQuick.Controls

Menu {
    id: menu
    popupType: Popup.Item
    width: 300
    padding: 18
    topPadding: 52
    focus: true
    closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside
    contentItem: ListView {
        implicitHeight: Math.min(contentHeight, 260)
        model: menu.contentModel
        currentIndex: menu.currentIndex
        spacing: 4
        clip: true
        interactive: contentHeight > height
        boundsBehavior: Flickable.StopAtBounds
        ScrollIndicator.vertical: ScrollIndicator {}
    }
    background: Rectangle {
        radius: 12
        color: "#1C1A1D"
        border.color: "#1FFFFFFF"
        Text {
            x: 18
            y: 16
            width: parent.width - 36
            text: menu.title
            color: "#F9F6F3"
            font.family: "Segoe UI"
            font.pixelSize: 16
            font.weight: Font.Bold
            elide: Text.ElideRight
        }
    }
}
